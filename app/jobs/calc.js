// Numbers, dates & health: everyday calculators, converters, clocks, random pickers and simple sounds.
// Exact calendar maths, Roman numerals, numbers in words, fractions, primes and GCD run in the
// CleverLang core (cores/calc.clvr → app/cores/calc.mjs), with proven and tested laws.
// Money and business tools live in jobs/money.js (same category, another owner).
import { register } from '../registry.js';
import { lazy, randomInt } from '../lib.js';

const core = () => lazy('core:calc', () => import('../lib.js').then(l => l.core('calc')));
const dec = b => new TextDecoder().decode(b);
const enc = s => new TextEncoder().encode(s);
const tool = d => register({ cat: 'calc', live: true, input: { type: 'none' }, ...d });

// ── Numbers in plain words ──────────────────────────────────
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
function fmt(x, dp = 4) {
  if (typeof x === 'bigint') return x.toLocaleString('en-GB');
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'not a number' : x > 0 ? 'too big to show' : 'too small to show';
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e15 || a < 1e-6)) {
    const [m, e] = x.toExponential(Math.min(dp + 2, 8)).split('e');
    return `${String(Number(m))} × 10${String(Number(e)).split('').map(c => SUP[c]).join('')}`;
  }
  const d = a === 0 ? 0 : a >= 1000 ? Math.min(dp, 2) : a >= 1 ? dp : Math.min(10, Math.max(dp, 3 - Math.floor(Math.log10(a))));
  return x.toLocaleString('en-GB', { maximumFractionDigits: d });
}
const money = (x, cur = '£') => `${x < 0 ? '−' : ''}${cur}${Math.abs(x).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, one, many = one + 's') => `${fmt(n, 2)} ${n === 1 ? one : many}`;
const list = parts => parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
function num(v, what) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) throw new Error(`Type a number for ${what}.`);
  return Number(v);
}
const pos = (v, what) => { const n = num(v, what); if (n <= 0) throw new Error(`${what[0].toUpperCase() + what.slice(1)} must be more than 0.`); return n; };
// A typed list of numbers ("12, 15, 9", "£1,234.50; 7", one per line…). The core splits it and makes each number
// plain (pkg calc-numlist); JS only turns each plain number into a JS number.
async function numbers(text) {
  const lines = dec((await core()).numlistTokens(enc(String(text || '')))).split('\n').filter(Boolean);
  return lines.map(t => {
    if (t[0] === '!') throw new Error(`“${t.slice(1)}” isn’t a number. Put one number on each line, or separate them with spaces.`);
    return Number(t);
  });
}
// Lists of numbers travel to the core as 8 bytes each.
const pack = xs => new Uint8Array(Float64Array.from(xs).buffer);
const unpack = b => Array.from(new Float64Array(b.slice().buffer));
// A number from a number box as a whole number of 1/10^scale units, read exactly as typed by the core
// (pkg calc-decimal): 86.4 at scale 2 → 8640n. x must already be checked to be a number that isn't negative.
async function scaled(x, scale, what) {
  const api = await core(), t = String(x);
  const v = /e-/i.test(t) ? 0n : api.decimalScaled(enc(t), scale);
  if (v === api.decimalBad()) throw new Error(`${what[0].toUpperCase() + what.slice(1)} is too big for this calculator.`);
  return v;
}
const pounds = cents => Number(cents) / 100;
const choices = (obj) => Object.entries(obj).map(([value, u]) => ({ value, label: u.label }));

// ══ Converters ═══════════════════════════════════════════════
// factor = how many base units in one of this unit
const U = {
  length: { base: 'metres', units: {
    mm: { f: 0.001, one: 'millimetre', label: 'Millimetres (mm)' }, cm: { f: 0.01, one: 'centimetre', label: 'Centimetres (cm)' },
    m: { f: 1, one: 'metre', label: 'Metres (m)' }, km: { f: 1000, one: 'kilometre', label: 'Kilometres (km)' },
    in: { f: 0.0254, one: 'inch', many: 'inches', label: 'Inches (in)' }, ft: { f: 0.3048, one: 'foot', many: 'feet', label: 'Feet (ft)' },
    yd: { f: 0.9144, one: 'yard', label: 'Yards (yd)' }, mi: { f: 1609.344, one: 'mile', label: 'Miles (mi)' },
    nmi: { f: 1852, one: 'nautical mile', label: 'Nautical miles' } } },
  weight: { base: 'kilograms', units: {
    mg: { f: 1e-6, one: 'milligram', label: 'Milligrams (mg)' }, g: { f: 0.001, one: 'gram', label: 'Grams (g)' },
    kg: { f: 1, one: 'kilogram', label: 'Kilograms (kg)' }, t: { f: 1000, one: 'tonne', label: 'Tonnes (metric)' },
    oz: { f: 0.028349523125, one: 'ounce', label: 'Ounces (oz)' }, lb: { f: 0.45359237, one: 'pound', label: 'Pounds (lb)' },
    st: { f: 6.35029318, one: 'stone', many: 'stone', label: 'Stone (st)' }, ukton: { f: 1016.0469088, one: 'UK ton', label: 'UK tons (long)' },
    uston: { f: 907.18474, one: 'US ton', label: 'US tons (short)' } } },
  temperature: { base: 'degrees', units: {
    c: { one: 'degree Celsius', many: 'degrees Celsius', label: 'Celsius (°C)', sym: '°C' }, f: { one: 'degree Fahrenheit', many: 'degrees Fahrenheit', label: 'Fahrenheit (°F)', sym: '°F' },
    k: { one: 'kelvin', many: 'kelvin', label: 'Kelvin (K)', sym: 'K' } } },
  speed: { base: 'metres per second', units: {
    mph: { f: 0.44704, one: 'mile per hour', many: 'miles per hour', label: 'Miles per hour (mph)' }, kmh: { f: 1 / 3.6, one: 'kilometre per hour', many: 'kilometres per hour', label: 'Kilometres per hour (km/h)' },
    ms: { f: 1, one: 'metre per second', many: 'metres per second', label: 'Metres per second (m/s)' }, kn: { f: 1852 / 3600, one: 'knot', label: 'Knots' },
    fts: { f: 0.3048, one: 'foot per second', many: 'feet per second', label: 'Feet per second' } } },
  area: { base: 'square metres', units: {
    cm2: { f: 1e-4, one: 'square centimetre', label: 'Square centimetres' }, m2: { f: 1, one: 'square metre', label: 'Square metres (m²)' },
    ha: { f: 1e4, one: 'hectare', label: 'Hectares' }, km2: { f: 1e6, one: 'square kilometre', label: 'Square kilometres' },
    in2: { f: 0.00064516, one: 'square inch', many: 'square inches', label: 'Square inches' }, ft2: { f: 0.09290304, one: 'square foot', many: 'square feet', label: 'Square feet (sq ft)' },
    yd2: { f: 0.83612736, one: 'square yard', label: 'Square yards' }, acre: { f: 4046.8564224, one: 'acre', label: 'Acres' },
    mi2: { f: 2589988.110336, one: 'square mile', label: 'Square miles' } } },
  volume: { base: 'litres', units: {
    ml: { f: 0.001, one: 'millilitre', label: 'Millilitres (ml)' }, l: { f: 1, one: 'litre', label: 'Litres (l)' },
    m3: { f: 1000, one: 'cubic metre', label: 'Cubic metres' }, tsp: { f: 0.00492892159375, one: 'teaspoon', label: 'Teaspoons (US)' },
    tbsp: { f: 0.01478676478125, one: 'tablespoon', label: 'Tablespoons (US)' }, flozuk: { f: 0.0284130625, one: 'UK fluid ounce', label: 'Fluid ounces (UK)' },
    flozus: { f: 0.0295735295625, one: 'US fluid ounce', label: 'Fluid ounces (US)' }, cup: { f: 0.2365882365, one: 'US cup', label: 'Cups (US)' },
    pt: { f: 0.56826125, one: 'UK pint', label: 'Pints (UK)' }, ptus: { f: 0.473176473, one: 'US pint', label: 'Pints (US)' },
    gal: { f: 4.54609, one: 'UK gallon', label: 'Gallons (UK)' }, galus: { f: 3.785411784, one: 'US gallon', label: 'Gallons (US)' },
    ft3: { f: 28.316846592, one: 'cubic foot', many: 'cubic feet', label: 'Cubic feet' } } },
  data: { base: 'bytes', units: {
    B: { f: 1, one: 'byte', label: 'Bytes' }, KB: { f: 1e3, one: 'kilobyte', label: 'Kilobytes (KB)' }, MB: { f: 1e6, one: 'megabyte', label: 'Megabytes (MB)' },
    GB: { f: 1e9, one: 'gigabyte', label: 'Gigabytes (GB)' }, TB: { f: 1e12, one: 'terabyte', label: 'Terabytes (TB)' },
    KiB: { f: 1024, one: 'kibibyte', label: 'KiB (1024 bytes)' }, MiB: { f: 1024 ** 2, one: 'mebibyte', label: 'MiB (1024 KiB)' },
    GiB: { f: 1024 ** 3, one: 'gibibyte', label: 'GiB (1024 MiB)' }, TiB: { f: 1024 ** 4, one: 'tebibyte', label: 'TiB (1024 GiB)' },
    bit: { f: 1 / 8, one: 'bit', label: 'Bits' }, Mbit: { f: 1e6 / 8, one: 'megabit', label: 'Megabits (internet speeds)' } } },
};
const unitName = (u, n) => Math.abs(n) === 1 ? u.one : (u.many || u.one + 's');
function convert(kind, x, from, to) {
  if (kind === 'temperature') {
    const c = from === 'c' ? x : from === 'f' ? (x - 32) * 5 / 9 : x - 273.15;
    return to === 'c' ? c : to === 'f' ? c * 9 / 5 + 32 : c + 273.15;
  }
  const us = U[kind].units;
  return x * us[from].f / us[to].f;
}
const feetInches = m => { let tin = m / 0.0254, ft = Math.floor(tin / 12), inch = Math.round((tin - ft * 12) * 10) / 10; if (inch >= 12) { ft++; inch -= 12; } return `${ft} ft ${fmt(inch, 1)} in`; };
const stoneLb = kg => { let lb = kg / 0.45359237, st = Math.floor(lb / 14), r = Math.round((lb - st * 14) * 10) / 10; if (r >= 14) { st++; r -= 14; } return `${st} st ${fmt(r, 1)} lb`; };

function extrasFor(kind, x, from) {
  const rows = [];
  if (kind === 'length') { const m = convert(kind, x, from, 'm'); if (m > 0 && m < 1000) rows.push(['In feet and inches', feetInches(m)]); }
  if (kind === 'weight') { const kg = convert(kind, x, from, 'kg'); if (kg > 0 && kg < 2000) rows.push(['In stone and pounds', stoneLb(kg)]); }
  if (kind === 'temperature') {
    const c = convert(kind, x, from, 'c');
    const feel = c < -273.15 ? 'Colder than anything can be' : c <= 0 ? 'Freezing' : c < 10 ? 'Cold' : c < 16 ? 'Cool' : c < 22 ? 'Mild' : c < 28 ? 'Warm' : c < 35 ? 'Hot' : c < 100 ? 'Very hot' : 'Boiling or hotter';
    rows.push(['What it feels like', feel]);
    if (c >= 37.8 && c <= 43) rows.push(['As a body temperature', 'A fever. Above 38 °C is a high temperature.']);
  }
  return rows;
}

// Exact inches ↔ millimetres in the core when the number has at most 3 decimal places.
async function exactInchMm(x, from, to) {
  const pair = `${from}>${to}`;
  if (!['in>mm', 'in>cm', 'mm>in', 'cm>in'].includes(pair) || x < 0 || x > 1e9) return null;
  const api = await core();
  const dp = (String(x).split('.')[1] || '').length;
  if (from === 'in') {
    if (dp > 3) return null;
    const tenthMicrons = api.milsToTenthMicrons(BigInt(Math.round(x * 1000))); // exact
    const s = tenthMicrons.toString().padStart(5, '0'); // tenths of µm → mm has 4 decimals
    let mm = `${s.slice(0, -4)}.${s.slice(-4)}`.replace(/\.?0+$/, '');
    if (to === 'cm') { const t = (tenthMicrons).toString().padStart(6, '0'); mm = `${t.slice(0, -5)}.${t.slice(-5)}`.replace(/\.?0+$/, ''); }
    return [`Exactly`, `${mm} ${to}`];
  }
  return null;
}

function converter({ id, kind, name, help, words, glyph, from, to, value = 1, isNew = false }) {
  const us = U[kind].units;
  tool({
    id, name, help, words, glyph, isNew,
    verified: kind === 'length' ? 'Proven: inches to millimetres is exact (1 inch = 25.4 mm) and goes back to the same number.' : undefined,
    options: [
      { id: 'value', label: 'How much', type: 'number', default: value },
      { id: 'from', label: 'From', type: 'select', default: from, choices: choices(us) },
      { id: 'to', label: 'To', type: 'select', default: to, choices: choices(us) },
    ],
    async run({ options: o }) {
      const x = num(o.value, 'how much');
      if (kind === 'temperature' && convert(kind, x, o.from, 'k') < 0) throw new Error('That is colder than absolute zero (−273.15 °C), which isn’t possible. Check the number.');
      if (kind !== 'temperature' && x < 0) throw new Error('Type a number that isn’t negative.');
      const y = convert(kind, x, o.from, o.to), a = us[o.from], b = us[o.to];
      const sym = u => u.sym ? ` ${u.sym}` : '';
      const head = kind === 'temperature' ? `${fmt(x, 2)}${sym(a)} = ${fmt(y, 2)}${sym(b)}` : `${fmt(x)} ${unitName(a, x)} = ${fmt(y)} ${unitName(b, y)}`;
      const rows = [];
      const ex = await exactInchMm(x, o.from, o.to); if (ex) rows.push(ex);
      rows.push(...extrasFor(kind, x, o.from));
      for (const [k, u] of Object.entries(us)) if (k !== o.from && k !== o.to) { const v = convert(kind, x, o.from, k); rows.push([u.label, kind === 'temperature' ? `${fmt(v, 2)}${sym(u)}` : fmt(v)]); }
      const rule = kind === 'temperature' ? { 'c>f': 'Multiply by 9, divide by 5, then add 32.', 'f>c': 'Take away 32, multiply by 5, then divide by 9.' }[`${o.from}>${o.to}`] : null;
      return { headline: head, value: fmt(y, kind === 'temperature' ? 2 : 4), sub: rule || (o.from === o.to ? 'Both are the same unit.' : `1 ${a.one} = ${fmt(convert(kind, 1, o.from, o.to), 6)} ${unitName(b, 2)}`), rows };
    },
  });
}

converter({ id: 'calc-length', kind: 'length', name: 'Change miles to kilometres', help: 'And feet to metres, inches to centimetres, and more', words: 'length converter distance miles km kilometres feet metres inches cm centimetres yards height convert', glyph: 'mi', from: 'mi', to: 'km' });
converter({ id: 'calc-weight', kind: 'weight', name: 'Change pounds to kilos', help: 'And stone, ounces and grams', words: 'weight converter mass kg kilograms lbs pounds stone ounces grams convert', glyph: 'kg', from: 'lb', to: 'kg', value: 10 });
converter({ id: 'calc-temp', kind: 'temperature', name: 'Change Fahrenheit to Celsius', help: 'Temperatures for weather, ovens and fevers', words: 'temperature converter celsius fahrenheit centigrade kelvin degrees oven convert', glyph: '°C', from: 'f', to: 'c', value: 68 });
converter({ id: 'calc-speed', kind: 'speed', name: 'Change mph to km/h', help: 'Speeds for driving, walking and sailing', words: 'speed converter mph kmh km/h knots miles per hour velocity convert', glyph: 'mph', from: 'mph', to: 'kmh', value: 30 });
converter({ id: 'calc-area', kind: 'area', name: 'Change square feet to square metres', help: 'And acres, hectares and square yards', words: 'area converter square feet metres sq ft m2 acres hectares land floor convert', glyph: 'm²', from: 'ft2', to: 'm2', value: 100 });
converter({ id: 'calc-volume', kind: 'volume', name: 'Change pints to litres', help: 'And gallons, cups and fluid ounces', words: 'volume converter capacity litres liters pints gallons cups fluid ounces ml convert liquid', glyph: 'L', from: 'pt', to: 'l', value: 1 });
converter({ id: 'calc-bytes', kind: 'data', name: 'Change MB to GB', help: 'File sizes in KB, MB, GB and TB', words: 'bytes converter data storage file size kb mb gb tb kib mib gib megabytes gigabytes bits', glyph: 'GB', from: 'MB', to: 'GB', value: 1500 });

// One converter for everything: pick any unit, see it in every unit of the same kind.
const ALL_UNITS = Object.entries(U).flatMap(([kind, k]) => Object.entries(k.units).map(([id, u]) => ({ value: `${kind}:${id}`, label: `${u.label} · ${kind}` })));
tool({
  id: 'calc-units', name: 'Convert any unit', help: 'Length, weight, temperature, speed, area, volume and file sizes', glyph: '⇄', isNew: true,
  words: 'unit converter conversion all units metric imperial measurement',
  options: [
    { id: 'value', label: 'How much', type: 'number', default: 1 },
    { id: 'unit', label: 'Of what', type: 'select', default: 'length:mi', choices: ALL_UNITS },
  ],
  async run({ options: o }) {
    const x = num(o.value, 'how much');
    const [kind, from] = String(o.unit).split(':');
    const us = U[kind].units, a = us[from];
    if (kind === 'temperature' && convert(kind, x, from, 'k') < 0) throw new Error('That is colder than absolute zero (−273.15 °C), which isn’t possible.');
    const rows = Object.entries(us).filter(([k]) => k !== from).map(([k, u]) => [u.label, `${fmt(convert(kind, x, from, k), kind === 'temperature' ? 2 : 4)}${u.sym ? ' ' + u.sym : ''}`]);
    rows.unshift(...extrasFor(kind, x, from));
    return { headline: `${fmt(x)} ${kind === 'temperature' ? a.sym : unitName(a, x)} is…`, rows };
  },
});

// ── Cooking: cups, spoons, grams and ounces for common ingredients ──
// grams in one US cup (236.6 ml)
const FOODS = {
  water: { label: 'Water, milk or stock', g: 240 }, flour: { label: 'Plain or self-raising flour', g: 125 }, bread: { label: 'Bread flour', g: 130 },
  sugar: { label: 'Granulated sugar', g: 200 }, caster: { label: 'Caster sugar', g: 225 }, icing: { label: 'Icing sugar', g: 120 }, brown: { label: 'Brown sugar (packed)', g: 220 },
  butter: { label: 'Butter', g: 227 }, oil: { label: 'Cooking oil', g: 218 }, honey: { label: 'Honey or syrup', g: 340 }, rice: { label: 'Rice (uncooked)', g: 185 },
  oats: { label: 'Porridge oats', g: 90 }, cocoa: { label: 'Cocoa powder', g: 85 }, almonds: { label: 'Ground almonds', g: 96 }, raisins: { label: 'Raisins or sultanas', g: 150 },
};
const COOK_UNITS = {
  cup: { label: 'Cups (US)', ml: 236.588, w: ['cup', 'cups'] }, half: { label: 'Half cups', ml: 118.294, w: ['half cup', 'half cups'] }, tbsp: { label: 'Tablespoons', ml: 14.787, w: ['tablespoon', 'tablespoons'] }, tsp: { label: 'Teaspoons', ml: 4.929, w: ['teaspoon', 'teaspoons'] },
  ml: { label: 'Millilitres (ml)', ml: 1, w: ['ml', 'ml'] }, floz: { label: 'Fluid ounces (UK)', ml: 28.413, w: ['fl oz', 'fl oz'] },
  g: { label: 'Grams (g)', grams: 1, w: ['g', 'g'] }, oz: { label: 'Ounces (oz)', grams: 28.3495, w: ['oz', 'oz'] }, lb: { label: 'Pounds (lb)', grams: 453.592, w: ['lb', 'lb'] }, stick: { label: 'Sticks of butter (US)', grams: 113.4, w: ['stick', 'sticks'] },
};
tool({
  id: 'calc-cooking', name: 'Change cups to grams for baking', help: 'Flour, sugar, butter and more, for American recipes', glyph: 'cup', isNew: true,
  words: 'cooking converter baking recipe cups to grams ounces tablespoons teaspoons flour sugar butter kitchen measures',
  options: [
    { id: 'value', label: 'How much', type: 'number', default: 1 },
    { id: 'from', label: 'Measured in', type: 'select', default: 'cup', choices: choices(COOK_UNITS) },
    { id: 'food', label: 'Of what', type: 'select', default: 'flour', choices: choices(FOODS) },
  ],
  async run({ options: o }) {
    const x = num(o.value, 'how much');
    if (x < 0) throw new Error('Type a number that isn’t negative.');
    const food = FOODS[o.food], u = COOK_UNITS[o.from], gPerMl = food.g / 236.588;
    const grams = u.grams ? x * u.grams : x * u.ml * gPerMl;
    const ml = grams / gPerMl;
    const out = k => { const v = COOK_UNITS[k]; return v.grams ? grams / v.grams : ml / v.ml; };
    const rows = Object.entries(COOK_UNITS).filter(([k]) => k !== o.from && !(k === 'stick' && o.food !== 'butter')).map(([k, v]) => [v.label, fmt(out(k), k === 'g' || k === 'ml' ? 0 : 2)]);
    const target = u.grams ? 'cup' : 'g';
    const tv = out(target);
    const what = `${fmt(x, 2)} ${u.w[x === 1 ? 0 : 1]} of ${food.label.toLowerCase()}`;
    return {
      headline: target === 'g' ? `${what} ≈ ${fmt(Math.round(grams))} g` : `${what} ≈ ${fmt(tv, 2)} ${tv === 1 ? 'cup' : 'cups'}`,
      sub: 'A US cup is 237 ml. Spoon flour into the cup and level it off; scooping packs in more.', rows,
    };
  },
});

// ── Shoe and clothing sizes ──
const SHOES = { uk: [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13], eu: [35.5, 36, 37, 37.5, 38, 38.5, 39, 40, 40.5, 41, 42, 42.5, 43, 44, 44.5, 45, 46, 46.5, 47, 48] };
const COLLAR = { in: [14, 14.5, 15, 15.5, 16, 16.5, 17, 17.5, 18], eu: [36, 37, 38, 39, 41, 42, 43, 44, 46] };
tool({
  id: 'calc-sizes', name: 'Change shoe and clothing sizes', help: 'UK, US and European sizes', glyph: 'EU', isNew: true,
  words: 'shoe size converter clothing size dress size uk us eu european american chart conversion',
  options: [
    { id: 'what', label: 'What', type: 'select', default: 'shoes-w', choices: [
      { value: 'shoes-w', label: 'Women’s shoes' }, { value: 'shoes-m', label: 'Men’s shoes' }, { value: 'dress', label: 'Women’s dresses and tops' },
      { value: 'suit', label: 'Men’s suits and jackets (chest)' }, { value: 'shirt', label: 'Men’s shirts (collar)' }] },
    { id: 'from', label: 'Size system', type: 'select', default: 'uk', choices: [{ value: 'uk', label: 'UK' }, { value: 'us', label: 'US' }, { value: 'eu', label: 'European (EU)' }] },
    { id: 'size', label: 'Size', type: 'number', default: 6 },
  ],
  async run({ options: o }) {
    const s = num(o.size, 'the size');
    let uk, us, eu, extra = [];
    if (o.what.startsWith('shoes')) {
      const usAdd = o.what === 'shoes-w' ? 2 : 1;
      const ukGuess = o.from === 'uk' ? s : o.from === 'us' ? s - usAdd : null;
      let i;
      if (ukGuess != null) i = SHOES.uk.reduce((b, v, k) => Math.abs(v - ukGuess) < Math.abs(SHOES.uk[b] - ukGuess) ? k : b, 0);
      else i = SHOES.eu.reduce((b, v, k) => Math.abs(v - s) < Math.abs(SHOES.eu[b] - s) ? k : b, 0);
      uk = SHOES.uk[i]; us = uk + usAdd; eu = SHOES.eu[i];
      extra.push(['Foot length (about)', `${fmt(22.0 + (uk - 3) * 0.85, 1)} cm`]);
    } else if (o.what === 'dress') {
      uk = o.from === 'uk' ? s : o.from === 'us' ? s + 4 : s - 28; us = uk - 4; eu = uk + 28;
      extra.push(['Australia', String(uk)]);
    } else if (o.what === 'suit') {
      uk = o.from === 'eu' ? s - 10 : s; us = uk; eu = uk + 10;
      extra.push(['Chest', `${uk} in (${Math.round(uk * 2.54)} cm)`]);
    } else {
      const i = o.from === 'eu' ? COLLAR.eu.reduce((b, v, k) => Math.abs(v - s) < Math.abs(COLLAR.eu[b] - s) ? k : b, 0) : COLLAR.in.reduce((b, v, k) => Math.abs(v - s) < Math.abs(COLLAR.in[b] - s) ? k : b, 0);
      uk = us = COLLAR.in[i]; eu = COLLAR.eu[i];
    }
    if (uk <= 0 || eu <= 0) throw new Error('That size is outside the chart. Check the size and the size system.');
    const name = { uk: 'UK', us: 'US', eu: 'EU' };
    const val = { uk, us, eu };
    return {
      headline: `${name[o.from]} ${fmt(s, 1)} = ${Object.keys(name).filter(k => k !== o.from).map(k => `${name[k]} ${fmt(val[k], 1)}`).join(' = ')}`,
      sub: 'Sizes vary between makers. If you can, check the shop’s own chart or try them on.',
      rows: [['UK', fmt(uk, 1)], ['US', fmt(us, 1)], ['European', fmt(eu, 1)], ...extra],
    };
  },
});

// ── Time zones ──
const ZONES = [
  ['local', 'Here (this computer)'], ['UTC', 'UTC (GMT)'], ['Europe/London', 'London'], ['Europe/Dublin', 'Dublin'], ['Europe/Lisbon', 'Lisbon'], ['Europe/Paris', 'Paris'], ['Europe/Madrid', 'Madrid'],
  ['Europe/Berlin', 'Berlin'], ['Europe/Rome', 'Rome'], ['Europe/Amsterdam', 'Amsterdam'], ['Europe/Stockholm', 'Stockholm'], ['Europe/Athens', 'Athens'], ['Europe/Istanbul', 'Istanbul'],
  ['Europe/Moscow', 'Moscow'], ['Africa/Cairo', 'Cairo'], ['Africa/Lagos', 'Lagos'], ['Africa/Nairobi', 'Nairobi'], ['Africa/Johannesburg', 'Johannesburg'], ['Asia/Jerusalem', 'Jerusalem'],
  ['Asia/Riyadh', 'Riyadh'], ['Asia/Dubai', 'Dubai'], ['Asia/Tehran', 'Tehran'], ['Asia/Karachi', 'Karachi'], ['Asia/Kolkata', 'Delhi and Mumbai'], ['Asia/Kathmandu', 'Kathmandu'],
  ['Asia/Dhaka', 'Dhaka'], ['Asia/Bangkok', 'Bangkok'], ['Asia/Jakarta', 'Jakarta'], ['Asia/Singapore', 'Singapore'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Shanghai', 'Beijing and Shanghai'],
  ['Asia/Manila', 'Manila'], ['Asia/Seoul', 'Seoul'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Perth', 'Perth'], ['Australia/Adelaide', 'Adelaide'], ['Australia/Brisbane', 'Brisbane'],
  ['Australia/Sydney', 'Sydney'], ['Australia/Melbourne', 'Melbourne'], ['Pacific/Auckland', 'Auckland'], ['Pacific/Honolulu', 'Honolulu'], ['America/Anchorage', 'Anchorage'],
  ['America/Los_Angeles', 'Los Angeles and San Francisco'], ['America/Vancouver', 'Vancouver'], ['America/Denver', 'Denver'], ['America/Phoenix', 'Phoenix'], ['America/Chicago', 'Chicago'],
  ['America/Mexico_City', 'Mexico City'], ['America/Toronto', 'Toronto'], ['America/New_York', 'New York and Washington'], ['America/Halifax', 'Halifax'], ['America/St_Johns', 'St John’s (Newfoundland)'],
  ['America/Bogota', 'Bogotá'], ['America/Lima', 'Lima'], ['America/Santiago', 'Santiago'], ['America/Sao_Paulo', 'São Paulo'], ['America/Argentina/Buenos_Aires', 'Buenos Aires'], ['Atlantic/Reykjavik', 'Reykjavík'],
];
const ZONE_CHOICES = ZONES.map(([value, label]) => ({ value, label }));
let hereOnce; const hereZone = () => hereOnce ??= (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })(); // on first use: the first Intl call loads locale data (~28 ms on a slow phone)
const zoneId = z => z === 'local' ? hereZone() : z;
const zoneName = z => z === 'local' ? 'here' : `in ${ZONES.find(x => x[0] === z)?.[1] || z}`;
// Minutes ahead of UTC in zone tz at instant ms
function zoneOffset(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000);
}
function wallToUtc(tz, y, m, d, hh, mm) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off = zoneOffset(tz, guess - zoneOffset(tz, guess) * 60000);
  return guess - off * 60000;
}
const offText = min => `UTC${min >= 0 ? '+' : '−'}${Math.floor(Math.abs(min) / 60)}${Math.abs(min) % 60 ? ':' + String(Math.abs(min) % 60).padStart(2, '0') : ''}`;
const clock = (ms, tz, opts = {}) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true, ...opts }).format(new Date(ms)).replace(/\s?(am|pm)/i, m => ' ' + m.trim().toLowerCase());
const dayIn = (ms, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(ms));
const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

tool({
  id: 'calc-timezone', name: 'What time is it there?', help: 'What time is it in Sydney when it’s 3pm here?', glyph: '3pm', isNew: true,
  words: 'time zone converter timezone world time difference gmt utc bst est pst call abroad family',
  options: [
    { id: 'time', label: 'Time', type: 'time', default: '15:00' },
    { id: 'date', label: 'On', type: 'date', default: todayISO() },
    { id: 'from', label: 'Where that time is', type: 'select', default: 'local', choices: ZONE_CHOICES },
    { id: 'to', label: 'What time is it in', type: 'select', default: 'Australia/Sydney', choices: ZONE_CHOICES },
  ],
  async run({ options: o }) {
    const [hh, mm] = String(o.time || '').split(':').map(Number);
    const [y, m, d] = String(o.date || '').split('-').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) throw new Error('Choose a time.');
    if (!y || !m || !d) throw new Error('Choose a date.');
    const a = zoneId(o.from), b = zoneId(o.to);
    const ms = wallToUtc(a, y, m, d, hh, mm);
    const diff = zoneOffset(b, ms) - zoneOffset(a, ms);
    const sameDay = dayIn(ms, a) === dayIn(ms, b);
    const typed = new Intl.DateTimeFormat('en-GB', { timeZone: a, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).format(ms);
    const skipped = typed !== `${pad(hh)}:${pad(mm)}`;
    const gap = diff === 0 ? 'The same time' : `${plural(Math.abs(diff) / 60, 'hour')} ${diff > 0 ? 'ahead' : 'behind'}`;
    return {
      headline: `${clock(ms, a)} ${zoneName(o.from)} is ${clock(ms, b)} ${zoneName(o.to)}`,
      value: clock(ms, b),
      sub: `${skipped ? `The clocks go forward that night, so ${pad(hh)}:${pad(mm)} doesn’t happen ${zoneName(o.from)}. We used ${clock(ms, a)}. ` : ''}${sameDay ? `On ${dayIn(ms, b)}.` : `That’s ${dayIn(ms, b)} there.`}`,
      rows: [[ZONES.find(z => z[0] === o.to)?.[1] || b, `${dayIn(ms, b)}, ${clock(ms, b)} (${offText(zoneOffset(b, ms))})`],
        [o.from === 'local' ? `Here (${hereZone().replace(/_/g, ' ')})` : ZONES.find(z => z[0] === o.from)?.[1], `${dayIn(ms, a)}, ${clock(ms, a)} (${offText(zoneOffset(a, ms))})`],
        ['Difference', gap], ['Clocks change for summer time', 'Already counted for this date']],
    };
  },
});

// ══ Maths ════════════════════════════════════════════════════
tool({
  id: 'calc-percent', name: 'Work out a percentage', help: 'What is 20% of 150? What percent is 30 of 150? How much did it go up?', glyph: '%',
  words: 'percentage calculator percent of increase decrease change discount vat what percent',
  options: [
    { id: 'mode', label: 'What do you want to know?', type: 'select', default: 'of', choices: [
      { value: 'of', label: 'What is A% of B?' }, { value: 'what', label: 'A is what percent of B?' }, { value: 'change', label: 'What is the percentage change from A to B?' },
      { value: 'add', label: 'B plus A% (like adding VAT)' }, { value: 'off', label: 'B minus A% (like a discount)' }] },
    { id: 'a', label: 'A', type: 'number', default: 20 },
    { id: 'b', label: 'B', type: 'number', default: 150 },
  ],
  verified: 'Tested on thousands of random examples: adding a percentage and taking the same percentage off are the same distance either side, “what percent” undoes “percent of”, and adding a percentage always comes out as a change of that same percentage.',
  async run({ options: o }) {
    const a = num(o.a, 'A'), b = num(o.b, 'B');
    const [of, what, change, plus, minus] = unpack((await core()).percentAll(pack([a, b])));
    const ch = Number.isNaN(change) ? 'can’t be worked out from 0' : `${change >= 0 ? 'up' : 'down'} ${fmt(Math.abs(change), 2)}%`;
    const rows = [
      [`${fmt(a)}% of ${fmt(b)}`, fmt(of)],
      [`${fmt(a)} as a percent of ${fmt(b)}`, Number.isNaN(what) ? 'can’t divide by 0' : `${fmt(what, 2)}%`],
      [`From ${fmt(a)} to ${fmt(b)}`, ch],
      [`${fmt(b)} plus ${fmt(a)}%`, fmt(plus)],
      [`${fmt(b)} minus ${fmt(a)}%`, fmt(minus)],
    ];
    const pick = { of: [`${fmt(a)}% of ${fmt(b)} is ${fmt(of)}`, fmt(of)], what: [Number.isNaN(what) ? 'B can’t be 0' : `${fmt(a)} is ${fmt(what, 2)}% of ${fmt(b)}`, `${fmt(what, 2)}%`],
      change: [Number.isNaN(change) ? 'A can’t be 0 for a change' : `From ${fmt(a)} to ${fmt(b)} is ${ch}`, `${fmt(change, 2)}%`],
      add: [`${fmt(b)} plus ${fmt(a)}% is ${fmt(plus)}`, fmt(plus)], off: [`${fmt(b)} minus ${fmt(a)}% is ${fmt(minus)}`, fmt(minus)] }[o.mode];
    return { headline: pick[0], value: pick[1], rows, view: 'number' }; // views.js: big answer, working, Print
  },
});

tool({
  id: 'calc-ratio', name: 'Scale a ratio or recipe', help: 'If 2 is to 3, what is 10 to? Simplify ratios too', glyph: '2:3',
  words: 'ratio proportion calculator scale recipe simplify cross multiply rule of three',
  options: [
    { id: 'a', label: 'A', type: 'number', default: 2 }, { id: 'b', label: 'is to B', type: 'number', default: 3 },
    { id: 'c', label: 'as C', type: 'number', default: 10, help: 'We work out what C is to.' },
  ],
  async run({ options: o }) {
    const a = num(o.a, 'A'), b = num(o.b, 'B'), c = num(o.c, 'C');
    if (a === 0) throw new Error('A can’t be 0.');
    const d = b * c / a;
    const rows = [['Answer', `${fmt(a)} : ${fmt(b)} = ${fmt(c)} : ${fmt(d)}`], ['Multiply by', fmt(b / a, 6)]];
    if (Number.isInteger(a) && Number.isInteger(b) && Math.abs(a) < 1e15 && Math.abs(b) < 1e15) {
      const api = await core();
      rows.push(['A : B in simplest form', `${api.reduceNum(BigInt(a), BigInt(b))} : ${api.reduceDen(BigInt(a), BigInt(b)) * (b < 0 ? -1n : 1n) * (a < 0 && b < 0 ? 1n : 1n)}`.replace(/^-(\d+) : -/, '$1 : ')]);
    }
    rows.push(['As a fraction', `${fmt(a)}/${fmt(b)} = ${b === 0 ? '—' : fmt(a / b, 6)}`]);
    return { headline: `${fmt(a)} is to ${fmt(b)} as ${fmt(c)} is to ${fmt(d)}`, value: fmt(d, 6), rows };
  },
});

tool({
  id: 'calc-average', name: 'Find the average', help: 'Mean, median and more. Add weights for a weighted average', glyph: 'x̄',
  words: 'average calculator mean median mode range weighted average sum statistics',
  fits: items => items.length === 1 && items[0].pasted && /^[\s\d.,;+\-−]+$/.test(items[0].text || '') && (items[0].text.match(/\d+/g) || []).length > 2 ? 70 : 0,
  title: () => 'Find the average of these numbers',
  options: [
    { id: 'nums', label: 'Your numbers', type: 'textarea', default: '12, 15, 9, 20, 15', help: 'Separate them with commas, spaces or new lines.' },
    { id: 'weights', label: 'Weights (leave empty for a plain average)', type: 'textarea', default: '', placeholder: 'One weight for each number, like 1, 2, 1' },
  ],
  verified: 'Tested on thousands of random lists: the numbers are sorted without losing or adding any, the average and the middle one are never outside the smallest and largest, and the order you type them in makes no difference.',
  async run({ options: o, text }) {
    const xs = await numbers(text && /\d/.test(text) && o.nums === '12, 15, 9, 20, 15' ? text : o.nums);
    if (!xs.length) throw new Error('Type some numbers.');
    const api = await core(), px = pack(xs);
    const [count, sum, mean, median, lo, hi, range, sd] = unpack(api.avgStats(px)), modes = unpack(api.avgModes(px));
    const rows = [['How many numbers', String(count)], ['Total', fmt(sum)], ['Mean (the usual average)', fmt(mean)], ['Median (the middle one)', fmt(median)],
      ['Mode (the most common)', modes.length ? list(modes.map(x => fmt(x))) : 'none repeat'], ['Smallest', fmt(lo)], ['Largest', fmt(hi)], ['Range', fmt(range)], ['Spread (standard deviation)', fmt(sd)]];
    if (String(o.weights || '').trim()) {
      const ws = await numbers(o.weights);
      if (ws.length !== xs.length) throw new Error(`There are ${xs.length} numbers but ${ws.length} weights. Give one weight for each number.`);
      const [wt, wmean] = unpack(api.avgWeightedAll(px, pack(ws)));
      if (wt === 0) throw new Error('The weights add up to 0. Use weights that are more than 0.');
      return { headline: `The weighted average is ${fmt(wmean)}`, value: fmt(wmean), rows: [['Total of the weights', fmt(wt)], ...rows] };
    }
    return { headline: `The average is ${fmt(mean)}`, value: fmt(mean), rows };
  },
});

// ── Fractions (exact, in the core) ──
function parseFrac(s, what) {
  const t = String(s || '').trim().replace(/−/g, '-').replace(/\s+/g, ' ');
  let m;
  const big = x => { if (!Number.isSafeInteger(x)) throw new Error(`The numbers in ${what} are too big.`); return BigInt(x); };
  if ((m = t.match(/^(-?)(\d+) (\d+)\/(\d+)$/))) { const sign = m[1] ? -1n : 1n, w = big(+m[2]), n = big(+m[3]), d = big(+m[4]); return [sign * (w * d + n), d]; }
  if ((m = t.match(/^(-?\d+)\/(-?\d+)$/))) return [big(+m[1]), big(+m[2])];
  if ((m = t.match(/^(-?)(\d*)\.(\d+)$/))) { const d = 10n ** BigInt(m[3].length); return [(m[1] ? -1n : 1n) * (BigInt(m[2] || 0) * d + BigInt(m[3])), d]; }
  if ((m = t.match(/^-?\d+$/))) return [big(+t), 1n];
  throw new Error(`Write ${what} like 3/4, 1 1/2 or 0.25.`);
}
const fracText = (n, d) => d === 1n ? `${n}` : `${n}/${d}`;
function mixed(n, d) {
  if (d === 1n || (n < 0n ? -n : n) < d) return null;
  const neg = n < 0n, a = neg ? -n : n, w = a / d, r = a % d;
  return r === 0n ? null : `${neg ? '−' : ''}${w} ${r}/${d}`;
}
tool({
  id: 'calc-fraction', name: 'Add, take away, multiply or divide fractions', help: 'Exact answers in lowest terms, like 1/2 + 1/3 = 5/6', glyph: '½',
  words: 'fraction calculator fractions add subtract multiply divide simplify lowest terms mixed numbers',
  verified: 'Tested: every answer is in lowest terms, and adding gives exactly the right value.',
  options: [
    { id: 'a', label: 'First fraction', type: 'text', default: '1/2', placeholder: '3/4 or 1 1/2' },
    { id: 'op', label: 'Do what', type: 'select', default: '0', choices: [{ value: '0', label: '+ add' }, { value: '1', label: '− take away' }, { value: '2', label: '× multiply' }, { value: '3', label: '÷ divide' }] },
    { id: 'b', label: 'Second fraction', type: 'text', default: '1/3', placeholder: '2/5' },
  ],
  async run({ options: o }) {
    const [a, b] = parseFrac(o.a, 'the first fraction'), [c, d] = parseFrac(o.b, 'the second fraction');
    if (b === 0n || d === 0n) throw new Error('The bottom of a fraction can’t be 0.');
    const op = Number(o.op);
    if (op === 3 && c === 0n) throw new Error('You can’t divide by 0.');
    const api = await core();
    let n, e;
    try { n = api.fracNum(a, b, c, d, op); e = api.fracDen(a, b, c, d, op); } catch { throw new Error('Those numbers are too big to work with exactly. Try smaller ones.'); }
    const sym = ['+', '−', '×', '÷'][op];
    const mx = mixed(n, e);
    return {
      headline: `${String(o.a).trim()} ${sym} ${String(o.b).trim()} = ${fracText(n, e)}`.replace(/-/g, '−'), value: fracText(n, e).replace('-', '−'),
      rows: [...(mx ? [['As a mixed number', mx]] : []), ['As a decimal', fmt(Number(n) / Number(e), 8)], ['As a percentage', `${fmt(Number(n) / Number(e) * 100, 4)}%`]],
    };
  },
});

// ── Scientific calculator: a small safe parser (no eval) ──
const FUN = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, exp: Math.exp,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
};
const TRIG = { sin: Math.sin, cos: Math.cos, tan: Math.tan };
const ATRIG = { asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan };
function factorialF(x) {
  if (!Number.isInteger(x) || x < 0) throw new Error('A factorial (!) needs a whole number that isn’t negative.');
  if (x > 170) return Infinity;
  let r = 1; for (let i = 2; i <= x; i++) r *= i; return r;
}
function evaluate(src, degrees) {
  const s = String(src).replace(/[×xX·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\*\*/g, '^').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/,(?=\d{3}\b)/g, '');
  const toks = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[-+]?\d+)?|\.\d+(?:e[-+]?\d+)?)|([a-z]+\d*)|(.))/giy;
  let m;
  while (re.lastIndex < s.length && (m = re.exec(s))) {
    if (m[1]) toks.push({ t: 'n', v: parseFloat(m[1]) }); else if (m[2]) toks.push({ t: 'w', v: m[2].toLowerCase() });
    else if (m[3] && m[3].trim()) { if (!'+-*/^()!%,'.includes(m[3])) throw new Error(`We don’t understand “${m[3]}”. Use numbers and + − × ÷ ^ ( ).`); toks.push({ t: m[3] }); }
  }
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const expect = t => { if (peek()?.t !== t) throw new Error(t === ')' ? 'A bracket is missing. Check every “(” has a “)”.' : `Something is missing near the end.`); i++; };
  const ang = x => degrees ? x * Math.PI / 180 : x;
  const unang = x => degrees ? x * 180 / Math.PI : x;
  function expr() {
    let v = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) { const op = next().t; const r = term(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  function term() {
    let v = unary();
    for (;;) {
      const p = peek();
      if (!p) break;
      if (p.t === '*' || p.t === '/') { next(); const r = unary(); if (p.t === '/' && r === 0) throw new Error('You can’t divide by 0.'); v = p.t === '*' ? v * r : v / r; }
      else if (p.t === 'w' && p.v === 'mod') { next(); const r = unary(); if (r === 0) throw new Error('You can’t take mod 0.'); v = v % r; }
      else if (p.t === 'n' || p.t === 'w' || p.t === '(') v *= unary(); // 2pi, 3(4+5)
      else break;
    }
    return v;
  }
  function unary() {
    if (peek()?.t === '-') { next(); return -unary(); }
    if (peek()?.t === '+') { next(); return unary(); }
    return power();
  }
  function power() {
    const b = postfix();
    if (peek()?.t === '^') { next(); return b ** unary(); }
    return b;
  }
  function postfix() {
    let v = primary();
    while (peek() && (peek().t === '!' || peek().t === '%')) { const t = next().t; v = t === '!' ? factorialF(v) : v / 100; }
    return v;
  }
  function args() {
    if (peek()?.t !== '(') return [postfix()];
    next(); const a = [expr()];
    while (peek()?.t === ',') { next(); a.push(expr()); }
    expect(')'); return a;
  }
  function primary() {
    const p = next();
    if (!p) throw new Error('The sum isn’t finished. Add a number at the end.');
    if (p.t === 'n') return p.v;
    if (p.t === '(') { const v = expr(); expect(')'); return v; }
    if (p.t === 'w') {
      const w = p.v;
      if (w === 'pi') return Math.PI;
      if (w === 'e') return Math.E;
      if (w === 'tau') return 2 * Math.PI;
      if (w in TRIG) { const [x] = args(); const r = TRIG[w](ang(x)); return Math.abs(r) < 1e-15 ? 0 : Math.abs(r) > 1e15 ? Infinity : r; }
      if (w in ATRIG) { const [x] = args(); return unang(ATRIG[w](x)); }
      if (w in FUN) { const a = args(); if (w === 'log' && a.length === 2) return Math.log(a[0]) / Math.log(a[1]); return FUN[w](a[0]); }
      if (w === 'root') { const [x, n] = args(); return n % 2 === 1 && x < 0 ? -((-x) ** (1 / n)) : x ** (1 / n); }
      if (w === 'ncr' || w === 'npr') { const [n, k] = args(); let r = 1; for (let j = 0; j < k; j++) r *= (n - j) / (w === 'ncr' ? j + 1 : 1); return Math.round(r); }
      throw new Error(`We don’t know “${w}”. Try sqrt, sin, cos, tan, log, ln, pi or e.`);
    }
    throw new Error(`Something is in the wrong place near “${p.t}”.`);
  }
  if (!toks.length) throw new Error('Type a sum, like 12 × 3 + 4.');
  const v = expr();
  if (i < toks.length) throw new Error(toks[i].t === ')' ? 'There is an extra “)”.' : 'Something is in the wrong place. Check the sum.');
  return v;
}
const clean = x => Number.isFinite(x) ? Number(x.toPrecision(12)) : x;
tool({
  id: 'calc-scientific', name: 'Use a scientific calculator', help: 'Type a sum with brackets, powers, roots, sin, cos and log', glyph: 'f(x)',
  words: 'scientific calculator math maths expression sin cos tan log ln sqrt power brackets evaluate',
  fits: items => items.length === 1 && items[0].pasted && /^[\d\s.+\-*/^()×÷%]+$/.test(items[0].text || '') && /\d\s*[-+*/^×÷]\s*[\d(]/.test(items[0].text) ? 85 : 0,
  title: () => 'Work out this sum',
  options: [
    { id: 'expr', label: 'Your sum', type: 'text', default: '2 × (3 + 4)^2 − sqrt(16)', help: 'You can use + − × ÷ ^ ( ) % ! and sqrt, sin, cos, tan, log, ln, pi, e.' },
    { id: 'angle', label: 'Angles in', type: 'choice', default: 'deg', choices: [{ value: 'deg', label: 'Degrees' }, { value: 'rad', label: 'Radians' }] },
  ],
  async run({ options: o, text }) {
    const src = text && text.trim() && o.expr === '2 × (3 + 4)^2 − sqrt(16)' ? text.trim() : o.expr;
    const v = clean(evaluate(src, o.angle === 'deg'));
    if (Number.isNaN(v)) throw new Error('That has no answer in ordinary numbers (like the square root of a negative number).');
    const rows = [];
    if (Number.isFinite(v) && !Number.isInteger(v) && Math.abs(v) < 1e6) {
      for (let den = 2; den <= 1000; den++) { const nn = Math.round(v * den); if (Math.abs(nn / den - v) < 1e-10) { rows.push(['As a fraction', `${nn}/${den}`]); break; } }
    }
    if (Number.isFinite(v) && Math.abs(v) >= 1e6) rows.push(['In full', v.toLocaleString('en-GB', { maximumFractionDigits: 0 })]);
    return { headline: `= ${fmt(v, 10)}`, value: String(v), sub: src, rows };
  },
});

tool({
  id: 'calc-power', name: 'Work out powers and roots', help: '2 to the power of 10, square roots, cube roots', glyph: 'xⁿ',
  words: 'exponent power calculator square root cube root nth root squared cubed indices',
  options: [{ id: 'x', label: 'Number', type: 'number', default: 2 }, { id: 'n', label: 'Power (or which root)', type: 'number', default: 10 }],
  async run({ options: o }) {
    const x = num(o.x, 'the number'), n = num(o.n, 'the power');
    const rootN = n === 0 ? NaN : (x < 0 && Number.isInteger(n) && Math.abs(n) % 2 === 1) ? -((-x) ** (1 / n)) : x ** (1 / n);
    let p = x ** n, exact = null;
    if (Number.isInteger(x) && Number.isInteger(n) && n >= 0 && n <= 5000 && Math.abs(p) >= 2 ** 53) { const b = BigInt(x) ** BigInt(n); const s = b.toString(); exact = s.length > 400 ? `${s.length.toLocaleString()} digits, starting ${s.slice(0, 30)}…` : b.toLocaleString('en-GB'); }
    const sup = String(n).split('').map(c => SUP[c] || c).join('');
    return {
      headline: `${fmt(x)}${sup} = ${fmt(clean(p), 8)}`, value: exact && exact.length < 60 ? exact : String(clean(p)),
      rows: [...(exact ? [['Exactly', exact]] : []), [`${n === 2 ? 'Square' : n === 3 ? 'Cube' : `${fmt(n)}th`} root of ${fmt(x)}`, Number.isNaN(rootN) ? 'none in ordinary numbers' : fmt(clean(rootN), 8)],
        [`${fmt(x)} squared`, fmt(x * x, 8)], [`Square root of ${fmt(x)}`, x < 0 ? 'none in ordinary numbers' : fmt(clean(Math.sqrt(x)), 8)], [`${fmt(x)} cubed`, fmt(x ** 3, 8)], [`Cube root of ${fmt(x)}`, fmt(clean(Math.cbrt(x)), 8)]],
    };
  },
});

tool({
  id: 'calc-log', name: 'Work out a logarithm', help: 'log base 10, natural log and any other base', glyph: 'log',
  words: 'logarithm calculator log ln natural log base 2 base 10 antilog',
  options: [{ id: 'x', label: 'Number', type: 'number', default: 1000 }, { id: 'b', label: 'Base', type: 'number', default: 10, help: 'Use 2.718281828 for the natural log (ln).' }],
  async run({ options: o }) {
    const x = num(o.x, 'the number'), b = num(o.b, 'the base');
    if (x <= 0) throw new Error('Logarithms only work for numbers more than 0.');
    if (b <= 0 || b === 1) throw new Error('The base must be more than 0 and not 1.');
    const v = clean(Math.log(x) / Math.log(b));
    return { headline: `log${String(b).split('').map(c => ({ 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '.': '.' }[c] || c)).join('')}(${fmt(x)}) = ${fmt(v, 8)}`, value: String(v),
      sub: `${fmt(b)} to the power ${fmt(v, 8)} is ${fmt(x)}.`, rows: [['log₁₀ (common log)', fmt(clean(Math.log10(x)), 10)], ['ln (natural log)', fmt(clean(Math.log(x)), 10)], ['log₂', fmt(clean(Math.log2(x)), 10)]] };
  },
});

function bigInt(s, what) {
  const t = String(s ?? '').trim().replace(/[,\s_]/g, '').replace(/^−/, '-');
  if (!/^-?\d+$/.test(t)) throw new Error(`Type a whole number for ${what}.`);
  return BigInt(t);
}
tool({
  id: 'calc-mod', name: 'Find the remainder (modulo)', help: 'What is left over when you divide', glyph: 'mod',
  words: 'modulo calculator mod remainder integer division quotient divide',
  options: [{ id: 'a', label: 'Number', type: 'text', default: '17' }, { id: 'b', label: 'Divided by', type: 'text', default: '5' }],
  async run({ options: o }) {
    const a = bigInt(o.a, 'the number'), b = bigInt(o.b, 'what to divide by');
    if (b === 0n) throw new Error('You can’t divide by 0.');
    const q = a / b, r = a % b, m = ((r % b) + (b < 0n ? -b : b)) % (b < 0n ? -b : b);
    return { headline: `${a.toLocaleString('en-GB')} ÷ ${b.toLocaleString('en-GB')} = ${q.toLocaleString('en-GB')} remainder ${r.toLocaleString('en-GB')}`, value: r.toString(),
      rows: [['Whole times it goes in', q.toLocaleString('en-GB')], ['Remainder', r.toLocaleString('en-GB')], ['Always-positive remainder', m.toLocaleString('en-GB')], ['Check', `${q} × ${b} + ${r} = ${q * b + r}`]] };
  },
});

tool({
  id: 'calc-gcd', name: 'Find the highest common factor and lowest common multiple', help: 'HCF (GCD) and LCM of two or more numbers', glyph: 'HCF',
  words: 'gcd hcf lcm greatest common divisor highest common factor lowest least common multiple',
  verified: 'Tested: the common factor always divides every number, and the multiple is always divisible by each.',
  options: [{ id: 'nums', label: 'Your whole numbers', type: 'text', default: '12, 18, 30', help: 'Separate them with commas or spaces.' }],
  async run({ options: o }) {
    const xs = String(o.nums || '').split(/[\s,;]+/).filter(Boolean).map(s => { const v = bigInt(s, `“${s}”`); if (v <= 0n) throw new Error('Use whole numbers bigger than 0.'); if (v >= 2n ** 64n) throw new Error('One of the numbers is too big (more than 18 quintillion).'); return v; });
    if (xs.length < 2) throw new Error('Type at least two whole numbers.');
    const api = await core();
    let g = xs[0], l = xs[0], over = false;
    for (const x of xs.slice(1)) { g = api.gcd(g, x); if (!over) { const n = api.lcm(l, x); if (n === 0n) over = true; else l = n; } }
    const lcm = over ? xs.reduce((p, x) => { const gg = (function gcdB(a, b) { while (b) [a, b] = [b, a % b]; return a; })(p, x); return p / gg * x; }) : l;
    return { headline: `Highest common factor: ${g.toLocaleString('en-GB')}`, value: g.toString(),
      rows: [['Highest common factor (HCF, GCD)', g.toLocaleString('en-GB')], ['Lowest common multiple (LCM)', lcm.toLocaleString('en-GB')], ['Numbers', xs.map(x => x.toLocaleString('en-GB')).join(', ')]] };
  },
});

tool({
  id: 'calc-prime', name: 'Check if a number is prime', help: 'And break it into its prime factors', glyph: 'p',
  words: 'prime number checker is prime factorisation factorization factors composite miller rabin',
  verified: 'Tested: agrees with dividing by every smaller number, for every number up to 65,535 and many more.',
  options: [{ id: 'n', label: 'Whole number', type: 'text', default: '1001', help: 'Any whole number up to 18,446,744,073,709,551,615.' }],
  async run({ options: o }) {
    const n = bigInt(o.n, 'the number');
    if (n < 0n || n >= 2n ** 64n) throw new Error('Type a whole number from 0 up to 18,446,744,073,709,551,615.');
    const api = await core();
    const prime = !!api.isPrime(n);
    const rows = [];
    if (!prime && n > 3n) {
      const fs = []; let r = n;
      for (;;) {
        if (r === 1n) break;
        if (api.isPrime(r)) { fs.push(r); break; }
        const f = api.smallestFactor(r, 2000000n);
        if (f === 0n) { fs.push(`${r.toLocaleString('en-GB')} (two or more large primes)`); break; }
        fs.push(f); r /= f;
      }
      const grouped = []; for (const f of fs) { const last = grouped.at(-1); if (last && last[0] === f) last[1]++; else grouped.push([f, 1]); }
      rows.push(['Prime factors', grouped.map(([f, k]) => `${typeof f === 'bigint' ? f.toLocaleString('en-GB') : f}${k > 1 ? String(k).split('').map(c => SUP[c]).join('') : ''}`).join(' × ')]);
      if (typeof fs[0] === 'bigint') rows.push(['Smallest factor', fs[0].toLocaleString('en-GB')]);
    }
    let up = n + 1n; while (up < 2n ** 64n && !api.isPrime(up)) up++;
    let down = n - 1n; while (down >= 2n && !api.isPrime(down)) down--;
    if (down >= 2n) rows.push(['Prime just below', down.toLocaleString('en-GB')]);
    if (up < 2n ** 64n) rows.push(['Prime just above', up.toLocaleString('en-GB')]);
    const why = n < 2n ? `${n} is not prime. Primes start at 2.` : prime ? `${n.toLocaleString('en-GB')} is prime` : `${n.toLocaleString('en-GB')} is not prime`;
    return { headline: why, sub: prime ? 'It can only be divided evenly by 1 and itself.' : n >= 2n ? 'It can be divided evenly by other numbers.' : '', rows };
  },
});

tool({
  id: 'calc-factorial', name: 'Work out a factorial', help: '10! = 10 × 9 × … × 1, exactly, even for big numbers', glyph: 'n!',
  words: 'factorial calculator n! permutations big number exact',
  verified: 'Tested: n! is always exactly n times (n − 1)!, matches ordinary multiplication up to 20!, and ends in exactly the number of zeros the textbook formula gives.',
  options: [{ id: 'n', label: 'Whole number', type: 'number', default: 10, min: 0, max: 20000, step: 1 }],
  async run({ options: o }) {
    const n = num(o.n, 'the number');
    if (!Number.isInteger(n) || n < 0) throw new Error('Type a whole number that isn’t negative.');
    if (n > 20000) throw new Error('Choose a number up to 20,000. Bigger ones have too many digits to show.');
    const api = await core(), digits = api.factorialText(n), s = dec(digits), zeros = Number(api.bigTrailingZeros(digits));
    return { headline: s.length <= 24 ? `${n}! = ${BigInt(s).toLocaleString('en-GB')}` : `${n}! has ${s.length.toLocaleString('en-GB')} digits`, value: s.length <= 40 ? s : undefined,
      text: s.length > 40 ? s : undefined, rows: [['Number of digits', s.length.toLocaleString('en-GB')], ['Zeros at the end', zeros.toLocaleString('en-GB')], ['Starts with', s.slice(0, 20) + (s.length > 20 ? '…' : '')]] };
  },
});

tool({
  id: 'calc-quadratic', name: 'Solve a quadratic equation', help: 'ax² + bx + c = 0, with the steps', glyph: 'x²',
  words: 'quadratic equation solver formula roots discriminant ax2 bx c parabola vertex',
  options: [{ id: 'a', label: 'a (the number before x²)', type: 'number', default: 1 }, { id: 'b', label: 'b (the number before x)', type: 'number', default: -3 }, { id: 'c', label: 'c (the number on its own)', type: 'number', default: 2 }],
  async run({ options: o }) {
    const a = num(o.a, 'a'), b = num(o.b, 'b'), c = num(o.c, 'c');
    const co = v => Math.abs(v) === 1 ? (v < 0 ? '−' : '') : fmt(v);
    const eq = `${co(a)}x² ${b < 0 ? '−' : '+'} ${co(Math.abs(b))}x ${c < 0 ? '−' : '+'} ${fmt(Math.abs(c))} = 0`;
    if (a === 0) {
      if (b === 0) return { headline: c === 0 ? 'Every x works' : 'No x works', sub: 'With a and b both 0 there is no x to find.' };
      return { headline: `x = ${fmt(clean(-c / b), 8)}`, sub: 'With a = 0 this is a straight line, so there is one answer.', rows: [['Equation', `${fmt(b)}x + ${fmt(c)} = 0`]] };
    }
    const D = b * b - 4 * a * c;
    const vx = -b / (2 * a), vy = c - b * b / (4 * a);
    const rows = [['Equation', eq], ['Discriminant (b² − 4ac)', fmt(clean(D), 8)], ['Turning point (vertex)', `(${fmt(clean(vx), 6)}, ${fmt(clean(vy), 6)})`]];
    if (D > 0) {
      const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(D)); // stable form
      const r = [clean(q / a), clean(c / q)].sort((p, s) => p - s);
      return { headline: `x = ${fmt(r[0], 8)} or x = ${fmt(r[1], 8)}`, sub: 'Two answers.', rows: [...rows, ['Sum of answers', fmt(clean(-b / a), 8)], ['Product of answers', fmt(clean(c / a), 8)]] };
    }
    if (D === 0) return { headline: `x = ${fmt(clean(vx), 8)}`, sub: 'One answer (it touches the axis once).', rows };
    const re = clean(vx), im = clean(Math.sqrt(-D) / (2 * Math.abs(a)));
    return { headline: `No real answers`, sub: `In complex numbers: x = ${fmt(re, 6)} ± ${fmt(im, 6)}i`, rows };
  },
});

// ── Roman numerals (core) ──
tool({
  id: 'calc-roman', name: 'Change numbers to Roman numerals and back', help: 'MMXXVI = 2026, for clocks, films and buildings', glyph: 'XIV',
  words: 'roman numerals converter number to roman roman to number year mcm',
  verified: 'Checked for every number from 1 to 3999: it turns into Roman numerals and back to the same number.',
  fits: items => items.length === 1 && items[0].pasted && /^\s*[MDCLXVI]{2,15}\s*$/i.test(items[0].text || '') ? 80 : 0,
  title: () => 'Read this Roman numeral',
  options: [{ id: 'x', label: 'A number or Roman numeral', type: 'text', default: '2026', help: 'Numbers from 1 to 3999.' }],
  async run({ options: o, text }) {
    const api = await core();
    const src = (text && /^\s*[MDCLXVI]+\s*$/i.test(text) && o.x === '2026' ? text : o.x).trim().replace(/[,\s]/g, '');
    if (/^\d+$/.test(src)) {
      const n = Number(src);
      if (n < 1 || n > 3999) throw new Error('Roman numerals go from 1 to 3999. Type a number in that range.');
      const r = dec(api.toRoman(n));
      return { headline: `${n} = ${r}`, value: r, rows: breakdown(r) };
    }
    if (/^[a-z]+$/i.test(src)) {
      const n = api.fromRoman(enc(src));
      if (!n) throw new Error(`“${src.toUpperCase()}” isn’t a correctly written Roman numeral. Letters are M, D, C, L, X, V and I, biggest first (like MCMXC).`);
      return { headline: `${src.toUpperCase()} = ${n}`, value: String(n), rows: breakdown(src.toUpperCase()) };
    }
    throw new Error('Type a number like 2026, or a Roman numeral like MMXXVI.');
  },
});
function breakdown(r) {
  const parts = r.match(/CM|CD|XC|XL|IX|IV|M|D|C|L|X|V|I/g) || [];
  const v = { M: 1000, CM: 900, D: 500, CD: 400, C: 100, XC: 90, L: 50, XL: 40, X: 10, IX: 9, V: 5, IV: 4, I: 1 };
  return [['How it adds up', parts.map(p => `${p} (${v[p]})`).join(' + ')]];
}

// ── Numbers in words, and amounts for cheques (core) ──
async function words(nStr) {
  const api = await core();
  const t = String(nStr ?? '').trim().replace(/[,\s_£$€]/g, '').replace(/^−/, '-');
  const m = t.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) throw new Error('Type a number, like 1234 or 56.78.');
  const whole = BigInt(m[2]);
  if (whole >= 2n ** 64n) throw new Error('That number is too big. Type one below 18 quintillion.');
  let w = dec(api.numberWords(whole));
  if (m[3]) w += ' point ' + m[3].split('').map(d => dec(api.numberWords(BigInt(d)))).join(' ');
  return (m[1] && (whole > 0n || /[1-9]/.test(m[3] || '')) ? 'minus ' : '') + w;
}
const cap = s => s[0].toUpperCase() + s.slice(1);
tool({
  id: 'calc-words', name: 'Write a number in words', help: '1234 → one thousand, two hundred and thirty-four', glyph: 'one',
  words: 'number to words spell out number in words text english spelling',
  verified: 'Tested: the words only ever use letters, spaces, commas and hyphens.',
  fits: items => items.length === 1 && items[0].pasted && /^\s*-?[\d,]+(\.\d+)?\s*$/.test(items[0].text || '') ? 70 : 0,
  title: () => 'Write this number in words',
  options: [{ id: 'n', label: 'Number', type: 'text', default: '1234' }],
  async run({ options: o, text }) {
    const src = text && /^\s*-?[\d,]+(\.\d+)?\s*$/.test(text) && o.n === '1234' ? text : o.n;
    const w = await words(src);
    return { headline: cap(w), value: cap(w), rows: [['US style (no “and”)', cap(w.replace(/ and /g, ' '))]] };
  },
});

const CURRENCIES = { GBP: { big: ['pound', 'pounds'], small: ['penny', 'pence'], sym: '£', short: 'p' }, USD: { big: ['dollar', 'dollars'], small: ['cent', 'cents'], sym: '$' }, EUR: { big: ['euro', 'euros'], small: ['cent', 'cents'], sym: '€' } };
tool({
  id: 'calc-cheque', name: 'Write an amount in words for a cheque', help: '£1,234.56 → One thousand, two hundred and thirty-four pounds and 56p', glyph: '£', isNew: true,
  words: 'cheque check writer amount in words money spell out pounds pence dollars cents',
  options: [
    { id: 'amount', label: 'Amount', type: 'text', default: '1234.56' },
    { id: 'cur', label: 'Currency', type: 'select', default: 'GBP', choices: [{ value: 'GBP', label: 'Pounds (£)' }, { value: 'USD', label: 'Dollars ($)' }, { value: 'EUR', label: 'Euros (€)' }] },
  ],
  async run({ options: o }) {
    const c = CURRENCIES[o.cur];
    const t = String(o.amount ?? '').trim().replace(/[,\s£$€]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error('Type an amount like 1234.56 (no minus sign, at most 2 numbers after the point).');
    const [w, f = ''] = t.split('.');
    const pence = Number((f + '00').slice(0, 2));
    const big = await words(w);
    const bigW = `${cap(big)} ${BigInt(w) === 1n ? c.big[0] : c.big[1]}`;
    const smallW = pence ? `${await words(String(pence))} ${pence === 1 ? c.small[0] : c.small[1]}` : '';
    const line = pence ? `${bigW} and ${smallW}` : `${bigW} only`;
    const rows = [['In figures', `${c.sym}${BigInt(w).toLocaleString('en-GB')}.${String(pence).padStart(2, '0')}`]];
    if (c.short) rows.push(['Shorter cheque style', pence ? `${bigW} and ${pence}p` : `${bigW} only`]);
    rows.push(['American cheque style', `${cap(big.replace(/ and /g, ' ').replace(/,/g, ''))} and ${String(pence).padStart(2, '0')}/100 ${c.big[1]}`]);
    return { headline: line, value: line, sub: 'Draw a line through any space left on the cheque so nothing can be added.', rows };
  },
});

// ══ Dates and time ═══════════════════════════════════════════
// Day numbers come from the core: days since 1 March of year 0. 1 January 1970 is day 719468.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const EPOCH = 719468;
async function cal() {
  const api = await core();
  const c = {
    api,
    dn: (y, m, d) => api.daysFromCivil(y, m, d),
    ymd: n => { const p = api.civilFromDays(n); if (!p) throw new Error('That date is outside the years 1 to 9999.'); return [Math.floor(p / 10000), Math.floor(p / 100) % 100, p % 100]; },
    wd: n => api.weekday(n),
    dim: (y, m) => api.daysInMonth(y, m),
    parse(s, what = 'the date') {
      const m = String(s || '').match(/^(\d{1,4})-(\d{1,2})-(\d{1,2})/);
      if (!m) throw new Error(`Choose ${what}.`);
      const n = api.daysFromCivil(+m[1], +m[2], +m[3]);
      if (!n) throw new Error(`${cap(what)} doesn’t exist. Check the day and month.`);
      return n;
    },
    long(n) { const [y, m, d] = c.ymd(n); return `${DAYS[c.wd(n) - 1]} ${d} ${MONTHS[m - 1]} ${y}`; },
    short(n) { const [y, m, d] = c.ymd(n); return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`; },
    iso(n) { const [y, m, d] = c.ymd(n); return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`; },
    today() { const t = new Date(); return api.daysFromCivil(t.getFullYear(), t.getMonth() + 1, t.getDate()); },
    addMonths(n, k) {
      const [y, m, d] = c.ymd(n);
      const t = y * 12 + (m - 1) + k, ny = Math.floor(t / 12), nm = t - ny * 12 + 1;
      if (ny < 1 || ny > 9999) throw new Error('That goes past the years 1 to 9999.');
      return api.daysFromCivil(ny, nm, Math.min(d, api.daysInMonth(ny, nm)));
    },
    // whole years, months and days from a to b (a ≤ b), counting a month as "same day next month"
    ymdBetween(a, b) {
      let k = 0;
      const [ya, ma] = c.ymd(a), [yb, mb] = c.ymd(b);
      k = (yb - ya) * 12 + (mb - ma);
      while (k > 0 && c.addMonths(a, k) > b) k--;
      return [Math.floor(k / 12), k % 12, b - c.addMonths(a, k), k];
    },
    nth(y, m, wd, k) { const f = api.daysFromCivil(y, m, 1); return f + (wd - api.weekday(f) + 7) % 7 + 7 * (k - 1); },
    last(y, m, wd) { const l = api.daysFromCivil(y, m, api.daysInMonth(y, m)); return l - (api.weekday(l) - wd + 7) % 7; },
  };
  return c;
}
const ymdText = (y, m, d) => list([y && plural(y, 'year'), m && plural(m, 'month'), (d || (!y && !m)) && plural(d, 'day')].filter(Boolean));

// Public holidays, for counting working days
function holidays(c, region, y) {
  const s = new Set();
  if (region === 'none' || y < 1600) return s;
  const dn = (m, d) => c.dn(y, m, d);
  if (region === 'ew' || region === 'sc') {
    const subNY = n => c.wd(n) === 6 ? n + 2 : c.wd(n) === 7 ? n + 1 : n;
    const ny = dn(1, 1); s.add(subNY(ny));
    if (region === 'sc') { const j2 = dn(1, 2); s.add(c.wd(ny) >= 5 && c.wd(ny) <= 6 ? j2 + 2 : c.wd(j2) === 7 ? j2 + 1 : c.wd(j2) === 6 ? j2 + 2 : j2); }
    const e = c.api.easter(y); s.add(e - 2); if (region === 'ew') s.add(e + 1);
    s.add(c.nth(y, 5, 1, 1)); s.add(c.last(y, 5, 1));
    s.add(region === 'ew' ? c.last(y, 8, 1) : c.nth(y, 8, 1, 1));
    if (region === 'sc') { const sa = dn(11, 30); s.add(c.wd(sa) >= 6 ? sa + (8 - c.wd(sa)) : sa); }
    const xmas = dn(12, 25), w = c.wd(xmas);
    if (w <= 4) { s.add(xmas); s.add(xmas + 1); } else if (w === 5) { s.add(xmas); s.add(xmas + 3); } else if (w === 6) { s.add(xmas + 2); s.add(xmas + 3); } else { s.add(xmas + 1); s.add(xmas + 2); }
  } else if (region === 'us') {
    const obs = n => c.wd(n) === 6 ? n - 1 : c.wd(n) === 7 ? n + 1 : n;
    s.add(obs(dn(1, 1))); s.add(c.nth(y, 1, 1, 3)); s.add(c.nth(y, 2, 1, 3)); s.add(c.last(y, 5, 1));
    if (y >= 2021) s.add(obs(dn(6, 19)));
    s.add(obs(dn(7, 4))); s.add(c.nth(y, 9, 1, 1)); s.add(c.nth(y, 10, 1, 2)); s.add(obs(dn(11, 11))); s.add(c.nth(y, 11, 4, 4)); s.add(obs(dn(12, 25)));
  }
  return s;
}
const REGIONS = [{ value: 'none', label: 'Don’t count public holidays' }, { value: 'ew', label: 'Leave out bank holidays (England and Wales)' }, { value: 'sc', label: 'Leave out bank holidays (Scotland)' }, { value: 'us', label: 'Leave out federal holidays (USA)' }];
function workdays(c, a, b, region) { // Monday–Friday days in [a, b), minus public holidays
  let n = c.api.workingDays(a, b), hol = 0;
  if (region !== 'none' && b > a) {
    const [ya] = c.ymd(a), [yb] = c.ymd(b - 1);
    for (let y = ya; y <= yb; y++) for (const h of holidays(c, region, y)) if (h >= a && h < b && c.wd(h) <= 5) hol++;
  }
  return [n - hol, hol];
}
const DATE_VERIFIED = 'Proven: every date converts to a day count and back exactly, months have the right lengths, and leap years are always handled.';
const nextXmas = () => { const t = new Date(); const y = t.getMonth() === 11 && t.getDate() > 25 ? t.getFullYear() + 1 : t.getFullYear(); return `${y}-12-25`; };

tool({
  id: 'calc-date-diff', name: 'How many days between two dates', help: 'In years, months and days, and in working days', glyph: '↔',
  words: 'date difference calculator days between dates how long between duration count days weeks working days business days',
  verified: DATE_VERIFIED,
  options: [
    { id: 'a', label: 'From', type: 'date', default: todayISO() }, { id: 'b', label: 'To', type: 'date', default: nextXmas() },
    { id: 'incl', label: 'Count the last day too', type: 'check', default: false },
    { id: 'region', label: 'Working days', type: 'select', default: 'ew', choices: REGIONS },
  ],
  async run({ options: o }) {
    const c = await cal();
    let a = c.parse(o.a, 'the first date'), b = c.parse(o.b, 'the second date');
    const back = b < a; if (back) [a, b] = [b, a];
    const end = o.incl ? b + 1 : b, total = end - a;
    const [y, m, d] = c.ymdBetween(a, end);
    const [wk, hol] = workdays(c, a, end, o.region);
    return {
      headline: `${plural(total, 'day')}`, value: String(total), view: { type: 'number', unit: total === 1 ? 'day' : 'days' },
      sub: `${back ? 'Going back from' : 'From'} ${c.long(back ? b : a)} to ${c.long(back ? a : b)}${o.incl ? ', counting both days' : ''}.`,
      rows: [['In years, months and days', ymdText(y, m, d)], ['In weeks', `${plural(Math.floor(total / 7), 'week')}${total % 7 ? ` and ${plural(total % 7, 'day')}` : ''}`],
        ['Working days (Monday to Friday)', `${fmt(wk)}${hol ? ` (not counting ${plural(hol, 'holiday')})` : ''}`], ['Weekend days', fmt(total - c.api.workingDays(a, end))],
        ['In hours', fmt(total * 24)], ['In minutes', fmt(total * 1440)]],
    };
  },
});

tool({
  id: 'calc-date-add', name: 'Add or take away days from a date', help: 'What date is 90 days from today? Or 6 weeks ago?', glyph: '+30',
  words: 'date calculator add days subtract days from date plus weeks months years later earlier deadline due date',
  verified: DATE_VERIFIED,
  options: [
    { id: 'date', label: 'Starting date', type: 'date', default: todayISO() },
    { id: 'dir', label: 'Add or take away', type: 'choice', default: 'add', choices: [{ value: 'add', label: 'Add (later)' }, { value: 'sub', label: 'Take away (earlier)' }] },
    { id: 'n', label: 'How many', type: 'number', default: 90 },
    { id: 'unit', label: 'Of', type: 'select', default: 'days', choices: [{ value: 'days', label: 'Days' }, { value: 'work', label: 'Working days (Monday to Friday)' }, { value: 'weeks', label: 'Weeks' }, { value: 'months', label: 'Months' }, { value: 'years', label: 'Years' }] },
    { id: 'region', label: 'For working days', type: 'select', default: 'ew', choices: REGIONS },
  ],
  async run({ options: o }) {
    const c = await cal();
    const a = c.parse(o.date, 'the starting date');
    const k = num(o.n, 'how many');
    if (!Number.isInteger(k) || Math.abs(k) > 3_000_000) throw new Error('Type a whole number.');
    const s = o.dir === 'sub' ? -1 : 1;
    let r;
    if (o.unit === 'days') r = a + s * k;
    else if (o.unit === 'weeks') r = a + s * 7 * k;
    else if (o.unit === 'months') r = c.addMonths(a, s * k);
    else if (o.unit === 'years') r = c.addMonths(a, s * 12 * k);
    else {
      if (k > 50000) throw new Error('Choose up to 50,000 working days.');
      r = a; let left = k, hol = new Map();
      const isHol = n => { const [y] = c.ymd(n); if (!hol.has(y)) hol.set(y, holidays(c, o.region, y)); return hol.get(y).has(n); };
      while (left > 0) { r += s; if (c.wd(r) <= 5 && !isHol(r)) left--; }
    }
    if (r < 306 || r > 3652364) throw new Error('That goes past the years 1 to 9999.');
    const unitWord = { days: 'day', work: 'working day', weeks: 'week', months: 'month', years: 'year' }[o.unit];
    return { headline: c.long(r), value: c.iso(r), sub: `${plural(k, unitWord)} ${o.dir === 'sub' ? 'before' : 'after'} ${c.long(a)}.`,
      rows: [['Days apart', fmt(Math.abs(r - a))], ['From today', r === c.today() ? 'today' : `${plural(Math.abs(r - c.today()), 'day')} ${r > c.today() ? 'from now' : 'ago'}`]] };
  },
});

tool({
  id: 'calc-age', name: 'Work out an exact age', help: 'You are 72 years, 3 months and 8 days old. And when is the next birthday?', glyph: 'age',
  words: 'age calculator how old am i birthday date of birth years months days next birthday',
  verified: DATE_VERIFIED,
  options: [{ id: 'dob', label: 'Date of birth', type: 'date', default: '1954-09-01' }, { id: 'on', label: 'Age on', type: 'date', default: todayISO() }],
  async run({ options: o }) {
    const c = await cal();
    const b = c.parse(o.dob, 'the date of birth'), t = c.parse(o.on, 'the date');
    if (t < b) throw new Error('The date of birth is after the other date. Check both dates.');
    const [y, m, d] = c.ymdBetween(b, t);
    const [by, bm, bd] = c.ymd(b), [ty] = c.ymd(t);
    const bday = yy => { const dd = Math.min(bd, c.dim(yy, bm)); return c.dn(yy, bm, dd); }; // 29 Feb → 28 Feb
    let next = bday(ty); if (next <= t) next = bday(ty + 1);
    const nextAge = c.ymd(next)[0] - by;
    const today = next - t === 0;
    return {
      headline: `${y === 0 && m === 0 ? '' : ''}${ymdText(y, m, d)} old`, value: String(y), view: { type: 'number', unit: y === 1 ? 'year old' : 'years old' },
      sub: `Born on a ${DAYS[c.wd(b) - 1]}.`,
      rows: [['Next birthday', `${c.long(next)} (turning ${nextAge})`], ['Days until then', `${fmt(next - t)}`],
        ['Age in months', fmt(y * 12 + m)], ['Age in weeks', fmt(Math.floor((t - b) / 7))], ['Age in days', fmt(t - b)],
        ...(bm === 2 && bd === 29 ? [['Leap-day birthday', 'In other years we use 28 February']] : [])],
    };
  },
});

tool({
  id: 'calc-weekday', name: 'Find the day of the week for any date', help: 'What day was I born on? What day is Christmas?', glyph: 'Mon',
  words: 'day of the week calculator what day was date weekday birthday calendar',
  verified: DATE_VERIFIED,
  options: [{ id: 'date', label: 'Date', type: 'date', default: nextXmas() }],
  async run({ options: o }) {
    const c = await cal();
    const n = c.parse(o.date);
    const [y] = c.ymd(n), t = c.today();
    const leap = c.api.isLeap(y);
    return { headline: DAYS[c.wd(n) - 1], sub: c.long(n),
      rows: [['Day of the year', `${fmt(n - c.dn(y, 1, 1) + 1)} of ${leap ? 366 : 365}`], ['Week number', `Week ${c.api.isoWeek(n) % 100}`], ['Leap year', leap ? 'Yes' : 'No'],
        ['From today', n === t ? 'Today' : `${plural(Math.abs(n - t), 'day')} ${n > t ? 'from now' : 'ago'}`]] };
  },
});

tool({
  id: 'calc-week-number', name: 'Find the week number', help: 'Which week of the year is a date in?', glyph: 'W50',
  words: 'week number calculator iso week what week is it calendar week',
  verified: DATE_VERIFIED,
  options: [{ id: 'date', label: 'Date', type: 'date', default: todayISO() }],
  async run({ options: o }) {
    const c = await cal();
    const n = c.parse(o.date);
    const p = c.api.isoWeek(n), wy = Math.floor(p / 100), w = p % 100;
    const mon = n - c.wd(n) + 1;
    const weeksIn = c.api.isoWeek(c.dn(wy, 12, 28)) % 100;
    return { headline: `Week ${w}`, value: String(w), sub: `${c.long(n)} is in week ${w} of ${wy}.`,
      rows: [['Week starts', c.long(mon)], ['Week ends', c.long(mon + 6)], [`Weeks in ${wy}`, String(weeksIn)], ['Written as', `${wy}-W${pad(w)}-${c.wd(n)}`]] };
  },
});

function parseWhen(s) {
  const t = String(s || '').trim();
  if (!t) throw new Error('Type a date, a time, or a timestamp.');
  if (/^\d{9,13}(\.\d+)?$/.test(t)) { const v = Number(t); return v > 1e11 ? v : v * 1000; }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const ms = iso ? new Date(+iso[1], iso[2] - 1, +iso[3]).getTime() : Date.parse(t);
  if (Number.isNaN(ms)) throw new Error('We couldn’t read that date. Try a form like 2026-12-09 14:30 or 9 December 2026.');
  return ms;
}
tool({
  id: 'calc-iso-date', name: 'Show a date in ISO 8601 and other formats', help: 'For forms, spreadsheets and computers. Reads timestamps too', glyph: 'ISO',
  words: 'iso 8601 date format converter timestamp unix epoch utc rfc 2822 ordinal week date',
  options: [{ id: 'when', label: 'A date, time or timestamp', type: 'text', default: new Date().toISOString().slice(0, 16).replace('T', ' '), help: 'Like 2026-12-09 14:30, 9 December 2026, or 1765290000.' }],
  async run({ options: o }) {
    const ms = parseWhen(o.when);
    const dt = new Date(ms);
    if (Number.isNaN(dt.getTime())) throw new Error('That date is out of range.');
    const c = await cal();
    const n = c.dn(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const off = -dt.getTimezoneOffset();
    const local = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}${off === 0 ? 'Z' : `${off > 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`}`;
    const rows = [['ISO 8601 (your time)', local], ['ISO 8601 (UTC)', dt.toISOString().replace('.000Z', 'Z')], ['Date only', local.slice(0, 10)]];
    if (n) { const p = c.api.isoWeek(n); rows.push(['Week date', `${Math.floor(p / 100)}-W${pad(p % 100)}-${c.wd(n)}`], ['Day of the year', `${dt.getFullYear()}-${String(n - c.dn(dt.getFullYear(), 1, 1) + 1).padStart(3, '0')}`]); }
    rows.push(['Unix time (seconds)', String(Math.floor(ms / 1000))], ['Unix time (milliseconds)', String(ms)], ['Email style (RFC 2822)', dt.toUTCString().replace('GMT', '+0000')],
      ['In words', dt.toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })], ['US style', dt.toLocaleDateString('en-US')], ['UK style', dt.toLocaleDateString('en-GB')]);
    return { headline: local, value: local, rows };
  },
});

