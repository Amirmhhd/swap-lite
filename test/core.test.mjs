import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../app/js/core.js';

const enc = new TextEncoder();

test('zip roundtrip with compression and unicode names', async () => {
  const zip = await C.zipCreate([
    { name: 'hello.txt', data: enc.encode('hello '.repeat(200)) },
    { name: 'پوشه/فایل.md', data: enc.encode('# سلام') },
    { name: 'raw.bin', data: new Uint8Array([0, 1, 2, 255]), compress: false },
  ]);
  const entries = await C.zipRead(zip);
  assert.equal(entries.length, 3);
  assert.equal(C.toText(entries[0].data), 'hello '.repeat(200));
  assert.equal(entries[1].name, 'پوشه/فایل.md');
  assert.deepEqual([...entries[2].data], [0, 1, 2, 255]);
  assert.ok(zip.length < 1200, 'text should compress well');
});

test('gzip roundtrip', async () => {
  const data = enc.encode('swap lite '.repeat(100));
  assert.deepEqual(await C.gunzipBytes(await C.gzipBytes(data)), data);
});

test('csv: quoted fields, semicolon delimiter, json roundtrip', () => {
  const rows = C.csvParse('name,note\n"Ali, A.","said ""hi"""\nSara,ok\n');
  assert.deepEqual(rows[1], ['Ali, A.', 'said "hi"']);
  const semi = C.csvParse('a;b\n1;2\n');
  assert.deepEqual(semi, [['a', 'b'], ['1', '2']]);
  const json = JSON.parse(C.csvToJson('name,age,admin\nAli,30,true\n'));
  assert.deepEqual(json, [{ name: 'Ali', age: 30, admin: true }]);
  assert.equal(C.jsonToCsv('[{"a":1,"b":"x,y"}]'), 'a,b\n1,"x,y"\n');
  assert.match(C.rowsToMdTable([['A', 'B'], ['1', '2']]), /\| A \| B \|/);
});

