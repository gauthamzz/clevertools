// Writing tools. Byte-level work (case, counting, Morse, fancy letters, text messages, diff)
// runs in the CleverLang core cores/text.clvr → app/cores/text.mjs, which has proven laws.
import { register } from '../registry.js';
import { lazy, esm, pdfLib, pdfResult, textBlob, randomInt } from '../lib.js';

const api = () => lazy('core:text', () => import('../lib.js').then(l => l.core('text')));
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
// keeps a byte-order mark at the start (the line tools give back exactly the text they were given)
const decRaw = b => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
const num = v => Number(v);
const fmt = v => Number(v).toLocaleString();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (n, one, many = one + 's') => `${fmt(n)} ${Number(n) === 1 ? one : many}`;

const CDN = {
  marked: 'https://cdn.jsdelivr.net/npm/marked@15.0.7/lib/marked.esm.js',
  turndown: 'https://cdn.jsdelivr.net/npm/turndown@7.2.0/+esm',
  turndownGfm: 'https://cdn.jsdelivr.net/npm/turndown-plugin-gfm@1.0.2/+esm',
  prettier: 'https://cdn.jsdelivr.net/npm/prettier@3.4.2/standalone.mjs',
  prettierMd: 'https://cdn.jsdelivr.net/npm/prettier@3.4.2/plugins/markdown.mjs',
  fontkit: 'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/+esm',
  font: 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf',
  fontBold: 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans-Bold.ttf',
};

// ── What was brought ──
const TEXTY = ['text', 'markdown', 'code', 'subtitles'];
const one = items => (items.length === 1 ? items[0] : null);
const isText = (items, kinds = TEXTY) => !!one(items) && kinds.includes(one(items).kind);
const pastedText = items => (one(items)?.pasted ? one(items).text || '' : '');
// score for a text file; `test(text)` may raise or lower it when the text was pasted (files are not read yet)
const fit = (score, test, kinds) => items => {
  if (!isText(items, kinds)) return 0;
  const t = pastedText(items);
  return t && test ? test(t) : score;
};
const ACCEPT = '.txt,.md,.markdown,.text,.csv,.srt,.vtt,.log,text/plain,text/markdown';
const IN = (label = 'Type or paste your text', more = {}) => ({ type: 'text', label, accept: ACCEPT, ...more });
async function source({ text, items }) {
  if (text) return text;
  const it = items?.[0];
  if (it?.text) return it.text;
  if (it?.file && !it.pasted) return it.file.text();
  return '';
}
const WAIT = { sub: 'Type or paste some text above. The result shows here.' };
const out = (text, name, headline, sub) => ({ headline, sub, text, files: [{ blob: textBlob(text), name }] });
const lines = t => t.replace(/\r\n?/g, '\n').split('\n');
const shouting = t => { const up = (t.match(/\p{Lu}/gu) || []).length, lo = (t.match(/\p{Ll}/gu) || []).length; return up >= 8 && up > lo * 3; };

// The tool definition with the defaults most writing tools share.
const tool = d => register({ cat: 'text', input: IN(), live: true, fits: fit(30), ...d });

// ══ Counting ═══════════════════════════════════════════════════
async function counts(t) {
  const a = await api(), b = enc(t);
  return {
    words: num(a.countWords(b)), chars: num(a.countChars(b, 0)), noSpace: num(a.countChars(b, 1)),
    sentences: num(a.countSentences(b)), paragraphs: num(a.countParagraphs(b)),
    lines: num(a.countLines(b, 0)), filled: num(a.countLines(b, 1)), cps: num(a.countCodePoints(b)), bytes: b.length,
  };
}
const minutes = (w, wpm) => { const m = w / wpm; return w === 0 ? '0 minutes' : m < 1 ? `${Math.max(1, Math.round(m * 60))} seconds` : m < 90 ? `about ${words(Math.round(m), 'minute')}` : `about ${(m / 60).toFixed(1)} hours`; };
const COUNT_VERIFIED = 'Tested on thousands of random texts: there are never more words than letters, never more sentences than words, and never more paragraphs than lines.';
const countWords = 'word count counter words letters characters essay length';

tool({
  id: 'text-count', name: 'Count words', help: 'Words, letters, sentences and reading time', glyph: '123', draw: 't-count',
  words: `${countWords} word counter characters sentences paragraphs`, verified: COUNT_VERIFIED,
  fits: fit(80),
  async run(ctx) {
    const t = await source(ctx), c = await counts(t);
    return { headline: words(c.words, 'word'), rows: [
      ['Letters and spaces', fmt(c.chars)], ['Letters, without spaces', fmt(c.noSpace)], ['Sentences', fmt(c.sentences)],
      ['Paragraphs', fmt(c.paragraphs)], ['Lines', fmt(c.lines)], ['Reading time', minutes(c.words, 238)], ['Time to read it aloud', minutes(c.words, 150)]] };
  },
});

tool({
  id: 'text-chars', name: 'Count letters and characters', help: 'With and without spaces, as a person counts them', glyph: 'abc',
  words: 'character counter count characters letters length chars with spaces without spaces bytes unicode code points',
  verified: 'An accented letter, an emoji with a skin colour or a flag counts as one character. ' + COUNT_VERIFIED,
  fits: fit(45),
  async run(ctx) {
    const c = await counts(await source(ctx));
    return { headline: words(c.chars, 'character'), sub: 'Line breaks are not counted.', rows: [
      ['Without spaces', fmt(c.noSpace)], ['Words', fmt(c.words)], ['Lines', fmt(c.lines)],
      ['Unicode code points (for programmers)', fmt(c.cps)], ['Size in bytes (UTF-8)', fmt(c.bytes)]] };
  },
});

tool({
  id: 'text-sentences', name: 'Count sentences', help: 'And how long they are on average', glyph: 'A.',
  words: 'sentence counter count sentences average sentence length', verified: COUNT_VERIFIED, fits: fit(30),
  async run(ctx) {
    const c = await counts(await source(ctx));
    return { headline: words(c.sentences, 'sentence'), rows: [['Words', fmt(c.words)], ['Words in a sentence, on average', c.sentences ? (c.words / c.sentences).toFixed(1) : '0']] };
  },
});

tool({
  id: 'text-paragraphs', name: 'Count paragraphs', help: 'Paragraphs are separated by an empty line', glyph: '¶',
  words: 'paragraph counter count paragraphs', verified: COUNT_VERIFIED, fits: fit(25),
  async run(ctx) {
    const c = await counts(await source(ctx));
    return { headline: words(c.paragraphs, 'paragraph'), rows: [['Words', fmt(c.words)], ['Words in a paragraph, on average', c.paragraphs ? Math.round(c.words / c.paragraphs).toString() : '0'], ['Lines with text', fmt(c.filled)]] };
  },
});

tool({
  id: 'text-lines', name: 'Count lines', help: 'All lines, and the ones with something on them', glyph: '≡',
  words: 'line counter count lines number of lines rows empty lines', verified: COUNT_VERIFIED, fits: fit(30),
  async run(ctx) {
    const t = await source(ctx), c = await counts(t);
    const longest = t ? Math.max(...lines(t).map(l => [...l].length)) : 0;
    return { headline: words(c.lines, 'line'), rows: [['Lines with text', fmt(c.filled)], ['Empty lines', fmt(c.lines - c.filled)], ['Longest line', words(longest, 'character')]] };
  },
});

tool({
  id: 'text-reading-time', name: 'Work out the reading time', help: 'How long it takes to read, or to read aloud', glyph: '⏱',
  words: 'reading time calculator speaking time speech length how long to read words per minute presentation',
  fits: fit(35),
  options: [{ id: 'speed', label: 'Reading speed', type: 'choice', default: '238', choices: [
    { value: '180', label: 'Slow', help: '180 words a minute' }, { value: '238', label: 'Average', help: '238 words a minute' }, { value: '300', label: 'Fast', help: '300 words a minute' }] }],
  async run(ctx) {
    const c = await counts(await source(ctx)), wpm = +ctx.options.speed || 238;
    return { headline: c.words ? `${minutes(c.words, wpm).replace(/^about /, 'About ')} to read` : 'Nothing to read yet', rows: [
      ['Reading it aloud, or giving a talk', minutes(c.words, 150)], ['Words', fmt(c.words)], ['Speed', `${wpm} words a minute`]] };
  },
});

// Words as a person sees them (works for Chinese and Japanese too)
function wordList(t) {
  if (typeof Intl.Segmenter === 'function') {
    const s = new Intl.Segmenter(undefined, { granularity: 'word' });
    return [...s.segment(t)].filter(x => x.isWordLike).map(x => x.segment);
  }
  return t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
}
const STOP = new Set(`a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves i'm it's don't i've i'll you're that's there's`.split(/\s+/));
function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return Math.max(1, (w.match(/[aeiouy]{1,2}/g) || []).length);
}

