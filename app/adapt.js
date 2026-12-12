// Adapters: any tool can take any file. When a tool wants a kind the person doesn't have,
// we convert on this computer first (PDF → text or page pictures, pictures → PDF, Word → text,
// video → its sound or a frame, picture → text by reading it (OCR), text → PDF), then run the tool.
import * as lib from './lib.js';
import { jpegsAhead } from './pipeline.js';
import { analyzeOne, textItem, isImage, isTextual } from './analyze.js';

const AUDIO = new Set(['audio', 'mp3', 'wav', 'm4a', 'ogg', 'flac']);
const wantsAny = (k, ...xs) => xs.some(x => k.includes(x));

// What does this tool want? 'same' (already fine) | 'text' | 'image' | 'pdf' | 'audio' | null (we can't)
export function target(items, job) {
  const inp = job.input || {};
  if (inp.type === 'none') return null;
  if (inp.type === 'text') return items.every(i => i.pasted || i.text != null || isTextual(i.kind)) ? 'same' : 'text';
  const k = inp.kinds || [];
  if (!k.length || k.includes('any')) return 'same';
  const fits = i => k.includes(i.kind) || (k.includes('image') && isImage(i.kind)) || (k.includes('text') && isTextual(i.kind)) || (k.includes('audio') && AUDIO.has(i.kind));
  if (items.every(fits)) return 'same';
  if (k.includes('image') || k.some(isImage)) return 'image';
  if (k.includes('pdf')) return 'pdf';
  if (wantsAny(k, 'text', 'csv', 'json', 'markdown', 'html', 'xml')) return 'text';
  if (k.includes('audio') || k.some(x => AUDIO.has(x))) return 'audio';
  return null;
}

// Can we turn these items into what the job wants? (cheap: decided by kind only)
const ROUTES = {
  text:  i => i.kind === 'pdf' || i.kind === 'docx' || i.kind === 'pptx' || i.kind === 'xlsx' || i.kind === 'epub' || isImage(i.kind) || isTextual(i.kind) || i.pasted,
  image: i => isImage(i.kind) || i.kind === 'pdf' || i.kind === 'video' || i.pasted || isTextual(i.kind),
  pdf:   i => i.kind === 'pdf' || isImage(i.kind) || i.pasted || isTextual(i.kind) || i.kind === 'docx',
  audio: i => AUDIO.has(i.kind) || i.kind === 'video',
};
export function canAdapt(items, job) {
  const t = target(items, job);
  if (t === 'same') return 'same';
  if (!t || !items.every(ROUTES[t])) return null;
  if (items.length > 1 && !job.input?.multiple && !(t === 'pdf' && items.every(i => isImage(i.kind)))) return null;
  return t;
}
// What we do first, as "turn the pages into pictures" (shown as "First we …" and "Turning … ")
export const HOW = {
  text: items => items.some(i => isImage(i.kind)) ? 'read the words in the picture' : items.some(i => i.kind === 'pdf') ? 'take the words out of the PDF' : 'take the words out of the file',
  image: items => items.some(i => i.kind === 'pdf') ? 'turn the pages into pictures' : items.some(i => i.kind === 'video') ? 'take a picture from the video' : 'make a picture of it',
  pdf: items => items.every(i => isImage(i.kind)) ? 'put the pictures into a PDF' : 'make a PDF of it',
  audio: () => 'take the sound out of the video',
};
export const doing = how => how.replace(/^(\w+)/, w => ({ make: 'Making', take: 'Taking', turn: 'Turning', put: 'Putting', read: 'Reading' })[w] || w) + '…';

