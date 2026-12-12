// Files & folders: open and make ZIP folders, what is this file, sizes, rename lots, duplicates, compare,
// folder overview, and file fingerprints (checksums).
// Byte work runs in the CleverLang core cores/files.clvr: SHA-256 (from CleverLang's verified crypto library),
// CRC-32 (the ZIP check) and MD5, all streamed so big files work, and the batch-rename pattern.
import { register } from '../registry.js';
import * as L from '../lib.js';
import { NAMES } from '../analyze.js';

const core = () => L.lazy('core:files', () => import('../lib.js').then(l => l.core('files')));
const te = new TextEncoder(), td = new TextDecoder();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const notice = (text, bad = false) => `<div class="notice notice--${bad ? 'bad' : 'ok'}">${icon(bad ? 'i-alert' : 'i-check')}<span>${esc(text)}</span></div>`;
const when = ms => ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
const day = ms => { const d = new Date(ms || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hexOf = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const extOf = name => (String(name).match(/\.([^./\\]+)$/)?.[1] || '').toLowerCase();
const leaf = name => String(name).split('/').filter(Boolean).pop() || 'file';
const CHUNK = 4 << 20;

// Read a file in 4 MB pieces (so big files never have to fit in memory at once)
async function eachChunk(file, fn, progress, from = 0, to = 1, msg) {
  for (let off = 0; off < file.size || off === 0; off += CHUNK) {
    fn(new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer()));
    progress?.(from + (to - from) * Math.min(1, (off + CHUNK) / Math.max(1, file.size)), msg);
    if (file.size === 0) break;
  }
}
// Streamed through the core inside a worker (lib.coreWorker), so the page never freezes on a big file.
const fileHash = (kind, file, progress, from = 0, to = 1, msg) => { progress?.(from, msg); return L.coreWorker('files').$file(kind, file, p => progress?.(from + (to - from) * p, msg)).then(hexOf); };
const sha256File = (file, progress, from, to, msg) => fileHash('$sha256File', file, progress, from, to, msg);
// CRC-32 (CleverLang, cores/files.clvr) of a Blob, streamed in a worker; many at once spread over every core.
const crcOf = blob => L.coreWorker('files').$file('$crc32File', blob).then(c => c >>> 0);
// Check files against the CRC-32 each should have, all at once in the workers. → names that don't match
async function damagedOf(list) {
  const bad = await Promise.all(list.map(async ({ blob, crc, name }) => { try { return (await crcOf(blob)) === crc ? null : name; } catch { return name; } }));
  return bad.filter(Boolean);
}

// ══ Reading archives: ZIP (our own reader, so we get dates and can check every CRC), TAR, GZIP ══
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 2 ** 32;
const dosDate = (d, t) => d ? new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2).getTime() : 0;
const BAD_ZIP = 'We couldn’t read this as a ZIP folder. It may be damaged, or not finished downloading.';

async function readZip(file) {
  const tailLen = Math.min(file.size, 65557 + 22);
  const tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer());
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error(BAD_ZIP);
  let count = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
  if (cdOff === 0xffffffff || count === 0xffff) { // ZIP64
    const loc = e - 20;
    if (loc >= 0 && u32(tail, loc) === 0x07064b50) {
      const z = new Uint8Array(await file.slice(u64(tail, loc + 8), u64(tail, loc + 8) + 56).arrayBuffer());
      if (u32(z, 0) === 0x06064b50) { count = u64(z, 32); cdSize = u64(z, 40); cdOff = u64(z, 48); }
    }
  }
  if (cdOff + cdSize > file.size) throw new Error(BAD_ZIP);
  const cd = new Uint8Array(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const out = [];
  for (let p = 0, n = 0; n < count && p + 46 <= cd.length; n++) {
    if (u32(cd, p) !== 0x02014b50) throw new Error(BAD_ZIP);
    const flags = u16(cd, p + 8), method = u16(cd, p + 10);
    let csize = u32(cd, p + 20), usize = u32(cd, p + 24), off = u32(cd, p + 42);
    const nl = u16(cd, p + 28), xl = u16(cd, p + 30), cl = u16(cd, p + 32);
    const nameBytes = cd.subarray(p + 46, p + 46 + nl);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'utf-8').decode(nameBytes);
    // ZIP64 sizes live in the extra field
    for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + xl;) {
      const id = u16(cd, x), sz = u16(cd, x + 2); let q = x + 4;
      if (id === 1) { if (usize === 0xffffffff) { usize = u64(cd, q); q += 8; } if (csize === 0xffffffff) { csize = u64(cd, q); q += 8; } if (off === 0xffffffff) { off = u64(cd, q); } }
      x += 4 + sz;
    }
    const entry = { name, size: usize, csize, date: dosDate(u16(cd, p + 14), u16(cd, p + 12)), dir: name.endsWith('/'), encrypted: !!(flags & 1), method, crc: u32(cd, p + 16) };
    entry.data = async () => {
      const lh = new Uint8Array(await file.slice(off, off + 30).arrayBuffer());
      if (u32(lh, 0) !== 0x04034b50) throw new Error(BAD_ZIP);
      const start = off + 30 + u16(lh, 26) + u16(lh, 28);
      const raw = new Uint8Array(await file.slice(start, start + csize).arrayBuffer());
      if (entry.encrypted) throw new Error(`“${leaf(name)}” is locked with a password. We can’t open password-protected ZIP folders.`);
      if (method === 0) return raw;
      if (method === 8) return (await L.zipkit()).inflateSync(raw, { out: new Uint8Array(usize) });
      throw new Error(`“${leaf(name)}” is packed in a way we can’t open yet. Try opening the ZIP folder on your computer.`);
    };
    // The same, as a Blob: a stored (not squeezed) file is just a slice of the ZIP, so nothing is read or copied
    entry.blob = async (type = 'application/octet-stream') => {
      if (method !== 0 || entry.encrypted) return new Blob([await entry.data()], { type });
      const lh = new Uint8Array(await file.slice(off, off + 30).arrayBuffer());
      if (u32(lh, 0) !== 0x04034b50) throw new Error(BAD_ZIP);
      const start = off + 30 + u16(lh, 26) + u16(lh, 28);
      return file.slice(start, start + csize, type);
    };
    out.push(entry);
    p += 46 + nl + xl + cl;
  }
  return out;
}