test('markdown <-> html', () => {
  const html = C.mdToHtml('# Title\n\nHello **bold** and [link](https://example.com).\n\n- one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n');
  assert.match(html, /<h1>Title<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<li>one<\/li>/);
  assert.match(html, /<td>1<\/td>/);
  const md = C.htmlToMd('<h2>Head</h2><p>Some <strong>bold</strong> text</p><ul><li>a</li><li>b</li></ul>');
  assert.match(md, /## Head/);
  assert.match(md, /\*\*bold\*\*/);
  assert.match(md, /- a/);
});

test('pdf pages -> markdown: headings, bullets, header/footer strip, paragraph join', () => {
  const item = (str, x, y, size, font = 'Helvetica') => ({ str, x, y, size, font, w: str.length * size * 0.5 });
  const mkPage = (n) => ({
    width: 595, height: 842,
    items: [
      item('My Book', 50, 800, 10),
      item('Chapter One', 50, 760, 24, 'Helvetica-Bold'),
      item('This is the first line of a paragraph that', 50, 720, 12),
      item('continues on the next line here.', 50, 704, 12),
      item('• First point', 50, 672, 12),
      item('• Second point', 50, 656, 12),
      item(String(n), 290, 40, 10),
    ],
  });
  const md = C.pdfPagesToMarkdown([mkPage(1), mkPage(2), mkPage(3)]);
  assert.match(md, /# Chapter One/);
  assert.match(md, /paragraph that continues/);
  assert.match(md, /- First point/);
  assert.doesNotMatch(md, /My Book/);
});

test('text -> pdf and images -> pdf are structurally valid', async () => {
  const pdf = C.textToPdf('# Hello\n\nWorld **bold** text that wraps around the page nicely.\n\n- item one\n- item two');
  const s = C.toText(pdf);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/Type \/Catalog/);
  assert.match(s, /startxref/);
  const rgb = new Uint8Array(4 * 3 * 3).fill(200);
  const imgPdf = await C.imagesToPdf([{ kind: 'rgb', data: rgb, w: 4, h: 3 }]);
  assert.ok(C.toText(imgPdf).startsWith('%PDF'));
  assert.match(C.toText(imgPdf), /\/Subtype \/Image/);
});

test('wav / bmp / ico / gif encoders', () => {
  const wav = C.wavEncode([new Float32Array([0, 0.5, -0.5, 1])], 44100);
  assert.equal(C.toText(wav.subarray(0, 4)), 'RIFF');
  assert.equal(wav.length, 44 + 8);
  const bmp = C.bmpEncode(new Uint8ClampedArray(2 * 2 * 4).fill(128), 2, 2);
  assert.equal(C.toText(bmp.subarray(0, 2)), 'BM');
  const ico = C.icoEncode(new Uint8Array([1, 2, 3]), 256);
  assert.equal(ico[6], 0); // 256 encoded as 0
  const frame = {
    rgba: new Uint8ClampedArray(8 * 8 * 4).map((_, i) => (i * 37) % 256),
    w: 8, h: 8, delayCs: 10,
  };
  const gif = C.gifEncode([frame, frame]);
  assert.equal(C.toText(gif.subarray(0, 6)), 'GIF89a');
  assert.equal(gif[gif.length - 1], 0x3b);
});

test('docx roundtrip: md -> docx -> md', async () => {
  const docx = await C.textToDocx('# Report\n\nHello **bold** world.\n\n- alpha\n- beta\n');
  const md = await C.docxToMarkdown(docx);
  assert.match(md, /# Report/);
  assert.match(md, /\*\*bold\*\*/);
  assert.match(md, /- alpha/);
});

test('xlsx roundtrip', async () => {
  const xlsx = await C.rowsToXlsx([['name', 'score'], ['Ali', '95'], ['Sara', '88']]);
  const sheets = await C.xlsxToSheets(xlsx);
  assert.deepEqual(sheets[0].rows, [['name', 'score'], ['Ali', '95'], ['Sara', '88']]);
});

test('pptx and epub extraction', async () => {
  const pptx = await C.zipCreate([{
    name: 'ppt/slides/slide1.xml',
    data: enc.encode('<p:sld><a:p><a:r><a:t>My Talk</a:t></a:r></a:p><a:p><a:r><a:t>Point one</a:t></a:r></a:p></p:sld>'),
  }]);
  assert.match(await C.pptxToMarkdown(pptx), /## 1\. My Talk/);
  const epub = await C.zipCreate([
    { name: 'META-INF/container.xml', data: enc.encode('<container><rootfile full-path="content.opf"/></container>') },
    { name: 'content.opf', data: enc.encode('<package><manifest><item id="c1" href="ch1.html"/></manifest><spine><itemref idref="c1"/></spine></package>') },
    { name: 'ch1.html', data: enc.encode('<h1>Chapter 1</h1><p>Once upon a time.</p>') },
  ]);
  const md = await C.epubToMarkdown(epub);
  assert.match(md, /# Chapter 1/);
  assert.match(md, /Once upon a time/);
});

test('rtf, xml, base64, sha256, page ranges', async () => {
  assert.match(C.rtfToText('{\\rtf1 Hello\\par World}'), /Hello\nWorld/);
  const json = JSON.parse(C.xmlToJson('<root a="1"><item>x</item><item>y</item></root>'));
  assert.deepEqual(json.root.item, ['x', 'y']);
  assert.equal(json.root['@a'], '1');
  const bytes = new Uint8Array([0, 10, 200, 255]);
  assert.deepEqual(C.base64DecodeToBytes(C.base64EncodeBytes(bytes)), bytes);
  assert.equal(await C.sha256Hex(enc.encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.deepEqual(C.parsePageRange('1-3,5', 10), [0, 1, 2, 4]);
  assert.deepEqual(C.parsePageRange('', 3), [0, 1, 2]);
  assert.equal(C.fmtBytes(1536), '1.5 KB');
});

test('audit fixes: zip CRC, safe links, page range, csv, pdf latin1, odt, sparse xlsx', async () => {
  // corrupt stored byte -> CRC error, not silent acceptance
  const zip = await C.zipCreate([{ name: 'a.txt', data: enc.encode('hello world'), compress: false }]);
  const corrupt = new Uint8Array(zip);
  corrupt[corrupt.indexOf(0x68)] ^= 0xff; // flip 'h' in stored data
  await assert.rejects(() => C.zipRead(corrupt), /CRC mismatch/);
  await assert.rejects(() => C.zipRead(zip, { maxTotalBytes: 4 }), /zip bomb/);

  // javascript: links are neutralized in generated HTML
  const html = C.mdToHtml('[x](javascript:alert(1)) and [ok](https://example.com)');
  assert.ok(!html.includes('javascript:'), html);
  assert.ok(html.includes('https://example.com'));
  assert.ok(!C.htmlToMd('<a href="javascript:alert(1)">x</a>').includes('javascript:'));

  // page range validation
  assert.throws(() => C.parsePageRange('abc', 5), /Invalid page range/);
  assert.throws(() => C.parsePageRange('99', 5), /selects no pages/);

  // csv: quote mid-field is literal; leading zeros preserved in JSON
  assert.deepEqual(C.csvParse('a"b,c\n1,2'), [['a"b', 'c'], ['1', '2']]);
  assert.equal(JSON.parse(C.csvToJson('code\n0123'))[0].code, '0123');

  // htmlToMd: separator width matches table, every table gets one
  const md = C.htmlToMd(
    '<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>' +
    '<table><tr><td>x</td></tr><tr><td>y</td></tr></table>');
  assert.match(md, /\| --- \| --- \|/);
  assert.equal(md.split('\n').filter((l) => /^\|[-| ]+\|$/.test(l)).length, 2);

  // generated PDF: café is single-byte Latin-1, not UTF-8 mojibake
  const pdf = C.textToPdf('café', { markdown: false });
  const pdfText = Buffer.from(pdf).toString('latin1');
  assert.ok(pdfText.includes('(café)'), 'latin1 é in content stream');
  assert.ok(!pdfText.includes('cafÃ©'));

  // odt extraction
  const odt = await C.zipCreate([{
    name: 'content.xml',
    data: enc.encode('<office><text:h>Title</text:h><text:p>Hello odt</text:p></office>'),
  }]);
  assert.match(await C.odtToMarkdown(odt), /## Title[\s\S]*Hello odt/);

  // xlsx sparse rows keep their row numbers; absolute rel target resolves
  const xlsx = await C.zipCreate([
    { name: 'xl/workbook.xml', data: enc.encode('<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode('<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>') },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="inlineStr"><is><t>head</t></is></c></row>' +
      '<row r="5"><c r="A5" t="inlineStr"><is><t>deep</t></is></c></row>' +
      '</sheetData></worksheet>') },
  ]);
  const sheets = await C.xlsxToSheets(xlsx);
  assert.equal(sheets[0].rows.length, 5);
  assert.equal(sheets[0].rows[4][0], 'deep');
});

test('RTL (Persian) PDF lines read right-to-left', () => {
  // items placed visually: first word of the sentence is rightmost
  const page = { items: [
    { str: 'انرژی', x: 100, y: 700, size: 12, w: 40 },
    { str: 'مصرف', x: 200, y: 700, size: 12, w: 40 },
    { str: 'مدیریت', x: 300, y: 700, size: 12, w: 45 },
    { str: 'Hello', x: 100, y: 660, size: 12, w: 35 },
    { str: 'world', x: 145, y: 660, size: 12, w: 35 },
  ] };
  const md = C.pdfPagesToMarkdown([page]);
  assert.match(md, /مدیریت مصرف انرژی/);
  assert.match(md, /Hello world/);
});

test('PDF image placeholders land at their position', () => {
  const page = { pageNum: 45, images: [{ y: 500 }], items: [
    { str: 'Before figure', x: 100, y: 600, size: 12, w: 80 },
    { str: 'Figure 3-2 caption', x: 100, y: 450, size: 12, w: 110 },
  ] };
  const md = C.pdfPagesToMarkdown([page]);
  assert.ok(md.indexOf('Before figure') < md.indexOf('[Image — page 45]'));
  assert.ok(md.indexOf('[Image — page 45]') < md.indexOf('Figure 3-2 caption'));
});