tool({
  id: 'text-analyze', name: 'See the most-used words', help: 'Which words you use most, and how easy the text is to read', glyph: 'A↑',
  words: 'text analyzer word frequency most used words keyword density common words repeated words readability flesch statistics',
  fits: fit(40),
  options: [
    { id: 'skip', label: 'Leave out small words like “the” and “and”', type: 'check', default: true },
    { id: 'top', label: 'How many words to show', type: 'number', default: 20, min: 1, max: 500 },
  ],
  async run(ctx) {
    const t = await source(ctx);
    if (!t.trim()) return WAIT;
    const c = await counts(t), all = wordList(t);
    const freq = new Map();
    for (const w of all) { const k = w.toLocaleLowerCase(); if (ctx.options.skip && STOP.has(k.replace(/’/g, "'"))) continue; if (/^\d+$/.test(k)) continue; freq.set(k, (freq.get(k) || 0) + 1); }
    const top = [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, Math.max(1, ctx.options.top || 20));
    const longest = all.reduce((m, w) => ([...w].length > [...m].length ? w : m), '');
    const avgLen = all.length ? (all.reduce((s, w) => s + [...w].length, 0) / all.length).toFixed(1) : '0';
    const rows = [['Words', fmt(c.words)], ['Different words', fmt(new Set(all.map(w => w.toLocaleLowerCase())).size)], ['Average word length', `${avgLen} letters`], ['Longest word', longest], ['Sentences', fmt(c.sentences)], ['Words in a sentence, on average', c.sentences ? (c.words / c.sentences).toFixed(1) : '0']];
    const latin = all.filter(w => /^[a-z'’-]+$/i.test(w));
    if (latin.length > 30 && latin.length > all.length * 0.8 && c.sentences) {
      const ease = 206.835 - 1.015 * (latin.length / c.sentences) - 84.6 * (latin.reduce((s, w) => s + syllables(w), 0) / latin.length);
      const e = Math.max(0, Math.min(100, Math.round(ease)));
      rows.push(['Reading ease (English, 0–100)', `${e}: ${e >= 80 ? 'very easy' : e >= 60 ? 'easy' : e >= 50 ? 'fairly hard' : e >= 30 ? 'hard' : 'very hard'}`]);
    }
    return { headline: top.length ? `Most used: “${top[0][0]}”` : 'No words found', rows,
      table: { head: ['Word', 'Times', 'Share'], rows: top.map(([w, n]) => [w, fmt(n), `${((n / all.length) * 100).toFixed(1)}%`]) } };
  },
});

// ══ Capital letters ════════════════════════════════════════════
const CASE_VERIFIED = 'Proven: only the case of letters changes, for English, accented letters (É, Ł, Ž …), Greek and Russian. Numbers, punctuation and emoji are never touched.';
const caseRun = fn => async ctx => {
  const t = await source(ctx);
  if (!t) return WAIT;
  return out(await fn(t, await api()), 'text.txt', 'Done', 'Copy it, or save it as a file.');
};

tool({
  id: 'text-caps', name: 'Fix text typed in CAPITALS', help: 'Turns SHOUTING into normal sentences', draw: 't-caps', isNew: true,
  words: 'caps lock uppercase lowercase sentence case shouting capitals fix all caps',
  verified: CASE_VERIFIED + ' Works with accents: “CAFÉ” becomes “Café”.',
  input: IN('Paste the text typed in capitals', { placeholder: 'DEAR JOHN, THANK YOU FOR THE LOVELY FLOWERS.' }),
  fits: fit(55, t => (shouting(t) ? 95 : 20)),
  run: caseRun((t, a) => dec(a.fixCaps(enc(t)))),
});

tool({
  id: 'text-upper', name: 'Make text all CAPITALS', help: 'Every letter becomes a capital', glyph: 'ABC',
  words: 'uppercase upper case all caps capitals convert to uppercase', verified: CASE_VERIFIED, fits: fit(25),
  run: caseRun((t, a) => dec(a.upper(enc(t)))),
});

tool({
  id: 'text-lower', name: 'Make text all small letters', help: 'Every capital becomes a small letter', glyph: 'abc',
  words: 'lowercase lower case small letters convert to lowercase', verified: CASE_VERIFIED, fits: fit(25, t => (shouting(t) ? 60 : 20)),
  run: caseRun((t, a) => dec(a.lower(enc(t)))),
});

tool({
  id: 'text-title', name: 'Put Capitals At The Start Of Each Word', help: 'Title case for headings and names', glyph: 'Aa',
  words: 'title case capitalize each word headline case capitalise names proper case',
  verified: CASE_VERIFIED, fits: fit(25),
  options: [{ id: 'small', label: 'Keep little words like “of” and “the” small', type: 'check', default: true }],
  async run(ctx) { return caseRun((t, a) => dec(a.titleCase(enc(t), ctx.options.small ? 1 : 0)))(ctx); },
});

const CASES = [
  { value: 'upper', label: 'UPPERCASE' }, { value: 'lower', label: 'lowercase' }, { value: 'title', label: 'Title Case' },
  { value: 'sentence', label: 'Sentence case' }, { value: '0', label: 'camelCase' }, { value: '1', label: 'PascalCase' },
  { value: '2', label: 'snake_case' }, { value: '3', label: 'kebab-case' }, { value: '4', label: 'CONSTANT_CASE' },
  { value: '5', label: 'dot.case' }, { value: '6', label: 'path/case' },
];
const toCase = (a, t, c) => {
  const b = enc(t);
  if (c === 'upper') return dec(a.upper(b));
  if (c === 'lower') return dec(a.lower(b));
  if (c === 'title') return dec(a.titleCase(b, 1));
  if (c === 'sentence') return dec(a.fixCaps(a.lower(b)));
  return dec(a.caseJoin(b, +c));
};
tool({
  id: 'text-case', name: 'Change capital letters', help: 'UPPER, lower, Title, Sentence, camelCase, snake_case and more', glyph: 'A→a',
  words: 'case converter change case uppercase lowercase title case sentence case camelcase pascalcase snake_case kebab-case constant case dot case path case programming variable names',
  verified: `${CASE_VERIFIED} Tested: snake_case, kebab-case, CONSTANT_CASE, dot.case and path/case give the same result if you do them twice.`,
  fits: fit(45, t => (shouting(t) ? 70 : 40)),
  options: [{ id: 'to', label: 'Change it to', type: 'select', default: 'sentence', choices: CASES }],
  async run(ctx) {
    const t = await source(ctx);
    if (!t) return WAIT;
    const a = await api(), r = out(toCase(a, t, ctx.options.to || 'sentence'), 'text.txt', CASES.find(c => c.value === ctx.options.to)?.label || 'Done', 'Every style, for the first line:');
    const first = t.trim().split('\n')[0].slice(0, 60);
    r.rows = CASES.map(c => [c.label, toCase(a, first, c.value)]);
    return r;
  },
});

// Slugs: fold accents to plain letters first, then kebab-case in the core
const FOLD = { ß: 'ss', ẞ: 'SS', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'TH', ð: 'd', Ð: 'D', ı: 'i', '&': ' and ', '@': ' at ' };
const fold = s => s.replace(/[ßẞæÆœŒøØđĐłŁþÞðÐı&@]/g, c => FOLD[c]).normalize('NFKD').replace(/\p{M}/gu, '');
tool({
  id: 'text-slug', name: 'Make a web address from a title', help: '“Café & Tea!” becomes cafe-and-tea', glyph: 'a-b',
  words: 'slug generator url slug permalink seo friendly url web address kebab',
  input: IN('Type a title', { placeholder: 'My Trip to Zürich & Rome' }), fits: fit(15),
  options: [{ id: 'ascii', label: 'Only plain English letters and numbers', type: 'check', default: true }, { id: 'max', label: 'Longest it can be', type: 'number', default: 80, min: 5, unit: 'characters' }],
  async run(ctx) {
    const t = await source(ctx);
    if (!t.trim()) return WAIT;
    const a = await api();
    const slug = l => {
      let s = dec(a.caseJoin(enc(ctx.options.ascii ? fold(l) : l), 3));
      if (ctx.options.ascii) s = s.replace(/[^a-z0-9-]+/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
      const max = ctx.options.max || 80;
      if (s.length > max) s = s.slice(0, max).replace(/-[^-]*$/, '') || s.slice(0, max);
      return s;
    };
    const ls = lines(t).filter(l => l.trim());
    return ls.length === 1 ? { value: slug(ls[0]), sub: 'Use it at the end of a web address.' } : out(ls.map(slug).join('\n'), 'slugs.txt', words(ls.length, 'web address', 'web addresses'));
  },
});

// ══ Tidy up text ═══════════════════════════════════════════════
const tidy = (fn, name = 'text.txt') => async ctx => {
  const t = await source(ctx);
  if (!t) return WAIT;
  const r = await fn(t.replace(/\r\n?/g, '\n'), ctx.options || {}, ctx);
  return typeof r === 'string' ? out(r, name, 'Done', 'Copy it, or save it as a file.') : r;
};

tool({
  id: 'text-spaces', name: 'Remove extra spaces', help: 'Double spaces and tabs become one space', glyph: '␣',
  words: 'remove extra spaces double spaces whitespace collapse spaces tabs trim clean up text',
  verified: 'Tested on thousands of texts: it never makes the text longer, every letter is kept in the same order, and doing it twice changes nothing.',
  fits: fit(40),
  run: tidy(async t => dec((await api()).squeeze(enc(t)))),
});

const LINES_TESTED = 'Checked on thousands of random texts';
tool({
  id: 'text-trim', name: 'Remove spaces at the start and end of lines', help: 'Trims each line', glyph: '|a|',
  words: 'trim whitespace leading trailing spaces strip lines indent', fits: fit(20),
  verified: `${LINES_TESTED}: no line moves or goes, only spaces at the ends are taken off, and doing it twice changes nothing.`,
  options: [{ id: 'where', label: 'Remove spaces', type: 'choice', default: 'both', choices: [{ value: 'both', label: 'At both ends' }, { value: 'start', label: 'At the start only' }, { value: 'end', label: 'At the end only' }] }],
  run: tidy(async (t, o) => decRaw((await api()).trimLines(enc(t), o.where === 'start' ? 1 : o.where === 'end' ? 2 : 0))),
});

tool({
  id: 'text-empty-lines', name: 'Remove empty lines', help: 'Takes out blank lines', glyph: '⏎',
  words: 'remove empty lines blank lines delete blank rows', fits: fit(30),
  verified: `${LINES_TESTED}: only empty lines and spaces go, every word stays in its place, and doing it twice changes nothing.`,
  options: [{ id: 'keep', label: 'Keep one empty line between paragraphs', type: 'check', default: false }],
  run: tidy(async (t, o) => { const a = await api(); return decRaw(o.keep ? a.squeezeBlankLines(enc(t)) : a.dropBlankLines(enc(t))); }),
});

tool({
  id: 'text-dedupe', name: 'Remove repeated lines', help: 'Keeps the first of each line', glyph: '≠',
  words: 'remove duplicate lines unique lines deduplicate dedupe list distinct', fits: fit(30),
  verified: `${LINES_TESTED}: every different line is kept, the first time it comes and in its place; only repeats go, each one counted; and doing it twice changes nothing. It gives exactly what a slow, simple check gives.`,
  options: [{ id: 'icase', label: 'Treat capital and small letters as the same', type: 'check', default: true }, { id: 'trim', label: 'Ignore spaces at the ends of lines', type: 'check', default: true }, { id: 'blank', label: 'Keep empty lines', type: 'check', default: false }],
  run: tidy(async (t, o) => {
    const a = await api(), b = enc(t), flags = (o.icase ? 1 : 0) | (o.trim ? 2 : 0) | (o.blank ? 4 : 0);
    const gone = num(a.dedupeRemoved(b, flags));
    return out(decRaw(a.dedupeLines(b, flags)), 'text.txt', gone ? `Removed ${words(gone, 'repeated line')}` : 'No repeated lines', 'Copy it, or save it as a file.');
  }),
});

// The place of each line in the browser's alphabetical order (equal lines get the same place), 4 bytes a line.
// Only the order of the language comes from the browser; the sorting itself is done in the core.
function alphaRanks(t) {
  const ls = t.split('\n'), col = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const order = ls.map((_, i) => i).sort((i, j) => col.compare(ls[i], ls[j]));
  const r = new Uint32Array(ls.length);
  let k = 0;
  order.forEach((i, q) => { if (q && col.compare(ls[order[q - 1]], ls[i]) !== 0) k++; r[i] = k; });
  return new Uint8Array(r.buffer);
}
const SORT_MODES = { az: 0, za: 1, n: 2, nd: 3, len: 4, lend: 5 };
tool({
  id: 'text-sort', name: 'Sort lines', help: 'A to Z, Z to A, or by number', glyph: 'A↓Z',
  words: 'sort lines alphabetical order alphabetize a-z z-a sort list numbers natural sort by length', fits: fit(30),
  verified: `${LINES_TESTED}: the same lines come out, only in a new order, and they are always in order. Numbers are compared exactly, however long they are.`,
  options: [
    { id: 'how', label: 'Order', type: 'select', default: 'az', choices: [{ value: 'az', label: 'A to Z' }, { value: 'za', label: 'Z to A' }, { value: 'n', label: 'Numbers, smallest first' }, { value: 'nd', label: 'Numbers, biggest first' }, { value: 'len', label: 'Shortest line first' }, { value: 'lend', label: 'Longest line first' }] },
    { id: 'blank', label: 'Leave out empty lines', type: 'check', default: true },
  ],
  run: tidy(async (t, o) => {
    const mode = SORT_MODES[o.how] ?? 0;
    return decRaw((await api()).sortLines(enc(t), mode <= 3 ? alphaRanks(t) : new Uint8Array(0), mode, o.blank ? 1 : 0));
  }),
});

tool({
  id: 'text-reverse-lines', name: 'Reverse the order of lines', help: 'The last line comes first', glyph: '⇅',
  words: 'reverse lines flip order backwards list upside down order', fits: fit(15),
  verified: `${LINES_TESTED}: reversing twice gives back your text exactly.`,
  run: tidy(async t => decRaw((await api()).reverseLines(enc(t)))),
});

// Random bytes from the browser's secure random numbers (at most 64 KB a call).
function randomBytes(n) {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536)));
  return b;
}
tool({
  id: 'text-shuffle', name: 'Shuffle lines', help: 'Puts lines in a random order, for draws and quizzes', glyph: '⤮',
  words: 'shuffle lines randomize list random order raffle draw names hat', fits: fit(15),
  live: false, action: 'Shuffle the lines',
  verified: `Proven for every list size: each random pick is fair, with no place favoured. ${LINES_TESTED}: the same lines come out, none lost and none doubled, and for three lines each of the six orders comes from exactly one set of picks.`,
  options: [{ id: 'blank', label: 'Leave out empty lines', type: 'check', default: true }],
  run: tidy(async (t, o) => {
    const a = await api(), b = enc(t), n = num(a.lineTotal(b));
    const r = decRaw(a.shuffleLines(b, randomBytes(4 * (3 * n + 64)), o.blank === false ? 1 : 0));
    const count = r ? r.split('\n').length : 0;
    return { ...out(r, 'shuffled.txt', 'Shuffled', `${words(count, 'line')} in a random order. Each order is equally likely.`), again: true, label: { again: 'Shuffle again' } };
  }),
});

