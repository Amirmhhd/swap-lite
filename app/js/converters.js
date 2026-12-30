// SwapLite browser converters — uses native, hardware-accelerated codecs
// (Canvas, WebAudio, MediaRecorder) so the app itself stays tiny.
// Heavy libraries (PDF.js, pdf-lib, LAME) load lazily, only when needed.
import * as C from './core.js';

export const isTauri = () => Boolean(window.__TAURI__?.core?.invoke);

export async function saveBlob(blob, name) {
  if (isTauri()) {
    // Raw binary IPC (no JSON number-array blow-up on large outputs);
    // the file name travels in a header.
    const data = new Uint8Array(await blob.arrayBuffer());
    await window.__TAURI__.core.invoke('save_file', data, {
      headers: { 'x-file-name': encodeURIComponent(name) },
    });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico', 'heic', 'heif', 'tif', 'tiff'];
const AUDIO_EXT = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'webm', 'wma', 'aiff'];
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', '3gp'];
const DOC_EXT = ['docx', 'md', 'markdown', 'txt', 'html', 'htm', 'rtf', 'epub', 'pptx', 'odt'];
const SHEET_EXT = ['xlsx', 'csv', 'tsv', 'json', 'xml'];

export function categoryOf(file) {
  const ext = C.extOf(file.name);
  const type = file.type || '';
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  if (IMAGE_EXT.includes(ext) || type.startsWith('image/')) return 'image';
  if (VIDEO_EXT.includes(ext) || type.startsWith('video/')) return 'video';
  if (AUDIO_EXT.includes(ext) || type.startsWith('audio/')) return 'audio';
  if (ext === 'zip' || ext === 'gz' || ext === 'gzip') return 'archive';
  if (SHEET_EXT.includes(ext)) return 'sheet';
  if (DOC_EXT.includes(ext) || type.startsWith('text/')) return 'doc';
  return 'other';
}

const out = (id, label) => ({ id, label });
export function outputsFor(file) {
  const cat = categoryOf(file);
  const ext = C.extOf(file.name);
  const universal = [out('zip', 'ZIP archive'), out('gz', 'GZIP'), out('b64', 'Base64 (.txt)'), out('sha256', 'SHA-256 (.txt)')];
  switch (cat) {
    case 'image':
      return [
        out('jpg', 'JPG photo'), out('pdf', 'PDF (one page)'),
        out('id-jpg', 'ID / passport photo (JPG)'),
        out('webp', 'WebP (smallest)'), out('png', 'PNG'),
        out('bmp', 'BMP'), out('ico', 'ICO icon'), out('svg', 'SVG'),
        ...universal,
      ].filter((o) => o.id === 'jpg' || (o.id !== ext && !(ext === 'jpeg' && o.id === 'jpg'))); // JPG always offered (re-shrink)
    case 'pdf':
      return [
        out('md', 'Markdown (.md)'), out('txt', 'Plain text'), out('html', 'HTML'),
        out('pdf-shrink', 'Shrink PDF (smaller file)'),
        out('pdf-rotate', 'Rotate PDF pages'),
        out('png', 'Page images PNG'), out('jpg', 'Page images JPG'),
        out('pdf-split', 'Split into pages (ZIP)'), ...universal,
      ];
    case 'audio':
      return [
        out('mp3', 'MP3'), out('wav', 'WAV (lossless)'),
        out('opus', 'Opus / WebM (smallest)'), out('ogg', 'OGG'),
        ...universal,
      ];
    case 'video':
      return [
        out('mp4', 'MP4 video'), out('webm', 'WebM video'), out('gif', 'GIF animation'),
        out('mp3', 'Extract audio MP3'), out('wav', 'Extract audio WAV'),
        out('jpg', 'Thumbnail JPG'), out('png', 'Thumbnail PNG'), ...universal,
      ];
    case 'archive':
      return ext === 'zip'
        ? [out('zip-extract', 'Extract files'), out('gz', 'GZIP'), out('b64', 'Base64 (.txt)'), out('sha256', 'SHA-256 (.txt)')]
        : [out('gunzip', 'Decompress'), out('zip', 'ZIP archive'), out('b64', 'Base64 (.txt)'), out('sha256', 'SHA-256 (.txt)')];
    case 'sheet':
      if (ext === 'xlsx') return [out('csv', 'CSV'), out('json', 'JSON'), out('md', 'Markdown table'), out('html', 'HTML'), ...universal];
      if (ext === 'csv' || ext === 'tsv') return [out('json', 'JSON'), out('xlsx', 'Excel (.xlsx)'), out('md', 'Markdown table'), out('html', 'HTML'), ...universal];
      if (ext === 'json') return [out('csv', 'CSV'), out('xlsx', 'Excel (.xlsx)'), out('txt', 'Formatted JSON'), out('md', 'Markdown'), ...universal];
      return [out('json', 'JSON'), out('txt', 'Plain text'), ...universal]; // xml
    case 'doc':
      return [
        out('md', 'Markdown (.md)'), out('html', 'HTML'), out('pdf', 'PDF'),
        out('docx', 'Word (.docx)'), out('txt', 'Plain text'), ...universal,
      ].filter((o) => o.id !== ext && !(ext === 'markdown' && o.id === 'md'));
    default:
      return universal;
  }
}

// ------------------------------------------------- student helpers (pure)
// ID / passport photo sizes at 300 dpi (4×6 print included for photo shops).
export const ID_PHOTO_PRESETS = {
  '3x4cm': { w: 354, h: 472 }, // 3×4 cm — common student/ID size
  '35x45mm': { w: 413, h: 531 }, // 35×45 mm — passport size
  '2x2in': { w: 600, h: 600 }, // 2×2 inch — US passport / visa
  '4x6in': { w: 1200, h: 1800 }, // 4×6 inch print (portrait)
};
export const idPhotoPreset = (id) => ID_PHOTO_PRESETS[id] || ID_PHOTO_PRESETS['3x4cm'];

/** Largest centered crop of srcW×srcH matching the target aspect ratio. */
export function centerCropRect(srcW, srcH, targetW, targetH) {
  if (!(srcW > 0) || !(srcH > 0) || !(targetW > 0) || !(targetH > 0)) {
    throw new Error('Photo has no size to crop');
  }
  const scale = Math.min(srcW / targetW, srcH / targetH);
  const w = Math.max(1, Math.floor(targetW * scale));
  const h = Math.max(1, Math.floor(targetH * scale));
  return { x: Math.floor((srcW - w) / 2), y: Math.floor((srcH - h) / 2), w, h };
}

// Shrink-PDF strength: render scale (1 = 72 dpi), JPEG quality, and a cap on
// the longest rendered side so poster-size pages stay sane.
export const PDF_SHRINK_PRESETS = {
  smallest: { scale: 1, quality: 55, maxDim: 1100 },
  balanced: { scale: 1.5, quality: 72, maxDim: 1500 },
  sharper: { scale: 2, quality: 82, maxDim: 2000 },
};
export const pdfShrinkPreset = (id) => PDF_SHRINK_PRESETS[id] || PDF_SHRINK_PRESETS.balanced;

/** Render scale for one page (size in PDF points) under a shrink preset. */
export function pdfShrinkScale(pageW, pageH, presetId) {
  const preset = pdfShrinkPreset(presetId);
  const longest = Math.max(pageW, pageH);
  if (!(longest > 0)) return preset.scale;
  return Math.min(preset.scale, preset.maxDim / longest);
}

/** Add a 90/180/270 turn to a page's current rotation, normalized to 0–359. */
export function rotatedAngle(current, turn) {
  const t = ((Number(turn) || 0) % 360 + 360) % 360;
  if (t % 90 !== 0) throw new Error('Rotate by 90°, 180° or 270°');
  return (((Number(current) || 0) + t) % 360 + 360) % 360;
}

const blobOf = (data, ext) => new Blob([data], { type: C.mimeOf(ext) });
const result = (name, data, ext) => [{ name, blob: data instanceof Blob ? data : blobOf(data, ext) }];

export async function convertFile(file, target, opts = {}, onProgress = () => {}) {
  const cat = categoryOf(file);
  const base = C.baseName(file.name);
  onProgress(0.05, 'Reading');
  if (target === 'zip') {
    const zip = await C.zipCreate([{ name: file.name, data: new Uint8Array(await file.arrayBuffer()) }]);
    return result(`${base}.zip`, zip, 'zip');
  }
  if (target === 'gz') {
    return result(`${file.name}.gz`, await C.gzipBytes(new Uint8Array(await file.arrayBuffer())), 'gz');
  }
  if (target === 'gunzip') {
    const data = await C.gunzipBytes(new Uint8Array(await file.arrayBuffer()));
    return result(file.name.replace(/\.gz(ip)?$/i, '') || base, data, C.extOf(file.name.replace(/\.gz(ip)?$/i, '')));
  }
  if (target === 'b64') {
    return result(`${base}.base64.txt`, C.base64EncodeBytes(new Uint8Array(await file.arrayBuffer())), 'txt');
  }
  if (target === 'sha256') {
    const hex = await C.sha256Hex(new Uint8Array(await file.arrayBuffer()));
    return result(`${base}.sha256.txt`, `${hex}  ${file.name}\n`, 'txt');
  }
  if (target === 'zip-extract') {
    const entries = (await C.zipRead(await file.arrayBuffer()))
      .filter((e) => !e.name.startsWith('__MACOSX/') && !e.name.endsWith('/'));
    if (!entries.length) throw new Error('ZIP contains no files to extract');
    const seen = new Map();
    return entries.map((e) => {
      let name = e.name.split('/').pop() || 'file';
      const n = (seen.get(name) || 0) + 1;
      seen.set(name, n);
      if (n > 1) {
        const dot = name.lastIndexOf('.');
        name = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
      }
      return { name, blob: blobOf(e.data, C.extOf(e.name)) };
    });
  }
  switch (cat) {
    case 'image': return convertImage(file, target, opts, onProgress);
    case 'pdf': return convertPdf(file, target, opts, onProgress);
    case 'audio': return convertAudio(file, target, opts, onProgress);
    case 'video': return convertVideo(file, target, opts, onProgress);
    case 'doc':
    case 'sheet': return convertDoc(file, target, opts, onProgress);
    default: throw new Error(`Don't know how to convert .${C.extOf(file.name)} to ${target} yet`);
  }
}

// ---------------------------------------------------------------- images
async function decodeImage(file) {
  const ext = C.extOf(file.name);
  if (ext !== 'svg' && 'createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error(
        `This browser can't decode .${ext} images${ext === 'heic' || ext === 'heif' ? ' (HEIC needs Safari, or convert on the phone first)' : ''}`));
      img.src = url;
    });
    if (ext === 'svg' && (!img.naturalWidth || !img.naturalHeight)) {
      img.width = 1024; img.height = 1024;
    }
    return img;
  } finally {
    // keep URL alive until drawn by caller via bitmap copy below
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
const imgSize = (img) => ({
  w: img.naturalWidth || img.width,
  h: img.naturalHeight || img.height,
});

function drawToCanvas(img, opts = {}) {
  let { w, h } = imgSize(img);
  const maxDim = opts.maxDim || 0;
  if (maxDim && Math.max(w, h) > maxDim) {
    const s = maxDim / Math.max(w, h);
    w = Math.round(w * s); h = Math.round(h * s);
  }
  if (opts.width) { h = Math.round(h * opts.width / w); w = opts.width; }
  const rotate = ((opts.rotate || 0) % 360 + 360) % 360;
  const swap = rotate === 90 || rotate === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (opts.background) { ctx.fillStyle = opts.background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rotate * Math.PI / 180);
  ctx.scale(opts.flip ? -1 : 1, 1);
  if (opts.grayscale) ctx.filter = 'grayscale(1)';
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas;
}
const canvasBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Browser can't encode ${type}`))), type, quality));

async function encodeCanvas(canvas, target, opts) {
  const q = Math.min(1, Math.max(0.05, (opts.quality ?? 82) / 100));
  if (target === 'png') return canvasBlob(canvas, 'image/png');
  if (target === 'bmp' || target === 'ico') {
    const ctx = canvas.getContext('2d');
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (target === 'bmp') return blobOf(C.bmpEncode(data, canvas.width, canvas.height), 'bmp');
    const png = await canvasBlob(canvas, 'image/png');
    return blobOf(C.icoEncode(new Uint8Array(await png.arrayBuffer()),
      Math.max(canvas.width, canvas.height)), 'ico');
  }
  const type = target === 'webp' ? 'image/webp' : 'image/jpeg';
  let blob = await canvasBlob(canvas, type, q);
  if (blob.type !== type && target === 'webp') {
    throw new Error('This browser can\'t encode WebP — try JPG');
  }
  // target size: binary-search quality, then shrink dimensions
  const targetBytes = (opts.targetKB || 0) * 1024;
  if (targetBytes && blob.size > targetBytes) {
    let lo = 0.05, hi = q, best = blob, work = canvas;
    for (let round = 0; round < 4 && best.size > targetBytes; round++) {
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const b = await canvasBlob(work, type, mid);
        if (b.size <= targetBytes) { best = b; lo = mid; } else { hi = mid; if (b.size < best.size) best = b; }
      }
      if (best.size <= targetBytes) break;
      const smaller = document.createElement('canvas');
      smaller.width = Math.max(16, Math.round(work.width * 0.8));
      smaller.height = Math.max(16, Math.round(work.height * 0.8));
      smaller.getContext('2d').drawImage(work, 0, 0, smaller.width, smaller.height);
      work = smaller; lo = 0.05; hi = q;
      best = await canvasBlob(work, type, q);
    }
    blob = best;
  }
  return blob;
}

