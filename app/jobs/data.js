// Tables & data tools: spreadsheets (CSV, Excel), JSON, YAML, XML and number statistics.
// CSV reading and writing and JSON checking, layout and minifying run in the CleverLang core
// (cores/data.clvr → app/cores/data.mjs), with laws proven or tested there.
import { register } from '../registry.js';
import { lazy, esm, fail, baseName, textBlob, plural, pdfLib, canvas, toBlob, url } from '../lib.js';

const api = () => lazy('core:data', () => import('../lib.js').then(l => l.core('data')));
const enc = s => new TextEncoder().encode(s);
const dec = u => new TextDecoder().decode(u);
const CDN_XLSX = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs';
const CDN_YAML = 'https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/+esm';
const NB = ' '; // indent in tables (normal spaces collapse)

// ── Proof notes shown on tool pages ──
const V_CSV = 'Proven: any cell holding a comma, quote or line break is put in quotes. Tested on thousands of random tables: saving and reading back never changes a cell.';
const V_CSV_READ = 'Tested on thousands of random files: reading never fails and never finds more cells than the file could hold.';
const V_PRETTY = 'Tested on thousands of random inputs: only spaces and line breaks change, and valid JSON stays valid. Numbers are kept exactly as written.';
const V_MIN = 'Tested on thousands of random inputs: only spaces and line breaks are removed, valid JSON stays valid, and doing it twice changes nothing.';
const V_CHECK = 'Tested on thousands of random inputs: the checker never crashes and always points to a place inside your text.';

// ══ Getting the input ══

