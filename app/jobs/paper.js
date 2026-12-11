// Things to print: calendars, children's maths sheets, a picture printed big across several sheets, and squared or dotted paper.
// Every tool makes a real PDF (pdf-lib) to save or print. The number work runs in the CleverLang core cores/paper.clvr
// (app/cores/paper.mjs): weekdays, month layouts and ISO weeks, seeded maths questions (always right), poster tiles and grid
// lines in whole micrometres, with proven and tested laws.
import { register } from '../registry.js';
import * as L from '../lib.js';

const core = () => L.core('paper');
const MM = 72 / 25.4;                    // points in a millimetre
const UM = 72 / 25400;                   // points in a micrometre
const PAPER = { a4: { name: 'A4', size: [595.28, 841.89], mm: [210, 297] }, letter: { name: 'US Letter', size: [612, 792], mm: [215.9, 279.4] } };
const US = () => /^en-(US|CA)|es-(MX|US)/.test(globalThis.navigator?.language || '');
const PAPER_OPT = () => ({ id: 'paper', label: 'Paper size', type: 'choice', default: US() ? 'letter' : 'a4',
  choices: [{ value: 'a4', label: 'A4', help: 'Most of the world' }, { value: 'letter', label: 'US Letter', help: 'USA and Canada' }] });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const list = parts => parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
const own = u8 => u8.slice();             // a copy out of the core's memory
const u32s = u8 => { const b = own(u8); return new DataView(b.buffer, b.byteOffset, b.byteLength); };
const pdfBlob = async doc => new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });

