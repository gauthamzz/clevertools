// Programmatic families (research/seo.md section 4) that pass the bar: each page has a chart or table that is true only
// for it, worked out at build time from the tool's own numbers, plus checked words. Nothing here is filler.
//   4.1 unit pairs: seo/families/units.json + the unit table U in app/jobs/calc.js (the converter's own factors)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { esc, sentence } from './page.mjs';

// The converter's own unit table, read from the tool file so a chart can never disagree with the tool
function units(ROOT) {
  const src = readFileSync(join(ROOT, 'app', 'jobs', 'calc.js'), 'utf8'), m = src.match(/\nconst U = (\{[\s\S]*?\n\});/);
  if (!m) throw new Error('app/jobs/calc.js: the unit table (const U = {…}) was not found. Update seo/lib/families.mjs.');
  return Function(`return ${m[1]}`)();
}
// Same maths as convert() in app/jobs/calc.js
const convert = (U, kind, x, from, to) => {
  if (kind === 'temperature') { const c = from === 'c' ? x : from === 'f' ? (x - 32) * 5 / 9 : x - 273.15; return to === 'c' ? c : to === 'f' ? c * 9 / 5 + 32 : c + 273.15; }
  const us = U[kind].units; return x * us[from].f / us[to].f;
};
const num = (x, dp) => x.toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: 0 }).replace(/^-/, '−');
const SYM = { c: '°C', f: '°F', st: 'st', kg: 'kg', lb: 'lb', g: 'g', oz: 'oz', cm: 'cm', in: 'in', m: 'm', ft: 'ft', km: 'km', mi: 'miles', l: 'litres', pt: 'UK pints', ptus: 'US pints', gal: 'UK gallons', galus: 'US gallons', kmh: 'km/h', mph: 'mph', m2: 'm²', ft2: 'sq ft', acre: 'acres', ha: 'hectares', GB: 'GB', MB: 'MB', MiB: 'MiB' };
const withUnit = (x, u, dp) => `${num(x, dp)} ${SYM[u] || u}`.replace(/ (°[CF])$/, ' $1');
const stLb = kg => { let lb = kg / 0.45359237, st = Math.floor(lb / 14), r = Math.round(lb - st * 14); if (r >= 14) { st++; r -= 14; } return `${st} st ${r} lb`; };
const KIND = { weight: 'weight', length: 'length', temperature: 'temperature', volume: 'liquid', speed: 'speed', area: 'area', data: 'file size' };
const label = (U, kind, u) => U[kind].units[u].label.replace(/\s*\(.*\)$/, '');