let rtfOnce; const RTF = () => rtfOnce ??= new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' }); // on first use: not at page load
function relative(ms, now = Date.now()) {
  const s = (ms - now) / 1000, a = Math.abs(s);
  const [v, u] = a < 60 ? [s, 'second'] : a < 3600 ? [s / 60, 'minute'] : a < 86400 ? [s / 3600, 'hour'] : a < 86400 * 7 ? [s / 86400, 'day'] : a < 86400 * 30.44 ? [s / 604800, 'week'] : a < 86400 * 365.25 ? [s / (86400 * 30.44), 'month'] : [s / (86400 * 365.25), 'year'];
  return RTF().format(Math.round(v), u);
}
tool({
  id: 'calc-relative-time', name: 'How long ago, or how long until?', help: 'Turns a date into “3 weeks ago” or “in 2 months”', glyph: 'ago',
  words: 'relative time ago from now time since time until how long ago elapsed',
  options: [{ id: 'when', label: 'Date and time', type: 'datetime', default: '2000-01-01T00:00' }],
  async run({ options: o }) {
    const ms = parseWhen(String(o.when).replace('T', ' '));
    const now = Date.now(), diff = Math.abs(now - ms);
    const c = await cal();
    const a = new Date(Math.min(ms, now)), b = new Date(Math.max(ms, now));
    const na = c.dn(a.getFullYear(), a.getMonth() + 1, a.getDate()), nb = c.dn(b.getFullYear(), b.getMonth() + 1, b.getDate());
    const [y, m, d] = na && nb ? c.ymdBetween(na, nb) : [0, 0, 0];
    return { headline: cap(relative(ms, now)), sub: ms < now ? 'That was in the past.' : 'That is still to come.',
      rows: [['Exactly', ymdText(y, m, d)], ['In days', fmt(Math.floor(diff / 864e5))], ['In hours', fmt(Math.floor(diff / 36e5))], ['In minutes', fmt(Math.floor(diff / 6e4))], ['In seconds', fmt(Math.floor(diff / 1000))]] };
  },
});