tool({
  id: 'text-number-lines', name: 'Add line numbers', help: '1, 2, 3 … at the start of each line', glyph: '1.',
  words: 'add line numbers number lines numbering list prefix', fits: fit(20),
  verified: `${LINES_TESTED}: every line gets the next number, and taking the numbers off again gives back your text exactly.`,
  options: [
    { id: 'start', label: 'Start at', type: 'number', default: 1 },
    { id: 'style', label: 'Style', type: 'select', default: '. ', choices: [{ value: '. ', label: '1. Text' }, { value: ') ', label: '1) Text' }, { value: ': ', label: '1: Text' }, { value: '\t', label: '1 (tab) Text' }] },
    { id: 'skip', label: 'Don’t number empty lines', type: 'check', default: true },
  ],
  run: tidy(async (t, o) => {
    const st = Number.isFinite(o.start) && Math.abs(o.start) < 1e15 ? Math.trunc(o.start) : 1;
    return decRaw((await api()).numberLines(enc(t), BigInt(st), enc(o.style ?? '. '), o.skip ? 1 : 0));
  }),
});

tool({
  id: 'text-quotes', name: 'Turn curly quotes into straight ones', help: '“Smart quotes” become "plain quotes"', glyph: '“→"',
  words: 'smart quotes to straight quotes curly quotes apostrophes fix quotes dashes ellipsis plain text', fits: fit(20),
  verified: 'Proven for every character: only quote marks change (and, if you choose, dashes, “…”, odd spaces and invisible characters); letters, digits and other plain signs are never touched. Doing it twice changes nothing.',
  options: [{ id: 'more', label: 'Also make dashes, “…” and odd spaces plain', type: 'check', default: true }],
  run: tidy(async (t, o) => decRaw((await api()).plainQuotes(enc(t), o.more ? 1 : 0))),
});

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template,head').forEach(e => e.remove());
  const BLOCK = /^(P|DIV|H[1-6]|LI|TR|BR|SECTION|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|TABLE|UL|OL|DL|DT|DD|FIGURE|HR|ADDRESS|NAV|ASIDE|MAIN)$/;
  let s = '';
  const walk = n => {
    if (n.nodeType === 3) { s += n.parentElement?.closest('pre') ? n.data : n.data.replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const block = BLOCK.test(n.tagName);
    if (n.tagName === 'LI') s += '\n• ';
    else if (block) s += '\n';
    if (n.tagName === 'TD' || n.tagName === 'TH') s += '\t';
    for (const c of n.childNodes) walk(c);
    if (block && /^(P|H[1-6]|BLOCKQUOTE|PRE|TABLE|UL|OL)$/.test(n.tagName)) s += '\n';
  };
  walk(doc.body || doc.documentElement);
  return s;
}
tool({
  id: 'text-strip-html', name: 'Remove HTML tags', help: 'Keeps only the words of a web page', glyph: '</>',
  words: 'strip html tags remove html markup html to text plain text extract text from html',
  input: IN('Paste HTML', { accept: '.html,.htm,.xml,.txt,text/html' }),
  fits: items => (isText(items, ['html']) ? 65 : isText(items) && /<\/?[a-z][^>]*>/i.test(pastedText(items)) ? 85 : 0),
  // the browser reads the HTML; the core tidies the lines (spaces at the ends, at most one empty line in a row)
  run: tidy(async t => decRaw((await api()).tidyHtmlText(enc(htmlToText(t))))),
});

tool({
  id: 'text-whitespace', name: 'Show hidden spaces and tabs', help: 'See spaces, tabs and invisible characters', glyph: '·¶',
  words: 'whitespace visualizer show invisible characters hidden spaces tabs non-breaking space zero width line endings',
  fits: fit(15),
  verified: 'Proven for every character: each space, tab or invisible character is shown by a visible mark, and nothing else changes.',
  run: tidy(async t => {
    const a = await api(), b = enc(t), n = k => fmt(num(a.hiddenCount(b, k)));
    return { headline: 'Here is what is hidden', sub: '· space   → tab   ⍽ non-breaking space   ⸱ invisible character   ¶ end of line', text: decRaw(a.showHidden(b)),
      rows: [['Spaces', n(0)], ['Tabs', n(1)], ['Non-breaking spaces', n(2)], ['Invisible characters', n(3)], ['Lines ending in a space', n(4)]] };
  }),
});

