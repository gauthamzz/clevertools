// PDF tools. pdf-lib changes PDFs, pdf.js reads and draws them.
// The page arithmetic (reading "1-3, 5", new page orders, booklets, sheets, paper names, Bates numbers)
// runs in the CleverLang core cores/pdf.clvr, with laws proven by Clever's kernel.
import { register } from '../registry.js';
import * as L from '../lib.js';

const core = () => L.lazy('core:pdf', () => import('../lib.js').then(l => l.core('pdf')));
const CDN = {
  cantoo: 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/+esm', // pdf-lib fork that can add and remove passwords
  script: 'https://cdn.jsdelivr.net/npm/@fontsource/dancing-script@5.2.8/files/dancing-script-latin-600-normal.woff2',
};

// ── Small helpers ──
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const list16 = b => { const o = []; for (let i = 0; i + 1 < b.length; i += 2) o.push(b[i] | (b[i + 1] << 8)); return o; };
const isPdf = i => i.kind === 'pdf' && !i.locked;
const onePdf = items => items.length === 1 && isPdf(items[0]);
const isImg = i => L.IMAGE_KINDS.has(i.kind);
const many = (items, n) => (items[0]?.pages ?? 2) >= n;
const PDF_IN = { type: 'files', kinds: ['pdf'], multiple: false, accept: '.pdf,application/pdf', label: 'Choose a PDF', noun: 'PDF' };
const PDFS_IN = { type: 'files', kinds: ['pdf'], multiple: true, accept: '.pdf,application/pdf', label: 'Choose PDFs', noun: 'PDF' };
const MM = 72 / 25.4;
const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
const PAPER_NAMES = ['', 'A4', 'Letter', 'Legal', 'A3', 'A5', 'Tabloid', 'B5', 'A6'];
const name = (it, suffix, e = 'pdf') => `${L.baseName(it.file)}${suffix ? '-' + suffix : ''}.${e}`;
const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const LOCKED = 'This PDF is locked with a password. Use “Unlock a PDF” first, then try again.';

async function load(it, opts = {}) {
  const { PDFDocument } = await L.pdfLib();
  try { return await PDFDocument.load(await it.file.arrayBuffer(), opts); }
  catch (e) {
    if (/encrypt/i.test(e?.message)) throw new Error(LOCKED);
    throw new Error('We couldn’t open this PDF. It may be damaged. Try opening it on your computer and saving it again, then bring it back.');
  }
}
async function open(it) {
  try { return await L.openPdf(it.file); }
  catch (e) { if (/password/i.test(e?.name + e?.message)) throw new Error(LOCKED); throw new Error('We couldn’t read this PDF. It may be damaged.'); }
}
// Draw a page with pdf.js. intent 'print' doesn't wait for screen frames, so long jobs keep going when the tab is in the background.
async function pageCanvas(doc, n, scale) {
  const page = await doc.getPage(n), vp = page.getViewport({ scale });
  const c = L.canvas(vp.width, vp.height), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
  return c;
}
const done = async (doc, it, suffix, headline, sub) => L.pdfResult(await L.savePdf(doc), name(it, suffix), headline, sub);

// ── clever pdf (app/clever/pdf.js, CleverLang wasm): choosing, ordering and turning pages, joining, hidden details,
// attachments and passwords. pdf-lib stays for drawing on pages, and is the fallback whenever clever pdf can't load
// or can't read a file (its parser is strict), so no tool does worse than before. ──
const cleverMod = () => import('../clever/pdf.js');
const asPdf = b => new Blob([b], { type: 'application/pdf' });
const isClever = e => e?.name === 'CleverPdfError';
const PASSWORD = 35; // clever pdf: password required or incorrect
// Run `fast(C, M)` on clever pdf. On a CleverPdfError: a password one goes to onPassword (when given), any other runs `slow` (pdf-lib).
// Errors meant for the person (L.fail) pass straight through.
async function viaClever(what, fast, slow, onPassword) {
  try {
    const M = await cleverMod().catch(e => { throw Object.assign(new Error(e?.message), { name: 'CleverPdfError', code: 0 }); });
    return await fast(await M.cleverPdf(), M);
  } catch (e) {
    if (!isClever(e)) throw e;
    if (e.code === PASSWORD && onPassword) return onPassword(e);
    console.warn(`${what}: clever pdf can’t do this one (${e.message}), using pdf-lib`);
  }
  return slow();
}
// A PDF to take pages from: { it, bytes, count, info, C, M } read by clever pdf, else { it, count, doc } (pdf-lib).
// Like pdf-lib, a PDF with any lock (even only limits on printing or copying) is refused.
async function source(it) {
  const bytes = await L.bytes(it.file);
  return viaClever('pages', (C, M) => {
    const info = C.info(bytes);
    if (info.encrypted) L.fail(LOCKED);
    return { it, bytes, count: info.pages, info, C, M };
  }, async () => { const doc = await load(it); return { it, count: doc.getPageCount(), doc }; }, () => L.fail(LOCKED));
}
// A PDF made of pages of `s` in `order` (indexes from 0), each turned by turns[k] degrees. flags: clever pdf write flags.
async function pagesOf(s, order, { turns, flags } = {}) {
  if (s.C) {
    try { return asPdf(s.C.assemble([s.bytes], order.map((i, k) => [1, i, turns?.[k] || 0]), flags ?? s.M.OBJSTM)); }
    catch (e) { if (!isClever(e)) throw e; console.warn(`pages: clever pdf can’t do this one (${e.message}), using pdf-lib`); s.C = null; s.doc = await load(s.it); }
  }
  const { degrees } = await L.pdfLib(), doc = await pick(s.doc, order);
  if (turns) doc.getPages().forEach((pg, k) => { if (turns[k]) pg.setRotation(degrees((pg.getRotation().angle + turns[k]) % 360)); });
  return L.savePdf(doc);
}
const doneBlob = (b, it, suffix, headline, sub) => L.pdfResult(b, name(it, suffix), headline, sub);

// Pages typed by a person → page numbers counted from 1 (CleverLang core).
async function typedPages(text, count) {
  const marks = (await core()).pageMarks(enc(String(text || '')), count);
  if (!marks.length) L.fail(`This PDF has ${L.plural(count, 'page')}. Type page numbers from 1 to ${count}, like “1-3, 5”.`);
  const out = []; marks.forEach((m, i) => m && out.push(i + 1));
  return out;
}
const rangesText = async marks => dec((await core()).pageRanges(Uint8Array.from(marks)));

// A new PDF made of pages of `src`, in `order` (indexes from 0). An index of -1 is a blank page.
async function pick(src, order) {
  const { PDFDocument } = await L.pdfLib();
  const doc = await PDFDocument.create();
  const copies = await doc.copyPages(src, order.filter(i => i >= 0));
  let k = 0;
  const size = src.getPage(0).getSize();
  for (const i of order) i < 0 ? doc.addPage([size.width, size.height]) : doc.addPage(copies[k++]);
  return doc;
}

// Where things go on a page, as people see it (the page may be turned with /Rotate).
function view(page) {
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const box = page.getCropBox();
  return { r, box, w: r % 180 ? box.height : box.width, h: r % 180 ? box.width : box.height };
}
function toUser({ r, box }, vx, vy) {
  const W = box.width, H = box.height;
  const [x, y] = r === 90 ? [W - vy, vx] : r === 180 ? [W - vx, H - vy] : r === 270 ? [vy, H - vx] : [vx, vy];
  return [x + box.x, y + box.y];
}
// Keep only characters the built-in fonts can draw.
function safe(font, s) {
  let o = '';
  for (const ch of String(s)) { try { font.encodeText(ch); o += ch; } catch { o += ch === '\t' ? '    ' : '?'; } }
  return o;
}
async function stamp(page, text, font, { where = 'bottom-center', size = 11, margin = 28, color, opacity = 1 }) {
  const { degrees, rgb } = await L.pdfLib();
  const v = view(page);
  text = safe(font, text);
  const tw = font.widthOfTextAtSize(text, size);
  const [vert, hor] = where.split('-');
  const vx = hor === 'left' ? margin : hor === 'right' ? v.w - margin - tw : (v.w - tw) / 2;
  const vy = vert === 'top' ? v.h - margin - size * 0.8 : margin;
  const [x, y] = toUser(v, vx, vy);
  page.drawText(text, { x, y, size, font, color: color || rgb(0.1, 0.1, 0.1), opacity, rotate: degrees(v.r) });
}

async function pageText(doc, n) {
  const tc = await (await doc.getPage(n)).getTextContent();
  let s = '';
  for (const it of tc.items) if ('str' in it) { s += it.str; if (it.hasEOL) s += '\n'; }
  return s.replace(/[ \t]+\n/g, '\n');
}
async function allText(it, progress) {
  const doc = await open(it), pages = [];
  for (let n = 1; n <= doc.numPages; n++) { progress?.((n - 1) / doc.numPages, `Reading page ${n} of ${doc.numPages}…`); pages.push(await pageText(doc, n)); }
  return pages;
}
const noText = () => L.fail('We found no words in this PDF. It is probably a scan or photo of paper, so the words are part of a picture.');

// ══ Make smaller ══
// Never turns words or drawings into pictures. Only the photos and scans inside are re-saved, each at the lowest quality that
// still measures as the same picture (SSIM, app/quality.js), then the pages are drawn before and after to prove it (app/pdfsmall.js).
register({
  id: 'pdf-small', cat: 'pdf', name: 'Make a PDF smaller', help: 'So it fits in an email', draw: 't-shrink', time: '10 sec',
  words: 'compress pdf reduce size shrink optimize email too big',
  input: PDF_IN,
  options: [{ id: 'level', label: 'How small', type: 'choice', default: 'same', choices: [
    { value: 'same', label: 'Keep it looking the same', help: 'Smaller, with no change you can see. Words stay words.' },
    { value: 'smaller', label: 'Make it even smaller (lower quality)', help: 'Pictures in it get less sharp. You’ll see page 1 before and after.' }] }],
  verified: 'Checked: every page looks the same as before.',
  fits: items => onePdf(items) ? (items[0].size > 2e6 ? 100 : 80) : 0,
  async run({ items, options, progress }) {
    const it = items[0], S = await import('../pdfsmall.js'), Q = await import('../quality.js');
    const level = options.level === 'smaller' ? 'smaller' : 'same', target = S.LEVELS[level].target;
    const attempt = async (o, from, to) => {
      const r = await S.shrinkPdf(await load(it, { updateMetadata: false }), it.file, { level, ...o, progress: (f, m) => progress(from + (to - from) * f * 0.85, m) });
      const v = await S.verify(it.file, r.blob, r.changedPages, { progress: f => progress(from + (to - from) * (0.85 + 0.15 * f), 'Checking it still looks the same…') });
      return { r, v, ok: v.textSame && v.ssim >= target };
    };
    // Proof first: if the pages don't measure as the same, try again keeping every picture at full size, then with pictures untouched.
    let a = await attempt({}, 0, 0.8);
    if (!a.ok && a.r.changedPages.length) a = await attempt({ keepSize: true }, 0.8, 0.92);
    if (!a.ok) a = await attempt({ pictures: false }, 0.92, 1);
    const { r, v } = a;
    if (!a.ok) throw new Error('We couldn’t make this PDF smaller without changing how it looks, so we left it as it was.');
    const saved = 1 - r.blob.size / it.size, changed = r.images.filter(i => !i.kept).length;
    const pageNote = v.textChars ? 'Text still selectable.' : '';
    if (saved < 0.01) return {
      headline: level === 'same' ? 'Already as small as it can be without losing quality' : 'It can’t get any smaller',
      sub: level === 'same' ? 'For smaller, choose “Change settings”, then “Make it even smaller (lower quality)”.' : '',
    };
    const crop = await Q.crops(v.a, v.b, v.at, 240);
    const pairs = [{ before: await Q.imageURL(v.p1.a, 480), after: await Q.imageURL(v.p1.b, 480), caption: 'Page 1' }, { ...crop, caption: 'Close-up' }];
    const rows = changed ? [['Pictures made smaller', `${changed} of ${r.images.length}`]] : [];
    const files = [{ blob: r.blob, name: name(it, 'smaller') }];
    const sub = saved < 0.05 && level === 'same' ? 'Already well packed. For smaller, choose “Change settings”, then “Make it even smaller (lower quality)”.' : null;
    return { headline: level === 'same' || !changed ? 'Done' : 'Smaller, at lower quality', sub, compare: { before: it.size, after: r.blob.size }, files,
      html: Q.compareHTML({ line: Q.matchWords(v.ssim), score: v.ssim, pairs, note: [level === 'smaller' && changed ? 'Pictures are less sharp.' : '', pageNote].filter(Boolean).join(' ') }),
      rows, label: { save: level === 'same' ? 'Save the smaller PDF' : 'Save the lower-quality PDF' } };
  },
});

// ══ Join ══
register({
  order: true, action: 'Join them into one PDF', // views.js: set the order before joining
  id: 'pdf-join', cat: 'pdf', name: 'Join PDFs into one', help: 'PDFs and photos, in the order you choose', draw: 't-join', time: '5 sec',
  words: 'merge pdf combine join append add photos images jpg together',
  input: { type: 'files', kinds: ['pdf', 'image'], multiple: true, accept: '.pdf,application/pdf,image/*', label: 'Choose PDFs or photos', noun: 'PDF or photo' },
  fits: items => items.length > 1 && items.every(i => isPdf(i) || isImg(i)) && items.some(isPdf) ? 100 : 0,
  title: items => items.some(isImg) ? 'Put everything in one PDF' : 'Join them into one PDF',
  helpFor: () => 'In the order you see above',
  async run({ items, progress }) {
    for (const it of items) if (it.kind === 'pdf' && it.locked) L.fail(`“${it.name}” is locked with a password. Unlock it first, then try again.`);
    const b = await viaClever('pdf-join', async (C, M) => {
      // Photos become one-page PDFs (pdf-lib draws them), then clever pdf puts every page of every file together.
      const docs = [], spec = [];
      for (const [n, it] of items.entries()) {
        progress(n / items.length * 0.9, items.length > 1 ? `Adding ${n + 1} of ${items.length}…` : 'Making your PDF…');
        const bytes = it.kind === 'pdf' ? await L.bytes(it.file) : await imagePage(it);
        const info = C.info(bytes);
        if (info.encrypted) L.fail(`“${it.name}” is locked with a password. Unlock it first, then try again.`);
        docs.push(bytes);
        for (let i = 0; i < info.pages; i++) spec.push([docs.length, i, 0]);
      }
      return asPdf(C.assemble(docs, spec, M.OBJSTM));
    }, () => joinWithPdfLib(items, progress), () => L.fail(LOCKED));
    return { ...(await L.pdfResult(b, items.length > 1 ? 'together.pdf' : name(items[0]), 'Your PDF is ready')), view: 'join' }; // views.js: the order (change it, join again), then the pages
  },
});
// A photo on its own A4 page, turned to suit it (pdf-lib).
async function addImagePage(doc, it) {
  const jpg = await doc.embedJpg(await L.bytes(await L.toJpeg(await L.decode(it), 2480, 0.85)));
  const [W, H] = jpg.width > jpg.height ? [842, 595] : [595, 842], m = 24;
  const k = Math.min((W - 2 * m) / jpg.width, (H - 2 * m) / jpg.height);
  doc.addPage([W, H]).drawImage(jpg, { x: (W - jpg.width * k) / 2, y: (H - jpg.height * k) / 2, width: jpg.width * k, height: jpg.height * k });
}
async function imagePage(it) {
  const { PDFDocument } = await L.pdfLib(), doc = await PDFDocument.create();
  await addImagePage(doc, it);
  return doc.save();
}
async function joinWithPdfLib(items, progress) {
  const { PDFDocument } = await L.pdfLib();
  const doc = await PDFDocument.create();
  for (const [n, it] of items.entries()) {
    progress(n / items.length, items.length > 1 ? `Adding ${n + 1} of ${items.length}…` : 'Making your PDF…');
    if (it.kind === 'pdf') {
      const src = await load(it);
      (await doc.copyPages(src, src.getPageIndices())).forEach(pg => doc.addPage(pg));
    } else await addImagePage(doc, it);
  }
  return L.savePdf(doc);
}