const hm = min => { const sign = min < 0 ? '−' : '', a = Math.abs(Math.round(min)); return `${sign}${Math.floor(a / 60)} h ${pad(a % 60)} min`; };
const minsOf = t => { const [h, m] = String(t || '').split(':').map(Number); if (!Number.isFinite(h) || !Number.isFinite(m)) return null; return h * 60 + m; };
tool({
  id: 'calc-duration', name: 'How long between two times', help: 'For timesheets and shifts, even past midnight', glyph: 'h:m',
  words: 'time duration calculator hours between times timesheet shift hours worked minutes clock in out',
  options: [
    { id: 'a', label: 'Start', type: 'time', default: '09:00' }, { id: 'b', label: 'Finish', type: 'time', default: '17:30' },
    { id: 'brk', label: 'Breaks', type: 'number', default: 30, unit: 'minutes' },
  ],
  async run({ options: o }) {
    const a = minsOf(o.a), b = minsOf(o.b);
    if (a == null || b == null) throw new Error('Choose a start and a finish time.');
    const brk = o.brk == null ? 0 : num(o.brk, 'the breaks');
    let span = b - a; const over = span < 0; if (over) span += 1440;
    const work = span - brk;
    if (work < 0) throw new Error('The breaks are longer than the time between start and finish.');
    return { headline: hm(work), value: fmt(work / 60, 2), sub: `${over ? 'Goes past midnight. ' : ''}That’s ${fmt(work / 60, 2)} hours as a decimal, for timesheets.`,
      rows: [['Start to finish', hm(span)], ['Breaks', `${fmt(brk)} min`], ['Time worked', hm(work)], ['In minutes', fmt(work)]] };
  },
});

