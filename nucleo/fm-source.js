
(function(){
'use strict';
// Registro Fourier-Mellin en JS puro (port de fourier_mellin.py).
// No usa OpenCV ni workers: FFT radix-2 + deteccion de picos + ajuste afin + warp.
const W=512, H=512, R=112, K=18, T=5;   // afinado contra WebP real: radio alto + amplitud baja

// ---------- FFT radix-2 iterativa (compleja, in-place) ----------
function fft(re, im, inv){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len<<=1){
    const ang=(inv?2:-2)*Math.PI/len, wr=Math.cos(ang), wi=Math.sin(ang);
    for(let i=0;i<n;i+=len){let cr=1,ci=0;
      for(let k=0;k<len/2;k++){
        const ur=re[i+k], ui=im[i+k];
        const vr=re[i+k+len/2]*cr-im[i+k+len/2]*ci, vi=re[i+k+len/2]*ci+im[i+k+len/2]*cr;
        re[i+k]=ur+vr; im[i+k]=ui+vi; re[i+k+len/2]=ur-vr; im[i+k+len/2]=ui-vi;
        const ncr=cr*wr-ci*wi; ci=cr*wi+ci*wr; cr=ncr;
      }}
  }
  if(inv){for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}}
}
// FFT 2D -> devuelve magnitud (shifted a centro). lum: Float64Array(W*H)
function fft2mag(lum){
  const re=new Float64Array(W*H), im=new Float64Array(W*H);
  // ventana Hann
  const hw=new Float64Array(W), hh=new Float64Array(H);
  for(let x=0;x<W;x++)hw[x]=0.5-0.5*Math.cos(2*Math.PI*x/(W-1));
  for(let y=0;y<H;y++)hh[y]=0.5-0.5*Math.cos(2*Math.PI*y/(H-1));
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)re[y*W+x]=lum[y*W+x]*hw[x]*hh[y];
  // filas
  const rr=new Float64Array(W), ri=new Float64Array(W);
  for(let y=0;y<H;y++){for(let x=0;x<W;x++){rr[x]=re[y*W+x];ri[x]=im[y*W+x];}fft(rr,ri,false);for(let x=0;x<W;x++){re[y*W+x]=rr[x];im[y*W+x]=ri[x];}}
  // columnas
  const cr=new Float64Array(H), ci=new Float64Array(H);
  for(let x=0;x<W;x++){for(let y=0;y<H;y++){cr[y]=re[y*W+x];ci[y]=im[y*W+x];}fft(cr,ci,false);for(let y=0;y<H;y++){re[y*W+x]=cr[y];im[y*W+x]=ci[y];}}
  // magnitud shifted
  const mag=new Float64Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const sx=(x+W/2)%W, sy=(y+H/2)%H; mag[y*W+x]=Math.hypot(re[sy*W+sx],im[sy*W+sx]);}
  return mag;
}
// blur separable por media movil (ventana 2k+1)
function boxblur(a,k){
  const out=new Float64Array(W*H), tmp=new Float64Array(W*H);
  for(let y=0;y<H;y++){let s=0;for(let x=-k;x<=k;x++)s+=a[y*W+Math.min(W-1,Math.max(0,x))];
    for(let x=0;x<W;x++){tmp[y*W+x]=s/(2*k+1);const xa=Math.min(W-1,x+k+1),xr=Math.max(0,x-k);s+=a[y*W+Math.min(W-1,x+k+1)]-a[y*W+Math.max(0,x-k)];}}
  for(let x=0;x<W;x++){let s=0;for(let y=-k;y<=k;y++)s+=tmp[Math.min(H-1,Math.max(0,y))*W+x];
    for(let y=0;y<H;y++){out[y*W+x]=s/(2*k+1);s+=tmp[Math.min(H-1,y+k+1)*W+x]-tmp[Math.max(0,y-k)*W+x];}}
  return out;
}

function luminance(rgba){const l=new Float64Array(W*H);for(let i=0;i<W*H;i++)l[i]=0.299*rgba[i*4]+0.587*rgba[i*4+1]+0.114*rgba[i*4+2];return l;}

