// Writes design/thumbs/manifest.json: one thumbnail entry per tool.
//   node design/thumbs/make-manifest.mjs
// 1. HAND: hand-tuned entries (popular tools and the first 5 per category). Edit these freely.
// 2. Every other tool: the first RULE whose pattern matches its id/name/search words picks the pose.
//    Words come only from words.json (plain words, on about half the tools). Layouts are cycled along each
//    shelf (left / small-right / peek with words, hero / hero-small without) so neighbours look different.
// 3. Entries in the existing manifest.json with "locked": true are kept as they are.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');

// The tool files touch the DOM when imported; give them harmless stand-ins.
const P = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : P), apply: () => P, construct: () => P });
Object.assign(globalThis, { document: P, customElements: P, window: globalThis, HTMLElement: class {}, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {} });
const { JOBS } = await import(path.join(ROOT, 'app/registry.js'));
for (const f of ['pdf', 'photo', 'text', 'data', 'dev', 'design', 'calc', 'money', 'files', 'safety', 'media', 'social', 'check', 'measure', 'skill', 'paper', 'puzzles', 'plan']) {
  try { await import(path.join(ROOT, `app/jobs/${f}.js`)); } catch (e) { console.warn(`jobs/${f}.js:`, String(e).slice(0, 120)); }
}

const HAND = {
  // Test & measure, Things to print (added with their tools)
  'check-keyboard':      { pose: 'laptop' },
  'check-mouse':         { pose: 'point' },
  'check-refresh':       { pose: 'stopwatch' },
  'check-gamepad':       { pose: 'dice' },
  'check-tuner':         { pose: 'headphones' },
  'check-sound-level':   { pose: 'microphone' },
  'measure-ring':        { pose: 'magnifier' },
  'measure-screen':      { pose: 'ruler' },
  'measure-ruler':       { pose: 'ruler' },
  'skill-typing':        { pose: 'laptop' },
  'skill-reaction':      { pose: 'stopwatch' },
  'print-calendar':      { pose: 'calendar' },
  'print-maths':         { pose: 'pencil' },
  'print-poster':        { pose: 'photo-frame' },
  'print-grid':          { pose: 'ruler' },
  'puzzle-sudoku-print': { pose: 'thinking' },
  'puzzle-sudoku-solve': { pose: 'magnifier' },
  'plan-round-robin':    { pose: 'table' },
  'plan-bracket':        { pose: 'cheer' },
  'plan-cut-list':       { pose: 'scissors' },
  // PDFs
  'pdf-small':        { pose: 'squeeze' },
  'pdf-join':         { pose: 'join' },
  'pdf-split':        { pose: 'cut-page' },
  'pdf-pages':        { pose: 'scissors' },
  'pdf-delete':       { pose: 'eraser' },
  'pdf-sign':         { pose: 'sign' },
  'pdf-watermark':    { pose: 'stamp' },
  'pdf-numbers':      { pose: 'stamp' },
  'pdf-text':         { pose: 'pencil' },
  'pdf-word':         { pose: 'turn-page' },
  'pdf-reorder':      { pose: 'turn-page' },
  'pdf-rotate':       { pose: 'turn-page', layout: 'hero' },
  // Photos
  'photo-heic':       { pose: 'photo-frame' },
  'photo-convert':    { pose: 'photo-frame' },
  'photo-pdf':        { pose: 'stack' },
  'photo-small':      { pose: 'squeeze' },
  'photo-target':     { pose: 'ruler' },
  // Writing
  'text-count':       { pose: 'calculator' },
  'text-chars':       { pose: 'pencil' },
  'text-sentences':   { pose: 'pencil', layout: 'hero' },
  'text-paragraphs':  { pose: 'turn-page' },
  'text-lines':       { pose: 'stack' },
  // Tables & data
  'data-csv-view':    { pose: 'table' },
  'data-csv-stats':   { pose: 'chart', layout: 'hero' },
  'data-csv-clean':   { pose: 'broom' },
  'data-csv-dupes':   { pose: 'magnifier' },
  'data-csv-missing': { pose: 'magnifier' },
  // Programmers
  'dev-base64':       { pose: 'laptop' },
  'dev-base64-file':  { pose: 'folder' },
  'dev-base32':       { pose: 'laptop' },
  'dev-hex':          { pose: 'wrench' },
  'dev-url-encode':   { pose: 'globe' },
  // Design & colour
  'design-colour':    { pose: 'swatches' },
  'design-contrast':  { pose: 'magnifier' },
  'design-readable':  { pose: 'thinking' },
  'design-palette':   { pose: 'paint', layout: 'hero' },
  'design-gradient':  { pose: 'swatches', layout: 'hero-small' },
  // Numbers, dates & money
  'calc-length':      { pose: 'ruler' },
  'calc-weight':      { pose: 'calculator' },
  'calc-temp':        { pose: 'ruler' },
  'calc-speed':       { pose: 'stopwatch' },
  'calc-area':        { pose: 'ruler' },
  // Files
  'files-unzip':      { pose: 'zip' },
  'files-peek':       { pose: 'magnifier' },
  'files-zip':        { pose: 'zip' },
  'files-what':       { pose: 'magnifier' },
  'files-sizes':      { pose: 'stack' },
  // Passwords & privacy
  'safety-password':  { pose: 'padlock' },
  'safety-passphrase':{ pose: 'key' },
  'safety-pin':       { pose: 'padlock' },
  'safety-random-string': { pose: 'dice' },
  'safety-random-hex':{ pose: 'dice' },
  // Sound & video
  'media-audio-info': { pose: 'headphones' },
  'media-waveform':   { pose: 'headphones', layout: 'hero' },
  'media-spectrogram':{ pose: 'microphone' },
  'media-audio-trim': { pose: 'scissors' },
  'media-volume':     { pose: 'megaphone' },
  // Social
  'social-resize':    { pose: 'photo-frame' },
  'social-instagram-post':  { pose: 'camera' },
  'social-instagram-story': { pose: 'camera' },
  'social-facebook-post':   { pose: 'megaphone' },
  'social-facebook-cover':  { pose: 'photo-frame' },
};

