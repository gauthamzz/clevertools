// Social media tools: photos sized for each network, picture makers, mockups and text helpers for posts.
// Counting like X, the thread splitter and the crop maths run in the CleverLang core (cores/social.clvr), with laws.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const api = () => lib.lazy('core:social', () => import('../lib.js').then(l => l.core('social')));
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const cat = 'social';

const oneImage = items => items.length === 1 && lib.IMAGE_KINDS.has(items[0].kind);
const imageInput = (label = 'Choose a photo') => ({ type: 'files', kinds: [...lib.IMAGE_KINDS], multiple: false, accept: 'image/*,.heic,.heif', label, noun: 'photo' });

// ── The crop maths (CleverLang) ──
// The largest centred piece of a sw×sh picture with the shape tw:th.
async function box(sw, sh, tw, th) {
  const v = BigInt((await api()).cropBox(sw, sh, tw, th));
  const f = s => Number((v >> BigInt(s)) & 0xffffn);
  return { x: f(0), y: f(16), w: f(32), h: f(48) };
}
// The part of the photo the person chose with an 'area' option, in pixels, kept inside the photo.
function chosen(bmp, part) {
  if (!part || !(part.w > 0) || !(part.h > 0)) return { x: 0, y: 0, w: bmp.width, h: bmp.height };
  const x = Math.max(0, Math.min(bmp.width - 1, Math.round(part.x * bmp.width)));
  const y = Math.max(0, Math.min(bmp.height - 1, Math.round(part.y * bmp.height)));
  return { x, y, w: Math.max(1, Math.min(bmp.width - x, Math.round(part.w * bmp.width))), h: Math.max(1, Math.min(bmp.height - y, Math.round(part.h * bmp.height))) };
}
// Draw the chosen part of the picture so it covers dx,dy,dw,dh. The core trims it to the exact shape, inside the part.
async function drawPart(g, bmp, part, dx, dy, dw, dh) {
  const r = chosen(bmp, part);
  const b = await box(r.w, r.h, Math.round(dw), Math.round(dh));
  g.drawImage(bmp, r.x + b.x, r.y + b.y, b.w, b.h, dx, dy, dw, dh);
  return { x: r.x + b.x, y: r.y + b.y, w: b.w, h: b.h };
}
const AREA = (label = 'Which part to keep?') => ({ id: 'part', type: 'area', source: 'image', label, boxLabel: 'Keep this part',
  default: { x: 0, y: 0, w: 1, h: 1 }, help: 'Drag the box over the part you want. Drag a corner to change its size. This is used when the photo fills the space.' });
// Draw the whole picture covering (crop) the rectangle dx,dy,dw,dh.
async function drawCover(g, bmp, dx, dy, dw, dh) {
  const b = await box(bmp.width, bmp.height, Math.round(dw), Math.round(dh));
  g.drawImage(bmp, b.x, b.y, b.w, b.h, dx, dy, dw, dh);
}
// Draw the whole picture inside (fit) the rectangle, centred. Returns where it went.
async function drawContain(g, bmp, dx, dy, dw, dh) {
  const b = await box(Math.round(dw), Math.round(dh), bmp.width, bmp.height);
  g.drawImage(bmp, dx + b.x, dy + b.y, b.w, b.h);
  return { x: dx + b.x, y: dy + b.y, w: b.w, h: b.h };
}
// A soft blurred copy of the picture, made by shrinking it a lot and growing it back (works in every browser).
async function drawBlurred(g, bmp, w, h) {
  const small = lib.canvas(Math.max(2, w / 90), Math.max(2, h / 90));
  await drawCover(small.getContext('2d'), bmp, 0, 0, small.width, small.height);
  const mid = lib.canvas(Math.max(4, w / 24), Math.max(4, h / 24));
  const m = mid.getContext('2d'); m.imageSmoothingQuality = 'high'; m.drawImage(small, 0, 0, mid.width, mid.height);
  g.save(); g.imageSmoothingQuality = 'high'; g.drawImage(mid, 0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, w, h); g.restore();
}

// ── Sizes for each network ──
const SIZES = {
  'ig-square':  { label: 'Instagram post, square (1080 × 1080)', w: 1080, h: 1080, net: 'Instagram' },
  'ig-portrait':{ label: 'Instagram post, tall (1080 × 1350)', w: 1080, h: 1350, net: 'Instagram' },
  'ig-story':   { label: 'Instagram or Facebook story (1080 × 1920)', w: 1080, h: 1920, net: 'Instagram' },
  'fb-post':    { label: 'Facebook post (1200 × 630)', w: 1200, h: 630, net: 'Facebook' },
  'fb-square':  { label: 'Facebook post, square (1080 × 1080)', w: 1080, h: 1080, net: 'Facebook' },
  'fb-cover':   { label: 'Facebook cover photo (1640 × 624)', w: 1640, h: 624, net: 'Facebook' },
  'x-post':     { label: 'X (Twitter) post (1600 × 900)', w: 1600, h: 900, net: 'X' },
  'x-header':   { label: 'X (Twitter) header (1500 × 500)', w: 1500, h: 500, net: 'X' },
  'li-post':    { label: 'LinkedIn post (1200 × 627)', w: 1200, h: 627, net: 'LinkedIn' },
  'li-banner':  { label: 'LinkedIn banner (1584 × 396)', w: 1584, h: 396, net: 'LinkedIn' },
  'yt-thumb':   { label: 'YouTube thumbnail (1280 × 720)', w: 1280, h: 720, net: 'YouTube' },
  'yt-banner':  { label: 'YouTube banner (2560 × 1440)', w: 2560, h: 1440, net: 'YouTube' },
  'wa-profile': { label: 'WhatsApp profile photo (640 × 640)', w: 640, h: 640, net: 'WhatsApp' },
  'og':         { label: 'Link preview image (1200 × 630)', w: 1200, h: 630, net: 'link' },
  'tiktok':     { label: 'TikTok or Reels (1080 × 1920)', w: 1080, h: 1920, net: 'TikTok' },
  'pin':        { label: 'Pinterest pin (1000 × 1500)', w: 1000, h: 1500, net: 'Pinterest' },
};
const HOW = { id: 'how', label: 'How should it fit?', type: 'choice', default: 'crop', choices: [
  { value: 'crop', label: 'Fill the space', help: 'The edges of the photo are trimmed' },
  { value: 'blur', label: 'Show all of the photo', help: 'A soft blurred copy fills the gaps' },
  { value: 'white', label: 'Show all, on white', help: 'White fills the gaps' },
] };

