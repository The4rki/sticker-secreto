
// Sticker Secreto · IA local: segmentación con modelos ejecutados por el módulo DNN de OpenCV.js.
// U²-Net pequeño (u2netp, ONNX): detecta el objeto principal sin intervención.
// Magic Touch (MediaPipe, TFLite): devuelve el objeto que contiene el punto tocado.
'use strict';
let aiCv = null, nets = {}, modelBytes = {};
function aiReady() { if (!aiCv) aiCv = new Promise(r => { if (self.cv.Mat) r({ cv: self.cv }); else self.cv.then(c => r({ cv: c })); }); return aiCv; }
function aiNet(cv, name) {
  if (nets[name]) return nets[name];
  if (!modelBytes[name]) throw Error('Modelo ' + name + ' no cargado.');
  const file = name === 'u2' ? 'u2netp.onnx' : 'magic_touch.tflite';
  try { cv.FS_unlink('/' + file); } catch { }
  cv.FS_createDataFile('/', file, modelBytes[name], true, false, false);
  delete modelBytes[name];
  return nets[name] = cv.readNet(file);
}
function forward(cv, net, hwc, size, channels) {
  let im, blob, out;
  try {
    im = cv.matFromArray(size, size, channels === 3 ? cv.CV_32FC3 : cv.CV_32FC4, hwc);
    blob = cv.blobFromImage(im, 1, new cv.Size(size, size), new cv.Scalar(0, 0, 0, 0), false, false);
    net.setInput(blob); out = net.forward();
    return new Float32Array(out.data32F);
  } finally { im?.delete(); blob?.delete(); out?.delete(); }
}
// Bilinear upscale of a size×size probability map to 512×512.
function upscale(p, size) {
  if (size === 512) return p;
  const out = new Float32Array(262144), k = size / 512;
  for (let y = 0; y < 512; y++) {
    const fy = Math.min(size - 1, Math.max(0, (y + .5) * k - .5)), y0 = Math.floor(fy), y1 = Math.min(size - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < 512; x++) {
      const fx = Math.min(size - 1, Math.max(0, (x + .5) * k - .5)), x0 = Math.floor(fx), x1 = Math.min(size - 1, x0 + 1), wx = fx - x0;
      out[y * 512 + x] = (p[y0 * size + x0] * (1 - wx) + p[y0 * size + x1] * wx) * (1 - wy) + (p[y1 * size + x0] * (1 - wx) + p[y1 * size + x1] * wx) * wy;
    }
  }
  return out;
}
// Connected components (4-neighbour) of a binary mask. Returns labels and sizes.
function components(bin) {
  const label = new Int32Array(262144), sizes = [0], stack = new Int32Array(262144);
  for (let s = 0; s < 262144; s++) {
    if (!bin[s] || label[s]) continue;
    const id = sizes.length; let top = 0, n = 0; stack[top++] = s; label[s] = id;
    while (top) {
      const i = stack[--top], x = i & 511, y = i >> 9; n++;
      if (x > 0 && bin[i - 1] && !label[i - 1]) { label[i - 1] = id; stack[top++] = i - 1; }
      if (x < 511 && bin[i + 1] && !label[i + 1]) { label[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && bin[i - 512] && !label[i - 512]) { label[i - 512] = id; stack[top++] = i - 512; }
      if (y < 511 && bin[i + 512] && !label[i + 512]) { label[i + 512] = id; stack[top++] = i + 512; }
    }
    sizes.push(n);
  }
  return { label, sizes };
}
// Fill interior holes: anything background not reachable from the border becomes object.
function fillHoles(mask) {
  const seen = new Uint8Array(262144), stack = new Int32Array(262144); let top = 0;
  const push = i => { if (!mask[i] && !seen[i]) { seen[i] = 1; stack[top++] = i; } };
  for (let k = 0; k < 512; k++) { push(k); push(511 * 512 + k); push(k * 512); push(k * 512 + 511); }
  while (top) { const i = stack[--top], x = i & 511, y = i >> 9; if (x > 0) push(i - 1); if (x < 511) push(i + 1); if (y > 0) push(i - 512); if (y < 511) push(i + 512); }
  for (let i = 0; i < 262144; i++) if (!mask[i] && !seen[i]) mask[i] = 255;
  return mask;
}
// Square max/min filter (separable). grow=true dilates, false erodes.
function morph(m, r, grow) {
  const tmp = new Uint8Array(262144), out = new Uint8Array(262144), pick = grow ? (a, b) => a | b : (a, b) => a & b;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { let v = grow ? 0 : 1; for (let k = -r; k <= r; k++) { const xx = x + k; v = pick(v, xx < 0 || xx > 511 ? (grow ? 0 : 1) : m[y * 512 + xx] ? 1 : 0); } tmp[y * 512 + x] = v; }
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { let v = grow ? 0 : 1; for (let k = -r; k <= r; k++) { const yy = y + k; v = pick(v, yy < 0 || yy > 511 ? (grow ? 0 : 1) : tmp[yy * 512 + x]); } out[y * 512 + x] = v; }
  return out;
}
// Line art (stripes, outlines) splits the model's output into pieces: close small gaps first.
const closeGaps = (m, r = 3) => morph(morph(m, r, true), r, false);
// Keep the chosen component plus every sizeable piece within `reach` pixels of it.
function keepNear(label, sizes, id, reach = 12) {
  const own = new Uint8Array(262144); for (let i = 0; i < 262144; i++) own[i] = label[i] === id ? 1 : 0;
  const near = morph(own, reach, true), keep = new Set([id]);
  for (let i = 0; i < 262144; i++) { const l = label[i]; if (l && near[i] && sizes[l] >= Math.max(64, sizes[id] * .02)) keep.add(l); }
  const out = new Uint8Array(262144); for (let i = 0; i < 262144; i++) if (keep.has(label[i])) out[i] = 255;
  return out;
}
function deepestPoint(m) {
  const d = new Float32Array(262144);
  for (let i = 0; i < 262144; i++) d[i] = m[i] ? 1e9 : 0;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const i = y * 512 + x; if (!d[i]) continue; d[i] = Math.min(d[i], x ? d[i - 1] + 1 : 1, y ? d[i - 512] + 1 : 1); }
  for (let y = 511; y >= 0; y--) for (let x = 511; x >= 0; x--) { const i = y * 512 + x; if (!d[i]) continue; d[i] = Math.min(d[i], x < 511 ? d[i + 1] + 1 : 1, y < 511 ? d[i + 512] + 1 : 1); }
  let best = -1, at = 0; for (let i = 0; i < 262144; i++) if (d[i] > best) { best = d[i]; at = i; }
  return { x: at & 511, y: at >> 9 };
}
function binarize(p, t = .5) { const b = new Uint8Array(262144); for (let i = 0; i < 262144; i++) b[i] = p[i] >= t ? 1 : 0; return b; }
function u2Mask(cv, a) {
  const S = 256, net = aiNet(cv, 'u2'), hwc = new Float32Array(S * S * 3), mean = [.485, .456, .406], std = [.229, .224, .225];
  let mx = 1; for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) mx = Math.max(mx, a[i * 4 + c]);
  for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) hwc[i * 3 + c] = (a[i * 4 + c] / mx - mean[c]) / std[c];
  let p = forward(cv, net, hwc, S, 3), mn = Infinity, mxp = -Infinity;
  for (const v of p) { mn = Math.min(mn, v); mxp = Math.max(mxp, v); }
  const span = mxp - mn || 1; p = p.map(v => (v - mn) / span);
  const { label, sizes } = components(binarize(upscale(p, S)));
  let big = 0; for (let k = 1; k < sizes.length; k++) if (!big || sizes[k] > sizes[big]) big = k;
  if (!big || sizes[big] < 256) throw Error('La IA no encontró un objeto claro. Toca el objeto.');
  return { label, sizes, big };
}
function tapCore(cv, rgba, px, py) {
  const net = aiNet(cv, 'mt'), hwc = new Float32Array(262144 * 4), r = 16;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = y * 512 + x;
    hwc[i * 4] = rgba[i * 4] / 255; hwc[i * 4 + 1] = rgba[i * 4 + 1] / 255; hwc[i * 4 + 2] = rgba[i * 4 + 2] / 255;
    hwc[i * 4 + 3] = (x - px) ** 2 + (y - py) ** 2 <= r * r ? 1 : 0;
  }
  const p = forward(cv, net, hwc, 512, 4), { label, sizes } = components(closeGaps(binarize(p)));
  // Component under the tap, or the nearest one within the touch radius.
  let id = label[Math.round(py) * 512 + Math.round(px)];
  if (!id) { let best = Infinity; for (let y = Math.max(0, py - 24 | 0); y <= Math.min(511, py + 24 | 0); y++) for (let x = Math.max(0, px - 24 | 0); x <= Math.min(511, px + 24 | 0); x++) { const l = label[y * 512 + x], d = (x - px) ** 2 + (y - py) ** 2; if (l && d < best) { best = d; id = l; } } }
  if (!id || sizes[id] < 256) throw Error('La IA no encontró un objeto en ese punto. Toca más dentro del objeto.');
  return keepNear(label, sizes, id);
}
const tapMask = (cv, rgba, px, py) => fillHoles(tapCore(cv, rgba, px, py));
// Automatic: U²-Net finds where the main object is; Magic Touch then "taps" its most interior
// point to get a tighter silhouette (U²-Net alone tends to swallow nearby text or pictures).
// Measured on the five reference photos: adding U²-Net's own pieces back swallowed text and pictures.
function autoMask(cv, rgba, small) {
  const { label, sizes, big } = u2Mask(cv, small), core = new Uint8Array(262144);
  for (let i = 0; i < 262144; i++) core[i] = label[i] === big ? 1 : 0;
  const pt = deepestPoint(core);
  let touch;
  try { touch = tapCore(cv, rgba, pt.x, pt.y); }
  catch { const out = new Uint8Array(262144); for (let i = 0; i < 262144; i++) if (label[i] && sizes[label[i]] >= sizes[big] * .15) out[i] = 255; return fillHoles(out); }
  return fillHoles(touch);
}self.onmessage = async e => {
  const d = e.data;
  try {
    if (d.task === 'model') { modelBytes[d.name] = new Uint8Array(d.bytes); self.postMessage({ id: d.id, type: 'success' }); return; }
    const { cv } = await aiReady(), rgba = new Uint8ClampedArray(d.rgba), t0 = performance.now();
    const mask = d.task === 'auto' ? autoMask(cv, rgba, d.small) : tapMask(cv, rgba, d.x, d.y);
    self.postMessage({ id: d.id, type: 'success', mask, ms: Math.round(performance.now() - t0) }, [mask.buffer]);
  } catch (err) { self.postMessage({ id: d.id, type: 'error', message: err?.message || (typeof err === 'number' ? 'Error interno de OpenCV (' + err + ').' : String(err)) }); }
};

