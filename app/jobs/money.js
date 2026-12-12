// Money, business, QR code and barcode tools.
// The exact parts run in the CleverLang core (cores/money.clvr → app/cores/money.mjs), with laws:
// QR encoding (Reed–Solomon over GF(256), BCH format bits), EAN/UPC check digits, Code 128,
// and money in whole pence/cents (half a penny rounds up).
import { register } from '../registry.js';
import { lazy, esm, script, pdfLib, pdfResult, canvas, toBlob, textBlob, url, decode, IMAGE_KINDS } from '../lib.js';

const api = () => lazy('core:money', () => import('../lib.js').then(l => l.core('money')));
const enc = s => new TextEncoder().encode(s);
const JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
const NOT_ADVICE = 'This is an estimate, not financial advice.';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ══ Money formatting ══
const CURRENCIES = [
  { value: 'GBP', label: '£ Pounds', sym: '£', major: ['pound', 'pounds'], minor: ['penny', 'pence'] },
  { value: 'USD', label: '$ Dollars', sym: '$', major: ['dollar', 'dollars'], minor: ['cent', 'cents'] },
  { value: 'EUR', label: '€ Euros', sym: '€', major: ['euro', 'euros'], minor: ['cent', 'cents'] },
  { value: 'INR', label: '₹ Rupees', sym: '₹', major: ['rupee', 'rupees'], minor: ['paisa', 'paise'] },
  { value: 'AUD', label: 'A$ Australian dollars', sym: 'A$', major: ['dollar', 'dollars'], minor: ['cent', 'cents'] },
  { value: 'CAD', label: 'C$ Canadian dollars', sym: 'C$', major: ['dollar', 'dollars'], minor: ['cent', 'cents'] },
];
const CUR = Object.fromEntries(CURRENCIES.map(c => [c.value, c]));
const LOCAL_CUR = (() => {
  const l = (typeof navigator !== 'undefined' && navigator.language) || 'en-GB';
  if (/-(IN)$/i.test(l)) return 'INR';
  if (/-(US)$/i.test(l)) return 'USD';
  if (/-(AU)$/i.test(l)) return 'AUD';
  if (/-(CA)$/i.test(l)) return 'CAD';
  if (/-(GB|UK|IE)$/i.test(l) || l === 'en') return /-IE$/i.test(l) ? 'EUR' : 'GBP';
  if (/^(de|fr|es|it|nl|pt|fi|el|sk|sl|et|lv|lt)\b/i.test(l)) return 'EUR';
  return 'GBP';
})();
const curOpt = { id: 'cur', label: 'Currency', type: 'select', default: LOCAL_CUR, choices: CURRENCIES.map(({ value, label }) => ({ value, label })) };
const sym = o => CUR[o.cur || LOCAL_CUR]?.sym || '£';
const groupLocale = cur => cur === 'INR' ? 'en-IN' : 'en-GB';
// Format a number of major units (float) or minor units (BigInt/int via fromMinor).
const fmt = (x, o, dp = 2) => {
  if (!Number.isFinite(x)) return '—';
  const s = Math.abs(x).toLocaleString(groupLocale(o.cur), { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${x < 0 ? '−' : ''}${sym(o)}${s}`;
};
const fmtMinor = (m, o) => fmt(Number(m) / 100, o);
const pctS = (x, dp = 2) => Number.isFinite(x) ? `${(+x.toFixed(dp)).toLocaleString('en-GB', { maximumFractionDigits: dp })}%` : '—';
const num = (x, dp = 2) => Number.isFinite(x) ? (+x.toFixed(dp)).toLocaleString('en-GB', { maximumFractionDigits: dp }) : '—';
const toMinor = x => Math.round(x * 100);
const need = (v, what) => { if (v == null || !Number.isFinite(v)) throw new Error(`Type ${what}.`); return v; };
const pos = (v, what) => { need(v, what); if (v < 0) throw new Error(`${what[0].toUpperCase()}${what.slice(1)} can’t be below zero.`); return v; };
const MAX_MINOR = 1e13; // £100 billion: well inside the core's 64-bit sums
const money = (v, what) => { pos(v, what); if (v * 100 > MAX_MINOR) throw new Error(`That amount is too big. Type ${what} under 100 billion.`); return v; };

// ══ Amount in words (cheques, invoices) ══
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under1000(n, and = true) {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? '-' + ONES[r % 10] : '');
  if (!h) return rest;
  return `${ONES[h]} hundred${r ? (and ? ' and ' : ' ') + rest : ''}`;
}
function intWords(n, indian = false) {
  if (n === 0) return 'zero';
  const parts = [];
  const scales = indian ? [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']] : [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  for (const [v, name] of scales) {
    if (n >= v) { const q = Math.floor(n / v); parts.push(`${q >= 1000 ? intWords(q, indian) : under1000(q)} ${name}`); n %= v; }
  }
  if (n) parts.push((parts.length && n < 100 ? 'and ' : '') + under1000(n));
  return parts.join(' ');
}
export function amountInWords(minor, cur = 'GBP') {
  const c = CUR[cur] || CUR.GBP, m = Math.round(Number(minor));
  const major = Math.floor(m / 100), mi = m % 100;
  let s = `${intWords(major, cur === 'INR')} ${major === 1 ? c.major[0] : c.major[1]}`;
  if (mi) s += ` and ${intWords(mi)} ${mi === 1 ? c.minor[0] : c.minor[1]}`;
  return s[0].toUpperCase() + s.slice(1);
}

// ══ Pictures: QR codes and barcodes as SVG, PNG and a page to print ══
function qrSvg(q, { dark = '#000', light = '#fff', quiet = 4 } = {}) {
  const sz = q[1], n = sz + quiet * 2;
  let d = '';
  for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) if (q[4 + y * sz + x]) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * 8}" height="${n * 8}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
async function svgToPng(svg, w, h) {
  const img = new Image();
  img.src = url(new Blob([svg], { type: 'image/svg+xml' }));
  await img.decode();
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(img.src);
  // Fast PNG: the money core writes grey PNG rows and the PNG chunks (with CRC-32s); CleverLang's zlib (clever-png) deflates.
  // The browser's own PNG encoder takes about a second for a picture this size; this takes a few ms.
  try {
    const px = new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
    let grey = true;
    for (let i = 0; i < px.length; i += 4) if (px[i] !== px[i + 1] || px[i] !== px[i + 2]) { grey = false; break; }
    if (grey) {
      const [a, { zlibSync }] = await Promise.all([api(), import('../lib.js').then(l => l.zipkit())]);
      const rows = a.pngGrayRows(px, c.width, c.height);
      if (rows.length) return new Blob([a.pngWrap(c.width, c.height, await zlibSync(rows, { level: 6 }))], { type: 'image/png' });
    }
  } catch { /* fall back to the browser's encoder */ }
  return toBlob(c, 'image/png');
}
// One small helper the result markup calls to print just the picture.
if (typeof window !== 'undefined') window.__chPrintCode = btn => {
  const svg = btn.closest('.result-html')?.querySelector('svg');
  if (!svg) return;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.append(f);
  const d = f.contentDocument;
  d.open(); d.write(`<!doctype html><title>Print</title><style>@page{margin:15mm}body{margin:0;display:grid;place-items:center;min-height:90vh}svg{width:${btn.dataset.w || '70mm'};height:auto}</style>${svg.outerHTML}`); d.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60_000); }, 200);
};
const printBtn = (w = '70mm') => `<div class="ui-row"><button type="button" class="btn btn--secondary press" data-w="${w}" onclick="window.__chPrintCode(this)">Print it</button></div>`;
const pictureBox = svg => svg.replace('<svg ', '<svg class="ui-pic" role="img" aria-label="The code" ');

const LEVELS = [
  { value: '1', label: 'Normal', help: 'Still reads with a little damage (level M)' },
  { value: '0', label: 'Smallest', help: 'Fewest squares, for a clean screen (level L)' },
  { value: '2', label: 'Sturdy', help: 'Good for printing on things that get worn (level Q)' },
  { value: '3', label: 'Strongest', help: 'Reads even when up to 30% is damaged or covered (level H)' },
];
const levelOpt = { id: 'level', label: 'How sturdy should it be?', type: 'select', default: '1', choices: LEVELS.map(({ value, label, help }) => ({ value, label: `${label}: ${help}` })) };
const LEVEL_NAME = ['L', 'M', 'Q', 'H'];

async function makeQr(text, level = 1, name = 'qr-code') {
  if (!text) throw new Error('Type something to put in the code.');
  const bytes = enc(text);
  const q = (await api()).qrEncode(bytes, level, 1, 8);
  if (!q.length) throw new Error(`That is too long for one QR code (${bytes.length.toLocaleString()} letters). Make it shorter, or choose “Smallest”.`);
  const svg = qrSvg(q);
  const n = q[1] + 8, scale = Math.max(8, Math.ceil(1000 / n));
  const png = await svgToPng(svg, n * scale, n * scale);
  return {
    q, svg,
    result: {
      html: `<div class="ui-stack ui-stack--center">${pictureBox(svg)}${printBtn('70mm')}</div>`,
      sub: `Version ${q[0]} · ${q[1]}×${q[1]} squares · level ${LEVEL_NAME[q[3]]}`,
      files: [{ blob: png, name: `${name}.png` }, { blob: new Blob([svg], { type: 'image/svg+xml' }), name: `${name}.svg` }],
      label: { save: 'Save the picture' },
    },
  };
}
const QR_VERIFIED = 'Proven: the error-correction maths (multiplication in GF(256), its log tables and inverses) and the format and version check bits are right for every possible value. Checked with a real QR reader.';

register({
  id: 'calc-qr', cat: 'calc', name: 'Make a QR code', help: 'For a link, a message or a phone number', draw: 't-qr', glyph: 'QR',
  words: 'qr code generator link url text barcode 2d', isNew: true,
  verified: QR_VERIFIED,
  input: { type: 'text', label: 'Type or paste a link or message', placeholder: 'https://example.com', file: false },
  options: [levelOpt], live: true,
  fits: items => items.length === 1 && items[0].pasted ? (/^\s*(https?:\/\/|www\.)\S+\s*$/i.test(items[0].text || '') ? 75 : (items[0].text || '').length < 500 ? 25 : 0) : 0,
  title: () => 'Make a QR code of this',
  async run({ text, options }) {
    const t = text.trim();
    if (!t) return { headline: 'Type a link or message above', sub: 'The QR code appears here as you type.' };
    const { result } = await makeQr(t, +options.level);
    return { headline: /^(https?:\/\/|www\.)/i.test(t) ? 'Point a phone camera at it to open the link' : 'Point a phone camera at it to read the message', ...result };
  },
});

const wifiEsc = s => String(s).replace(/([\\;,:"])/g, '\\$1');
register({
  id: 'calc-qr-wifi', cat: 'calc', name: 'Let guests join your Wi-Fi with a QR code', help: 'They point their camera at it. No typing passwords', glyph: 'WiFi', isNew: true,
  words: 'wifi qr code wireless network password guests join scan',
  about: 'Print it and put it on the fridge or by the door. Your password stays on this computer.',
  verified: QR_VERIFIED,
  input: { type: 'none' }, live: true,
  options: [
    { id: 'ssid', label: 'Wi-Fi name (network)', type: 'text', placeholder: 'e.g. SmithFamily', help: 'Exactly as it shows in the Wi-Fi list, capitals included' },
    { id: 'pass', label: 'Wi-Fi password', type: 'text', placeholder: 'On the sticker on your router' },
    { id: 'sec', label: 'Type of security', type: 'select', default: 'WPA', choices: [{ value: 'WPA', label: 'WPA or WPA2 or WPA3 (almost all home Wi-Fi)' }, { value: 'WEP', label: 'WEP (old routers)' }, { value: 'nopass', label: 'No password' }] },
    { id: 'hidden', label: 'My network is hidden', type: 'check' },
  ],
  async run({ options: o }) {
    if (!o.ssid) return { headline: 'Type your Wi-Fi name above', sub: 'The QR code appears here.' };
    if (o.sec !== 'nopass' && !o.pass) return { headline: 'Now type the Wi-Fi password', sub: 'Or choose “No password”.' };
    const s = `WIFI:T:${o.sec};S:${wifiEsc(o.ssid)};${o.sec !== 'nopass' ? `P:${wifiEsc(o.pass)};` : ''}${o.hidden ? 'H:true;' : ''};`;
    const { result } = await makeQr(s, 1, 'wifi-qr-code');
    return { headline: `Guests point their camera at this to join “${o.ssid}”`, ...result };
  },
});

const vEsc = s => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
register({
  id: 'calc-qr-contact', cat: 'calc', name: 'Share your contact details with a QR code', help: 'Someone scans it and your details go into their phone', glyph: 'vCrd',
  words: 'vcard qr code contact card business card phone number email',
  verified: QR_VERIFIED,
  input: { type: 'none' }, live: true,
  options: [
    { id: 'first', label: 'First name', type: 'text' },
    { id: 'last', label: 'Last name', type: 'text' },
    { id: 'phone', label: 'Phone number', type: 'text', placeholder: '+44 7700 900123' },
    { id: 'email', label: 'Email', type: 'text' },
    { id: 'org', label: 'Company (optional)', type: 'text' },
    { id: 'title', label: 'Job title (optional)', type: 'text' },
    { id: 'web', label: 'Website (optional)', type: 'text' },
    { id: 'addr', label: 'Address (optional)', type: 'textarea' },
  ],
  async run({ options: o }) {
    if (!o.first && !o.last && !o.org) return { headline: 'Type a name above', sub: 'The QR code appears here.' };
    const L = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(o.last)};${vEsc(o.first)};;;`, `FN:${vEsc([o.first, o.last].filter(Boolean).join(' ') || o.org)}`];
    if (o.org) L.push(`ORG:${vEsc(o.org)}`);
    if (o.title) L.push(`TITLE:${vEsc(o.title)}`);
    if (o.phone) L.push(`TEL;TYPE=CELL:${o.phone.replace(/[^\d+]/g, '')}`);
    if (o.email) L.push(`EMAIL:${vEsc(o.email.trim())}`);
    if (o.web) L.push(`URL:${vEsc(o.web.trim())}`);
    if (o.addr) L.push(`ADR;TYPE=HOME:;;${vEsc(o.addr.replace(/\s*\n\s*/g, ', '))};;;;`);
    L.push('END:VCARD');
    const card = L.join('\r\n');
    const { result } = await makeQr(card, 1, 'contact-qr-code');
    result.files.push({ blob: textBlob(card, 'text/vcard'), name: 'contact.vcf' });
    return { headline: 'Scan it to save the contact', ...result, label: { save: 'Save the picture and contact file' } };
  },
});

