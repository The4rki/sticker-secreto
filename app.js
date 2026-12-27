'use strict';
// Sticker Secreto · interfaz. El códec, el lector y la inserción están en nucleo/.
const $ = id => document.getElementById(id), C = SyncCodec;
const STEP = 112;            // intensidad de la inserción
const MARGINS = [4, 2];      // margen interior: se intenta 4 px y, si el objeto es pequeño, 2 px
const CORE = ['opencv-source', 'codec-source', 'erasure-source', 'reader-source', 'object-source', 'fm-source', 'worker-source'];
let photos = [], current = 0, tool = 'tap', busy = false, cancelled = false, stopTask = null, urls = [], painting = null, loadId = 0;

const pause = () => new Promise(r => setTimeout(r, 0));
function say(id, text, error = false) { $(id).textContent = text; $(id).classList.toggle('error', error); }
function checkCancel() { if (cancelled) throw Error('Operación cancelada.'); }
function lock(on) {
  busy = on; $('cancelar').hidden = !on; if (on) cancelled = false;
  for (const el of document.querySelectorAll('main input, main textarea, main button')) el.disabled = on;
}
async function locked(statusId, fn) {
  if (busy) return;
  lock(true);
  try { await fn(); } catch (e) { say(statusId, e.message, true); } finally { lock(false); }
}
$('cancelar').onclick = () => { cancelled = true; stopTask?.(); };

// ---------- imágenes ----------
async function bitmap(file) {
  if (file.size > 20 * 1024 * 1024) throw Error(file.name + ': elige una imagen de hasta 20 MB.');
  let b; try { b = await createImageBitmap(file); } catch { throw Error(file.name + ': no es una imagen que se pueda abrir.'); }
  if (b.width * b.height > 20000000) { b.close(); throw Error(file.name + ': máximo 20 megapíxeles.'); }
  return b;
}
function newCanvas(size = 512) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }
function canvasFor(rgba) { const c = newCanvas(); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), 512, 512), 0, 0); return c; }
function shrink(rgba, size) {
  const c = newCanvas(size), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = 'white'; x.fillRect(0, 0, size, size); x.drawImage(canvasFor(rgba), 0, 0, size, size);
  return x.getImageData(0, 0, size, size).data;
}
async function openPhoto(file) {
  const b = await bitmap(file);
  try {
    const s = b.width === 512 && b.height === 512 ? 1 : Math.min(480 / b.width, 480 / b.height), w = b.width * s, h = b.height * s;
    const ctx = newCanvas().getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 512, 512); ctx.drawImage(b, (512 - w) / 2, (512 - h) / 2, w, h);
    return { name: file.name, rgba: ctx.getImageData(0, 0, 512, 512).data, mask: null, undo: [], detecting: true };
  } finally { b.close(); }
}
async function openSquare(file) {
  const b = await bitmap(file);
  try {
    if (b.width !== b.height || b.width < 128 || b.width > 4096) throw Error('no es un sticker cuadrado.');
    const ctx = newCanvas().getContext('2d', { willReadFrequently: true }); ctx.drawImage(b, 0, 0, 512, 512);
    return ctx.getImageData(0, 0, 512, 512).data;
  } finally { b.close(); }
}
const toJpeg = canvas => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(Error('El navegador no pudo crear el JPEG.')), 'image/jpeg', .95));

// ---------- IA local: un worker permanente, una petición a la vez ----------
const AI = { worker: null, seq: 0, pending: new Map(), loaded: {}, queue: Promise.resolve() };
function aiWorker() {
  if (AI.worker) return AI.worker;
  const url = URL.createObjectURL(new Blob([$('opencv-source').textContent + '\n;\n' + $('ai-source').textContent], { type: 'text/javascript' }));
  const w = AI.worker = new Worker(url);
  w.onmessage = e => { const p = AI.pending.get(e.data.id); if (!p) return; AI.pending.delete(e.data.id); e.data.type === 'success' ? p.ok(e.data) : p.no(Error(e.data.message)); };
  w.onerror = e => { for (const p of AI.pending.values()) p.no(Error('Falló la IA local: ' + (e.message || 'bloqueo del navegador'))); AI.pending.clear(); w.terminate(); AI.worker = null; AI.loaded = {}; URL.revokeObjectURL(url); };
  return w;
}
function aiCall(msg, transfer = []) { return new Promise((ok, no) => { const id = ++AI.seq; AI.pending.set(id, { ok, no }); aiWorker().postMessage({ ...msg, id }, transfer); }); }
async function aiModel(name, id) {
  if (AI.loaded[name]) return;
  const s = atob($(id).textContent.trim()), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  await aiCall({ task: 'model', name, bytes: u.buffer }, [u.buffer]); AI.loaded[name] = true;
}
function aiQueue(fn) { const run = AI.queue.then(fn, fn); AI.queue = run.catch(() => { }); return run; }
const detect = p => aiQueue(async () => { if (!photos.includes(p)) return null; await aiModel('u2', 'model-u2netp'); await aiModel('mt', 'model-magic-touch'); return new Uint8Array((await aiCall({ task: 'auto', rgba: p.rgba, small: shrink(p.rgba, 256) })).mask); });
const touch = (p, at) => aiQueue(async () => { await aiModel('mt', 'model-magic-touch'); return new Uint8Array((await aiCall({ task: 'tap', rgba: p.rgba, x: at.x, y: at.y })).mask); });

