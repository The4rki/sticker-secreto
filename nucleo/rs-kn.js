
(function(root){
'use strict';
// Reemplaza SyncCodec.split/join/collect con código de borrado Reed-Solomon (GF256) k-de-n.
// Mantiene EXACTO el envoltorio de paquete (parsePacket, QIM y sincronización intactos):
// presenta 5 fragmentos de igual longitud con total=5*shardLen; parsePacket los acepta como
// "5 trozos iguales", pero su contenido es RS sistemático (k datos + (5-k) paridad).
// Mensaje corto -> más paridad (k menor) automáticamente. Cualquier k de 5 reconstruye.
const C=root.SyncCodec; if(!C){throw Error('SyncCodec no cargado antes de rs-kn.js');}
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const COUNT=5, MAGIC=enc.encode('L5B1'), crc32=C.crc32, parsePacket=C.parsePacket;
const subtle=root.crypto.subtle;

// ---------- GF(256), poly 0x11d ----------
const EXP=new Uint8Array(512), LOG=new Uint8Array(256);
(function(){let x=1;for(let i=0;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&0x100)x^=0x11d;}for(let i=255;i<512;i++)EXP[i]=EXP[i-255];})();
function mul(a,b){return (a===0||b===0)?0:EXP[LOG[a]+LOG[b]];}
function div(a,b){return a===0?0:EXP[(LOG[a]-LOG[b]+255)%255];}

// matriz de decodificación: fila por fragmento recibido segun su indice
function rowFor(index,k){
  const row=new Uint8Array(k);
  if(index<k){row[index]=1;}                       // shard de datos: fila identidad
  else{const xr=k+(index-k); for(let j=0;j<k;j++)row[j]=div(1, xr^j);}  // paridad: Cauchy 1/(x_r ^ y_j)
  return row;
}
function parityRow(r,k){const xr=k+r,row=new Uint8Array(k);for(let j=0;j<k;j++)row[j]=div(1,xr^j);return row;}

// invertir matriz kxk en GF256 (Gauss-Jordan)
function invert(M,k){
  const A=M.map(r=>Uint8Array.from(r)), I=[];
  for(let i=0;i<k;i++){I.push(new Uint8Array(k));I[i][i]=1;}
  for(let col=0;col<k;col++){
    let piv=col; while(piv<k&&A[piv][col]===0)piv++; if(piv===k)throw Error('matriz singular');
    if(piv!==col){[A[piv],A[col]]=[A[col],A[piv]];[I[piv],I[col]]=[I[col],I[piv]];}
    const inv=div(1,A[col][col]);
    for(let j=0;j<k;j++){A[col][j]=mul(A[col][j],inv);I[col][j]=mul(I[col][j],inv);}
    for(let r=0;r<k;r++){if(r===col)continue;const f=A[r][col];if(!f)continue;
      for(let j=0;j<k;j++){A[r][j]^=mul(f,A[col][j]);I[r][j]^=mul(f,I[col][j]);}}
  }
  return I;
}

// ---------- cripto (idéntica en forma a la del códec) ----------
async function key(password,salt,usage){
  const k=await subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  return subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,[usage]);
}
function aad(group){const p=enc.encode('LongSync/v1/5'),o=new Uint8Array(p.length+group.length);o.set(p);o.set(group,p.length);return o;}

const MAX_PAYLOAD=39;           // bytes utiles por shard (shardLen-1, y shardLen<=40)
const MAX_MESSAGE=140;          // tope conservador para dejar margen de paridad

function buildPacket(group,index,shardLen,data){
  const p=new Uint8Array(70),v=new DataView(p.buffer);
  p.set(MAGIC); p.set(group,4); p[12]=0;p[13]=1;v.setUint16(14,48,true);p[16]=48;p[17]=0;
  p[18]=index;p[19]=COUNT;v.setUint16(20,COUNT*shardLen,true);p[22]=shardLen;p[23]=0;p[24]=0;
  p.set(data,25);                                   // data = shardLen bytes
  v.setUint32(66,crc32(p.subarray(0,66)),true);
  return p;
}

