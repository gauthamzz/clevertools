// Tools for programmers. Encoders, decoders, IPv4/CIDR maths, MD5 and SHA-256 run in the
// CleverLang core (cores/dev.clvr → app/cores/dev.mjs), with laws proven or tested there.
// Nothing here sends anything anywhere, except the HTTP client, which sends only the request the person writes.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const api = () => lib.lazy('core:dev', () => import('../lib.js').then(l => l.core('dev')));
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const decStrict = b => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return null; } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tool = def => register({ cat: 'dev', time: 'Instant', ...def });
const EMPTY = { sub: 'The result shows here as you type.' };
const pasted = items => (items?.length === 1 && items[0].pasted ? items[0].text.trim() : null);
const fitText = (items, re, score) => { const t = pasted(items); return t != null && re.test(t) ? score : 0; };
// Text from the box, or from a text file someone brought.
async function textOf(text, items) {
  if (text) return text;
  const it = items?.[0];
  return it && !it.pasted && it.file ? it.file.text() : '';
}
const dirOpt = (a = 'Encode', b = 'Decode', help) => ({ id: 'dir', label: 'Which way?', type: 'choice', default: 'enc', help, choices: [{ value: 'enc', label: a }, { value: 'dec', label: b }] });
const AGAIN = label => `<button type="button" class="btn btn--secondary press" data-dev-again>${esc(label)}</button>`;
const plural = lib.plural;

// "Make new ones" buttons on live generators re-run the tool.
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-dev-again]');
  if (b) { e.preventDefault(); b.closest('form')?.dispatchEvent(new Event('change')); }
});

// What decoded bytes are, when they are not text.
const MAGIC = [['89504e47', 'png', 'PNG picture'], ['ffd8ff', 'jpg', 'JPEG photo'], ['47494638', 'gif', 'GIF picture'], ['25504446', 'pdf', 'PDF'],
  ['504b0304', 'zip', 'ZIP folder'], ['1f8b', 'gz', 'compressed file'], ['52494646', 'webp', 'RIFF file (WebP, WAV or AVI)'], ['494433', 'mp3', 'MP3 sound'], ['3c737667', 'svg', 'SVG drawing']];
function bytesKind(b) {
  const h = lib.hex(b.slice(0, 8));
  return MAGIC.find(([m]) => h.startsWith(m)) || [null, 'bin', 'file'];
}
const MIME_OF = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', webp: 'image/webp', mp3: 'audio/mpeg', svg: 'image/svg+xml' };
function bytesBlob(b) {
  return lib.blob(b, MIME_OF[bytesKind(b)[1]] || 'application/octet-stream');
}
// Decoded bytes → text result, or a file to save when they are not text.
function bytesResult(b, what) {
  const t = decStrict(b);
  if (t != null && !/[\x00-\x08\x0e-\x1f]/.test(t)) return { text: t, sub: `${plural(b.length, 'byte')} of text.` };
  const [, ext, kind] = bytesKind(b);
  return { headline: `This is a ${kind}, not text`, sub: `${what} holds ${lib.size(b.length)} of data. Save it to open it.`, files: [{ blob: bytesBlob(b), name: `decoded.${ext}` }], label: { save: 'Save the file' } };
}
const badAt = (t, pos, what) => {
  if (pos > t.length) return new Error(`This isn’t complete ${what}: it ends too soon. Check that you copied all of it.`);
  const ch = t[pos - 1];
  return new Error(`This isn’t ${what}. Character ${pos} (“${ch === ' ' ? 'space' : ch}”) can’t be in ${what}. Check you copied the right text.`);
};
// Byte positions from the core → character positions people see.
const charPos = (bytes, pos) => pos > bytes.length ? pos : dec(bytes.slice(0, pos)).length;

// ══ Encoders and decoders ══════════════════════════════════════════════

tool({
  id: 'dev-base64', name: 'Encode or decode Base64', help: 'Turn text into Base64, or Base64 back into text', glyph: 'B64',
  words: 'base64 encode decode base 64 atob btoa url-safe base64url data uri mime',
  verified: 'Proven for all 64 Base64 letters, in both alphabets: each one turns back into exactly the value it stands for. Checked on thousands of random inputs: decoding always gives back exactly what you encoded.',
  input: { type: 'text', label: 'Type or paste your text or Base64', placeholder: 'Hello, world' }, live: true,
  options: [dirOpt(), { id: 'kind', label: 'Kind of Base64', type: 'select', default: 'std', choices: [{ value: 'std', label: 'Standard (+ / and = padding)' }, { value: 'url', label: 'URL-safe (- _ and no padding), as in web tokens' }] }],
  fits: items => { const t = pasted(items); return t && /^(data:[\w/+.-]+;base64,)?[A-Za-z0-9+/_-]{16,}={0,2}$/.test(t) ? (/[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t) && (t.length % 4 === 0 || /^data:/.test(t)) ? 85 : 50) : 0; },
  title: () => 'Decode this Base64',
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') { const b = enc(text); return { text: dec(options.kind === 'url' ? a.b64UrlEncode(b) : a.b64Encode(b)) }; }
    const t = text.trim().replace(/^data:[^,]*;base64,/i, ''), tb = enc(t);
    const bad = Number(a.b64Check(tb));
    if (bad) throw badAt(t, charPos(tb, bad), 'Base64');
    return bytesResult(a.b64Decode(tb), 'This Base64');
  },
});

tool({
  id: 'dev-base64-file', name: 'Turn a file into Base64', help: 'For pasting a picture or file into code, CSS or an email', glyph: 'B64',
  words: 'base64 file image to base64 data uri data url encode file embed',
  verified: 'Checked on thousands of random files: decoding the Base64 always gives back exactly the same bytes.',
  input: { type: 'files', kinds: ['any'], multiple: false, label: 'Choose a file' },
  options: [{ id: 'form', label: 'Write it as', type: 'choice', default: 'plain', choices: [{ value: 'plain', label: 'Plain Base64' }, { value: 'data', label: 'A data URL', help: 'data:image/png;base64,… for HTML and CSS' }] }],
  fits: items => items.length === 1 && !items[0].pasted ? 20 : 0,
  async run({ files, options }) {
    const f = files[0];
    if (f.size > 25e6) throw new Error('This file is too big to turn into Base64 here. Choose one under 25 MB.');
    const b64 = dec((await api()).b64Encode(await lib.bytes(f)));
    const out = options.form === 'data' ? `data:${f.type || 'application/octet-stream'};base64,${b64}` : b64;
    return { ...lib.textResult(out, `${lib.baseName(f)}.base64.txt`, `${lib.size(out.length)} of Base64`), sub: `From ${f.name} (${lib.size(f.size)}). Copy it, or save it as a file.` };
  },
});

tool({
  id: 'dev-base32', name: 'Encode or decode Base32', help: 'The letters-and-digits code used for two-factor keys', glyph: 'B32',
  words: 'base32 encode decode rfc4648 totp secret',
  verified: 'Proven for all 32 Base32 letters: each one turns back into exactly the value it stands for. Checked on thousands of random inputs: decoding always gives back exactly what you encoded.',
  input: { type: 'text', label: 'Type or paste your text or Base32', placeholder: 'Hello' }, live: true,
  options: [dirOpt()],
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') return { text: dec(a.b32Encode(enc(text))) };
    const t = text.trim(), tb = enc(t), bad = Number(a.b32Check(tb));
    if (bad) throw badAt(t, charPos(tb, bad), 'Base32');
    return bytesResult(a.b32Decode(tb), 'This Base32');
  },
});

tool({
  id: 'dev-hex', name: 'Turn text into hex, or hex into text', help: 'Each letter as two hexadecimal digits', glyph: '0x',
  words: 'hex hexadecimal encode decode text to hex hex to text bytes base16',
  verified: 'Proven for every byte: its two hex digits turn back into the same byte. Checked on thousands of random inputs: decoding always gives back exactly what you encoded.',
  input: { type: 'text', label: 'Type or paste your text or hex', placeholder: 'Hello' }, live: true,
  options: [dirOpt('Text → hex', 'Hex → text'),
    { id: 'sep', label: 'Between bytes', type: 'select', default: '32', choices: [{ value: '32', label: 'A space' }, { value: '0', label: 'Nothing' }, { value: '58', label: 'A colon (:)' }] },
    { id: 'upper', label: 'Capital letters (A–F)', type: 'check', default: false }],
  fits: items => fitText(items, /^(0x)?([0-9a-f]{2}[\s:]?){4,}$/i, 40),
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') { const h = dec(a.hexEncode(enc(text), Number(options.sep))); return { text: options.upper ? h.toUpperCase() : h, sub: `${plural(enc(text).length, 'byte')}.` }; }
    const t = text.trim().replace(/0x|\\x/gi, ' '), tb = enc(t), bad = Number(a.hexCheck(tb));
    if (bad) throw badAt(t, charPos(tb, bad), 'hex');
    return bytesResult(a.hexDecode(tb), 'This hex');
  },
});

tool({
  id: 'dev-url-encode', name: 'Encode or decode a web address', help: 'Turns spaces and symbols into %20 codes, and back', glyph: '%20',
  words: 'url encode decode percent encoding encodeuricomponent urlencode urldecode escape query',
  verified: 'Checked on thousands of random inputs: decoding always gives back exactly what you encoded, and the encoded text only holds safe characters.',
  input: { type: 'text', label: 'Type or paste your text or encoded address', placeholder: 'name=Jane Smith & co' }, live: true,
  options: [dirOpt(),
    { id: 'what', label: 'What is it?', type: 'select', default: 'part', choices: [{ value: 'part', label: 'One part of an address (like encodeURIComponent)' }, { value: 'whole', label: 'A whole address: keep : / ? & = (like encodeURI)' }] },
    { id: 'plus', label: 'Spaces as + (web forms)', type: 'check', default: false }],
  fits: items => fitText(items, /%[0-9A-F]{2}/i, 60),
  title: () => 'Decode this web address',
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') {
      if (options.what === 'whole') { let s = encodeURI(text); if (options.plus) s = s.replace(/%20/g, '+'); return { text: s }; }
      return { text: dec(options.plus ? a.formEncode(enc(text)) : a.urlEncode(enc(text))) };
    }
    const b = options.plus ? a.formDecode(enc(text)) : a.urlDecode(enc(text));
    return bytesResult(b, 'This address');
  },
});

const NAMED = new Set(['amp', 'lt', 'gt', 'quot', 'apos', 'nbsp', 'copy', 'reg', 'trade', 'hellip', 'mdash', 'ndash', 'euro', 'pound']);
tool({
  id: 'dev-html-entities', name: 'Encode or decode HTML entities', help: 'Turns < & " into &lt; &amp; &quot;, and back', glyph: '&lt;',
  words: 'html entities escape unescape encode decode amp lt gt quot special characters',
  verified: 'Checked on thousands of random inputs: decoding always gives back exactly what you encoded, and encoded text never holds a raw < > " or \'.',
  input: { type: 'text', label: 'Type or paste your text or HTML', placeholder: '<p>Fish & chips</p>' }, live: true,
  options: [dirOpt(), { id: 'all', label: 'Also turn accents and symbols into number codes (é → &#233;)', type: 'check', default: false }],
  fits: items => fitText(items, /&(#\d+|#x[0-9a-f]+|[a-z]{2,8});/i, 50),
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') {
      let s = dec(a.htmlEscape(enc(text)));
      if (options.all) s = s.replace(/[^\x00-\x7f]/gu, c => `&#${c.codePointAt(0)};`);
      return { text: s };
    }
    // Each entity is decoded on its own, so &amp;lt; stays &lt;.
    const box = document.createElement('textarea');
    const out = text.replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (m, name) => {
      if (name[0] === '#' || NAMED.has(name)) return dec(a.htmlUnescape(enc(m)));
      box.innerHTML = m; return box.value; // a textarea never runs markup
    });
    return { text: out };
  },
});

const hex4 = n => n.toString(16).toUpperCase().padStart(4, '0');
tool({
  id: 'dev-unicode-escape', name: 'Turn text into \\u codes, and back', help: 'Unicode escapes like \\u00e9 for code and JSON', glyph: '\\u',
  words: 'unicode escape unescape \\u \\uXXXX java javascript json python string escape decode encode',
  input: { type: 'text', label: 'Type or paste your text or escapes', placeholder: 'Café ☕' }, live: true,
  options: [dirOpt('Text → \\u codes', '\\u codes → text'),
    { id: 'style', label: 'Style', type: 'select', default: 'u', choices: [{ value: 'u', label: '\\u00E9 (JavaScript, JSON, Java, C#)' }, { value: 'ub', label: '\\u{E9} (modern JavaScript, Rust, Swift)' }, { value: 'U', label: '\\U000000E9 (Python, C)' }] },
    { id: 'every', label: 'Escape every character, not only the unusual ones', type: 'check', default: false }],
  fits: items => fitText(items, /\\u\{?[0-9a-f]{2,6}/i, 70),
  async run({ text, options }) {
    if (!text) return EMPTY;
    if (options.dir === 'enc') {
      let out = '';
      for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (!options.every && cp >= 32 && cp < 127 && ch !== '\\') { out += ch; continue; }
        if (options.style === 'ub') out += `\\u{${cp.toString(16).toUpperCase()}}`;
        else if (options.style === 'U') out += cp > 0xffff ? `\\U${cp.toString(16).toUpperCase().padStart(8, '0')}` : `\\u${hex4(cp)}`;
        else for (let i = 0; i < ch.length; i++) out += `\\u${hex4(ch.charCodeAt(i))}`;
      }
      return { text: out };
    }
    const simple = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', '"': '"', "'": "'", '/': '/' };
    const out = text.replace(/\\u\{([0-9a-fA-F]{1,6})\}|\\U([0-9a-fA-F]{8})|\\u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})|\\([ntrbfv0\\"'/])/g,
      (m, b, U, hi, lo, u, x, s) => {
        const cp = b ? parseInt(b, 16) : U ? parseInt(U, 16) : hi ? (parseInt(hi, 16) - 0xd800) * 0x400 + parseInt(lo, 16) - 0xdc00 + 0x10000 : u ? parseInt(u, 16) : x ? parseInt(x, 16) : null;
        if (cp == null) return simple[s];
        return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      });
    return { text: out };
  },
});