// ---------- 1. fotos y selección ----------
const count = m => { let n = 0; if (m) for (const v of m) if (v) n++; return n; };
function remember(p) { p.undo.push(p.mask ? new Uint8Array(p.mask) : null); if (p.undo.length > 20) p.undo.shift(); }
function paint(ctx, p) {
  ctx.putImageData(new ImageData(p.rgba, 512, 512), 0, 0);
  if (!p.mask) return;
  const a = new Uint8ClampedArray(512 * 512 * 4);
  for (let i = 0; i < p.mask.length; i++) if (p.mask[i]) { a[i * 4] = 20; a[i * 4 + 1] = 255; a[i * 4 + 2] = 120; a[i * 4 + 3] = 95; }
  ctx.drawImage(canvasFor(a), 0, 0);
}
function draw() {
  $('seleccion').hidden = !photos.length; if (!photos.length) return;
  paint($('editor').getContext('2d'), photos[current]);
  $('fotos').children[current].firstChild.getContext('2d').drawImage($('editor'), 0, 0, 84, 84);
  [...$('fotos').children].forEach((b, i) => b.setAttribute('aria-pressed', i === current));
}
function changed() { clearCreated(); draw(); }
function thumbnails() {
  $('fotos').replaceChildren(...photos.map((p, i) => {
    const b = document.createElement('button'), c = newCanvas(84); b.append(c, String(i + 1)); b.setAttribute('aria-label', 'Foto ' + (i + 1) + ': ' + p.name);
    c.getContext('2d').drawImage(canvasFor(p.rgba), 0, 0, 84, 84); b.onclick = () => { current = i; draw(); }; return b;
  }));
}
$('covers').onchange = () => locked('estadoFotos', async () => {
  const files = [...$('covers').files], id = ++loadId; photos = []; current = 0; clearCreated(); draw(); say('estadoFotos', '');
  if (!files.length) return;
  if (files.length !== 1 && files.length !== 5) throw Error('Elige una foto o exactamente cinco. Has elegido ' + files.length + '.');
  const opened = []; for (const f of files) { opened.push(await openPhoto(f)); checkCancel(); }
  photos = opened; thumbnails(); draw(); detectAll(id);
});
function detectAll(id) {
  let done = 0; const list = [...photos], failed = [];
  say('estadoFotos', 'Buscando el objeto principal… 0 de ' + list.length);
  list.forEach((p, i) => detect(p).then(mask => {
    if (id !== loadId || !mask || !p.detecting) return;
    p.mask = mask; const keep = current; current = i; draw(); current = keep; draw();
  }).catch(() => { if (!p.mask) failed.push(i + 1); }).finally(() => {
    p.detecting = false; if (id !== loadId) return; done++;
    if (done < list.length) say('estadoFotos', 'Buscando el objeto principal… ' + done + ' de ' + list.length);
    else if (failed.length) say('estadoFotos', 'No encontré el objeto en la foto ' + failed.join(', ') + '. Ábrela y tócalo.', true);
    else say('estadoFotos', 'Listo. Revisa el verde de cada foto.');
  }));
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => {
  tool = b.dataset.tool; for (const o of document.querySelectorAll('[data-tool]')) o.setAttribute('aria-pressed', o === b);
  $('grosorCaja').hidden = tool !== 'add' && tool !== 'remove';
};
$('undo').onclick = () => { const p = photos[current]; if (!p?.undo.length) return say('estadoFotos', 'No hay nada que deshacer en esta foto.'); p.mask = p.undo.pop(); p.detecting = false; changed(); say('estadoFotos', 'Cambio deshecho.'); };
function point(e) { const r = $('editor').getBoundingClientRect(), f = v => Math.max(0, Math.min(511, v)); return { x: f((e.clientX - r.left) * 512 / r.width), y: f((e.clientY - r.top) * 512 / r.height) }; }
function stroke(to, from) {
  const p = photos[current], r = Number($('radius').value), value = tool === 'add' ? 255 : 0, steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, r / 2)));
  p.mask ||= new Uint8Array(262144);
  for (let k = 0; k <= steps; k++) {
    const x = from.x + (to.x - from.x) * k / steps, y = from.y + (to.y - from.y) * k / steps;
    for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(511, Math.ceil(y + r)); yy++) for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(511, Math.ceil(x + r)); xx++)
      if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) p.mask[yy * 512 + xx] = value;
  }
}
$('editor').onpointerdown = e => {
  if (busy || !photos.length) return;
  const p = photos[current], at = point(e);
  if (tool === 'add' || tool === 'remove') { p.detecting = false; remember(p); painting = at; $('editor').setPointerCapture(e.pointerId); stroke(at, at); changed(); return; }
  const adding = tool === 'tapadd';
  locked('estadoFotos', async () => {
    say('estadoFotos', 'Buscando el objeto que tocaste…'); p.detecting = false;
    const mask = await touch(p, at); checkCancel();
    if (adding && p.mask) for (let i = 0; i < mask.length; i++) if (p.mask[i]) mask[i] = 255;
    const before = count(p.mask), grew = adding && before && count(mask) > before * 2.5;
    remember(p); p.mask = mask; changed();
    say('estadoFotos', grew ? 'La selección creció mucho. Si tocaste el fondo, pulsa «Deshacer».' : 'Selección actualizada.', grew);
  });
};
$('editor').onpointermove = e => { if (!painting) return; const at = point(e); stroke(at, painting); painting = at; draw(); };
$('editor').onpointerup = $('editor').onpointercancel = () => { painting = null; };

