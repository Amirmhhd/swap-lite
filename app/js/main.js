import * as C from './core.js';
import {
  categoryOf, outputsFor, convertFile, mergePdfs, imagesToOnePdf, filesToZip, saveBlob,
} from './converters.js';

const $ = (id) => document.getElementById(id);
const ICONS = {
  image: '🖼️', pdf: '📄', audio: '🎵', video: '🎬',
  doc: '📝', sheet: '📊', archive: '🗜️', other: '📦',
};
let items = [];
let nextId = 1;
let busy = false;

// theme
let savedTheme = null;
try { savedTheme = localStorage.getItem('swaplite-theme'); } catch { /* storage unavailable */ }
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
else if (matchMedia('(prefers-color-scheme: light)').matches) {
  document.documentElement.dataset.theme = 'light';
}
$('themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('swaplite-theme', next); } catch { /* ignore */ }
};

// install prompt (Windows Edge/Chrome + Android Chrome)
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('installBtn').hidden = false;
});
$('installBtn').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('installBtn').hidden = true;
};

// service worker (offline) — skip inside Tauri, assets are already local
if ('serviceWorker' in navigator && !window.__TAURI__) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// PWA file handler: open files with installed SwapLite on Windows
if ('launchQueue' in window) {
  launchQueue.setConsumer(async (params) => {
    try {
      const files = [];
      for (const handle of params.files || []) files.push(await handle.getFile());
      if (files.length) addFiles(files);
    } catch { /* unreadable handle */ }
  });
}

function readOpts() {
  const num = (id) => parseFloat($(id).value) || 0;
  return {
    quality: num('optQuality') || 82,
    maxDim: num('optMaxDim'),
    targetKB: num('optTargetKB'),
    rotate: num('optRotate'),
    grayscale: $('optGrayscale').checked,
    flip: $('optFlip').checked,
    audioBitrate: num('optAudioBitrate') || 192,
    sampleRate: num('optSampleRate'),
    trimStart: num('optTrimStart'),
    trimEnd: num('optTrimEnd'),
    mono: $('optMono').checked,
    normalize: $('optNormalize').checked,
    videoHeight: num('optVideoHeight'),
    videoBitrate: num('optVideoBitrate') || 2.5,
    gifFps: num('optGifFps') || 10,
    gifWidth: num('optGifWidth') || 480,
    pdfPages: $('optPdfPages').value,
    pdfScale: num('optPdfScale') || 2,
    pdfShrink: $('optPdfShrink').value,
    pdfRotate: num('optPdfRotate') || 90,
    idPhotoSize: $('optIdPhotoSize').value,
  };
}
$('optQuality').oninput = (e) => { $('qualityOut').textContent = e.target.value; };

function defaultTarget(file) {
  const cat = categoryOf(file);
  const ext = C.extOf(file.name);
  const preferred = {
    pdf: 'md',
    image: ext === 'png' ? 'webp' : 'jpg',
    audio: 'mp3',
    video: 'mp4',
    archive: ext === 'zip' ? 'zip-extract' : 'gunzip',
    doc: ext === 'md' || ext === 'markdown' ? 'html' : 'md',
    sheet: ext === 'xlsx' || ext === 'csv' ? 'json' : 'csv',
    other: 'zip',
  }[cat];
  const options = outputsFor(file);
  return options.some((o) => o.id === preferred) ? preferred : options[0]?.id;
}

function addFiles(fileList) {
  for (const file of fileList) {
    items.push({
      id: nextId++, file, cat: categoryOf(file),
      target: defaultTarget(file), status: 'ready', label: '',
      progress: 0, outputs: null, error: null,
    });
  }
  render();
}

