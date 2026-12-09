// A small, tolerant HTML reader for the audit: tags with attributes, visible text, headings, JSON-LD. No DOM, no JS.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·', hellip: '…', ndash: '–', mdash: '—' };
export const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
export function attrs(s) {
  const out = {};
  for (const m of s.matchAll(/([^\s=/"'>]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? '');
  return out;
}
const stripRaw = html => html.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
export function tags(html, name) {
  const re = new RegExp(`<${name}\\b([^>]*)>`, 'gi'), out = [];
  for (const m of stripRaw(html).matchAll(re)) out.push(attrs(m[1]));
  return out;
}
export const rawTags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(m => attrs(m[1]));
export const text = html => decode(stripRaw(html).replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const words = t => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
export function between(html, open, close) {
  const i = html.search(open); if (i < 0) return '';
  const j = html.indexOf(close, i); return j < 0 ? html.slice(i) : html.slice(i, j + close.length);
}
// The element that starts at the first match of `startRe`, to its matching close tag (same tag name, nesting counted)
export function element(html, startRe) {
  const m = html.match(startRe); if (!m) return '';
  const name = m[0].match(/^<([a-z0-9]+)/i)[1], re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
  re.lastIndex = m.index; let depth = 0, x;
  while ((x = re.exec(html))) { depth += x[1] ? -1 : 1; if (!depth) return html.slice(m.index, re.lastIndex); }
  return html.slice(m.index);
}
export const headings = html => [...stripRaw(html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(m => ({ level: +m[1], text: text(m[2]) }));
export function jsonld(html) {
  return [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m => { try { return { ok: true, data: JSON.parse(m[1]) }; } catch (e) { return { ok: false, error: e.message }; } });
}
export function links(html) {
  const out = [];
  for (const m of stripRaw(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(m[1]);
    const alt = [...m[2].matchAll(/<img\b[^>]*alt="([^"]+)"/gi)].map(x => x[1]).join(' ');
    out.push({ href: a.href, text: text(m[2]) || a['aria-label'] || alt || '', attrs: a });
  }
  return out;
}
export const meta = (html, key, val) => rawTags(html, 'meta').find(t => t[key] === val)?.content;
export const title = html => { const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i); return m ? decode(m[1]).trim() : null; };
export const head = html => between(html, /<head\b/i, '</head>');