async function split(message,password){
  const plain=enc.encode(message); if(!message.trim())throw Error('Escribe un mensaje.');
  if(plain.length>MAX_MESSAGE)throw Error('Con código de borrado el máximo es '+MAX_MESSAGE+' bytes UTF-8.');
  if([...password].length<12)throw Error('Usa una contraseña de al menos 12 caracteres.');
  const group=root.crypto.getRandomValues(new Uint8Array(8)),salt=root.crypto.getRandomValues(new Uint8Array(16)),iv=root.crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(group)},await key(password,salt,'encrypt'),plain));
  const realBlob=new Uint8Array(28+ct.length); realBlob.set(salt);realBlob.set(iv,16);realBlob.set(ct,28);
  // effBlob = [len16 realBlob] + realBlob
  const effBlob=new Uint8Array(2+realBlob.length); new DataView(effBlob.buffer).setUint16(0,realBlob.length,true); effBlob.set(realBlob,2);
  // elegir k mínimo (más paridad) con payloadLen<=MAX_PAYLOAD
  let k=Math.max(1,Math.ceil(effBlob.length/MAX_PAYLOAD)); if(k>COUNT)throw Error('Mensaje demasiado largo.');
  let payloadLen=Math.ceil(effBlob.length/k); if(payloadLen<8)payloadLen=8;       // shardLen>=9 para total>=45
  const shardLen=payloadLen+1;
  const padded=new Uint8Array(k*payloadLen); padded.set(effBlob);
  // data shards
  const D=[]; for(let j=0;j<k;j++)D.push(padded.subarray(j*payloadLen,(j+1)*payloadLen));
  // paridad RS (Cauchy)
  const shards=[]; for(let j=0;j<k;j++)shards.push(D[j]);
  for(let r=0;r<COUNT-k;r++){const row=parityRow(r,k),P=new Uint8Array(payloadLen);
    for(let b=0;b<payloadLen;b++){let acc=0;for(let j=0;j<k;j++)acc^=mul(row[j],D[j][b]);P[b]=acc;}shards.push(P);}
  // empaquetar: data = [k] + shardPayload
  const packets=[]; for(let i=0;i<COUNT;i++){const data=new Uint8Array(shardLen);data[0]=k;data.set(shards[i],1);packets.push(buildPacket(group,i,shardLen,data));}
  return packets;
}

function collect(packets){
  const parsed=packets.map(parsePacket);
  if(!parsed.length)return {received:0,missing:[1,2,3,4,5],parts:[],group:null,total:null};
  const group=parsed[0].group,total=parsed[0].total,map=new Map();
  for(const p of parsed){ if(p.group!==group||p.total!==total)throw Error('Hay fragmentos de mensajes diferentes. Borra la selección y carga un solo conjunto.');
    if(!map.has(p.index))map.set(p.index,p); }
  const parts=Array.from(map.values()).sort((a,b)=>a.index-b.index);
  const k=parts.length?parts[0].data[0]:5;
  const received=parts.length, complete=received>=k;
  // "missing" vacío cuando ya hay suficientes (k de 5); si faltan, cuántos más
  const missing=complete?[]:['faltan '+(k-received)+' de cualquier fragmento (hay '+received+', se necesitan '+k+')'];
  return {received,missing,parts,group,total,k,complete};
}

async function join(packets,password){
  const r=collect(packets);
  if(!r.complete)throw Error('Aún no hay suficientes fragmentos: '+r.received+' recibidos, se necesitan '+r.k+' (de 5).');
  if(!password)throw Error('Introduce la contraseña.');
  const k=r.k, shardLen=r.parts[0].data.length, payloadLen=shardLen-1;
  const use=r.parts.slice(0,k);                       // cualquier k
  const M=use.map(p=>rowFor(p.index,k)); const Minv=invert(M,k);
  const recv=use.map(p=>p.data.subarray(1));          // shardPayload
  // D = Minv * recv (por byte)
  const padded=new Uint8Array(k*payloadLen);
  for(let j=0;j<k;j++)for(let b=0;b<payloadLen;b++){let acc=0;for(let t=0;t<k;t++)acc^=mul(Minv[j][t],recv[t][b]);padded[j*payloadLen+b]=acc;}
  const realLen=new DataView(padded.buffer,padded.byteOffset,2).getUint16(0,true);
  const realBlob=padded.subarray(2,2+realLen);
  const salt=realBlob.slice(0,16),iv=realBlob.slice(16,28),ct=realBlob.slice(28);
  const group=r.parts[0].packet.slice(4,12);
  try{return dec.decode(await subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(group)},await key(password,salt,'decrypt'),ct));}
  catch(e){throw Error('Contraseña incorrecta o faltan/alteran fragmentos.');}
}

C.split=split; C.join=join; C.collect=collect; C.MAX_MESSAGE=MAX_MESSAGE; C._rsKofN=true;
})(typeof self!=='undefined'?self:globalThis);