// Do the conversion. Returns new items the job accepts.
export async function adapt(items, job, progress = () => {}) {
  const t = canAdapt(items, job);
  if (t === 'same') return items;
  if (!t) throw new Error(`This tool can’t use ${items.length > 1 ? 'these files' : 'this file'}, even after changing ${items.length > 1 ? 'them' : 'it'}.`);
  progress(null, doing(HOW[t](items)));
  if (t === 'pdf' && items.length > 1) return [await analyzeOne(await imagesToPdf(items, progress))];
  const out = [];
  for (const [n, it] of items.entries()) {
    const step = f => progress(f == null ? null : (n + f) / items.length);
    if (t === 'text') { const text = await toText(it, step); out.push({ ...textItem(text), name: `${lib.baseName(it)}.txt`, pasted: false, file: new File([text], `${lib.baseName(it)}.txt`, { type: 'text/plain' }) }); }
    if (t === 'image') for (const f of await toImages(it, step)) out.push(await analyzeOne(f));
    if (t === 'pdf') out.push(await analyzeOne(await toPdf(it, step)));
    if (t === 'audio') out.push(await analyzeOne(await toWav(it, step)));
  }
  return out;
}

// ── to text ──
async function toText(it, step) {
  if (it.pasted || it.text != null) return it.text ?? await it.file.text();
  if (isTextual(it.kind)) return it.file.text();
  if (it.kind === 'pdf') {
    const doc = await lib.openPdf(it.file); const parts = [];
    // Ask pdf.js for several pages at once (its worker keeps busy instead of waiting on each round trip); read them in order
    let done = 0;
    const pages = await lib.parallel(Array.from({ length: doc.numPages }, (_, i) => i + 1), async p => { const c = await (await doc.getPage(p)).getTextContent(); step(++done / doc.numPages * 0.95); return c; }, 8);
    for (const c of pages) {
      let line = '', lastY = null;
      for (const x of c.items) { if (lastY != null && Math.abs(x.transform[5] - lastY) > 2) { parts.push(line); line = ''; } line += x.str; lastY = x.transform[5]; if (x.hasEOL) { parts.push(line); line = ''; lastY = null; } }
      parts.push(line, '');
    }
    const text = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length > 20) return text;
    // A scanned PDF: no words inside, so read the page pictures
    const pics = await toImages(it, f => step(f * 0.3)); const read = [];
    for (const [i, f] of pics.entries()) read.push(await ocr(f, g => step(0.3 + 0.7 * (i + g) / pics.length)));
    return read.join('\n\n');
  }
  if (['docx', 'pptx', 'xlsx', 'epub'].includes(it.kind)) {
    const { unzipSync, strFromU8 } = await lib.zipkit(); const z = await unzipSync(await lib.bytes(it.file));
    const pick = it.kind === 'docx' ? n => n === 'word/document.xml' : it.kind === 'pptx' ? n => /^ppt\/slides\/slide\d+\.xml$/.test(n) : it.kind === 'xlsx' ? n => n === 'xl/sharedStrings.xml' : n => /\.x?html?$/.test(n);
    const names = Object.keys(z).filter(pick).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return names.map(n => strFromU8(z[n]).replace(/<\/(w:p|a:p|p|div|h\d|li|si)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  if (isImage(it.kind)) return ocr(it, step);
  throw new Error('We couldn’t find any words in this file.');
}
async function ocr(itemOrFile, step) {
  const T = await lib.esm('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/+esm');
  const w = await T.createWorker('eng', 1, { logger: m => m.status === 'recognizing text' && step(m.progress) });
  try { const src = itemOrFile.file || itemOrFile; const { data } = await w.recognize(src); return data.text.trim(); } finally { w.terminate(); }
}

// ── to pictures ──
async function toImages(it, step) {
  if (isImage(it.kind)) return [it.file];
  if (it.kind === 'pdf') {
    const doc = await lib.openPdf(it.file), n = Math.min(doc.numPages, 60);
    const pages = Array.from({ length: n }, (_, i) => i + 1);
    const blobs = await lib.renderPages(it.file, pages, { scale: 2, type: 'image/png', onPage: k => step(k / n) }); // several pages at once
    return blobs.map((b, i) => new File([b], `${lib.baseName(it)} page ${i + 1}.png`, { type: 'image/png' }));
  }
  if (it.kind === 'video') {
    const v = document.createElement('video'); v.muted = true; v.src = lib.url(it.file); v.preload = 'auto';
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('We couldn’t open the video.')); });
    v.currentTime = Math.min(1, v.duration / 3); await new Promise(ok => v.onseeked = ok);
    const c = lib.canvas(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0);
    return [new File([await lib.toBlob(c, 'image/png')], `${lib.baseName(it)} frame.png`, { type: 'image/png' })];
  }
  const text = await toText(it, () => {}); // text → a clear picture of it
  const lines = text.split('\n').flatMap(l => l.match(/.{1,70}(\s|$)|.{1,70}/g) || ['']).slice(0, 80);
  const c = lib.canvas(1400, 80 + lines.length * 40), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#141414'; g.font = '28px "Atkinson Hyperlegible Next", sans-serif';
  lines.forEach((l, i) => g.fillText(l.trimEnd(), 40, 60 + i * 40));
  return [new File([await lib.toBlob(c, 'image/png')], `${lib.baseName(it)}.png`, { type: 'image/png' })];
}