async function resizeTo(items, sizeKey, how, progress, part) {
  const s = SIZES[sizeKey] || SIZES['ig-square'];
  progress?.(0.2, 'Opening your photo…');
  const bmp = await lib.decode(items[0]);
  const c = lib.canvas(s.w, s.h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  progress?.(0.5, 'Fitting it…');
  if (how === 'crop') await drawPart(g, bmp, part, 0, 0, s.w, s.h);
  else {
    if (how === 'white') { g.fillStyle = '#fff'; g.fillRect(0, 0, s.w, s.h); } else await drawBlurred(g, bmp, s.w, s.h);
    await drawContain(g, bmp, 0, 0, s.w, s.h);
  }
  progress?.(0.85, 'Saving…');
  const blob = await lib.toBlob(c, 'image/jpeg', 0.92);
  const name = `${lib.baseName(items[0].file)}-${s.w}x${s.h}.jpg`;
  const r = await lib.imageResult([{ blob, name }], `Ready for ${s.net === 'link' ? 'link previews' : s.net}`, `${s.w} × ${s.h} pixels · ${lib.size(blob.size)}`);
  return { ...r, view: { type: 'social', shape: SHAPE[sizeKey] || 'feed', net: s.net } }; // views.js: the photo in the place it will be shown
}
// Where each size is shown, for the result preview (views.js 'social')
const SHAPE = { 'ig-square': 'feed', 'ig-portrait': 'feed', 'fb-post': 'feed', 'fb-square': 'feed', 'x-post': 'feed', 'li-post': 'feed', pin: 'feed',
  'ig-story': 'story', tiktok: 'story', 'fb-cover': 'cover', 'x-header': 'cover', 'li-banner': 'cover', 'yt-banner': 'cover',
  'wa-profile': 'avatar', 'yt-thumb': 'video', og: 'link' };

const CROP_VERIFIED = 'Proven: the cut always lies inside your photo, and its shape is right to within half a pixel.';

register({
  id: 'social-resize', cat, name: 'Resize a photo for social media', help: 'The right size for Instagram, Facebook, X and more',
  words: 'social media image resizer resize photo instagram facebook twitter x linkedin youtube whatsapp tiktok pinterest size dimensions crop',
  glyph: '1:1', time: '2 sec', verified: CROP_VERIFIED,
  input: imageInput(), showOptions: true, action: 'Make it',
  options: [
    { id: 'size', label: 'Where will you post it?', type: 'select', default: 'ig-square', choices: Object.entries(SIZES).map(([value, s]) => ({ value, label: s.label })) },
    HOW,
    { ...AREA(), aspect: v => (SIZES[v.size] || SIZES['ig-square']).w / (SIZES[v.size] || SIZES['ig-square']).h },
  ],
  fits: items => oneImage(items) ? 30 : 0,
  run: ({ items, options, progress }) => resizeTo(items, options.size, options.how, progress, options.part),
});

// One search-friendly entry per network and place.
const PRESETS = [
  { id: 'social-instagram-post', name: 'Make a photo fit Instagram', help: 'Square or tall, with nothing cut off if you like', words: 'instagram post size resize 1080x1080 1080x1350 square portrait no crop',
    sizes: ['ig-square', 'ig-portrait'], fit: 45, title: () => 'Make it fit Instagram', helpFor: () => 'Square or tall, with nothing cut off if you like', glyph: 'IG' },
  { id: 'social-instagram-story', name: 'Make a photo fit an Instagram story', help: 'Tall 1080 × 1920, for stories and reels', words: 'instagram story reels size resize 1080x1920 9:16 vertical facebook story', sizes: ['ig-story'], how: 'blur', glyph: '9:16' },
  { id: 'social-facebook-post', name: 'Make a photo fit a Facebook post', help: 'Wide or square, the size Facebook shows best', words: 'facebook post image size resize 1200x630 1080x1080', sizes: ['fb-post', 'fb-square'], glyph: 'FB' },
  { id: 'social-facebook-cover', name: 'Make a Facebook cover photo', help: 'The wide picture at the top of your page', words: 'facebook cover photo banner size 820x312 1640x624 header', sizes: ['fb-cover'], glyph: 'FB' },
  { id: 'social-x-post', name: 'Make a photo fit an X post', help: 'So X (Twitter) shows all of it', words: 'twitter x post image size 1600x900 16:9 tweet photo', sizes: ['x-post'], glyph: 'X' },
  { id: 'social-x-header', name: 'Make an X header picture', help: 'The wide banner on your X (Twitter) profile', words: 'twitter x header banner size 1500x500 cover', sizes: ['x-header'], glyph: 'X' },
  { id: 'social-linkedin-post', name: 'Make a photo fit a LinkedIn post', help: 'The size LinkedIn shows in the feed', words: 'linkedin post image size 1200x627', sizes: ['li-post', 'ig-square'], glyph: 'in' },
  { id: 'social-linkedin-banner', name: 'Make a LinkedIn banner', help: 'The wide picture behind your profile photo', words: 'linkedin banner background cover header size 1584x396', sizes: ['li-banner'], glyph: 'in' },
  { id: 'social-youtube-thumbnail', name: 'Make a photo fit a YouTube thumbnail', help: 'The 1280 × 720 picture people click on', words: 'youtube thumbnail size resize 1280x720 16:9', sizes: ['yt-thumb'], glyph: 'YT' },
  { id: 'social-youtube-banner', name: 'Make a YouTube banner', help: 'Your channel art, 2560 × 1440', words: 'youtube banner channel art cover size 2560x1440', sizes: ['yt-banner'], glyph: 'YT' },
  { id: 'social-whatsapp-profile', name: 'Make a WhatsApp profile photo', help: 'Square, so your face isn’t cut off', words: 'whatsapp profile picture dp photo size square', sizes: ['wa-profile'], how: 'blur', glyph: 'WA' },
  { id: 'social-og-resize', name: 'Make a link preview image from a photo', help: 'The 1200 × 630 picture shown when a link is shared', words: 'open graph og image size 1200x630 link preview social share card', sizes: ['og'], glyph: 'OG' },
];
for (const p of PRESETS) {
  const options = [];
  if (p.sizes.length > 1) options.push({ id: 'size', label: 'Which shape?', type: 'choice', default: p.sizes[0], choices: p.sizes.map(k => ({ value: k, label: SIZES[k].label })) });
  options.push({ ...HOW, default: p.how || 'crop' });
  options.push({ ...AREA(), aspect: v => { const s = SIZES[v.size || p.sizes[0]] || SIZES[p.sizes[0]]; return s.w / s.h; } });
  register({
    id: p.id, cat, name: p.name, help: p.help, words: p.words, glyph: p.glyph, time: '2 sec', verified: CROP_VERIFIED,
    input: imageInput(), action: 'Make it', options,
    fits: items => oneImage(items) ? (p.fit || 0) : 0,
    ...(p.title ? { title: p.title, helpFor: p.helpFor } : {}),
    run: ({ items, options, progress }) => resizeTo(items, options.size || p.sizes[0], options.how, progress, options.part),
  });
}

// ── Profile picture with a coloured ring ──
register({
  id: 'social-profile-picture', cat, name: 'Make a profile picture', help: 'A round photo with a coloured ring around it',
  words: 'profile picture maker pfp avatar circle crop round ring border dp',
  glyph: '◯', time: '2 sec', isNew: true, verified: 'Proven: the circle is always cut from inside your photo.',
  input: imageInput(), action: 'Make the picture',
  options: [
    { id: 'ring', label: 'Colour of the ring', type: 'color', default: '#7A3E8E' },
    { id: 'width', label: 'Ring', type: 'choice', default: 'medium', choices: [{ value: 'none', label: 'No ring' }, { value: 'thin', label: 'Thin' }, { value: 'medium', label: 'Medium' }, { value: 'thick', label: 'Thick' }] },
    { id: 'part', type: 'area', source: 'image', aspect: 1, label: 'Which part goes in the circle?', boxLabel: 'In the circle', default: { x: 0, y: 0, w: 1, h: 1 } },
  ],
  fits: items => oneImage(items) ? 35 : 0,
  async run({ items, options, progress }) {
    progress(0.2, 'Opening your photo…');
    const bmp = await lib.decode(items[0]);
    const S = 1080, c = lib.canvas(S, S), g = c.getContext('2d');
    const ringW = { none: 0, thin: 22, medium: 44, thick: 76 }[options.width] ?? 44;
    const r = S / 2;
    g.save(); g.beginPath(); g.arc(r, r, r - ringW * 0.5, 0, Math.PI * 2); g.clip();
    g.imageSmoothingQuality = 'high'; await drawPart(g, bmp, options.part, 0, 0, S, S); g.restore();
    if (ringW) {
      g.beginPath(); g.arc(r, r, r - ringW / 2, 0, Math.PI * 2);
      g.lineWidth = ringW; g.strokeStyle = options.ring || '#7A3E8E'; g.stroke();
    }
    const blob = await lib.toBlob(c, 'image/png');
    return lib.imageResult([{ blob, name: `${lib.baseName(items[0].file)}-profile.png` }], 'Your profile picture', `${S} × ${S} pixels, round, with see-through corners`);
  },
});

// ── Drawing text ──
const SANS = '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const ANTON_URL = 'https://cdn.jsdelivr.net/npm/@fontsource/anton@5.2.5/files/anton-latin-400-normal.woff2';
// Anton (SIL Open Font License), a free Impact-style font. Falls back to Impact on the computer.
const IMPACT = () => lib.lazy('font:anton', async () => {
  try {
    const f = new FontFace('CH Anton', `url(${ANTON_URL})`);
    await f.load(); document.fonts.add(f);
    return '"CH Anton", Impact, "Arial Black", sans-serif';
  } catch { return 'Impact, "Arial Black", "Arial Narrow Bold", sans-serif'; }
});

// Break text into lines that fit maxW at the current font. Keeps the person's own line breaks.
function wrap(g, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width <= maxW || !line) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}
// Find the biggest font size (≤ max) at which the text fits in maxW × maxH.
function fitText(g, text, font, maxW, maxH, max, min = 18, lineH = 1.18, weight = '800') {
  let size = max, lines = [];
  for (; size >= min; size = Math.floor(size * 0.94)) {
    g.font = `${weight} ${size}px ${font}`;
    lines = wrap(g, text, maxW);
    const tooWide = lines.some(l => g.measureText(l).width > maxW);
    if (lines.length * size * lineH <= maxH && !tooWide) break;
  }
  if (size < min) { size = min; g.font = `${weight} ${size}px ${font}`; lines = wrap(g, text, maxW); }
  return { size, lines, lineH: size * lineH };
}
function drawLines(g, { lines, lineH }, x, y, align = 'center', stroke = 0) {
  g.textAlign = align; g.textBaseline = 'middle';
  lines.forEach((l, i) => {
    const yy = y + i * lineH + lineH / 2;
    if (stroke) { g.lineWidth = stroke; g.lineJoin = 'round'; g.miterLimit = 2; g.strokeText(l, x, yy); }
    g.fillText(l, x, yy);
  });
}