// ══ Split ══
register({
  id: 'pdf-split', cat: 'pdf', name: 'Split a PDF into parts', help: 'Every page on its own, or the parts you type', draw: 't-split', time: '5 sec',
  words: 'split pdf separate divide burst pages into files ranges',
  input: PDF_IN,
  options: [
    { id: 'mode', label: 'How to split it', type: 'choice', default: 'each', choices: [
      { value: 'each', label: 'Every page on its own', help: 'One PDF for each page' },
      { value: 'ranges', label: 'Into the parts I type', help: 'Type them below, like “1-3, 4-6, 7”' },
      { value: 'every', label: 'Every few pages', help: 'Set how many pages go in each part' }] },
    { id: 'ranges', label: 'Parts (for “Into the parts I type”)', type: 'text', default: '', placeholder: '1-3, 4-6, 7' },
    { id: 'n', label: 'Pages in each part (for “Every few pages”)', type: 'number', default: 2, min: 1 },
  ],
  showOptions: true, action: 'Split it',
  fits: items => onePdf(items) && many(items, 2) ? 50 : 0,
  async run({ items, options, progress }) {
    const it = items[0], src = await source(it), count = src.count;
    if (count < 2) L.fail('This PDF has only one page, so there is nothing to split.');
    let parts;
    if (options.mode === 'ranges') {
      const groups = String(options.ranges || '').split(/[,;]+/).map(s => s.trim()).filter(Boolean);
      if (!groups.length) L.fail('Type the parts you want, like “1-3, 4-6, 7”. Each part between commas becomes its own PDF.');
      parts = [];
      for (const g of groups) {
        const list = list16((await core()).pageList(enc(g), count, true));
        if (!list.length) L.fail(`We couldn’t read “${g}”. This PDF has ${L.plural(count, 'page')}. Type parts like “1-3, 4-6, 7”.`);
        parts.push(list);
      }
    } else {
      const n = options.mode === 'every' ? Math.max(1, Math.floor(options.n || 1)) : 1;
      parts = []; for (let i = 0; i < count; i += n) parts.push(Array.from({ length: Math.min(n, count - i) }, (_, k) => i + k));
    }
    if (parts.length === 1 && parts[0].length === count) L.fail('That would give you the same PDF back. Choose smaller parts.');
    const files = [];
    for (const [k, p] of parts.entries()) {
      progress(k / parts.length, `Making part ${k + 1} of ${parts.length}…`);
      const label = p.length === 1 ? `page-${p[0] + 1}` : `pages-${p[0] + 1}-${p.at(-1) + 1}`;
      files.push({ blob: await pagesOf(src, p), name: name(it, label) });
    }
    const out = files.length > 5 ? [await L.zip(files, name(it, 'parts', 'zip'))] : files;
    const r = await L.pdfResult(files[0].blob, files[0].name, `${L.plural(files.length, 'PDF')} ready`, files.length > 5 ? 'They are together in one ZIP folder.' : 'Save them all, or one at a time.');
    return { ...r, files: out, view: { type: 'parts', files } }; // views.js: a card for each part, even inside the ZIP
  },
});

// ══ Choosing pages ══
const pagesOpt = (label, placeholder = '1-3, 5') => ({ id: 'pages', label, type: 'text', default: '', placeholder, required: true, help: 'Like “1-3, 5”. “7-” means page 7 to the end.' });

register({
  id: 'pdf-pages', cat: 'pdf', name: 'Keep only some pages', help: 'Type which pages you want', draw: 't-split',
  words: 'extract pages select pages pick pages save pages',
  input: PDF_IN, options: [pagesOpt('Pages to keep')], showOptions: true, action: 'Keep these pages',
  verified: 'Proven: every page we keep is a real page of your PDF, and we read what you type the same way every time.',
  fits: items => onePdf(items) && many(items, 2) ? 60 : 0,
  async run({ items, options, progress }) {
    const it = items[0], src = await source(it);
    const keep = await typedPages(options.pages, src.count);
    progress(0.4, 'Taking out your pages…');
    return doneBlob(await pagesOf(src, keep.map(n => n - 1)), it, 'pages', `${L.plural(keep.length, 'page')} kept`, `Pages ${await rangesText(marksOf(keep, src.count))}.`);
  },
});
const marksOf = (pages, count) => { const m = new Array(count).fill(0); pages.forEach(p => (m[p - 1] = 1)); return m; };

register({
  id: 'pdf-delete', cat: 'pdf', name: 'Take pages out of a PDF', help: 'Remove the pages you don’t want', glyph: '−pg',
  words: 'delete pages remove pages pdf drop blank page',
  input: PDF_IN, options: [pagesOpt('Pages to take out', '2, 5')], showOptions: true, action: 'Take them out',
  fits: items => onePdf(items) && many(items, 2) ? 45 : 0,
  async run({ items, options }) {
    const it = items[0], src = await source(it), count = src.count;
    const gone = new Set(await typedPages(options.pages, count));
    if (gone.size === count) L.fail('That would take out every page. Leave at least one page in.');
    const keep = []; for (let i = 0; i < count; i++) if (!gone.has(i + 1)) keep.push(i);
    return doneBlob(await pagesOf(src, keep), it, 'fewer-pages', `${L.plural(gone.size, 'page')} taken out`, `${L.plural(keep.length, 'page')} left.`);
  },
});

register({
  id: 'pdf-order', cat: 'pdf', name: 'Put pages in a new order', help: 'Type the order, like “3, 1, 2”', glyph: '3·1·2',
  words: 'reorder pages rearrange sort pages move pages organize',
  input: PDF_IN,
  options: [{ id: 'order', label: 'New order of the pages', type: 'text', default: '', placeholder: '3, 1, 2', required: true, help: 'Pages you leave out go at the end, in their usual order. “5-1” counts down.' }],
  showOptions: true, action: 'Put them in order',
  verified: 'Proven: no page is lost or repeated.',
  fits: items => onePdf(items) && many(items, 2) ? 30 : 0,
  async run({ items, options }) {
    const it = items[0], src = await source(it), count = src.count;
    const order = list16((await core()).fullOrder(enc(String(options.order || '')), count));
    if (!order.length) L.fail(`This PDF has ${L.plural(count, 'page')}. Type the new order with numbers from 1 to ${count}, like “3, 1, 2”.`);
    return doneBlob(await pagesOf(src, order), it, 'new-order', 'Pages in the new order', `Now: ${order.slice(0, 12).map(i => i + 1).join(', ')}${order.length > 12 ? '…' : ''}`);
  },
});

register({
  id: 'pdf-reverse', cat: 'pdf', name: 'Put the pages in reverse order', help: 'Last page first', glyph: '9→1',
  words: 'reverse pages backwards flip order last page first',
  input: PDF_IN, verified: 'Proven: no page is lost or repeated.',
  fits: items => onePdf(items) && many(items, 2) ? 20 : 0,
  async run({ items }) {
    const it = items[0], src = await source(it);
    return doneBlob(await pagesOf(src, list16((await core()).reverseOrder(src.count))), it, 'reversed', 'Last page is now first');
  },
});

register({
  id: 'pdf-odd-even', cat: 'pdf', name: 'Keep the odd or even pages', help: 'Pages 1, 3, 5… or 2, 4, 6…', glyph: '1·3·5',
  words: 'odd pages even pages alternate every other page',
  input: PDF_IN,
  options: [{ id: 'which', label: 'Which pages', type: 'choice', default: 'odd', choices: [{ value: 'odd', label: 'Odd pages (1, 3, 5…)' }, { value: 'even', label: 'Even pages (2, 4, 6…)' }] }],
  showOptions: true, action: 'Keep them',
  fits: items => onePdf(items) && many(items, 2) ? 15 : 0,
  async run({ items, options }) {
    const it = items[0], src = await source(it), count = src.count;
    const keep = []; for (let i = options.which === 'even' ? 1 : 0; i < count; i += 2) keep.push(i);
    if (!keep.length) L.fail('This PDF has only one page, so it has no even pages.');
    return doneBlob(await pagesOf(src, keep), it, options.which, `${L.plural(keep.length, 'page')} kept`, options.which === 'even' ? 'The even pages.' : 'The odd pages.');
  },
});

register({
  id: 'pdf-duplicate', cat: 'pdf', name: 'Copy pages in a PDF', help: 'Repeat a page, like a form you need twice', glyph: '×2',
  words: 'duplicate pages copy page repeat page clone',
  input: PDF_IN,
  options: [pagesOpt('Pages to copy', '1'), { id: 'times', label: 'Copies of each', type: 'number', default: 1, min: 1, max: 50 }],
  showOptions: true, action: 'Copy them',
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, options }) {
    const it = items[0], src = await source(it), count = src.count;
    const dup = new Set(await typedPages(options.pages, count)), times = Math.min(50, Math.max(1, Math.floor(options.times || 1)));
    const order = [];
    for (let i = 0; i < count; i++) { order.push(i); if (dup.has(i + 1)) for (let k = 0; k < times; k++) order.push(i); }
    return doneBlob(await pagesOf(src, order), it, 'copied', `${L.plural(order.length, 'page')} now`, 'Each copy sits right after its page.');
  },
});

// ══ Turn pages ══
register({
  id: 'pdf-rotate', cat: 'pdf', name: 'Turn the pages the right way', help: 'Every page, or the pages you choose', draw: 't-rotate',
  words: 'rotate pdf turn pages sideways upside down landscape portrait 90 180',
  input: PDF_IN,
  options: [
    { id: 'turn', label: 'Turn', type: 'choice', default: '90', choices: [{ value: '90', label: 'A quarter turn to the right' }, { value: '270', label: 'A quarter turn to the left' }, { value: '180', label: 'Upside down' }] },
    { id: 'pages', label: 'Which pages', type: 'text', default: 'all', help: 'Leave “all”, or type pages like “2, 4-5”' },
  ],
  fits: items => onePdf(items) ? 45 : 0,
  async run({ items, options }) {
    const it = items[0], src = await source(it), count = src.count;
    const all = !options.pages || /^\s*all\s*$/i.test(options.pages);
    const which = all ? null : new Set(await typedPages(options.pages, count));
    const turn = +options.turn || 90;
    const msg = turn === 180 ? 'Turned upside down' : turn === 90 ? 'Turned a quarter turn' : 'Turned a quarter turn left';
    const sub = all ? `${L.plural(count, 'page')} turned.` : `${L.plural(which.size, 'page')} turned.`;
    const order = Array.from({ length: count }, (_, i) => i), turns = order.map(i => !which || which.has(i + 1) ? turn : 0);
    if (src.C) return { ...(await doneBlob(await pagesOf(src, order, { turns, flags: src.M.OBJSTM | src.M.KEEP }), it, '', msg, sub)), again: true }; // KEEP: bookmarks, forms… stay
    const { degrees } = await L.pdfLib(), doc = src.doc;
    doc.getPages().forEach((pg, i) => { if (turns[i]) pg.setRotation(degrees((pg.getRotation().angle + turn) % 360)); });
    return { ...(await done(doc, it, '', msg, sub)), again: true };
  },
});

// ══ Two scans: fronts and backs ══
register({
  id: 'pdf-front-back', cat: 'pdf', name: 'Join front and back scans', help: 'Two scans of a two-sided paper, in the right order', glyph: '1·2',
  words: 'interleave merge front back duplex scan odd even collate double sided',
  about: 'Scan all the fronts, then turn the pile over and scan all the backs. Choose the fronts PDF first, then the backs PDF.',
  input: { ...PDFS_IN, label: 'Choose the two scans' },
  options: [{ id: 'backwards', label: 'The backs were scanned last page first', type: 'check', default: true, help: 'This is usual when you turn the whole pile over.' }],
  verified: 'Proven: no page is lost or repeated.',
  fits: items => items.length === 2 && items.every(isPdf) ? 35 : 0,
  title: () => 'Join front and back scans',
  async run({ items, options }) {
    if (items.length !== 2) L.fail('Choose exactly two PDFs: first the fronts, then the backs.');
    const [sa, sb] = [await source(items[0]), await source(items[1])];
    const n = sa.count;
    if (sb.count !== n) L.fail(`The fronts have ${L.plural(n, 'page')} but the backs have ${L.plural(sb.count, 'page')}. They need the same number.`);
    const order = options.backwards ? list16((await core()).interleaveOrder(n)) : Array.from({ length: 2 * n }, (_, i) => (i % 2 ? n : 0) + (i >> 1));
    const sub = `${L.plural(2 * n, 'page')}: front, back, front, back…`;
    if (sa.C && sb.C) {
      try { return doneBlob(asPdf(sa.C.assemble([sa.bytes, sb.bytes], order.map(i => i < n ? [1, i, 0] : [2, i - n, 0]), sa.M.OBJSTM)), items[0], 'both-sides', 'Pages in the right order', sub); }
      catch (e) { if (!isClever(e)) throw e; console.warn(`pdf-front-back: clever pdf can’t do this one (${e.message}), using pdf-lib`); }
    }
    const [a, b] = [sa.doc ?? await load(items[0]), sb.doc ?? await load(items[1])];
    const { PDFDocument } = await L.pdfLib();
    const both = await PDFDocument.create();
    (await both.copyPages(a, a.getPageIndices())).forEach(p => both.addPage(p));
    (await both.copyPages(b, b.getPageIndices())).forEach(p => both.addPage(p));
    return done(await pick(both, order), items[0], 'both-sides', 'Pages in the right order', sub);
  },
});

// ══ Writing on pages ══
async function stdFont(doc, bold) { const { StandardFonts } = await L.pdfLib(); return doc.embedFont(bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica); }

// A box the person dragged on the page (fractions, top-left origin, as they saw it) → points as seen, from the bottom-left.
function seen(v, b) { return { left: b.x * v.w, bottom: (1 - b.y - b.h) * v.h, w: b.w * v.w, h: b.h * v.h }; }
// The same box in the page's own coordinates (for black boxes and crop boxes); handles turned pages.
function userRect(v, b) {
  const s = seen(v, b), [x1, y1] = toUser(v, s.left, s.bottom), [x2, y2] = toUser(v, s.left + s.w, s.bottom + s.h);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}
