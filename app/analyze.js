// Look at files the person brought: what they are, a preview, and which tools fit.
import { core, pdfjs, decode, draw, canvas, paintPage, toBlob, url, size, imageThumb, IMAGE_KINDS } from './lib.js';
import { JOBS } from './registry.js';
import * as perf from './perf.js';

// Codes from cores/filekit.clvr
const KINDS = ['unknown', 'pdf', 'jpeg', 'png', 'heic', 'gif', 'webp', 'text', 'zip', 'video', 'audio', 'docx', 'xlsx', 'pptx',
  'bmp', 'avif', 'tiff', 'ico', 'svg', 'json', 'rar', '7z', 'gz', 'epub', 'html'];

// Text files refined by their name
const TEXT_BY_EXT = { csv: 'csv', tsv: 'csv', md: 'markdown', markdown: 'markdown', yml: 'yaml', yaml: 'yaml', xml: 'xml', html: 'html', htm: 'html',
  css: 'code', js: 'code', mjs: 'code', ts: 'code', py: 'code', sql: 'code', sh: 'code', vcf: 'text', srt: 'subtitles', vtt: 'subtitles' };

export const NAMES = {
  font: ['font file', 'font files'],
  pdf: ['PDF', 'PDFs'], jpeg: ['photo', 'photos'], png: ['picture', 'pictures'], heic: ['iPhone photo', 'iPhone photos'],
  gif: ['moving picture', 'moving pictures'], webp: ['picture', 'pictures'], avif: ['picture', 'pictures'], bmp: ['picture', 'pictures'],
  tiff: ['scan', 'scans'], ico: ['icon', 'icons'], svg: ['drawing (SVG)', 'drawings (SVG)'],
  text: ['text file', 'text files'], json: ['data file (JSON)', 'data files (JSON)'], csv: ['spreadsheet (CSV)', 'spreadsheets (CSV)'],
  markdown: ['notes file', 'notes files'], yaml: ['settings file', 'settings files'], xml: ['data file (XML)', 'data files (XML)'],
  html: ['web page', 'web pages'], code: ['code file', 'code files'], subtitles: ['subtitles file', 'subtitles files'],
  zip: ['ZIP folder', 'ZIP folders'], rar: ['RAR folder', 'RAR folders'], '7z': ['7-Zip folder', '7-Zip folders'], gz: ['compressed file', 'compressed files'],
  video: ['video', 'videos'], audio: ['sound recording', 'sound recordings'], epub: ['e-book', 'e-books'],
  docx: ['Word document', 'Word documents'], xlsx: ['Excel spreadsheet', 'Excel spreadsheets'], pptx: ['PowerPoint file', 'PowerPoint files'],
  unknown: ['file', 'files'],
};
export const isImage = k => IMAGE_KINDS.has(k);
export const isTextual = k => ['text', 'json', 'csv', 'markdown', 'yaml', 'xml', 'html', 'code', 'subtitles', 'svg'].includes(k);
const article = w => /^[aeiou]/i.test(w) ? 'an' : 'a';

// Only the first 64 KB (and the last 64 KB of a PDF) are read here, never the whole file.
export async function analyzeOne(file) {
  const [api, head] = await Promise.all([core(), file.slice(0, 65536).arrayBuffer().then(b => new Uint8Array(b))]);
  let kind = KINDS[api.sniff(head)] || 'unknown';
  const e = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  if (kind === 'text' && TEXT_BY_EXT[e]) kind = TEXT_BY_EXT[e];
  if (kind === 'unknown' && /^(ttf|otf|ttc|woff2?)$/.test(e)) kind = 'font';
  if (kind === 'unknown' && file.size === 0) kind = 'text';
  const item = { file, kind, size: file.size, name: file.name };
  if (kind === 'pdf') {
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 65536)).arrayBuffer());
    item.locked = api.pdfLocked(tail) === 1;
  }
  if (['jpeg', 'png', 'gif', 'webp', 'bmp'].includes(kind)) await peekImage(item, head).catch(() => {});
  return item;
}

// Picture facts from the header alone (cores/peek.clvr): its size, and for camera photos the small
// preview the camera saved inside the file. Both arrive in well under a millisecond, before any decoding.
async function peekImage(item, head) {
  const p = await core('peek'), wh = p.imageSize(head);
  if (!wh) return;
  let w = Number(wh >> 32n), h = Number(wh & 0xffffffffn);
  if (item.kind === 'jpeg' && p.jpegOrientation(head) >= 5) [w, h] = [h, w]; // turned on its side (EXIF), as browsers show it
  if (w && h) { item.width = w; item.height = h; }
  if (item.kind === 'jpeg') {
    const t = p.exifThumbBytes(head);
    if (t.length && p.jpegOrientation(head) === 1) item.preview = url(new Blob([t], { type: 'image/jpeg' })); // turned photos wait for the real preview
  }
}