// ── Backgrounds ──
const BACKS = {
  sunset:  { label: 'Sunset', stops: ['#FF7E5F', '#FEB47B'] },
  ocean:   { label: 'Ocean', stops: ['#1D4E89', '#00B2CA'] },
  forest:  { label: 'Forest', stops: ['#134E5E', '#71B280'] },
  berry:   { label: 'Berry', stops: ['#7A3E8E', '#D45D79'] },
  night:   { label: 'Night', stops: ['#141E30', '#35577D'] },
  sand:    { label: 'Sand', stops: ['#F3E7D3', '#E2C9A0'] },
  plain:   { label: 'One colour (choose below)', stops: null },
};
const backChoices = Object.entries(BACKS).map(([value, b]) => ({ value, label: b.label }));
const lum = hex => { const n = parseInt(hex.replace('#', ''), 16); const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function paintBack(g, w, h, key, colour) {
  const b = BACKS[key] || BACKS.sunset;
  if (!b.stops) { g.fillStyle = colour || '#2F56A6'; g.fillRect(0, 0, w, h); return lum(colour || '#2F56A6') > 0.45 ? '#1a1a1a' : '#ffffff'; }
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, b.stops[0]); gr.addColorStop(1, b.stops[1]);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  return lum(b.stops[0]) * 0.5 + lum(b.stops[1]) * 0.5 > 0.45 ? '#1a1a1a' : '#ffffff';
}
const MAKER_SIZES = ['ig-square', 'ig-portrait', 'ig-story', 'fb-post', 'x-post', 'li-post', 'og', 'pin'];
const jpegResult = async (c, name, headline, sub) => {
  const blob = await lib.toBlob(c, 'image/jpeg', 0.92);
  return lib.imageResult([{ blob, name }], headline, sub || `${c.width} × ${c.height} pixels · ${lib.size(blob.size)}`);
};
const pngResult = async (c, name, headline) => {
  const blob = await lib.toBlob(c, 'image/png');
  return lib.imageResult([{ blob, name }], headline, `${c.width} × ${c.height} pixels · ${lib.size(blob.size)}`);
};
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'picture';

// ── Social image maker ──
register({
  id: 'social-image-maker', cat, name: 'Make a picture with words on it', help: 'Big, clear text on a colour, ready to post',
  words: 'social image maker text on background post graphic announcement instagram facebook text image gradient',
  glyph: 'Aa', time: 'Instant', isNew: true,
  input: { type: 'none' }, action: 'Make the picture',
  options: [
    { id: 'text', label: 'Your words', type: 'textarea', default: 'We are open again from Monday', placeholder: 'Type what the picture should say' },
    { id: 'size', label: 'Where will you post it?', type: 'select', default: 'ig-square', choices: MAKER_SIZES.map(k => ({ value: k, label: SIZES[k].label })) },
    { id: 'back', label: 'Background', type: 'select', default: 'berry', choices: backChoices },
    { id: 'colour', label: 'Background colour (for “One colour”)', type: 'color', default: '#2F56A6' },
  ],
  async run({ options }) {
    const text = String(options.text || '').trim();
    if (!text) throw new Error('Type some words first, then press the button.');
    const s = SIZES[options.size] || SIZES['ig-square'];
    const c = lib.canvas(s.w, s.h), g = c.getContext('2d');
    const ink = paintBack(g, s.w, s.h, options.back, options.colour);
    const pad = Math.round(Math.min(s.w, s.h) * 0.09);
    const t = fitText(g, text, SANS, s.w - pad * 2, s.h - pad * 2, Math.round(Math.min(s.w, s.h) * 0.16), 28);
    g.fillStyle = ink;
    drawLines(g, t, s.w / 2, (s.h - t.lines.length * t.lineH) / 2);
    return jpegResult(c, `${slug(text)}.jpg`, 'Your picture is ready');
  },
});