// Text from the box, or from the file that was brought on the home page. Guesses the old Windows encoding when it isn't UTF-8.
async function getText({ text, items }) {
  if (text && text.length) return text;
  const f = items?.[0]?.file;
  if (!f) return '';
  const b = new Uint8Array(await f.arrayBuffer());
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
const nameOf = ({ items }) => items?.[0] && !items[0].pasted ? baseName(items[0].file) : 'table';
const pastedText = items => items.length === 1 && items[0].pasted ? items[0].text || '' : null;

// ══ CSV ══

const DELIMS = { comma: ',', semicolon: ';', tab: '\t', pipe: '|' };
const DELIM_NAME = { ',': 'commas', ';': 'semicolons', '\t': 'tabs', '|': 'bars (|)' };

// Which character separates the columns? Count each one outside quotes in the first lines; the steadiest, most common wins.
function guessDelim(text, fileName = '') {
  if (/\.tsv$/i.test(fileName)) return '\t';
  const lines = []; let cur = '', q = false;
  for (let i = 0; i < text.length && lines.length < 10; i++) {
    const c = text[i];
    if (c === '"') q = !q;
    if (!q && (c === '\n' || c === '\r')) { if (cur) lines.push(cur); cur = ''; continue; }
    cur += q ? '' : c;
  }
  if (cur && lines.length < 10) lines.push(cur);
  let best = ',', bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map(l => l.split(d).length - 1);
    if (!counts.length || !counts[0]) continue;
    const steady = counts.filter(n => n === counts[0]).length / counts.length;
    const score = counts[0] * steady * steady;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}
const pickDelim = (text, opt, fileName) => opt && opt !== 'auto' ? DELIMS[opt] : guessDelim(text, fileName);

async function parseCsv(text, d = ',') {
  const core = await api();
  const norm = dec(core.csvNorm(enc(text), d.charCodeAt(0)));
  if (!norm) return text.replace(/^﻿/, '').length ? [['']] : [];
  return norm.split('\x1e').map(r => r.split('\x1f'));
}
async function toCsv(rows, d = ',', crlf = true) {
  const core = await api();
  const norm = rows.map(r => r.map(c => String(c ?? '').replace(/[\x1e\x1f]/g, ' ')).join('\x1f')).join('\x1e');
  return dec(core.csvWrite(enc(norm), d.charCodeAt(0), crlf));
}
const csvFile = (text, name) => ({ blob: textBlob(text, 'text/csv'), name });

const CSV_INPUT = { type: 'text', label: 'Paste your table, or choose a CSV file', accept: '.csv,.tsv,.txt,text/csv', placeholder: 'name,age,city\nAnn,71,Leeds' };
const CSV_OPTS = [
  { id: 'delim', label: 'What separates the columns', type: 'select', default: 'auto', choices: [
    { value: 'auto', label: 'Work it out for me' }, { value: 'comma', label: 'Commas ( , )' }, { value: 'semicolon', label: 'Semicolons ( ; )' },
    { value: 'tab', label: 'Tabs' }, { value: 'pipe', label: 'Bars ( | )' }] },
  { id: 'header', label: 'The first row has the column names', type: 'check', default: true },
];

// Read a table from the input: rows padded to the same width, header split off.
async function readTable(c) {
  const text = await getText(c);
  if (!text.trim()) fail('Paste a table, or choose a CSV file.');
  const d = pickDelim(text, c.options?.delim, c.items?.[0]?.name);
  const rows = await parseCsv(text, d);
  while (rows.length > 1 && rows.at(-1).every(v => !v.trim())) rows.pop(); // blank lines at the end
  let width = 0; for (const r of rows) if (r.length > width) width = r.length;
  const ragged = rows.filter(r => r.length !== width).length;
  for (const r of rows) while (r.length < width) r.push('');
  const header = c.options?.header ?? true;
  const head = header ? rows[0].map((h, i) => h.trim() || `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => colLetter(i));
  const body = header ? rows.slice(1) : rows;
  return { text, d, rows, head, body, width, ragged, header, name: nameOf(c) };
}
const colLetter = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const withHead = t => t.header ? [t.rows[0], ...t.body] : t.body;

// Which column did they mean? A name, a number from 1, or a letter.
function col(t, v, fallback = -1) {
  const s = String(v ?? '').trim();
  if (!s) { if (fallback >= 0) return fallback; fail('Type which column to use: its name or its number.'); }
  const lower = s.toLowerCase();
  let i = t.head.findIndex(h => h.toLowerCase() === lower);
  if (i < 0 && /^\d+$/.test(s) && +s >= 1 && +s <= t.width) i = +s - 1;
  if (i < 0 && /^[a-z]{1,2}$/i.test(s)) { const k = t.head.map((_, j) => colLetter(j)).indexOf(s.toUpperCase()); if (k >= 0 && !t.header) i = k; }
  if (i < 0) i = t.head.findIndex(h => h.toLowerCase().includes(lower));
  if (i < 0) fail(`There is no column called “${s}”. The columns are: ${t.head.join(', ')}.`);
  return i;
}
const colHelp = 'Type its name or its number, like “city” or “3”.';

// Numbers as people write them: "1,234.50", "£12", "45%", "3,5" (comma decimal).
function toNum(s) {
  if (typeof s === 'number') return s;
  let t = String(s ?? '').trim().replace(/^[£$€¥]\s?|\s?[£$€¥%]$/g, '').replace(/\s/g, '');
  if (!t) return NaN;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (/^-?\d+,\d+$/.test(t)) t = t.replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}
const isNum = s => !Number.isNaN(toNum(s));
const isDate = s => /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/.test(s) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s);
const fmt = n => Number.isFinite(n) ? (Math.abs(n) >= 1e15 || (Math.abs(n) < 1e-6 && n !== 0) ? n.toExponential(4) : +n.toFixed(6) === Math.round(n) ? Math.round(n).toLocaleString() : (+n.toPrecision(10)).toLocaleString(undefined, { maximumFractionDigits: 6 })) : '–';

function colType(vals) {
  const f = vals.filter(v => v.trim() !== '');
  if (!f.length) return 'Empty';
  const share = p => f.filter(p).length / f.length;
  if (share(isNum) === 1) return f.every(v => Number.isInteger(toNum(v))) ? 'Whole numbers' : 'Numbers';
  if (share(isDate) === 1) return 'Dates';
  if (share(v => /^(true|false|yes|no|y|n)$/i.test(v.trim())) === 1) return 'Yes / no';
  if (share(v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())) === 1) return 'Email addresses';
  if (share(isNum) >= 0.8) return 'Mostly numbers';
  return 'Text';
}
const isNumericType = t => /numbers/i.test(t);

const truncate = (s, n = 40) => s.length > n ? s.slice(0, n - 1) + '…' : s;

const isCsv = items => items.length === 1 && items[0].kind === 'csv';
function looksCsv(text) {
  if (!text) return false;
  const lines = text.trim().split(/\r?\n/).slice(0, 10);
  if (lines.length < 2) return false;
  const d = guessDelim(text);
  const n = lines[0].split(d).length;
  if (n < 2 || /^\s*[{[<]/.test(text) || lines.filter(l => l.split(d).length === n).length < Math.ceil(lines.length * 0.7)) return false;
  const cells = lines.flatMap(l => l.split(d)).map(c => c.trim().length).sort((a, b) => a - b);
  return cells[cells.length >> 1] <= 25 && !lines.every(l => /[.!?]$/.test(l.trim()));
}
const csvFits = score => items => isCsv(items) ? score : looksCsv(pastedText(items)) ? Math.max(0, score - 5) : 0;
const looksYaml = text => { if (!text || /^\s*[{[<]/.test(text)) return false; const ls = text.split(/\r?\n/).filter(l => l.trim() && !/^\s*#/.test(l)); return ls.length >= 2 && ls.filter(l => /^\s*(- |[\w"'.-]+:(\s|$))/.test(l)).length >= ls.length * 0.8; };

// ── Open a CSV ──
register({
  id: 'data-csv-view', cat: 'data', name: 'Open a spreadsheet file (CSV)', help: 'See it as a table, with columns lined up', glyph: 'CSV',
  words: 'csv viewer open csv file reader tsv table spreadsheet comma separated values preview',
  verified: V_CSV_READ,
  input: CSV_INPUT, options: CSV_OPTS, action: 'Show the table',
  fits: csvFits(90),
  title: () => 'Open it as a table', helpFor: () => 'See the rows and columns',
  async run(c) {
    const t = await readTable(c);
    return { headline: `${plural(t.body.length, 'row')}, ${plural(t.width, 'column')}`, sub: `Columns are separated by ${DELIM_NAME[t.d]}.${t.ragged ? ` ${plural(t.ragged, 'row')} had a different number of cells.` : ''}`, table: { head: t.head, rows: t.body } };
  },
});

// ── Analyze ──
register({
  id: 'data-csv-stats', cat: 'data', name: 'Check what’s in a spreadsheet', help: 'Rows, columns, and what each column holds', glyph: 'Σ▦',
  words: 'csv analyzer analyse profile columns types summary describe statistics empty cells unique',
  verified: V_CSV_READ,
  input: CSV_INPUT, options: CSV_OPTS, action: 'Look at it',
  fits: csvFits(60), title: () => 'See what each column holds',
  async run(c) {
    const t = await readTable(c);
    const rows = t.head.map((h, i) => {
      const vals = t.body.map(r => r[i] ?? '');
      const type = colType(vals), filled = vals.filter(v => v.trim() !== '');
      let note = '';
      if (isNumericType(type)) { const ns = filled.map(toNum).filter(n => !Number.isNaN(n)); note = ns.length ? `${fmt(ns.reduce((a, b) => a < b ? a : b))} to ${fmt(ns.reduce((a, b) => a > b ? a : b))}, average ${fmt(ns.reduce((a, b) => a + b, 0) / ns.length)}` : ''; }
      else if (filled.length) note = `e.g. “${truncate(filled[0], 30)}”`;
      return [h, type, filled.length.toLocaleString(), (vals.length - filled.length).toLocaleString(), new Set(filled).size.toLocaleString(), note];
    });
    const empty = t.body.reduce((s, r) => s + r.filter(v => v.trim() === '').length, 0);
    return {
      headline: `${plural(t.body.length, 'row')}, ${plural(t.width, 'column')}`,
      sub: `${plural(empty, 'empty cell')} in all. Columns are separated by ${DELIM_NAME[t.d]}.`,
      table: { head: ['Column', 'Holds', 'Filled', 'Empty', 'Different values', 'Range or example'], rows },
    };
  },
});

// ── Clean ──
register({
  id: 'data-csv-clean', cat: 'data', name: 'Tidy up a spreadsheet', help: 'Removes empty rows, repeats and stray spaces', glyph: 'CSV', draw: 't-caps',
  words: 'csv cleaner clean trim whitespace remove empty rows dedupe duplicates tidy',
  verified: V_CSV,
  input: CSV_INPUT, action: 'Tidy it',
  options: [...CSV_OPTS,
    { id: 'trim', label: 'Remove spaces at the start and end of cells', type: 'check', default: true },
    { id: 'empty', label: 'Remove empty rows', type: 'check', default: true },
    { id: 'dupes', label: 'Remove repeated rows (keeps the first)', type: 'check', default: true }],
  fits: csvFits(55),
  async run(c) {
    const t = await readTable(c), o = c.options;
    let trimmed = 0, empties = 0, dupes = 0;
    let body = t.body.map(r => r.map(v => { if (o.trim !== false) { const s = v.trim(); if (s !== v) trimmed++; return s; } return v; }));
    if (o.empty !== false) body = body.filter(r => r.some(v => v.trim() !== '') || (empties++, false));
    if (o.dupes !== false) { const seen = new Set(); body = body.filter(r => { const k = JSON.stringify(r); if (seen.has(k)) { dupes++; return false; } seen.add(k); return true; }); }
    const head = t.header ? (o.trim !== false ? t.rows[0].map(v => v.trim()) : t.rows[0]) : null;
    const out = await toCsv(head ? [head, ...body] : body, t.d);
    const did = [empties && `${plural(empties, 'empty row')}`, dupes && `${plural(dupes, 'repeated row')}`].filter(Boolean);
    const sub = (did.length ? `Removed ${did.join(' and ')}.` : 'No rows needed removing.') + (trimmed ? ` Trimmed spaces in ${plural(trimmed, 'cell')}.` : '');
    return { headline: did.length || trimmed ? 'Tidied' : 'It was already tidy', sub, table: { head: t.head, rows: body }, files: [csvFile(out, `${t.name}-tidy.csv`)], label: { save: 'Save the tidy CSV' } };
  },
});

// ── Duplicates ──
register({
  id: 'data-csv-dupes', cat: 'data', name: 'Find repeated rows in a spreadsheet', help: 'Shows which rows appear more than once', glyph: '2×',
  words: 'csv duplicate rows finder duplicates repeated same twice dedupe',
  input: CSV_INPUT, action: 'Find repeats',
  options: [...CSV_OPTS,
    { id: 'column', label: 'Only compare this column (leave empty for whole rows)', type: 'text', default: '', help: colHelp },
    { id: 'loose', label: 'Ignore capitals and extra spaces', type: 'check', default: true }],
  fits: csvFits(40),
  async run(c) {
    const t = await readTable(c), o = c.options;
    const ci = String(o.column || '').trim() ? col(t, o.column) : -1;
    const key = r => { const v = ci >= 0 ? [r[ci]] : r; return JSON.stringify(o.loose !== false ? v.map(s => s.trim().replace(/\s+/g, ' ').toLowerCase()) : v); };
    const groups = new Map();
    t.body.forEach((r, i) => { const k = key(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const rep = [...groups.values()].filter(g => g.length > 1);
    if (!rep.length) return { headline: 'No repeated rows', sub: ci >= 0 ? `Every value in “${t.head[ci]}” is different.` : 'Every row is different.' };
    const first = t.header ? 2 : 1;
    const rows = rep.map(g => [g.map(i => i + first).join(', '), String(g.length), ...t.body[g[0]]]);
    const extra = rep.reduce((s, g) => s + g.length - 1, 0);
    return {
      headline: `${plural(rep.length, 'row')} ${rep.length === 1 ? 'appears' : 'appear'} more than once`,
      sub: `${plural(extra, 'extra copy', 'extra copies')}. Row numbers are as in a spreadsheet${t.header ? ', with the column names in row 1' : ''}.`,
      table: { head: ['Rows', 'Times', ...t.head], rows },
      files: [csvFile(await toCsv([['Rows', 'Times', ...t.head], ...rows], t.d), `${t.name}-repeats.csv`)], label: { save: 'Save the list' },
    };
  },
});

// ── Missing values ──
const BLANKISH = /^(|na|n\/a|null|none|nan|-|—|\?)$/i;
register({
  id: 'data-csv-missing', cat: 'data', name: 'Find empty cells in a spreadsheet', help: 'Which columns have gaps, and where', glyph: '▢?',
  words: 'csv missing values report null empty blank cells gaps na',
  input: CSV_INPUT, action: 'Find the gaps',
  options: [...CSV_OPTS, { id: 'na', label: 'Count “N/A”, “null” and “-” as empty too', type: 'check', default: true }],
  fits: csvFits(40),
  async run(c) {
    const t = await readTable(c), o = c.options;
    const blank = v => o.na !== false ? BLANKISH.test(v.trim()) : v.trim() === '';
    const first = t.header ? 2 : 1;
    let total = 0;
    const rows = t.head.map((h, i) => {
      const where = []; let n = 0;
      t.body.forEach((r, k) => { if (blank(r[i])) { n++; if (where.length < 8) where.push(k + first); } });
      total += n;
      return [h, n.toLocaleString(), t.body.length ? `${Math.round(n / t.body.length * 100)}%` : '–', n ? where.join(', ') + (n > where.length ? ', …' : '') : '–'];
    });
    const fullRows = t.body.filter(r => !r.some(blank)).length;
    return {
      headline: total ? `${plural(total, 'empty cell')}` : 'No empty cells',
      sub: `${plural(fullRows, 'row')} of ${t.body.length.toLocaleString()} ${fullRows === 1 ? 'is' : 'are'} complete.`,
      table: { head: ['Column', 'Empty', 'Share', 'In rows'], rows },
    };
  },
});

// ── Split a column ──
register({
  id: 'data-csv-split-col', cat: 'data', name: 'Split a column in two', help: 'Like a full name into first and last name', glyph: '|→‖',
  words: 'csv column splitter split column separate text to columns delimiter first last name',
  verified: V_CSV,
  input: CSV_INPUT, showOptions: true, action: 'Split it',
  options: [
    { id: 'column', label: 'Which column to split', type: 'text', default: '', help: colHelp, required: true },
    { id: 'sep', label: 'Split at', type: 'select', default: 'space', choices: [
      { value: 'space', label: 'The first space' }, { value: 'lastspace', label: 'The last space' }, { value: 'comma', label: 'Every comma' },
      { value: 'dash', label: 'Every dash ( - )' }, { value: 'slash', label: 'Every slash ( / )' }, { value: 'at', label: 'The @ sign (emails)' }] },
    ...CSV_OPTS],
  async run(c) {
    const t = await readTable(c), o = c.options, i = col(t, o.column);
    const split = v => {
      const s = v.trim();
      switch (o.sep) {
        case 'lastspace': { const k = s.lastIndexOf(' '); return k < 0 ? [s] : [s.slice(0, k), s.slice(k + 1)]; }
        case 'comma': return s.split(',').map(x => x.trim());
        case 'dash': return s.split('-').map(x => x.trim());
        case 'slash': return s.split('/').map(x => x.trim());
        case 'at': { const k = s.indexOf('@'); return k < 0 ? [s] : [s.slice(0, k), s.slice(k + 1)]; }
        default: { const k = s.indexOf(' '); return k < 0 ? [s] : [s.slice(0, k), s.slice(k + 1)]; }
      }
    };
    const parts = t.body.map(r => split(r[i]));
    const n = parts.reduce((a, p) => Math.max(a, p.length), 2);
    const names = Array.from({ length: n }, (_, k) => `${t.head[i]} ${k + 1}`);
    const head = [...t.head.slice(0, i), ...names, ...t.head.slice(i + 1)];
    const body = t.body.map((r, k) => [...r.slice(0, i), ...Array.from({ length: n }, (_, j) => parts[k][j] ?? ''), ...r.slice(i + 1)]);
    const out = await toCsv(t.header ? [head, ...body] : body, t.d);
    return { headline: `Split “${t.head[i]}” into ${n} columns`, table: { head, rows: body }, files: [csvFile(out, `${t.name}-split.csv`)], label: { save: 'Save the new CSV' } };
  },
});

// ── Merge columns ──
register({
  id: 'data-csv-merge-col', cat: 'data', name: 'Join two columns into one', help: 'Like first and last name into a full name', glyph: '‖→|',
  words: 'csv column merger merge combine concatenate join columns',
  verified: V_CSV,
  input: CSV_INPUT, showOptions: true, action: 'Join them',
  options: [
    { id: 'a', label: 'First column', type: 'text', default: '', help: colHelp, required: true },
    { id: 'b', label: 'Second column', type: 'text', default: '', help: colHelp, required: true },
    { id: 'sep', label: 'Put between them', type: 'select', default: ' ', choices: [{ value: ' ', label: 'A space' }, { value: ', ', label: 'A comma and space' }, { value: '-', label: 'A dash' }, { value: '', label: 'Nothing' }] },
    { id: 'keep', label: 'Keep the two original columns too', type: 'check', default: false },
    ...CSV_OPTS],
  async run(c) {
    const t = await readTable(c), o = c.options, a = col(t, o.a), b = col(t, o.b);
    if (a === b) fail('Choose two different columns.');
    const name = `${t.head[a]} ${t.head[b]}`;
    const joined = r => [r[a], r[b]].map(s => s.trim()).filter(Boolean).join(o.sep ?? ' ');
    const at = Math.min(a, b);
    const mk = (r, v) => { const keep = o.keep ? r.slice() : r.filter((_, k) => k !== a && k !== b); keep.splice(o.keep ? at : at, 0, v); return keep; };
    const head = mk(t.head, name), body = t.body.map(r => mk(r, joined(r)));
    const out = await toCsv(t.header ? [head, ...body] : body, t.d);
    return { headline: `Joined into “${name}”`, table: { head, rows: body }, files: [csvFile(out, `${t.name}-joined.csv`)], label: { save: 'Save the new CSV' } };
  },
});

// ── Sort and filter ──
const cmp = (x, y) => { const a = toNum(x), b = toNum(y); if (!Number.isNaN(a) && !Number.isNaN(b)) return a - b; if (x.trim() === '' && y.trim() !== '') return 1; if (y.trim() === '' && x.trim() !== '') return -1; return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }); };
register({
  id: 'data-csv-sort', cat: 'data', name: 'Sort or filter a spreadsheet', help: 'Put rows in order, or keep only the ones you want', glyph: 'A→Z',
  words: 'csv sort filter order rows ascending descending search contains equals where',
  verified: V_CSV,
  input: CSV_INPUT, showOptions: true, action: 'Sort and filter',
  options: [
    { id: 'sort', label: 'Sort by this column (leave empty to keep the order)', type: 'text', default: '', help: colHelp },
    { id: 'order', label: 'Order', type: 'select', default: 'asc', choices: [{ value: 'asc', label: 'Smallest first (A to Z, 1 to 9)' }, { value: 'desc', label: 'Largest first (Z to A, 9 to 1)' }] },
    { id: 'fcol', label: 'Only keep rows where this column…', type: 'text', default: '', help: 'Leave empty to keep every row. ' + colHelp },
    { id: 'op', label: '…', type: 'select', default: 'contains', choices: [
      { value: 'contains', label: 'contains' }, { value: 'equals', label: 'is exactly' }, { value: 'not', label: 'does not contain' },
      { value: 'gt', label: 'is more than' }, { value: 'lt', label: 'is less than' }, { value: 'empty', label: 'is empty' }, { value: 'filled', label: 'is not empty' }] },
    { id: 'value', label: 'This word or number', type: 'text', default: '' },
    ...CSV_OPTS],
  async run(c) {
    const t = await readTable(c), o = c.options;
    let body = t.body.slice();
    if (String(o.fcol || '').trim()) {
      const i = col(t, o.fcol), v = String(o.value ?? '').trim().toLowerCase(), nv = toNum(v);
      if (['gt', 'lt'].includes(o.op) && Number.isNaN(nv)) fail('Type a number to compare with.');
      const keep = {
        contains: s => s.toLowerCase().includes(v), equals: s => s.trim().toLowerCase() === v, not: s => !s.toLowerCase().includes(v),
        gt: s => toNum(s) > nv, lt: s => toNum(s) < nv, empty: s => s.trim() === '', filled: s => s.trim() !== '',
      }[o.op] || (s => s.toLowerCase().includes(v));
      body = body.filter(r => keep(r[i]));
    }
    let sortedBy = '';
    if (String(o.sort || '').trim()) {
      const i = col(t, o.sort), dir = o.order === 'desc' ? -1 : 1;
      body = body.map((r, k) => [r, k]).sort((x, y) => (cmp(x[0][i], y[0][i]) * dir) || x[1] - y[1]).map(x => x[0]);
      sortedBy = ` Sorted by “${t.head[i]}”, ${o.order === 'desc' ? 'largest' : 'smallest'} first.`;
    }
    if (!String(o.sort || '').trim() && !String(o.fcol || '').trim()) fail('Choose a column to sort by, or a column to filter on.');
    const out = await toCsv(t.header ? [t.rows[0], ...body] : body, t.d);
    return { headline: `${plural(body.length, 'row')} of ${t.body.length.toLocaleString()}`, sub: sortedBy.trim() || undefined, table: { head: t.head, rows: body }, files: [csvFile(out, `${t.name}-sorted.csv`)], label: { save: 'Save these rows' } };
  },
});

// ── Charts ──
const xml = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function niceTicks(lo, hi, n = 5) {
  if (lo === hi) { hi = lo + 1; }
  const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => span / s <= n) || mag * 10;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
  for (let v = a; v <= b + step / 2; v += step) out.push(+v.toPrecision(12));
  return out;
}
function chartSvg(labels, values, { kind = 'bar', title = '', yName = '' } = {}) {
  const W = 900, H = 520, L = 90, R = 30, T = 60, B = 120, pw = W - L - R, ph = H - T - B;
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const ticks = niceTicks(lo, hi), y0 = ticks[0], y1 = ticks.at(-1);
  const y = v => T + ph - (v - y0) / (y1 - y0) * ph;
  const n = values.length, slot = pw / n;
  const showEvery = Math.ceil(n / 30);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${xml(title)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif">`;
  s += `<rect width="${W}" height="${H}" fill="#fff"/>`;
  s += `<text x="${W / 2}" y="34" text-anchor="middle" font-size="24" font-weight="700" fill="#1a1a1a">${xml(title)}</text>`;
  for (const v of ticks) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#777' : '#e3e3e3'}"/><text x="${L - 10}" y="${y(v) + 6}" text-anchor="end" font-size="16" fill="#444">${xml(fmt(v))}</text>`;
  if (yName) s += `<text transform="translate(22 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="16" fill="#444">${xml(yName)}</text>`;
  if (kind === 'line') {
    const pts = values.map((v, i) => `${(L + slot * (i + 0.5)).toFixed(1)},${y(v).toFixed(1)}`);
    s += `<polyline points="${pts.join(' ')}" fill="none" stroke="#1F5F8B" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (n <= 60) s += pts.map(p => `<circle cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="5" fill="#1F5F8B"/>`).join('');
  } else {
    const bw = Math.max(1, slot * 0.72);
    values.forEach((v, i) => { const top = Math.min(y(v), y(0)), h = Math.abs(y(v) - y(0)); s += `<rect x="${(L + slot * i + (slot - bw) / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}" fill="#1F5F8B" rx="2"><title>${xml(labels[i])}: ${xml(fmt(v))}</title></rect>`; });
  }
  labels.forEach((lab, i) => { if (i % showEvery) return; const x = L + slot * (i + 0.5); s += `<text transform="translate(${x.toFixed(1)} ${T + ph + 18}) rotate(${n > 8 ? -40 : 0})" text-anchor="${n > 8 ? 'end' : 'middle'}" font-size="15" fill="#333">${xml(truncate(String(lab), 18))}</text>`; });
  return s + '</svg>';
}
async function svgToPng(svg, scale = 2) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = canvas(900 * scale, 520 * scale), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return toBlob(c, 'image/png');
}
register({
  id: 'data-csv-chart', cat: 'data', name: 'Make a chart from a spreadsheet', help: 'A bar or line chart of one column', glyph: '▁▃▇',
  words: 'csv chart graph plot bar chart line chart visualize png svg',
  input: CSV_INPUT, action: 'Make the chart',
  options: [
    { id: 'kind', label: 'Kind of chart', type: 'choice', default: 'bar', choices: [{ value: 'bar', label: 'Bars', help: 'For comparing things' }, { value: 'line', label: 'A line', help: 'For changes over time' }] },
    { id: 'value', label: 'Column with the numbers', type: 'text', default: '', help: 'Leave empty to use the first column of numbers. ' + colHelp },
    { id: 'label', label: 'Column with the names', type: 'text', default: '', help: 'Leave empty to use the first column of words.' },
    { id: 'sum', label: 'Add up rows with the same name', type: 'check', default: true },
    ...CSV_OPTS],
  fits: csvFits(50), title: () => 'Make a chart from it',
  async run(c) {
    const t = await readTable(c), o = c.options;
    if (!t.body.length) fail('This table has no rows to draw.');
    const types = t.head.map((_, i) => colType(t.body.map(r => r[i])));
    const vi = String(o.value || '').trim() ? col(t, o.value) : types.findIndex(isNumericType);
    if (vi < 0) fail('We couldn’t find a column of numbers to draw. Type which column holds the numbers.');
    let li = String(o.label || '').trim() ? col(t, o.label) : types.findIndex((ty, i) => i !== vi && !isNumericType(ty));
    if (li < 0) li = types.findIndex((_, i) => i !== vi);
    let labels = [], values = [];
    if (o.sum !== false && li >= 0) {
      const m = new Map();
      for (const r of t.body) { const v = toNum(r[vi]); if (Number.isNaN(v)) continue; const k = r[li].trim() || '(empty)'; m.set(k, (m.get(k) || 0) + v); }
      labels = [...m.keys()]; values = [...m.values()];
    } else {
      t.body.forEach((r, k) => { const v = toNum(r[vi]); if (!Number.isNaN(v)) { labels.push(li >= 0 ? r[li] : String(k + 1)); values.push(v); } });
    }
    if (!values.length) fail(`The column “${t.head[vi]}” has no numbers in it.`);
    const max = o.kind === 'line' ? 2000 : 60, cut = values.length > max;
    if (cut) { labels = labels.slice(0, max); values = values.slice(0, max); }
    const title = li >= 0 ? `${t.head[vi]} by ${t.head[li]}` : t.head[vi];
    const svg = chartSvg(labels, values, { kind: o.kind, title, yName: t.head[vi] });
    const png = await svgToPng(svg);
    return {
      headline: o.kind === 'line' ? 'Your line chart' : 'Your bar chart',
      sub: cut ? `Showing the first ${max} of ${plural(values.length, 'value')}.` : `${plural(values.length, o.kind === 'line' ? 'point' : 'bar')}.`,
      html: svg.replace('<svg ', '<svg class="ui-figure" '),
      files: [{ blob: png, name: `${t.name === 'table' ? 'chart' : t.name + '-chart'}.png` }, { blob: textBlob(svg, 'image/svg+xml'), name: `${t.name === 'table' ? 'chart' : t.name + '-chart'}.svg` }],
      label: { save: 'Save the chart' },
    };
  },
});

// ── Validate ──
function unclosedQuote(text, d) {
  let q = false, line = 1, openLine = 0, atStart = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') i++; else q = false; }
      else if (ch === '\n') line++;
      continue;
    }
    if (ch === '"' && atStart) { q = true; openLine = line; atStart = false; continue; }
    if (ch === '\n') line++;
    atStart = ch === d || ch === '\n' || ch === '\r';
  }
  return q ? openLine : 0;
}
register({
  id: 'data-csv-check', cat: 'data', name: 'Check a spreadsheet file for problems', help: 'Rows with missing cells, broken quotes and more', glyph: 'CSV✓',
  words: 'csv validator validate lint check errors malformed broken quotes column count',
  verified: V_CSV_READ,
  input: CSV_INPUT, options: CSV_OPTS, action: 'Check it',
  fits: csvFits(45),
  async run(c) {
    const t = await readTable(c);
    const probs = [];
    const q = unclosedQuote(t.text, t.d);
    if (q) probs.push([`Line ${q}`, 'A quote mark opens here and is never closed, so everything after it is read as one cell. Add the closing ".']);
    if (t.header) {
      t.rows[0].forEach((h, i) => { if (!h.trim()) probs.push(['Row 1', `Column ${i + 1} has no name.`]); });
      const seen = new Map(); t.rows[0].forEach((h, i) => { const k = h.trim().toLowerCase(); if (k && seen.has(k)) probs.push(['Row 1', `Two columns are both called “${h.trim()}” (columns ${seen.get(k) + 1} and ${i + 1}).`]); seen.set(k, i); });
    }
    const raw = await parseCsv(t.text, t.d), want = raw[0]?.length || 0, first = 1;
    while (raw.length > 1 && raw.at(-1).every(v => !v.trim())) raw.pop();
    raw.forEach((r, k) => {
      if (r.length === 1 && r[0] === '' ) probs.push([`Row ${k + first}`, 'This row is empty.']);
      else if (r.length !== want) probs.push([`Row ${k + first}`, `Has ${plural(r.length, 'cell')}, but the first row has ${want}.`]);
    });
    const types = t.head.map((_, i) => colType(t.body.map(r => r[i])));
    types.forEach((ty, i) => {
      if (ty !== 'Mostly numbers') return;
      t.body.forEach((r, k) => { const v = r[i].trim(); if (v && !isNum(v) && probs.length < 500) probs.push([`Row ${k + (t.header ? 2 : 1)}`, `In “${t.head[i]}”, “${truncate(v, 30)}” isn’t a number like the rest.`]); });
    });
    const spaced = t.body.reduce((s, r) => s + r.filter(v => v !== v.trim()).length, 0);
    if (spaced) probs.push(['Everywhere', `${plural(spaced, 'cell')} ${spaced === 1 ? 'starts or ends' : 'start or end'} with spaces. “Tidy up a spreadsheet” can remove them.`]);
    return probs.length
      ? { headline: `${plural(probs.length, 'problem')} found`, sub: `${plural(t.body.length, 'row')} checked.`, table: { head: ['Where', 'What’s wrong'], rows: probs } }
      : { headline: 'No problems found', sub: `${plural(t.body.length, 'row')} and ${plural(t.width, 'column')}, all the same shape.` };
  },
});

// ── Format ──
register({
  id: 'data-csv-format', cat: 'data', name: 'Lay out a spreadsheet file neatly', help: 'Clean CSV, lined-up columns, or a table for notes', glyph: 'CSV',
  words: 'csv formatter format beautify align columns markdown table pretty print normalize quotes',
  verified: V_CSV,
  input: CSV_INPUT, action: 'Lay it out',
  options: [
    { id: 'layout', label: 'Layout', type: 'choice', default: 'csv', choices: [
      { value: 'csv', label: 'Standard CSV', help: 'Quotes only where needed' }, { value: 'aligned', label: 'Columns lined up', help: 'Easy to read as plain text' },
      { value: 'markdown', label: 'A table for notes (Markdown)' }] },
    { id: 'crlf', label: 'Windows line endings', type: 'check', default: true },
    ...CSV_OPTS],
  fits: csvFits(30),
  async run(c) {
    const t = await readTable(c), o = c.options, all = withHead(t);
    let out, ext = 'csv';
    if (o.layout === 'aligned' || o.layout === 'markdown') {
      const w = t.head.map((_, i) => Math.min(60, Math.max(3, ...all.slice(0, 5000).map(r => (r[i] || '').length))));
      const cell = (s, i) => truncate(String(s).replace(/[\r\n]+/g, ' '), 60).padEnd(w[i]);
      if (o.layout === 'markdown') {
        const line = r => '| ' + r.map((s, i) => cell(String(s).replace(/\|/g, '\\|'), i)).join(' | ') + ' |';
        out = [line(t.head), '| ' + w.map(n => '-'.repeat(n)).join(' | ') + ' |', ...t.body.map(line)].join('\n');
        ext = 'md';
      } else { out = all.map(r => r.map(cell).join('  ').trimEnd()).join('\n'); ext = 'txt'; }
    } else out = await toCsv(all, t.d, o.crlf !== false);
    return { headline: 'Laid out', sub: `${plural(t.body.length, 'row')}.`, text: out, files: [{ blob: textBlob(out, ext === 'csv' ? 'text/csv' : 'text/plain'), name: `${t.name}-neat.${ext}` }] };
  },
});

// ── Delimiters ──
register({
  id: 'data-csv-delim', cat: 'data', name: 'Change commas to semicolons in a CSV', help: 'Or tabs, or bars. For Excel in other countries', glyph: ',→;',
  words: 'csv delimiter converter separator comma semicolon tab pipe excel europe',
  verified: V_CSV,
  input: CSV_INPUT, action: 'Change it',
  options: [
    { id: 'to', label: 'Separate the columns with', type: 'select', default: 'swap', choices: [
      { value: 'swap', label: 'Semicolons (or commas, if it already uses semicolons)' }, { value: 'comma', label: 'Commas' }, { value: 'semicolon', label: 'Semicolons' }, { value: 'tab', label: 'Tabs' }, { value: 'pipe', label: 'Bars ( | )' }] },
    CSV_OPTS[0]],
  fits: csvFits(35),
  async run(c) {
    c.options.header = true;
    const t = await readTable(c), o = c.options;
    const to = o.to === 'swap' || !o.to ? (t.d === ';' ? ',' : ';') : DELIMS[o.to];
    const out = await toCsv(t.rows, to);
    return { headline: `Now separated by ${DELIM_NAME[to]}`, sub: `It was separated by ${DELIM_NAME[t.d]}.`, text: out, files: [csvFile(out, `${t.name}${to === '\t' ? '.tsv' : '.csv'}`)] };
  },
});

register({
  id: 'data-csv-tsv', cat: 'data', name: 'Turn CSV into TSV (or back)', help: 'Tab-separated for pasting into spreadsheets', glyph: 'TSV',
  words: 'csv to tsv tsv to csv tab separated values convert',
  verified: V_CSV,
  input: { ...CSV_INPUT, accept: '.csv,.tsv,.txt' }, action: 'Turn it',
  fits: items => isCsv(items) ? (/\.tsv$/i.test(items[0].name) ? 50 : 30) : 0,
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste a table, or choose a CSV or TSV file.');
    const d = guessDelim(text, c.items?.[0]?.name), to = d === '\t' ? ',' : '\t';
    const out = await toCsv(await parseCsv(text, d), to);
    return { headline: to === '\t' ? 'Now separated by tabs (TSV)' : 'Now separated by commas (CSV)', text: out, files: [csvFile(out, `${nameOf(c)}.${to === '\t' ? 'tsv' : 'csv'}`)] };
  },
});

// ── CSV ⇄ JSON ──
const typed = (v, numbers, nulls) => {
  if (nulls && v.trim() === '') return null;
  if (numbers) {
    const s = v.trim();
    if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(s) && Number.isFinite(+s) && (Number.isSafeInteger(+s) || s.includes('.') || /e/i.test(s))) return +s;
    if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  }
  return v;
};
register({
  id: 'data-csv-json', cat: 'data', name: 'Turn a spreadsheet into JSON', help: 'For apps and programs that read JSON', glyph: '▦→{}',
  words: 'csv to json convert spreadsheet json array objects',
  verified: V_CSV_READ,
  input: CSV_INPUT, action: 'Turn it into JSON',
  options: [
    { id: 'shape', label: 'Shape', type: 'choice', default: 'objects', choices: [{ value: 'objects', label: 'A list of records', help: '[{"name": "Ann", "age": 71}]' }, { value: 'arrays', label: 'A list of rows', help: '[["Ann", 71]]' }] },
    { id: 'numbers', label: 'Write numbers and true/false without quotes', type: 'check', default: true },
    { id: 'nulls', label: 'Write empty cells as null', type: 'check', default: false },
    ...CSV_OPTS],
  fits: csvFits(70), title: () => 'Turn it into JSON',
  async run(c) {
    const t = await readTable(c), o = c.options, ty = v => typed(v, o.numbers !== false, !!o.nulls);
    let data;
    if (o.shape === 'arrays') data = withHead(t).map((r, k) => k === 0 && t.header ? r : r.map(ty));
    else {
      const keys = []; const seen = new Map();
      for (const h of t.head) { const n = (seen.get(h) || 0) + 1; seen.set(h, n); keys.push(n > 1 ? `${h} ${n}` : h); }
      data = t.body.map(r => Object.fromEntries(keys.map((k, i) => [k, ty(r[i])])));
    }
    const out = JSON.stringify(data, null, 2);
    return { headline: `${plural(t.body.length, 'record')} in JSON`, text: out, view: 'json', files: [{ blob: textBlob(out, 'application/json'), name: `${t.name}.json` }] };
  },
});

// JSON value → table. Nested objects become "a.b" columns; lists of plain values are joined with "; ".
function jsonRows(data) {
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const arr = Object.values(data).filter(Array.isArray);
    if (arr.length === 1 && Object.keys(data).length <= 3 && arr[0].length && typeof arr[0][0] === 'object') data = arr[0];
    else data = [data];
  }
  if (!Array.isArray(data)) data = [data];
  if (data.every(Array.isArray)) { const w = Math.max(0, ...data.map(r => r.length)); return { head: Array.from({ length: w }, (_, i) => `Column ${i + 1}`), rows: data.map(r => Array.from({ length: w }, (_, i) => cellOf(r[i]))), plain: true }; }
  if (!data.some(v => v && typeof v === 'object')) return { head: ['value'], rows: data.map(v => [cellOf(v)]) };
  const head = [], idx = new Map();
  const flat = data.map(v => { const o = {}; flatten(v && typeof v === 'object' ? v : { value: v }, '', o, true); for (const k of Object.keys(o)) if (!idx.has(k)) { idx.set(k, head.length); head.push(k); } return o; });
  return { head, rows: flat.map(o => head.map(k => k in o ? cellOf(o[k]) : '')) };
}
const cellOf = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
function flatten(v, pre, out, forTable = false) {
  if (v && typeof v === 'object' && !(forTable && Array.isArray(v))) {
    const ks = Object.keys(v);
    if (!ks.length && pre) { out[pre] = v; return out; }
    for (const k of ks) flatten(v[k], pre ? `${pre}.${k}` : k, out, forTable);
  } else if (forTable && Array.isArray(v)) out[pre] = v.every(x => x == null || typeof x !== 'object') ? v.join('; ') : JSON.stringify(v);
  else out[pre] = v;
  return out;
}

register({
  id: 'data-json-csv', cat: 'data', name: 'Turn JSON into a spreadsheet (CSV)', help: 'Opens in Excel, Numbers or Google Sheets', glyph: '{}→▦',
  words: 'json to csv convert spreadsheet excel flatten table',
  verified: V_CSV,
  input: { type: 'text', label: 'Paste your JSON, or choose a JSON file', accept: '.json,application/json,.txt', placeholder: '[{"name": "Ann", "age": 71}]' }, action: 'Turn it into CSV',
  fits: items => isJsonItem(items) ? 60 : 0, title: () => 'Turn it into a spreadsheet (CSV)',
  async run(c) {
    const data = await readJson(c);
    const t = jsonRows(data);
    const out = await toCsv(t.plain ? t.rows : [t.head, ...t.rows], ',');
    return { headline: `${plural(t.rows.length, 'row')}, ${plural(t.head.length, 'column')}`, table: t, files: [csvFile(out, `${nameOf(c) === 'table' ? 'data' : nameOf(c)}.csv`)], label: { save: 'Save the CSV' } };
  },
});

// ── SQL ──
const SQL_RESERVED = new Set('all and as by case check column constraint create date default delete desc distinct drop else end exists from group having in index insert into is join key like limit not null offset on or order primary references select set table time timestamp to union unique update user values when where with'.split(' '));
const sqlId = s => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !SQL_RESERVED.has(s.toLowerCase()) ? s : `"${String(s).replace(/"/g, '""')}"`;
const sqlVal = v => v == null || v === '' ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : `'${String(v).replace(/'/g, "''")}'`;
function sqlFrom(table, head, rows, create) {
  const types = head.map((_, i) => {
    const vs = rows.map(r => r[i]).filter(v => v != null && v !== '');
    if (!vs.length) return 'TEXT';
    if (vs.every(v => typeof v === 'boolean')) return 'BOOLEAN';
    if (vs.every(v => typeof v === 'number')) return vs.every(Number.isInteger) ? 'INTEGER' : 'REAL';
    return 'TEXT';
  });
  const name = sqlId(table), cols = head.map(sqlId).join(', ');
  const out = [];
  if (create) out.push(`CREATE TABLE ${name} (\n${head.map((h, i) => `  ${sqlId(h)} ${types[i]}`).join(',\n')}\n);`, '');
  for (const r of rows) out.push(`INSERT INTO ${name} (${cols}) VALUES (${r.map(sqlVal).join(', ')});`);
  return out.join('\n') + '\n';
}
const tableName = s => String(s || '').trim().toLowerCase() === 'table' ? 'my_table' : (String(s || '').trim().replace(/\W+/g, '_').replace(/^(\d)/, 't_$1').replace(/^_+|_+$/g, '') || 'my_table').toLowerCase();
const SQL_OPTS = [{ id: 'table', label: 'Table name', type: 'text', default: '', placeholder: 'Uses the file name' }, { id: 'create', label: 'Start with CREATE TABLE', type: 'check', default: true }];
register({
  id: 'data-csv-sql', cat: 'data', name: 'Turn a spreadsheet into SQL', help: 'INSERT lines to load it into a database', glyph: 'SQL',
  words: 'csv to sql insert statements create table database mysql postgres sqlite',
  verified: V_CSV_READ,
  input: CSV_INPUT, action: 'Make the SQL', options: [...SQL_OPTS, ...CSV_OPTS],
  fits: csvFits(30),
  async run(c) {
    const t = await readTable(c), o = c.options;
    const types = t.head.map((_, i) => colType(t.body.map(r => r[i])));
    const rows = t.body.map(r => r.map((v, i) => v.trim() === '' ? null : isNumericType(types[i]) && types[i] !== 'Mostly numbers' ? toNum(v) : types[i] === 'Yes / no' && /^(true|false)$/i.test(v.trim()) ? /^true$/i.test(v.trim()) : v));
    const name = tableName(o.table || t.name);
    const out = sqlFrom(name, t.head, rows, o.create !== false);
    return { headline: `${plural(rows.length, 'row')} for table “${name}”`, text: out, files: [{ blob: textBlob(out, 'application/sql'), name: `${name}.sql` }] };
  },
});

// ── Mock data ──
const FIRST = ['Ann', 'Bob', 'Carol', 'David', 'Emma', 'Frank', 'Grace', 'Harry', 'Irene', 'Jack', 'Karen', 'Leo', 'Mary', 'Nina', 'Oscar', 'Peggy', 'Raj', 'Sara', 'Tom', 'Uma', 'Victor', 'Wendy', 'Yusuf', 'Zoe', 'Ahmed', 'Mei', 'Lucia', 'Sean', 'Priya', 'Olu'];
const LAST = ['Smith', 'Jones', 'Taylor', 'Brown', 'Williams', 'Wilson', 'Johnson', 'Davies', 'Patel', 'Wright', 'Khan', 'Garcia', 'Murphy', 'Chen', 'Walker', 'Okafor', 'Nguyen', 'Kowalski', 'Rossi', 'Andersen'];
const CITY = ['Leeds', 'York', 'Bath', 'Bristol', 'Glasgow', 'Cardiff', 'Belfast', 'Dublin', 'Boston', 'Denver', 'Austin', 'Toronto', 'Sydney', 'Auckland', 'Cork', 'Oxford'];
const STREET = ['High Street', 'Station Road', 'Church Lane', 'Park Avenue', 'Mill Road', 'Victoria Street', 'Oak Drive', 'Elm Close', 'Green Lane', 'Main Street'];
const PRODUCT = ['Tea', 'Coffee', 'Notebook', 'Pen', 'Umbrella', 'Scarf', 'Mug', 'Lamp', 'Chair', 'Blanket', 'Kettle', 'Gloves', 'Teapot', 'Clock', 'Candle'];
const pickR = a => a[Math.floor(Math.random() * a.length)];
const rnd = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const day = () => new Date(Date.UTC(rnd(2018, 2026), rnd(0, 11), rnd(1, 28))).toISOString().slice(0, 10);
function mock(kind, n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    if (kind === 'products') { const p = pickR(PRODUCT); out.push({ id: i, product: `${p} ${pickR(['Classic', 'Deluxe', 'Mini', 'Large', 'Blue', 'Green'])}`, price: +(rnd(199, 9999) / 100).toFixed(2), in_stock: Math.random() > 0.2, stock: rnd(0, 500), added: day() }); }
    else if (kind === 'orders') out.push({ order: 1000 + i, customer: `${pickR(FIRST)} ${pickR(LAST)}`, product: pickR(PRODUCT), quantity: rnd(1, 9), total: +(rnd(250, 25000) / 100).toFixed(2), date: day(), paid: Math.random() > 0.15 });
    else { const f = pickR(FIRST), l = pickR(LAST); out.push({ id: i, first_name: f, last_name: l, email: `${f}.${l}${rnd(1, 99)}@example.com`.toLowerCase(), age: rnd(18, 95), city: pickR(CITY), address: `${rnd(1, 220)} ${pickR(STREET)}`, joined: day() }); }
  }
  return out;
}
const MOCK_OPTS = [
  { id: 'kind', label: 'What kind of data', type: 'choice', default: 'people', choices: [{ value: 'people', label: 'People', help: 'Names, emails, ages, cities' }, { value: 'orders', label: 'Orders', help: 'Customers, products, totals' }, { value: 'products', label: 'Products', help: 'Names, prices, stock' }] },
  { id: 'n', label: 'How many rows', type: 'number', default: 20, min: 1, max: 10000 },
];
const mockCount = n => { const k = Math.round(Number(n)); if (!Number.isFinite(k) || k < 1) fail('Type how many rows you want, from 1 to 10,000.'); return Math.min(k, 10000); };
register({
  id: 'data-csv-mock', cat: 'data', name: 'Make a sample spreadsheet', help: 'Made-up rows for testing or practice', glyph: '▦?',
  words: 'mock csv generator fake data sample test data dummy random rows',
  verified: V_CSV,
  input: { type: 'none' }, live: true, options: MOCK_OPTS,
  async run({ options }) {
    const data = mock(options.kind, mockCount(options.n)), head = Object.keys(data[0]);
    const rows = data.map(o => head.map(k => String(o[k])));
    const out = await toCsv([head, ...rows]);
    return { headline: `${plural(rows.length, 'made-up row')}`, sub: 'All names and emails are invented.', table: { head, rows }, files: [csvFile(out, `sample-${options.kind}.csv`)], label: { save: 'Save the CSV' } };
  },
});

// ══ JSON ══

const isJsonItem = items => items.length === 1 && (items[0].kind === 'json' || (items[0].pasted && /^\s*[{[]/.test(items[0].text || '')));
const JSON_INPUT = { type: 'text', label: 'Paste your JSON, or choose a JSON file', accept: '.json,application/json,.txt,.geojson', placeholder: '{"name": "Ann", "age": 71}' };

// Where the JSON went wrong, in plain words, with line and column.
function jsonProblem(text, bytes, pos) {
  const before = dec(bytes.subarray(0, pos));
  const lines = before.split('\n'), line = lines.length, column = lines.at(-1).length + 1;
  const rest = dec(bytes.subarray(pos)), c = rest[0];
  const prev = before.replace(/\s+$/, '').at(-1);
  let why;
  if (pos >= bytes.length) why = before.trim() ? 'The JSON stops too early. Something is missing at the end, often a closing } or ] or a quote.' : 'There is no JSON here yet.';
  else if ((c === '}' || c === ']') && prev === ',') why = `There is an extra comma before this ${c}. Remove the comma.`;
  else if (c === "'") why = 'Text must be in double quotes ("like this"), not single quotes.';
  else if (c === '/' && (rest[1] === '/' || rest[1] === '*')) why = 'JSON can’t have comments. Remove the comment.';
  else if ((prev === '{' || prev === ',') && /[A-Za-z_$]/.test(c) && /^[\w$]+\s*:/.test(rest)) why = 'Names must be in double quotes, like "name": …';
  else if (c === '"' || /[\d\-tfn[{]/.test(c)) why = /[}\]"\de]/.test(prev || '') || /true|false|null$/.test(before.trimEnd()) ? 'A comma is missing before this.' : `Something unexpected: ${JSON.stringify(c)}.`;
  else if (c === '\n' || c === '\r' || c === '\t') why = 'A line break or tab inside quotes isn’t allowed. Write \\n (or \\t) instead.';
  else if (c.charCodeAt(0) < 32) why = 'An invisible control character is inside quotes. Remove it.';
  else if (before.endsWith('\\') || /\\[^"\\/bfnrtu]?$/.test(before + c)) why = 'A backslash (\\) inside quotes must be written as \\\\.';
  else if (prev === ':' || prev === '[' || prev === ',' || !prev) why = `A value should be here: a number, "text", true, false, null, { } or [ ]. Found ${JSON.stringify(c)}.`;
  else why = `Something unexpected: ${JSON.stringify(c)}.`;
  const src = text.split('\n')[line - 1] ?? '';
  const from = Math.max(0, column - 40), shown = src.slice(from, from + 80).replace(/\t/g, ' ');
  return { line, column, why, snippet: `${shown}\n${' '.repeat(Math.max(0, column - 1 - from))}^` };
}
async function checkJson(text) {
  const core = await api(), b = enc(text);
  const r = Number(core.jsonCheck(b));
  return r === 0 ? null : jsonProblem(text, b, r - 1);
}
async function readJson(c) {
  const text = await getText(c);
  if (!text.trim()) fail('Paste some JSON, or choose a JSON file.');
  const p = await checkJson(text);
  if (p) fail(`This JSON has a mistake on line ${p.line}, column ${p.column}. ${p.why}`);
  try { return JSON.parse(text.replace(/^﻿/, '')); } catch { fail('We couldn’t read this JSON. Check it with “Check JSON for mistakes”.'); }
}
const jsonFile = (s, name) => ({ blob: textBlob(s, 'application/json'), name });
const jsonName = c => nameOf(c) === 'table' ? 'data' : nameOf(c);

register({
  id: 'data-json-pretty', cat: 'data', name: 'Make JSON easy to read', help: 'One item per line, neatly indented', glyph: '{ }',
  words: 'json formatter pretty print beautify indent format json viewer',
  verified: V_PRETTY,
  input: JSON_INPUT, action: 'Lay it out',
  options: [{ id: 'indent', label: 'Indent', type: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '0', label: 'Tabs' }] }],
  fits: items => isJsonItem(items) ? 85 : 0, title: () => 'Make it easy to read',
  async run(c) {
    const text = (await getText(c));
    if (!text.trim()) fail('Paste some JSON, or choose a JSON file.');
    const p = await checkJson(text);
    if (p) fail(`This JSON has a mistake on line ${p.line}, column ${p.column}. ${p.why}`);
    const out = dec((await api()).jsonPretty(enc(text.replace(/^﻿/, '')), Number(c.options.indent ?? 2)));
    return { headline: 'Laid out', sub: `${plural(out.split('\n').length, 'line')}.`, text: out, view: 'json', files: [jsonFile(out, `${jsonName(c)}-pretty.json`)] };
  },
});

register({
  id: 'data-json-min', cat: 'data', name: 'Make JSON smaller (minify)', help: 'Removes spaces and line breaks', glyph: '{}',
  words: 'json minifier minify compress compact uglify one line',
  verified: V_MIN,
  input: JSON_INPUT, action: 'Make it smaller',
  fits: items => isJsonItem(items) ? 45 : 0,
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste some JSON, or choose a JSON file.');
    const p = await checkJson(text);
    if (p) fail(`This JSON has a mistake on line ${p.line}, column ${p.column}. ${p.why}`);
    const before = enc(text).length, out = dec((await api()).jsonMinify(enc(text.replace(/^﻿/, ''))));
    return { headline: 'Made smaller', compare: { before, after: enc(out).length }, text: out, files: [jsonFile(out, `${jsonName(c)}.min.json`)] };
  },
});

register({
  id: 'data-json-check', cat: 'data', name: 'Check JSON for mistakes', help: 'Says what is wrong and where', glyph: '{✓}',
  words: 'json validator validate lint linter syntax error check parse',
  verified: V_CHECK,
  input: JSON_INPUT, action: 'Check it',
  fits: items => isJsonItem(items) ? 70 : 0,
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste some JSON, or choose a JSON file.');
    const p = await checkJson(text);
    if (!p) {
      const v = JSON.parse(text.replace(/^﻿/, ''));
      const what = Array.isArray(v) ? `a list of ${plural(v.length, 'item')}` : v && typeof v === 'object' ? `a record with ${plural(Object.keys(v).length, 'field')}` : 'a single value';
      return { headline: 'This JSON is correct', sub: `It holds ${what}.` };
    }
    return { headline: `Mistake on line ${p.line}, column ${p.column}`, sub: p.why, text: p.snippet };
  },
});

// Tree as indented rows
function treeRows(v, max = 5000) {
  const rows = [];
  const kind = x => Array.isArray(x) ? `list of ${plural(x.length, 'item')}` : x && typeof x === 'object' ? `${plural(Object.keys(x).length, 'field')}` : null;
  const walk = (x, key, depth) => {
    if (rows.length >= max) return;
    const k = kind(x);
    rows.push([NB.repeat(depth * 2) + key, k ?? (typeof x === 'string' ? `“${truncate(x, 80)}”` : String(x))]);
    if (k) for (const [kk, vv] of Object.entries(x)) walk(vv, Array.isArray(x) ? `${+kk + 1}.` : kk, depth + 1);
  };
  walk(v, '(top)', 0);
  return rows;
}
register({
  id: 'data-json-view', cat: 'data', name: 'Look through a JSON file', help: 'Every field on its own line, as a tree', glyph: '{⋯}',
  words: 'json viewer tree explorer browse inspect outline',
  verified: V_CHECK,
  input: JSON_INPUT, action: 'Show it',
  fits: items => isJsonItem(items) ? 80 : 0, title: () => 'Look through it as a tree',
  async run(c) {
    const v = await readJson(c), rows = treeRows(v);
    const outline = rows.map(([k, x]) => `${k.replace(new RegExp(NB, 'g'), ' ')}: ${x}`).join('\n');
    return { headline: Array.isArray(v) ? `A list of ${plural(v.length, 'item')}` : v && typeof v === 'object' ? `${plural(Object.keys(v).length, 'field')} at the top` : 'A single value', sub: rows.length >= 5000 ? 'Showing the first 5,000 lines.' : undefined, table: { head: ['Name', 'Value'], rows }, files: [{ blob: textBlob(outline), name: `${jsonName(c)}-outline.txt` }], label: { save: 'Save the outline' } };
  },
});

const sortDeep = v => Array.isArray(v) ? v.map(sortDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(k => [k, sortDeep(v[k])])) : v;
register({
  id: 'data-json-sort', cat: 'data', name: 'Sort the names in JSON A to Z', help: 'Same data, fields in alphabetical order', glyph: '{A→Z}',
  words: 'json sort keys alphabetical order normalize canonical',
  input: JSON_INPUT, action: 'Sort it',
  fits: items => isJsonItem(items) ? 30 : 0,
  async run(c) {
    const out = JSON.stringify(sortDeep(await readJson(c)), null, 2);
    return { headline: 'Sorted A to Z', text: out, view: 'json', files: [jsonFile(out, `${jsonName(c)}-sorted.json`)] };
  },
});

function unflatten(o) {
  const root = {};
  for (const [path, v] of Object.entries(o)) {
    const ks = path.split('.');
    let cur = root;
    ks.forEach((k, i) => {
      if (i === ks.length - 1) { cur[k] = v; return; }
      if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
      cur = cur[k];
    });
  }
  const fix = v => Array.isArray(v) ? v.map(fix) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)])) : v;
  return fix(root);
}
register({
  id: 'data-json-flatten', cat: 'data', name: 'Flatten JSON (or unflatten it)', help: 'Nested fields become “a.b.c” names, and back', glyph: '{.}',
  words: 'json flatten unflatten nested dot notation keys',
  input: JSON_INPUT, action: 'Do it',
  options: [{ id: 'dir', label: 'Which way', type: 'choice', default: 'auto', choices: [{ value: 'auto', label: 'Work it out for me' }, { value: 'flat', label: 'Flatten' }, { value: 'unflat', label: 'Unflatten' }] }],
  fits: items => isJsonItem(items) ? 25 : 0,
  async run(c) {
    const v = await readJson(c);
    const isFlat = v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => x === null || typeof x !== 'object' || (Array.isArray(x) && !x.length) || (!Array.isArray(x) && !Object.keys(x).length)) && Object.keys(v).some(k => k.includes('.'));
    const dir = c.options.dir === 'auto' || !c.options.dir ? (isFlat ? 'unflat' : 'flat') : c.options.dir;
    const res = dir === 'unflat' ? unflatten(v) : Array.isArray(v) ? v.map(x => x && typeof x === 'object' ? flatten(x, '', {}) : x) : flatten(v, '', {});
    const out = JSON.stringify(res, null, 2);
    return { headline: dir === 'unflat' ? 'Unflattened' : 'Flattened', text: out, view: 'json', files: [jsonFile(out, `${jsonName(c)}-${dir === 'unflat' ? 'nested' : 'flat'}.json`)] };
  },
});