function render() {
  const has = items.length > 0;
  $('queueSection').hidden = !has;
  $('features').hidden = has;
  if (!has) return;
  $('queueTitle').textContent =
    `Files (${items.length}) · ${C.fmtBytes(items.reduce((a, i) => a + i.file.size, 0))}`;
  const pdfs = items.filter((i) => i.cat === 'pdf');
  const images = items.filter((i) => i.cat === 'image');
  $('mergePdfBtn').hidden = pdfs.length < 2;
  $('imagesPdfBtn').hidden = images.length < 2;
  $('zipAllBtn').hidden = items.length < 2;
  const cats = new Set(items.map((i) => i.cat));
  document.querySelectorAll('#options fieldset').forEach((fs) => {
    fs.hidden = !fs.dataset.cats.split(' ').some((c) => cats.has(c));
  });
  $('realtimeHint').hidden = !(cats.has('video') || cats.has('audio'));
  const done = items.filter((i) => i.outputs);
  $('downloadAllBtn').hidden = done.length < 2;
  const inSize = done.reduce((a, i) => a + i.file.size, 0);
  const outSize = done.reduce((a, i) =>
    a + i.outputs.reduce((x, o) => x + o.blob.size, 0), 0);
  $('summary').textContent = done.length
    ? `${done.length} converted · ${C.fmtBytes(inSize)} → ${C.fmtBytes(outSize)}` +
      (outSize < inSize ? ` (${Math.round((1 - outSize / inSize) * 100)}% smaller)` : '')
    : '';

  $('queue').innerHTML = items.map((item) => {
    const options = outputsFor(item.file).map((o) =>
      `<option value="${o.id}" ${o.id === item.target ? 'selected' : ''}>${o.label}</option>`).join('');
    const status = item.error
      ? `<div class="item-status error">⚠️ ${escapeHtml(item.error)}</div>`
      : item.outputs
        ? `<div class="item-status ok">✓ ${item.outputs.map((o) =>
            `${escapeHtml(o.name)} · ${C.fmtBytes(o.blob.size)}`).join(' &nbsp; ')}</div>`
        : item.status === 'working'
          ? `<div class="item-status">${escapeHtml(item.label || 'Working…')}</div>`
          : '';
    const outputs = item.outputs
      ? `<div class="outputs">${item.outputs.map((o, idx) =>
          `<button class="btn primary" data-download="${item.id}:${idx}">💾 Save ${escapeHtml(o.name)}</button>`).join('')}</div>`
      : '';
    return `<li class="item" data-id="${item.id}">
      <div class="item-row">
        <span class="item-icon">${ICONS[item.cat]}</span>
        <div class="item-meta">
          <div class="item-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</div>
          <div class="item-sub">${C.fmtBytes(item.file.size)} · ${item.cat}</div>
        </div>
        <label class="sr" aria-label="Convert to">
          <select data-target="${item.id}" ${item.status === 'working' ? 'disabled' : ''}>${options}</select>
        </label>
        <button class="btn ghost remove" data-remove="${item.id}" aria-label="Remove"
          ${item.status === 'working' || busy ? 'disabled' : ''}>✕</button>
      </div>
      ${item.status === 'working' ? `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(item.progress * 100)}"><div style="width:${Math.round(item.progress * 100)}%"></div></div>` : ''}
      ${status}${outputs}
    </li>`;
  }).join('');
}
const escapeHtml = (s) => C.htmlEscape(String(s));

$('queue').addEventListener('change', (e) => {
  const id = e.target.dataset?.target;
  if (!id) return;
  const item = items.find((i) => i.id === +id);
  if (item) { item.target = e.target.value; item.outputs = null; item.error = null; render(); }
});
$('queue').addEventListener('click', async (e) => {
  const removeId = e.target.dataset?.remove;
  if (removeId) { items = items.filter((i) => i.id !== +removeId); render(); return; }
  const dl = e.target.dataset?.download;
  if (dl) {
    const [id, idx] = dl.split(':').map(Number);
    const output = items.find((i) => i.id === id)?.outputs?.[idx];
    if (output) {
      try {
        await saveBlob(output.blob, output.name);
        $('summary').textContent = `✓ Saved ${output.name}`;
      } catch (err) {
        if (!/cancel/i.test(err?.message || '')) {
          $('summary').textContent = `⚠️ Save failed: ${err?.message || err}`;
        }
      }
    }
  }
});

async function runItem(item, opts) {
  item.status = 'working'; item.error = null; item.outputs = null; item.progress = 0;
  item.optsKey = JSON.stringify(opts);
  render();
  try {
    item.outputs = await convertFile(item.file, item.target, opts, (frac, label) => {
      item.progress = frac; item.label = label;
      const bar = document.querySelector(`.item[data-id="${item.id}"] .progress > div`);
      if (bar) bar.style.width = `${Math.round(frac * 100)}%`;
      const status = document.querySelector(`.item[data-id="${item.id}"] .item-status`);
      if (status) status.textContent = label;
    });
    item.status = 'done';
    // single result: save right away (browser download / native save dialog).
    // Batch results use the per-file Save buttons to avoid dialog spam.
    if (item.outputs.length === 1 && items.length === 1) {
      try {
        await saveBlob(item.outputs[0].blob, item.outputs[0].name);
        item.saved = true;
      } catch (err) {
        if (!/cancel/i.test(err?.message || '')) item.error = `Save failed: ${err?.message || err}`;
      }
    }
  } catch (err) {
    item.status = 'error';
    item.error = err?.message || String(err);
  }
  render();
}

$('convertBtn').onclick = async () => {
  if (busy) return;
  busy = true;
  $('convertBtn').disabled = true;
  $('convertBtn').textContent = 'Converting…';
  const opts = readOpts();
  const optsKey = JSON.stringify(opts);
  try {
    for (const item of [...items]) {
      if (item.status === 'done' && item.outputs && item.optsKey === optsKey) continue;
      await runItem(item, opts);
    }
  } finally {
    busy = false;
    $('convertBtn').disabled = false;
    $('convertBtn').textContent = 'Convert';
    render();
  }
};

async function runBatchAction(label, fn) {
  if (busy) return;
  busy = true;
  $('summary').textContent = label;
  try {
    const outputs = await fn(readOpts());
    for (const o of outputs) await saveBlob(o.blob, o.name);
    $('summary').textContent = `✓ ${outputs.map((o) => `${o.name} · ${C.fmtBytes(o.blob.size)}`).join(', ')}`;
  } catch (err) {
    $('summary').textContent = `⚠️ ${err?.message || err}`;
  } finally {
    busy = false;
    render();
  }
}
$('mergePdfBtn').onclick = () => runBatchAction('Merging PDFs…',
  (opts) => mergePdfs(items.filter((i) => i.cat === 'pdf').map((i) => i.file)));
$('imagesPdfBtn').onclick = () => runBatchAction('Building PDF…',
  (opts) => imagesToOnePdf(items.filter((i) => i.cat === 'image').map((i) => i.file), opts));
$('zipAllBtn').onclick = () => runBatchAction('Zipping…',
  () => filesToZip(items.map((i) => i.file)));
$('downloadAllBtn').onclick = () => runBatchAction('Zipping results…', async () => {
  const entries = [];
  for (const item of items) {
    for (const o of item.outputs || []) {
      entries.push({ name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()) });
    }
  }
  return [{ name: 'swap-lite-results.zip', blob: new Blob([await C.zipCreate(entries)], { type: 'application/zip' }) }];
});
$('clearBtn').onclick = () => { if (!busy) { items = []; render(); } };

// file picking / drag & drop / paste
const drop = $('drop');
const fileInput = $('fileInput');
drop.onclick = () => fileInput.click();
drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
fileInput.onchange = () => { addFiles(fileInput.files); fileInput.value = ''; };
document.querySelectorAll('.feature[data-accept]').forEach((card) => {
  card.onclick = () => {
    fileInput.accept = card.dataset.accept;
    fileInput.click();
    addEventListener('focus', () => { fileInput.accept = ''; }, { once: true });
  };
});
// No drag overlay screen: dropping anywhere just adds the files,
// the drop zone itself highlights while dragging over it.
addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});
addEventListener('paste', (e) => {
  if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) addFiles(files);
});

// text tools
$('textToolsCard').onclick = () => {
  $('textTools').hidden = false;
  $('textTools').scrollIntoView({ behavior: 'smooth' });
  $('textIn').focus();
};
$('closeTextTools').onclick = () => { $('textTools').hidden = true; };
$('textRun').onclick = async () => {
  const input = $('textIn').value;
  const op = $('textOp').value;
  try {
    $('textOut').value = await runTextOp(op, input);
  } catch (err) {
    $('textOut').value = `⚠️ ${err?.message || err}`;
  }
};
async function runTextOp(op, input) {
  switch (op) {
    case 'md-html': return C.mdToHtml(input);
    case 'html-md': return C.htmlToMd(input);
    case 'csv-json': return C.csvToJson(input);
    case 'json-csv': return C.jsonToCsv(input);
    case 'json-format': return JSON.stringify(JSON.parse(input), null, 2);
    case 'json-minify': return JSON.stringify(JSON.parse(input));
    case 'b64-enc': return C.base64EncodeBytes(new TextEncoder().encode(input));
    case 'b64-dec': return new TextDecoder().decode(C.base64DecodeToBytes(input));
    case 'url-enc': return encodeURIComponent(input);
    case 'url-dec': return decodeURIComponent(input);
    case 'sha256': return C.sha256Hex(new TextEncoder().encode(input));
    case 'upper': return input.toUpperCase();
    case 'lower': return input.toLowerCase();
    case 'title': return input.replace(/\b\w/g, (c) => c.toUpperCase());
    case 'count': {
      const words = input.trim() ? input.trim().split(/\s+/).length : 0;
      return `${words} words\n${input.length} characters\n${input.split('\n').length} lines\n${new TextEncoder().encode(input).length} bytes (UTF-8)`;
    }
    default: return input;
  }
}
$('textCopy').onclick = () => navigator.clipboard?.writeText($('textOut').value).catch(() => {});
$('textDownload').onclick = () =>
  saveBlob(new Blob([$('textOut').value], { type: 'text/plain' }), 'swap-lite.txt').catch(() => {});

render();