async function newDoc(title) {
  const P = await L.pdfLib();
  const doc = await P.PDFDocument.create();
  doc.setTitle(title); doc.setCreator('CleverTools'); doc.setProducer('CleverTools');
  const font = await doc.embedFont(P.StandardFonts.Helvetica), bold = await doc.embedFont(P.StandardFonts.HelveticaBold);
  const grey = v => P.rgb(v, v, v);
  // Text helpers: left, centred and right aligned at a baseline
  const T = {
    left: (pg, s, x, y, size, f = font, color = grey(0)) => pg.drawText(s, { x, y, size, font: f, color }),
    mid: (pg, s, cx, y, size, f = font, color = grey(0)) => pg.drawText(s, { x: cx - f.widthOfTextAtSize(s, size) / 2, y, size, font: f, color }),
    right: (pg, s, rx, y, size, f = font, color = grey(0)) => pg.drawText(s, { x: rx - f.widthOfTextAtSize(s, size), y, size, font: f, color }),
  };
  return { P, doc, font, bold, grey, T };
}
// Words broken into lines no wider than w
function wrap(text, f, size, w) {
  const out = []; let line = '';
  for (const word of text.split(/\s+/)) {
    const t = line ? `${line} ${word}` : word;
    if (f.widthOfTextAtSize(t, size) <= w || !line) line = t; else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}

// ══ 1. Calendar ═══════════════════════════════════════════════
const NOW = new Date();
const PROVEN_DATES = 'Proven with CleverLang: every date turns into a day count and back to the same date, month lengths and leap years (every 4 years, not every 100, but every 400) are right, and the weekday moves on by one each day. Tested: every day of the month appears once, under its own weekday.';

// A month as rows: [{ week, days: [7 day numbers or 0] }], only the rows that have days in them.
async function monthRows(api, y, m, sunday) {
  const c = own(api.monthCells(y, m, sunday));
  if (c.length !== 48) throw new Error('We couldn’t lay out that month. Check the year.');
  const rows = [];
  for (let r = 0; r < 6; r++) { const days = [...c.subarray(r * 8 + 1, r * 8 + 8)]; if (days.some(Boolean)) rows.push({ week: c[r * 8], days }); }
  return rows;
}
const dayNames = sunday => sunday ? [DAYS[6], ...DAYS.slice(0, 6)] : DAYS;
const isWeekend = (col, sunday) => sunday ? col === 0 || col === 6 : col >= 5;

// One month filling a whole page (landscape)
function drawMonthPage(K, page, y, m, rows, o) {
  const { T, font, bold, grey } = K, { width: W, height: H } = page.getSize();
  const M = 30, wk = o.weeks ? 40 : 0;
  T.left(page, MONTHS[m - 1], M, H - M - 30, 34, bold);
  T.right(page, String(y), W - M, H - M - 30, 34, font, grey(0.35));
  const headTop = H - M - 50, headH = 26, cellW = (W - 2 * M - wk) / 7;
  const names = dayNames(o.sunday), short = cellW < bold.widthOfTextAtSize('Wednesday', 14) + 10;
  page.drawRectangle({ x: M, y: headTop - headH, width: W - 2 * M, height: headH, color: grey(0.9) });
  names.forEach((n, i) => T.mid(page, short ? n.slice(0, 3) : n, M + wk + (i + 0.5) * cellW, headTop - headH + 8, 14, bold, isWeekend(i, o.sunday) ? grey(0.3) : grey(0)));
  if (wk) T.mid(page, 'Week', M + wk / 2, headTop - headH + 9, 10, font, grey(0.35));
  const gridTop = headTop - headH - 2, rowH = (gridTop - M) / rows.length;
  rows.forEach((row, r) => {
    const top = gridTop - r * rowH, y0 = top - rowH;
    if (wk && row.week) T.mid(page, String(row.week), M + wk / 2, y0 + rowH / 2 - 5, 13, font, grey(0.4));
    row.days.forEach((d, c) => {
      const x = M + wk + c * cellW;
      if (o.space) {
        page.drawRectangle({ x, y: y0, width: cellW, height: rowH, color: d ? (isWeekend(c, o.sunday) ? grey(0.97) : grey(1)) : grey(0.93), borderColor: grey(0.45), borderWidth: 0.8 });
        if (d) T.left(page, String(d), x + 7, top - 24, 20, bold);
      } else if (d) T.mid(page, String(d), x + cellW / 2, y0 + rowH / 2 - 11, 32, isWeekend(c, o.sunday) ? font : bold, isWeekend(c, o.sunday) ? grey(0.3) : grey(0));
    });
    if (!o.space && r) page.drawLine({ start: { x: M, y: top }, end: { x: W - M, y: top }, thickness: 0.6, color: grey(0.8) });
  });
}

// A small month for the whole year on one page
function drawMiniMonth(K, page, m, rows, o, box) {
  const { T, font, bold, grey } = K;
  const wk = o.weeks ? 16 : 0, colW = (box.w - wk) / 7, x0 = box.x + wk;
  T.mid(page, MONTHS[m - 1], box.x + box.w / 2, box.top - 15, 14, bold);
  dayNames(o.sunday).forEach((n, i) => T.mid(page, n[0], x0 + (i + 0.5) * colW, box.top - 32, 9, bold, grey(isWeekend(i, o.sunday) ? 0.45 : 0.25)));
  const rowH = (box.h - 40) / 6;
  rows.forEach((row, r) => {
    const base = box.top - 40 - (r + 1) * rowH + rowH * 0.3;
    if (wk && row.week) T.mid(page, String(row.week), box.x + wk / 2, base + 1, 8, font, grey(0.45));
    row.days.forEach((d, c) => { if (d) T.mid(page, String(d), x0 + (c + 0.5) * colW, base, 11, font, grey(isWeekend(c, o.sunday) ? 0.4 : 0)); });
  });
}

register({
  id: 'print-calendar', cat: 'print', name: 'Print a calendar', help: 'A month or a whole year, with room to write', glyph: '31', time: 'Instant', isNew: true,
  words: 'calendar printable calendar monthly calendar yearly calendar wall calendar planner 2027 calendar pdf week numbers year planner',
  verified: PROVEN_DATES,
  input: { type: 'none' }, action: 'Make the calendar',
  options: [
    { id: 'what', label: 'What to print', type: 'choice', default: 'month', choices: [
      { value: 'month', label: 'One month', help: 'On one page, with big boxes' },
      { value: 'year', label: 'A whole year', help: 'One month on each page: 12 pages' },
      { value: 'wall', label: 'A whole year on one page', help: 'All 12 months together' }] },
    { id: 'month', label: 'Month', type: 'select', default: String(NOW.getMonth() + 1), choices: MONTHS.map((n, i) => ({ value: String(i + 1), label: n })), help: 'For one month' },
    { id: 'year', label: 'Year', type: 'number', default: NOW.getFullYear(), min: 1583, max: 9998, step: 1 },
    PAPER_OPT(),
    { id: 'start', label: 'Weeks start on', type: 'choice', default: US() ? 'sun' : 'mon', choices: [{ value: 'mon', label: 'Monday' }, { value: 'sun', label: 'Sunday' }] },
    { id: 'space', label: 'Leave room to write in each day', type: 'check', default: true },
    { id: 'weeks', label: 'Show week numbers', type: 'check', default: false },
  ],
  async run({ options: o }) {
    const y = Math.round(Number(o.year));
    if (!Number.isFinite(y) || y < 1583 || y > 9998) throw new Error('Type a year from 1583 to 9998.');
    const m = Math.min(12, Math.max(1, Number(o.month) || NOW.getMonth() + 1));
    const opts = { sunday: o.start === 'sun', space: o.space !== false, weeks: !!o.weeks };
    const api = await core(), paper = PAPER[o.paper] || PAPER.a4, [pw, ph] = paper.size;
    const what = o.what || 'month';
    const title = what === 'month' ? `${MONTHS[m - 1]} ${y}` : String(y);
    const K = await newDoc(`Calendar ${title}`);
    if (what === 'wall') {
      const page = K.doc.addPage([pw, ph]), M = 32;
      K.T.mid(page, String(y), pw / 2, ph - M - 38, 44, K.bold);
      const top = ph - M - 62, bw = (pw - 2 * M) / 3, bh = (top - M) / 4;
      for (let i = 0; i < 12; i++) {
        const box = { x: M + (i % 3) * bw + 8, top: top - Math.floor(i / 3) * bh, w: bw - 16, h: bh - 8 };
        drawMiniMonth(K, page, i + 1, await monthRows(api, y, i + 1, opts.sunday), opts, box);
      }
    } else {
      for (const mm of what === 'year' ? MONTHS.map((_, i) => i + 1) : [m]) {
        drawMonthPage(K, K.doc.addPage([ph, pw]), y, mm, await monthRows(api, y, mm, opts.sunday), opts);
      }
    }
    const blob = await pdfBlob(K.doc), pages = K.doc.getPageCount();
    return {
      headline: what === 'month' ? `${MONTHS[m - 1]} ${y} is ready to print` : what === 'year' ? `${y}: 12 pages, one for each month` : `${y} on one page`,
      sub: `${paper.name} paper, ${what === 'wall' ? 'upright' : 'sideways'}. Weeks start on ${opts.sunday ? 'Sunday' : 'Monday'}.${pages > 1 ? ' Print on both sides to save paper.' : ''}`,
      files: [{ blob, name: `calendar-${what === 'month' ? `${y}-${String(m).padStart(2, '0')}` : y}.pdf` }],
      view: 'pdf', label: { save: 'Save the calendar' },
    };
  },
});

// ══ 2. Maths practice sheets ══════════════════════════════════
const OPS = [
  { id: 'add', bit: 1, sign: '+', word: 'adding' },
  { id: 'sub', bit: 2, sign: '–', word: 'taking away' },
  { id: 'mul', bit: 4, sign: '×', word: 'times' },
  { id: 'div', bit: 8, sign: '÷', word: 'dividing' },
];
function drawSheet(K, pw, ph, qs, { title, code, answers, perPage }) {
  const { T, font, bold, grey } = K, M = 50;
  const pages = Math.ceil(qs.length / perPage);
  // Same layout on every page, so the answer sheet lines up with the questions
  const fsFor = rowH => Math.min(24, Math.max(12, rowH * 0.42));
  for (let p = 0; p < pages; p++) {
    const page = K.doc.addPage([pw, ph]), part = qs.slice(p * perPage, (p + 1) * perPage);
    T.left(page, answers ? 'Answers' : 'Maths practice', M, ph - M - 22, 26, bold);
    let ts = 14; while (ts > 9 && font.widthOfTextAtSize(title, ts) > pw - 2 * M) ts -= 0.5;
    T.left(page, title, M, ph - M - 44, ts, font, grey(0.35));
    if (!answers) {
      T.left(page, 'Name', M, ph - M - 80, 14, font, grey(0.3));
      page.drawLine({ start: { x: M + 42, y: ph - M - 82 }, end: { x: pw / 2 + 40, y: ph - M - 82 }, thickness: 0.8, color: grey(0.5) });
      T.left(page, 'Date', pw / 2 + 60, ph - M - 80, 14, font, grey(0.3));
      page.drawLine({ start: { x: pw / 2 + 96, y: ph - M - 82 }, end: { x: pw - M, y: ph - M - 82 }, thickness: 0.8, color: grey(0.5) });
    }
    const top = ph - M - 104, bottom = M + 24, rowsPer = Math.ceil(perPage / 2);
    const rowH = Math.min(62, (top - bottom) / rowsPer), colW = (pw - 2 * M) / 2;
    const wn = font.widthOfTextAtSize(`${qs.length}.`, 12) + 10;
    // the widest numbers on the whole sheet set the columns; big numbers make the type smaller so a sum always fits its column
    const widest = (key, size) => Math.max(...qs.map(q => bold.widthOfTextAtSize(String(q[key]), size)));
    const need = size => wn + widest('a', size) + widest('b', size) + bold.widthOfTextAtSize('×', size) + bold.widthOfTextAtSize('=', size) + 28 + Math.max(46, widest('ans', size) + 12) + 12;
    let fs = fsFor(rowH); while (fs > 9 && need(fs) > colW) fs -= 0.5;
    const wa = widest('a', fs), wb = widest('b', fs), ws = bold.widthOfTextAtSize('×', fs) + 14, weq = bold.widthOfTextAtSize('=', fs) + 14;
    const lineW = Math.max(46, Math.min(colW - wn - wa - ws - wb - weq - 12, widest('ans', fs) + 30));
    part.forEach((q, i) => {
      const n = p * perPage + i + 1, c = Math.floor(i / rowsPer), r = i % rowsPer;
      const x = M + c * colW, base = top - r * rowH - rowH * 0.62;
      T.right(page, `${n}.`, x + wn - 8, base + 2, 12, font, grey(0.5));
      let cx = x + wn;
      T.right(page, String(q.a), cx + wa, base, fs, bold); cx += wa;
      T.mid(page, OPS[q.op].sign, cx + ws / 2, base, fs, bold); cx += ws;
      T.right(page, String(q.b), cx + wb, base, fs, bold); cx += wb;
      T.mid(page, '=', cx + weq / 2, base, fs, bold); cx += weq;
      if (answers) T.left(page, String(q.ans), cx + 6, base, fs, bold, K.P.rgb(0.1, 0.35, 0.15));
      else page.drawLine({ start: { x: cx, y: base - 4 }, end: { x: cx + lineW, y: base - 4 }, thickness: 1, color: grey(0.45) });
    });
    T.left(page, `Sheet ${code}${answers ? '' : ` · The answers are at the end, on the last ${pages > 1 ? 'pages' : 'page'}`}`, M, M - 6, 10, font, grey(0.5));
    if (pages > 1) T.right(page, `Page ${p + 1} of ${pages}`, pw - M, M - 6, 10, font, grey(0.5));
  }
}
register({
  id: 'print-maths', cat: 'print', name: 'Print maths practice for children', help: 'Sums to fill in, with an answer sheet', glyph: '+×', time: 'Instant', isNew: true,
  words: 'maths worksheet math worksheet arithmetic practice sums adding subtraction multiplication division times tables homework printable kids',
  verified: 'Tested with CleverLang on thousands of sheets: every number is picked from the range you chose, a division sum always comes out exactly with nothing left over, every answer on the answer sheet is right, and a take-away never goes below zero unless you allow it.',
  input: { type: 'none' }, action: 'Make the sheet',
  options: [
    { id: 'add', label: 'Adding (+)', type: 'check', default: true },
    { id: 'sub', label: 'Taking away (–)', type: 'check', default: true },
    { id: 'mul', label: 'Times (×)', type: 'check', default: false },
    { id: 'div', label: 'Dividing (÷)', type: 'check', default: false },
    { id: 'lo', label: 'Smallest number', type: 'number', default: 1, min: 0, max: 10000, step: 1 },
    { id: 'hi', label: 'Biggest number', type: 'number', default: 10, min: 0, max: 10000, step: 1, help: 'For dividing, this is the biggest number to divide by and the biggest answer' },
    { id: 'n', label: 'How many sums', type: 'number', default: 20, min: 1, max: 200, step: 1 },
    { id: 'neg', label: 'Allow answers below zero', type: 'check', default: false },
    PAPER_OPT(),
  ],
  async run({ options: o }) {
    const chosen = OPS.filter(k => o[k.id]);
    if (!chosen.length) throw new Error('Tick at least one kind of sum: adding, taking away, times or dividing.');
    let lo = Math.round(Number(o.lo)), hi = Math.round(Number(o.hi));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error('Type the smallest and biggest numbers to use.');
    if (lo > hi) [lo, hi] = [hi, lo];
    if (lo < 0 || hi > 10000) throw new Error('Use numbers from 0 to 10,000.');
    const n = Math.round(Number(o.n) || 20);
    if (n < 1 || n > 200) throw new Error('Choose from 1 to 200 sums.');
    const seed = crypto.getRandomValues(new BigUint64Array(1))[0];
    const api = await core(), dv = u32s(api.mathsQuestions(seed, chosen.reduce((s, k) => s | k.bit, 0), lo, hi, n, !!o.neg));
    const qs = [];
    for (let i = 0; i < dv.byteLength / 16; i++) {
      const a = dv.getUint32(i * 16, true), b = dv.getUint32(i * 16 + 4, true), op = dv.getUint32(i * 16 + 8, true);
      qs.push({ a, b, op, ans: op === 1 ? dv.getInt32(i * 16 + 12, true) : dv.getUint32(i * 16 + 12, true) });
    }
    if (qs.length !== n) throw new Error('We couldn’t make the sums. Please try again.');
    const code = (seed % 1679616n).toString(36).toUpperCase().padStart(4, '0'); // 4 letters and numbers to match a sheet to its answers
    const what = list(chosen.map(k => k.word));
    const title = `${what[0].toUpperCase()}${what.slice(1)}, ${lo} to ${hi}`;
    const paper = PAPER[o.paper] || PAPER.a4, [pw, ph] = paper.size;
    const K = await newDoc(`Maths practice: ${title}`);
    const perPage = n <= 20 ? Math.max(2, n + (n % 2)) : 24;
    drawSheet(K, pw, ph, qs, { title, code, answers: false, perPage });
    drawSheet(K, pw, ph, qs, { title, code, answers: true, perPage });
    const blob = await pdfBlob(K.doc), pages = K.doc.getPageCount();
    return {
      headline: `${L.plural(n, 'sum')} ready to print`,
      sub: `${title}. The answers are on the last ${pages > 2 ? `${pages / 2} pages` : 'page'}, so you can keep them back. Each sheet is new.`,
      files: [{ blob, name: `maths-practice-${code.toLowerCase()}.pdf` }],
      view: 'pdf', again: true, label: { save: 'Save the sheet', again: 'Make another sheet' },
    };
  },
});

// ══ 3. A picture printed big across several sheets ════════════
const POSTER_MARGIN = { side: 10, top: 10, bottom: 18 }; // mm: the bottom holds the sheet number and the little map
register({
  id: 'print-poster', cat: 'print', name: 'Print a picture big across several sheets', help: 'Make a poster with your own printer', glyph: 'BIG', time: '5 sec', isNew: true,
  words: 'poster printer tiled poster rasterbator split image into pages print large image multiple pages banner big print block poster',
  verified: 'Tested with CleverLang on many random sizes: the number of sheets is exactly enough to reach the edge of the picture, and one fewer would not be; the sheets cover the whole picture with nothing missed, and neighbouring sheets overlap by exactly the amount you chose.',
  input: { type: 'files', kinds: [...L.IMAGE_KINDS], multiple: false, accept: 'image/*,.heic,.heif', label: 'Choose a photo or picture' },
  showOptions: true, action: 'Make the poster',
  options: [
    { id: 'width', label: 'How wide the poster should be', type: 'number', default: US() ? 24 : 60, min: 1, max: US() ? 200 : 500, step: 'any', unit: US() ? 'inches' : 'cm', help: 'The height follows the shape of the picture' },
    PAPER_OPT(),
    { id: 'overlap', label: 'Overlap for gluing', type: 'choice', default: '10', choices: [
      { value: '0', label: 'None', help: 'Sheets just touch' }, { value: '10', label: '1 cm', help: 'Easiest to glue' }, { value: '20', label: '2 cm', help: 'More room for glue' }] },
  ],
  fits(items) { return items.length === 1 && L.IMAGE_KINDS.has(items[0].kind) ? 25 : 0; },
  title() { return 'Print it big across several sheets'; },
  async run({ items, options: o, progress }) {
    const item = items?.[0];
    if (!item) throw new Error('Choose a photo or picture first.');
    const inches = US(), width = Number(o.width);
    if (!(width > 0)) throw new Error(`Type how wide the poster should be, in ${inches ? 'inches' : 'centimetres'}.`);
    const pwUm = Math.round(width * (inches ? 25400 : 10000));
    if (pwUm > 5e6) throw new Error('That is wider than 5 metres. Choose a smaller size.');
    progress(0.1, 'Opening the picture…');
    const bmp = await L.decode(item);
    const iw = bmp.width, ih = bmp.height;
    if (!iw || !ih) throw new Error('We couldn’t open this picture. It may be damaged.');
    const phUm = Math.round(pwUm * ih / iw);
    if (phUm > 5e6) throw new Error('The poster would be more than 5 metres tall. Choose a smaller width.');
    if (pwUm < 10000 || phUm < 10000) throw new Error('That is smaller than one sheet. Choose a bigger width.');
    const paper = PAPER[o.paper] || PAPER.a4, ov = Number(o.overlap ?? 10) * 1000;
    const api = await core();
    // Upright or sideways sheets, whichever needs fewer
    const tryWay = (pmm, side) => {
      const aw = Math.round((pmm[0] - 2 * POSTER_MARGIN.side) * 1000), ah = Math.round((pmm[1] - POSTER_MARGIN.top - POSTER_MARGIN.bottom) * 1000);
      const t = own(api.posterTiles(pwUm, phUm, aw, ah, ov));
      if (t.length < 8) return null;
      const dv = new DataView(t.buffer), cols = dv.getUint32(0, true), rows = dv.getUint32(4, true), tiles = [];
      for (let k = 0; k < cols * rows; k++) tiles.push({ x: dv.getUint32(8 + 16 * k, true), y: dv.getUint32(12 + 16 * k, true), w: dv.getUint32(16 + 16 * k, true), h: dv.getUint32(20 + 16 * k, true) });
      return { cols, rows, tiles, aw, ah, side, size: side ? [paper.size[1], paper.size[0]] : paper.size };
    };
    const up = tryWay(paper.mm, false), flat = tryWay([paper.mm[1], paper.mm[0]], true);
    const lay = !up ? flat : !flat ? up : flat.tiles.length < up.tiles.length ? flat : up;
    if (!lay) throw new Error('That would need more than 400 sheets. Choose a smaller width.');
    const { cols, rows, tiles, aw, ah, size: [PW, PH] } = lay;

    // The picture once, at up to 200 dots an inch (and at most about 40 million pixels), shared by every sheet
    progress(0.3, 'Preparing the picture…');
    const want = Math.min(1, (pwUm / 25400) * 200 / iw, Math.sqrt(40e6 / (iw * ih)));
    const jpg = await L.toBlob(L.draw(bmp, { scale: want, fill: '#fff' }), 'image/jpeg', 0.9);
    bmp.close?.();
    const K = await newDoc(`Poster in ${tiles.length} sheets`), { P, T, font, bold, grey } = K;
    const img = await K.doc.embedJpg(await jpg.arrayBuffer());
    const dpi = iw / (pwUm / 25400);
    const cm = v => inches ? `${(v / 25400).toFixed(v < 254000 ? 1 : 0).replace(/\.0$/, '')} in` : `${(v / 10000).toFixed(v < 100000 ? 1 : 0).replace(/\.0$/, '')} cm`;
    const sizeWords = `${cm(pwUm)} wide and ${cm(phUm)} tall`;
    const ml = POSTER_MARGIN.side * MM, mt = POSTER_MARGIN.top * MM, mb = POSTER_MARGIN.bottom * MM;

    // Page 1: how the sheets fit together
    {
      const side = iw > ih;
      const [W, H] = side ? [paper.size[1], paper.size[0]] : paper.size;
      const page = K.doc.addPage([W, H]), M = 36;
      T.left(page, `Your poster: ${tiles.length} sheets, ${cols} across and ${rows} down`, M, H - M - 20, 20, bold);
      T.left(page, `It will be ${sizeWords}. This page shows where each sheet goes.`, M, H - M - 42, 12, font, grey(0.3));
      const steps = [
        `1. Print sheets 1 to ${tiles.length} (the pages after this one) at “Actual size”, not “Fit to page”.`,
        '2. On every sheet, cut off the white edge on the left and at the top, along the little marks.',
        '3. Lay each sheet over the one to its left and the one above it, so the picture lines up at the dotted lines. Glue it down.',
        '4. Last of all, trim the white edge from the outside of the poster.',
      ].flatMap(s => wrap(s.replace(/[“”]/g, '"'), font, 11, W - 2 * M));
      steps.forEach((s, i) => T.left(page, s, M, M + (steps.length - 1 - i) * 15, 11, font, grey(0.15)));
      const boxTop = H - M - 60, boxBot = M + steps.length * 15 + 14, bw = W - 2 * M, bh = boxTop - boxBot;
      const k = Math.min(bw / pwUm, bh / phUm), iwPt = pwUm * k, ihPt = phUm * k, x0 = M + (bw - iwPt) / 2, y0 = boxBot + (bh - ihPt) / 2;
      page.drawImage(img, { x: x0, y: y0, width: iwPt, height: ihPt });
      const seam = grey(1);
      for (let c = 1; c < cols; c++) { const x = x0 + tiles[c].x * k; page.drawLine({ start: { x, y: y0 }, end: { x, y: y0 + ihPt }, thickness: 2, color: seam }); page.drawLine({ start: { x, y: y0 }, end: { x, y: y0 + ihPt }, thickness: 0.8, color: grey(0), dashArray: [4, 3] }); }
      for (let r = 1; r < rows; r++) { const y = y0 + ihPt - tiles[r * cols].y * k; page.drawLine({ start: { x: x0, y }, end: { x: x0 + iwPt, y }, thickness: 2, color: seam }); page.drawLine({ start: { x: x0, y }, end: { x: x0 + iwPt, y }, thickness: 0.8, color: grey(0), dashArray: [4, 3] }); }
      page.drawRectangle({ x: x0, y: y0, width: iwPt, height: ihPt, borderColor: grey(0), borderWidth: 1 });
      const fs = Math.max(8, Math.min(22, iwPt / cols / 3, ihPt / rows / 3));
      tiles.forEach((t, i) => {
        const cx = x0 + (t.x + (i % cols < cols - 1 ? tiles[i + 1].x - t.x : t.w) / 2) * k;
        const nextY = i + cols < tiles.length ? tiles[i + cols].y : t.y + t.h;
        const cy = y0 + ihPt - (t.y + (nextY - t.y) / 2) * k;
        const s = String(i + 1), w = bold.widthOfTextAtSize(s, fs);
        page.drawRectangle({ x: cx - w / 2 - fs * 0.35, y: cy - fs * 0.55, width: w + fs * 0.7, height: fs * 1.25, color: grey(1), opacity: 0.85 });
        T.mid(page, s, cx, cy - fs * 0.32, fs, bold);
      });
    }

    // One page for each sheet
    const markLen = 6 * MM, gap = 1.5 * MM;
    const { pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = P;
    tiles.forEach((t, i) => {
      progress(0.4 + 0.55 * i / tiles.length, `Laying out sheet ${i + 1} of ${tiles.length}…`);
      const c = i % cols, r = Math.floor(i / cols);
      const page = K.doc.addPage([PW, PH]);
      const rx = ml, rw = t.w * UM, rh = t.h * UM, top = PH - mt, ry = top - rh;
      // the part of the picture for this sheet
      page.pushOperators(pushGraphicsState(), rectangle(rx, ry, rw, rh), clip(), endPath());
      page.drawImage(img, { x: rx - t.x * UM, y: top + t.y * UM - phUm * UM, width: pwUm * UM, height: phUm * UM });
      page.pushOperators(popGraphicsState());
      // cut marks at the corners, in the white edge
      const mark = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: grey(0.35) });
      for (const [x, sx] of [[rx, -1], [rx + rw, 1]]) for (const [y, sy] of [[ry, -1], [top, 1]]) {
        mark(x + sx * gap, y, x + sx * (gap + markLen), y); mark(x, y + sy * gap, x, y + sy * (gap + markLen));
      }
      // where the next sheet will overlap (glue here)
      const dash = (x1, y1, x2, y2) => { page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 1.6, color: grey(1), opacity: 0.8 }); page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.6, color: grey(0.25), dashArray: [3, 3] }); };
      if (ov && c < cols - 1) { const x = rx + (t.w - ov) * UM; dash(x, ry, x, top); }
      if (ov && r < rows - 1) { const y = top - (t.h - ov) * UM; dash(rx, y, rx + rw, y); }
      // the sheet number, where it goes, and a little map
      const ord = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
      T.left(page, `Sheet ${i + 1} of ${tiles.length}`, ml, mb - 22, 12, bold);
      T.left(page, `Row ${r + 1}, ${ord(c + 1)} across. ${ov ? 'Cut the left and top edges; glue over the dotted lines.' : 'Cut along the marks; the sheets just touch.'}`, ml, mb - 36, 9, font, grey(0.35));
      const cell = Math.max(3, Math.min(9, 34 / rows, 110 / cols)), mx = PW - ml - cols * cell, my = mb - 10 - rows * cell;
      for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) page.drawRectangle({ x: mx + cc * cell, y: my + (rows - 1 - rr) * cell, width: cell, height: cell, color: rr === r && cc === c ? grey(0.2) : grey(1), borderColor: grey(0.4), borderWidth: 0.4 });
    });
    progress(0.97, 'Saving the PDF…');
    const blob = await pdfBlob(K.doc);
    const blurry = dpi < 90;
    return {
      headline: `A poster ${sizeWords}, on ${tiles.length} sheets`,
      sub: `${cols} across and ${rows} down on ${paper.name} paper${lay.side ? ' turned sideways' : ''}. The first page shows how they fit together.${blurry ? ' The picture is quite small for this size, so it may look soft up close.' : ''} Print at “Actual size”.`,
      files: [{ blob, name: `${L.baseName(item.file)}-poster.pdf` }],
      view: 'pdf', label: { save: 'Save the poster' },
    };
  },
});

