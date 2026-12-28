
(function(root){
  'use strict';
  const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  const MAX_MESSAGE=160, COUNT=5, PACKET=70, DATA=41;
  const STEPS=[28,40,56,80,112], BITS=PACKET*8+6, CODE=BITS*2, REPEATS=3;
  const MAGIC=enc.encode('L5B1');
  const basis=new Float64Array(64);
  for(let y=0;y<8;y++)for(let x=0;x<8;x++)basis[y*8+x]=.25*(Math.cos((2*x+1)*Math.PI/16)*Math.cos((2*y+1)*2*Math.PI/16)-Math.cos((2*x+1)*2*Math.PI/16)*Math.cos((2*y+1)*Math.PI/16));
  let blocks=[],pilots=[];
  function selectBlocks(rgba){
    if(blocks.length)return blocks.length;
    for(let y=16;y<496;y+=8)for(let x=16;x<496;x+=8)blocks.push((y*512+x)*4);
    let seed=0x7139a2f5;
    for(let i=blocks.length-1;i>0;i--){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const j=(seed>>>0)%(i+1);[blocks[i],blocks[j]]=[blocks[j],blocks[i]];}
    pilots=blocks.splice(0,128);return blocks.length;
  }
  function pilotBit(i){let n=(i+1)*0x45d9f3b;n^=n>>>16;return n&1;}
  function prepareRegion(mask,margin=4){
    if(mask.length!==512*512||!Number.isInteger(margin)||margin<0||margin>16)throw Error('Máscara o margen no válido.');
    selectBlocks();const allowed=new Set();
    for(const start of [...blocks,...pilots]){const origin=start/4,x=origin%512,y=Math.floor(origin/512);let safe=x>=margin&&y>=margin&&x+8+margin<=512&&y+8+margin<=512;
      for(let dy=-margin;dy<8+margin&&safe;dy++)for(let dx=-margin;dx<8+margin;dx++)if(!mask[(y+dy)*512+x+dx]){safe=false;break;}
      if(safe)allowed.add(start);
    }
    return {allowed,payload:blocks.slice(0,CODE*REPEATS).filter(x=>allowed.has(x)).length,pilots:pilots.filter(x=>allowed.has(x)).length,margin};
  }
  function stampPilots(output,region){
    selectBlocks(output);
    for(let i=0;i<pilots.length;i++){
      const start=pilots[i];if(region&&!region.allowed.has(start))continue;const target=nearest(coefficient(output,start),80,pilotBit(i));
      for(let iter=0;iter<8;iter++){
        const error=target-coefficient(output,start);if(Math.abs(error)<1.2)break;
        for(let y=0;y<8;y++)for(let x=0;x<8;x++){const p=start+(y*512+x)*4,delta=error*basis[y*8+x]/2;for(let c=0;c<3;c++)output[p+c]=Math.max(0,Math.min(255,Math.round(output[p+c]+delta)));}
      }
    }
    return output;
  }
  function crc32(b){let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
  function parity(n){n^=n>>>4;n^=n>>>2;n^=n>>>1;return n&1;}
  function convolution(packet){const out=new Uint8Array(CODE);let state=0;
    for(let i=0;i<BITS;i++){const bit=i<PACKET*8?(packet[i>>>3]>>>(7-(i&7)))&1:0;const reg=(state<<1)|bit;out[2*i]=parity(reg&0o171);out[2*i+1]=parity(reg&0o133);state=reg&63;}return out;}
  function viterbi(costs){let old=new Float64Array(64).fill(Infinity);old[0]=0;const paths=new Uint8Array(BITS*64);
    for(let i=0;i<BITS;i++){const next=new Float64Array(64).fill(Infinity);
      for(let state=0;state<64;state++)if(Number.isFinite(old[state]))for(let bit=0;bit<2;bit++){
        const reg=(state<<1)|bit,s=reg&63;const score=old[state]+costs[(i*2)*2+parity(reg&0o171)]+costs[(i*2+1)*2+parity(reg&0o133)];
        if(score<next[s]){next[s]=score;paths[i*64+s]=state;}}
      old=next;
    }
    let state=0;const packet=new Uint8Array(PACKET);
    for(let i=BITS-1;i>=0;i--){if(i<PACKET*8)packet[i>>>3]|=(state&1)<<(7-(i&7));state=paths[i*64+state];}return packet;
  }
  function parsePacket(packet){
    if(packet.length!==PACKET||!MAGIC.every((v,i)=>packet[i]===v))throw Error('No se detectó un fragmento válido del modo largo.');
    const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
    if(v.getUint32(66,true)!==crc32(packet.subarray(0,66)))throw Error('El fragmento está dañado.');
    // Fixed transport envelope keeps synchronization geometry unchanged.
    if(packet[12]!==0||packet[13]!==1||v.getUint16(14,true)!==48||packet[16]!==48||packet[17]!==0)throw Error('Envoltura de fragmento no compatible.');
    const index=packet[18],total=v.getUint16(20,true),length=packet[22],width=Math.ceil(total/COUNT);
    if(packet[19]!==COUNT||index>=COUNT||total<45||total>MAX_MESSAGE+44||packet[23]!==0||packet[24]!==0||length!==Math.min(width,total-index*width)||length<1||length>DATA)throw Error('Formato de fragmento largo no compatible.');
    for(let i=25+length;i<66;i++)if(packet[i]!==0)throw Error('Relleno de fragmento no válido.');
    const group=Array.from(packet.slice(4,12),x=>x.toString(16).padStart(2,'0')).join('');
    return {group,index,total,data:packet.slice(25,25+length),packet:new Uint8Array(packet)};
  }
  async function key(password,salt,usage){
    if(!root.crypto?.subtle)throw Error('El cifrado necesita HTTPS o una copia local compatible.');
    const k=await root.crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
    return root.crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,[usage]);
  }
  function aad(group){const prefix=enc.encode('LongSync/v1/5');const out=new Uint8Array(prefix.length+group.length);out.set(prefix);out.set(group,prefix.length);return out;}
  async function split(message,password){
    const plain=enc.encode(message);if(!message.trim())throw Error('Escribe un mensaje.');if(plain.length>MAX_MESSAGE)throw Error('El modo experimental admite hasta '+MAX_MESSAGE+' bytes UTF-8.');
    if([...password].length<12)throw Error('Usa una contraseña de al menos 12 caracteres.');
    const group=root.crypto.getRandomValues(new Uint8Array(8)),salt=root.crypto.getRandomValues(new Uint8Array(16)),iv=root.crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=new Uint8Array(await root.crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(group)},await key(password,salt,'encrypt'),plain));
    const blob=new Uint8Array(28+ciphertext.length);blob.set(salt);blob.set(iv,16);blob.set(ciphertext,28);const width=Math.ceil(blob.length/COUNT);
    return Array.from({length:COUNT},(_,index)=>{const p=new Uint8Array(PACKET),v=new DataView(p.buffer);p.set(MAGIC);p.set(group,4);p[12]=0;p[13]=1;v.setUint16(14,48,true);p[16]=48;p[18]=index;p[19]=COUNT;v.setUint16(20,blob.length,true);const part=blob.slice(index*width,(index+1)*width);p[22]=part.length;p.set(part,25);v.setUint32(66,crc32(p.subarray(0,66)),true);return p;});
  }
  function collect(packets){
    const parsed=packets.map(parsePacket);if(!parsed.length)return {received:0,missing:[1,2,3,4,5],parts:[],group:null};
    const group=parsed[0].group,total=parsed[0].total,parts=new Map();
    for(const p of parsed){if(p.group!==group||p.total!==total)throw Error('Hay fragmentos de mensajes diferentes. Borra la selección y carga un solo conjunto.');if(parts.has(p.index)){if(!p.packet.every((v,i)=>v===parts.get(p.index).packet[i]))throw Error('Hay dos versiones diferentes del mismo fragmento.');}else parts.set(p.index,p);}
    return {received:parts.size,missing:Array.from({length:COUNT},(_,i)=>i).filter(i=>!parts.has(i)).map(i=>i+1),parts:Array.from(parts.values()).sort((a,b)=>a.index-b.index),group,total};
  }
  async function join(packets,password){const result=collect(packets);if(result.missing.length)throw Error('Faltan los fragmentos '+result.missing.join(', ')+'. Se necesitan los cinco fragmentos diferentes.');if(!password)throw Error('Introduce la contraseña.');
    const blob=new Uint8Array(result.total);let offset=0;for(const p of result.parts){blob.set(p.data,offset);offset+=p.data.length;}
    const group=result.parts[0].packet.slice(4,12);const k=await key(password,blob.slice(0,16),'decrypt');
    try{return dec.decode(await root.crypto.subtle.decrypt({name:'AES-GCM',iv:blob.slice(16,28),additionalData:aad(group)},k,blob.slice(28)));}catch{throw Error('Contraseña incorrecta o contenido alterado.');}}
  function checkImage(rgba){if(rgba.length!==512*512*4)throw Error('El modo experimental necesita imÃ¡genes de 512 Ã— 512 pÃ­xeles.');}
  function coefficient(rgba,start){let d=0;for(let y=0;y<8;y++)for(let x=0;x<8;x++){const p=start+(y*512+x)*4;d+=(.299*rgba[p]+.587*rgba[p+1]+.114*rgba[p+2])*basis[y*8+x];}return d;}
  function nearest(d,step,bit){return (2*Math.round((d/step-bit)/2)+bit)*step;}
  function embed(rgba,packet,step=40,region=null){checkImage(rgba);selectBlocks(rgba);parsePacket(packet);if(!STEPS.includes(step))throw Error('Intensidad no compatible.');
    const output=new Uint8ClampedArray(rgba);const code=convolution(packet);

    for(let copy=0;copy<REPEATS;copy++)for(let i=0;i<CODE;i++){
      const start=blocks[copy*CODE+i];if(region&&!region.allowed.has(start))continue;const bit=code[i];const target=nearest(coefficient(output,start),step,bit);
      // Correct rounding and clipping without shifting the chosen lattice point.
      for(let iter=0;iter<8;iter++){
        const error=target-coefficient(output,start);if(Math.abs(error)<1.2)break;
        for(let y=0;y<8;y++)for(let x=0;x<8;x++){const p=start+(y*512+x)*4,delta=error*basis[y*8+x]/2;for(let c=0;c<3;c++)output[p+c]=Math.max(0,Math.min(255,Math.round(output[p+c]+delta)));}
      }
    }
    return stampPilots(output,region);
  }
  function extract(rgba){checkImage(rgba);selectBlocks(rgba);const values=new Float64Array(CODE*REPEATS);for(let i=0;i<values.length;i++)values[i]=coefficient(rgba,blocks[i]);
    for(const step of STEPS){const costs=new Float64Array(CODE*2);
      for(let copy=0;copy<REPEATS;copy++)for(let i=0;i<CODE;i++)for(let bit=0;bit<2;bit++){const d=values[copy*CODE+i],error=(d-nearest(d,step,bit))/step;costs[i*2+bit]+=error*error;}
      const packet=viterbi(costs);try{const parsed=parsePacket(packet);return {...parsed,step};}catch{}
    }
    throw Error('No se pudo recuperar un fragmento válido. Puede haber sido recortado, redimensionado o comprimido demasiado.');
  }
  root.SyncGeometry={basis,nearest,pilotBit,coefficient,viterbi,getBlocks:()=>{selectBlocks();return [...blocks]},getPilots:()=>{selectBlocks();return [...pilots]}};
  root.SyncCodec={split,join,collect,embed,extract,parsePacket,crc32,MAX_MESSAGE,COUNT,STEPS,selectBlocks,prepareRegion};
})(globalThis);

