// SwapLite core — pure, dependency-free converters.
// Runs in the browser, in Tauri (Windows/Android WebView) and in Node (tests).
// No DOM access in this file.

export const fmtBytes = (n) => {
  if (!isFinite(n)) return '?';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};

export const extOf = (name = '') => {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
};
export const baseName = (name = 'file') =>
  name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+$/, '') || 'file';

export const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml',
  ico: 'image/x-icon', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain',
  html: 'text/html', csv: 'text/csv', json: 'application/json', xml: 'application/xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
  flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm',
  mp4: 'video/mp4', mov: 'video/quicktime', zip: 'application/zip',
  gz: 'application/gzip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  epub: 'application/epub+zip',
};
export const mimeOf = (ext) => MIME[ext] || 'application/octet-stream';

const enc = new TextEncoder();
const dec = new TextDecoder();
export const toBytes = (x) =>
  x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : enc.encode(String(x));
export const toText = (x) => (typeof x === 'string' ? x : dec.decode(toBytes(x)));

// ---------------------------------------------------------------- CRC32 / ZIP
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function streamThrough(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export const deflateRaw = (b) => streamThrough(b, new CompressionStream('deflate-raw'));
export const inflateRaw = (b) => streamThrough(b, new DecompressionStream('deflate-raw'));
export const gzipBytes = (b) => streamThrough(b, new CompressionStream('gzip'));
export const gunzipBytes = (b) => streamThrough(b, new DecompressionStream('gzip'));
const zlibBytes = (b) => streamThrough(b, new CompressionStream('deflate'));

/** entries: [{name, data:Uint8Array, compress?:boolean}] -> Uint8Array (zip) */
export async function zipCreate(entries) {
  if (entries.length > 65535) throw new Error('Too many files for one ZIP (max 65,535)');
  const chunks = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  for (const e of entries) {
    const nameBytes = enc.encode(e.name.replace(/\\/g, '/'));
    const data = toBytes(e.data);
    if (data.length > 0xffffffff) throw new Error(`"${e.name}" is over 4 GB — too large for this ZIP writer`);
    let stored = data;
    let method = 0;
    if (e.compress !== false && data.length > 64 && typeof CompressionStream !== 'undefined') {
      try {
        const c = await deflateRaw(data);
        if (c.length < data.length) { stored = c; method = 8; }
      } catch { /* store uncompressed */ }
    }
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, method, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, stored.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, stored);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, method, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, stored.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + stored.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

/** -> [{name, data:Uint8Array}] (directories skipped). CRC + sizes verified,
 *  decompressed total capped so a zip bomb can't exhaust memory. */
export async function zipRead(input, { maxTotalBytes = 512 * 1024 * 1024, maxEntries = 10000 } = {}) {
  const buf = toBytes(input);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const bad = (why) => new Error(`Corrupt ZIP: ${why}`);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP file');
  const count = view.getUint16(eocd + 10, true);
  if (count > maxEntries) throw bad(`too many entries (${count})`);
  let p = view.getUint32(eocd + 16, true);
  const out = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || view.getUint32(p, true) !== 0x02014b50) throw bad('bad central directory');
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const rawSize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOff = view.getUint32(p + 42, true);
    if (p + 46 + nameLen > buf.length) throw bad('truncated entry name');
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    total += rawSize;
    if (total > maxTotalBytes) {
      throw new Error(`ZIP expands to over ${Math.round(maxTotalBytes / 1048576)} MB — refusing (possible zip bomb)`);
    }
    if (localOff + 30 > buf.length || view.getUint32(localOff, true) !== 0x04034b50) {
      throw bad(`bad local header for ${name}`);
    }
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) throw bad(`truncated data for ${name}`);
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = new Uint8Array(comp);
    else if (method === 8) data = await inflateRaw(comp);
    else throw new Error(`Unsupported ZIP compression method ${method} (${name})`);
    if (data.length !== rawSize) throw bad(`size mismatch for ${name}`);
    if (crc32(data) !== crc) throw bad(`CRC mismatch for ${name} — file is damaged`);
    out.push({ name, data });
  }
  return out;
}
const zipMap = async (input) => new Map((await zipRead(input)).map((e) => [e.name, e.data]));