// ── OG image maker ──
register({
  id: 'social-og-image', cat, name: 'Make a link preview image', help: 'The picture shown when your web page is shared',
  words: 'og image maker open graph generator social card twitter card meta image 1200x630 link preview',
  glyph: 'OG', time: 'Instant', live: true,
  input: { type: 'none' },
  options: [
    { id: 'title', label: 'Title', type: 'text', default: 'How to grow tomatoes on a balcony' },
    { id: 'site', label: 'Website name', type: 'text', default: 'example.com' },
    { id: 'back', label: 'Background', type: 'select', default: 'night', choices: backChoices },
    { id: 'colour', label: 'Background colour (for “One colour”)', type: 'color', default: '#2F56A6' },
  ],
  async run({ options }) {
    const W = 1200, H = 630, c = lib.canvas(W, H), g = c.getContext('2d');
    const ink = paintBack(g, W, H, options.back, options.colour);
    const pad = 80;
    g.fillStyle = ink; g.globalAlpha = 0.9; g.fillRect(pad, pad, 96, 12); g.globalAlpha = 1;
    const title = String(options.title || '').trim() || 'Your title';
    const t = fitText(g, title, SANS, W - pad * 2, H - pad * 2 - 140, 92, 36, 1.12);
    g.fillStyle = ink;
    drawLines(g, t, pad, pad + 60, 'left');
    if (options.site) {
      g.font = `600 34px ${SANS}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.globalAlpha = 0.85;
      g.fillText(String(options.site).slice(0, 60), pad, H - pad); g.globalAlpha = 1;
    }
    return jpegResult(c, `${slug(title)}-og.jpg`, 'Link preview image', '1200 × 630 pixels, the size Facebook, X, LinkedIn and WhatsApp use');
  },
});

// ── YouTube thumbnail maker ──
register({
  id: 'social-youtube-thumbnail-maker', cat, name: 'Make a YouTube thumbnail', help: 'Your photo with a big, bold title',
  words: 'youtube thumbnail maker creator title text outline 1280x720 video cover',
  glyph: 'YT', time: '2 sec', isNew: true, verified: CROP_VERIFIED,
  input: imageInput(), showOptions: true, action: 'Make the thumbnail',
  options: [
    { id: 'title', label: 'Title', type: 'text', default: '', placeholder: 'MY BEST TIPS', required: true },
    { id: 'colour', label: 'Text colour', type: 'color', default: '#FFE14D' },
    { id: 'spot', type: 'place', source: 'image', label: 'Where should the title go?', boxLabel: 'Title', ghost: v => v.title || 'Title', default: { x: 0.05, y: 0.6, w: 0.9, h: 0.33 } },
  ],
  fits: items => oneImage(items) ? 15 : 0,
  async run({ items, options, progress }) {
    const title = String(options.title || '').trim();
    if (!title) throw new Error('Type a title for the thumbnail, then press the button.');
    progress(0.2, 'Opening your photo…');
    const [bmp, font] = await Promise.all([lib.decode(items[0]), IMPACT()]);
    const W = 1280, H = 720, c = lib.canvas(W, H), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const cut = await drawPart(g, bmp, null, 0, 0, W, H);
    // the box the person placed on the photo, moved into the thumbnail
    const sp = options.spot || { x: 0.05, y: 0.6, w: 0.9, h: 0.33 };
    const k = W / cut.w;
    let rx = (sp.x * bmp.width - cut.x) * k, ry = (sp.y * bmp.height - cut.y) * k, rw = sp.w * bmp.width * k, rh = sp.h * bmp.height * k;
    rx = Math.max(20, rx); ry = Math.max(20, ry); rw = Math.max(200, Math.min(W - 20 - rx, rw)); rh = Math.max(80, Math.min(H - 20 - ry, rh));
    if (rx + rw > W - 20) rx = W - 20 - rw; if (ry + rh > H - 20) ry = H - 20 - rh;
    const t = fitText(g, title.toUpperCase(), font, rw, rh, 170, 40, 1.05, '400');
    const top = ry + (rh - t.lines.length * t.lineH) / 2;
    const shade = g.createLinearGradient(0, ry - rh * 0.4, 0, ry + rh * 1.4);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(0.5, 'rgba(0,0,0,0.5)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = shade; g.fillRect(0, ry - rh * 0.4, W, rh * 1.8);
    g.fillStyle = options.colour || '#FFE14D'; g.strokeStyle = '#000';
    drawLines(g, t, rx + rw / 2, top, 'center', Math.max(8, t.size * 0.14));
    return jpegResult(c, `${slug(title)}-thumbnail.jpg`, 'Your thumbnail is ready');
  },
});

// ── Quote card ──
register({
  id: 'social-quote-card', cat, name: 'Share a nice quote', help: 'Turns a saying into a picture to share',
  words: 'quote card maker image quote generator saying proverb inspirational picture',
  glyph: '“ ”', time: 'Instant', isNew: true,
  input: { type: 'none' }, action: 'Make the picture',
  options: [
    { id: 'quote', label: 'The quote', type: 'textarea', default: 'The best time to plant a tree was twenty years ago. The second best time is now.' },
    { id: 'who', label: 'Who said it (you can leave this empty)', type: 'text', default: 'Chinese proverb' },
    { id: 'back', label: 'Background', type: 'select', default: 'sand', choices: backChoices },
    { id: 'colour', label: 'Background colour (for “One colour”)', type: 'color', default: '#2F56A6' },
    { id: 'size', label: 'Shape', type: 'choice', default: 'ig-square', choices: [{ value: 'ig-square', label: 'Square' }, { value: 'ig-story', label: 'Tall, for stories and WhatsApp status' }] },
  ],
  async run({ options }) {
    const quote = String(options.quote || '').trim().replace(/^["“”']+|["“”']+$/g, '');
    if (!quote) throw new Error('Type or paste a quote first.');
    const s = SIZES[options.size] || SIZES['ig-square'];
    const c = lib.canvas(s.w, s.h), g = c.getContext('2d');
    const ink = paintBack(g, s.w, s.h, options.back, options.colour);
    const pad = 110;
    g.fillStyle = ink; g.globalAlpha = 0.25; g.font = `700 340px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText('“', pad - 40, s.h * 0.5 - 520 > 0 ? s.h * 0.5 - 520 : 10); g.globalAlpha = 1;
    const who = String(options.who || '').trim();
    const t = fitText(g, quote, SERIF, s.w - pad * 2, s.h - pad * 2 - (who ? 140 : 0), 84, 30, 1.3, 'italic 600');
    const top = (s.h - t.lines.length * t.lineH - (who ? 110 : 0)) / 2;
    g.fillStyle = ink; drawLines(g, t, s.w / 2, top);
    if (who) {
      g.font = `600 ${Math.max(30, Math.round(t.size * 0.62))}px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'top'; g.globalAlpha = 0.85;
      g.fillText(`— ${who}`, s.w / 2, top + t.lines.length * t.lineH + 50); g.globalAlpha = 1;
    }
    return jpegResult(c, `quote-${slug(quote)}.jpg`, 'Your quote picture is ready', 'Press “Send it” to share it, or save it.');
  },
});

// ── Greeting card picture ──
const OCCASIONS = {
  birthday: 'Happy birthday', congrats: 'Congratulations', thanks: 'Thank you', getwell: 'Get well soon',
  anniversary: 'Happy anniversary', christmas: 'Merry Christmas', newyear: 'Happy New Year', eid: 'Eid Mubarak', diwali: 'Happy Diwali', love: 'With love', custom: '',
};
// A seeded random so the same card looks the same each time.
const seeded = seed => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
function paintCard(g, W, H, style) {
  const rnd = seeded(7);
  const grad = (a, b) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
  if (style === 'balloons') {
    grad('#FFF4E0', '#FFD9E8');
    const cols = ['#E63946', '#F4A261', '#2A9D8F', '#457B9D', '#9B5DE5', '#F15BB5'];
    const spots = [[0.12, 0.2], [0.28, 0.12], [0.85, 0.16], [0.72, 0.26], [0.1, 0.82], [0.9, 0.8], [0.22, 0.9], [0.78, 0.92]];
    spots.forEach(([fx, fy], i) => {
      const x = fx * W, y = fy * H, r = W * (0.06 + rnd() * 0.025);
      g.strokeStyle = 'rgba(80,60,60,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y + r * 1.2);
      g.bezierCurveTo(x - 20, y + r * 2, x + 20, y + r * 2.6, x, y + r * 3.4); g.stroke();
      g.fillStyle = cols[i % cols.length]; g.beginPath(); g.ellipse(x, y, r, r * 1.2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.ellipse(x - r * 0.35, y - r * 0.45, r * 0.18, r * 0.3, -0.5, 0, Math.PI * 2); g.fill();
    });
    return '#3a2230';
  }
  if (style === 'confetti') {
    grad('#2B2D42', '#3D405B');
    const cols = ['#FFD166', '#EF476F', '#06D6A0', '#118AB2', '#FFFFFF'];
    for (let i = 0; i < 260; i++) {
      const x = rnd() * W, y = rnd() * H;
      if (x > W * 0.15 && x < W * 0.85 && y > H * 0.28 && y < H * 0.72) continue;
      g.save(); g.translate(x, y); g.rotate(rnd() * Math.PI); g.fillStyle = cols[i % cols.length];
      g.fillRect(-9, -4, 18 + rnd() * 10, 8); g.restore();
    }
    return '#ffffff';
  }
  if (style === 'flowers') {
    grad('#F1F8E9', '#DCEDC8');
    const cols = ['#F48FB1', '#CE93D8', '#FFCC80', '#EF9A9A', '#90CAF9'];
    const flower = (x, y, r, col) => {
      g.fillStyle = col;
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.5, r * 0.32, a, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#FFD54F'; g.beginPath(); g.arc(x, y, r * 0.3, 0, Math.PI * 2); g.fill();
    };
    for (let i = 0; i < 26; i++) {
      const edge = i % 4, t = rnd();
      const x = edge === 0 ? t * W : edge === 1 ? t * W : edge === 2 ? rnd() * W * 0.12 : W - rnd() * W * 0.12;
      const y = edge === 0 ? rnd() * H * 0.12 : edge === 1 ? H - rnd() * H * 0.12 : t * H;
      flower(x, y, W * (0.04 + rnd() * 0.035), cols[i % cols.length]);
    }
    return '#33502a';
  }
  if (style === 'stars') {
    grad('#0B1D51', '#3E2C77');
    for (let i = 0; i < 160; i++) {
      const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 4;
      g.fillStyle = `rgba(255,255,230,${0.4 + rnd() * 0.6})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    const star = (x, y, r) => { g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); };
    g.fillStyle = '#FFD166'; [[0.15, 0.15, 50], [0.85, 0.12, 36], [0.12, 0.86, 34], [0.88, 0.85, 52]].forEach(([fx, fy, r]) => star(fx * W, fy * H, r * W / 1080));
    return '#ffffff';
  }
  // hearts
  grad('#FFE3EC', '#FFC2D4');
  const heart = (x, y, s) => { g.beginPath(); g.moveTo(x, y + s * 0.3); g.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3); g.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s); g.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3); g.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3); g.fill(); };
  for (let i = 0; i < 30; i++) {
    const x = rnd() * W, y = rnd() * H;
    if (x > W * 0.12 && x < W * 0.88 && y > H * 0.25 && y < H * 0.75) continue;
    g.fillStyle = ['#E63973', '#FF6F91', '#C9184A'][i % 3]; heart(x, y, W * (0.04 + rnd() * 0.05));
  }
  return '#6b1033';
}
register({
  id: 'social-greeting-card', cat, name: 'Make a birthday or greeting card picture', help: 'Type a message, then send it on WhatsApp',
  words: 'happy birthday card greeting card image ecard wishes congratulations thank you get well christmas eid diwali whatsapp picture',
  glyph: 'Card', time: 'Instant', isNew: true,
  input: { type: 'none' }, action: 'Make the card',
  options: [
    { id: 'occasion', label: 'What is it for?', type: 'select', default: 'birthday', choices: Object.entries(OCCASIONS).map(([value, t]) => ({ value, label: t || 'My own words only' })) },
    { id: 'name', label: 'Their name (you can leave this empty)', type: 'text', default: '', placeholder: 'Margaret' },
    { id: 'message', label: 'Your message', type: 'textarea', default: 'Wishing you a wonderful day.', placeholder: 'Wishing you a wonderful day.' },
    { id: 'from', label: 'From (you can leave this empty)', type: 'text', default: '', placeholder: 'With love, Ann' },
    { id: 'style', label: 'Background', type: 'choice', default: 'balloons', choices: [
      { value: 'balloons', label: 'Balloons' }, { value: 'confetti', label: 'Confetti' }, { value: 'flowers', label: 'Flowers' }, { value: 'stars', label: 'Stars' }, { value: 'hearts', label: 'Hearts' }] },
  ],
  async run({ options }) {
    const W = 1080, H = 1350, c = lib.canvas(W, H), g = c.getContext('2d');
    const ink = paintCard(g, W, H, options.style);
    const head = [OCCASIONS[options.occasion] ?? '', ].filter(Boolean)[0] || '';
    const name = String(options.name || '').trim(), msg = String(options.message || '').trim(), from = String(options.from || '').trim();
    if (!head && !msg && !name) throw new Error('Type a message for the card first.');
    const pad = 150, areaW = W - pad * 2;
    g.fillStyle = ink;
    const big = head ? `${head}${name ? `,\n${name}` : ''}` : name;
    let y = H * 0.27;
    const blocks = [];
    if (big) { const t = fitText(g, big, SERIF, areaW, H * 0.3, 120, 48, 1.15, '700'); blocks.push({ t, font: g.font }); }
    if (msg) { const t = fitText(g, msg, SANS, areaW, H * 0.26, 58, 30, 1.3, '500'); blocks.push({ t, font: g.font }); }
    if (from) { g.font = `italic 500 46px ${SERIF}`; blocks.push({ t: { lines: wrap(g, from, areaW), lineH: 56, size: 46 }, font: g.font }); }
    const total = blocks.reduce((s, b) => s + b.t.lines.length * b.t.lineH, 0) + (blocks.length - 1) * 50;
    y = (H - total) / 2;
    for (const b of blocks) { g.font = b.font; drawLines(g, b.t, W / 2, y); y += b.t.lines.length * b.t.lineH + 50; }
    const r = await jpegResult(c, `${slug(big || msg)}.jpg`, 'Your card is ready', 'Press “Send it” to share it on WhatsApp, or save it.');
    return { ...r, label: { save: 'Save the card' } };
  },
});