const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
tool({
  id: 'text-replace', name: 'Find and replace', help: 'Change a word or phrase everywhere at once', glyph: 'a→b',
  words: 'find and replace search replace substitute regex regular expression change word',
  fits: fit(35),
  showOptions: true,
  options: [
    { id: 'find', label: 'Find', type: 'text', default: '', placeholder: 'colour' },
    { id: 'with', label: 'Replace with', type: 'text', default: '', placeholder: 'color' },
    { id: 'case', label: 'Capital letters must match', type: 'check', default: false },
    { id: 'whole', label: 'Whole words only', type: 'check', default: false },
    { id: 'regex', label: 'Use a regular expression (for programmers)', type: 'check', default: false },
  ],
  verified: 'Without a regular expression: checked on thousands of random texts. When the word is not found nothing changes; capital letters are ignored unless you ask; and changing a word into one that is not in the text, and back again, gives your text back exactly.',
  run: tidy(async (t, o) => {
    if (!o.find) return { sub: 'Type the word to find, and what to put instead.' };
    if (!o.regex) {
      // plain words: the core finds and replaces (capitals ignored unless asked, whole words if asked)
      const a = await api(), b = enc(t), flags = (o.case ? 1 : 0) | (o.whole ? 2 : 0);
      const n = num(a.replaceCount(b, enc(o.find), flags));
      return out(decRaw(a.replacePlain(b, enc(o.find), enc(o.with ?? ''), flags)), 'text.txt', n ? `Replaced ${words(n, 'time')}` : 'Not found', n ? 'Copy it, or save it as a file.' : `“${o.find}” isn’t in the text.`);
    }
    let re;
    try {
      let p = o.regex ? o.find : reEsc(o.find);
      if (o.whole) p = `(?<![\\p{L}\\p{N}_])(?:${p})(?![\\p{L}\\p{N}_])`;
      re = new RegExp(p, `g${o.case ? '' : 'i'}u`);
    } catch { throw new Error('That pattern isn’t a valid regular expression. Check the brackets, or untick “Use a regular expression”.'); }
    const n = (t.match(re) || []).length;
    const r = t.replace(re, o.with);
    return out(r, 'text.txt', n ? `Replaced ${words(n, 'time')}` : 'Not found', n ? 'Copy it, or save it as a file.' : `“${o.find}” isn’t in the text.`);
  }),
});

// Text copied out of an e-mail or a PDF: lines broken in the middle of sentences, hyphens, odd spaces (all in the core)
tool({
  id: 'text-unwrap', name: 'Clean up text copied from an email or PDF', help: 'Joins broken lines and fixes the spacing', glyph: '↵→',
  words: 'remove line breaks join lines unwrap text pdf copy paste fix broken lines email reformat hyphenation clean up pasted text',
  fits: fit(50, t => (/[^\n.!?:]\n[a-z]/.test(t) || /-\n[a-z]/.test(t) ? 80 : /\n/.test(t) ? 40 : 10)),
  options: [
    { id: 'quotes', label: 'Remove the “>” marks of replied e-mails', type: 'check', default: true },
    { id: 'pages', label: 'Remove lines with only a page number', type: 'check', default: true },
    { id: 'all', label: 'Join every line of a paragraph, even after a full stop', type: 'check', default: false },
  ],
  verified: `${LINES_TESTED}: apart from the page numbers and reply marks you choose to remove, every letter is kept, in order (only spaces, line breaks and the hyphens of split words go), and doing it twice changes nothing.`,
  run: tidy(async (t, o) => out(decRaw((await api()).unwrapText(enc(t), (o.quotes ? 1 : 0) | (o.pages ? 2 : 0) | (o.all ? 4 : 0))), 'cleaned.txt', 'Cleaned up', 'Copy it, or save it as a file.')),
});