function parseDur(s) {
  const t = s.trim().toLowerCase();
  let m;
  if ((m = t.match(/^(-?)(\d+):(\d{1,2})(?::(\d{1,2}))?$/))) return (m[1] ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60 + (+m[4] || 0));
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?|d|days?)/g;
  let total = 0, found = false, used = '';
  while ((m = re.exec(t))) { found = true; used += m[0]; const v = +m[1], u = m[2][0]; total += v * (u === 'd' ? 86400 : u === 'h' ? 3600 : u === 'm' ? 60 : 1); }
  if (found && t.replace(re, '').replace(/[\s,and]+/g, '') === '') return total;
  if (/^\d+(\.\d+)?$/.test(t)) return +t * 60;
  throw new Error(`We couldn’t read “${s.trim()}”. Write times like 1:30, 2h 15m or 45m.`);
}
const hms = sec => { const a = Math.round(Math.abs(sec)), h = Math.floor(a / 3600), m = Math.floor(a % 3600 / 60), s = a % 60; return `${sec < 0 ? '−' : ''}${h}:${pad(m)}${s ? ':' + pad(s) : ''}`; };
tool({
  id: 'calc-time-add', name: 'Add up hours and minutes', help: 'Total a list of times, like 1:30 + 2h 15m + 45m', glyph: 'Σh',
  words: 'add time calculator sum hours minutes total duration timesheet add up times',
  options: [{ id: 'list', label: 'Your times, one on each line', type: 'textarea', default: '1:30\n2h 15m\n45m', help: 'Write them like 1:30, 2h 15m, 45m or 90 (minutes).' }],
  async run({ options: o }) {
    const lines = String(o.list || '').split(/\n|\+|,/).filter(l => l.trim());
    if (!lines.length) throw new Error('Type some times, one on each line.');
    const total = lines.reduce((s, l) => s + parseDur(l), 0);
    return { headline: hms(total), value: hms(total), sub: `${plural(lines.length, 'time')} added up.`,
      rows: [['In hours and minutes', hm(total / 60)], ['In decimal hours', fmt(total / 3600, 3)], ['In minutes', fmt(total / 60, 2)], ['In days', fmt(total / 86400, 3)]] };
  },
});

