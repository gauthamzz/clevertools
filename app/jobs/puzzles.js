// Puzzles to print and solve: Sudoku sheets (PDF, answers at the back) and a Sudoku helper (find mistakes, a hint, the answer).
// The Sudoku maths runs in the CleverLang core cores/puzzles.clvr (app/cores/puzzles.mjs/.wasm) in a worker:
// sudokuMake (seeded maker), sudokuSolve (counts answers: 0, 1 or "2 or more"), sudokuClashes (repeated numbers).
import { register } from '../registry.js';
import * as lib from '../lib.js';

const sdk = () => lib.coreWorker('puzzles');
const letterSize = () => /^en-(US|CA)|es-(MX|US)/.test((typeof navigator !== 'undefined' && navigator.language) || '');
const LEVELS = { 0: 'easy', 1: 'medium', 2: 'hard' };
const SDK_VERIFIED = 'Proven: every square’s row, column and box are worked out correctly, and each random choice stays in range. '
  + 'Tested on thousands of grids: every answer keeps your numbers and follows the rules, and a full grid has exactly one answer.';

// ══ Print Sudoku puzzles ═════════════════════════════════════
const seed = () => crypto.getRandomValues(new BigUint64Array(1))[0];
// One puzzle at a level, solved again before it is used: exactly one answer, and the same one the maker gave.
async function makeOne(level) {
  for (let tries = 0; tries < 6; tries++) {
    const m = await sdk().sudokuMake(seed(), level);
    const puzzle = m.slice(0, 81), answer = m.slice(81, 162);
    const r = await sdk().sudokuSolve(puzzle);
    if (r[0] === 1 && r.slice(1).every((d, i) => d === answer[i]) && answer.every(d => d >= 1 && d <= 9)) return { puzzle, answer };
  }
  throw new Error('We couldn’t make a puzzle this time. Please try again.');
}

// Draws one grid with its top-left corner at (x, top) in PDF points (y grows upwards in PDF).
function drawGrid(page, { x, top, size, puzzle, answer, font, bold, big = false, rgb }) {
  const c = size / 9, ink = rgb(0.08, 0.08, 0.08);
  const thin = Math.max(0.4, Math.min(1, c * (big ? 0.03 : 0.02))), thick = Math.max(1.4, Math.min(3.2, c * (big ? 0.085 : 0.065)));
  for (let i = 0; i <= 9; i++) {
    if (i % 3) {
      page.drawLine({ start: { x: x + i * c, y: top }, end: { x: x + i * c, y: top - size }, thickness: thin, color: rgb(0.45, 0.45, 0.45) });
      page.drawLine({ start: { x, y: top - i * c }, end: { x: x + size, y: top - i * c }, thickness: thin, color: rgb(0.45, 0.45, 0.45) });
    }
  }
  for (let i = 0; i <= 9; i += 3) {
    page.drawLine({ start: { x: x + i * c, y: top + thick / 2 }, end: { x: x + i * c, y: top - size - thick / 2 }, thickness: thick, color: ink });
    page.drawLine({ start: { x: x - thick / 2, y: top - i * c }, end: { x: x + size + thick / 2, y: top - i * c }, thickness: thick, color: ink });
  }
  for (let i = 0; i < 81; i++) {
    const given = puzzle[i], d = given || answer?.[i];
    if (!d) continue;
    const f = given ? bold : font, s = c * (big ? 0.66 : 0.56), w = f.widthOfTextAtSize(String(d), s);
    page.drawText(String(d), { x: x + (i % 9) * c + (c - w) / 2, y: top - Math.floor(i / 9) * c - c / 2 - s * 0.36, size: s, font: f, color: given ? ink : rgb(0.42, 0.42, 0.42) });
  }
}