let _tpl=null;
function templatePattern(){
  if(_tpl)return _tpl;
  _tpl=new Float64Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){let t=0;
    for(let k=0;k<K;k++){const th=Math.PI*k/K, fx=R*Math.cos(th), fy=R*Math.sin(th); t+=Math.cos(2*Math.PI*(fx*x+fy*y)/W+0.3*k);}
    _tpl[y*W+x]=T*t/Math.sqrt(K);
  }
  return _tpl;
}
// mascara perceptual: concentra el template en zonas con textura (menos visible en planos)
function activityMask(rgba){
  const g=new Float64Array(W*H);
  for(let i=0;i<W*H;i++)g[i]=0.299*rgba[i*4]+0.587*rgba[i*4+1]+0.114*rgba[i*4+2];
  const act=new Float64Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const gx=Math.abs(g[y*W+Math.min(W-1,x+1)]-g[y*W+Math.max(0,x-1)]);
    const gy=Math.abs(g[Math.min(H-1,y+1)*W+x]-g[Math.max(0,y-1)*W+x]);
    act[y*W+x]=gx+gy;
  }
  const sm=boxblur(act,4);
  let mean=0; for(let i=0;i<W*H;i++)mean+=sm[i]; mean/=W*H;
  const m=new Float64Array(W*H);
  for(let i=0;i<W*H;i++)m[i]=Math.max(0.5,Math.min(2.5, sm[i]/(mean+1e-6)));
  return m;
}
function addTemplate(rgba){
  const out=new Uint8ClampedArray(rgba), tpl=templatePattern(), mask=activityMask(rgba);
  for(let p=0;p<W*H;p++){const t=tpl[p]*mask[p], i=p*4;
    for(let c=0;c<3;c++)out[i+c]=Math.max(0,Math.min(255,out[i+c]+t));
  }
  return out;
}

function detectPeaks(lum){
  const mag=fft2mag(lum), blur=boxblur(mag,9), magw=new Float64Array(W*H);
  for(let i=0;i<W*H;i++)magw[i]=mag[i]/(blur[i]+1e-6);
  const cx=W/2, cy=H/2;
  const m=new Float64Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const r=Math.hypot(x-cx,y-cy); if(r>R*0.93&&r<R*1.07)m[y*W+x]=magw[y*W+x];}
  const peaks=[];
  for(let it=0;it<2*K+6;it++){
    let best=0,bi=-1; for(let i=0;i<W*H;i++)if(m[i]>best){best=m[i];bi=i;}
    if(bi<0||best<=0)break;
    const py=Math.floor(bi/W), px=bi%W;
    // centroide sub-pixel 5x5 sobre magw
    let sw=0,sx=0,sy=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const yy=py+dy,xx=px+dx;if(yy<0||yy>=H||xx<0||xx>=W)continue;const v=magw[yy*W+xx];sw+=v;sx+=v*xx;sy+=v*yy;}
    peaks.push([sx/sw-cx, sy/sw-cy]);
    for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++){const yy=py+dy,xx=px+dx;if(yy>=0&&yy<H&&xx>=0&&xx<W)m[yy*W+xx]=0;}
  }
  // canonicalizar a semiplano
  return peaks.map(([x,y])=> (y<0||(y===0&&x<0))?[-x,-y]:[x,y]);
}

function solveAt(det){
  const W0=[]; for(let k=0;k<K;k++)W0.push([R*Math.cos(Math.PI*k/K), R*Math.sin(Math.PI*k/K)]);
  let pairs=[];
  for(const w of W0){
    let bd=1e9, bestd=null;
    for(const d of det){
      const sgn=(d[0]*w[0]+d[1]*w[1])<0?-1:1;
      const dx=sgn*d[0]-w[0], dy=sgn*d[1]-w[1], dd=dx*dx+dy*dy;
      if(dd<bd){bd=dd; bestd=[sgn*d[0],sgn*d[1]];}
    }
    if(bestd && Math.sqrt(bd)<=7) pairs.push([w,bestd]);
  }
  if(pairs.length<4) return null;
  function lstsq(pairs){
    // Dm = Wm A  -> A = (Wm^T Wm)^-1 Wm^T Dm  (2x2)
    let a=0,b=0,c=0, d0=0,d1=0,e0=0,e1=0; // Wm^T Wm = [[a,b],[b,c]]; Wm^T Dm cols
    for(const [w,dd] of pairs){a+=w[0]*w[0];b+=w[0]*w[1];c+=w[1]*w[1];d0+=w[0]*dd[0];d1+=w[1]*dd[0];e0+=w[0]*dd[1];e1+=w[1]*dd[1];}
    const det2=a*c-b*b; const ia=c/det2, ib=-b/det2, ic=a/det2;
    // A col0 = inv * [d0,d1]; col1 = inv * [e0,e1]
    const A00=ia*d0+ib*d1, A10=ib*d0+ic*d1, A01=ia*e0+ib*e1, A11=ib*e0+ic*e1;
    return [[A00,A01],[A10,A11]]; // A (2x2): fila i col j
  }
  let A=lstsq(pairs);
  for(let round=0;round<2;round++){
    const res=pairs.map(([w,dd])=>{const p0=w[0]*A[0][0]+w[1]*A[1][0], p1=w[0]*A[0][1]+w[1]*A[1][1]; return Math.hypot(p0-dd[0],p1-dd[1]);});
    const med=[...res].sort((x,y)=>x-y)[Math.floor(res.length/2)];
    const thr=Math.max(2.0,1.5*med);
    const kept=pairs.filter((_,i)=>res[i]<thr);
    if(kept.length<4||kept.length===pairs.length)break; pairs=kept; A=lstsq(pairs);
  }
  // A^T
  return [[A[0][0],A[1][0]],[A[0][1],A[1][1]]];
}