// The number each pair's converter starts with: an everyday amount, so the first answer people see is a useful one
const START = { st: 11, kg: 70, lb: 150, g: 100, oz: 8, cm: 30, in: 12, m: 2, km: 10, mi: 10, c: 20, f: 68, l: 2, pt: 1, gal: 1, kmh: 100, mph: 30, m2: 20, ft2: 100, acre: 1, ha: 1, GB: 1, MB: 1500 };
export function unitFamily({ ROOT, SEO, JOBS, paths }) {
  const file = join(SEO, 'families', 'units.json');
  if (!existsSync(file)) return [];
  const U = units(ROOT), defs = JSON.parse(readFileSync(file, 'utf8')).pairs, out = [];
  const hub = paths.hub('calc');
  for (const [slug, d] of Object.entries(defs)) {
    if (!JOBS.has(d.tool)) throw new Error(`seo/families/units.json ${slug}: no tool ${d.tool}`);
    const us = U[d.kind]?.units;
    if (!us?.[d.from] || !us?.[d.to]) throw new Error(`seo/families/units.json ${slug}: the converter has no ${d.kind} unit ${d.from} or ${d.to}`);
    const path = `${hub}${slug}/`, one = convert(U, d.kind, 1, d.from, d.to), back = convert(U, d.kind, 1, d.to, d.from);
    const A = label(U, d.kind, d.from), B = label(U, d.kind, d.to), tool = JOBS.get(d.tool);
    // the chart
    let head, rows;
    if (d.height) {
      head = ['Height', 'Centimetres', 'Metres'];
      rows = []; for (let i = 54; i <= 80; i++) { const cm = convert(U, 'length', i, 'in', 'cm'); rows.push([`${Math.floor(i / 12)} ft ${i % 12} in`, `${num(cm, 1)} cm`, `${num(cm / 100, 2)} m`]); }
    } else {
      head = [A, B];
      if (d.stLb) head.push('Stone and pounds');
      if (d.extra) head.push(label(U, d.kind, d.extra));
      if (d.also) head.push(label(U, d.kind, d.also));
      if (d.also2) head.push(label(U, d.kind, d.also2));
      rows = d.values.map(v => {
        const y = convert(U, d.kind, v, d.from, d.to), r = [withUnit(v, d.from, 4), withUnit(y, d.to, d.dp)];
        if (d.stLb) r.push(stLb(convert(U, d.kind, v, d.from, 'kg')));
        if (d.extra) r.push(withUnit(convert(U, d.kind, v, d.from, d.extra), d.extra, d.dp));
        if (d.also) r.push(withUnit(convert(U, d.kind, v, d.from, d.also), d.also, d.dp));
        if (d.also2) r.push(withUnit(convert(U, d.kind, v, d.from, d.also2), d.also2, d.dp));
        return r;
      });
    }
    const rule = d.kind === 'temperature'
      ? (d.from === 'c' ? 'Multiply by 9, divide by 5, then add 32. So 180 °C is 180 × 9 ÷ 5 + 32 = 356 °F.' : 'Take away 32, multiply by 5, then divide by 9.')
      : d.height ? `Multiply the feet by 30.48 and the inches by 2.54, then add them.`
      : `Multiply the number of ${U[d.kind].units[d.from].many || U[d.kind].units[d.from].one + 's'} by ${num(one, 6)}. To go back, multiply by ${num(back, 6)}.`;
    const answer = d.height ? '1 foot is exactly 30.48 cm, and 1 inch is exactly 2.54 cm.'
      : d.kind === 'temperature' ? `0 °C is 32 °F, and 100 °C is 212 °F.`
      : `1 ${U[d.kind].units[d.from].one} is ${num(one, one < 0.01 ? 6 : 4)} ${one === 1 ? U[d.kind].units[d.to].one : U[d.kind].units[d.to].many || U[d.kind].units[d.to].one + 's'}.`;
    const sibs = Object.entries(defs).filter(([s, x]) => s !== slug && x.kind === d.kind).map(([s, x]) => [s, x]);
    const qs = (d.questions || []).map(q => `<div class="seo__q"><h3>${esc(q.q)}</h3><p>${esc(q.a)}</p></div>`).join('');
    // The page IS the converter, set to this pair (app/paths.js presets): the answer box is at the top, the chart below it
    const set = d.height ? { from: 'in', to: 'cm', value: 69 } : { from: d.from, to: d.to, value: d.value ?? START[d.from] ?? 1 };
    const sub = d.sub || (d.height ? 'Type a height in inches (5 ft 9 in is 69) to see it in centimetres, and in feet and inches'
      : `Type a number of ${A.toLowerCase()} to see it in ${B.toLowerCase()}, and in every other unit`);
    const body = `<section class="seo" aria-labelledby="f-answer"><h2 id="f-answer">${esc(d.short ? `${d.short[0].toUpperCase()}${d.short.slice(1)}: the quick answer` : 'The quick answer')}</h2>`
      + `<p>${esc(answer)} ${esc(sentence(d.why))}</p></section>`
      + `<section class="seo" aria-labelledby="f-table"><h2 id="f-table">${esc(`${d.h1} chart`)}</h2><div class="seo__table"><table aria-labelledby="f-table"><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div></section>`
      + `<section class="seo" aria-labelledby="f-how"><h2 id="f-how">How to change ${esc(d.short)}</h2><p>${esc(rule)}</p><p>${esc(sentence(d.tip))}</p><p>For a number that isn’t in the chart, type it into the box at the top of this page. To change between other units, use the full <a href="${paths.tool(d.tool)}">${KIND[d.kind]} converter</a>.</p></section>`
      + (qs ? `<section class="seo" aria-labelledby="f-q"><h2 id="f-q">Questions people ask</h2>${qs}</section>` : '')
      + (sibs.length ? `<section class="seo" aria-labelledby="f-more"><h2 id="f-more">More ${esc(d.kind === 'data' ? 'file size' : d.kind)} charts</h2><ul>${sibs.map(([s, x]) => `<li><a href="${hub}${s}/">${esc(x.h1)}</a>: ${esc(x.description.split('. ')[0].replace(/\.$/, ''))}</li>`).join('')}<li><a href="${paths.tool('calc-units')}">Convert any unit</a>: length, weight, temperature, speed, area, volume and file sizes</li></ul></section>` : '')
;
    out.push({ slug, path, def: d, body, title: `${d.title} | CleverTools`, description: d.description, h1: d.h1, tool: d.tool, kind: d.kind, cat: 'calc',
      preset: { tool: d.tool, set, name: d.h1, sub } });
  }
  return out;
}