// ── Meme generator ──
async function memeText(g, font, text, W, H, where) {
  const t = fitText(g, text.toUpperCase(), font, W * 0.92, H * 0.3, Math.round(W * 0.11), 16, 1.08, '400');
  const y = where === 'top' ? H * 0.03 : H * 0.97 - t.lines.length * t.lineH;
  g.fillStyle = '#fff'; g.strokeStyle = '#000';
  drawLines(g, t, W / 2, y, 'center', Math.max(3, t.size * 0.16));
}
register({
  id: 'social-meme', cat, name: 'Make a meme', help: 'Big white words at the top and bottom of a picture',
  words: 'meme generator maker impact font top text bottom text funny picture caption',
  glyph: 'LOL', time: '2 sec',
  input: imageInput('Choose a picture'), showOptions: true, action: 'Make the meme',
  options: [
    { id: 'top', label: 'Top words', type: 'text', default: '', placeholder: 'WHEN THE KETTLE BOILS' },
    { id: 'bottom', label: 'Bottom words', type: 'text', default: '', placeholder: 'AND NOBODY WANTS TEA' },
  ],
  fits: items => oneImage(items) ? 20 : 0,
  async run({ items, options, progress }) {
    const top = String(options.top || '').trim(), bottom = String(options.bottom || '').trim();
    if (!top && !bottom) throw new Error('Type the top words, the bottom words, or both.');
    progress(0.2, 'Opening your picture…');
    const [bmp, font] = await Promise.all([lib.decode(items[0]), IMPACT()]);
    const c = lib.draw(bmp, { maxEdge: 1600, fill: '#fff' }), g = c.getContext('2d');
    if (top) await memeText(g, font, top, c.width, c.height, 'top');
    if (bottom) await memeText(g, font, bottom, c.width, c.height, 'bottom');
    return jpegResult(c, `${lib.baseName(items[0].file)}-meme.jpg`, 'Your meme is ready');
  },
});