register({
  id: 'puzzle-sudoku-print', cat: 'print', name: 'Print Sudoku puzzles', help: 'Easy, medium or hard, with the answers at the back', glyph: '9×9', isNew: true,
  words: 'sudoku printable sudoku puzzles print sudoku pdf large print sudoku easy medium hard number puzzle brain games puzzle book generator',
  verified: SDK_VERIFIED + ' Every puzzle here is solved again before it is printed, and has exactly one answer.',
  input: { type: 'none' }, time: '5 sec', action: 'Make the puzzles',
  options: [
    { id: 'level', label: 'How hard', type: 'choice', default: '0', choices: [
      { value: '0', label: 'Easy', help: 'About 38 numbers given. Good to start with' },
      { value: '1', label: 'Medium', help: 'About 30 numbers given' },
      { value: '2', label: 'Hard', help: 'Fewer numbers, and you’ll need to think ahead' }] },
    { id: 'per', label: 'Puzzles on each page', type: 'choice', default: '2', choices: [
      { value: '1', label: 'One big puzzle' }, { value: '2', label: 'Two' }, { value: '4', label: 'Four' }, { value: '6', label: 'Six' }] },
    { id: 'pages', label: 'How many pages of puzzles', type: 'number', default: 1, min: 1, max: 10, step: 1 },
    { id: 'big', label: 'Large print: bigger, bolder numbers and lines', type: 'check', default: true },
    { id: 'paper', label: 'Paper', type: 'select', default: letterSize() ? 'letter' : 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }] },
  ],
  async run({ options: o, progress }) {
    const level = Number(o.level) || 0, per = [1, 2, 4, 6].includes(Number(o.per)) ? Number(o.per) : 2;
    const pages = Math.round(Number(o.pages) || 1);
    if (pages < 1 || pages > 10) throw new Error('Choose between 1 and 10 pages.');
    const total = per * pages;
    let made = 0;
    progress(0, 'Making the puzzles…');
    const list = await lib.parallel(Array.from({ length: total }), async () => { const p = await makeOne(level); progress(++made / total * 0.85, `Made ${made} of ${total}…`); return p; });
    progress(0.9, 'Laying out the pages…');
    const { PDFDocument, StandardFonts, rgb } = await lib.pdfLib();
    const doc = await PDFDocument.create();
    doc.setTitle(`Sudoku puzzles (${LEVELS[level]})`);
    const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const [W, H] = o.paper === 'letter' ? [612, 792] : [595.28, 841.89], M = 40;
    const ink = rgb(0.08, 0.08, 0.08), grey = rgb(0.35, 0.35, 0.35);
    const big = !!o.big, levelName = LEVELS[level][0].toUpperCase() + LEVELS[level].slice(1);
    const cols = per >= 4 ? 2 : 1, rows = per / cols;
    const headH = 58, labelH = big ? 22 : 18, gapX = 28, gapY = 16;
    const cellW = (W - 2 * M - (cols - 1) * gapX) / cols, cellH = (H - 2 * M - headH - (rows - 1) * gapY) / rows;
    const size = Math.floor(Math.min(cellW, cellH - labelH));
    for (let pg = 0; pg < pages; pg++) {
      const page = doc.addPage([W, H]);
      page.drawText(`Sudoku · ${levelName}`, { x: M, y: H - M - 22, size: 22, font: bold, color: ink });
      page.drawText('Fill each row, each column and each 3 × 3 box with the numbers 1 to 9.', { x: M, y: H - M - 42, size: big ? 12 : 11, font, color: grey });
      for (let k = 0; k < per; k++) {
        const n = pg * per + k, cx = k % cols, cy = Math.floor(k / cols);
        const x0 = M + cx * (cellW + gapX) + (cellW - size) / 2, y0 = H - M - headH - cy * (cellH + gapY) - Math.max(0, cellH - labelH - size) / 2;
        page.drawText(`Puzzle ${n + 1}`, { x: x0, y: y0 - labelH + 6, size: big ? 14 : 12, font: bold, color: ink });
        drawGrid(page, { x: x0, top: y0 - labelH, size, puzzle: list[n].puzzle, font, bold, big, rgb });
      }
      const foot = `Page ${pg + 1} · The answers are at the back.`;
      page.drawText(foot, { x: W - M - font.widthOfTextAtSize(foot, 9), y: M / 2, size: 9, font, color: grey });
    }
    // Answers: given numbers in black, the ones to find in grey, so a puzzle is easy to check
    const aCols = total === 1 ? 1 : total <= 4 ? 2 : 3, aRows = total <= 4 ? Math.ceil(total / aCols) : 4, perA = aCols * aRows;
    const aW = (W - 2 * M - (aCols - 1) * 22) / aCols, aH = (H - 2 * M - 40 - (aRows - 1) * 14) / aRows;
    const aSize = Math.floor(Math.min(aW, aH - 16, total === 1 ? 300 : 1e9));
    for (let s = 0; s < total; s += perA) {
      const page = doc.addPage([W, H]);
      page.drawText(s ? 'Answers (continued)' : 'Answers', { x: M, y: H - M - 22, size: 22, font: bold, color: ink });
      for (let k = 0; k < perA && s + k < total; k++) {
        const n = s + k, cx = k % aCols, cy = Math.floor(k / aCols);
        const x0 = M + cx * (aW + 22) + (aW - aSize) / 2, y0 = H - M - 40 - cy * (aH + 14);
        page.drawText(`Puzzle ${n + 1}`, { x: x0, y: y0 - 12, size: 10, font: bold, color: ink });
        drawGrid(page, { x: x0, top: y0 - 16, size: aSize, puzzle: list[n].puzzle, answer: list[n].answer, font, bold, rgb });
      }
    }
    const blob = await lib.savePdf(doc);
    progress(1, 'Done');
    return lib.pdfResult(blob, `sudoku-${LEVELS[level]}.pdf`, `${lib.plural(total, `${LEVELS[level]} Sudoku puzzle`)}, ready to print`,
      `${lib.plural(pages, 'page')} of puzzles, then the answers. Each one checked: it has exactly one answer.`);
  },
});

