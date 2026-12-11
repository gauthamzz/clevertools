// Planning: round-robin fixtures ("everyone plays everyone"), knockout brackets, and a cut list for boards and lengths.
// The planning maths runs in the CleverLang core cores/plan.clvr (app/cores/plan.mjs/.wasm):
// rrSchedule/rrValid (circle method), bracketSeeds/bracketSize (seeded bracket order), cutPlan (fewest boards).
import { register } from '../registry.js';
import * as lib from '../lib.js';

const api = () => lib.core('plan');
const letterSize = () => /^en-(US|CA)|es-(MX|US)/.test((typeof navigator !== 'undefined' && navigator.language) || '');
const WINANSI = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
const pdfSafe = s => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/./gu, ch => { const k = ch.codePointAt(0); return (k >= 32 && k < 127) || (k >= 160 && k <= 255) || WINANSI.has(ch) ? ch : '?'; });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const csvCell = s => /[",\n\r]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s);
const paper = o => o.paper === 'letter' ? [612, 792] : [595.28, 841.89];
const PAPER_OPT = { id: 'paper', label: 'Paper', type: 'select', default: letterSize() ? 'letter' : 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }] };
const fileName = (t, fallback) => (String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || fallback);

// Names, one per line (or separated by commas on one line). Numbers and bullets at the start ("1. Ann", "- Bob") are dropped.
function names(text, max) {
  let lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length === 1 && /[,;]/.test(lines[0])) lines = lines[0].split(/[,;]/).map(s => s.trim()).filter(Boolean);
  lines = lines.map(s => s.replace(/^(\d{1,3}[.)]\s*|[-*•·]\s+)/, '').trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('Type at least two names, one on each line.');
  if (lines.length > max) throw new Error(`That’s ${lines.length} names. This works with up to ${max}: split them into groups.`);
  const seen = new Map();
  return lines.map(s => { const n = (seen.get(s.toLowerCase()) || 0) + 1; seen.set(s.toLowerCase(), n); return n > 1 ? `${s} (${n})` : s; });
}
// Shorten text to a width (PDF font)
function fit(font, s, size, w) {
  s = pdfSafe(s);
  if (font.widthOfTextAtSize(s, size) <= w) return s;
  while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > w) s = s.slice(0, -1);
  return s + '…';
}

// ══ Round robin ══════════════════════════════════════════════
// Rounds as [[ [home, away|-1], … ], …] (-1: that player rests this round). twice: a second half with home and away swapped.
async function schedule(n, balance, twice) {
  const s = (await api()).rrSchedule(n, balance ? 1 : 0);
  if (s.length < 2) throw new Error('We couldn’t make the schedule. Please try again.');
  const k = s[0], per = s[1];
  if (s.length !== 2 + k * per * 2) throw new Error('We couldn’t make the schedule. Please try again.');
  const rounds = [];
  for (let r = 0; r < k; r++) {
    const games = [];
    for (let g = 0; g < per; g++) { const a = s[2 + (r * per + g) * 2], b = s[3 + (r * per + g) * 2]; games.push([a, b === 255 ? -1 : b]); }
    rounds.push(games);
  }
  if (twice) for (let r = 0; r < k; r++) rounds.push(rounds[r].map(([a, b]) => b < 0 ? [a, b] : [b, a]));
  return rounds;
}
// Checked again here, on the schedule actually shown: every pair meets once (twice when asked), nobody plays twice in a round.
function checkSchedule(n, rounds, twice) {
  const met = new Map();
  for (const games of rounds) {
    const seen = new Set();
    for (const [a, b] of games) {
      for (const x of b < 0 ? [a] : [a, b]) { if (seen.has(x) || x < 0 || x >= n) return false; seen.add(x); }
      if (b >= 0) { const key = Math.min(a, b) * 1000 + Math.max(a, b); met.set(key, (met.get(key) || 0) + 1); }
    }
    if (seen.size !== n) return false;
  }
  return met.size === n * (n - 1) / 2 && [...met.values()].every(v => v === (twice ? 2 : 1));
}