register({
  id: 'data-json-escape', cat: 'data', name: 'Escape text for JSON (or unescape it)', help: 'Turns quotes and line breaks into \\" and \\n', glyph: '\\"',
  words: 'json escape unescape string quotes backslash stringify',
  input: { type: 'text', label: 'Type or paste your text', placeholder: 'He said "hello"' }, live: true,
  options: [{ id: 'dir', label: 'Which way', type: 'choice', default: 'escape', choices: [{ value: 'escape', label: 'Escape', help: 'Text → JSON string' }, { value: 'unescape', label: 'Unescape', help: 'JSON string → text' }] },
    { id: 'quotes', label: 'Put quotes around it', type: 'check', default: false }],
  verified: 'Proven for every character: escaping never leaves a bare quote, backslash or control character, and each escape reads back as the character it came from. Checked on thousands of random texts: escaping and then unescaping gives back exactly your text, and the result is always valid JSON. Any character written as \\uXXXX (emoji as a pair) reads back as that character, and a broken escape is kept just as you typed it.',
  async run({ text, options }) {
    if (!text) return { headline: 'Type something above' };
    const core = await api(), b = enc(text);
    if (options.dir === 'unescape') {
      if (Number(core.jsonUnqBad(b))) fail('This isn’t a valid JSON string. Check that every backslash is followed by ", \\, /, b, f, n, r, t or u.');
      return { headline: 'Unescaped', text: dec(core.jsonUnq(b)) };
    }
    const out = dec(core.jsonEscape(b));
    return { headline: 'Escaped', text: options.quotes ? `"${out}"` : out };
  },
});