const boxOf = (b, fallback) => b && typeof b === 'object' && b.w > 0 && b.h > 0 ? b : fallback;
// Which page a placed box is on (its `page` may be 'last').
const boxPage = (b, count) => Math.min(count, Math.max(1, b?.page === 'last' || !b?.page ? count : +b.page));
// Words fitted inside a placed box: as tall as the box allows, lined up the way the box sits on the page.
async function textInBox(page, text, font, b, { color, opacity = 1, align } = {}) {
  const { degrees, rgb } = await L.pdfLib();
  const v = view(page), s = seen(v, b);
  text = safe(font, text);
  const size = Math.max(4, Math.min(s.h * 0.9, s.w / Math.max(1e-6, font.widthOfTextAtSize(text, 1))));
  const tw = font.widthOfTextAtSize(text, size);
  align ||= b.x + b.w / 2 < 0.4 ? 'left' : b.x + b.w / 2 > 0.6 ? 'right' : 'center';
  const vx = align === 'left' ? s.left : align === 'right' ? s.left + s.w - tw : s.left + (s.w - tw) / 2;
  const vy = s.bottom + (s.h - size * 0.72) / 2;
  const [x, y] = toUser(v, vx, vy);
  page.drawText(text, { x, y, size, font, color: color || rgb(0.1, 0.1, 0.1), opacity, rotate: degrees(v.r) });
}
const placeOpt = (id, label, def, ghost, extra = {}) => ({ id, type: 'place', source: 'pdf', label, boxLabel: label, default: def, ghost, ...extra });

const numberText = (style, n, total) => ({ n: `${n}`, page: `Page ${n}`, of: `Page ${n} of ${total}`, slash: `${n} / ${total}` }[style] || `${n}`);
register({
  id: 'pdf-numbers', cat: 'pdf', name: 'Add page numbers', help: 'Numbers at the bottom of every page', glyph: '#1',
  words: 'page numbers number pages pagination footer page x of y',
  input: PDF_IN,
  options: [
    { id: 'style', label: 'Look', type: 'choice', default: 'n', choices: [{ value: 'n', label: '1' }, { value: 'page', label: 'Page 1' }, { value: 'of', label: 'Page 1 of 9' }, { value: 'slash', label: '1 / 9' }] },
    placeOpt('at', 'Where the number goes', { x: 0.4, y: 0.94, w: 0.2, h: 0.018, page: 1 }, v => numberText(v.style, v.start ?? 1, 9), { help: 'The same spot on every page. Make the box taller for bigger numbers.' }),
    { id: 'start', label: 'First number', type: 'number', default: 1, min: 0 },
    { id: 'skip', label: 'Leave the first page without a number', type: 'check', default: false },
  ],
  fits: items => onePdf(items) && many(items, 2) ? 30 : 0,
  async run({ items, options }) {
    const it = items[0], doc = await load(it), font = await stdFont(doc), pages = doc.getPages();
    const at = boxOf(options.at, { x: 0.4, y: 0.94, w: 0.2, h: 0.018 });
    const start = Math.floor(options.start ?? 1), first = options.skip ? 1 : 0, total = pages.length - first + start - 1;
    for (let i = first; i < pages.length; i++) await textInBox(pages[i], numberText(options.style, i - first + start, total), font, at);
    return done(doc, it, 'numbered', 'Page numbers added', `${L.plural(pages.length - first, 'page')} numbered.`);
  },
});

register({
  id: 'pdf-watermark', cat: 'pdf', name: 'Write a watermark across the pages', help: 'Like “COPY” or “DRAFT”, faint and slanted', glyph: 'WM',
  words: 'watermark stamp text draft confidential copy overlay diagonal',
  input: PDF_IN,
  options: [
    { id: 'text', label: 'Words', type: 'text', default: 'COPY', required: true },
    { id: 'how', label: 'Where', type: 'choice', default: 'slant', choices: [{ value: 'slant', label: 'Big and slanted, corner to corner' }, { value: 'box', label: 'Where I put the box below' }] },
    placeOpt('at', 'The box (when you choose “Where I put the box”)', { x: 0.15, y: 0.44, w: 0.7, h: 0.1, page: 1 }, v => v.text || 'COPY', { help: 'The same spot on every page.' }),
    { id: 'opacity', label: 'How strong', type: 'range', default: 20, min: 5, max: 80, step: 5, unit: '%' },
    { id: 'color', label: 'Colour', type: 'color', default: '#c0392b' },
  ],
  showOptions: true, action: 'Add the watermark',
  fits: items => onePdf(items) ? 20 : 0,
  async run({ items, options }) {
    const { degrees, rgb } = await L.pdfLib();
    const it = items[0], doc = await load(it), font = await stdFont(doc, true);
    const text = safe(font, String(options.text || '').trim() || L.fail('Type the words for the watermark, like “COPY”.'));
    const hex = (options.color || '#c0392b').replace('#', ''), col = rgb(...[0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16) / 255));
    const opacity = (options.opacity ?? 20) / 100;
    for (const page of doc.getPages()) {
      if (options.how === 'box') { await textInBox(page, text, font, boxOf(options.at, { x: 0.15, y: 0.44, w: 0.7, h: 0.1 }), { color: col, opacity, align: 'center' }); continue; }
      const v = view(page), a = Math.atan2(v.h, v.w);
      const size = Math.min(Math.hypot(v.w, v.h) * 0.7 / font.widthOfTextAtSize(text, 1), v.h * 0.4);
      const tw = font.widthOfTextAtSize(text, size), c = Math.cos(a), s = Math.sin(a), up = size * 0.35;
      const [x, y] = toUser(v, v.w / 2 - (tw / 2) * c + up * s, v.h / 2 - (tw / 2) * s - up * c);
      page.drawText(text, { x, y, size, font, color: col, opacity, rotate: degrees(a * 180 / Math.PI + v.r) });
    }
    return done(doc, it, 'watermark', 'Watermark added');
  },
});

register({
  id: 'pdf-header-footer', cat: 'pdf', name: 'Add a header and footer', help: 'A line of words at the top or bottom of every page', glyph: '▔▁',
  words: 'header footer text top bottom every page running head',
  input: PDF_IN,
  options: [
    { id: 'header', label: 'Words at the top', type: 'text', default: '', placeholder: 'Smith family records' },
    { id: 'footer', label: 'Words at the bottom', type: 'text', default: '', placeholder: 'Private' },
    { id: 'align', label: 'Line them up', type: 'choice', default: 'center', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Middle' }, { value: 'right', label: 'Right' }] },
    { id: 'size', label: 'Size', type: 'number', default: 10, min: 6, max: 30 },
  ],
  about: 'You can use {page}, {pages} and {date} in the words, like “Page {page} of {pages}”.',
  showOptions: true, action: 'Add them',
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, options }) {
    if (!String(options.header || '').trim() && !String(options.footer || '').trim()) L.fail('Type some words for the top or the bottom of the pages.');
    const it = items[0], doc = await load(it), font = await stdFont(doc), pages = doc.getPages();
    const fill = (s, i) => String(s).replace(/\{page\}/gi, i + 1).replace(/\{pages\}/gi, pages.length).replace(/\{date\}/gi, today());
    for (const [i, p] of pages.entries()) {
      if (options.header?.trim()) await stamp(p, fill(options.header, i), font, { where: `top-${options.align}`, size: options.size || 10, margin: 24 });
      if (options.footer?.trim()) await stamp(p, fill(options.footer, i), font, { where: `bottom-${options.align}`, size: options.size || 10, margin: 24 });
    }
    return done(doc, it, 'header-footer', 'Header and footer added');
  },
});

const dateText = s => s ? new Date(s + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : today();
register({
  id: 'pdf-date', cat: 'pdf', name: 'Put the date on a PDF', help: 'Today’s date, or one you choose', glyph: 'DATE',
  words: 'add date stamp dated today timestamp',
  input: PDF_IN,
  options: [
    { id: 'date', label: 'Date', type: 'date', default: '', help: 'Leave empty for today' },
    placeOpt('at', 'Where the date goes', { x: 0.6, y: 0.04, w: 0.32, h: 0.022, page: 1 }, v => dateText(v.date), { help: 'Make the box taller for bigger writing.' }),
    { id: 'pages', label: 'Which pages', type: 'choice', default: 'one', choices: [{ value: 'one', label: 'Only the page shown above' }, { value: 'all', label: 'Every page, in the same spot' }] },
  ],
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, options }) {
    const it = items[0], doc = await load(it), font = await stdFont(doc), d = dateText(options.date);
    const at = boxOf(options.at, { x: 0.6, y: 0.04, w: 0.32, h: 0.022, page: 1 });
    const pages = options.pages === 'all' ? doc.getPages() : [doc.getPage(boxPage(at, doc.getPageCount()) - 1)];
    for (const p of pages) await textInBox(p, d, font, at);
    return done(doc, it, 'dated', 'Date added', d);
  },
});

const batesSample = v => `${v.prefix || ''}${String(v.start ?? 1).padStart(Math.max(1, Math.min(12, v.digits || 6)), '0')}`;
register({
  id: 'pdf-bates', cat: 'pdf', name: 'Add Bates numbers', help: 'A code like ABC000001 on every page, for legal papers', glyph: '0001',
  words: 'bates numbering legal stamp document control number prefix',
  input: PDFS_IN,
  options: [
    { id: 'prefix', label: 'Letters in front', type: 'text', default: 'DOC' },
    { id: 'start', label: 'First number', type: 'number', default: 1, min: 0 },
    { id: 'digits', label: 'Digits', type: 'number', default: 6, min: 1, max: 12 },
    placeOpt('at', 'Where the number goes', { x: 0.64, y: 0.95, w: 0.3, h: 0.016, page: 1 }, batesSample, { help: 'The same spot on every page.' }),
  ],
  about: 'With several PDFs, the numbers carry on from one PDF to the next.',
  verified: 'Proven by testing: every number has the same length, so they line up and sort in order.',
  fits: items => items.length && items.every(isPdf) ? 8 : 0,
  async run({ items, options, progress }) {
    const api = await core(), files = [], at = boxOf(options.at, { x: 0.64, y: 0.95, w: 0.3, h: 0.016 });
    let n = Math.max(0, Math.floor(options.start ?? 1)), first = '', last = '';
    for (const [k, it] of items.entries()) {
      progress(k / items.length, `Numbering ${it.name}…`);
      const doc = await load(it), font = await stdFont(doc);
      for (const p of doc.getPages()) {
        const code = dec(api.bates(enc(safe(font, options.prefix || '')), n++, Math.max(1, Math.min(12, options.digits || 6))));
        first ||= code; last = code;
        await textInBox(p, code, font, at);
      }
      files.push({ blob: await L.savePdf(doc), name: name(it, 'bates') });
    }
    const r = await L.pdfResult(files[0].blob, files[0].name, 'Bates numbers added', `${first} to ${last}`);
    return { ...r, files };
  },
});

// ══ Sign ══
// The shape (width ÷ height) of a typed-name signature, and of a signature picture.
const nameAspect = s => Math.min(10, Math.max(2, (String(s || 'Your name').trim().length * 54 + 60) / 192));
let signItems = []; // the files shown in the settings (the app passes them to ghost; aspect may not get them)
const picAspect = items => { const p = items?.find?.(isImg); return p?.width && p?.height ? p.width / p.height : 0; };
register({
  id: 'pdf-sign', cat: 'pdf', name: 'Sign a PDF', help: 'Type your name, or add a picture of your signature', draw: 't-sign', time: '5 sec',
  words: 'sign pdf signature e-sign esign handwriting add signature picture',
  about: 'Choose the PDF. If you have a photo or scan of your signature, choose it too, together with the PDF.',
  input: { type: 'files', kinds: ['pdf', 'image'], multiple: true, accept: '.pdf,application/pdf,image/*', label: 'Choose the PDF (and your signature picture, if you have one)', noun: 'PDF or picture' },
  options: [
    { id: 'name', label: 'Your name (when you have no signature picture)', type: 'text', default: '', placeholder: 'Mary Smith' },
    placeOpt('at', 'Where to sign', { x: 0.55, y: 0.8, w: 0.36, h: 0.07, page: 'last' },
      (v, items) => { signItems = items || signItems; return picAspect(items) ? 'Your signature' : (String(v.name || '').trim() || 'Your name'); },
      { aspect: (v, items) => picAspect(items || signItems) || nameAspect(v.name), help: 'Use the page buttons to pick the page. Drag a corner to make it bigger.' }),
    { id: 'date', label: 'Write today’s date under it', type: 'check', default: true },
  ],
  showOptions: true, action: 'Sign it',
  fits: items => items.length === 2 && items.filter(isPdf).length === 1 && items.some(isImg) ? 70 : onePdf(items) ? 25 : 0,
  title: items => items.length === 2 ? 'Put this signature on the PDF' : 'Sign this PDF',
  async run({ items, options }) {
    const it = items.find(i => i.kind === 'pdf') || L.fail('Choose the PDF you want to sign.');
    const pic = items.find(isImg);
    const doc = await load(it), count = doc.getPageCount();
    const at = boxOf(options.at, { x: 0.55, y: 0.8, w: 0.36, h: 0.07, page: 'last' }), n = boxPage(at, count);
    let png;
    if (pic) png = await L.toBlob(L.draw(await L.decode(pic), { maxEdge: 1200 }), 'image/png');
    else png = await signatureImage(String(options.name || '').trim() || L.fail('Type your name, or choose a picture of your signature together with the PDF.'), nameAspect(options.name));
    const page = doc.getPage(n - 1), v = view(page), s = seen(v, at), img = await doc.embedPng(await L.bytes(png));
    const { degrees, rgb } = await L.pdfLib();
    // fill the box, keeping the signature's own shape (centred)
    const k = Math.min(s.w / img.width, s.h / img.height), w = img.width * k, h = img.height * k;
    const vx = s.left + (s.w - w) / 2, vy = s.bottom + (s.h - h) / 2;
    const [x, y] = toUser(v, vx, vy);
    page.drawImage(img, { x, y, width: w, height: h, rotate: degrees(v.r) });
    if (options.date) {
      const font = await stdFont(doc), t = today(), size = 9;
      const dy = vy - size - 3 >= 4 ? vy - size - 3 : vy + h + 3; // under the signature, or above it at the very bottom of the page
      const [dx, dyy] = toUser(v, vx, dy);
      page.drawText(t, { x: dx, y: dyy, size, font, color: rgb(0.25, 0.25, 0.25), rotate: degrees(v.r) });
    }
    return done(doc, it, 'signed', 'Signed', `On page ${n}. This is a picture of a signature, not a digital certificate.`);
  },
});
// The typed name in handwriting letters, on a see-through picture of the given shape.
async function signatureImage(text, aspect) {
  const face = new FontFace('CH Signature', `url(${CDN.script})`);
  try { document.fonts.add(await face.load()); } catch { L.fail('We couldn’t load the handwriting letters. Check you are online, then try again.'); }
  const H = 220, W = Math.round(H * aspect), c = L.canvas(W, H), g = c.getContext('2d');
  let px = 150; g.font = `${px}px "CH Signature"`;
  while (px > 20 && g.measureText(text).width > W - 30) { px -= 4; g.font = `${px}px "CH Signature"`; }
  g.fillStyle = '#1a2a6c'; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillText(text, W / 2, H / 2);
  return L.toBlob(c, 'image/png');
}