// ── Add a caption to a picture ──
register({
  id: 'social-caption-image', cat, name: 'Add words under a picture', help: 'A caption below the photo, or on it',
  words: 'add caption to image text on photo write on picture label subtitle add text to photo',
  glyph: 'Abc', time: '2 sec',
  input: imageInput(), showOptions: true, action: 'Add the words',
  options: [
    { id: 'text', label: 'Your words', type: 'textarea', default: '', placeholder: 'Grandma’s 80th birthday, June 2026', required: true },
    { id: 'where', label: 'Where?', type: 'choice', default: 'below', choices: [
      { value: 'below', label: 'Under the photo, on white' }, { value: 'below-dark', label: 'Under the photo, on black' }, { value: 'on', label: 'On the photo' }] },
    { id: 'spot', type: 'place', source: 'image', label: 'Where on the photo? (for “On the photo”)', boxLabel: 'Words', ghost: v => v.text || 'Words', default: { x: 0.06, y: 0.78, w: 0.88, h: 0.16 } },
  ],
  fits: items => oneImage(items) ? 20 : 0,
  async run({ items, options, progress }) {
    const text = String(options.text || '').trim();
    if (!text) throw new Error('Type the words to add, then press the button.');
    progress(0.2, 'Opening your photo…');
    const bmp = await lib.decode(items[0]);
    const photo = lib.draw(bmp, { maxEdge: 2000, fill: '#fff' });
    const W = photo.width, H = photo.height, pad = Math.round(W * 0.05);
    const probe = lib.canvas(10, 10).getContext('2d');
    const t = fitText(probe, text, SANS, W - pad * 2, Math.max(H * 0.35, 120), Math.round(W * 0.07), 16, 1.25, '600');
    if (options.where === 'on') {
      const g = photo.getContext('2d'), sp = options.spot || { x: 0.06, y: 0.78, w: 0.88, h: 0.16 };
      const rx = sp.x * W, ry = sp.y * H, rw = Math.max(40, sp.w * W), rh = Math.max(20, sp.h * H);
      const tt = fitText(g, text, SANS, rw * 0.92, rh * 0.86, Math.round(rh * 0.6), 12, 1.2, '700');
      const top = ry + (rh - tt.lines.length * tt.lineH) / 2;
      const widest = Math.max(...tt.lines.map(l => g.measureText(l).width));
      const padX = tt.size * 0.5, padY = tt.size * 0.25;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      rr(g, rx + rw / 2 - widest / 2 - padX, top - padY, widest + padX * 2, tt.lines.length * tt.lineH + padY * 2, tt.size * 0.35); g.fill();
      g.fillStyle = '#fff';
      drawLines(g, tt, rx + rw / 2, top);
      return jpegResult(photo, `${lib.baseName(items[0].file)}-caption.jpg`, 'Words added');
    }
    const dark = options.where === 'below-dark', bandH = Math.round(t.lines.length * t.lineH + pad * 2);
    const c = lib.canvas(W, H + bandH), g = c.getContext('2d');
    g.fillStyle = dark ? '#111' : '#fff'; g.fillRect(0, 0, W, H + bandH);
    g.drawImage(photo, 0, 0);
    g.font = probe.font; g.fillStyle = dark ? '#fff' : '#1a1a1a';
    drawLines(g, t, W / 2, H + pad);
    return jpegResult(c, `${lib.baseName(items[0].file)}-caption.jpg`, 'Words added');
  },
});

// ── Mockups (drawn here; no device artwork) ──
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
const MOCK_BACK = { id: 'back', label: 'Behind it', type: 'choice', default: 'gradient', choices: [
  { value: 'gradient', label: 'A soft colour' }, { value: 'none', label: 'Nothing (see-through)' }, { value: 'white', label: 'White' }] };
function mockCanvas(innerW, innerH, back, margin) {
  const c = lib.canvas(innerW + margin * 2, innerH + margin * 2), g = c.getContext('2d');
  if (back === 'gradient') { const gr = g.createLinearGradient(0, 0, c.width, c.height); gr.addColorStop(0, '#E0C3FC'); gr.addColorStop(1, '#8EC5FC'); g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height); }
  else if (back === 'white') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  return { c, g };
}
const shadow = (g, on) => { if (on) { g.shadowColor = 'rgba(0,0,0,0.28)'; g.shadowBlur = 60; g.shadowOffsetY = 24; } else { g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; } };
const fitShot = (bmp, maxW = 1800, maxH = 1400) => { const k = Math.min(1, maxW / bmp.width, maxH / bmp.height); return [Math.round(bmp.width * k), Math.round(bmp.height * k)]; };