// ── JSON diff ──
function diff(a, b, path, out) {
  if (out.length > 5000) return;
  const ta = Array.isArray(a) ? 'list' : a === null ? 'null' : typeof a, tb = Array.isArray(b) ? 'list' : b === null ? 'null' : typeof b;
  if (ta === 'object' && tb === 'object') {
    for (const k of Object.keys(a)) { const p = path + (/^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`); if (!(k in b)) out.push([p, 'Removed', short(a[k]), '']); else diff(a[k], b[k], p, out); }
    for (const k of Object.keys(b)) if (!(k in a)) out.push([path + (/^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`), 'Added', '', short(b[k])]);
  } else if (ta === 'list' && tb === 'list') {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = `${path}[${i}]`;
      if (i >= b.length) out.push([p, 'Removed', short(a[i]), '']); else if (i >= a.length) out.push([p, 'Added', '', short(b[i])]); else diff(a[i], b[i], p, out);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push([path, ta === tb ? 'Changed' : 'Changed kind', short(a), short(b)]);
}
const short = v => truncate(JSON.stringify(v) ?? '', 80);
register({
  id: 'data-json-diff', cat: 'data', name: 'Compare two JSON files', help: 'Shows what was added, removed or changed', glyph: '{≠}',
  words: 'json diff compare difference changes two files',
  input: { type: 'files', kinds: ['json', 'text'], multiple: true, accept: '.json,application/json', label: 'Choose two JSON files', noun: 'two JSON files' },
  fits: items => items.length === 2 && items.every(i => i.kind === 'json') ? 90 : 0,
  title: () => 'Compare the two files', helpFor: () => 'See what was added, removed or changed',
  async run({ items }) {
    if (items.length !== 2) fail('Choose exactly two JSON files to compare. Hold Ctrl (or ⌘ on a Mac) to pick the second one.');
    const [a, b] = await Promise.all(items.map(i => readJson({ items: [i], text: '' }).catch(e => fail(`${i.name}: ${e.message}`))));
    const out = []; diff(a, b, '$', out);
    if (!out.length) return { headline: 'They are the same', sub: `“${items[0].name}” and “${items[1].name}” hold the same data.` };
    const n = k => out.filter(r => r[1].startsWith(k)).length;
    return { headline: `${plural(out.length, 'difference')}`, sub: `${n('Added')} added, ${n('Removed')} removed, ${n('Changed')} changed. “Before” is ${items[0].name}.`, table: { head: ['Where', 'What', 'Before', 'After'], rows: out } };
  },
});