// ══ Solve a Sudoku, or get a hint ════════════════════════════
// The grid on screen is drawn by run() (an SVG the person can click or tap, with a number pad). Typing in it writes the
// "grid" box (81 numbers), which re-runs the tool; the paste box and the grid always show the same puzzle.
const ui = { sel: -1, reveal: false, hints: new Set(), last: '', sol: null, ok: false, focus: false };
const BLANK = new Set(['0', '.', '_', '?']);
function parseGrid(text) {
  const g = [];
  for (const ch of String(text || '')) {
    if (ch >= '1' && ch <= '9') g.push(Number(ch));
    else if (BLANK.has(ch)) g.push(0);
    else if (/[\s|,;:+\-–—=*#]/.test(ch)) continue;
    else throw new Error('Use only the numbers 1 to 9, with 0 or a dot for an empty square.');
  }
  if (g.length > 81) throw new Error(`That’s ${g.length} squares, but a Sudoku has 81. Check for extra numbers.`);
  while (g.length < 81) g.push(0);
  return Uint8Array.from(g);
}
const showGrid = g => Array.from({ length: 9 }, (_, r) => Array.from({ length: 3 }, (_, b) => [...g.slice(r * 9 + b * 3, r * 9 + b * 3 + 3)].map(d => d || '.').join('')).join(' ')).join('\n');
const peers = (a, b) => a !== b && (Math.floor(a / 9) === Math.floor(b / 9) || a % 9 === b % 9 || (Math.floor(a / 27) === Math.floor(b / 27) && Math.floor(a % 9 / 3) === Math.floor(b % 9 / 3)));
const where = i => `row ${Math.floor(i / 9) + 1}, column ${i % 9 + 1}`;
const candidates = (g, i) => { const used = new Set(); for (let j = 0; j < 81; j++) if (g[j] && peers(i, j)) used.add(g[j]); return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !used.has(d)); };

const CELL = 50, PAD = 4, SIDE = CELL * 9 + PAD * 2;
function boardSVG(g, clash, sol) {
  let rects = '', digits = '', lines = '';
  for (let i = 0; i < 81; i++) {
    const x = PAD + (i % 9) * CELL, y = PAD + Math.floor(i / 9) * CELL;
    rects += `<rect data-i="${i}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="#fff"${clash[i] ? ' data-clash="1"' : ''}/>`;
    const d = g[i] || (sol ? sol[i] : 0);
    if (!d) continue;
    const color = clash[i] ? '#B3261E' : !g[i] ? '#3B6E1F' : ui.hints.has(i) ? '#2F56A6' : '#141414';
    digits += `<text x="${x + CELL / 2}" y="${y + CELL / 2 + 11}" text-anchor="middle" font-size="31" font-weight="${g[i] ? 700 : 400}" fill="${color}">${d}</text>`;
  }
  for (let k = 0; k <= 9; k++) {
    const p = PAD + k * CELL, w = k % 3 ? 1 : 3.5, c = k % 3 ? '#9A9A9A' : '#141414';
    lines += `<line x1="${p}" y1="${PAD - (k % 3 ? 0 : 1.75)}" x2="${p}" y2="${SIDE - PAD + (k % 3 ? 0 : 1.75)}" stroke="${c}" stroke-width="${w}"/><line x1="${PAD}" y1="${p}" x2="${SIDE - PAD}" y2="${p}" stroke="${c}" stroke-width="${w}"/>`;
  }
  return `<svg class="ui-figure ui-figure--fit" data-sdk-board tabindex="0" role="application" viewBox="0 0 ${SIDE} ${SIDE}" font-family="system-ui, -apple-system, Segoe UI, sans-serif"
    aria-label="Sudoku grid. Tap or click a square, then type a number or use the number buttons. Arrow keys move between squares.">
    <rect x="0" y="0" width="${SIDE}" height="${SIDE}" fill="#fff"/>${rects}<g pointer-events="none">${lines}${digits}</g></svg>`;
}
// Colour the chosen square, its row, column and box, and any clashes, without redrawing the grid
function paint(svg) {
  if (!svg) return;
  for (const r of svg.querySelectorAll('rect[data-i]')) {
    const i = Number(r.dataset.i);
    r.setAttribute('fill', i === ui.sel ? '#FFE98A' : r.dataset.clash ? '#FBDAD7' : ui.sel >= 0 && peers(i, ui.sel) ? '#EEF1F6' : '#fff');
  }
}
function setCells(form, change) {
  const ta = form?.querySelector('[data-opt="grid"] textarea');
  if (!ta) return;
  let g; try { g = parseGrid(ta.value); } catch { g = new Uint8Array(81); }
  change(g);
  ta.value = showGrid(g);
  ui.focus = true;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
function setCell(form, i, d) { if (i < 0) return; ui.hints.delete(i); ui.reveal = false; setCells(form, g => { g[i] = d; }); }
function hint(form) {
  const ta = form?.querySelector('[data-opt="grid"] textarea');
  if (!ta || !ui.ok || !ui.sol) return;
  const g = parseGrid(ta.value);
  let at = ui.sel >= 0 && !g[ui.sel] ? ui.sel : -1;
  if (at < 0) { // the easiest square: the one with the fewest numbers that could go there
    let best = 10;
    for (let i = 0; i < 81; i++) if (!g[i]) { const n = candidates(g, i).length; if (n < best) { best = n; at = i; } }
  }
  if (at < 0) return;
  ui.hints.add(at); ui.sel = at; ui.hintAt = at;
  setCells(form, x => { x[at] = ui.sol[at]; });
}
if (typeof document !== 'undefined' && document.addEventListener) {
  const formOf = e => e.target?.closest?.('form');
  document.addEventListener('click', e => {
    const t = e.target;
    if (!t?.closest) return;
    const cell = t.closest('[data-sdk-board] rect[data-i]');
    if (cell) { ui.sel = Number(cell.dataset.i); const svg = cell.closest('svg'); paint(svg); svg.focus({ preventScroll: true }); return; }
    const b = t.closest('[data-sdk]');
    if (!b) return;
    e.preventDefault();
    const form = formOf(e), what = b.dataset.sdk;
    if (/^[0-9]$/.test(what)) setCell(form, ui.sel, Number(what));
    else if (what === 'hint') hint(form);
    else if (what === 'show' || what === 'hide') { ui.reveal = what === 'show'; ui.focus = false; form?.querySelector('[data-opt="grid"] textarea')?.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  document.addEventListener('keydown', e => {
    const svg = e.target?.closest?.('[data-sdk-board]');
    if (!svg || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, form = formOf(e);
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[k];
    if (move) {
      e.preventDefault();
      if (ui.sel < 0) ui.sel = 0;
      else { const r = Math.floor(ui.sel / 9), c = ui.sel % 9; ui.sel = Math.abs(move) === 1 ? r * 9 + (c + move + 9) % 9 : ((r + move / 9 + 9) % 9) * 9 + c; }
      paint(svg);
    } else if (/^[1-9]$/.test(k)) { e.preventDefault(); if (ui.sel < 0) { ui.sel = 0; } setCell(form, ui.sel, Number(k)); }
    else if (['0', '.', ' ', 'Backspace', 'Delete'].includes(k)) { e.preventDefault(); setCell(form, ui.sel, 0); }
  });
  document.addEventListener('paste', e => {
    const svg = e.target?.closest?.('[data-sdk-board]');
    if (!svg) return;
    const text = e.clipboardData?.getData('text') || '';
    let g; try { g = parseGrid(text); } catch { return; }
    e.preventDefault(); ui.hints.clear();
    setCells(formOf(e), x => x.set(g));
  });
}

register({
  id: 'puzzle-sudoku-solve', cat: 'print', name: 'Solve a Sudoku or get a hint', help: 'Type in your puzzle: we spot mistakes, give a hint or show the answer', glyph: '?9', isNew: true,
  words: 'sudoku solver sudoku hint sudoku checker solve sudoku help stuck sudoku answer check my sudoku mistakes',
  verified: SDK_VERIFIED + ' It also tells you when a puzzle has no answer, or more than one.',
  input: { type: 'none' }, live: true,
  options: [
    { id: 'grid', label: 'Your puzzle as numbers (a dot or 0 for an empty square). You can type in the grid below instead.', type: 'textarea', default: '',
      placeholder: '53. .7. ...\n6.. 195 ...\n.98 ... .6.\n…  or paste all 81 in one line' },
  ],
  async run({ options: o }) {
    const g = parseGrid(o.grid);
    const key = g.join('');
    if (key !== ui.last) { // a different puzzle (not just one more square): forget the hints and the answer
      const before = ui.last ? ui.last.split('').map(Number) : null;
      const changed = before ? g.reduce((n, d, i) => n + (d !== before[i]), 0) : 81;
      if (changed > 1) { ui.hints.clear(); ui.reveal = false; }
      for (const i of [...ui.hints]) if (!g[i]) ui.hints.delete(i);
      ui.last = key;
    }
    const filled = g.reduce((n, d) => n + (d > 0), 0);
    const clash = await sdk().sudokuClashes(g);
    const clashes = clash.reduce((n, d) => n + d, 0);
    let headline, sub = '', count = -1;
    ui.ok = false; ui.sol = null;
    if (clashes) {
      headline = 'The same number is twice in a row, column or box';
      sub = 'The squares in red clash. Check them against your paper.';
    } else if (filled === 0) {
      headline = 'Type in the numbers from your puzzle';
      sub = 'Tap or click a square, then type its number (or use the buttons). Leave empty squares empty.';
    } else {
      const r = await sdk().sudokuSolve(g);
      count = r[0];
      if (count === 1) { ui.ok = true; ui.sol = r.slice(1); }
      if (count === 0) { headline = 'This puzzle has no answer'; sub = 'A number is probably in the wrong square. Check each one against your paper.'; }
      else if (count >= 2) { headline = filled < 17 ? `${filled} of the numbers typed in so far` : 'This puzzle has more than one answer'; sub = filled < 17 ? 'Keep going: type in every number from your puzzle.' : 'A number may be missing. Check you typed in every one from your paper.'; }
      else if (filled === 81) { headline = 'Finished, and it’s right'; sub = 'Every row, column and box has the numbers 1 to 9.'; }
      else { headline = 'Your puzzle is fine: it has exactly one answer'; sub = ui.hintAt != null && ui.hints.has(ui.hintAt) && g[ui.hintAt] ? `Hint: ${where(ui.hintAt)} is ${g[ui.hintAt]}.` : 'Ask for a hint when you’re stuck, or see the whole answer.'; }
    }
    ui.hintAt = null;
    const reveal = ui.reveal && ui.ok && filled < 81;
    const pad = `<div class="ui-row">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button type="button" class="btn btn--secondary press" data-sdk="${d}" aria-label="Put ${d} in the chosen square">${d}</button>`).join('')}<button type="button" class="btn btn--tonal press" data-sdk="0">Clear square</button></div>`;
    const acts = ui.ok && filled < 81 ? `<div class="ui-row"><button type="button" class="btn btn--primary press" data-sdk="hint">Give me a hint</button>${reveal
      ? '<button type="button" class="btn btn--secondary press" data-sdk="hide">Hide the answer</button>' : '<button type="button" class="btn btn--secondary press" data-sdk="show">Show the whole answer</button>'}</div>` : '';
    const key2 = [ui.hints.size ? 'Blue: hints' : '', reveal ? 'Green: the answer' : '', clashes ? 'Red: numbers that clash' : ''].filter(Boolean).join(' · ');
    const html = `<div class="ui-stack ui-stack--center">${boardSVG(g, clash, reveal ? ui.sol : null)}${key2 ? `<p class="ui-label">${key2}</p>` : ''}${pad}${acts}</div>`;
    if (ui.focus) { // typing or a number button redrew the grid: keep the chosen square where it was
      ui.focus = false;
      setTimeout(() => { const svg = document.querySelector('[data-sdk-board]'); if (svg) { paint(svg); svg.focus({ preventScroll: true }); } }, 0);
    } else setTimeout(() => paint(document.querySelector('[data-sdk-board]')), 0);
    return { headline, sub, html, view: false };
  },
});