tool({
  id: 'dev-code-points', name: 'See the code point of each character', help: 'U+0041 numbers for every letter, emoji and symbol', glyph: 'U+',
  words: 'unicode code points codepoint utf-8 utf-16 character inspector u+ ord chr',
  input: { type: 'text', label: 'Type or paste text, or code points to turn into text', placeholder: 'Hi 👋' }, live: true,
  options: [dirOpt('Text → code points', 'Code points → text', 'For “code points → text”, write numbers like U+1F44B or 0x41 (hex), or plain decimal numbers.')],
  async run({ text, options }) {
    if (!text) return EMPTY;
    if (options.dir === 'dec') {
      const out = [];
      for (const tok of text.split(/[\s,;]+/).filter(Boolean)) {
        const m = tok.match(/^(?:U\+|0x|\\u|&#x)([0-9a-f]+);?$/i) || tok.match(/^&?#?(\d+);?$/);
        const cp = m ? parseInt(m[1], /^(U\+|0x|\\u|&#x)/i.test(tok) ? 16 : 10) : NaN;
        if (!(cp >= 0 && cp <= 0x10ffff)) throw new Error(`“${tok}” isn’t a code point. Write them like U+0041 or 65.`);
        out.push(String.fromCodePoint(cp));
      }
      return { text: out.join('') };
    }
    const chars = [...text];
    const rows = chars.slice(0, 500).map(ch => {
      const cp = ch.codePointAt(0);
      return [cp < 32 || cp === 127 ? '(control)' : ch === ' ' ? '(space)' : ch, `U+${hex4(cp)}`, String(cp), lib.hex(enc(ch)).replace(/(..)(?=.)/g, '$1 ').toUpperCase(), ch.length === 2 ? `${hex4(ch.charCodeAt(0))} ${hex4(ch.charCodeAt(1))}` : hex4(cp)];
    });
    return { headline: plural(chars.length, 'character'), sub: `${plural(enc(text).length, 'byte')} in UTF-8.`, table: { head: ['Character', 'Code point', 'Decimal', 'UTF-8 bytes', 'UTF-16'], rows }, text: chars.map(c => `U+${hex4(c.codePointAt(0))}`).join(' ') };
  },
});

tool({
  id: 'dev-binary', name: 'Turn text into binary, or binary into text', help: 'Each letter as eight 0s and 1s', glyph: '0101',
  words: 'binary text to binary binary to text translator bits bytes 01',
  verified: 'Checked on thousands of random inputs: turning binary back into text always gives back exactly what you started with.',
  input: { type: 'text', label: 'Type or paste your text or binary', placeholder: 'Hi' }, live: true,
  options: [dirOpt('Text → binary', 'Binary → text')],
  fits: items => fitText(items, /^[01]{8}(\s*[01]{8})+$/, 90),
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') return { text: dec(a.toBinary(enc(text))) };
    const bad = text.search(/[^01\s,]/);
    if (bad >= 0) throw new Error(`Binary only has 0s and 1s. Character ${bad + 1} (“${text[bad]}”) is something else.`);
    return bytesResult(a.fromBinary(enc(text)), 'This binary');
  },
});

tool({
  id: 'dev-octal', name: 'Turn text into octal, or octal into text', help: 'Each byte as three digits from 0 to 7', glyph: '0o',
  words: 'octal text to octal octal to text base 8 escape',
  verified: 'Proven for every byte: its three octal digits make the same byte again. Checked on thousands of random inputs: the round trip gives back exactly what you started with.',
  input: { type: 'text', label: 'Type or paste your text or octal', placeholder: 'Hi' }, live: true,
  options: [dirOpt('Text → octal', 'Octal → text')],
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api();
    if (options.dir === 'enc') return { text: dec(a.toOctal(enc(text))) };
    const t = text.replace(/\\/g, ' '), bad = t.search(/[^0-7\s,]/);
    if (bad >= 0) throw new Error(`Octal only uses the digits 0 to 7. Character ${bad + 1} (“${t[bad]}”) is something else.`);
    if (t.split(/[\s,]+/).some(n => n && parseInt(n, 8) > 255)) throw new Error('Each octal number must be 377 or less (one byte).');
    return bytesResult(a.fromOctal(enc(t)), 'This octal');
  },
});

tool({
  id: 'dev-ascii-codes', name: 'Turn text into ASCII codes, and back', help: 'Each letter as its number: A is 65', glyph: '65',
  words: 'ascii codes decimal character codes char code text to ascii ascii to text ord chr',
  input: { type: 'text', label: 'Type or paste your text or numbers', placeholder: 'Hello' }, live: true,
  options: [dirOpt('Text → numbers', 'Numbers → text'), { id: 'sep', label: 'Between numbers', type: 'select', default: ' ', choices: [{ value: ' ', label: 'A space' }, { value: ', ', label: 'A comma' }, { value: '\n', label: 'A new line' }] }],
  verified: 'Proven for every one of the 1,112,064 characters: its code turns back into exactly that character, written as standard UTF-8 (the shortest form). Checked on thousands of random texts: text to codes and back gives the same text.',
  async run({ text, options }) {
    if (!text) return EMPTY;
    const a = await api(), tb = enc(text);
    if (options.dir === 'enc') {
      return { text: dec(a.codePoints(tb, enc(options.sep))), sub: tb.some(b => b > 127) ? 'Letters beyond plain English (like é or emoji) are not ASCII; they show as their Unicode number.' : `${plural(Number(a.charCount(tb)), 'character')}.` };
    }
    const bad = Number(a.codesCheck(tb));
    if (bad) {
      const n = BigInt(dec(tb.slice(bad - 1)).match(/^\d+/)[0]);
      throw new Error(n > 0x10ffffn ? `${n} is too big to be a character code.` : `${n} isn’t a character code: 55296 to 57343 are only used in pairs, inside other codes.`);
    }
    return { text: dec(a.fromCodePoints(tb)) };
  },
});

tool({
  id: 'dev-rot13', name: 'Scramble text with ROT13', help: 'Moves each letter 13 places. Do it again to read it.', glyph: 'N↔A',
  words: 'rot13 rot-13 caesar cipher spoiler shift letters',
  verified: 'Proven for every one of the 256 byte values: doing ROT13 twice gives back the original, letters keep their case, and nothing but letters changes.',
  input: { type: 'text', label: 'Type or paste your text', placeholder: 'Uryyb, jbeyq' }, live: true,
  async run({ text }) {
    if (!text) return EMPTY;
    return { text: dec((await api()).rot13(enc(text))) };
  },
});

// Number bases, any size: the digits are converted by the CleverLang core (long division, no size limit).
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
// → { neg, digits (Uint8Array, no sign or 0x prefix), conv(base) → digits in that base, no leading zeros }
async function parseBig(s, base) {
  const a = await api();
  let t = s.trim().toLowerCase().replace(/[\s_,']/g, '');
  let neg = false;
  if (t[0] === '-') { neg = true; t = t.slice(1); } else if (t[0] === '+') t = t.slice(1);
  const pre = { 16: /^0x/, 8: /^0o/, 2: /^0b/ }[base];
  if (pre) t = t.replace(pre, '');
  if (!t) throw new Error('Type a number.');
  const tb = enc(t), bad = Number(a.baseCheck(tb, base));
  if (bad) {
    const c = [...dec(tb.slice(bad - 1))][0];
    throw new Error(`“${c}” isn’t a digit in base ${base}. ${base <= 10 ? `Use only 0 to ${base - 1}.` : `Use 0–9 and a–${DIGITS[base - 1]}.`}`);
  }
  const conv = b => dec(a.baseConvert(tb, base, b));
  return { neg: neg && conv(10) !== '0', conv, group: (s, n, sep) => dec(a.digitsGroup(enc(s), n, sep.charCodeAt(0))) };
}
tool({
  id: 'dev-number-base', name: 'Convert numbers between bases', help: 'Binary, octal, decimal, hex and base 36, any size', glyph: '2↔16',
  words: 'number base converter binary octal decimal hexadecimal hex base36 radix bin oct dec bigint',
  live: true,
  options: [{ id: 'n', label: 'Number', type: 'text', default: '255', placeholder: '255' },
    { id: 'from', label: 'It is written in', type: 'select', default: '10', choices: [['10', 'Decimal (base 10)'], ['16', 'Hex (base 16)'], ['2', 'Binary (base 2)'], ['8', 'Octal (base 8)'], ['36', 'Base 36'], ...[3, 4, 5, 6, 7, 9, 12, 20, 32].map(b => [String(b), `Base ${b}`])].map(([value, label]) => ({ value, label })) }],
  verified: 'Checked on thousands of random numbers of every size, in every pair of bases from 2 to 36: converting and converting back always gives the same number, and it agrees with ordinary arithmetic. Proven for every digit and letter: each one stands for exactly one value.',
  async run({ options }) {
    if (!String(options.n || '').trim()) return { sub: 'Type a number above.' };
    const v = await parseBig(String(options.n), Number(options.from));
    const sign = v.neg ? '-' : '', s = b => sign + v.conv(b), bin = v.conv(2);
    return {
      value: s(10), sub: `${v.neg ? '' : `${plural(bin.length, 'bit')}. `}Copy any line below.`,
      rows: [['Decimal', s(10)], ['Hex', s(16).toUpperCase()], ['Binary', sign + v.group(bin, 4, ' ')], ['Octal', s(8)], ['Base 36', s(36)], ['With commas', sign + v.group(v.conv(10), 3, ',')]],
    };
  },
});

// ══ Hashes ═════════════════════════════════════════════════════════════

async function sha256Checked(bytes) {
  const [mine, theirs] = await Promise.all([(await api()).sha256(bytes), crypto.subtle.digest('SHA-256', bytes)]);
  if (lib.hex(mine) !== lib.hex(theirs)) throw new Error('The two SHA-256 answers disagree. Please tell us about this.');
  return mine;
}
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
tool({
  id: 'dev-hash', name: 'Make a hash of some text', help: 'MD5, SHA-1, SHA-256, SHA-384 and SHA-512', glyph: '#',
  words: 'hash generator md5 sha1 sha-1 sha256 sha-256 sha384 sha512 checksum digest fingerprint',
  verified: 'SHA-256: every building block is proven to match the official standard (FIPS 180-4) with CleverLang, the whole hash is tested against the official examples, and every result is checked against your browser’s own SHA-256. MD5 is checked against the official RFC 1321 examples.',
  input: { type: 'text', label: 'Type or paste your text', placeholder: 'hello' }, live: true,
  options: [{ id: 'fmt', label: 'Write the hash as', type: 'select', default: 'hex', choices: [{ value: 'hex', label: 'hex (lower case)' }, { value: 'HEX', label: 'HEX (upper case)' }, { value: 'b64', label: 'Base64' }] }],
  about: 'MD5 and SHA-1 are fine for checking a download, but no longer safe for passwords or signatures. Use SHA-256 or better for anything to do with security.',
  async run({ text, options }) {
    const b = enc(text || '');
    const a = await api();
    const [s1, s384, s512] = await Promise.all(['SHA-1', 'SHA-384', 'SHA-512'].map(h => crypto.subtle.digest(h, b)));
    const f = x => options.fmt === 'b64' ? b64(x) : options.fmt === 'HEX' ? lib.hex(x).toUpperCase() : lib.hex(x);
    const s256 = await sha256Checked(b);
    return { headline: 'SHA-256', value: f(s256), sub: text ? `Of ${plural(b.length, 'byte')} of text.` : 'This is the hash of empty text.', rows: [['MD5', f(a.md5(b))], ['SHA-1', f(s1)], ['SHA-256', f(s256)], ['SHA-384', f(s384)], ['SHA-512', f(s512)]] };
  },
});

// ══ IDs and random strings ═════════════════════════════════════════════

// A UUID from 16 random bytes (the browser's crypto); the core sets the time (v7), version and variant bits.
async function uuid(ver, upper, dashes) {
  const a = await api();
  return dec(a.uuidText(a.uuidBytes(crypto.getRandomValues(new Uint8Array(16)), Date.now(), ver), upper, dashes));
}
const countOpt = (d = 1) => ({ id: 'count', label: 'How many', type: 'number', default: d, min: 1, max: 500 });
const clampCount = n => Math.max(1, Math.min(500, Math.round(Number(n) || 1)));
const listResult = (list, what, again = 'Make new ones') => ({
  headline: list.length === 1 ? undefined : plural(list.length, what), value: list.length === 1 ? list[0] : undefined,
  text: list.length > 1 ? list.join('\n') : undefined, html: AGAIN(again),
});
tool({
  id: 'dev-uuid', name: 'Make a UUID', help: 'Unique IDs for databases and code (v4 random, v7 time-ordered)', glyph: 'UUID',
  words: 'uuid guid generator v4 v7 random unique id identifier',
  live: true,
  options: [{ id: 'v', label: 'Kind', type: 'choice', default: '4', choices: [{ value: '4', label: 'Version 4', help: 'Completely random' }, { value: '7', label: 'Version 7', help: 'Starts with the time, so they sort in order' }] },
    countOpt(), { id: 'upper', label: 'Capital letters', type: 'check', default: false }, { id: 'nodash', label: 'Leave out the dashes', type: 'check', default: false }],
  verified: 'Proven for every possible random byte and every time up to the year 10889: the version digit is exactly 4 or 7, the variant bits are exactly right, and a version 7 UUID holds the time exactly, so later ones sort later. Checked on thousands of random examples: every other random bit is kept, and the text has the standard 8-4-4-4-12 shape.',
  async run({ options }) {
    const list = [];
    for (let i = clampCount(options.count); i > 0; i--) list.push(await uuid(options.v === '7' ? 7 : 4, !!options.upper, !options.nodash));
    return listResult(list, 'UUID');
  },
});

// n characters from the alphabet, picked by the core from the browser's random bytes, with no bias.
async function randomFrom(alphabet, n) {
  const a = await api(), abc = enc(alphabet);
  if (Number(a.pickCount(abc)) > 65536) throw new Error('Use at most 65,536 characters to choose from.');
  let s = '', got = 0;
  while (got < n) { // a shorter answer means the random bytes ran out (many draws thrown away): ask for the rest
    const part = dec(a.pickChars(abc, n - got, crypto.getRandomValues(new Uint8Array(2 * (n - got) + 64))));
    s += part; got += [...part].length;
  }
  return s;
}
const PICK_PROVEN = 'Proven for every alphabet size: the random numbers that are kept split evenly over your characters, so each one is exactly as likely as any other (no “modulo bias”). Checked on thousands of random examples: each kept number picks the character it should, only your characters are used, and the length is right.';
const NANO = { url: 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict', num: '0123456789', lower: '0123456789abcdefghijklmnopqrstuvwxyz', nolook: '346789ABCDEFGHJKLMNPQRTUVWXYabcdefghijkmnpqrtwxyz' };
tool({
  id: 'dev-nanoid', name: 'Make a Nano ID', help: 'Short random IDs that are safe in web addresses', glyph: 'nano',
  words: 'nanoid nano id short id generator random url safe',
  live: true, verified: PICK_PROVEN,
  options: [{ id: 'len', label: 'Length', type: 'number', default: 21, min: 2, max: 256 },
    { id: 'abc', label: 'Characters', type: 'select', default: 'url', choices: [{ value: 'url', label: 'Letters, digits, - and _ (standard)' }, { value: 'lower', label: 'Lower-case letters and digits' }, { value: 'num', label: 'Digits only' }, { value: 'nolook', label: 'No look-alikes (no 0/O, 1/l/I)' }, { value: 'own', label: 'My own (type them below)' }] },
    { id: 'own', label: 'Your own characters', type: 'text', default: '', placeholder: 'abcdef123456' }, countOpt()],
  async run({ options }) {
    const abc = options.abc === 'own' ? options.own : NANO[options.abc];
    if (!abc || new Set(abc).size < 2) throw new Error('Type at least two different characters to choose from.');
    const n = Math.max(1, Math.min(256, Math.round(options.len || 21)));
    const list = [];
    for (let i = clampCount(options.count); i > 0; i--) list.push(await randomFrom(abc, n));
    return listResult(list, 'ID');
  },
});

tool({
  id: 'dev-random-string', name: 'Make a random string', help: 'Random letters and digits for test data, tokens and names', glyph: 'a7Q',
  words: 'random string generator random text characters token test data',
  live: true, verified: PICK_PROVEN,
  options: [{ id: 'len', label: 'Length', type: 'number', default: 16, min: 1, max: 4096 },
    { id: 'lower', label: 'Lower-case letters (a–z)', type: 'check', default: true }, { id: 'upper', label: 'Capital letters (A–Z)', type: 'check', default: true },
    { id: 'digits', label: 'Digits (0–9)', type: 'check', default: true }, { id: 'symbols', label: 'Symbols (!@#…)', type: 'check', default: false }, countOpt()],
  async run({ options }) {
    const abc = (options.lower ? 'abcdefghijklmnopqrstuvwxyz' : '') + (options.upper ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '') + (options.digits ? '0123456789' : '') + (options.symbols ? '!@#$%^&*()-_=+[]{};:,.?/' : '');
    if (!abc) throw new Error('Tick at least one kind of character.');
    const n = Math.max(1, Math.min(4096, Math.round(options.len || 16)));
    const list = [];
    for (let i = clampCount(options.count); i > 0; i--) list.push(await randomFrom(abc, n));
    return listResult(list, 'string');
  },
});

// ══ Time ═══════════════════════════════════════════════════════════════

// made on first use: building an Intl formatter loads the locale data (~7 ms, 28 ms on a slow phone), which used to stall page load
let rtfOnce; const rtf = () => rtfOnce ??= new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function relative(ms) {
  const d = (ms - Date.now()) / 1000, a = Math.abs(d);
  const [n, u] = a < 60 ? [d, 'second'] : a < 3600 ? [d / 60, 'minute'] : a < 86400 ? [d / 3600, 'hour'] : a < 86400 * 30 ? [d / 86400, 'day'] : a < 86400 * 365 ? [d / 86400 / 30.44, 'month'] : [d / 86400 / 365.25, 'year'];
  return rtf().format(Math.round(n), u);
}
const fmtLocal = d => d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' });
const fmtUTC = d => d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long', timeZone: 'UTC' });
tool({
  id: 'dev-timestamp', name: 'Convert a Unix timestamp', help: 'Seconds since 1970 ↔ a date you can read, in your time and UTC', glyph: '1970',
  words: 'unix timestamp epoch converter time date seconds milliseconds iso 8601 utc posix',
  input: { type: 'text', label: 'A timestamp or a date (leave empty for now)', placeholder: '1700000000  or  2024-03-01 14:30' }, live: true,
  options: [{ id: 'unit', label: 'A plain number is in', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Work it out (seconds or milliseconds)' }, { value: 's', label: 'Seconds' }, { value: 'ms', label: 'Milliseconds' }, { value: 'us', label: 'Microseconds' }, { value: 'ns', label: 'Nanoseconds' }] }],
  fits: items => fitText(items, /^-?\d{9,19}(\.\d+)?$/, 90),
  title: () => 'Turn this timestamp into a date',
  async run({ text, options }) {
    const t = (text || '').trim();
    let ms, how;
    if (!t) { ms = Date.now(); how = 'Right now'; }
    else if (/^-?\d+(\.\d+)?$/.test(t)) {
      const n = Number(t), a = Math.abs(n);
      const unit = options.unit !== 'auto' ? options.unit : a >= 1e17 ? 'ns' : a >= 1e14 ? 'us' : a >= 1e11 ? 'ms' : 's';
      ms = { s: n * 1000, ms: n, us: n / 1000, ns: n / 1e6 }[unit];
      how = `Read as ${{ s: 'seconds', ms: 'milliseconds', us: 'microseconds', ns: 'nanoseconds' }[unit]} since 1 January 1970 UTC`;
    } else {
      const iso = /^\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}/.test(t) ? t.replace(' ', 'T') : t;
      ms = Date.parse(iso);
      how = /Z|[+-]\d{2}:?\d{2}$|UTC|GMT/i.test(t) ? 'Read as a date with its time zone' : 'Read as a date in your time zone';
    }
    const d = new Date(ms);
    if (!Number.isFinite(ms) || isNaN(d)) throw new Error('We couldn’t read this as a date or a timestamp. Try a number like 1700000000, or a date like 2024-03-01 14:30.');
    return {
      headline: fmtLocal(d), sub: `${how}. ${relative(ms)}.`,
      rows: [['Unix seconds', String(Math.floor(ms / 1000))], ['Unix milliseconds', String(Math.round(ms))], ['ISO 8601 (UTC)', d.toISOString()],
        ['In UTC', fmtUTC(d)], ['In your time', fmtLocal(d)], ['Your time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
        ['RFC 2822 (emails)', d.toUTCString()], ['Day of the year', String(Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5))]],
    };
  },
});

// ══ Web tokens (JWT) ═══════════════════════════════════════════════════

const b64urlJson = async part => {
  const b = (await api()).b64Decode(enc(part));
  const t = decStrict(b);
  if (t == null) throw new Error('One part of this token isn’t readable text. Check you copied the whole token.');
  try { return JSON.parse(t); } catch { throw new Error('One part of this token isn’t valid JSON. Check you copied the whole token.'); }
};
const when = s => { const d = new Date(s * 1000); return `${fmtLocal(d)} (${relative(s * 1000)})`; };
async function hmac(secret, data, hash = 'SHA-256') {
  const k = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc(data)));
}
const JWT_RE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/;
tool({
  id: 'dev-jwt-decode', name: 'Decode a JWT and check its signature', help: 'Raw header and payload JSON, expiry, and an HS256/384/512 signature check', glyph: 'JWT',
  words: 'jwt decoder json web token decode bearer claims exp iat header payload',
  about: 'Your token is read on this computer and never sent anywhere. Reading a token does not prove it is genuine: only the signature check (with the secret) does that.',
  input: { type: 'text', label: 'Paste your token', placeholder: 'eyJhbGciOi…' }, live: true,
  options: [{ id: 'secret', label: 'Secret, to check the signature (optional)', type: 'text', default: '', help: 'Only for HS256, HS384 and HS512 tokens.' }],
  fits: items => fitText(items, /^(Bearer\s+)?[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/, 70),
  title: () => 'Decode this JWT (for programmers)',
  async run({ text, options }) {
    const t = (text || '').trim().replace(/^Bearer\s+/i, '');
    if (!t) return EMPTY;
    if (!JWT_RE.test(t)) throw new Error('This doesn’t look like a JWT. A JWT has three parts separated by dots, and starts with “eyJ”.');
    const [h, p, sig] = t.split('.');
    const header = await b64urlJson(h), payload = await b64urlJson(p);
    const rows = [['Signed with', header.alg === 'none' ? 'Nothing (unsigned: do not trust it)' : String(header.alg)]];
    let headline = 'Token read';
    if (payload.exp != null) {
      const left = payload.exp * 1000 - Date.now();
      headline = left > 0 ? `Runs out ${relative(payload.exp * 1000)}` : `Ran out ${relative(payload.exp * 1000)}`;
      rows.push(['Runs out', when(payload.exp)]);
    } else headline = 'This token never runs out';
    if (payload.iat != null) rows.push(['Made', when(payload.iat)]);
    if (payload.nbf != null) rows.push(['Not valid before', when(payload.nbf)]);
    for (const [k, label] of [['iss', 'Made by (issuer)'], ['sub', 'For (subject)'], ['aud', 'Meant for (audience)'], ['jti', 'Token ID'], ['name', 'Name'], ['email', 'Email'], ['scope', 'Permissions']])
      if (payload[k] != null) rows.push([label, Array.isArray(payload[k]) ? payload[k].join(', ') : String(payload[k])]);
    let sub = 'The signature is not checked. Add the secret below to check it.';
    if (options.secret) {
      const hash = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' }[header.alg];
      if (!hash) sub = `We can only check HS256, HS384 and HS512 signatures here; this token uses ${header.alg}.`;
      else {
        const mine = dec((await api()).b64UrlEncode(await hmac(options.secret, `${h}.${p}`, hash)));
        sub = mine === sig ? 'The signature matches this secret: the token is genuine and unchanged.' : 'The signature does NOT match this secret. The token was changed, or the secret is wrong.';
      }
    }
    return { headline, sub, rows, text: `// Header\n${JSON.stringify(header, null, 2)}\n\n// Payload\n${JSON.stringify(payload, null, 2)}` };
  },
});

tool({
  id: 'dev-jwt-make', name: 'Make a JWT web token', help: 'Sign a test token with a secret (HS256)', glyph: 'JWT',
  words: 'jwt generator encode sign hs256 json web token create builder hmac',
  verified: 'The token’s parts are written with CleverLang’s URL-safe Base64, checked on thousands of random inputs to always decode back exactly.',
  live: true, showOptions: true,
  options: [{ id: 'payload', label: 'What goes inside (JSON)', type: 'textarea', default: '{\n  "sub": "1234567890",\n  "name": "Jane Smith"\n}' },
    { id: 'secret', label: 'Secret', type: 'text', default: 'my-test-secret', help: 'Use a long random secret for anything real.' },
    { id: 'exp', label: 'Runs out after', type: 'select', default: '3600', choices: [{ value: '', label: 'Never' }, { value: '900', label: '15 minutes' }, { value: '3600', label: '1 hour' }, { value: '86400', label: '1 day' }, { value: '604800', label: '7 days' }, { value: '2592000', label: '30 days' }] },
    { id: 'alg', label: 'Signature', type: 'select', default: 'HS256', choices: ['HS256', 'HS384', 'HS512'].map(v => ({ value: v, label: v })) }],
  async run({ options }) {
    let payload;
    try { payload = JSON.parse(options.payload || '{}'); } catch (e) { throw new Error(`What goes inside must be JSON, like {"name": "Jane"}. ${e.message.split('\n')[0]}`); }
    if (typeof payload !== 'object' || Array.isArray(payload) || !payload) throw new Error('What goes inside must be a JSON object, in { curly brackets }.');
    if (!options.secret) throw new Error('Type a secret to sign the token with.');
    const now = Math.floor(Date.now() / 1000);
    payload = { ...payload, iat: payload.iat ?? now, ...(options.exp ? { exp: now + Number(options.exp) } : {}) };
    const a = await api(), u = s => dec(a.b64UrlEncode(enc(JSON.stringify(s))));
    const body = `${u({ alg: options.alg, typ: 'JWT' })}.${u(payload)}`;
    const sig = dec(a.b64UrlEncode(await hmac(options.secret, body, { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' }[options.alg])));
    return { value: `${body}.${sig}`, sub: options.exp ? `Runs out ${relative((now + Number(options.exp)) * 1000)}.` : 'This token never runs out.', html: AGAIN('Make it again with the time now') };
  },
});

// ══ Regular expressions ════════════════════════════════════════════════
// Patterns run in a worker with a time limit, so a pattern that never finishes can't freeze the page.

const REGEX_WORKER = `onmessage = e => {
  const { source, flags, text, mode, limit } = e.data;
  try {
    const re = new RegExp(source, flags.includes('g') ? flags : flags + 'g');
    if (mode === 'split') { postMessage({ parts: text.split(new RegExp(source, flags.replace('g', ''))) }); return; }
    const out = [];
    for (const m of text.matchAll(re)) { out.push({ i: m.index, m: m[0], g: m.slice(1), n: m.groups || null }); if (out.length >= limit) break; }
    postMessage({ matches: out, more: out.length >= limit });
  } catch (err) { postMessage({ error: String(err.message) }); }
};`;
let workerUrl;
function inWorker(msg, ms = 2000) {
  workerUrl ??= URL.createObjectURL(new Blob([REGEX_WORKER], { type: 'text/javascript' }));
  return new Promise((ok, no) => {
    const w = new Worker(workerUrl);
    const t = setTimeout(() => { w.terminate(); no(new Error('This pattern takes too long on this text, so we stopped it. Patterns with nested repeats like (a+)+ can run for ever; try a simpler one.')); }, ms);
    w.onmessage = e => { clearTimeout(t); w.terminate(); e.data.error ? no(new Error(`This pattern has a mistake: ${e.data.error.replace(/^Invalid regular expression: /, '')}.`)) : ok(e.data); };
    w.onerror = () => { clearTimeout(t); w.terminate(); no(new Error('We couldn’t run this pattern.')); };
    w.postMessage(msg);
  });
}
// "/abc/gi" or "abc" + ticks → source and flags
function pattern(options) {
  let src = options.pattern || '', flags = '';
  const m = src.match(/^\/(.+)\/([dgimsuvy]*)$/s);
  if (m) { src = m[1]; flags = m[2]; }
  if (options.i) flags += 'i'; if (options.m) flags += 'm'; if (options.s) flags += 's';
  flags = [...new Set(flags.replace(/[gy]/g, ''))].join('');
  if (!src) throw new Error('Type a pattern above.');
  try { new RegExp(src, flags); } catch (e) { throw new Error(`This pattern has a mistake: ${e.message.replace(/^Invalid regular expression: /, '')}.`); }
  return { source: src, flags };
}
const reOpts = (def = '\\b\\w+@\\w+\\.\\w+\\b') => [
  { id: 'pattern', label: 'Pattern', type: 'text', default: def, placeholder: '\\d+  or  /\\d+/gi' },
  { id: 'i', label: 'Ignore upper and lower case', type: 'check', default: false },
  { id: 'm', label: '^ and $ match at every line', type: 'check', default: false },
  { id: 's', label: 'The dot (.) also matches new lines', type: 'check', default: false },
];
const show = s => s === undefined ? '(not matched)' : s === '' ? '(empty)' : s.replace(/\n/g, '⏎');
tool({
  id: 'dev-regex-test', name: 'Test a regular expression', help: 'See every match and group of a pattern in your text', glyph: '.*',
  words: 'regex tester regexp regular expression match groups javascript pattern test',
  input: { type: 'text', label: 'Text to search', placeholder: 'Write to jane@example.com or bob@test.org' }, live: true,
  options: reOpts(),
  async run({ text, options }) {
    const p = pattern(options);
    if (!text) return { sub: 'Type some text to search above.' };
    const r = await inWorker({ ...p, text, mode: 'match', limit: 1000 });
    const ms = r.matches;
    if (!ms.length) return { headline: 'No matches', sub: `The pattern /${p.source}/${p.flags} isn’t found in this text.` };
    const names = ms[0].n ? Object.keys(ms[0].n) : [];
    const ng = Math.max(...ms.map(m => m.g.length));
    const head = ['#', 'Match', 'Position', ...Array.from({ length: ng }, (_, i) => names[i] ? `Group ${i + 1} (${names[i]})` : `Group ${i + 1}`)];
    return {
      headline: r.more ? 'More than 1,000 matches' : plural(ms.length, 'match', 'matches'),
      sub: `Pattern /${p.source}/g${p.flags}. Positions count from 0.`,
      table: { head, rows: ms.map((m, k) => [String(k + 1), show(m.m), `${m.i}–${m.i + m.m.length}`, ...Array.from({ length: ng }, (_, i) => show(m.g[i]))]) },
    };
  },
});

tool({
  id: 'dev-regex-escape', name: 'Escape text for a regular expression', help: 'Puts a \\ before . * + ? ( ) and other special characters', glyph: '\\.',
  words: 'regex escape regexp escape special characters literal quote',
  input: { type: 'text', label: 'Text to match exactly', placeholder: 'price: $5.00 (approx.)' }, live: true,
  options: [{ id: 'slash', label: 'Also escape / (for /…/ patterns)', type: 'check', default: true }],
  verified: 'Proven for every character: only . * + ? ^ $ { } ( ) | [ ] \\ and / count as special; letters, digits, spaces and other alphabets never do. Checked on thousands of random texts: every special character gets a \\, and the pattern stands for exactly your text, so two different texts never give the same pattern.',
  async run({ text, options }) {
    if (!text) return EMPTY;
    const out = dec((await api()).regexEscape(enc(text), !!options.slash));
    return { value: out, sub: 'This pattern matches your text exactly, and nothing else.' };
  },
});

tool({
  id: 'dev-regex-split', name: 'Split text with a regular expression', help: 'Cut text into pieces wherever a pattern matches', glyph: '/,/',
  words: 'regex split regexp split text separator delimiter',
  input: { type: 'text', label: 'Text to split', placeholder: 'apples, pears;plums  and cherries' }, live: true,
  options: [...reOpts('\\s*[,;]\\s*|\\s+and\\s+'), { id: 'drop', label: 'Leave out empty pieces', type: 'check', default: true }],
  async run({ text, options }) {
    const p = pattern(options);
    if (!text) return EMPTY;
    let parts = (await inWorker({ ...p, text, mode: 'split' })).parts.map(x => x ?? '');
    if (options.drop) parts = parts.filter(x => x !== '');
    return { headline: plural(parts.length, 'piece'), text: parts.join('\n'), table: { head: ['#', 'Piece'], rows: parts.map((x, i) => [String(i + 1), show(x)]) } };
  },
});

tool({
  id: 'dev-regex-extract', name: 'Pull out everything that matches a pattern', help: 'For example every email address or number in a long text', glyph: '[…]',
  words: 'regex extract extractor match all find all grep pull out list emails numbers',
  input: { type: 'text', label: 'Text to search', placeholder: 'Paste a long text here' }, live: true,
  options: [...reOpts('[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+'),
    { id: 'grp', label: 'Keep', type: 'select', default: '0', choices: [{ value: '0', label: 'The whole match' }, ...[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: `Group ${n} only` }))] },
    { id: 'uniq', label: 'Leave out repeats', type: 'check', default: true }, { id: 'sort', label: 'Sort A to Z', type: 'check', default: false }],
  async run({ text, options }) {
    const p = pattern(options);
    if (!text) return EMPTY;
    const r = await inWorker({ ...p, text, mode: 'match', limit: 100000 });
    const g = Number(options.grp);
    let list = r.matches.map(m => g ? m.g[g - 1] : m.m).filter(x => x !== undefined);
    if (options.uniq) list = [...new Set(list)];
    if (options.sort) list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!list.length) return { headline: 'Nothing found', sub: 'The pattern doesn’t match anything in this text.' };
    return { headline: `Found ${plural(list.length, 'match', 'matches')}`, text: list.join('\n'), files: [{ blob: lib.textBlob(list.join('\n')), name: 'matches.txt' }] };
  },
});

const PATTERNS = [
  ['email', 'Email address', String.raw`[\w.+-]+@[\w-]+(\.[\w-]+)+`, 'jane.smith+news@example.co.uk'],
  ['url', 'Web address (http or https)', String.raw`https?:\/\/[^\s/$.?#][^\s]*`, 'https://example.com/page?x=1'],
  ['ipv4', 'IPv4 address', String.raw`\b((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b`, '192.168.0.1'],
  ['ipv6', 'IPv6 address (full or short)', String.raw`(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(([0-9a-fA-F]{1,4}:){0,7}[0-9a-fA-F]{1,4})?::(([0-9a-fA-F]{1,4}:){0,7}[0-9a-fA-F]{1,4})?)`, '2001:db8::1'],
  ['date', 'Date, year first (2024-03-01)', String.raw`\b\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b`, '2024-03-01'],
  ['dmy', 'Date, day first (01/03/2024)', String.raw`\b(0?[1-9]|[12]\d|3[01])[/.-](0?[1-9]|1[0-2])[/.-]\d{4}\b`, '01/03/2024'],
  ['time', 'Time, 24-hour (14:30 or 14:30:59)', String.raw`\b([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?\b`, '14:30'],
  ['phone', 'Phone number (international)', String.raw`\+?\d{1,3}[\s.-]?\(?\d{1,4}\)?([\s.-]?\d{2,4}){2,4}`, '+44 20 7946 0958'],
  ['zip', 'US ZIP code', String.raw`\b\d{5}(-\d{4})?\b`, '90210-1234'],
  ['ukpost', 'UK postcode', String.raw`\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b`, 'SW1A 1AA'],
  ['hex', 'Hex colour', String.raw`#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b`, '#ff8800'],
  ['uuid', 'UUID', String.raw`\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b`, '123e4567-e89b-42d3-a456-426614174000'],
  ['num', 'Number (with decimals and sign)', String.raw`[-+]?\d+(\.\d+)?`, '-12.5'],
  ['int', 'Whole number', String.raw`\b\d+\b`, '42'],
  ['money', 'Money amount ($1,234.56)', String.raw`[$€£]\s?\d{1,3}(,\d{3})*(\.\d{2})?`, '$1,234.56'],
  ['slug', 'Slug (words-with-dashes)', String.raw`^[a-z0-9]+(-[a-z0-9]+)*$`, 'my-first-post'],
  ['user', 'Username (3–16 letters, digits, _ -)', String.raw`^[a-zA-Z0-9_-]{3,16}$`, 'jane_smith'],
  ['strong', 'Strong password (8+, upper, lower, digit, symbol)', String.raw`^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{8,}$`, 'Tr0ub4dor&3'],
  ['tag', 'HTML tag', String.raw`<\/?[a-zA-Z][^>]*>`, '<a href="/">'],
  ['semver', 'Version number (SemVer)', String.raw`\bv?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?\b`, '1.4.2-beta.1'],
  ['card', 'Card number shape (16 digits, spaced)', String.raw`\b(\d{4}[\s-]?){3}\d{4}\b`, '4111 1111 1111 1111'],
  ['twitter', '@mention or #hashtag', String.raw`[@#][A-Za-z0-9_]+`, '@jane #news'],
  ['blank', 'Blank lines', String.raw`^\s*$`, '(an empty line)'],
  ['trail', 'Spaces at the end of lines', String.raw`[ \t]+$`, 'text   '],
  ['dupe', 'Repeated word (the the)', String.raw`\b(\w+)\s+\1\b`, 'the the'],
];
tool({
  id: 'dev-regex-patterns', name: 'Find a ready-made regular expression', help: 'Common patterns for emails, dates, phone numbers and more', glyph: '/ /',
  words: 'common regex patterns library cheat sheet email regex url regex phone regex date regex',
  live: true,
  options: [{ id: 'p', label: 'Pattern for', type: 'select', default: 'email', choices: PATTERNS.map(([value, label]) => ({ value, label })) },
    { id: 'test', label: 'Try it on (optional)', type: 'text', default: '', placeholder: 'Type something to test' }],
  async run({ options }) {
    const [, label, src, example] = PATTERNS.find(p => p[0] === options.p) || PATTERNS[0];
    const rows = [['Matches', label], ['Example', example], ['As a JavaScript literal', `/${src.replace(/(?<!\\)\//g, '\\/')}/`]];
    if (options.test) rows.push(['Your text', new RegExp(src, 'm').test(options.test) ? 'Matches' : 'Doesn’t match']);
    return { value: src, rows, table: { head: ['Pattern for', 'Example'], rows: PATTERNS.map(p => [p[1], p[3]]) } };
  },
});

// ══ Web addresses ═════════════════════════════════════════════════════

function toURL(t) {
  const s = t.trim();
  if (!s) return null;
  try { return new URL(s); } catch {}
  try { if (/^[\w.-]+\.[a-z]{2,}([/:?#]|$)/i.test(s)) return new URL(`https://${s}`); } catch {}
  throw new Error('This isn’t a web address we can read. It should look like https://example.com/page.');
}
const DEFAULT_PORT = { 'http:': '80', 'https:': '443', 'ftp:': '21', 'ws:': '80', 'wss:': '443' };
// Query strings and %XX codes are read and written by the CleverLang core, by the same rules browsers use
// (the parts of the address itself, host, port and path, come from the browser's URL reader).
const decQuery = b => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
// The name=value pairs of a query string (without the ?), as [name bytes, value bytes].
async function queryPairsBytes(q) {
  const a = await api(), qb = enc(q);
  return Array.from({ length: Number(a.queryCount(qb)) }, (_, k) => [a.queryName(qb, k), a.queryValue(qb, k)]);
}
const queryPairs = async q => (await queryPairsBytes(q)).map(([k, v]) => [decQuery(k), decQuery(v)]);
const pctDecode = async s => dec((await api()).urlDecode(enc(s)));
const QUERY_PROVEN = 'Checked on thousands of random names and values, with every kind of character: what is written reads back exactly, adding a parameter never changes the others, and the result never holds a raw & = # or space that would break the address.';
const URL_RE = /^(https?:\/\/|www\.)\S+$/i;
tool({
  id: 'dev-url-parse', name: 'Take a web address apart', help: 'Its site, path, query and every parameter, one by one', glyph: 'URL',
  words: 'url parser parse url components query parameters host path fragment protocol',
  input: { type: 'text', label: 'Paste a web address', placeholder: 'https://shop.example.com:8080/search?q=red+shoes&size=9#results' }, live: true,
  fits: items => fitText(items, URL_RE, 60),
  title: () => 'Take this web address apart',
  verified: QUERY_PROVEN,
  async run({ text }) {
    const u = toURL(text || '');
    if (!u) return EMPTY;
    const rows = [['Protocol', u.protocol.replace(/:$/, '')], ['Site (host)', u.hostname], ['Port', u.port || `${DEFAULT_PORT[u.protocol] || '(none)'} (the usual one)`],
      ['Path', await pctDecode(u.pathname)], ['Query', u.search || '(none)'], ['Fragment (#)', u.hash ? await pctDecode(u.hash) : '(none)'], ['Origin', u.origin]];
    if (u.username) rows.splice(1, 0, ['User name', await pctDecode(u.username)], ['Password', u.password ? '(included in the address)' : '(none)']);
    const params = await queryPairs(u.search.slice(1));
    return { headline: u.hostname, sub: params.length ? plural(params.length, 'parameter') : 'No parameters.', rows, table: params.length ? { head: ['Name', 'Value'], rows: params } : undefined };
  },
});

tool({
  id: 'dev-query-string', name: 'Read or build a query string', help: 'The ?name=value&… part of a web address, as a list', glyph: '?a=b',
  words: 'query string parser builder url parameters search params urlsearchparams encode decode querystring',
  input: { type: 'text', label: 'A query string, an address, or name=value lines', placeholder: 'q=red shoes&size=9&page=2' }, live: true,
  options: [dirOpt('Read it (query → list)', 'Build it (lines → query)', 'To build, write one name=value or name: value per line, or a JSON object.')],
  verified: QUERY_PROVEN,
  async run({ text, options }) {
    const t = (text || '').trim();
    if (!t) return EMPTY;
    if (options.dir === 'enc') {
      let q = t;
      try { if (/^[a-z][\w+.-]*:\/\//i.test(t)) q = new URL(t).search; } catch {}
      const params = await queryPairs(q.replace(/^.*?\?/, '').replace(/^\?/, ''));
      const obj = {};
      for (const [k, v] of params) obj[k] = k in obj ? [].concat(obj[k], v) : v;
      return { headline: plural(params.length, 'parameter'), table: { head: ['Name', 'Value'], rows: params }, text: JSON.stringify(obj, null, 2) };
    }
    const a = await api();
    let q = new Uint8Array(0);
    const add = (k, v) => { q = a.queryAppend(q, enc(k), enc(v)); };
    if (/^\{[\s\S]*\}$/.test(t)) {
      let o; try { o = JSON.parse(t); } catch { throw new Error('This looks like JSON but has a mistake in it.'); }
      for (const [k, v] of Object.entries(o)) for (const x of [].concat(v)) add(k, typeof x === 'object' ? JSON.stringify(x) : String(x));
    } else for (const line of t.split(/\n|&/)) { const m = line.match(/^\s*([^=:]+?)\s*[=:]\s*(.*?)\s*$/); if (m) add(m[1], m[2]); else if (line.trim()) add(line.trim(), ''); }
    return { value: `?${dec(q)}`, sub: plural(Number(a.queryCount(q)), 'parameter') };
  },
});

tool({
  id: 'dev-utm', name: 'Make a tracked link for a campaign', help: 'Add utm_source, utm_medium and utm_campaign to a link', glyph: 'utm',
  words: 'utm builder campaign url builder google analytics utm_source utm_medium utm_campaign tracking link',
  live: true, showOptions: true,
  options: [{ id: 'url', label: 'Your web address', type: 'text', default: '', placeholder: 'https://example.com/sale' },
    { id: 'source', label: 'Where the link is (source)', type: 'text', default: '', placeholder: 'newsletter, facebook, google' },
    { id: 'medium', label: 'What kind of link (medium)', type: 'text', default: '', placeholder: 'email, social, cpc' },
    { id: 'campaign', label: 'Campaign name', type: 'text', default: '', placeholder: 'spring_sale' },
    { id: 'term', label: 'Search words (optional)', type: 'text', default: '' }, { id: 'content', label: 'Which link or advert (optional)', type: 'text', default: '' },
    { id: 'id', label: 'Campaign ID (optional)', type: 'text', default: '' }],
  verified: QUERY_PROVEN,
  async run({ options: o }) {
    if (!o.url) return { sub: 'Type your web address above.' };
    const u = toURL(o.url), a = await api(), KEYS = ['source', 'medium', 'campaign', 'term', 'content', 'id'];
    // keep the address's own parameters byte for byte (old utm_ ones go), then add the new utm_ ones at the end
    let q = new Uint8Array(0);
    for (const [k, v] of await queryPairsBytes(u.search.slice(1))) if (!KEYS.some(x => decQuery(k) === `utm_${x}`)) q = a.queryAppend(q, k, v);
    for (const k of KEYS) if (o[k]?.trim()) q = a.queryAppend(q, enc(`utm_${k}`), enc(o[k].trim()));
    u.search = q.length ? `?${dec(q)}` : '';
    const missing = ['source', 'medium', 'campaign'].filter(k => !o[k]?.trim());
    return { value: u.toString(), sub: missing.length ? `Analytics tools expect a ${missing.join(', ')} too.` : 'Ready to use.' };
  },
});

const TRACKERS = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|igsh|yclid|_hsenc|_hsmi|__hstc|__hssc|__hsfp|hsCtaTracking|mkt_tok|oly_anon_id|oly_enc_id|vero_id|vero_conv|ttclid|twclid|li_fat_id|epik|rb_clickid|s_cid|_ga|_gl|ref_src|ref_url|spm|scm|share_source|sr_share|si|wickedid|trk|trkCampaign|ncid|cmpid|soc_src|soc_trk|_openstat|ito|icid|srsltid)$/i;
function cleanUrl(s) {
  const u = new URL(s), removed = [];
  for (const k of [...u.searchParams.keys()]) if (TRACKERS.test(k) || (k === 's' && /(^|\.)(x|twitter)\.com$/.test(u.hostname)) || (k === 't' && /(^|\.)(x|twitter)\.com$/.test(u.hostname))) { removed.push(k); u.searchParams.delete(k); }
  if (/(^|\.)amazon\./.test(u.hostname)) { const m = u.pathname.match(/\/(dp|gp\/product)\/([A-Z0-9]{10})/); if (m) { if (u.search || u.pathname !== `/dp/${m[2]}`) removed.push('extra Amazon parts'); u.pathname = `/dp/${m[2]}`; u.search = ''; } }
  return { url: u.toString().replace(/\?$/, ''), removed };
}
tool({
  id: 'dev-url-clean', name: 'Remove tracking from a link', help: 'Strips utm_, fbclid, gclid and other trackers before you share it', glyph: '✂?',
  words: 'url cleaner remove tracking parameters strip utm fbclid gclid clean link privacy',
  input: { type: 'text', label: 'Paste a link (or a text with links in it)', placeholder: 'https://example.com/page?utm_source=x&fbclid=abc&id=7' }, live: true,
  fits: items => fitText(items, /^https?:\/\/\S*[?&](utm_|fbclid|gclid|igsh|si=|mc_eid)/i, 85),
  title: () => 'Remove the tracking from this link',
  async run({ text }) {
    if (!text?.trim()) return EMPTY;
    const all = new Set();
    let n = 0;
    const out = text.replace(/https?:\/\/[^\s<>"']+/g, m => { try { const r = cleanUrl(m); r.removed.forEach(x => all.add(x)); n++; return r.url; } catch { return m; } });
    if (!n) throw new Error('We couldn’t find a link here. Links start with http:// or https://.');
    return { [n === 1 && out.trim() === out.match(/https?:\/\/\S+/)?.[0] ? 'value' : 'text']: out.trim(), headline: all.size ? `Removed ${plural(all.size, 'tracker')}` : 'This link was already clean', sub: all.size ? `Took out: ${[...all].join(', ')}.` : 'Nothing to remove.' };
  },
});

tool({
  id: 'dev-github-url', name: 'Read a GitHub link', help: 'Owner, project, branch and file, plus clone and raw links', glyph: 'git',
  words: 'github url parser repository repo owner branch raw link clone url ssh https',
  input: { type: 'text', label: 'Paste a GitHub link', placeholder: 'https://github.com/owner/project/blob/main/src/app.js' }, live: true,
  fits: items => fitText(items, /^(https?:\/\/)?(www\.)?(github\.com|raw\.githubusercontent\.com)\/|^git@github\.com:/i, 90),
  async run({ text }) {
    const t = (text || '').trim();
    if (!t) return EMPTY;
    let owner, repo, kind = 'Project', ref = '', path = '', host;
    let m = t.match(/^git@github\.com:([^/]+)\/(.+?)(\.git)?$/);
    if (m) [, owner, repo] = m;
    else {
      const u = toURL(t); host = u.hostname.replace(/^www\./, '');
      const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (host === 'raw.githubusercontent.com') { [owner, repo, ref, ...path] = parts; kind = 'Raw file'; path = path.join('/'); }
      else if (host === 'github.com') {
        [owner, repo] = parts; repo = repo?.replace(/\.git$/, '');
        const what = parts[2];
        if (what === 'blob' || what === 'tree') { ref = parts[3]; path = parts.slice(4).join('/'); kind = what === 'blob' ? 'File' : path ? 'Folder' : 'Branch'; }
        else if (what === 'issues' || what === 'pull') kind = `${what === 'pull' ? 'Pull request' : 'Issue'}${parts[3] ? ` #${parts[3]}` : 's'}`;
        else if (what === 'commit') { kind = 'Commit'; ref = parts[3]; }
        else if (what === 'releases') kind = 'Releases';
        else if (what) kind = what[0].toUpperCase() + what.slice(1);
      } else throw new Error('This isn’t a GitHub link. It should start with https://github.com/.');
    }
    if (!owner) throw new Error('This GitHub link has no owner or project in it.');
    const rows = [['Kind', repo ? kind : 'Profile'], ['Owner', owner]];
    if (repo) {
      rows.push(['Project', repo]);
      if (ref) rows.push([kind === 'Commit' ? 'Commit' : 'Branch or tag', ref]);
      if (path) rows.push(['Path', path]);
      rows.push(['Web page', `https://github.com/${owner}/${repo}`], ['Clone (HTTPS)', `https://github.com/${owner}/${repo}.git`], ['Clone (SSH)', `git@github.com:${owner}/${repo}.git`]);
      if (path && ref && (kind === 'File' || kind === 'Raw file')) rows.push(['Raw file', `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path}`], ['File page', `https://github.com/${owner}/${repo}/blob/${ref}/${path}`]);
      rows.push(['Download as ZIP', `https://github.com/${owner}/${repo}/archive/${ref && kind !== 'Commit' ? `refs/heads/${ref}` : 'HEAD'}.zip`], ['API', `https://api.github.com/repos/${owner}/${repo}`]);
    }
    return { headline: repo ? `${owner}/${repo}` : owner, rows };
  },
});

// ══ HTTP requests: cURL converter, code generators, a small client ══════

function shellWords(src) {
  const s = src.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  const out = []; let cur = null, i = 0;
  const unclosed = () => { throw new Error('A quote in this command is never closed. Check you copied all of it.'); };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { if (cur !== null) { out.push(cur); cur = null; } i++; continue; }
    cur ??= '';
    if (c === "'") { const j = s.indexOf("'", i + 1); if (j < 0) unclosed(); cur += s.slice(i + 1, j); i = j + 1; }
    else if (c === '$' && s[i + 1] === "'") {
      i += 2;
      while (i < s.length && s[i] !== "'") { if (s[i] === '\\') { const n = s[i + 1]; cur += { n: '\n', t: '\t', r: '\r' }[n] ?? n; i += 2; } else cur += s[i++]; }
      if (i >= s.length) unclosed(); i++;
    } else if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && /["\\$`]/.test(s[i + 1])) { cur += s[i + 1]; i += 2; } else cur += s[i++]; }
      if (i >= s.length) unclosed(); i++;
    } else if (c === '\\') { cur += s[i + 1] ?? ''; i += 2; }
    else { cur += c; i++; }
  }
  if (cur !== null) out.push(cur);
  return out;
}
const basic = user => `Basic ${btoa(String.fromCharCode(...enc(user)))}`;
const hasHeader = (hs, name) => hs.some(([k]) => k.toLowerCase() === name.toLowerCase());
function parseCurl(cmd) {
  const w = shellWords(cmd.trim().replace(/^\$\s*/, ''));
  if (w[0] !== 'curl') throw new Error('A cURL command starts with the word curl, like: curl https://example.com');
  const r = { method: null, url: null, headers: [], data: [], form: [], user: null, get: false, json: false, insecure: false };
  const VALUE = new Set(['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '--retry', '-x', '--proxy', '-c', '--cookie-jar', '-T', '--upload-file', '-r', '--range', '--resolve', '--cacert', '--cert', '--key', '-E']);
  for (let i = 1; i < w.length; i++) {
    let a = w[i];
    const m = a.match(/^(--[\w-]+)=([\s\S]*)$/);
    if (m) { a = m[1]; w.splice(i + 1, 0, m[2]); }
    else if (/^-[XHdAbeuFG]./.test(a)) { w.splice(i + 1, 0, a.slice(2)); a = a.slice(0, 2); }
    const next = () => { if (i + 1 >= w.length) throw new Error(`${a} needs something after it.`); return w[++i]; };
    switch (a) {
      case '-X': case '--request': r.method = next().toUpperCase(); break;
      case '-H': case '--header': { const h = next(), k = h.indexOf(':'); if (k > 0) r.headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]); break; }
      case '-d': case '--data': case '--data-ascii': case '--data-raw': case '--data-binary': r.data.push(next()); break;
      case '--data-urlencode': { const d = next(), k = d.indexOf('='); r.data.push(k >= 0 ? d.slice(0, k + 1) + encodeURIComponent(d.slice(k + 1)) : encodeURIComponent(d)); break; }
      case '--json': r.data.push(next()); r.json = true; break;
      case '-F': case '--form': case '--form-string': r.form.push(next()); break;
      case '-u': case '--user': r.user = next(); break;
      case '-A': case '--user-agent': r.headers.push(['User-Agent', next()]); break;
      case '-b': case '--cookie': r.headers.push(['Cookie', next()]); break;
      case '-e': case '--referer': r.headers.push(['Referer', next()]); break;
      case '-G': case '--get': r.get = true; break;
      case '-I': case '--head': r.method = 'HEAD'; break;
      case '-k': case '--insecure': r.insecure = true; break;
      case '--url': r.url = next(); break;
      default:
        if (VALUE.has(a)) next();
        else if (!a.startsWith('-') && !r.url) r.url = a;
    }
  }
  if (!r.url) throw new Error('This cURL command has no web address in it.');
  let url = /^[a-z][\w+.-]*:\/\//i.test(r.url) ? r.url : `http://${r.url}`;
  let body = r.data.length ? r.data.join('&') : null;
  if (r.get && body != null) { url += (url.includes('?') ? '&' : '?') + body; body = null; }
  const headers = r.headers;
  if (r.json) { if (!hasHeader(headers, 'content-type')) headers.push(['Content-Type', 'application/json']); if (!hasHeader(headers, 'accept')) headers.push(['Accept', 'application/json']); }
  else if (body != null && !hasHeader(headers, 'content-type')) headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
  if (r.user && !hasHeader(headers, 'authorization')) headers.push(['Authorization', basic(r.user)]);
  const form = r.form.map(f => { const k = f.indexOf('='); return [f.slice(0, k), f.slice(k + 1)]; });
  return { method: r.method || (body != null || form.length ? 'POST' : 'GET'), url, headers, body, form, insecure: r.insecure };
}
const js = s => JSON.stringify(s);
const sq = s => /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
const jsonBody = req => { if (req.body == null) return undefined; const ct = (req.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '').toLowerCase(); if (!ct.includes('json')) return undefined; try { return JSON.parse(req.body); } catch { return undefined; } };
const indent = (s, n) => s.replace(/\n/g, '\n' + ' '.repeat(n));
const py = v => v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : typeof v === 'string' ? js(v) : typeof v === 'number' ? String(v)
  : Array.isArray(v) ? `[${v.map(py).join(', ')}]` : `{${Object.entries(v).map(([k, x]) => `${js(k)}: ${py(x)}`).join(', ')}}`;
const pyObj = (o, ind = 4) => { const e = Object.entries(o); return e.length ? `{\n${e.map(([k, v]) => `${' '.repeat(ind)}${js(k)}: ${py(v)},`).join('\n')}\n}` : '{}'; };
const jsObj = (hs, n) => `{\n${hs.map(([k, v]) => `${' '.repeat(n + 2)}${js(k)}: ${js(v)}`).join(',\n')}\n${' '.repeat(n)}}`;
const CODEGEN = {
  fetch(req) {
    const jb = jsonBody(req), opts = [];
    if (req.method !== 'GET') opts.push(`method: ${js(req.method)}`);
    const hs = req.form.length ? req.headers.filter(([k]) => k.toLowerCase() !== 'content-type') : req.headers;
    if (hs.length) opts.push(`headers: ${jsObj(hs, 2)}`);
    let pre = '';
    if (req.form.length) { pre = `const form = new FormData();\n${req.form.map(([k, v]) => v.startsWith('@') ? `form.append(${js(k)}, fileInput.files[0]); // the file ${v.slice(1)}` : `form.append(${js(k)}, ${js(v)});`).join('\n')}\n\n`; opts.push('body: form'); }
    else if (jb !== undefined) opts.push(`body: JSON.stringify(${indent(JSON.stringify(jb, null, 2), 2)})`);
    else if (req.body != null) opts.push(`body: ${js(req.body)}`);
    return `${pre}const response = await fetch(${js(req.url)}${opts.length ? `, {\n  ${opts.join(',\n  ')}\n}` : ''});\n${req.method === 'HEAD' ? 'console.log(response.status);' : 'const data = await response.text(); // or: await response.json()\nconsole.log(response.status, data);'}`;
  },
  axios(req) {
    const jb = jsonBody(req), opts = [`method: ${js(req.method.toLowerCase())}`, `url: ${js(req.url)}`];
    const hs = req.form.length ? req.headers.filter(([k]) => k.toLowerCase() !== 'content-type') : req.headers;
    if (hs.length) opts.push(`headers: ${jsObj(hs, 2)}`);
    let pre = '';
    if (req.form.length) { pre = `const form = new FormData();\n${req.form.map(([k, v]) => v.startsWith('@') ? `form.append(${js(k)}, fs.createReadStream(${js(v.slice(1))}));` : `form.append(${js(k)}, ${js(v)});`).join('\n')}\n\n`; opts.push('data: form'); }
    else if (jb !== undefined) opts.push(`data: ${indent(JSON.stringify(jb, null, 2), 2)}`);
    else if (req.body != null) opts.push(`data: ${js(req.body)}`);
    if (req.insecure) opts.push('httpsAgent: new https.Agent({ rejectUnauthorized: false })');
    return `import axios from 'axios';\n${req.form.some(([, v]) => v.startsWith('@')) ? "import fs from 'fs';\n" : ''}${req.insecure ? "import https from 'https';\n" : ''}\n${pre}const response = await axios({\n  ${opts.join(',\n  ')}\n});\nconsole.log(response.status, response.data);`;
  },
  httpie(req) {
    const parts = ['http'];
    if (req.form.length) parts.push('--form');
    if (req.insecure) parts.push('--verify=no');
    const jb = jsonBody(req);
    if (!req.form.length && req.body != null) parts.push(`--raw ${sq(jb !== undefined ? JSON.stringify(jb) : req.body)}`);
    parts.push(req.method, sq(req.url));
    for (const [k, v] of req.headers) if (!(req.form.length && k.toLowerCase() === 'content-type')) parts.push(sq(`${k}:${v}`));
    for (const [k, v] of req.form) parts.push(v.startsWith('@') ? sq(`${k}@${v.slice(1)}`) : sq(`${k}=${v}`));
    return parts.join(' \\\n  ');
  },
  python(req) {
    const jb = jsonBody(req), args = [js(req.url)];
    let pre = 'import requests\n\n';
    const hs = req.headers.filter(([k]) => !(jb !== undefined && k.toLowerCase() === 'content-type') && !(req.form.length && k.toLowerCase() === 'content-type'));
    if (hs.length) { pre += `headers = ${pyObj(Object.fromEntries(hs))}\n\n`; args.push('headers=headers'); }
    if (req.form.length) {
      const files = req.form.filter(([, v]) => v.startsWith('@')), data = req.form.filter(([, v]) => !v.startsWith('@'));
      if (data.length) { pre += `data = ${pyObj(Object.fromEntries(data))}\n`; args.push('data=data'); }
      if (files.length) { pre += `files = {\n${files.map(([k, v]) => `    ${js(k)}: open(${js(v.slice(1))}, "rb"),`).join('\n')}\n}\n`; args.push('files=files'); }
      pre += '\n';
    } else if (jb !== undefined) { pre += `json_data = ${py(jb)}\n\n`; args.push('json=json_data'); }
    else if (req.body != null) { pre += `data = ${js(req.body)}\n\n`; args.push('data=data'); }
    if (req.insecure) args.push('verify=False');
    const fn = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(req.method) ? req.method.toLowerCase() : null;
    return `${pre}response = requests.${fn || 'request'}(${fn ? '' : `${js(req.method)}, `}${args.join(', ')})\nprint(response.status_code)\nprint(response.text)`;
  },
  curl(req) {
    const parts = ['curl'];
    if (req.method !== 'GET' && !(req.method === 'POST' && (req.body != null || req.form.length))) parts.push(`-X ${req.method}`);
    parts.push(sq(req.url));
    for (const [k, v] of req.headers) parts.push(`-H ${sq(`${k}: ${v}`)}`);
    if (req.body != null) parts.push(`--data-raw ${sq(req.body)}`);
    for (const [k, v] of req.form) parts.push(`-F ${sq(`${k}=${v}`)}`);
    if (req.insecure) parts.push('--insecure');
    return parts.join(' \\\n  ');
  },
};
const TARGETS = [{ value: 'fetch', label: 'JavaScript fetch()' }, { value: 'axios', label: 'JavaScript axios' }, { value: 'python', label: 'Python requests' }, { value: 'httpie', label: 'HTTPie (command line)' }];
tool({
  id: 'dev-curl-convert', name: 'Turn a cURL command into code', help: 'fetch(), axios, Python requests or HTTPie, from a curl command', glyph: 'curl',
  words: 'curl converter curl to fetch curl to python curl to axios httpie requests code generator',
  input: { type: 'text', label: 'Paste a curl command', placeholder: "curl -X POST https://api.example.com/items -H 'Content-Type: application/json' -d '{\"name\":\"Tea\"}'" }, live: true,
  options: [{ id: 'to', label: 'Turn it into', type: 'choice', default: 'fetch', choices: TARGETS }],
  fits: items => fitText(items, /^\$?\s*curl\s/, 95),
  title: () => 'Turn this cURL command into code',
  async run({ text, options }) {
    if (!text?.trim()) return EMPTY;
    const req = parseCurl(text);
    return { text: CODEGEN[options.to](req), sub: `${req.method} ${req.url}` };
  },
});

const headerLines = t => (t || '').split('\n').map(l => l.match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/)).filter(Boolean).map(m => [m[1], m[2]]);
const reqOpts = [
  { id: 'method', label: 'Method', type: 'select', default: 'GET', choices: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(v => ({ value: v, label: v })) },
  { id: 'url', label: 'Web address', type: 'text', default: 'https://httpbin.org/anything', placeholder: 'https://api.example.com/items' },
  { id: 'headers', label: 'Headers (one per line, Name: value)', type: 'textarea', default: 'Accept: application/json', placeholder: 'Authorization: Bearer …' },
  { id: 'body', label: 'Body (for POST, PUT and PATCH)', type: 'textarea', default: '', placeholder: '{"name": "Tea"}' },
];
function reqFrom(o) {
  if (!o.url?.trim()) throw new Error('Type a web address.');
  const url = /^[a-z][\w+.-]*:\/\//i.test(o.url.trim()) ? o.url.trim() : `https://${o.url.trim()}`;
  try { new URL(url); } catch { throw new Error('This web address isn’t complete. It should look like https://example.com/page.'); }
  const headers = headerLines(o.headers);
  const body = o.body && !['GET', 'HEAD'].includes(o.method) ? o.body : null;
  if (body != null && !hasHeader(headers, 'content-type')) { let isJson = false; try { JSON.parse(body); isJson = true; } catch {} headers.push(['Content-Type', isJson ? 'application/json' : 'text/plain']); }
  return { method: o.method, url, headers, body, form: [], insecure: false };
}
tool({
  id: 'dev-request-code', name: 'Write the code for a web request', help: 'Fill in the address and headers; get fetch, axios, Python, HTTPie or curl', glyph: 'GET',
  words: 'http request code generator fetch generator axios generator httpie python requests curl builder api call',
  live: true, showOptions: true,
  options: [...reqOpts, { id: 'to', label: 'Write it as', type: 'select', default: 'fetch', choices: [...TARGETS, { value: 'curl', label: 'cURL (command line)' }] }],
  async run({ options }) { const req = reqFrom(options); return { text: CODEGEN[options.to](req), sub: `${req.method} ${req.url}` }; },
});

tool({
  id: 'dev-http-client', name: 'Send a web request and see the answer', help: 'A small API tester: status, headers and body', glyph: 'API', time: '2 sec',
  words: 'http client api tester rest client postman request response get post fetch',
  about: 'The request goes straight from your browser to the address you type, and nowhere else. Many sites only answer pages on their own site (a safety rule called CORS); if so, we can’t read the answer here. Use “Write the code for a web request” and run it from a terminal instead.',
  showOptions: true, action: 'Send the request',
  options: reqOpts,
  async run({ options, progress }) {
    const req = reqFrom(options);
    progress(null, `Asking ${new URL(req.url).hostname}…`);
    const t0 = performance.now();
    let res;
    try { res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body ?? undefined, credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout(30000) }); }
    catch (e) {
      if (e.name === 'TimeoutError') throw new Error('The site didn’t answer within 30 seconds.');
      throw new Error(`We couldn’t read an answer from ${new URL(req.url).hostname}. Either it can’t be reached (check the address and that you are online), or the site doesn’t let other web pages read its answers (a safety rule called CORS). If it’s CORS, use “Write the code for a web request” and run the code in a terminal.`);
    }
    const ms = Math.round(performance.now() - t0);
    const raw = req.method === 'HEAD' ? '' : await res.text();
    let body = raw;
    if (/json/i.test(res.headers.get('content-type') || '')) { try { body = JSON.stringify(JSON.parse(raw), null, 2); } catch {} }
    const hs = [...res.headers];
    return {
      headline: `${res.status} ${res.statusText || STATUS.find(s => s[0] === res.status)?.[1] || ''}`.trim(), sub: `${ms} ms · ${lib.size(enc(raw).length)}${res.redirected ? ` · moved to ${res.url}` : ''}`,
      table: { head: ['Header', 'Value'], rows: hs.length ? hs : [['(none visible)', 'The site only lets pages see a few headers.']] },
      text: body || '(empty)',
    };
  },
});

// ══ Formatters and minifiers ═══════════════════════════════════════════

const PRETTIER = 'https://cdn.jsdelivr.net/npm/prettier@3.3.3/';
const SQLFMT = 'https://cdn.jsdelivr.net/npm/sql-formatter@15.4.5/+esm';
const TERSER = 'https://cdn.jsdelivr.net/npm/terser@5.36.0/dist/bundle.min.js'; // its +esm build doesn't load
const firstLine = m => String(m || '').split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
const where = m => { const p = String(m || '').match(/\((\d+):(\d+)\)/); return p ? ` (line ${p[1]}, column ${p[2]})` : ''; };
const ind = o => o.indent === 'tab' ? '\t' : ' '.repeat(Number(o.indent) || 2);
async function prettier(code, parser, plugins, o, lang) {
  const [p, ...pl] = await Promise.all([lib.esm(`${PRETTIER}standalone.mjs`), ...plugins.map(n => lib.esm(`${PRETTIER}plugins/${n}.mjs`))]);
  try { return await p.format(code, { parser, plugins: pl.map(m => m.default ?? m), tabWidth: o.indent === 'tab' ? 2 : Number(o.indent) || 2, useTabs: o.indent === 'tab', printWidth: 100 }); }
  catch (e) { throw new Error(`We couldn’t read this as ${lang}${where(e.message)}: ${firstLine(e.message)}`); }
}
// Hide strings (and other spans) while squeezing whitespace, then put them back.
function protect(s, re) { const keep = []; return { s: s.replace(re, m => `\u0000${keep.push(m) - 1}\u0000`), back: t => t.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]) }; }
function minCss(src) {
  const p = protect(src, /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|url\([^)]*\)/g);
  return p.back(p.s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/:\s+/g, ':').replace(/;}/g, '}').trim());
}
function minHtml(src) {
  const p = protect(src, /<(pre|textarea|script|style)\b[\s\S]*?<\/\1\s*>/gi);
  return p.back(p.s.replace(/<!--(?!\[if)[\s\S]*?-->/g, '').replace(/(>|\u0000)\s*\n\s*(?=<|\u0000)/g, '$1').replace(/\s{2,}/g, ' ').trim());
}
function minSql(src) {
  const p = protect(src, /'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`/g);
  return p.back(p.s.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').replace(/\s*([(),;=])\s*/g, '$1').replace(/,/g, ', ').trim());
}
const xmlTokens = s => s.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/?[^>]+>|[^<]+/g) || [];
function checkXml(s) {
  const err = new DOMParser().parseFromString(s, 'application/xml').querySelector('parsererror');
  if (err) throw new Error(`This isn’t valid XML: ${(err.querySelector('div')?.textContent || err.textContent).split('\n')[0].trim()}`);
}
function prettyXml(s, pad) {
  checkXml(s);
  const t = xmlTokens(s), out = [];
  let depth = 0;
  for (let k = 0; k < t.length; k++) {
    const x = t[k];
    if (!x.startsWith('<')) { const v = x.trim(); if (v) out.push(pad.repeat(depth) + v); continue; }
    if (x.startsWith('</')) { depth = Math.max(0, depth - 1); out.push(pad.repeat(depth) + x); continue; }
    const leaf = /\/>$/.test(x) || /^<[?!]/.test(x);
    if (!leaf && t[k + 1] && !t[k + 1].startsWith('<') && t[k + 2]?.startsWith('</')) { out.push(pad.repeat(depth) + x + t[k + 1].trim() + t[k + 2]); k += 2; continue; }
    if (!leaf && t[k + 1]?.startsWith('</')) { out.push(pad.repeat(depth) + x + t[k + 1]); k += 1; continue; }
    out.push(pad.repeat(depth) + x);
    if (!leaf) depth++;
  }
  return out.join('\n');
}
const minXml = s => { checkXml(s); return xmlTokens(s).map(x => x.startsWith('<') ? x : x.trim() ? x : '').join(''); };
const INDENT = { id: 'indent', label: 'Indent with', type: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' }] };
function formatter({ id, lang, name, help, words, glyph, kinds, exts, ext, placeholder, neat, small, extra = [] }) {
  tool({
    id, name, help, words, glyph, time: '1 sec',
    input: { type: 'text', label: `Paste your ${lang}`, placeholder, accept: exts.map(e => `.${e}`).join(',') }, live: true,
    options: [{ id: 'style', label: 'Make it', type: 'choice', default: 'neat', choices: [{ value: 'neat', label: 'Neat and indented', help: 'Easy to read' }, { value: 'small', label: 'As small as possible', help: 'Minified: no spaces, no comments' }] }, INDENT, ...extra],
    fits: items => items.length === 1 && !items[0].pasted && kinds.includes(items[0].kind) && exts.includes(lib.ext(items[0].file)) ? (ext === 'xml' ? 30 : 60) : 0,
    async run({ text, items, options }) {
      const src = await textOf(text, items);
      if (!src.trim()) return EMPTY;
      const out = options.style === 'small' ? await small(src, options) : await neat(src, options);
      const a = enc(src).length, b = enc(out).length;
      return { text: out, sub: `${plural(out.split('\n').length, 'line')} · ${lib.size(b)}${options.style === 'small' && a ? ` · ${Math.max(0, lib.pct(a, b))}% smaller` : ''}`, files: [{ blob: lib.textBlob(out), name: `${options.style === 'small' ? 'min' : 'formatted'}.${ext}` }], label: { save: 'Save as a file' } };
    },
  });
}
formatter({
  id: 'dev-format-js', lang: 'JavaScript', name: 'Tidy or shrink JavaScript', help: 'Format code neatly with Prettier, or minify it with Terser', glyph: 'JS',
  words: 'javascript formatter beautifier prettier minify minifier uglify terser js format typescript jsx', kinds: ['code', 'text'], exts: ['js', 'mjs', 'cjs', 'jsx'], ext: 'js',
  placeholder: 'function hi(name){return "Hello, "+name}',
  neat: (s, o) => prettier(s, 'babel', ['babel', 'estree'], o, 'JavaScript'),
  async small(s) {
    const { minify } = await lib.script(TERSER, 'Terser');
    try { return (await minify(s, { compress: true, mangle: true })).code || ''; } catch (e) { throw new Error(`We couldn’t read this as JavaScript${e.line ? ` (line ${e.line}, column ${e.col + 1})` : ''}: ${firstLine(e.message)}`); }
  },
});
formatter({
  id: 'dev-format-css', lang: 'CSS', name: 'Tidy or shrink CSS', help: 'Format a style sheet neatly, or minify it', glyph: 'CSS',
  words: 'css formatter beautifier prettier minify minifier stylesheet scss less format', kinds: ['code', 'text'], exts: ['css', 'scss', 'less'], ext: 'css',
  placeholder: 'body{margin:0;font:16px/1.5 sans-serif}',
  neat: (s, o) => prettier(s, 'css', ['postcss'], o, 'CSS'),
  small: async s => minCss(s),
});
formatter({
  id: 'dev-format-html', lang: 'HTML', name: 'Tidy or shrink HTML', help: 'Format a web page neatly, or minify it', glyph: 'HTML',
  words: 'html formatter beautifier prettier minify minifier format markup pretty print', kinds: ['html', 'text', 'code'], exts: ['html', 'htm'], ext: 'html',
  placeholder: '<ul><li>One</li><li>Two</li></ul>',
  neat: (s, o) => prettier(s, 'html', ['html', 'postcss', 'babel', 'estree'], o, 'HTML'),
  small: async s => minHtml(s),
});
formatter({
  id: 'dev-format-xml', lang: 'XML', name: 'Tidy or shrink XML', help: 'Indent XML neatly so you can read it, or squeeze it', glyph: 'XML',
  words: 'xml formatter beautifier pretty print minify xml format indent validate', kinds: ['xml', 'text', 'svg'], exts: ['xml', 'svg', 'rss', 'plist', 'xsd', 'xsl', 'config', 'csproj'], ext: 'xml',
  placeholder: '<note><to>Jane</to><body>Hi</body></note>',
  neat: async (s, o) => prettyXml(s, ind(o)),
  small: async s => minXml(s),
});
const SQL_LANGS = [['sql', 'Standard SQL'], ['postgresql', 'PostgreSQL'], ['mysql', 'MySQL'], ['mariadb', 'MariaDB'], ['sqlite', 'SQLite'], ['tsql', 'SQL Server (T-SQL)'], ['plsql', 'Oracle PL/SQL'], ['bigquery', 'BigQuery'], ['snowflake', 'Snowflake'], ['redshift', 'Redshift'], ['spark', 'Spark']];
formatter({
  id: 'dev-format-sql', lang: 'SQL', name: 'Tidy or shrink SQL', help: 'Format a query neatly, one clause per line', glyph: 'SQL',
  words: 'sql formatter beautifier pretty print query format minify mysql postgres', kinds: ['code', 'text'], exts: ['sql'], ext: 'sql',
  placeholder: 'select id,name from users where active=1 order by name',
  extra: [{ id: 'dialect', label: 'Kind of SQL', type: 'select', default: 'sql', choices: SQL_LANGS.map(([value, label]) => ({ value, label })) },
    { id: 'kw', label: 'Keywords like SELECT', type: 'select', default: 'upper', choices: [{ value: 'upper', label: 'IN CAPITALS' }, { value: 'lower', label: 'in lower case' }, { value: 'preserve', label: 'As I typed them' }] }],
  async neat(s, o) {
    const { format } = await lib.esm(SQLFMT);
    try { return format(s, { language: o.dialect, keywordCase: o.kw, tabWidth: o.indent === 'tab' ? 2 : Number(o.indent) || 2, useTabs: o.indent === 'tab' }); }
    catch (e) { throw new Error(`We couldn’t read this as ${SQL_LANGS.find(l => l[0] === o.dialect)?.[1] || 'SQL'}: ${firstLine(e.message)}`); }
  },
  small: async s => minSql(s),
});

// A pasted list → IN ('a', 'b', 'c'). Splitting, quoting and the read-back check run in the CleverLang core.
tool({
  id: 'dev-sql-in', name: 'Turn a list into a SQL IN list', help: 'Paste IDs or names, one per line; get IN (\'a\', \'b\') ready for a query', glyph: 'IN()',
  words: 'sql in clause list to sql in quotes comma separated ids where in query values column to in list',
  input: { type: 'text', label: 'Paste your values, one per line or with commas', placeholder: '1001\n1002\n1003', accept: '.txt,.csv' }, live: true,
  options: [
    { id: 'split', label: 'Values are separated by', type: 'select', default: 'any', choices: [{ value: 'any', label: 'Line breaks, commas, semicolons or tabs' }, { value: 'lines', label: 'Line breaks only' }] },
    { id: 'quote', label: 'Quotes', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Only when needed (none if all are numbers)' }, { value: 'all', label: 'Quote every value' }, { value: 'num', label: 'Leave numbers bare, quote the rest' }] },
    { id: 'dedupe', label: 'Leave out repeats', type: 'check', default: true },
    { id: 'trim', label: 'Remove spaces around each value', type: 'check', default: true },
    { id: 'wrap', label: 'One value per line', type: 'check', default: false }],
  verified: 'Proven for every character: a value left without quotes can only hold digits, a sign, a point or an e, so it can never end the list or start a new statement. Tested on thousands of random lists: every \' inside a value is doubled, and reading the IN list back gives exactly your values.',
  async run({ text, items, options: o }) {
    text = await textOf(text, items);
    if (!text.trim()) return EMPTY;
    const a = await api(), tb = enc(text);
    const flags = (o.dedupe ? 1 : 0) | (o.trim ? 2 : 0) | (o.split === 'lines' ? 4 : 0) | (o.wrap ? 8 : 0) | ({ auto: 0, all: 1, num: 2 }[o.quote] ?? 0) << 4;
    const out = a.sqlIn(tb, flags);
    if (!out.length) return { sub: 'There are no values here yet. Put each one on its own line.' };
    const n = Number(a.sqlCount(tb, flags)), all = Number(a.sqlCount(tb, flags & ~1));
    const s = dec(out);
    return {
      text: s, sub: `${plural(n, 'value')}${all > n ? ` (${plural(all - n, 'repeat')} left out)` : ''}.${n > 1000 ? ' Oracle allows at most 1,000 values in one IN list.' : ''}`,
      files: [{ blob: lib.textBlob(s, 'text/plain'), name: 'in-list.sql' }],
      checks: [{ doing: 'Reading the list back…', run: async () => {
        const back = a.sqlInParse(out), want = a.sqlValues(tb, flags);
        const same = back.length === want.length && back.every((x, i) => x === want[i]);
        return same ? { ok: true, text: `Checked: the list reads back as exactly your ${plural(n, 'value')}.` } : { ok: false, text: 'The list did not read back the same. Please tell us what you pasted.' };
      } }],
    };
  },
});

// ══ Cron═══════════════════════════════════════════════════════════════

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CRON_FIELDS = [
  { key: 'minute', min: 0, max: 59 }, { key: 'hour', min: 0, max: 23 }, { key: 'dom', min: 1, max: 31, label: 'day of the month' },
  { key: 'month', min: 1, max: 12, names: MONTHS.map(m => m.slice(0, 3).toLowerCase()) }, { key: 'dow', min: 0, max: 7, names: DAYS.map(d => d.slice(0, 3).toLowerCase()), label: 'day of the week' },
];
// Reading the schedule and finding the next times run in the CleverLang core; the words stay here.
const NEVER = 0xffffffffffffffffn;
async function parseCron(expr) {
  const a = await api(), t = enc(expr), r = BigInt(a.cronCheck(t));
  if (r === 9n) return { reboot: true };
  if (r) {
    const code = Number(r & 255n), f = CRON_FIELDS[Number((r >> 8n) & 255n)], name = f?.label || f?.key, bad = dec(a.cronBadText(t));
    if (code === 1) throw new Error(r >> 32n === 6n ? 'This has 6 parts. Standard cron has 5: minute, hour, day of the month, month, day of the week. (Some systems put seconds first; remove them.)' : 'A cron schedule has 5 parts separated by spaces: minute, hour, day of the month, month and day of the week. Like: 30 9 * * 1-5');
    if (code === 2) throw new Error(`We couldn’t read “${bad}” in the ${name} part.`);
    if (code === 3) throw new Error(`The step after / in the ${name} part must be 1 or more.`);
    if (code === 4) throw new Error(`“${bad}” can’t be a ${name}. Use ${f.min} to ${f.max}${f.names ? ` or names like ${f.names[0].toUpperCase()}` : ''}.`);
    throw new Error(`In the ${name} part, ${(r >> 16n) & 255n}-${(r >> 24n) & 255n} goes backwards.`);
  }
  const parts = dec(a.cronText(t)).split(' ');
  return { t, ...Object.fromEntries(CRON_FIELDS.map((f, i) => {
    const m = BigInt(a.cronField(t, i));
    return [f.key, { set: new Set(Array.from({ length: 60 }, (_, v) => v).filter(v => (m >> BigInt(v)) & 1n)), any: m >> 63n === 1n, src: parts[i] }];
  })) };
}
// The next n times, as Dates on this computer's clock. The core counts minutes on a plain calendar.
async function nextRuns(c, n, from = new Date()) {
  const a = await api(), out = [];
  let skipped = 0;
  let m = BigInt(Math.floor(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate(), from.getHours(), from.getMinutes()) / 60000));
  while (out.length < n) {
    m = a.cronNext(c.t, m);
    if (m === NEVER) break;
    const u = new Date(Number(m) * 60000), d = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes());
    if (d.getHours() === u.getUTCHours() && d.getMinutes() === u.getUTCMinutes()) out.push(d); // a time the clock skips (summer time starts) doesn't happen
    else if (++skipped > 400) break; // only times the clock skips: stop rather than search for ever
  }
  return out;
}
const two = n => String(n).padStart(2, '0');
const listWords = a => a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const ord = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
// One field in words, e.g. "every 15 minutes", "Monday to Friday"
function fieldWords(fld, f, nameOf) {
  if (fld.any) return null;
  return listWords(fld.src.split(',').map(part => {
    const [range, step] = part.split('/');
    const one = v => nameOf(Number(f.api.cronValue(enc(v), CRON_FIELDS.findIndex(g => g.key === f.key))));
    if (range === '*' || range === '?') return `every ${step} ${f.unit || f.key}s`;
    if (range.includes('-')) { const [a, b] = range.split('-'); return `${step ? `every ${step} ${f.unit || f.key}s from ` : ''}${one(a)} to ${one(b)}`; }
    return step ? `every ${step} ${f.unit || f.key}s from ${one(range)}` : one(range);
  }));
}
function describeCron(c, api) {
  const mins = [...c.minute.set], hours = [...c.hour.set];
  const simple = s => /^[\d,]+$/.test(s);
  let time;
  if (c.minute.any && c.hour.any) time = 'Every minute';
  else if (simple(c.minute.src) && simple(c.hour.src) && mins.length * hours.length <= 8) time = `At ${listWords(hours.flatMap(h => mins.map(m => `${two(h)}:${two(m)}`)))}`;
  else {
    const mw = c.minute.any ? 'every minute' : /^\*\/\d+$/.test(c.minute.src) ? `every ${c.minute.src.slice(2)} minutes` : simple(c.minute.src) ? `at minute ${listWords(mins.map(String))}` : `at minutes ${fieldWords(c.minute, { ...CRON_FIELDS[0], unit: 'minute', api }, String)}`;
    const hw = c.hour.any ? (simple(c.minute.src) ? 'past every hour' : '') : /^\*\/\d+$/.test(c.hour.src) ? `past every ${c.hour.src.slice(2)} hours` : /^\d+-\d+$/.test(c.hour.src) ? `between ${two(hours[0])}:00 and ${two(hours.at(-1))}:59` : `during the ${listWords(hours.map(h => `${two(h)}:00`))} hour${hours.length > 1 ? 's' : ''}`;
    time = `${mw[0].toUpperCase()}${mw.slice(1)}${hw ? ` ${hw}` : ''}`;
  }
  const dom = fieldWords(c.dom, { ...CRON_FIELDS[2], unit: 'day', api }, n => `the ${ord(n)}`);
  const dow = fieldWords(c.dow, { ...CRON_FIELDS[4], unit: 'day', api }, n => DAYS[n]);
  const mon = fieldWords(c.month, { ...CRON_FIELDS[3], unit: 'month', api }, n => MONTHS[n - 1]);
  let days = '';
  if (dom && dow) days = `, on ${dom} of the month, and also on every ${dow}`;
  else if (dom) days = `, on ${dom} of the month`;
  else if (dow) days = `, ${/ to /.test(dow) ? dow : `on ${dow.split(' and ').length > 1 ? dow.replace(/(\w+day)/g, '$1s') : `${dow}s`}`}`;
  return `${time}${days}${mon ? `, in ${mon}` : ''}${!days && !mon && /^At \d/.test(time) ? ', every day' : ''}.`;
}
const CRON_RE = /^(@\w+|([\d*?,\/-]+|[a-z]{3}(-[a-z]{3})?)( +([\d*?,\/-]+|[a-z,-]{3,})){4})$/i;
tool({
  id: 'dev-cron', name: 'Explain a cron schedule', help: 'What */15 9-17 * * 1-5 means, in plain English, and when it runs next', glyph: '* * *',
  words: 'cron expression explainer crontab parser schedule describe next run times cronjob',
  input: { type: 'text', label: 'Your cron schedule', placeholder: '*/15 9-17 * * 1-5' }, live: true,
  fits: items => fitText(items, CRON_RE, 90),
  title: () => 'Explain this cron schedule',
  verified: 'Checked on thousands of random schedules and times: the next time is always later than now, fits every part of the schedule, and is the very first one that does (no time is skipped). The calendar is checked the same way: every date is a real date, and days, dates and weekdays always match.',
  async run({ text }) {
    if (!text?.trim()) return EMPTY;
    const c = await parseCron(text);
    if (c.reboot) return { headline: 'Once, each time the computer starts up.' };
    const runs = await nextRuns(c, 5);
    const parts = text.trim().split(/\s+/);
    return {
      headline: describeCron(c, await api()), sub: runs.length ? 'Next times, in your time zone:' : 'This schedule never happens (for example, 30 February).',
      rows: runs.map((d, i) => [i === 0 ? 'Next' : `Then`, `${d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${relative(d.getTime())})`]),
      table: parts.length === 5 ? { head: ['Part', 'You wrote', 'Allowed'], rows: [['Minute', parts[0], '0–59'], ['Hour', parts[1], '0–23'], ['Day of the month', parts[2], '1–31'], ['Month', parts[3], '1–12 or JAN–DEC'], ['Day of the week', parts[4], '0–6 (0 is Sunday) or SUN–SAT']] } : undefined,
    };
  },
});

// ══ References ═════════════════════════════════════════════════════════

const searchRows = (rows, q) => {
  const words = (q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter(r => { const t = r.join(' ').toLowerCase(); return words.every(w => t.includes(w)); }) : rows;
};
const refTool = ({ id, name, help, words, glyph, placeholder, head, rows, fitsRe, best, verified }) => tool({
  id, name, help, words, glyph, verified, input: { type: 'text', label: 'Search (or leave empty to see them all)', placeholder, file: false }, live: true,
  fits: fitsRe ? items => fitText(items, fitsRe, 70) : undefined,
  async run({ text }) {
    const list = searchRows(await rows(), text);
    if (!list.length) return { headline: 'Nothing found', sub: `Nothing matches “${text.trim()}”. Try fewer or other words.` };
    return { ...(best ? best(list, text) : {}), sub: text?.trim() ? plural(list.length, 'result') : `All ${list.length}.`, table: { head, rows: list.map(r => r.map(String)) } };
  },
});

const STATUS = [
  [100, 'Continue', 'Go on, send the rest of the request.'], [101, 'Switching Protocols', 'The server is changing protocol, e.g. to WebSocket.'], [103, 'Early Hints', 'Start loading these files while the answer is prepared.'],
  [200, 'OK', 'It worked.'], [201, 'Created', 'It worked and something new was made.'], [202, 'Accepted', 'Received; it will be done later.'], [203, 'Non-Authoritative Information', 'It worked, but a proxy changed the answer.'],
  [204, 'No Content', 'It worked; there is nothing to send back.'], [205, 'Reset Content', 'It worked; clear the form.'], [206, 'Partial Content', 'Here is the part of the file you asked for.'],
  [207, 'Multi-Status', 'Several answers in one (WebDAV).'], [208, 'Already Reported', 'Listed already (WebDAV).'], [226, 'IM Used', 'Here are the changes (delta encoding).'],
  [300, 'Multiple Choices', 'There are several versions; pick one.'], [301, 'Moved Permanently', 'It has a new address for good. Update your links.'], [302, 'Found', 'It is at another address for now.'],
  [303, 'See Other', 'Go and GET the answer at another address.'], [304, 'Not Modified', 'Nothing changed; use the copy you have.'], [307, 'Temporary Redirect', 'It is at another address for now; send the same request there.'],
  [308, 'Permanent Redirect', 'It has a new address for good; send the same request there.'],
  [400, 'Bad Request', 'The request is wrong or garbled.'], [401, 'Unauthorized', 'You need to sign in (or your token is wrong).'], [402, 'Payment Required', 'You need to pay first.'],
  [403, 'Forbidden', 'You are signed in but not allowed to do this.'], [404, 'Not Found', 'There is nothing at this address.'], [405, 'Method Not Allowed', 'This address doesn’t accept this method (e.g. POST).'],
  [406, 'Not Acceptable', 'The server can’t answer in the format you asked for.'], [407, 'Proxy Authentication Required', 'Sign in to the proxy first.'], [408, 'Request Timeout', 'The request took too long to arrive.'],
  [409, 'Conflict', 'It clashes with the current state (e.g. an edit conflict).'], [410, 'Gone', 'It was here, and is gone for good.'], [411, 'Length Required', 'Say how long the body is (Content-Length).'],
  [412, 'Precondition Failed', 'A condition you set (e.g. If-Match) isn’t true.'], [413, 'Content Too Large', 'What you sent is too big.'], [414, 'URI Too Long', 'The address is too long.'],
  [415, 'Unsupported Media Type', 'The server doesn’t accept this kind of data.'], [416, 'Range Not Satisfiable', 'The part of the file you asked for doesn’t exist.'], [417, 'Expectation Failed', 'The Expect header can’t be met.'],
  [418, 'I’m a teapot', 'A joke from 1998: the teapot refuses to make coffee.'], [421, 'Misdirected Request', 'This server can’t answer for this address.'], [422, 'Unprocessable Content', 'The data is well-formed but doesn’t make sense (e.g. failed validation).'],
  [423, 'Locked', 'It is locked (WebDAV).'], [424, 'Failed Dependency', 'An earlier request it depends on failed.'], [425, 'Too Early', 'Not safe to process yet (replay risk).'],
  [426, 'Upgrade Required', 'Switch to a newer protocol.'], [428, 'Precondition Required', 'Send a condition such as If-Match.'], [429, 'Too Many Requests', 'Slow down: you’ve sent too many requests.'],
  [431, 'Request Header Fields Too Large', 'The headers are too big.'], [451, 'Unavailable For Legal Reasons', 'Blocked for legal reasons.'],
  [500, 'Internal Server Error', 'Something broke on the server.'], [501, 'Not Implemented', 'The server can’t do this at all.'], [502, 'Bad Gateway', 'A server in the middle got a bad answer.'],
  [503, 'Service Unavailable', 'The server is down or too busy. Try later.'], [504, 'Gateway Timeout', 'A server in the middle waited too long.'], [505, 'HTTP Version Not Supported', 'The server doesn’t speak this HTTP version.'],
  [506, 'Variant Also Negotiates', 'The server is set up wrongly.'], [507, 'Insufficient Storage', 'The server is out of space (WebDAV).'], [508, 'Loop Detected', 'The server found an endless loop.'],
  [510, 'Not Extended', 'More extensions are needed.'], [511, 'Network Authentication Required', 'Sign in to the network (e.g. hotel Wi-Fi).'],
];
refTool({
  id: 'dev-http-status', name: 'Look up an HTTP status code', help: 'What 404, 301, 500 and the rest mean, in plain words', glyph: '404',
  words: 'http status codes list 404 500 301 302 401 403 response code meaning reference', placeholder: '404  or  redirect',
  head: ['Code', 'Name', 'What it means'], rows: () => STATUS.map(([c, n, m]) => [c, n, `${m} ${c < 200 ? '(Information)' : c < 300 ? '(Success)' : c < 400 ? '(Redirect)' : c < 500 ? '(Problem with the request)' : '(Server problem)'}`]),
  fitsRe: /^[1-5]\d\d$/,
  best: (list, q) => /^\d{3}$/.test(q?.trim()) && list.length === 1 ? { headline: `${list[0][0]} ${list[0][1]}`, value: undefined } : {},
});

const MIME = `aac audio/aac AAC sound|abw application/x-abiword AbiWord document|apng image/apng Moving PNG|arc application/x-freearc Archive|avif image/avif AVIF picture|avi video/x-msvideo AVI video|azw application/vnd.amazon.ebook Kindle e-book|bin application/octet-stream Any binary data|bmp image/bmp Bitmap picture|bz application/x-bzip BZip archive|bz2 application/x-bzip2 BZip2 archive|cda application/x-cdf CD audio track|csh application/x-csh C shell script|css text/css Style sheet|csv text/csv Spreadsheet as text|doc application/msword Word document (old)|docx application/vnd.openxmlformats-officedocument.wordprocessingml.document Word document|eot application/vnd.ms-fontobject Embedded OpenType font|epub application/epub+zip E-book|gz application/gzip Gzip archive|gif image/gif GIF picture|heic image/heic iPhone photo|heif image/heif HEIF picture|htm text/html Web page|html text/html Web page|ico image/vnd.microsoft.icon Icon|ics text/calendar Calendar event|jar application/java-archive Java archive|jpeg image/jpeg JPEG photo|jpg image/jpeg JPEG photo|js text/javascript JavaScript|json application/json JSON data|jsonld application/ld+json JSON-LD data|jxl image/jxl JPEG XL picture|md text/markdown Markdown text|mid audio/midi MIDI music|midi audio/midi MIDI music|mjs text/javascript JavaScript module|mkv video/x-matroska Matroska video|mov video/quicktime QuickTime video|mp3 audio/mpeg MP3 sound|mp4 video/mp4 MP4 video|m4a audio/mp4 AAC sound (Apple)|mpeg video/mpeg MPEG video|mpkg application/vnd.apple.installer+xml Apple installer|odp application/vnd.oasis.opendocument.presentation OpenDocument slides|ods application/vnd.oasis.opendocument.spreadsheet OpenDocument spreadsheet|odt application/vnd.oasis.opendocument.text OpenDocument text|oga audio/ogg Ogg sound|ogv video/ogg Ogg video|ogx application/ogg Ogg file|opus audio/ogg Opus sound|otf font/otf OpenType font|png image/png PNG picture|pdf application/pdf PDF|php application/x-httpd-php PHP page|ppt application/vnd.ms-powerpoint PowerPoint (old)|pptx application/vnd.openxmlformats-officedocument.presentationml.presentation PowerPoint|rar application/vnd.rar RAR archive|rtf application/rtf Rich Text|sh application/x-sh Shell script|svg image/svg+xml SVG drawing|tar application/x-tar Tar archive|tif image/tiff TIFF picture|tiff image/tiff TIFF picture|ts video/mp2t MPEG transport stream|ttf font/ttf TrueType font|txt text/plain Plain text|vsd application/vnd.visio Visio drawing|wasm application/wasm WebAssembly|wav audio/wav WAV sound|weba audio/webm WebM sound|webm video/webm WebM video|webmanifest application/manifest+json Web app manifest|webp image/webp WebP picture|woff font/woff Web font|woff2 font/woff2 Web font 2|xhtml application/xhtml+xml XHTML page|xls application/vnd.ms-excel Excel (old)|xlsx application/vnd.openxmlformats-officedocument.spreadsheetml.sheet Excel spreadsheet|xml application/xml XML data|xul application/vnd.mozilla.xul+xml XUL|yaml application/yaml YAML settings|yml application/yaml YAML settings|zip application/zip ZIP archive|7z application/x-7z-compressed 7-Zip archive|3gp video/3gpp 3GPP video|3g2 video/3gpp2 3GPP2 video|flac audio/flac FLAC sound|aiff audio/aiff AIFF sound|vcf text/vcard Contact card|srt application/x-subrip Subtitles|vtt text/vtt Web subtitles|toml application/toml TOML settings|py text/x-python Python code|ps1 text/plain PowerShell script|apk application/vnd.android.package-archive Android app|dmg application/x-apple-diskimage Mac disk image|exe application/vnd.microsoft.portable-executable Windows program|msi application/x-msi Windows installer|deb application/vnd.debian.binary-package Debian package|rpm application/x-rpm RPM package|iso application/x-iso9660-image Disc image|psd image/vnd.adobe.photoshop Photoshop file|ai application/postscript Illustrator file|eps application/postscript EPS drawing|form application/x-www-form-urlencoded Web form data|multipart multipart/form-data Web form with files|ndjson application/x-ndjson JSON lines|sse text/event-stream Server-sent events`
  .split('|').map(l => { const [e, t, ...w] = l.split(' '); return [/^(form|multipart|sse)$/.test(e) ? '—' : `.${e}`, t, w.join(' ')]; });
refTool({
  id: 'dev-mime', name: 'Look up a MIME type', help: 'The content type for a file ending, or the ending for a type', glyph: 'MIME',
  words: 'mime types list content-type media type file extension lookup reference', placeholder: '.webp  or  image/png',
  head: ['File ending', 'MIME type', 'What it is'], rows: () => MIME,
  best: list => list.length === 1 ? { value: list[0][1] } : {},
});

const HEADERS = `Accept|Request|Which kinds of answer you can read, e.g. application/json.
Accept-Encoding|Request|Which compression you understand (gzip, br, zstd).
Accept-Language|Request|Which languages you prefer.
Authorization|Request|Your credentials, e.g. Bearer <token> or Basic <base64>.
Cache-Control|Both|How long copies may be kept, e.g. no-store, max-age=3600.
Connection|Both|Keep the connection open (keep-alive) or close it.
Content-Disposition|Response|Show the file, or download it with this name (attachment; filename="a.pdf").
Content-Encoding|Response|How the body is compressed.
Content-Length|Both|Size of the body in bytes.
Content-Security-Policy|Response|Which scripts, styles and sites a page may load. Stops many attacks.
Content-Type|Both|What kind of data the body is, e.g. text/html; charset=utf-8.
Cookie|Request|Cookies the browser sends back.
Set-Cookie|Response|Asks the browser to store a cookie (with HttpOnly, Secure, SameSite).
Date|Response|When the answer was made.
ETag|Response|A fingerprint of this version, for caching.
If-None-Match|Request|Send it only if the ETag changed (else 304).
If-Modified-Since|Request|Send it only if it changed since this date.
Last-Modified|Response|When it last changed.
Expires|Response|When the copy becomes stale (old style; use Cache-Control).
Host|Request|Which site you want on this server.
Location|Response|Where to go next (redirects, or a new item after 201).
Origin|Request|Which site the request comes from (for CORS).
Referer|Request|The page the person came from.
Referrer-Policy|Response|How much of the address to send as Referer.
User-Agent|Request|Which browser or program is asking.
Access-Control-Allow-Origin|Response|CORS: which other sites may read this answer (* or one origin).
Access-Control-Allow-Methods|Response|CORS: which methods other sites may use.
Access-Control-Allow-Headers|Response|CORS: which request headers other sites may send.
Access-Control-Allow-Credentials|Response|CORS: may other sites send cookies along.
Access-Control-Expose-Headers|Response|CORS: which response headers other sites may read.
Access-Control-Max-Age|Response|CORS: how long the preflight answer is kept.
Access-Control-Request-Method|Request|CORS preflight: the method that will be used.
Strict-Transport-Security|Response|Always use HTTPS for this site (HSTS).
X-Content-Type-Options|Response|nosniff: don’t guess the type; trust Content-Type.
X-Frame-Options|Response|May other sites put this page in a frame (DENY, SAMEORIGIN).
Permissions-Policy|Response|Which features (camera, location…) the page may use.
Cross-Origin-Opener-Policy|Response|Keep the page apart from pop-ups of other sites.
Cross-Origin-Embedder-Policy|Response|Only load things that allow it (needed for some fast features).
Cross-Origin-Resource-Policy|Response|Which sites may load this file.
Range|Request|Ask for part of a file, e.g. bytes=0-999.
Accept-Ranges|Response|The server can send parts of files.
Content-Range|Response|Which part of the file this is.
Retry-After|Response|How long to wait before trying again (429, 503).
Vary|Response|Which request headers change the answer (for caches).
Upgrade|Both|Switch protocol, e.g. to websocket.
WWW-Authenticate|Response|How to sign in (sent with 401).
X-Forwarded-For|Request|The original visitor’s address, added by proxies.
X-Forwarded-Proto|Request|Whether the visitor used http or https, added by proxies.
X-Requested-With|Request|Often XMLHttpRequest: sent by some JavaScript libraries.
Forwarded|Request|The standard form of X-Forwarded-For / -Proto.
Server|Response|Which server software answered.
Age|Response|How many seconds a cache has held this copy.
Link|Response|Related files, e.g. preload hints or next page.
Prefer|Request|Preferences, e.g. return=minimal.
DNT|Request|Do Not Track (old; mostly ignored).
Sec-Fetch-Site|Request|Browser says: same site, other site, or typed in.
Sec-Fetch-Mode|Request|Browser says: navigate, cors, no-cors…
Sec-CH-UA|Request|Browser brand and version (client hints).
Idempotency-Key|Request|A unique key so a retried payment or order is done only once.`.split('\n').map(l => l.split('|'));
refTool({
  id: 'dev-http-headers', name: 'Look up an HTTP header', help: 'What Content-Type, Cache-Control, CORS headers and others do', glyph: 'H:',
  words: 'http headers reference list request response cors cache-control content-type security headers', placeholder: 'cache  or  cors',
  head: ['Header', 'Sent in', 'What it does'], rows: () => HEADERS,
});

const GIT = `Start a new project here|git init
Copy a project from a web address|git clone <address>
See what changed|git status
See the changes line by line|git diff
See the staged changes|git diff --staged
Get a file ready to save|git add <file>
Get every change ready|git add -A
Save the changes (commit)|git commit -m "What you did"
Add forgotten changes to the last commit|git commit --amend --no-edit
Change the last commit message|git commit --amend -m "New message"
See the history|git log --oneline --graph --decorate
See who changed each line|git blame <file>
Send your commits to the server|git push
Send a new branch the first time|git push -u origin <branch>
Get new commits from the server|git pull
Get new commits without merging|git fetch
List branches|git branch -a
Make a new branch and switch to it|git switch -c <branch>
Switch to a branch|git switch <branch>
Delete a branch|git branch -d <branch>
Delete a branch on the server|git push origin --delete <branch>
Rename this branch|git branch -m <new-name>
Join another branch into this one|git merge <branch>
Replay your commits on top of another branch|git rebase <branch>
Tidy up the last 3 commits|git rebase -i HEAD~3
Stop a merge that went wrong|git merge --abort
Stop a rebase that went wrong|git rebase --abort
Put changes aside for now|git stash
Bring the changes back|git stash pop
See what is put aside|git stash list
Throw away changes to a file|git restore <file>
Unstage a file (keep the changes)|git restore --staged <file>
Undo the last commit, keep the changes|git reset --soft HEAD~1
Undo the last commit and its changes|git reset --hard HEAD~1
Undo a pushed commit with a new commit|git revert <commit>
Copy one commit onto this branch|git cherry-pick <commit>
Find where a lost commit went|git reflog
Mark a version|git tag -a v1.0.0 -m "Version 1.0.0"
Send tags to the server|git push --tags
See the server addresses|git remote -v
Change the server address|git remote set-url origin <address>
Remove files git no longer tracks|git clean -fd
Stop tracking a file but keep it|git rm --cached <file>
Rename or move a file|git mv <old> <new>
Show one commit|git show <commit>
Find which commit broke something|git bisect start
Search the code|git grep "text"
Set your name|git config --global user.name "Your Name"
Set your email|git config --global user.email "you@example.com"
Make main the default branch name|git config --global init.defaultBranch main
Short alias for status|git config --global alias.st status
Get a project with its sub-projects|git clone --recurse-submodules <address>
Update sub-projects|git submodule update --init --recursive
Work on two branches at once|git worktree add ../other <branch>
Force-push safely|git push --force-with-lease
Delete branches already merged|git branch --merged | grep -v main | xargs git branch -d
Count commits per person|git shortlog -sn`.split('\n').map(l => l.split('|'));
refTool({
  id: 'dev-git-commands', name: 'Find the right Git command', help: 'Common Git commands, described in plain words', glyph: 'git',
  words: 'git commands cheat sheet reference undo commit branch merge rebase stash reset', placeholder: 'undo  or  branch',
  head: ['To do this', 'Type this'], rows: () => GIT,
});

const CTRL = ['NUL null', 'SOH start of heading', 'STX start of text', 'ETX end of text', 'EOT end of transmission', 'ENQ enquiry', 'ACK acknowledge', 'BEL bell', 'BS backspace', 'HT tab', 'LF new line (\\n)', 'VT vertical tab', 'FF form feed', 'CR carriage return (\\r)', 'SO shift out', 'SI shift in', 'DLE data link escape', 'DC1 device control 1 (XON)', 'DC2 device control 2', 'DC3 device control 3 (XOFF)', 'DC4 device control 4', 'NAK negative acknowledge', 'SYN synchronous idle', 'ETB end of block', 'CAN cancel', 'EM end of medium', 'SUB substitute', 'ESC escape', 'FS file separator', 'GS group separator', 'RS record separator', 'US unit separator'];
refTool({
  id: 'dev-ascii-table', name: 'See the ASCII table', help: 'Every ASCII character with its decimal, hex, octal and binary code', glyph: 'ASCII',
  words: 'ascii table chart character codes decimal hex octal binary control characters', placeholder: 'A  or  65  or  tab',
  head: ['Decimal', 'Hex', 'Octal', 'Binary', 'Character', 'Name'],
  verified: 'The hex, octal and binary codes come from the CleverLang number converter, checked on thousands of random numbers in every base from 2 to 36.',
  rows: async () => { const a = await api(), to = (i, b, n) => dec(a.baseConvert(enc(String(i)), 10, b)).toUpperCase().padStart(n, '0'); return Array.from({ length: 128 }, (_, i) => [i, to(i, 16, 2), to(i, 8, 3), to(i, 2, 8),
    i < 32 ? CTRL[i].split(' ')[0] : i === 32 ? '(space)' : i === 127 ? 'DEL' : String.fromCharCode(i),
    i < 32 ? CTRL[i].split(' ').slice(1).join(' ') : i === 32 ? 'space' : i === 127 ? 'delete' : /[A-Z]/.test(String.fromCharCode(i)) ? 'capital letter' : /[a-z]/.test(String.fromCharCode(i)) ? 'small letter' : /\d/.test(String.fromCharCode(i)) ? 'digit' : 'symbol']); },
});

// chmod: 755 ↔ rwxr-xr-x, read and written by the CleverLang core
async function parseMode(t) {
  const v = (await api()).modeParse(enc(t)) >>> 0;
  if (v === 0xffffffff) throw new Error('Type a number like 755 or 0644, or letters like rwxr-xr-x.');
  return v;
}
const permWords = n => [n & 4 && 'read', n & 2 && 'change', n & 1 && 'run (or open, for folders)'].filter(Boolean).join(', ') || 'nothing';
tool({
  id: 'dev-chmod', name: 'Work out file permissions (chmod)', help: 'What 755 or rwxr-xr-x lets people do, and the reverse', glyph: '755',
  words: 'chmod calculator unix linux file permissions octal symbolic rwx 755 644 777 umask',
  input: { type: 'text', label: 'Permissions as a number or letters', placeholder: '755  or  rw-r--r--', file: false }, live: true,
  fits: items => fitText(items, /^(0?[0-7]{3}|[-d]?[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-])$/, 60),
  verified: 'Proven for all 4,096 permission settings: the number and the letters always turn into each other and back exactly, each letter shows exactly its own permission, no two different spellings mean the same thing, and only the letters ls -l could show at each place are accepted.',
  async run({ text }) {
    if (!text?.trim()) return { sub: 'Type 755, 644 or rwxr-xr-x above.' };
    const a = await api(), v = await parseMode(text), num = dec(a.modeNumber(v));
    const rows = [['Owner can', permWords(v >> 6 & 7)], ['Group can', permWords(v >> 3 & 7)], ['Everyone else can', permWords(v & 7)], ['As letters', dec(a.modeLetters(v))], ['Command', `chmod ${num} <file>`]];
    if (v & 0o4000) rows.push(['Special', 'setuid: runs as the file’s owner']);
    if (v & 0o2000) rows.push(['Special', 'setgid: runs as the file’s group']);
    if (v & 0o1000) rows.push(['Special', 'sticky: only owners can delete files in this folder']);
    return { value: num, sub: (v & 2) ? 'Careful: everyone can change this.' : '', rows };
  },
});

// ══ Git helpers ════════════════════════════════════════════════════════

const IGNORE = {
  node: ['Node.js', 'node_modules/\nnpm-debug.log*\nyarn-debug.log*\nyarn-error.log*\npnpm-debug.log*\n.npm/\n.yarn/cache\n.pnp.*\ndist/\nbuild/\ncoverage/\n.next/\n.nuxt/\n.cache/\n.parcel-cache/\n.turbo/\n*.tsbuildinfo'],
  python: ['Python', '__pycache__/\n*.py[cod]\n*.egg-info/\n.eggs/\ndist/\nbuild/\n.venv/\nvenv/\nenv/\n.pytest_cache/\n.mypy_cache/\n.ruff_cache/\n.coverage\nhtmlcov/\n.ipynb_checkpoints/\n.tox/'],
  java: ['Java / Kotlin', '*.class\n*.jar\n*.war\n*.ear\ntarget/\nbuild/\n.gradle/\nout/\nhs_err_pid*'],
  go: ['Go', '/bin/\n*.exe\n*.test\n*.out\nvendor/\ngo.work'],
  rust: ['Rust', 'target/\n**/*.rs.bk'],
  dotnet: ['.NET / C#', 'bin/\nobj/\n*.user\n*.suo\n.vs/\n*.nupkg\nTestResults/'],
  ruby: ['Ruby', '*.gem\n.bundle/\nvendor/bundle/\nlog/\ntmp/\ncoverage/'],
  php: ['PHP / Composer', 'vendor/\ncomposer.phar\n.phpunit.result.cache'],
  swift: ['Swift / Xcode', 'xcuserdata/\nDerivedData/\n*.xcuserstate\n.build/\nPods/\n*.ipa\n*.dSYM.zip'],
  android: ['Android', '*.apk\n*.aab\n.gradle/\nlocal.properties\n/build\ncaptures/\n.externalNativeBuild/\n.cxx/'],
  unity: ['Unity', '[Ll]ibrary/\n[Tt]emp/\n[Oo]bj/\n[Bb]uild/\n[Bb]uilds/\n[Ll]ogs/\n[Uu]ser[Ss]ettings/\n*.csproj\n*.sln'],
  terraform: ['Terraform', '.terraform/\n*.tfstate\n*.tfstate.*\ncrash.log\n*.tfvars\n.terraform.lock.hcl'],
  docker: ['Docker', '.docker/\ndocker-compose.override.yml'],
  env: ['Secrets and .env files', '.env\n.env.*\n!.env.example\n*.pem\n*.key\nsecrets.json'],
  logs: ['Logs and temporary files', '*.log\nlogs/\n*.tmp\n*.temp\n*.swp\n*.bak'],
  macos: ['macOS', '.DS_Store\n.AppleDouble\n.LSOverride\n._*\n.Spotlight-V100\n.Trashes'],
  windows: ['Windows', 'Thumbs.db\nehthumbs.db\nDesktop.ini\n$RECYCLE.BIN/\n*.lnk'],
  linux: ['Linux', '*~\n.fuse_hidden*\n.directory\n.Trash-*\n.nfs*'],
  vscode: ['VS Code', '.vscode/*\n!.vscode/settings.json\n!.vscode/tasks.json\n!.vscode/launch.json\n!.vscode/extensions.json\n*.code-workspace'],
  jetbrains: ['JetBrains (IntelliJ, PyCharm…)', '.idea/\n*.iml\n*.iws\nout/'],
  vim: ['Vim / Emacs', '[._]*.s[a-v][a-z]\n[._]*.sw[a-p]\nSession.vim\n*~\n\\#*\\#\n.\\#*'],
};
tool({
  id: 'dev-gitignore', name: 'Make a .gitignore file', help: 'Tick what you use; get the files Git should leave out', glyph: '.git',
  words: 'gitignore generator git ignore file template node python java macos', live: true, showOptions: true,
  options: Object.entries(IGNORE).map(([id, [label]]) => ({ id, label, type: 'check', default: ['node', 'env', 'logs', 'macos', 'windows', 'vscode'].includes(id) })),
  async run({ options }) {
    const picked = Object.entries(IGNORE).filter(([id]) => options[id]);
    if (!picked.length) return { sub: 'Tick at least one thing above.' };
    const out = picked.map(([, [label, body]]) => `# ${label}\n${body}`).join('\n\n') + '\n';
    return { text: out, sub: `${plural(picked.length, 'section')}. Save it in the top folder of your project.`, files: [{ blob: lib.textBlob(out), name: '.gitignore' }], label: { save: 'Save .gitignore' } };
  },
});

const CC_TYPES = [['feat', 'A new feature'], ['fix', 'A bug fix'], ['docs', 'Documentation only'], ['style', 'Formatting, no code change'], ['refactor', 'Code change that is neither a fix nor a feature'], ['perf', 'Makes it faster'], ['test', 'Adds or fixes tests'], ['build', 'Build system or dependencies'], ['ci', 'CI settings and scripts'], ['chore', 'Other changes (no src or test change)'], ['revert', 'Undoes an earlier commit']];
tool({
  id: 'dev-commit-message', name: 'Write a conventional commit message', help: 'feat(scope): description, with body, breaking change and issue', glyph: 'feat',
  words: 'conventional commits commit message builder generator semantic commit feat fix chore', live: true, showOptions: true,
  options: [{ id: 'type', label: 'Kind of change', type: 'select', default: 'feat', choices: CC_TYPES.map(([v, l]) => ({ value: v, label: `${v}: ${l}` })) },
    { id: 'scope', label: 'Part of the project (optional)', type: 'text', default: '', placeholder: 'login, api, ui' },
    { id: 'desc', label: 'What it does, in a few words', type: 'text', default: '', placeholder: 'add password reset link' },
    { id: 'body', label: 'More detail (optional)', type: 'textarea', default: '' },
    { id: 'breaking', label: 'It breaks something that used to work', type: 'check', default: false },
    { id: 'breakNote', label: 'What breaks, and what to do (optional)', type: 'text', default: '' },
    { id: 'issue', label: 'Issue it closes (optional)', type: 'text', default: '', placeholder: '#123' }],
  async run({ options: o }) {
    const desc = o.desc.trim().replace(/\.$/, '');
    if (!desc) return { sub: 'Type what the change does above.' };
    const scope = o.scope.trim().toLowerCase().replace(/\s+/g, '-');
    const head = `${o.type}${scope ? `(${scope})` : ''}${o.breaking ? '!' : ''}: ${desc[0].toLowerCase()}${desc.slice(1)}`;
    const parts = [head];
    if (o.body.trim()) parts.push(o.body.trim());
    const foot = [];
    if (o.breaking) foot.push(`BREAKING CHANGE: ${o.breakNote.trim() || desc}`);
    if (o.issue.trim()) foot.push(`Closes ${o.issue.trim().split(/[\s,]+/).map(x => /^\d+$/.test(x) ? `#${x}` : x).join(', ')}`);
    if (foot.length) parts.push(foot.join('\n'));
    const msg = parts.join('\n\n');
    return { text: msg, sub: head.length > 72 ? `The first line is ${head.length} characters; try to keep it under 72.` : `First line: ${head.length} characters.`, rows: [['Command', `git commit -m ${sq(head)}${parts.length > 1 ? parts.slice(1).map(p => ` -m ${sq(p)}`).join('') : ''}`]] };
  },
});

const slug = (s, sep = '-') => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
tool({
  id: 'dev-branch-name', name: 'Make a Git branch name', help: 'feature/ABC-123-add-login, from a ticket and a few words', glyph: 'br/',
  words: 'git branch name generator naming convention feature bugfix hotfix slug', live: true, showOptions: true,
  options: [{ id: 'type', label: 'Kind', type: 'select', default: 'feature', choices: ['feature', 'bugfix', 'hotfix', 'release', 'chore', 'docs', 'refactor', 'test', 'experiment'].map(v => ({ value: v, label: v })) },
    { id: 'ticket', label: 'Ticket or issue (optional)', type: 'text', default: '', placeholder: 'ABC-123' },
    { id: 'desc', label: 'What it is about', type: 'text', default: '', placeholder: 'Add the login page' },
    { id: 'sep', label: 'Join words with', type: 'select', default: '-', choices: [{ value: '-', label: 'dashes' }, { value: '_', label: 'underscores' }] },
    { id: 'max', label: 'Longest length', type: 'number', default: 60, min: 20, max: 200 }],
  async run({ options: o }) {
    const words = slug(o.desc || '', o.sep);
    if (!words && !o.ticket.trim()) return { sub: 'Type what the branch is about above.' };
    const ticket = o.ticket.trim().replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
    let name = `${o.type}/${[ticket, words].filter(Boolean).join(o.sep)}`;
    if (name.length > o.max) name = name.slice(0, o.max).replace(/[-_][^-_]*$/, '');
    return { value: name, rows: [['Make it', `git switch -c ${name}`], ['Send it the first time', `git push -u origin ${name}`]] };
  },
});

// SemVer 2.0.0: reading, comparing and bumping run in the CleverLang core (numbers of any size, compared exactly).
async function semver(s) {
  const a = await api(), t = enc(String(s).trim());
  if (!a.semverCheck(t)) throw new Error(`“${String(s).trim()}” isn’t a version number in SemVer form, like 1.4.2 or 2.0.0-beta.1.`);
  const part = k => dec(a.semverPart(t, k)), pre = part(3);
  return { t, major: part(0), minor: part(1), patch: part(2), pre: pre ? pre.split('.') : [], build: part(4), text: part(5), bump: k => dec(a.semverBump(t, k)) };
}
// -1, 0 or 1, by semver.org precedence (version texts, already valid)
async function cmpText(x, y) {
  const c = (await api()).semverCompare(enc(x), enc(y));
  if (c === 3) throw new Error(`We couldn’t read “${y}” in the range.`);
  return c - 1;
}
// Ranges: ^1.2.3, ~1.2, >=1.0.0 <2.0.0, 1.x, 1.2.3 - 2.0.0, a || b. Numbers are BigInts, so any size works.
function partial(s) {
  const m = s.replace(/^v/, '').match(/^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) throw new Error(`We couldn’t read “${s}” in the range.`);
  const n = x => x === undefined || /[xX*]/.test(x) ? null : BigInt(x);
  return { major: n(m[1]), minor: n(m[2]), patch: n(m[3]), pre: m[4] ? m[4].split('.') : [] };
}
const V = (a, b, c, pre = []) => ({ major: a, minor: b, patch: c, pre });
const vText = w => `${w.major}.${w.minor}.${w.patch}${w.pre.length ? `-${w.pre.join('.')}` : ''}`;
function comparators(set) {
  const out = [];
  const hy = set.match(/^\s*(\S+)\s+-\s+(\S+)\s*$/);
  if (hy) { const a = partial(hy[1]), b = partial(hy[2]); out.push(['>=', V(a.major ?? 0n, a.minor ?? 0n, a.patch ?? 0n, a.pre)]); out.push(b.minor == null ? ['<', V(b.major + 1n, 0n, 0n, ['0'])] : b.patch == null ? ['<', V(b.major, b.minor + 1n, 0n, ['0'])] : ['<=', V(b.major, b.minor, b.patch, b.pre)]); return out; }
  for (const tok of set.trim().split(/\s+/).filter(Boolean)) {
    const m = tok.match(/^(\^|~|>=|<=|>|<|=)?(.+)$/), op = m[1] || '', p = partial(m[2]);
    const [a, b, c] = [p.major, p.minor, p.patch];
    if (a == null) { out.push(['>=', V(0n, 0n, 0n)]); continue; }
    if (op === '^') {
      out.push(['>=', V(a, b ?? 0n, c ?? 0n, p.pre)]);
      out.push(['<', a > 0n || b == null ? V(a + 1n, 0n, 0n, ['0']) : b > 0n || c == null ? V(0n, b + 1n, 0n, ['0']) : V(0n, 0n, c + 1n, ['0'])]);
    } else if (op === '~') { out.push(['>=', V(a, b ?? 0n, c ?? 0n, p.pre)]); out.push(['<', b == null ? V(a + 1n, 0n, 0n, ['0']) : V(a, b + 1n, 0n, ['0'])]); }
    else if (b == null || c == null) {
      const lo = V(a, b ?? 0n, 0n), hi = b == null ? V(a + 1n, 0n, 0n, ['0']) : V(a, b + 1n, 0n, ['0']);
      if (op === '' || op === '=') { out.push(['>=', lo]); out.push(['<', hi]); }
      else if (op === '>') out.push(['>=', hi]); else if (op === '>=') out.push(['>=', lo]); else if (op === '<') out.push(['<', lo]); else out.push(['<', hi]);
    } else out.push([op || '=', V(a, b, c, p.pre)]);
  }
  return out;
}
async function satisfies(v, range) {
  for (const set of range.split('||')) {
    const cs = comparators(set);
    let ok = true;
    for (const [op, w] of cs) { const c = await cmpText(v.text, vText(w)); if (!{ '=': c === 0, '>': c > 0, '>=': c >= 0, '<': c < 0, '<=': c <= 0 }[op]) ok = false; }
    // a pre-release only matches if a comparator names the same major.minor.patch with a pre-release
    if (ok && v.pre.length) { if (cs.some(([, w]) => w.pre.length && w.pre[0] !== '0' && `${w.major}.${w.minor}.${w.patch}` === `${v.major}.${v.minor}.${v.patch}`)) return true; }
    else if (ok) return true;
  }
  return false;
}
tool({
  id: 'dev-semver', name: 'Compare and bump version numbers', help: 'SemVer: which is newer, the next version, and does it match ^1.2', glyph: '1.2.3',
  words: 'semver semantic versioning compare versions bump version range caret tilde npm version checker parse',
  input: { type: 'text', label: 'A version number', placeholder: '1.4.2-beta.1', file: false }, live: true,
  options: [{ id: 'other', label: 'Compare with (optional)', type: 'text', default: '', placeholder: '1.10.0' },
    { id: 'range', label: 'Does it match this range? (optional)', type: 'text', default: '', placeholder: '^1.2.0  or  >=1.0.0 <2.0.0' }],
  fits: items => fitText(items, /^v?\d+\.\d+\.\d+(-[\w.-]+)?(\+[\w.-]+)?$/, 85),
  verified: 'Checked on thousands of random versions, including numbers too big for a calculator: comparing follows every semver.org rule (pre-releases come first, build labels are ignored), it never contradicts itself, every “next” version is newer, and the next patch is the very next release (only its pre-releases come in between). Checked for every possible character: each place accepts only what semver.org allows there (digits, or letters, digits and -).',
  async run({ text, options }) {
    if (!text?.trim()) return EMPTY;
    const v = await semver(text);
    const rows = [['Major (breaking changes)', v.major], ['Minor (new features)', v.minor], ['Patch (bug fixes)', v.patch]];
    if (v.pre.length) rows.push(['Pre-release', v.pre.join('.')]);
    if (v.build) rows.push(['Build', `${v.build} (ignored when comparing)`]);
    const next = v.pre.length ? [['Next release', v.bump(3)]] : [['Next patch', v.bump(2)], ['Next minor', v.bump(1)], ['Next major', v.bump(0)]];
    rows.push(...next, ['Next pre-release', v.bump(4)]);
    let headline = v.text;
    if (options.other?.trim()) { const w = await semver(options.other); const c = await cmpText(v.text, w.text); headline = c === 0 ? `${v.text} and ${w.text} are the same version` : `${v.text} is ${c < 0 ? 'older' : 'newer'} than ${w.text}`; }
    if (options.range?.trim()) rows.unshift([`Matches ${options.range.trim()}`, await satisfies(v, options.range) ? 'Yes' : 'No']);
    return { headline, rows };
  },
});

// ══ Networks: IPv4, CIDR, IPv6 ═════════════════════════════════════════
// IPv4 parsing and formatting, masks, network and broadcast addresses come from the CleverLang core,
// where the mask arithmetic is proven for every address and every prefix length.

const BAD_IP = 2n ** 32n;
async function ip4(s, what = 'address') {
  const v = (await api()).ipv4Parse(enc(String(s).trim()));
  if (v === BAD_IP) throw new Error(`“${String(s).trim()}” isn’t an IPv4 ${what}. It should be four numbers from 0 to 255 with dots, like 192.168.1.10.`);
  return Number(v);
}
const ip4s = async v => dec((await api()).ipv4Format(v >>> 0));
const bin32 = v => (v >>> 0).toString(2).padStart(32, '0').replace(/(.{8})(?!$)/g, '$1.');
async function prefixOf(mask) { const a = await api(); for (let p = 0; p <= 32; p++) if ((a.cidrMask(p) >>> 0) === mask) return p; throw new Error('This subnet mask isn’t valid: its ones must all come first, like 255.255.255.0.'); }
async function parseCidr(t) {
  const s = String(t || '').trim();
  const m = s.match(/^([\d.]+)\s*(?:\/\s*(\d{1,2})|\/\s*([\d.]+)|\s+([\d.]+))?$/);
  if (!m) throw new Error('Type an address and its size, like 192.168.1.10/24 or 192.168.1.10 255.255.255.0.');
  const ip = await ip4(m[1]);
  let p = m[2] != null ? Number(m[2]) : m[3] || m[4] ? await prefixOf(await ip4(m[3] || m[4], 'subnet mask')) : 32;
  if (p > 32) throw new Error('The number after the / must be from 0 to 32.');
  return { ip, p, given: m[2] != null || m[3] || m[4] };
}
function ipKind(v) {
  const a = v >>> 24, b = (v >>> 16) & 255;
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'Private (home and office networks)';
  if (a === 127) return 'Loopback (this computer)';
  if (a === 169 && b === 254) return 'Link-local (no DHCP answer)';
  if (a === 100 && b >= 64 && b <= 127) return 'Shared (carrier-grade NAT)';
  if (a >= 224 && a <= 239) return 'Multicast';
  if (a >= 240) return (v >>> 0) === 0xffffffff ? 'Broadcast' : 'Reserved';
  if (a === 0) return '“This network”';
  if ((a === 192 && b === 0 && ((v >>> 8) & 255) === 2) || (a === 198 && b === 51) || (a === 203 && b === 0)) return 'Documentation (examples only)';
  return 'Public (on the internet)';
}
const ipClass = a => a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (multicast)' : 'E (reserved)';
const CIDR_PROVEN = 'Proven with CleverLang for every one of the 4 billion addresses and every prefix length: the network and broadcast addresses are right, and every address lies between them.';
tool({
  id: 'dev-subnet', name: 'Work out an IP subnet', help: 'Network, broadcast, first and last address and host count from 192.168.1.10/24', glyph: '/24',
  words: 'subnet calculator cidr calculator ipv4 netmask wildcard broadcast network address hosts range ip calculator',
  verified: CIDR_PROVEN,
  input: { type: 'text', label: 'An address and its size', placeholder: '192.168.1.10/24', file: false }, live: true,
  fits: items => fitText(items, /^\d{1,3}(\.\d{1,3}){3}\s*\/\s*\d{1,2}$/, 90),
  title: () => 'Work out this subnet',
  async run({ text }) {
    if (!text?.trim()) return EMPTY;
    const { ip, p } = await parseCidr(text), a = await api();
    const net = a.cidrNetwork(ip, p) >>> 0, bc = a.cidrBroadcast(ip, p) >>> 0, mask = a.cidrMask(p) >>> 0;
    const total = 2 ** (32 - p), usable = p === 32 ? 1 : p === 31 ? 2 : total - 2;
    const first = p >= 31 ? net : net + 1, last = p >= 31 ? bc : bc - 1;
    return {
      headline: `${await ip4s(net)}/${p}`, sub: `${usable.toLocaleString()} usable ${usable === 1 ? 'address' : 'addresses'}${p === 31 ? ' (a point-to-point link)' : ''}.`,
      rows: [['Network address', await ip4s(net)], ['First usable', await ip4s(first)], ['Last usable', await ip4s(last)], ['Broadcast address', await ip4s(bc)],
        ['Usable hosts', usable.toLocaleString()], ['Total addresses', total.toLocaleString()], ['Subnet mask', await ip4s(mask)], ['Wildcard mask', await ip4s(~mask)],
        ['Prefix length', `/${p}`], ['Kind', ipKind(ip)], ['Class (old system)', ipClass(ip >>> 24)], ['Address in binary', bin32(ip)], ['Mask in binary', bin32(mask)]],
    };
  },
});

tool({
  id: 'dev-subnet-split', name: 'Split a network into smaller subnets', help: 'Cut 10.0.0.0/16 into equal parts, by count or by size', glyph: '÷/',
  words: 'subnet splitter divide network vlsm split cidr subnetting smaller subnets', verified: CIDR_PROVEN,
  live: true, showOptions: true,
  options: [{ id: 'net', label: 'Network to split', type: 'text', default: '10.0.0.0/24', placeholder: '10.0.0.0/24' },
    { id: 'how', label: 'Split it into', type: 'choice', default: 'count', choices: [{ value: 'count', label: 'This many subnets' }, { value: 'hosts', label: 'Subnets with this many hosts each' }, { value: 'prefix', label: 'Subnets of this prefix size (/n)' }] },
    { id: 'n', label: 'Number', type: 'number', default: 4, min: 1 }],
  async run({ options: o }) {
    const { ip, p } = await parseCidr(o.net), a = await api(), n = Math.round(Number(o.n));
    if (!(n >= 1)) throw new Error('Type a number of 1 or more.');
    const p2 = o.how === 'prefix' ? n : o.how === 'count' ? p + Math.ceil(Math.log2(n)) : 32 - Math.ceil(Math.log2(n + 2));
    if (p2 > 32) throw new Error('That would make subnets smaller than one address. Choose fewer.');
    if (p2 < p) throw new Error(`Subnets of /${p2} are bigger than the network /${p} itself.`);
    const count = 2 ** (p2 - p), size = 2 ** (32 - p2), base = a.cidrNetwork(ip, p) >>> 0, rows = [];
    for (let i = 0; i < Math.min(count, 1024); i++) {
      const s = base + i * size, bc = a.cidrBroadcast(s, p2) >>> 0, h = p2 === 32 ? 1 : p2 === 31 ? 2 : size - 2;
      rows.push([String(i + 1), `${await ip4s(s)}/${p2}`, await ip4s(p2 >= 31 ? s : s + 1), await ip4s(p2 >= 31 ? bc : bc - 1), await ip4s(bc), h.toLocaleString()]);
    }
    return { headline: `${count.toLocaleString()} subnets of /${p2}`, sub: `${(p2 === 32 ? 1 : p2 === 31 ? 2 : size - 2).toLocaleString()} usable hosts each.${count > 1024 ? ' Showing the first 1,024.' : ''}`, table: { head: ['#', 'Subnet', 'First usable', 'Last usable', 'Broadcast', 'Hosts'], rows } };
  },
});

tool({
  id: 'dev-ip-range-cidr', name: 'Turn an IP range into CIDR blocks', help: 'The fewest /n blocks that cover exactly from one address to another', glyph: 'a–b',
  words: 'ip range to cidr converter address range cidr blocks netmask list firewall', verified: CIDR_PROVEN,
  live: true, showOptions: true,
  options: [{ id: 'from', label: 'First address', type: 'text', default: '192.168.0.10', placeholder: '192.168.0.10' }, { id: 'to', label: 'Last address', type: 'text', default: '192.168.0.200', placeholder: '192.168.0.200' }],
  async run({ options: o }) {
    let s = await ip4(o.from), e = await ip4(o.to);
    if (s > e) [s, e] = [e, s];
    const a = await api(), out = [];
    while (s <= e && out.length < 64) {
      let p = 32;
      while (p > 0) { const sz = 2 ** (33 - p); if (s % sz !== 0 || s + sz - 1 > e) break; p--; }
      // the core checks each block starts and ends where we think
      if ((a.cidrNetwork(s, p) >>> 0) !== s || (a.cidrBroadcast(s, p) >>> 0) !== s + 2 ** (32 - p) - 1) throw new Error('Something went wrong working out the blocks.');
      out.push([`${await ip4s(s)}/${p}`, await ip4s(s), await ip4s(s + 2 ** (32 - p) - 1), (2 ** (32 - p)).toLocaleString()]);
      s += 2 ** (32 - p);
    }
    return { headline: plural(out.length, 'block'), text: out.map(r => r[0]).join('\n'), table: { head: ['Block', 'From', 'To', 'Addresses'], rows: out } };
  },
});

function parse6(t) {
  let s = t.trim().replace(/^\[|\](:\d+)?$/g, '').replace(/%.*$/, '');
  let prefix = null;
  const pm = s.match(/^(.*)\/(\d{1,3})$/); if (pm) { s = pm[1]; prefix = +pm[2]; if (prefix > 128) throw new Error('The number after / must be from 0 to 128.'); }
  const bad = () => { throw new Error('This isn’t an IPv6 address. It looks like 2001:db8::1 — up to 8 groups of hex digits with colons.'); };
  if (!/^[0-9a-fA-F:.]+$/.test(s) || (s.match(/::/g) || []).length > 1) bad();
  let tail = [];
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) { const p = v4[2].split('.').map(Number); if (p.some(x => x > 255)) bad(); tail = [(p[0] << 8 | p[1]).toString(16), (p[2] << 8 | p[3]).toString(16)]; s = v4[1].endsWith('::') ? v4[1] : v4[1].slice(0, -1); }
  const [l, r] = s.includes('::') ? s.split('::') : [s, null];
  const L = l ? l.split(':') : [], R = r != null ? (r ? r.split(':') : []) : [];
  const groups = r == null ? [...L, ...tail] : [...L, ...Array(8 - L.length - R.length - tail.length).fill('0'), ...R, ...tail];
  if (groups.length !== 8 || groups.some(g => !/^[0-9a-fA-F]{1,4}$/.test(g)) || (r != null && L.length + R.length + tail.length > 7)) bad();
  return { g: groups.map(x => parseInt(x, 16)), prefix };
}
function short6(g) {
  let best = [-1, 0];
  for (let i = 0; i < 8;) { if (g[i] !== 0) { i++; continue; } let j = i; while (j < 8 && g[j] === 0) j++; if (j - i > best[1] && j - i >= 2) best = [i, j - i]; i = j; }
  const h = g.map(x => x.toString(16));
  if (best[0] < 0) return h.join(':');
  return `${h.slice(0, best[0]).join(':')}::${h.slice(best[0] + best[1]).join(':')}`;
}
const big6 = g => g.reduce((a, x) => (a << 16n) | BigInt(x), 0n);
const groups6 = v => Array.from({ length: 8 }, (_, i) => Number((v >> BigInt(16 * (7 - i))) & 0xffffn));
function kind6(g) {
  const v = big6(g);
  if (v === 0n) return 'Unspecified (::)'; if (v === 1n) return 'Loopback (this computer)';
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return 'IPv4-mapped address';
  if ((g[0] & 0xffc0) === 0xfe80) return 'Link-local (this network only)';
  if ((g[0] & 0xfe00) === 0xfc00) return 'Unique local (private)';
  if ((g[0] & 0xff00) === 0xff00) return 'Multicast';
  if (g[0] === 0x2001 && g[1] === 0x0db8) return 'Documentation (examples only)';
  if (g[0] === 0x2002) return '6to4';
  if (g[0] === 0x64 && g[1] === 0xff9b) return 'NAT64';
  if ((g[0] & 0xe000) === 0x2000) return 'Global (on the internet)';
  return 'Reserved';
}
tool({
  id: 'dev-ipv6', name: 'Expand or shorten an IPv6 address', help: 'Write 2001:db8::1 in full, or the full form short, and see what kind it is', glyph: 'v6',
  words: 'ipv6 expand compress shorten full form normalize ipv6 address parser reverse dns ip6.arpa prefix',
  input: { type: 'text', label: 'An IPv6 address (with /prefix if you like)', placeholder: '2001:db8::1/64', file: false }, live: true,
  fits: items => fitText(items, /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}(\/\d{1,3})?$/i, 80),
  async run({ text }) {
    if (!text?.trim()) return EMPTY;
    const { g, prefix } = parse6(text);
    const full = g.map(x => x.toString(16).padStart(4, '0')).join(':');
    const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`, mapped = kind6(g) === 'IPv4-mapped address';
    const shortForm = mapped ? `::ffff:${v4}` : short6(g);
    const rows = [['Short form', shortForm], ['Full form', full], ['Kind', kind6(g)], ['Reverse DNS name', `${full.replace(/:/g, '').split('').reverse().join('.')}.ip6.arpa`], ['As a number', big6(g).toString()]];
    if (mapped) rows.push(['IPv4 address', v4]);
    if (prefix != null) {
      const mask = prefix === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - prefix)) - 1n), v = big6(g);
      const net = groups6(v & mask), last = groups6(v | (((1n << 128n) - 1n) ^ mask));
      rows.push(['Network', `${short6(net)}/${prefix}`], ['First address', short6(net)], ['Last address', short6(last)], ['Addresses in it', prefix >= 64 ? (2n ** BigInt(128 - prefix)).toLocaleString() : `2^${128 - prefix}`]);
    }
    return { value: shortForm, rows };
  },
});

tool({
  id: 'dev-ip-convert', name: 'Convert an IP address to a number', help: 'Dotted ↔ whole number ↔ hex ↔ binary for IPv4', glyph: 'IP#',
  words: 'ip address converter ip to integer ip to decimal long ip to hex ip to binary inet_aton', verified: 'Checked with CleverLang on thousands of random addresses: turning a number into dotted form and back always gives the same number.',
  input: { type: 'text', label: 'An IPv4 address, number, hex or binary', placeholder: '192.168.1.1  or  3232235777  or  0xC0A80101', file: false }, live: true,
  fits: items => fitText(items, /^\d{1,3}(\.\d{1,3}){3}$/, 50),
  async run({ text }) {
    const t = (text || '').trim();
    if (!t) return EMPTY;
    let v;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) v = await ip4(t);
    else if (/^0x[0-9a-f]{1,8}$/i.test(t)) v = parseInt(t, 16);
    else if (/^[01]{8}(\.?[01]{8}){3}$/.test(t)) v = parseInt(t.replace(/\./g, ''), 2);
    else if (/^\d+$/.test(t) && Number(t) <= 0xffffffff) v = Number(t);
    else if (/^[0-9a-f]{8}$/i.test(t)) v = parseInt(t, 16);
    else throw new Error('Type an IPv4 address like 192.168.1.1, a number up to 4294967295, hex like 0xC0A80101, or 32 binary digits.');
    const d = await ip4s(v), oct = d.split('.').map(Number);
    return { value: d, rows: [['Dotted', d], ['Whole number', String(v >>> 0)], ['Hex', `0x${(v >>> 0).toString(16).toUpperCase().padStart(8, '0')}`], ['Hex, dotted', oct.map(x => x.toString(16).toUpperCase().padStart(2, '0')).join('.')], ['Binary, dotted', bin32(v)], ['Octal, dotted', oct.map(x => `0${x.toString(8)}`).join('.')], ['As IPv6 (mapped)', `::ffff:${d}`], ['Kind', ipKind(v >>> 0)]] };
  },
});

// ══ CSS units ══════════════════════════════════════════════════════════

const round4 = n => String(Math.round(n * 10000) / 10000);
tool({
  id: 'dev-px-rem', name: 'Convert px to rem', help: 'Pixels ↔ rem, em, points and percent, for CSS', glyph: 'rem',
  words: 'px to rem converter rem to px em pt percent css units font size calculator pixels', live: true,
  options: [{ id: 'v', label: 'Size', type: 'number', default: 24, step: 'any' },
    { id: 'unit', label: 'It is in', type: 'select', default: 'px', choices: [{ value: 'px', label: 'px (pixels)' }, { value: 'rem', label: 'rem' }, { value: 'em', label: 'em' }, { value: 'pt', label: 'pt (points)' }, { value: 'pct', label: '% (of the font size)' }] },
    { id: 'base', label: 'Base font size', type: 'number', default: 16, min: 1, unit: 'px', help: 'Browsers use 16 px unless the page changes it.' }],
  async run({ options: o }) {
    const base = Number(o.base) || 16, v = Number(o.v);
    if (o.v == null || !Number.isFinite(v)) return { sub: 'Type a size above.' };
    const px = { px: v, rem: v * base, em: v * base, pt: v * 4 / 3, pct: v / 100 * base }[o.unit];
    return {
      value: o.unit === 'px' ? `${round4(px / base)}rem` : `${round4(px)}px`,
      rows: [['px', `${round4(px)}px`], ['rem', `${round4(px / base)}rem`], ['em', `${round4(px / base)}em`], ['pt', `${round4(px * 0.75)}pt`], ['%', `${round4(px / base * 100)}%`]],
      table: { head: ['px', 'rem'], rows: [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map(p => [`${p}px`, `${round4(p / base)}rem`]) },
    };
  },
});

// ══ Inspectors ═════════════════════════════════════════════════════════

function parseUA(ua) {
  const m = re => ua.match(re);
  let browser = 'Unknown', engine = 'Unknown', os = 'Unknown', device = 'Computer', x;
  const bot = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|curl\/|wget\/|python-requests|go-http-client|okhttp|httpie|postman|headless/i.test(ua);
  if ((x = m(/Edg(?:e|A|iOS)?\/([\d.]+)/))) browser = `Microsoft Edge ${x[1]}`;
  else if ((x = m(/OPR\/([\d.]+)/)) || (x = m(/Opera\/([\d.]+)/))) browser = `Opera ${x[1]}`;
  else if ((x = m(/SamsungBrowser\/([\d.]+)/))) browser = `Samsung Internet ${x[1]}`;
  else if ((x = m(/Vivaldi\/([\d.]+)/))) browser = `Vivaldi ${x[1]}`;
  else if ((x = m(/(?:Firefox|FxiOS)\/([\d.]+)/))) browser = `Firefox ${x[1]}`;
  else if ((x = m(/HeadlessChrome\/([\d.]+)/))) browser = `Headless Chrome ${x[1]}`;
  else if ((x = m(/(?:Chrome|CriOS)\/([\d.]+)/))) browser = `Chrome ${x[1]}`;
  else if ((x = m(/Version\/([\d.]+).*Safari\//))) browser = `Safari ${x[1]}`;
  else if ((x = m(/MSIE ([\d.]+)/)) || (x = m(/Trident\/.*rv:([\d.]+)/))) browser = `Internet Explorer ${x[1]}`;
  else if ((x = m(/^([\w-]+)\/([\d.]+)/))) browser = `${x[1]} ${x[2]}`;
  if (/Gecko\/\d/.test(ua) && /Firefox/.test(ua)) engine = 'Gecko';
  else if (/AppleWebKit/.test(ua)) engine = /Chrome|CriOS|Edg|OPR|SamsungBrowser/.test(ua) && !/iPhone|iPad|iPod/.test(ua) ? 'Blink' : 'WebKit';
  else if (/Trident/.test(ua)) engine = 'Trident';
  if ((x = m(/Windows NT ([\d.]+)/))) os = `Windows ${{ '10.0': '10 or 11', '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.1': 'XP' }[x[1]] || x[1]}`;
  else if ((x = m(/(?:iPhone|CPU) OS ([\d_]+)/))) os = `iOS ${x[1].replace(/_/g, '.')}`;
  else if ((x = m(/iPad.*OS ([\d_]+)/))) os = `iPadOS ${x[1].replace(/_/g, '.')}`;
  else if ((x = m(/Mac OS X ([\d_.]+)/))) os = x[1].startsWith('10_15_7') ? 'macOS' : `macOS ${x[1].replace(/_/g, '.')}`; // browsers froze this at 10.15.7
  else if ((x = m(/Android ([\d.]+)/))) os = `Android ${x[1]}`;
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  if (/iPad|Tablet|Tab\b/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) device = 'Tablet';
  else if (/Mobi|iPhone|iPod|Android.*Mobile/.test(ua)) device = 'Phone';
  if ((x = m(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)) && !/^(K|wv)$/.test(x[1])) device += ` (${x[1]})`;
  else if ((x = m(/(iPhone|iPad|iPod)/))) device += ` (${x[1]})`;
  if (bot) device = 'Program or robot (not a person’s browser)';
  return { browser, engine, os, device, bot };
}
tool({
  id: 'dev-user-agent', name: 'Read a user agent string', help: 'Which browser, system and device a user agent describes', glyph: 'UA',
  words: 'user agent parser ua string inspector browser detection what is my user agent',
  input: { type: 'text', label: 'A user agent (leave empty for this browser’s)', placeholder: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) …', file: false }, live: true,
  fits: items => fitText(items, /^Mozilla\/\d\.\d \(/, 80),
  async run({ text }) {
    const ua = (text || '').trim() || navigator.userAgent;
    const r = parseUA(ua);
    return { headline: `${r.browser} on ${r.os}`, sub: text?.trim() ? 'From the text you gave.' : 'This is your browser.', rows: [['Browser', r.browser], ['Engine', r.engine], ['System', r.os], ['Device', r.device], ['User agent', ua]] };
  },
});

tool({
  id: 'dev-browser-info', name: 'See what your browser tells websites', help: 'Screen size, language, time zone, features and more', glyph: 'i',
  words: 'browser info what is my browser screen resolution viewport device pixel ratio language timezone cookies webgl capabilities', live: true,
  async run() {
    const n = navigator, s = screen, r = parseUA(n.userAgent);
    let gpu = 'Not available';
    try { const gl = document.createElement('canvas').getContext('webgl'); const d = gl?.getExtension('WEBGL_debug_renderer_info'); gpu = d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl ? 'WebGL works' : gpu; } catch {}
    const mq = q => matchMedia(q).matches;
    let brands = '';
    try { brands = n.userAgentData?.brands?.map(b => `${b.brand} ${b.version}`).join(', ') || ''; } catch {}
    return {
      headline: `${r.browser} on ${r.os}`, sub: 'Every website you visit can read these.',
      rows: [['Browser', r.browser], ...(brands ? [['Browser brands', brands]] : []), ['System', r.os], ['Device', r.device], ['Screen', `${s.width} × ${s.height}`], ['Window', `${innerWidth} × ${innerHeight}`],
        ['Pixel ratio', String(devicePixelRatio)], ['Colour depth', `${s.colorDepth} bits`], ['Languages', (n.languages || [n.language]).join(', ')], ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
        ['Dark mode', mq('(prefers-color-scheme: dark)') ? 'On' : 'Off'], ['Reduce motion', mq('(prefers-reduced-motion: reduce)') ? 'On' : 'Off'], ['Touch screen', n.maxTouchPoints > 0 ? `Yes (${n.maxTouchPoints} points)` : 'No'],
        ['Processor cores', String(n.hardwareConcurrency || 'Not shared')], ['Memory', n.deviceMemory ? `About ${n.deviceMemory} GB` : 'Not shared'], ['Graphics', gpu],
        ['Cookies', n.cookieEnabled ? 'Allowed' : 'Blocked'], ['Do Not Track', n.doNotTrack === '1' ? 'On' : 'Off'], ['Online', n.onLine ? 'Yes' : 'No'], ['User agent', n.userAgent]],
    };
  },
});

// Keyboard: one listener for the page, active only while the tool is on screen.
const kbdRows = e => [['key', JSON.stringify(e.key)], ['code', e.code || '(none)'], ['keyCode (old)', String(e.keyCode)], ['which (old)', String(e.which)],
  ['location', ['standard', 'left', 'right', 'number pad'][e.location] || String(e.location)], ['Modifiers', ['ctrlKey', 'shiftKey', 'altKey', 'metaKey'].filter(k => e[k]).map(k => k.replace('Key', '')).join(' + ') || 'none'],
  ['repeat', String(e.repeat)], ['Character code', e.key.length <= 2 ? `U+${hex4(e.key.codePointAt(0))}` : '(not a character)']];
document.addEventListener('keydown', e => {
  const box = document.querySelector('[data-dev-kbd]');
  if (!box || (e.target.closest?.('input,textarea,select') && !e.target.closest('[data-dev-kbd]'))) return;
  if (e.target.closest('[data-dev-kbd]')) e.preventDefault();
  box.querySelector('[data-k]').textContent = e.key === ' ' ? 'Space' : e.key;
  box.querySelector('dl').innerHTML = kbdRows(e).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
}, true);
tool({
  id: 'dev-keyboard', name: 'See the code of any key you press', help: 'event.key, event.code and keyCode, live', glyph: '⌨',
  words: 'keyboard event inspector keycode key code javascript event.key event.code which keydown tester', live: true,
  async run() {
    return { html: `<div data-dev-kbd tabindex="0" class="ui-panel ui-stack ui-stack--center wide" onclick="this.focus()">
      <p class="ui-big" data-k>Click here, then press any key</p><dl class="result-rows"></dl></div>` };
  },
});

tool({
  id: 'dev-hex-viewer', name: 'Look inside a file, byte by byte', help: 'A hex viewer: offset, hex and text, for the first 64 KB', glyph: 'HEX', time: '1 sec',
  words: 'hex viewer hex dump hexdump xxd binary file viewer bytes inspect file header magic number',
  input: { type: 'files', kinds: ['any'], multiple: false, label: 'Choose a file' },
  verified: 'Checked on thousands of random files: reading the hex columns back gives exactly the file’s bytes, every line starts at the right place, and the text column shows each printable letter as itself and everything else as a dot.',
  fits: items => items.length === 1 && !items[0].pasted ? (items[0].kind === 'unknown' ? 45 : 15) : 0,
  async run({ files }) {
    const f = files[0], b = await lib.bytes(f.slice(0, 65536)), a = await api();
    const [, ext, kind] = bytesKind(b);
    const out = dec(a.hexDump(b, 0));
    return { headline: f.name, sub: `${lib.size(f.size)}${f.size > 65536 ? ' · showing the first 64 KB' : ''}${ext !== 'bin' ? ` · starts like a ${kind}` : ''}`, rows: [['First bytes', dec(a.hexEncode(b.slice(0, 16), 32))]], text: out, files: [{ blob: lib.textBlob(out), name: `${lib.baseName(f)}.hex.txt` }], label: { save: 'Save the hex dump' } };
  },
});

// ══ Code to picture ════════════════════════════════════════════════════

const KW = {
  js: 'await async break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield interface type enum implements',
  py: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self print',
  sql: 'select from where and or not insert into values update set delete create table drop alter join left right inner outer on group by order having limit offset as distinct union all null is in like between case when then else end primary key foreign references index view count sum avg min max',
  sh: 'if then else elif fi for while do done case esac function in return export local echo cd ls sudo git npm cat grep sed awk',
  css: 'important media import from to keyframes root',
  html: '',
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
};
const THEMES = {
  dark: { bg: '#1e1f29', fg: '#e8e8f0', kw: '#ff79c6', str: '#f1fa8c', num: '#bd93f9', com: '#7f86a8', fn: '#50fa7b', tag: '#8be9fd', frame: '#2b2d3a' },
  light: { bg: '#fbfbf8', fg: '#24292f', kw: '#cf222e', str: '#0a3069', num: '#0550ae', com: '#6e7781', fn: '#8250df', tag: '#116329', frame: '#ececea' },
};
function guessLang(code) {
  if (/^\s*</.test(code)) return 'html';
  if (/^\s*(select|insert|update|delete|create)\b/i.test(code)) return 'sql';
  if (/\bdef \w+\(|^\s*import \w+$|print\(/m.test(code)) return 'py';
  if (/\bfn \w+|let mut /.test(code)) return 'rust';
  if (/\bfunc \w+|package main/.test(code)) return 'go';
  if (/^\s*[.#]?[\w-]+\s*\{[^}]*:/m.test(code) && !/function|=>/.test(code)) return 'css';
  if (/^\s*(\$ |#!\/bin|sudo |npm |git )/m.test(code)) return 'sh';
  return 'js';
}
function tokens(line, lang, state) {
  const out = [], kws = new Set((KW[lang] || '').split(' '));
  const ci = lang === 'sql';
  const com = lang === 'py' || lang === 'sh' ? /^#.*/ : lang === 'sql' ? /^--.*/ : /^\/\/.*/;
  let s = line;
  while (s) {
    let m;
    if (state.block) { const end = s.indexOf(lang === 'html' ? '-->' : '*/'); if (end < 0) { out.push(['com', s]); break; } out.push(['com', s.slice(0, end + (lang === 'html' ? 3 : 2))]); s = s.slice(end + (lang === 'html' ? 3 : 2)); state.block = false; continue; }
    if ((lang !== 'html' && s.startsWith('/*')) || (lang === 'html' && s.startsWith('<!--'))) { state.block = true; continue; }
    if (lang !== 'html' && lang !== 'css' && (m = s.match(com))) { out.push(['com', m[0]]); break; }
    if ((m = s.match(/^("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)/))) out.push(['str', m[0]]);
    else if (lang === 'html' && (m = s.match(/^<\/?[\w-]+|^\/?>/))) out.push(['tag', m[0]]);
    else if ((m = s.match(/^(0x[\da-f]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)\b/i))) out.push(['num', m[0]]);
    else if ((m = s.match(/^[A-Za-z_$][\w$-]*/))) { const w = m[0]; out.push([kws.has(ci ? w.toLowerCase() : w) ? 'kw' : /^\s*\(/.test(s.slice(w.length)) ? 'fn' : lang === 'html' && s[w.length] === '=' ? 'num' : 'fg', w]); }
    else if ((m = s.match(/^\s+/))) out.push(['fg', m[0]]);
    else { out.push(['fg', s[0]]); m = [s[0]]; }
    s = s.slice(m[0].length);
  }
  return out;
}
tool({
  id: 'dev-code-image', name: 'Turn code into a picture', help: 'A neat, coloured picture of your code to share or put in slides', glyph: '</>',
  words: 'code to image code screenshot carbon syntax highlighting png snippet picture share code',
  input: { type: 'text', label: 'Paste your code', placeholder: 'function greet(name) {\n  return `Hello, ${name}!`;\n}' }, live: true,
  options: [{ id: 'lang', label: 'Language', type: 'select', default: 'auto', choices: [['auto', 'Work it out'], ['js', 'JavaScript / TypeScript'], ['py', 'Python'], ['html', 'HTML / XML'], ['css', 'CSS'], ['sql', 'SQL'], ['sh', 'Shell'], ['go', 'Go'], ['rust', 'Rust'], ['plain', 'Plain text']].map(([value, label]) => ({ value, label })) },
    { id: 'theme', label: 'Colours', type: 'choice', default: 'dark', choices: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }] },
    { id: 'size', label: 'Text size', type: 'range', default: 18, min: 12, max: 32, unit: 'px' },
    { id: 'title', label: 'Title (optional)', type: 'text', default: '' }, { id: 'nums', label: 'Line numbers', type: 'check', default: false }],
  async run({ text, options: o }) {
    if (!text?.trim()) return EMPTY;
    const lang = o.lang === 'auto' ? guessLang(text) : o.lang, th = THEMES[o.theme] || THEMES.dark;
    const lines = text.replace(/\t/g, '  ').replace(/\s+$/, '').split('\n').slice(0, 300);
    const fs = Number(o.size) || 18, lh = Math.round(fs * 1.5), k = 2, font = `${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const meas = document.createElement('canvas').getContext('2d'); meas.font = font;
    const gutter = o.nums ? meas.measureText(String(lines.length)).width + fs : 0;
    const w = Math.min(4000, Math.max(...lines.map(l => meas.measureText(l).width), 240) + gutter + 2 * 32 + 2 * 48);
    const top = 44, h = lines.length * lh + top + 32 + 2 * 48;
    const c = lib.canvas(w * k, h * k), g = c.getContext('2d'); g.scale(k, k);
    g.fillStyle = th.frame; g.fillRect(0, 0, w, h);
    g.fillStyle = th.bg; g.beginPath(); g.roundRect(48, 48, w - 96, h - 96, 12); g.fill();
    ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(48 + 22 + i * 20, 48 + 22, 6, 0, 7); g.fill(); });
    if (o.title) { g.fillStyle = th.com; g.font = `${Math.round(fs * 0.8)}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(o.title, w / 2, 48 + 27); g.textAlign = 'left'; }
    g.font = font; g.textBaseline = 'middle';
    const state = {};
    lines.forEach((line, i) => {
      const y = 48 + top + i * lh + lh / 2;
      let x = 48 + 32;
      if (o.nums) { g.fillStyle = th.com; g.fillText(String(i + 1).padStart(String(lines.length).length), x, y); x += gutter; }
      for (const [kind, t] of lang === 'plain' ? [['fg', line]] : tokens(line, lang, state)) { g.fillStyle = th[kind] || th.fg; g.fillText(t, x, y); x += g.measureText(t).width; }
    });
    const blob = await lib.toBlob(c, 'image/png');
    return { preview: lib.url(blob), sub: `${plural(lines.length, 'line')} · ${Math.round(w * k)} × ${Math.round(h * k)} pixels`, files: [{ blob, name: 'code.png' }], label: { save: 'Save the picture' } };
  },
});

// ══ Playground ═════════════════════════════════════════════════════════
// The page runs in a sandboxed frame: scripts may run, but it can't reach this page, its storage or cookies.

const CONSOLE_SHIM = `<script>(()=>{const out=document.createElement('pre');out.style.cssText='position:fixed;left:0;right:0;bottom:0;max-height:40%;overflow:auto;margin:0;padding:6px 10px;font:12px/1.4 ui-monospace,monospace;background:#111;color:#eee;display:none;white-space:pre-wrap';
const show=(k,a)=>{out.style.display='block';(document.body||document.documentElement).append(out);out.textContent+=(k==='log'?'':k+': ')+a.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x)}catch{return String(x)}}).join(' ')+'\\n';out.scrollTop=1e9};
for(const k of ['log','info','warn','error'])console[k]=(...a)=>show(k,a);
addEventListener('error',e=>show('error',[e.message+(e.lineno?' (line '+e.lineno+')':'')]));})();<\/script>`;
tool({
  id: 'dev-playground', name: 'Try HTML, CSS and JavaScript', help: 'A small playground: type code, see the page at once', glyph: '▶',
  words: 'html css javascript playground codepen jsfiddle sandbox live editor preview try code',
  about: 'Your code runs in a closed box on this page. It can run scripts, but it cannot see this site, your files, cookies or saved passwords.',
  live: true, showOptions: true,
  options: [{ id: 'html', label: 'HTML', type: 'textarea', default: '<h1>Hello</h1>\n<button id="b">Click me</button>' },
    { id: 'css', label: 'CSS', type: 'textarea', default: 'body { font: 20px system-ui; padding: 1rem; }\nh1 { color: #2f56a6; }' },
    { id: 'js', label: 'JavaScript', type: 'textarea', default: "document.getElementById('b').onclick = () => console.log('Clicked at', new Date().toLocaleTimeString());" }],
  async run({ options: o }) {
    const doc = `<!doctype html><html><head><meta charset="utf-8">${CONSOLE_SHIM}<style>${o.css || ''}</style></head><body>${o.html || ''}<script>${(o.js || '').replace(/<\/script/gi, '<\\/script')}<\/script></body></html>`;
    return { html: `<iframe class="ui-paper wide" height="420" sandbox="allow-scripts allow-modals" srcdoc="${esc(doc)}" title="Your page"></iframe>`, files: [{ blob: lib.textBlob(doc, 'text/html'), name: 'page.html' }], label: { save: 'Save as a web page' } };
  },
});