// [pattern, pose] — first match wins. Matched against "id name words".
const RULES = [
  [/smaller|compress|shrink|reduce size/i, 'squeeze'],
  [/\bsign\b|signature|initials/i, 'sign'],
  [/watermark|stamp|bates|page numbers|header|footer|put the date/i, 'stamp'],
  [/\bjoin|merge|combine|together/i, 'join'],
  [/split|cut |trim|crop|cut the/i, 'scissors'],
  [/take .* out|remove|delete|black out|redact|erase|hide /i, 'eraser'],
  [/tidy|clean|strip|hidden details|whitespace/i, 'broom'],
  [/order|reverse|rotate|turn the|turn .*pages|flip/i, 'turn-page'],
  [/\bzip\b|archive|unzip/i, 'zip'],
  [/password|passphrase|lock|encrypt|protect|private|2fa|ssh|pem|secret/i, 'padlock'],
  [/\bkey\b|unlock|decrypt|hash/i, 'key'],
  [/qr|barcode|ean|upc|wifi code|vcard/i, 'qr'],
  [/random|dice|coin|lottery|pick|shuffle|draw names|toss/i, 'dice'],
  [/record|microphone|voice|ringtone/i, 'microphone'],
  [/video|mp4|gif|frames|movie|clip/i, 'clapper'],
  [/audio|sound|music|mp3|wav|tone|metronome|pitch|volume|tempo|bpm/i, 'headphones'],
  [/instagram|facebook|tiktok|youtube|twitter|whatsapp|linkedin|post|social|share|hashtag|bio|caption/i, 'megaphone'],
  [/camera|webcam|selfie|exif|gps/i, 'camera'],
  [/colou?r|palette|gradient|hue|contrast|swatch/i, 'swatches'],
  [/paint|draw|sketch|design|shadow|border|css|font|icon|favicon|logo/i, 'paint'],
  [/photo|picture|image|jpg|png|heic|webp|svg/i, 'photo-frame'],
  [/spreadsheet|csv|table|excel|xls|tsv|rows|columns|cells/i, 'table'],
  [/chart|stats|average|median|percentile|graph|sum/i, 'chart'],
  [/\b(is this|is it|what is|what's|which|how long|how many|how much)\b|\?|easy to read/i, 'thinking'],
  [/compare|differen|find|search|check|inspect|see |look|what is|which|detect|validate|info|count/i, 'magnifier'],
  [/money|price|tax|vat|loan|mortgage|interest|invoice|receipt|bill|salary|pay|tip|discount|profit|budget|currency|£|\$|cost|roi|margin|sip|cagr|emi/i, 'coins'],
  [/date|day|week|month|year|calendar|age|birthday|anniversary|holiday/i, 'calendar'],
  [/time|clock|timer|hours|minutes|countdown|stopwatch|zone|pace/i, 'stopwatch'],
  [/length|weight|area|volume|distance|measure|size|units?|convert|inches|metres|miles|kilo|°|temperature|speed|bmi|calorie/i, 'ruler'],
  [/language|translate|web address|url|ip |dns|domain|http|html|website|web page/i, 'globe'],
  [/code|json|yaml|xml|sql|regex|base64|hex|encode|decode|uuid|jwt|cron|git|api|curl|minify|format|lint/i, 'laptop'],
  [/number|math|calcul|percent|fraction|ratio|square|power|log|factorial|roman|binary/i, 'calculator'],
  [/file|folder|rename|duplicate/i, 'folder'],
  [/write|text|word|letter|sentence|case|caps|spell|list|markdown|note/i, 'pencil'],
  [/pdf|page|book|document|scan|form/i, 'stack'],
];
// Category-specific rules, tried before RULES.
const CAT_RULES = {
  photo: [[/smaller|resize|fit|size/i, 'squeeze'], [/crop|cut|circle|grid/i, 'scissors'], [/rotate|flip|turn/i, 'turn-page'],
    [/colou?r|bright|dark|gray|grey|sepia|black and white|invert|duotone|tone|hue|gamma|posteri|solari|halftone|sketch|emboss|edges|grain|vignette|blur|sharpen|pixel/i, 'paint'],
    [/info|details|exif|location|gps/i, 'magnifier'], [/passport|id photo|print/i, 'camera']],
  text: [[/count|reading time|how many|analy/i, 'magnifier'], [/case|caps|upper|lower|title|bold|italic|fancy|cursive|bubble|strike|small caps|upside/i, 'pencil'],
    [/sort|reverse|shuffle|order/i, 'turn-page'], [/speak|read .* aloud/i, 'headphones'], [/morse/i, 'megaphone']],
  calc: [[/random|dice|coin|pick|name|hat/i, 'dice'], [/qr|barcode|ean|upc/i, 'qr'], [/tone|noise|metronome|sound/i, 'headphones'],
    [/stopwatch|timer|pomodoro|countdown|clock|time zone|world/i, 'stopwatch'], [/date|day|week|age|birthday|month|year|calendar/i, 'calendar'],
    [/invoice|receipt|quote|bill|credit note|pro.?forma|purchase order|packing|expense|timesheet/i, 'stamp'],
    [/loan|mortgage|interest|saving|sip|cagr|inflation|price|tip|discount|vat|tax|profit|markup|break|roi|roas|cpm|cpc|commission|revenue|pay|rate|pension|fuel|electric|money|cost/i, 'coins'],
    [/miles|kilo|pounds|fahrenheit|mph|square|volume|bytes|units|cooking|sizes|length|weight/i, 'ruler'],
    [/bmi|calorie|pace|water|blood|steps|medicine/i, 'cheer'], [/percent|ratio|average|fraction|power|log|mod|gcd|hcf|prime|factorial|quadratic|roman|words|cheque|scientific/i, 'calculator']],
  social: [[/mockup/i, 'laptop'], [/banner|header|cover|thumbnail|profile|picture|resize|fit|og/i, 'photo-frame'], [/meme|caption|quote|greeting|card|image maker/i, 'paint'],
    [/hashtag|count|line break|thread|format/i, 'pencil']],
  media: [[/video|gif|webcam|screen/i, 'clapper'], [/record|voice/i, 'microphone']],
  dev: [[/format|pretty|beauti/i, 'broom'], [/random|uuid|nano/i, 'dice'], [/hash|key|jwt/i, 'key']],
  data: [[/chart|stat|stdev|percentile|average/i, 'chart'], [/mock|fake|random/i, 'dice'], [/format|pretty|tidy/i, 'broom']],
  design: [[/colou?r|palette|gradient|mesh|blind|eyedropper|contrast/i, 'swatches'], [/size|px|rem|viewport|dpi|aspect|grid|spacing|clamp|scale|golden|radius/i, 'ruler']],
};
const CAT_DEFAULT = { pdf: 'stack', photo: 'photo-frame', text: 'pencil', data: 'table', dev: 'wrench', design: 'paint', calc: 'calculator', files: 'folder', safety: 'padlock', media: 'headphones', social: 'megaphone' };

const WORDS = JSON.parse(await readFile(path.join(here, 'words.json'), 'utf8'));
let old = {};
try { for (const e of JSON.parse(await readFile(path.join(here, 'manifest.json'), 'utf8')).entries) old[e.id] = e; } catch {}

// Neighbours in a shelf should not show the same pose twice in a row: use a related pose instead.
const ALT = { paint: ['photo-frame', 'swatches', 'camera'], magnifier: ['thinking', 'surprised', 'point'], pencil: ['laptop', 'cheer', 'turn-page'],
  coins: ['calculator', 'chart', 'thinking'], laptop: ['wrench', 'globe', 'point'], ruler: ['calculator', 'thinking'], calendar: ['stopwatch', 'point'],
  stamp: ['sign', 'stack'], clapper: ['camera'], dice: ['coins', 'cheer'], calculator: ['chart', 'point'], 'turn-page': ['stack', 'point'],
  padlock: ['key'], table: ['chart', 'folder'], broom: ['cheer'], eraser: ['broom'], microphone: ['headphones'], scissors: ['cut-page'], 'photo-frame': ['camera', 'paint'],
  squeeze: ['cheer'], globe: ['laptop'], headphones: ['microphone'], key: ['padlock'], qr: ['point', 'camera'], stopwatch: ['calendar'], megaphone: ['point', 'cheer'] };
const lastPose = {};
const PROPLESS = new Set(['cheer', 'surprised', 'point', 'thinking', 'mood-idle', 'mood-wave']);
// Expression poses for close-up "peek" thumbnails (the big word says what the tool does).
const EXPR = ['cheer', 'surprised', 'point', 'mood-idle', 'mood-wave']; // not 'thinking': its ? clashes with the words
const WORDED = ['left', 'small-right', 'peek'];   // cycled along a shelf for tools with words
const PLAIN = ['hero', 'hero-small'];             // … and for tools without words
const perCat = {}, wordedN = {}, plainN = {}, poseUse = {}, layoutUse = {};
const entries = [];
for (const j of JOBS.values()) {
  perCat[j.cat] = (perCat[j.cat] || 0) + 1;
  if (old[j.id]?.locked) { entries.push(old[j.id]); continue; }
  const hay = `${j.id} ${j.name} ${j.words || ''}`;
  const word = WORDS[j.id];
  let e;
  if (HAND[j.id]) e = { id: j.id, cat: j.cat, ...HAND[j.id], hand: true };
  else {
    // Name first (it says what the tool does), then the search words, then the category's default.
    const named = `${j.id.replace(j.cat + '-', '')} ${j.name}`;
    const find = (list, text) => (list.find(([re]) => re.test(text)) || [])[1];
    const pose = find(CAT_RULES[j.cat] || [], named) || find(RULES, named) || find(CAT_RULES[j.cat] || [], hay) || find(RULES, hay) || CAT_DEFAULT[j.cat] || 'point';
    e = { id: j.id, cat: j.cat, pose };
  }
  e.words = word ? word.split('|') : [];   // words.json is the only source of words
  if (!e.hand && lastPose[j.cat] === e.pose && ALT[e.pose]) {
    const alt = ALT[e.pose][perCat[j.cat] % ALT[e.pose].length];
    if (e.words.length || !PROPLESS.has(alt)) e.pose = alt;   // without words, the prop has to tell the story
  }
  if (j.popular && !HAND[j.id]) e.popular = true;
  if (!e.layout || (e.words.length ? !WORDED.includes(e.layout) : !PLAIN.includes(e.layout))) {
    if (e.words.length) {
      const k = wordedN[j.cat] = (wordedN[j.cat] || 0) + 1;
      e.layout = WORDED[(k - 1) % 3];
      if (e.layout === 'peek') { if (e.hand) e.layout = 'left'; else e.pose = EXPR[Math.floor((k - 1) / 3) % EXPR.length]; }
    } else {
      const k = plainN[j.cat] = (plainN[j.cat] || 0) + 1;
      e.layout = PLAIN[(k - 1) % 2];
    }
  }
  lastPose[j.cat] = e.pose;
  poseUse[e.pose] = (poseUse[e.pose] || 0) + 1;
  layoutUse[e.layout] = (layoutUse[e.layout] || 0) + 1;
  entries.push(e);
}
await writeFile(path.join(here, 'manifest.json'), JSON.stringify({
  about: 'One thumbnail per tool. Built by design/thumbs/build.mjs into app/thumbs/<id>.webp (+ og/<id>.jpg). Regenerate with make-manifest.mjs (keeps "locked": true entries). Fields: pose (design/brand/poses/<pose>.webp), words (from words.json), layout left|small-right|peek (with words) or hero|hero-small (without), hand (hand-tuned pose).',
  entries,
}, null, 1));
console.log(`${entries.length} entries (${entries.filter(e => e.hand).length} hand-tuned, ${entries.filter(e => e.words.length).length} with words)`);
console.log(Object.entries(layoutUse).map(([p, n]) => `${p}:${n}`).join(' '));
console.log(Object.entries(poseUse).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p}:${n}`).join(' '));