async function windowMock(items, options, kind) {
  const bmp = await lib.decode(items[0]);
  const [w, h] = fitShot(bmp);
  const dark = options.theme === 'dark';
  const bar = kind === 'browser' ? 92 : kind === 'mac' ? 56 : 48;
  const margin = options.back === 'none' ? 50 : Math.round(Math.max(w, h) * 0.08);
  const { c, g } = mockCanvas(w, h + bar, options.back, margin);
  const radius = kind === 'windows' ? 8 : 16;
  const X = margin, Y = margin;
  shadow(g, true); g.fillStyle = dark ? '#2b2b2e' : '#f1f1f3'; rr(g, X, Y, w, h + bar, radius); g.fill(); shadow(g, false);
  g.save(); rr(g, X, Y, w, h + bar, radius); g.clip();
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, X, Y + bar, w, h);
  g.fillStyle = dark ? '#3a3a3e' : '#e4e4e8'; g.fillRect(X, Y, w, bar);
  g.fillStyle = dark ? '#1e1e20' : '#d0d0d6'; g.fillRect(X, Y + bar - 1, w, 1);
  const text = dark ? '#e8e8ea' : '#333';
  if (kind === 'mac' || kind === 'browser') {
    ['#FF5F57', '#FEBC2E', '#28C840'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(X + 28 + i * 26, Y + 28, 8.5, 0, Math.PI * 2); g.fill(); });
  }
  if (kind === 'browser') {
    const ax = X + 120, aw = Math.max(80, w - 160);
    g.fillStyle = dark ? '#2b2b2e' : '#ffffff'; rr(g, ax, Y + 52, aw, 30, 15); g.fill();
    g.fillStyle = dark ? '#aaa' : '#666'; g.font = `500 17px ${SANS}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(`🔒 ${String(options.address || 'example.com').slice(0, 80)}`, ax + 16, Y + 68, aw - 30);
    g.fillStyle = dark ? '#2b2b2e' : '#f1f1f3'; rr(g, X + 120, Y + 10, Math.min(260, w - 140), 36, 10); g.fill();
    g.fillStyle = text; g.font = `500 16px ${SANS}`; g.fillText(String(options.title || 'New tab').slice(0, 30), X + 136, Y + 28, Math.min(230, w - 170));
  } else if (kind === 'mac') {
    g.fillStyle = text; g.font = `600 18px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(options.title || '').slice(0, 60), X + w / 2, Y + bar / 2, w - 200);
  } else {
    g.fillStyle = text; g.font = `400 17px ${SANS}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(String(options.title || '').slice(0, 60), X + 18, Y + bar / 2, w - 220);
    // minimise, maximise, close
    const cy = Y + bar / 2; g.strokeStyle = text; g.lineWidth = 1.5;
    const bx = X + w - 46 * 3;
    g.beginPath(); g.moveTo(bx + 17, cy); g.lineTo(bx + 29, cy); g.stroke();
    g.strokeRect(bx + 46 + 17, cy - 6, 12, 12);
    g.fillStyle = '#C42B1C'; g.fillRect(X + w - 46, Y, 46, bar);
    g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(X + w - 29, cy - 6); g.lineTo(X + w - 17, cy + 6); g.moveTo(X + w - 17, cy - 6); g.lineTo(X + w - 29, cy + 6); g.stroke();
  }
  g.restore();
  return pngResult(c, `${lib.baseName(items[0].file)}-${kind}.png`, 'Your mockup is ready');
}
const screenshotFit = items => oneImage(items) && items[0].kind === 'png' ? 15 : 0;
register({
  id: 'social-mockup-browser', cat, name: 'Put a screenshot in a browser window', help: 'Makes a web page screenshot look neat',
  words: 'browser mockup frame screenshot window chrome safari website mockup generator',
  glyph: '▭', time: '2 sec',
  input: imageInput('Choose a screenshot'), action: 'Make the mockup',
  options: [{ id: 'address', label: 'Web address to show', type: 'text', default: 'example.com' }, { id: 'title', label: 'Tab name', type: 'text', default: 'My website' },
    { id: 'theme', label: 'Colour', type: 'choice', default: 'light', choices: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] }, MOCK_BACK],
  fits: screenshotFit,
  run: ({ items, options }) => windowMock(items, options, 'browser'),
});
register({
  id: 'social-mockup-mac', cat, name: 'Put a screenshot in a Mac window', help: 'The three coloured dots and a shadow',
  words: 'macos mac window frame mockup screenshot apple window chrome traffic lights',
  glyph: '●●●', time: '2 sec',
  input: imageInput('Choose a screenshot'), action: 'Make the mockup',
  options: [{ id: 'title', label: 'Window title (you can leave this empty)', type: 'text', default: '' },
    { id: 'theme', label: 'Colour', type: 'choice', default: 'light', choices: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] }, MOCK_BACK],
  fits: screenshotFit,
  run: ({ items, options }) => windowMock(items, options, 'mac'),
});
register({
  id: 'social-mockup-windows', cat, name: 'Put a screenshot in a Windows window', help: 'A title bar with the close button',
  words: 'windows window frame mockup screenshot title bar pc',
  glyph: '▭×', time: '2 sec',
  input: imageInput('Choose a screenshot'), action: 'Make the mockup',
  options: [{ id: 'title', label: 'Window title', type: 'text', default: 'My app' },
    { id: 'theme', label: 'Colour', type: 'choice', default: 'light', choices: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] }, MOCK_BACK],
  fits: screenshotFit,
  run: ({ items, options }) => windowMock(items, options, 'windows'),
});
register({
  id: 'social-mockup-phone', cat, name: 'Put a screenshot in a phone', help: 'Shows your app or photo on a phone screen',
  words: 'phone mockup iphone android smartphone frame device screenshot mobile mockup generator',
  glyph: '▯', time: '2 sec', verified: CROP_VERIFIED,
  input: imageInput('Choose a screenshot'), action: 'Make the mockup',
  options: [{ id: 'colour', label: 'Phone colour', type: 'choice', default: 'black', choices: [{ value: 'black', label: 'Black' }, { value: 'silver', label: 'Silver' }, { value: 'gold', label: 'Gold' }] }, MOCK_BACK],
  fits: screenshotFit,
  async run({ items, options }) {
    const bmp = await lib.decode(items[0]);
    const aspect = Math.min(21 / 9, Math.max(16 / 9, bmp.height / bmp.width)); // screen shape follows the screenshot, within phone shapes
    const sw = 900, sh = Math.round(sw * aspect), bez = 36, bw = sw + bez * 2, bh = sh + bez * 2;
    const { c, g } = mockCanvas(bw, bh, options.back, 140);
    const X = 140, Y = 140, body = { black: '#1b1b1d', silver: '#cfd2d6', gold: '#e3c9a6' }[options.colour] || '#1b1b1d';
    shadow(g, true); g.fillStyle = body; rr(g, X, Y, bw, bh, 130); g.fill(); shadow(g, false);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 4; rr(g, X + 2, Y + 2, bw - 4, bh - 4, 128); g.stroke();
    g.fillStyle = '#000'; rr(g, X + bez - 6, Y + bez - 6, sw + 12, sh + 12, 104); g.fill();
    g.save(); rr(g, X + bez, Y + bez, sw, sh, 98); g.clip();
    g.imageSmoothingQuality = 'high'; await drawCover(g, bmp, X + bez, Y + bez, sw, sh); g.restore();
    g.fillStyle = '#000'; rr(g, X + bw / 2 - 110, Y + bez + 26, 220, 62, 31); g.fill();
    // side buttons
    g.fillStyle = body; g.fillRect(X - 8, Y + 300, 8, 90); g.fillRect(X - 8, Y + 420, 8, 150); g.fillRect(X + bw, Y + 380, 8, 200);
    return pngResult(c, `${lib.baseName(items[0].file)}-phone.png`, 'Your mockup is ready');
  },
});
register({
  id: 'social-mockup-laptop', cat, name: 'Put a screenshot on a laptop', help: 'Shows your website or slides on a laptop screen',
  words: 'laptop mockup macbook notebook computer frame screenshot device mockup generator',
  glyph: '⌨', time: '2 sec', verified: CROP_VERIFIED,
  input: imageInput('Choose a screenshot'), action: 'Make the mockup',
  options: [{ id: 'colour', label: 'Laptop colour', type: 'choice', default: 'silver', choices: [{ value: 'silver', label: 'Silver' }, { value: 'dark', label: 'Dark grey' }] }, MOCK_BACK],
  fits: screenshotFit,
  async run({ items, options }) {
    const bmp = await lib.decode(items[0]);
    const sw = 1600, sh = 1000, bez = 40, lw = sw + bez * 2, lh = sh + bez * 2 + 20, baseH = 56, baseW = lw + 240;
    const { c, g } = mockCanvas(baseW, lh + baseH, options.back, 120);
    const dark = options.colour === 'dark';
    const X = 120 + 120, Y = 120;
    shadow(g, true); g.fillStyle = '#111'; rr(g, X, Y, lw, lh, 34); g.fill(); shadow(g, false);
    g.strokeStyle = dark ? '#555' : '#b9bcc2'; g.lineWidth = 6; rr(g, X + 3, Y + 3, lw - 6, lh - 6, 32); g.stroke();
    g.fillStyle = '#333'; g.beginPath(); g.arc(X + lw / 2, Y + bez / 2 + 2, 6, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.rect(X + bez, Y + bez, sw, sh); g.clip();
    g.imageSmoothingQuality = 'high'; await drawCover(g, bmp, X + bez, Y + bez, sw, sh); g.restore();
    // the base
    const bx = 120, by = Y + lh;
    const gr = g.createLinearGradient(0, by, 0, by + baseH);
    gr.addColorStop(0, dark ? '#6b6e74' : '#e2e4e8'); gr.addColorStop(1, dark ? '#3c3e42' : '#a9adb4');
    shadow(g, true); g.fillStyle = gr; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + baseW, by); g.lineTo(bx + baseW - 40, by + baseH); g.lineTo(bx + 40, by + baseH); g.closePath(); g.fill(); shadow(g, false);
    g.fillStyle = dark ? '#4a4c50' : '#c4c7cc'; rr(g, bx + baseW / 2 - 150, by, 300, 16, 8); g.fill();
    return pngResult(c, `${lib.baseName(items[0].file)}-laptop.png`, 'Your mockup is ready');
  },
});

// ── Text tools for posts ──
const isText = items => items.length === 1 && ['text', 'markdown'].includes(items[0].kind);
const graphemes = s => { try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].length; } catch { return [...s].length; } };

register({
  id: 'social-count', cat, name: 'Count letters for a post', help: 'Will it fit on X, Instagram, LinkedIn, TikTok or YouTube?',
  words: 'social media character counter twitter x character count 280 instagram caption 2200 linkedin 3000 tiktok youtube title description limit length checker',
  glyph: '280', time: 'Instant', isNew: true,
  verified: 'Tested: links always count as 23 on X, plain English counts its exact length, and nothing counts more than double.',
  input: { type: 'text', label: 'Type or paste your post', placeholder: 'What’s happening?' }, live: true,
  fits: items => isText(items) && (items[0].text || '').length < 6000 ? 30 : 0,
  async run({ text }) {
    const a = await api(), b = enc(text || '');
    const x = Number(a.xCount(b)), links = Number(a.urlCount(b)), chars = graphemes(text || ''), cps = [...(text || '')].length;
    const tags = ((text || '').match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
    const row = (net, used, limit) => [net, used.toLocaleString(), limit.toLocaleString(), used <= limit ? `${(limit - used).toLocaleString()} left` : `${(used - limit).toLocaleString()} too many`];
    const rows = [
      row('X (Twitter)', x, 280), row('Threads', chars, 500), row('Bluesky', chars, 300), row('Instagram caption', cps, 2200),
      row('LinkedIn post', cps, 3000), row('Facebook post', cps, 63206), row('TikTok caption', cps, 4000),
      row('YouTube title', cps, 100), row('YouTube description', cps, 5000), row('Pinterest description', cps, 500),
    ];
    const left = 280 - x;
    return {
      headline: left >= 0 ? `${x} of 280 on X` : `${-left} too many for X`,
      sub: `${chars.toLocaleString()} letters and spaces${links ? ` · ${lib.plural(links, 'link')} (X counts each as 23)` : ''}${tags ? ` · ${lib.plural(tags, 'hashtag')}${tags > 30 ? ' (Instagram allows 30)' : ''}` : ''}`,
      table: { head: ['Where', 'Used', 'Limit', ''], rows },
    };
  },
});

const BLANK = '⠀';
register({
  id: 'social-caption-format', cat, name: 'Keep line breaks in an Instagram caption', help: 'So your empty lines don’t disappear',
  words: 'instagram caption formatter line breaks spacer blank lines paragraphs invisible character',
  glyph: '¶', time: 'Instant',
  input: { type: 'text', label: 'Paste your caption', placeholder: 'First line\n\nA new paragraph\n\n#sunday #walk' }, live: true,
  options: [{ id: 'with', label: 'Fill empty lines with', type: 'choice', default: 'blank', choices: [
    { value: 'blank', label: 'An invisible character', help: 'Looks empty, and Instagram keeps it' }, { value: 'dot', label: 'A dot', help: 'Works everywhere' }] }],
  fits: items => isText(items) ? 15 : 0,
  async run({ text, options }) {
    if (!String(text || '').trim()) return { headline: 'Paste your caption above', sub: 'Empty lines will be kept when you post it.' };
    const fill = options.with === 'dot' ? '.' : BLANK;
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[ \t ]+$/, ''));
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
    const out = lines.map(l => l.trim() ? l : fill).join('\n');
    return { ...lib.textResult(out, 'caption.txt', 'Ready to paste', 'Copy it, then paste it into Instagram.') };
  },
});

register({
  id: 'social-line-breaks', cat, name: 'Fix the line breaks in a post', help: 'Space it out, or join broken lines back up',
  words: 'line break formatter remove line breaks add line breaks paragraphs spacing linkedin post formatter join lines',
  glyph: '↵', time: 'Instant',
  input: { type: 'text', label: 'Paste your text' }, live: true,
  options: [{ id: 'mode', label: 'What should happen?', type: 'choice', default: 'space', choices: [
    { value: 'space', label: 'A blank line after each line', help: 'Easy to read on LinkedIn and Facebook' },
    { value: 'join', label: 'Join broken lines into paragraphs', help: 'For text copied from a PDF or email' },
    { value: 'tidy', label: 'Remove extra blank lines', help: 'At most one empty line in a row' },
    { value: 'one', label: 'Put it all on one line' }] }],
  fits: items => isText(items) ? 15 : 0,
  async run({ text, options }) {
    if (!String(text || '').trim()) return { headline: 'Paste your text above', sub: 'The result shows here as you type.' };
    const t = String(text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    let out;
    if (options.mode === 'join') out = t.split(/\n\s*\n+/).map(p => p.replace(/-\n(?=\p{Ll})/gu, '').replace(/\s*\n\s*/g, ' ')).join('\n\n');
    else if (options.mode === 'tidy') out = t.replace(/\n{3,}/g, '\n\n');
    else if (options.mode === 'one') out = t.replace(/\s*\n\s*/g, ' ');
    else out = t.split('\n').filter(l => l.trim()).join('\n\n');
    return lib.textResult(out, 'post.txt', 'Done', 'Copy it, then paste it into your post.');
  },
});

const camel = s => s.split(/[^\p{L}\p{N}_]+/u).filter(Boolean).map(w => w[0].toLocaleUpperCase() + w.slice(1)).join('');
register({
  id: 'social-hashtags', cat, name: 'Turn words into hashtags', help: 'Words in, #CamelCase hashtags out, with no repeats',
  words: 'hashtag generator formatter maker camelcase instagram tiktok tags remove duplicates',
  glyph: '#', time: 'Instant',
  input: { type: 'text', label: 'Type words or phrases, one per line or with commas', placeholder: 'garden, summer flowers, tomato plants\nnew york city' }, live: true,
  options: [
    { id: 'style', label: 'Style', type: 'choice', default: 'camel', choices: [{ value: 'camel', label: '#CamelCase', help: 'Easier to read' }, { value: 'lower', label: '#lowercase' }] },
    { id: 'sep', label: 'Put them', type: 'choice', default: 'space', choices: [{ value: 'space', label: 'On one line' }, { value: 'line', label: 'One per line' }] },
  ],
  async run({ text, options }) {
    const t = String(text || '');
    const phrases = /[,\n#;]/.test(t) ? t.split(/[,\n#;]+/) : t.split(/\s+/);
    const seen = new Set(), out = [];
    for (const p of phrases) {
      let tag = camel(p);
      if (!tag) continue;
      if (options.style === 'lower') tag = tag.toLocaleLowerCase();
      const key = tag.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); out.push(`#${tag}`);
    }
    if (!out.length) return { headline: 'Type some words above', sub: 'Each word or phrase becomes one hashtag.' };
    const res = lib.textResult(out.join(options.sep === 'line' ? '\n' : ' '), 'hashtags.txt', lib.plural(out.length, 'hashtag'),
      out.length > 30 ? 'Instagram allows 30 hashtags on a post. Keep the best 30.' : 'Copy them, then paste them into your post.');
    return res;
  },
});