// ── Reading QR codes ──
async function readCodes(source, w, h) {
  // BarcodeDetector where the browser has it (reads barcodes too), else jsQR.
  if ('BarcodeDetector' in window) {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.length) {
        const found = (await new BarcodeDetector({ formats }).detect(source)).filter(f => f.rawValue);
        if (found.length) return found.map(f => ({ text: f.rawValue, format: f.format }));
      }
    } catch { /* fall back */ }
  }
  const jsQR = await script(JSQR, 'jsQR');
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
  return r?.data ? [{ text: r.data, format: 'qr_code' }] : [];
}
function describe(found) {
  const t = found.text, rows = [];
  let headline = 'We read the code';
  const wifi = t.match(/^WIFI:/i);
  if (wifi) {
    const get = k => (t.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`, 'i'))?.[1] || '').replace(/\\(.)/g, '$1');
    headline = 'It’s a Wi-Fi network';
    rows.push(['Network', get('S')], ['Password', get('P') || '(none)'], ['Security', get('T') || '—']);
  } else if (/^BEGIN:VCARD/i.test(t)) {
    headline = 'It’s a contact card';
    const get = k => (t.match(new RegExp(`^${k}[^:\\n]*:(.*)$`, 'im'))?.[1] || '').replace(/\\(.)/g, '$1').trim();
    for (const [k, l] of [['FN', 'Name'], ['TEL', 'Phone'], ['EMAIL', 'Email'], ['ORG', 'Company'], ['URL', 'Website']]) if (get(k)) rows.push([l, get(k)]);
  } else if (/^https?:\/\//i.test(t)) {
    headline = 'It’s a link';
    try { rows.push(['Website', new URL(t).hostname]); } catch {}
    rows.push(['Be careful', 'Only open links from people and places you trust']);
  } else if (/^(tel|mailto|smsto?):/i.test(t)) headline = 'It’s a phone number or email';
  if (found.format && found.format !== 'qr_code') rows.push(['Kind of code', found.format.replace(/_/g, ' ').toUpperCase()]);
  return { headline, value: t, rows, sub: 'Nothing was opened. Copy it if you want to use it.' };
}
register({
  id: 'calc-qr-scan', cat: 'calc', name: 'Read a QR code from a photo', help: 'See what a QR code says before you open it', glyph: 'SCAN',
  words: 'qr code scanner reader decode photo picture barcode scan read',
  about: 'On a phone, “Choose a photo” lets you take one with the camera.',
  input: { type: 'files', kinds: ['image'], noun: 'photo of a QR code', accept: 'image/*', label: 'Choose a photo' },
  fits: items => items.length === 1 && IMAGE_KINDS.has(items[0].kind) ? 30 : 0,
  title: () => 'Read a QR code in this picture',
  async run({ items, progress }) {
    progress(0.2, 'Looking for a code…');
    const bmp = await decode(items[0]);
    // try the picture as it is, then smaller (helps with big phone photos)
    for (const edge of [0, 1600, 800]) {
      const k = edge ? Math.min(1, edge / Math.max(bmp.width, bmp.height)) : 1;
      if (edge && k === 1) continue;
      const found = await readCodes(bmp, Math.round(bmp.width * k), Math.round(bmp.height * k));
      if (found.length) return describe(found[0]);
    }
    throw new Error('We couldn’t find a QR code in this picture. Take the photo closer, straight on and in good light, then try again.');
  },
});

register({
  id: 'calc-qr-camera', cat: 'calc', name: 'Scan a QR code with your camera', help: 'Hold the code up to the camera', glyph: 'CAM',
  words: 'qr code scanner camera webcam read scan barcode',
  about: 'Your camera picture stays on this computer.',
  input: { type: 'none' }, action: 'Turn on the camera', showOptions: true,
  options: [{ id: 'facing', label: 'Which camera?', type: 'choice', default: 'environment', choices: [{ value: 'environment', label: 'Back camera', help: 'On a phone or tablet' }, { value: 'user', label: 'Front camera', help: 'On a laptop, or a selfie camera' }] }],
  async run({ options }) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use the camera. Use “Read a QR code from a photo” instead.');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: options.facing } }); }
    catch { throw new Error('We couldn’t turn on the camera. Allow the camera when your browser asks, or use “Read a QR code from a photo”.'); }
    const box = document.createElement('dialog');
    box.setAttribute('aria-label', 'Camera');
    box.innerHTML = '<div class="ui-stack ui-stack--center"><video class="ui-media" playsinline muted></video><p class="ui-big">Hold the QR code inside the picture</p><button type="button" class="btn btn--secondary btn--lg">Stop</button></div>';
    document.body.append(box);
    box.showModal();
    box.addEventListener('cancel', e => { e.preventDefault(); box.querySelector('button').click(); });
    const video = box.querySelector('video');
    video.srcObject = stream;
    const stop = () => { stream.getTracks().forEach(t => t.stop()); box.remove(); };
    try {
      await video.play();
      return await new Promise((ok, no) => {
        let live = true;
        box.querySelector('button').onclick = () => { live = false; no(new Error('You stopped the camera. Choose “Turn on the camera” to try again.')); };
        const tick = async () => {
          if (!live) return;
          try {
            const w = video.videoWidth, h = video.videoHeight;
            if (w && h) { const f = await readCodes(video, w, h); if (f.length) { live = false; return ok(describe(f[0])); } }
          } catch (e) { live = false; return no(e); }
          setTimeout(tick, 250);
        };
        tick();
      });
    } finally { stop(); }
  },
});

// ── Barcodes ──
function barsSvg(modules, { height = 60, quiet = 10, text = '', digits = null } = {}) {
  // modules: array of 0/1, or widths runs; drawn 1 unit per module
  const W = modules.length + quiet * 2, H = height + (text || digits ? 14 : 0) + 4;
  let d = '', x = 0;
  while (x < modules.length) {
    if (modules[x]) { let w = 1; while (modules[x + w]) w++; d += `M${x + quiet} 2h${w}v${digits ? height + (digits.guards?.has(x) ? 6 : 0) : height}h-${w}z`; x += w; } else x++;
  }
  let label = '';
  if (digits) label = digits.parts.map(([s, cx, anchor]) => `<text x="${cx}" y="${height + 14}" font-family="Helvetica,Arial,sans-serif" font-size="11" text-anchor="${anchor}">${esc(s)}</text>`).join('');
  else if (text) label = `<text x="${W / 2}" y="${height + 15}" font-family="Helvetica,Arial,sans-serif" font-size="11" text-anchor="middle">${esc(text)}</text>`;
  const k = 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * k}" height="${H * k}"><rect width="${W}" height="${H}" fill="#fff"/><path d="${d}" fill="#000" shape-rendering="crispEdges"/>${label}</svg>`;
}
async function barcodeResult(svg, name, sub) {
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/), W = +m[1], H = +m[2], k = 8;
  const png = await svgToPng(svg, W * k, H * k);
  return { html: `<div class="ui-stack ui-stack--center">${pictureBox(svg)}${printBtn('60mm')}</div>`, sub, files: [{ blob: png, name: `${name}.png` }, { blob: new Blob([svg], { type: 'image/svg+xml' }), name: `${name}.svg` }], label: { save: 'Save the barcode' } };
}
const EAN_VERIFIED = 'Proven: the check digit is always right, so shop scanners accept it, and any single wrong digit is always caught.';

register({
  id: 'calc-barcode', cat: 'calc', name: 'Make a barcode', help: 'For labels, stock and parcels (Code 128)', glyph: '|||',
  words: 'barcode generator code 128 code128 label stock sku',
  verified: 'Proven: every bar pattern is exactly 11 units wide. Tested: the check symbol is the one a scanner works out.',
  input: { type: 'text', label: 'Type what the barcode should say', placeholder: 'ABC-12345', file: false }, live: true,
  async run({ text }) {
    const t = text.trim();
    if (!t) return { headline: 'Type some letters or numbers above', sub: 'The barcode appears here.' };
    if (/[^\x20-\x7e]/.test(t)) throw new Error('A barcode can only hold plain English letters, numbers and simple symbols. Take out accents, emoji and £ signs.');
    if (t.length > 80) throw new Error('That is too long for one barcode. Keep it under 80 letters.');
    const w = (await api()).code128Widths(enc(t));
    const mods = [];
    w.forEach((n, i) => { for (let k = 0; k < n; k++) mods.push(i % 2 === 0 ? 1 : 0); });
    return { headline: 'Your barcode', ...(await barcodeResult(barsSvg(mods, { text: t }), 'barcode', `Code 128 · ${t.length} characters`)) };
  },
});

async function eanDigits(raw, len) {
  const d = String(raw || '').replace(/[\s-]/g, '');
  if (!d) return null;
  if (/\D/.test(d)) throw new Error('Type numbers only.');
  const full = len === 12 ? '0' + d : d; // UPC-A is EAN-13 with a leading 0
  const body = full.slice(0, 12);
  if (body.length < 12) throw new Error(`Type ${len - 1} digits (we work out the last one) or all ${len}.`);
  if (full.length > 13) throw new Error(`That is too many digits. A ${len === 12 ? 'UPC' : 'EAN'} has ${len}.`);
  const check = Number((await api()).eanCheckDigit(enc(body)));
  if (full.length === 13 && +full[12] !== check) throw new Error(`The last digit should be ${check}, not ${full[12]}. Check the number for a typing mistake.`);
  return { code: body + check, check, given: full.length === 13 };
}
function eanParts(code, upc) {
  const q = 10, guards = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  if (upc) {
    // UPC-A: first and last digit outside, and the first and last digit's bars are tall
    for (let i = 3; i < 10; i++) guards.add(i);
    for (let i = 85; i < 92; i++) guards.add(i);
    const u = code.slice(1);
    return { guards, parts: [[u[0], q - 2, 'end'], [u.slice(1, 6), q + 3 + 7 + 17.5, 'middle'], [u.slice(6, 11), q + 50 + 17.5, 'middle'], [u[11], q + 95 + 2, 'start']] };
  }
  return { guards, parts: [[code[0], q - 2, 'end'], [code.slice(1, 7), q + 3 + 21, 'middle'], [code.slice(7), q + 50 + 21, 'middle']] };
}
for (const [id, len, name, words, ph] of [
  ['calc-ean13', 13, 'Make a shop barcode (EAN-13)', 'ean13 ean-13 barcode generator retail product gtin check digit', '400638133393'],
  ['calc-upca', 12, 'Make a US shop barcode (UPC-A)', 'upc upc-a barcode generator retail product gtin check digit', '03600029145'],
]) register({
  id, cat: 'calc', name, help: `Type ${len - 1} digits and we add the check digit`, glyph: len === 13 ? 'EAN' : 'UPC', words, verified: EAN_VERIFIED,
  input: { type: 'none' }, live: true,
  options: [{ id: 'digits', label: `The ${len - 1} or ${len} digits of the product number`, type: 'text', placeholder: ph }],
  async run({ options }) {
    const e = await eanDigits(options.digits, len);
    if (!e) return { headline: `Type the ${len - 1} digits above`, sub: 'The barcode appears here.' };
    const mods = [...(await api()).ean13Modules(enc(e.code))];
    const shown = len === 12 ? e.code.slice(1) : e.code;
    const svg = barsSvg(mods, { height: 60, digits: eanParts(e.code, len === 12) });
    return {
      headline: e.given ? 'The check digit is right' : `The check digit is ${e.check}`, value: shown,
      ...(await barcodeResult(svg, `${len === 12 ? 'upc' : 'ean'}-${shown}`, `${len === 12 ? 'UPC-A' : 'EAN-13'} · real product numbers come from GS1`)),
    };
  },
});

// ══ Calculators ══
// def: { id, name, help, glyph, words, options, run(o) → result }. All live, all instant.
const calc = d => register({ cat: 'calc', input: { type: 'none' }, live: true, ...d });
const n = (id, label, def, extra = {}) => ({ id, label, type: 'number', default: def, ...extra });

// Monthly payment for a loan (annual rate %, months)
const payment = (P, annualPct, months) => {
  const r = annualPct / 1200;
  return r === 0 ? P / months : P * r / (1 - Math.pow(1 + r, -months));
};
async function schedule(principalMinor, annualPct, months) {
  const rate = Math.round(annualPct / 12 / 100 * 1e9);
  const pay = Math.round(payment(principalMinor, annualPct, months));
  const raw = (await api()).amortize(BigInt(principalMinor), BigInt(rate), BigInt(pay), months);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), rows = [];
  for (let i = 0; i < raw.length / 32; i++) rows.push([0, 8, 16, 24].map(o => Number(dv.getBigUint64(i * 32 + o, true))));
  return { pay, rows };
}
function yearTable(rows, o) {
  const out = [];
  for (let y = 0; y * 12 < rows.length; y++) {
    const part = rows.slice(y * 12, y * 12 + 12);
    const sum = k => part.reduce((s, r) => s + r[k], 0);
    out.push([`Year ${y + 1}`, fmtMinor(sum(2), o), fmtMinor(sum(0), o), fmtMinor(sum(1), o), fmtMinor(part.at(-1)[3], o)]);
  }
  return { head: ['Year', 'You pay', 'Interest', 'Off the loan', 'Still owed'], rows: out };
}
const scheduleCsv = rows => textBlob('Month,Payment,Interest,Off the loan,Still owed\n' + rows.map((r, i) => [i + 1, ...[r[2], r[0], r[1], r[3]].map(v => (v / 100).toFixed(2))].join(',')).join('\n'), 'text/csv');
const AMORT_VERIFIED = 'Tested: the parts of each payment that go off the loan add up exactly to the loan, to the penny. Half a penny rounds up.';