// ---------------------------------------------------------------- CSV / JSON
export function csvParse(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  const s = String(text).replace(/^\uFEFF/, '');
  // detect delimiter from the first line (outside quotes)
  const firstLine = s.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const delim = [',', ';', '\t']
    .map((d) => [d, firstLine.split(d).length - 1])
    .sort((a, b) => b[1] - a[1])[0][0];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"' && field === '') inQ = true;
    else if (c === delim) {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}
export function csvStringify(rows) {
  return rows.map((r) => r.map((v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n') + '\n';
}
const coerce = (v) => {
  if (v === '') return '';
  if (/^-?(0|[1-9]\d*)$/.test(v) && v.replace('-', '').length <= 15) return parseInt(v, 10);
  if (/^-?\d*\.\d+([eE][-+]?\d+)?$/.test(v)) return parseFloat(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null') return null;
  return v;
};
export function csvToJson(text) {
  const rows = csvParse(text);
  if (!rows.length) return '[]';
  const head = rows[0].map((h, i) => h.trim() || `col${i + 1}`);
  const objs = rows.slice(1).map((r) =>
    Object.fromEntries(head.map((h, i) => [h, coerce((r[i] ?? '').trim())])));
  return JSON.stringify(objs, null, 2);
}
export function jsonToCsv(text) {
  const data = JSON.parse(text);
  const arr = Array.isArray(data) ? data : [data];
  if (!arr.length) return '';
  if (typeof arr[0] !== 'object' || arr[0] === null) {
    return csvStringify([['value'], ...arr.map((v) => [v])]);
  }
  const keys = [...new Set(arr.flatMap((o) => Object.keys(o || {})))];
  return csvStringify([keys, ...arr.map((o) =>
    keys.map((k) => {
      const v = o?.[k];
      return v != null && typeof v === 'object' ? JSON.stringify(v) : v ?? '';
    }))]);
}
export function rowsToMdTable(rows) {
  if (!rows.length) return '';
  const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const head = rows[0];
  const lines = [
    `| ${head.map(esc).join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.slice(1).map((r) => `| ${head.map((_, i) => esc(r[i])).join(' | ')} |`),
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------------- Markdown <-> HTML
export const htmlEscape = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
const htmlUnescape = (s) => String(s)
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

const safeUrl = (u) => {
  const t = String(u).trim();
  if (/^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return '#'; // javascript:, data:, vbscript: …
  return t; // relative path
};
function inlineMd(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(`<code>${htmlEscape(c)}</code>`) - 1}\u0000`);
  s = htmlEscape(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img alt="${alt}" src="${safeUrl(src)}">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => `<a href="${safeUrl(href)}">${text}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
}

export function mdToHtml(md, title = 'Document') {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0, inList = null, inCode = false, codeBuf = [], para = [];
  const flushPara = () => {
    if (para.length) { out.push(`<p>${inlineMd(para.join(' '))}</p>`); para = []; }
  };
  const closeList = () => { if (inList) { out.push(`</${inList}>`); inList = null; } };
  while (i < lines.length) {
    const line = lines[i++];
    if (/^```/.test(line)) {
      if (inCode) { out.push(`<pre><code>${htmlEscape(codeBuf.join('\n'))}</code></pre>`); codeBuf = []; inCode = false; }
      else { flushPara(); closeList(); inCode = true; }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushPara(); closeList(); out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushPara(); closeList(); out.push('<hr>'); continue; }
    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i] || '')) {
      flushPara(); closeList();
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line); i++; // skip separator
      const body = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(cells(lines[i++]));
      out.push('<table><thead><tr>' + head.map((c) => `<th>${inlineMd(c)}</th>`).join('') +
        '</tr></thead><tbody>' +
        body.map((r) => '<tr>' + head.map((_, j) => `<td>${inlineMd(r[j] || '')}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>');
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (inList !== kind) { closeList(); out.push(`<${kind}>`); inList = kind; }
      out.push(`<li>${inlineMd((ul || ol)[1])}</li>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushPara(); closeList();
      out.push(`<blockquote>${inlineMd(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    if (!line.trim()) { flushPara(); closeList(); continue; }
    para.push(line.trim());
  }
  if (inCode) out.push(`<pre><code>${htmlEscape(codeBuf.join('\n'))}</code></pre>`);
  flushPara(); closeList();
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${htmlEscape(title)}</title><style>` +
    `body{font:16px/1.65 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1a1a1a}` +
    `code{background:#eee;padding:.1em .3em;border-radius:4px}pre{background:#111;color:#eee;padding:1rem;overflow:auto;border-radius:8px}` +
    `pre code{background:none;color:inherit}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.35em .6em}` +
    `img{max-width:100%}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1rem;color:#555}</style></head>` +
    `<body>\n${out.join('\n')}\n</body></html>\n`;
}

export function htmlToMd(html) {
  let s = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|noscript)[\s\S]*?<\/\1>/gi, '');
  const pres = [];
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) =>
    `\n\n\u0001${pres.push('```\n' + htmlUnescape(c.replace(/<[^>]+>/g, '')).trim() + '\n```') - 1}\u0001\n\n`);
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_, n, c) => `\n\n${'#'.repeat(+n)} ${stripTags(c).trim()}\n\n`);
  s = s.replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, (_, src) => `![](${safeUrl(src)})`);
  s = s.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, c) => `[${stripTags(c).trim() || href}](${safeUrl(href)})`);
  s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, c) => `**${stripTags(c).trim()}**`);
  s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, c) => `*${stripTags(c).trim()}*`);
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `\`${stripTags(c)}\``);
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => `\n- ${stripTags(c).trim()}`);
  s = s.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, c) => {
    const cells = [...c.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((m) => stripTags(m[1]).trim().replace(/\|/g, '\\|'));
    return cells.length ? `\n| ${cells.join(' | ')} |` : '';
  });
  s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_, c) => `\n\n> ${stripTags(c).trim()}\n\n`);
  s = s.replace(/<hr[^>]*>/gi, '\n\n---\n\n');
  s = s.replace(/<br[^>]*>/gi, '\n');
  s = s.replace(/<\/(p|div|section|article|ul|ol|table|header|footer|main|figure)>/gi, '\n\n');
  s = stripTags(s);
  s = htmlUnescape(s);
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => pres[+i]);
  // add a separator row after the first row of each table block
  s = s.replace(/(^\|.*\|$)(\n\|)/gm, (m, row, nl) => {
    const cols = row.split('|').length - 2;
    return `${row}\n| ${Array(Math.max(1, cols)).fill('---').join(' | ')} |${nl}`;
  });
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
function stripTags(s) {
  return String(s).replace(/<[^>]+>/g, '');
}