// ══ Pick things out of text ════════════════════════════════════
const FIND_VERIFIED = `${LINES_TESTED}: everything listed is copied exactly from your text, and nothing is cut short or run together.`;
const extract = (id, name, help, glyph, wordsTxt, fn, noun, test) => tool({
  id, name, help, glyph, words: wordsTxt, verified: FIND_VERIFIED,
  fits: fit(20, t => (test(t) ? 60 : 0)),
  options: [{ id: 'unique', label: 'Leave out repeats', type: 'check', default: true }, { id: 'sort', label: 'Sort A to Z', type: 'check', default: false }],
  run: tidy(async (t, o) => {
    const a = await api();
    let found = a[fn](enc(t));
    if (o.unique) found = a.dedupeLines(found, 1); // capitals ignored, the first of each kept
    let list = found.length ? decRaw(found).split('\n') : [];
    if (o.sort) list.sort(new Intl.Collator(undefined, { numeric: true }).compare);
    if (!list.length) return { headline: `No ${noun[1]} found` };
    return out(list.join('\n'), `${noun[1].replace(/\s+/g, '-')}.txt`, `Found ${words(list.length, noun[0], noun[1])}`, 'One on each line.');
  }),
});
// Quick guesses for fits() only (it cannot wait for the core); the tools themselves use the core.
const LOOKS_URL = /\b(?:https?:\/\/|www\.)[^\s<>"'`]/i;
const LOOKS_EMAIL = /[\p{L}\p{N}._%+-]@[\p{L}\p{N}-]+\.\p{L}{2,}/u;
const LOOKS_PHONE = /(?:\+|\b00)?\(?\d[\d \t().\-–]{5,}\d\b/;
extract('text-urls', 'Find the web addresses in text', 'Pulls out every link', 'www', 'extract urls links web addresses find links get urls from text',
  'findUrls', ['web address', 'web addresses'], t => LOOKS_URL.test(t));
extract('text-emails', 'Find the email addresses in text', 'Pulls out every email address', '@', 'extract emails email extractor email addresses find emails',
  'findEmails', ['email address', 'email addresses'], t => /\S@\S+\.\w/.test(t));
extract('text-phones', 'Find the phone numbers in text', 'Pulls out every phone number', '☎', 'extract phone numbers telephone numbers mobile numbers find phone numbers',
  'findPhones', ['phone number', 'phone numbers'], t => LOOKS_PHONE.test(t));
extract('text-hashtags', 'Find the hashtags in text', 'Every #hashtag', '#', 'extract hashtags find hashtags social media tags',
  'findHashtags', ['hashtag', 'hashtags'], t => /(^|\s)#\p{L}/u.test(t));
extract('text-mentions', 'Find the @mentions in text', 'Every @name', '@me', 'extract mentions usernames handles at names twitter instagram',
  'findMentions', ['mention', 'mentions'], t => /(^|\s)@\w/.test(t));

// Exact decimals from the core ("-1234.5") in the reader's own way of writing numbers. Intl formats the
// decimal text itself, so long numbers keep every digit where the browser can.
const NUMFMT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 });
const showDec = d => NUMFMT.format(d);
tool({
  id: 'text-numbers', name: 'Find the numbers in text and add them up', help: 'Lists every number, with the total', glyph: '∑',
  words: 'extract numbers find numbers sum numbers in text add up total average numbers from text',
  fits: fit(20, t => ((t.match(/\d+/g) || []).length > 3 ? 45 : 0)),
  verified: 'Checked on thousands of random examples: the numbers are added up exactly, with no rounding errors, however many there are; 1,234,567 is read as one number; and the average always lies between the smallest and the biggest.',
  run: tidy(async t => {
    const a = await api(), b = enc(t), stats = decRaw(a.numberStats(b));
    if (!stats) return { headline: 'No numbers found' };
    const [sum, avg, lo, hi, n] = stats.split('\n');
    return { ...out(decRaw(a.findNumbers(b)), 'numbers.txt', `Total: ${showDec(sum)}`, `From ${words(+n, 'number')}, one on each line below.`),
      rows: [['Total', showDec(sum)], ['Average', showDec(avg)], ['Smallest', showDec(lo)], ['Biggest', showDec(hi)], ['How many', fmt(n)]] };
  }),
});

// ══ Compare ════════════════════════════════════════════════════
async function diffTokens(a, b, key = x => x) {
  const ids = new Map(), id = x => { const k = key(x); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); };
  const pack = xs => new Uint8Array(Uint32Array.from(xs, id).buffer);
  const ops = (await api()).diff(pack(a), pack(b));
  const steps = [];
  let i = 0, j = 0;
  for (const op of ops) { if (op === 0) steps.push([0, a[i++], b[j++]]); else if (op === 1) steps.push([1, a[i++]]); else steps.push([2, b[j++]]); }
  return steps;
}
const BOX = 'ui-panel ui-pre ui-diff wide';
async function compare(a, b, o) {
  a = a.replace(/\r\n?/g, '\n'); b = b.replace(/\r\n?/g, '\n');
  const norm = s => { let x = s; if (o.space) x = x.replace(/\s+/g, ' ').trim(); if (o.icase) x = x.toLocaleLowerCase(); return x; };
  if (o.by === 'words') {
    const tok = s => s.match(/\s+|[\p{L}\p{N}'’_-]+|[^\s\p{L}\p{N}]/gu) || [];
    const steps = await diffTokens(tok(a), tok(b), norm);
    let add = 0, del = 0;
    const html = steps.map(([op, x, y]) => {
      if (op === 0) return esc(y);
      if (/^\s+$/.test(x)) return esc(x);
      if (op === 1) { del++; return `<del>${esc(x)}</del>`; }
      add++; return `<ins>${esc(x)}</ins>`;
    }).join('');
    return { headline: add + del ? words(add + del, 'difference') : 'The two texts are the same', html: `<div class="${BOX} ui-diff--words">${html}</div>`,
      rows: [['Words added', fmt(add)], ['Words taken out', fmt(del)]], sub: add + del ? 'Red with a line through: taken out. Green underlined: added.' : undefined };
  }
  const steps = await diffTokens(a.split('\n'), b.split('\n'), norm);
  let add = 0, del = 0, same = 0;
  const parts = [];
  steps.forEach(([op, x, y], k) => {
    if (op === 0) {
      same++;
      const near = [-2, -1, 1, 2].some(d => steps[k + d] && steps[k + d][0] !== 0);
      if (near) parts.push(`<div>  ${esc(y)}</div>`);
      else if (parts.at(-1) !== '…') parts.push('…');
    } else if (op === 1) { del++; parts.push(`<del>− ${esc(x)}</del>`); }
    else { add++; parts.push(`<ins>+ ${esc(x)}</ins>`); }
  });
  const html = parts.map(p => (p === '…' ? '<div class="ui-label">⋯ lines that are the same ⋯</div>' : p)).join('');
  return { headline: add + del ? words(add + del, 'line changed', 'lines changed') : 'The two texts are the same',
    sub: add + del ? 'Red: only in the first text. Green: only in the second.' : undefined,
    html: add + del ? `<div class="${BOX} ui-diff--lines">${html}</div>` : undefined, rows: [['Lines added', fmt(add)], ['Lines taken out', fmt(del)], ['Lines the same', fmt(same)]] };
}
const DIFF_VERIFIED = 'Tested: the list of changes always turns the first text into the second, and it is the shortest list possible (Myers’ method, written in CleverLang).';
const DIFF_OPTS = [
  { id: 'by', label: 'Compare', type: 'choice', default: 'lines', choices: [{ value: 'lines', label: 'Line by line' }, { value: 'words', label: 'Word by word' }] },
  { id: 'icase', label: 'Ignore capital letters', type: 'check', default: false },
  { id: 'space', label: 'Ignore extra spaces', type: 'check', default: true },
];
tool({
  id: 'text-diff', name: 'Compare two texts', help: 'See what was added and taken out', glyph: 'A≠B',
  words: 'compare text diff checker difference between two texts compare documents changes track changes',
  verified: DIFF_VERIFIED, input: { type: 'none' }, fits: undefined, showOptions: true,
  options: [
    { id: 'a', label: 'First text (the old one)', type: 'textarea', default: '', placeholder: 'Paste the first version here' },
    { id: 'b', label: 'Second text (the new one)', type: 'textarea', default: '', placeholder: 'Paste the second version here' },
    ...DIFF_OPTS,
  ],
  async run({ options: o }) {
    if (!o.a && !o.b) return { sub: 'Paste two versions of a text. The differences show here.' };
    return compare(o.a || '', o.b || '', o);
  },
});
tool({
  id: 'text-diff-files', name: 'Compare two text files', help: 'See what changed between two versions', glyph: 'A≠B',
  words: 'compare files diff two files difference text files versions',
  verified: DIFF_VERIFIED, live: false, showOptions: false,
  input: { type: 'files', kinds: ['text', 'markdown', 'code', 'csv', 'subtitles', 'html', 'xml', 'json', 'yaml'], multiple: true, noun: 'two text files', label: 'Choose two text files', accept: '.txt,.md,.csv,.json,.html,.xml,.srt,.vtt,.yml,.yaml,.js,.py,.css,text/*' },
  fits: items => (items.length === 2 && items.every(i => ['text', 'markdown', 'code', 'csv', 'subtitles', 'html', 'xml', 'json', 'yaml'].includes(i.kind)) ? 88 : 0),
  title: () => 'Compare the two files', helpFor: items => `See what changed between “${items[0].name}” and “${items[1].name}”`,
  options: DIFF_OPTS,
  async run({ items, options }) {
    if (items.length !== 2) throw new Error('Choose exactly two text files to compare.');
    const [a, b] = await Promise.all(items.map(i => i.text ?? i.file.text()));
    const r = await compare(a, b, options);
    r.sub = `“${items[0].name}” → “${items[1].name}”. ${r.sub || ''}`.trim();
    return r;
  },
});

tool({
  id: 'text-dup-words', name: 'Find words typed twice', help: 'Catches “the the” and similar slips', glyph: 'a a',
  words: 'duplicate words repeated words double words typo checker proofreading the the',
  fits: fit(25, t => (/\b(\p{L}+)\s+\1\b/iu.test(t) ? 70 : 25)),
  verified: `${LINES_TESTED}: every word typed twice is found and written once; fixing only takes the repeats out and never adds or changes anything; and fixing again changes nothing.`,
  options: [{ id: 'fix', label: 'Give me the text with them fixed', type: 'check', default: true }],
  run: tidy(async (t, o) => {
    const a = await api(), b = enc(t), f = a.dupWordsFound(b), dv = new DataView(f.buffer, f.byteOffset, f.byteLength), found = [];
    for (let i = 0; i + 12 <= f.length; i += 12) found.push([`Line ${dv.getUint32(i, true)}`, `“${decRaw(b.subarray(dv.getUint32(i + 4, true), dv.getUint32(i + 8, true)))}”`]);
    if (!found.length) return { headline: 'No words typed twice', sub: 'Nothing like “the the” in this text.' };
    const r = o.fix ? out(decRaw(a.dupWordsFixed(b)), 'fixed.txt', `Found ${words(found.length, 'word')} typed twice`, 'The text below has them fixed.') : { headline: `Found ${words(found.length, 'word')} typed twice` };
    r.table = { head: ['Where', 'What'], rows: found };
    return r;
  }),
});

tool({
  id: 'text-phrases', name: 'Find repeated phrases', help: 'Groups of words you use again and again', glyph: '“…”×2',
  words: 'repeated phrases n-grams phrase frequency repetitive writing overused phrases',
  fits: fit(20),
  options: [{ id: 'min', label: 'Words in a phrase', type: 'select', default: '3', choices: [2, 3, 4, 5, 6].map(n => ({ value: String(n), label: `${n} or more` })) }],
  verified: `${LINES_TESTED}: every phrase listed really comes that many times, a phrase said twice is always found, and the most frequent come first.`,
  run: tidy(async (t, o) => {
    // the browser splits the words (it knows Chinese and Japanese); the core counts the phrases
    const min = +o.min || 3, res = decRaw((await api()).repeatedPhrases(enc(wordList(t).join('\n')), min));
    const rows = res ? res.split('\n').map(l => { const i = l.indexOf(' '); return [l.slice(i + 1), +l.slice(0, i)]; }) : [];
    if (!rows.length) return { headline: 'No repeated phrases', sub: `No group of ${min} or more words appears twice.` };
    return { headline: `Found ${words(rows.length, 'repeated phrase')}`, table: { head: ['Phrase', 'Times'], rows: rows.map(([p, k]) => [p, fmt(k)]) } };
  }),
});

// ══ Markdown ═══════════════════════════════════════════════════
const mdFit = (score, pasteScore) => items => (isText(items, ['markdown']) ? score : looksMd(pastedText(items)) ? pasteScore : 0);
const looksMd = t => /^#{1,6}\s|\*\*[^*]+\*\*|^\s*[-*]\s|\[[^\]]+\]\([^)]+\)|^```/m.test(t);
const marked = () => esm(CDN.marked).then(m => m.marked);
// Markdown → HTML with clever-markdown (CommonMark 0.31.2 + GFM, app/clever/); marked if it can't load or fails.
// Raw HTML passes through as it did with marked, except GFM's tag filter (<script>, <iframe>, <style>… made inert);
// the preview shows it in a sandboxed frame with no scripts and no network.
// cleverMd() → run(f): f(clever-markdown), or undefined when it is missing or fails
const cleverMd = () => import('../clever/index.js').then(C => C.markdown().then(md => f => C.tryLib('markdown', md, f))).catch(() => () => undefined);
const mdHtml = async t => (await cleverMd())(m => m.toHtml(t, { gfm: true })) ?? (await marked()).parse(t, { gfm: true, breaks: false, async: false });
// [text, address, 'Link' | 'Picture'] for every link and picture, in order, from the HTML (DOMParser: nothing runs or
// loads). Links and pictures written as HTML inside the Markdown count too. A link's text is its plain text, or its picture's.
const flat = s => (s || '').replace(/\s+/g, ' ').trim();
const mdLinksOf = html => [...new DOMParser().parseFromString(html, 'text/html').body.querySelectorAll('a[href], img')]
  .map(e => e.tagName === 'IMG' ? [flat(e.getAttribute('alt')), e.getAttribute('src') || '', 'Picture']
    : [flat(e.textContent) || flat(e.querySelector('img')?.getAttribute('alt')), e.getAttribute('href'), 'Link']);
const markedLinks = async t => {
  const m = await marked(), rows = [];
  const walk = toks => { for (const k of toks || []) { if (k.type === 'link') rows.push([k.text || '', k.href, 'Link']); else if (k.type === 'image') rows.push([k.text || '', k.href, 'Picture']); walk(k.tokens); if (k.items) walk(k.items); if (k.rows) k.rows.flat().forEach(c => walk(c.tokens)); if (k.header) k.header.forEach(c => walk(c.tokens)); } };
  walk(m.lexer(t));
  return rows;
};
const PREVIEW_CSS = 'body{font:18px/1.6 system-ui,sans-serif;max-width:46rem;margin:1rem auto;padding:0 1rem;color:#111}img{max-width:100%}pre{background:#f4f4f4;padding:.75rem;overflow:auto}code{background:#f4f4f4;padding:.1em .3em}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.3em .6em}blockquote{border-left:4px solid #ccc;margin:0;padding-left:1rem;color:#444}';
// Shown in a sandboxed frame: no scripts run, and nothing is fetched from the internet.
const frame = body => `<iframe class="ui-paper" title="Preview" sandbox="" referrerpolicy="no-referrer" srcdoc="${esc(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'"><style>${PREVIEW_CSS}</style>${body}`)}"></iframe>`;