calc({
  id: 'calc-loan', name: 'Work out loan repayments', help: 'Monthly payment and total interest (EMI)', glyph: 'EMI',
  words: 'loan emi calculator monthly repayment personal loan car loan interest equated monthly instalment', verified: AMORT_VERIFIED,
  options: [n('amount', 'How much you borrow', 10000), n('rate', 'Interest rate a year', 7.5, { unit: '%' }), n('years', 'Over how many years', 5), curOpt],
  async run({ options: o }) {
    const P = money(o.amount, 'how much you borrow'), rate = pos(o.rate, 'the interest rate'), yrs = pos(o.years, 'the number of years');
    const months = Math.round(yrs * 12);
    if (!months || months > 600) throw new Error('Type a number of years from 1 month up to 50 years.');
    if (!P) return { headline: 'Type how much you borrow' };
    const { pay, rows } = await schedule(toMinor(P), rate, months);
    const interest = rows.reduce((s, r) => s + r[0], 0);
    return {
      headline: `${fmtMinor(pay, o)} a month`, sub: NOT_ADVICE, value: fmtMinor(pay, o), // views.js: big answer, one bar, working, Print
      view: { type: 'number', unit: 'a month', bars: [{ label: 'You borrow', n: P, text: fmt(P, o) }, { label: 'Interest', n: Number(interest) / 100, text: fmtMinor(interest, o) }] },
      rows: [['Number of payments', `${rows.length}`], ['Total you pay back', fmtMinor(toMinor(P) + interest, o)], ['Total interest', fmtMinor(interest, o)], ['Last payment', fmtMinor(rows.at(-1)[2], o)]],
      table: yearTable(rows, o), files: [{ blob: scheduleCsv(rows), name: 'loan-repayments.csv' }], label: { save: 'Save every month as a spreadsheet' },
    };
  },
});

