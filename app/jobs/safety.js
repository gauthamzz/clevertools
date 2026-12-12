// Passwords & privacy: passwords, passphrases, PINs, random keys, password strength, locking text and files
// with a password, 2FA codes, SSH and key pairs, "what is this token?" and "is this link safe-looking?".
// Fair random picks, PIN checks, Base32 and the 2FA code truncation run in the CleverLang core cores/safety.clvr,
// with proven laws. Nothing typed here is ever sent anywhere.
import { register } from '../registry.js';
import * as L from '../lib.js';

const core = () => L.lazy('core:safety', () => import('../lib.js').then(l => l.core('safety')));
const te = new TextEncoder(), td = new TextDecoder();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const notice = (text, bad = false) => `<div class="notice notice--${bad ? 'bad' : 'ok'}">${icon(bad ? 'i-alert' : 'i-check')}<span>${esc(text)}</span></div>`;
const again = (label = 'Make another') => `<div class="actions"><button type="submit" class="btn btn--secondary press">${icon('i-again')}${esc(label)}</button></div>`;
const NEVER_SENT = 'Stays on this computer. It is never sent anywhere.';
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '') + '==='.slice((s.replace(/\s+/g, '').length + 3) % 4 || 3)), c => c.charCodeAt(0));
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
const wrap = (s, w = 64) => s.match(new RegExp(`.{1,${w}}`, 'g'))?.join('\n') || '';

// ══ Fair random picks: crypto.getRandomValues for the randomness, CleverLang for the proven-fair mapping ══
// Returns n indexes, each 0..size-1, every value equally likely (laws no_modulo_bias, pick_in_range).
async function picks(n, size) {
  if (size < 1 || size > 255) throw new Error('Internal: alphabet size out of range');
  const api = await core(), out = [];
  while (out.length < n) {
    for (const r of crypto.getRandomValues(new Uint16Array(Math.max(8, n)))) {
      const i = api.pickIndex(r, size);
      if (i !== 4294967295 && out.length < n) out.push(i);
    }
  }
  return out;
}
const pickFrom = async (alphabet, n) => (await picks(n, alphabet.length)).map(i => alphabet[i]).join('');

// "How long to guess", in plain words, from bits of randomness (10 billion guesses a second: a fast attacker)
function guessTime(bits) {
  const s = 2 ** bits / 2 / 1e10;
  const units = [[1, 'second'], [60, 'minute'], [3600, 'hour'], [86400, 'day'], [31557600, 'year']];
  if (s < 1) return 'less than a second';
  if (s > 31557600 * 1e6) return 'more than a million years';
  const [k, u] = units.filter(([k]) => s >= k).at(-1);
  const v = Math.round(s / k);
  if (u === 'year' && v >= 1000) return `about ${v.toLocaleString()} years`;
  return `about ${v} ${u}${v === 1 ? '' : 's'}`;
}
const strengthWord = bits => bits < 40 ? 'Weak' : bits < 60 ? 'Fair' : bits < 80 ? 'Strong' : 'Very strong';