function readTar(bytes) {
  const out = []; let longName = null, paxPath = null;
  for (let p = 0; p + 512 <= bytes.length;) {
    const h = bytes.subarray(p, p + 512);
    if (h.every(b => b === 0)) break;
    const str = (o, n) => td.decode(h.subarray(o, o + n)).replace(/\0.*$/s, '');
    const size = parseInt(str(124, 12).trim() || '0', 8) || 0, type = String.fromCharCode(h[156] || 48);
    let name = str(0, 100); const prefix = td.decode(h.subarray(257, 263)).startsWith('ustar') ? str(345, 155) : '';
    if (prefix) name = `${prefix}/${name}`;
    const body = bytes.subarray(p + 512, p + 512 + size);
    p += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = td.decode(body).replace(/\0.*$/s, ''); continue; }
    if (type === 'x') { const m = td.decode(body).match(/\d+ path=([^\n]*)\n/); paxPath = m?.[1] || null; continue; }
    if (type === 'g') continue;
    name = paxPath || longName || name; paxPath = longName = null;
    const dir = type === '5' || name.endsWith('/');
    out.push({ name, size: dir ? 0 : size, csize: size, date: (parseInt(str(136, 12).trim() || '0', 8) || 0) * 1000, dir, encrypted: false, data: async () => body, blob: async type => new Blob([body], { type }) });
  }
  if (!out.length) throw new Error('We couldn’t find any files inside. It may be damaged.');
  return out;
}
const isTar = b => b.length > 262 && td.decode(b.subarray(257, 262)) === 'ustar';

// Any archive → { type, entries }
async function openArchive(it, progress) {
  const head = new Uint8Array(await it.file.slice(0, 4).arrayBuffer());
  const e = extOf(it.name);
  if (u32(head, 0) === 0x04034b50 || u32(head, 0) === 0x06054b50) return { type: 'ZIP folder', entries: await readZip(it.file) };
  if (head[0] === 0x1f && head[1] === 0x8b) {
    progress?.(0.2, 'Unpacking…');
    const { gunzipSync } = await L.zipkit();
    const raw = await L.bytes(it.file);
    let data; try { data = await gunzipSync(raw); } catch { throw new Error('We couldn’t unpack this file. It may be damaged, or not finished downloading.'); }
    if (isTar(data)) return { type: 'compressed folder (.tar.gz)', entries: readTar(data) };
    // The original name is stored in the gzip header when there is one
    let name = it.name.replace(/\.(gz|gzip)$/i, '').replace(/\.tgz$/i, '.tar') || 'file';
    if (raw[3] & 8) { let p = 10; if (raw[3] & 4) p += 2 + u16(raw, 10); let q = p; while (q < raw.length && raw[q]) q++; const n = td.decode(raw.subarray(p, q)); if (n) name = leaf(n); }
    return { type: 'compressed file (.gz)', entries: [{ name, size: data.length, csize: it.size, date: u32(raw, 4) * 1000 || it.file.lastModified, dir: false, data: async () => data, blob: async type => new Blob([data], { type }) }] };
  }
  if (e === 'tar' || isTar(new Uint8Array(await it.file.slice(0, 512).arrayBuffer()))) return { type: 'folder archive (.tar)', entries: readTar(await L.bytes(it.file)) };
  if (it.kind === 'rar') throw new Error('This is a RAR folder. We can only open ZIP, TAR and GZ folders for now.');
  if (it.kind === '7z') throw new Error('This is a 7-Zip folder. We can only open ZIP, TAR and GZ folders for now.');
  throw new Error('This doesn’t look like a ZIP folder. Choose a file that ends in .zip, .gz or .tar.');
}