// ---------------------------------------------------------------- PDF text -> Markdown
// pages: [{items:[{str,x,y,size,font}], width, height}]  (PDF coords, y up)
function pageLines(page) {
  const items = page.items.filter((it) => it.str && it.str.trim());
  items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const lines = [];
  for (const it of items) {
    const tol = Math.max(2, it.size * 0.45);
    // Grouping must keep the original semantics: the FIRST line (highest
    // y) within tol wins, not the closest/last one. Items are sorted by y
    // descending and a line's y is its first item's y, so `lines` is
    // always in descending-y order and every line has y >= it.y. That
    // makes the first match findable without scanning all lines (the old
    // lines.find was O(items x lines) on dense pages):
    // - fast path: the last line matches and the line above it is already
    //   out of tolerance, so no earlier line can match (common case:
    //   consecutive items on the same line);
    // - otherwise binary-search for the first line with y <= it.y + tol,
    //   which is exactly the first line within tol, if one exists.
    let line = null;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= tol &&
        (lines.length < 2 || lines[lines.length - 2].y > it.y + tol)) {
      line = last;
    } else if (lines.length) {
      let lo = 0, hi = lines.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].y > it.y + tol) lo = mid + 1; else hi = mid;
      }
      if (lo < lines.length && Math.abs(lines[lo].y - it.y) <= tol) line = lines[lo];
    }
    if (!line) { line = { y: it.y, items: [], size: it.size }; lines.push(line); }
    line.items.push(it);
    line.size = Math.max(line.size, it.size);
  }
  lines.sort((a, b) => b.y - a.y);
  for (const line of lines) {
    // RTL scripts (Persian/Arabic/Hebrew): PDF items are placed visually,
    // so reading order is right-to-left. Sorting left-to-right reverses
    // every line into gibberish.
    const joined = line.items.map((it) => it.str).join('');
    const rtlChars = (joined.match(/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g) || []).length;
    const rtl = rtlChars > joined.replace(/\s/g, '').length * 0.3;
    line.items.sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
    let text = '';
    let prev = null;
    for (const it of line.items) {
      if (prev) {
        const gap = rtl
          ? prev.x - (it.x + (it.w || it.str.length * it.size * 0.5))
          : it.x - (prev.x + (prev.w || prev.str.length * prev.size * 0.5));
        if (!rtl && gap > it.size * 4) text += ' | ';
        else if (gap > it.size * 0.18 && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' ';
      }
      // NFKC folds Arabic presentation forms back to normal letters
      text += it.str.normalize('NFKC');
      prev = it;
    }
    line.text = text.replace(/\s+/g, ' ').trim();
    line.bold = line.items.some((it) => /bold|black|heavy/i.test(it.font || ''));
  }
  const out = lines.filter((l) => l.text);
  // Image placeholders at their vertical position, so an AI reading the
  // Markdown knows a figure was here and can infer it from the caption /
  // surrounding text. No image bytes, no tokens wasted.
  for (const img of page.images || []) {
    out.push({
      y: img.y, size: 12, items: [], bold: false, image: true,
      text: `[Image${page.pageNum ? ` — page ${page.pageNum}` : ''}]`,
    });
  }
  out.sort((a, b) => b.y - a.y);
  return out;
}

