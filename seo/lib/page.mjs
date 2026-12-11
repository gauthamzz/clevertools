// Static markup for built pages. It must match what app/app.js renders (card(), thumb(), renderChrome(), renderHome(), renderTool()),
// so the app can take the page over with no visible change. If app.js changes those, change these too (the audit's JS mode catches drift).
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (id, extra = '') => `<svg class="icon"${extra}><use href="#${id}"/></svg>`;
export const pick = v => { if (typeof v !== 'function') return v ?? ''; try { return v([]) ?? ''; } catch { return ''; } };
export const sentence = s => { s = String(s || '').trim(); if (!s) return ''; s = s[0].toUpperCase() + s.slice(1); return /[.!?…][”’")]?$/.test(s) ? s : `${s}.`; };

export function makeKit({ ROOT, CATS, JOBS, paths }) {
  const thumbs = new Set();
  for (const j of JOBS.values()) if (existsSync(join(ROOT, 'app', 'thumbs', `${j.id}.webp`))) thumbs.add(j.id);
  const catAvatar = c => `<span class="guide__avatar" style="--c:${c.color}" aria-hidden="true">${icon(c.icon)}</span>`;
  function thumb(j) {
    const c = CATS[j.cat];
    const art = j.draw ? `<svg viewBox="0 0 160 90" aria-hidden="true"><use href="#${j.draw}"/></svg>`
      : `<span class="thumb__glyph" aria-hidden="true">${esc(j.glyph || j.name.split(/\s+/).map(w => w[0]).join('').slice(0, 3))}</span>`;
    const pic = thumbs.has(j.id) ? `<img class="thumb__pic" src="/app/thumbs/${esc(j.id)}.webp" width="640" height="360" loading="lazy" decoding="async" alt="">` : '';
    return `<div class="thumb" style="--c:${c.color}">${art}${pic}<span class="thumb__time">${esc(j.time)}</span></div>`;
  }
  function card(j, { inCat = false } = {}) {
    const c = CATS[j.cat];
    const meta = inCat ? pick(j.help) : `${c.name} · ${pick(j.help)}`;
    return `<a class="card press" href="${paths.tool(j.id)}" data-tool="${j.id}" style="--c:${c.color}">${thumb(j)}<span class="card__body"><span class="card__dot" aria-hidden="true">${icon(c.icon)}</span><span><span class="card__title">${esc(j.name)}</span><span class="card__meta">${esc(meta)}</span></span></span></a>`;
  }
  const all = [...JOBS.values()];
  const counts = {}; for (const j of all) counts[j.cat] = (counts[j.cat] || 0) + 1;
  const cats = Object.entries(CATS).filter(([k]) => counts[k]);
  const chipbar = active => [['all', { name: 'All' }], ...cats].map(([k, c]) => `<li><button class="chip press" data-chip="${k}" aria-pressed="${active === k}">${esc(c.short || c.name)}</button></li>`).join('');
  const guideCats = active => cats.map(([k, c]) => `<li><a class="guide__item press" href="${paths.hub(k)}" data-chip="${k}"${active === k ? ' aria-current="page"' : ''}>${catAvatar(c)}<span>${esc(c.name)}</span><span class="guide__count">${counts[k]}</span></a></li>`).join('');
  const seeAll = (k, n) => `<a class="btn btn--tonal btn--sm press see-all" href="${paths.hub(k)}" data-chip="${k}">See all ${n}${icon('i-go')}</a>`;
  function shelves() {
    return cats.map(([k, c]) => {
      const list = all.filter(j => j.cat === k);
      const picks = [...list.filter(j => j.popular), ...list.filter(j => !j.popular)].slice(0, 5);
      return `<section><div class="shelf__head"><h2 class="shelf__title">${catAvatar(c)}${esc(c.name)}</h2>${seeAll(k, list.length)}</div><ul class="grid grid--row">${picks.map(j => `<li>${card(j, { inCat: true })}</li>`).join('')}</ul></section>`;
    }).join('');
  }
  const byline = j => j.time === 'Instant' ? 'Instant' : `About ${String(j.time).toLowerCase().replace(/(\d+) (sec|min)\b/, (_, n, u) => `${n} ${u === 'sec' ? 'second' : 'minute'}${n === '1' ? '' : 's'}`)}`;
  function about(j) {
    const h = pick(j.help);
    return `<p class="about__top">${esc(h)}${/[.!?…”]$/.test(h) ? '' : '.'}</p>${j.about ? `<p>${esc(j.about)}</p>` : ''}<ul>${j.input?.type === 'files' ? `<li>${icon('i-check')}Your original is not changed. You get a new copy.</li>` : `<li>${icon('i-lock')}Free. Nothing leaves this computer.</li>`}${j.verified ? `<li>${icon('i-check')}${esc(j.verified)}</li>` : ''}</ul>`;
  }
  return { thumbs, catAvatar, card, chipbar, guideCats, seeAll, shelves, byline, about, all, counts, cats };
}

// ── Helpful text below the tool, made only from the tool's real definition (no filler) ──
const lowerFirst = s => s && /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
const list = (xs, last = 'or') => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${last} ${xs[xs.length - 1]}`;
const KIND = { pdf: 'PDF', image: 'picture', jpeg: 'JPG photo', png: 'PNG picture', heic: 'iPhone (HEIC) photo', webp: 'WebP picture', gif: 'GIF', svg: 'SVG drawing', text: 'text file', csv: 'CSV file', json: 'JSON file', xlsx: 'Excel file', zip: 'ZIP folder', audio: 'recording', video: 'video', any: 'file' };
export function inputNoun(j) {
  const i = j.input || {};
  if (i.noun) return i.noun;
  const k = (i.kinds || [])[0];
  return KIND[k] || 'file';
}
export function howTo(j) {
  const i = j.input || {}, steps = [];
  const noun = inputNoun(j), many = i.multiple;
  if (i.type === 'files') steps.push(sentence(`${(i.label || `Choose your ${noun}`).replace(/[.:]$/, '')}, or drag ${many ? 'them' : 'it'} onto the box`));
  else if (i.type === 'text') steps.push(sentence(`${(i.label || 'Paste your text').replace(/\.$/, '')} into the box`));
  for (const o of (j.options || []).filter(o => o.label && !['area', 'place'].includes(o.type)).slice(0, 2)) { // at most two: the steps stay short
    const ch = (o.choices || []).map(c => c.label).filter(Boolean);
    steps.push(ch.length && ch.length <= 4 ? sentence(`${o.label.replace(/[:?]$/, '')}: choose ${list(ch.map(c => `“${c}”`))}`) : sentence(`Set “${o.label.replace(/[:?]$/, '')}”${o.unit ? ` (in ${o.unit})` : ''}`));
  }
  for (const o of (j.options || []).filter(o => ['area', 'place'].includes(o.type)).slice(0, 1))
    steps.push(sentence(`${o.type === 'area' ? 'Drag the box over the part you want' : 'Drag the box to where you want it'}${o.label ? ` (${lowerFirst(o.label.replace(/[:?]$/, ''))})` : ''}`));
  if (j.live) steps.push('The answer shows straight away, and changes as you change anything.');
  else if (i.type === 'files' && j.auto !== false && !j.showOptions) steps.push('It starts as soon as you have chosen.');
  else steps.push(sentence(`Press “${j.action || 'Do it'}”`));
  if (i.type === 'files') steps.push('Save the new copy. Your original stays as it was.');
  while (steps.length > 5) steps.splice(1, 1); // keep it to five steps: the choices are explained below
  return steps;
}
export function choices(j) {
  const out = [];
  for (const o of j.options || []) for (const c of o.choices || []) if (c.help && c.label) out.push([c.label, c.help]);
  for (const o of j.options || []) if (o.help && o.label && !(o.choices || []).some(c => c.help)) out.push([o.label.replace(/[:?]$/, ''), o.help]);
  return out.slice(0, 8);
}
// What someone types into a text tool, in their words: a table, a link, a secret key… ("What happens to your …")
const TYPED = { data: 'data', dev: 'data', calc: 'numbers', design: 'details', safety: 'details', files: 'details', media: 'details', photo: 'details', pdf: 'words' };
const TYPED_BY_WORD = [[/\bbase64\b|\bencrypt/, 'text'], [/\b(ip|subnet|cidr)\b/, 'network details'], [/\b(csv|spreadsheet|table|rows?)\b/, 'table'], [/\b(json|yaml|xml|toml)\b/, 'data'], [/\b(url|link|utm)\b/, 'link'], [/\baddress(es)?\b/, 'addresses'], [/\b(2fa|totp|authenticator)\b/, 'secret key'], [/\bpassword\b/, 'password'], [/\b(regex|code|css|html|javascript|sql)\b/, 'code']];
export function typedNoun(j) {
  if (j.input?.noun) return j.input.noun;
  if (j.cat === 'text' || j.cat === 'social') return 'words';
  const w = `${j.name} ${j.words || ''}`.toLowerCase();
  for (const [re, n] of TYPED_BY_WORD) if (re.test(w)) return n;
  return TYPED[j.cat] || 'words';
}
export function privacy(j) {
  const t = j.input?.type, noun = inputNoun(j);
  if (t === 'files') return `Your ${noun} is opened by the web browser on this device and the work is done there. It is not uploaded to CleverTools or anyone else.`;
  if (t === 'text') return 'What you type or paste stays in this web browser. It is not sent to CleverTools or anyone else.';
  return '';
}
export function seoTool(j, { CATS, paths, kit, cur }) {
  const steps = cur?.steps || howTo(j), ch = choices(j), pv = privacy(j);
  let h = `<section class="seo" aria-labelledby="seo-how"><h2 id="seo-how">${esc(cur?.howTitle || `How to ${lowerFirst(j.name.replace(/\?$/, ''))}`)}</h2><ol>${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></section>`;
  if (ch.length && ch.flat().join(' ').split(/\s+/).length >= 15) h += `<section class="seo" aria-labelledby="seo-choices"><h2 id="seo-choices">Your choices</h2><dl>${ch.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(sentence(v))}</dd></div>`).join('')}</dl></section>`;
  if (pv) h += `<section class="seo" aria-labelledby="seo-private"><h2 id="seo-private">What happens to your ${esc(j.input?.type === 'files' ? inputNoun(j) : typedNoun(j))}</h2><p>${esc(pv)} <a href="/how-your-files-stay-private/">How to check this yourself</a>.</p></section>`;
  return h;
}