calc({
  id: 'calc-mortgage', name: 'Work out mortgage payments', help: 'Monthly payment, total interest and what you owe each year', glyph: 'HOME',
  words: 'mortgage calculator home loan monthly payment amortization amortisation schedule repayment house', verified: AMORT_VERIFIED,
  options: [n('price', 'Price of the home', 300000), n('deposit', 'Deposit you put down', 30000), n('rate', 'Interest rate a year', 4.5, { unit: '%' }), n('years', 'Over how many years', 25), curOpt],
  async run({ options: o }) {
    const price = money(o.price, 'the price'), dep = money(o.deposit ?? 0, 'the deposit'), rate = pos(o.rate, 'the interest rate'), yrs = pos(o.years, 'the number of years');
    const P = price - dep;
    if (P <= 0) throw new Error('The deposit covers the whole price, so there is nothing to borrow.');
    const months = Math.round(yrs * 12);
    if (!months || months > 600) throw new Error('Type a number of years from 1 to 50.');
    const { pay, rows } = await schedule(toMinor(P), rate, months);
    const interest = rows.reduce((s, r) => s + r[0], 0);
    return {
      headline: `${fmtMinor(pay, o)} a month`, sub: NOT_ADVICE, value: fmtMinor(pay, o), // views.js: big answer, one bar, working, Print
      view: { type: 'number', unit: 'a month', bars: [{ label: 'You borrow', n: P, text: fmt(P, o) }, { label: 'Interest', n: Number(interest) / 100, text: fmtMinor(interest, o) }] },
      rows: [['You borrow', fmt(P, o)], ['Loan to value', pctS(P / price * 100, 1)], ['Total interest', fmtMinor(interest, o)], ['Total you pay back', fmtMinor(toMinor(P) + interest, o)]],
      table: yearTable(rows, o), files: [{ blob: scheduleCsv(rows), name: 'mortgage-schedule.csv' }], label: { save: 'Save every month as a spreadsheet' },
    };
  },
});

// ── The calculators below run on the money core (cores/money.clvr, blocks money-exact and money-growth) ──
// JS only reads the boxes, turns them into whole units for the core, and formats what comes back:
//   amounts → whole pence/cents, rates → millionths, years → thousandths, hours/days/weeks → hundredths.
// The core answers in whole pence/cents and hundredths of a percent, rounded once, halves away from zero.
const NONE = -(2n ** 63n);
const toC = x => BigInt(Math.round(x * 100));          // money → whole minor units
const toPpm = pct => BigInt(Math.round(pct * 1e4));    // percent → millionths
const toMilli = x => BigInt(Math.round(x * 1000));     // years, quantities → thousandths
const toHund = x => BigInt(Math.round(x * 100));       // hours, days, weeks → hundredths
const words64 = b => { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: b.length / 8 }, (_, i) => { const v = dv.getBigInt64(i * 8, true); return v === NONE ? null : Number(v); }); };
const one64 = v => (v === NONE ? null : Number(v));
const TOO_BIG = 'Those numbers are too big to work out. Try smaller ones.';
async function M(fn, ...args) {
  const a = await api();
  // Numbers past 64 bits would wrap on the way into the core: stop them here.
  if (args.some(x => typeof x === 'bigint' && (x >= 2n ** 63n || x < -(2n ** 63n)))) throw new Error(TOO_BIG);
  let r;
  try { r = a[fn](...args); } catch (e) { if (e?.name === 'CleverTrap' || e instanceof RangeError) throw new Error(TOO_BIG); throw e; }
  return r instanceof Uint8Array ? words64(r) : one64(r);
}
const fmtC = (c, o, dp = 2) => c == null ? '—' : fmt(c / 100, o, dp);
const pctBp = (bp, dp = 2) => bp == null ? '—' : pctS(bp / 100, dp);
const months12 = (yrs, max = 1200) => { const m = Math.round(yrs * 12); if (m > max) throw new Error('Type 100 years or fewer.'); return m; };
const MONEY_VERIFIED = 'Worked out in whole pence or cents, with one rule: half a penny rounds up. Checked on thousands of random examples.';

calc({
  id: 'calc-simple-interest', name: 'Work out simple interest', help: 'Interest on the starting amount only', glyph: 'SI',
  words: 'simple interest calculator principal rate time',
  verified: 'Worked out to the penny, rounded once. Checked on thousands of random examples: the interest is the amount × the rate × the time to within half a penny, and more money, a higher rate or a longer time never gives less interest.',
  options: [n('amount', 'Starting amount', 1000), n('rate', 'Interest rate a year', 5, { unit: '%' }), n('years', 'For how many years', 3), curOpt],
  async run({ options: o }) {
    const P = money(o.amount, 'the amount'), r = pos(o.rate, 'the rate'), t = pos(o.years, 'the years');
    const [I, end, yearly] = await M('calcSimpleInterest', toC(P), toPpm(r), toMilli(t));
    return { headline: `${fmtC(I, o)} interest`, rows: [['Amount at the end', fmtC(end, o)], ['Interest each year', fmtC(yearly, o)]], sub: NOT_ADVICE };
  },
});

calc({
  id: 'calc-compound-interest', name: 'Work out compound interest', help: 'How savings grow when interest earns interest', glyph: 'CI',
  words: 'compound interest calculator savings growth monthly deposit apy',
  verified: 'Checked on thousands of random examples: it never gives less than simple interest, more money, rate or time never gives less, and each year’s row adds up exactly: what you put in plus interest is the total.',
  options: [n('amount', 'Starting amount', 1000), n('add', 'Added each month', 100), n('rate', 'Interest rate a year', 5, { unit: '%' }), n('years', 'For how many years', 10),
    { id: 'often', label: 'Interest added', type: 'select', default: '12', choices: [{ value: '1', label: 'Once a year' }, { value: '4', label: 'Every 3 months' }, { value: '12', label: 'Every month' }, { value: '365', label: 'Every day' }] }, curOpt],
  async run({ options: o }) {
    const P = money(o.amount ?? 0, 'the amount'), add = money(o.add ?? 0, 'the monthly amount'), r = pos(o.rate, 'the rate'), yrs = pos(o.years, 'the years');
    if (yrs > 100) throw new Error('Type 100 years or fewer.');
    const [bal, put, interest, aer, ...rest] = await M('calcCompound', toC(P), toC(add), toPpm(r), +o.often || 12, months12(yrs));
    const tbl = [];
    for (let i = 0; i < rest.length; i += 3) tbl.push([`Year ${i / 3 + 1}`, fmtC(rest[i], o), fmtC(rest[i + 1], o), fmtC(rest[i + 2], o)]);
    return { headline: fmtC(bal, o), sub: `after ${num(yrs)} years. ${NOT_ADVICE}`, rows: [['You put in', fmtC(put, o)], ['Interest earned', fmtC(interest, o)], ['Yearly rate with compounding (AER)', pctBp(aer)]], table: { head: ['Year', 'Put in', 'Interest', 'Total'], rows: tbl } };
  },
});

calc({
  id: 'calc-savings-goal', name: 'How much to save each month', help: 'To reach a savings goal by a date', glyph: 'GOAL',
  words: 'savings goal calculator monthly saving target plan',
  verified: 'Checked on thousands of random examples: saving this much each month always reaches your goal, and a penny less a month would not.',
  options: [n('goal', 'Your goal', 10000), n('have', 'Already saved', 0), n('years', 'In how many years', 3), n('rate', 'Interest rate a year', 3, { unit: '%' }), curOpt],
  async run({ options: o }) {
    const G = money(o.goal, 'your goal'), H = money(o.have ?? 0, 'what you have'), yrs = pos(o.years, 'the years'), r = pos(o.rate ?? 0, 'the rate');
    const m = months12(yrs);
    if (!m) throw new Error('Type at least one month.');
    const [per, put, helps] = await M('calcSavingsGoal', toC(G), toC(H), toPpm(r), m);
    return { headline: per ? `${fmtC(per, o)} a month` : 'You’ll get there already', sub: `for ${m} months. ${NOT_ADVICE}`, rows: [['You put in', fmtC(put, o)], ['Interest helps with', fmtC(helps, o)]] };
  },
});

calc({
  id: 'calc-sip', name: 'Work out what a monthly investment grows to', help: 'Systematic investment plan (SIP)', glyph: 'SIP',
  words: 'sip calculator systematic investment plan mutual fund monthly investment returns',
  verified: 'Checked on thousands of random examples: it is never less than what you pay in, exactly that at 0%, and a higher return never gives less.',
  options: [n('monthly', 'Invested each month', 5000), n('rate', 'Expected return a year', 12, { unit: '%' }), n('years', 'For how many years', 10), { ...curOpt, default: LOCAL_CUR === 'GBP' ? 'INR' : LOCAL_CUR }],
  async run({ options: o }) {
    const P = money(o.monthly, 'the monthly amount'), r = pos(o.rate, 'the return'), m = months12(pos(o.years, 'the years'));
    const [fv, put, gain] = await M('calcSip', toC(P), toPpm(r), m);
    return { headline: fmtC(fv, o, 0), sub: `after ${m} months. Returns are not guaranteed. ${NOT_ADVICE}`, rows: [['You invest', fmtC(put, o, 0)], ['Estimated gain', fmtC(gain, o, 0)]] };
  },
});

