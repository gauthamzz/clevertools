// Curated, checked text for the pages people search for most (seo/tools/<cat>.json), plus the parts every page shares:
// the visible breadcrumb, the plain footer, related links, hub guides and reference tables made from the tools' own numbers.
// Rule: every fact here must be true of the tool's real code or a real run. No filler.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { esc, sentence } from './page.mjs';

export function loadCurated(SEO, JOBS) {
  const dir = join(SEO, 'tools'), out = { hubs: {}, tools: {} };
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (d.hub) out.hubs[f.replace(/\.json$/, '')] = d.hub;
    for (const [id, t] of Object.entries(d.tools || {})) {
      if (!JOBS.has(id)) throw new Error(`seo/tools/${f}: no tool called ${id}`);
      if (out.tools[id]) throw new Error(`seo/tools/${f}: ${id} is curated twice`);
      out.tools[id] = t;
    }
  }
  return out;
}

// ── Breadcrumb (visible; the JSON-LD BreadcrumbList uses the same names and addresses) ──
export const crumbsHtml = list => `<ol>${list.map(([name, p], i) => i === list.length - 1
  ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${p}">${esc(name)}</a></li>`).join('')}</ol>`;

// ── Footer: the 11 kinds of tools, All tools and Help. Not a keyword footer: /all-tools/ lists every tool ──
export const footerHtml = (kit, paths) => `<footer class="site-foot"><div class="site-foot__brand"><a class="logo" href="/"><img class="logo__mark" src="/design/brand/app-icon.png" alt="" width="40" height="40" loading="lazy"><span class="logo__word">CleverTools</span></a><p class="meta">Free tools that work in your web browser. Your files are not uploaded.</p></div><nav class="site-foot__col" aria-label="Kinds of tools"><h2 class="site-foot__head">Kinds of tools</h2><ul>${kit.cats.map(([k, c]) => `<li><a href="${paths.hub(k)}">${esc(c.name)}</a></li>`).join('')}</ul></nav><nav class="site-foot__col" aria-label="CleverTools"><h2 class="site-foot__head">CleverTools</h2><ul><li><a href="/all-tools/">All tools</a></li><li><a href="/help/">Help</a></li><li><a href="/about/">About</a></li><li><a href="/how-we-check-the-tools/">How we check the tools</a></li><li><a href="/how-your-files-stay-private/">How your files stay private</a></li><li><a href="/clevertools-or-an-online-converter/">CleverTools or an online converter?</a></li></ul></nav></footer>`;

// ── Related tools: curated first, then the opposite task, then tools that share search words ──
const wordSet = j => new Set(String(j.words || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['and', 'the', 'for', 'convert', 'converter', 'tool', 'make', 'maker', 'online', 'free'].includes(w)));
export function relatedTools(j, { all, shown, cur, slugs, curatedIds = new Set(), max = 5 }) {
  const skip = new Set([j.id, ...shown]), out = [];
  const add = id => { if (id && !skip.has(id) && !out.includes(id) && all.some(x => x.id === id)) out.push(id); };
  for (const id of cur?.related || []) add(id);
  const m = (slugs[j.id] || '').match(/\/(.+)-to-(.+)$/);
  if (m) for (const [id, p] of Object.entries(slugs)) if (p.endsWith(`/${m[2]}-to-${m[1]}`)) add(id);
  const mine = wordSet(j);
  const scored = all.filter(x => !skip.has(x.id)).map(x => { const w = wordSet(x); let n = 0; for (const k of w) if (mine.has(k)) n++; return [n / Math.sqrt((w.size || 1) * (mine.size || 1)), x]; })
    .filter(([s]) => s > 0.12).sort((a, b) => b[0] - a[0] || (a[1].cat === j.cat ? -1 : 1));
  for (const [, x] of scored) { if (out.length >= max) break; add(x.id); }
  // still short: more from the same kind, the most-used first (popular, then curated)
  const rank = x => (x.popular ? 2 : 0) + (curatedIds.has(x.id) ? 1 : 0);
  for (const x of all.filter(x => x.cat === j.cat).sort((a, b) => rank(b) - rank(a))) { if (out.length >= max) break; add(x.id); }
  return out.slice(0, max);
}

// ── Reference tables, computed from the same numbers the tools use (app/jobs/calc.js) ──
const KG = { lb: 0.45359237, st: 6.35029318 }, M = { in: 0.0254, ft: 0.3048, mi: 1609.344 };
const r1 = x => (Math.round(x * 10) / 10).toLocaleString('en-GB');
const r0 = x => Math.round(x).toLocaleString('en-GB');
const stLb = kg => { let lb = kg / KG.lb, st = Math.floor(lb / 14), r = Math.round(lb - st * 14); if (r >= 14) { st++; r -= 14; } return `${st} st ${r} lb`; };
function foods(ROOT) { // grams in one US cup, read from the tool itself so the table can never disagree with it
  const src = readFileSync(join(ROOT, 'app', 'jobs', 'calc.js'), 'utf8'), m = src.match(/const FOODS = (\{[\s\S]*?\});/);
  return m ? Function(`return ${m[1]}`)() : {};
}
export const TABLES = {
  'calc-bmi': () => ({
    caption: 'Healthy weight range for your height (BMI 18.5 to 24.9)', head: ['Height', 'Healthy weight (stone)', 'Healthy weight (kg)'],
    rows: Array.from({ length: 16 }, (_, i) => 60 + i).map(inch => { const h = inch * M.in, lo = 18.5 * h * h, hi = 24.9 * h * h;
      return [`${Math.floor(inch / 12)} ft ${inch % 12} in (${r0(h * 100)} cm)`, `${stLb(lo)} to ${stLb(hi)}`, `${r0(lo)} to ${r0(hi)} kg`]; }),
  }),
  'calc-weight': () => ({
    caption: 'Stone to kilos and pounds', head: ['Stone', 'Pounds', 'Kilos'],
    rows: Array.from({ length: 15 }, (_, i) => 7 + i).map(st => [`${st} st`, `${st * 14} lb`, `${r1(st * KG.st)} kg`]),
  }),
  'calc-temp': () => ({
    caption: 'Everyday temperatures in Celsius and Fahrenheit', head: ['Celsius', 'Fahrenheit', 'What it is like'],
    rows: [[-10, 'A very cold winter night'], [0, 'Water freezes'], [10, 'A cool spring day'], [20, 'A comfortable room'], [30, 'A hot summer day'], [37, 'Normal body temperature (about)'], [38, 'A fever starts (NHS guide)'], [100, 'Water boils'], [180, 'A moderate oven'], [220, 'A hot oven']]
      .map(([c, w]) => [`${r1(c)} °C`, `${r1(c * 9 / 5 + 32)} °F`, w]),
  }),
  'calc-length': () => ({
    caption: 'Miles to kilometres', head: ['Miles', 'Kilometres'],
    rows: [1, 2, 3, 5, 6.2, 10, 13.1, 20, 26.2, 50, 100].map(mi => [`${r1(mi)} mi`, `${r1(mi * M.mi / 1000)} km`]),
  }),
  'calc-cooking': ({ ROOT }) => {
    const F = foods(ROOT), cup = 236.588;
    return { caption: 'Grams in one US cup, half a cup and one tablespoon', head: ['Ingredient', '1 cup', '½ cup', '1 tablespoon'],
      rows: Object.values(F).map(f => [f.label, `${r0(f.g)} g`, `${r0(f.g / 2)} g`, `${r0(f.g * 14.787 / cup)} g`]) };
  },
};
export const tableHtml = (t, labelId) => `<div class="seo__table"><table aria-labelledby="${labelId}"><thead><tr>${t.head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((c, i) => i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;

// ── The curated part of a tool page (above "How to"): what it does, good to know, a table, real questions ──
export function curatedTop(j, cur, ctx) {
  if (!cur) return '';
  let h = '';
  const notes = (cur.notes || []).map(sentence);
  if (cur.answer || notes.length) h += `<section class="seo" aria-labelledby="seo-about"><h2 id="seo-about">${esc(cur.aboutTitle || 'Good to know')}</h2>${cur.answer ? `<p>${esc(cur.answer)}</p>` : ''}${notes.length ? `<ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</section>`;
  const t = TABLES[j.id]?.(ctx);
  if (t) h += `<section class="seo" aria-labelledby="seo-table"><h2 id="seo-table">${esc(cur.tableTitle || t.caption)}</h2>${tableHtml(t, 'seo-table')}</section>`;
  return h;
}
export function curatedQuestions(cur) {
  const qs = cur?.questions || [];
  if (!qs.length) return '';
  return `<section class="seo" aria-labelledby="seo-questions"><h2 id="seo-questions">Questions people ask</h2>${qs.map(q => `<div class="seo__q"><h3>${esc(q.q)}</h3><p>${esc(q.a)}</p></div>`).join('')}</section>`;
}
export const relatedHtml = (ids, { JOBS, curated, paths, row }) => !ids.length ? '' : row
  // The store look's own list rows (app/store.js row()): icon, name, one line, Open, the same as "More in…" on the page
  ? `<section class="seo seo--related" aria-labelledby="seo-related"><div class="ssec__head"><h2 class="ssec__title" id="seo-related">Related tools</h2></div><ul class="slist" role="list">${ids.map(id => { const x = JOBS.get(id), c = curated.tools[id];
      const help = c?.hubLine ? sentence(c.hubLine) : typeof x.help === 'string' ? sentence(x.help) : '';
      return `<li>${help ? row(x, help.replace(/\.$/, '')) : row(x)}</li>`; }).join('')}</ul></section>`
  :
  `<section class="seo" aria-labelledby="seo-related"><h2 id="seo-related">Related tools</h2><ul>${ids.map(id => { const x = JOBS.get(id), c = curated.tools[id];
    const help = c?.hubLine ? sentence(c.hubLine) : typeof x.help === 'string' ? sentence(x.help) : '';
    return `<li><a href="${paths.tool(id)}">${esc(c?.query || x.name.replace(/\?$/, ''))}</a>${help ? `<span class="seo__sub"><span class="seo__sep">: </span>${esc(help)}</span>` : ''}</li>`; }).join('')}</ul></section>`;

// ── Hub guide: "Which one do I need?" with the main tasks linked by the words people search for ──
export function hubGuide(cat, hub, { JOBS, curated, paths }) {
  if (!hub?.intro) return '';
  const top = (hub.top || []).filter(id => JOBS.has(id));
  return `<section class="seo" aria-labelledby="seo-hub"><h2 id="seo-hub">${esc(hub.question || 'Which one do I need?')}</h2>${[].concat(hub.intro).map(p => `<p>${esc(p)}</p>`).join('')}${top.length ? `<ul>${top.map(id => { const c = curated.tools[id], x = JOBS.get(id);
    return `<li><a href="${paths.tool(id)}">${esc(c?.query || x.name)}</a>${c?.hubLine ? `: ${esc(c.hubLine)}` : ''}</li>`; }).join('')}</ul>` : ''}</section>`
    + (hub.questions?.length ? `<section class="seo" aria-labelledby="seo-hub-q"><h2 id="seo-hub-q">Questions people ask</h2>${hub.questions.map(q => `<div class="seo__q"><h3>${esc(q.q)}</h3><p>${esc(q.a)}</p></div>`).join('')}</section>` : '');
}