tool({
  id: 'calc-working-days', name: 'Count working days', help: 'Monday to Friday between two dates, without bank holidays', glyph: 'M–F',
  words: 'working days calculator business days weekdays between dates bank holidays excluding weekends',
  verified: 'Proven: every date converts exactly and leap years are always handled. Checked: Easter falls on a Sunday in the right weeks for every year to 9999, and the fast count agrees with counting day by day.',
  options: [
    { id: 'a', label: 'From', type: 'date', default: todayISO() }, { id: 'b', label: 'To', type: 'date', default: nextXmas() },
    { id: 'region', label: 'Public holidays', type: 'select', default: 'ew', choices: REGIONS },
  ],
  async run({ options: o }) {
    const c = await cal();
    let a = c.parse(o.a, 'the first date'), b = c.parse(o.b, 'the second date');
    if (b < a) [a, b] = [b, a];
    const [n, hol] = workdays(c, a, b + 1, o.region);
    const rows = [['Weekdays (Monday to Friday)', fmt(c.api.workingDays(a, b + 1))], ['Weekend days', fmt(b + 1 - a - c.api.workingDays(a, b + 1))]];
    if (o.region !== 'none') {
      const names = []; const [ya] = c.ymd(a), [yb] = c.ymd(b);
      for (let y = ya; y <= yb && names.length < 30; y++) for (const h of [...holidays(c, o.region, y)].sort((p, q) => p - q)) if (h >= a && h <= b && c.wd(h) <= 5) names.push(c.short(h));
      rows.push(['Holidays left out', hol ? `${hol}: ${names.join(', ')}` : 'none']);
    }
    rows.push(['All days', fmt(b + 1 - a)]);
    return { headline: `${plural(n, 'working day')}`, value: String(n), sub: `From ${c.long(a)} to ${c.long(b)}, counting both.`, rows };
  },
});