tool({
  id: 'text-md-preview', name: 'See how Markdown will look', help: 'Shows headings, lists and links as they will appear', glyph: 'M↓',
  words: 'markdown preview viewer render markdown md viewer readme preview',
  input: IN('Type or paste Markdown', { placeholder: '# A heading\n\nSome **bold** text and a [link](https://example.com).' }),
  fits: mdFit(90, 65),
  async run(ctx) { const t = await source(ctx); if (!t.trim()) return WAIT; return { html: frame(await mdHtml(t)), sub: 'Pictures from the internet are not loaded, so nothing leaves this computer.' }; },
});

tool({
  id: 'text-md-html', name: 'Turn Markdown into HTML', help: 'For web pages and e-mails', glyph: 'M→<>',
  words: 'markdown to html convert md to html markdown converter',
  input: IN('Type or paste Markdown'), fits: mdFit(55, 45),
  options: [{ id: 'page', label: 'Make a complete web page', type: 'check', default: false }],
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    let h = (await mdHtml(t)).trim();
    if (ctx.options.page) h = `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc((t.match(/^#\s+(.+)$/m) || [, 'Document'])[1])}</title>\n<style>${PREVIEW_CSS}</style>\n</head>\n<body>\n${h}\n</body>\n</html>\n`;
    return { headline: 'Here is the HTML', text: h, files: [{ blob: textBlob(h, 'text/html'), name: 'page.html' }] };
  },
});

tool({
  id: 'text-html-md', name: 'Turn HTML into Markdown', help: 'Clean, simple text from a web page', glyph: '<>→M',
  words: 'html to markdown convert html to md turndown',
  input: IN('Paste HTML', { accept: '.html,.htm,text/html' }),
  fits: items => (isText(items, ['html']) ? 55 : isText(items) && /<(p|div|h\d|a|ul|table)\b/i.test(pastedText(items)) ? 50 : 0),
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    const [{ default: TurndownService }, gfm] = await Promise.all([esm(CDN.turndown), esm(CDN.turndownGfm)]);
    const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
    td.use(gfm.gfm); td.remove(['script', 'style', 'noscript']);
    const doc = new DOMParser().parseFromString(t, 'text/html');
    const md = td.turndown(doc.body).trim();
    return out(md, 'text.md', 'Here is the Markdown', 'Copy it, or save it as a file.');
  },
});

tool({
  id: 'text-md-toc', name: 'Make a table of contents for Markdown', help: 'A linked list of all the headings', glyph: 'TOC',
  words: 'markdown table of contents toc generator headings readme',
  input: IN('Paste your Markdown'), fits: mdFit(40, 35),
  verified: 'Checked on thousands of random documents: every link in the contents is different, so each one goes to its own heading. The links match the ones GitHub makes, on examples.',
  options: [{ id: 'depth', label: 'Headings to include', type: 'select', default: '3', choices: [{ value: '2', label: 'Levels 1–2' }, { value: '3', label: 'Levels 1–3' }, { value: '4', label: 'Levels 1–4' }, { value: '6', label: 'All levels' }] }],
  run: tidy(async (t, o) => {
    const a = await api(), b = enc(t), n = num(a.mdHeadings(b));
    if (!n) return { headline: 'No headings found', sub: 'Headings in Markdown start with #, like “# Introduction”.' };
    return out(decRaw(a.mdToc(b, +o.depth || 3)), 'contents.md', `${words(n, 'heading')} found`, 'Paste this near the top of your document.');
  }),
});

tool({
  id: 'text-md-links', name: 'List the links in Markdown', help: 'Every link and picture, with its address', glyph: '[ ]( )',
  words: 'markdown link extractor list links urls images in markdown readme links',
  input: IN('Paste your Markdown'), fits: mdFit(35, 35),
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    const html = (await cleverMd())(m => m.toHtml(t, { gfm: true }));
    const rows = html === undefined ? await markedLinks(t) : mdLinksOf(html);
    if (!rows.length) return { headline: 'No links found' };
    return { headline: `Found ${words(rows.length, 'link')}`, table: { head: ['Text', 'Address', 'Kind'], rows }, text: rows.map(r => r[1]).join('\n'), files: [{ blob: textBlob(rows.map(r => r[1]).join('\n')), name: 'links.txt' }] };
  },
});

tool({
  id: 'text-md-format', name: 'Tidy up Markdown', help: 'Neat lists, headings and tables', glyph: 'M✓',
  words: 'markdown formatter prettier beautify format markdown tidy md lint',
  input: IN('Paste your Markdown'), fits: mdFit(45, 30),
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    const [prettier, md] = await Promise.all([esm(CDN.prettier), esm(CDN.prettierMd)]);
    let r;
    try { r = await prettier.format(t, { parser: 'markdown', plugins: [md.default || md], proseWrap: 'preserve' }); }
    catch { throw new Error('We couldn’t read this as Markdown. Check for an unfinished table or code block.'); }
    return out(r, 'tidy.md', r === t ? 'It was already tidy' : 'Tidied', 'Copy it, or save it as a file.');
  },
});