const THREAD_LIMITS = { x: 280, bluesky: 300, threads: 500, mastodon: 500 };
register({
  id: 'social-thread', cat, name: 'Split long text into a thread', help: 'Numbered posts that each fit, split at the end of a sentence',
  words: 'thread splitter maker twitter x thread tweet splitter threads bluesky mastodon long post split 280',
  glyph: '1/3', time: 'Instant', isNew: true,
  verified: 'Tested: no post in the thread is over the limit, and joining the posts gives back your words in the same order.',
  input: { type: 'text', label: 'Paste your long text' }, live: true,
  options: [{ id: 'where', label: 'Where will you post it?', type: 'choice', default: 'x', choices: [
    { value: 'x', label: 'X (Twitter), 280' }, { value: 'bluesky', label: 'Bluesky, 300' }, { value: 'threads', label: 'Threads, 500' }, { value: 'mastodon', label: 'Mastodon, 500' }] }],
  fits: items => isText(items) && (items[0].text || '').length > 300 ? 25 : 0,
  async run({ text, options }) {
    const limit = THREAD_LIMITS[options.where] || 280;
    const a = await api();
    const raw = dec(a.thread(enc(String(text || '')), limit));
    if (!raw) return { headline: 'Paste your text above', sub: 'It will be split into posts that each fit.' };
    const posts = raw.split('\x1e');
    const rows = posts.map((p, i) => [`Post ${i + 1}`, `${Number(a.xCount(enc(p)))} of ${limit}`]);
    const out = posts.join('\n\n————————\n\n');
    return { ...lib.textResult(out, 'thread.txt', posts.length === 1 ? 'It fits in one post' : `${posts.length} posts`, posts.length === 1 ? 'No need to split it. Copy it and post it.' : 'Copy each post in turn, or save them all.'), rows };
  },
});
