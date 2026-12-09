#!/usr/bin/env node
// How tall each tool's box (#tool-flow) is once the app has drawn it, at three screen widths, measured in headless Chrome.
// The build reserves that height in the static page (only while the box is still empty), so nothing below it jumps
// down when the app takes over (layout shift, CLS). Re-run after a change to how the box looks, then rebuild.
//   node seo/measure.mjs                 measure every tool  → seo/flow-heights.json   (needs the site on :4792)
//   node seo/measure.mjs --cls [paths]   full page loads: report layout shift (CLS) and console errors, at 1440 and 375
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './lib/cdp.mjs';
import { SEO, config } from './lib/site.mjs';

const BASE = process.env.BASE || `http://localhost:${config.devPort || 4792}`;
export const WIDTHS = [375, 1024, 1440]; // phone (≤719), tablet and small laptop (720-1099), desktop (≥1100): components.css breakpoints
const args = process.argv.slice(2);
const routes = await (await fetch(`${BASE}/routes.json`)).json().catch(() => null);
if (!routes) { console.error(`No site at ${BASE}. Build it and serve it first (python3 -m http.server 4792 -d site).`); process.exit(2); }
const page = await launch();

if (args[0] === '--cls') {
  const paths = args.slice(1).length ? args.slice(1) : ['/pdf/compress/', '/photos/heic-to-jpg/', '/numbers/bmi-calculator/', '/writing/word-counter/', '/passwords/password-generator/', '/pdf/', '/'];
  const errors = []; page.on(m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0]); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ')); });
  let worst = 0;
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__cls=0;window.__shifts=[];new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput){window.__cls+=e.value;window.__shifts.push([Math.round(performance.now()),+e.value.toFixed(4),e.sources.map(s=>s.node?.nodeName+(s.node?.id?"#"+s.node.id:s.node?.className?"."+String(s.node.className).split(" ")[0]:"")).join(" ")])}}).observe({type:"layout-shift",buffered:true});' });
  for (const w of [1440, 375]) {
    await page.size(w, w < 720 ? 812 : 900);
    for (const p of paths) {
      const n = errors.length;
      await page.goto(BASE + p, 1500);
      const r = await page.eval('({cls:window.__cls,shifts:window.__shifts,flow:document.getElementById("tool-flow")?.getBoundingClientRect().height||0})');
      worst = Math.max(worst, r.cls);
      console.log(`${String(w).padStart(4)} ${r.cls.toFixed(3)} ${p}${r.shifts.length ? '  ' + r.shifts.map(s => s.join(' ')).join(' | ') : ''}${errors.length > n ? '  ERRORS: ' + errors.slice(n).join(' / ') : ''}`);
    }
  }
  console.log(`worst CLS ${worst.toFixed(3)} (good is 0.1 or less), console errors ${errors.length}`);
  await page.close();
  process.exit(worst > 0.1 || errors.length ? 1 : 0);
}

// Measure every tool box, moving between tools inside the app (the box is drawn by the same code as on a full load)
const file = join(SEO, 'flow-heights.json'), out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const ids = Object.keys(routes.tools);
for (const [k, w] of WIDTHS.entries()) {
  await page.size(w, w < 720 ? 812 : 900);
  await page.goto(`${BASE}${routes.tools[ids[0]]}`, 800);
  for (const id of ids) {
    let h; try { h = await page.eval(`(async () => {
      const p = ${JSON.stringify(routes.tools[id])};
      if (location.pathname !== p) { history.pushState(null, '', p); dispatchEvent(new PopStateEvent('popstate')); }
      const el = document.getElementById('tool-flow'), t0 = performance.now();
      while (performance.now() - t0 < 3000 && !(document.body.dataset.path === p && el.firstElementChild && el.offsetParent)) await new Promise(r => setTimeout(r, 20));
      await new Promise(r => setTimeout(r, 120));
      el.getAnimations({ subtree: true }).forEach(a => { try { a.finish(); } catch {} });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round(el.getBoundingClientRect().height);
    })()`); } catch (e) { console.warn(`  ${id} at ${w}px: ${e.message}; skipped`); await page.goto(`${BASE}${routes.tools[ids[0]]}`, 800); continue; } // a page that navigated away
    (out[id] ||= [0, 0, 0])[k] = h;
  }
  // the home box ("Bring any file"), also shown on the hubs and All tools
  await page.goto(`${BASE}/`, 1200);
  (out['#home'] ||= [0, 0, 0])[k] = await page.eval(`(async () => { const el = document.getElementById('home-flow'); el.getAnimations({ subtree: true }).forEach(a => { try { a.finish(); } catch {} }); return Math.round(el.getBoundingClientRect().height); })()`);
  console.log(`measured ${ids.length} tools and the home box at ${w} px`);
}
for (const id of Object.keys(out)) if (!routes.tools[id] && id !== '#home') delete out[id];
writeFileSync(file, JSON.stringify({ _: `Height in px of each tool's box once drawn, at ${WIDTHS.join(', ')} px wide. Made by seo/measure.mjs; the build reserves it so the page does not jump.`, ...Object.fromEntries(Object.entries(out).filter(([k]) => k !== '_').sort()) }, null, 0).replace(/\],"/g, '],\n"') + '\n');
console.log(`wrote ${file}`);
await page.close();