// ── Live clocks and timers (small custom elements; they keep ticking between re-renders) ──
let actx;
const audio = () => { actx ??= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; };
function beep({ freq = 880, dur = 0.22, times = 3, gap = 0.12, vol = 0.35 } = {}) {
  try {
    const a = audio(); let t = a.currentTime + 0.03;
    for (let i = 0; i < times; i++) {
      const osc = a.createOscillator(), g = a.createGain();
      osc.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
      osc.connect(g).connect(a.destination); osc.start(t); osc.stop(t + dur + 0.02); t += dur + gap;
    }
  } catch { /* no sound on this device */ }
}
const btn = (act, label, primary = false) => `<button type="button" class="btn ${primary ? 'btn--primary' : 'btn--secondary'} btn--lg press" data-act="${act}">${label}</button>`;
const clockText = ms => { const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`; };
const define = (name, cls) => { if (typeof customElements !== 'undefined' && !customElements.get(name)) customElements.define(name, cls); };

class Ticker extends (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) {
  connectedCallback() { this.setup?.(); this.draw(); this.timer = setInterval(() => this.tick?.() ?? this.draw(), this.every || 250); this.addEventListener('click', this); }
  disconnectedCallback() { clearInterval(this.timer); this.removeEventListener('click', this); this.cleanup?.(); }
  handleEvent(e) { const b = e.target.closest('[data-act]'); if (b) { this.act(b.dataset.act); this.draw(); } }
}

// Stopwatch: keeps its time in a module variable so it survives a redraw.
const SW = { start: 0, acc: 0, laps: [] };
define('ch-stopwatch', class extends Ticker {
  setup() { this.every = 50; }
  get ms() { return SW.acc + (SW.start ? performance.now() - SW.start : 0); }
  act(a) {
    if (a === 'go') { if (SW.start) { SW.acc += performance.now() - SW.start; SW.start = 0; } else SW.start = performance.now(); }
    if (a === 'lap' && SW.start) SW.laps.unshift(this.ms);
    if (a === 'reset') { SW.start = 0; SW.acc = 0; SW.laps = []; }
  }
  draw() {
    const ms = this.ms, cs = Math.floor(ms / 10) % 100;
    const face = `${clockText(Math.floor(ms / 1000) * 1000)}.${pad(cs)}`;
    if (this.face && this.state === `${!!SW.start}${SW.laps.length}`) { this.face.textContent = face; return; }
    this.state = `${!!SW.start}${SW.laps.length}`;
    this.innerHTML = `<output role="timer" class="ui-display">${face}</output><div class="actions">${btn('go', SW.start ? 'Stop' : SW.acc ? 'Carry on' : 'Start', true)}${SW.start ? btn('lap', 'Lap') : ''}${!SW.start && SW.acc ? btn('reset', 'Reset') : ''}</div>
      ${SW.laps.length ? `<dl class="result-rows">${SW.laps.map((l, i) => `<div><dt>Lap ${SW.laps.length - i}</dt><dd>${clockText(Math.floor(l / 1000) * 1000)}.${pad(Math.floor(l / 10) % 100)}</dd></div>`).join('')}</dl>` : ''}`;
    this.face = this.querySelector('output');
  }
});
tool({
  id: 'calc-stopwatch', name: 'Use a stopwatch', help: 'Start, stop and lap times', glyph: '0:00',
  words: 'stopwatch timer lap time online stop watch',
  async run() { return { html: '<ch-stopwatch class="ui-stack ui-stack--center"></ch-stopwatch>' }; },
});

// Countdown timer
const TM = { key: '', end: 0, left: 0, done: false };
define('ch-timer', class extends Ticker {
  setup() { const total = +this.dataset.ms; if (TM.key !== this.dataset.ms) { Object.assign(TM, { key: this.dataset.ms, end: 0, left: total, done: false }); } }
  get left() { return TM.end ? Math.max(0, TM.end - Date.now()) : TM.left; }
  tick() { if (TM.end && this.left <= 0 && !TM.done) { TM.done = true; TM.left = 0; TM.end = 0; beep({ times: 6 }); } this.draw(); }
  act(a) {
    if (a === 'go') { if (TM.end) { TM.left = this.left; TM.end = 0; } else { audio(); TM.done = false; if (TM.left <= 0) TM.left = +this.dataset.ms; TM.end = Date.now() + TM.left; } }
    if (a === 'reset') { TM.end = 0; TM.left = +this.dataset.ms; TM.done = false; }
  }
  draw() {
    const face = clockText(Math.ceil(this.left / 1000) * 1000), st = `${!!TM.end}${TM.done}${TM.left === +this.dataset.ms}`;
    if (this.face && this.state === st) { this.face.textContent = face; return; }
    this.state = st;
    this.innerHTML = `<output role="timer" class="ui-display${TM.done ? ' ui-bad' : ''}">${face}</output>${TM.done ? '<p class="stage__msg">Time’s up</p>' : ''}
      <div class="actions">${btn('go', TM.end ? 'Pause' : TM.done ? 'Start again' : TM.left < +this.dataset.ms ? 'Carry on' : 'Start', true)}${!TM.end && TM.left !== +this.dataset.ms ? btn('reset', 'Reset') : ''}</div>`;
    this.face = this.querySelector('output');
  }
});
tool({
  id: 'calc-timer', name: 'Set a countdown timer', help: 'Beeps when the time is up. For cooking, medicines and breaks', glyph: '5:00',
  words: 'countdown timer kitchen timer alarm egg timer minutes seconds beep',
  options: [{ id: 'min', label: 'Minutes', type: 'number', default: 5, min: 0 }, { id: 'sec', label: 'Seconds', type: 'number', default: 0, min: 0, max: 59 }],
  async run({ options: o }) {
    const ms = ((o.min || 0) * 60 + (o.sec || 0)) * 1000;
    if (!(ms > 0)) throw new Error('Set a time of at least 1 second.');
    if (ms > 24 * 3600e3) throw new Error('Set a time up to 24 hours.');
    return { html: `<ch-timer class="ui-stack ui-stack--center" data-ms="${Math.round(ms)}"></ch-timer>`, sub: 'Keep this page open. It beeps when the time is up, so turn your sound on.' };
  },
});

// Pomodoro
const PO = { key: '', phase: 0, end: 0, left: 0 };
define('ch-pomodoro', class extends Ticker {
  setup() { if (PO.key !== this.dataset.key) Object.assign(PO, { key: this.dataset.key, phase: 0, end: 0, left: this.len(0) }); }
  get plan() { return this.dataset.key.split(',').map(Number); } // work, short, long, rounds
  len(p) { const [w, s, l, r] = this.plan; return (p % 2 === 0 ? w : (p + 1) % (2 * r) === 0 ? l : s) * 60000; }
  label(p) { const [, , , r] = this.plan; return p % 2 === 0 ? `Focus ${Math.floor(p / 2) % r + 1} of ${r}` : (p + 1) % (2 * r) === 0 ? 'Long break' : 'Short break'; }
  get left() { return PO.end ? Math.max(0, PO.end - Date.now()) : PO.left; }
  tick() { if (PO.end && this.left <= 0) { PO.phase++; PO.left = this.len(PO.phase); PO.end = Date.now() + PO.left; beep(PO.phase % 2 ? { freq: 660, times: 3 } : { freq: 990, times: 2 }); } this.draw(); }
  act(a) {
    if (a === 'go') { if (PO.end) { PO.left = this.left; PO.end = 0; } else { audio(); PO.end = Date.now() + PO.left; } }
    if (a === 'skip') { PO.phase++; PO.left = this.len(PO.phase); if (PO.end) PO.end = Date.now() + PO.left; }
    if (a === 'reset') Object.assign(PO, { phase: 0, end: 0, left: this.len(0) });
  }
  draw() {
    const face = clockText(Math.ceil(this.left / 1000) * 1000), st = `${!!PO.end}${PO.phase}`;
    if (this.face && this.state === st) { this.face.textContent = face; return; }
    this.state = st;
    this.innerHTML = `<p class="stage__msg">${this.label(PO.phase)}</p><output role="timer" class="ui-display">${face}</output>
      <div class="actions">${btn('go', PO.end ? 'Pause' : 'Start', true)}${btn('skip', 'Skip to next')}${btn('reset', 'Start over')}</div>`;
    this.face = this.querySelector('output');
  }
});
tool({
  id: 'calc-pomodoro', name: 'Work in focused bursts (Pomodoro timer)', help: '25 minutes of work, then a 5-minute break, with a gentle sound', glyph: '25',
  words: 'pomodoro timer focus study work break tomato productivity',
  options: [
    { id: 'w', label: 'Work for', type: 'number', default: 25, unit: 'minutes' }, { id: 's', label: 'Short break', type: 'number', default: 5, unit: 'minutes' },
    { id: 'l', label: 'Long break', type: 'number', default: 15, unit: 'minutes' }, { id: 'r', label: 'Work sessions before a long break', type: 'number', default: 4 },
  ],
  async run({ options: o }) {
    const v = [o.w, o.s, o.l, o.r].map((x, i) => { const n = num(x, ['the work time', 'the short break', 'the long break', 'the sessions'][i]); if (n <= 0 || n > 240) throw new Error('Use times from 1 to 240 minutes.'); return i === 3 ? Math.round(n) : n; });
    return { html: `<ch-pomodoro class="ui-stack ui-stack--center" data-key="${v.join(',')}"></ch-pomodoro>`, sub: 'Keep this page open. A sound plays when it is time to switch.' };
  },
});

// Countdown to a date
define('ch-countdown', class extends Ticker {
  setup() { this.every = 1000; }
  draw() {
    const left = +this.dataset.at - Date.now();
    const a = Math.max(0, Math.floor(left / 1000)), d = Math.floor(a / 86400), h = Math.floor(a % 86400 / 3600), m = Math.floor(a % 3600 / 60), s = a % 60;
    this.innerHTML = left <= 0 ? `<p class="stage__msg">It’s here</p>` : `<output role="timer" class="ui-display ui-display--sm">${d ? `${d}d ` : ''}${pad(h)}:${pad(m)}:${pad(s)}</output>
      <dl class="result-rows"><div><dt>Days</dt><dd>${fmt(d)}</dd></div><div><dt>Hours</dt><dd>${h}</dd></div><div><dt>Minutes</dt><dd>${m}</dd></div><div><dt>Seconds</dt><dd>${s}</dd></div></dl>`;
  }
});
tool({
  id: 'calc-countdown', name: 'Count down to a date', help: 'How long until Christmas, a holiday or a birthday', glyph: 'T−',
  words: 'countdown to date days until christmas birthday holiday event how many days left sleeps',
  options: [{ id: 'when', label: 'Count down to', type: 'datetime', default: `${nextXmas()}T00:00` }, { id: 'what', label: 'What is it? (optional)', type: 'text', default: 'Christmas Day' }],
  async run({ options: o }) {
    const at = parseWhen(String(o.when || '').replace('T', ' '));
    const t0 = new Date(), t1 = new Date(at);
    const days = Math.round((Date.UTC(t1.getFullYear(), t1.getMonth(), t1.getDate()) - Date.UTC(t0.getFullYear(), t0.getMonth(), t0.getDate())) / 864e5);
    const what = String(o.what || '').trim() || 'then';
    if (at <= Date.now()) return { headline: `${cap(what)} was ${relative(at)}`, sub: 'Choose a date in the future to count down to.' };
    return { headline: days === 0 ? `${cap(what)} is today` : `${plural(days, 'day')} until ${what}`, sub: `${days ? `That’s ${plural(days, 'sleep')}: ` : ''}${new Date(at).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })}.`, html: `<ch-countdown class="ui-stack ui-stack--center" data-at="${at}"></ch-countdown>` };
  },
});

// World clock
define('ch-worldclock', class extends Ticker {
  setup() { this.every = 1000; }
  draw() {
    const now = Date.now(), here = zoneOffset(hereZone(), now);
    const zones = JSON.parse(this.dataset.zones || '[]');
    this.innerHTML = `<div class="result-table"><table><thead><tr><th>Place</th><th>Time</th><th>Day</th><th>From here</th></tr></thead><tbody>${zones.map(([id, name]) => {
      const off = zoneOffset(id, now) - here, h = +new Intl.DateTimeFormat('en-GB', { timeZone: id, hour: 'numeric', hourCycle: 'h23' }).format(now);
      return `<tr><td>${name}${h >= 22 || h < 7 ? ' (night)' : ''}</td><td><strong class="ui-big">${clock(now, id)}</strong></td><td>${new Intl.DateTimeFormat('en-GB', { timeZone: id, weekday: 'short', day: 'numeric', month: 'short' }).format(now)}</td><td>${off === 0 ? 'same' : `${off > 0 ? '+' : '−'}${fmt(Math.abs(off) / 60, 2)} h`}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
});
const findZone = q => { const t = q.trim().toLowerCase(); if (!t) return null; return ZONES.find(([id, n]) => id !== 'local' && (n.toLowerCase().split(/ and |, | \(/).some(x => x === t) || n.toLowerCase().startsWith(t) || id.toLowerCase().endsWith('/' + t.replace(/ /g, '_')))) || null; };
tool({
  id: 'calc-world-clock', name: 'See the time around the world', help: 'Several cities at once, ticking live', glyph: 'TZ',
  words: 'world clock time zones cities current time abroad international family',
  options: [{ id: 'cities', label: 'Places', type: 'text', default: 'London, New York, Los Angeles, Dubai, Delhi, Tokyo, Sydney', help: 'Separate them with commas. Big cities only.' }],
  async run({ options: o }) {
    const names = String(o.cities || '').split(',').map(s => s.trim()).filter(Boolean);
    const zones = [], unknown = [];
    for (const n of names) { const z = findZone(n); if (z) zones.push([z[0], n.replace(/\b\w/g, c => c.toUpperCase())]); else unknown.push(n); }
    if (!zones.length) throw new Error('We don’t know those places. Try big cities like London, New York or Tokyo.');
    return { html: `<ch-worldclock data-zones='${JSON.stringify([[hereZone(), 'Here'], ...zones]).replace(/'/g, '&#39;').replace(/</g, '\\u003c')}'></ch-worldclock>`,
      sub: unknown.length ? `We don’t know ${list(unknown.map(u => `“${u}”`))} yet. Try the nearest big city.` : `Your computer is set to ${hereZone().replace(/_/g, ' ')} time.` };
  },
});