// ══ Placeholder text ═══════════════════════════════════════════
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum curabitur pretium tincidunt lacus nunc pulvinar sapien ligula vitae porta mauris faucibus integer quam nisl'.split(' ');
const pick = a => a[randomInt(a.length)];
const sentence = () => { const n = 6 + randomInt(10), w = Array.from({ length: n }, () => pick(LOREM)); if (n > 9) w[3 + randomInt(n - 6)] += ','; const s = w.join(' '); return s[0].toUpperCase() + s.slice(1) + '.'; };
const para = () => Array.from({ length: 4 + randomInt(4) }, sentence).join(' ');
tool({
  id: 'text-lorem', name: 'Make placeholder text', help: 'Lorem ipsum for layouts and mock-ups', glyph: 'Lor',
  words: 'lorem ipsum generator placeholder text dummy text filler text', input: { type: 'none' }, fits: undefined,
  options: [
    { id: 'n', label: 'How many', type: 'number', default: 3, min: 1, max: 500 },
    { id: 'unit', label: 'Of', type: 'choice', default: 'p', choices: [{ value: 'p', label: 'Paragraphs' }, { value: 's', label: 'Sentences' }, { value: 'w', label: 'Words' }] },
    { id: 'classic', label: 'Start with “Lorem ipsum dolor sit amet”', type: 'check', default: true },
  ],
  async run({ options: o }) {
    const n = Math.max(1, Math.min(500, Math.round(o.n || 3)));
    let t = o.unit === 'w' ? Array.from({ length: n }, () => pick(LOREM)).join(' ') : o.unit === 's' ? Array.from({ length: n }, sentence).join(' ') : Array.from({ length: n }, para).join('\n\n');
    if (o.classic) { const head = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit'; t = o.unit === 'w' ? head.split(' ').concat(t.split(' ')).slice(0, n).join(' ').replace(/,$/, '') : `${head}. ${t.replace(/^[^.]*\.\s*/, o.unit === 's' && n === 1 ? '' : '')}`; if (o.unit === 's' && n === 1) t = `${head}.`; }
    return out(t, 'lorem-ipsum.txt', 'Here is your placeholder text', 'It changes each time. Copy it, or save it as a file.');
  },
});

// ══ Fancy letters ══════════════════════════════════════════════
const STYLES = [
  { s: 1, label: '𝐁𝐨𝐥𝐝', name: 'Bold' }, { s: 4, label: '𝗕𝗼𝗹𝗱 𝘀𝗮𝗻𝘀', name: 'Bold sans' }, { s: 2, label: '𝐼𝑡𝑎𝑙𝑖𝑐', name: 'Italic' },
  { s: 5, label: '𝘐𝘵𝘢𝘭𝘪𝘤 𝘴𝘢𝘯𝘴', name: 'Italic sans' }, { s: 3, label: '𝑩𝒐𝒍𝒅 𝒊𝒕𝒂𝒍𝒊𝒄', name: 'Bold italic' }, { s: 6, label: '𝒞𝓊𝓇𝓈𝒾𝓋ℯ', name: 'Cursive' },
  { s: 7, label: '𝓑𝓸𝓵𝓭 𝓬𝓾𝓻𝓼𝓲𝓿𝓮', name: 'Bold cursive' }, { s: 8, label: '𝔊𝔬𝔱𝔥𝔦𝔠', name: 'Gothic' }, { s: 9, label: '𝕆𝕦𝕥𝕝𝕚𝕟𝕖', name: 'Outline' },
  { s: 10, label: '𝚃𝚢𝚙𝚎𝚠𝚛𝚒𝚝𝚎𝚛', name: 'Typewriter' }, { s: 11, label: 'Ⓑⓤⓑⓑⓛⓔ', name: 'Bubble' }, { s: 12, label: 'Sᴍᴀʟʟ ᴄᴀᴘs', name: 'Small capitals' },
  { s: 13, label: 'Ｗｉｄｅ', name: 'Wide' }, { s: 14, label: 'S̶t̶r̶u̶c̶k̶', name: 'Struck through' }, { s: 15, label: 'U̲n̲d̲e̲r̲l̲i̲n̲e̲d̲', name: 'Underlined' },
  { s: 'flip', label: 'uʍop ǝpısdn', name: 'Upside down' },
];
const FANCY_VERIFIED = 'Proven for every letter: turning fancy letters back into plain ones gives exactly the letters you typed. Accents, emoji and other writing are left as they are.';
const fancyOf = (a, t, s) => dec(s === 'flip' ? a.flip(enc(t)) : a.fancy(enc(t), s));
const FANCY_NOTE = 'Fancy letters may not be read out by screen readers, and some phones show them as boxes.';
tool({
  id: 'text-fancy', name: 'Make fancy letters for social media', help: '𝐁𝐨𝐥𝐝, 𝒞𝓊𝓇𝓈𝒾𝓋ℯ, Ⓑⓤⓑⓑⓛⓔ and more to copy and paste', glyph: '𝓐𝓪', isNew: true,
  words: 'fancy text generator fonts for instagram bio facebook twitter unicode fonts bold italic cursive script gothic outline bubble letters small caps wide strikethrough cool text',
  verified: FANCY_VERIFIED, fits: fit(20),
  input: IN('Type your text', { placeholder: 'Happy birthday Mum' }),
  options: [{ id: 'style', label: 'Style', type: 'select', default: '1', choices: STYLES.map(x => ({ value: String(x.s), label: `${x.name}: ${x.label}` })) }],
  async run(ctx) {
    const t = await source(ctx); if (!t) return WAIT;
    const a = await api(), s = ctx.options.style === 'flip' ? 'flip' : +ctx.options.style || 1;
    const r = out(fancyOf(a, t, s), 'fancy.txt', 'Copy it and paste it anywhere', FANCY_NOTE);
    const first = t.split('\n')[0].slice(0, 40);
    r.rows = STYLES.map(x => [x.name, fancyOf(a, first, x.s)]);
    return r;
  },
});
const fancyTool = (id, name, help, glyph, s, wordsTxt) => tool({
  id, name, help, glyph, words: `${wordsTxt} fancy text unicode font copy paste`, verified: FANCY_VERIFIED, fits: fit(10),
  input: IN('Type your text'),
  async run(ctx) { const t = await source(ctx); if (!t) return WAIT; return out(fancyOf(await api(), t, s), 'fancy.txt', 'Copy it and paste it anywhere', FANCY_NOTE); },
});
fancyTool('text-bold', 'Make bold letters to copy and paste', 'For posts and names where you can’t use bold', '𝐁', 1, 'bold text generator bold font facebook instagram');
fancyTool('text-italic', 'Make italic letters to copy and paste', 'Slanted letters for posts', '𝐼', 2, 'italic text generator italic font');
fancyTool('text-cursive', 'Make joined-up handwriting letters', '𝒞𝓊𝓇𝓈𝒾𝓋ℯ letters to copy and paste', '𝒞', 6, 'cursive text generator script font handwriting calligraphy');
fancyTool('text-strike', 'Cross out text', 'S̶t̶r̶i̶k̶e̶ through letters to copy and paste', 'S̶', 14, 'strikethrough text generator cross out line through');
fancyTool('text-upside-down', 'Turn text upside down', 'uʍop ǝpısdn, to copy and paste', 'ɐ∀', 'flip', 'upside down text flip text rotate text');
fancyTool('text-small-caps', 'Make small capital letters', 'Sᴍᴀʟʟ ᴄᴀᴘs to copy and paste', 'Sᴄ', 12, 'small caps generator small capitals tiny text');
fancyTool('text-bubble', 'Make bubble letters', 'Ⓑⓤⓑⓑⓛⓔ letters in circles', 'Ⓑ', 11, 'bubble text circle letters circled letters');
tool({
  id: 'text-fancy-plain', name: 'Turn fancy letters back into normal text', help: 'So you can search it, edit it or read it aloud', glyph: '𝓐→A',
  words: 'fancy text to plain text normalize unicode remove fancy font convert bold unicode to normal',
  verified: FANCY_VERIFIED, input: IN('Paste the fancy text'),
  fits: fit(10, t => (/[\u{1D400}-\u{1D7FF}Ⓐ-ⓩＡ-ｚ]|[̶̲]/u.test(t) ? 92 : 0)),
  async run(ctx) { const t = await source(ctx); if (!t) return WAIT; return out(dec((await api()).plain(enc(t))), 'plain.txt', 'Here it is in plain letters', 'Copy it, or save it as a file.'); },
});

// ══ Hide personal details ══════════════════════════════════════
tool({
  id: 'text-redact', name: 'Hide email addresses and phone numbers in text', help: 'Blacks them out ███ before you share it', glyph: '███',
  words: 'redact text censor hide personal information anonymize remove emails phone numbers privacy black out',
  fits: fit(30, t => (LOOKS_EMAIL.test(t) || LOOKS_PHONE.test(t) ? 55 : 15)),
  verified: `${LINES_TESTED}: once hidden, no email address or phone number can be found in what is left, and the rest of your text is kept exactly, in order.`,
  options: [
    { id: 'email', label: 'Email addresses', type: 'check', default: true },
    { id: 'phone', label: 'Phone numbers', type: 'check', default: true },
    { id: 'url', label: 'Web addresses', type: 'check', default: false },
    { id: 'num', label: 'All other numbers (account numbers, dates, amounts)', type: 'check', default: false },
    { id: 'words', label: 'Also hide these words or names', type: 'text', default: '', placeholder: 'Smith, 12 Oak Road', help: 'Separate them with commas.' },
  ],
  run: tidy(async (t, o) => {
    const a = await api(), b = enc(t), w = enc(String(o.words || ''));
    const flags = (o.email ? 1 : 0) | (o.phone ? 2 : 0) | (o.url ? 4 : 0) | (o.num ? 8 : 0);
    const n = num(a.redactCount(b, flags, w));
    return out(decRaw(a.redact(b, flags, w)), 'hidden.txt', n ? `Hid ${words(n, 'thing')}` : 'Nothing to hide', n ? 'Read it through before you share it: names and addresses written in words are not found unless you list them.' : 'No email addresses or phone numbers were found.');
  }),
});

// ══ Morse code ═════════════════════════════════════════════════
const MORSE_VERIFIED = 'Tested on thousands of messages: Morse code back to text gives the same message. Every letter has its own code.';
tool({
  id: 'text-morse', name: 'Turn text into Morse code', help: 'Dots and dashes: SOS is ... --- ...', glyph: '·−',
  words: 'morse code translator text to morse encoder dots dashes', verified: MORSE_VERIFIED, fits: fit(10),
  input: IN('Type your message', { placeholder: 'SOS' }),
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    const a = await api(), b = enc(fold(t)), missing = num(a.morseMissing(b));
    return out(dec(a.toMorse(b)), 'morse.txt', 'Here it is in Morse code', missing ? `${words(missing, 'character')} with no Morse code ${missing === 1 ? 'was' : 'were'} left out. Letters are split by a space, words by /.` : 'Letters are split by a space, words by /.');
  },
});
tool({
  id: 'text-morse-read', name: 'Turn Morse code into text', help: 'Reads dots and dashes', glyph: '−·→A',
  words: 'morse code translator decoder morse to text read morse', verified: MORSE_VERIFIED,
  input: IN('Type or paste the Morse code', { placeholder: '... --- ...' }),
  fits: fit(5, t => (/^[\s.\-·•_/|−–—]+$/.test(t) && /[.·•]/.test(t) && /[-−–—_]/.test(t) ? 95 : 0)),
  async run(ctx) {
    const t = await source(ctx); if (!t.trim()) return WAIT;
    const r = dec((await api()).fromMorse(enc(t)));
    return out(r, 'message.txt', 'Here is the message', r.includes('#') ? 'A # means a code we didn’t recognise.' : 'Copy it, or save it as a file.');
  },
});

// ══ Even more ══════════════════════════════════════════════════
// Large print: a PDF with big, clear letters
const PAGE = { a4: [595.28, 841.89], letter: [612, 792] };
function wrap(text, width, measure) {
  const outL = [];
  for (const para of lines(text)) {
    if (!para.trim()) { outL.push(''); continue; }
    let line = '';
    for (const w of para.split(/(\s+)/)) {
      if (!w) continue;
      const tryL = line + w;
      if (!line || measure(tryL.trimEnd()) <= width) { line = tryL; continue; }
      outL.push(line.trimEnd()); line = /^\s+$/.test(w) ? '' : w;
      while (measure(line) > width) { let k = line.length; while (k > 1 && measure(line.slice(0, k)) > width) k--; outL.push(line.slice(0, k)); line = line.slice(k); }
    }
    outL.push(line.trimEnd());
  }
  return outL;
}
tool({
  id: 'text-big-print', name: 'Make text bigger to print', help: 'A PDF in large, clear letters, easy to read', glyph: 'A+', isNew: true,
  words: 'large print big text print bigger font size enlarge text pdf low vision easy read',
  live: false, action: 'Make the PDF', time: '3 sec',
  input: IN('Type or paste the text to print'),
  fits: fit(65),
  options: [
    { id: 'size', label: 'Letter size', type: 'choice', default: '24', choices: [{ value: '20', label: 'Big', help: '20 point' }, { value: '24', label: 'Bigger', help: '24 point' }, { value: '30', label: 'Very big', help: '30 point' }, { value: '40', label: 'Huge', help: '40 point' }] },
    { id: 'bold', label: 'Thick letters (bold)', type: 'check', default: false },
    { id: 'paper', label: 'Paper', type: 'select', default: /^en-(US|CA)|-(US|CA|MX|PH)$/.test(navigator.language || '') ? 'letter' : 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }] },
  ],
  async run(ctx) {
    const t = (await source(ctx)).replace(/\t/g, '    ');
    if (!t.trim()) throw new Error('Type or paste some text first.');
    const o = ctx.options, size = +o.size || 24, [W, H] = PAGE[o.paper] || PAGE.a4, margin = 54, lh = size * 1.5;
    ctx.progress(0.1, 'Getting the letters ready…');
    const [{ PDFDocument, rgb }, fontkit, fontBytes] = await Promise.all([pdfLib(), esm(CDN.fontkit).then(m => m.default || m),
      lazy(o.bold ? CDN.fontBold : CDN.font, () => fetch(o.bold ? CDN.fontBold : CDN.font).then(r => { if (!r.ok) throw new Error(); return r.arrayBuffer(); }))
        .catch(() => { throw new Error('We couldn’t load the lettering. Check you are online, then try again.'); })]);
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(fontBytes, { subset: true });
    const have = new Set(font.getCharacterSet());
    let missing = 0;
    const clean = [...t.replace(/\r\n?/g, '\n')].map(ch => (ch === '\n' || have.has(ch.codePointAt(0)) ? ch : (missing++, '?'))).join('');
    const ls = wrap(clean, W - 2 * margin, s => font.widthOfTextAtSize(s, size));
    const perPage = Math.max(1, Math.floor((H - 2 * margin) / lh));
    ctx.progress(0.5, 'Laying out the pages…');
    for (let i = 0; i < ls.length; i += perPage) {
      const p = doc.addPage([W, H]);
      ls.slice(i, i + perPage).forEach((l, k) => l && p.drawText(l, { x: margin, y: H - margin - size - k * lh, size, font, color: rgb(0, 0, 0) }));
      const pn = `${i / perPage + 1}`;
      p.drawText(pn, { x: W / 2 - font.widthOfTextAtSize(pn, 12) / 2, y: 24, size: 12, font, color: rgb(0.3, 0.3, 0.3) });
    }
    doc.setTitle('Large print');
    const blob = new Blob([await doc.save()], { type: 'application/pdf' });
    return pdfResult(blob, 'large-print.pdf', 'Your large-print PDF is ready', `${words(doc.getPageCount(), 'page')} in ${size}-point letters.${missing ? ` ${words(missing, 'character')} this lettering can’t show became “?”.` : ''}`);
  },
});