// ══ Read what's in a PDF ══
register({
  id: 'pdf-text', cat: 'pdf', name: 'Copy the words out of a PDF', help: 'All the text, with its line breaks', glyph: 'TXT',
  words: 'pdf to text extract text convert txt copy words',
  input: PDF_IN, time: '5 sec',
  fits: items => onePdf(items) ? 40 : 0,
  async run({ items, progress }) {
    const pages = await allText(items[0], progress);
    const text = pages.map(p => p.trim()).join('\n\n').trim() || noText();
    return L.textResult(text, name(items[0], '', 'txt'), `Words from ${L.plural(pages.length, 'page')}`);
  },
});

register({
  id: 'pdf-word', cat: 'pdf', name: 'Turn a PDF into a Word document', help: 'The words, in paragraphs, ready to change in Word', glyph: 'DOC',
  words: 'pdf to word docx doc rtf editable convert text paragraphs',
  about: 'You get the words in tidy paragraphs as an .rtf file, which Word, Pages and LibreOffice open. Pictures and layout are not kept.',
  input: PDF_IN, time: '5 sec',
  fits: items => onePdf(items) ? 35 : 0,
  async run({ items, progress }) {
    const pages = await allText(items[0], progress);
    const paras = [];
    for (const p of pages) {
      for (const block of p.split(/\n\s*\n/)) {
        const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
        if (!lines.length) continue;
        let cur = lines[0];
        for (const l of lines.slice(1)) cur = /[-‐]$/.test(cur) ? cur.slice(0, -1) + l : cur + ' ' + l;
        paras.push(cur);
      }
    }
    if (!paras.length) noText();
    const rtfText = s => [...s].map(ch => { const c = ch.codePointAt(0); return ch === '\\' || ch === '{' || ch === '}' ? '\\' + ch : c < 128 ? ch : c < 0x10000 ? `\\u${c > 32767 ? c - 65536 : c}?` : '?'; }).join('');
    const rtf = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}\\fs24\n${paras.map(p => `\\pard\\sa200 ${rtfText(p)}\\par`).join('\n')}\n}`;
    return { headline: `${L.plural(paras.length, 'paragraph')} ready`, sub: 'Open it in Word to change it.', text: paras.join('\n\n'), files: [{ blob: L.textBlob(rtf, 'application/rtf'), name: name(items[0], '', 'rtf') }], label: { save: 'Save for Word' } };
  },
});

register({
  id: 'pdf-html', cat: 'pdf', name: 'Turn a PDF into a web page', help: 'The words as a simple page any browser opens', glyph: 'HTML',
  words: 'pdf to html web page convert website',
  input: PDF_IN,
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, progress }) {
    const pages = await allText(items[0], progress);
    if (!pages.join('').trim()) noText();
    const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const title = esc(L.baseName(items[0].file));
    const body = pages.map((p, i) => `<section id="page-${i + 1}">\n<h2>Page ${i + 1}</h2>\n${p.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => `<p>${esc(b).replace(/\n/g, '<br>\n')}</p>`).join('\n')}\n</section>`).join('\n');
    const html = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>\n<style>body{font:1.15rem/1.6 system-ui,sans-serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#222}h2{font-size:1rem;color:#888;border-top:1px solid #ddd;padding-top:1rem;margin-top:2rem}</style></head>\n<body><h1>${title}</h1>\n${body}\n</body></html>\n`;
    return { headline: 'Your web page is ready', sub: `${L.plural(pages.length, 'page')} of words. Pictures are not included.`, files: [{ blob: L.textBlob(html, 'text/html'), name: name(items[0], '', 'html') }] };
  },
});

register({
  id: 'pdf-words', cat: 'pdf', name: 'Count the words in a PDF', help: 'Words, pages and reading time', draw: 't-count',
  words: 'pdf word counter word count characters length',
  input: PDF_IN,
  fits: items => onePdf(items) ? 25 : 0,
  async run({ items, progress }) {
    const pages = await allText(items[0], progress), fk = await L.core();
    const b = enc(pages.join('\n'));
    const w = Number(fk.countWords(b)), c = Number(fk.countChars(b));
    if (!w) noText();
    return { headline: L.plural(w, 'word'), rows: [['Pages', pages.length.toLocaleString()], ['Letters and spaces', c.toLocaleString()], ['Words per page', `about ${Math.round(w / pages.length).toLocaleString()}`], ['Reading time', `about ${Math.max(1, Math.round(w / 230))} min`]] };
  },
});

// ══ What's inside ══
const fmtDate = s => {
  const m = String(s || '').match(/(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0));
  return isNaN(d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
async function inside(it) {
  const doc = await open(it), api = await core();
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  const sizes = new Map();
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n), vp = p.getViewport({ scale: 1 });
    const wmm = Math.round(vp.width / MM), hmm = Math.round(vp.height / MM);
    const paper = PAPER_NAMES[api.paperName(wmm, hmm)];
    const key = `${paper ? paper + (wmm > hmm ? ', sideways' : '') : 'Not a usual paper size'} (${wmm} × ${hmm} mm, ${(vp.width / 72).toFixed(2)} × ${(vp.height / 72).toFixed(2)} in)`;
    if (!sizes.has(key)) sizes.set(key, new Array(doc.numPages).fill(0));
    sizes.get(key)[n - 1] = 1;
  }
  const sizeRows = [];
  for (const [k, marks] of sizes) sizeRows.push([sizes.size === 1 ? 'Page size' : `Pages ${await rangesText(marks)}`, k.trim()]);
  const tidyFont = f => f.replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' ');
  const fonts = await viaClever('pdf-fonts', async C => C.fonts(await L.bytes(it.file)).map(f => tidyFont(String(f.name || ''))), () => fontsWithPdfLib(it)).catch(() => []);
  const att = Object.values((await doc.getAttachments().catch(() => null)) || {}).map(a => a.filename);
  return { doc, info: info || {}, sizeRows, fonts: [...new Set(fonts.filter(Boolean))].sort(), att };
}
async function fontsWithPdfLib(it) {
  let fonts = [];
  try {
    const { PDFName, PDFDict } = await L.pdfLib();
    const d = await load(it, { updateMetadata: false });
    const set = new Set();
    for (const [, obj] of d.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Font')) {
        const base = obj.get(PDFName.of('BaseFont'));
        if (base) set.add(base.decodeText ? base.decodeText() : String(base).replace(/^\//, '').replace(/^[A-Z]{6}\+/, ''));
      }
    }
    fonts = [...set].map(f => f.replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' ')).filter(Boolean).sort();
  } catch {}
  return fonts;
}
const infoTool = (id, nm, help, words, glyph, focus, score) => register({
  id, cat: 'pdf', name: nm, help, words, glyph, input: PDF_IN,
  fits: items => items.length === 1 && items[0].kind === 'pdf' ? (items[0].locked ? 0 : score) : 0,
  async run({ items }) {
    const it = items[0], { doc, info, sizeRows, fonts, att } = await inside(it);
    const rows = [['Pages', doc.numPages.toLocaleString()], ...sizeRows, ['PDF version', info.PDFFormatVersion || 'not given'],
      ['Fonts', fonts.length ? fonts.join(', ') : 'none (pictures only, or fonts built in)'],
      ['Attached files', att.length ? att.join(', ') : 'none'], ['File size', L.size(it.size)]];
    if (info.IsAcroFormPresent) rows.push(['Form to fill in', 'yes']);
    const headline = { count: L.plural(doc.numPages, 'page'), size: sizeRows.length === 1 ? sizeRows[0][1].replace(/ \(.*/, '') : `${sizeRows.length} page sizes`, fonts: L.plural(fonts.length, 'font'), all: 'What’s inside this PDF' }[focus];
    const lead = rows.filter(r => focus === 'size' ? sizeRows.includes(r) : focus === 'fonts' && r[0] === 'Fonts');
    if (lead.length) rows.splice(0, rows.length, ...lead, ...rows.filter(r => !lead.includes(r)));
    return { headline, sub: focus === 'size' && sizeRows.length === 1 ? sizeRows[0][1].replace(/^[^(]*\(|\)$/g, '') : undefined, rows };
  },
});
infoTool('pdf-info', 'See what’s inside a PDF', 'Pages, paper size, fonts, version and attached files', 'pdf info properties details inspect analyze', 'i', 'all', 30);
infoTool('pdf-count', 'Count the pages in a PDF', 'How many pages it has', 'page counter count pages number of pages how many', '123', 'count', 20);
infoTool('pdf-size', 'Find the paper size of a PDF', 'A4, Letter… in millimetres and inches', 'page size paper size dimensions a4 letter mm inches', 'A4', 'size', 15);
infoTool('pdf-fonts', 'See which fonts a PDF uses', 'The names of the letter styles inside', 'pdf fonts list embedded fonts typeface', 'Aa', 'fonts', 5);

const META = [['Title', 'Title'], ['Author', 'Author'], ['Subject', 'Subject'], ['Keywords', 'Keywords'], ['Creator', 'Made with'], ['Producer', 'Saved by'], ['CreationDate', 'Made on'], ['ModDate', 'Last changed']];
register({
  id: 'pdf-meta', cat: 'pdf', name: 'See who made a PDF', help: 'Title, author, dates and the program that made it', glyph: 'META',
  words: 'pdf metadata properties author title creator producer view',
  input: PDF_IN,
  fits: items => onePdf(items) ? 15 : 0,
  async run({ items }) {
    const doc = await open(items[0]);
    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    const rows = META.map(([k, label]) => [label, /Date/.test(k) ? fmtDate(info?.[k]) : String(info?.[k] ?? '').trim()]).filter(r => r[1]);
    return { headline: rows.length ? 'About this PDF' : 'Nothing is written about this PDF', sub: rows.length ? 'This is hidden information saved inside the file.' : 'It has no title, author or dates saved inside.', rows };
  },
});
register({
  id: 'pdf-meta-remove', cat: 'pdf', name: 'Remove hidden details from a PDF', help: 'Author, program and dates, before you share it', glyph: 'META',
  words: 'remove metadata strip metadata clean privacy author anonymize scrub',
  input: PDF_IN,
  fits: items => onePdf(items) ? 15 : 0,
  async run({ items }) {
    const it = items[0], bytes = await L.bytes(it.file);
    const removed = before => before.length ? `Removed: ${before.join(', ').toLowerCase()}.` : 'There was nothing much to remove, but the file is clean now.';
    return viaClever('pdf-meta-remove', (C, M) => {
      const info = C.info(bytes);
      if (info.encrypted) L.fail(LOCKED);
      const before = META.filter(([k]) => String(info.info?.[k] ?? '').trim()).map(([, label]) => label);
      return doneBlob(asPdf(C.rewrite(bytes, M.OBJSTM | M.STRIP)), it, 'clean', 'Hidden details removed', removed(before));
    }, async () => {
      const { PDFName } = await L.pdfLib();
      const doc = await load(it, { updateMetadata: false });
      const before = META.map(([k, label]) => { try { return doc[`get${k === 'CreationDate' ? 'CreationDate' : k === 'ModDate' ? 'ModificationDate' : k}`]?.() ? label : null; } catch { return null; } }).filter(Boolean);
      const infoDict = doc.getInfoDict();
      for (const key of infoDict.keys()) infoDict.delete(key);
      doc.catalog.delete(PDFName.of('Metadata'));
      return done(doc, it, 'clean', 'Hidden details removed', removed(before));
    }, () => L.fail(LOCKED));
  },
});

// ══ Compare ══
register({
  id: 'pdf-compare', cat: 'pdf', name: 'Compare two PDFs', help: 'See which lines of words changed', glyph: 'A≠B', time: '5 sec',
  words: 'compare pdf diff difference changes versions two documents',
  verified: 'Tested on thousands of random documents (up to about 3,000 lines each): every line of both PDFs is listed once, in order, so the unchanged and removed lines give back the old one and the unchanged and added lines give back the new one.',
  input: { ...PDFS_IN, label: 'Choose the two PDFs' },
  fits: items => items.length === 2 && items.every(isPdf) ? 40 : 0,
  title: () => 'See what changed between them',
  async run({ items, progress }) {
    if (items.length !== 2) L.fail('Choose exactly two PDFs: the old one first, then the new one.');
    const lines = async (it, k) => (await allText(it, (f, m) => progress(k * 0.5 + f * 0.5, m))).join('\n').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const a = await lines(items[0], 0), b = await lines(items[1], 1);
    if (!a.length && !b.length) noText();
    const ops = await diff(a, b);
    const changed = ops.filter(o => o[0] !== ' ');
    if (!changed.length) return { headline: 'The words are the same', sub: 'We found no difference in the text. Pictures and layout were not compared.' };
    const out = [];
    ops.forEach((o, i) => { if (o[0] !== ' ' || ops.slice(Math.max(0, i - 1), i + 2).some(x => x[0] !== ' ')) out.push(`${o[0] === ' ' ? '  ' : o[0] + ' '}${o[1]}`); else if (out.at(-1) !== '…') out.push('…'); });
    const del = changed.filter(o => o[0] === '-').length, add = changed.length - del;
    return { headline: `${L.plural(changed.length, 'line')} changed`, sub: `${del} only in “${items[0].name}” (−), ${add} only in “${items[1].name}” (+).`, text: out.join('\n'), view: { type: 'diff', names: [`“${items[0].name}”`, `“${items[1].name}”`] }, files: [{ blob: L.textBlob(out.join('\n')), name: 'changes.txt' }] };
  },
});
// Line diff: longest common subsequence (falls back to a quick comparison for very long texts).
// The table and the walk back through it run in CleverLang (cores/scan.clvr lcsOps); lines go in as numbers (same line, same number).
async function diff(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 9e6) { const sa = new Set(a), sb = new Set(b); return [...a.filter(x => !sb.has(x)).map(x => ['-', x]), ...b.filter(x => !sa.has(x)).map(x => ['+', x])]; }
  const ids = new Map(), id = s => { let v = ids.get(s); if (v === undefined) ids.set(s, v = ids.size); return v; };
  const nums = l => new Uint8Array(Uint32Array.from(l, id).buffer);
  const steps = (await L.core('scan')).lcsOps(nums(a), nums(b)), out = [];
  let i = 0, j = 0;
  for (const s of steps) out.push(s === 0 ? (j++, [' ', a[i++]]) : s === 1 ? ['-', a[i++]] : ['+', b[j++]]);
  return out;
}

// ══ Redact ══
register({
  id: 'pdf-redact', cat: 'pdf', name: 'Black out words in a PDF', help: 'Hide names, numbers or addresses for good', glyph: '███', time: '10 sec',
  words: 'redact redaction black out hide censor remove sensitive text privacy',
  about: 'Pages where we black out words are turned into pictures, so the hidden words are really gone and can’t be copied back. Words split oddly inside the PDF may be missed, so check the result.',
  input: PDF_IN,
  options: [{ id: 'find', label: 'Words to black out', type: 'textarea', default: '', placeholder: 'John Smith\n0412 345 678', required: true, help: 'One on each line. Capitals don’t matter.' }],
  showOptions: true, action: 'Black them out',
  fits: items => onePdf(items) ? 15 : 0,
  async run({ items, options, progress }) {
    const { rgb } = await L.pdfLib();
    const it = items[0];
    const terms = String(options.find || '').split(/\n|,|;/).map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!terms.length) L.fail('Type the words you want to black out, one on each line.');
    const src = await open(it), doc = await load(it), hit = new Set();
    try { doc.getForm().flatten(); } catch {} // so no typed-in answers stay hidden in the file
    const g = L.canvas(8, 8).getContext('2d'); g.font = '100px Helvetica, Arial, sans-serif';
    let found = 0;
    for (let n = 1; n <= src.numPages; n++) {
      progress(0.5 * (n - 1) / src.numPages, `Looking on page ${n} of ${src.numPages}…`);
      const page = doc.getPage(n - 1), tc = await (await src.getPage(n)).getTextContent();
      for (const t of tc.items) {
        if (!t.str) continue;
        const low = t.str.toLowerCase(), [, , c, d, e, f] = t.transform, h = t.height || Math.hypot(c, d) || 10;
        for (const term of terms) {
          for (let k = low.indexOf(term); k >= 0; k = low.indexOf(term, k + term.length)) {
            // Where the word starts and ends inside this run of text, measured in a similar font.
            const full = g.measureText(t.str).width || 1, k0 = t.width * g.measureText(t.str.slice(0, k)).width / full, k1 = t.width * g.measureText(t.str.slice(0, k + term.length)).width / full;
            page.drawRectangle({ x: e + k0 - 2, y: f - h * 0.3, width: k1 - k0 + 4, height: h * 1.35, color: rgb(0, 0, 0) });
            hit.add(n); found++;
          }
        }
      }
    }
    if (!found) L.fail('We didn’t find those words in this PDF. Check the spelling. If the PDF is a scan, its words are part of a picture and can’t be found.');
    const pages = [...hit].sort((a, b) => a - b);
    const outDoc = await flattenToPictures(doc, pages, (f, m) => progress(0.5 + 0.5 * f, m));
    return done(outDoc, it, 'blacked-out', `${L.plural(found, 'place')} blacked out`, `On ${pages.length === 1 ? 'page' : 'pages'} ${await rangesText(marksOf(pages, src.numPages))}. Those pages are now pictures, so the words are truly gone.`);
  },
});