async function roundsPdf(title, who, rounds, o, balance) {
  const { PDFDocument, StandardFonts, rgb } = await lib.pdfLib();
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(title));
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [W, H] = paper(o), M = 40, ink = rgb(0.08, 0.08, 0.08), grey = rgb(0.38, 0.38, 0.38), line = rgb(0.55, 0.55, 0.55);
  const per = rounds[0].filter(([, b]) => b >= 0).length;
  const cols = per > 10 ? 1 : 2, gap = 28, colW = (W - 2 * M - (cols - 1) * gap) / cols;
  const fs = cols === 1 ? 13 : 12, lh = fs * 1.85, box = 26, headH = 30, nameW = (colW - 2 * box - 34) / 2;
  let page, x, y, col, top;
  const newPage = first => {
    page = doc.addPage([W, H]); col = 0; x = M;
    if (first) {
      page.drawText(fit(bold, title, 22, W - 2 * M), { x: M, y: H - M - 22, size: 22, font: bold, color: ink });
      page.drawText(pdfSafe(`${who.length} players · ${rounds.length} rounds${balance ? ' · The first name is at home' : ''} · Write the scores in the boxes`), { x: M, y: H - M - 42, size: 11, font, color: grey });
      top = H - M - 64;
    } else top = H - M;
    y = top;
  };
  // room for h more points in this column, else the next column or page
  const room = h => { if (y - h >= M) return; if (++col < cols) { x = M + col * (colW + gap); y = top; } else newPage(false); };
  newPage(true);
  rounds.forEach((games, r) => {
    if (y < top) y -= 14; // space between rounds
    room(headH + lh);
    page.drawText(`Round ${r + 1}`, { x, y: y - 18, size: 16, font: bold, color: ink });
    y -= headH;
    for (const [a, b] of games) {
      if (b < 0) continue;
      room(lh);
      y -= lh;
      const base = y + (lh - fs) / 2, left = fit(font, who[a], fs, nameW);
      page.drawText(left, { x: x + nameW - font.widthOfTextAtSize(left, fs), y: base, size: fs, font, color: ink });
      const bx = x + nameW + 6;
      page.drawRectangle({ x: bx, y: y + 3, width: box, height: lh - 6, borderColor: line, borderWidth: 0.8 });
      page.drawText('v', { x: bx + box + 11 - font.widthOfTextAtSize('v', fs) / 2, y: base, size: fs, font, color: grey });
      page.drawRectangle({ x: bx + box + 22, y: y + 3, width: box, height: lh - 6, borderColor: line, borderWidth: 0.8 });
      page.drawText(fit(font, who[b], fs, nameW), { x: bx + 2 * box + 28, y: base, size: fs, font, color: ink });
    }
    const rest = games.find(([, b]) => b < 0);
    if (rest) { room(fs * 1.8); y -= fs * 1.8; page.drawText(fit(font, `Rests this round: ${who[rest[0]]}`, fs - 1, colW), { x: x + 4, y: y + 4, size: fs - 1, font, color: grey }); }
  });
  return lib.savePdf(doc);
}