async function convertImage(file, target, opts, onProgress) {
  const base = C.baseName(file.name);
  if (target === 'svg' && C.extOf(file.name) === 'svg') {
    return result(file.name, file, 'svg');
  }
  const img = await decodeImage(file);
  try {
  onProgress(0.4, 'Decoded');
  if (target === 'id-jpg') {
    // Exact print size: center-crop to the preset's shape, then resize.
    // Rotate/flip/black-&-white still apply; "shrink to at most KB" too
    // (handy for upload limits), though that may shrink below the preset.
    const preset = idPhotoPreset(opts.idPhotoSize);
    const flat = drawToCanvas(img, {
      maxDim: 2400, rotate: opts.rotate, flip: opts.flip,
      grayscale: opts.grayscale, background: '#ffffff',
    });
    const crop = centerCropRect(flat.width, flat.height, preset.w, preset.h);
    const canvas = document.createElement('canvas');
    canvas.width = preset.w;
    canvas.height = preset.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(flat, crop.x, crop.y, crop.w, crop.h, 0, 0, preset.w, preset.h);
    flat.width = 0; flat.height = 0;
    onProgress(0.7, 'Encoding');
    const blob = await encodeCanvas(canvas, 'jpg', {
      quality: Math.max(opts.quality ?? 90, 88), targetKB: opts.targetKB,
    });
    onProgress(1, 'Done');
    return [{ name: `${base}-id.jpg`, blob }];
  }
  const needBg = ['jpg', 'bmp', 'pdf'].includes(target);
  const canvas = drawToCanvas(img, {
    ...opts,
    maxDim: target === 'ico' ? 256 : opts.maxDim,
    background: needBg ? (opts.background || '#ffffff') : null,
  });
  if (target === 'pdf') {
    const jpg = await encodeCanvas(canvas, 'jpg', { ...opts, quality: Math.max(opts.quality ?? 90, 85) });
    const pdf = await C.imagesToPdf([{
      kind: 'jpeg', data: new Uint8Array(await jpg.arrayBuffer()),
      w: canvas.width, h: canvas.height,
    }]);
    return result(`${base}.pdf`, pdf, 'pdf');
  }
  if (target === 'svg') {
    const png = await encodeCanvas(canvas, 'png', opts);
    const b64 = C.base64EncodeBytes(new Uint8Array(await png.arrayBuffer()));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><image width="${canvas.width}" height="${canvas.height}" href="data:image/png;base64,${b64}"/></svg>`;
    return result(`${base}.svg`, svg, 'svg');
  }
  onProgress(0.7, 'Encoding');
  const blob = await encodeCanvas(canvas, target, opts);
  onProgress(1, 'Done');
  return [{ name: `${base}.${target === 'jpg' ? 'jpg' : target}`, blob }];
  } finally {
    img.close?.(); // release ImageBitmap GPU/CPU memory
  }
}

export async function imagesToOnePdf(files, opts = {}, onProgress = () => {}) {
  const images = [];
  for (let i = 0; i < files.length; i++) {
    const img = await decodeImage(files[i]);
    const canvas = drawToCanvas(img, {
      maxDim: opts.maxDim || 2000, background: '#ffffff',
      rotate: opts.rotate, flip: opts.flip, grayscale: opts.grayscale,
    });
    img.close?.();
    const jpg = await encodeCanvas(canvas, 'jpg', {
      quality: Math.max(opts.quality ?? 90, 85),
    });
    images.push({
      kind: 'jpeg', data: new Uint8Array(await jpg.arrayBuffer()),
      w: canvas.width, h: canvas.height,
    });
    onProgress((i + 1) / files.length, `Image ${i + 1}/${files.length}`);
  }
  return [{ name: 'images.pdf', blob: blobOf(await C.imagesToPdf(images), 'pdf') }];
}

// ---------------------------------------------------------------- audio
const scriptPromises = new Map();
function loadScript(relPath, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!scriptPromises.has(relPath)) {
    const url = new URL(relPath, import.meta.url).href;
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => (window[globalName]
        ? resolve(window[globalName])
        : reject(new Error(`Loaded ${relPath} but ${globalName} is missing`)));
      s.onerror = () => reject(new Error(`Failed to load ${relPath}`));
      document.head.appendChild(s);
    });
    // a transient failure must not poison every later attempt
    promise.catch(() => scriptPromises.delete(relPath));
    scriptPromises.set(relPath, promise);
  }
  return scriptPromises.get(relPath);
}

async function decodeAudio(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(`This browser can't decode .${C.extOf(file.name)} audio — MP3/WAV/OGG/FLAC/M4A work in Chrome/Edge`);
  } finally {
    ctx.close().catch(() => {});
  }
}

async function processAudio(buffer, opts) {
  const start = Math.max(0, opts.trimStart || 0);
  if (opts.trimEnd && opts.trimEnd <= start) {
    throw new Error('Trim end must be after trim start');
  }
  const end = opts.trimEnd > start ? Math.min(buffer.duration, opts.trimEnd) : buffer.duration;
  const duration = Math.max(0.01, end - start);
  const sampleRate = opts.sampleRate || buffer.sampleRate;
  const channels = opts.mono ? 1 : Math.min(2, buffer.numberOfChannels);
  const offline = new OfflineAudioContext(channels, Math.ceil(duration * sampleRate), sampleRate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  let node = src;
  if (opts.normalize) {
    let peak = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      const from = Math.floor(start * buffer.sampleRate);
      const to = Math.min(d.length, Math.ceil(end * buffer.sampleRate));
      for (let i = from; i < to; i += 16) peak = Math.max(peak, Math.abs(d[i]));
    }
    if (peak > 0.01 && peak < 0.99) {
      const gain = offline.createGain();
      gain.gain.value = Math.min(4, 0.95 / peak);
      src.connect(gain);
      node = gain;
    }
  }
  node.connect(offline.destination);
  src.start(0, start, duration);
  return offline.startRendering();
}

const toInt16 = (floats) => {
  const out = new Int16Array(floats.length);
  for (let i = 0; i < floats.length; i++) {
    const s = Math.max(-1, Math.min(1, floats[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
};

async function encodeMp3(buffer, kbps, onProgress) {
  const lamejs = await loadScript('../vendor/lame.min.js', 'lamejs');
  const channels = buffer.numberOfChannels;
  const encoder = new lamejs.Mp3Encoder(channels, buffer.sampleRate, kbps);
  const left = toInt16(buffer.getChannelData(0));
  const right = channels > 1 ? toInt16(buffer.getChannelData(1)) : null;
  const parts = [];
  const BLOCK = 1152 * 32;
  for (let i = 0; i < left.length; i += BLOCK) {
    const l = left.subarray(i, i + BLOCK);
    const chunk = right
      ? encoder.encodeBuffer(l, right.subarray(i, i + BLOCK))
      : encoder.encodeBuffer(l);
    if (chunk.length) parts.push(new Uint8Array(chunk));
    if (i % (BLOCK * 16) === 0) {
      onProgress(0.3 + 0.65 * (i / left.length), 'Encoding MP3');
      await new Promise((r) => setTimeout(r, 0)); // keep UI alive
    }
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

async function encodeOpus(buffer, target, kbps, onProgress) {
  const candidates = target === 'ogg'
    ? ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'];
  const mimeType = candidates.find((m) => window.MediaRecorder?.isTypeSupported(m));
  if (!mimeType) throw new Error('Opus recording not supported in this browser — use MP3');
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(dest);
  const recorder = new MediaRecorder(dest.stream, {
    mimeType, audioBitsPerSecond: kbps * 1000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const started = performance.now();
  const tick = setInterval(() =>
    onProgress(Math.min(0.98, (performance.now() - started) / 1000 / buffer.duration),
      'Encoding (real-time)'), 250);
  try {
    await ctx.resume(); // may start suspended under autoplay policy
    const done = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = (e) => reject(new Error(`Recorder failed: ${e.error?.message || 'unknown'}`));
      setTimeout(() => reject(new Error('Opus encoding timed out')),
        buffer.duration * 1000 + 15000);
    });
    recorder.start(250);
    src.start();
    src.onended = () => setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, 150);
    await done;
  } finally {
    clearInterval(tick);
    if (recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* already stopped */ } }
    for (const t of dest.stream.getTracks()) t.stop();
    ctx.close().catch(() => {});
  }
  const ext = mimeType.includes('ogg') ? 'ogg' : 'webm';
  return { blob: new Blob(chunks, { type: mimeType }), ext };
}

async function audioBufferToResult(buffer, target, opts, base, onProgress) {
  const kbps = opts.audioBitrate || 192;
  if (target === 'wav') {
    const channels = Array.from({ length: buffer.numberOfChannels },
      (_, c) => buffer.getChannelData(c));
    return result(`${base}.wav`, C.wavEncode(channels, buffer.sampleRate), 'wav');
  }
  if (target === 'mp3') {
    return [{ name: `${base}.mp3`, blob: await encodeMp3(buffer, kbps, onProgress) }];
  }
  if (target === 'opus' || target === 'ogg') {
    const { blob, ext } = await encodeOpus(buffer, target, Math.min(kbps, 256), onProgress);
    return [{ name: `${base}.${ext}`, blob }];
  }
  throw new Error(`Unsupported audio target ${target}`);
}

async function convertAudio(file, target, opts, onProgress) {
  onProgress(0.15, 'Decoding audio');
  const decoded = await decodeAudio(file);
  onProgress(0.3, 'Processing');
  const processed = await processAudio(decoded, opts);
  return audioBufferToResult(processed, target, opts, C.baseName(file.name), onProgress);
}

// ---------------------------------------------------------------- video
function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => resolve({ video, url });
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`This browser can't play .${C.extOf(file.name)} video — MP4/WebM work best in Chrome/Edge`));
    };
    video.src = url;
  });
}
const seekVideo = (video, time) => new Promise((resolve) => {
  const onSeeked = () => { video.removeEventListener('seeked', onSeeked); resolve(); };
  video.addEventListener('seeked', onSeeked);
  video.currentTime = Math.min(time, Math.max(0, video.duration - 0.05));
  setTimeout(resolve, 1500); // never hang forever on a bad seek
});