tool({
  id: 'calc-medicine', name: 'Plan medicine times', help: 'Every 4, 6 or 8 hours from a start time, as a simple list', glyph: 'Rx', isNew: true,
  words: 'medicine reminder times dose schedule every hours tablets pills dosage timetable carer',
  options: [
    { id: 'start', label: 'First dose at', type: 'time', default: '08:00' },
    { id: 'every', label: 'Then every', type: 'select', default: '6', choices: [2, 3, 4, 6, 8, 12, 24].map(h => ({ value: String(h), label: `${h} hours` })) },
    { id: 'doses', label: 'How many doses', type: 'number', default: 4, min: 1, max: 60 },
  ],
  async run({ options: o }) {
    const s = minsOf(o.start); if (s == null) throw new Error('Choose the time of the first dose.');
    const every = Number(o.every) * 60, n = num(o.doses, 'how many doses');
    if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error('Choose from 1 to 60 doses.');
    const dayWord = d => d === 0 ? 'First day' : d === 1 ? 'Next day' : `Day ${d + 1}`;
    const t12 = m => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}:${pad(mm)} ${h < 12 ? 'am' : 'pm'}`; };
    const rows = Array.from({ length: n }, (_, i) => { const m = s + i * every; return [`Dose ${i + 1}`, `${t12(m % 1440)} · ${dayWord(Math.floor(m / 1440))}`]; });
    const lastDay = Math.floor((s + (n - 1) * every) / 1440);
    const text = rows.map(([a, b]) => `${a}: ${b}`).join('\n');
    return { headline: `${plural(n, 'dose')}, every ${o.every} hours`, sub: `Always follow the instructions from your doctor or pharmacist${lastDay ? '' : ''}. Don’t take more than the label says in 24 hours.`, rows, text };
  },
});

// ══ Health ═══════════════════════════════════════════════════
// Heights and weights typed the way people say them: "5 ft 10", "178 cm", "11 st 4 lb", "72 kg".
function parseHeight(s) {
  const t = String(s || '').toLowerCase().replace(/,/g, '.').trim();
  let m;
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|')\s*(?:(\d+(?:\.\d+)?)\s*(?:in|inches|inch|"|'')?)?$/))) return (+m[1] * 12 + (+m[2] || 0)) * 0.0254;
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(cm|centimetres?|centimeters?)$/))) return +m[1] / 100;
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(m|metres?|meters?)$/))) return +m[1];
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(in|inches|inch|")$/))) return +m[1] * 0.0254;
  if ((m = t.match(/^(\d+(?:\.\d+)?)$/))) { const v = +m[1]; return v < 3 ? v : v < 8 ? v * 0.3048 : v < 100 ? v * 0.0254 : v / 100; }
  throw new Error('Write your height like 5 ft 10 in, or 178 cm.');
}
function parseWeight(s) {
  const t = String(s || '').toLowerCase().replace(/,/g, '.').trim();
  let m;
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(?:st|stone|stones)\s*(?:(\d+(?:\.\d+)?)\s*(?:lb|lbs|pounds?)?)?$/))) return (+m[1] * 14 + (+m[2] || 0)) * 0.45359237;
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|kilograms?)?$/))) return +m[1];
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|pounds?)$/))) return +m[1] * 0.45359237;
  throw new Error('Write your weight like 11 st 4 lb, 158 lb or 72 kg.');
}
const okHW = (h, w) => {
  if (!(h > 0.5 && h < 2.6)) throw new Error('That height looks wrong. Write it like 5 ft 10 in, or 178 cm.');
  if (!(w > 20 && w < 400)) throw new Error('That weight looks wrong. Write it like 11 st 4 lb, or 72 kg.');
};
const hwText = (h, w) => `${feetInches(h)} (${fmt(h * 100, 0)} cm), ${stoneLb(w)} (${fmt(w, 1)} kg)`;

tool({
  id: 'calc-bmi', name: 'Check your BMI', help: 'Body mass index from your height and weight, in plain words', glyph: 'BMI',
  words: 'bmi calculator body mass index healthy weight overweight obese underweight nhs who',
  options: [
    { id: 'h', label: 'Height', type: 'text', default: '5 ft 9 in', help: 'Like 5 ft 9 in, or 175 cm.' },
    { id: 'w', label: 'Weight', type: 'text', default: '12 st 0 lb', help: 'Like 12 st 0 lb, 168 lb, or 76 kg.' },
  ],
  async run({ options: o }) {
    const h = parseHeight(o.h), w = parseWeight(o.w); okHW(h, w);
    const bmi = w / (h * h);
    const band = bmi < 18.5 ? ['underweight', 'below the healthy range'] : bmi < 25 ? ['a healthy weight', 'in the healthy range'] : bmi < 30 ? ['overweight', 'above the healthy range'] : bmi < 40 ? ['obese', 'well above the healthy range'] : ['severely obese', 'far above the healthy range'];
    const lo = 18.5 * h * h, hi = 24.9 * h * h;
    return {
      headline: `Your BMI is ${fmt(bmi, 1)}`, value: fmt(bmi, 1), view: 'number',
      sub: `That counts as ${band[0]} (${band[1]}). BMI is only a rough guide: it can’t tell muscle from fat, and it doesn’t account for age, sex or build. Talk to your doctor or nurse if you are worried about your weight.`,
      rows: [['You', hwText(h, w)], ['Healthy weight for your height', `${stoneLb(lo)} to ${stoneLb(hi)} (${fmt(lo, 0)}–${fmt(hi, 0)} kg)`],
        ['Below 18.5', 'Underweight'], ['18.5 to 24.9', 'Healthy weight'], ['25 to 29.9', 'Overweight'], ['30 to 39.9', 'Obese'], ['40 or more', 'Severely obese'],
        ['Good to know', 'The NHS uses lower limits (23 and 27.5) for people of South Asian, Chinese, Black African or Caribbean background. It is not for children or pregnant women.']],
    };
  },
});

const ACTIVITY = [
  { value: '1.2', label: 'Little or no exercise' }, { value: '1.375', label: 'Light exercise 1–3 days a week' }, { value: '1.55', label: 'Moderate exercise 3–5 days a week' },
  { value: '1.725', label: 'Hard exercise 6–7 days a week' }, { value: '1.9', label: 'Very hard exercise or a physical job' }];
tool({
  id: 'calc-calories', name: 'How many calories do I need?', help: 'A daily estimate from your age, size and how active you are', glyph: 'kcal',
  words: 'calorie calculator daily calories tdee bmr mifflin st jeor energy needs diet lose weight maintain',
  options: [
    { id: 'sex', label: 'Sex', type: 'choice', default: 'f', choices: [{ value: 'f', label: 'Female' }, { value: 'm', label: 'Male' }] },
    { id: 'age', label: 'Age', type: 'number', default: 65, unit: 'years' },
    { id: 'h', label: 'Height', type: 'text', default: '5 ft 5 in' }, { id: 'w', label: 'Weight', type: 'text', default: '11 st 0 lb' },
    { id: 'act', label: 'How active are you?', type: 'select', default: '1.375', choices: ACTIVITY },
  ],
  verified: 'Tested on thousands of random examples: more weight or height always means more calories and more years fewer, the target to gain is always more than to stay the same, and the target to lose is never below the safe minimum (1,200 kcal for women, 1,500 for men).',
  async run({ options: o }) {
    const h = parseHeight(o.h), w = parseWeight(o.w); okHW(h, w);
    const age = num(o.age, 'your age'); if (age < 15 || age > 110) throw new Error('This works for ages 15 to 110.');
    const [tdee, lose, gain, bmr, kj] = unpack((await core()).caloriesAll(pack([o.sex === 'm' ? 1 : 0, w, h, age, Number(o.act)])));
    const r = x => `${fmt(x, 0)} kcal`; // already rounded to the nearest 10 by the core
    return { headline: `About ${r(tdee)} a day`, value: String(tdee),
      sub: 'To stay the same weight. This is an estimate (Mifflin-St Jeor); everyone is a little different. Ask your doctor before a big change to your diet.',
      rows: [['To stay the same weight', r(tdee)], ['To lose about 1 lb (0.5 kg) a week', r(lose)], ['To gain about 1 lb (0.5 kg) a week', r(gain)], ['Your body at rest uses', r(bmr)], ['In kilojoules', `${fmt(kj, 0)} kJ`]] };
  },
});

function parseClock(s, what) {
  const t = String(s || '').trim();
  let m;
  if ((m = t.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/))) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  if ((m = t.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/))) return +m[1] * 60 + +m[2];
  return parseDur(t) || (() => { throw new Error(`Write ${what} like 45:30 or 1:05:00.`); })();
}
const paceText = sec => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
tool({
  id: 'calc-pace', name: 'Work out walking or running pace', help: 'Minutes per mile or km, and speed, from a distance and time', glyph: 'pace',
  words: 'pace calculator running walking speed minutes per mile per km 5k 10k marathon parkrun',
  options: [
    { id: 'd', label: 'Distance', type: 'number', default: 5 },
    { id: 'u', label: 'In', type: 'choice', default: 'km', choices: [{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }] },
    { id: 't', label: 'Time taken', type: 'text', default: '35:00', help: 'Minutes and seconds (35:00), or hours too (1:05:00).' },
  ],
  async run({ options: o }) {
    const d = pos(o.d, 'the distance'), sec = parseClock(o.t, 'the time');
    if (!(sec > 0)) throw new Error('The time must be more than 0.');
    const km = o.u === 'km' ? d : d * 1.609344, perKm = sec / km, perMi = perKm * 1.609344, kmh = km / (sec / 3600);
    const kind = kmh < 6.5 ? 'a walking pace' : kmh < 8 ? 'a brisk walk or a jog' : 'a running pace';
    const pred = k => hms(perKm * k * (k > km ? (k / km) ** 0.06 : 1));
    return { headline: o.u === 'km' ? `${paceText(perKm)} per km` : `${paceText(perMi)} per mile`, value: o.u === 'km' ? paceText(perKm) : paceText(perMi), sub: `That’s ${kind}.`,
      rows: [['Pace per km', paceText(perKm)], ['Pace per mile', paceText(perMi)], ['Speed', `${fmt(kmh, 2)} km/h (${fmt(kmh / 1.609344, 2)} mph)`], ['5 km at this pace', pred(5)], ['10 km at this pace', pred(10)]] };
  },
});

tool({
  id: 'calc-water', name: 'How much water should I drink?', help: 'A rough daily guide, in glasses and litres', glyph: 'H₂O',
  words: 'water intake calculator hydration how much water drink daily glasses litres fluid',
  options: [
    { id: 'w', label: 'Weight', type: 'text', default: '11 st 0 lb' },
    { id: 'ex', label: 'Exercise a day', type: 'number', default: 30, unit: 'minutes' },
    { id: 'hot', label: 'It’s hot, or I sweat a lot', type: 'check', default: false },
  ],
  verified: 'Tested on thousands of random examples: the guide is always between 1.5 and 4.5 litres, and more weight, more exercise or a hot day never means less.',
  async run({ options: o }) {
    const w = parseWeight(o.w); if (!(w > 20 && w < 400)) throw new Error('That weight looks wrong. Write it like 11 st 0 lb, or 70 kg.');
    const ex = o.ex == null ? 0 : num(o.ex, 'the exercise');
    const [ml, glasses, mugs] = unpack((await core()).waterAll(pack([w, ex, o.hot ? 1 : 0])));
    return { headline: `About ${glasses} glasses a day`, value: `${fmt(ml / 1000, 1)} litres`,
      sub: 'Water, tea, coffee, milk and squash all count. The NHS suggests 6 to 8 glasses a day for most people. If your doctor has told you to limit fluids, follow their advice.',
      rows: [['In litres', `${fmt(ml / 1000, 1)} l`], ['In pints (UK)', fmt(ml / 568.26, 1)], ['Glasses (250 ml)', String(glasses)], ['Mugs (350 ml)', String(mugs)], ['Signs you need more', 'Feeling thirsty or light-headed, or dark yellow pee']] };
  },
});

tool({
  id: 'calc-blood-pressure', name: 'Understand a blood pressure reading', help: 'What 140 over 90 means, in plain words, and when to see a doctor', glyph: 'BP', isNew: true,
  words: 'blood pressure reading explainer chart systolic diastolic hypertension high low normal monitor nhs aha',
  options: [
    { id: 'sys', label: 'Top number (systolic)', type: 'number', default: 128, unit: 'mmHg' },
    { id: 'dia', label: 'Bottom number (diastolic)', type: 'number', default: 82, unit: 'mmHg' },
    { id: 'where', label: 'Where it was taken', type: 'choice', default: 'home', choices: [{ value: 'home', label: 'At home' }, { value: 'clinic', label: 'At the doctor’s or a pharmacy' }] },
  ],
  verified: 'Proven for every possible reading: each one falls in exactly one band of the NHS chart and of the American chart, a higher number never gives a better band, home readings are never judged less strictly, and an American “crisis” is always “very high” on the NHS chart.',
  async run({ options: o }) {
    const s = num(o.sys, 'the top number'), d = num(o.dia, 'the bottom number'), api = await core();
    // the core works in tenths of mmHg (128.5 → 1285), rounded down so every "x or higher" edge is the same as on the
    // number typed (119.96 stays below 120); anything far outside 0–1000 is simply out of range
    const tenths = x => x < 0 ? 0 : x > 100000 ? 1000000 : Math.floor(Math.round(x * 100) / 10);
    const S = tenths(s), D = tenths(d), home = o.where === 'home', problem = api.bpProblem(S, D);
    if (problem === 1) throw new Error('Those numbers look wrong. The top number is usually between 90 and 200, and the bottom one between 50 and 120.');
    if (problem === 2) throw new Error('The top number should be bigger than the bottom number. Check you have them the right way round.');
    const band = api.bpNhs(S, D, home);
    let nhs, what, advice;
    if (band === 4) {
      nhs = 'Very high';
      what = 'This is very high.';
      advice = 'Sit quietly for 5 minutes and measure again. If it is still this high, get medical advice today (call 111 in the UK). Call 999 (or 911 in the US) now if you also have chest pain, shortness of breath, back pain, numbness or weakness, a change in your eyesight, or trouble speaking.';
    } else if (band === 3) {
      nhs = 'High';
      what = 'This is high blood pressure.';
      advice = 'One high reading isn’t a diagnosis, but book an appointment with your GP or practice nurse to check it. High blood pressure usually has no symptoms, and treatment lowers the risk of a stroke or heart attack.';
    } else if (band === 2) {
      nhs = 'Slightly raised';
      what = 'This is a little higher than ideal.';
      advice = 'Not usually a worry on its own, but worth keeping an eye on. Less salt, more activity, less alcohol and not smoking all help. Mention it at your next check-up.';
    } else if (band === 1) {
      nhs = 'Healthy';
      what = 'This is a healthy reading.';
      advice = 'Keep checking it now and then, especially if you are over 40. The NHS suggests a check at least every 5 years.';
    } else {
      nhs = 'Low';
      what = 'This is low blood pressure.';
      advice = 'Low blood pressure is often fine. See your GP if you often feel dizzy or faint, feel sick, have blurred vision, or fall.';
    }
    const aha = ['Normal', 'Elevated', 'Stage 1 high blood pressure', 'Stage 2 high blood pressure', 'Hypertensive crisis'][api.bpAha(S, D)];
    return {
      headline: `${fmt(s)}/${fmt(d)}: ${nhs}`, sub: `${what} ${advice}`,
      rows: [['UK (NHS) category', nhs], ['US (American Heart Association) category', aha], ['Top number', 'The pressure when your heart beats'], ['Bottom number', 'The pressure between beats'],
        ['NHS guide (clinic)', 'Healthy 90/60 to 120/80 · High from 140/90'], ['NHS guide (home)', 'High from 135/85'],
        ['For a fair reading', 'Sit still for 5 minutes first, arm resting at heart height, no talking. Take 2 readings a minute apart.'],
        ['Please note', 'This explains a number; it doesn’t replace a doctor or nurse.']],
    };
  },
});

tool({
  id: 'calc-steps', name: 'Change steps to miles or km', help: 'How far is 10,000 steps for you?', glyph: 'steps',
  words: 'steps to distance calculator pedometer step counter miles km walking stride length',
  options: [
    { id: 'steps', label: 'Steps', type: 'number', default: 10000 },
    { id: 'h', label: 'Your height', type: 'text', default: '5 ft 6 in', help: 'We use it to guess how long your steps are.' },
  ],
  verified: 'Tested on thousands of random examples: more steps or a taller person never gives a shorter distance, miles and kilometres always agree, and “steps in a mile” is never more than half a step out.',
  async run({ options: o }) {
    const n = pos(o.steps, 'the steps'), h = parseHeight(o.h);
    if (!(h > 0.5 && h < 2.6)) throw new Error('That height looks wrong. Write it like 5 ft 6 in, or 168 cm.');
    const [stride, km, miles, perMile, perKm, minutes] = unpack((await core()).stepsAll(pack([n, h])));
    return { headline: `${fmt(n)} steps ≈ ${fmt(miles, 2)} miles`, value: `${fmt(km, 2)} km`, sub: 'A guess from your height. A pedometer or phone may count a little differently.',
      rows: [['In kilometres', fmt(km, 2)], ['In miles', fmt(miles, 2)], ['Each step (about)', `${fmt(stride * 100, 0)} cm (${fmt(stride / 0.0254, 0)} in)`], ['Steps in a mile', fmt(perMile)], ['Steps in a km', fmt(perKm)], ['Walking time (about)', hm(minutes)]] };
  },
});

// ══ Around the home ══════════════════════════════════════════
const CUR = { value: '£', label: 'Pounds (£)' }, CURS = [CUR, { value: '$', label: 'Dollars ($)' }, { value: '€', label: 'Euros (€)' }];
tool({
  id: 'calc-fuel', name: 'Work out the fuel cost of a trip', help: 'From miles per gallon and the price at the pump', glyph: 'mpg',
  words: 'fuel cost calculator petrol diesel trip cost journey mpg miles per gallon litres per 100 km car gas',
  options: [
    { id: 'dist', label: 'Distance', type: 'number', default: 100 },
    { id: 'du', label: 'In', type: 'choice', default: 'mi', choices: [{ value: 'mi', label: 'Miles' }, { value: 'km', label: 'Kilometres' }] },
    { id: 'eco', label: 'Fuel economy', type: 'number', default: 45 },
    { id: 'eu', label: 'Measured in', type: 'select', default: 'mpg', choices: [{ value: 'mpg', label: 'Miles per gallon (UK)' }, { value: 'mpgus', label: 'Miles per gallon (US)' }, { value: 'l100', label: 'Litres per 100 km' }, { value: 'kml', label: 'Km per litre' }] },
    { id: 'price', label: 'Fuel price', type: 'number', default: 1.40 },
    { id: 'pu', label: 'Price is per', type: 'choice', default: 'l', choices: [{ value: 'l', label: 'Litre' }, { value: 'galus', label: 'US gallon' }] },
    { id: 'cur', label: 'Currency', type: 'select', default: '£', choices: CURS },
    { id: 'ret', label: 'Return trip (there and back)', type: 'check', default: false },
    { id: 'people', label: 'Split between', type: 'number', default: 1, unit: 'people' },
  ],
  verified: 'Tested on thousands of random examples: a return trip is exactly twice as far, twice the distance costs exactly twice as much, and a thriftier car never uses more fuel.',
  async run({ options: o }) {
    const dist = pos(o.dist, 'the distance'), e = pos(o.eco, 'the fuel economy'), price = pos(o.price, 'the fuel price');
    const [km, litres, cost, perMile] = unpack((await core()).fuelAll(pack([dist, o.du === 'mi' ? 1 : 0, o.ret ? 1 : 0, e, { mpg: 0, mpgus: 1, l100: 2, kml: 3 }[o.eu] ?? 0, price, o.pu !== 'l' ? 1 : 0])));
    const people = Math.max(1, Math.round(o.people || 1));
    return { headline: `${money(cost, o.cur)} for ${o.ret ? 'the return trip' : 'the trip'}`, value: money(cost, o.cur),
      rows: [['Fuel used', `${fmt(litres, 1)} litres (${fmt(litres / 4.54609, 2)} UK gallons)`], ['Distance', `${fmt(km / 1.609344, 1)} miles (${fmt(km, 1)} km)`], ['Cost per mile', money(perMile, o.cur)],
        ...(people > 1 ? [['Each person pays', money(cost / people, o.cur)]] : [])] };
  },
});

tool({
  id: 'calc-electricity', name: 'What does an appliance cost to run?', help: 'Kettles, heaters, TVs: cost per hour, day and year', glyph: 'kWh',
  words: 'electricity cost calculator appliance running cost kwh watts energy bill kettle heater power usage',
  options: [
    { id: 'w', label: 'Power', type: 'number', default: 2000, unit: 'watts', help: 'On the label. Kettle about 3000 W, heater 2000 W, TV 100 W, fridge 150 W, LED bulb 8 W.' },
    { id: 'hrs', label: 'Used for', type: 'number', default: 3, unit: 'hours a day' },
    { id: 'rate', label: 'Price per unit (kWh)', type: 'number', default: 25, unit: 'pence or cents', help: 'On your bill. In the UK it is about 25p.' },
    { id: 'cur', label: 'Currency', type: 'select', default: '£', choices: CURS },
  ],
  verified: 'Tested on thousands of random examples: a year always costs 365 days, twelve months cost a year, and more watts, more hours or a dearer unit never cost less.',
  async run({ options: o }) {
    const w = pos(o.w, 'the power'), hrs = num(o.hrs, 'the hours'), pence = pos(o.rate, 'the price');
    if (hrs < 0 || hrs > 24) throw new Error('Use between 0 and 24 hours a day.');
    const [kwhDay, perHour, day, week, month, year] = unpack((await core()).electricityAll(pack([w, hrs, pence])));
    return { headline: `${money(year, o.cur)} a year`, value: money(day, o.cur) + ' a day',
      rows: [['Per hour', money(perHour, o.cur)], ['Per day', money(day, o.cur)], ['Per week', money(week, o.cur)], ['Per month (about)', money(month, o.cur)], ['Per year', money(year, o.cur)], ['Units used a day', `${fmt(kwhDay, 2)} kWh`]] };
  },
});

tool({
  id: 'calc-split-bill', name: 'Split the bill', help: 'Share a restaurant bill fairly, with a tip if you like', glyph: '÷',
  words: 'split the bill calculator share restaurant bill divide between friends per person tip',
  options: [
    { id: 'bill', label: 'Bill total', type: 'number', default: 86.40 }, { id: 'people', label: 'Number of people', type: 'number', default: 4 },
    { id: 'tip', label: 'Tip', type: 'number', default: 10, unit: '%' }, { id: 'cur', label: 'Currency', type: 'select', default: '£', choices: CURS },
    { id: 'round', label: 'Round each share up to a whole amount', type: 'check', default: false },
  ],
  verified: 'Worked out exactly, in pennies. Proven for every bill up to £42 million: nobody pays more than a penny more than anyone else, and split 3 or 4 ways the shares add up to exactly the total. Tested on thousands of random bills and groups: the shares always add up to exactly the total, to the penny.',
  async run({ options: o }) {
    const bill = pos(o.bill, 'the bill'), n = num(o.people, 'the number of people'), tip = o.tip == null ? 0 : num(o.tip, 'the tip');
    if (!Number.isInteger(n) || n < 1) throw new Error('Type a whole number of people.');
    if (n > 1e6) throw new Error('Use a million people or fewer.');
    if (tip < 0) throw new Error('The tip can’t be less than 0%.');
    if (tip > 1000) throw new Error('Use a tip of 1,000% or less.');
    if (bill > 1e10) throw new Error('The bill is too big for this calculator.');
    // exact pennies, and the tip in parts per million (12.5% → 125000), worked out in the core (pkg calc-money)
    const api = await core(), billC = await scaled(bill, 2, 'the bill'), ppm = await scaled(tip, 4, 'the tip'), N = BigInt(n);
    if (!billC) throw new Error('The bill must be at least one penny (or cent).');
    const total = api.moneyAddPercent(billC, ppm), extra = Number(api.moneySplitExtra(total, N));
    const big = api.moneySplitShare(total, N, 0n), small = api.moneySplitShare(total, N, N - 1n), each = api.moneyRoundUpShare(total, N, 100n);
    return { headline: `${money(o.round ? pounds(each) : Number(total) / n / 100, o.cur)} each`, value: money(pounds(o.round ? each : big), o.cur), view: { type: 'number', unit: 'each' },
      rows: [['Bill', money(pounds(billC), o.cur)], ['Tip', `${money(pounds(total - billC), o.cur)} (${fmt(tip)}%)`], ['Total to pay', money(pounds(total), o.cur)],
        ...(o.round ? [['Everyone pays', money(pounds(each), o.cur)], ['Collected', money(pounds(each * N), o.cur)], ['Left over for extra tip', money(pounds(each * N - total), o.cur)]]
          : extra ? [['To make it exact', `${extra} ${extra === 1 ? 'person pays' : 'people pay'} ${money(pounds(big), o.cur)}, the rest ${money(pounds(small), o.cur)}`]] : [])] };
  },
});

tool({
  id: 'calc-tip', name: 'Work out a tip', help: 'How much to leave at 10%, 12.5%, 15% or 20%', glyph: 'tip',
  words: 'tip calculator gratuity service charge restaurant how much to tip',
  options: [{ id: 'bill', label: 'Bill', type: 'number', default: 48.50 }, { id: 'pct', label: 'Tip', type: 'number', default: 12.5, unit: '%' }, { id: 'cur', label: 'Currency', type: 'select', default: '£', choices: CURS }],
  verified: 'Worked out exactly, in pennies. Tested on thousands of random bills: the tip is the exact tip rounded to the nearest penny (halves up), the bill plus the tip is always exactly the total, and a bigger percentage never gives a smaller tip.',
  async run({ options: o }) {
    const bill = pos(o.bill, 'the bill'), p = num(o.pct, 'the tip');
    if (p < 0) throw new Error('The tip can’t be less than 0%.');
    if (p > 1000) throw new Error('Use a tip of 1,000% or less.');
    if (bill > 1e10) throw new Error('The bill is too big for this calculator.');
    const api = await core(), billC = await scaled(bill, 2, 'the bill');
    if (!billC) throw new Error('The bill must be at least one penny (or cent).');
    // exact pennies, and the tip in parts per million (12.5% → 125000), worked out in the core (pkg calc-money)
    const line = async q => { const ppm = await scaled(q, 4, 'the tip'); return [pounds(api.moneyPercentOf(billC, ppm)), pounds(api.moneyAddPercent(billC, ppm))]; };
    const [t, total] = await line(p);
    const rows = [];
    for (const q of [10, 12.5, 15, 18, 20]) { const [tq, all] = await line(q); rows.push([`${q}%`, `${money(tq, o.cur)} tip · ${money(all, o.cur)} total`]); }
    return { headline: `Tip ${money(t, o.cur)}, total ${money(total, o.cur)}`, value: money(t, o.cur), view: { type: 'number', unit: 'tip' }, sub: 'Check the bill first: some restaurants already add a service charge.', rows };
  },
});

// [label, kind, size of one in ten-thousandths of a gram, millilitre, item or metre]
const SIZE_UNITS = { g: ['g', 'weight', 10000n], kg: ['kg', 'weight', 10000000n], oz: ['oz', 'weight', 283495n], lb: ['lb', 'weight', 4535920n], ml: ['ml', 'volume', 10000n], l: ['litres', 'volume', 10000000n], floz: ['fl oz (US)', 'volume', 295735n], each: ['items', 'count', 10000n], m: ['metres', 'length', 10000n], roll: ['sheets or rolls', 'count', 10000n] };
const SU = Object.entries(SIZE_UNITS).map(([value, [label]]) => ({ value, label }));
tool({
  id: 'calc-unit-price', name: 'Which is better value?', help: 'Compare two sizes or packs by the price per gram, litre or item', glyph: '£/g',
  words: 'unit price comparison calculator better value cheaper per kg per litre price per unit shopping supermarket compare',
  options: [
    { id: 'ap', label: 'First: price', type: 'number', default: 1.85 }, { id: 'as', label: 'First: size', type: 'number', default: 400 }, { id: 'au', label: 'First: measured in', type: 'select', default: 'g', choices: SU },
    { id: 'bp', label: 'Second: price', type: 'number', default: 3.20 }, { id: 'bs', label: 'Second: size', type: 'number', default: 750 }, { id: 'bu', label: 'Second: measured in', type: 'select', default: 'g', choices: SU },
    { id: 'cur', label: 'Currency', type: 'select', default: '£', choices: CURS },
  ],
  verified: 'Worked out exactly, in pennies, with no rounding before the comparison. Tested on thousands of random examples: the one it picks never has a higher price per kilo (or litre, or item), swapping the two swaps the answer, and two packs at twice the price count as the same value.',
  async run({ options: o }) {
    const A = SIZE_UNITS[o.au], B = SIZE_UNITS[o.bu];
    if (A[1] !== B[1]) throw new Error(`One is measured by ${A[1]} and the other by ${B[1]}. Choose the same kind of measure for both.`);
    const ap = pos(o.ap, 'the first price'), as = pos(o.as, 'the first size'), bp = pos(o.bp, 'the second price'), bs = pos(o.bs, 'the second size');
    if (Math.max(ap, bp) > 1e9 || Math.max(as, bs) > 1e9) throw new Error('Those numbers are too big for this calculator.');
    // exact: prices in ten-thousandths (139.9p → 13990), sizes in thousandths, compared by cross-multiplying in the core
    const api = await core();
    const pa = await scaled(ap, 4, 'the first price'), sa = await scaled(as, 3, 'the first size'), pb = await scaled(bp, 4, 'the second price'), sb = await scaled(bs, 3, 'the second size');
    if (!pa || !pb) throw new Error('A price must be more than 0.');
    if (!sa || !sb) throw new Error('A size must be more than 0.');
    const per = { weight: [1000n, 'kg'], volume: [1000n, 'litre'], count: [1n, 'item'], length: [1n, 'metre'] }[A[1]];
    const win = api.unitCompare(pa, sa, A[2], pb, sb, B[2]), save = Number(api.unitSaving(pa, sa, A[2], pb, sb, B[2])) / 1e7;
    return { headline: win === 0 ? 'They’re the same value' : `The ${win === 1 ? 'first' : 'second'} one is better value`, sub: win ? `It’s ${fmt(save, 1)}% cheaper for the same amount. Only buy the bigger one if you’ll use it all.` : '',
      rows: [[`First: price per ${per[1]}`, money(pounds(api.unitPricePer(pa, sa, A[2], per[0])), o.cur)], [`Second: price per ${per[1]}`, money(pounds(api.unitPricePer(pb, sb, B[2], per[0])), o.cur)]] };
  },
});

tool({
  id: 'calc-paint', name: 'How much paint or wallpaper do I need?', help: 'For a room, from its size, doors and windows', glyph: 'tin', isNew: true,
  words: 'paint calculator wallpaper calculator rolls litres tins room decorating walls emulsion how much paint',
  options: [
    { id: 'units', label: 'Measured in', type: 'choice', default: 'm', choices: [{ value: 'm', label: 'Metres' }, { value: 'ft', label: 'Feet' }] },
    { id: 'l', label: 'Room length', type: 'number', default: 4 }, { id: 'w', label: 'Room width', type: 'number', default: 3.5 }, { id: 'h', label: 'Wall height', type: 'number', default: 2.4 },
    { id: 'doors', label: 'Doors', type: 'number', default: 1 }, { id: 'windows', label: 'Windows', type: 'number', default: 1 },
    { id: 'coats', label: 'Coats of paint', type: 'number', default: 2 },
  ],
  verified: 'Tested on thousands of random rooms: the tins always hold enough paint without a spare tin, the wallpaper rolls always cover every strip with no roll too many, and more doors or windows never add wall.',
  async run({ options: o }) {
    const l = pos(o.l, 'the length'), w = pos(o.w, 'the width'), h = pos(o.h, 'the height');
    const doors = Math.max(0, Math.round(o.doors || 0)), wins = Math.max(0, Math.round(o.windows || 0)), coats = Math.max(1, Math.round(o.coats || 2));
    // 12 m² per litre a coat, plus 10%; tins of 5 l and 2.5 l; standard UK rolls of 10.05 m × 0.53 m
    const r = unpack((await core()).paintAll(pack([l, w, h, o.units === 'ft' ? 1 : 0, doors, wins, coats])));
    if (!r.length) throw new Error('Those sizes look too big for a room. Check the length, width, height, doors, windows and coats.');
    const [walls, litres, ceiling, halfUp, five, small, rolls] = r;
    const tins = small ? `${five ? `${five} × 5 l + ` : ''}1 × 2.5 l` : `${five} × 5 l`;
    return { headline: `About ${fmt(halfUp, 1)} litres of paint`, value: tins, sub: `For ${coats} coats on ${fmt(walls, 1)} m² of wall, with 10% extra. Check the tin: coverage varies.`,
      rows: [['Paint for the walls', `${fmt(litres, 1)} l (${tins})`], ['Paint for the ceiling too', `${fmt(ceiling, 1)} l more`], ['Wall area', `${fmt(walls, 1)} m² (${fmt(walls / 0.09290304, 0)} sq ft)`],
        ['Wallpaper instead', rolls === 0 ? 'The walls are too high for a standard roll' : `${rolls} rolls (standard 10 m × 53 cm), plus 1 or 2 for a pattern`]] };
  },
});

// ══ Random ═══════════════════════════════════════════════════
const again = (label = 'Do it again') => `<div class="actions"><button type="submit" class="btn btn--primary btn--lg press">${label}</button></div>`;
const rnd = (lo, hi) => lo + randomInt(hi - lo + 1); // inclusive, no bias
tool({
  id: 'calc-random-number', name: 'Pick a random number', help: 'Between any two numbers, for raffles and games', glyph: '?',
  words: 'random number generator rng pick number raffle lottery draw between',
  options: [{ id: 'lo', label: 'From', type: 'number', default: 1 }, { id: 'hi', label: 'To', type: 'number', default: 100 }, { id: 'n', label: 'How many', type: 'number', default: 1 }, { id: 'uniq', label: 'No repeats', type: 'check', default: true }],
  async run({ options: o }) {
    const lo = Math.ceil(num(o.lo, 'the lowest number')), hi = Math.floor(num(o.hi, 'the highest number')), n = Math.round(num(o.n, 'how many'));
    if (hi < lo) throw new Error('“To” must be bigger than “From”.');
    if (hi - lo >= 2 ** 32) throw new Error('Choose a range smaller than 4 billion.');
    if (n < 1 || n > 1000) throw new Error('Choose from 1 to 1,000 numbers.');
    if (o.uniq && n > hi - lo + 1) throw new Error(`There are only ${hi - lo + 1} numbers to pick from without repeats.`);
    const got = [], seen = new Set();
    while (got.length < n) { const x = rnd(lo, hi); if (o.uniq && seen.has(x)) continue; seen.add(x); got.push(x); }
    return { headline: n === 1 ? String(got[0]) : got.join(', '), value: got.join(', '), sub: `${n === 1 ? 'A random number' : `${n} random numbers`} from ${fmt(lo)} to ${fmt(hi)}.`, html: again('Pick again') };
  },
});

const PIPS = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
tool({
  id: 'calc-dice', name: 'Roll dice', help: 'One or more dice, any number of sides', glyph: '⚄',
  words: 'dice roller roll dice d6 d20 random board game die',
  options: [{ id: 'n', label: 'How many dice', type: 'number', default: 2 }, { id: 'sides', label: 'Sides on each', type: 'select', default: '6', choices: [4, 6, 8, 10, 12, 20, 100].map(s => ({ value: String(s), label: String(s) })) }],
  async run({ options: o }) {
    const n = Math.round(num(o.n, 'how many dice')), s = Number(o.sides);
    if (n < 1 || n > 50) throw new Error('Roll from 1 to 50 dice.');
    const r = Array.from({ length: n }, () => rnd(1, s)), total = r.reduce((a, b) => a + b, 0);
    const faces = s === 6 ? `<p aria-hidden="true" class="ui-display">${r.map(x => PIPS[x - 1]).join(' ')}</p>` : '';
    return { headline: n === 1 ? `You rolled ${r[0]}` : `Total ${total}`, sub: n > 1 ? `The dice show ${r.join(', ')}.` : '', html: faces + again('Roll again') };
  },
});

tool({
  id: 'calc-pick', name: 'Pick something at random from a list', help: 'Names out of a hat, who goes first, or shuffle a list', glyph: 'hat',
  words: 'random picker name picker pick from list random choice draw names hat shuffle list',
  options: [
    { id: 'items', label: 'Your list, one on each line', type: 'textarea', default: 'Anna\nBen\nCarol\nDavid' },
    { id: 'n', label: 'How many to pick', type: 'number', default: 1 }, { id: 'shuffle', label: 'Shuffle the whole list instead', type: 'check', default: false },
  ],
  async run({ options: o }) {
    const items = String(o.items || '').split(/\n|,/).map(s => s.trim()).filter(Boolean);
    if (items.length < 2) throw new Error('Put at least two things in the list.');
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    if (o.shuffle) return { headline: 'Shuffled', text: a.join('\n'), rows: a.map((x, i) => [String(i + 1), x]), html: again('Shuffle again') };
    const n = Math.max(1, Math.min(items.length, Math.round(o.n || 1)));
    return { headline: n === 1 ? a[0] : list(a.slice(0, n)), value: a.slice(0, n).join(', '), sub: `Picked from ${items.length} at random.`, html: again('Pick again') };
  },
});

const FIRST_F = 'Olivia Amelia Isla Ava Grace Emily Sophie Lily Ella Mia Charlotte Evie Ruby Freya Florence Alice Poppy Rosie Jessica Holly Margaret Susan Linda Patricia Barbara Elizabeth Jennifer Maria Sarah Karen Nancy Helen Ruth Anne Joan Jean Dorothy Valerie'.split(' ');
const FIRST_M = 'Oliver George Harry Noah Jack Leo Arthur Oscar Charlie Jacob Thomas Henry William Alfie James Edward Freddie Theo John Robert Michael David Richard Joseph Peter Paul Andrew Stephen Christopher Daniel Mark Anthony Brian Kenneth Alan Graham Ian Keith'.split(' ');
const LAST = 'Smith Jones Williams Taylor Brown Davies Evans Wilson Thomas Johnson Roberts Robinson Thompson Wright Walker White Edwards Hughes Green Hall Lewis Harris Clarke Patel Jackson Wood Turner Martin Cooper Hill Ward Morris Moore Clark Lee King Baker Harrison Morgan Allen James Scott Phillips Watson Davis Parker Price Bennett Young Griffiths Mitchell Kelly Cook Carter Richardson Bailey Collins Bell Shaw Murphy Miller Cox Richards Khan Marshall Anderson Simpson Ellis Adams Singh Begum Wilkinson Foster Chapman Powell Webb Rogers Gray Mason Ali Hunt Hussain Campbell Matthews Owen Palmer Holmes Mills Barnes Knight Lloyd Butler Russell Barker Fisher Stevens Jenkins Murray Dixon Harvey'.split(' ');
tool({
  id: 'calc-random-name', name: 'Make up a random name', help: 'For characters, examples and games', glyph: 'Ann',
  words: 'random name generator fake name character name made up name first last',
  options: [{ id: 'who', label: 'Names for', type: 'choice', default: 'any', choices: [{ value: 'any', label: 'Anyone' }, { value: 'f', label: 'Women' }, { value: 'm', label: 'Men' }] }, { id: 'n', label: 'How many', type: 'number', default: 5 }],
  async run({ options: o }) {
    const n = Math.max(1, Math.min(100, Math.round(o.n || 1)));
    const pool = o.who === 'f' ? FIRST_F : o.who === 'm' ? FIRST_M : [...FIRST_F, ...FIRST_M];
    const names = Array.from({ length: n }, () => `${pool[randomInt(pool.length)]} ${LAST[randomInt(LAST.length)]}`);
    return { headline: names[0], text: n > 1 ? names.join('\n') : undefined, sub: 'Made up from common first names and surnames.', html: again('More names') };
  },
});

function hsl(h, s, l) { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0), f(8), f(4)].map(x => Math.round(x * 255)); }
const hexOf = rgb => '#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
tool({
  id: 'calc-random-colour', name: 'Pick a random colour', help: 'With its hex and RGB codes, or a few that go together', glyph: '■',
  words: 'random colour color generator hex rgb hsl palette',
  options: [{ id: 'n', label: 'How many', type: 'number', default: 5 }, { id: 'style', label: 'Style', type: 'select', default: 'any', choices: [{ value: 'any', label: 'Anything' }, { value: 'soft', label: 'Soft pastels' }, { value: 'bold', label: 'Bright and bold' }, { value: 'dark', label: 'Dark' }] }],
  async run({ options: o }) {
    const n = Math.max(1, Math.min(12, Math.round(o.n || 1)));
    const base = randomInt(360);
    const cols = Array.from({ length: n }, (_, i) => {
      const h = o.style === 'any' ? randomInt(360) : (base + i * (360 / n) + randomInt(20)) % 360;
      const [s, l] = { any: [randomInt(101), randomInt(101)], soft: [55 + randomInt(30), 78 + randomInt(10)], bold: [80 + randomInt(21), 45 + randomInt(10)], dark: [40 + randomInt(40), 18 + randomInt(15)] }[o.style];
      const rgb = hsl(h, s, l); return { hex: hexOf(rgb), rgb, h, s, l };
    });
    const sw = `<div class="ui-grid" style="--min:6rem">${cols.map(c => `<div class="ui-swatch ui-swatch--wide" style="--swatch:${c.hex}" title="${c.hex}"></div>`).join('')}</div>`;
    return { headline: cols[0].hex, value: cols.map(c => c.hex).join(' '), rows: cols.map(c => [c.hex, `RGB ${c.rgb.join(', ')} · HSL ${Math.round(c.h)}°, ${c.s}%, ${c.l}%`]), html: sw + again('New colours') };
  },
});

tool({
  id: 'calc-coin', name: 'Flip a coin', help: 'Heads or tails, fairly', glyph: 'H/T',
  words: 'coin flip toss heads or tails random decide',
  options: [{ id: 'n', label: 'How many flips', type: 'number', default: 1 }],
  async run({ options: o }) {
    const n = Math.max(1, Math.min(1000, Math.round(o.n || 1)));
    const r = Array.from({ length: n }, () => randomInt(2) ? 'Heads' : 'Tails'), h = r.filter(x => x === 'Heads').length;
    return { headline: n === 1 ? r[0] : `${h} heads, ${n - h} tails`, sub: n > 1 && n <= 30 ? r.join(', ') : 'Uses your browser’s secure random numbers, so it is fair.', html: again('Flip again') };
  },
});

// ══ Simple sounds (Web Audio) ════════════════════════════════
// One sound at a time. The Play button lives in the result; changing a setting updates the sound as it plays.
const SND = { kind: '', node: null, gain: null, params: null, stopAt: 0 };
function stopSound() { try { SND.node?.stop?.(); SND.node?.disconnect?.(); SND.gain?.disconnect(); } catch {} clearInterval(SND.metro); Object.assign(SND, { kind: '', node: null, gain: null, metro: 0 }); }
function noiseBuffer(a, colour) {
  const len = a.sampleRate * 4, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (colour === 'white') d[i] = w * 0.5;
    else if (colour === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
    else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
  }
  return buf;
}
function applySound(kind, p) {
  const a = audio();
  if (SND.kind !== kind) { stopSound(); SND.kind = kind; SND.gain = a.createGain(); SND.gain.gain.value = 0; SND.gain.connect(a.destination); }
  const vol = Math.max(0, Math.min(1, p.vol / 100)) ** 2 * 0.6;
  if (kind === 'tone') {
    if (!SND.node || SND.node.type !== p.wave) { try { SND.node?.stop(); } catch {} SND.node = a.createOscillator(); SND.node.type = p.wave; SND.node.connect(SND.gain); SND.node.start(); }
    SND.node.frequency.setTargetAtTime(p.freq, a.currentTime, 0.02);
  }
  if (kind === 'noise' && (!SND.node || SND.params?.colour !== p.colour)) { try { SND.node?.stop(); } catch {} SND.node = a.createBufferSource(); SND.node.buffer = noiseBuffer(a, p.colour); SND.node.loop = true; SND.node.connect(SND.gain); SND.node.start(); }
  if (kind === 'metro') {
    SND.gain.gain.value = 1;
    if (!SND.metro) { SND.next = a.currentTime + 0.05; SND.beat = 0; SND.metro = setInterval(() => scheduleClicks(a), 25); }
  } else SND.gain.gain.setTargetAtTime(vol, a.currentTime, 0.05);
  SND.params = p;
}
function scheduleClicks(a) {
  const p = SND.params;
  while (SND.next < a.currentTime + 0.12) {
    const first = SND.beat % p.beats === 0, osc = a.createOscillator(), g = a.createGain(), t = SND.next, v = Math.max(0, Math.min(1, p.vol / 100)) ** 2;
    osc.frequency.value = first && p.beats > 1 ? 1500 : 1000; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(g).connect(SND.gain); osc.start(t); osc.stop(t + 0.06);
    const beat = SND.beat; setTimeout(() => document.querySelectorAll('ch-sound [data-beat]').forEach(el => { el.textContent = String(beat % p.beats + 1); el.classList.add('is-on'); setTimeout(() => el.classList.remove('is-on'), 120); }), Math.max(0, (t - a.currentTime) * 1000));
    SND.next += 60 / p.bpm; SND.beat++;
  }
}
define('ch-sound', class extends (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) {
  connectedCallback() {
    this.kind = this.dataset.kind; this.p = JSON.parse(this.dataset.p);
    if (SND.kind === this.kind) applySound(this.kind, this.p); // a setting changed while playing
    this.draw(); this.addEventListener('click', this);
  }
  disconnectedCallback() { this.removeEventListener('click', this); setTimeout(() => { if (!document.querySelector(`ch-sound[data-kind="${this.kind}"]`) && SND.kind === this.kind) stopSound(); }, 50); }
  handleEvent(e) { if (!e.target.closest('[data-act]')) return; if (SND.kind === this.kind) stopSound(); else applySound(this.kind, this.p); this.draw(); }
  draw() {
    const on = SND.kind === this.kind;
    this.innerHTML = `${this.kind === 'metro' ? `<output data-beat class="ui-display ui-beat">1</output>` : ''}<div class="actions">${btn('play', on ? 'Stop' : 'Play', true)}</div>${on ? '<p class="meta">Playing. Change the settings and the sound follows.</p>' : '<p class="meta">Start with your volume low.</p>'}`;
  }
});
tool({
  id: 'calc-tone', name: 'Play a tone', help: 'A steady note at any pitch, for tuning or testing speakers and hearing', glyph: '♪',
  words: 'tone generator frequency hz sine wave test tone tuning a440 speaker test hearing',
  options: [
    { id: 'freq', label: 'Pitch', type: 'number', default: 440, unit: 'Hz', help: '440 Hz is the A that orchestras tune to. People hear from about 20 to 15,000 Hz.' },
    { id: 'wave', label: 'Sound', type: 'select', default: 'sine', choices: [{ value: 'sine', label: 'Smooth (sine)' }, { value: 'triangle', label: 'Soft (triangle)' }, { value: 'square', label: 'Buzzy (square)' }, { value: 'sawtooth', label: 'Bright (sawtooth)' }] },
    { id: 'vol', label: 'Volume', type: 'range', default: 30, min: 0, max: 100, unit: '%' },
  ],
  async run({ options: o }) {
    const f = num(o.freq, 'the pitch'); if (f < 20 || f > 20000) throw new Error('Choose a pitch from 20 to 20,000 Hz.');
    const notes = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], k = Math.round(12 * Math.log2(f / 440)) + 57;
    return { headline: `${fmt(f, 1)} Hz`, sub: `Closest note: ${notes[((k % 12) + 12) % 12]}${Math.floor(k / 12)}.`, html: `<ch-sound class="ui-stack ui-stack--center" data-kind="tone" data-p='${JSON.stringify({ freq: f, wave: o.wave, vol: o.vol ?? 30 })}'></ch-sound>` };
  },
});
tool({
  id: 'calc-noise', name: 'Play white, pink or brown noise', help: 'A steady sound to help you sleep, focus or mask tinnitus', glyph: '≈',
  words: 'white noise pink noise brown noise generator sleep focus tinnitus relax background sound',
  options: [
    { id: 'colour', label: 'Kind of noise', type: 'choice', default: 'pink', choices: [{ value: 'white', label: 'White', help: 'Bright hiss, like a radio between stations' }, { value: 'pink', label: 'Pink', help: 'Softer, like steady rain' }, { value: 'brown', label: 'Brown', help: 'Deep rumble, like a waterfall' }] },
    { id: 'vol', label: 'Volume', type: 'range', default: 40, min: 0, max: 100, unit: '%' },
  ],
  async run({ options: o }) {
    return { headline: `${cap(o.colour)} noise`, html: `<ch-sound class="ui-stack ui-stack--center" data-kind="noise" data-p='${JSON.stringify({ colour: o.colour, vol: o.vol ?? 40 })}'></ch-sound>`, sub: 'It keeps playing while this page is open.' };
  },
});
tool({
  id: 'calc-metronome', name: 'Use a metronome', help: 'A steady click for music practice, any speed', glyph: '♩=',
  words: 'metronome bpm beats per minute tempo click music practice',
  options: [
    { id: 'bpm', label: 'Speed', type: 'number', default: 100, unit: 'beats per minute' },
    { id: 'beats', label: 'Beats in a bar', type: 'select', default: '4', choices: [1, 2, 3, 4, 6].map(b => ({ value: String(b), label: b === 1 ? 'No accent' : String(b) })) },
    { id: 'vol', label: 'Volume', type: 'range', default: 60, min: 0, max: 100, unit: '%' },
  ],
  async run({ options: o }) {
    const bpm = num(o.bpm, 'the speed'); if (bpm < 20 || bpm > 300) throw new Error('Choose a speed from 20 to 300 beats per minute.');
    const name = bpm < 60 ? 'Largo (slow)' : bpm < 76 ? 'Adagio (slow)' : bpm < 108 ? 'Andante to moderato (walking pace)' : bpm < 120 ? 'Allegretto (quite fast)' : bpm < 168 ? 'Allegro (fast)' : 'Presto (very fast)';
    return { headline: `${fmt(bpm)} beats per minute`, sub: name, html: `<ch-sound class="ui-stack ui-stack--center" data-kind="metro" data-p='${JSON.stringify({ bpm, beats: Number(o.beats), vol: o.vol ?? 60 })}'></ch-sound>` };
  },
});