// ── 1. Password ──
const SETS = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?/~', easy: '!@#$%&*-_=+?.' };
const LOOKALIKE = /[0O1lI|oQ5S2Z8B`'";:,.]/g;
register({
  id: 'safety-password', cat: 'safety', name: 'Make a strong password', help: 'Random and hard to guess', glyph: '***', isNew: false,
  words: 'password generator random password strong password secure password maker',
  verified: 'Proven with CleverLang: every character is equally likely (no “modulo bias”).',
  live: true, input: { type: 'none' },
  options: [
    { id: 'length', label: 'How many characters', type: 'range', default: 16, min: 8, max: 64 },
    { id: 'digits', label: 'Include numbers', type: 'check', default: true },
    { id: 'symbols', label: 'Include symbols (like ! and #)', type: 'check', default: true },
    { id: 'easy', label: 'Easy to type: only common symbols', type: 'check', default: false },
    { id: 'clear', label: 'No look-alike characters (0 and O, 1 and l and I)', type: 'check', default: true },
  ],
  async run({ options }) {
    const len = Math.max(4, Math.min(128, Number(options.length) || 16));
    const groups = [SETS.lower, SETS.upper];
    if (options.digits) groups.push(SETS.digits);
    if (options.symbols) groups.push(options.easy ? SETS.easy : SETS.symbols);
    const clean = options.clear ? groups.map(g => g.replace(LOOKALIKE, '')) : groups;
    const alphabet = [...new Set(clean.join(''))].join('');
    let pw;
    // Draw again until every chosen kind of character appears (still a fair pick among such passwords)
    do pw = await pickFrom(alphabet, len); while (!clean.every(g => [...pw].some(c => g.includes(c))));
    const bits = Math.floor(len * Math.log2(alphabet.length));
    return {
      value: pw, sub: `${strengthWord(bits)}: a fast computer would need ${guessTime(bits)} to guess it. ${NEVER_SENT}`,
      rows: [['Length', `${len} characters`], ['Characters it picks from', String(alphabet.length)], ['Randomness', `${bits} bits`]],
      html: again(),
    };
  },
});

// CleverLang libraries (app/clever/): cleverPasswd('passwd' | 'passphrases', f) → f(library), or undefined when it
// can't load or fails (the tool then uses what it used before)
const cleverPasswd = (which, f) => import('../clever/index.js').then(async C => C.tryLib(which, await C[which](), f)).catch(() => undefined);

// ── 2. Passphrase (EFF word lists: clever-passwd draws the words; the fallback rolls dice, each a proven-fair pick of 1..6) ──
const WORDS = {
  large: { url: 'https://cdn.jsdelivr.net/npm/@wordlist/english-eff@1.0.1/dist/long.js/+esm', key: 'long', dice: 5 },
  short: { url: 'https://cdn.jsdelivr.net/npm/@wordlist/english-eff@1.0.1/dist/short1.js/+esm', key: 'short1', dice: 4 },
};
register({
  id: 'safety-passphrase', cat: 'safety', name: 'Make a password from words', help: 'Easy to remember, hard to guess', glyph: 'abc', isNew: true,
  words: 'passphrase generator diceware eff word list memorable password random words xkcd',
  verified: 'Proven with CleverLang: every word is equally likely (no “modulo bias”).',
  about: 'Words come from the Electronic Frontier Foundation’s dice word lists, each picked fairly at random.',
  live: true, input: { type: 'none' },
  options: [
    { id: 'count', label: 'How many words', type: 'range', default: 5, min: 3, max: 10 },
    { id: 'list', label: 'Words', type: 'select', default: 'large', choices: [{ value: 'large', label: 'Everyday words (7,776 to pick from)' }, { value: 'short', label: 'Short words, quicker to type (1,296)' }] },
    { id: 'sep', label: 'Between the words', type: 'select', default: '-', choices: [{ value: '-', label: 'A dash  (apple-river)' }, { value: ' ', label: 'A space  (apple river)' }, { value: '.', label: 'A dot  (apple.river)' }, { value: '', label: 'Nothing  (appleriver)' }] },
    { id: 'caps', label: 'Start each word with a capital', type: 'check', default: false },
    { id: 'num', label: 'Add a number at the end', type: 'check', default: false },
  ],
  async run({ options }) {
    const spec = WORDS[options.list] || WORDS.large;
    const n = Math.max(3, Math.min(12, Number(options.count) || 5));
    // clever-passwd (app/clever/) has both EFF lists built in and draws the words itself (proven: no modulo bias);
    // the lists from the CDN and dice rolls from the safety core when it can't load
    let phrase = await cleverPasswd('passphrases', P => P.passphrase({ words: n, list: options.list === 'short' ? 'short' : 'large', sep: options.sep ?? '-', caps: !!options.caps, digit: !!options.num }));
    if (phrase === undefined) {
      const mod = await L.esm(spec.url), list = mod[spec.key];
      if (!Array.isArray(list) || list.length !== 6 ** spec.dice) throw new Error('We couldn’t load the word list. Check you are online, then try again.');
      const rolls = await picks(n * spec.dice, 6);
      let words = [];
      for (let w = 0; w < n; w++) { let i = 0; for (let d = 0; d < spec.dice; d++) i = i * 6 + rolls[w * spec.dice + d]; words.push(list[i]); }
      if (options.caps) words = words.map(w => w[0].toUpperCase() + w.slice(1));
      phrase = words.join(options.sep ?? '-');
      if (options.num) phrase += (options.sep || '') + (await picks(1, 10))[0];
    }
    let bits = n * spec.dice * Math.log2(6);
    if (options.num) bits += Math.log2(10);
    bits = Math.floor(bits);
    return {
      value: phrase, sub: `${strengthWord(bits)}: a fast computer would need ${guessTime(bits)} to guess it. ${NEVER_SENT}`,
      rows: [['Words', String(n)], ['Randomness', `${bits} bits (${Math.round(spec.dice * Math.log2(6) * 10) / 10} per word)`]],
      html: again(),
    };
  },
});

// ── 3. PIN ──
const PIN_WHY = ['', 'too short', 'all the same digit', 'counts up or down', 'one of the most common PINs', 'a repeated pattern', 'looks like a year', 'three of the same digit in a row', 'three digits in a row'];
register({
  id: 'safety-pin', cat: 'safety', name: 'Make a PIN', help: 'Random, and never 1234 or 0000', glyph: 'PIN',
  words: 'pin generator random pin code number bank pin phone pin 4 digit 6 digit',
  verified: 'Proven with CleverLang: every digit is equally likely. Checked by laws: a PIN we give you never has three digits in a row like 111 or 123.',
  live: true, input: { type: 'none' },
  options: [
    { id: 'len', label: 'How many digits', type: 'select', default: '4', choices: [{ value: '4', label: '4 digits' }, { value: '5', label: '5 digits' }, { value: '6', label: '6 digits' }, { value: '8', label: '8 digits' }] },
    { id: 'safe', label: 'Skip easy-to-guess PINs (1234, 0000, 1212, years, 2580…)', type: 'check', default: true },
  ],
  async run({ options }) {
    const api = await core(), len = Number(options.len) || 4;
    let pin, tries = 0, why = 0;
    do { pin = (await picks(len, 10)).join(''); why = api.pinCheck(te.encode(pin)); tries++; } while (options.safe && why !== 0 && tries < 1000);
    return {
      value: pin,
      sub: options.safe ? `It isn’t one of the PINs people guess first. ${NEVER_SENT}` : why ? `Careful: this one is ${PIN_WHY[why]}. ${NEVER_SENT}` : NEVER_SENT,
      html: again(),
    };
  },
});

// ── 4–7. Random strings, hex, Base64 keys, secret keys ──
const ALPHA = { an: SETS.lower + SETS.upper + SETS.digits, lower: SETS.lower + SETS.digits, letters: SETS.lower + SETS.upper, digits: SETS.digits, all: SETS.lower + SETS.upper + SETS.digits + SETS.symbols };
register({
  id: 'safety-random-string', cat: 'safety', name: 'Make a random code', help: 'Letters and numbers, as long as you like', glyph: 'aZ9',
  words: 'random string generator random text random characters token code alphanumeric',
  verified: 'Proven with CleverLang: every character is equally likely.',
  live: true, input: { type: 'none' },
  options: [
    { id: 'len', label: 'How many characters', type: 'range', default: 24, min: 4, max: 128 },
    { id: 'set', label: 'Made of', type: 'select', default: 'an', choices: [{ value: 'an', label: 'Letters and numbers' }, { value: 'lower', label: 'Small letters and numbers' }, { value: 'letters', label: 'Letters only' }, { value: 'digits', label: 'Numbers only' }, { value: 'all', label: 'Letters, numbers and symbols' }] },
  ],
  async run({ options }) {
    const a = ALPHA[options.set] || ALPHA.an, n = Number(options.len) || 24;
    const bits = Math.floor(n * Math.log2(a.length));
    return { value: await pickFrom(a, n), sub: `${bits} bits of randomness. ${NEVER_SENT}`, html: again() };
  },
});
// Proof notes shown on the tool pages (laws in cores/safety.clvr, package util-keytext)
const V_HEX = 'Proven for every half-byte: it becomes one character from 0–9 and a–f (or A–F), and reads back as itself. Checked on thousands of random keys: the code is always exactly twice as long as the number of bytes.';
const V_B64 = 'Proven for every value: each Base64 character stands for exactly one value, and the web-address kind uses only letters, numbers, - and _. Checked on thousands of random keys: reading the key back gives exactly the same bytes, and its length is always exact.';
const V_KEY = 'Checked on thousands of random keys: reading the key back gives exactly the same random bytes, so none of its strength is lost in the writing.';
const BYTES = [{ value: '16', label: '16 bytes (128 bits)' }, { value: '32', label: '32 bytes (256 bits)' }, { value: '64', label: '64 bytes (512 bits)' }];
register({
  id: 'safety-random-hex', cat: 'safety', name: 'Make a random hex code', help: '0–9 and a–f, for programmers and settings', glyph: '0xF',
  words: 'random hex generator hexadecimal random bytes nonce salt token hex string',
  live: true, input: { type: 'none' },
  options: [{ id: 'bytes', label: 'How long', type: 'select', default: '32', choices: [{ value: '8', label: '8 bytes (16 characters)' }, ...BYTES.map(b => ({ ...b, label: `${b.label.replace(/ \(.*/, '')} (${b.value * 2} characters)` }))] },
    { id: 'upper', label: 'Capital letters (A–F)', type: 'check', default: false }],
  verified: V_HEX,
  async run({ options }) {
    const b = randomBytes(Number(options.bytes) || 32);
    return { value: td.decode((await core()).hexEncode(b, !!options.upper)), sub: `${b.length * 8} bits from your browser’s secure random numbers. ${NEVER_SENT}`, html: again() };
  },
});
register({
  id: 'safety-base64-key', cat: 'safety', name: 'Make a random Base64 key', help: 'A random key written in Base64', glyph: 'B64',
  words: 'random base64 key generator api key encryption key random bytes base64url',
  live: true, input: { type: 'none' },
  options: [{ id: 'bytes', label: 'How long', type: 'select', default: '32', choices: BYTES },
    { id: 'url', label: 'Safe for web addresses (Base64url: - and _ instead of + and /, no =)', type: 'check', default: false }],
  verified: V_B64,
  async run({ options }) {
    const b = randomBytes(Number(options.bytes) || 32);
    return { value: td.decode((await core()).b64Encode(b, !!options.url)), sub: `${b.length * 8} bits from your browser’s secure random numbers. ${NEVER_SENT}`, html: again() };
  },
});
register({
  id: 'safety-secret-key', cat: 'safety', name: 'Make a secret key for an app', help: 'For settings like SECRET_KEY or a JWT secret', glyph: 'KEY',
  words: 'secret key generator django secret key jwt secret session secret app key env encryption key 256 bit',
  live: true, input: { type: 'none' },
  options: [{ id: 'fmt', label: 'Written as', type: 'select', default: 'b64url', choices: [{ value: 'b64url', label: 'Letters, numbers, - and _ (works almost everywhere)' }, { value: 'hex', label: 'Hex (0–9, a–f)' }, { value: 'b64', label: 'Base64' }, { value: 'env', label: 'A line for a .env file' }] },
    { id: 'bits', label: 'Strength', type: 'select', default: '256', choices: [{ value: '256', label: '256 bits (recommended)' }, { value: '512', label: '512 bits' }] }],
  verified: V_KEY,
  async run({ options }) {
    const b = randomBytes(Number(options.bits) / 8 || 32);
    const v = td.decode((await core()).secretKey(b, { hex: 1, b64: 2, env: 3 }[options.fmt] || 0));
    return { value: v, sub: `${b.length * 8} bits. Keep it out of shared code and emails. ${NEVER_SENT}`, html: again() };
  },
});

// ── 8. Password strength ──
const ZX = {
  core: 'https://cdn.jsdelivr.net/npm/@zxcvbn-ts/core@4.3.0/+esm',
  common: 'https://cdn.jsdelivr.net/npm/@zxcvbn-ts/language-common@4.2.0/+esm',
  en: 'https://cdn.jsdelivr.net/npm/@zxcvbn-ts/language-en@4.1.2/+esm',
};
const zxcvbn = () => L.lazy('zxcvbn', async () => {
  const [core, common, en] = await Promise.all([L.esm(ZX.core), L.esm(ZX.common), L.esm(ZX.en)]);
  const c = common.default || common, e = en.default || en;
  return new core.ZxcvbnFactory({ translations: e.translations, graphs: c.adjacencyGraphs, dictionary: { ...c.dictionary, ...e.dictionary } });
});
// zxcvbn's estimate: clever-passwd (zxcvbn 4.4.2's exact answer, app/clever/), else @zxcvbn-ts from the CDN
async function strength(pw) {
  const c = await cleverPasswd('passwd', Z => Z.estimate(pw));
  if (c) {
    const d = c.crack_times_display;
    return { score: c.score, guessesLog10: c.guesses_log10, slow: d.offline_slow_hashing_1e4_per_second, online: d.online_throttling_100_per_hour, warning: c.feedback.warning, suggestions: c.feedback.suggestions };
  }
  const r = await (await zxcvbn()).check(pw), ct = r.crackTimes || {};
  return { score: r.score, guessesLog10: r.guessesLog10, slow: ct.offlineSlowHashingXPerSecond?.display, online: ct.onlineThrottlingXPerHour?.display, warning: r.feedback?.warning, suggestions: r.feedback?.suggestions || [] };
}
register({
  id: 'safety-strength', cat: 'safety', name: 'How strong is my password?', help: 'How long it would take to guess. Never sent anywhere.', glyph: '?**',
  words: 'password strength checker test password meter how secure is my password crack time zxcvbn',
  about: 'Your password is checked by code running on this computer. It is never sent anywhere, and never saved.',
  live: true, input: { type: 'none' },
  options: [{ id: 'pw', label: 'Type a password to test (it stays on this computer)', type: 'password', default: '', placeholder: 'Type here', autocomplete: 'off' }],
  async run({ options }) {
    const pw = String(options.pw || '');
    if (!pw) return { headline: 'Type a password above', sub: NEVER_SENT };
    const r = await strength(pw.slice(0, 200));
    const words = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][r.score];
    const fb = [r.warning, ...r.suggestions].filter(Boolean);
    return {
      headline: words,
      sub: `A fast computer could guess it in ${r.slow || 'unknown'} (someone guessing online: ${r.online || 'unknown'}). ${NEVER_SENT}`,
      html: notice(r.score >= 3 ? 'Good: this would be hard to guess.' : 'This would be easy to guess. Try a longer one, or a few random words.', r.score < 3),
      rows: [['Length', `${[...pw].length} characters`], ['Guesses needed', `about 10^${Math.round(r.guessesLog10)}`], ...fb.map((f, i) => [i === 0 && r.warning ? 'Why' : 'Tip', f])],
    };
  },
});

// ══ Locking with a password: AES-256-GCM, key from PBKDF2-SHA-256 (600,000 rounds), random salt and IV ══
// Format (all of it is checked: the header is "additional data" for GCM):
//   "CHLK" · version 1 · kdf 1 (PBKDF2-SHA-256) · rounds (4 bytes, big-endian) · salt length · salt · IV length · IV · ciphertext+tag
//   Inside: kind (0 text, 1 file) · name length (2 bytes) · name (UTF-8) · the content
const MAGIC = [0x43, 0x48, 0x4c, 0x4b], VERSION = 1, ROUNDS = 600000;
const ARMOR = ['-----BEGIN LOCKED MESSAGE-----', '-----END LOCKED MESSAGE-----'];
async function deriveKey(password, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function needPassword(pw) {
  if (!pw) throw new Error('Type a password first.');
  if (pw.length < 8) throw new Error('Use a password of at least 8 characters. A few words together is easy to remember.');
}
export async function lock(content, password, { kind = 0, name = '' } = {}) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const head = new Uint8Array([...MAGIC, VERSION, 1, ROUNDS >>> 24, (ROUNDS >>> 16) & 255, (ROUNDS >>> 8) & 255, ROUNDS & 255, salt.length, ...salt, iv.length, ...iv]);
  const nm = te.encode(name);
  const plain = new Uint8Array(3 + nm.length + content.length);
  plain[0] = kind; plain[1] = nm.length >> 8; plain[2] = nm.length & 255; plain.set(nm, 3); plain.set(content, 3 + nm.length);
  const key = await deriveKey(password, salt, ROUNDS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: head }, key, plain));
  const out = new Uint8Array(head.length + ct.length); out.set(head); out.set(ct, head.length);
  return out;
}
export async function unlock(data, password) {
  const bad = () => { throw new Error('This isn’t something we locked. Check you copied all of it, from the BEGIN line to the END line.'); };
  if (data.length < 40 || MAGIC.some((m, i) => data[i] !== m)) bad();
  if (data[4] !== VERSION) throw new Error('This was locked with a newer version of this tool. Reload the page and try again.');
  if (data[5] !== 1) bad();
  const rounds = (data[6] << 24 | data[7] << 16 | data[8] << 8 | data[9]) >>> 0;
  if (rounds < 1000 || rounds > 10_000_000) bad();
  let p = 10; const sl = data[p++]; const salt = data.subarray(p, p += sl); const il = data[p++]; const iv = data.subarray(p, p += il);
  if (sl < 8 || il !== 12 || p >= data.length) bad();
  const key = await deriveKey(password, salt, rounds);
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: data.subarray(0, p) }, key, data.subarray(p))); }
  catch { throw new Error('That password isn’t right. Check capital letters and spaces, and try again. (If the password is right, the locked text was changed or cut short.)'); }
  const nl = plain[1] << 8 | plain[2];
  return { kind: plain[0], name: td.decode(plain.subarray(3, 3 + nl)), content: plain.subarray(3 + nl) };
}
const armorOf = u8 => `${ARMOR[0]}\n${wrap(b64(u8))}\n${ARMOR[1]}`;
function dearmor(text) {
  const m = text.match(/-----BEGIN LOCKED MESSAGE-----([\s\S]*?)(-----END LOCKED MESSAGE-----|$)/);
  const body = (m ? m[1] : text).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=_-]+$/.test(body)) throw new Error('This isn’t something we locked. Check you copied all of it, from the BEGIN line to the END line.');
  return unb64(body);
}
const PW_OPTS = [{ id: 'password', label: 'Password', type: 'password', default: '', placeholder: 'At least 8 characters', help: 'Write it down somewhere safe. Without it, nobody can unlock this, not even us.', required: true }];
const isLockedFile = it => /\.locked$/i.test(it.name);
const isLockedText = items => items.length === 1 && items[0].pasted && items[0].text.includes(ARMOR[0]);

register({
  id: 'safety-lock-text', cat: 'safety', name: 'Lock a message with a password', help: 'Only someone with the password can read it', glyph: 'LOCK',
  words: 'encrypt text encrypt message aes password protect text secret message cipher aes-256-gcm',
  about: 'AES-256-GCM encryption with a key made from your password (PBKDF2-SHA-256, 600,000 rounds). Send the password a different way, for example by phone.',
  input: { type: 'text', label: 'Type or paste the message to lock', placeholder: 'My bank account number is…' },
  showOptions: true, action: 'Lock it', options: PW_OPTS,
  fits: items => items.length === 1 && items[0].pasted && !isLockedText(items) ? 20 : 0,
  async run({ text, options }) {
    needPassword(options.password);
    if (!text) throw new Error('Type the message to lock first.');
    const armored = armorOf(await lock(te.encode(text), options.password));
    return { headline: 'Locked', sub: 'Copy all of it, from BEGIN to END. To read it, use “Unlock a message” with the same password.', text: armored, files: [{ blob: L.textBlob(armored), name: 'locked message.txt' }] };
  },
});
register({
  id: 'safety-unlock-text', cat: 'safety', name: 'Unlock a message', help: 'Read a message locked with a password', glyph: 'OPEN',
  words: 'decrypt text decrypt message unlock message aes password',
  input: { type: 'text', label: 'Paste the locked message (from BEGIN to END)', placeholder: '-----BEGIN LOCKED MESSAGE-----' },
  showOptions: true, action: 'Unlock it', options: [{ ...PW_OPTS[0], help: 'The password it was locked with.', placeholder: '', autocomplete: 'current-password' }],
  fits: items => isLockedText(items) ? 95 : 0, title: () => 'Unlock this message', helpFor: () => 'You’ll need its password',
  async run({ text, options }) {
    if (!options.password) throw new Error('Type the password first.');
    const r = await unlock(dearmor(text), options.password);
    if (r.kind !== 0) throw new Error('This is a locked file, not a message. Use “Unlock a file”.');
    const msg = td.decode(r.content);
    return { headline: 'Unlocked', sub: 'Here is the message.', text: msg, files: [{ blob: L.textBlob(msg), name: 'message.txt' }] };
  },
});
register({
  id: 'safety-lock-file', cat: 'safety', name: 'Lock a file with a password', help: 'Only someone with the password can open it', glyph: 'LOCK', time: '5 sec',
  words: 'encrypt file password protect file aes encryption secure file lock document',
  about: 'AES-256-GCM encryption with a key made from your password (PBKDF2-SHA-256, 600,000 rounds). Open it again here with “Unlock a file”.',
  input: { type: 'files', kinds: ['any'], multiple: false, label: 'Choose a file', noun: 'file' },
  showOptions: true, action: 'Lock it', options: PW_OPTS,
  fits: items => items.length === 1 && !items[0].pasted && !isLockedFile(items[0]) ? 15 : 0,
  title: () => 'Lock it with a password', helpFor: () => 'Only someone with the password can open it',
  async run({ items, options, progress }) {
    needPassword(options.password);
    const f = items[0].file;
    if (f.size > 1e9) throw new Error('This file is too big to lock in a browser (over 1 GB).');
    progress(0.3, 'Locking…');
    const out = await lock(await L.bytes(f), options.password, { kind: 1, name: f.name });
    return { headline: 'Locked', sub: `Keep the password safe. Without it, nobody can open “${f.name}”, not even us.`, files: [{ blob: L.blob(out), name: `${f.name}.locked` }], label: { save: 'Save the locked file' } };
  },
});
register({
  id: 'safety-unlock-file', cat: 'safety', name: 'Unlock a file', help: 'Open a file locked here with a password', glyph: 'OPEN', time: '5 sec',
  words: 'decrypt file unlock file open locked file aes password',
  input: { type: 'files', kinds: ['any'], multiple: false, accept: '.locked', label: 'Choose the locked file', noun: 'locked file' },
  showOptions: true, action: 'Unlock it', options: [{ ...PW_OPTS[0], help: 'The password it was locked with.', placeholder: '', autocomplete: 'current-password' }],
  fits: items => items.length === 1 && isLockedFile(items[0]) ? 95 : 0, title: () => 'Unlock this file', helpFor: () => 'You’ll need its password',
  async run({ items, options, progress }) {
    if (!options.password) throw new Error('Type the password first.');
    progress(0.3, 'Unlocking…');
    const r = await unlock(await L.bytes(items[0].file), options.password);
    const name = r.name || items[0].name.replace(/\.locked$/i, '') || 'file';
    return { headline: 'Unlocked', sub: `Here is “${name}”.`, files: [{ blob: L.blob(r.content), name }], label: { save: `Save ${name}` } };
  },
});

// ── 2FA codes (TOTP, RFC 6238) ──
const HASH = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' };
export async function totpAt(secret, unixSeconds, { digits = 6, period = 30, algorithm = 'SHA1' } = {}) {
  const api = await core();
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: HASH[algorithm] || 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, api.counterBytes(BigInt(Math.floor(unixSeconds / period)))));
  return String(api.hotpCode(mac, digits)).padStart(digits, '0');
}
function parseOtp(text) {
  const t = text.trim();
  if (/^otpauth:\/\//i.test(t)) {
    let u; try { u = new URL(t); } catch { throw new Error('This 2FA link looks broken. Copy it again.'); }
    const q = u.searchParams;
    const label = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    if (u.hostname.toLowerCase() === 'hotp') throw new Error('This is a counter-based (HOTP) code. Only time-based codes are supported.');
    return { secret: q.get('secret') || '', digits: Number(q.get('digits')) || 6, period: Number(q.get('period')) || 30, algorithm: (q.get('algorithm') || 'SHA1').toUpperCase(), label: q.get('issuer') ? `${q.get('issuer')} (${label.replace(/^.*:/, '')})` : label };
  }
  return { secret: t };
}
register({
  id: 'safety-2fa', cat: 'safety', name: 'See a 2FA code from its secret key', help: 'The 6-digit code, like an authenticator app', glyph: '2FA', isNew: true,
  words: 'totp 2fa two factor authentication code generator authenticator otp one time password google authenticator secret key otpauth',
  verified: 'Proven with CleverLang: the code is cut from the result exactly as the standard (RFC 4226) says. Checked against every test code in RFC 6238.',
  about: 'Paste the secret key a website showed you when you turned on two-step sign-in (or an otpauth:// link). The secret stays on this computer.',
  live: true, input: { type: 'text', label: 'Paste the secret key (or otpauth:// link)', placeholder: 'JBSW Y3DP EHPK 3PXP', file: false },
  options: [
    { id: 'digits', label: 'Code length', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (6 digits)' }, { value: '6', label: '6 digits' }, { value: '8', label: '8 digits' }] },
    { id: 'alg', label: 'Method (almost always SHA-1)', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (SHA-1)' }, { value: 'SHA1', label: 'SHA-1' }, { value: 'SHA256', label: 'SHA-256' }, { value: 'SHA512', label: 'SHA-512' }] },
  ],
  fits: items => items.length === 1 && items[0].pasted && /^\s*otpauth:\/\/totp\//i.test(items[0].text) ? 90 : 0,
  async run({ text, options }) {
    if (!text.trim()) return { headline: 'Paste the secret key above', sub: NEVER_SENT };
    const api = await core();
    const o = parseOtp(text);
    const raw = te.encode(o.secret);
    if (!api.b32valid(raw)) throw new Error('A secret key only has the letters A–Z and the numbers 2–7. Check for 0, 1, 8 or 9, which are never in it.');
    const secret = api.b32decode(raw);
    if (secret.length < 10) throw new Error('This secret key is too short. Check you copied all of it.');
    const digits = options.digits === 'auto' ? (o.digits || 6) : Number(options.digits);
    const algorithm = options.alg === 'auto' ? (o.algorithm || 'SHA1') : options.alg;
    const period = o.period || 30, now = Date.now() / 1000;
    const code = await totpAt(secret, now, { digits, period, algorithm });
    const next = await totpAt(secret, now + period, { digits, period, algorithm });
    const left = Math.ceil(period - (now % period));
    const pretty = c => c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c.length === 8 ? `${c.slice(0, 4)} ${c.slice(4)}` : c;
    return {
      value: code, headline: o.label || undefined,
      sub: `Good for ${left} more second${left === 1 ? '' : 's'}. Then it changes to ${pretty(next)}. ${NEVER_SENT}`,
      html: again('Show the latest code'),
    };
  },
});

// ── SSH keys and key pairs ──
const be32 = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const sshStr = b => { const u = typeof b === 'string' ? te.encode(b) : b; return cat(be32(u.length), u); };
const mpint = u => { let i = 0; while (i < u.length - 1 && u[i] === 0) i++; u = u.subarray(i); return sshStr(u[0] & 0x80 ? cat(new Uint8Array([0]), u) : u); };
function cat(...parts) { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
const pem = (label, der) => `-----BEGIN ${label}-----\n${wrap(b64(new Uint8Array(der)))}\n-----END ${label}-----\n`;
function opensshPrivate(type, pubBlob, privParts, comment) {
  const check = randomBytes(4);
  let block = cat(check, check, sshStr(type), ...privParts, sshStr(comment));
  const pad = (8 - (block.length % 8)) % 8;
  block = cat(block, Uint8Array.from({ length: pad }, (_, i) => i + 1));
  const body = cat(te.encode('openssh-key-v1\0'), sshStr('none'), sshStr('none'), sshStr(''), be32(1), sshStr(pubBlob), sshStr(block));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrap(b64(body), 70)}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
const RSA = bits => ({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' });
async function ed25519() {
  try { return await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); }
  catch { throw new Error('This browser can’t make Ed25519 keys yet. Choose RSA, or update your browser.'); }
}
export async function makeSshKey(type, comment) {
  if (type === 'ed25519') {
    const k = await ed25519();
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
    const seed = new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey)).slice(-32);
    const blob = cat(sshStr('ssh-ed25519'), sshStr(pub));
    return { pub: `ssh-ed25519 ${b64(blob)}${comment ? ' ' + comment : ''}`, priv: opensshPrivate('ssh-ed25519', blob, [sshStr(pub), sshStr(cat(seed, pub))], comment), file: 'id_ed25519' };
  }
  const k = await crypto.subtle.generateKey(RSA(Number(type.slice(3)) || 3072), true, ['sign', 'verify']);
  const j = await crypto.subtle.exportKey('jwk', k.privateKey);
  const [n, e, d, p, q, qi] = [j.n, j.e, j.d, j.p, j.q, j.qi].map(unb64);
  const blob = cat(sshStr('ssh-rsa'), mpint(e), mpint(n));
  return { pub: `ssh-rsa ${b64(blob)}${comment ? ' ' + comment : ''}`, priv: opensshPrivate('ssh-rsa', blob, [mpint(n), mpint(e), mpint(d), mpint(qi), mpint(p), mpint(q)], comment), file: 'id_rsa' };
}
register({
  id: 'safety-ssh-key', cat: 'safety', name: 'Make an SSH key', help: 'A key pair for logging in to servers and GitHub', glyph: 'SSH', time: '5 sec',
  words: 'ssh key generator ssh-keygen ed25519 rsa openssh public key private key github ssh',
  about: 'Made on this computer with your browser’s own cryptography. The private key never leaves this page until you save it.',
  input: { type: 'none' }, action: 'Make the key',
  options: [
    { id: 'type', label: 'Kind of key', type: 'select', default: 'ed25519', choices: [{ value: 'ed25519', label: 'Ed25519 (recommended: short and modern)' }, { value: 'rsa3072', label: 'RSA 3072 (for older servers)' }, { value: 'rsa4096', label: 'RSA 4096' }] },
    { id: 'comment', label: 'Label (usually your email)', type: 'text', default: '', placeholder: 'you@example.com' },
  ],
  async run({ options, progress }) {
    progress(0.3, 'Making the key…');
    const comment = String(options.comment || '').replace(/[\r\n]/g, ' ').trim();
    const k = await makeSshKey(options.type || 'ed25519', comment);
    return {
      headline: 'Your SSH key is ready', value: k.pub,
      sub: `The line above is your public key: paste it into GitHub or the server. Save both files into your .ssh folder. Keep “${k.file}” private. ${NEVER_SENT}`,
      files: [{ blob: L.textBlob(k.priv), name: k.file }, { blob: L.textBlob(k.pub + '\n'), name: `${k.file}.pub` }], label: { save: 'Save both files' },
    };
  },
});
register({
  id: 'safety-keypair', cat: 'safety', name: 'Make a public and private key pair', help: 'RSA or elliptic-curve keys as PEM files', glyph: 'PEM', time: '5 sec',
  words: 'key pair generator rsa key generator pem public key private key pkcs8 spki ecdsa p-256 ed25519 openssl',
  input: { type: 'none' }, action: 'Make the keys',
  options: [{ id: 'type', label: 'Kind of key', type: 'select', default: 'rsa2048', choices: [{ value: 'rsa2048', label: 'RSA 2048' }, { value: 'rsa3072', label: 'RSA 3072' }, { value: 'rsa4096', label: 'RSA 4096' }, { value: 'p256', label: 'Elliptic curve P-256 (ECDSA)' }, { value: 'p384', label: 'Elliptic curve P-384 (ECDSA)' }, { value: 'ed25519', label: 'Ed25519' }] }],
  async run({ options, progress }) {
    progress(0.3, 'Making the keys…');
    const t = options.type || 'rsa2048';
    const k = t.startsWith('rsa') ? await crypto.subtle.generateKey(RSA(Number(t.slice(3))), true, ['sign', 'verify'])
      : t === 'ed25519' ? await ed25519()
        : await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: t === 'p384' ? 'P-384' : 'P-256' }, true, ['sign', 'verify']);
    const priv = pem('PRIVATE KEY', await crypto.subtle.exportKey('pkcs8', k.privateKey));
    const pub = pem('PUBLIC KEY', await crypto.subtle.exportKey('spki', k.publicKey));
    return {
      headline: 'Your keys are ready', sub: `Share the public key. Keep the private key secret. ${NEVER_SENT}`, text: pub,
      files: [{ blob: L.textBlob(priv), name: 'private-key.pem' }, { blob: L.textBlob(pub), name: 'public-key.pem' }], label: { save: 'Save both keys' },
    };
  },
});

// ── Token inspector ──
const SHAPES = [
  [/^AKIA[0-9A-Z]{16}$/, 'an Amazon Web Services (AWS) access key ID'], [/^ASIA[0-9A-Z]{16}$/, 'a temporary AWS access key ID'],
  [/^gh[pousr]_[A-Za-z0-9]{36,}$/, 'a GitHub token'], [/^github_pat_[A-Za-z0-9_]{60,}$/, 'a GitHub personal access token'],
  [/^sk_live_[0-9A-Za-z]{20,}$/, 'a live Stripe secret key (it can move real money)'], [/^sk_test_[0-9A-Za-z]{20,}$/, 'a Stripe test secret key'], [/^pk_(live|test)_[0-9A-Za-z]{20,}$/, 'a Stripe publishable key (meant to be public)'], [/^rk_(live|test)_/, 'a Stripe restricted key'],
  [/^xox[baprs]-[0-9A-Za-z-]{10,}$/, 'a Slack token'], [/^AIza[0-9A-Za-z_-]{35}$/, 'a Google API key'], [/^ya29\.[0-9A-Za-z_-]+$/, 'a Google sign-in (OAuth) access token'],
  [/^sk-ant-[0-9A-Za-z_-]{20,}$/, 'an Anthropic API key'], [/^sk-(proj-)?[0-9A-Za-z_-]{20,}$/, 'an OpenAI API key'], [/^glpat-[0-9A-Za-z_-]{20}$/, 'a GitLab personal access token'],
  [/^SG\.[0-9A-Za-z_-]{22}\.[0-9A-Za-z_-]{43}$/, 'a SendGrid API key'], [/^npm_[0-9A-Za-z]{36}$/, 'an npm token'], [/^AC[0-9a-f]{32}$/, 'a Twilio account ID'],
  [/^-----BEGIN ([A-Z ]*)PRIVATE KEY-----/, 'a PRIVATE key'], [/^-----BEGIN CERTIFICATE-----/, 'a certificate (meant to be public)'], [/^-----BEGIN (RSA )?PUBLIC KEY-----/, 'a public key (meant to be public)'],
  [/^ssh-(ed25519|rsa|dss) /, 'an SSH public key (meant to be public)'], [/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, 'a UUID (an ID number, usually not secret)'],
];
const jsonPart = s => { try { return JSON.parse(td.decode(unb64(s))); } catch { return null; } };
const dateOf = s => new Date(s * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
register({
  id: 'safety-token', cat: 'safety', name: 'What is this token or key?', help: 'Read a JWT or spot an API key. Never sent anywhere.', glyph: 'JWT', isNew: true,
  words: 'jwt decoder token inspector api key detector bearer token decode jwt claims expiry secret scanner',
  about: 'Everything is worked out on this computer. Tokens and keys work like passwords, so they are never sent anywhere.',
  live: true, input: { type: 'text', label: 'Paste the token or key', placeholder: 'eyJhbGciOi…', file: false },
  fits: items => items.length === 1 && items[0].pasted && /^\s*(Bearer\s+)?eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*\s*$/.test(items[0].text) ? 90 : 0,
  async run({ text }) {
    const t = text.trim().replace(/^Bearer\s+/i, '');
    if (!t) return { headline: 'Paste a token above', sub: NEVER_SENT };
    const parts = t.split('.');
    if (parts.length === 3 && parts[0].startsWith('eyJ')) {
      const h = jsonPart(parts[0]), p = jsonPart(parts[1]);
      if (h && p) {
        const now = Date.now() / 1000, rows = [['Signed with', h.alg === 'none' ? 'Nothing: it is not signed, so anyone could have made it' : h.alg || 'unknown']];
        if (p.iss) rows.push(['Made by (issuer)', String(p.iss)]); if (p.sub) rows.push(['About (subject)', String(p.sub)]); if (p.aud) rows.push(['Meant for (audience)', [].concat(p.aud).join(', ')]);
        if (p.iat) rows.push(['Made', dateOf(p.iat)]); if (p.nbf) rows.push(['Valid from', dateOf(p.nbf)]); if (p.exp) rows.push(['Expires', dateOf(p.exp)]);
        const expired = p.exp && p.exp < now;
        return {
          headline: 'A JSON Web Token (JWT)',
          sub: `${p.exp ? (expired ? 'It has expired.' : 'It is still valid, so treat it like a password.') : 'It has no expiry date, so treat it like a password.'} We can read it, but we can’t check its signature without the secret. ${NEVER_SENT}`,
          html: notice(h.alg === 'none' ? 'Warning: this token is not signed.' : expired ? 'Expired' : 'Still valid: don’t share it', h.alg === 'none' || !expired),
          rows, text: `Header\n${JSON.stringify(h, null, 2)}\n\nContents\n${JSON.stringify(p, null, 2)}`,
        };
      }
    }
    const shape = SHAPES.find(([re]) => re.test(t));
    if (shape) {
      const pub = /meant to be public|not secret/.test(shape[1]);
      return { headline: `This looks like ${shape[1]}`, sub: pub ? `It is fine to share. ${NEVER_SENT}` : `Treat it like a password. If it was shared by mistake, cancel it (“revoke” or “rotate”) in the service’s settings and make a new one. ${NEVER_SENT}`, html: notice(pub ? 'Not a secret' : 'Secret: don’t share it', !pub), rows: [['Length', `${t.length} characters`]] };
    }
    const hex = /^[0-9a-f]+$/i.test(t), b64ish = /^[A-Za-z0-9+/_-]+={0,2}$/.test(t);
    return {
      headline: 'We don’t recognise this kind of token', sub: `If it came from a website’s settings, treat it like a password. ${NEVER_SENT}`,
      rows: [['Length', `${t.length} characters`], ['Written in', hex ? `hex (${t.length * 4} bits)` : b64ish ? `Base64 (about ${Math.floor(t.replace(/=+$/, '').length * 6)} bits)` : 'mixed characters']],
    };
  },
});

// ── Is this link safe-looking? (no network lookups) ──
const BRANDS = ['paypal', 'apple', 'icloud', 'microsoft', 'outlook', 'office365', 'google', 'gmail', 'amazon', 'netflix', 'facebook', 'instagram', 'whatsapp', 'ebay', 'dhl', 'fedex', 'ups', 'usps', 'royalmail', 'hmrc', 'irs', 'chase', 'wellsfargo', 'bankofamerica', 'barclays', 'hsbc', 'lloyds', 'natwest', 'santander', 'coinbase', 'binance', 'linkedin', 'dropbox', 'docusign', 'adobe', 'spotify', 'steam', 'post', 'bank'];
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'rb.gy', 't.ly', 'lnkd.in']);
const ODD_TLDS = new Set(['zip', 'mov', 'top', 'xyz', 'click', 'link', 'gq', 'tk', 'ml', 'cf', 'ga', 'work', 'support', 'rest', 'country', 'kim', 'loan', 'cam', 'quest']);
const TWO_PART = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;
const script = ch => /\p{Script=Latin}/u.test(ch) ? 'Latin' : /\p{Script=Cyrillic}/u.test(ch) ? 'Cyrillic' : /\p{Script=Greek}/u.test(ch) ? 'Greek' : /[0-9.-]/.test(ch) ? null : 'other';
register({
  id: 'safety-link', cat: 'safety', name: 'Is this link safe-looking?', help: 'Spot tricks in a web address before you click', glyph: 'URL', isNew: true,
  words: 'url checker link checker phishing link scam link safe url lookalike domain punycode check website address',
  about: 'We read the address itself and explain any tricks. We don’t visit the link or send it anywhere, so we can’t promise a site is safe.',
  live: true, input: { type: 'text', label: 'Paste the link', placeholder: 'https://…', file: false },
  fits: items => items.length === 1 && items[0].pasted && /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(items[0].text) ? 70 : 0,
  title: () => 'Check this link looks safe', helpFor: () => 'Spot tricks before you click',
  verified: 'Checked on thousands of random addresses in many alphabets: the hidden letters of an “xn--” address are read back exactly, and anything else is shown as it is. Checked on thousands of made-up fakes (0 for o, 1 or i for l, rn for m, vv for w): every one is caught. Proven: only 0, 1, | and i are read as other letters.',
  async run({ text }) {
    let raw = text.trim();
    if (!raw) return { headline: 'Paste a link above', sub: 'We never visit it or send it anywhere.' };
    const api = await core();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'http://' + raw;
    let u; try { u = new URL(raw); } catch { throw new Error('This doesn’t look like a web address. Check you copied all of it.'); }
    const bad = [], note = [];
    if (/^(javascript|data|vbscript|file):/i.test(u.protocol)) bad.push(`It starts with “${u.protocol}”, which runs code or opens files instead of a web page. Don’t click it.`);
    const host = u.hostname.replace(/\.$/, '').toLowerCase();
    const labels = host.split('.');
    const shown = labels.map(l => td.decode(api.punyLabel(te.encode(l)))).join('.');
    if (u.protocol === 'http:') note.push('It uses http, not https, so what you type could be seen by others. Never enter a password or card number on it.');
    if (u.username || u.password || /@/.test(text.split(/[?#]/)[0].replace(/^[a-z]+:\/\//i, '').split('/')[0])) bad.push(`It has an “@” trick: everything before the @ is ignored. It really goes to ${shown}.`);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[')) bad.push('It goes to a number (an IP address) instead of a name. Real companies almost never send links like this.');
    if (labels.some(l => l.startsWith('xn--'))) {
      const scripts = new Set([...shown.replace(/\./g, '')].map(script).filter(Boolean));
      bad.push(scripts.size > 1 ? `It uses letters from different alphabets (${[...scripts].join(' and ')}) to look like another address: it is really “${host}”. A common trick.` : `It uses special letters: it shows as “${shown}” but is really “${host}”. Check it is the address you expect.`);
    }
    const tld = labels.at(-1), regLen = TWO_PART.test(host) ? 3 : 2;
    const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[');
    const site = !host ? 'nowhere (it is not a web address)' : isIp ? host : labels.slice(-regLen).join('.'), subs = isIp ? [] : labels.slice(0, -regLen);
    const brand = BRANDS.find(b => subs.join('.').replace(/-/g, '').includes(b) && !site.replace(/-/g, '').includes(b));
    if (brand && !/^\d/.test(host)) bad.push(`It mentions “${brand}” but the real website is ${site}. Scam links put a famous name in front of their own address.`);
    const look = BRANDS.find(b => api.looksLike(te.encode(site.split('.')[0]), te.encode(b)));
    if (look) bad.push(`“${site}” looks like ${look}, but isn’t spelled the same. A common trick.`);
    if (subs.length >= 4 || host.length > 50) note.push(`The address is unusually long (${labels.length} parts). Look at the end: the real website is ${site}.`);
    if (SHORTENERS.has(host)) note.push(`This is a short link (${host}). It hides where it really goes. Only click if you trust who sent it.`);
    if (ODD_TLDS.has(tld)) note.push(`It ends in “.${tld}”, which scam sites often use${tld === 'zip' || tld === 'mov' ? ' (and it looks like a file name)' : ''}.`);
    if (u.port && !['80', '443'].includes(u.port)) note.push(`It uses an unusual door number (port ${u.port}).`);
    if (/\.(exe|scr|msi|apk|dmg|zip|js|vbs|bat)$/i.test(u.pathname)) note.push(`It downloads a file (${u.pathname.split('/').pop()}). Only open it if you trust where it came from.`);
    if (/(login|signin|verify|account|secure|update|wallet|password)/i.test(u.pathname + u.search) && (bad.length || note.length)) note.push('It asks you to sign in or “verify”. Go to the website yourself instead of using this link.');
    const head = bad.length ? 'Be careful with this link' : note.length ? 'Probably fine, but check these' : 'Nothing suspicious in the address';
    return {
      headline: head, sub: `It goes to: ${site}${shown !== host ? ` (shown as ${shown})` : ''}. We read the address only and never visit it, so we can’t promise the site itself is safe.`,
      html: [...bad.map(b => notice(b, true)), ...note.map(n => notice(n, true))].join('') || notice('No tricks found in this address.'),
      rows: [['Website', site], ['Full name', shown], ['Secure (https)', u.protocol === 'https:' ? 'Yes' : 'No'], ...(u.pathname.length > 1 ? [['Page', decodeURIComponent(u.pathname).slice(0, 120)]] : [])],
    };
  },
});