// ── JSONPath ──
function jsonPath(root, expr) {
  let s = expr.trim();
  if (!s.startsWith('$')) s = '$' + (s.startsWith('.') || s.startsWith('[') ? '' : '.') + s;
  let i = 1, nodes = [[root, '$']];
  const bad = () => fail(`We couldn’t understand the path at “${s.slice(i)}”. Paths look like $.store.book[0].title or $..price`);
  const kids = ([v, p]) => Array.isArray(v) ? v.map((x, k) => [x, `${p}[${k}]`]) : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => [x, `${p}.${k}`]) : [];
  const all = n => { const out = [n]; for (const k of kids(n)) out.push(...all(k)); return out; };
  const child = ([v, p], k) => v && typeof v === 'object' && k in v && !(Array.isArray(v) && !/^\d+$/.test(k)) ? [[v[k], Array.isArray(v) ? `${p}[${k}]` : `${p}.${k}`]] : [];
  const lit = t => { t = t.trim(); if (/^(['"]).*\1$/.test(t)) return t.slice(1, -1); if (t === 'true') return true; if (t === 'false') return false; if (t === 'null') return null; if (!Number.isNaN(+t) && t !== '') return +t; return undefined; };
  const get = (v, path) => { let cur = v; for (const k of path.split('.').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[k]; } return cur; };
  const test = (v, f) => {
    return f.split('||').some(or => or.split('&&').every(t => {
      const m = t.trim().match(/^@((?:\.[\w$-]+)*)\s*(==|!=|<=|>=|<|>|=~)?\s*(.*)$/);
      if (!m) bad();
      const x = get(v, m[1]);
      if (!m[2]) return x !== undefined;
      const y = lit(m[3]);
      switch (m[2]) { case '==': return x === y; case '!=': return x !== y; case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y; case '=~': return new RegExp(String(m[3]).trim().replace(/^\/|\/i?$/g, ''), /\/i$/.test(m[3].trim()) ? 'i' : '').test(String(x)); }
    }));
  };
  while (i < s.length) {
    if (s.startsWith('..', i)) {
      i += 2;
      const m = s.slice(i).match(/^(\*|[\w$-]+)/);
      nodes = nodes.flatMap(all);
      if (m) { i += m[0].length; nodes = m[1] === '*' ? nodes.flatMap(kids) : nodes.flatMap(n => child(n, m[1])); }
    } else if (s[i] === '.') {
      const m = s.slice(i + 1).match(/^(\*|[\w$-]+)/); if (!m) bad();
      i += 1 + m[0].length;
      nodes = m[1] === '*' ? nodes.flatMap(kids) : nodes.flatMap(n => child(n, m[1]));
    } else if (s[i] === '[') {
      let depth = 0, j = i;
      for (; j < s.length; j++) { if (s[j] === '[') depth++; else if (s[j] === ']' && --depth === 0) break; }
      if (j >= s.length) bad();
      const inner = s.slice(i + 1, j).trim(); i = j + 1;
      if (inner === '*') nodes = nodes.flatMap(kids);
      else if (inner.startsWith('?')) { const f = inner.replace(/^\?\s*\(?/, '').replace(/\)$/, ''); nodes = nodes.flatMap(kids).filter(([v]) => { try { return test(v, f); } catch (e) { throw e; } }); }
      else if (/^-?\d*:-?\d*(:\d+)?$/.test(inner)) {
        const [a, b, st] = inner.split(':');
        nodes = nodes.flatMap(([v, p]) => { if (!Array.isArray(v)) return []; const n = v.length, norm = (x, d) => x === '' || x == null ? d : +x < 0 ? Math.max(0, n + +x) : Math.min(n, +x); const out = []; for (let k = norm(a, 0); k < norm(b, n); k += +(st || 1)) out.push([v[k], `${p}[${k}]`]); return out; });
      } else {
        const parts = inner.split(',').map(x => x.trim());
        nodes = nodes.flatMap(n => parts.flatMap(x => { const k = /^(['"]).*\1$/.test(x) ? x.slice(1, -1) : /^-\d+$/.test(x) && Array.isArray(n[0]) ? String(n[0].length + +x) : x; if (!/^(['"]).*\1$/.test(x) && !/^-?\d+$/.test(x)) bad(); return child(n, k); }));
      }
    } else bad();
  }
  return nodes;
}
register({
  id: 'data-json-path', cat: 'data', name: 'Find values in JSON (JSONPath)', help: 'Type a path like $.people[*].name and see what matches', glyph: '$..',
  words: 'jsonpath tester query json path filter select expression',
  input: { ...JSON_INPUT }, live: true,
  options: [{ id: 'path', label: 'Path', type: 'text', default: '$.*', placeholder: '$.people[?(@.age > 60)].name', help: '$ is the top. .name picks a field, [0] the first item, [*] every item, .. searches all levels.' }],
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) return { headline: 'Paste some JSON above' };
    const v = await readJson({ ...c, text });
    const hits = jsonPath(v, c.options.path || '$');
    const out = JSON.stringify(hits.map(h => h[0]), null, 2);
    return { headline: hits.length ? `${plural(hits.length, 'match', 'matches')}` : 'Nothing matches', table: hits.length ? { head: ['Where', 'Value'], rows: hits.map(([x, p]) => [p, short(x)]) } : undefined, text: hits.length ? out : undefined };
  },
});

// ── TypeScript types and JSON Schema ──
const pascal = s => (String(s).replace(/[^A-Za-z0-9]+(.)?/g, (_, ch) => ch ? ch.toUpperCase() : '').replace(/^./, ch => ch.toUpperCase()) || 'Item').replace(/^(\d)/, '_$1');
const singular = s => /ies$/i.test(s) ? s.replace(/ies$/i, 'y') : /(ss|us)$/i.test(s) ? s : s.replace(/s$/i, '');
function tsFrom(value, rootName = 'Root') {
  const decls = [], used = new Set();
  const uniq = n => { let k = n, i = 2; while (used.has(k)) k = n + i++; used.add(k); return k; };
  const typeOf = (vals, name) => {
    const parts = new Set(), objs = [], arrs = [];
    for (const v of vals) {
      if (v === null) parts.add('null'); else if (Array.isArray(v)) arrs.push(v); else if (typeof v === 'object') objs.push(v); else parts.add(typeof v);
    }
    if (objs.length) parts.add(objType(objs, name));
    if (arrs.length) { const el = arrs.flat(); const t = el.length ? typeOf(el, singular(name)) : 'unknown'; parts.add(t.includes('|') ? `(${t})[]` : `${t}[]`); }
    return [...parts].join(' | ') || 'unknown';
  };
  const objType = (objs, name) => {
    const n = uniq(pascal(name)), slot = decls.length; decls.push('');
    const keys = []; for (const o of objs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
    const lines = keys.map(k => { const have = objs.filter(o => k in o); return `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}${have.length < objs.length ? '?' : ''}: ${typeOf(have.map(o => o[k]), k)};`; });
    decls[slot] = `export interface ${n} {\n${lines.join('\n')}\n}`;
    return n;
  };
  const top = typeOf([value], rootName);
  if (!decls.length || top !== pascal(rootName)) decls.unshift(`export type ${uniq(pascal(rootName) + (decls.length ? 'Data' : ''))} = ${top};`);
  return decls.join('\n\n') + '\n';
}
register({
  id: 'data-json-ts', cat: 'data', name: 'Make TypeScript types from JSON', help: 'Interfaces that match your data', glyph: 'TS',
  words: 'json to typescript types interface generator ts quicktype',
  input: JSON_INPUT, action: 'Make the types',
  options: [{ id: 'name', label: 'Name for the top type', type: 'text', default: 'Root' }],
  fits: items => isJsonItem(items) ? 25 : 0,
  async run(c) {
    const out = tsFrom(await readJson(c), c.options.name || 'Root');
    return { headline: 'Your TypeScript types', text: out, files: [{ blob: textBlob(out), name: `${pascal(c.options.name || 'Root')}.ts` }] };
  },
});

function schemaOf(vals) {
  const by = {};
  for (const v of vals) { const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v; (by[t] ||= []).push(v); }
  if (by.integer && by.number) { by.number.push(...by.integer); delete by.integer; }
  const one = (t, vs) => {
    if (t === 'object') {
      const keys = []; for (const o of vs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
      const s = { type: 'object', properties: Object.fromEntries(keys.map(k => [k, schemaOf(vs.filter(o => k in o).map(o => o[k]))])) };
      const req = keys.filter(k => vs.every(o => k in o)); if (req.length) s.required = req;
      return s;
    }
    if (t === 'array') { const el = vs.flat(); return el.length ? { type: 'array', items: schemaOf(el) } : { type: 'array' }; }
    if (t === 'string') {
      const s = { type: 'string' };
      if (vs.every(x => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x))) s.format = 'date-time';
      else if (vs.every(x => /^\d{4}-\d{2}-\d{2}$/.test(x))) s.format = 'date';
      else if (vs.every(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) s.format = 'email';
      else if (vs.every(x => /^https?:\/\/\S+$/.test(x))) s.format = 'uri';
      return s;
    }
    return { type: t };
  };
  const ts = Object.keys(by);
  if (!ts.length) return {};
  if (ts.length === 1) return one(ts[0], by[ts[0]]);
  if (ts.every(t => !['object', 'array'].includes(t))) return { type: ts };
  return { anyOf: ts.map(t => one(t, by[t])) };
}
register({
  id: 'data-json-schema', cat: 'data', name: 'Make a JSON Schema from JSON', help: 'A description of your data that programs can check against', glyph: '{S}',
  words: 'json schema generator infer draft 2020-12 validation',
  input: JSON_INPUT, action: 'Make the schema',
  fits: items => isJsonItem(items) ? 25 : 0,
  async run(c) {
    const out = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...schemaOf([await readJson(c)]) }, null, 2);
    return { headline: 'Your JSON Schema', text: out, view: 'json', files: [jsonFile(out, `${jsonName(c)}.schema.json`)] };
  },
});

register({
  id: 'data-json-sql', cat: 'data', name: 'Turn JSON into SQL', help: 'INSERT lines to load it into a database', glyph: '{}SQL',
  words: 'json to sql insert statements create table database',
  input: JSON_INPUT, action: 'Make the SQL', options: SQL_OPTS,
  fits: items => isJsonItem(items) ? 25 : 0,
  async run(c) {
    let data = await readJson(c);
    const t = jsonRows(data);
    data = Array.isArray(data) ? data : [data];
    const flat = t.plain ? null : (Array.isArray(data) && data.length === t.rows.length ? data.map(v => flatten(v && typeof v === 'object' ? v : { value: v }, '', {}, true)) : null);
    const rows = flat ? flat.map(o => t.head.map(k => o[k] === undefined ? null : o[k] !== null && typeof o[k] === 'object' ? JSON.stringify(o[k]) : o[k])) : t.rows;
    const name = tableName(c.options.table || jsonName(c));
    const out = sqlFrom(name, t.head, rows, c.options.create !== false);
    return { headline: `${plural(rows.length, 'row')} for table “${name}”`, text: out, files: [{ blob: textBlob(out, 'application/sql'), name: `${name}.sql` }] };
  },
});

register({
  id: 'data-json-mock', cat: 'data', name: 'Make sample JSON data', help: 'Made-up records for testing an app', glyph: '{?}',
  words: 'mock json generator fake data sample test dummy random records',
  input: { type: 'none' }, live: true, options: MOCK_OPTS,
  async run({ options }) {
    const out = JSON.stringify(mock(options.kind, mockCount(options.n)), null, 2);
    return { headline: `${plural(mockCount(options.n), 'made-up record')}`, sub: 'All names and emails are invented.', text: out, view: 'json', files: [jsonFile(out, `sample-${options.kind}.json`)] };
  },
});

// ══ YAML and XML ══
// clever-yaml (app/clever/: js-yaml 4.1.0's values, JSON, dump text and errors) does the reading and writing;
// js-yaml from the CDN only when it can't load, or for what it doesn't report the way js-yaml does (below).
// cleverYaml() → run(f): f(clever-yaml), or undefined when it is missing or fails.
const cleverYaml = () => import('../clever/index.js').then(C => C.yaml().then(Y => f => C.tryLib('yaml', Y, f))).catch(() => () => undefined);
const YAML_OPTS = { lineWidth: -1, noRefs: true };
// A clever-yaml error as js-yaml's exception ({ reason, mark }), or null when js-yaml should give it: its reason has a
// part js-yaml fills in ("..."), or it is one of clever-yaml's own limits (57+: a node inside itself, alias floods,
// nesting past 1000…), where js-yaml's own behaviour is kept. 56 (several documents) has no mark in js-yaml.
const yamlErr = e => e && e.code <= 56 && !e.reason.includes('...') ? { reason: e.reason, mark: e.code === 56 ? undefined : { line: e.line, column: e.column } } : null;
const yamlMistake = (e, what = 'This YAML') => {
  const m = e.mark;
  return `${what} has a mistake${m ? ` on line ${m.line + 1}, column ${m.column + 1}` : ''}. ${/indentation|bad indent/i.test(e.reason || '') ? 'The spaces at the start of the line don’t line up.' : /duplicated mapping key/i.test(e.reason || '') ? 'The same name is used twice.' : `The reader said: ${e.reason || e.message}.`}`;
};
const NOT_YAML = 'This doesn’t look like YAML or JSON. YAML looks like “name: Ann” on each line.';
register({
  id: 'data-yaml-json', cat: 'data', name: 'Turn YAML into JSON (or back)', help: 'For settings files', glyph: 'YML',
  words: 'yaml to json json to yaml convert yml config',
  input: { type: 'text', label: 'Paste YAML or JSON, or choose a file', accept: '.yaml,.yml,.json,.txt', placeholder: 'name: Ann\nage: 71' }, action: 'Turn it',
  fits: items => items.length === 1 && items[0].kind === 'yaml' ? 80 : looksYaml(pastedText(items)) ? 75 : isJsonItem(items) && !items[0].pasted ? 35 : 0,
  title: items => items[0]?.kind === 'yaml' || items[0]?.pasted ? 'Turn it into JSON' : 'Turn it into YAML',
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste some YAML or JSON, or choose a file.');
    const viaClever = await cleverYaml();
    if (!(await checkJson(text))) {
      const json = text.replace(/^\uFEFF/, '');
      const out = viaClever(Y => Y.toYaml(json).yaml) ?? (await esm(CDN_YAML)).dump(JSON.parse(json), YAML_OPTS);
      return { headline: 'Turned into YAML', text: out, files: [{ blob: textBlob(out, 'application/yaml'), name: `${jsonName(c)}.yaml` }] };
    }
    const r = viaClever(Y => Y.toJson(text));
    let out = r?.json;
    if (out === undefined) {
      if (r?.error?.code === 60) fail(NOT_YAML); // no document at all (js-yaml: undefined)
      const e = yamlErr(r?.error);
      if (e) fail(yamlMistake(e));
      const yaml = await esm(CDN_YAML);
      let v;
      try { v = yaml.load(text); } catch (e) { fail(yamlMistake(e)); }
      if (v === undefined) fail(NOT_YAML);
      out = JSON.stringify(v, null, 2);
    }
    if (out.startsWith('"') && !/[:\-]/.test(text)) fail(NOT_YAML); // a lone string
    return { headline: 'Turned into JSON', text: out, view: 'json', files: [jsonFile(out, `${jsonName(c)}.json`)] };
  },
});

// Tidy YAML: the re-indenting runs in the CleverLang core; clever-yaml (or js-yaml) checks it first and reads both back after.
// Every document, as JSON text (JSON.stringify of js-yaml's loadAll), or throws js-yaml's exception
async function yamlDocs(s) {
  const r = (await cleverYaml())(Y => Y.toJson(s, { all: true, indent: 0 }));
  if (r?.json !== undefined) return r.json;
  const e = yamlErr(r?.error);
  if (e) throw e;
  const yaml = await esm(CDN_YAML), docs = [];
  yaml.loadAll(s, d => docs.push(d));
  return JSON.stringify(docs);
}
register({
  id: 'data-yaml-format', cat: 'data', name: 'Tidy YAML', help: 'Even 2-space indents and neat spacing, with comments and order kept', glyph: 'YML',
  words: 'yaml formatter beautifier pretty print indent yml tidy fix indentation lint config docker compose kubernetes github actions',
  input: { type: 'text', label: 'Paste YAML, or choose a file', accept: '.yaml,.yml,.txt', placeholder: 'name:   Ann\npets:\n    - cat\n    -   dog' }, action: 'Tidy it',
  fits: items => items.length === 1 && items[0].kind === 'yaml' ? 60 : looksYaml(pastedText(items)) ? 55 : 0,
  verified: 'Tested on thousands of random files: only spaces and line breaks change, and tidying twice changes nothing more. Proven for every character: a - or : with no space after it (like -1, a:b or http://) is never touched. Your tidied file is read back and checked to hold exactly the same data.',
  async run(c) {
    const text = (await getText(c)).replace(/^\uFEFF/, '');
    if (!text.trim()) fail('Paste some YAML, or choose a file.');
    let before;
    try { before = await yamlDocs(text); } catch (e) { fail(yamlMistake(e)); }
    const out = dec((await api()).yamlFmt(enc(text)));
    const lines = out.split('\n').length - (out.endsWith('\n') ? 1 : 0);
    return {
      headline: out === text ? 'It was already tidy' : 'Tidied', sub: `${plural(lines, 'line')}. Comments, order and every value are kept.`,
      text: out, files: [{ blob: textBlob(out, 'application/yaml'), name: `${nameOf(c) === 'table' ? 'tidy' : nameOf(c)}.yaml` }],
      checks: [{ doing: 'Reading the tidied YAML back…', run: async () => {
        let after;
        try { after = await yamlDocs(out); } catch (e) { return { ok: false, text: `${yamlMistake(e, 'The tidied YAML')} Please use your original and tell us.` }; }
        return after === before ? { ok: true, text: 'Checked: the tidied YAML holds exactly the same data as yours.' }
          : { ok: false, text: 'The tidied YAML reads differently from yours. Please use your original and tell us.' };
      } }],
    };
  },
});

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ''), 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) {
    const msg = err.textContent || '';
    const m = msg.match(/line (\d+) at column (\d+):\s*([^\n]+)/i) || msg.match(/Line Number (\d+), Column (\d+):[\s\S]*?([^\n]+)$/);
    const why = (r => {
      let k;
      if ((k = r.match(/Opening and ending tag mismatch: (\S+) line (\d+) and (\S+)/))) return `The tag <${k[1]}> opened on line ${k[2]} is closed with </${k[3]}>. The names must match.`;
      if ((k = r.match(/Unexpected closing tag: (\S+) != (\S+)/))) return `The tag <${k[2]}> is closed with </${k[1]}>. The names must match.`;
      if (/Extra content at the end/i.test(r)) return 'There is something after the end of the main element. XML must have exactly one outer element.';
      if (/StartTag: invalid element name|invalid element name/i.test(r)) return 'A < sign starts something that isn’t a tag. Write &lt; for a < in text.';
      if (/EntityRef: expecting ';'|xmlParseEntityRef|entity/i.test(r)) return 'An & sign must be written as &amp;.';
      if (/Premature end of data|EndTag|end of data|end of input|unclosed/i.test(r)) return 'The file ends before every tag is closed.';
      if (/Document is empty/i.test(r)) return 'There is no XML here.';
      if (/AttValue|attributes construct error|quote/i.test(r)) return 'An attribute’s value must be in quotes, like name="Ann".';
      return `The reader said: ${r.trim()}`;
    })((m ? m[3] : msg).replace(/Below is a rendering[^]*$/i, '').trim());
    fail(`This XML has a mistake${m ? ` on line ${m[1]}, column ${m[2]}` : ''}. ${why}`);
  }
  return doc;
}
const XML_INPUT = { type: 'text', label: 'Paste your XML, or choose an XML file', accept: '.xml,.svg,.rss,.atom,.xhtml,.kml,.gpx,text/xml,application/xml', placeholder: '<people><person name="Ann"/></people>' };
const isXml = items => items.length === 1 && (items[0].kind === 'xml' || (items[0].pasted && /^\s*<[?!A-Za-z]/.test(items[0].text || '') && /<\/[A-Za-z]|\/>/.test(items[0].text || '')));
register({
  id: 'data-xml-format', cat: 'data', name: 'Check XML and make it easy to read', help: 'Finds mistakes, then lays it out neatly', glyph: '</>',
  words: 'xml formatter validator pretty print beautify indent check lint well-formed',
  input: XML_INPUT, action: 'Check and lay it out',
  options: [{ id: 'indent', label: 'Indent', type: 'select', default: '  ', choices: [{ value: '  ', label: '2 spaces' }, { value: '    ', label: '4 spaces' }, { value: '\t', label: 'Tabs' }] }],
  fits: items => isXml(items) ? 85 : 0, title: () => 'Check it and make it easy to read',
  verified: 'Checked on thousands of random examples: only the spaces, tabs and line breaks next to tags change, every tag, attribute, comment and CDATA section comes out byte for byte as it went in, and laying it out twice gives the same result.',
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste some XML, or choose an XML file.');
    const ind = c.options.indent || '  ', doc = parseXml(text), core = await api();
    const out = dec(core.xmlPretty(enc(text.replace(/^\uFEFF/, '')), ind === '\t' ? 0 : ind.length));
    return { headline: 'This XML is correct', sub: `The main element is <${doc.documentElement.nodeName}>. ${plural(doc.getElementsByTagName('*').length, 'element')} in all.`, text: out, files: [{ blob: textBlob(out, 'application/xml'), name: `${nameOf(c) === 'table' ? 'data' : nameOf(c)}-pretty.xml` }] };
  },
});
function xmlToObj(el) {
  const o = {};
  for (const x of el.attributes) o['@' + x.name] = x.value;
  let text = '';
  for (const k of el.childNodes) {
    if (k.nodeType === 1) { const v = xmlToObj(k); if (k.nodeName in o) { if (!Array.isArray(o[k.nodeName]) || !o[k.nodeName].__many) { o[k.nodeName] = Object.defineProperty([o[k.nodeName]], '__many', { value: true }); } o[k.nodeName].push(v); } else o[k.nodeName] = v; }
    else if (k.nodeType === 3 || k.nodeType === 4) text += k.nodeValue;
  }
  text = text.trim();
  if (!Object.keys(o).length) return text;
  if (text) o['#text'] = text;
  return o;
}
register({
  id: 'data-xml-json', cat: 'data', name: 'Turn XML into JSON', help: 'Tags become fields, repeated tags become lists', glyph: '<>→{}',
  words: 'xml to json convert parse',
  input: XML_INPUT, action: 'Turn it into JSON',
  fits: items => isXml(items) ? 60 : 0,
  async run(c) {
    const text = await getText(c);
    if (!text.trim()) fail('Paste some XML, or choose an XML file.');
    const root = parseXml(text).documentElement;
    const out = JSON.stringify({ [root.nodeName]: xmlToObj(root) }, null, 2);
    return { headline: 'Turned into JSON', sub: 'Attributes start with @. Tags that repeat become lists.', text: out, view: 'json', files: [jsonFile(out, `${nameOf(c) === 'table' ? 'data' : nameOf(c)}.json`)] };
  },
});

// ══ Statistics ══

// Numbers from text: one per line, or separated by spaces, commas or semicolons. "1,234" is one number when commas aren't separators.
// The data core reads the text (statTokens: each piece as a plain number, or "!" and the piece when it isn't one);
// JavaScript's Number() turns each plain number into a double, and the core does all the statistics.
async function numbersFrom(text) {
  const lines = dec((await api()).statTokens(enc(String(text || '')))).split('\n').filter(Boolean);
  const nums = [], skipped = [];
  for (const l of lines) if (l[0] === '!') skipped.push(l.slice(1)); else nums.push(Number(l));
  return { nums, skipped };
}
// Only for fits() on the home page, which is synchronous and can't wait for the core: a quick guess that pasted
// text is a list of numbers, by the same rules (the old JavaScript reader). The tools themselves use the core.
function looksLikeNumbers(t) {
  const otherSeps = /[\n;\t]|\s/.test(t.trim());
  const tokens = t.split(/[\s;]+/).filter(Boolean).flatMap(tok => otherSeps && /^[-+]?[£$€]?\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(tok) ? [tok.replace(/,/g, '')] : tok.split(',').filter(Boolean));
  const bad = tokens.filter(tok => Number.isNaN(toNum(tok))).length, good = tokens.length - bad;
  return good >= 2 && bad <= good * 0.1;
}
// Lists of numbers travel to the core as 8 bytes each (the double, little-endian).
const f64Bytes = nums => { const b = new Uint8Array(nums.length * 8), v = new DataView(b.buffer); nums.forEach((x, i) => v.setFloat64(i * 8, x, true)); return b; };
const f64List = u => { const v = new DataView(u.buffer, u.byteOffset, u.byteLength); return Array.from({ length: u.byteLength >> 3 }, (_, i) => v.getFloat64(i * 8, true)); };
// statsSummary's 16 numbers, by name.
const STAT = ['n', 'sum', 'mean', 'min', 'max', 'range', 'median', 'q1', 'q3', 'p90', 'p95', 'ss', 'varP', 'varS', 'sdP', 'sdS'];
async function statsFor(text) {
  const r = await numbersFrom(text);
  if (!r.nums.length) return null;
  const core = await api(), xs = f64Bytes(r.nums), v = f64List(core.statsSummary(xs)), st = {};
  STAT.forEach((k, i) => { st[k] = v[i]; });
  return { ...r, core, xs, st };
}
const looksNumbers = items => { const t = pastedText(items); return !!t && looksLikeNumbers(t); };
const NUM_INPUT = { type: 'text', label: 'Type or paste your numbers', placeholder: '12, 15, 9, 21, 15\nor one number on each line', hint: 'One per line, or separated by spaces or commas.' };
const skippedNote = s => s.length ? ` Skipped ${plural(s.length, 'word')} that ${s.length === 1 ? 'isn’t a number' : 'aren’t numbers'}: ${s.slice(0, 5).map(x => `“${truncate(x, 15)}”`).join(', ')}${s.length > 5 ? '…' : ''}.` : '';

register({
  id: 'data-stats', cat: 'data', name: 'Work out the average and more from numbers', help: 'Mean, median, mode, spread, smallest and largest', glyph: 'x̄',
  words: 'statistics calculator mean median mode average standard deviation variance percentiles quartiles min max sum range count',
  input: NUM_INPUT, live: true,
  fits: items => looksNumbers(items) ? 85 : 0, title: () => 'Work out the average and more',
  verified: 'Checked on thousands of random lists: the smallest number ≤ the median ≤ the largest, the average is never outside them, the total of whole numbers is exact (small numbers next to a huge one are not lost), and the spread is zero only when every number is the same.',
  async run({ text }) {
    const r = await statsFor(text);
    if (!r) return { headline: 'Type some numbers above' };
    const { st } = r, n = r.nums.length, [times, ...mo] = f64List(r.core.statsModes(r.xs));
    const rows = [
      ['How many', n.toLocaleString()], ['Total (sum)', fmt(st.sum)], ['Average (mean)', fmt(st.mean)], ['Middle value (median)', fmt(st.median)],
      ['Most common (mode)', mo.length ? `${mo.slice(0, 6).map(fmt).join(', ')}${mo.length > 6 ? '…' : ''} (${times} times)` : 'No number appears more than once'],
      ['Smallest', fmt(st.min)], ['Largest', fmt(st.max)], ['Range (largest − smallest)', fmt(st.range)],
      ['Standard deviation (sample)', n > 1 ? fmt(st.sdS) : '–'], ['Standard deviation (whole population)', fmt(st.sdP)],
      ['Variance (sample)', n > 1 ? fmt(st.varS) : '–'],
      ['Lower quartile (25th percentile)', fmt(st.q1)], ['Upper quartile (75th percentile)', fmt(st.q3)], ['90th percentile', fmt(st.p90)],
    ];
    return { headline: `Average ${fmt(st.mean)}`, sub: `From ${plural(n, 'number')}.${skippedNote(r.skipped)}`, rows };
  },
});

register({
  id: 'data-stdev', cat: 'data', name: 'Work out the standard deviation', help: 'How spread out your numbers are', glyph: 'σ',
  words: 'standard deviation calculator sd stdev sigma variance spread sample population',
  input: NUM_INPUT, live: true,
  options: [{ id: 'kind', label: 'Your numbers are', type: 'choice', default: 'sample', choices: [{ value: 'sample', label: 'A sample', help: 'Some of a bigger group (most common)' }, { value: 'pop', label: 'The whole group', help: 'Every member is included' }] }],
  verified: 'Checked on thousands of random lists: the spread is never negative and is zero only when every number is the same, doubling every number exactly doubles it, and the sample and whole-group answers come from the same sum of squares.',
  async run({ text, options }) {
    const r = await statsFor(text);
    if (!r) return { headline: 'Type some numbers above' };
    const a = r.nums, sample = options.kind !== 'pop';
    if (sample && a.length < 2) return { headline: 'Type at least two numbers' };
    const m = r.st.mean, v = sample ? r.st.varS : r.st.varP, sd = sample ? r.st.sdS : r.st.sdP;
    return {
      headline: `Standard deviation ${fmt(sd)}`, value: String(+sd.toPrecision(12)),
      sub: `${sample ? 'Sample' : 'Whole group'}, from ${plural(a.length, 'number')}.${skippedNote(r.skipped)}`,
      rows: [['Average (mean)', fmt(m)], ['Sum of squared differences from the mean', fmt(r.st.ss)], [`Divided by ${sample ? 'n − 1' : 'n'}`, `${sample ? a.length - 1 : a.length}`], ['Variance', fmt(v)], ['Standard deviation (square root of the variance)', fmt(sd)],
        ['About 68% of values are between', `${fmt(m - sd)} and ${fmt(m + sd)}`]],
    };
  },
});

register({
  id: 'data-percentile', cat: 'data', name: 'Find a percentile', help: 'Like “90% of values are below this”', glyph: 'P90',
  words: 'percentile calculator quartile rank percent rank p90 p95 p99',
  input: NUM_INPUT, live: true,
  options: [{ id: 'p', label: 'Which percentile', type: 'number', default: 90, min: 0, max: 100, unit: '%' },
    { id: 'x', label: 'And where does this value rank? (optional)', type: 'number', default: '' }],
  verified: 'Checked on thousands of random lists: a higher percentile is never smaller, the 0th is your smallest number and the 100th your largest, and the answer always lies between two of your numbers. A value between the two middle numbers ranks at exactly 50%.',
  async run({ text, options }) {
    const r = await statsFor(text);
    if (!r) return { headline: 'Type some numbers above' };
    const p = Number(options.p);
    if (!Number.isFinite(p) || p < 0 || p > 100) fail('Type a percentile from 0 to 100.');
    const { st, core, xs } = r, [v] = f64List(core.statsPercentile(xs, f64Bytes([p])));
    const rows = [['How many numbers', r.nums.length.toLocaleString()], ['25th percentile', fmt(st.q1)], ['50th percentile (median)', fmt(st.median)], ['75th percentile', fmt(st.q3)], ['95th percentile', fmt(st.p95)]];
    if (options.x !== '' && options.x != null && Number.isFinite(Number(options.x))) {
      const x = Number(options.x), [rank] = f64List(core.statsRank(xs, f64Bytes([x])));
      rows.unshift([`Rank of ${fmt(x)}`, `${fmt(rank)}% of the numbers are below it`]);
    }
    return { headline: `${fmt(p)}th percentile: ${fmt(v)}`, value: String(+v.toPrecision(12)), sub: `About ${fmt(p)}% of your numbers are at or below ${fmt(v)}.${skippedNote(r.skipped)}`, rows };
  },
});

// ══ Excel and PDF ══

const xlsxLib = () => esm(CDN_XLSX);
const isXlsx = items => items.length === 1 && items[0].kind === 'xlsx';
async function readWorkbook(item) {
  const XLSX = await xlsxLib();
  let wb;
  try { wb = XLSX.read(new Uint8Array(await item.file.arrayBuffer()), { type: 'array', cellDates: true, dense: true }); }
  catch { fail('We couldn’t open this as a spreadsheet. It may be damaged, or locked with a password. Try saving it again from Excel.'); }
  if (!wb.SheetNames.length) fail('This spreadsheet has no sheets.');
  const sheet = name => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false, dateNF: 'yyyy-mm-dd' }).map(r => r.map(v => String(v ?? '')));
    let w = 0; for (const r of rows) if (r.length > w) w = r.length;
    for (const r of rows) while (r.length < w) r.push('');
    return rows;
  };
  return { names: wb.SheetNames, sheet };
}
const pickSheet = (names, v) => { const s = String(v ?? '').trim(); if (!s) return names[0]; if (/^\d+$/.test(s) && names[+s - 1]) return names[+s - 1]; const n = names.find(x => x.toLowerCase() === s.toLowerCase()); if (!n) fail(`There is no sheet called “${s}”. The sheets are: ${names.join(', ')}.`); return n; };
const XLSX_INPUT = { type: 'files', kinds: ['xlsx', 'zip', 'unknown'], multiple: false, accept: '.xlsx,.xlsm,.xls,.ods', label: 'Choose an Excel file', noun: 'Excel file' };
const SHEET_OPT = { id: 'sheet', label: 'Which sheet', type: 'text', default: '', placeholder: 'The first one', help: 'Its name or number.' };
const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'sheet';
const linkBtn = (blob, name, label) => `<p class="actions"><a class="btn btn--secondary press" href="${url(blob)}" download="${xml(name)}">${xml(label)}</a></p>`;