async function convertVideo(file, target, opts, onProgress) {
  const base = C.baseName(file.name);
  if (target === 'mp3' || target === 'wav') {
    onProgress(0.15, 'Extracting audio');
    let decoded;
    try {
      decoded = await decodeAudio(file);
    } catch {
      throw new Error('Could not extract audio track from this video in this browser');
    }
    const processed = await processAudio(decoded, opts);
    return audioBufferToResult(processed, target, opts, base, onProgress);
  }
  const { video, url } = await loadVideo(file);
  try {
    if (target === 'jpg' || target === 'png') {
      await seekVideo(video, Math.min(1, video.duration * 0.1));
      const canvas = document.createElement('canvas');
      const scale = opts.maxDim && Math.max(video.videoWidth, video.videoHeight) > opts.maxDim
        ? opts.maxDim / Math.max(video.videoWidth, video.videoHeight) : 1;
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await encodeCanvas(canvas, target, opts);
      return [{ name: `${base}-thumb.${target}`, blob }];
    }
    if (target === 'gif') {
      const fps = opts.gifFps || 10;
      const width = opts.gifWidth || 480;
      const height = Math.round(video.videoHeight * width / video.videoWidth);
      const start = Math.max(0, opts.trimStart || 0);
      const end = opts.trimEnd > start ? Math.min(video.duration, opts.trimEnd)
        : Math.min(video.duration, start + 15);
      const count = Math.max(2, Math.floor((end - start) * fps));
      if (count > 600) throw new Error('GIF too long — trim it or lower FPS (max 600 frames)');
      if (count * width * height > 90_000_000) {
        throw new Error('GIF too large for memory — lower width/FPS or trim it');
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const frames = [];
      for (let i = 0; i < count; i++) {
        await seekVideo(video, start + i / fps);
        ctx.drawImage(video, 0, 0, width, height);
        frames.push({
          rgba: ctx.getImageData(0, 0, width, height).data,
          w: width, h: height, delayCs: Math.round(100 / fps),
        });
        onProgress(i / count, `GIF frame ${i + 1}/${count}`);
      }
      return result(`${base}.gif`, C.gifEncode(frames), 'gif');
    }
    if (target === 'mp4' || target === 'webm') {
      return await transcodeVideo(video, target, opts, base, onProgress);
    }
    throw new Error(`Unsupported video target ${target}`);
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function transcodeVideo(video, target, opts, base, onProgress) {
  const candidates = target === 'mp4'
    ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4']
    : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = candidates.find((m) => window.MediaRecorder?.isTypeSupported(m));
  if (!mimeType) {
    throw new Error(target === 'mp4'
      ? 'MP4 recording not supported here (Chrome/Edge on Windows/Android support it) — try WebM'
      : 'WebM recording not supported in this browser');
  }
  const maxH = opts.videoHeight || 0;
  let w = video.videoWidth, h = video.videoHeight;
  if (maxH && h > maxH) { w = Math.round(w * maxH / h / 2) * 2; h = maxH; }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(30);
  // audio track
  let audioCtx = null;
  try {
    audioCtx = new AudioContext();
    const srcNode = audioCtx.createMediaElementSource(video);
    const dest = audioCtx.createMediaStreamDestination();
    srcNode.connect(dest);
    const mute = audioCtx.createGain();
    mute.gain.value = 0; // capture audio without playing it out loud
    srcNode.connect(mute).connect(audioCtx.destination);
    for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
  } catch { /* silent video */ }
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: (opts.videoBitrate || 2.5) * 1_000_000,
    audioBitsPerSecond: (opts.audioBitrate || 128) * 1000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = (e) => reject(new Error(`Recorder failed: ${e.error?.message || 'unknown'}`));
  });
  const start = Math.max(0, opts.trimStart || 0);
  const end = opts.trimEnd > start ? Math.min(video.duration, opts.trimEnd) : video.duration;
  await seekVideo(video, start);
  video.muted = false;
  video.volume = 1.0; // element volume would attenuate the captured track
  let raf;
  const draw = () => {
    ctx.drawImage(video, 0, 0, w, h);
    onProgress(Math.min(0.99, (video.currentTime - start) / Math.max(0.1, end - start)),
      'Converting (real-time)');
    if (!video.ended && video.currentTime < end) raf = requestAnimationFrame(draw);
    else { cancelAnimationFrame(raf); if (recorder.state !== 'inactive') recorder.stop(); }
  };
  try {
    recorder.start(500);
    await audioCtx?.resume().catch(() => {});
    await video.play();
    draw();
    await done;
  } finally {
    cancelAnimationFrame(raf);
    if (recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* stopped */ } }
    for (const t of stream.getTracks()) t.stop();
    video.pause();
    audioCtx?.close().catch(() => {});
  }
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  return [{ name: `${base}.${ext}`, blob: new Blob(chunks, { type: mimeType }) }];
}