// ---------- worker de inserción y lectura: uno nuevo por tarea, para poder cancelarla ----------
function runTask(task, data, progress) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(new Blob([CORE.map(id => $(id).textContent).join('\n;\n')], { type: 'text/javascript' })), w = new Worker(url);
    const end = (error, value) => { w.terminate(); stopTask = null; URL.revokeObjectURL(url); error ? no(error) : ok(value); };
    stopTask = () => end(Error('Operación cancelada.'));
    w.onerror = e => end(Error('Falló el proceso: ' + (e.message || 'bloqueo del navegador')));
    w.onmessage = e => { const d = e.data; if (d.type === 'progress') progress?.(d); else if (d.type === 'success') end(null, d); else end(Error(d.message)); };
    w.postMessage({ task, ...data });
  });
}

// ---------- 2. crear ----------
const needed = bytes => Math.max(1, Math.ceil((bytes + 46) / 39)); // igual que split(): 2 + sal 16 + IV 12 + etiqueta 16, en piezas de 39
function clearCreated() { urls.forEach(URL.revokeObjectURL); urls = []; $('descargas').replaceChildren(); say('estadoCrear', ''); }
function counter() {
  const n = new TextEncoder().encode($('message').value).length, over = n > C.MAX_MESSAGE;
  $('counter').textContent = n + ' de ' + C.MAX_MESSAGE + ' bytes' + (n && !over ? ' · harán falta ' + needed(n) + ' de los 5 stickers para leerlo' : over ? ' · acorta el mensaje' : '');
}
$('message').oninput = () => { clearCreated(); counter(); }; $('createPass').oninput = clearCreated;
async function hide(p, packet, label) {
  let last;
  for (const margin of MARGINS) try {
    const q = await runTask('embed', { rgba: p.rgba, mask: p.mask, packet, margin, step: STEP }); checkCancel();
    const blob = await toJpeg(canvasFor(q.photo));
    const v = await runTask('verify', { rgba: await openSquare(blob), margin, mask: p.mask }); checkCancel();
    if (!v.packet.every((x, i) => x === packet[i])) throw Error('no se pudo volver a leer.');
    return { blob, packet: v.packet };
  } catch (e) { checkCancel(); last = e; }
  throw Error(label + ': ' + last.message);
}
function link(blob, name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); urls.push(a.href); a.download = name; a.textContent = text; return a; }
$('create').onclick = () => locked('estadoCrear', async () => {
  clearCreated();
  if (!photos.length) throw Error('Elige primero las fotos.');
  const empty = photos.findIndex(p => count(p.mask) < 256);
  if (empty >= 0) { current = empty; draw(); throw Error(photos[empty].detecting ? 'Espera a que termine la detección del objeto.' : 'La foto ' + (empty + 1) + ' no tiene ningún objeto seleccionado.'); }
  const text = $('message').value, pass = $('createPass').value;
  if (new TextEncoder().encode(text).length > C.MAX_MESSAGE) throw Error('El mensaje es demasiado largo: el máximo es ' + C.MAX_MESSAGE + ' bytes.');
  say('estadoCrear', 'Cifrando…'); await pause();
  const packets = await C.split(text, pass), k = C.collect(packets).k, made = [], lost = [];
  for (let i = 0; i < 5; i++) {
    checkCancel(); say('estadoCrear', 'Escondiendo y comprobando la imagen ' + (i + 1) + ' de 5…');
    const which = photos.length === 1 ? 0 : i;
    try { made.push({ name: 'sticker-secreto-' + (i + 1) + '.jpg', ...await hide(photos[which], packets[i], 'Imagen ' + (i + 1)) }); }
    catch (e) { checkCancel(); console.warn(e.message); lost.push(i + 1); }
  }
  const skipped = lost.length ? ' Sin mensaje: foto ' + lost.join(', ') + ', porque su objeto es demasiado pequeño.' : '';
  if (made.length < k) throw Error('Solo cupo en ' + made.length + ' de 5 imágenes y hacen falta ' + k + '.' + skipped + ' Usa objetos más grandes o un mensaje más corto.');
  if (await C.join(made.map(m => m.packet), pass) !== text) throw Error('La comprobación final falló. Vuelve a crear las imágenes.');
  checkCancel();
  const zip = await makeImageZip(made.map(({ name, blob }) => ({ name, blob }))), grid = document.createElement('div'); grid.className = 'fila';
  for (const m of made) { const f = document.createElement('figure'), a = link(m.blob, m.name, 'Descargar'), im = document.createElement('img'); im.src = a.href; im.alt = m.name; f.append(im, a); grid.append(f); }
  $('descargas').append(link(zip, 'sticker-secreto.zip', 'Descargar todas en un ZIP'), grid);
  say('estadoCrear', made.length + ' imágenes listas y comprobadas. Para leer el mensaje bastan ' + k + ' stickers cualesquiera.' + skipped + '\nEnvía las fotos por WhatsApp y conviértelas allí en stickers.');
});

