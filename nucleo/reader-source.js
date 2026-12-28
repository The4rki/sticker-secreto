
(function(root){
'use strict';
const Math=root.Math,Number=root.Number;
function topCandidates(limit){const heap=[];let order=0;const compare=(a,b)=>a.value===b.value?a.order-b.order:a.value-b.value;return {offer(item){item.order=order++;if(heap.length<limit){let i=heap.length;heap.push(item);while(i){const p=(i-1)>>>1;if(compare(heap[p],item)>=0)break;heap[i]=heap[p];i=p;}heap[i]=item;return;}if(compare(item,heap[0])>=0)return;let i=0;for(;;){let child=i*2+1;if(child>=heap.length)break;if(child+1<heap.length&&compare(heap[child+1],heap[child])>0)child++;if(compare(item,heap[child])>=0)break;heap[i]=heap[child];i=child;}heap[i]=item;},sorted:()=>heap.slice().sort(compare),size:()=>heap.length};}
const G=SyncGeometry,C=SyncCodec,pilots=G.getPilots(),blocks=G.getBlocks(),CODE=1132;
// Public L5B1 envelope fields only; group, inner index, encrypted data and CRC stay unknown.
const headerBytes=new TextEncoder().encode('L5B1'),headerCode=[],known=new Uint8Array(144),bits=new Uint8Array(144);
let state=0;function parity(n){n^=n>>>4;n^=n>>>2;n^=n>>>1;return n&1;}
for(let i=0;i<32;i++){bits[i]=(headerBytes[i>>>3]>>>(7-(i&7)))&1;known[i]=1;}
// Public format constants: index 0, count 1, total high byte 0, reserved 0.
for(const [byte,value] of [[12,0],[13,1],[15,0],[17,0]])for(let bit=0;bit<8;bit++){known[byte*8+bit]=1;bits[byte*8+bit]=(value>>>(7-bit))&1;}
// The fixed transport length 48 has the leading binary bits 001.
for(const byte of [14,16])for(let bit=0;bit<3;bit++){known[byte*8+bit]=1;bits[byte*8+bit]=bit===2?1:0;}
let knownState=63;
for(let i=0;i<bits.length;i++){const reg=(state<<1)|bits[i],mask=(knownState<<1)|known[i];if((mask&127)===127){headerCode.push({index:2*i,bit:parity(reg&0o171)},{index:2*i+1,bit:parity(reg&0o133)});}state=reg&63;knownState=mask&63;}
function decode(a){const values=[],starts=[];for(let k=0;k<CODE*3;k++){const start=blocks[k];let safe=true;for(let y=0;y<8&&safe;y++)for(let x=0;x<8;x++)if(a[start+(y*512+x)*4+3]<250){safe=false;break;}if(safe){values.push(G.coefficient(a,start));starts.push(k%CODE);}}
 if(values.length<600)throw Error('Quedan pocos bloques utilizables.');
 const counts=new Uint16Array(CODE);for(const i of starts)counts[i]++;
 for(const step of [56,80,112,40,28]){const costs=new Float64Array(CODE*2);for(let k=0;k<values.length;k++)for(let bit=0;bit<2;bit++){const e=(values[k]-G.nearest(values[k],step,bit))/step;costs[starts[k]*2+bit]+=e*e;}const decoded=G.viterbi(costs);try{return {...C.parsePacket(decoded),step,retained:values.length}}catch{}if(root.SyncErasure)try{return {...root.SyncErasure.solve(costs,counts,decoded[22],context),step,retained:values.length}}catch{}}
 throw Error('No hay un paquete válido con los bloques supervivientes.');
}
function planes(a){const g=new Float64Array(512*512),alpha=new Uint8Array(512*512);for(let i=0;i<g.length;i++){g[i]=.299*a[i*4]+.587*a[i*4+1]+.114*a[i*4+2];alpha[i]=a[i*4+3];}return {g,alpha};}
function score(image,p,headerStep=80){const [sx,sy,tx,ty]=p,{g,alpha}=image;const sums=[0,0,0,0],counts=[0,0,0,0],cached=image.lastP===p,values=cached?image.lastValues:new Float64Array(pilots.length+3*headerCode.length).fill(NaN);image.lastP=p;image.lastValues=values;let n=0,headers=0;for(let i=0;i<pilots.length+3*headerCode.length;i++){const isPilot=i<pilots.length,h=i-pilots.length,entry=isPilot?null:headerCode[h%headerCode.length],bit=isPilot?G.pilotBit(i):entry.bit,step=isPilot?80:headerStep,start=isPilot?pilots[i]:blocks[Math.floor(h/headerCode.length)*CODE+entry.index];const origin=start/4,bx=origin%512,by=Math.floor(origin/512);let d=0,safe=true;
 if(cached){d=values[i];safe=Number.isFinite(d);}else{for(let y=0;y<8&&safe;y++)for(let x=0;x<8;x++){const u=sx*(bx+x)+tx,v=sy*(by+y)+ty,ix=Math.floor(u),iy=Math.floor(v);if(ix<0||iy<0||ix>=511||iy>=511){safe=false;break;}const j=iy*512+ix;if(alpha[j]<250||alpha[j+1]<250||alpha[j+512]<250||alpha[j+513]<250){safe=false;break;}const fx=u-ix,fy=v-iy;d+=(g[j]*(1-fx)*(1-fy)+g[j+1]*fx*(1-fy)+g[j+512]*(1-fx)*fy+g[j+513]*fx*fy)*G.basis[y*8+x];}if(safe)values[i]=d;}
 if(safe){const correct=(d-G.nearest(d,step,bit))/step,wrong=(d-G.nearest(d,step,1-bit))/step,index=(isPilot?0:2)+bit;sums[index]+=correct*correct-wrong*wrong;counts[index]++;if(isPilot)n++;else headers++;}}
 const valid=n>=25&&headers>=35&&counts.every(c=>c>=8);return {value:!valid?Infinity:sums.reduce((sum,v,i)=>sum+v/counts[i],0)/4,pilots:n,headers};
}
function cubic(t){t=Math.abs(t);return t<=1?1.5*t*t*t-2.5*t*t+1:t<2?-.5*t*t*t+2.5*t*t-4*t+2:0;}
function warpJS(a,p){const [sx,sy,tx,ty]=p,out=new Uint8ClampedArray(a.length);for(let y=0;y<512;y++)for(let x=0;x<512;x++){const u=sx*x+tx,v=sy*y+ty,ix=Math.floor(u),iy=Math.floor(v),dest=(y*512+x)*4;if(ix<1||iy<1||ix>509||iy>509)continue;let safe=true;for(let yy=-1;yy<=2;yy++)for(let xx=-1;xx<=2;xx++){const j=((iy+yy)*512+ix+xx)*4;if(a[j+3]<250)safe=false;}
 for(let c=0;c<3;c++){let sum=0;for(let yy=-1;yy<=2;yy++)for(let xx=-1;xx<=2;xx++)sum+=a[((iy+yy)*512+ix+xx)*4+c]*cubic(u-ix-xx)*cubic(v-iy-yy);out[dest+c]=sum;}out[dest+3]=safe?255:0;}return out;}
function warpCV(a,p,cv){const [sx,sy,tx,ty]=p;let src,dst,m;try{src=cv.matFromArray(512,512,cv.CV_8UC4,a);dst=new cv.Mat();m=cv.matFromArray(2,3,cv.CV_64F,[sx,0,tx,0,sy,ty]);cv.warpAffine(src,dst,m,new cv.Size(512,512),cv.INTER_CUBIC|cv.WARP_INVERSE_MAP,cv.BORDER_CONSTANT,new cv.Scalar(0,0,0,0));return new Uint8ClampedArray(dst.data);}finally{src?.delete();dst?.delete();m?.delete();}}
async function read(a,progress=()=>{},options={}){
 if(a.length!==512*512*4)throw Error('Se necesitan 512 × 512 píxeles.');
 let maskedPixels=0;if(options.ignoreMarkers){const copy=new Uint8ClampedArray(a);for(let i=0;i<a.length;i+=4){const r=a[i],g=a[i+1],b=a[i+2];if(a[i+3]&&((g>180&&g>r+70&&g>b+40)||(r>180&&b>150&&g<120))){copy[i+3]=0;maskedPixels++;}}a=copy;}
 try{return {...decode(a,options.context),transform:[1,1,0,0],engine:'directo'}}catch{}
 const image=planes(a),candidates=topCandidates(512);let done=0;
 let low=Infinity,high=-Infinity;for(let i=0;i<image.g.length;i++)if(image.alpha[i]>=250){low=Math.min(low,image.g[i]);high=Math.max(high,image.g[i]);}if(!Number.isFinite(low)||high-low<.01)throw Error('No queda una señal opaca con variación suficiente para buscar referencias.');
 // Generic bounded scan; no reference image, known message or saved transform is used.
 for(let si=0;si<=24;si++){const s=.94+si*.005;for(let tx=-16;tx<=16;tx+=2)for(let ty=-16;ty<=16;ty+=2){const p=[s,s,tx,ty];for(const headerStep of [56,80,112]){const q=score(image,p,headerStep);candidates.offer({p,headerStep,...q});}}progress(++done,25,'búsqueda de escala ampliada');await new Promise(r=>setTimeout(r,0));}
 const rank=candidates.sorted();if(!Number.isFinite(rank[0]?.value))throw Error('No quedan suficientes referencias utilizables: se requieren 25 pilotos, 35 observaciones de formato y ambas clases de bits. '+(maskedPixels?'El filtro descartó '+maskedPixels+' píxeles.':'Puede haberse eliminado demasiada señal.'));const refined=[];
 for(let k=0;k<40;k++){let {p,value,headerStep}=rank[k];for(const [ds,dt] of [[.003,.5],[.001,.25],[.00025,.0625]])for(let it=0;it<8;it++){let changed=false;for(let axis=0;axis<6;axis++){let best=p,bv=value;for(const sign of [-1,1]){const q=p.slice();if(axis<4)q[axis]+=sign*(axis<2?ds:dt);else{q[axis-4]+=sign*ds;q[axis-2]-=256*sign*ds;}const v=score(image,q,headerStep).value;if(v<bv){best=q;bv=v;}}if(best!==p){p=best;value=bv;changed=true;}}if(!changed)break;}refined.push({p,value,headerStep});if(k%4===0){progress(k+1,128,'refinamiento');await new Promise(r=>setTimeout(r,0));}}
 refined.sort((a,b)=>a.value-b.value);
 for(let i=0;i<refined.length;i++){const p=refined[i].p;for(const engine of options.cv?['OpenCV','JS']:['JS']){const warped=engine==='OpenCV'?warpCV(a,p,options.cv):warpJS(a,p);try{return {...decode(warped,options.context),transform:p,engine,pilotScore:refined[i].value,pilots:score(image,p,refined[i].headerStep).pilots,attempts:i+1}}catch{}}if(i%4===0){progress(i+1,refined.length,'validación');await new Promise(r=>setTimeout(r,0));}}
 throw Error('No se recuperó un paquete válido. Búsqueda inicial: escalas 0,90–1,30 y desplazamientos ±80 px. '+(maskedPixels?'Se descartaron '+maskedPixels+' píxeles por el filtro experimental de trazos. ':'')+'Puede faltar señal, quedar otra geometría o existir daño no corregible por este lector.');
}
root.CropReader={read,decode,warpJS,warpCV};
root.SyncScoring={planes,score};
root.SyncSearchCandidates=topCandidates;
})(globalThis);