// Turn the pages with black boxes into pictures, so what is under the boxes is really gone. Also clears hidden details.
async function flattenToPictures(doc, pages, progress) {
  const boxed = await L.savePdf(doc), shown = await L.openPdf(boxed), outDoc = await load({ file: boxed });
  for (const [k, n] of pages.entries()) {
    progress(k / pages.length, `Making page ${n} safe…`);
    const vp = (await shown.getPage(n)).getViewport({ scale: 1 });
    const jpg = await outDoc.embedJpg(await L.bytes(await L.toBlob(await pageCanvas(shown, n, 2.5), 'image/jpeg', 0.88)));
    outDoc.removePage(n - 1);
    outDoc.insertPage(n - 1, [vp.width, vp.height]).drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
  }
  const { PDFName } = await L.pdfLib();
  const info = outDoc.getInfoDict(); for (const key of info.keys()) info.delete(key);
  outDoc.catalog.delete(PDFName.of('Metadata'));
  return outDoc;
}

register({
  id: 'pdf-redact-area', cat: 'pdf', name: 'Black out part of a PDF page', help: 'Draw a box over what to hide', glyph: '█▒', time: '5 sec',
  words: 'redact area black out box hide signature photo number censor rectangle region',
  about: 'The page with the black box is turned into a picture, so what was under the box is really gone and can’t be copied back.',
  input: PDF_IN,
  options: [
    { id: 'area', type: 'area', source: 'pdf', label: 'Draw a box over what to hide', boxLabel: 'Hidden', default: { x: 0.1, y: 0.1, w: 0.5, h: 0.08, page: 1 } },
    { id: 'every', label: 'Black out the same place on every page', type: 'check', default: false },
  ],
  showOptions: true, action: 'Black it out',
  fits: items => onePdf(items) ? 12 : 0,
  async run({ items, options, progress }) {
    const { rgb } = await L.pdfLib();
    const it = items[0], doc = await load(it), count = doc.getPageCount();
    const area = boxOf(options.area, null) || L.fail('Draw a box over the part you want to hide.');
    try { doc.getForm().flatten(); } catch {}
    const pages = options.every ? Array.from({ length: count }, (_, i) => i + 1) : [boxPage(area, count)];
    for (const n of pages) { const p = doc.getPage(n - 1); p.drawRectangle({ ...userRect(view(p), area), color: rgb(0, 0, 0) }); }
    const out = await flattenToPictures(doc, pages, progress);
    return done(out, it, 'blacked-out', 'Blacked out', `On ${pages.length === 1 ? 'page' : 'pages'} ${await rangesText(marksOf(pages, count))}. ${pages.length === 1 ? 'That page is' : 'Those pages are'} now a picture, so what was under the box is truly gone.`);
  },
});

// ══ Forms ══
register({
  id: 'pdf-flatten', cat: 'pdf', name: 'Lock the answers in a PDF form', help: 'Filled-in boxes become normal print that can’t be changed', glyph: 'FORM',
  words: 'flatten form flatten pdf fields acroform lock fillable',
  input: PDF_IN,
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items }) {
    const it = items[0], doc = await load(it);
    let fields = 0;
    try { const form = doc.getForm(); fields = form.getFields().length; if (fields) form.flatten(); } catch { L.fail('We couldn’t change the form in this PDF. It may use a kind of form we can’t read.'); }
    if (!fields) L.fail('This PDF has no boxes to fill in, so there is nothing to lock.');
    return done(doc, it, 'flat', 'Form locked', `${L.plural(fields, 'box', 'boxes')} turned into normal print.`);
  },
});

// ══ Page size and layout ══
register({
  id: 'pdf-crop', cat: 'pdf', name: 'Trim the edges of PDF pages', help: 'Cut off white margins', glyph: '⌗',
  words: 'crop pdf trim margins cut edges',
  input: PDF_IN,
  options: [{ id: 'keep', type: 'area', source: 'pdf', label: 'Drag the box around what to keep', boxLabel: 'Keep', default: { x: 0.05, y: 0.05, w: 0.9, h: 0.9, page: 1 }, help: 'Every page is trimmed the same way.' }],
  showOptions: true, action: 'Trim it',
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, options }) {
    const it = items[0], doc = await load(it);
    const keep = boxOf(options.keep, { x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
    for (const p of doc.getPages()) {
      const r = userRect(view(p), keep); // the box as seen, in the page's own (possibly turned) coordinates
      if (r.width < 18 || r.height < 18) L.fail('That box is too small. Make it bigger, around the part you want to keep.');
      p.setCropBox(r.x, r.y, r.width, r.height);
      p.setMediaBox(r.x, r.y, r.width, r.height);
    }
    return done(doc, it, 'trimmed', 'Edges trimmed');
  },
});

register({
  id: 'pdf-margins', cat: 'pdf', name: 'Add white margins to a PDF', help: 'More room around the edges, for notes or binding', glyph: '[ ]',
  words: 'add margins padding border white space binding',
  input: PDF_IN,
  options: [{ id: 'mm', label: 'Margin on every side', type: 'number', default: 15, min: 1, max: 100, unit: 'mm' }],
  fits: items => onePdf(items) ? 5 : 0,
  async run({ items, options }) {
    const it = items[0], doc = await load(it), m = (options.mm || 15) * MM;
    for (const p of doc.getPages()) {
      const box = p.getCropBox();
      p.setMediaBox(box.x - m, box.y - m, box.width + 2 * m, box.height + 2 * m);
      p.setCropBox(box.x - m, box.y - m, box.width + 2 * m, box.height + 2 * m);
    }
    return done(doc, it, 'margins', 'Margins added', `${options.mm || 15} mm on every side.`);
  },
});

// Draw page `src` into a box on `page`, scaled to fit and centred. `pdfPage` is an embedded page.
function fit(page, emb, x, y, w, h, turn = 0) {
  const { width: ew, height: eh } = turn % 180 ? { width: emb.height, height: emb.width } : emb;
  const k = Math.min(w / ew, h / eh), dw = ew * k, dh = eh * k;
  const ox = x + (w - dw) / 2, oy = y + (h - dh) / 2;
  return { k, ox, oy, dw, dh };
}
// Embed pages, keeping each one's /Rotate by drawing it turned.
async function drawInto(sheet, emb, rot, x, y, w, h) {
  const { degrees } = await L.pdfLib();
  const f = fit(sheet, emb, x, y, w, h, rot);
  const opts = { xScale: f.k, yScale: f.k };
  if (rot === 90) sheet.drawPage(emb, { ...opts, x: f.ox, y: f.oy + f.dh, rotate: degrees(-90) });
  else if (rot === 180) sheet.drawPage(emb, { ...opts, x: f.ox + f.dw, y: f.oy + f.dh, rotate: degrees(180) });
  else if (rot === 270) sheet.drawPage(emb, { ...opts, x: f.ox + f.dw, y: f.oy, rotate: degrees(90) });
  else sheet.drawPage(emb, { ...opts, x: f.ox, y: f.oy });
}
async function embedAll(out, src) {
  const pages = src.getPages();
  const emb = await out.embedPages(pages);
  return pages.map((p, i) => ({ emb: emb[i], rot: ((p.getRotation().angle % 360) + 360) % 360 }));
}

register({
  id: 'pdf-resize', cat: 'pdf', name: 'Change the paper size of a PDF', help: 'Fit every page on A4 or Letter', glyph: 'A4',
  words: 'resize pdf page size a4 letter scale fit paper convert',
  input: PDF_IN,
  options: [{ id: 'paper', label: 'Paper', type: 'choice', default: 'a4', choices: [{ value: 'a4', label: 'A4', help: '210 × 297 mm' }, { value: 'letter', label: 'Letter', help: '8.5 × 11 inches' }] }],
  showOptions: true, action: 'Change the size',
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, options, progress }) {
    const { PDFDocument } = await L.pdfLib();
    const it = items[0], src = await load(it), out = await PDFDocument.create();
    const [W, H] = PAPER[options.paper] || PAPER.a4;
    for (const [i, { emb, rot }] of (await embedAll(out, src)).entries()) {
      progress(i / src.getPageCount());
      const wide = (rot % 180 ? emb.height > emb.width : emb.width > emb.height);
      const [pw, ph] = wide ? [H, W] : [W, H];
      await drawInto(out.addPage([pw, ph]), emb, rot, 0, 0, pw, ph);
    }
    return done(out, it, options.paper, `Every page is now ${options.paper === 'letter' ? 'Letter' : 'A4'}`, 'Pages are scaled to fit. Sideways pages stay sideways.');
  },
});

register({
  id: 'pdf-nup', cat: 'pdf', name: 'Put several pages on one sheet', help: '2 or 4 pages on each sheet, to save paper', glyph: '2×2',
  words: 'n-up nup 2 up 4 up multiple pages per sheet handout print save paper',
  input: PDF_IN,
  options: [{ id: 'per', label: 'Pages on each sheet', type: 'choice', default: '2', choices: [{ value: '2', label: '2 pages, side by side' }, { value: '4', label: '4 pages' }] },
    { id: 'paper', label: 'Paper', type: 'choice', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }] }],
  verified: 'Proven: every page lands inside its sheet, and no two pages share a spot.',
  fits: items => onePdf(items) && many(items, 2) ? 15 : 0,
  async run({ items, options }) {
    const { PDFDocument } = await L.pdfLib();
    const api = await core(), it = items[0], src = await load(it), out = await PDFDocument.create();
    const four = options.per === '4', [cols, rows] = four ? [2, 2] : [2, 1];
    const [A, B] = PAPER[options.paper] || PAPER.a4, [W, H] = four ? [A, B] : [B, A];
    const cw = W / cols, ch = H / rows, pad = 10;
    let sheet;
    for (const [k, { emb, rot }] of (await embedAll(out, src)).entries()) {
      if (k % (cols * rows) === 0) sheet = out.addPage([W, H]);
      const c = api.nupCol(k, cols, rows), r = api.nupRow(k, cols, rows);
      await drawInto(sheet, emb, rot, c * cw + pad, H - (r + 1) * ch + pad, cw - 2 * pad, ch - 2 * pad);
    }
    return done(out, it, `${options.per}-up`, `${L.plural(out.getPageCount(), 'sheet')} instead of ${src.getPageCount()}`, `${options.per} pages on each sheet.`);
  },
});

register({
  id: 'pdf-booklet', cat: 'pdf', name: 'Make a booklet to print and fold', help: 'Print both sides, fold in half, staple in the middle', glyph: 'BOOK',
  words: 'booklet imposition saddle stitch fold print zine brochure',
  about: 'Print on both sides of the paper, flipping on the short edge. Fold the pile in half and staple at the fold. Blank pages are added at the end if needed.',
  input: PDF_IN,
  options: [{ id: 'paper', label: 'Paper you print on', type: 'choice', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }] }],
  verified: 'Proven: no page is lost or repeated.',
  fits: items => onePdf(items) && many(items, 4) ? 10 : 0,
  async run({ items, options }) {
    const { PDFDocument } = await L.pdfLib();
    const it = items[0], src = await load(it), out = await PDFDocument.create(), count = src.getPageCount();
    const order = list16((await core()).bookletOrder(count)), pages = await embedAll(out, src);
    const [A, B] = PAPER[options.paper] || PAPER.a4, W = B, H = A;
    for (let s = 0; s < order.length; s += 2) {
      const sheet = out.addPage([W, H]);
      for (const [k, idx] of [order[s], order[s + 1]].entries()) if (idx < count) await drawInto(sheet, pages[idx].emb, pages[idx].rot, k * W / 2 + 8, 8, W / 2 - 16, H - 16);
    }
    return done(out, it, 'booklet', 'Your booklet is ready', `${L.plural(order.length / 4, 'sheet')} of paper, printed on both sides.`);
  },
});

// ══ Pictures ══
register({
  id: 'pdf-photos', cat: 'pdf', name: 'Turn PDF pages into pictures', help: 'One picture per page: JPG, PNG or WebP', draw: 't-photos', time: '10 sec',
  words: 'pdf to jpg pdf to png pdf to webp convert images pictures photos export pages',
  input: PDF_IN,
  options: [
    { id: 'type', label: 'Kind of picture', type: 'choice', default: 'jpg', choices: [{ value: 'jpg', label: 'JPG', help: 'Smallest, for sending' }, { value: 'png', label: 'PNG', help: 'Sharpest, for text' }, { value: 'webp', label: 'WebP', help: 'Small and sharp, for the web' }] },
    { id: 'dpi', label: 'Sharpness', type: 'choice', default: '150', choices: [{ value: '96', label: 'Screen' }, { value: '150', label: 'Good' }, { value: '300', label: 'Print' }] },
    { id: 'pages', label: 'Which pages', type: 'text', default: 'all', help: 'Leave “all”, or type pages like “1-3”' },
  ],
  fits: items => onePdf(items) ? 35 : 0,
  title: () => 'Turn the pages into photos', helpFor: () => 'One photo per page, easy to send on WhatsApp',
  async run({ items, options, progress }) {
    const it = items[0], doc = await open(it);
    const want = !options.pages || /^\s*all\s*$/i.test(options.pages) ? Array.from({ length: doc.numPages }, (_, i) => i + 1) : await typedPages(options.pages, doc.numPages);
    const type = options.type || 'jpg', mime = L.MIME[type] || 'image/jpeg', scale = (+options.dpi || 150) / 72;
    // several pages at once (one pdf.js worker each), in page order
    const blobs = await L.renderPages(it.file, want, { scale, type: mime, quality: 0.88, onPage: k => progress(k / want.length, `${k} of ${want.length} pages done…`) });
    const files = blobs.map((blob, k) => ({ blob, name: `${L.baseName(it.file)}-page-${want[k]}.${type}` }));
    if (type === 'webp' && files[0].blob.type !== 'image/webp') L.fail('This browser can’t make WebP pictures. Choose JPG or PNG instead.');
    const r = await L.imageResult(files.slice(0, 1), `${L.plural(files.length, 'picture')} ready`, files.length > 5 ? 'They are together in one ZIP folder.' : 'One for each page.');
    return { ...r, files: files.length > 5 ? [await L.zip(files, name(it, 'pages', 'zip'))] : files };
  },
});