// ---------- 3. leer ----------
$('read').onclick = () => locked('estadoLeer', async () => {
  $('salida').hidden = true; $('result').value = '';
  const files = [...$('received').files], pass = $('readPass').value, notes = []; let packets = [];
  if (!files.length) throw Error('Elige los stickers que recibiste.');
  if (files.length > 15) throw Error('Elige como máximo 15 stickers.');
  if (!pass) throw Error('Escribe la contraseña.');
  for (let i = 0; i < files.length; i++) {
    const label = 'Sticker ' + (i + 1) + ' de ' + files.length; say('estadoLeer', 'Leyendo ' + label.toLowerCase() + '…');
    try {
      const known = packets.length ? C.collect(packets) : null, context = known ? { group: known.group, total: known.total, indices: known.parts.map(p => p.index) } : null;
      const q = await runTask('read', { rgba: await openSquare(files[i]), context }, d => say('estadoLeer', 'Leyendo ' + label.toLowerCase() + ' · ' + d.phase + ' ' + d.n + '/' + d.total)); checkCancel();
      const all = C.collect([...packets, q.packet]), repeated = known && all.received === known.received; packets = all.parts.map(p => p.packet);
      notes.push(label + ': ' + (repeated ? 'repetido' : 'leído') + ' (pieza ' + (C.parsePacket(q.packet).index + 1) + ')');
    } catch (e) {
      checkCancel(); console.warn(files[i].name, e.message);
      notes.push(label + ': ' + (/mensajes diferentes/.test(e.message) ? 'es de otro mensaje' : /cuadrado|abrir|20 MB|megap|transparencia/.test(e.message) ? e.message : 'no se pudo leer'));
    }
  }
  const c = C.collect(packets), detail = '\n' + notes.join('\n');
  if (!c.received) throw Error('No encontré ningún mensaje en estos archivos.' + detail);
  if (!c.complete) throw Error('Piezas leídas: ' + c.received + '. Hacen falta ' + c.k + '. Añade más stickers del mismo mensaje.' + detail);
  let text; try { text = await C.join(packets, pass); } catch { throw Error('La contraseña no es correcta.' + detail); }
  $('result').value = text; $('salida').hidden = false;
  say('estadoLeer', 'Mensaje descifrado con ' + c.received + ' piezas; bastaban ' + c.k + '.' + detail);
});
counter();
