
// Experimental erasure fallback for the existing L5B1 wire format.
// Uses public fields, convolution equations and CRC equations, not passwords
// or expected plaintext. Requires full rank and >=32 consistent redundant
// observed equations. CRC participates in reconstruction; only AES-GCM
// authenticates the assembled message. Creation also compares exact packets.
(function(root){'use strict';
const C=SyncCodec,N=560,ROWS=1132,bit=i=>1n<<BigInt(i),coeff=[];const fixed=[];
const bytes=[...[...new TextEncoder().encode('L5B1')].map((v,i)=>[i,v]),[12,0],[13,1],[14,48],[15,0],[16,48],[17,0],[19,5],[21,0],[23,0],[24,0]];
for(const [byte,value] of bytes)for(let j=0;j<8;j++)fixed.push([bit(byte*8+j),(value>>>(7-j))&1]);
for(let j=0;j<5;j++)fixed.push([bit(18*8+j),0]);for(let j=0;j<2;j++)fixed.push([bit(22*8+j),0]);
const zero=new Uint8Array(66),base=C.crc32(zero),crcRows=Array.from({length:32},(_,j)=>[bit(528+j),(base>>>(Math.floor(j/8)*8+7-j%8))&1]);
for(let i=0;i<528;i++){zero[i>>>3]=1<<(7-(i&7));const delta=C.crc32(zero)^base;zero[i>>>3]=0;for(let j=0;j<32;j++)if((delta>>>(Math.floor(j/8)*8+7-j%8))&1)crcRows[j][0]|=bit(i);}
fixed.push(...crcRows);
for(let i=0;i<566;i++)for(const poly of [0o171,0o133]){let m=0n;for(let t=0;t<7;t++)if((poly>>>t)&1){const k=i-t;if(k>=0&&k<N)m^=bit(k);}coeff.push(m);}
function solve(costs,counts,hint,context){const observed=[];for(let i=0;i<ROWS;i++)if(counts[i])observed.push({i,value:costs[2*i+1]<costs[2*i]?1:0,confidence:Math.abs(costs[2*i]-costs[2*i+1])/counts[i]});
let known=null;if(context&&/^[0-9a-f]{16}$/i.test(context.group||'')&&Number.isInteger(context.total)&&context.total>=45&&context.total<=204){const group=Uint8Array.from(context.group.match(/../g),x=>parseInt(x,16)),seen=new Set(Array.isArray(context.indices)?context.indices.filter(x=>Number.isInteger(x)&&x>=0&&x<5):[]),indices=Array.from({length:5},(_,i)=>i).filter(i=>!seen.has(i));if(indices.length)known={group,total:context.total,indices};}
const hypotheses=known?known.indices.map(index=>({index,length:Math.min(Math.ceil(known.total/5),known.total-index*Math.ceil(known.total/5))})): [null];
for(const hypothesis of hypotheses){const lengths=hypothesis?[hypothesis.length]:[0,...new Set([hint,40,41].filter(n=>Number.isInteger(n)&&n>=1&&n<=41))];for(const length of lengths)for(const threshold of [.85,.7,.55,.4,.25,.1,0]){const basis=new Array(N),rhs=new Uint8Array(N);let rank=0,checks=0,failed=false,used=0;function add(mask,value,isObserved){for(let p=0;p<N&&mask;p++)if((mask&bit(p))!==0n){if(basis[p]!==undefined){mask^=basis[p];value^=rhs[p];}else{basis[p]=mask;rhs[p]=value;rank++;return;}}if(value)failed=true;else if(isObserved)checks++;}
for(const [mask,value] of fixed)add(mask,value,false);
if(known){for(let i=0;i<8;i++)for(let j=0;j<8;j++)add(bit((4+i)*8+j),(known.group[i]>>>(7-j))&1,false);for(let j=0;j<16;j++)add(bit(20*8+j),(known.total>>>(15-j))&1,false);for(let j=0;j<8;j++)add(bit(18*8+j),(hypothesis.index>>>(7-j))&1,false);}
if(length){for(let j=0;j<8;j++)add(bit(22*8+j),(length>>>(7-j))&1,false);for(let i=(25+length)*8;i<528;i++)add(bit(i),0,false);}
for(const o of observed)if(o.confidence>=threshold){add(coeff[o.i],o.value,true);used++;if(failed)break;}
if(failed||rank!==N||checks<32)continue;
const result=new Uint8Array(70);let assignment=0n;for(let p=N-1;p>=0;p--){let others=basis[p]&assignment,v=rhs[p];while(others){others&=others-1n;v^=1;}if(v){assignment|=bit(p);result[p>>>3]|=1<<(7-(p&7));}}
try{return {...C.parsePacket(result),sparse:true,strongObservations:used,redundantChecks:checks,confidenceThreshold:threshold};}catch{}
}}throw Error('No hay suficientes ecuaciones coherentes para recuperar el paquete.');}
root.SyncErasure={solve};})(globalThis);