export function pdfPagesToMarkdown(pages, { pageBreaks = false } = {}) {
  const allLines = pages.map(pageLines);
  // body font size = length-weighted median
  const sizes = [];
  for (const lines of allLines) for (const l of lines) { if (l.image) continue;
    for (let k = 0; k < Math.min(20, l.text.length); k++) sizes.push(l.size);
  }
  sizes.sort((a, b) => a - b);
  const body = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 12;
  // strip repeated headers/footers (same first/last line on most pages)
  if (pages.length >= 3) {
    const freq = (pick) => {
      const m = new Map();
      for (const lines of allLines) {
        const t = pick(lines.filter((l) => !l.image))?.text;
        if (t) m.set(t, (m.get(t) || 0) + 1);
      }
      return new Set([...m].filter(([, c]) => c >= pages.length * 0.6).map(([t]) => t));
    };
    const heads = freq((l) => l[0]);
    const foots = freq((l) => l[l.length - 1]);
    const pageNum = /^[-–—\s]*\d{1,4}[-–—\s]*$/;
    for (const lines of allLines) {
      while (lines.length && (heads.has(lines[0].text) || pageNum.test(lines[0].text))) lines.shift();
      while (lines.length && (foots.has(lines[lines.length - 1].text) || pageNum.test(lines[lines.length - 1].text))) lines.pop();
    }
  }
  const outPages = [];
  for (const lines of allLines) {
    const out = [];
    let prev = null;
    for (const line of lines) {
      const ratio = line.size / body;
      let kind = 'p';
      let text = line.text;
      if (ratio >= 1.85) kind = '#';
      else if (ratio >= 1.45) kind = '##';
      else if (ratio >= 1.22) kind = '###';
      else if (ratio >= 1.1 && line.bold && text.length < 90) kind = '####';
      const bullet = /^[•·▪◦*]\s+(.*)$/.exec(text) || /^[-–]\s+(.*)$/.exec(text);
      const numbered = /^\d{1,3}[.)]\s+/.test(text);
      if (kind === 'p' && bullet) { kind = 'li'; text = bullet[1]; }
      else if (kind === 'p' && numbered) kind = 'li';
      const gap = prev ? (prev.y - line.y) : Infinity;
      const bigGap = gap > Math.max(prev?.size || body, line.size) * 1.65;
      if (!prev) { /* first line */ }
      else if (kind !== 'p' || prev.kind !== 'p') out.push('');
      else if (bigGap) out.push('');
      else if (out.length) out[out.length - 1] += ' '; // wrapped line: join paragraph
      if (line.image) { out.push(''); out.push(text); out.push(''); }
      else if (kind === 'p' && prev?.kind === 'p' && !bigGap && out.length && out[out.length - 1] !== '') {
        out[out.length - 1] += text;
      } else if (kind === 'li') {
        out.push(numbered ? text : `- ${text}`);
      } else if (kind === 'p') {
        out.push(text);
      } else {
        out.push(`${kind} ${text}`);
      }
      prev = { ...line, kind };
    }
    outPages.push(out.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  }
  return outPages.filter(Boolean).join(pageBreaks ? '\n\n---\n\n' : '\n\n') + '\n';
}
export function pdfPagesToText(pages) {
  return pages.map((p) => pageLines(p).map((l) => l.text).join('\n')).join('\n\n') + '\n';
}
export function parsePageRange(spec, total) {
  if (!spec || !String(spec).trim()) return Array.from({ length: total }, (_, i) => i);
  const set = new Set();
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!m) throw new Error(`Invalid page range "${spec}" — use e.g. 1-3,5`);
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let pg = Math.max(1, Math.min(a, b)); pg <= Math.min(total, Math.max(a, b)); pg++) {
      if (pg >= 1 && pg <= total) set.add(pg - 1);
    }
  }
  if (!set.size) throw new Error(`Page range "${spec}" selects no pages (document has ${total})`);
  return [...set].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- make PDFs
const pdfEsc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
// Helvetica/WinAnsi: keep Latin-1, replace the rest (documented limitation).
const winAnsi = (s) => [...String(s)].map((ch) => {
  const c = ch.codePointAt(0);
  if (c < 256) return ch;
  return { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '•': '-' }[ch] || '?';
}).join('');