calc({
  id: 'calc-cagr', name: 'Work out yearly growth rate', help: 'Compound annual growth rate (CAGR)', glyph: 'CAGR',
  words: 'cagr calculator compound annual growth rate investment return',
  verified: 'Checked on thousands of random examples: growing at a rate for some years, then working out the rate from the start and end values, gives the same rate back to within 0.01%.',
  options: [n('start', 'Value at the start', 1000), n('end', 'Value at the end', 2000), n('years', 'Years between', 5)],
  async run({ options: o }) {
    const s = need(o.start, 'the start value'), e = need(o.end, 'the end value'), y = need(o.years, 'the years');
    if (s <= 0 || e < 0 || y <= 0) throw new Error('Type a start value above zero, an end value and years above zero.');
    if (s * 100 > 1e17 || e * 100 > 1e17) throw new Error(TOO_BIG);
    const c = await M('calcGrowthBp', toC(s), toC(e), toMilli(y));
    const [, total] = await M('calcRoi', toC(s), toC(e), 0n);
    return { headline: `${pctBp(c)} a year`, rows: [['Total change', pctBp(total)]] };
  },
});

calc({
  id: 'calc-inflation', name: 'Work out what money was worth', help: 'What £100 then is worth now, at an inflation rate you choose', glyph: '£→£',
  words: 'inflation calculator value of money then now purchasing power cpi',
  about: 'Type the average yearly inflation for the years you care about (for example from your national statistics office). We don’t guess it for you.',
  verified: 'Checked on thousands of random examples: taking an amount forward and back again gives exactly the amount you started with, and 0% changes nothing.',
  options: [n('amount', 'Amount', 100), n('from', 'In the year', 1990), n('to', 'Worth in the year', new Date().getFullYear()), n('rate', 'Average inflation a year', 3, { unit: '%' }), curOpt],
  async run({ options: o }) {
    const A = money(o.amount, 'the amount'), f = need(o.from, 'the first year'), t = need(o.to, 'the second year'), r = need(o.rate, 'the inflation rate');
    if (r <= -100) throw new Error('Type an inflation rate above −100%.');
    const [now, then, change] = await M('calcInflation', toC(A), toPpm(r), toMilli(t - f));
    if (now == null || then == null) throw new Error(TOO_BIG);
    return { headline: fmtC(now, o), sub: `${fmt(A, o)} in ${f} buys about the same as ${fmtC(now, o)} in ${t}, at ${pctS(r)} a year.`, rows: [['Prices change by', change == null ? '—' : pctS(change / 10, 1)], [`${fmt(A, o)} in ${t} was like`, `${fmtC(then, o)} in ${f}`]] };
  },
});

calc({
  id: 'calc-rule-72', name: 'How long until money doubles', help: 'The rule of 72', glyph: '×2',
  words: 'rule of 72 doubling time investment interest',
  verified: 'Checked on thousands of random examples: growing for the exact time shown doubles the money (to within the tenth of a year it is rounded to), and a higher rate never takes longer.',
  options: [n('rate', 'Growth or interest a year', 6, { unit: '%' })],
  async run({ options: o }) {
    const r = need(o.rate, 'the rate');
    if (r <= 0) throw new Error('Type a rate above zero.');
    const [r72, exact, r114] = await M('calcDoubling', toPpm(r));
    const yrs = t => t == null ? '—' : num(t / 10, 1);
    return { headline: `About ${yrs(r72)} years`, rows: [['Exact answer', `${yrs(exact)} years`], ['To triple (rule of 114)', `${yrs(r114)} years`]] };
  },
});

calc({
  id: 'calc-sale-discount', name: 'Work out a sale price', help: 'Price after a discount, and how much you save', glyph: '−%',
  words: 'discount calculator percent off sale price savings',
  verified: 'Proven for every price up to £100 billion: two discounts give exactly the same price in either order, and 100% off is always free. Checked on thousands of random examples: the sale price is never below zero or above the price, and a bigger discount never costs more.',
  options: [n('price', 'Price', 80), n('off', 'Discount', 25, { unit: '%' }), n('extra', 'Extra discount on top (optional)', 0, { unit: '%' }), curOpt],
  async run({ options: o }) {
    const p = money(o.price, 'the price'), d = pos(o.off ?? 0, 'the discount'), x = pos(o.extra ?? 0, 'the extra discount');
    if (d > 100 || x > 100) throw new Error('A discount can’t be more than 100%.');
    const [after, save, total] = await M('calcSale', toC(p), toPpm(d), toPpm(x));
    return { headline: fmtC(after, o), rows: [['You save', fmtC(save, o)], ['Total discount', pctBp(total)]] };
  },
});

calc({
  id: 'calc-vat', name: 'Add or take off VAT or GST', help: 'Works out the tax both ways', glyph: 'VAT',
  words: 'vat gst sales tax calculator add remove inclusive exclusive net gross',
  verified: 'Tested: adding tax and then taking it off gives back the amount you started with, to within 1p. Totals are exact to the penny.',
  options: [n('amount', 'Amount', 100), n('rate', 'Tax rate', LOCAL_CUR === 'INR' ? 18 : 20, { unit: '%' }),
    { id: 'way', label: 'The amount is', type: 'choice', default: 'add', choices: [{ value: 'add', label: 'Before tax', help: 'Add the tax' }, { value: 'remove', label: 'With tax already in', help: 'Take the tax off' }] }, curOpt],
  async run({ options: o }) {
    const a = toMinor(money(o.amount, 'the amount')), r = pos(o.rate, 'the tax rate');
    if (r > 100) throw new Error('Type a tax rate of 100% or less.');
    const bp = Math.round(r * 100), A = await api();
    const [net, gross] = o.way === 'remove' ? [Number(A.vatRemove(BigInt(a), bp)), a] : [a, Number(A.vatAdd(BigInt(a), bp))];
    return { headline: o.way === 'remove' ? `${fmtMinor(net, o)} before tax` : `${fmtMinor(gross, o)} with tax`, value: fmtMinor(o.way === 'remove' ? net : gross, o), view: { type: 'number', unit: o.way === 'remove' ? 'before tax' : 'with tax' }, rows: [['Before tax', fmtMinor(net, o)], [`Tax at ${pctS(r)}`, fmtMinor(gross - net, o)], ['With tax', fmtMinor(gross, o)]] };
  },
});

calc({
  id: 'calc-profit-margin', name: 'Work out profit margin', help: 'From what it costs you and what you sell it for', glyph: 'GM%',
  words: 'profit margin calculator gross margin cost price selling price markup',
  verified: 'Checked on thousands of random examples: the margin and the markup agree with each other to within 0.02%, and a loss never shows as a profit.',
  options: [n('cost', 'It costs you', 60), n('price', 'You sell it for', 100), curOpt],
  async run({ options: o }) {
    const c = money(o.cost, 'the cost'), p = money(o.price, 'the price');
    if (!toC(p)) throw new Error('Type a selling price above zero.');
    const [profit, margin, markup] = await M('calcMargin', toC(c), toC(p));
    return { headline: `${pctBp(margin)} margin`, rows: [['Profit each', fmtC(profit, o)], ['Markup on cost', pctBp(markup)]] };
  },
});

calc({
  id: 'calc-markup', name: 'Work out a price from a markup', help: 'Add a markup to what it costs you', glyph: '+%',
  words: 'markup calculator cost plus pricing selling price margin',
  verified: 'Checked on thousands of random examples: the markup worked back from the price shown is the markup you typed, to within 0.01%.',
  options: [n('cost', 'It costs you', 60), n('markup', 'Markup', 50, { unit: '%' }), curOpt],
  async run({ options: o }) {
    const c = money(o.cost, 'the cost'), m = pos(o.markup, 'the markup');
    const [p, profit, margin] = await M('calcMarkup', toC(c), toPpm(m));
    return { headline: `Sell for ${fmtC(p, o)}`, rows: [['Profit each', fmtC(profit, o)], ['Profit margin', pctBp(margin)]] };
  },
});

calc({
  id: 'calc-break-even', name: 'Work out your break-even point', help: 'How many you must sell to cover your costs', glyph: 'B/E',
  words: 'break even calculator fixed costs variable costs units contribution margin',
  verified: 'Checked on thousands of random examples: selling this many always covers your fixed costs, and one fewer never does.',
  options: [n('fixed', 'Fixed costs (rent, wages…)', 5000), n('price', 'Price of one', 25), n('var', 'Cost to make one', 10), curOpt],
  async run({ options: o }) {
    const F = money(o.fixed, 'the fixed costs'), p = money(o.price, 'the price'), v = money(o.var ?? 0, 'the cost of one');
    if (toC(p) <= toC(v)) throw new Error('The price must be more than it costs to make one, or you never break even.');
    const [u, sales, each] = await M('calcBreakEven', toC(F), toC(p), toC(v));
    return { headline: `${u.toLocaleString()} sold`, rows: [['Sales at break-even', fmtC(sales, o)], ['Each sale covers', fmtC(each, o)]] };
  },
});

calc({
  id: 'calc-roi', name: 'Work out return on investment', help: 'How much you made back, as a percentage (ROI)', glyph: 'ROI',
  words: 'roi calculator return on investment gain profit percentage annualised',
  verified: MONEY_VERIFIED,
  options: [n('cost', 'You put in', 1000), n('back', 'You got back', 1300), n('years', 'Over how many years (optional)', null), curOpt],
  async run({ options: o }) {
    const c = money(o.cost, 'what you put in'), b = money(o.back, 'what you got back');
    if (!toC(c)) throw new Error('Type what you put in, above zero.');
    const [gain, roi, yearly] = await M('calcRoi', toC(c), toC(b), o.years > 0 ? toMilli(o.years) : 0n);
    const rows = [['Gain', fmtC(gain, o)]];
    if (o.years > 0) rows.push(['Each year (annualised)', pctBp(yearly)]);
    return { headline: `${pctBp(roi)} return`, rows, sub: NOT_ADVICE };
  },
});

