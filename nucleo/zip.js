
(function(root){'use strict';
root.makeImageZip=async function(entries){const encoder=new TextEncoder(),local=[],central=[];let offset=0,centralSize=0;
 for(const entry of entries){if(!/^[A-Za-z0-9_.-]+$/.test(entry.name))throw Error('Nombre de archivo ZIP no permitido.');const name=encoder.encode(entry.name),data=entry.blob instanceof Uint8Array?entry.blob:new Uint8Array(await entry.blob.arrayBuffer()),crc=SyncCodec.crc32(data),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);local.push(h,data);
 const c=new Uint8Array(46+name.length),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(14,33,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);c.set(name,46);central.push(c);offset+=h.length+data.length;centralSize+=c.length;
 }const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:'application/zip'});
};})(globalThis);