// Characters the built-in PDF fonts can draw (Windows-1252); anything else becomes "?".
const WINANSI = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
const pdfSafe = s => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/./gu, ch => { const k = ch.codePointAt(0); return (k >= 32 && k < 127) || (k >= 160 && k <= 255) || WINANSI.has(ch) ? ch : '?'; });
const letterSize = () => /^en-(US|CA)|es-(MX|US)/.test(navigator.language || '');

// A simple, printable table: header row repeated on each page, light stripes, page numbers.
async function tablePdf(head, rows, title = '') {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [pw0, ph0] = letterSize() ? [612, 792] : [595.28, 841.89];
  const landscape = head.length > 5;
  const PW = landscape ? ph0 : pw0, PH = landscape ? pw0 : ph0, M = 36, size = head.length > 10 ? 8 : 10, rowH = size * 1.9, pad = 4;
  const H = head.map(pdfSafe), R = rows.map(r => r.map(pdfSafe));
  const sampleRows = R.slice(0, 500);
  let w = H.map((h, i) => Math.max(bold.widthOfTextAtSize(h, size), ...sampleRows.map(r => font.widthOfTextAtSize(r[i] || '', size))) + pad * 2);
  const avail = PW - M * 2;
  w = w.map(x => Math.min(Math.max(x, 28), avail * 0.4));
  const total = w.reduce((a, b) => a + b, 0);
  w = w.map(x => x * avail / total);
  const fit = (s, f, width) => { if (f.widthOfTextAtSize(s, size) <= width) return s; let lo = 0, hi = s.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f.widthOfTextAtSize(s.slice(0, mid) + '…', size) <= width) lo = mid; else hi = mid - 1; } return s.slice(0, lo) + '…'; };
  const perPage = Math.floor((PH - M * 2 - (title ? 24 : 0) - rowH - 16) / rowH);
  const pages = Math.max(1, Math.ceil(R.length / perPage));
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([PW, PH]);
    let y = PH - M;
    if (title) { page.drawText(fit(pdfSafe(title), bold, avail), { x: M, y: y - 14, size: 14, font: bold }); y -= 24; }
    const drawRow = (cells, f, bg) => {
      if (bg) page.drawRectangle({ x: M, y: y - rowH, width: avail, height: rowH, color: bg });
      let x = M;
      cells.forEach((cv, i) => { page.drawText(fit(cv || '', f, w[i] - pad * 2), { x: x + pad, y: y - rowH + (rowH - size) / 2 + 1.5, size, font: f, color: rgb(0.1, 0.1, 0.1) }); x += w[i]; });
      page.drawLine({ start: { x: M, y: y - rowH }, end: { x: M + avail, y: y - rowH }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
      y -= rowH;
    };
    drawRow(H, bold, rgb(0.86, 0.91, 0.95));
    R.slice(p * perPage, (p + 1) * perPage).forEach((r, k) => drawRow(r, font, k % 2 ? rgb(0.96, 0.96, 0.96) : null));
    let x = M; for (let i = 0; i <= w.length; i++) { page.drawLine({ start: { x, y: PH - M - (title ? 24 : 0) }, end: { x, y }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) }); x += w[i] || 0; }
    const foot = `Page ${p + 1} of ${pages}`;
    page.drawText(foot, { x: PW - M - font.widthOfTextAtSize(foot, 9), y: M / 2, size: 9, font, color: rgb(0.4, 0.4, 0.4) });
  }
  return { blob: new Blob([await doc.save()], { type: 'application/pdf' }), pages };
}