// ---------------------------------------------------------------- PDF
let pdfjsPromise = null;
function loadPdfJs() {
  pdfjsPromise ??= (async () => {
    const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc =
      new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    return pdfjs;
  })();
  pdfjsPromise.catch(() => { pdfjsPromise = null; });
  return pdfjsPromise;
}
const loadPdfLib = () => loadScript('../vendor/pdf-lib.min.js', 'PDFLib');

async function pdfTextPages(file, opts, onProgress) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  try {
  const indices = C.parsePageRange(opts.pdfPages, doc.numPages);
  const pages = [];
  for (let i = 0; i < indices.length; i++) {
    const page = await doc.getPage(indices[i] + 1);
    const tc = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1 });
    // Locate embedded images (for [Image] placeholders in the Markdown)
    const images = [];
    try {
      const ops = await page.getOperatorList();
      const OPS = pdfjs.OPS;
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack = [];
      const mul = (m, n) => [
        m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
      ];
      for (let k = 0; k < ops.fnArray.length; k++) {
        const fn = ops.fnArray[k], args = ops.argsArray[k];
        if (fn === OPS.save) stack.push([...ctm]);
        else if (fn === OPS.restore) ctm = stack.pop() || ctm;
        else if (fn === OPS.transform) ctm = mul(ctm, args);
        else if (fn === OPS.paintFormXObjectBegin) { stack.push([...ctm]); if (args?.[0]) ctm = mul(ctm, args[0]); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject ||
                 fn === OPS.paintImageMaskXObject || fn === OPS.paintImageXObjectRepeat ||
                 fn === OPS.paintInlineImageXObjectGroup || fn === OPS.paintImageMaskXObjectGroup) {
          const w = Math.abs(ctm[0]), h = Math.abs(ctm[3]);
          // skip tiny decorations/logos; keep real figures; dedupe repeats
          const y = Math.max(ctm[5], ctm[5] + ctm[3]);
          if (w >= 40 && h >= 40 && !images.some((im) => Math.abs(im.y - y) < 4)) {
            images.push({ y });
          }
        }
      }
    } catch { /* placeholders are best-effort */ }
    pages.push({
      pageNum: indices[i] + 1,
      images,
      width: viewport.width,
      height: viewport.height,
      items: tc.items.filter((it) => 'str' in it).map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        size: Math.hypot(it.transform[2], it.transform[3]) || it.height || 12,
        font: it.fontName || '',
      })),
    });
    page.cleanup();
    onProgress(0.2 + 0.75 * ((i + 1) / indices.length), `Page ${i + 1}/${indices.length}`);
  }
  return pages;
  } finally {
    await doc.destroy().catch(() => {});
  }
}