register({
  id: 'pdf-images', cat: 'pdf', name: 'Save the pictures from a PDF', help: 'Every photo inside, as its own file', glyph: 'IMG', time: '10 sec',
  words: 'extract images pdf pictures photos get images out',
  input: PDF_IN,
  fits: items => onePdf(items) ? 20 : 0,
  async run({ items, progress }) {
    const lib = await L.pdfjs(), it = items[0], doc = await open(it), files = [], seen = new Set();
    for (let n = 1; n <= doc.numPages; n++) {
      progress((n - 1) / doc.numPages, `Looking on page ${n} of ${doc.numPages}…`);
      const page = await doc.getPage(n), ops = await page.getOperatorList();
      let k = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== lib.OPS.paintImageXObject) continue;
        const id = ops.argsArray[i][0];
        if (seen.has(id)) continue; seen.add(id);
        const img = await new Promise(ok => { const store = id.startsWith('g_') ? page.commonObjs : page.objs; try { store.get(id, ok); } catch { ok(null); } setTimeout(() => ok(null), 5000); });
        const c = img && imageToCanvas(img, await L.core('pixels'));
        if (!c || c.width < 16 || c.height < 16) continue;
        const png = hasAlpha(c); // photos are saved as JPG (much smaller), see-through pictures as PNG
        files.push({ blob: await L.toBlob(c, png ? 'image/png' : 'image/jpeg', 0.92), name: `${L.baseName(it.file)}-page-${n}-picture-${++k}.${png ? 'png' : 'jpg'}` });
      }
    }
    if (!files.length) L.fail('We found no pictures inside this PDF. To save whole pages as pictures, use “Turn PDF pages into pictures”.');
    const r = await L.imageResult(files.slice(0, 1), `${L.plural(files.length, 'picture')} found`, files.length > 5 ? 'They are together in one ZIP folder.' : undefined);
    return { ...r, files: files.length > 5 ? [await L.zip(files, name(it, 'pictures', 'zip'))] : files };
  },
});
function hasAlpha(c) {
  const t = L.canvas(64, 64), g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
// Raw pictures without a bitmap are unpacked by the CleverLang core (cores/pixels.clvr rgbToRgba / bitsToRgba).
const u8 = a => a instanceof Uint8Array ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function imageToCanvas(img, px) {
  const src = img.bitmap || img.image;
  if (src) { const c = L.canvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }
  if (!img.data || !img.width) return null;
  const { width: w, height: h, data } = img, c = L.canvas(w, h), g = c.getContext('2d'), out = g.createImageData(w, h), o = out.data;
  if (img.kind === 3 || data.length === w * h * 4) o.set(data.subarray(0, o.length));
  else if (img.kind === 2 || data.length === w * h * 3) o.set(px.rgbToRgba(u8(data), BigInt(w * h)));
  else o.set(px.bitsToRgba(u8(data), w, h));
  g.putImageData(out, 0, 0);
  return c;
}

register({
  id: 'pdf-clean-scan', cat: 'pdf', name: 'Make a scanned PDF easier to read', help: 'Grey and white, with darker writing', glyph: 'SCAN', time: '10 sec',
  words: 'clean scan enhance contrast grayscale black and white readable faded',
  verified: 'Proven for every colour: the grey never overflows, a grey stays the same grey, and a brighter colour never turns darker. Tested: only the colour changes, never the see-through parts.',
  input: PDF_IN,
  options: [{ id: 'strength', label: 'How strong', type: 'choice', default: 'normal', choices: [{ value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong', help: 'For very faint scans' }] }],
  fits: items => onePdf(items) ? 15 : 0,
  async run({ items, options, progress }) {
    const { PDFDocument } = await L.pdfLib();
    const it = items[0], src = await open(it), out = await PDFDocument.create();
    const [lo, hi] = options.strength === 'strong' ? [90, 180] : [50, 215];
    const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = (v - lo) * 255 / (hi - lo);
    const px = await L.core('pixels'), table = new Uint8Array(lut.buffer); // grey + table in CleverLang (cores/pixels.clvr greyLut)
    for (let n = 1; n <= src.numPages; n++) {
      progress((n - 1) / src.numPages, `Cleaning page ${n} of ${src.numPages}…`);
      const vp = (await src.getPage(n)).getViewport({ scale: 1 });
      const c = await pageCanvas(src, n, 2), g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
      d.set(px.greyLut(new Uint8Array(d.buffer, d.byteOffset, d.byteLength), table));
      g.putImageData(im, 0, 0);
      const jpg = await out.embedJpg(await L.bytes(await L.toBlob(c, 'image/jpeg', 0.8)));
      out.addPage([vp.width, vp.height]).drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
    }
    return done(out, it, 'clean', 'Your scan is easier to read', 'The pages are now pictures in grey and white.');
  },
});

// ══ Words → PDF ══
// The built-in PDF letters cover Western European languages only; say so when something couldn't be drawn.
const latinNote = (r, text) => /[^\u0000-\u00ff‘’‚“”„–—€•…™ŒœŠšŽžŸƒ†‡ˆ˜‰‹›]/.test(text) ? { ...r, sub: `${r.sub}. Some letters (like Greek, Cyrillic, Chinese or emoji) can’t be shown yet and appear as “?”.` } : r;
class Writer {
  constructor(doc, paper, fonts) { this.doc = doc; this.W = paper[0]; this.H = paper[1]; this.m = 56; this.f = fonts; this.page = null; this.y = 0; }
  newPage() { this.page = this.doc.addPage([this.W, this.H]); this.y = this.H - this.m; }
  need(h) { if (!this.page || this.y - h < this.m) this.newPage(); }
  // runs: [{ t, f }] ; draws wrapped words
  para(runs, size, { indent = 0, before = 0, gap = 1.4, hang = '', color } = {}) {
    const words = [];
    for (const r of runs) for (const [i, w] of r.t.split(/( +)/).entries()) if (w && (i % 2 === 0)) words.push({ t: safe(r.f, w), f: r.f, sp: false }); else if (w) words.push({ t: ' ', f: r.f, sp: true });
    const max = this.W - 2 * this.m - indent, lh = size * gap;
    const lines = [[]]; let x = 0;
    for (const w of words) {
      let ww = w.f.widthOfTextAtSize(w.t, size);
      if (w.sp) { if (x > 0) { lines.at(-1).push(w); x += ww; } continue; }
      if (x + ww > max && x > 0) { while (lines.at(-1).at(-1)?.sp) lines.at(-1).pop(); lines.push([]); x = 0; }
      while (ww > max) { // a very long word: break it
        let k = w.t.length; while (k > 1 && w.f.widthOfTextAtSize(w.t.slice(0, k), size) > max) k--;
        lines.at(-1).push({ ...w, t: w.t.slice(0, k) }); lines.push([]); w.t = w.t.slice(k); ww = w.f.widthOfTextAtSize(w.t, size);
      }
      lines.at(-1).push(w); x += ww;
    }
    if (this.page) this.y -= before;
    lines.forEach((line, i) => {
      this.need(lh);
      if (i === 0 && hang) this.page.drawText(hang, { x: this.m + indent - this.f.reg.widthOfTextAtSize(hang, size) - 6, y: this.y - size, size, font: this.f.reg, color });
      let lx = this.m + indent;
      for (const w of line) { if (!w.sp) this.page.drawText(w.t, { x: lx, y: this.y - size, size, font: w.f, color }); lx += w.f.widthOfTextAtSize(w.t, size); }
      this.y -= lh;
    });
  }
  rule() { this.need(20); this.y -= 8; this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.W - this.m, y: this.y }, thickness: 1, opacity: 0.4 }); this.y -= 12; }
}
async function writerFor(paper) {
  const { PDFDocument, StandardFonts } = await L.pdfLib();
  const doc = await PDFDocument.create();
  const f = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), it: await doc.embedFont(StandardFonts.HelveticaOblique), mono: await doc.embedFont(StandardFonts.Courier) };
  return new Writer(doc, PAPER[paper] || PAPER.a4, f);
}
// Text typed in, or (from the home page) the text file that was brought.
const textOf = async (text, items) => String(text || '') || (items?.[0]?.file && !items[0].pasted ? await items[0].file.text() : '');
const paperOpt = { id: 'paper', label: 'Paper', type: 'choice', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }] };
const sizeOpt = { id: 'size', label: 'Letter size', type: 'choice', default: '14', choices: [{ value: '12', label: 'Normal' }, { value: '14', label: 'Large' }, { value: '18', label: 'Very large' }] };

register({
  id: 'pdf-from-text', cat: 'pdf', name: 'Turn text into a PDF', help: 'Large, clear letters, ready to print or send', glyph: 'T→PDF',
  words: 'text to pdf txt to pdf convert notes letter print',
  input: { type: 'text', label: 'Type or paste your text', placeholder: 'Dear Sam, …', accept: '.txt,text/plain' },
  options: [sizeOpt, paperOpt], action: 'Make the PDF',
  fits: items => items.length === 1 && ['text'].includes(items[0].kind) ? 30 : 0,
  async run({ text, items, options }) {
    text = await textOf(text, items);
    if (!text.trim()) L.fail('Type or paste some text first.');
    const w = await writerFor(options.paper), size = +options.size || 14;
    w.newPage();
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) line.trim() ? w.para([{ t: line, f: w.f.reg }], size) : (w.y -= size * 0.8);
    const b = await L.savePdf(w.doc);
    return L.pdfResult(b, 'text.pdf', 'Your PDF is ready').then(r => latinNote(r, text));
  },
});

register({
  id: 'pdf-from-markdown', cat: 'pdf', name: 'Turn notes (Markdown) into a PDF', help: 'Headings, lists and bold text, laid out neatly', glyph: 'MD',
  words: 'markdown to pdf md to pdf convert notes readme',
  input: { type: 'text', label: 'Paste your Markdown', placeholder: '# Shopping\n\n- Milk\n- **Bread**', accept: '.md,.markdown,.txt,text/markdown,text/plain' },
  options: [sizeOpt, paperOpt], action: 'Make the PDF',
  fits: items => items.length === 1 && items[0].kind === 'markdown' ? 70 : 0,
  async run({ text, items, options }) {
    text = await textOf(text, items);
    if (!text.trim()) L.fail('Paste some Markdown first.');
    const w = await writerFor(options.paper), s = +options.size || 12, f = w.f;
    w.newPage();
    const inline = (t, base = f.reg) => {
      const runs = [];
      t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
      const re = /(\*\*|__)(.+?)\1|(\*|_)(.+?)\3|`([^`]+)`/g; let last = 0, m;
      while ((m = re.exec(t))) { if (m.index > last) runs.push({ t: t.slice(last, m.index), f: base }); runs.push(m[2] ? { t: m[2], f: f.bold } : m[4] ? { t: m[4], f: f.it } : { t: m[5], f: f.mono }); last = re.lastIndex; }
      if (last < t.length) runs.push({ t: t.slice(last), f: base });
      return runs;
    };
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let para = [], code = null;
    const flush = () => { if (para.length) w.para(inline(para.join(' ')), s, { before: s * 0.5 }); para = []; };
    for (const raw of lines) {
      if (/^\s*(```|~~~)/.test(raw)) { flush(); if (code) { for (const c of code) w.para([{ t: c || ' ', f: f.mono }], s * 0.85, { indent: 12, gap: 1.3 }); code = null; } else code = []; continue; }
      if (code) { code.push(raw); continue; }
      const line = raw.trimEnd(); let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flush(); const k = [1.9, 1.55, 1.3, 1.15, 1.05, 1][m[1].length - 1]; w.para(inline(m[2].replace(/#+\s*$/, ''), f.bold).map(r => ({ ...r, f: r.f === f.reg ? f.bold : r.f })), s * k, { before: s * 0.9, gap: 1.25 }); continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); w.rule(); continue; }
      if ((m = line.match(/^(\s*)[-*+]\s+(?:\[( |x)\]\s+)?(.*)$/i))) { flush(); w.para(inline(m[3]), s, { indent: 22 + m[1].length * 6, before: s * 0.2, hang: m[2] ? (m[2] === ' ' ? '[ ]' : '[x]') : '•' }); continue; }
      if ((m = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/))) { flush(); w.para(inline(m[3]), s, { indent: 26 + m[1].length * 6, before: s * 0.2, hang: m[2] + '.' }); continue; }
      if ((m = line.match(/^>\s?(.*)$/))) { flush(); w.para(inline(m[1], f.it), s, { indent: 18, before: s * 0.3 }); continue; }
      para.push(line.trim());
    }
    flush(); if (code) for (const c of code) w.para([{ t: c || ' ', f: f.mono }], s * 0.85, { indent: 12, gap: 1.3 });
    const b = await L.savePdf(w.doc);
    return L.pdfResult(b, 'notes.pdf', 'Your PDF is ready').then(r => latinNote(r, text));
  },
});