const latin1Bytes = (s) => Uint8Array.from(String(s), (ch) => Math.min(255, ch.codePointAt(0)));
function buildPdf(objects) {
  // objects: array of strings/Uint8Array, 1-based; returns Uint8Array
  const chunks = [enc.encode('%PDF-1.4\n')];
  const offsets = [0];
  let pos = chunks[0].length;
  objects.forEach((body, idx) => {
    offsets.push(pos);
    const head = enc.encode(`${idx + 1} 0 obj\n`);
    const tail = enc.encode('\nendobj\n');
    const b = typeof body === 'string' ? enc.encode(body) : body;
    chunks.push(head, b, tail);
    pos += head.length + b.length + tail.length;
  });
  const xrefPos = pos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(enc.encode(xref));
  const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
const streamObj = (dict, dataBytes) => {
  const head = enc.encode(`<< ${dict} /Length ${dataBytes.length} >>\nstream\n`);
  const tail = enc.encode('\nendstream');
  const out = new Uint8Array(head.length + dataBytes.length + tail.length);
  out.set(head); out.set(dataBytes, head.length); out.set(tail, head.length + dataBytes.length);
  return out;
};

/** Markdown/plain text -> simple, clean A4 PDF. */
export function textToPdf(text, { markdown = true } = {}) {
  const W = 595, H = 842, M = 52;
  const pages = [[]];
  let y = H - M;
  const addLine = (str, size, bold, gapBefore = 0) => {
    y -= gapBefore;
    if (y < M + size) { pages.push([]); y = H - M; }
    pages[pages.length - 1].push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${M} ${y.toFixed(1)} Td (${pdfEsc(winAnsi(str))}) Tj ET`);
    y -= size * 1.45;
  };
  const wrap = (str, size) => {
    const max = Math.floor((W - 2 * M) / (size * 0.5));
    const words = str.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; }
      else cur = (cur + ' ' + w).trim();
      while (cur.length > max) { lines.push(cur.slice(0, max)); cur = cur.slice(max); }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { y -= 8; continue; }
    const h = markdown && /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const size = [22, 17, 14, 12][h[1].length - 1];
      for (const l of wrap(stripMd(h[2]), size)) addLine(l, size, true, 6);
    } else if (markdown && /^\s*[-*]\s+/.test(line)) {
      const body = stripMd(line.replace(/^\s*[-*]\s+/, ''));
      wrap(body, 11).forEach((l, i) => addLine((i === 0 ? '-  ' : '    ') + l, 11, false));
    } else if (markdown && /^```/.test(line)) {
      continue;
    } else {
      for (const l of wrap(markdown ? stripMd(line) : line, 11)) addLine(l, 11, false);
    }
  }
  const objects = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[2] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  // F2 shares object slot trick: use separate font object appended at end instead
  const boldId = 4 + pages.length * 2;
  pages.forEach((cmds, i) => {
    const contentId = pageIds[i] + 1;
    objects[pageIds[i] - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 ${boldId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId - 1] = streamObj('', latin1Bytes(cmds.join('\n')));
  });
  objects[boldId - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  return buildPdf(objects);
}
const stripMd = (s) => s
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__|\*|_|~~|`)/g, '');

/** images: [{kind:'jpeg',data,w,h} | {kind:'rgb',data(RGB bytes),w,h}] -> PDF */
export async function imagesToPdf(images) {
  const objects = [];
  const pageIds = images.map((_, i) => 3 + i * 3);
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${images.length} >>`;
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const landscape = img.w > img.h;
    const W = landscape ? 842 : 595, H = landscape ? 595 : 842, M = 28;
    const scale = Math.min((W - 2 * M) / img.w, (H - 2 * M) / img.h);
    const dw = img.w * scale, dh = img.h * scale;
    const x = (W - dw) / 2, y = (H - dh) / 2;
    const pageId = pageIds[i], imgId = pageId + 1, contentId = pageId + 2;
    objects[pageId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
      `/Resources << /XObject << /Im ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    if (img.kind === 'jpeg') {
      objects[imgId - 1] = streamObj(
        `/Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, img.data);
    } else {
      const comp = await zlibBytes(img.data);
      objects[imgId - 1] = streamObj(
        `/Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, comp);
    }
    objects[contentId - 1] = streamObj('',
      enc.encode(`q ${dw.toFixed(1)} 0 0 ${dh.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)} cm /Im Do Q`));
  }
  return buildPdf(objects);
}

// ---------------------------------------------------------------- audio / image encoders
/** channels: Float32Array[] -> 16-bit PCM WAV bytes */
export function wavEncode(channels, sampleRate) {
  if (!channels?.length || !channels[0]?.length) throw new Error('No audio data to encode');
  const nCh = channels.length;
  const len = channels[0].length;
  const buf = new ArrayBuffer(44 + len * nCh * 2);
  const v = new DataView(buf);
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + len * nCh * 2, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, nCh, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nCh * 2, true); v.setUint16(32, nCh * 2, true);
  v.setUint16(34, 16, true); wstr(36, 'data'); v.setUint32(40, len * nCh * 2, true);
  let p = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      p += 2;
    }
  }
  return new Uint8Array(buf);
}

/** rgba: Uint8ClampedArray -> 32-bit BMP bytes */
export function bmpEncode(rgba, w, h) {
  const rowSize = w * 4;
  const buf = new ArrayBuffer(54 + rowSize * h);
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  u8.set([0x42, 0x4d]); // BM
  v.setUint32(2, buf.byteLength, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, w, true);
  v.setInt32(22, h, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 32, true);
  v.setUint32(34, rowSize * h, true);
  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < w; x++) {
      const s = srcRow + x * 4, d = dstRow + x * 4;
      u8[d] = rgba[s + 2]; u8[d + 1] = rgba[s + 1]; u8[d + 2] = rgba[s]; u8[d + 3] = rgba[s + 3];
    }
  }
  return u8;
}

/** Wrap a PNG (<=256px) as .ico */
export function icoEncode(pngBytes, size) {
  const out = new Uint8Array(22 + pngBytes.length);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, 1, true);
  out[6] = size >= 256 ? 0 : size;
  out[7] = size >= 256 ? 0 : size;
  v.setUint16(10, 1, true);
  v.setUint16(12, 32, true);
  v.setUint32(14, pngBytes.length, true);
  v.setUint32(18, 22, true);
  out.set(pngBytes, 22);
  return out;
}

/** frames: [{rgba,w,h,delayCs}] -> animated GIF (fixed 256-colour palette) */
export function gifEncode(frames) {
  if (!frames?.length) throw new Error('No frames to encode as GIF');
  const { w, h } = frames[0];
  const palette = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    palette[i * 3] = ((i >> 5) & 7) * 255 / 7;
    palette[i * 3 + 1] = ((i >> 2) & 7) * 255 / 7;
    palette[i * 3 + 2] = (i & 3) * 255 / 3;
  }
  const chunks = [];
  const push = (...b) => chunks.push(new Uint8Array(b.flat()));
  push([...'GIF89a'].map((c) => c.charCodeAt(0)));
  push([w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0]);
  chunks.push(palette);
  if (frames.length > 1) {
    push([0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0]);
  }
  for (const frame of frames) {
    const delay = frame.delayCs ?? 10;
    push([0x21, 0xf9, 4, 0, delay & 255, delay >> 8, 0, 0]);
    push([0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0]);
    const pixels = new Uint8Array(w * h);
    const rgba = frame.rgba;
    for (let i = 0; i < w * h; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      pixels[i] = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
    }
    chunks.push(new Uint8Array([8]));
    chunks.push(gifLzw(pixels));
  }
  push([0x3b]);
  const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
function gifLzw(pixels) {
  const CLEAR = 256, EOI = 257;
  const out = [];
  let cur = 0, curBits = 0;
  let codeSize = 9, nextCode = 258;
  let dict = new Map();
  const emit = (code) => {
    cur |= code << curBits;
    curBits += codeSize;
    while (curBits >= 8) { out.push(cur & 255); cur >>= 8; curBits -= 8; }
  };
  emit(CLEAR);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 8) | k;
    if (dict.has(key)) {
      prefix = dict.get(key);
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(CLEAR);
        dict = new Map();
        nextCode = 258;
        codeSize = 9;
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(EOI);
  if (curBits > 0) out.push(cur & 255);
  // split into <=255-byte sub-blocks
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) {
    const slice = out.slice(i, i + 255);
    blocks.push(slice.length, ...slice);
  }
  blocks.push(0);
  return new Uint8Array(blocks);
}

// ---------------------------------------------------------------- misc utilities
export function base64EncodeBytes(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode(...bytes.subarray(i, i + CH));
  }
  return btoa(s);
}
export function base64DecodeToBytes(text) {
  const clean = String(text).replace(/^data:[^,]+,/, '').replace(/\s/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', toBytes(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function xmlToJson(xml) {
  const s = String(xml).replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  const root = {};
  const stack = [{ name: null, node: root }];
  let m;
  while ((m = tokenRe.exec(s))) {
    if (m[5] !== undefined) {
      const t = htmlUnescape(m[5]).trim();
      if (t) {
        const top = stack[stack.length - 1].node;
        top['#text'] = top['#text'] ? `${top['#text']} ${t}` : t;
      }
      continue;
    }
    const [, closing, name, attrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const node = {};
    for (const a of attrs.matchAll(/([\w:.-]+)="([^"]*)"/g)) node[`@${a[1]}`] = htmlUnescape(a[2]);
    const parent = stack[stack.length - 1].node;
    if (parent[name] === undefined) parent[name] = node;
    else if (Array.isArray(parent[name])) parent[name].push(node);
    else parent[name] = [parent[name], node];
    if (!selfClose) stack.push({ name, node });
  }
  const simplify = (n) => {
    if (typeof n !== 'object' || n === null) return n;
    const keys = Object.keys(n);
    if (keys.length === 1 && keys[0] === '#text') return coerce(n['#text']);
    if (keys.length === 0) return '';
    return Object.fromEntries(keys.map((k) => [
      k, Array.isArray(n[k]) ? n[k].map(simplify) : simplify(n[k]),
    ]));
  };
  return JSON.stringify(simplify(root), null, 2);
}

export function rtfToText(rtf) {
  let s = String(rtf);
  s = s.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\}\}/g, '');
  s = s.replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode((+n + 65536) % 65536));
  s = s.replace(/\\par[d]?\b/g, '\n').replace(/\\tab\b/g, '\t')
    .replace(/\\line\b/g, '\n').replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '');
  return s.split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// ---------------------------------------------------------------- Office / ebook formats
const xmlText = (xml, tag) =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))]
    .map((m) => htmlUnescape(stripTags(m[1])));

export async function docxToMarkdown(input) {
  const files = await zipMap(input);
  const doc = files.get('word/document.xml');
  if (!doc) throw new Error('Not a .docx file');
  const xml = toText(doc);
  const rels = new Map();
  const relXml = files.get('word/_rels/document.xml.rels');
  if (relXml) {
    for (const m of toText(relXml).matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) rels.set(m[1], m[2]);
  }
  const runText = (inner) => {
    let out = '';
    // hyperlinks first-class, other runs plain/formatted
    const tokenRe = /<w:hyperlink[^>]*r:id="([^"]+)"[^>]*>([\s\S]*?)<\/w:hyperlink>|<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
    let m;
    while ((m = tokenRe.exec(inner))) {
      if (m[1]) {
        const label = xmlText(m[2], 'w:t').join('');
        const url = rels.get(m[1]);
        out += url ? `[${label}](${url})` : label;
      } else {
        const run = m[3];
        let t = xmlText(run, 'w:t').join('');
        if (/<w:tab[\s/>]/.test(run)) t += '\t';
        if (/<w:br[\s/>]/.test(run)) t += '\n';
        if (!t.trim()) { out += t; continue; }
        const bold = /<w:b(?:\s[^>]*)?\/>|<w:b>/.test(run) && !/<w:b w:val="(?:false|0)"/.test(run);
        const italic = /<w:i(?:\s[^>]*)?\/>|<w:i>/.test(run) && !/<w:i w:val="(?:false|0)"/.test(run);
        if (bold) t = `**${t.trim()}**`;
        else if (italic) t = `*${t.trim()}*`;
        out += t;
      }
    }
    return out;
  };
  const paraToMd = (p) => {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] || '';
    const text = runText(p).trim();
    if (!text) return '';
    const heading = /^Heading(\d)$/i.exec(style) || (/^Title$/i.test(style) ? [null, '1'] : null);
    if (heading) return `${'#'.repeat(Math.min(6, +heading[1]))} ${text.replace(/\*\*/g, '')}`;
    if (/<w:numPr>/.test(p)) {
      const level = +(/<w:ilvl w:val="(\d+)"/.exec(p)?.[1] || 0);
      return `${'  '.repeat(level)}- ${text}`;
    }
    if (/Quote/i.test(style)) return `> ${text}`;
    return text;
  };
  const blocks = [];
  const tblRanges = [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length, xml: m[1] }));
  const events = [];
  for (const t of tblRanges) events.push({ at: t.start, kind: 'tbl', xml: t.xml });
  for (const m of xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    if (tblRanges.some((t) => m.index >= t.start && m.index < t.end)) continue;
    events.push({ at: m.index, kind: 'p', xml: m[1] });
  }
  events.sort((a, b) => a.at - b.at);
  for (const ev of events) {
    if (ev.kind === 'p') {
      const md = paraToMd(ev.xml);
      if (md) blocks.push(md);
    } else {
      const rows = [...ev.xml.matchAll(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g)].map((tr) =>
        [...tr[1].matchAll(/<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/g)].map((tc) =>
          [...tc[1].matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)]
            .map((p) => runText(p[1]).trim()).join(' ')));
      if (rows.length) blocks.push(rowsToMdTable(rows));
    }
  }
  return blocks.join('\n\n') + '\n';
}

export async function xlsxToSheets(input) {
  const files = await zipMap(input);
  const shared = [];
  const ss = files.get('xl/sharedStrings.xml');
  if (ss) {
    for (const si of toText(ss).matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      shared.push(xmlText(si[1], 't').join(''));
    }
  }
  const wb = toText(files.get('xl/workbook.xml') || '');
  const rels = new Map();
  const relXml = files.get('xl/_rels/workbook.xml.rels');
  if (relXml) {
    for (const m of toText(relXml).matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) rels.set(m[1], m[2]);
  }
  const sheetDefs = [...wb.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)]
    .map((m) => ({ name: htmlUnescape(m[1]), target: rels.get(m[2]) }));
  if (!sheetDefs.length) {
    for (const name of files.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) sheetDefs.push({ name, target: name.slice(3) });
    }
  }
  const colIndex = (ref) => {
    let n = 0;
    for (const ch of /^[A-Z]+/.exec(ref)?.[0] || 'A') n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  const sheets = [];
  for (const def of sheetDefs) {
    const clean = def.target?.replace(/^\//, '');
    const path = clean?.startsWith('xl/') ? clean : `xl/${clean}`;
    const xml = files.get(path) || files.get(def.target);
    if (!xml) continue;
    const rows = [];
    for (const rowM of toText(xml).matchAll(/<row([^>]*)>([\s\S]*?)<\/row>|<row([^>]*)\/>/g)) {
      const rowNum = +(/r="(\d+)"/.exec(rowM[1] || rowM[3] || '')?.[1] || rows.length + 1);
      const cells = [];
      for (const c of (rowM[2] || '').matchAll(/<c\s+([^>]*)>([\s\S]*?)<\/c>|<c\s+([^>]*)\/>/g)) {
        const attrs = c[1] || c[3] || '';
        const inner = c[2] || '';
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1] || '';
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        let value = '';
        if (type === 's') value = shared[+(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? -1)] ?? '';
        else if (type === 'inlineStr') value = xmlText(inner, 't').join('');
        else if (type === 'b') value = /<v>1<\/v>/.test(inner) ? 'true' : 'false';
        else value = /<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? '';
        cells[colIndex(ref)] = htmlUnescape(String(value));
      }
      while (rows.length < rowNum - 1) rows.push([]);
      rows[rowNum - 1] = Array.from({ length: cells.length }, (_, i) => cells[i] ?? '');
    }
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    sheets.push({ name: def.name, rows });
  }
  if (!sheets.length) throw new Error('No sheets found — not a valid .xlsx?');
  return sheets;
}

export async function odtToMarkdown(input) {
  const files = await zipMap(input);
  const xml = files.get('content.xml');
  if (!xml) throw new Error('Not an .odt file');
  const out = [];
  for (const m of toText(xml).matchAll(/<text:(h|p)[^>]*>([\s\S]*?)<\/text:\1>/g)) {
    const text = htmlUnescape(m[2].replace(/<text:s[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '')).trim();
    if (!text) continue;
    out.push(m[1] === 'h' ? `## ${text}` : text);
  }
  if (!out.length) throw new Error('No text found in this .odt');
  return out.join('\n\n') + '\n';
}