register({
  id: 'data-xlsx-open', cat: 'data', name: 'Open an Excel file', help: 'See it as a table, then save it as CSV or PDF', glyph: 'XLS',
  words: 'xlsx viewer open excel file reader xls ods spreadsheet without excel convert',
  input: XLSX_INPUT, options: [SHEET_OPT],
  fits: items => isXlsx(items) ? 90 : 0, title: () => 'Open it and see the table', helpFor: () => 'Then save it as CSV or PDF',
  async run({ items, options, progress }) {
    progress(0.1, 'Opening the spreadsheet…');
    const wb = await readWorkbook(items[0]), name = pickSheet(wb.names, options.sheet), rows = wb.sheet(name);
    if (!rows.length) return { headline: `The sheet “${name}” is empty`, sub: wb.names.length > 1 ? `Other sheets: ${wb.names.filter(n => n !== name).join(', ')}. Change settings to pick one.` : undefined };
    const head = rows[0].map((h, i) => h.trim() || colLetter(i)), body = rows.slice(1);
    progress(0.5, 'Making the CSV and PDF…');
    const base = baseName(items[0].file) + (wb.names.length > 1 ? `-${safeName(name)}` : '');
    const csv = await toCsv(rows, ',');
    const pdf = await tablePdf(head, body, name);
    return {
      headline: `${plural(body.length, 'row')}, ${plural(head.length, 'column')}`,
      sub: wb.names.length > 1 ? `Sheet “${name}”. This file has ${wb.names.length} sheets: ${wb.names.join(', ')}. Change settings to see another.` : `Sheet “${name}”.`,
      table: { head, rows: body },
      html: linkBtn(pdf.blob, `${base}.pdf`, 'Save as PDF'),
      files: [csvFile(csv, `${base}.csv`)], label: { save: 'Save as CSV' },
    };
  },
});