// ══ Passwords: clever pdf (AES-256), else @cantoo/pdf-lib, a pdf-lib fork that can encrypt ══
const cantoo = () => L.esm(CDN.cantoo);
// Open a PDF with its password (cantoo's pdf-lib), ready to save without it or to lock again.
async function unlockDoc(it, password) {
  const { PDFDocument } = await cantoo();
  try { return await PDFDocument.load(await it.file.arrayBuffer(), { password: String(password || ''), ignoreEncryption: false }); }
  catch (e) {
    if (/password/i.test(e?.message)) L.fail(password ? 'That password isn’t right. Check capitals and try again.' : 'This PDF needs its password. Type it and try again.');
    L.fail('We couldn’t unlock this PDF. It may use a kind of lock we can’t open.');
  }
}
// Open a PDF that has no password yet, to lock it. One that only limits printing or copying opens with an empty password.
async function openForLock(it) {
  const { PDFDocument } = await cantoo(), data = await it.file.arrayBuffer();
  try { return await PDFDocument.load(data); }
  catch (e) {
    if (!/encrypt|password/i.test(e?.message)) L.fail('We couldn’t open this PDF. It may be damaged.');
  }
  try { return await PDFDocument.load(data, { password: '' }); }
  catch { L.fail('This PDF already has a password. Use “Change the password on a PDF” instead.'); }
}
// What people may do with a locked PDF. The usual lock (pdf-protect) lets them print and copy once they have the password.
const USUAL = { printing: 'highResolution', modifying: false, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: false };
async function lockWith(doc, userPassword, ownerPassword, permissions = USUAL) {
  doc.encrypt({ userPassword, ownerPassword, permissions });
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
// The same permissions as clever pdf's bits.
const permBits = (M, q) => M.permissions({ print: !!q.printing, printHigh: q.printing === 'highResolution', modify: q.modifying, copy: q.copying,
  annotate: q.annotating, fillForms: q.fillingForms, accessibility: q.contentAccessibility, assemble: q.documentAssembly });
const WRONG = password => L.fail(password ? 'That password isn’t right. Check capitals and try again.' : 'This PDF needs its password. Type it and try again.');
// Lock a PDF that has no password yet (one that only limits printing or copying opens with an empty one, and is locked again).
const lockNew = (it, user, owner, permissions = USUAL) => L.bytes(it.file).then(bytes => viaClever('pdf-lock',
  (C, M) => asPdf(C.encrypt(bytes, user, owner, permBits(M, permissions))),
  async () => lockWith(await openForLock(it), user, owner, permissions),
  () => L.fail('This PDF already has a password. Use “Change the password on a PDF” instead.')));
register({
  id: 'pdf-protect', cat: 'pdf', name: 'Put a password on a PDF', help: 'Only people with the password can open it', glyph: 'LOCK',
  words: 'protect pdf password encrypt lock secure',
  input: PDF_IN,
  options: [{ id: 'password', label: 'Password', type: 'text', default: '', required: true, help: 'Write it down somewhere safe. Without it, nobody can open the PDF, including you.' }],
  showOptions: true, action: 'Lock it',
  fits: items => onePdf(items) ? 20 : 0,
  async run({ items, options }) {
    const pw = String(options.password || '');
    if (pw.length < 4) L.fail('Type a password of at least 4 letters or numbers.');
    const it = items[0], b = await lockNew(it, pw, pw);
    return { headline: 'Your PDF is locked', sub: 'It asks for the password when someone opens it. Keep the password safe.', files: [{ blob: b, name: name(it, 'locked') }] };
  },
});
register({
  id: 'pdf-unlock', cat: 'pdf', name: 'Unlock a PDF', help: 'Take the password off a PDF you can open', glyph: 'OPEN',
  words: 'unlock pdf remove password decrypt unprotect',
  about: 'You need to know the password. This removes it, so the PDF opens without asking.',
  input: PDF_IN,
  options: [{ id: 'password', label: 'The PDF’s password', type: 'text', default: '', help: 'Leave empty if it opens without one but won’t let you change or print it.' }],
  showOptions: true, action: 'Unlock it',
  fits: items => items.length === 1 && items[0].kind === 'pdf' && items[0].locked ? 95 : 0,
  title: () => 'Take the password off', helpFor: () => 'You need to know the password',
  async run({ items, options }) {
    const it = items[0], bytes = await L.bytes(it.file), none = () => L.fail('This PDF has no password, so there is nothing to unlock.');
    const b = await viaClever('pdf-unlock', (C, M) => {
      if (!C.info(bytes, options.password).encrypted && !it.locked) none();
      return asPdf(C.rewrite(bytes, M.OBJSTM, options.password));
    }, async () => {
      const doc = await unlockDoc(it, options.password);
      if (!doc.isEncrypted && !it.locked) none();
      return new Blob([await doc.save()], { type: 'application/pdf' });
    }, () => WRONG(options.password));
    return L.pdfResult(b, name(it, 'unlocked'), 'Your PDF is unlocked', 'It opens without a password now.');
  },
});

register({
  id: 'pdf-change-password', cat: 'pdf', name: 'Change the password on a PDF', help: 'Type the old password, then the new one', glyph: '***',
  words: 'change pdf password new password reset password replace password re-encrypt',
  about: 'You need to know the old password. The PDF then opens with the new one only.',
  input: PDF_IN,
  options: [
    { id: 'old', label: 'The password it has now', type: 'password', default: '', autocomplete: 'current-password', required: true },
    { id: 'password', label: 'The new password', type: 'password', default: '', required: true, help: 'Write it down somewhere safe. Without it, nobody can open the PDF, including you.' },
  ],
  showOptions: true, action: 'Change the password',
  verified: 'Checked: we open the new PDF again with the new password before you save it.',
  fits: items => items.length === 1 && items[0].kind === 'pdf' && items[0].locked ? 40 : 0,
  title: () => 'Change its password', helpFor: () => 'You need to know the old one',
  async run({ items, options }) {
    const pw = String(options.password || '');
    if (pw.length < 4) L.fail('Type a new password of at least 4 letters or numbers.');
    if (pw === String(options.old || '')) L.fail('The new password is the same as the old one. Type a different one.');
    const it = items[0], bytes = await L.bytes(it.file), none = () => L.fail('This PDF has no password yet. Use “Put a password on a PDF” instead.');
    const b = await viaClever('pdf-change-password', (C, M) => {
      if (!C.info(bytes, options.old).encrypted && !it.locked) none();
      return asPdf(C.encrypt(bytes, pw, pw, permBits(M, USUAL), 0, options.old));
    }, async () => {
      const doc = await unlockDoc(it, options.old);
      if (!doc.isEncrypted && !it.locked) none();
      return lockWith(doc, pw, pw);
    }, () => WRONG(options.old));
    // Read it back: it must open with the new password, and not without one.
    const pdfjs = await L.pdfjs(), data = await L.bytes(b);
    const back = await pdfjs.getDocument({ data: data.slice(), password: pw }).promise.catch(() => null);
    if (!back) L.fail('Something went wrong while locking the PDF with the new password. Your PDF was not changed. Please try again.');
    const pages = back.numPages; back.destroy();
    return { headline: 'Password changed', sub: `It opens with the new password only. ${L.plural(pages, 'page')}. Keep the password safe.`, files: [{ blob: b, name: name(it, 'new-password') }] };
  },
});

// ══ Limits without a password to open ══
register({
  id: 'pdf-permissions', cat: 'pdf', name: 'Stop people copying or printing a PDF', help: 'It still opens for everyone, without a password', glyph: 'NO⎙',
  words: 'restrict pdf permissions no copy no print prevent copying disable printing read only protect content owner password secure',
  about: 'Most PDF readers respect these limits, but not every program does. For real secrecy, use “Put a password on a PDF”.',
  input: PDF_IN,
  options: [
    { id: 'print', label: 'Let people print it', type: 'check', default: false },
    { id: 'copy', label: 'Let people copy the words', type: 'check', default: false },
    { id: 'edit', label: 'Let people change it or add notes', type: 'check', default: false },
    { id: 'owner', label: 'Your password to lift these limits later', type: 'password', default: '', help: 'Leave it empty and we make one up for you. Nobody needs it to open the PDF.' },
  ],
  showOptions: true, action: 'Add the limits',
  verified: 'Checked: we open the new PDF again to make sure it opens without a password and the limits are on.',
  fits: items => onePdf(items) ? 12 : 0,
  async run({ items, options }) {
    const it = items[0];
    let owner = String(options.owner || ''), made = false;
    if (!owner) { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; owner = Array.from({ length: 16 }, () => A[L.randomInt(A.length)]).join(''); made = true; }
    else if (owner.length < 4) L.fail('Type a password of at least 4 letters or numbers, or leave it empty.');
    const print = !!options.print, copy = !!options.copy, edit = !!options.edit;
    if (print && copy && edit) L.fail('You chose to allow everything, so there is nothing to limit. Untick what people should not do.');
    const b = await lockNew(it, '', owner, { printing: print ? 'highResolution' : false, modifying: edit, copying: copy, annotating: edit, fillingForms: true, contentAccessibility: true, documentAssembly: edit });
    // Read it back with pdf.js: no password to open, and the limits are written in.
    const pdfjs = await L.pdfjs(), back = await pdfjs.getDocument({ data: await L.bytes(b) }).promise.catch(() => null);
    if (!back) L.fail('Something went wrong while adding the limits. Your PDF was not changed. Please try again.');
    const perms = await back.getPermissions(), P = pdfjs.PermissionFlag; back.destroy();
    const on = f => !perms || perms.includes(f);
    if (on(P.PRINT) !== print || on(P.COPY) !== copy || on(P.MODIFY_CONTENTS) !== edit) L.fail('The limits didn’t come out right. Your PDF was not changed. Please try again.');
    const no = [!print && 'print it', !copy && 'copy the words', !edit && 'change it'].filter(Boolean);
    const rows = [['Printing', print ? 'Allowed' : 'Not allowed'], ['Copying the words', copy ? 'Allowed' : 'Not allowed'], ['Changing it', edit ? 'Allowed' : 'Not allowed'], ['Opens without a password', 'Yes']];
    return { headline: 'Limits added', sub: `People can open it, but can’t ${no.join(' or ')}.${made ? ' Below is the password that lifts the limits. Copy it and keep it safe.' : ''}`,
      ...(made ? { value: owner } : {}), rows, files: [{ blob: b, name: name(it, 'limited') }] };
  },
});

// ══ Hidden details: change them ══
// The current title, author… are put in the boxes when the settings show: run() can't wait for them, so they are read as soon as
// the PDF is chosen (fits) and filled in once ready, unless the person has typed there already.
// (When app.js gets a `prefill(items)` hook, this tool's prefill is ready for it.)
const META_EDIT = [['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords']];
const metaRead = new WeakMap(); // file → Promise<{ title, author, subject, keywords }>
let metaFile = null;
function currentMeta(file) {
  if (!metaRead.has(file)) metaRead.set(file, (async () => {
    const doc = await L.openPdf(file);
    try { const { info } = await doc.getMetadata(); return Object.fromEntries(META_EDIT.map(([k, label]) => [k, String(info?.[label] ?? '').trim()])); }
    finally { doc.destroy(); }
  })().catch(() => ({})));
  return metaRead.get(file);
}
function fillMetaForm(file) {
  currentMeta(file).then(m => {
    if (metaFile !== file) return;
    const form = [...document.querySelectorAll('form[data-setup]')].find(f => META_EDIT.every(([k]) => f.querySelector(`[data-opt="${k}"] input`)));
    if (!form) return;
    for (const [k] of META_EDIT) { const i = form.querySelector(`[data-opt="${k}"] input`); if (!i.value && m[k]) i.value = m[k]; }
  });
}
register({
  id: 'pdf-edit-meta', cat: 'pdf', name: 'Change the title and author of a PDF', help: 'The details saved inside it, that readers and searches show', glyph: 'INFO',
  words: 'edit pdf metadata properties change title author subject keywords document info',
  input: PDF_IN,
  options: META_EDIT.map(([id, label]) => ({ id, label, type: 'text', get default() { if (metaFile) fillMetaForm(metaFile); return ''; },
    help: id === 'keywords' ? 'Separate them with commas. Leave it empty to keep what it has now.' : 'Leave it empty to keep what it has now.' })),
  async prefill(items) { return currentMeta(items[0].file); },
  showOptions: true, action: 'Save the new details',
  verified: 'Checked: we read the details back from the new PDF before you save it.',
  fits: items => { if (onePdf(items)) { metaFile = items[0].file; return 12; } return 0; },
  async run({ items, options }) {
    const it = items[0], want = Object.fromEntries(META_EDIT.map(([k]) => [k, String(options[k] ?? '').trim()]));
    if (!META_EDIT.some(([k]) => want[k])) L.fail('Type a new title, author, subject or keywords first.');
    const doc = await load(it, { updateMetadata: false }), was = await currentMeta(it.file);
    if (want.title) doc.setTitle(want.title, { showInWindowTitleBar: true });
    if (want.author) doc.setAuthor(want.author);
    if (want.subject) doc.setSubject(want.subject);
    if (want.keywords) doc.setKeywords(want.keywords.split(/\s*[,;]\s*/).filter(Boolean));
    doc.setModificationDate(new Date());
    const b = await L.savePdf(doc), now = await currentMeta(b);
    const changed = META_EDIT.filter(([k]) => want[k] && want[k] !== was[k]);
    if (!changed.length) L.fail('Those are the details it has already. Type something new in one of the boxes.');
    if (changed.some(([k]) => k !== 'keywords' && now[k] !== want[k])) L.fail('The new details didn’t save properly. Please try again.');
    const rows = META_EDIT.map(([k, label]) => [label, want[k] && was[k] && was[k] !== now[k] ? `${now[k]} (was: ${was[k]})` : now[k] || 'none']);
    return { ...(await L.pdfResult(b, name(it, 'details'), 'New details saved', `${changed.map(([, l]) => l.toLowerCase()).join(', ').replace(/^./, c => c.toUpperCase())} changed.`)), rows };
  },
});

// ══ Files attached inside a PDF ══
const ATT_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', csv: 'text/csv',
  xml: 'application/xml', json: 'application/json', html: 'text/html', zip: 'application/zip', doc: 'application/msword', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', mp3: 'audio/mpeg', mp4: 'video/mp4' };
register({
  id: 'pdf-attachments', cat: 'pdf', name: 'Save the files attached to a PDF', help: 'Files tucked inside it, like a spreadsheet or a photo', glyph: 'ATT', time: '2 sec',
  words: 'pdf attachment extractor embedded files attachments get attached files portfolio paperclip extract',
  input: PDF_IN,
  fits: items => onePdf(items) ? 10 : 0,
  async run({ items, progress }) {
    const it = items[0], found = [];
    const add = (a, where) => a?.content?.length && found.push({ name: String(a.filename || a.rawFilename || 'attached file').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'attached file', bytes: a.content, about: String(a.description || '').trim(), where });
    await viaClever('pdf-attachments', async C => {
      // The document's attached files, then files pinned to a spot on a page (the paperclip notes)
      const bytes = await L.bytes(it.file), list = C.attachments(bytes), got = [];
      for (const [i, a] of list.entries()) got.push([{ filename: a.file || a.name, content: C.attachment(bytes, i), description: a.desc || '' }, a.page ? `page ${a.page}` : '']);
      for (const [a, where] of got) add(a, where);
    }, async () => {
      const doc = await open(it);
      for (const a of Object.values((await doc.getAttachments().catch(() => null)) || {})) add(a, '');
      // Files pinned to a spot on a page (the paperclip notes), page by page
      for (let n = 1; n <= doc.numPages; n++) {
        if (doc.numPages > 20) progress((n - 1) / doc.numPages, `Looking on page ${n} of ${doc.numPages}…`);
        for (const a of await (await doc.getPage(n)).getAnnotations().catch(() => [])) if (a.file) add({ ...a.file, description: a.file.description || a.contentsObj?.str }, `page ${n}`);
      }
      doc.destroy();
    }, () => L.fail(LOCKED));
    if (!found.length) L.fail('This PDF has no files attached to it.');
    const used = new Map();
    const files = found.map(f => {
      let nm = f.name; const k = used.get(nm.toLowerCase()) || 0; used.set(nm.toLowerCase(), k + 1);
      if (k) nm = nm.replace(/(\.[^.]+)?$/, `-${k + 1}$1`);
      return { blob: new Blob([f.bytes], { type: ATT_MIME[(nm.match(/\.([^.]+)$/)?.[1] || '').toLowerCase()] || 'application/octet-stream' }), name: nm };
    });
    const table = { head: ['File', 'Size', 'About it'], rows: found.map((f, i) => [files[i].name, L.size(f.bytes.length), [f.about, f.where && `pinned on ${f.where}`].filter(Boolean).join(' · ') || '—']) };
    return { headline: found.length === 1 ? '1 attached file' : `${found.length} attached files`, sub: found.length === 1 ? 'Save it below.' : 'Save them all, or one at a time.', table, files, view: false,
      label: { save: found.length === 1 ? 'Save the file' : 'Save all the files' } };
  },
});

// ══ What makes a PDF big (the byte walk runs in CleverLang: cores/pdf.clvr sizeScan) ══
const hasPacked = rec => { const at = u32s(rec); for (let i = 0; i < rec.length / 28; i++) if (at(i * 7 + 3) === 6) return true; return false; };
async function packedFontRefs(it) {
  const { PDFName, PDFDict, PDFRef } = await L.pdfLib(), doc = await load(it, { updateMetadata: false, ignoreEncryption: true }), out = [];
  const T = PDFName.of('Type'), FD = PDFName.of('FontDescriptor'), F = PDFName.of('Font');
  const keys = [PDFName.of('FontFile'), PDFName.of('FontFile2'), PDFName.of('FontFile3'), PDFName.of('ToUnicode')];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || (obj.get(T) !== FD && obj.get(T) !== F)) continue;
    for (const k of keys) { const v = obj.get(k); if (v instanceof PDFRef) out.push(v.objectNumber); }
  }
  return out;
}
const u32s = r => { const v = new DataView(r.buffer, r.byteOffset, r.byteLength); return i => v.getUint32(i * 4, true); };
register({
  id: 'pdf-size-why', cat: 'pdf', name: 'See what makes a PDF big', help: 'How much is pictures, fonts and words', glyph: 'MB?', time: 'Instant',
  words: 'pdf size analyzer why is my pdf so large big file size breakdown what takes space heavy pdf inspect',
  input: PDF_IN,
  verified: 'Proven: every part of the file is put in exactly one group. Tested on thousands of made-up PDFs: no byte is counted twice, and the groups never add up to more than the file.',
  fits: items => items.length === 1 && items[0].kind === 'pdf' ? (items[0].size > 5e6 ? 45 : 15) : 0,
  title: () => 'See what makes it big',
  async run({ items, progress }) {
    const it = items[0];
    progress(0.1, 'Reading the file…');
    const data = await L.bytes(it.file);
    const api = it.size > 4e6 ? L.coreWorker('pdf') : await core(); // a big file is walked in a worker, so the page never stalls
    progress(0.4, 'Looking at what is inside…');
    let rec = await api.sizeScan(data);
    const n = rec.length / 28;
    if (!n) L.fail('We couldn’t find the parts of this PDF. It may be damaged. Try opening it on your computer and saving it again.');
    // Font descriptions packed inside object streams can't be read from the raw bytes: ask pdf-lib which streams they point to.
    if (hasPacked(rec)) {
      progress(0.6, 'Opening the packed parts…');
      const refs = await packedFontRefs(it).catch(() => null);
      if (refs?.length) rec = await api.sizeRelabel(rec, new Uint8Array(Uint32Array.from(refs).buffer));
    }
    const T = await api.sizeTotalsOf(rec), tv = new DataView(T.buffer, T.byteOffset, T.byteLength), [pics, fonts, words] = [0, 8, 16].map(o => Number(tv.getBigUint64(o, true)));
    const rest = it.size - pics - fonts - words; // objects, the index at the end, and the gaps between
    const at = u32s(rec), images = [];
    let packed = 0;
    for (let i = 0; i < n; i++) {
      const kind = at(i * 7 + 3);
      if (kind === 1) images.push({ bytes: at(i * 7 + 1), w: at(i * 7 + 4), h: at(i * 7 + 5) });
      else if (kind === 6) packed += at(i * 7 + 1);
    }
    images.sort((a, b) => b.bytes - a.bytes);
    const pct = v => `${Math.round(100 * v / it.size)}%`;
    const groups = [['Pictures and scans', pics, images.length ? L.plural(images.length, 'picture') : 'none'], ['Fonts (the letter shapes)', fonts, ''],
      ['Words and drawings on the pages', words, ''], ['Other (the PDF’s own bookkeeping, forms, attached files)', rest, packed ? `${L.size(packed)} of it packed together` : '']];
    const top = [...groups].sort((a, b) => b[1] - a[1])[0];
    const headline = top[1] / it.size >= 0.5 ? `${top[0].replace(/ \(.*/, '')} make up ${pct(top[1])}` : `${L.size(it.size)}, spread over many parts`;
    const tips = { 'Pictures and scans': 'To make it smaller, use “Make a PDF smaller”: it re-saves the pictures.', 'Fonts (the letter shapes)': 'Fonts are big when the full letter sets are saved inside. Printing it to a new PDF often keeps only the letters used.' };
    const rows = groups.map(([label, v, note]) => [label, `${L.size(v)} · ${pct(v)}${note ? ` · ${note}` : ''}`]);
    const table = images.length ? { head: ['Biggest pictures', 'Size in the file', 'Share of the file'], rows: images.slice(0, 10).map(p => [p.w && p.h ? `${p.w.toLocaleString()} × ${p.h.toLocaleString()} pixels` : 'A picture', L.size(p.bytes), pct(p.bytes)]) } : undefined;
    return { headline, sub: `The file is ${L.size(it.size)}. ${tips[top[0]] || ''}`.trim(), rows, table, view: false };
  },
});