// Two-number ratios. The core works out a ÷ b × scale, rounded once; laws check it against its inverse.
const RATIO_VERIFIED = 'Checked on thousands of random examples: the answer, worked back the other way, gives your numbers again to within rounding.';
const ratio = (id, name, help, glyph, words, [a, al, ad], [b, bl, bd], f) => calc({ id, name, help, glyph, words, verified: RATIO_VERIFIED, options: [n(a, al, ad), n(b, bl, bd), ...(f.cur ? [curOpt] : [])], run: ({ options: o }) => f(pos(o[a], al.toLowerCase()), pos(o[b], bl.toLowerCase()), o) });
const tooBig = (...xs) => { if (xs.some(x => x * 1000 > 1e16)) throw new Error(TOO_BIG); };
ratio('calc-roas', 'Work out return on ad spend', 'Sales for every pound spent on ads (ROAS)', 'ROAS', 'roas calculator return on ad spend advertising marketing',
  ['spend', 'Spent on ads', 500], ['revenue', 'Sales from the ads', 2000], Object.assign(async (s, r, o) => {
    if (!toC(s)) throw new Error('Type what you spent, above zero.');
    tooBig(s, r);
    const x = await M('calcRatio', toC(r), toC(s), 100n); // hundredths of the ratio = percent = pence per pound
    return { headline: `${x == null ? '—' : num(x / 100)}× return`, rows: [['As a percentage', x == null ? '—' : pctS(x, 0)], [`Each ${sym(o)}1 spent brought`, fmtC(x, o)]] };
  }, { cur: true }));
const rateOf = async (seen, did) => {
  tooBig(seen, did);
  const [bp, every] = [await M('calcRatio', toMilli(did), toMilli(seen), 10000n), await M('calcRatio', toMilli(seen), toMilli(did), 10n)];
  return { pct: pctBp(bp), every: every == null ? '—' : num(every / 10, 1) };
};
ratio('calc-conversion-rate', 'Work out conversion rate', 'How many visitors bought or signed up', 'CVR', 'conversion rate calculator visitors sales signups ecommerce',
  ['visitors', 'Visitors', 2000], ['conv', 'Bought or signed up', 50], async (v, c) => {
    if (!toMilli(v)) throw new Error('Type the number of visitors, above zero.');
    const r = await rateOf(v, c);
    return { headline: r.pct, rows: [['1 in every', `${r.every} visitors`]] };
  });
ratio('calc-ctr', 'Work out click-through rate', 'How many people who saw it clicked (CTR)', 'CTR', 'ctr calculator click through rate impressions clicks ads email',
  ['views', 'Times it was seen', 10000], ['clicks', 'Clicks', 250], async (v, c) => {
    if (!toMilli(v)) throw new Error('Type how many times it was seen, above zero.');
    const r = await rateOf(v, c);
    return { headline: r.pct, rows: [['1 click every', `${r.every} views`]] };
  });
ratio('calc-cpm', 'Work out cost per thousand views', 'What 1,000 ad views cost (CPM)', 'CPM', 'cpm calculator cost per mille thousand impressions advertising',
  ['cost', 'Ad cost', 300], ['views', 'Times it was seen', 50000], Object.assign(async (c, v, o) => {
    if (!toMilli(v)) throw new Error('Type how many times it was seen, above zero.');
    tooBig(c, v);
    const cpm = await M('calcRatio', toC(c), toMilli(v), 1000000n);   // pence per 1,000 views
    const each = await M('calcRatio', toC(c), toMilli(v), 100000n);   // hundredths of a penny per view
    return { headline: `${fmtC(cpm, o)} per 1,000 views`, rows: [['Each view', each == null ? '—' : fmt(each / 10000, o, 4)]] };
  }, { cur: true }));
ratio('calc-cpc', 'Work out cost per click', 'What each ad click cost you (CPC)', 'CPC', 'cpc calculator cost per click advertising ppc',
  ['cost', 'Ad cost', 300], ['clicks', 'Clicks', 600], Object.assign(async (c, k, o) => {
    if (!toMilli(k)) throw new Error('Type the number of clicks, above zero.');
    tooBig(c, k);
    return { headline: `${fmtC(await M('calcRatio', toC(c), toMilli(k), 1000n), o)} a click` };
  }, { cur: true }));

calc({
  id: 'calc-commission', name: 'Work out commission', help: 'Commission on a sale, and what is left', glyph: 'COM',
  words: 'commission calculator sales agent percentage estate agent fee',
  verified: 'Worked out to the penny. Checked on thousands of random examples: the commission is the sale × the rate to within half a penny, and the commission, its tax and what is left always add up exactly to the sale.',
  options: [n('sale', 'Sale amount', 250000), n('rate', 'Commission rate', 1.5, { unit: '%' }), n('vat', 'Tax on the commission (optional)', 0, { unit: '%' }), curOpt],
  async run({ options: o }) {
    const s = money(o.sale, 'the sale'), r = pos(o.rate, 'the rate'), t = pos(o.vat ?? 0, 'the tax');
    const [ct, c, tax, left] = await M('calcCommission', toC(s), toPpm(r), toPpm(t));
    return { headline: `${fmtC(ct, o)} commission`, rows: [['Before tax', fmtC(c, o)], ...(t ? [['Tax', fmtC(tax, o)]] : []), ['Left after commission', fmtC(left, o)]] };
  },
});

calc({
  id: 'calc-revenue', name: 'Work out revenue and profit', help: 'From how many you sell and the price', glyph: 'REV',
  words: 'revenue calculator sales income units price profit turnover',
  verified: 'Worked out to the penny: the costs and the profit always add up exactly to the revenue. Checked on thousands of random examples.',
  options: [n('units', 'Number sold', 500), n('price', 'Price of one', 20), n('cost', 'Cost of one (optional)', 0), curOpt],
  async run({ options: o }) {
    const u = pos(o.units, 'the number sold'), p = money(o.price, 'the price'), c = money(o.cost ?? 0, 'the cost');
    if (u > 1e9) throw new Error(TOO_BIG);
    const [rev, costs, profit, margin] = await M('calcRevenue', toMilli(u), toC(p), toC(c));
    return { headline: `${fmtC(rev, o)} revenue`, rows: toC(c) ? [['Costs', fmtC(costs, o)], ['Profit', fmtC(profit, o)], ['Profit margin', pctBp(margin)]] : [] };
  },
});

