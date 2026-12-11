#!/usr/bin/env node
// Share pictures (Open Graph, 1200×630 JPEG) for every indexable page, made with headless Chrome from the tool's own
// thumbnail (app/thumbs/, owned by the thumbnail agent: read only), the plain tool name and the CleverTools mark.
//   node seo/og.mjs           make the missing or changed ones into seo/og/ (the build copies them to site/og/)
//   node seo/og.mjs --all     remake every one
// Only pages whose name, line or thumbnail changed are remade (hashes in seo/og/index.json).
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { loadRegistry } from './lib/registry.mjs';
import { ROOT, SEO } from './lib/site.mjs';
import { loadCurated } from './lib/content.mjs';
import { esc, pick } from './lib/page.mjs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) { console.error(`Chrome not found at ${CHROME}. Set CHROME=/path/to/chrome.`); process.exit(2); }
const OUT = join(SEO, 'og'); mkdirSync(OUT, { recursive: true });
const indexFile = join(OUT, 'index.json'), index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
const VERSION = 2; // bump when the design below changes
const { CATS, JOBS } = await loadRegistry(ROOT);
const curated = loadCurated(SEO, JOBS);
const fileUrl = p => `file://${p.split('/').map(encodeURIComponent).join('/')}`;
const thumbOf = id => { const f = join(ROOT, 'app', 'thumbs', `${id}.webp`); return existsSync(f) ? f : null; };

function page({ title, line, pics, color }) {
  const font = w => fileUrl(join(ROOT, 'design', 'fonts', `PublicSans-${w}.woff2`));
  const art = pics.length === 1 ? `<img class="one" src="${fileUrl(pics[0])}">`
    : pics.length ? `<div class="four">${pics.slice(0, 4).map(p => `<img src="${fileUrl(p)}">`).join('')}</div>` : `<div class="one solid"></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: P; font-weight: 400; src: url("${font('Regular')}"); }
@font-face { font-family: P; font-weight: 700; src: url("${font('Bold')}"); }
* { margin: 0; box-sizing: border-box; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
body { font-family: P, Arial, sans-serif; background: #FFFFFF; color: #141414; display: grid; grid-template-columns: 1fr 520px; gap: 48px; padding: 56px 60px; border-bottom: 14px solid ${color}; }
.text { display: grid; grid-template-rows: auto 1fr auto; gap: 28px; min-width: 0; }
.brand { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 34px; letter-spacing: -0.01em; }
.brand img { width: 60px; height: 60px; }
h1 { font-size: ${title.length > 34 ? 54 : 64}px; line-height: 1.08; font-weight: 700; letter-spacing: -0.02em; align-self: center; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
p { font-size: 28px; line-height: 1.3; color: #3D3D3D; margin-top: 18px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-weight: 400; letter-spacing: 0; }
.pill { justify-self: start; background: #EEF6DA; color: #2B520C; border: 2px solid #5C8A16; border-radius: 999px; padding: 12px 26px; font-size: 26px; font-weight: 700; }
.art { align-self: center; }
.one { width: 520px; height: 292px; object-fit: cover; border-radius: 22px; display: block; box-shadow: 0 18px 40px rgb(0 0 0 / .18); }
.solid { background: ${color}; }
.four { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.four img { width: 253px; height: 142px; object-fit: cover; border-radius: 14px; display: block; }
</style></head><body><div class="text"><div class="brand"><img src="${fileUrl(join(ROOT, 'design', 'brand', 'app-icon.png'))}">CleverTools</div><div style="align-self:center"><h1>${esc(title)}</h1>${line ? `<p>${esc(line)}</p>` : ''}</div><span class="pill">Free · nothing is uploaded</span></div><div class="art">${art}</div></body></html>`;
}

// What to make: every curated tool, each hub, and one for home (also used by All tools and Help)
const jobs = [];
for (const id of Object.keys(curated.tools)) { const j = JOBS.get(id); jobs.push({ key: id, title: j.name, line: pick(j.help), pics: [thumbOf(id)].filter(Boolean), color: CATS[j.cat].color }); }
for (const [cat, c] of Object.entries(CATS)) {
  const top = (curated.hubs[cat]?.top || [...JOBS.values()].filter(j => j.cat === cat).map(j => j.id)).map(thumbOf).filter(Boolean);
  jobs.push({ key: `hub-${cat}`, title: `${c.name}: free tools`, line: 'They work in your web browser.', pics: top.slice(0, 4), color: c.color });
}
jobs.push({ key: 'home', title: 'Free tools for PDFs, photos and more', line: 'Bring any file. It stays on your device.', pics: ['photo-heic', 'pdf-small', 'calc-bmi', 'text-count'].map(thumbOf).filter(Boolean), color: '#5C8A16' });

const hashOf = x => createHash('sha256').update(JSON.stringify([VERSION, x.title, x.line, x.color, x.pics.map(p => [p, statSync(p).size, statSync(p).mtimeMs])])).digest('hex').slice(0, 16);
const todo = jobs.filter(x => process.argv.includes('--all') || index[x.key] !== hashOf(x) || !existsSync(join(OUT, `${x.key}.jpg`)));
const tmp = mkdtempSync(join(tmpdir(), 'ch-og-'));
function shoot(x) {
  return new Promise((resolve, reject) => {
    const html = join(tmp, `${x.key}.html`), png = join(tmp, `${x.key}.png`), prof = join(tmp, `prof-${x.key}`);
    writeFileSync(html, page(x));
    const p = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--force-device-scale-factor=1', '--window-size=1200,630', '--virtual-time-budget=3000', `--screenshot=${png}`, fileUrl(html)], { stdio: 'ignore' });
    p.on('exit', () => {
      if (!existsSync(png)) return reject(new Error(`no screenshot for ${x.key}`));
      execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', png, '--out', join(OUT, `${x.key}.jpg`)], { stdio: 'ignore' });
      index[x.key] = hashOf(x); resolve();
    });
  });
}
const t0 = Date.now();
for (let i = 0; i < todo.length; i += 6) await Promise.all(todo.slice(i, i + 6).map(shoot));
rmSync(tmp, { recursive: true, force: true });
writeFileSync(indexFile, JSON.stringify(Object.fromEntries(Object.entries(index).sort()), null, 1) + '\n');
console.log(`Share pictures: ${todo.length} made, ${jobs.length - todo.length} unchanged, in ${Math.round((Date.now() - t0) / 1000)} s → seo/og/ (run node seo/build.mjs to copy them into site/og/)`);
