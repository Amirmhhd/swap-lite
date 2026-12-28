# ⇄ SwapLite

**A very lightweight, fast, offline file converter for Windows and Android.**
PDF → Markdown, shrink photos, swap image/audio/video/document formats — and a
bunch more. Everything runs **on your device**: no uploads, no account, no
tracking, works offline after first load.

## ⬇️ Download

**👉 [github.com/Amirmhhd/swap-lite/releases](https://github.com/Amirmhhd/swap-lite/releases)** — grab the latest release:

| Platform | File | Install |
|---|---|---|
| **Windows** | `SwapLite_…_x64-setup.exe` (installer) or `swap-lite.exe` (portable, no install) | Run it. If SmartScreen warns (unsigned app), click *More info → Run anyway*. |
| **Android** (arm64, Android 7+) | `SwapLite-android-arm64.apk` | Open it and allow *install from this source* when asked. Signed with the SwapLite release key; uninstall v0.1.0/v0.1.1 first if present. |
| **Web / installable app** | [amirmhhd.github.io/swap-lite](https://amirmhhd.github.io/swap-lite/) | Edge/Chrome → *Install app* (Windows) or Chrome → *Add to Home screen* (Android). ~120 KB, works offline. |

All three are the same app: a tiny web core wrapped by
[Tauri](https://tauri.app) for the native builds (uses the OS WebView instead
of bundling a browser — that's why it's megabytes smaller than Electron apps).

## What it converts

- **📄 PDF** → **Markdown** (headings, lists and paragraphs detected from font
  sizes, repeated headers/footers stripped), plain text, HTML, page images
  (PNG/JPG), split into pages, **merge PDFs**, page-range selection
- **🖼️ Photos/images** — JPG, PNG, WebP, GIF, BMP, AVIF, SVG, ICO →
  JPG / WebP / PNG / BMP / ICO / SVG / PDF, with quality, max-size,
  **target-KB** shrinking, rotate, flip, grayscale, metadata stripping,
  batch mode, and *images → one PDF*
- **🎵 Audio** — MP3, WAV, OGG, Opus, FLAC, M4A, AAC → **MP3 / WAV /
  Opus / OGG**, bitrate, sample rate, mono, trim, normalize
- **🎬 Video** — MP4, WebM, MOV → MP4 / WebM (resize + bitrate to shrink),
  **GIF**, extract audio (MP3/WAV), thumbnail
- **📝 Documents** — Word (.docx), PowerPoint (.pptx), EPUB, Markdown, HTML,
  RTF, TXT → Markdown / HTML / **PDF** / **Word (.docx)** / plain text
- **📊 Sheets & data** — Excel (.xlsx), CSV/TSV, JSON, XML → CSV / JSON /
  Excel / Markdown tables / HTML
- **🗜️ Archives & utilities** — ZIP create/extract, GZIP, Base64, SHA-256,
  plus built-in text tools (Markdown, CSV, JSON, Base64, URL, hash, case)

Drag & drop, paste an image, convert in batch, see before/after sizes,
download everything as one ZIP.

## Why it's so light

- App shell (HTML+CSS+JS): **~116 KB** uncompressed, no framework, no build step
- It uses the codecs already in your OS/browser (Canvas, WebAudio,
  MediaRecorder) instead of bundling ffmpeg-sized libraries
- The three heavy libraries load **lazily, only when needed**, and are cached
  for offline use afterwards: PDF.js (PDF reading, ~1.7 MB), pdf-lib
  (merge/split, ~0.5 MB), LAME (MP3 encoding, ~0.15 MB)
- Native builds use Tauri + the system WebView (WebView2 on Windows,
  Android WebView) with size-optimized Rust (`opt-level = "s"`, LTO, stripped)

## Honest limitations

- **Scanned PDFs** (images of pages) have no text to extract — OCR is not
  included, to keep the app tiny. You'll get a clear message instead of garbage.
- **HEIC** photos only decode where the browser supports them (Safari);
  Chrome on Windows/Android usually can't. Convert HEIC on the phone first.
- **Video re-encode and Opus/OGG** encoding run in real time (a 1-minute clip
  takes ~1 minute) because they use the browser's MediaRecorder. MP3, WAV,
  image, PDF and document conversions are fast.
- Generated PDFs (text/images → PDF) use a built-in Latin font, so
  Persian/Arabic/CJK text won't render in those PDFs yet. Markdown/HTML/Word
  output handles all languages fine.
- .docx/.xlsx reading/writing covers everyday documents (headings, bold/italic,
  lists, links, tables, sheets) — not pixel-perfect Office fidelity.

## Develop

```bash
npm test                       # converter core tests (Node, no deps)
python3 tools/make_icons.py    # generate PNG/ICO icons (needs Pillow)
npx serve app                  # run the web app locally
npm ci && npx tauri dev        # native dev (needs Rust; see tauri.app)
npm run tauri build            # Windows installer (on Windows)
npx tauri android init --ci && npx tauri android build --debug --apk --target aarch64
```

Layout:

```
app/                  the whole app (static, no build step)
  index.html  styles.css  manifest.webmanifest  sw.js
  js/core.js          pure converters (zip, csv, markdown, pdf-gen, docx…)
  js/converters.js    browser codecs (canvas, webaudio, pdf.js…)
  js/main.js          UI
  vendor/             lazy-loaded PDF.js / pdf-lib / LAME (+ licenses)
src-tauri/            native Windows/Android shell (Tauri 2)
test/                 Node tests + a browser test page
.github/workflows/    tests, GitHub Pages deploy, native builds
```

## Privacy

Files are converted locally in your browser/WebView and never sent anywhere.
The web version is static files on GitHub Pages; after the first load the
service worker serves everything offline.

## License

MIT — see [LICENSE](LICENSE). Vendored libraries keep their own licenses
(PDF.js: Apache-2.0, pdf-lib: MIT, lamejs/LAME: LGPL —
[lame.sourceforge.net](https://lame.sourceforge.net)).