async function convertPdf(file, target, opts, onProgress) {
  const base = C.baseName(file.name);
  if (target === 'md' || target === 'txt' || target === 'html') {
    const pages = await pdfTextPages(file, opts, onProgress);
    const md = C.pdfPagesToMarkdown(pages);
    if (!pages.some((pg) => pg.items.some((i) => i.str.trim()))) {
      throw new Error('No extractable text in this PDF (it may be scanned images — OCR is not included to keep the app tiny)');
    }
    if (target === 'md') return result(`${base}.md`, md, 'md');
    if (target === 'txt') return result(`${base}.txt`, C.pdfPagesToText(pages), 'txt');
    return result(`${base}.html`, C.mdToHtml(md, base), 'html');
  }
  if (target === 'png' || target === 'jpg') {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    try {
    const indices = C.parsePageRange(opts.pdfPages, doc.numPages);
    const scale = opts.pdfScale || 2;
    const outputs = [];
    for (let i = 0; i < indices.length; i++) {
      const page = await doc.getPage(indices[i] + 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await encodeCanvas(canvas, target, opts);
      outputs.push({
        name: `${base}-p${indices[i] + 1}.${target}`,
        blob,
      });
      page.cleanup();
      canvas.width = 0; canvas.height = 0; // release backing store
      onProgress((i + 1) / indices.length, `Rendering page ${i + 1}/${indices.length}`);
    }
    if (outputs.length === 1) return outputs;
    const zip = await C.zipCreate(await Promise.all(outputs.map(async (o) => ({
      name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()), compress: false,
    }))));
    return result(`${base}-pages.zip`, zip, 'zip');
    } finally {
      await doc.destroy().catch(() => {});
    }
  }
  if (target === 'pdf-shrink') {
    // Re-render every page smaller as JPEG and rebuild the PDF. Pages become
    // pictures, so text is no longer selectable — that's the trade for size.
    const preset = pdfShrinkPreset(opts.pdfShrink);
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    try {
      const images = [];
      for (let i = 0; i < doc.numPages; i++) {
        const page = await doc.getPage(i + 1);
        const pageSize = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: pdfShrinkScale(pageSize.width, pageSize.height, opts.pdfShrink),
        });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const jpg = await encodeCanvas(canvas, 'jpg', { quality: preset.quality });
        images.push({
          kind: 'jpeg', data: new Uint8Array(await jpg.arrayBuffer()),
          w: canvas.width, h: canvas.height,
        });
        page.cleanup();
        canvas.width = 0; canvas.height = 0; // release backing store
        onProgress((i + 1) / doc.numPages, `Shrinking page ${i + 1}/${doc.numPages}`);
      }
      const pdf = await C.imagesToPdf(images);
      // Already tiny? Hand back the original rather than a bigger "shrunk" file.
      if (pdf.length >= file.size) {
        return result(`${base}-small.pdf`, new Uint8Array(await file.arrayBuffer()), 'pdf');
      }
      return result(`${base}-small.pdf`, pdf, 'pdf');
    } finally {
      await doc.destroy().catch(() => {});
    }
  }
  if (target === 'pdf-rotate') {
    const { PDFDocument, degrees } = await loadPdfLib();
    let src;
    try {
      src = await PDFDocument.load(await file.arrayBuffer());
    } catch (err) {
      if (/encrypt|password/i.test(err?.message || '')) {
        throw new Error('This PDF is password-protected — remove the password first');
      }
      throw err;
    }
    const turn = opts.pdfRotate || 90;
    const indices = C.parsePageRange(opts.pdfPages, src.getPageCount());
    for (const i of indices) {
      const page = src.getPage(i);
      page.setRotation(degrees(rotatedAngle(page.getRotation().angle, turn)));
    }
    onProgress(0.9, 'Saving');
    return result(`${base}-rotated.pdf`, await src.save(), 'pdf');
  }
  if (target === 'pdf-split') {
    const { PDFDocument } = await loadPdfLib();
    const src = await PDFDocument.load(await file.arrayBuffer());
    const indices = C.parsePageRange(opts.pdfPages, src.getPageCount());
    const entries = [];
    for (let i = 0; i < indices.length; i++) {
      const outDoc = await PDFDocument.create();
      const [page] = await outDoc.copyPages(src, [indices[i]]);
      outDoc.addPage(page);
      entries.push({
        name: `${base}-p${indices[i] + 1}.pdf`,
        data: await outDoc.save(), compress: false,
      });
      onProgress((i + 1) / indices.length, `Splitting page ${i + 1}/${indices.length}`);
    }
    return result(`${base}-split.zip`, await C.zipCreate(entries), 'zip');
  }
  throw new Error(`Unsupported PDF target ${target}`);
}