// warp: out(X,Y)=src(M*(X,Y)+t), bilineal. M=[[m00,m01],[m10,m11]]
function warp(a, M, tx=0, ty=0){
  const out=new Uint8ClampedArray(W*H*4);
  for(let Y=0;Y<H;Y++)for(let X=0;X<W;X++){
    const u=M[0][0]*X+M[0][1]*Y+tx, v=M[1][0]*X+M[1][1]*Y+ty, ix=Math.floor(u), iy=Math.floor(v), d=(Y*W+X)*4;
    if(ix<0||iy<0||ix>=W-1||iy>=H-1){out[d+3]=255;continue;}
    const fx=u-ix, fy=v-iy, p=(iy*W+ix)*4;
    for(let c=0;c<4;c++)out[d+c]=Math.round(a[p+c]*(1-fx)*(1-fy)+a[p+4+c]*fx*(1-fy)+a[p+W*4+c]*(1-fx)*fy+a[p+W*4+4+c]*fx*fy);
    out[d+3]=255;
  }
  return out;
}
function inv2(A){const det=A[0][0]*A[1][1]-A[0][1]*A[1][0];return [[A[1][1]/det,-A[0][1]/det],[-A[1][0]/det,A[0][0]/det]];}

// registro completo: devuelve imagen corregida (o null)
function registerCorrect(received){
  const det=detectPeaks(luminance(received));
  const At=solveAt(det); if(!At)return null;
  const A=[[At[0][0],At[1][0]],[At[0][1],At[1][1]]]; // (A^T)^T
  return warp(received, inv2(A));
}


// ---------- API de alto nivel para el lab (usa tu SyncCodec) ----------
function matJS(sx,sy,rot){var t=rot*Math.PI/180,c=Math.cos(t),s=Math.sin(t);return [[c*sx,-s*sy],[s*sx,c*sy]];}
// mop-up: tras el registro FM queda <~0.3% y <~0.3deg; barrido corto para cerrar
function extractResid(a){
  var C=(typeof SyncCodec!=='undefined')?SyncCodec:(self.SyncCodec||globalThis.SyncCodec);
  try{return C.extract(a);}catch(e){}
  for(var sx=0.9965;sx<=1.0036;sx+=0.00175)for(var sy=0.9965;sy<=1.0036;sy+=0.00175)
    for(var ri=0;ri<3;ri++){var rot=[-0.3,0,0.3][ri];
      for(var tx=-2;tx<=2;tx++)for(var ty=-2;ty<=2;ty++){
        try{return C.extract(warp(a,matJS(sx,sy,rot),tx,ty));}catch(e){}
      }}
  return null;
}
var FMStego={
  erode:function(mask,r){var out=new Uint8Array(mask.length);for(var y=0;y<512;y++)for(var x=0;x<512;x++){if(!mask[y*512+x]){out[y*512+x]=0;continue;}var keep=255;for(var dy=-r;dy<=r&&keep;dy++){for(var dx=-r;dx<=r;dx++){var yy=y+dy,xx=x+dx;if(yy<0||yy>=512||xx<0||xx>=512||!mask[yy*512+xx]){keep=0;break;}}}out[y*512+x]=keep;}return out;},

  diag:function(rgba){try{var d=detectPeaks(luminance(rgba));var At=solveAt(d);if(!At)return 'picos:'+d.length+' registro:NO';var A=[[At[0][0],At[1][0]],[At[0][1],At[1][1]]];var sx=Math.hypot(A[0][0],A[1][0]),sy=Math.hypot(A[0][1],A[1][1]),rot=Math.atan2(A[1][0],A[0][0])*180/Math.PI;return 'picos:'+d.length+' sx:'+sx.toFixed(3)+' sy:'+sy.toFixed(3)+' rot:'+rot.toFixed(2);}catch(e){return 'diag-err';}},

  // añade el template de sincronización (perceptual) a una imagen 512x512 RGBA ya con QIM
  addTemplate:addTemplate,
  // registra (recupera el afín) y corrige una imagen 512x512 recibida
  registerCorrect:registerCorrect,
  // registro + extracción QIM. Devuelve el paquete parseado o null.
  decode:function(rgba){ var corr=registerCorrect(rgba); return corr?extractResid(corr):null; },
  warp:warp, matJS:matJS, R:R, K:K, T:T
};
(typeof self!=='undefined'?self:globalThis).FMStego=FMStego;

})();

