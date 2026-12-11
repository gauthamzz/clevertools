// Design & colour tools. Colour maths (hex, HSL/HSV, WCAG contrast, colour-blindness, clamp()), the CSS makers
// (shadows, corners, glass, neo-brutalism, grain, patterns, spacing) and the size calculators (px/rem/pt, vw/vh, grid,
// print size) run in the CleverLang core cores/design.clvr, in fixed-point numbers, with laws. Pictures and CSS
// previews are made here with canvas and SVG.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const api = () => lib.lazy('core:design', () => import('../lib.js').then(l => l.core('design')));
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fail = lib.fail;
const num = (v, d) => (v == null || v === '' || !Number.isFinite(+v) ? d : +v);
const r2 = (x, n = 2) => +(+x).toFixed(n);
const fmt = (x, n = 2) => String(r2(x, n));
// Fixed-point numbers for the core: 1/1000 (sizes in px, strengths), 1/100 (page widths) and 1/1000000 (screen units).
// Kept inside ±10^15 units so a huge typed number never wraps round when it becomes a 64-bit integer.
const fixed = (v, d, k) => BigInt(Math.round(Math.min(1e15, Math.max(-1e15, num(v, d) * k))));
const milli = (v, d) => fixed(v, d, 1000);
const micro = (v, d) => fixed(v, d, 1e6);
const per1000 = (pct, d) => Math.min(1000, Math.max(0, Math.round(num(pct, d) * 10)));   // a 0–100 % slider → opacity in 1/1000
const centi = (v, d) => BigInt(Math.round(Math.min(1e12, Math.max(-1e12, num(v, d) * 100))));   // page widths up to 10^10 px
const fromCenti = x => Number(x) / 100;
const CHECKER = 'repeating-conic-gradient(#d9d9d9 0 25%, #fff 0 50%) 0 0/20px 20px';
const isImg = items => items.length === 1 && lib.IMAGE_KINDS.has(items[0].kind) && items[0].kind !== 'svg';
const isSvg = items => items.length >= 1 && items.every(i => i.kind === 'svg');
const IMG_INPUT = { type: 'files', kinds: ['image'], accept: 'image/*', label: 'Choose a picture', noun: 'picture' };
const SVG_INPUT = { type: 'files', kinds: ['svg'], accept: '.svg,image/svg+xml', label: 'Choose an SVG drawing', noun: 'SVG drawing' };
const FONT_NOTE = 'The fonts are shown using Google Fonts, so your browser fetches the font files from fonts.googleapis.com. Only the font names are sent, never your words.';

// ── Object URLs that replace each other (live tools re-run often) ──
const URLS = {};
const keepUrl = (key, blob) => { if (URLS[key]) URL.revokeObjectURL(URLS[key]); return (URLS[key] = URL.createObjectURL(blob)); };

// ── Seeded randomness, so the same settings always draw the same picture ──
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ══ Colours ══════════════════════════════════════════════════════
const h2 = n => Math.round(n).toString(16).padStart(2, '0');
const hex = c => `#${h2(c.r)}${h2(c.g)}${h2(c.b)}`;
const hexA = (c, a) => hex(c) + (a >= 1 ? '' : h2(Math.round(a * 255)));
const rgbStr = (c, a = c.a ?? 1) => a >= 1 ? `rgb(${c.r} ${c.g} ${c.b})` : `rgb(${c.r} ${c.g} ${c.b} / ${r2(a * 100, 1)}%)`;
const clampB = x => Math.max(0, Math.min(255, Math.round(x)));
const mix = (a, b, t) => ({ r: clampB(a.r + (b.r - a.r) * t), g: clampB(a.g + (b.g - a.g) * t), b: clampB(a.b + (b.b - a.b) * t), a: 1 });
const BLACK = { r: 0, g: 0, b: 0, a: 1 }, WHITE = { r: 255, g: 255, b: 255, a: 1 };
const fromHex = s => { const v = parseInt(String(s).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0; return { r: v >> 16, g: (v >> 8) & 255, b: v & 255, a: 1 }; };

let paintCtx;
function paint(str) {
  paintCtx ??= lib.canvas(1, 1).getContext('2d', { willReadFrequently: true });
  const g = paintCtx; g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = str; g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return { r: d[0], g: d[1], b: d[2], a: r2(d[3] / 255, 3) };
}

// Any way of writing a colour → { r, g, b, a }. Hex goes through the CleverLang core.
async function readColour(str, what = 'colour') {
  const A = await api(), s = String(str ?? '').trim();
  if (!s) fail(`Type a ${what}, like #2F56A6 or navy.`);
  const p = A.parseHex(enc(s));
  if (p) { const v = Number(p & 0xFFFFFFFFn); return { r: v >>> 24, g: (v >>> 16) & 255, b: (v >>> 8) & 255, a: r2((v & 255) / 255, 3) }; }
  const m = s.match(/^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})$/);
  if (m && m.slice(1).every(x => +x <= 255)) return { r: +m[1], g: +m[2], b: +m[3], a: 1 };
  const t = s.toLowerCase().replace(/\s+/g, '');
  if (/^[a-z]+$/.test(t) && CSS.supports('color', t)) return paint(t);
  if (CSS.supports('color', s)) return paint(s);
  fail(`We couldn’t read “${s.slice(0, 40)}” as a colour. Try a code like #2F56A6, or a name like navy.`);
}
async function readColours(str, min = 2) {
  const parts = String(str || '').match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([^)]*\)|[a-z]+|\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3}/gi) || [];
  const out = [];
  for (const p of parts) out.push(await readColour(p));
  if (out.length < min) fail(`Type at least ${min} colours, separated by commas. For example: #ff7e5f, #feb47b`);
  return out.slice(0, 12);
}

// Remember which of the two colour boxes (typed or picked) was changed last.
const LAST = {};
function chosen(id, typed, picked) {
  const l = LAST[id] ??= { typed, picked, use: 'typed' };
  if (typed !== l.typed) l.use = 'typed'; else if (picked !== l.picked) l.use = 'picked';
  l.typed = typed; l.picked = picked;
  return l.use === 'picked' ? picked : typed;
}

// Conversions (floats; HSL and HSV use the core)
const toLin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
function oklab(c) {
  const r = toLin(c.r), g = toLin(c.g), b = toLin(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function oklch(c) {
  const [L, a, b] = oklab(c), C = Math.hypot(a, b);
  let H = Math.atan2(b, a) * 180 / Math.PI; if (H < 0) H += 360;
  return { L, C, H: C < 0.0001 ? 0 : H };
}
function cmyk(c) {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255, k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 100];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k].map(x => Math.round(x * 100));
}
const unpack3 = p => [Number(p >> 32n) / 100, Number((p >> 16n) & 0xFFFFn) / 100, Number(p & 0xFFFFn) / 100];
async function hsl(c) { return unpack3((await api()).rgbToHsl(c.r, c.g, c.b)); }
async function hsv(c) { return unpack3((await api()).rgbToHsv(c.r, c.g, c.b)); }
async function fromHsl(h, s, l) {
  const v = (await api()).hslToRgb(Math.round((((h % 360) + 360) % 360) * 100), Math.round(Math.max(0, Math.min(100, s)) * 100), Math.round(Math.max(0, Math.min(100, l)) * 100));
  return { r: v >>> 16, g: (v >>> 8) & 255, b: v & 255, a: 1 };
}

// Colour names: the 148 CSS names, resolved by the browser itself.
const CSS_NAMES = 'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkturquoise darkviolet deeppink deepskyblue dimgray dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightpink lightsalmon lightseagreen lightskyblue lightslategray lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' ');
const NAME_PARTS = 'light dark medium pale deep dim dodger hot forest olive sea sky slate steel royal midnight rosy saddle sandy navajo mint misty old lawn lime cornflower cadet blanched antique alice ghost floral indian lemon papaya peach powder spring green yellow blue white rebecca lavender fire golden burly blue'.split(' ');
function niceName(n) {
  for (const p of NAME_PARTS) if (n.startsWith(p) && n.length > p.length + 2) return `${p} ${niceName(n.slice(p.length))}`;
  return n;
}
let NAME_TABLE;
function nearestName(c) {
  NAME_TABLE ??= CSS_NAMES.map(n => { const v = paint(n); return { n, v, lab: oklab(v) }; });
  const [L, a, b] = oklab(c);
  let best = null, bd = Infinity;
  for (const e of NAME_TABLE) { const d = (e.lab[0] - L) ** 2 + (e.lab[1] - a) ** 2 + (e.lab[2] - b) ** 2; if (d < bd) { bd = d; best = e; } }
  const word = niceName(best.n);
  return { css: best.n, word: word[0].toUpperCase() + word.slice(1), exact: hex(best.v) === hex(c), dist: Math.sqrt(bd) };
}

// WCAG 2.2 contrast through the core (×1000). Never rounded up: 4.499 is not 4.5.
async function ratio(fg, bg) { return (await api()).contrast(fg.r, fg.g, fg.b, bg.r, bg.g, bg.b); }
const ratioText = r => `${(Math.floor(r / 10) / 100).toFixed(2)} : 1`;
const over = (fg, bg) => (fg.a ?? 1) >= 1 ? fg : mix(bg, fg, fg.a);

// APCA 0.0.98G-4g (Lc, lightness contrast). Positive = dark text on light, negative = light text on dark.
function apca(txt, bg) {
  const Y = c => { const s = x => (x / 255) ** 2.4; let y = 0.2126729 * s(c.r) + 0.7151522 * s(c.g) + 0.0721750 * s(c.b); return y < 0.022 ? y + (0.022 - y) ** 1.414 : y; };
  const yt = Y(txt), yb = Y(bg);
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) { const s = (yb ** 0.56 - yt ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100; }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14; return s > -0.1 ? 0 : (s + 0.027) * 100;
}
// Lc needed (APCA "bronze" guidance) for a size and weight
function apcaNeed(px, bold) {
  if (bold) return px >= 24 ? 45 : px >= 16 ? 60 : px >= 14 ? 75 : 90;
  return px >= 36 ? 45 : px >= 24 ? 60 : px >= 18 ? 75 : 90;
}

// A text colour like `fg` that reaches `target` (×1000) on `bg`: same hue and saturation, nearest lightness.
async function fixColour(fg, bg, target) {
  const [h, s, l] = await hsl(fg);
  let best = null;
  for (const dir of [-1, 1]) {
    for (let k = 0.1; k <= 100.05; k += 0.1) {
      const L = l + dir * k; if (L < 0 || L > 100) break;
      const c = await fromHsl(h, s, L);
      if (await ratio(c, bg) >= target) { if (!best || k < best.k) best = { c, k }; break; }
    }
  }
  if (best) return best.c;
  for (const c of [BLACK, WHITE]) if (await ratio(c, bg) >= target) return c;
  return null; // no text colour can reach it on this background
}
const textOn = async c => (await ratio(BLACK, c)) >= (await ratio(WHITE, c)) ? '#000000' : '#ffffff';