export async function mergePdfs(files, onProgress = () => {}) {
  const { PDFDocument } = await loadPdfLib();
  const outDoc = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const src = await PDFDocument.load(await files[i].arrayBuffer());
    const pages = await outDoc.copyPages(src, src.getPageIndices());
    pages.forEach((p) => outDoc.addPage(p));
    onProgress((i + 1) / files.length, `Merging ${i + 1}/${files.length}`);
  }
  return [{ name: 'merged.pdf', blob: blobOf(await outDoc.save(), 'pdf') }];
}

export async function filesToZip(files) {
  const entries = [];
  for (const f of files) {
    entries.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  }
  return [{ name: 'swap-lite.zip', blob: blobOf(await C.zipCreate(entries), 'zip') }];
}

// ---------------------------------------------------------------- documents & sheets
async function docToMarkdown(file) {
  const ext = C.extOf(file.name);
  const buf = await file.arrayBuffer();
  switch (ext) {
    case 'docx': return C.docxToMarkdown(buf);
    case 'pptx': return C.pptxToMarkdown(buf);
    case 'odt': return C.odtToMarkdown(buf);
    case 'epub': return C.epubToMarkdown(buf);
    case 'html': case 'htm': return C.htmlToMd(C.toText(buf));
    case 'rtf': return C.rtfToText(C.toText(buf));
    case 'md': case 'markdown': case 'txt': return C.toText(buf);
    default: throw new Error(`Can't read .${ext} documents yet`);
  }
}