export async function pptxToMarkdown(input) {
  const files = await zipMap(input);
  const slides = [...files.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => (+/(\d+)/.exec(a)[1]) - (+/(\d+)/.exec(b)[1]));
  if (!slides.length) throw new Error('Not a .pptx file');
  const out = [];
  slides.forEach((name, idx) => {
    const xml = toText(files.get(name));
    const paras = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map((p) => xmlText(p[1], 'a:t').join('').trim())
      .filter(Boolean);
    if (!paras.length) return;
    out.push(`## ${idx + 1}. ${paras[0]}`);
    for (const p of paras.slice(1)) out.push(`- ${p}`);
  });
  return out.join('\n\n') + '\n';
}

export async function epubToMarkdown(input) {
  const files = await zipMap(input);
  let order = [];
  const container = files.get('META-INF/container.xml');
  const opfPath = container
    ? /full-path="([^"]+)"/.exec(toText(container))?.[1] : null;
  if (opfPath && files.get(opfPath)) {
    const opf = toText(files.get(opfPath));
    const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const manifest = new Map(
      [...opf.matchAll(/<item[^>]*id="([^"]+)"[^>]*href="([^"]+)"/g)].map((m) => [m[1], m[2]]));
    order = [...opf.matchAll(/<itemref[^>]*idref="([^"]+)"/g)]
      .map((m) => dir + decodeURIComponent(manifest.get(m[1]) || ''))
      .filter((p) => files.has(p));
  }
  if (!order.length) {
    order = [...files.keys()].filter((n) => /\.x?html?$/i.test(n)).sort();
  }
  if (!order.length) throw new Error('No chapters found — not a valid .epub?');
  return order.map((p) => htmlToMd(toText(files.get(p)))).join('\n\n');
}