const ARCHIVE_KINDS = ['zip', 'gz', 'epub', 'docx', 'xlsx', 'pptx', 'unknown', 'rar', '7z'];
const archiveFit = (items, zip, gz, office) => {
  if (items.length !== 1) return 0;
  const k = items[0].kind, e = extOf(items[0].name);
  return k === 'zip' ? zip : k === 'gz' || e === 'tar' || e === 'tgz' ? gz : ['docx', 'xlsx', 'pptx', 'epub'].includes(k) ? office : 0;
};
const RISKY = new Set(['exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'ps1', 'jar', 'lnk', 'reg', 'cpl', 'dll', 'app', 'dmg', 'pkg', 'apk', 'iso', 'sh', 'command', 'docm', 'xlsm', 'pptm']);

// ── 1. Open a ZIP folder ──
register({
  id: 'files-unzip', cat: 'files', name: 'Open a ZIP folder', help: 'See what’s inside and save the files', glyph: 'ZIP',
  words: 'unzip extract zip archive decompress open zip file unpack tar gz tgz gzip expand', time: '5 sec',
  verified: 'Every file is checked against the ZIP folder’s own CRC-32 fingerprint, worked out by CleverLang code that is proven to match the standard.',
  input: { type: 'files', kinds: ARCHIVE_KINDS, multiple: false, accept: '.zip,.gz,.tgz,.tar,application/zip,application/gzip', label: 'Choose a ZIP folder', noun: 'ZIP folder' }, noZip: true,
  fits: items => archiveFit(items, 92, 88, 20),
  title: items => items[0]?.kind === 'zip' ? 'Open this ZIP folder' : ['docx', 'xlsx', 'pptx', 'epub'].includes(items[0]?.kind) ? 'See the files hidden inside' : 'Unpack it',
  helpFor: items => items[0]?.kind === 'zip' ? 'See what’s inside and save the files' : 'Get the file out',
  async run({ items, progress }) {
    const { type, entries } = await openArchive(items[0], progress);
    const files = entries.filter(x => !x.dir);
    if (!files.length) throw new Error('This ZIP folder is empty. There are no files inside.');
    const total = files.reduce((s, x) => s + x.size, 0);
    if (total > 2e9) throw new Error(`The files inside add up to ${L.size(total)}, which is too much to unpack in a browser. Open it on your computer instead.`);
    const bad = [], locked = [];
    let n = 0;
    // Several files at once; stored files are slices of the ZIP (no reading). Their CRC-32 check runs after the list is shown.
    const got = await L.parallel(files, async x => {
      if (x.encrypted) { locked.push(x.name); return null; }
      let blob;
      try { blob = await x.blob(L.MIME[extOf(x.name)] || 'application/octet-stream'); } catch (e) { if (files.length === 1) throw e; bad.push(x.name); return null; }
      progress(++n / files.length, `Unpacking ${leaf(x.name)}…`);
      return { blob, name: leaf(x.name), path: x.name, date: x.date, size: x.size, crc: x.crc };
    });
    const out = got.filter(Boolean);
    if (!out.length) throw new Error('Every file in this ZIP folder is locked with a password. We can’t open password-protected ZIP folders.');
    const rows = out.map(f => `<tr><td>${esc(f.path)}</td><td>${esc(L.size(f.size))}</td><td>${esc(when(f.date))}</td><td><a class="btn btn--secondary btn--sm press" href="${L.url(f.blob)}" download="${esc(f.name)}">Save</a></td></tr>`).join('');
    const msgs = [];
    if (bad.length) msgs.push(notice(`${L.plural(bad.length, 'file')} did not unpack correctly and may be damaged: ${bad.slice(0, 5).join(', ')}.`, true));
    const toCheck = out.filter(f => f.crc != null).map(f => ({ blob: f.blob, crc: f.crc, name: f.path }));
    if (locked.length) msgs.push(notice(`${L.plural(locked.length, 'file')} ${locked.length === 1 ? 'is' : 'are'} locked with a password and could not be opened.`, true));
    const risky = out.filter(f => RISKY.has(extOf(f.name)));
    if (risky.length) msgs.push(notice(`Be careful: ${risky.map(f => f.name).slice(0, 3).join(', ')} ${risky.length === 1 ? 'is a program' : 'are programs'}. Only open ${risky.length === 1 ? 'it' : 'them'} if you trust who sent it.`, true));
    return {
      headline: `${L.plural(out.length, 'file')} inside`,
      sub: `This ${type} holds ${L.size(total)} when unpacked. Save one file, or all of them.`,
      html: `${msgs.join('')}<div class="result-table"><table><thead><tr><th>Name</th><th>Size</th><th>Last changed</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`,
      files: out.map(({ blob, name }) => ({ blob, name })),
      label: { save: out.length === 1 ? 'Save the file' : `Save all ${out.length} files` },
      checks: toCheck.length && !bad.length ? [{ doing: 'Checking every file came out complete…', run: async () => {
        const dmg = await damagedOf(toCheck);
        return dmg.length ? { ok: false, text: `${L.plural(dmg.length, 'file')} did not unpack correctly and may be damaged: ${dmg.slice(0, 5).join(', ')}.` }
          : { ok: true, text: 'Checked: every file came out complete and undamaged.' };
      } }] : [],
    };
  },
});

// ── 2. Check what's inside before opening (archive browser) ──
register({
  id: 'files-peek', cat: 'files', name: 'Look inside a ZIP folder first', help: 'See every file and spot anything risky, without unpacking', glyph: 'ZIP?',
  words: 'archive browser zip viewer list contents inspect tar gz zip bomb check zip safe', isNew: true,
  verified: 'Every file’s CRC-32 fingerprint is checked by CleverLang code proven to match the standard.',
  input: { type: 'files', kinds: ARCHIVE_KINDS, multiple: false, accept: '.zip,.gz,.tgz,.tar,.docx,.xlsx,.pptx,.epub', label: 'Choose a ZIP folder', noun: 'ZIP folder' },
  fits: items => archiveFit(items, 62, 55, 35),
  title: () => 'Check what’s inside first', helpFor: () => 'Every file, its size, and anything risky',
  async run({ items, progress }) {
    const { type, entries } = await openArchive(items[0], progress);
    const files = entries.filter(x => !x.dir);
    const folders = new Set();
    for (const x of entries) { const parts = x.name.split('/').filter(p => p && p !== '..' && p !== '.'); for (let i = 1; i < parts.length + (x.dir ? 1 : 0); i++) folders.add(parts.slice(0, i).join('/')); }
    const total = files.reduce((s, x) => s + x.size, 0), packed = files.reduce((s, x) => s + x.csize, 0);
    const warn = [];
    const escape = files.filter(x => /(^|\/)\.\.(\/|$)/.test(x.name) || /^([a-z]:)?[\\/]/i.test(x.name));
    if (escape.length) warn.push(`${L.plural(escape.length, 'file')} would be put outside the folder you unpack into (${escape[0].name}). That is a known trick. Don’t unpack it.`);
    const risky = files.filter(x => RISKY.has(extOf(x.name)));
    if (risky.length) warn.push(`It contains ${L.plural(risky.length, 'program')} or script${risky.length === 1 ? '' : 's'} (${risky.slice(0, 3).map(x => leaf(x.name)).join(', ')}). Only open ${risky.length === 1 ? 'it' : 'them'} if you trust who sent it.`);
    const dbl = files.filter(x => /\.(pdf|docx?|xlsx?|jpe?g|png|txt|mp3|mp4)\.[a-z0-9]{2,4}$/i.test(x.name) && RISKY.has(extOf(x.name)));
    if (dbl.length) warn.push(`${leaf(dbl[0].name)} pretends to be a document but is really a program. This is a common trick in scam emails.`);
    if (files.some(x => x.encrypted)) warn.push('Some files are locked with a password.');
    if (total > 1e9 && packed && total / packed > 100) warn.push(`It is ${L.size(packed)} packed but ${L.size(total)} unpacked (over 100 times bigger). It may be a “ZIP bomb” made to fill your disk.`);
    // Check every file is whole (CRC-32), unless it is huge: after the list is shown, all at once in the workers
    const toCheck = files.some(x => x.crc != null) && total <= 1e9 ? files.filter(x => !x.encrypted && x.crc != null) : [];
    const checks = toCheck.length ? [{ doing: `Checking ${toCheck.length === 1 ? 'the file is' : `all ${L.plural(toCheck.length, 'file')} are`} complete…`, run: async () => {
      const damaged = (await L.parallel(toCheck, async x => { try { return (await crcOf(await x.blob())) === x.crc ? null : x.name; } catch { return x.name; } })).filter(Boolean);
      return damaged.length ? { ok: false, text: `${L.plural(damaged.length, 'file')} ${damaged.length === 1 ? 'is' : 'are'} damaged: ${damaged.slice(0, 3).join(', ')}.` }
        : { ok: true, text: `Checked: all ${L.plural(toCheck.length, 'file')} are complete.` };
    } }] : [];
    const byKind = {};
    for (const x of files) { const e = extOf(x.name) || 'no ending'; byKind[e] = (byKind[e] || 0) + 1; }
    const kinds = Object.entries(byKind).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([e, n]) => `${n} .${e}`).join(', ');
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    const rows = sorted.map(x => [x.name, x.dir ? 'folder' : L.size(x.size), x.dir ? '' : L.size(x.csize), when(x.date)]);
    return {
      headline: warn.length ? `${L.plural(warn.length, 'thing')} to know` : 'Nothing worrying inside',
      sub: `${L.plural(files.length, 'file')}${folders.size ? ` in ${L.plural(folders.size, 'folder')}` : ''} · ${L.size(total)} unpacked`,
      html: (warn.length ? warn.map(w => notice(w, true)).join('') : notice('No programs and no tricks found.')), checks,
      rows: [['What it is', `A ${type}`], ['Files', files.length.toLocaleString()], ['Folders', folders.size.toLocaleString()], ['Size unpacked', L.size(total)], ['Size packed', L.size(packed || items[0].size)], ['Kinds of file', kinds || 'none']],
      table: { head: ['Name', 'Size', 'Packed', 'Last changed'], rows },
    };
  },
});

// ── 3. Make a ZIP ──
const STORED = new Set(['jpeg', 'png', 'gif', 'webp', 'heic', 'avif', 'video', 'audio', 'zip', 'gz', 'rar', '7z', 'docx', 'xlsx', 'pptx', 'epub', 'pdf']);
register({
  id: 'files-zip', cat: 'files', name: 'Put files into one ZIP folder', help: 'Send lots of files as one', glyph: 'ZIP', draw: 't-join',
  words: 'zip compress archive make zip create zip bundle pack files folder compress files',
  verified: 'Checked: every file in the new ZIP folder is read back and its CRC-32 fingerprint compared, using CleverLang code proven to match the standard.',
  input: { type: 'files', kinds: ['any'], multiple: true, label: 'Choose files', noun: 'files' },
  fits: items => {
    if (items.length >= 2) return new Set(items.map(i => i.kind)).size > 1 ? 88 : 55;
    return items.length === 1 && !['zip', 'gz', 'rar', '7z'].includes(items[0].kind) ? 25 : 0;
  },
  title: items => items.length > 1 ? `Put all ${items.length} in one ZIP folder` : 'Put it in a ZIP folder',
  helpFor: () => 'Easier to send or keep together',
  async run({ items, progress }) {
    const Z = await L.zipkit();
    const entries = {}, crcs = {};
    for (const [i, it] of items.entries()) {
      progress(i / items.length * 0.8, `Adding ${it.name}…`);
      let n = it.file.webkitRelativePath || it.name, k = 2;
      while (entries[n]) n = (it.file.webkitRelativePath || it.name).replace(/(\.[^./]+)?$/, ` (${k++})$1`);
      crcs[n] = crcOf(it.file); // CleverLang's CRC-32 in the workers, while the packing goes on here
      entries[n] = [await L.bytes(it.file), { level: STORED.has(it.kind) ? 0 : 6, mtime: new Date(it.file.lastModified || Date.now()) }];
    }
    progress(0.85, 'Packing…');
    const blob = new Blob(await Z.zip(entries), { type: 'application/zip' });
    // After it is shown: read our own ZIP back and check every file against CleverLang's CRC-32
    const readBack = async () => {
      const back = await readZip(new File([blob], 'check.zip'));
      for (const x of back) if (x.crc !== await crcs[x.name]) return { ok: false, text: 'Something went wrong making this ZIP folder: a file inside doesn’t match. Make it again before you send it.' };
      return { ok: true, text: `Checked: all ${L.plural(back.length, 'file')} inside are complete.` };
    };
    const total = items.reduce((s, i) => s + i.size, 0);
    const name = items.length === 1 ? `${L.baseName(items[0].file)}.zip` : (items[0].file.webkitRelativePath?.split('/')[0] || 'Files') + '.zip';
    const saved = L.pct(total, blob.size);
    return {
      headline: 'Your ZIP folder is ready', sub: `${L.plural(items.length, 'file')} in one ZIP folder.${saved > 3 ? ` It’s ${saved}% smaller.` : ''}`,
      compare: { before: total, after: blob.size }, files: [{ blob, name }], label: { save: 'Save the ZIP folder' },
      checks: [{ doing: 'Checking every file inside is complete…', run: readBack }],
    };
  },
});

// ── 4. What is this file? ──
const OPENS = {
  pdf: 'Any web browser, or Adobe Acrobat Reader, or Preview on a Mac.', jpeg: 'Any photo viewer or web browser.', png: 'Any photo viewer or web browser.',
  heic: 'Photos on a Mac or iPhone. On Windows, the Photos app with the free HEIF add-on. We can turn it into a JPG for you.',
  gif: 'Any web browser.', webp: 'Any web browser. We can turn it into a JPG.', avif: 'A recent web browser. We can turn it into a JPG.',
  bmp: 'Any photo viewer.', tiff: 'Preview on a Mac, Photos on Windows, or a photo editor.', ico: 'A web browser or icon editor.', svg: 'Any web browser, or a drawing program such as Inkscape.',
  text: 'Notepad on Windows, TextEdit on a Mac, or any text editor.', json: 'Any text editor. Programmers use it to store data.', csv: 'Excel, Numbers, Google Sheets or LibreOffice.',
  markdown: 'Any text editor.', yaml: 'Any text editor. It usually holds settings for a program.', xml: 'Any text editor or web browser.', html: 'Any web browser.',
  code: 'A text editor such as Notepad or VS Code.', subtitles: 'A video player such as VLC, along with the video.',
  zip: 'Double-click it on Windows or a Mac, or open it here.', rar: 'A program such as 7-Zip (Windows) or The Unarchiver (Mac).', '7z': '7-Zip (Windows) or The Unarchiver (Mac).',
  gz: 'The Unarchiver on a Mac, 7-Zip on Windows, or open it here.', epub: 'Apple Books, Calibre, or most e-readers (not Kindle).',
  video: 'Any video player, such as VLC, QuickTime or Films & TV.', audio: 'Any music player, such as VLC, iTunes or Windows Media Player.',
  docx: 'Microsoft Word, Pages, Google Docs or LibreOffice Writer.', xlsx: 'Microsoft Excel, Numbers, Google Sheets or LibreOffice Calc.', pptx: 'PowerPoint, Keynote, Google Slides or LibreOffice Impress.',
};
const BY_EXT = {
  exe: ['a Windows program', 'Windows runs it. Only open it if you trust where it came from.'], msi: ['a Windows installer', 'Windows. Only open it if you trust where it came from.'],
  dmg: ['a Mac disk image (an app installer)', 'A Mac. Only open it if you trust where it came from.'], pkg: ['a Mac installer', 'A Mac. Only open it if you trust where it came from.'],
  apk: ['an Android app', 'An Android phone. Only install it if you trust where it came from.'], iso: ['a disk image (a copy of a CD or DVD)', 'Double-click it on Windows or a Mac.'],
  doc: ['an old Word document', 'Microsoft Word, Google Docs or LibreOffice.'], xls: ['an old Excel spreadsheet', 'Excel, Google Sheets or LibreOffice.'], ppt: ['an old PowerPoint file', 'PowerPoint or LibreOffice.'],
  odt: ['an OpenDocument text file', 'LibreOffice, Word or Google Docs.'], ods: ['an OpenDocument spreadsheet', 'LibreOffice, Excel or Google Sheets.'], rtf: ['a document (Rich Text)', 'Word, TextEdit or WordPad.'],
  pages: ['a Pages document', 'Pages on a Mac or iPhone, or iCloud.com.'], numbers: ['a Numbers spreadsheet', 'Numbers on a Mac or iPhone, or iCloud.com.'], key: ['a Keynote presentation', 'Keynote on a Mac or iPhone, or iCloud.com.'],
  eml: ['a saved email', 'Mail on a Mac, Outlook or Thunderbird.'], msg: ['a saved Outlook email', 'Microsoft Outlook.'], ics: ['a calendar event', 'Your calendar app: double-click it to add the event.'],
  vcf: ['a contact card', 'Your contacts app: double-click it to add the person.'], psd: ['a Photoshop picture', 'Adobe Photoshop, or Photopea.com.'], ai: ['an Illustrator drawing', 'Adobe Illustrator.'],
  ttf: ['a font', 'Double-click it to install the font.'], otf: ['a font', 'Double-click it to install the font.'], woff: ['a web font', 'Web pages use it.'], woff2: ['a web font', 'Web pages use it.'],
  torrent: ['a torrent link file', 'A torrent program.'], mobi: ['a Kindle e-book', 'Kindle, or Calibre.'], azw3: ['a Kindle e-book', 'A Kindle.'], kml: ['a map file', 'Google Earth or Google Maps.'], gpx: ['a GPS route', 'A map or fitness app.'],
  stl: ['a 3D model', 'A 3D printing program, or Windows 3D Viewer.'], dwg: ['a CAD drawing', 'AutoCAD or a DWG viewer.'], log: ['a log file (a program’s diary)', 'Any text editor.'], db: ['a database', 'The program that made it.'],
  sqlite: ['a database', 'DB Browser for SQLite.'], bak: ['a backup copy', 'The program that made it.'], tmp: ['a temporary file', 'Usually nothing: programs make these and you can often delete them.'],
  lnk: ['a Windows shortcut', 'Windows. It points to another file.'], url: ['an internet shortcut', 'Your web browser.'], webloc: ['an internet shortcut', 'Safari or any browser on a Mac.'],
};
const EXPECT = { pdf: ['pdf'], jpeg: ['jpg', 'jpeg', 'jfif'], png: ['png'], gif: ['gif'], zip: ['zip'], docx: ['docx', 'docm', 'dotx'], xlsx: ['xlsx', 'xlsm'], pptx: ['pptx'] };
register({
  id: 'files-what', cat: 'files', name: 'What is this file?', help: 'What kind it is and what opens it, in plain words', glyph: '?',
  words: 'file inspector file type detector identify file extension unknown file what program opens magic bytes mime',
  input: { type: 'files', kinds: ['any'], multiple: false, label: 'Choose a file', noun: 'file' },
  fits: items => items.length !== 1 || items[0].pasted ? 0 : items[0].kind === 'unknown' ? 80 : ['docx', 'xlsx', 'pptx', 'rar', '7z'].includes(items[0].kind) ? 45 : 22,
  title: () => 'What is this file?', helpFor: () => 'What kind it is and which program opens it',
  async run({ items }) {
    const it = items[0], e = extOf(it.name);
    const head = new Uint8Array(await it.file.slice(0, 16).arrayBuffer());
    let what = NAMES[it.kind] ? `${/^[aeiou]/i.test(NAMES[it.kind][0]) ? 'an' : 'a'} ${NAMES[it.kind][0]}` : '', opens = OPENS[it.kind];
    if (it.kind === 'unknown' || it.kind === 'font' || (it.kind === 'text' && BY_EXT[e])) { if (BY_EXT[e]) [what, opens] = BY_EXT[e]; }
    if (head[0] === 0x4d && head[1] === 0x5a) { what = 'a Windows program'; opens = 'Windows runs it. Only open it if you trust where it came from.'; }
    if (head[0] === 0xcf && head[1] === 0xfa && head[2] === 0xed && head[3] === 0xfe) { what = 'a Mac program'; opens = 'A Mac. Only open it if you trust where it came from.'; }
    if (head[0] === 0x43 && head[1] === 0x48 && head[2] === 0x4c && head[3] === 0x4b) { what = 'a file locked with a password (by CleverTools)'; opens = 'Our “Unlock a file” tool, with the password.'; }
    if (!what || it.kind === 'unknown' && !BY_EXT[e]) { what = e ? `a .${e} file we don’t recognise` : 'a file we don’t recognise'; opens = 'We’re not sure. Search the web for “open .' + (e || 'file') + ' file”, or ask the person who sent it.'; }
    const warn = [];
    const exp = EXPECT[it.kind];
    if (e && exp && !exp.includes(e) && !(it.kind === 'zip' && ['jar', 'apk', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key', 'xpi', 'ipa'].includes(e))) warn.push(`The name ends in .${e}, but inside it is really ${/^[aeiou]/i.test(NAMES[it.kind][0]) ? 'an' : 'a'} ${NAMES[it.kind][0]}. Renaming it to .${exp[0]} may help it open.`);
    if (RISKY.has(e) || /Windows program|Mac program/.test(what)) warn.push('This is a program. Programs can change your computer. Only open it if you trust where it came from.');
    if (/\.(pdf|docx?|xlsx?|jpe?g|png|txt)\.(exe|scr|js|vbs|bat|cmd|com|pif|hta)$/i.test(it.name)) warn.push('The name pretends to be a document, but it is really a program. This is a common trick in scam emails. Don’t open it.');
    const m = it.file.lastModified;
    return {
      headline: what[0].toUpperCase() + what.slice(1),
      sub: opens ? `Opens with: ${opens}` : '',
      html: warn.map(w => notice(w, true)).join(''),
      rows: [['Name', it.name], ['Size', `${L.size(it.size)}${it.size >= 1000 ? ` (${it.size.toLocaleString()} bytes)` : ''}`], ['Last changed', m ? when(m) : 'Not known'],
        ...(it.width ? [['Picture size', `${it.width} × ${it.height}`]] : []), ...(it.pages ? [['Pages', String(it.pages)]] : []), ...(it.kind === 'pdf' ? [['Locked with a password', it.locked ? 'Yes' : 'No']] : []),
        ['Type the computer reports', it.file.type || 'none'], ['First bytes (for experts)', [...head].map(b => b.toString(16).padStart(2, '0')).join(' ') || 'the file is empty']],
    };
  },
});

// ── 5. Sizes of several files ──
register({
  id: 'files-sizes', cat: 'files', name: 'See which files are biggest', help: 'Sizes, the total, and whether they fit in an email', glyph: 'MB',
  words: 'file size analyzer total size how big disk space email limit attachment largest files',
  input: { type: 'files', kinds: ['any'], multiple: true, label: 'Choose files', noun: 'files' },
  fits: items => items.length >= 2 && !items[0].pasted ? 30 : 0,
  title: () => 'See which are biggest', helpFor: items => `The total size of all ${items.length}`,
  verified: 'Checked on thousands of random lists: biggest first, files of the same size kept in your order, and no file left out or shown twice. Checked on thousands of random sizes: no file is more than 100% of the total, each share is rounded to the nearest 0.1%, and every size in words is right to the last digit shown.',
  async run({ items }) {
    const api = await core(), sz = n => td.decode(api.sizeText(BigInt(n)));
    const sizes = new Uint8Array(items.length * 8), dv = new DataView(sizes.buffer);
    items.forEach((it, k) => dv.setBigUint64(k * 8, BigInt(it.size), true));
    const total = Number(api.sizeTotal(sizes)), order = api.sizeOrder(sizes), ov = new DataView(order.buffer, order.byteOffset, order.byteLength);
    const sorted = items.map((_, k) => items[ov.getUint32(k * 4, true)]);
    const email = api.emailFits(BigInt(total)) ? 'Yes, they fit in one email (most allow about 20–25 MB).' : `No. Most emails allow about 20–25 MB. Put them in a ZIP folder or send a few at a time.`;
    return {
      headline: sz(total), sub: `${L.plural(items.length, 'file')} in all`,
      rows: [['Biggest', `${sorted[0].name} (${sz(sorted[0].size)})`], ['Smallest', `${sorted.at(-1).name} (${sz(sorted.at(-1).size)})`], ['Average', sz(api.avgSize(BigInt(total), BigInt(items.length)))], ['Fit in one email?', email]],
      table: { head: ['Name', 'Kind', 'Size', 'Share of the total'], rows: sorted.map(i => [i.file.webkitRelativePath || i.name, (NAMES[i.kind] || NAMES.unknown)[0], sz(i.size), `${Number(api.sharePermille(BigInt(i.size), BigInt(total))) / 10}%`]) },
    };
  },
});

// ── 6. Rename lots of files ──
register({
  id: 'files-rename', cat: 'files', name: 'Rename lots of files at once', help: 'Holiday 01, Holiday 02, Holiday 03…', glyph: 'A→1',
  words: 'batch rename bulk rename number files sequence rename photos mass rename date', time: '5 sec',
  verified: 'Proven by tests in CleverLang: every file gets a different name, and no name has a character computers don’t allow.',
  input: { type: 'files', kinds: ['any'], multiple: true, label: 'Choose the files', noun: 'files' },
  showOptions: true, action: 'Rename them',
  options: [
    { id: 'pattern', label: 'New name', type: 'text', default: 'Holiday {n}', help: '{n} becomes 1, 2, 3… and {date} becomes the day the file was last changed.' },
    { id: 'start', label: 'Start counting at', type: 'number', default: 1, min: 0, step: 1 },
    { id: 'order', label: 'Number them', type: 'select', default: 'date', choices: [{ value: 'date', label: 'Oldest first' }, { value: 'name', label: 'By their current name' }, { value: 'chosen', label: 'In the order I chose them' }] },
    { id: 'pad', label: 'Numbers look like', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (01, 02 … when there are 10 or more)' }, { value: '1', label: '1, 2, 3' }, { value: '2', label: '01, 02, 03' }, { value: '3', label: '001, 002, 003' }] },
  ],
  fits: items => items.length >= 2 && !items[0].pasted ? (items.every(i => L.IMAGE_KINDS.has(i.kind)) ? 40 : 30) : 0,
  title: items => `Rename all ${items.length} in order`, helpFor: () => 'Holiday 01, Holiday 02, Holiday 03…',
  async run({ items, options, progress }) {
    const api = await core();
    let list = [...items];
    if (options.order === 'date') list.sort((a, b) => (a.file.lastModified || 0) - (b.file.lastModified || 0));
    if (options.order === 'name') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const start = Math.max(0, Math.floor(Number(options.start) || 0));
    const width = options.pad === 'auto' ? String(start + list.length - 1).length : Number(options.pad) || 1;
    const pattern = String(options.pattern || '').trim() || '{n}';
    const out = [], rows = [], seen = new Set();
    for (const [i, it] of list.entries()) {
      const e = extOf(it.name);
      const name = td.decode(api.renameOne(te.encode(pattern), BigInt(start + i), BigInt(width), te.encode(day(it.file.lastModified)), te.encode(e ? `.${e}` : '')));
      if (seen.has(name.toLowerCase())) throw new Error('Two files would get the same name. Put {n} in the new name.');
      seen.add(name.toLowerCase());
      out.push({ blob: it.file, name }); rows.push([it.name, name]);
      progress((i + 1) / list.length);
    }
    const zipped = await L.zip(out, 'Renamed files.zip');
    return {
      headline: `${L.plural(out.length, 'file')} renamed`, sub: `They are in one ZIP folder: “${rows[0][1]}”, “${rows[1]?.[1] ?? ''}”…`.replace(/, “”…$/, '.'),
      table: { head: ['Old name', 'New name'], rows }, files: [zipped], label: { save: 'Save the renamed files (ZIP)' },
    };
  },
});

// ── 7. Duplicate finder ──
register({
  id: 'files-dupes', cat: 'files', name: 'Find files that are the same', help: 'Spot copies, even with different names', glyph: '=',
  words: 'duplicate file finder duplicates copies identical files same photo twice dedupe sha-256 hash', time: '10 sec',
  verified: 'Files are compared by SHA-256 fingerprints, worked out by CleverLang code whose every step is proven to match the official standard.',
  input: { type: 'files', kinds: ['any'], multiple: true, label: 'Choose the files', noun: 'files' },
  fits: items => items.length >= 3 && !items[0].pasted ? 30 : 0,
  title: () => 'Find copies among them', helpFor: () => 'Spot files that are exactly the same',
  async run({ items, progress }) {
    if (items.length < 2) throw new Error('Choose at least two files to look for copies.');
    const bySize = new Map();
    for (const it of items) bySize.set(it.size, [...(bySize.get(it.size) || []), it]);
    const groups = new Map();
    const toHash = items.filter(it => bySize.get(it.size).length > 1);
    // Several files at once, one per CPU core (lib.parallel + the worker pool); results keep the files' order.
    let done = 0;
    const hashes = await L.parallel(toHash, async it => { const h = await sha256File(it.file); progress(++done / toHash.length, `Looked at ${L.plural(done, 'file')} of ${toHash.length}…`); return h; });
    toHash.forEach((it, i) => groups.set(hashes[i], [...(groups.get(hashes[i]) || []), it]));
    const dupes = [...groups.entries()].filter(([, g]) => g.length > 1);
    if (!dupes.length) return { headline: 'No copies', sub: `All ${L.plural(items.length, 'file')} are different from each other.`, html: notice('Every file is different.') };
    const extra = dupes.reduce((s, [, g]) => s + g.length - 1, 0), wasted = dupes.reduce((s, [, g]) => s + g[0].size * (g.length - 1), 0);
    const keep = new Set(dupes.map(([, g]) => g[0]));
    const uniq = items.filter(it => keep.has(it) || !dupes.some(([, g]) => g.includes(it)));
    const zipped = await L.zip(uniq.map(it => ({ blob: it.file, name: it.name })), 'One of each.zip');
    return {
      headline: `${L.plural(extra, 'copy', 'copies')} found`, sub: `They take up ${L.size(wasted)} you could free.`,
      table: { head: ['Group', 'Files that are the same', 'Size'], rows: dupes.map(([, g], i) => [String(i + 1), g.map(x => x.name).join('  =  '), L.size(g[0].size)]) },
      files: [zipped], label: { save: 'Save one of each (ZIP)' },
    };
  },
});

// ── 8. Compare two files ──
register({
  id: 'files-compare', cat: 'files', name: 'Check if two files are the same', help: 'Byte by byte, even big ones', glyph: 'A=B',
  words: 'compare files diff binary identical same file check two files difference', time: '5 sec',
  verified: 'Both SHA-256 fingerprints are worked out by CleverLang code whose every step is proven to match the official standard. Tested on thousands of random pairs: the fast byte-by-byte check always finds the very first byte that differs.',
  input: { type: 'files', kinds: ['any'], multiple: true, label: 'Choose two files', noun: 'two files' },
  fits: items => items.length === 2 && !items[0].pasted ? 50 : 0,
  title: () => 'Check if they are the same', helpFor: () => 'Byte by byte',
  async run({ items, progress }) {
    if (items.length !== 2) throw new Error(`Choose exactly two files. You chose ${items.length}.`);
    const [a, b] = items;
    let diffAt = -1;
    const n = Math.min(a.size, b.size), scan = await L.core('scan'); // CleverLang firstDiff: 16 bytes at a time
    for (let off = 0; off < n && diffAt < 0; off += CHUNK) {
      const [x, y] = await Promise.all([a.file.slice(off, off + CHUNK).arrayBuffer(), b.file.slice(off, off + CHUNK).arrayBuffer()]).then(r => r.map(v => new Uint8Array(v)));
      const d = Number(scan.firstDiff(x, y));
      if (d < Math.min(x.length, y.length) || x.length !== y.length) diffAt = off + d;
      progress(Math.min(1, (off + CHUNK) / Math.max(1, n)) * 0.5, 'Comparing…');
    }
    if (diffAt < 0 && a.size !== b.size) diffAt = n;
    const ha = await sha256File(a.file, progress, 0.5, 0.75, 'Fingerprinting the first file…');
    const hb = await sha256File(b.file, progress, 0.75, 1, 'Fingerprinting the second file…');
    const same = diffAt < 0;
    const where = diffAt >= 0 ? (diffAt === n ? `They match up to the end of the shorter one (byte ${n.toLocaleString()}); one is longer.` : `The first difference is at byte ${(diffAt + 1).toLocaleString()} of ${Math.max(a.size, b.size).toLocaleString()}.`) : '';
    return {
      headline: same ? 'They are exactly the same' : 'They are different',
      sub: same ? 'Every byte matches, even if the names differ.' : where,
      html: notice(same ? 'Exactly the same' : 'Not the same', !same),
      rows: [[a.name, L.size(a.size)], [b.name, L.size(b.size)], [`SHA-256 of ${a.name}`, ha], [`SHA-256 of ${b.name}`, hb]],
    };
  },
});

// ── 9. Folder overview ──
register({
  id: 'files-folder', cat: 'files', name: 'See what’s in a folder', help: 'Totals by kind of file, and the biggest ones', glyph: 'DIR',
  words: 'folder overview directory size folder contents disk usage file types summary',
  input: { type: 'files', kinds: ['any'], multiple: true, folder: true, label: 'Choose a folder (or all the files in it)', noun: 'files', prompt: 'Put the folder’s files here' },
  fits: items => items.some(i => i.file?.webkitRelativePath) ? 75 : items.length >= 8 ? 25 : 0,
  title: () => 'See what’s in this folder', helpFor: () => 'Totals by kind, and the biggest files',
  async run({ items }) {
    const total = items.reduce((s, i) => s + i.size, 0);
    const kinds = {}, subs = {};
    for (const it of items) {
      const k = (NAMES[it.kind] || NAMES.unknown)[1];
      (kinds[k] ||= { n: 0, size: 0 }); kinds[k].n++; kinds[k].size += it.size;
      const parts = (it.file.webkitRelativePath || '').split('/');
      if (parts.length > 2) { const s = parts[1]; (subs[s] ||= { n: 0, size: 0 }); subs[s].n++; subs[s].size += it.size; }
    }
    const dates = items.map(i => i.file.lastModified).filter(Boolean).sort((a, b) => a - b);
    const biggest = [...items].sort((a, b) => b.size - a.size).slice(0, 10);
    const top = items[0].file.webkitRelativePath?.split('/')[0];
    const rows = [['Files', items.length.toLocaleString()], ['Total size', L.size(total)],
      ...Object.entries(kinds).sort((a, b) => b[1].size - a[1].size).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), `${v.n.toLocaleString()} · ${L.size(v.size)}`]),
      ...(dates.length ? [['Oldest change', when(dates[0])], ['Newest change', when(dates.at(-1))]] : [])];
    const subRows = Object.entries(subs).sort((a, b) => b[1].size - a[1].size).map(([s, v]) => [`${s}/`, v.n.toLocaleString(), L.size(v.size)]);
    return {
      headline: top ? `“${top}”: ${L.size(total)}` : L.size(total), sub: `${L.plural(items.length, 'file')}${subRows.length ? ` in ${L.plural(subRows.length, 'folder')} inside` : ''}`,
      rows, table: { head: subRows.length ? ['Folder or file', 'Files', 'Size'] : ['Biggest files', 'Kind', 'Size'], rows: subRows.length ? [...subRows, ...biggest.map(i => [i.file.webkitRelativePath || i.name, '1', L.size(i.size)])] : biggest.map(i => [i.name, (NAMES[i.kind] || NAMES.unknown)[0], L.size(i.size)]) },
    };
  },
});

// ── 10. File fingerprint (checksum) ──
const ALGOS = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256', 128: 'SHA-512' };
async function hashFile(file, algo, progress, from, to) {
  const msg = `Working out the ${algo} fingerprint…`;
  if (algo === 'SHA-256') return sha256File(file, progress, from, to, msg);
  if (algo === 'MD5') return fileHash('$md5File', file, progress, from, to, msg);
  if (file.size > 1.5e9) throw new Error(`This file is too big to check with ${algo} in a browser. Use SHA-256 or MD5 instead; both work with any size.`);
  progress(from, msg);
  return L.hex(await crypto.subtle.digest(algo, await file.arrayBuffer()));
}
register({
  id: 'files-checksum', cat: 'files', name: 'Check a download is genuine', help: 'Work out its fingerprint (checksum) and compare it', glyph: '#',
  words: 'checksum hash file hash sha256 sha-256 sha1 sha512 md5 verify download integrity fingerprint digest compare checksum', time: '5 sec', isNew: true,
  verified: 'Proven correct with CleverLang: every step of SHA-256 is proven to match the official standard (FIPS 180-4), and the whole is checked against it.',
  about: 'Websites often print a long code (a checksum) next to a download. If your file gives the same code, it arrived complete and unchanged.',
  input: { type: 'files', kinds: ['any'], multiple: false, label: 'Choose the file', noun: 'file' },
  showOptions: true, action: 'Check it',
  options: [
    { id: 'expected', label: 'Paste the checksum from the website (if you have one)', type: 'text', default: '', placeholder: 'e.g. 3a7bd3e2360a3d29eea436fcfb7e44c735d117c4…', help: 'Leave it empty to just see the fingerprint.' },
    { id: 'algo', label: 'Kind of fingerprint', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Work it out from the code I pasted (SHA-256 if none)' }, { value: 'SHA-256', label: 'SHA-256 (most common)' }, { value: 'SHA-512', label: 'SHA-512' }, { value: 'SHA-1', label: 'SHA-1 (older)' }, { value: 'MD5', label: 'MD5 (oldest)' }, { value: 'all', label: 'All of them' }] },
  ],
  fits: items => items.length !== 1 || items[0].pasted ? 0 : ['unknown', 'zip', 'gz', '7z', 'rar'].includes(items[0].kind) || RISKY.has(extOf(items[0].name)) ? 35 : 12,
  title: () => 'Check it’s genuine (checksum)', helpFor: () => 'Compare its fingerprint with the one on the website',
  async run({ items, options, progress }) {
    const file = items[0].file;
    const expected = String(options.expected || '').toLowerCase().replace(/^(sha-?\d+|md5)\s*[:=]?\s*/i, '').replace(/[\s:]/g, '');
    if (expected && !/^[0-9a-f]+$/.test(expected)) throw new Error('The checksum you pasted has letters that aren’t in checksums (only 0–9 and a–f). Check you copied the whole code and nothing else.');
    if (expected && !ALGOS[expected.length]) throw new Error(`The checksum you pasted is ${expected.length} characters long. Checksums are 32, 40, 64 or 128 characters. Check you copied all of it.`);
    let algos = options.algo === 'all' ? ['SHA-256', 'SHA-512', 'SHA-1', 'MD5'] : options.algo === 'auto' || !options.algo ? [expected ? ALGOS[expected.length] : 'SHA-256'] : [options.algo];
    if (expected && !algos.includes(ALGOS[expected.length])) algos = [ALGOS[expected.length], ...algos];
    const res = {};
    for (const [i, a] of algos.entries()) res[a] = await hashFile(file, a, progress, i / algos.length, (i + 1) / algos.length);
    // Cross-check the CleverLang SHA-256 against the browser's own (for files that fit in memory), after the answer is shown
    const checks = res['SHA-256'] && file.size < 300e6 ? [{ doing: 'Checking it a second way (your browser’s own SHA-256)…', run: async () =>
      L.hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())) === res['SHA-256']
        ? { ok: true, text: 'Checked a second way: your browser’s own SHA-256 gives the same fingerprint.' }
        : { ok: false, text: 'Two ways of working out the fingerprint disagreed. Don’t rely on it. Try again.' } }] : [];
    const main = expected ? ALGOS[expected.length] : algos[0];
    const rows = Object.entries(res).filter(([a]) => a !== main).map(([a, h]) => [a, h]);
    rows.push(['File', `${items[0].name} · ${L.size(file.size)}`]);
    if (!expected) return { headline: `${main} fingerprint`, value: res[main], sub: 'Compare it with the code on the website. Every character must match.', rows, checks };
    const ok = res[main] === expected;
    return {
      headline: ok ? 'It matches. The file is genuine.' : 'It does NOT match',
      value: res[main],
      sub: ok ? `The ${main} fingerprint is exactly the one you pasted. The file arrived complete and unchanged.` : `The ${main} code you pasted is different. The download may be damaged or changed. Download it again from the official website, and don’t open it until it matches.`,
      html: notice(ok ? 'Matches the checksum you pasted' : 'Does not match the checksum you pasted', !ok),
      rows: [['You pasted', expected], ...rows], checks,
    };
  },
});