const PERS = ['hour', 'day', 'week', 'month', 'year'];
calc({
  id: 'calc-pay-convert', name: 'Turn hourly pay into yearly pay', help: 'And back: hour, day, week, month and year', glyph: '£/h',
  words: 'salary calculator hourly to annual wage converter pay per hour per year weekly monthly',
  verified: 'Worked out to the penny. Checked on thousands of random examples: turning pay into a yearly figure and back gives exactly the pay you typed.',
  options: [n('amount', 'Pay', 15), { id: 'per', label: 'Per', type: 'select', default: 'hour', choices: PERS.map(v => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
    n('hours', 'Hours a week', 37.5), n('days', 'Days a week', 5), n('weeks', 'Weeks a year paid', 52), curOpt],
  async run({ options: o }) {
    const a = money(o.amount, 'your pay'), h = pos(o.hours, 'hours a week'), d = pos(o.days, 'days a week'), w = pos(o.weeks, 'weeks a year');
    if (!toHund(h) || !toHund(d) || !toHund(w)) throw new Error('Hours, days and weeks must be above zero.');
    const per = Math.max(0, PERS.indexOf(o.per));
    const [hour, day, week, month, year] = await M('calcPay', toC(a), per, toHund(h), toHund(d), toHund(w));
    const rows = [['An hour', fmtC(hour, o)], ['A day', fmtC(day, o)], ['A week', fmtC(week, o)], ['A month', fmtC(month, o)], ['A year', fmtC(year, o)]];
    return { headline: `${fmtC(year, o, 0)} a year`, sub: 'Before tax.', rows };
  },
});

calc({
  id: 'calc-freelance-rate', name: 'Work out your freelance rate', help: 'What to charge an hour to earn what you want', glyph: 'RATE',
  words: 'freelance rate calculator hourly rate day rate contractor consultant self employed',
  verified: 'Checked on thousands of random examples: charging this rate for every hour you can bill earns what you need, to within half a penny an hour.',
  options: [n('income', 'What you want to earn a year (before tax)', 50000), n('costs', 'Business costs a year', 5000), n('hours', 'Hours you can bill a week', 25), n('off', 'Weeks off a year (holidays, sick)', 6), curOpt],
  async run({ options: o }) {
    const I = money(o.income, 'what you want to earn'), C = money(o.costs ?? 0, 'your costs'), h = pos(o.hours, 'billable hours'), off = pos(o.off ?? 0, 'weeks off');
    const weeks = toHund(52 - off), hours = toHund(h);
    if (weeks <= 0n || !hours) throw new Error('Type billable hours above zero and fewer than 52 weeks off.');
    const [rate, day, billed, total] = await M('calcFreelance', toC(I), toC(C), weeks, hours);
    return { headline: `${fmtC(rate, o)} an hour`, rows: [['Day rate (8 hours)', fmtC(day, o)], ['Hours billed a year', billed.toLocaleString('en-GB')], ['You bill in a year', fmtC(total, o)]] };
  },
});

calc({
  id: 'calc-pension-drawdown', name: 'How long will my savings last?', help: 'Taking money out of a pension pot or savings each year', glyph: 'POT',
  words: 'pension drawdown calculator retirement savings last how long withdrawal pot income',
  about: 'Change the numbers to see what happens if you take a little less, or if growth is lower.',
  verified: 'Checked on thousands of random examples: every penny is accounted for (the pot plus its growth equals what you take out, any losses and what is left), taking more never makes it last longer, and more growth never makes it last less long.',
  options: [n('pot', 'Savings or pension pot now', 200000), n('take', 'Taken out each month', 1000), n('growth', 'Growth a year (after charges)', 4, { unit: '%' }), n('rise', 'Raise what you take each year by (inflation)', 2.5, { unit: '%' }), n('age', 'Your age now (optional)', null), curOpt],
  async run({ options: o }) {
    const P = money(o.pot, 'the pot'), W = money(o.take, 'what you take'), g = need(o.growth ?? 0, 'the growth'), rise = need(o.rise ?? 0, 'the rise');
    if (!toC(W)) throw new Error('Type how much you take out each month.');
    if (g <= -100 || rise <= -100) throw new Error('Type growth and rises above −100%.');
    const [months, ...rows] = await M('calcDrawdown', toC(P), toC(W), toPpm(g), toPpm(rise));
    const full = Math.floor(months / 12), tbl = [];
    const age = k => +(o.age + k).toFixed(2); // 25.49 + 16 shows as 41.49, not 41.489999999999995
    for (let i = 0; i < rows.length; i += 2) {
      const y = i / 2 + 1;
      tbl.push([`Year ${y}${o.age && y <= full ? ` (age ${age(y)})` : ''}`, fmtC(rows[i], o, 0), fmtC(rows[i + 1], o, 0)]);
    }
    const forever = months >= 1200;
    const y = Math.floor(months / 12), m = months % 12;
    return {
      headline: forever ? 'It lasts more than 100 years' : `About ${y} year${y === 1 ? '' : 's'}${m ? ` and ${m} month${m === 1 ? '' : 's'}` : ''}`,
      sub: `${forever ? 'Growth covers what you take out.' : o.age ? `Until you are about ${age(Math.round(months / 12))}.` : ''} ${NOT_ADVICE}`.trim(),
      table: { head: ['Year', 'Taken out', 'Left at the end'], rows: tbl.slice(0, 100) },
    };
  },
});

// ══ Documents: fill in a form, get a clean PDF ══
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const NUMERIC = /^\s*[-+]?[£$€₹]?\s*[-+]?\d[\d,]*(\.\d+)?\s*%?\s*$/;
const toNum = s => Number(String(s).replace(/[^\d.\-]/g, ''));
// "description, qty, price" — numbers taken from the right, so descriptions may contain commas.
function parseLines(text, { prices = true, defaultRate = null } = {}) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return lines.map((line, i) => {
    const f = line.split(/\s*[,;\t]\s*/);
    const nums = [];
    while (f.length > 1 && NUMERIC.test(f.at(-1)) && nums.length < (prices ? 2 : 1)) nums.unshift(toNum(f.pop()));
    const desc = f.join(', ').trim() || `Item ${i + 1}`;
    let qty = 1, price = 0;
    if (!prices) qty = nums.length ? nums[0] : 1;
    else if (nums.length === 2) [qty, price] = nums;
    else if (nums.length === 1) { if (defaultRate != null) { qty = nums[0]; price = defaultRate; } else price = nums[0]; }
    else if (defaultRate != null) price = defaultRate;
    else throw new Error(`Line ${i + 1} (“${line.slice(0, 40)}”) has no price. Write it as: description, quantity, price`);
    if (!(qty >= 0) || !(price >= 0)) throw new Error(`Line ${i + 1} has a number below zero. Use positive numbers only.`);
    if (qty > 1e6 || price * 100 > 1e11) throw new Error(`Line ${i + 1} has a number that is too big.`);
    return { desc, qty, price };
  });
}
async function totals(items, taxPct) {
  const buf = new Uint8Array(items.length * 16), dv = new DataView(buf.buffer);
  items.forEach((it, i) => { dv.setBigUint64(i * 16, BigInt(Math.round(it.qty * 1000)), true); dv.setBigUint64(i * 16 + 8, BigInt(toMinor(it.price)), true); });
  const r = (await api()).invoiceTotals(buf, Math.round((taxPct || 0) * 100));
  const rv = new DataView(r.buffer, r.byteOffset, r.byteLength), g = k => Number(rv.getBigUint64(k * 8, true));
  return { lines: items.map((_, i) => g(i)), sub: g(items.length), tax: g(items.length + 1), total: g(items.length + 2) };
}

const DOCS = {
  invoice: { id: 'calc-invoice', name: 'Make an invoice', help: 'Fill it in and get a tidy PDF to send', title: 'Invoice', glyph: 'INV', words: 'invoice generator template pdf bill client freelance', numLabel: 'Invoice number', num: 'INV-001', due: 'Payment due by', dueDays: 30, notes: 'Thank you for your business. Please pay by bank transfer to: …' },
  receipt: { id: 'calc-receipt', name: 'Make a receipt', help: 'Proof that someone has paid you', title: 'Receipt', glyph: 'RCPT', words: 'receipt generator template pdf paid payment proof', numLabel: 'Receipt number', num: 'R-001', paid: true, notes: 'Thank you.' },
  quote: { id: 'calc-quote', name: 'Make a quote or estimate', help: 'Tell a customer what a job will cost', title: 'Quote', glyph: 'QTE', words: 'quote estimate quotation generator template pdf price job', numLabel: 'Quote number', num: 'Q-001', due: 'Valid until', dueDays: 30, notes: 'This quote is valid for 30 days.' },
  bill: { id: 'calc-bill', name: 'Make a simple bill', help: 'A plain bill with no tax', title: 'Bill', glyph: 'BILL', words: 'simple bill generator pdf template', numLabel: 'Bill number', num: '1', noTax: true, notes: '' },
  credit: { id: 'calc-credit-note', name: 'Make a credit note', help: 'When you refund or reduce an invoice', title: 'Credit note', glyph: 'CRN', words: 'credit note memo refund generator pdf template', numLabel: 'Credit note number', num: 'CN-001', ref: 'For invoice number', credit: true, notes: 'This amount has been credited to your account.' },
  proforma: { id: 'calc-proforma', name: 'Make a proforma invoice', help: 'A first invoice before the goods are sent', title: 'Proforma invoice', glyph: 'PRO', words: 'proforma pro forma invoice generator pdf template advance', numLabel: 'Proforma number', num: 'PF-001', due: 'Valid until', dueDays: 14, notes: 'This is not a VAT invoice. A final invoice will follow.' },
  po: { id: 'calc-purchase-order', name: 'Make a purchase order', help: 'Order goods from a supplier in writing', title: 'Purchase order', glyph: 'PO', words: 'purchase order po generator pdf template supplier', numLabel: 'Order number', num: 'PO-001', due: 'Deliver by', dueDays: 14, fromLabel: 'Your business (the buyer)', toLabel: 'Supplier', notes: 'Please quote our order number on your invoice.' },
  packing: { id: 'calc-packing-slip', name: 'Make a packing slip', help: 'A list of what is in the parcel', title: 'Packing slip', glyph: 'PACK', words: 'packing slip list delivery note dispatch note generator pdf', numLabel: 'Order number', num: '1001', noPrices: true, toLabel: 'Ship to', notes: 'Please check the items on arrival.' },
  expense: { id: 'calc-expense-report', name: 'Make an expense report', help: 'List what you spent so you can be paid back', title: 'Expense report', glyph: 'EXP', words: 'expense report claim reimbursement generator pdf template', numLabel: 'Report number', num: 'EXP-001', fromLabel: 'Your name and team', toLabel: 'Submitted to', noTax: true, amountOnly: true, linesLabel: 'Expenses, one per line: date and what it was, amount', linesPh: '12 March, Train to Leeds, 45.50\n12 March, Hotel, 89.00\n13 March, Lunch with client, 23.40', notes: 'Receipts attached.' },
  timesheet: { id: 'calc-timesheet', name: 'Turn a timesheet into an invoice', help: 'Hours worked times your rate, as a PDF invoice', title: 'Invoice', glyph: 'HRS', words: 'timesheet to invoice hours worked hourly rate billing freelance', numLabel: 'Invoice number', num: 'INV-001', due: 'Payment due by', dueDays: 14, hours: true, linesLabel: 'Work done, one per line: date and task, hours', linesPh: 'Mon 3 June, Garden design, 6\nTue 4 June, Planting, 7.5\nWed 5 June, Site visit, 2', notes: 'Thank you.' },
};

// pdf-lib's built-in Helvetica only has Western European letters: swap anything else.
function safeText(font, s) {
  let out = '';
  for (const ch of String(s ?? '').replace(/₹/g, 'Rs ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-')) {
    if (ch === '\n') { out += ch; continue; }
    try { font.encodeText(ch); out += ch; } catch { out += '?'; }
  }
  return out;
}
const DOC_VERIFIED = 'Totals are exact to the penny: the line amounts add up exactly to the subtotal and tax is added once (tested). Proven: rounding is never more than half a penny out; half a penny rounds up.';

async function makeDoc(kind, o) {
  const D = DOCS[kind];
  const items = parseLines(o.lines, { prices: !D.noPrices, defaultRate: D.hours ? (o.rate ?? 0) : null });
  if (!items.length) throw new Error(D.hours ? 'Type at least one line of work, like: Garden design, 6' : 'Type at least one line, like: Website design, 1, 450');
  const taxPct = D.noTax || D.noPrices ? 0 : pos(o.tax ?? 0, 'the tax rate');
  const t = D.noPrices ? null : await totals(items, taxPct);
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const doc = await PDFDocument.create();
  doc.setTitle(`${D.title} ${o.number || ''}`.trim()); doc.setProducer('CleverTools'); doc.setCreator('CleverTools');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 50, ink = rgb(0.1, 0.1, 0.12), grey = rgb(0.42, 0.42, 0.45), line = rgb(0.82, 0.82, 0.85), accent = rgb(0.2, 0.36, 0.16);
  const curSym = CUR[o.cur]?.sym || '£';
  const money2 = m => { const s = (Math.abs(m) / 100).toLocaleString(groupLocale(o.cur), { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return `${D.credit || m < 0 ? '-' : ''}${curSym}${s}`; };
  let page, y;
  const text = (s, x, yy, { size = 10, f = font, color = ink, align = 'left', maxW = 0 } = {}) => {
    let str = safeText(f, s);
    if (maxW) while (str.length > 1 && f.widthOfTextAtSize(str, size) > maxW) str = str.slice(0, -2) + '…';
    const w = f.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: f, color });
  };
  const wrap = (s, f, size, maxW) => {
    const out = [];
    for (const para of safeText(f, s).split('\n')) {
      let cur = '';
      for (const word of para.split(/\s+/)) {
        const tryS = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(tryS, size) <= maxW || !cur) cur = tryS; else { out.push(cur); cur = word; }
      }
      out.push(cur);
    }
    return out;
  };
  const block = (label, body, x, yy, w) => {
    text(label.toUpperCase(), x, yy, { size: 8, f: bold, color: grey });
    let k = yy - 14;
    for (const l of wrap(body || '—', font, 10, w)) { text(l, x, k); k -= 13; }
    return k;
  };
  const cols = D.noPrices ? [['Description', M], ['Qty', W - M, 'right']] : D.amountOnly ? [['Description', M], ['Amount', W - M, 'right']]
    : [['Description', M], [D.hours ? 'Hours' : 'Qty', W - M - 210, 'right'], [D.hours ? 'Rate' : 'Unit price', W - M - 105, 'right'], ['Amount', W - M, 'right']];
  const descW = D.noPrices || D.amountOnly ? W - 2 * M - 100 : W - 2 * M - 250;
  const tableHead = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.95, 0.96, 0.94) });
    for (const [h, x, al] of cols) text(h, al ? x - 6 : x + 6, y, { size: 9, f: bold, color: grey, align: al || 'left' });
    y -= 24;
  };
  const newPage = first => {
    page = doc.addPage([W, H]); y = H - M;
    if (!first) { text(`${D.title} ${o.number || ''} (continued)`, M, y, { size: 10, f: bold, color: grey }); y -= 24; tableHead(); }
  };
  newPage(true);
  // Header
  text(D.title.toUpperCase(), M, y - 18, { size: 26, f: bold, color: accent });
  const day = v => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : v; };
  const meta = [[D.numLabel, o.number], ['Date', day(o.date)], ...(D.ref ? [[D.ref, o.ref]] : []), ...(D.due ? [[D.due, day(o.due)]] : []), ...(D.paid && o.method ? [['Paid by', o.method]] : [])].filter(r => r[1]);
  let my = y - 4;
  for (const [k, v] of meta) { text(k, W - M - 150, my, { size: 9, color: grey, align: 'right' }); text(v, W - M, my, { size: 10, f: bold, align: 'right', maxW: 140 }); my -= 15; }
  y = Math.min(y - 60, my - 16);
  const half = (W - 2 * M - 30) / 2;
  const yA = block(D.fromLabel || 'From', o.from, M, y, half);
  const yB = block(D.toLabel || (D.paid ? 'Received from' : 'Bill to'), o.to, M + half + 30, y, half);
  y = Math.min(yA, yB) - 22;
  tableHead();
  // Lines
  items.forEach((it, i) => {
    const dl = wrap(it.desc, font, 10, descW);
    const h = dl.length * 13 + 8;
    if (y - h < M + 150) newPage(false);
    dl.forEach((l, k) => text(l, M + 6, y - k * 13));
    if (D.noPrices) text(num(it.qty, 3), W - M - 6, y, { align: 'right' });
    else if (D.amountOnly) text(money2(t.lines[i]), W - M - 6, y, { align: 'right' });
    else {
      text(num(it.qty, 3), cols[1][1] - 6, y, { align: 'right' });
      text(money2(toMinor(it.price)).replace(/^-/, ''), cols[2][1] - 6, y, { align: 'right' });
      text(money2(t.lines[i]), W - M - 6, y, { align: 'right' });
    }
    y -= h;
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.5, color: line });
  });
  // Totals
  y -= 8;
  const tot = (k, v, strong = false) => { text(k, W - M - 120, y, { size: strong ? 12 : 10, f: strong ? bold : font, color: strong ? ink : grey, align: 'right' }); text(v, W - M - 6, y, { size: strong ? 12 : 10, f: strong ? bold : font, align: 'right' }); y -= strong ? 20 : 16; };
  if (D.noPrices) tot('Total items', num(items.reduce((s, it) => s + it.qty, 0), 3), true);
  else {
    if (!D.noTax) { tot('Subtotal', money2(t.sub)); tot(`${o.taxName || 'Tax'} (${num(taxPct)}%)`, money2(t.tax)); }
    tot(D.credit ? 'Total credit' : D.amountOnly ? 'Total to pay back' : D.paid ? 'Total paid' : D.title === 'Quote' ? 'Total' : 'Total due', money2(t.total), true);
    y -= 4;
    for (const l of wrap(`Amount in words: ${amountInWords(t.total, o.cur)}${D.credit ? ' (credit)' : ''}`, font, 9, W - 2 * M)) { text(l, W - M - 6, y, { size: 9, color: grey, align: 'right' }); y -= 12; }
  }
  if (D.paid) {
    y -= 10;
    page.drawRectangle({ x: M, y: y - 8, width: 90, height: 28, borderColor: accent, borderWidth: 2 });
    text('PAID', M + 45, y, { size: 16, f: bold, color: accent, align: 'center' });
    y -= 30;
  }
  if (o.notes) {
    y -= 18;
    if (y < M + 40) { page = doc.addPage([W, H]); y = H - M; }
    y = block('Notes', o.notes, M, y, W - 2 * M);
  }
  doc.getPages().forEach((p, i, all) => { if (all.length > 1) { page = p; text(`Page ${i + 1} of ${all.length}`, W / 2, 28, { size: 8, color: grey, align: 'center' }); } });
  const blob = new Blob([await doc.save()], { type: 'application/pdf' });
  const fname = `${D.title.toLowerCase().replace(/\s+/g, '-')}-${String(o.number || 'new').replace(/[^\w-]+/g, '_')}.pdf`;
  const res = await pdfResult(blob, fname, `Your ${D.title.toLowerCase()} is ready`);
  if (t) res.rows = [...(D.noTax ? [] : [['Subtotal', money2(t.sub)], [`Tax (${num(taxPct)}%)`, money2(t.tax)]]), [D.credit ? 'Total credit' : 'Total', money2(t.total)]];
  res.label = { save: `Save the ${D.title.toLowerCase()}` };
  return res;
}