/** Markdown/plain text -> .docx bytes */
export async function textToDocx(text, { markdown = true } = {}) {
  const esc = htmlEscape;
  const run = (t, bold = false, italic = false) =>
    `<w:r>${bold || italic ? `<w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}</w:rPr>` : ''}` +
    `<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const inline = (s) => {
    if (!markdown) return run(s);
    const parts = s.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]*\))/g);
    return parts.map((p) => {
      if (/^\*\*/.test(p)) return run(p.slice(2, -2), true);
      if (/^\*/.test(p)) return run(p.slice(1, -1), false, true);
      if (/^`/.test(p)) return run(p.slice(1, -1));
      const link = /^\[([^\]]+)\]\(([^)]*)\)$/.exec(p);
      if (link) return run(link[1]);
      return p ? run(p) : '';
    }).join('');
  };
  const paras = [];
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = markdown && /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      paras.push(`<w:p><w:pPr><w:pStyle w:val="Heading${h[1].length}"/></w:pPr>${run(stripMd(h[2]), true)}</w:p>`);
    } else if (markdown && /^[-*]\s+/.test(line)) {
      paras.push(`<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${inline(line.replace(/^[-*]\s+/, ''))}</w:p>`);
    } else {
      paras.push(`<w:p>${inline(line)}</w:p>`);
    }
  }
  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    paras.join('') +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>` +
    `</w:body></w:document>`;
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    [1, 2, 3, 4].map((n) =>
      `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>` +
      `<w:pPr><w:spacing w:before="${320 - n * 40}" w:after="120"/></w:pPr>` +
      `<w:rPr><w:b/><w:sz w:val="${[44, 36, 30, 26][n - 1]}"/></w:rPr></w:style>`).join('') +
    `</w:styles>`;
  const numberingXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/>` +
    `<w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>` +
    `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
    `</Types>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;
  const docRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>` +
    `</Relationships>`;
  return zipCreate([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
    { name: 'word/styles.xml', data: enc.encode(stylesXml) },
    { name: 'word/numbering.xml', data: enc.encode(numberingXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRels) },
  ]);
}

/** rows (array of arrays) -> .xlsx bytes */
export async function rowsToXlsx(rows, sheetName = 'Sheet1') {
  const colName = (i) => {
    let s = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  };
  const sheetRows = rows.map((row, r) =>
    `<row r="${r + 1}">` + row.map((v, c) => {
      const ref = `${colName(c)}${r + 1}`;
      if (v === '' || v == null) return '';
      if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v))) {
        return `<c r="${ref}"><v>${v}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${htmlEscape(String(v))}</t></is></c>`;
    }).join('') + '</row>').join('');
  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${sheetRows}</sheetData></worksheet>`;
  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="${htmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `</Types>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;
  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `</Relationships>`;
  return zipCreate([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'xl/workbook.xml', data: enc.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
  ]);
}