async function previewFor(it) {
  const end = perf.begin(`preview ${it.kind}`);
  try {
    if (it.kind === 'pdf') {
      const doc = await (await pdfjs()).getDocument({ data: new Uint8Array(await it.file.arrayBuffer()), password: '' }).promise;
      it.pages = doc.numPages;
      const page = await doc.getPage(1), vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 360 / vp1.width });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await paintPage(page, g, vp); // in slices, one task each (lib.paintPage), so a busy first page doesn't stall the page
      it.preview = url(await toBlob(c, 'image/jpeg', 0.8));
    } else if (isImage(it.kind)) {
      // Decode, shrink and encode in the picture workers (lib.imageThumb), so 20 photos use every core and the page never stalls.
      // Kinds the workers can't open (iPhone HEIC, SVG, TIFF…) go through decode() as before.
      if (it.width && ['jpeg', 'png', 'gif', 'webp', 'bmp'].includes(it.kind)) { it.preview = url(await imageThumb(it.file, 480, 'image/jpeg')); return; }
      const bmp = await decode(it);
      it.width = bmp.width; it.height = bmp.height;
      it.preview = url(await toBlob(draw(bmp, { maxEdge: 480 }), 'image/png'));
    } else if (it.kind === 'video') {
      it.preview = await videoFrame(it.file);
    }
  } catch (e) { if (it.kind === 'pdf' && /password/i.test(e?.name + e?.message)) it.locked = true; }
  finally { end(); }
}

function videoFrame(file) {
  return new Promise(ok => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = url(file);
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
    v.onseeked = async () => { // drawn straight at preview size: no full-size copy of the frame on the page (a 4K frame took ~150 ms)
      const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight, 1)), c = canvas(v.videoWidth * k, v.videoHeight * k), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(v, 0, 0, c.width, c.height);
      ok(url(await toBlob(c, 'image/jpeg', 0.8)));
    };
    v.onerror = () => ok(null); setTimeout(() => ok(null), 4000);
  });
}

export async function analyze(files) {
  const items = await perf.time('analyze.sniff', Promise.all([...files].map(analyzeOne)));
  // Answer at once from the first bytes; previews (and PDF page counts) stream in afterwards and never hold up the choices.
  // it.later resolves when that item's preview is in, so the page can paint each one as it arrives.
  for (const it of items.slice(0, 12)) it.later = previewFor(it); // a folder of 500 photos: only preview what we show
  const previews = perf.time('analyze.previews', Promise.all(items.slice(0, 12).map(it => it.later)));
  return { items, summary: summarize(items), jobs: suggest(items), problem: problemFor(items), previews };
}

// Text that was pasted (not a file) is analyzed like a .txt file
export const textItem = text => ({ file: new File([text], 'pasted text.txt', { type: 'text/plain' }), kind: 'text', size: text.length, name: 'pasted text', pasted: true, text });

// The same files are scored several times while the page is drawn (choices, “see all”, problems): score them once,
// and again only when something a tool's fits() looks at has arrived (page count, picture size).
const scored = new WeakMap();
export function suggest(items) {
  const key = items.map(i => `${i.kind}:${i.pages ?? ''}:${i.width ?? ''}:${i.locked ?? ''}`).join('|');
  const had = scored.get(items);
  if (had?.key === key) return had.list.slice();
  const list = scoreAll(items);
  scored.set(items, { key, list });
  return list.slice();
}
function scoreAll(items) {
  const out = [];
  for (const j of JOBS.values()) {
    if (!j.fits) continue;
    let s = 0; try { s = j.fits(items) || 0; } catch { s = 0; }
    if (s > 0) out.push({ j, s });
  }
  return out.sort((a, b) => b.s - a.s).map(x => x.j);
}

export function summarize(items) {
  const total = items.reduce((s, i) => s + i.size, 0);
  if (items.length === 1) {
    const it = items[0];
    if (it.pasted) return `Your text · ${it.text.trim().split(/\s+/).filter(Boolean).length.toLocaleString()} words`;
    const n = NAMES[it.kind]?.[0] || 'file';
    const bits = [`This is ${article(n)} ${n}`];
    if (it.pages) bits.push(`${it.pages} ${it.pages === 1 ? 'page' : 'pages'}`);
    if (it.width) bits.push(`${it.width} × ${it.height}`);
    bits.push(size(total));
    return bits.join(' · ');
  }
  const counts = {};
  for (const it of items) { const k = isImage(it.kind) && it.kind !== 'heic' ? 'jpeg' : it.kind; counts[k] = (counts[k] || 0) + 1; }
  const parts = Object.entries(counts).map(([k, c]) => `${c} ${(NAMES[k] || NAMES.unknown)[c === 1 ? 0 : 1]}`);
  const list = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0];
  return `${list} · ${size(total)} in all`;
}

export function problemFor(items) {
  const locked = items.find(i => i.locked);
  if (locked && !suggest(items).length) return { title: 'This PDF is locked with a password', text: `“${locked.name}” needs its password before it can be changed.` };
  if (suggest(items).length) return null;
  const k = items[0]?.kind;
  const msg = {
    docx: 'This is a Word document. In Word, choose File → Save As → PDF, then bring the PDF here.',
    xlsx: 'This is an Excel spreadsheet. In Excel, choose File → Save As → CSV or PDF, then bring it here.',
    pptx: 'This is a PowerPoint file. In PowerPoint, choose File → Save As → PDF, then bring the PDF here.',
    rar: 'This is a RAR folder. We can only open ZIP folders for now.',
  }[k];
  if (items.length > 1 && !msg) return { title: 'We can’t do anything with these together', text: 'Try one kind of file at a time: only photos, or only PDFs.' };
  return { title: 'We can’t change this kind of file yet', text: msg || 'We don’t recognise this file. Try a PDF, a photo, a video, a sound recording or a text file.' };
}