for (const [kind, D] of Object.entries(DOCS)) {
  const opts = [
    { id: 'from', label: D.fromLabel || 'Your name and address', type: 'textarea', placeholder: 'Jane Smith Design\n12 High Street\nLeeds LS1 1AA\njane@example.com' },
    { id: 'to', label: D.toLabel || (D.paid ? 'Received from' : 'Customer name and address'), type: 'textarea', placeholder: 'Mr A. Customer\n3 Park Road\nYork YO1 2BB' },
    { id: 'number', label: D.numLabel, type: 'text', default: D.num },
    { id: 'date', label: 'Date', type: 'date', default: today() },
    ...(D.ref ? [{ id: 'ref', label: D.ref, type: 'text', placeholder: 'INV-001' }] : []),
    ...(D.due ? [{ id: 'due', label: D.due, type: 'date', default: plusDays(D.dueDays) }] : []),
    ...(D.paid ? [{ id: 'method', label: 'Paid by', type: 'select', default: 'Bank transfer', choices: ['Bank transfer', 'Cash', 'Card', 'Cheque', 'Other'].map(v => ({ value: v, label: v })) }] : []),
    { id: 'lines', label: D.linesLabel || (D.noPrices ? 'Items, one per line: description, quantity' : 'Items, one per line: description, quantity, price'), type: 'textarea', required: true,
      placeholder: D.linesPh || (D.noPrices ? 'Blue mug, 2\nTea towel, 1' : 'Website design, 1, 450\nPhotos, 12, 15.50\nHosting for a year, 1, 60'),
      help: D.noPrices ? 'Put a comma before the number.' : 'Put commas between the parts. Don’t use commas inside numbers: write 1200, not 1,200.' },
    ...(D.hours ? [n('rate', 'Your hourly rate', 30)] : []),
    ...(D.noTax || D.noPrices ? [] : [n('tax', 'Tax rate (0 if you don’t charge VAT or GST)', 0, { unit: '%' }), { id: 'taxName', label: 'Name of the tax', type: 'select', default: LOCAL_CUR === 'INR' ? 'GST' : 'VAT', choices: ['VAT', 'GST', 'Sales tax', 'Tax'].map(v => ({ value: v, label: v })) }]),
    curOpt,
    { id: 'notes', label: 'Notes (optional)', type: 'textarea', default: D.notes },
  ];
  register({
    id: D.id, cat: 'calc', name: D.name, help: D.help, glyph: D.glyph, words: D.words, time: '2 sec',
    verified: D.noPrices ? undefined : DOC_VERIFIED,
    about: D.noPrices ? 'Everything stays on this computer.' : 'Everything stays on this computer. We write the total in words too.',
    input: { type: 'none' }, options: opts, showOptions: true, action: `Make the ${D.title.toLowerCase()}`,
    run: ({ options }) => makeDoc(kind, options),
  });
}

// For tests in the browser console.
export const _test = { api, parseLines, totals, amountInWords, makeDoc, makeQr, readCodes };