// ══ 4. Squared, graph and dotted paper ════════════════════════
const GRID_SIZES = [
  { value: '5000', label: '5 mm squares', help: 'School squared paper' },
  { value: '10000', label: '1 cm squares' },
  { value: '2000', label: '2 mm squares' },
  { value: '1000', label: '1 mm squares', help: 'Fine graph paper' },
  { value: '6350', label: '¼ inch squares', help: 'US graph paper', t: '1/4 inch' },
  { value: '5080', label: '⅕ inch squares', t: '1/5 inch' },
  { value: '3175', label: '⅛ inch squares', t: '1/8 inch' },
  { value: '12700', label: '½ inch squares', t: '1/2 inch' },
  { value: 'own', label: 'Another size (type it below)' },
];
register({
  id: 'print-grid', cat: 'print', name: 'Print squared or dotted paper', help: 'Graph paper, squared paper or dot grid', glyph: '#', time: 'Instant', isNew: true,
  words: 'graph paper squared paper grid paper dot grid dotted paper bullet journal printable graph paper millimetre paper cross stitch knitting chart',
  verified: 'Tested with CleverLang on many random sizes: the grid sits in the middle of the page with the same space on both sides, every line is on the paper, and the lines are exactly the same distance apart, and the darker lines come where you asked.',
  input: { type: 'none' }, action: 'Make the paper',
  options: [
    { id: 'style', label: 'Style', type: 'choice', default: 'lines', choices: [{ value: 'lines', label: 'Squares', help: 'Lines across and down' }, { value: 'dots', label: 'Dots', help: 'A dot where lines would cross' }] },
    { id: 'size', label: 'Size of the squares', type: 'select', default: US() ? '6350' : '5000', choices: GRID_SIZES },
    { id: 'own', label: 'Your own size, in millimetres', type: 'number', default: 7, min: 1, max: 50, step: 'any', help: 'Only used for “Another size”. 1 inch is 25.4 mm.' },
    { id: 'bold', label: 'A darker line every', type: 'select', default: '0', choices: [
      { value: '0', label: 'None: all lines the same' }, { value: '2', label: '2 squares' }, { value: '4', label: '4 squares' }, { value: '5', label: '5 squares' }, { value: '10', label: '10 squares', help: 'With 1 mm squares: centimetres' }] },
    { id: 'shade', label: 'Colour', type: 'choice', default: 'grey', choices: [{ value: 'grey', label: 'Light grey' }, { value: 'blue', label: 'Light blue' }, { value: 'black', label: 'Black' }] },
    PAPER_OPT(),
  ],
  async run({ options: o }) {
    const step = o.size === 'own' ? Math.round(Number(o.own) * 1000) : Number(o.size) || 5000;
    if (!(step >= 1000 && step <= 50000)) throw new Error('Choose squares from 1 mm to 50 mm (2 inches) across.');
    const every = Number(o.bold) || 0, dots = o.style === 'dots';
    const paper = PAPER[o.paper] || PAPER.a4, [W, H] = paper.size, margin = 10;
    const api = await core();
    const lines = (avail) => { const dv = u32s(api.gridLines(avail, step, every, true)), out = []; for (let i = 0; i < dv.byteLength / 8; i++) out.push({ at: dv.getUint32(i * 8, true), major: dv.getUint32(i * 8 + 4, true) === 1 }); return out; };
    const availX = Math.round((paper.mm[0] - 2 * margin) * 1000), availY = Math.round((paper.mm[1] - 2 * margin) * 1000);
    const xs = lines(availX), ys = lines(availY);
    if (xs.length < 2 || ys.length < 2) throw new Error('Those squares are too big for the page. Choose a smaller size.');
    const K = await newDoc('Grid paper'), { P, T, font, grey } = K;
    const page = K.doc.addPage([W, H]);
    const colour = { grey: [P.rgb(0.68, 0.68, 0.68), P.rgb(0.42, 0.42, 0.42)], blue: [P.rgb(0.62, 0.75, 0.9), P.rgb(0.3, 0.48, 0.72)], black: [P.rgb(0.3, 0.3, 0.3), P.rgb(0, 0, 0)] }[o.shade] || [grey(0.68), grey(0.42)];
    const X = u => margin * MM + u * UM, Y = u => H - margin * MM - u * UM;   // top-left origin, in points
    const x0 = X(xs[0].at), x1 = X(xs.at(-1).at), y0 = Y(ys[0].at), y1 = Y(ys.at(-1).at);
    const { pushGraphicsState, popGraphicsState, setLineWidth, setLineCap, LineCapStyle, setStrokingColor, moveTo, lineTo, stroke } = P;
    // One path for each kind of line (small PDF, even with 1 mm squares)
    const draw = (major, width) => {
      const ops = [pushGraphicsState(), setStrokingColor(colour[major ? 1 : 0]), setLineWidth(width)];
      if (dots) {
        ops.push(setLineCap(LineCapStyle.Round));
        // a bigger dot where two darker lines would cross; a tiny stroke with round ends draws a dot
        for (const gx of xs) for (const gy of ys) if ((gx.major && gy.major) === major) ops.push(moveTo(X(gx.at), Y(gy.at)), lineTo(X(gx.at) + 0.01, Y(gy.at)));
      } else {
        for (const g of xs) if (g.major === major) ops.push(moveTo(X(g.at), y0), lineTo(X(g.at), y1));
        for (const g of ys) if (g.major === major) ops.push(moveTo(x0, Y(g.at)), lineTo(x1, Y(g.at)));
      }
      ops.push(stroke(), popGraphicsState());
      page.pushOperators(...ops);
    };
    const fine = step < 2500;
    draw(false, dots ? (fine ? 0.9 : 1.6) : fine ? 0.3 : 0.5);
    if (every) draw(true, dots ? (fine ? 1.8 : 2.8) : fine ? 0.8 : 1.1);
    const sizeWord = o.size === 'own' ? `${(step / 1000).toLocaleString('en-GB', { maximumFractionDigits: 2 })} mm` : (g => g && (g.t || g.label.replace(/ squares$/, '')))(GRID_SIZES.find(s => s.value === o.size)) || `${step / 1000} mm`;
    const cols = xs.length - 1, rows = ys.length - 1;
    T.mid(page, `${sizeWord} ${dots ? 'dots' : 'squares'} · ${cols} × ${rows}`, W / 2, margin * MM / 2 - 3, 7, font, grey(0.6));
    const blob = await pdfBlob(K.doc);
    return {
      headline: `${dots ? 'Dotted' : 'Squared'} paper, ${sizeWord} ${dots ? 'apart' : 'squares'}`,
      sub: `${cols} across and ${rows} down on ${paper.name}. Print at “Actual size” (not “Fit to page”) so the squares are exactly the right size.`,
      files: [{ blob, name: `${dots ? 'dotted' : 'squared'}-paper-${sizeWord.replace(/[^\w]+/g, '')}.pdf` }],
      view: 'pdf', label: { save: 'Save the paper' },
    };
  },
});
