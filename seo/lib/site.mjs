// Shared facts for the build and the audit: config, hub paths, tool slugs.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
export const SEO = join(ROOT, 'seo');
export const config = JSON.parse(readFileSync(join(SEO, 'config.json'), 'utf8'));
export const SITE = config.site.replace(/\/$/, '');

// Plain, searched phrases for the most-used tools. Everything else gets a slug made from its name.
// Once a page is published its slug is frozen in seo/slugs.json; a rename must add a redirect (seo/redirects.json).
const CURATED = {
  'pdf-small': 'compress', 'pdf-join': 'merge', 'pdf-split': 'split', 'pdf-rotate': 'rotate', 'pdf-sign': 'sign',
  'pdf-word': 'pdf-to-word', 'pdf-photos': 'pdf-to-jpg', 'pdf-protect': 'password-protect', 'pdf-unlock': 'unlock',
  'pdf-numbers': 'add-page-numbers', 'pdf-watermark': 'watermark', 'pdf-delete': 'delete-pages', 'pdf-order': 'reorder-pages',
  'pdf-redact': 'redact', 'pdf-text': 'pdf-to-text', 'pdf-from-text': 'text-to-pdf', 'pdf-crop': 'crop', 'pdf-compare': 'compare',
  'pdf-html': 'pdf-to-html', 'pdf-images': 'extract-images', 'pdf-pages': 'extract-pages', 'pdf-count': 'page-counter',
  'photo-heic': 'heic-to-jpg', 'photo-convert': 'convert', 'photo-pdf': 'jpg-to-pdf', 'photo-small': 'compress',
  'photo-target': 'resize-to-a-size', 'photo-resize': 'resize', 'photo-crop': 'crop', 'photo-rotate': 'rotate',
  'photo-passport': 'passport-photo', 'photo-exif': 'exif-viewer', 'photo-clean': 'remove-exif', 'photo-gray': 'black-and-white',
  'photo-watermark': 'watermark', 'photo-favicon': 'favicon-generator', 'photo-gif': 'gif-maker', 'photo-sharpen': 'sharpen',
  'calc-length': 'miles-to-km', 'calc-weight': 'pounds-to-kg', 'calc-temp': 'fahrenheit-to-celsius', 'calc-bmi': 'bmi-calculator',
  'calc-age': 'age-calculator', 'calc-percent': 'percentage-calculator', 'calc-date-diff': 'days-between-dates', 'calc-tip': 'tip-calculator',
  'calc-qr': 'qr-code-generator', 'calc-timer': 'countdown-timer', 'calc-stopwatch': 'stopwatch', 'calc-split-bill': 'split-the-bill',
  'calc-medicine': 'medicine-times', 'calc-calories': 'calorie-calculator', 'calc-timezone': 'time-zone-converter',
  'calc-roman': 'roman-numerals', 'calc-words': 'number-to-words', 'calc-cooking': 'cups-to-grams', 'calc-speed': 'mph-to-kmh',
  'calc-area': 'square-feet-to-square-metres', 'calc-volume': 'pints-to-litres', 'calc-bytes': 'mb-to-gb', 'calc-units': 'unit-converter',
  'calc-sizes': 'shoe-size-converter', 'calc-fraction': 'fraction-calculator', 'calc-scientific': 'scientific-calculator',
  'calc-average': 'average-calculator', 'calc-dice': 'roll-dice', 'calc-coin': 'flip-a-coin', 'calc-world-clock': 'world-clock',
  'calc-qr-wifi': 'wifi-qr-code', 'calc-fuel': 'fuel-cost-calculator', 'calc-weekday': 'day-of-the-week', 'calc-countdown': 'countdown-to-a-date',
  'safety-password': 'password-generator', 'safety-strength': 'password-strength-checker', 'safety-passphrase': 'passphrase-generator',
  'safety-pin': 'pin-generator', 'safety-2fa': '2fa-code',
  'text-count': 'word-counter', 'text-chars': 'character-counter', 'text-caps': 'fix-caps-lock', 'text-diff': 'compare-text',
  'text-speak': 'text-to-speech', 'text-spell': 'spell-checker', 'text-case': 'change-case', 'text-dedupe': 'remove-duplicate-lines',
  'text-replace': 'find-and-replace', 'text-big-print': 'large-print', 'text-morse': 'text-to-morse-code', 'text-lorem': 'lorem-ipsum',
  'data-csv-json': 'csv-to-json', 'data-json-csv': 'json-to-csv', 'data-json-pretty': 'json-formatter', 'data-xlsx-csv': 'excel-to-csv',
  'data-xlsx-pdf': 'excel-to-pdf', 'data-xlsx-open': 'open-excel-file', 'data-csv-view': 'csv-viewer', 'data-labels': 'address-labels',
  'data-csv-pdf': 'csv-to-pdf', 'data-yaml-json': 'yaml-to-json', 'data-xml-json': 'xml-to-json', 'data-json-check': 'json-validator',
  'dev-base64': 'base64', 'dev-uuid': 'uuid-generator', 'dev-hash': 'hash-generator', 'dev-timestamp': 'unix-timestamp',
  'dev-regex-test': 'regex-tester', 'dev-jwt-decode': 'jwt-decoder', 'dev-url-encode': 'url-encode', 'dev-px-rem': 'px-to-rem',
  'files-unzip': 'unzip', 'files-zip': 'zip-files', 'files-what': 'what-is-this-file', 'files-checksum': 'checksum',
  'media-to-mp3': 'convert-to-mp3', 'media-to-wav': 'convert-to-wav', 'media-video-gif': 'video-to-gif', 'media-video-small': 'compress-video',
  'media-video-audio': 'extract-audio', 'media-voice': 'voice-recorder', 'media-video-trim': 'trim-video', 'media-audio-trim': 'trim-audio',
  'media-screen-rec': 'screen-recorder', 'media-video-convert': 'convert-video',
  'design-colour': 'colour-converter', 'design-contrast': 'contrast-checker', 'design-px-rem': 'px-to-rem', 'design-palette': 'colour-palette',
  'design-eyedropper': 'colour-picker-from-image', 'design-svg-png': 'svg-to-png',
  'social-resize': 'resize-for-social-media', 'social-meme': 'meme-maker', 'social-instagram-post': 'instagram-post-size',
};
const STOP = new Set(['a', 'an', 'the', 'your', 'my', 'some', 'any', 'it', 'its', 'one', 'lots', 'of', 'at', 'once', 'is', 'there', 'this', 'what', 'do', 'i', 'how']);
const TAIL = new Set(['in', 'on', 'for', 'into', 'to', 'from', 'or', 'and', 'with', 'by', 'back', 'up', 'out', 'as', 'that']);
const LEAD = ['work out', 'make', 'turn', 'change', 'see', 'use', 'find', 'put', 'get', 'take'];
const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[’']/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

export function autoSlug(job, hubSlug) {
  let s = ' ' + slugify(job.name) + ' ';
  for (const l of LEAD) if (s.startsWith(` ${l} `)) { s = s.slice(l.length + 1); break; }
  let w = s.trim().split(/\s+/).filter(x => !STOP.has(x));
  const hubWords = new Set([hubSlug, hubSlug.replace(/s$/, ''), job.cat]);
  const dropped = w.filter(x => !hubWords.has(x));
  if (dropped.length >= 2) w = dropped;
  w = w.slice(0, 5);
  while (w.length > 1 && TAIL.has(w[w.length - 1])) w.pop(); // never end on "in", "for", "or"…
  return w.join('-') || job.id.replace(`${job.cat}-`, '');
}

// Reads seo/slugs.json, adds slugs for new tools, never changes an existing one. Fails on a clash.
export function loadSlugs(JOBS, { write = true } = {}) {
  const file = join(SEO, 'slugs.json');
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { hubs: {}, tools: {} };
  saved.hubs ||= {}; saved.tools ||= {};
  for (const [cat, hub] of Object.entries(config.hubs)) saved.hubs[cat] ||= hub;
  const used = new Map(Object.entries(saved.tools).map(([id, p]) => [p, id]));
  let added = 0;
  for (const j of JOBS.values()) {
    if (saved.tools[j.id]) continue;
    const hub = saved.hubs[j.cat];
    let slug = CURATED[j.id] || autoSlug(j, hub), path = `${hub}/${slug}`;
    if (used.has(path)) path = `${hub}/${slug}-${j.id.replace(`${j.cat}-`, '')}`;
    if (used.has(path)) throw new Error(`Slug clash: ${path} (${j.id} and ${used.get(path)})`);
    saved.tools[j.id] = path; used.set(path, j.id); added++;
  }
  const missing = Object.keys(saved.tools).filter(id => !JOBS.has(id));
  const sorted = { hubs: saved.hubs, tools: Object.fromEntries(Object.entries(saved.tools).sort(([a], [b]) => a.localeCompare(b))) };
  if (write && added) writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n');
  return { hubs: sorted.hubs, tools: sorted.tools, added, missing };
}

export const toolPath = (slugs, id) => `/${slugs.tools[id]}/`;
export const hubPath = (slugs, cat) => `/${slugs.hubs[cat]}/`;