// ── Pictures ──
const png = c => lib.toBlob(c, 'image/png');
const svgBlob = s => new Blob([s], { type: 'image/svg+xml' });
async function svgToCanvas(svg, w, h, bg = null) {
  const u = URL.createObjectURL(svgBlob(svg));
  try {
    const img = new Image(); img.src = u; await img.decode();
    const c = lib.canvas(w, h), g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(u); }
}
// A box that shows a CSS effect. `style` is always built here from numbers and checked colours.
// No bg: a fixed light surface. `bg` is the background being previewed; `vars` are other --*-sample values; `extra` is more of the tool's own CSS output.
const box = (inner, { bg = '', fg = '', tall = true, extra = '' } = {}) => {
  const st = `${bg ? `--bg-sample:${bg};` : ''}${fg ? `--fg-sample:${fg};` : ''}${extra}`;
  return `<div class="ui-sample ui-sample--center${tall ? ' ui-sample--tall' : ''}${bg ? '' : ' ui-sample--light'}"${st ? ` style="${st}"` : ''}>${inner}</div>`;
};
const swatches = async cols => `<div class="ui-row">${(await Promise.all(cols.map(async c => `<div class="ui-swatch ui-swatch--lg ui-swatch--label" style="--swatch:${hex(c)};--fg-sample:${await textOn(c)}">${hex(c)}</div>`))).join('')}</div>`;
function paletteCanvas(cols, w = 1200, h = 400) {
  const c = lib.canvas(w, h), g = c.getContext('2d'), sw = w / cols.length;
  cols.forEach((col, i) => {
    g.fillStyle = hex(col); g.fillRect(Math.floor(i * sw), 0, Math.ceil(sw), h);
    g.fillStyle = toLin(col.r) * 0.2126 + toLin(col.g) * 0.7152 + toLin(col.b) * 0.0722 > 0.18 ? '#000' : '#fff';
    g.font = '700 28px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText(hex(col).toUpperCase(), i * sw + sw / 2, h - 30);
  });
  return c;
}
const colourOpt = (id, label, def, help) => ({ id, label, type: 'text', default: def, placeholder: '#2F56A6, rgb(47 86 166) or navy', help });
const rangeOpt = (id, label, def, min, max, step = 1, unit = '') => ({ id, label, type: 'range', default: def, min, max, step, unit });
const looksLikeColour = s => /^\s*(#?[0-9a-f]{3,8}|(rgb|hsl|oklch|lab|lch|hwb)a?\([^)]*\))\s*$/i.test(s || '');
const colourText = items => items.length === 1 && items[0].kind === 'text' && (items[0].text || '').length < 200 ? items[0].text : '';

// ══ 1. Colour converter ══════════════════════════════════════════
register({
  id: 'design-colour', cat: 'design', name: 'Convert a colour code', help: 'HEX, RGB, HSL, OKLCH, CMYK and its name', glyph: '#', isNew: true,
  words: 'color picker converter hex rgb hsl hsv oklch cmyk name colour code css',
  verified: 'Proven: every hex character and byte reads back exactly as written. Tested on all 16.7 million colours: converting to HSL or HSV and back is never more than 1 out.',
  live: true,
  options: [colourOpt('typed', 'Type or paste a colour', '#2F56A6'), { id: 'picked', label: 'Or pick one', type: 'color', default: '#2f56a6' }],
  fits: items => looksLikeColour(colourText(items)) ? 95 : 0,
  title: () => 'Show this colour in every format',
  async run({ options, items }) {
    const fromHome = colourText(items), first = !LAST['design-colour'], pick = chosen('design-colour', options.typed, options.picked);
    const c = await readColour(first && looksLikeColour(fromHome) ? fromHome.trim() : pick);
    const A = await api(), x = dec(A.hexOf(c.r, c.g, c.b));
    const [h, s, l] = await hsl(c), [hh, ss, vv] = await hsv(c), o = oklch(c), k = cmyk(c), n = nearestName(c);
    const hx = c.a < 1 ? hexA(c, c.a) : x;
    const fmt3 = `hsl(${fmt(h, 1)} ${fmt(s, 1)}% ${fmt(l, 1)}%${c.a < 1 ? ` / ${r2(c.a * 100, 1)}%` : ''})`;
    const okStr = `oklch(${fmt(o.L * 100, 1)}% ${fmt(o.C, 3)} ${fmt(o.H, 1)}${c.a < 1 ? ` / ${r2(c.a * 100, 1)}%` : ''})`;
    const on = await textOn(c), cw = await ratio(WHITE, c), cb = await ratio(BLACK, c);
    const sw = lib.canvas(400, 400), g = sw.getContext('2d'); g.fillStyle = rgbStr(c); g.fillRect(0, 0, 400, 400);
    return {
      value: hx.toUpperCase(),
      html: `<div class="ui-sample ui-sample--center" style="--bg-sample:linear-gradient(${rgbStr(c)}, ${rgbStr(c)}), ${CHECKER};--fg-sample:${on}"><strong class="ui-big">${esc(n.exact ? n.word : `Close to ${n.word.toLowerCase()}`)}</strong></div>`,
      rows: [['HEX', hx.toUpperCase()], ['RGB', rgbStr(c)], ['HSL', fmt3], ['HSV / HSB', `${fmt(hh, 1)}°, ${fmt(ss, 1)}%, ${fmt(vv, 1)}%`],
        ['OKLCH', okStr], ['CMYK (rough, for print)', `${k[0]}%, ${k[1]}%, ${k[2]}%, ${k[3]}%`],
        ['Nearest colour name', `${n.word} (${n.css})${n.exact ? ', exactly' : ''}`],
        ['Text on top', `${on === '#000000' ? 'Black' : 'White'} text reads best (${ratioText(on === '#000000' ? cb : cw)})`]],
      text: `color: ${hx};\ncolor: ${rgbStr(c)};\ncolor: ${fmt3};\ncolor: ${okStr};`,
      files: [{ blob: await png(sw), name: `colour-${x.slice(1)}.png` }], label: { save: 'Save a swatch picture' },
    };
  },
});

// ══ 2. Contrast checker ═══════════════════════════════════════════
const pf = ok => ok ? 'Passes' : 'Fails';
register({
  id: 'design-contrast', cat: 'design', name: 'Check two colours are easy to read together', help: 'Contrast ratio for text, with a fix if it fails', glyph: 'Aa',
  words: 'contrast checker wcag 2.2 aa aaa accessibility a11y ratio foreground background text colour',
  verified: 'Proven: the ratio is never below 1:1, a colour against itself is exactly 1:1, black on white is exactly 21:1, and the lighter colour is picked the same way whichever is in front. Tested: swapping the colours never changes the ratio.',
  live: true,
  options: [colourOpt('fg', 'Text colour', '#767676'), colourOpt('bg', 'Background colour', '#FFFFFF')],
  fits: items => (colourText(items).match(/#[0-9a-f]{3,8}\b/gi) || []).length === 2 ? 90 : 0,
  async run({ options, items }) {
    const two = colourText(items).match(/#[0-9a-f]{3,8}\b/gi);
    const bg = await readColour(two?.length === 2 && options.bg === '#FFFFFF' ? two[1] : options.bg, 'background colour');
    const fg = over(await readColour(two?.length === 2 && options.fg === '#767676' ? two[0] : options.fg, 'text colour'), bg);
    const r = await ratio(fg, bg);
    const rows = [['Normal text, level AA (needs 4.5)', pf(r >= 4500)], ['Large text, level AA (needs 3)', pf(r >= 3000)],
      ['Normal text, level AAA (needs 7)', pf(r >= 7000)], ['Large text, level AAA (needs 4.5)', pf(r >= 4500)],
      ['Buttons, icons and borders (needs 3)', pf(r >= 3000)]];
    let value = ratioText(r), sub;
    if (r >= 7000) sub = 'Very easy to read. This passes every WCAG 2.2 test for text.';
    else if (r >= 4500) sub = 'Easy enough to read for most people. It passes level AA. For the best result (AAA) it needs 7 : 1.';
    else if (r >= 3000) sub = 'Only good for large text (24 px, or 19 px bold). Normal-size text in these colours is hard to read.';
    else sub = 'Hard to read. This fails for all text.';
    if (r < 4500) {
      const fix = await fixColour(fg, bg, 4500);
      if (fix) {
        value = hex(fix).toUpperCase();
        rows.unshift(['Try this text colour instead', `${value}, which reaches ${ratioText(await ratio(fix, bg))}`]);
        sub += ` Try ${value}: it is the nearest colour like yours that passes.`;
      } else sub += ' No text colour passes on this background. Make the background lighter or darker.';
    } else if (r < 7000) {
      const fix = await fixColour(fg, bg, 7000);
      rows.push(['To reach AAA, use', fix ? `${hex(fix).toUpperCase()} (${ratioText(await ratio(fix, bg))})` : 'No text colour reaches 7 : 1 on this background']);
    }
    const sample = c => `<div class="ui-sample" style="--bg-sample:${hex(bg)};--fg-sample:${hex(c)}"><p>The quick brown fox jumps over the lazy dog.</p><h3>Large text, 24 px</h3></div>`;
    return {
      headline: ratioText(r), value, sub,
      html: sample(fg),
      rows,
    };
  },
});

// ══ 3. Is this text easy to read? ═════════════════════════════════
register({
  id: 'design-readable', cat: 'design', name: 'Is this text easy to read?', help: 'For people whose eyesight is not what it was', glyph: 'Ab', isNew: true,
  words: 'readability low vision older eyes apca lc wcag contrast font size legibility accessibility',
  about: 'This uses two measures: the WCAG 2.2 contrast ratio (the legal standard in many places), and APCA Lc, a newer measure that also takes the size and weight of the letters into account.',
  verified: 'Proven: the contrast is never below 1:1 and black on white is exactly 21:1.',
  live: true,
  options: [colourOpt('fg', 'Text colour', '#767676'), colourOpt('bg', 'Background colour', '#FFFFFF'),
    { id: 'size', label: 'Text size', type: 'number', default: 16, min: 6, max: 200, unit: 'px' }, { id: 'bold', label: 'The text is bold', type: 'check', default: false }],
  async run({ options }) {
    const bg = await readColour(options.bg, 'background colour'), fg = over(await readColour(options.fg, 'text colour'), bg);
    const px = num(options.size, 16), bold = !!options.bold;
    const r = await ratio(fg, bg), lc = apca(fg, bg), need = apcaNeed(px, bold), large = px >= 24 || (bold && px >= 18.66);
    const wcagOk = r >= (large ? 3000 : 4500), apcaOk = Math.abs(lc) >= need, comfy = Math.abs(lc) >= Math.min(106, need + 15) && px >= 18;
    let headline, sub;
    if (px < 12) { headline = 'Too small for many people'; sub = `${px} px text is hard to read for most people over 50, whatever the colours. Use at least 16 px, and 18 to 20 px is better.`; }
    else if (wcagOk && apcaOk && comfy) { headline = 'Easy to read'; sub = 'Clear for nearly everyone, including people with weaker eyesight.'; }
    else if (wcagOk && apcaOk) { headline = 'Readable, but could be easier'; sub = px < 18 ? 'People with weaker eyesight would find it easier with bigger text (18 to 20 px).' : 'People with weaker eyesight would find it easier with a bit more contrast.'; }
    else if (wcagOk) { headline = 'Hard for people with weaker eyesight'; sub = `It passes the WCAG test, but at ${px} px ${bold ? 'bold ' : ''}the letters need more contrast to be comfortable. Make the text darker or bigger.`; }
    else { headline = 'Hard to read'; sub = 'The text and background are too close. Many people will struggle, especially on a phone outdoors.'; }
    const target = large ? 4500 : 7000, fixed = r >= target ? fg : await fixColour(fg, bg, target);
    return {
      headline, sub,
      html: `<div class="ui-sample" style="--bg-sample:${hex(bg)};--fg-sample:${hex(fg)};font-size:${px}px;font-weight:${bold ? 700 : 400}">Dear Margaret, thank you for the lovely flowers. They are on the kitchen table.</div>`,
      rows: [['Contrast (WCAG 2.2)', `${ratioText(r)}: ${wcagOk ? 'passes' : 'fails'} for ${large ? 'large' : 'normal'} text (needs ${large ? 3 : 4.5})`],
        ['Lightness contrast (APCA)', `Lc ${fmt(Math.abs(lc), 1)}: ${apcaOk ? 'enough' : 'not enough'} for ${px} px ${bold ? 'bold' : 'regular'} text (needs ${need})`],
        ['For weaker eyesight', `Aim for Lc ${Math.min(106, need + 15)} or more, and text of 18 px or larger`],
        ['Size', px >= 18 ? `${px} px is a comfortable size` : px >= 16 ? `${px} px is fine, but 18 to 20 px is easier` : `${px} px is small`],
        [r >= target ? 'Text colour' : 'A stronger text colour', r >= target ? `${hex(fg).toUpperCase()} is already strong (${ratioText(r)})` : fixed ? `${hex(fixed).toUpperCase()} (${ratioText(await ratio(fixed, bg))})` : 'None is strong enough on this background. Change the background.']],
      value: fixed ? hex(fixed).toUpperCase() : undefined,
    };
  },
});

// ══ 4. Palette generator ══════════════════════════════════════════
const HARMONY = {
  complementary: [0, 180], split: [0, 150, 210], triadic: [0, 120, 240], tetradic: [0, 90, 180, 270], analogous: [-40, -20, 0, 20, 40],
};
register({
  id: 'design-palette', cat: 'design', name: 'Make a colour palette', help: 'Colours that go together, from one you like', glyph: '●●●',
  words: 'palette generator colour scheme harmony complementary triadic analogous split tetradic shades tints monochrome',
  verified: 'Tested on all 16.7 million colours: the HSL maths used here returns each colour to within 1.',
  live: true,
  options: [colourOpt('base', 'Start from this colour', '#2F56A6'),
    { id: 'kind', label: 'What kind of palette', type: 'select', default: 'complementary', choices: [
      { value: 'complementary', label: 'Opposites (complementary)' }, { value: 'split', label: 'Split opposites (split complementary)' },
      { value: 'triadic', label: 'Three evenly spaced (triadic)' }, { value: 'tetradic', label: 'Four evenly spaced (tetradic)' },
      { value: 'analogous', label: 'Neighbours (analogous)' }, { value: 'shades', label: 'Light to dark (shades 50–900)' },
      { value: 'mono', label: 'One colour, different strengths (monochrome)' }] }],
  async run({ options }) {
    const base = await readColour(options.base), [h, s, l] = await hsl(base);
    let cols;
    if (HARMONY[options.kind]) cols = await Promise.all(HARMONY[options.kind].map(d => d === 0 ? base : fromHsl(h + d, s, l)));
    else if (options.kind === 'shades') cols = await Promise.all([96, 90, 80, 68, 56, 45, 36, 28, 20, 13].map(L => fromHsl(h, Math.min(100, s * (L > 85 ? 0.9 : 1)), L)));
    else cols = await Promise.all([[s, 90], [s, 75], [s, l], [Math.max(0, s - 30), Math.max(10, l - 15)], [s, Math.max(8, l - 30)]].map(([S, L]) => fromHsl(h, S, L)));
    const names = options.kind === 'shades' ? [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] : cols.map((_, i) => i + 1);
    return {
      value: cols.map(hex).join(', '),
      html: await swatches(cols),
      text: `:root {\n${cols.map((c, i) => `  --colour-${names[i]}: ${hex(c)};`).join('\n')}\n}`,
      files: [{ blob: await png(paletteCanvas(cols)), name: 'palette.png' }], label: { save: 'Save the palette picture' },
    };
  },
});

// ══ 5. Gradient ═══════════════════════════════════════════════════
const stops = cols => cols.map((c, i) => `${c.a < 1 ? rgbStr(c) : hex(c)} ${Math.round(i / (cols.length - 1) * 100)}%`).join(', ');
function gradientCss(kind, angle, cols) {
  if (kind === 'radial') return `radial-gradient(circle, ${stops(cols)})`;
  if (kind === 'conic') return `conic-gradient(from ${angle}deg, ${stops(cols)}, ${hex(cols[0])})`;
  return `linear-gradient(${angle}deg, ${stops(cols)})`;
}
function gradientCanvas(kind, angle, cols, w = 1600, h = 900) {
  const c = lib.canvas(w, h), g = c.getContext('2d'), t = angle * Math.PI / 180;
  let gr;
  if (kind === 'radial') gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
  else if (kind === 'conic') gr = g.createConicGradient(t - Math.PI / 2, w / 2, h / 2);
  else { const len = Math.abs(w * Math.sin(t)) + Math.abs(h * Math.cos(t)), dx = Math.sin(t) * len / 2, dy = -Math.cos(t) * len / 2; gr = g.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy); }
  const all = kind === 'conic' ? [...cols, cols[0]] : cols;
  all.forEach((col, i) => gr.addColorStop(i / (all.length - 1), rgbStr(col)));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  return c;
}
register({
  id: 'design-gradient', cat: 'design', name: 'Make a colour gradient', help: 'A smooth blend for a background, as CSS or a picture', glyph: '◐',
  words: 'css gradient generator linear radial conic background blend',
  live: true,
  options: [{ id: 'cols', label: 'Colours, first to last', type: 'text', default: '#FF7E5F, #FEB47B', placeholder: '#FF7E5F, #FEB47B', help: 'Two or more, separated by commas' },
    { id: 'kind', label: 'Shape', type: 'select', default: 'linear', choices: [{ value: 'linear', label: 'Straight (linear)' }, { value: 'radial', label: 'From the middle out (radial)' }, { value: 'conic', label: 'Around the middle (conic)' }] },
    rangeOpt('angle', 'Direction', 90, 0, 360, 5, '°')],
  async run({ options }) {
    const cols = await readColours(options.cols), a = num(options.angle, 90), css = gradientCss(options.kind, a, cols);
    return {
      value: `background: ${css};`,
      html: box('', { bg: css }),
      files: [{ blob: await png(gradientCanvas(options.kind, a, cols)), name: 'gradient.png' }], label: { save: 'Save as a picture (1600 × 900)' },
    };
  },
});

// ══ 6. Mesh gradient ══════════════════════════════════════════════
register({
  id: 'design-mesh', cat: 'design', name: 'Make a soft mesh gradient', help: 'Blurry blended colour, like a modern app background', glyph: '◍',
  words: 'mesh gradient generator css radial blend aurora background',
  live: true,
  options: [{ id: 'cols', label: 'Colours', type: 'text', default: '#FFD6A5, #FF7EB3, #7AA2FF, #8EF1D0, #FDFFB6', help: 'The first one is the background' },
    rangeOpt('seed', 'Arrangement', 7, 1, 100), rangeOpt('soft', 'Softness', 55, 30, 90, 1, '%')],
  async run({ options }) {
    const cols = await readColours(options.cols), rnd = rng(num(options.seed, 7)), soft = num(options.soft, 55);
    const spots = cols.slice(1).map(c => ({ c, x: Math.round(rnd() * 100), y: Math.round(rnd() * 100) }));
    const layers = spots.map(s => `radial-gradient(circle farthest-corner at ${s.x}% ${s.y}%, ${hex(s.c)} 0%, ${hex(s.c)}00 ${soft}%)`);
    const css = `background-color: ${hex(cols[0])};\nbackground-image:\n  ${layers.join(',\n  ')};`;
    const W = 1600, H = 900, cv = lib.canvas(W, H), g = cv.getContext('2d');
    g.fillStyle = hex(cols[0]); g.fillRect(0, 0, W, H);
    for (const s of [...spots].reverse()) {
      const x = s.x / 100 * W, y = s.y / 100 * H, R = Math.hypot(Math.max(x, W - x), Math.max(y, H - y));
      const gr = g.createRadialGradient(x, y, 0, x, y, R * soft / 100); gr.addColorStop(0, hex(s.c)); gr.addColorStop(1, hex(s.c) + '00');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    return {
      text: css,
      html: box('', { bg: `${layers.join(',')}, ${hex(cols[0])}` }),
      files: [{ blob: await png(cv), name: 'mesh-gradient.png' }], label: { save: 'Save as a picture (1600 × 900)' },
    };
  },
});

// ══ 7. Box shadow ═════════════════════════════════════════════════
register({
  id: 'design-shadow', cat: 'design', name: 'Make a shadow for a box', help: 'CSS box-shadow, shown as you change it', glyph: '▢',
  words: 'box shadow generator css drop shadow elevation layered smooth',
  live: true,
  verified: 'Checked on thousands of random examples: the CSS says exactly the sizes, colour and strength you chose, and the soft layered shadow grows step by step up to your full shadow.',
  options: [rangeOpt('x', 'Across', 0, -50, 50, 1, 'px'), rangeOpt('y', 'Down', 12, -50, 50, 1, 'px'), rangeOpt('blur', 'Blur', 32, 0, 100, 1, 'px'),
    rangeOpt('spread', 'Spread', -6, -50, 50, 1, 'px'), { id: 'colour', label: 'Shadow colour', type: 'color', default: '#000000' },
    rangeOpt('alpha', 'Strength', 25, 0, 100, 1, '%'),
    { id: 'style', label: 'Kind', type: 'select', default: 'one', choices: [{ value: 'one', label: 'One shadow' }, { value: 'layered', label: 'Soft and natural (layered)' }, { value: 'inset', label: 'Pressed in (inset)' }] }],
  async run({ options: o }) {
    const c = fromHex(o.colour), style = { layered: 1, inset: 2 }[o.style] ?? 0;
    const v = dec((await api()).boxShadow(milli(o.x, 0), milli(o.y, 12), milli(o.blur, 32), milli(o.spread, -6), c.r, c.g, c.b, per1000(o.alpha, 25), style));
    return {
      value: `box-shadow: ${v};`,
      html: box(`<div class="ui-demo" style="box-shadow:${v.replace(/\n\s*/g, ' ')}"></div>`),
    };
  },
});

// ══ 8. Text shadow ════════════════════════════════════════════════
register({
  id: 'design-text-shadow', cat: 'design', name: 'Make a shadow for text', help: 'CSS text-shadow, glow or outline', glyph: 'Sh',
  words: 'text shadow generator css glow neon outline letterpress',
  live: true,
  verified: 'Checked on thousands of random examples: the CSS says exactly the sizes and strength you chose, and the outline is eight copies, one in every direction, the same distance away.',
  options: [{ id: 'text', label: 'Your words', type: 'text', default: 'Hello there' }, rangeOpt('x', 'Across', 2, -30, 30, 1, 'px'), rangeOpt('y', 'Down', 3, -30, 30, 1, 'px'),
    rangeOpt('blur', 'Blur', 6, 0, 60, 1, 'px'), { id: 'colour', label: 'Shadow colour', type: 'color', default: '#000000' }, rangeOpt('alpha', 'Strength', 40, 0, 100, 1, '%'),
    { id: 'ink', label: 'Text colour', type: 'color', default: '#1f2a44' },
    { id: 'style', label: 'Kind', type: 'select', default: 'one', choices: [{ value: 'one', label: 'Shadow' }, { value: 'glow', label: 'Glow' }, { value: 'outline', label: 'Outline' }] }],
  async run({ options: o }) {
    const c = fromHex(o.colour), style = { glow: 1, outline: 2 }[o.style] ?? 0;
    const v = dec((await api()).textShadow(milli(o.x, 2), milli(o.y, 3), milli(o.blur, 6), c.r, c.g, c.b, per1000(o.alpha, 40), style));
    return {
      value: `text-shadow: ${v};`,
      html: box(`<div class="ui-display" style="color:${hex(fromHex(o.ink))};text-shadow:${v}">${esc(o.text || 'Hello there')}</div>`),
    };
  },
});

// ══ 9. Border radius ══════════════════════════════════════════════
register({
  id: 'design-radius', cat: 'design', name: 'Round the corners of a box', help: 'CSS border-radius, each corner if you like', glyph: '╭╮',
  words: 'border radius generator rounded corners css',
  live: true,
  verified: 'Checked on thousands of random examples: one number is used only when all four corners are the same, and no corner is ever below zero.',
  options: [rangeOpt('tl', 'Top left', 24, 0, 150, 1, 'px'), rangeOpt('tr', 'Top right', 24, 0, 150, 1, 'px'), rangeOpt('br', 'Bottom right', 24, 0, 150, 1, 'px'), rangeOpt('bl', 'Bottom left', 24, 0, 150, 1, 'px'),
    { id: 'unit', label: 'Measure in', type: 'select', default: 'px', choices: [{ value: 'px', label: 'Pixels (px)' }, { value: '%', label: 'Percent of the box (%)' }] }],
  async run({ options: o }) {
    const C = await api(), pct = o.unit === '%', corners = [o.tl, o.tr, o.br, o.bl].map(v => milli(v, 0));
    const v = dec(C.radiusCss(...corners, pct, false)), all = dec(C.radiusCss(...corners, pct, true));
    return { value: `border-radius: ${v};`, html: box(`<div class="ui-demo ui-demo--fill" style="border-radius:${all}"></div>`) };
  },
});

// ══ 10. Glassmorphism ═════════════════════════════════════════════
const COLOURFUL = 'radial-gradient(circle at 20% 25%, #ff7eb3 0 18%, transparent 19%), radial-gradient(circle at 80% 70%, #7aa2ff 0 22%, transparent 23%), radial-gradient(circle at 70% 15%, #ffd166 0 12%, transparent 13%), linear-gradient(135deg, #3a1c71, #d76d77, #ffaf7b)';
register({
  id: 'design-glass', cat: 'design', name: 'Make a frosted glass panel', help: 'The see-through blurred look (glassmorphism)', glyph: '▦',
  words: 'glassmorphism glass frosted blur backdrop-filter css generator',
  live: true,
  verified: 'Checked on thousands of random examples: the glass is exactly as see-through as you chose, and the bright edge is always a little more solid than the glass.',
  options: [rangeOpt('blur', 'Blur', 12, 0, 40, 1, 'px'), rangeOpt('alpha', 'How see-through', 20, 0, 80, 1, '%'), { id: 'colour', label: 'Glass colour', type: 'color', default: '#ffffff' },
    rangeOpt('radius', 'Corner roundness', 16, 0, 48, 1, 'px'), { id: 'edge', label: 'Thin bright edge', type: 'check', default: true }],
  async run({ options: o }) {
    const c = fromHex(o.colour);
    const lines = dec((await api()).glassCss(milli(o.blur, 12), per1000(o.alpha, 20), c.r, c.g, c.b, milli(o.radius, 16), !!o.edge)).split('\n');
    return {
      text: lines.join('\n'),
      html: box(`<div class="ui-demo ui-demo--card" style="${lines.join('')}"><h4>Frosted glass</h4><p>The background shows through, softly blurred.</p></div>`, { bg: COLOURFUL, fg: '#fff' }),
    };
  },
});

// ══ 11. Neumorphism ═══════════════════════════════════════════════
const shade = (c, k) => k >= 0 ? mix(c, WHITE, k) : mix(c, BLACK, -k);
const scale = (c, k) => ({ r: clampB(c.r * k), g: clampB(c.g * k), b: clampB(c.b * k), a: 1 });
register({
  id: 'design-neumorph', cat: 'design', name: 'Make a soft raised button (neumorphism)', help: 'Soft shadows that look pressed out of the page', glyph: '◉',
  words: 'neumorphism soft ui generator css shadow neumorphic',
  live: true,
  options: [{ id: 'colour', label: 'Colour', type: 'color', default: '#e0e5ec' }, rangeOpt('size', 'Size', 180, 60, 300, 2, 'px'), rangeOpt('radius', 'Corner roundness', 40, 0, 150, 1, 'px'),
    rangeOpt('dist', 'Distance', 18, 2, 50, 1, 'px'), rangeOpt('intensity', 'Strength', 15, 5, 40, 1, '%'),
    { id: 'shape', label: 'Shape', type: 'select', default: 'flat', choices: [{ value: 'flat', label: 'Flat' }, { value: 'concave', label: 'Dipped (concave)' }, { value: 'convex', label: 'Domed (convex)' }, { value: 'pressed', label: 'Pressed in' }] }],
  async run({ options: o }) {
    const c = fromHex(o.colour), k = num(o.intensity, 15) / 100, d = num(o.dist, 18), b = d * 2, sz = num(o.size, 180), rad = num(o.radius, 40);
    const dark = hex(scale(c, 1 - k)), light = hex(scale(c, 1 + k)), inset = o.shape === 'pressed' ? 'inset ' : '';
    const bg = o.shape === 'concave' ? `linear-gradient(145deg, ${hex(shade(c, -k / 2))}, ${hex(shade(c, k / 2))})` : o.shape === 'convex' ? `linear-gradient(145deg, ${hex(shade(c, k / 2))}, ${hex(shade(c, -k / 2))})` : hex(c);
    const lines = [`border-radius: ${rad}px;`, `background: ${bg};`, `box-shadow: ${inset}${d}px ${d}px ${b}px ${dark}, ${inset}-${d}px -${d}px ${b}px ${light};`];
    return { text: lines.join('\n'), html: box(`<div style="width:${sz}px;height:${sz}px;${lines.join('')}"></div>`, { bg: hex(c) }) };
  },
});

// ══ 12. Neo-brutalism ═════════════════════════════════════════════
register({
  id: 'design-brutal', cat: 'design', name: 'Make a bold outlined card (neo-brutalism)', help: 'Thick black lines and hard shadows', glyph: '▙',
  words: 'neo brutalism neobrutalism brutalist css card button generator hard shadow',
  live: true,
  verified: 'Checked on thousands of random examples: the lines, corners and shadow are the sizes you chose, and the button shadow is half the card shadow.',
  options: [{ id: 'colour', label: 'Card colour', type: 'color', default: '#ffde59' }, { id: 'accent', label: 'Button colour', type: 'color', default: '#ff5c8a' },
    rangeOpt('border', 'Line thickness', 3, 1, 8, 1, 'px'), rangeOpt('offset', 'Shadow offset', 6, 0, 16, 1, 'px'), rangeOpt('radius', 'Corner roundness', 8, 0, 24, 1, 'px')],
  async run({ options: o }) {
    const C = await api(), c = fromHex(o.colour), k = fromHex(o.accent);
    const css = part => dec(C.brutalCss(c.r, c.g, c.b, k.r, k.g, k.b, milli(o.border, 3), milli(o.offset, 6), milli(o.radius, 8), part));
    const card = css(0), btn = css(1);
    const safe = s => s.replace(/[^#0-9a-z:;.%()\s-]/gi, '');
    return {
      text: css(2),
      html: box(`<div class="ui-demo ui-demo--card" style="${safe(card)}"><h4>Bold and simple</h4><p>Hard shadows, thick lines, bright colours.</p><span style="${safe(btn)}">Click me</span></div>`, { bg: '#fffaf0', fg: '#000' }),
    };
  },
});

// ══ 13. CSS buttons ═══════════════════════════════════════════════
register({
  id: 'design-button', cat: 'design', name: 'Design a button', help: 'Ready-to-use CSS for a nice button', glyph: 'BTN',
  words: 'css button generator styles hover outline pill gradient 3d',
  live: true,
  options: [{ id: 'label', label: 'Button words', type: 'text', default: 'Get started' }, { id: 'colour', label: 'Colour', type: 'color', default: '#2f56a6' },
    { id: 'style', label: 'Style', type: 'select', default: 'solid', choices: ['solid', 'outline', 'soft', 'pill', 'raised', 'gradient', 'brutal'].map(v => ({ value: v, label: { solid: 'Solid', outline: 'Outline', soft: 'Soft tint', pill: 'Pill (round ends)', raised: 'Raised (3D)', gradient: 'Gradient', brutal: 'Bold outline' }[v] })) },
    { id: 'size', label: 'Size', type: 'select', default: 'm', choices: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large (easier to tap)' }] }],
  async run({ options: o }) {
    const c = fromHex(o.colour), ink = await textOn(c), dk = hex(shade(c, -0.25)), lt = hex(shade(c, 0.85)), h0 = hex(c);
    const pad = { s: '0.5em 1em', m: '0.75em 1.5em', l: '1em 2em' }[o.size] || '0.75em 1.5em', fs = { s: '0.9rem', m: '1rem', l: '1.25rem' }[o.size] || '1rem';
    const base = { 'font-size': fs, 'font-weight': '700', padding: pad, border: '0', 'border-radius': '10px', cursor: 'pointer', transition: 'transform .1s, box-shadow .1s, background .15s' };
    const st = {
      solid: [{ background: h0, color: ink }, { background: dk }],
      outline: [{ background: 'transparent', color: h0, border: `2px solid ${h0}` }, { background: h0, color: ink }],
      soft: [{ background: lt, color: dk }, { background: hex(shade(c, 0.7)) }],
      pill: [{ background: h0, color: ink, 'border-radius': '999px' }, { background: dk }],
      raised: [{ background: h0, color: ink, 'box-shadow': `0 5px 0 ${dk}` }, { transform: 'translateY(2px)', 'box-shadow': `0 3px 0 ${dk}` }],
      gradient: [{ background: `linear-gradient(135deg, ${hex(shade(c, 0.25))}, ${dk})`, color: ink, 'box-shadow': `0 6px 16px ${rgbStr(c, 0.35)}` }, { transform: 'translateY(-1px)' }],
      brutal: [{ background: h0, color: ink, border: '3px solid #000', 'border-radius': '6px', 'box-shadow': '4px 4px 0 #000' }, { transform: 'translate(2px, 2px)', 'box-shadow': '2px 2px 0 #000' }],
    }[o.style] || [{}, {}];
    const all = { ...base, ...st[0] }, css = obj => Object.entries(obj).map(([k, v]) => `  ${k}: ${v};`).join('\n');
    return {
      text: `.button {\n${css(all)}\n}\n.button:hover {\n${css(st[1])}\n}\n.button:focus-visible {\n  outline: 3px solid ${h0};\n  outline-offset: 3px;\n}`,
      html: box(`<span style="${Object.entries(all).map(([k, v]) => `${k}:${v}`).join(';')}">${esc(o.label || 'Button')}</span>`, { tall: false }),
    };
  },
});

// ══ 14. Blob ══════════════════════════════════════════════════════
function blobPath(seed, n, wobble, size = 400) {
  const rnd = rng(seed), cx = size / 2, R = size * 0.4, pts = [];
  for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, r = R * (1 - wobble * rnd() * 0.5); pts.push([cx + Math.cos(t) * r, cx + Math.sin(t) * r]); }
  let d = `M${pts[0].map(v => v.toFixed(1)).join(',')}`;
  for (let i = 0; i < n; i++) { // closed Catmull-Rom → cubic Bézier
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${[...c1, ...c2, ...p2].map(v => v.toFixed(1)).join(',')}`;
  }
  return d + 'Z';
}
register({
  id: 'design-blob', cat: 'design', name: 'Make a blob shape', help: 'A soft organic shape, as SVG or CSS', glyph: '⬮',
  words: 'blob generator svg shape organic css blob border-radius',
  live: true,
  options: [rangeOpt('seed', 'Shape', 12, 1, 200), rangeOpt('points', 'Bumps', 6, 3, 12), rangeOpt('wobble', 'Wobbliness', 50, 0, 100, 1, '%'), { id: 'colour', label: 'Colour', type: 'color', default: '#ff7eb3' }],
  async run({ options: o }) {
    const seed = num(o.seed, 12), d = blobPath(seed, num(o.points, 6), num(o.wobble, 50) / 100);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400"><path fill="${o.colour}" d="${d}"/></svg>`;
    const rnd = rng(seed * 31), p = () => 30 + Math.round(rnd() * 40);
    const a = p(), b = p(), c = p(), e = p();
    const radius = `${a}% ${100 - a}% ${b}% ${100 - b}% / ${c}% ${e}% ${100 - e}% ${100 - c}%`;
    return {
      html: svg.replace('<svg ', '<svg class="ui-figure ui-figure--sm" '),
      text: svg, rows: [['CSS blob (border-radius)', `border-radius: ${radius};`]],
      files: [{ blob: svgBlob(svg), name: 'blob.svg' }, { blob: await png(await svgToCanvas(svg, 800, 800)), name: 'blob.png' }], label: { save: 'Save as SVG and PNG' },
    };
  },
});

// ══ 15. CSS noise ═════════════════════════════════════════════════
register({
  id: 'design-css-noise', cat: 'design', name: 'Add grain to a CSS background', help: 'A subtle noise texture, all in CSS', glyph: '░',
  words: 'css noise grain texture feturbulence svg filter background generator',
  live: true,
  verified: 'Proven for every setting: a bigger grain never gives a finer pattern, and the pattern always stays in the range browsers draw well.',
  options: [{ id: 'colour', label: 'Background colour', type: 'color', default: '#2f56a6' }, rangeOpt('freq', 'Grain size (small to big)', 80, 20, 150, 5), rangeOpt('oct', 'Detail', 3, 1, 6),
    rangeOpt('alpha', 'Strength', 50, 5, 100, 1, '%')],
  async run({ options: o }) {
    const svg = dec((await api()).noiseSvg(Math.min(4e9, Math.max(0, Math.round(num(o.freq, 80) * 1000))), Math.min(100, Math.max(0, Math.round(num(o.oct, 3)))), milli(o.alpha, 50)));
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    return { text: `background-color: ${o.colour};\nbackground-image: ${url};\nbackground-blend-mode: overlay;`, html: box(`<strong class="ui-big">Grainy</strong>`, { bg: esc(`${url} ${o.colour}`), fg: '#fff', extra: 'background-blend-mode:overlay' }) };
  },
});

// ══ 16. CSS patterns ══════════════════════════════════════════════
const PATTERNS = [['stripes', 'Stripes'], ['diagonal', 'Diagonal stripes'], ['checks', 'Checks'], ['dots', 'Polka dots'], ['grid', 'Graph paper grid'], ['zigzag', 'Zigzag'], ['rings', 'Ripples']];
register({
  id: 'design-css-pattern', cat: 'design', name: 'Make a pattern in pure CSS', help: 'Stripes, checks, dots and grids with no pictures', glyph: '▤',
  words: 'css patterns background pattern stripes checkerboard polka dots grid zigzag gradient',
  live: true,
  verified: 'Checked on thousands of random sizes: every pattern repeats at exactly the size you chose, and stripes are split exactly in half.',
  options: [{ id: 'kind', label: 'Pattern', type: 'select', default: 'dots', choices: PATTERNS.map(([value, label]) => ({ value, label })) },
    { id: 'a', label: 'Pattern colour', type: 'color', default: '#2f56a6' }, { id: 'b', label: 'Background colour', type: 'color', default: '#eef2fb' }, rangeOpt('size', 'Size', 32, 8, 120, 2, 'px')],
  async run({ options: o }) {
    const a = fromHex(o.a), b = fromHex(o.b), kind = PATTERNS.findIndex(p => p[0] === o.kind);
    const css = dec((await api()).cssPattern(kind < 0 ? 6 : kind, a.r, a.g, a.b, b.r, b.g, b.b, milli(o.size, 32)));
    const inline = css.replace(/\/\*.*?\*\//g, '').replace(/\n/g, '');
    return { text: css, html: `<div class="ui-sample ui-sample--tall" style="${inline.replace(/"/g, '')}"></div>` };
  },
});

// ══ 17. Pattern generator (SVG) ═══════════════════════════════════
function patternTile(kind, s, fg, sw) {
  const h = s / 2;
  switch (kind) {
    case 'dots': return `<circle cx="${h}" cy="${h}" r="${s * 0.16}" fill="${fg}"/>`;
    case 'rings': return `<circle cx="${h}" cy="${h}" r="${s * 0.3}" fill="none" stroke="${fg}" stroke-width="${sw}"/>`;
    case 'plus': return `<path d="M${h} ${s * 0.25}V${s * 0.75}M${s * 0.25} ${h}H${s * 0.75}" stroke="${fg}" stroke-width="${sw}" stroke-linecap="round"/>`;
    case 'triangles': return `<path d="M${h} ${s * 0.2}L${s * 0.8} ${s * 0.8}H${s * 0.2}Z" fill="${fg}"/>`;
    case 'diamonds': return `<path d="M${h} 0L${s} ${h}L${h} ${s}L0 ${h}Z" fill="${fg}"/>`;
    case 'waves': return `<path d="M0 ${h}Q${s / 4} ${s * 0.2} ${h} ${h}T${s} ${h}" fill="none" stroke="${fg}" stroke-width="${sw}"/>`;
    case 'zigzag': return `<path d="M0 ${s * 0.65}L${s / 4} ${s * 0.35}L${h} ${s * 0.65}L${s * 0.75} ${s * 0.35}L${s} ${s * 0.65}" fill="none" stroke="${fg}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    case 'lines': return `<path d="M0 ${s}L${s} 0M${-h} ${h}L${h} ${-h}M${h} ${s + h}L${s + h} ${h}" stroke="${fg}" stroke-width="${sw}"/>`;
    default: return `<path d="M${s} 0V${s}H0" fill="none" stroke="${fg}" stroke-width="${sw}"/>`;
  }
}
register({
  id: 'design-pattern', cat: 'design', name: 'Make a repeating pattern', help: 'A seamless pattern to save as SVG or PNG', glyph: '✣',
  words: 'pattern generator svg seamless tile background repeat print wallpaper',
  live: true,
  options: [{ id: 'kind', label: 'Pattern', type: 'select', default: 'waves', choices: [['dots', 'Dots'], ['rings', 'Rings'], ['plus', 'Plus signs'], ['triangles', 'Triangles'], ['diamonds', 'Diamonds'], ['waves', 'Waves'], ['zigzag', 'Zigzag'], ['lines', 'Diagonal lines'], ['grid', 'Grid']].map(([value, label]) => ({ value, label })) },
    { id: 'fg', label: 'Pattern colour', type: 'color', default: '#9c2f63' }, { id: 'bg', label: 'Background colour', type: 'color', default: '#fdf0f5' },
    rangeOpt('size', 'Size', 40, 12, 160, 2, 'px'), rangeOpt('stroke', 'Line thickness', 3, 1, 12, 1, 'px')],
  async run({ options: o }) {
    const s = num(o.size, 40), tile = patternTile(o.kind, s, o.fg, num(o.stroke, 3));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><defs><pattern id="p" width="${s}" height="${s}" patternUnits="userSpaceOnUse">${tile}</pattern></defs><rect width="100%" height="100%" fill="${o.bg}"/><rect width="100%" height="100%" fill="url(#p)"/></svg>`;
    const tileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><rect width="100%" height="100%" fill="${o.bg}"/>${tile}</svg>`;
    return {
      html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 320" class="ui-figure" role="img" aria-label="Preview of the pattern"><defs><pattern id="dzp" width="${s}" height="${s}" patternUnits="userSpaceOnUse">${tile}</pattern></defs><rect width="100%" height="100%" fill="${o.bg}"/><rect width="100%" height="100%" fill="url(#dzp)"/></svg>`,
      text: `background: url("data:image/svg+xml,${encodeURIComponent(tileSvg)}");\nbackground-size: ${s}px ${s}px;`,
      files: [{ blob: svgBlob(svg), name: 'pattern.svg' }, { blob: await png(await svgToCanvas(svg, 1200, 800)), name: 'pattern.png' }], label: { save: 'Save as SVG and PNG' },
    };
  },
});

// ══ 18. Noise texture (PNG) ═══════════════════════════════════════
register({
  id: 'design-noise', cat: 'design', name: 'Make a grain texture picture', help: 'A noise PNG to lay over designs and photos', glyph: '▒',
  words: 'noise texture generator grain png film grain overlay static',
  verified: 'Tested: the same settings always make exactly the same picture, and at strength 0 it is the plain colour (or fully see-through).',
  live: true,
  options: [rangeOpt('size', 'Size', 512, 64, 2048, 64, 'px'), rangeOpt('amount', 'Strength', 30, 1, 100, 1, '%'),
    { id: 'kind', label: 'Kind', type: 'select', default: 'clear', choices: [{ value: 'clear', label: 'Grey grain on see-through (for laying on top)' }, { value: 'mono', label: 'Grey grain on a colour' }, { value: 'colour', label: 'Coloured grain on a colour' }] },
    { id: 'colour', label: 'Background colour', type: 'color', default: '#808080' }, rangeOpt('seed', 'Variation', 1, 1, 50)],
  async run({ options: o }) {
    // whole pixels from 64 to 2048 (the slider's range), so the picture is always the size it says
    const n = Math.min(2048, Math.max(64, Math.round(num(o.size, 512)))), k = num(o.amount, 30) / 100, base = fromHex(o.colour);
    const c = lib.canvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n);
    // The grain is drawn by CleverLang (cores/pixels.clvr noise): the same seeded numbers and sums as before, bit for bit.
    const kb = new BigUint64Array(new Float64Array([k]).buffer)[0];
    im.data.set((await lib.core('pixels')).noise(n, o.kind === 'clear' ? 0 : o.kind === 'mono' ? 1 : 2, kb, num(o.seed, 1) >>> 0, base.r, base.g, base.b));
    g.putImageData(im, 0, 0);
    const b = await png(c), u = keepUrl('noise', b);
    return {
      html: `<div class="ui-sample ui-sample--tall" style="--bg-sample:url(${u}) ${o.kind === 'clear' ? '#2f56a6' : '#fff'}"></div>`,
      text: `background-image: url("noise.png");\nbackground-size: ${n}px ${n}px;${o.kind === 'clear' ? '\n/* lay it over any colour or photo */' : ''}`,
      sub: `${n} × ${n} px, ${lib.size(b.size)}. It repeats without a seam.`,
      files: [{ blob: b, name: 'noise.png' }], label: { save: 'Save the texture' },
    };
  },
});

// ══ 19. Background generator ══════════════════════════════════════
const SIZES = { wide: [1920, 1080], square: [1080, 1080], tall: [1080, 1920], banner: [1500, 500] };
function backgroundSvg(kind, W, H, cols, seed) {
  const rnd = rng(seed), bg = hex(cols[0]), n = 5;
  const pick = i => hex(mix(cols[1 % cols.length], cols[cols.length - 1], i / (n - 1)));
  let body = '';
  if (kind === 'waves' || kind === 'peaks') {
    for (let i = 0; i < n; i++) {
      const y0 = H * (0.35 + i * 0.13), amp = H * (0.04 + rnd() * 0.06), seg = 4 + Math.floor(rnd() * 3), step = W / seg;
      let d = `M0 ${y0.toFixed(0)}`;
      for (let k = 0; k < seg; k++) {
        const x1 = (k + 0.5) * step, x2 = (k + 1) * step, y = y0 + (rnd() - 0.5) * 2 * amp;
        d += kind === 'waves' ? ` Q${x1.toFixed(0)} ${(y0 + (k % 2 ? amp : -amp) * (0.6 + rnd())).toFixed(0)} ${x2.toFixed(0)} ${y.toFixed(0)}` : ` L${x1.toFixed(0)} ${(y - amp * (1 + rnd() * 1.5)).toFixed(0)} L${x2.toFixed(0)} ${y.toFixed(0)}`;
      }
      body += `<path d="${d} V${H} H0Z" fill="${pick(i)}"/>`;
    }
  } else if (kind === 'blobs') {
    body = `<filter id="b"><feGaussianBlur stdDeviation="${Math.round(Math.min(W, H) / 9)}"/></filter><g filter="url(#b)">`;
    for (let i = 0; i < 6; i++) body += `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * H).toFixed(0)}" r="${(Math.min(W, H) * (0.2 + rnd() * 0.25)).toFixed(0)}" fill="${pick(i % n)}"/>`;
    body += '</g>';
  } else {
    for (let i = 0; i < 18; i++) body += `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * H).toFixed(0)}" r="${(Math.min(W, H) * (0.03 + rnd() * 0.18)).toFixed(0)}" fill="${pick(i % n)}" fill-opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`;
}
register({
  id: 'design-background', cat: 'design', name: 'Make a background picture', help: 'Waves, hills, blobs or bubbles in your colours', glyph: '≋',
  words: 'background generator svg waves layered peaks blobs wallpaper desktop social banner hero',
  live: true,
  options: [{ id: 'kind', label: 'Style', type: 'select', default: 'waves', choices: [{ value: 'waves', label: 'Layered waves' }, { value: 'peaks', label: 'Hills and peaks' }, { value: 'blobs', label: 'Soft blurred blobs' }, { value: 'bubbles', label: 'Bubbles' }] },
    { id: 'cols', label: 'Colours', type: 'text', default: '#0F1C3F, #2F56A6, #9FC2FF', help: 'The first one is the sky or background' },
    { id: 'size', label: 'Size', type: 'select', default: 'wide', choices: [{ value: 'wide', label: 'Screen (1920 × 1080)' }, { value: 'square', label: 'Square (1080 × 1080)' }, { value: 'tall', label: 'Phone (1080 × 1920)' }, { value: 'banner', label: 'Banner (1500 × 500)' }] },
    rangeOpt('seed', 'Variation', 3, 1, 100)],
  async run({ options: o }) {
    const cols = await readColours(o.cols), [W, H] = SIZES[o.size] || SIZES.wide, svg = backgroundSvg(o.kind, W, H, cols, num(o.seed, 3));
    return {
      html: svg.replace('<svg ', '<svg class="ui-figure" '),
      files: [{ blob: svgBlob(svg), name: `background-${W}x${H}.svg` }, { blob: await png(await svgToCanvas(svg, W, H)), name: `background-${W}x${H}.png` }],
      sub: `${W} × ${H} px`, label: { save: 'Save as SVG and PNG' },
    };
  },
});

// ══ 20. Type scale ════════════════════════════════════════════════
const RATIOS = [[1.067, 'Minor second'], [1.125, 'Major second'], [1.2, 'Minor third'], [1.25, 'Major third'], [1.333, 'Perfect fourth'], [1.414, 'Augmented fourth'], [1.5, 'Perfect fifth'], [1.618, 'Golden ratio']];
register({
  id: 'design-type-scale', cat: 'design', name: 'Choose text sizes that go together', help: 'A type scale for headings and body text', glyph: 'Tt',
  words: 'type scale typography modular scale font sizes headings ratio rem',
  live: true,
  options: [{ id: 'base', label: 'Body text size', type: 'number', default: 18, min: 10, max: 40, unit: 'px', help: '18 px is comfortable for most readers' },
    { id: 'ratio', label: 'Step between sizes', type: 'select', default: '1.25', choices: RATIOS.map(([v, n]) => ({ value: String(v), label: `${n} (× ${v})` })) },
    rangeOpt('up', 'Heading sizes', 5, 1, 8)],
  async run({ options: o }) {
    const base = num(o.base, 18), k = num(o.ratio, 1.25), up = num(o.up, 5);
    const steps = []; for (let i = up; i >= -2; i--) steps.push({ i, px: base * k ** i });
    const name = i => i === 0 ? 'body' : i > 0 ? (up - i + 1 <= 6 ? `h${up - i + 1}` : `step-${i}`) : i === -1 ? 'small' : 'tiny';
    return {
      html: `<div class="ui-pairs">${steps.map(s => `<span class="ui-mono ui-label">${fmt(s.px, 1)}px</span><span style="font-size:${s.px.toFixed(2)}px;font-weight:${s.i > 0 ? 700 : 400}">Read me easily</span>`).join('')}</div>`,
      table: { head: ['Name', 'px', 'rem'], rows: steps.map(s => [name(s.i), fmt(s.px, 2), fmt(s.px / 16, 4)]) },
      text: `:root {\n${steps.map(s => `  --text-${name(s.i)}: ${fmt(s.px / 16, 4)}rem; /* ${fmt(s.px, 1)}px */`).join('\n')}\n}`,
    };
  },
});

// ══ 21–22. Fonts (Google Fonts for previews) ══════════════════════
const FONTS = {
  serif: [['Merriweather', 1], ['Lora', 1], ['Playfair Display', 1], ['Libre Baskerville', 1], ['Source Serif 4', 1], ['EB Garamond', 1], ['PT Serif', 1], ['Crimson Pro', 1]],
  sans: [['Atkinson Hyperlegible', 1], ['Inter', 1], ['Roboto', 1], ['Open Sans', 1], ['Lato', 1], ['Montserrat', 1], ['Source Sans 3', 1], ['Nunito', 1], ['Work Sans', 1], ['Raleway', 1], ['Poppins', 1]],
  display: [['Oswald', 1], ['Bebas Neue', 0], ['Abril Fatface', 0], ['Lobster', 0], ['Righteous', 0], ['Archivo Black', 0]],
  hand: [['Caveat', 1], ['Pacifico', 0], ['Dancing Script', 1], ['Patrick Hand', 0], ['Kalam', 1]],
  mono: [['JetBrains Mono', 1], ['Roboto Mono', 1], ['IBM Plex Mono', 1], ['Fira Code', 1], ['Source Code Pro', 1]],
};
const FONT_W = Object.fromEntries(Object.values(FONTS).flat());
const FALLBACK = f => FONTS.serif.some(x => x[0] === f) ? 'serif' : FONTS.mono.some(x => x[0] === f) ? 'monospace' : FONTS.hand.some(x => x[0] === f) ? 'cursive' : 'sans-serif';
const fontSpec = f => `family=${f.replace(/ /g, '+')}${FONT_W[f] ? ':wght@400;700' : ''}`;
const fontHref = fams => `https://fonts.googleapis.com/css2?${fams.map(fontSpec).join('&')}&display=swap`;
const loaded = new Set();
function loadFonts(fams) {
  const need = fams.filter(f => f in FONT_W && !loaded.has(f));
  if (!need.length) return;
  need.forEach(f => loaded.add(f));
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = fontHref(need); document.head.append(l);
}
const PAIRS = [['Playfair Display', 'Source Sans 3', 'Classic and elegant'], ['Merriweather', 'Open Sans', 'Friendly and very readable'], ['Atkinson Hyperlegible', 'Atkinson Hyperlegible', 'Made for low vision'],
  ['Montserrat', 'Merriweather', 'Modern headings, bookish text'], ['Oswald', 'Lato', 'Strong and clear'], ['Lora', 'Roboto', 'Warm and tidy'], ['Libre Baskerville', 'Source Sans 3', 'Traditional'],
  ['Poppins', 'Inter', 'Clean and modern'], ['Abril Fatface', 'Lato', 'Magazine'], ['Raleway', 'Merriweather', 'Light and literary'], ['EB Garamond', 'Work Sans', 'Old style with a modern body'],
  ['JetBrains Mono', 'Inter', 'Technical'], ['Caveat', 'Nunito', 'Handwritten and warm']];
register({
  id: 'design-font-pair', cat: 'design', name: 'Find two fonts that go together', help: 'One for headings, one for reading', glyph: 'Aa',
  words: 'font pairing google fonts typography heading body combination',
  about: FONT_NOTE, live: true,
  options: [{ id: 'pair', label: 'Pair', type: 'select', default: '0', choices: PAIRS.map((p, i) => ({ value: String(i), label: `${p[0]} + ${p[1]}: ${p[2]}` })) },
    { id: 'title', label: 'Heading words', type: 'text', default: 'The garden in spring' }],
  async run({ options: o }) {
    const [hd, bd] = PAIRS[num(o.pair, 0)] || PAIRS[0];
    loadFonts([hd, bd]);
    const href = fontHref([...new Set([hd, bd])]);
    return {
      html: `<div class="ui-paper"><h2 style="font-family:'${hd}',${FALLBACK(hd)}">${esc(o.title || 'The garden in spring')}</h2><p style="font-family:'${bd}',${FALLBACK(bd)}">The tulips came up early this year, and the old apple tree is covered in blossom. We sat outside with a pot of tea and watched the birds.</p></div>`,
      rows: [['Headings', hd], ['Reading text', bd]],
      text: `<link rel="stylesheet" href="${href}">\n\nh1, h2, h3 { font-family: '${hd}', ${FALLBACK(hd)}; }\nbody { font-family: '${bd}', ${FALLBACK(bd)}; }`,
    };
  },
});
register({
  id: 'design-font-preview', cat: 'design', name: 'See your words in different fonts', help: 'Compare fonts side by side', glyph: 'Ff',
  words: 'font preview tester compare typefaces google fonts sample text',
  about: FONT_NOTE, live: true,
  options: [{ id: 'text', label: 'Your words', type: 'text', default: 'Happy birthday, Grandma' },
    { id: 'group', label: 'Kind of font', type: 'select', default: 'sans', choices: [{ value: 'sans', label: 'Plain (sans-serif)' }, { value: 'serif', label: 'Bookish (serif)' }, { value: 'display', label: 'Eye-catching (display)' }, { value: 'hand', label: 'Handwriting' }, { value: 'mono', label: 'Typewriter (monospace)' }] },
    rangeOpt('size', 'Size', 32, 12, 80, 1, 'px'), { id: 'bold', label: 'Bold', type: 'check', default: false }],
  async run({ options: o }) {
    const list = (FONTS[o.group] || FONTS.sans).map(f => f[0]);
    loadFonts(list);
    return {
      html: `<div class="ui-paper">${list.map(f => `<div class="ui-stack ui-stack--tight"><span class="ui-label">${esc(f)}</span><div style="font-family:'${f}',${FALLBACK(f)};font-size:${num(o.size, 32)}px;font-weight:${o.bold && FONT_W[f] ? 700 : 400}">${esc(o.text || 'Happy birthday, Grandma')}</div></div>`).join('')}</div>`,
    };
  },
});

// ══ A font file: its letters, and its details (read by cores/look.clvr) ══
// TrueType, OpenType and collections are read by the core straight away; WOFF tables are inflated here
// (DecompressionStream) and put back together by the core (woffToSfnt); WOFF2 is Brotli-packed, so the core
// only recognises it and the browser (FontFace) draws it.
const lookCore = () => lib.lazy('core:look', () => lib.core('look'));
const FONT_KIND = ['', 'TrueType (.ttf)', 'OpenType (.otf)', 'TrueType collection (.ttc)', 'WOFF web font (.woff)', 'WOFF2 web font (.woff2)'];
const INSIDE = ['', 'TrueType inside', 'OpenType inside'];
const WEIGHT_NAME = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
const FONT_EXT = /\.(ttf|otf|ttc|woff2?)$/i;
const isFontItem = i => i.kind === 'font' || FONT_EXT.test(i.name || i.file?.name || '');
async function inflate(b) {
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
const FONT_CACHE = new WeakMap(); // File → what we read (a live tool runs again on every change)
let fontSeq = 0;
async function readFontFile(file) {
  if (FONT_CACHE.has(file)) return FONT_CACHE.get(file);
  const A = await lookCore(), b = await lib.bytes(file), kind = A.fontKind(b);
  if (!kind) fail('This doesn’t look like a font file. Choose a .ttf, .otf, .woff or .woff2 file.');
  let sfnt = b;
  if (kind === 4) { // WOFF: inflate the packed tables, then the core rebuilds the font file
    const dir = A.woffDir(b), dv = new DataView(dir.buffer, dir.byteOffset, dir.length), parts = [];
    for (let i = 0; i < dir.length; i += 12) {
      const off = dv.getUint32(i, true), comp = dv.getUint32(i + 4, true), orig = dv.getUint32(i + 8, true);
      if (comp < orig) {
        const t = await inflate(b.subarray(off, off + comp)).catch(() => null);
        if (!t || t.length !== orig) fail('This web font is damaged: part of it can’t be unpacked.');
        parts.push(t);
      }
    }
    const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    sfnt = A.woffToSfnt(b, all);
    if (!sfnt.length) fail('This web font is damaged, so we can’t read it.');
  }
  const info = Object.fromEntries(dec(A.fontInfo(sfnt)).split('\n').filter(Boolean).map(l => { const t = l.indexOf('\t'); return [l.slice(0, t), l.slice(t + 1)]; }));
  const family = `clevertools-font-${++fontSeq}`;
  let loaded = false;
  try { const face = new FontFace(family, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); await face.load(); document.fonts.add(face); loaded = true; } catch { /* the details are still shown */ }
  const r = { kind, info, family, loaded };
  FONT_CACHE.set(file, r);
  return r;
}
function embedWords(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (n & 2 && !(n & 12)) return 'No: the licence does not allow it';
  if (n & 8) return 'Yes, and they can be edited';
  if (n & 4) return 'Yes, for viewing and printing only';
  return 'Yes';
}
register({
  id: 'design-font-file', cat: 'design', name: 'See what a font file looks like', help: 'Its letters at different sizes, its name, designer and licence',
  words: 'font inspector font preview font viewer ttf otf woff woff2 viewer specimen open font file typeface information glyphs licence',
  glyph: 'TTF', time: 'Instant', isNew: true, live: true,
  verified: 'Proven: the number readers and the bounds check behind every read. Tested: random and damaged font files never make the reader fail or read outside the file, and a font read back gives exactly the names and numbers written into it.',
  input: { type: 'files', kinds: ['font', 'unknown'], accept: '.ttf,.otf,.ttc,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,application/font-woff', label: 'Choose a font file', noun: 'font file' },
  options: [{ id: 'sample', label: 'Your words', type: 'text', default: 'The quick brown fox jumps over the lazy dog' }],
  fits: items => items.length === 1 && isFontItem(items[0]) ? 95 : 0,
  title: () => 'See what this font looks like',
  async run({ items, options: o }) {
    if (!items?.length) fail('Choose a font file first.');
    const it = items[0], { kind, info, family, loaded } = await readFontFile(it.file);
    const sample = esc(String(o.sample ?? '').trim() || 'The quick brown fox jumps over the lazy dog'), ff = `font-family:'${family}',serif`;
    const html = loaded ? `<div class="ui-paper"><div class="ui-stack">${[72, 48, 32, 24, 18, 14].map(s => `<div class="ui-stack ui-stack--tight"><span class="ui-label">${s} px</span><div style="${ff};font-size:${s}px">${sample}</div></div>`).join('')}<div class="ui-stack ui-stack--tight"><span class="ui-label">Letters, numbers and signs</span><div style="${ff};font-size:28px">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 .,;:!?&amp;@£€$%()</div></div></div></div>` : undefined;
    const w = Number(info.weight), inner = (kind === 4 ? INSIDE[info.kind] : kind === 5 || kind === 3 ? INSIDE[info.flavor] : '') || '';
    const rows = [['Font name', info.n16 || info.n1], ['Style', info.n17 || info.n2], ['Full name', info.n4], ['Version', info.n5], ['Designer', info.n9], ['Made by', info.n8],
      ['Licence', info.n13], ['Licence web page', info.n14], ['Copyright', info.n0], ['Letters and symbols in it', info.glyphs ? Number(info.glyphs).toLocaleString() : null],
      ['Weight', w ? `${w}${WEIGHT_NAME[w] ? ` (${WEIGHT_NAME[w]})` : ''}` : null], ['Kind of file', FONT_KIND[kind] + (inner ? `, ${inner}` : '')],
      ['Can be built into PDFs and documents', embedWords(info.embed)], ['File size', lib.size(it.size ?? it.file.size)]].filter(r => r[1] != null && r[1] !== '');
    return {
      headline: info.n4 || info.n1 || it.name, html, rows,
      sub: !loaded ? 'Your browser couldn’t draw this font, so only its details are shown.' : kind === 5 ? 'WOFF2 files are tightly packed, so only some details can be read. Type your own words above.' : 'Type your own words above to see them in this font.',
    };
  },
});

// ══ A website icon from a letter or an emoji ══
const ICON_FONT = { sans: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'ui-monospace, Menlo, Consolas, monospace' };
const graphemes = s => { try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment); } catch { return [...s]; } };
// The icon at `size` pixels, drawn at that size (so the small ones are sharp): the shape, then the letters as big as fit.
function letterIcon(text, size, { bg, fg, shape, font }) {
  const c = lib.canvas(size, size), g = c.getContext('2d');
  g.fillStyle = bg;
  g.beginPath();
  if (shape === 'circle') g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  else if (shape === 'rounded') g.roundRect(0, 0, size, size, size * 0.22);
  else g.rect(0, 0, size, size);
  g.fill();
  const fam = ICON_FONT[font] || ICON_FONT.sans, wBox = size * (shape === 'circle' ? 0.66 : 0.76), hBox = size * (shape === 'circle' ? 0.56 : 0.62);
  const setFont = px => { g.font = `700 ${px}px ${fam}`; return g.measureText(text); };
  const hOf = mm => (mm.actualBoundingBoxAscent + mm.actualBoundingBoxDescent) || size * 0.72;
  let m = setFont(size);
  m = setFont(Math.max(4, size * Math.min(wBox / Math.max(1, m.width), hBox / hOf(m))));
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText(text, size / 2, size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  return c;
}
register({
  id: 'design-letter-icon', cat: 'design', name: 'Make a website icon from a letter or emoji', help: 'Type a letter or two, pick the colours and shape',
  words: 'text favicon letter favicon emoji favicon initials icon generator monogram favicon generator ico website icon browser tab apple touch icon',
  glyph: 'FAV', time: 'Instant', isNew: true, live: true,
  verified: 'Tested: the icon file’s header always matches the pictures inside it, and each picture comes back out unchanged.',
  options: [{ id: 'text', label: 'Letters or emoji', type: 'text', default: 'G', placeholder: 'AB or 🌻', help: 'One or two letters, or one emoji' },
    { id: 'bg', label: 'Background colour', type: 'color', default: '#2f56a6' }, { id: 'fg', label: 'Letter colour', type: 'color', default: '#ffffff' },
    { id: 'shape', label: 'Shape', type: 'choice', default: 'rounded', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded square' }, { value: 'circle', label: 'Circle' }] },
    { id: 'font', label: 'Letters', type: 'select', default: 'sans', choices: [{ value: 'sans', label: 'Plain' }, { value: 'serif', label: 'Bookish (serif)' }, { value: 'mono', label: 'Typewriter' }] }],
  async run({ options: o }) {
    const g = graphemes(String(o.text ?? '').replace(/\s+/g, ''));
    if (!g.length) fail('Type a letter or two, or an emoji.');
    const text = g.slice(0, 2).join(''), opt = { bg: o.bg || '#2f56a6', fg: o.fg || '#ffffff', shape: o.shape || 'rounded', font: o.font || 'sans' };
    const small = [16, 32, 48], blobs = {};
    for (const s of [...small, 180, 192, 512]) blobs[s] = await lib.toBlob(letterIcon(text, s, opt), 'image/png');
    // favicon.ico: the 16, 32 and 48 pixel PNGs packed by the photo core (icoPack, checked by icoCheck)
    const pngs = await Promise.all(small.map(s => lib.bytes(blobs[s])));
    const table = new Uint8Array(6 * small.length), dv = new DataView(table.buffer);
    small.forEach((s, i) => { table[i * 6] = s; table[i * 6 + 1] = s; dv.setUint32(i * 6 + 2, pngs[i].length, true); });
    const joined = new Uint8Array(pngs.reduce((n, p) => n + p.length, 0)); let off = 0; for (const p of pngs) { joined.set(p, off); off += p.length; }
    const P = await lib.core('photo'), ico = P.icoPack(joined, table);
    if (!ico.length || !P.icoCheck(ico)) fail('We couldn’t make the icon. Try different letters.');
    const files = [{ blob: new Blob([ico], { type: 'image/x-icon' }), name: 'favicon.ico' }, { blob: blobs[180], name: 'apple-touch-icon.png' },
      { blob: blobs[192], name: 'icon-192.png' }, { blob: blobs[512], name: 'icon-512.png' }];
    const zip = await lib.zip(files, 'website-icon.zip');
    const shown = [[512, 160], [48, 48], [32, 32], [16, 16]].map(([s, at]) => `<div class="ui-stack ui-stack--tight ui-stack--center"><img src="${keepUrl('letter-icon-' + s, blobs[s])}" width="${at}" height="${at}" alt="Icon, ${s} pixels"><span class="ui-label">${s} px</span></div>`).join('');
    return {
      headline: 'Your website icon is ready', sub: 'One ZIP: favicon.ico (16, 32 and 48 pixels), plus 180, 192 and 512 pixel pictures for phones.',
      html: `<div class="ui-row">${shown}</div>`, files: [zip], label: { save: 'Save the icons (ZIP)' },
      text: '<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">',
    };
  },
});

// ══ 23. Spacing ═══════════════════════════════════════════════════
register({
  id: 'design-spacing', cat: 'design', name: 'Work out spacing sizes', help: 'A set of gaps and margins that fit together', glyph: '↔',
  words: 'spacing scale calculator design tokens margin padding gap 4px 8px t-shirt sizes',
  live: true,
  verified: 'Proven: each step is always bigger than the one before. Worked out for every base up to 500 px: your smallest step is always in the set, and the rem sizes are exact, with no rounding.',
  options: [{ id: 'base', label: 'Smallest step', type: 'select', default: '8', choices: [{ value: '4', label: '4 px' }, { value: '8', label: '8 px' }, { value: '6', label: '6 px' }, { value: '10', label: '10 px' }] },
    { id: 'how', label: 'How the sizes grow', type: 'select', default: 'tshirt', choices: [{ value: 'linear', label: 'Evenly (1×, 2×, 3×, 4×…)' }, { value: 'tshirt', label: 'Common steps (½, 1, 1½, 2, 3, 4, 6, 8…)' }, { value: 'double', label: 'Doubling (1, 2, 4, 8…)' }, { value: 'fib', label: 'Natural (1, 2, 3, 5, 8, 13…)' }] }],
  async run({ options: o }) {
    const C = await api(), base = BigInt(Math.max(0, Math.round(num(o.base, 8) * 1000))), how = { linear: 0, tshirt: 1, double: 2, fib: 3 }[o.how] ?? 4;
    const names = ['3xs', '2xs', 'xs', 's', 'm', 'l', 'xl', '2xl', '3xl', '4xl'];
    const steps = Array.from({ length: C.spacingCount(how) }, (_, i) => {
      const m = C.spacingPx(base, how, i);
      return { n: names[i], px: dec(C.cssNumText(BigInt(m), 3)), w: Number(m) / 1000, rem: dec(C.cssNumText(BigInt(C.spacingRem(base, how, i)), 4)) };
    });
    return {
      html: `<div class="ui-pairs ui-pairs--center">${steps.map(s => `<span class="ui-mono">${s.n} · ${s.px}px</span><span class="ui-bar" style="width:${Math.min(s.w * 2, 480)}px"></span>`).join('')}</div>`,
      table: { head: ['Name', 'px', 'rem'], rows: steps.map(s => [s.n, s.px, s.rem]) },
      text: dec(C.spacingCss(base, how)),
    };
  },
});

// ══ 24. Responsive font size: clamp() ═════════════════════════════
register({
  id: 'design-clamp', cat: 'design', name: 'Make text grow with the screen', help: 'A CSS clamp() font size for phones up to big screens', glyph: '⟷',
  words: 'clamp calculator responsive font size fluid typography css vw rem',
  verified: 'Tested: at the smallest screen the text is exactly your smallest size, and at the largest screen your largest size (to within 1/100 of a pixel).',
  live: true,
  options: [{ id: 'min', label: 'Smallest text size', type: 'number', default: 16, min: 1, max: 400, unit: 'px' }, { id: 'max', label: 'Largest text size', type: 'number', default: 24, min: 1, max: 400, unit: 'px' },
    { id: 'minW', label: 'On screens this narrow', type: 'number', default: 360, min: 1, max: 10000, unit: 'px' }, { id: 'maxW', label: 'Up to screens this wide', type: 'number', default: 1280, min: 2, max: 10000, unit: 'px' },
    { id: 'root', label: 'Root font size', type: 'number', default: 16, min: 1, max: 100, unit: 'px', help: 'Almost always 16' }],
  async run({ options: o }) {
    const A = await api(), mn = num(o.min, 16), mx = num(o.max, 24), w1 = Math.round(num(o.minW, 360)), w2 = Math.round(num(o.maxW, 1280)), root = num(o.root, 16) || 16;
    if (!(mn > 0 && mx > 0 && mn <= 400 && mx <= 400)) fail('Type text sizes between 1 and 400 px.');
    if (!(w1 >= 1 && w2 > w1 && w2 <= 10000)) fail('The wide screen must be wider than the narrow one. Try 360 and 1280.');
    const p1 = Math.round(mn * 100), p2 = Math.round(mx * 100);
    const vw = Number(A.clampVw(p1, p2, w1, w2)) / 10000, basePx = Number(A.clampBase(p1, p2, w1, w2)) / 10000;
    const rem = x => `${r2(x / root, 4)}rem`, lo = Math.min(mn, mx), hi = Math.max(mn, mx);
    const mid = `${rem(basePx)} ${vw < 0 ? '-' : '+'} ${r2(Math.abs(vw), 4)}vw`;
    const v = `font-size: clamp(${rem(lo)}, ${mid}, ${rem(hi)});`;
    const at = w => Math.min(hi, Math.max(lo, basePx + vw * w / 100));
    return {
      value: v,
      table: { head: ['Screen width', 'Text size'], rows: [320, 375, 768, 1024, 1280, 1440, 1920].map(w => [`${w}px`, `${fmt(at(w), 2)}px`]) },
      html: `<div class="ui-pairs">${[w1, Math.round((w1 + w2) / 2), w2].map(w => `<span class="ui-mono">${w}px wide</span><span style="font-size:${at(w).toFixed(2)}px">Your text</span>`).join('')}</div>`,
    };
  },
});

// ══ 25–28. SVG tools ══════════════════════════════════════════════
async function svgDoc(file) {
  const text = await file.text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.nodeName.toLowerCase() !== 'svg') fail('This SVG file is damaged or isn’t really an SVG drawing. Try opening it in another program and saving it again.');
  return { text, doc, root };
}
function svgSize(root) {
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const len = a => { const v = root.getAttribute(a); return v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : null; };
  let w = len('width'), h = len('height');
  if (vb.length === 4 && vb.every(Number.isFinite)) { if (!w && !h) { w = vb[2]; h = vb[3]; } else if (!w) w = h * vb[2] / vb[3]; else if (!h) h = w * vb[3] / vb[2]; }
  return { w: w || 300, h: h || 150, vb: vb.length === 4 ? vb.join(' ') : null };
}
const SHAPES = 'path rect circle ellipse line polyline polygon text image use g';
register({
  id: 'design-svg-view', cat: 'design', name: 'Look at an SVG drawing', help: 'See it, and how big it is', glyph: 'SVG',
  words: 'svg viewer preview open view vector drawing',
  input: SVG_INPUT, live: true,
  options: [{ id: 'bg', label: 'Show it on', type: 'select', default: 'checker', choices: [{ value: 'checker', label: 'Squares (shows see-through parts)' }, { value: '#ffffff', label: 'White' }, { value: '#1d1d1d', label: 'Dark' }] }],
  fits: items => isSvg(items) && items.length === 1 ? 60 : 0,
  async run({ items, options: o }) {
    const it = items[0], { root } = await svgDoc(it.file), s = svgSize(root), u = keepUrl('svg-view', it.file);
    const count = SHAPES.split(' ').map(t => [t, root.getElementsByTagName(t).length]).filter(x => x[1]);
    return {
      headline: it.name,
      html: `<div class="ui-sample ui-sample--center" style="--bg-sample:${o.bg === 'checker' ? CHECKER : o.bg}"><img class="ui-figure ui-figure--fit" src="${u}" alt="The SVG drawing"></div>`,
      rows: [['File size', lib.size(it.size)], ['Size', `${r2(s.w, 1)} × ${r2(s.h, 1)}`], ['viewBox', s.vb || 'none (it may not scale well)'], ['Parts', count.map(([t, n]) => `${n} ${t}`).join(', ') || 'none']],
    };
  },
});
register({
  id: 'design-svg-inspect', cat: 'design', name: 'See what is inside an SVG', help: 'Colours, fonts, parts and possible problems', glyph: '</>',
  words: 'svg inspector analyse colours fonts elements ids scripts embedded images viewbox',
  input: SVG_INPUT,
  fits: items => isSvg(items) && items.length === 1 ? 40 : 0,
  async run({ items }) {
    const it = items[0], { text, root } = await svgDoc(it.file), s = svgSize(root);
    const all = [...root.querySelectorAll('*')], tags = {};
    for (const e of all) tags[e.localName] = (tags[e.localName] || 0) + 1;
    const colours = new Map(), fonts = new Set();
    const note = v => { v = (v || '').trim(); if (!v || v === 'none' || v.startsWith('url(') || v === 'currentColor' || v === 'inherit') return; if (CSS.supports('color', v)) { const c = paint(v); colours.set(hex(c), (colours.get(hex(c)) || 0) + 1); } };
    for (const e of [root, ...all]) {
      note(e.getAttribute('fill')); note(e.getAttribute('stroke')); note(e.getAttribute('stop-color'));
      const st = e.getAttribute('style') || ''; for (const m of st.matchAll(/(?:fill|stroke|stop-color|color)\s*:\s*([^;]+)/g)) note(m[1]);
      const ff = e.getAttribute('font-family') || (st.match(/font-family\s*:\s*([^;]+)/) || [])[1]; if (ff) fonts.add(ff.trim());
    }
    const sheet = [...root.getElementsByTagName('style')].map(e => e.textContent).join('\n');
    for (const m of sheet.matchAll(/(?:fill|stroke|stop-color)\s*:\s*([^;}]+)/g)) note(m[1]);
    for (const m of sheet.matchAll(/font-family\s*:\s*([^;}]+)/g)) fonts.add(m[1].trim());
    const problems = [];
    if (tags.script || /\son[a-z]+\s*=/i.test(text)) problems.push('It contains scripts (code). Many websites will refuse it.');
    if (tags.image) problems.push(`It contains ${tags.image} embedded picture${tags.image > 1 ? 's' : ''}, so it is not purely a drawing.`);
    if (/(?:href|src)\s*=\s*["']https?:/i.test(text)) problems.push('It links to things on the internet, which may not load.');
    if (!s.vb) problems.push('It has no viewBox, so it may not resize well.');
    if (tags.text && fonts.size) problems.push('It uses fonts. They only look right if the viewer has them installed.');
    const cols = [...colours.entries()].sort((a, b) => b[1] - a[1]);
    return {
      headline: `${all.length.toLocaleString()} parts, ${cols.length} colour${cols.length === 1 ? '' : 's'}`,
      sub: problems.length ? problems.join(' ') : 'Nothing worrying found.',
      html: cols.length ? await swatches(cols.slice(0, 24).map(([h]) => fromHex(h))) : '',
      rows: [['File size', lib.size(it.size)], ['Size', `${r2(s.w, 1)} × ${r2(s.h, 1)}`], ['viewBox', s.vb || 'none'], ['Fonts', [...fonts].join(', ') || 'none'],
        ['IDs', String(root.querySelectorAll('[id]').length)], ['Colours', cols.map(([h, n]) => `${h} (${n}×)`).join(', ') || 'none']],
      table: { head: ['Part', 'How many'], rows: Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([t, n]) => [t, String(n)]) },
    };
  },
});
register({
  id: 'design-svg-optimize', cat: 'design', name: 'Make an SVG file smaller', help: 'Removes clutter without changing the drawing', glyph: 'SVG', draw: 't-shrink',
  words: 'svg optimizer optimise minify compress svgo clean',
  about: 'This uses SVGO, the standard SVG optimiser, loaded once from jsDelivr. Your file is not sent anywhere.',
  input: { ...SVG_INPUT, multiple: true },
  fits: items => isSvg(items) ? 70 : 0, title: items => items.length > 1 ? 'Make these SVG files smaller' : 'Make this SVG file smaller',
  async run({ items, progress }) {
    const { optimize } = await lib.esm('https://cdn.jsdelivr.net/npm/svgo@3.3.2/dist/svgo.browser.js');
    const files = []; let before = 0, after = 0;
    for (const [i, it] of items.entries()) {
      progress(i / items.length, `Tidying ${it.name}…`);
      const text = await it.file.text();
      let out;
      try { out = optimize(text, { multipass: true, plugins: [{ name: 'preset-default', params: { overrides: { removeViewBox: false } } }] }).data; }
      catch { fail(`We couldn’t read ${it.name}. It may be damaged or not really an SVG drawing.`); }
      if (out.length >= text.length) out = text;
      before += it.size; after += new Blob([out]).size;
      files.push({ blob: svgBlob(out), name: `${lib.baseName(it.file)}-small.svg` });
    }
    const p = lib.pct(before, after);
    return { headline: p > 0 ? `${p}% smaller` : 'It was already tidy', compare: { before, after }, preview: keepUrl('svgo', files[0].blob), files, sub: 'The drawing looks the same. Only hidden clutter was removed.' };
  },
});
register({
  id: 'design-svg-png', cat: 'design', name: 'Turn an SVG into a PNG picture', help: 'At any size, sharp and clear', glyph: 'PNG',
  words: 'svg to png convert export rasterize render resolution transparent',
  input: SVG_INPUT, live: true,
  options: [{ id: 'width', label: 'Width', type: 'number', default: 1024, min: 16, max: 8192, unit: 'px', help: 'The height follows the shape of the drawing' },
    { id: 'bg', label: 'Background', type: 'select', default: 'clear', choices: [{ value: 'clear', label: 'See-through' }, { value: '#ffffff', label: 'White' }, { value: '#000000', label: 'Black' }] }],
  fits: items => isSvg(items) && items.length === 1 ? 75 : 0,
  async run({ items, options: o }) {
    const it = items[0], { doc, root } = await svgDoc(it.file), s = svgSize(root);
    const W = Math.round(Math.max(16, Math.min(8192, num(o.width, 1024)))), H = Math.max(1, Math.round(W * s.h / s.w));
    if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${s.w} ${s.h}`);
    root.setAttribute('width', W); root.setAttribute('height', H);
    let c;
    try { c = await svgToCanvas(new XMLSerializer().serializeToString(doc), W, H, o.bg === 'clear' ? null : o.bg); }
    catch { fail('Your browser couldn’t draw this SVG. It may use features browsers don’t support, or link to outside files.'); }
    const b = await png(c);
    return { headline: `${W} × ${H} px`, sub: lib.size(b.size), preview: keepUrl('svg-png', b), files: [{ blob: b, name: `${lib.baseName(it.file)}-${W}.png` }], label: { save: 'Save the PNG' } };
  },
});

// ══ 29. Colour-blindness simulator ════════════════════════════════
const CB = [[1, 'No red cones (protanopia)', 'About 1 in 100 men'], [2, 'No green cones (deuteranopia)', 'The most common, about 1 in 100 men'], [3, 'No blue cones (tritanopia)', 'Rare'], [4, 'No colour at all (achromatopsia)', 'Very rare']];
const PIX = new WeakMap();
async function pixelsOf(it, maxEdge) {
  const key = it.file, hit = PIX.get(key);
  if (hit && hit.max === maxEdge) return hit;
  const c = lib.draw(await lib.decode(it), { maxEdge });
  const v = { c, max: maxEdge, data: c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height) };
  PIX.set(key, v); return v;
}
register({
  id: 'design-colourblind', cat: 'design', name: 'See a picture as colour-blind people do', help: 'Check a chart, map or design works for everyone', glyph: '◑',
  words: 'colour blindness simulator color blind protanopia deuteranopia tritanopia achromatopsia daltonism accessibility',
  verified: 'Tested: see-through parts are never changed, and with no colour vision every pixel comes out grey.',
  input: IMG_INPUT, live: true,
  options: [{ id: 'mode', label: 'Show', type: 'select', default: 'all', choices: [{ value: 'all', label: 'All four, side by side' }, ...CB.map(([v, l]) => ({ value: String(v), label: l }))] }],
  fits: items => isImg(items) ? 25 : 0,
  async run({ items, options: o, progress }) {
    const A = await api(), all = o.mode === 'all', { c, data } = await pixelsOf(items[0], all ? 900 : 2000);
    const sim = mode => { const out = A.simulate(new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.length), mode); const k = lib.canvas(c.width, c.height); k.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.buffer), c.width, c.height), 0, 0); return k; };
    let out;
    if (all) {
      const pad = 16, lab = 44, W = c.width, H = c.height;
      out = lib.canvas(W * 2 + pad * 3, (H + lab) * 2 + pad * 3);
      const g = out.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
      g.font = `700 ${Math.max(16, Math.round(W / 30))}px system-ui, sans-serif`; g.fillStyle = '#111'; g.textBaseline = 'middle';
      CB.forEach(([m, name], i) => { progress?.(i / 4); const x = pad + (i % 2) * (W + pad), y = pad + Math.floor(i / 2) * (H + lab + pad); g.fillText(name, x, y + lab / 2); g.drawImage(sim(m), x, y + lab); });
    } else out = sim(+o.mode);
    const b = await png(out), name = all ? 'colour-blind-views' : `colour-blind-${['', 'protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'][+o.mode]}`;
    const info = CB.find(x => String(x[0]) === o.mode);
    return { html: `<img class="ui-pic" src="${keepUrl('cb', b)}" alt="Your picture as seen with colour blindness">`, sub: all ? 'How your picture looks with each kind of colour blindness.' : `${info[1]}. ${info[2]}.`, files: [{ blob: b, name: `${lib.baseName(items[0].file)}-${name}.png` }], label: { save: 'Save this picture' } };
  },
});

// ══ 30. Pick a colour from a photo ════════════════════════════════
const PICK = { file: null, x: 0.5, y: 0.5, hex: null }, PICK_URL = new WeakMap();
const rerun = el => el.closest('form')?.dispatchEvent(new Event('change'));
document.addEventListener('click', async e => {
  const img = e.target.closest('[data-dz-pick] img');
  if (img) { const r = img.getBoundingClientRect(); PICK.x = (e.clientX - r.left) / r.width; PICK.y = (e.clientY - r.top) / r.height; PICK.hex = null; return rerun(img); }
  const sw = e.target.closest('[data-dz-colour]');
  if (sw) { PICK.hex = sw.dataset.dzColour; return rerun(sw); }
  const ed = e.target.closest('[data-dz-eyedrop]');
  if (ed && window.EyeDropper) { try { const r = await new window.EyeDropper().open(); PICK.hex = r.sRGBHex; rerun(ed); } catch { /* cancelled */ } }
});
function mainColours(data, k = 6) { // small k-means on a sample of pixels
  const px = [], step = Math.max(1, Math.floor(data.data.length / 4 / 4000));
  for (let i = 0; i < data.data.length; i += 4 * step) if (data.data[i + 3] > 128) px.push([data.data[i], data.data[i + 1], data.data[i + 2]]);
  if (!px.length) return [];
  let cen = Array.from({ length: k }, (_, i) => px[Math.floor((i + 0.5) / k * px.length)].slice());
  let size = [];
  for (let it = 0; it < 8; it++) {
    const sum = cen.map(() => [0, 0, 0, 0]);
    for (const p of px) { let bi = 0, bd = Infinity; cen.forEach((c, j) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (d < bd) { bd = d; bi = j; } }); const s = sum[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
    cen = sum.map((s, j) => s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cen[j]); size = sum.map(s => s[3]);
  }
  const seen = new Set();
  return cen.map((c, j) => ({ c: { r: clampB(c[0]), g: clampB(c[1]), b: clampB(c[2]), a: 1 }, n: size[j] })).sort((a, b) => b.n - a.n).filter(x => x.n && !seen.has(hex(x.c)) && seen.add(hex(x.c))).map(x => x.c);
}
register({
  id: 'design-eyedropper', cat: 'design', name: 'Pick a colour from a photo', help: 'Tap anywhere on the picture to get its colour code', glyph: '⊙', isNew: true,
  words: 'eyedropper colour picker from image photo pixel color code extract palette dominant colours',
  input: IMG_INPUT, live: true,
  fits: items => isImg(items) ? 35 : 0,
  async run({ items }) {
    const it = items[0], { c, data } = await pixelsOf(it, 1200);
    if (PICK.file !== it.file) Object.assign(PICK, { file: it.file, x: 0.5, y: 0.5, hex: null });
    let col;
    if (PICK.hex) col = fromHex(PICK.hex);
    else { // average a 3×3 spot so one stray pixel doesn't decide
      const cx = Math.min(c.width - 1, Math.max(0, Math.floor(PICK.x * c.width))), cy = Math.min(c.height - 1, Math.max(0, Math.floor(PICK.y * c.height)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= c.width || y >= c.height) continue; const i = (y * c.width + x) * 4; r += data.data[i]; g += data.data[i + 1]; b += data.data[i + 2]; n++; }
      col = { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n), a: 1 };
    }
    let u = PICK_URL.get(it.file);
    if (!u) { u = URL.createObjectURL(await png(c)); PICK_URL.set(it.file, u); }
    const [h, s, l] = await hsl(col), n = nearestName(col), main = mainColours(data);
    const dot = PICK.hex ? '' : `<span class="ui-pick__dot" style="--x:${(PICK.x * 100).toFixed(2)}%;--y:${(PICK.y * 100).toFixed(2)}%"></span>`;
    const btn = hx => `<button type="button" class="ui-swatch" data-dz-colour="${hx}" title="${hx}" aria-label="Use ${hx}" style="--swatch:${hx}"></button>`;
    return {
      value: hex(col).toUpperCase(),
      html: `<div class="ui-pick" data-dz-pick><img src="${u}" alt="Your picture. Tap to pick a colour.">${dot}</div>
        <div class="ui-row"><span class="ui-swatch ui-swatch--lg" style="--swatch:${hex(col)}"></span><p><strong>${esc(n.word)}</strong><br><span class="ui-label">Tap the picture to pick another spot</span></p>
        ${window.EyeDropper ? '<button type="button" class="btn btn--secondary btn--sm press" data-dz-eyedrop>Pick from anywhere on the screen</button>' : ''}</div>
        ${main.length ? `<div class="ui-stack ui-stack--tight ui-stack--center"><span class="ui-label">Main colours in this picture</span><div class="ui-row">${main.map(m => btn(hex(m))).join('')}</div></div>` : ''}`,
      rows: [['HEX', hex(col).toUpperCase()], ['RGB', rgbStr(col)], ['HSL', `hsl(${fmt(h, 1)} ${fmt(s, 1)}% ${fmt(l, 1)}%)`], ['Nearest name', `${n.word} (${n.css})`], ...(main.length ? [['Main colours', main.map(hex).join(', ')]] : [])],
    };
  },
});

// ══ 31–36. Calculators ════════════════════════════════════════════
register({
  id: 'design-px-rem', cat: 'design', name: 'Convert px to rem', help: 'And rem, em and pt back to pixels', glyph: 'rem',
  words: 'px to rem converter rem to px em pt points pixels css units root font size',
  live: true,
  verified: 'Checked on thousands of random examples: the pixels, rem and points always describe the same size (1pt is 4/3 px, 1rem is the root size), and pixels to rem or points and back gives the same size, to the last decimal shown.',
  options: [{ id: 'v', label: 'Size', type: 'text', default: '24px', placeholder: '24px, 1.5rem or 12pt', help: 'Type a number with px, rem, em or pt' }, { id: 'root', label: 'Root font size', type: 'number', default: 16, min: 1, max: 100, unit: 'px' }],
  async run({ options: o }) {
    const C = await api(), root = num(o.root, 16) > 0 ? Math.min(1000, Math.max(0.001, +num(o.root, 16).toFixed(3))) : 16, rootM = BigInt(Math.round(root * 1000));
    const out = dec(C.pxRem(enc(String(o.v ?? '')), rootM));
    if (!out) fail('Type a size like 24px, 1.5rem or 12pt.');
    if (out === 'too big') fail('That size is too big. Use a number up to a million.');
    const [u, px, rem, pt, pct] = out.split('\n');
    return {
      value: u === 'px' ? `${rem}rem` : `${px}px`,
      rows: [['Pixels', `${px}px`], ['rem', `${rem}rem`], ['em (inside a ' + root + 'px parent)', `${rem}em`], ['Points (print)', `${pt}pt`], ['Percent of root', `${pct}%`]],
      table: { head: ['px', 'rem'], rows: [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map(p => [`${p}px`, `${dec(C.remText(BigInt(p * 1000), rootM))}rem`]) },
    };
  },
});
register({
  id: 'design-viewport', cat: 'design', name: 'Convert screen units (vw, vh)', help: 'How many pixels is 50vw on a phone?', glyph: 'vw',
  words: 'viewport units converter vw vh vmin vmax px calculator dvh',
  live: true,
  verified: 'Checked on thousands of random examples: every answer is the nearest to the exact size (1vw is 1% of the screen width, 1vh 1% of its height), turning a size into pixels and back gives the same size, and vmin is never more than vw or vh.',
  options: [{ id: 'n', label: 'Amount', type: 'number', default: 50 }, { id: 'u', label: 'Unit', type: 'select', default: 'vw', choices: ['vw', 'vh', 'vmin', 'vmax', 'px'].map(v => ({ value: v, label: v })) },
    { id: 'w', label: 'Screen width', type: 'number', default: 1440, min: 1, unit: 'px' }, { id: 'h', label: 'Screen height', type: 'number', default: 900, min: 1, unit: 'px' }],
  async run({ options: o }) {
    const C = await api(), n = num(o.n, 50), nM = micro(o.n, 50), U = ['vw', 'vh', 'vmin', 'vmax', 'px'], from = Math.max(0, U.indexOf(o.u));
    const side = (v, d) => Math.min(100000, Math.max(1, Math.round(num(v, d))));
    const w = side(o.w, 1440), h = side(o.h, 900);
    const conv = (to, W, H, d) => dec(C.vpConvert(nM, from, to, W, H, d));
    if (!conv(4, w, h, 2)) fail('That amount is too big. Use a number up to 100,000.');
    return {
      value: from === 4 ? `${conv(0, w, h, 3)}vw` : `${conv(4, w, h, 2)}px`,
      rows: [['Pixels', `${conv(4, w, h, 2)}px`], ...U.slice(0, 4).map((u, i) => [u, `${conv(i, w, h, 3)}${u}`])],
      table: { head: ['Screen', 'Size', `${n}${U[from]} is`], rows: [['iPhone', 390, 844], ['Android phone', 412, 915], ['iPad', 820, 1180], ['Laptop', 1440, 900], ['Desktop', 1920, 1080]].map(([nm, W, H]) => [nm, `${W} × ${H}`, `${conv(4, W, H, 1)}px`]) },
    };
  },
});
register({
  id: 'design-grid', cat: 'design', name: 'Fit sizes to an 8px grid', help: 'Snap sizes and work out column widths', glyph: '#8',
  words: '8px grid 4px grid snap baseline layout columns gutter calculator',
  live: true,
  verified: 'Proven for every size up to 4 million px: the grid lines below and above are on the grid and one step apart. Checked on thousands of random pages: the columns and gaps add up to exactly the page width, and the suggested page width really puts every column on the grid.',
  options: [{ id: 'v', label: 'Size to snap', type: 'number', default: 45, unit: 'px' }, { id: 'g', label: 'Grid', type: 'select', default: '8', choices: [{ value: '8', label: '8 px' }, { value: '4', label: '4 px' }] },
    { id: 'width', label: 'Page width', type: 'number', default: 1200, unit: 'px' }, { id: 'cols', label: 'Columns', type: 'number', default: 12, min: 1, max: 48 }, { id: 'gap', label: 'Gap between columns', type: 'number', default: 24, unit: 'px' }],
  async run({ options: o }) {
    const C = await api(), g = num(o.g, 8) === 4 ? 4 : 8, vM = milli(o.v, 45);
    const snap = which => dec(C.cssNumText(C.gridSnap(vM, g, which), 3));
    const W = centi(o.width, 1200), n = Math.min(1000, Math.max(1, Math.round(num(o.cols, 12)))), gap = centi(o.gap, 24);
    const cols = Array.from({ length: n }, (_, i) => C.gridCol(W, n, gap, i));
    if (cols.every(c => c <= 0n)) fail('The gaps take up the whole page. Use fewer columns or smaller gaps.');
    const px = c => `${dec(C.cssNumText(c, 2))}px`;
    const near = snap(2), lo = snap(0), hi = snap(1);
    return {
      value: `${near}px`, sub: C.gridSnap(vM, g, 2) === vM ? `${near}px is already on the ${g}px grid.` : `Nearest on the grid: ${lo}px below or ${hi}px above.`,
      rows: [['Column width', px(C.gridSpan(W, n, gap, 1))],
        ['Column width on the grid', C.gridOnGrid(W, n, gap, g) ? 'Yes' : `No. Try a page width of ${C.gridSuggest(W, n, gap, g)}px`]],
      table: { head: ['Columns spanned', 'Width'], rows: [1, 2, 3, 4, 6, 8, 12].filter(k => k <= n).map(k => [String(k), px(C.gridSpan(W, n, gap, k))]) },
      html: `<div class="ui-cols" style="grid-template-columns:repeat(${n},1fr);gap:${Math.min(12, fromCenti(gap) / 2)}px">${'<span></span>'.repeat(Math.min(n, 48))}</div>`,
    };
  },
});
const PHI = (1 + Math.sqrt(5)) / 2;
register({
  id: 'design-golden', cat: 'design', name: 'Use the golden ratio', help: 'Pleasing proportions for sizes and layouts', glyph: 'φ',
  words: 'golden ratio calculator phi 1.618 proportion divine layout',
  live: true,
  options: [{ id: 'n', label: 'Your size', type: 'number', default: 960 }],
  async run({ options: o }) {
    const n = num(o.n, 960), a = n / PHI, b = n - a;
    return {
      value: fmt(n * PHI, 2), sub: `${fmt(n, 2)} × 1.618 = ${fmt(n * PHI, 2)}`,
      rows: [['Bigger (× 1.618)', fmt(n * PHI, 2)], ['Smaller (÷ 1.618)', fmt(a, 2)], ['Split in two', `${fmt(a, 2)} + ${fmt(b, 2)}`], ['Golden rectangle', `${fmt(n, 2)} × ${fmt(a, 2)}`]],
      html: `<svg viewBox="0 0 ${PHI * 100} 100" class="ui-figure" role="img" aria-label="A golden rectangle split into a square and a smaller golden rectangle"><rect width="100" height="100" fill="#8A4B12" opacity=".8"/><rect x="100" width="${PHI * 100 - 100}" height="100" fill="#8A4B12" opacity=".35"/><rect x="100" width="${PHI * 100 - 100}" height="${PHI * 100 - 100}" fill="#8A4B12" opacity=".55"/></svg>`,
    };
  },
});
const gcd = (a, b) => b ? gcd(b, a % b) : a;
const COMMON = [[1, 1], [4, 3], [3, 2], [16, 10], [16, 9], [21, 9], [9, 16], [4, 5], [2, 3], [3, 4], [5, 4], [1.91, 1]];
register({
  id: 'design-aspect', cat: 'design', name: 'Work out an aspect ratio', help: 'What height for a new width, keeping the shape', glyph: '16:9',
  words: 'aspect ratio calculator resize width height 16:9 4:3 proportion',
  live: true,
  options: [{ id: 'w', label: 'Width', type: 'number', default: 1920, min: 1 }, { id: 'h', label: 'Height', type: 'number', default: 1080, min: 1 }, { id: 'nw', label: 'New width', type: 'number', default: 1280, min: 1, help: 'We work out the height that keeps the same shape' }],
  async run({ options: o }) {
    const w = num(o.w, 1920), h = num(o.h, 1080), nw = num(o.nw, 1280);
    if (!(w > 0 && h > 0)) fail('Type a width and a height above 0.');
    const W = Math.round(w * 1000), H = Math.round(h * 1000), g = gcd(W, H), rw = W / g, rh = H / g;
    const near = COMMON.reduce((b, c) => Math.abs(c[0] / c[1] - w / h) < Math.abs(b[0] / b[1] - w / h) ? c : b);
    const label = rw <= 50 && rh <= 50 ? `${rw}:${rh}` : `${near[0]}:${near[1]} (nearly)`;
    const nh = nw * h / w;
    return {
      headline: label, value: `${Math.round(nh)}`, sub: `At ${fmt(nw, 2)} wide, the height is ${fmt(nh, 2)} (rounded: ${Math.round(nh)}).`,
      rows: [['Ratio', label], ['As a number', fmt(w / h, 4)], ['CSS', `aspect-ratio: ${rw <= 50 ? `${rw} / ${rh}` : `${fmt(w / h, 4)}`};`], ['New size', `${fmt(nw, 2)} × ${fmt(nh, 2)}`]],
      html: `<div class="ui-demo ui-demo--fill" style="aspect-ratio:${w}/${h}"></div>`,
    };
  },
});
register({
  id: 'design-dpi', cat: 'design', name: 'Work out the print size of a picture', help: 'How big it prints, and how many pixels you need', glyph: 'DPI',
  words: 'dpi ppi print size calculator resolution pixels inches cm photo print poster',
  live: true,
  verified: 'Proven for every picture up to 65,535 pixels a side: a print is called sharp enough exactly when your picture has at least the pixels the table says it needs, and a bigger picture is never called soft where a smaller one is sharp. Checked on random sizes: the pixels needed are the fewest that are enough.',
  options: [{ id: 'w', label: 'Picture width', type: 'number', default: 4032, min: 1, unit: 'px' }, { id: 'h', label: 'Picture height', type: 'number', default: 3024, min: 1, unit: 'px' },
    { id: 'dpi', label: 'Print quality', type: 'select', default: '300', choices: [{ value: '300', label: 'Photo quality (300 dpi)' }, { value: '200', label: 'Good (200 dpi)' }, { value: '150', label: 'Posters seen from afar (150 dpi)' }, { value: '72', label: 'Screen (72 dpi)' }] }],
  async run({ options: o }) {
    const C = await api(), whole = (v, def) => BigInt(Math.min(1e9, Math.max(0, Math.round(num(v, def)))));
    const w = whole(o.w, 4032), h = whole(o.h, 3024), d = Math.min(100000, Math.max(1, Math.round(num(o.dpi, 300))));
    const t = (x, k) => dec(C.cssNumText(x, k));
    const cm = (px, dpi) => t(C.dpiCm(px, dpi), 1), inch = px => t(C.dpiInches(px, d), 2);
    // paper sizes in 1/100 inch
    const paper = [['6 × 4 in photo', 600n, 400n], ['7 × 5 in photo', 700n, 500n], ['A4', 1169n, 827n], ['A3', 1654n, 1169n], ['A2 poster', 2339n, 1654n]];
    return {
      headline: `${cm(w, d)} × ${cm(h, d)} cm`, value: `${cm(w, d)} × ${cm(h, d)} cm`, sub: `${inch(w)} × ${inch(h)} inches at ${d} dpi`,
      table: { head: ['Print', 'Pixels needed at ' + d + ' dpi', 'Your picture'], rows: paper.map(([nm, a, b]) => [nm, `${C.dpiNeed(a, d)} × ${C.dpiNeed(b, d)}`, C.dpiFits(w, h, a, b, d) ? 'Sharp enough' : 'Will look soft']) },
      rows: [['Megapixels', t(C.megapixels(w, h), 1)], ['Biggest sharp print (300 dpi)', `${cm(w, 300)} × ${cm(h, 300)} cm`]],
    };
  },
});