register({
  id: 'plan-round-robin', cat: 'print', sample: 'Ann\nBob\nCarol\nDave\nEve\nFrank', name: 'Make a round-robin schedule', help: 'Everyone plays everyone once: who plays whom in each round', glyph: 'A–B', isNew: true,
  words: 'round robin schedule generator fixtures league table everyone plays everyone tournament schedule bridge whist bowls darts tennis chess club rota rounds spreadsheet printable',
  verified: 'Proven for every group from 2 to 40 players, with and without home and away: everyone meets everyone exactly once, nobody plays twice in a round, with an odd number each player rests exactly once, and nobody is at home more than once more than away. Tested on random group sizes up to 200.',
  input: { type: 'text', label: 'Type the names, one on each line', placeholder: 'Ann\nBob\nCarol\nDave\nEve\nFrank' },
  action: 'Make the schedule', time: 'Instant',
  options: [
    { id: 'title', label: 'Title at the top', type: 'text', default: 'Who plays whom', placeholder: 'Bowls league, spring' },
    { id: 'balance', label: 'Share out home and away games fairly (the first name in each game is at home)', type: 'check', default: true },
    { id: 'twice', label: 'Play everyone twice (once at home, once away)', type: 'check', default: false },
    PAPER_OPT,
  ],
  fits(items) { return items.length === 1 && items[0].kind === 'text' && /\n/.test(items[0].text || '') && (items[0].text || '').split('\n').filter(s => s.trim()).every(s => s.trim().length <= 40) ? 20 : 0; },
  async run({ text, options: o }) {
    const who = names(text, 200), n = who.length, balance = !!o.balance, twice = !!o.twice;
    const rounds = await schedule(n, balance, twice);
    if (!checkSchedule(n, rounds, twice)) throw new Error('We couldn’t make a fair schedule for these names. Please try again.');
    const title = String(o.title || '').trim() || 'Who plays whom';
    const games = n * (n - 1) / 2 * (twice ? 2 : 1);
    const head = balance || twice ? ['Round', 'Home', 'Away'] : ['Round', 'Player', 'Plays'];
    const rows = [];
    rounds.forEach((g, r) => { for (const [a, b] of g) if (b >= 0) rows.push([`${r + 1}`, who[a], who[b]]); for (const [a, b] of g) if (b < 0) rows.push([`${r + 1}`, who[a], 'Rests this round']); });
    const csv = [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    const pdf = await roundsPdf(title, who, rounds, o, balance || twice);
    const base = fileName(title, 'schedule');
    const perRound = Math.floor(n / 2);
    return {
      headline: `${lib.plural(rounds.length, 'round')}, ${lib.plural(games, 'game')} in all`,
      sub: `${n} players, ${lib.plural(perRound, 'game')} each round${n % 2 ? '. With an odd number, one person rests each round' : ''}. Everyone meets everyone ${twice ? 'twice' : 'once'}.`,
      table: { head, rows }, view: 'table',
      files: [{ blob: pdf, name: `${base}.pdf` }, { blob: lib.textBlob(csv, 'text/csv'), name: `${base}.csv` }],
      label: { save: 'Save the schedule (PDF to print, and a spreadsheet)' },
    };
  },
});

// ══ Knockout bracket ═════════════════════════════════════════
// The bracket drawn as lines and words in a box w × h (y down), so the screen (SVG) and the PDF draw the same thing.
function bracketLayout(slots, w, h, fs) {
  const p = slots.length, R = Math.log2(p), colW = w / (R + 1), lines = [], words = [], headY = fs * 1.6;
  const body = h - headY - fs;
  const roundName = c => c === R ? 'Winner' : c === R - 1 ? 'Final' : c === R - 2 ? 'Semi-finals' : c === R - 3 ? 'Quarter-finals' : `Round ${c + 1}`;
  // who is already known in each round: round one from the seeds; a player facing a bye goes straight to round two
  let cur = slots.map(s => s && { ...s });
  for (let c = 0; c <= R; c++) {
    const m = p >> c, gapY = body / m;
    words.push({ x: c * colW + 2, y: fs * 1.1, s: roundName(c), size: fs * 0.95, bold: true });
    const next = [];
    for (let j = 0; j < m; j++) {
      const y = headY + fs + (j + 0.5) * gapY, x0 = c * colW, x1 = (c + 1) * colW - (c === R ? colW * 0.15 : 0);
      const e = cur[j];
      lines.push({ x1: x0, y1: y, x2: x1, y2: y, faint: c === 0 && (!e || e.bye) });
      if (e) words.push({ x: x0 + 3, y: y - fs * 0.35, s: e.bye ? 'bye' : `${e.seed}  ${e.name}`, size: fs, faint: !!e.bye, max: colW - 6 });
      if (c < R && j % 2 === 1) {
        const yUp = headY + fs + (j - 0.5) * gapY;
        lines.push({ x1: x1, y1: yUp, x2: x1, y2: y });
        const a = cur[j - 1], b = cur[j];
        next.push(c === 0 && a && b && (a.bye || b.bye) ? (a.bye ? b : a) : null);
      }
    }
    cur = next;
  }
  return { lines, words };
}
function bracketSVG(slots) {
  const p = slots.length, fs = 20, w = 190 * (Math.log2(p) + 1), h = Math.max(300, p * 46 + 70);
  const { lines, words } = bracketLayout(slots, w, h, fs);
  const cut = (s, max) => { const n = Math.max(3, Math.floor(max / (fs * 0.56))); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  return `<svg class="ui-figure" viewBox="-4 0 ${w + 8} ${h}" role="img" aria-label="The bracket" font-family="system-ui, -apple-system, Segoe UI, sans-serif">
    <rect x="-4" y="0" width="${w + 8}" height="${h}" fill="#fff"/>
    ${lines.map(l => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="${l.faint ? '#C8C8C8' : '#333'}" stroke-width="${l.faint ? 1 : 1.6}"/>`).join('')}
    ${words.map(t => `<text x="${t.x}" y="${t.y}" font-size="${t.size}" font-weight="${t.bold ? 700 : 400}" fill="${t.faint ? '#8A8A8A' : '#141414'}">${esc(t.max ? cut(t.s, t.max) : t.s)}</text>`).join('')}</svg>`;
}
async function bracketPdf(title, slots, n, o) {
  const { PDFDocument, StandardFonts, rgb } = await lib.pdfLib();
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(title));
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const p = slots.length, [pw, ph] = paper(o), [W, H] = p >= 32 ? [pw, ph] : [ph, pw], M = 36; // big brackets stand up, small ones lie down
  const page = doc.addPage([W, H]);
  page.drawText(fit(bold, title, 20, W - 2 * M), { x: M, y: H - M - 18, size: 20, font: bold, color: rgb(0.08, 0.08, 0.08) });
  const byes = p - n;
  page.drawText(pdfSafe(`${n} players${byes ? ` · ${byes} ${byes === 1 ? 'bye goes' : 'byes go'} to the top seeds` : ''} · Write each winner on the line to the right`), { x: M, y: H - M - 36, size: 10, font, color: rgb(0.38, 0.38, 0.38) });
  const top = H - M - 50, bw = W - 2 * M, bh = top - M;
  const fs = Math.max(6, Math.min(13, (bh / p) * 0.5));
  const { lines, words } = bracketLayout(slots, bw, bh, fs);
  for (const l of lines) page.drawLine({ start: { x: M + l.x1, y: top - l.y1 }, end: { x: M + l.x2, y: top - l.y2 }, thickness: l.faint ? 0.5 : 1, color: l.faint ? rgb(0.75, 0.75, 0.75) : rgb(0.2, 0.2, 0.2) });
  for (const t of words) {
    const f = t.bold ? bold : font, s = t.max ? fit(f, t.s, t.size, t.max) : pdfSafe(t.s);
    page.drawText(s, { x: M + t.x, y: top - t.y, size: t.size, font: f, color: t.faint ? rgb(0.55, 0.55, 0.55) : rgb(0.08, 0.08, 0.08) });
  }
  return lib.savePdf(doc);
}

register({
  id: 'plan-bracket', cat: 'print', sample: 'Ann\nBob\nCarol\nDave\nEve', name: 'Make a knockout tournament bracket', help: 'Type the names, best first: byes go to the top players', glyph: 'CUP', isNew: true,
  words: 'tournament bracket generator knockout single elimination draw cup seeding seeds byes printable bracket pdf darts snooker tennis quiz competition',
  verified: 'Proven for every bracket from 2 to 256 places: each seed appears once, in round one seed 1 meets the lowest seed, seed 2 the next lowest and so on (so the byes go to the top seeds), and the top two can only meet in the final, the top four no earlier than the semi-finals. Also proven: the bracket is the smallest size that holds everyone.',
  input: { type: 'text', label: 'Type the names, the best player first, one on each line', placeholder: 'Ann (best)\nBob\nCarol\nDave\nEve' },
  action: 'Make the bracket', time: 'Instant',
  options: [
    { id: 'title', label: 'Title at the top', type: 'text', default: 'Knockout', placeholder: 'Club darts cup' },
    PAPER_OPT,
  ],
  async run({ text, options: o }) {
    const who = names(text, 64), n = who.length, A = await api();
    const p = A.bracketSize(n), seeds = A.bracketSeeds(p);
    if (p < n || seeds.length !== p * 2) throw new Error('We couldn’t make the bracket. Please try again.');
    const slots = Array.from({ length: p }, (_, i) => { const s = seeds[2 * i] | seeds[2 * i + 1] << 8; return s <= n ? { seed: s, name: who[s - 1] } : { bye: true, seed: s }; });
    const title = String(o.title || '').trim() || 'Knockout';
    const games = [];
    for (let i = 0; i < p; i += 2) {
      const a = slots[i], b = slots[i + 1];
      games.push(a.bye || b.bye ? [`${(a.bye ? b : a).seed}  ${(a.bye ? b : a).name}`, 'No game: a bye, straight into the next round'] : [`${a.seed}  ${a.name}`, `${b.seed}  ${b.name}`]);
    }
    const pdf = await bracketPdf(title, slots, n, o);
    const byes = p - n, rounds = Math.log2(p);
    return {
      headline: `A bracket of ${p} for ${n} players`,
      sub: `${lib.plural(rounds, 'round')}${byes ? `. ${byes === 1 ? 'Seed 1 has a bye' : `Seeds 1 to ${byes} have a bye`} in round one` : ''}. ${n - 1} games decide the winner.`,
      html: `<div class="ui-stack ui-stack--center">${bracketSVG(slots)}</div>`,
      table: { head: ['Round one', 'Against'], rows: games },
      files: [{ blob: pdf, name: `${fileName(title, 'bracket')}-bracket.pdf` }],
      label: { save: 'Save the bracket to print' },
    };
  },
});

// ══ Cut list ═════════════════════════════════════════════════
// Lengths are worked in whole small steps so the core can use whole numbers: tenths of a mm, or 64ths of an inch.
const UNITS = {
  mm: { step: 10, name: 'mm', word: 'millimetres' },
  cm: { step: 100, name: 'cm', word: 'centimetres' },
  in: { step: 64, name: 'in', word: 'inches' },
};
const US = letterSize();
// "2400", "2.4", "23 1/2", "23-1/2", "3/16", "8ft", "8'", "96in", "96\"" → a number in the chosen unit
function parseLen(s, unit, what) {
  let t = String(s ?? '').trim().toLowerCase().replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/,/g, '.')
    .replace(/\s*(millimet(re|er)s?|mm|centimet(re|er)s?|cm|inches|inch|in|["″])\s*$/, '').trim();
  let mul = 1;
  if (unit === 'in' && /(ft|feet|foot|'|′)\s*$/.test(t)) { mul = 12; t = t.replace(/(ft|feet|foot|'|′)\s*$/, '').trim(); }
  const m = t.match(/^(\d+(?:\.\d+)?)?(?:[\s-]+)?(?:(\d+)\/(\d+))?$/);
  if (!t || !m || (m[1] == null && m[2] == null)) throw new Error(`Type ${what} as a number, like ${unit === 'in' ? '23 1/2' : unit === 'cm' ? '60' : '600'}.`);
  const v = (Number(m[1] || 0) + (m[2] ? Number(m[2]) / Number(m[3] || 1) : 0)) * mul;
  if (!Number.isFinite(v)) throw new Error(`Type ${what} as a number.`);
  return v;
}
const toSteps = (v, unit) => Math.round(v * UNITS[unit].step);
function showLen(steps, unit) {
  const u = UNITS[unit];
  if (unit === 'in') {
    const sixteenths = Math.round(steps / 4), whole = Math.floor(sixteenths / 16);
    let num = sixteenths % 16, den = 16;
    while (num && num % 2 === 0) { num /= 2; den /= 2; }
    return `${whole || !num ? whole : ''}${num ? `${whole ? '\u00a0' : ''}${num}/${den}` : ''}\u00a0in`;
  }
  return `${(steps / u.step).toLocaleString('en-GB', { maximumFractionDigits: unit === 'mm' ? 1 : 2 })}\u00a0${u.name}`;
}
const u32s = a => { const b = new Uint8Array(a.length * 4), dv = new DataView(b.buffer); a.forEach((v, i) => dv.setUint32(i * 4, v, true)); return b; };

function pieceList(text, unit) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // "600mm x 4" → "600 x 4"; "8ft x 2" → "96 x 2" (inches)
    let l2 = line.replace(/(\d)\s*(?:millimet(?:re|er)s?|mm|centimet(?:re|er)s?|cm|inch(?:es)?|in|["″])(?![a-z])/gi, '$1');
    if (unit === 'in') l2 = l2.replace(/(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|'|′)(?![a-z])/gi, (_, v) => String(Number(v) * 12));
    // "600 x 4 shelf", "600 × 4", "600*4", or just "600"
    const m = l2.match(/^(.*?)\s*(?:[x×*]\s*(\d+))?\s*([a-z][^]*)?$/i);
    const len = m?.[1] ?? l2, count = m?.[2] ? Number(m[2]) : 1, label = (m?.[3] || '').trim();
    const v = parseLen(len, unit, `the piece length in “${line}”`);
    if (v <= 0) throw new Error(`The piece “${line}” needs a length above 0.`);
    if (!Number.isInteger(count) || count < 1) throw new Error(`Check how many you need in “${line}”.`);
    out.push({ steps: toSteps(v, unit), count, label, line });
  }
  return out;
}

const COLOURS = ['#CFE3F7', '#F7E3C4', '#D8EFC9', '#EBD9F2', '#F9D6D3', '#D3EEEA'];
function boardsSVG(groups, unit, kerf) {
  const W = 600, rowH = 50, gap = 44, top = 14, h = top + groups.length * (rowH + gap);
  let out = '';
  groups.forEach((gp, k) => {
    const y = top + k * (rowH + gap) + 26, L = gp.stock, sx = W / L;
    out += `<text x="0" y="${y - 10}" font-size="20" font-weight="700" fill="#141414">${esc(`${gp.times > 1 ? `${gp.times} boards like this` : `Board ${gp.first}`} · ${showLen(L, unit)}`)}</text>`;
    out += `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="#E4E4E4" stroke="#555" stroke-width="1"/>`;
    let x = 0;
    gp.pieces.forEach((pc, i) => {
      const w = pc.steps * sx;
      out += `<rect x="${x}" y="${y}" width="${w}" height="${rowH}" fill="${COLOURS[pc.colour % COLOURS.length]}" stroke="#555" stroke-width="1"/>`;
      const s = showLen(pc.steps, unit);
      if (w > s.length * 9.5 + 6) out += `<text x="${x + w / 2}" y="${y + rowH / 2 + 6}" text-anchor="middle" font-size="17" fill="#141414">${esc(s)}</text>`;
      x += w;
      if (i < gp.pieces.length - 1 || gp.offcut > 0) { out += `<rect x="${x}" y="${y}" width="${Math.max(1.5, kerf * sx)}" height="${rowH}" fill="#141414"/>`; x += kerf * sx; }
    });
    if (gp.offcut > 0) {
      const w = W - x, s = `offcut ${showLen(gp.offcut, unit)}`;
      if (w > s.length * 8.5 + 6) out += `<text x="${x + w / 2}" y="${y + rowH / 2 + 6}" text-anchor="middle" font-size="16" fill="#444">${esc(s)}</text>`;
    }
  });
  return `<svg class="ui-figure" viewBox="-8 0 ${W + 16} ${h}" role="img" aria-label="How to cut each board" font-family="system-ui, -apple-system, Segoe UI, sans-serif"><rect x="-8" y="0" width="${W + 16}" height="${h}" fill="#fff"/>${out}</svg>`;
}

register({
  id: 'plan-cut-list', cat: 'calc', name: 'Plan how to cut boards with the least waste', help: 'How many lengths to buy, and where to cut each one', glyph: '▭▭', isNew: true, live: true,
  words: 'cut list calculator cutting optimizer cutting list timber lumber wood planks boards pipe skirting board 1d cutting stock optimization kerf saw diy offcuts waste',
  verified: 'Checked on every plan: each board holds its pieces with a saw cut between them, and every piece you asked for is on exactly one board. When it says no plan can use fewer boards, that has been worked out for certain.',
  input: { type: 'none' },
  options: [
    { id: 'unit', label: 'Measured in', type: 'choice', default: US ? 'in' : 'mm', choices: [{ value: 'mm', label: 'Millimetres' }, { value: 'cm', label: 'Centimetres' }, { value: 'in', label: 'Inches', help: 'Fractions like 23 1/2 are fine' }] },
    { id: 'stock', label: 'Length of the boards you can buy (more than one? separate them with commas)', type: 'text', default: US ? '96' : '2400', placeholder: US ? '96, 120' : '2400, 3000' },
    { id: 'pieces', label: 'Pieces you need: the length, then × how many. One on each line.', type: 'textarea', default: US ? '30 x 4\n22 1/2 x 6\n15 x 2' : '760 x 4\n570 x 6\n380 x 2',
      placeholder: US ? '30 x 4 shelves\n22 1/2 x 6' : '760 x 4 shelves\n570 x 6' },
    { id: 'kerf', label: 'Width of the saw cut (the bit lost each time you cut)', type: 'text', default: US ? '1/8' : '3', help: 'About 3 mm (1/8 inch) for most saws. Use 0 to ignore it.' },
  ],
  async run({ options: o }) {
    const unit = UNITS[o.unit] ? o.unit : 'mm';
    const st = String(o.stock || '').replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/(\d)\s+(ft|feet|foot|mm|cm|in|inch|inches)(?![a-z])/gi, '$1$2');
    const stockIn = (st.includes('/') ? st.split(/[,;]/) : st.split(/[,;\s]+/)).map(s => s.trim()).filter(Boolean);
    if (!stockIn.length) throw new Error('Type the length of the boards you can buy.');
    if (stockIn.length > 16) throw new Error('Type up to 16 board lengths.');
    const stock = stockIn.map(s => toSteps(parseLen(s, unit, 'the board length'), unit));
    if (stock.some(v => v <= 0)) throw new Error('A board length needs to be above 0.');
    const kerf = toSteps(parseLen(String(o.kerf ?? '').trim() || '0', unit, 'the saw cut'), unit);
    if (kerf < 0) throw new Error('The saw cut can’t be below 0.');
    const list = pieceList(o.pieces, unit);
    if (!list.length) throw new Error('Type the pieces you need, like 600 x 4.');
    const pieces = list.flatMap((p, k) => Array.from({ length: p.count }, () => ({ steps: p.steps, label: p.label, colour: k })));
    if (pieces.length > 5000) throw new Error(`That’s ${pieces.length.toLocaleString()} pieces. This works with up to 5,000.`);
    const longest = Math.max(...stock);
    const tooLong = pieces.find(p => p.steps > longest);
    if (tooLong) throw new Error(`A piece of ${showLen(tooLong.steps, unit)} is longer than your longest board (${showLen(longest, unit)}). Check the lengths, or add a longer board.`);
    const raw = await lib.coreWorker('plan').cutPlan(u32s([stock.length, ...stock, kerf, pieces.length, ...pieces.map(p => p.steps)]));
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), at = i => dv.getUint32(i * 4, true);
    if (raw.byteLength < 16 || at(0) !== 0) throw new Error(at(0) === 2 ? 'A piece is longer than every board. Check the lengths.' : 'Check the lengths: each needs a number above 0.');
    const count = at(1), proven = at(2) === 1;
    // Read the boards back, and check them: each fits its length, and every piece is used exactly once
    const boards = [], used = new Uint8Array(pieces.length);
    let i = 4;
    for (let b = 0; b < count; b++) {
      const s = at(i), k = at(i + 1), idx = [];
      for (let j = 0; j < k; j++) idx.push(at(i + 2 + j));
      i += 2 + k;
      const L = stock[s], ps = idx.map(x => pieces[x]).sort((a, c) => c.steps - a.steps);
      const sum = ps.reduce((t, p) => t + p.steps, 0), room = L - sum - (k - 1) * kerf;
      if (room < 0 || idx.some(x => x >= pieces.length || used[x]++)) throw new Error('Something went wrong working out the plan. Please try again.');
      boards.push({ stock: L, pieces: ps, sum, offcut: room > kerf ? room - kerf : 0, sawdust: (k - 1) * kerf + Math.min(room, kerf) });
    }
    if (used.some(v => v !== 1)) throw new Error('Something went wrong working out the plan. Please try again.');
    // Boards cut the same way are shown once, "3 boards like this"
    const groups = [];
    boards.forEach((b, k) => {
      const key = `${b.stock}:${b.pieces.map(p => p.steps).join(',')}`;
      const g = groups.find(x => x.key === key);
      if (g) g.times++; else groups.push({ ...b, key, times: 1, first: k + 1 });
    });
    let n = 0; for (const g of groups) { g.first = n + 1; n += g.times; }
    const totalStock = boards.reduce((t, b) => t + b.stock, 0), totalPieces = boards.reduce((t, b) => t + b.sum, 0);
    const offcuts = boards.reduce((t, b) => t + b.offcut, 0), dust = boards.reduce((t, b) => t + b.sawdust, 0);
    const buy = [...new Set(boards.map(b => b.stock))].sort((a, b) => b - a).map(L => `${boards.filter(b => b.stock === L).length} × ${showLen(L, unit)}`);
    const rows = groups.map(g => [g.times > 1 ? `Boards ${g.first} to ${g.first + g.times - 1} (${showLen(g.stock, unit)})` : `Board ${g.first} (${showLen(g.stock, unit)})`,
      `Cut ${g.pieces.map(p => showLen(p.steps, unit) + (p.label ? ` ${p.label}` : '')).join(', ')}${g.offcut ? ` · offcut ${showLen(g.offcut, unit)}` : ''}`]);
    rows.push(['Pieces', `${pieces.length}, ${showLen(totalPieces, unit)} altogether`], ['Boards bought', showLen(totalStock, unit)],
      ['Offcuts left over', `${showLen(offcuts, unit)} (${Math.round(offcuts / totalStock * 100)}%)`], ['Lost in saw cuts', showLen(dust, unit)]);
    return {
      headline: `Buy ${count === 1 ? '1 board' : `${count} boards`}: ${buy.join(' and ')}`,
      sub: `${proven ? 'No plan can use fewer boards.' : 'This is the best plan we found.'} Cut each board from one end, in the order shown: what’s left at the end is your offcut.`,
      html: `<div class="ui-stack">${boardsSVG(groups, unit, kerf)}</div>`,
      rows,
      view: false,
    };
  },
});