// ══ Part of a page as a picture ══
register({
  id: 'pdf-snip', cat: 'pdf', name: 'Save part of a PDF page as a picture', help: 'Draw a box around a chart, a photo or a paragraph', glyph: 'SNIP', time: '2 sec',
  words: 'pdf screenshot capture region crop to image snipping snip area to png cut out chart picture clip',
  input: PDF_IN,
  options: [
    { id: 'area', type: 'area', source: 'pdf', label: 'Draw a box around the part you want', boxLabel: 'Picture', default: { x: 0.1, y: 0.1, w: 0.8, h: 0.35, page: 1 }, help: 'Use the page buttons to pick the page. Drag a corner to change the size.' },
    { id: 'dpi', label: 'Sharpness', type: 'choice', default: '300', choices: [{ value: '150', label: 'Good', help: 'For the screen and email' }, { value: '300', label: 'Sharp', help: 'For printing' }, { value: '600', label: 'Very sharp', help: 'For small print you will enlarge' }] },
  ],
  showOptions: true, action: 'Make the picture',
  fits: items => onePdf(items) ? 15 : 0,
  async run({ items, options, progress }) {
    const it = items[0], doc = await open(it), area = boxOf(options.area, null) || L.fail('Draw a box around the part you want.');
    const n = boxPage(area, doc.numPages), page = await doc.getPage(n), one = page.getViewport({ scale: 1 });
    let scale = (+options.dpi || 300) / 72;
    const MAX = 40e6; // pixels: the largest picture browsers make reliably
    const px = s => area.w * one.width * s * area.h * one.height * s;
    if (px(scale) > MAX) scale = Math.sqrt(MAX / px(1));
    progress(0.3, 'Drawing that part of the page…');
    const vp = page.getViewport({ scale }), x = area.x * vp.width, y = area.y * vp.height;
    const c = L.canvas(area.w * vp.width, area.h * vp.height), g = c.getContext('2d');
    if (c.width < 4 || c.height < 4) L.fail('That box is too small. Make it bigger, around the part you want.');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -x, -y], intent: 'print' }).promise;
    doc.destroy();
    progress(0.8, 'Saving the picture…');
    const blob = await L.toBlob(c, 'image/png'), dpi = Math.round(scale * 72);
    return L.imageResult([{ blob, name: name(it, `page-${n}-part`, 'png') }], 'Your picture is ready', `From page ${n}: ${c.width.toLocaleString()} × ${c.height.toLocaleString()} pixels, at ${dpi} dots per inch.`);
  },
});

// ══ Slideshow ══
// The result holds a <ch-pdf-slides> element: a first-page picture and a Start button. The show is the app's big-picture box
// (design/results.css rv-box), made full screen; pages are drawn to fit the screen, and the next one is drawn ahead.
const SLIDES = new Map(); // key → File
const ico = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
customElements.get('ch-pdf-slides') || customElements.define('ch-pdf-slides', class extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;
    this.innerHTML = `<div class="ui-stack ui-stack--center"><div class="ui-row"><button type="button" class="btn btn--primary btn--lg press" data-start>${ico('i-go')}Start the slideshow</button></div>
      <p class="ui-label">Next page: the right arrow key, the space bar, or a click on the page. Back: the left arrow key. To stop: Esc.</p></div>`;
    this.querySelector('[data-start]').addEventListener('click', () => this.show(0));
  }
  async show(start) {
    const file = SLIDES.get(this.dataset.key); if (!file) return;
    this.doc ??= await L.openPdf(file);
    const doc = this.doc, count = doc.numPages, cache = new Map();
    // Full screen is a plain box made full screen (browsers don't allow it on a <dialog>); where full screen can't be had
    // (iPhone), the same box opens as a dialog over the page.
    const full = !!(document.fullscreenEnabled && HTMLElement.prototype.requestFullscreen);
    let d = document.createElement(full ? 'div' : 'dialog');
    d.className = 'rv-box is-loading'; d.setAttribute('aria-label', 'Slideshow');
    if (full) { d.setAttribute('open', ''); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); }
    d.innerHTML = `<div class="rv-box__bar"><p class="rv-box__title" aria-live="polite"></p>
      <button type="button" class="btn btn--secondary btn--sm press" data-close>${ico('i-x')}Stop</button></div>
      <div class="rv-box__pic"><span class="spinner" aria-hidden="true"></span><img alt=""></div>
      <div class="rv-box__nav"><button type="button" class="btn btn--secondary btn--lg press" data-prev>${ico('i-left')}Back</button>
      <button type="button" class="btn btn--primary btn--lg press" data-next>Next${ico('i-go')}</button></div>`;
    const img = d.querySelector('img'), title = d.querySelector('.rv-box__title'), prev = d.querySelector('[data-prev]'), next = d.querySelector('[data-next]');
    // A page drawn to fit the screen (in device pixels), as a picture URL. Kept for the pages around the one shown.
    const draw = k => {
      if (!cache.has(k)) cache.set(k, (async () => {
        const page = await doc.getPage(k + 1), one = page.getViewport({ scale: 1 }), dpr = Math.min(2, devicePixelRatio || 1);
        const W = (screen.width || innerWidth) * dpr, H = (screen.height || innerHeight) * dpr;
        const c = await pageCanvas(doc, k + 1, Math.min(4, W / one.width, H / one.height));
        return L.url(await L.toBlob(c, 'image/png'));
      })());
      return cache.get(k);
    };
    let i = start, seq = 0, ended = false;
    const go = async k => {
      i = Math.max(0, Math.min(count - 1, k)); const s = ++seq;
      prev.disabled = i === 0; next.disabled = i === count - 1;
      if (document.activeElement?.disabled) (next.disabled ? prev : next).focus(); // the focused button just turned off: keep focus inside the show
      title.textContent = `Page ${i + 1} of ${count}`;
      d.classList.add('is-loading');
      try {
        const src = await draw(i).catch(() => ''); if (s !== seq || ended) return;
        img.alt = `Page ${i + 1}`; img.src = src;
        await img.decode().catch(() => {});
      } finally { if (s === seq) d.classList.remove('is-loading'); }
      for (const [p, u] of cache) if (Math.abs(p - i) > 2) { cache.delete(p); u.then(x => x && URL.revokeObjectURL(x)); } // keep only the pages nearby
      if (i + 1 < count) draw(i + 1); // the next page, ready before it is asked for
    };
    const end = () => {
      if (ended) return; ended = true;
      document.removeEventListener('fullscreenchange', onFull);
      document.removeEventListener('keydown', keys);
      for (const u of cache.values()) u.then(x => x && URL.revokeObjectURL(x));
      d.remove(); this.querySelector('[data-start]')?.focus();
    };
    const close = () => { if (document.fullscreenElement === d) document.exitFullscreen().catch(end); else if (d.open && d.close) d.close(); else end(); };
    const onFull = () => { if (document.fullscreenElement !== d) end(); }; // Esc leaves full screen: that ends the show
    d.querySelector('[data-close]').addEventListener('click', close);
    prev.addEventListener('click', () => go(i - 1));
    next.addEventListener('click', () => go(i + 1));
    img.addEventListener('click', () => go(i + 1));
    // A swipe on a phone or tablet
    let x0 = null;
    img.addEventListener('pointerdown', e => { x0 = e.clientX; });
    img.addEventListener('pointerup', e => { if (x0 != null && Math.abs(e.clientX - x0) > 60) go(i + (e.clientX < x0 ? 1 : -1)); x0 = null; });
    const keys = e => {
      const k = e.key;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'n'].includes(k)) { e.preventDefault(); go(i + 1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(k)) { e.preventDefault(); go(i - 1); }
      else if (k === 'Home') { e.preventDefault(); go(0); }
      else if (k === 'End') { e.preventDefault(); go(count - 1); }
    };
    const asDialog = () => {
      const dlg = document.createElement('dialog');
      dlg.className = d.className; dlg.setAttribute('aria-label', 'Slideshow'); dlg.append(...d.childNodes);
      d.remove(); d = dlg;
      d.addEventListener('close', end);
      document.body.append(d); d.showModal();
    };
    if (full) {
      document.body.append(d);
      // Some browsers (and embedded views) never answer a full-screen request: after a moment, show it as a dialog instead.
      const box = d, ok = await Promise.race([box.requestFullscreen().then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 900))]);
      if (ok && document.fullscreenElement === box) document.addEventListener('fullscreenchange', onFull);
      else { asDialog(); document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement === box) document.exitFullscreen().catch(() => {}); }, { once: true }); }
    } else asDialog();
    document.addEventListener('keydown', keys); // on the whole page: a key still works after the focused button turns off at the first or last page
    next.focus();
    go(start);
  }
  disconnectedCallback() { this.doc?.destroy(); this.doc = null; }
});
register({
  id: 'pdf-slideshow', cat: 'pdf', name: 'Show a PDF as a slideshow', help: 'Full screen, one page at a time, with big Next and Back buttons', glyph: 'SHOW',
  words: 'pdf presentation mode full screen present slides slideshow presenter projector show pages',
  input: PDF_IN,
  fits: items => onePdf(items) && many(items, 2) ? 15 : 0,
  title: () => 'Show it as a slideshow',
  async run({ items }) {
    const it = items[0], doc = await open(it), count = doc.numPages, preview = await L.renderPage(doc, 1, 420);
    doc.destroy();
    const key = `s${Date.now().toString(36)}${L.randomInt(1e9).toString(36)}`;
    SLIDES.set(key, it.file);
    return { headline: 'Your slideshow is ready', sub: `${L.plural(count, 'page')}. It fills the whole screen.`, preview, html: `<ch-pdf-slides data-key="${key}"></ch-pdf-slides>`, view: false };
  },
});