async function convertDoc(file, target, opts, onProgress) {
  const base = C.baseName(file.name);
  const ext = C.extOf(file.name);
  onProgress(0.3, 'Reading');
  // sheets
  if (ext === 'xlsx') {
    const sheets = await C.xlsxToSheets(await file.arrayBuffer());
    const first = sheets[0];
    if (target === 'csv') return result(`${base}.csv`, C.csvStringify(first.rows), 'csv');
    if (target === 'json') {
      const data = sheets.length === 1
        ? JSON.parse(C.csvToJson(C.csvStringify(first.rows)))
        : Object.fromEntries(sheets.map((s) => [s.name, JSON.parse(C.csvToJson(C.csvStringify(s.rows)))]));
      return result(`${base}.json`, JSON.stringify(data, null, 2), 'json');
    }
    if (target === 'md') {
      return result(`${base}.md`,
        sheets.map((s) => `## ${s.name}\n\n${C.rowsToMdTable(s.rows)}`).join('\n\n') + '\n', 'md');
    }
    if (target === 'html') {
      const md = sheets.map((s) => `## ${s.name}\n\n${C.rowsToMdTable(s.rows)}`).join('\n\n');
      return result(`${base}.html`, C.mdToHtml(md, base), 'html');
    }
  }
  if (ext === 'csv' || ext === 'tsv') {
    const text = await file.text();
    if (target === 'json') return result(`${base}.json`, C.csvToJson(text), 'json');
    if (target === 'xlsx') return result(`${base}.xlsx`, await C.rowsToXlsx(C.csvParse(text)), 'xlsx');
    if (target === 'md') return result(`${base}.md`, C.rowsToMdTable(C.csvParse(text)) + '\n', 'md');
    if (target === 'html') return result(`${base}.html`, C.mdToHtml(C.rowsToMdTable(C.csvParse(text)), base), 'html');
  }
  if (ext === 'json') {
    const text = await file.text();
    if (target === 'csv') return result(`${base}.csv`, C.jsonToCsv(text), 'csv');
    if (target === 'xlsx') return result(`${base}.xlsx`, await C.rowsToXlsx(C.csvParse(C.jsonToCsv(text))), 'xlsx');
    if (target === 'txt') return result(`${base}.json`, JSON.stringify(JSON.parse(text), null, 2), 'json');
    if (target === 'md') return result(`${base}.md`, '```json\n' + JSON.stringify(JSON.parse(text), null, 2) + '\n```\n', 'md');
  }
  if (ext === 'xml') {
    const text = await file.text();
    if (target === 'json') return result(`${base}.json`, C.xmlToJson(text), 'json');
    if (target === 'txt') return result(`${base}.txt`, text, 'txt');
  }
  // documents via markdown as the hub format
  const md = await docToMarkdown(file);
  onProgress(0.7, 'Converting');
  switch (target) {
    case 'md': return result(`${base}.md`, md, 'md');
    case 'txt': return result(`${base}.txt`, md.replace(/^#{1,6}\s+/gm, '').replace(/(\*\*|\*|`)/g, ''), 'txt');
    case 'html': return result(`${base}.html`, C.mdToHtml(md, base), 'html');
    case 'pdf': return result(`${base}.pdf`, C.textToPdf(md, { markdown: true }), 'pdf');
    case 'docx': return result(`${base}.docx`, await C.textToDocx(md, { markdown: true }), 'docx');
    default: throw new Error(`Unsupported document target ${target}`);
  }
}