register({
  id: 'data-xlsx-csv', cat: 'data', name: 'Turn an Excel file into CSV', help: 'One CSV file for each sheet', glyph: 'XLS→',
  words: 'xlsx to csv excel to csv convert xls ods export sheets',
  input: XLSX_INPUT,
  fits: items => isXlsx(items) ? 70 : 0, title: () => 'Turn it into CSV',
  async run({ items }) {
    const wb = await readWorkbook(items[0]), base = baseName(items[0].file);
    const files = [];
    for (const n of wb.names) { const rows = wb.sheet(n); if (rows.length) files.push(csvFile(await toCsv(rows, ','), wb.names.length > 1 ? `${base}-${safeName(n)}.csv` : `${base}.csv`)); }
    if (!files.length) fail('Every sheet in this file is empty.');
    return { headline: files.length === 1 ? 'Your CSV is ready' : `${files.length} CSV files, one per sheet`, sub: wb.names.join(', '), files };
  },
});

register({
  id: 'data-xlsx-pdf', cat: 'data', name: 'Turn an Excel file into a PDF', help: 'A printable table', glyph: 'XLS→',
  words: 'xlsx to pdf excel to pdf print spreadsheet convert',
  input: XLSX_INPUT, options: [SHEET_OPT],
  fits: items => isXlsx(items) ? 60 : 0, title: () => 'Turn it into a printable PDF',
  async run({ items, options }) {
    const wb = await readWorkbook(items[0]), name = pickSheet(wb.names, options.sheet), rows = wb.sheet(name);
    if (!rows.length) fail(`The sheet “${name}” is empty.`);
    const pdf = await tablePdf(rows[0].map((h, i) => h || colLetter(i)), rows.slice(1), name);
    return { headline: 'Your PDF is ready', sub: `${plural(pdf.pages, 'page')}, sheet “${name}”.`, files: [{ blob: pdf.blob, name: `${baseName(items[0].file)}.pdf` }], label: { save: 'Save the PDF' } };
  },
});

register({
  id: 'data-csv-pdf', cat: 'data', name: 'Turn a CSV into a printable table PDF', help: 'With the column names on every page', glyph: 'CSV→',
  words: 'csv to pdf print table convert printable',
  verified: V_CSV_READ,
  input: CSV_INPUT, options: [{ id: 'title', label: 'Title at the top', type: 'text', default: '', placeholder: 'Uses the file name' }, ...CSV_OPTS], action: 'Make the PDF',
  fits: csvFits(55), title: () => 'Turn it into a printable PDF',
  async run(c) {
    const t = await readTable(c);
    const pdf = await tablePdf(t.head, t.body, c.options.title || (t.name === 'table' ? '' : t.name));
    return { headline: 'Your PDF is ready', sub: `${plural(t.body.length, 'row')} on ${plural(pdf.pages, 'page')}.`, files: [{ blob: pdf.blob, name: `${t.name}.pdf` }], label: { save: 'Save the PDF' } };
  },
});

// ── Address labels ──
const LABEL_SHEETS = {
  a4: { name: 'A4, 21 labels (Avery L7160)', page: [595.28, 841.89], cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.2, top: 15.15, gapX: 2.5, gapY: 0 },
  letter: { name: 'US Letter, 30 labels (Avery 5160)', page: [612, 792], cols: 3, rows: 10, w: 66.675, h: 25.4, left: 4.7625, top: 12.7, gapX: 3.175, gapY: 0 },
};
const MM = 72 / 25.4;
const ADDRESS_WORDS = /name|address|street|road|line|city|town|zip|post|state|county|country|region|suburb|house/i;
register({
  id: 'data-labels', cat: 'data', name: 'Make address labels from a list (PDF)', help: 'Print them on sticky label sheets', glyph: '▤▤▤',
  words: 'address labels mailing labels avery l7160 5160 print envelopes christmas cards mail merge csv to pdf',
  verified: V_CSV_READ,
  input: { ...CSV_INPUT, label: 'Paste your addresses (one per row, parts separated by commas), or choose a CSV file', placeholder: 'name,street,town,postcode\nAnn Lee,1 High Street,Leeds,LS1 1AA' },
  action: 'Make the labels',
  options: [
    { id: 'sheet', label: 'Label sheet', type: 'choice', default: '', choices: [{ value: 'a4', label: LABEL_SHEETS.a4.name, help: '3 across, 7 down' }, { value: 'letter', label: LABEL_SHEETS.letter.name, help: '3 across, 10 down' }] },
    { id: 'hasHead', label: 'The first row has the column names', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Work it out for me' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, it is an address' }] },
    { id: 'size', label: 'Text size', type: 'number', default: 11, min: 6, max: 18, unit: 'pt' },
    CSV_OPTS[0]],
  fits: csvFits(35),
  async run(c) {
    const o = c.options;
    const text = await getText(c);
    if (!text.trim()) fail('Paste your addresses, or choose a CSV file.');
    const d = pickDelim(text, o.delim, c.items?.[0]?.name), rows = (await parseCsv(text, d)).filter(r => r.some(v => v.trim()));
    const hasHead = o.hasHead === 'yes' || (o.hasHead !== 'no' && rows.length > 1 && rows[0].some(v => ADDRESS_WORDS.test(v)) && !rows[0].some(v => /\d/.test(v)));
    const head = hasHead ? rows[0].map(h => h.trim().toLowerCase()) : [];
    const body = hasHead ? rows.slice(1) : rows;
    if (!body.length) fail('There are no addresses to print.');
    // US style: "City, ST 12345" on one line when there is a state column.
    const ci = head.findIndex(h => /city|town/.test(h)), si = head.findIndex(h => /^state|province/.test(h)), zi = head.findIndex(h => /zip|post/.test(h));
    const linesOf = r => {
      if (ci >= 0 && si >= 0) {
        const tail = `${r[ci].trim()}${r[si].trim() ? ', ' + r[si].trim() : ''}${zi >= 0 && r[zi].trim() ? ' ' + r[zi].trim() : ''}`;
        return [...r.filter((_, i) => i !== ci && i !== si && i !== zi).map(v => v.trim()).filter(Boolean), tail];
      }
      return r.map(v => v.trim()).filter(Boolean);
    };
    const S = LABEL_SHEETS[o.sheet || (letterSize() ? 'letter' : 'a4')] || LABEL_SHEETS.a4;
    const { PDFDocument, StandardFonts, rgb } = await pdfLib();
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
    const per = S.cols * S.rows, lw = S.w * MM, lh = S.h * MM, padX = 4 * MM, padY = 3 * MM;
    let page;
    body.forEach((r, k) => {
      const at = k % per;
      if (!at) page = doc.addPage(S.page);
      const cx = at % S.cols, cy = Math.floor(at / S.cols);
      const x = (S.left + cx * (S.w + S.gapX)) * MM, top = S.page[1] - (S.top + cy * (S.h + S.gapY)) * MM;
      const lines = linesOf(r).map(pdfSafe);
      let size = Number(o.size) || 11;
      const fits = sz => lines.length * sz * 1.2 <= lh - padY * 2 && lines.every(l => font.widthOfTextAtSize(l, sz) <= lw - padX * 2);
      while (size > 6 && !fits(size)) size -= 0.5;
      const blockH = lines.length * size * 1.2;
      let y = top - (lh - blockH) / 2 - size;
      for (const l of lines) {
        let s = l; while (s && font.widthOfTextAtSize(s, size) > lw - padX * 2) s = s.slice(0, -1);
        page.drawText(s, { x: x + padX, y, size, font, color: rgb(0, 0, 0) }); y -= size * 1.2;
      }
    });
    const blob = new Blob([await doc.save()], { type: 'application/pdf' });
    const pages = Math.ceil(body.length / per);
    return {
      headline: `${plural(body.length, 'label')} on ${plural(pages, 'sheet')}`,
      sub: `For ${S.name}. Print at “Actual size” (not “Fit to page”), and try one sheet on plain paper first.`,
      files: [{ blob, name: `${nameOf(c) === 'table' ? 'address' : nameOf(c)}-labels.pdf` }], label: { save: 'Save the labels' },
    };
  },
});