// ── to PDF ──
async function imagesToPdf(items, progress) {
  const jpegs = jpegsAhead(items, { maxEdge: 3000, quality: 0.9 }); // decoding and squeezing run ahead in the picture workers
  const { PDFDocument } = await lib.pdfLib(); const doc = await PDFDocument.create();
  for (const [i, it] of items.entries()) {
    const img = await doc.embedJpg(await (await jpegs[i]).arrayBuffer()); const page = doc.addPage([img.width * 0.75, img.height * 0.75]);
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() }); progress((i + 1) / items.length);
  }
  return new File([await lib.savePdf(doc)], `${lib.baseName(items[0])}${items.length > 1 ? ' and more' : ''}.pdf`, { type: 'application/pdf' });
}
async function toPdf(it, step) {
  if (it.kind === 'pdf') return it.file;
  if (isImage(it.kind)) return imagesToPdf([it], step);
  const text = await toText(it, () => {});
  const { PDFDocument, StandardFonts } = await lib.pdfLib(); const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), size = 12, lh = 16, W = 595, H = 842, M = 56;
  const safe = s => [...s].map(ch => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');
  const lines = text.split('\n').flatMap(l => { const words = safe(l).split(' '), out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > W - 2 * M && cur) { out.push(cur); cur = w; } else cur = t; } out.push(cur); return out; });
  for (let i = 0; i < lines.length; i += Math.floor((H - 2 * M) / lh)) {
    const page = doc.addPage([W, H]);
    lines.slice(i, i + Math.floor((H - 2 * M) / lh)).forEach((l, k) => page.drawText(l, { x: M, y: H - M - k * lh, size, font }));
  }
  step(1);
  return new File([await lib.savePdf(doc)], `${lib.baseName(it)}.pdf`, { type: 'application/pdf' });
}

// ── to sound ──
async function toWav(it, step) {
  if (AUDIO.has(it.kind)) return it.file;
  const ac = new OfflineAudioContext(2, 1, 44100);
  const buf = await ac.decodeAudioData(await it.file.arrayBuffer()).catch(() => { throw new Error('We couldn’t find any sound in this video.'); });
  const ch = Math.min(2, buf.numberOfChannels), len = buf.length, data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, buf.sampleRate, true); data.setUint32(28, buf.sampleRate * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, len * ch * 2, true);
  const chans = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  for (let i = 0, o = 44; i < len; i++) for (let c = 0; c < ch; c++, o += 2) data.setInt16(o, Math.max(-1, Math.min(1, chans[c][i])) * 0x7fff, true);
  step(1);
  return new File([data.buffer], `${lib.baseName(it)}.wav`, { type: 'audio/wav' });
}