// Read aloud
const voices = () => (typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices());
if (typeof speechSynthesis !== 'undefined') { voices(); speechSynthesis.addEventListener?.('voiceschanged', voices); }
const langName = l => { try { return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(l); } catch { return l; } };
const SPEAK = { utter: null };
customElements.get('ch-text-speak') || customElements.define('ch-text-speak', class extends HTMLElement {
  connectedCallback() {
    const b = (a, l, p) => `<button type="button" class="btn ${p ? 'btn--primary' : 'btn--secondary'} press" data-a="${a}">${l}</button>`;
    const draw = () => { this.innerHTML = `<div class="actions">${speechSynthesis.speaking ? (speechSynthesis.paused ? b('resume', 'Carry on', true) : b('pause', 'Pause', true)) + b('stop', 'Stop') : b('again', 'Read it again', true)}</div>`; };
    this.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'pause') speechSynthesis.pause(); else if (a === 'resume') speechSynthesis.resume(); else if (a === 'stop') speechSynthesis.cancel();
      else if (a === 'again' && SPEAK.utter) { speechSynthesis.cancel(); speechSynthesis.speak(SPEAK.again()); }
      setTimeout(draw, 60);
    });
    this.timer = setInterval(draw, 500); draw();
  }
  disconnectedCallback() { clearInterval(this.timer); }
});
tool({
  id: 'text-speak', name: 'Read text aloud', help: 'Your computer reads it to you', glyph: '🔊',
  words: 'text to speech read aloud tts speak text listen voice narrator read out loud',
  live: false, action: 'Read it aloud', fits: fit(60),
  input: IN('Type or paste the text to read'),
  options: [
    { id: 'voice', label: 'Voice', type: 'select', get default() { const v = voices(), l = (navigator.language || 'en').toLowerCase(); return (v.find(x => x.default && x.lang.toLowerCase().startsWith(l.slice(0, 2))) || v.find(x => x.lang.toLowerCase() === l) || v.find(x => x.lang.toLowerCase().startsWith(l.slice(0, 2))) || v[0])?.voiceURI || ''; },
      get choices() { const v = voices(); return v.length ? v.map(x => ({ value: x.voiceURI, label: `${x.name} (${langName(x.lang) || x.lang})` })) : [{ value: '', label: 'The usual voice' }]; } },
    { id: 'rate', label: 'Speed', type: 'range', default: 1, min: 0.5, max: 2, step: 0.1, unit: '×' },
  ],
  async run(ctx) {
    if (typeof speechSynthesis === 'undefined') throw new Error('This browser can’t read text aloud. Try Chrome, Edge or Safari.');
    const t = (await source(ctx)).trim();
    if (!t) throw new Error('Type or paste some text first.');
    const make = () => { const u = new SpeechSynthesisUtterance(t); const v = voices().find(x => x.voiceURI === ctx.options.voice); if (v) { u.voice = v; u.lang = v.lang; } u.rate = +ctx.options.rate || 1; return u; };
    speechSynthesis.cancel();
    SPEAK.utter = make(); SPEAK.again = make;
    speechSynthesis.speak(SPEAK.utter);
    const c = await counts(t);
    return { headline: 'Reading aloud', sub: `About ${minutes(c.words, 150 * (+ctx.options.rate || 1)).replace(/^about /, '')}. Turn your sound up if you can’t hear it.`, html: '<ch-text-speak></ch-text-speak>' };
  },
});

// Text messages and forms
tool({
  id: 'text-sms', name: 'Count letters for a form or text message', help: 'How many you have left, and how many texts it takes', glyph: '160',
  words: 'sms character counter text message length gsm ucs-2 unicode segments characters left character limit form limit tweet length',
  verified: 'Proven: every English letter and digit counts as one character of a standard text message. Tested: the number of messages always covers the whole text.',
  fits: fit(35, t => (t.length <= 600 ? 55 : 20)),
  input: IN('Type or paste your message'),
  options: [{ id: 'limit', label: 'Limit of the form, if it has one', type: 'number', default: null, min: 1, unit: 'characters', placeholder: 'for example 500' }],
  async run(ctx) {
    const t = (await source(ctx)).replace(/\r\n?/g, '\n'), a = await api(), b = enc(t);
    const sept = a.smsSeptets(b), gsm = sept !== 0xFFFFFFFFFFFFFFFFn, parts = num(a.smsParts(b));
    const used = gsm ? num(sept) : num(a.smsUnits(b));
    const per = gsm ? (parts > 1 ? 153 : 160) : (parts > 1 ? 67 : 70);
    const left = parts === 0 ? per : parts * per - used;
    const chars = num(a.countChars(b, 0)) + (t.match(/\n/g) || []).length;
    const rows = [['Text messages it takes', fmt(parts)], ['Left in this text message', fmt(left)],
      ['Kind of text message', gsm ? 'Standard (160 letters each)' : 'Unicode (70 letters each), because of emoji or special letters']];
    if (!gsm) {
      const odd = [...new Set([...t].filter(ch => a.smsSeptets(enc(ch)) === 0xFFFFFFFFFFFFFFFFn))].slice(0, 12);
      rows.push(['Letters that make it Unicode', odd.join(' ')]);
    }
    const r = { headline: words(chars, 'character'), rows };
    if (ctx.options.limit) {
      const n = t.length, lim = ctx.options.limit;
      rows.unshift([n <= lim ? `Left before the limit of ${fmt(lim)}` : `Over the limit of ${fmt(lim)} by`, fmt(Math.abs(lim - n))]);
      if (n > lim) r.sub = 'Too long for the form. Take some words out.';
      else if (n !== chars) r.sub = 'Forms count some emoji as 2 characters.';
    }
    return r;
  },
});

// Spelling: the browser's own checker, in a box you can edit
const SPELL = new Map();
customElements.get('ch-text-spell') || customElements.define('ch-text-spell', class extends HTMLElement {
  connectedCallback() {
    const t = SPELL.get(this.dataset.key) ?? '';
    this.innerHTML = `<textarea class="result-text" spellcheck="true" lang="${esc(this.dataset.lang)}" aria-label="Your text, with spelling mistakes underlined"></textarea><button type="button" class="btn btn--secondary press" data-copy>Copy the text</button>`;
    const ta = this.querySelector('textarea');
    ta.value = t;
    this.querySelector('[data-copy]').addEventListener('click', e => navigator.clipboard.writeText(ta.value).then(() => { e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy the text'), 1600); }));
    setTimeout(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(0, 0); }, 30);
  }
});
const SPELL_LANGS = [['en-GB', 'English (UK)'], ['en-US', 'English (US)'], ['fr', 'French'], ['de', 'German'], ['es', 'Spanish'], ['it', 'Italian'], ['nl', 'Dutch'], ['pt', 'Portuguese'], ['pl', 'Polish'], ['sv', 'Swedish']];
tool({
  id: 'text-spell', name: 'Check spelling', help: 'Mistakes are underlined in red. Right-click for suggestions', glyph: 'abc✓',
  words: 'spell checker spelling check typos proofread grammar misspelled words',
  live: false, action: 'Check the spelling', fits: fit(55),
  input: IN('Type or paste your text'),
  options: [{ id: 'lang', label: 'Language', type: 'select', default: (SPELL_LANGS.find(([c]) => c.toLowerCase() === (navigator.language || '').toLowerCase()) || SPELL_LANGS.find(([c]) => (navigator.language || 'en').startsWith(c.slice(0, 2))) || SPELL_LANGS[0])[0], choices: SPELL_LANGS.map(([value, label]) => ({ value, label })) }],
  async run(ctx) {
    const t = await source(ctx);
    if (!t.trim()) throw new Error('Type or paste some text first.');
    const key = String(Date.now());
    SPELL.clear(); SPELL.set(key, t);
    return { headline: 'Words with a red wavy line may be spelt wrong',
      sub: 'Right-click (or press and hold) a word to see suggestions. You can fix them right here, then copy the text. If you see no lines, click in the box. Your browser checks the spelling on this computer.',
      html: `<ch-text-spell class="ui-stack" data-key="${key}" data-lang="${esc(ctx.options.lang || 'en')}"></ch-text-spell>` };
  },
});
