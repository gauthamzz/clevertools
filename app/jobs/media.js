// Sound & video tools.
// Engines, picked for speed on real phone videos:
//  • Mediabunny (WebCodecs, hardware encoders) for most video work: about 10× faster than ffmpeg.wasm here.
//  • ffmpeg.wasm (single-threaded core, no SharedArrayBuffer needed) for what WebCodecs can't do simply:
//    GIFs, speed changes, and as the fallback when the browser has no WebCodecs.
//  • Web Audio to decode sound; the CleverLang core (cores/media.clvr) for WAV headers and 16-bit sample work
//    (gain, fades, reverse, mono, silence), with proven laws; lamejs for MP3.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const CDN = {
  mediabunny: 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm',
  ffmpeg: 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm',
  ffcore: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm',
  lame: 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js',
};
const FFCORE_BYTES = 32_232_419; // size of ffmpeg-core.wasm, for the download meter

const core = () => lib.lazy('core:media', () => import('../lib.js').then(l => l.core('media')));
const mb = () => lib.esm(CDN.mediabunny);
const hasWebCodecs = () => typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function';

// ── Words ──
const fmtTime = s => {
  if (!isFinite(s)) return 'unknown';
  s = Math.max(0, s);
  if (s < 10) { const r = Math.round(s * 10) / 10; return `${r.toLocaleString()} ${r === 1 ? 'second' : 'seconds'}`; }
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = Math.round(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const kbps = b => b ? `${Math.round(b / 1000).toLocaleString()} kbps` : 'unknown';
const CODEC = { avc: 'H.264', hevc: 'H.265 (HEVC)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', 'pcm-s16': 'Uncompressed (PCM)', 'pcm-s24': 'Uncompressed (PCM)', 'pcm-f32': 'Uncompressed (PCM)' };
const codecName = c => CODEC[c] || (c ? String(c).toUpperCase() : 'unknown');

// "1:30", "90", "1:02:03", "1.5", "1m30s" → seconds. Empty → fallback.
export function parseTime(v, fallback = null, label = 'time') {
  const t = String(v ?? '').trim().toLowerCase().replace(',', '.');
  if (!t) return fallback;
  let m = t.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
  if (m) return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
  m = t.match(/^(?:(\d+(?:\.\d+)?)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec)?)?$/);
  if (m && (m[1] || m[2])) return (+(m[1] || 0)) * 60 + (+(m[2] || 0));
  if (/^\d+(\.\d+)?$/.test(t)) return +t;
  throw new Error(`We didn’t understand the ${label} “${v}”. Type minutes and seconds like 1:30, or just seconds like 90.`);
}

// ── Looking inside a file (Mediabunny reads headers only, it does not decode) ──
async function probe(file) {
  const m = await mb();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    const [fmt, duration, v, a] = await Promise.all([input.getFormat(), input.computeDuration(), input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    const out = { format: { WAVE: 'WAV', Matroska: 'MKV', QuickTime: 'MOV' }[fmt?.name] || fmt?.name, duration };
    if (v) { const st = await v.computePacketStats(200).catch(() => ({})); out.video = { w: v.displayWidth, h: v.displayHeight, codec: v.codec, fps: st.averagePacketRate, bitrate: st.averageBitrate, rotation: v.rotation }; }
    if (a) { const st = await a.computePacketStats(200).catch(() => ({})); out.audio = { rate: a.sampleRate, channels: a.numberOfChannels, codec: a.codec, bitrate: st.averageBitrate }; }
    return out;
  } catch { return null; }
}

// ══ Sound: decode → 16-bit PCM → core ops → WAV/MP3 ══
const DECODE_FAIL = 'We couldn’t read the sound in this file. It may be damaged, or a kind your browser can’t play. Try an MP3, WAV or M4A file.';

// → { rate, channels, chans: Float32Array[], duration, src: 'wav'|'mp3'|… }
async function decodeAudio(file, progress = () => {}) {
  progress(0.02, 'Opening the recording…');
  const buf = await file.arrayBuffer();
  let rate = 0;
  const api = await core();
  const head = api.wavParse(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16)));
  const dv = new DataView(head.buffer, head.byteOffset);
  if (dv.getUint32(0, true)) rate = dv.getUint32(8, true);
  if (!rate) rate = (await probe(file))?.audio?.rate || 44100;
  rate = Math.min(96000, Math.max(8000, rate));
  progress(0.08, 'Reading the sound…');
  let ab;
  try { ab = await new OfflineAudioContext(1, 1, rate).decodeAudioData(buf); }
  catch { throw new Error(DECODE_FAIL); }
  if (!ab.length) throw new Error('This recording has no sound in it.');
  if (ab.length * ab.numberOfChannels > 400e6) throw new Error('This recording is too long to change here. Try one under about an hour.');
  const chans = [];
  for (let c = 0; c < ab.numberOfChannels; c++) chans.push(ab.getChannelData(c));
  return { rate: ab.sampleRate, channels: chans.length, chans, duration: ab.duration, src: lib.ext(file) };
}

// Float channels → interleaved 16-bit little-endian bytes
function toPcm(chans) {
  const n = chans[0].length, ch = chans.length, out = new Int16Array(n * ch);
  for (let c = 0; c < ch; c++) { const d = chans[c]; for (let i = 0; i < n; i++) { const v = d[i]; out[i * ch + c] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767); } }
  return new Uint8Array(out.buffer);
}
function fromPcm(pcm, ch) {
  const v = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength >> 1), n = Math.floor(v.length / ch);
  const chans = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) chans[c][i] = v[i * ch + c] / 32768;
  return chans;
}

async function wavBlob(pcm, rate, channels) {
  const api = await core();
  return new Blob([api.wavHeader(rate, channels, 16, pcm.byteLength), pcm], { type: 'audio/wav' });
}

const MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
async function mp3Blob(pcm, rate, channels, kb = 128, progress = () => {}) {
  const lame = await lib.script(CDN.lame, 'lamejs');
  let chans = fromPcm(pcm, channels);
  if (chans.length > 2) chans = chans.slice(0, 2);
  if (!MP3_RATES.includes(rate)) { const to = rate > 48000 ? 48000 : MP3_RATES.find(r => r >= rate) || 44100; chans = chans.map(c => resample(c, rate / to)); rate = to; }
  const ints = chans.map(c => { const o = new Int16Array(c.length); for (let i = 0; i < c.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(c[i] * 32768))); return o; });
  const enc = new lame.Mp3Encoder(ints.length, rate, kb), parts = [], step = 1152 * 64, n = ints[0].length;
  for (let i = 0; i < n; i += step) {
    const l = ints[0].subarray(i, i + step), r = ints[1]?.subarray(i, i + step);
    const out = ints.length === 2 ? enc.encodeBuffer(l, r) : enc.encodeBuffer(l);
    if (out.length) parts.push(new Uint8Array(out));
    progress(0.6 + 0.38 * i / n, 'Making the MP3…');
    if ((i / step) % 8 === 7) await new Promise(r => setTimeout(r));
  }
  const end = enc.flush(); if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

// Save PCM as the format the person picked. how: 'auto' (WAV stays WAV, everything else MP3) | 'mp3' | 'wav'
async function saveAudio({ pcm, rate, channels, src }, how, name, progress) {
  const fmt = how === 'wav' || (how === 'auto' && src === 'wav') ? 'wav' : 'mp3';
  progress?.(0.6, fmt === 'mp3' ? 'Making the MP3…' : 'Saving…');
  const kb = rate <= 24000 ? 64 : channels === 1 ? 96 : 128; // enough for the source, no bigger
  const blob = fmt === 'wav' ? await wavBlob(pcm, rate, channels) : await mp3Blob(pcm, rate, channels, kb, progress);
  return { blob, name: `${name}.${fmt}` };
}

const player = (blob, tag = 'audio') => `<${tag} controls preload="metadata" src="${lib.url(blob)}" class="${tag === 'video' ? 'ui-media' : 'ui-audio'}"></${tag}>`;
const audioResult = (f, headline, sub, compare) => ({ headline, sub: sub ?? `${f.name.split('.').pop().toUpperCase()} · ${lib.size(f.blob.size)}`, files: [f], view: 'audio', compare, label: { save: 'Save the recording' } }); // views.js: waveform + big Play
const videoResult = (f, headline, sub, compare) => ({ headline, sub: sub ?? lib.size(f.blob.size), files: [f], view: 'video', compare, label: { save: 'Save the video' } }); // views.js: player + big Play

const SAVE_AS = { id: 'format', label: 'Save it as', type: 'choice', default: 'auto', choices: [
  { value: 'auto', label: 'The same kind as before', help: 'WAV stays WAV. Anything else becomes MP3.' },
  { value: 'mp3', label: 'MP3', help: 'Small, and plays everywhere' },
  { value: 'wav', label: 'WAV', help: 'Best quality, much bigger' }] };

// A sound tool: decode → work on PCM → save. work({ pcm, rate, channels, chans, api, options, progress }) → { pcm, rate?, channels?, sub? }
function soundTool(def, work, suffix) {
  return {
    cat: 'media', time: '5 sec',
    input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac,.weba', label: 'Choose a recording' },
    ...def,
    options: def.noSaveAs ? def.options : [...(def.options || []), SAVE_AS],
    async run({ items, options, progress }) {
      const file = items[0].file, a = await decodeAudio(file, progress);
      const api = await core();
      progress(0.3, def.doing || 'Changing the sound…');
      const pcm = toPcm(a.chans);
      const r = await work({ ...a, pcm, api, options, progress, file });
      progress(0.6, 'Saving…');
      const out = { pcm: r.pcm, rate: r.rate || a.rate, channels: r.channels || a.channels, src: a.src };
      const f = await saveAudio(out, options.format || 'auto', `${lib.baseName(file)}-${suffix}`, progress);
      const secs = out.pcm.byteLength / 2 / out.channels / out.rate;
      return { ...audioResult(f, r.headline || 'Done', r.sub ?? `${fmtTime(secs)} long · ${f.name.split('.').pop().toUpperCase()} · ${lib.size(f.blob.size)}`), view: { type: 'audio', before: true } };
    },
  };
}

// ── Sound maths (floating point; the 16-bit work lives in the CleverLang core) ──
// Linear resampling: read the input every `factor` samples (factor 2 = twice as fast, an octave higher).
function resample(x, factor) {
  const n = Math.max(1, Math.floor(x.length / factor)), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i * factor, j = Math.floor(p), f = p - j; y[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? x[j] ?? 0) * f; }
  return y;
}
// WSOLA time-stretch: change the speed and keep the pitch. tempo 2 = twice as fast.
// 50 ms Hann windows, 50% overlap (sums to 1), each new window placed where it best matches the natural continuation.
async function wsola(chans, tempo, sr, progress = () => {}) {
  const N = 2 * Math.round(sr * 0.025), Hs = N / 2, Ha = Hs * tempo, tol = Math.round(sr * 0.012);
  const len = chans[0].length, outLen = Math.max(1, Math.floor(len / tempo));
  const w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  // The search for where each window best continues the sound is the hot loop (about a billion multiply-adds for a song):
  // it runs in CleverLang (cores/stretch.clvr, WebAssembly) in a worker, on 16-bit samples, so the page never freezes.
  const out = chans.map(() => new Float32Array(outLen + N));
  const frames = Math.ceil(outLen / Hs) + 1;
  progress(0.3, 'Changing the speed…');
  const pb = await lib.coreWorker('stretch').wsolaPositions(toPcm([monoMix(chans)]), N, Hs, BigInt(Math.round(Ha * 65536)), tol, frames);
  const at = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
  progress(0.55, 'Changing the speed…');
  for (let k = 0; k < frames; k++) {
    const pos = at.getUint32(4 * k, true), o = k * Hs;
    for (let c = 0; c < chans.length; c++) {
      const x = chans[c], y = out[c];
      for (let i = 0; i < N && pos + i < len && o + i < y.length; i++) y[o + i] += (k === 0 && i < Hs ? 1 : w[i]) * x[pos + i];
    }
  }
  return out.map(y => y.subarray(0, outLen));
}

// Radix-2 FFT, in place
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const k = i + j + len / 2, tr = re[k] * cr - im[k] * ci, ti = re[k] * ci + im[k] * cr;
        re[k] = re[i + j] - tr; im[k] = im[i + j] - ti; re[i + j] += tr; im[i + j] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const monoMix = chans => { if (chans.length === 1) return chans[0]; const m = new Float32Array(chans[0].length); for (const c of chans) for (let i = 0; i < m.length; i++) m[i] += c[i] / chans.length; return m; };

const peakOf = pcm => core().then(api => api.pcmPeak(pcm));

// ── Shared option sets ──
const timeOpt = (id, label, def, help) => ({ id, label, type: 'text', default: def, placeholder: 'like 0:05 or 1:30', help });

// ══ ffmpeg.wasm (single-threaded core) ══
async function fetchURL(url, type, total, onp) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('load');
  const reader = res.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onp?.(Math.min(1, got / total)); }
  return URL.createObjectURL(new Blob(parts, { type }));
}
let ffLoading = null;
function ffmpeg(progress = () => {}) {
  ffLoading ??= (async () => {
    progress(0.01, 'Getting the video tools ready (only the first time)…');
    const { FFmpeg } = await import(/* @vite-ignore */ `${CDN.ffmpeg}/index.js`);
    const ff = new FFmpeg();
    const worker = URL.createObjectURL(new Blob([`import "${CDN.ffmpeg}/worker.js";`], { type: 'text/javascript' }));
    const coreURL = await fetchURL(`${CDN.ffcore}/ffmpeg-core.js`, 'text/javascript', 120_000);
    const wasmURL = await fetchURL(`${CDN.ffcore}/ffmpeg-core.wasm`, 'application/wasm', FFCORE_BYTES, f => progress(f * 0.3, `Getting the video tools ready (only the first time)… ${Math.round(f * 100)}%`));
    await ff.load({ classWorkerURL: worker, coreURL, wasmURL });
    return ff;
  })().catch(e => { ffLoading = null; throw new Error('We couldn’t load the video tools. Check you are online, then try again.'); });
  return ffLoading;
}
// Run ffmpeg on files. inputs: [{ name, data: Blob|Uint8Array }]. Returns the output as a Blob.
async function ffRun(inputs, args, out, type, progress, msg, duration = 0) {
  const ff = await ffmpeg(progress);
  progress(0.32, msg);
  for (const i of inputs) await ff.writeFile(i.name, i.data instanceof Uint8Array ? i.data : new Uint8Array(await i.data.arrayBuffer()));
  const logs = [];
  const onLog = e => { logs.push(e.message); if (logs.length > 40) logs.shift(); };
  const onProg = e => { const f = duration && e.time > 0 ? e.time / 1e6 / duration : e.progress; if (f >= 0 && f <= 1) progress(0.32 + 0.66 * f, msg); };
  ff.on('log', onLog); ff.on('progress', onProg);
  let code;
  try { code = await ff.exec(['-hide_banner', ...args, ...(/\.(mp4|m4a)$/.test(out) ? ['-movflags', '+faststart'] : []), out]); }
  finally { ff.off('log', onLog); ff.off('progress', onProg); }
  let data = null;
  try { data = await ff.readFile(out); } catch {}
  for (const i of inputs) await ff.deleteFile(i.name).catch(() => {});
  await ff.deleteFile(out).catch(() => {});
  if (code !== 0 || !data?.length) { console.warn('ffmpeg:', logs.join('\n')); throw new Error('We couldn’t change this video. It may be damaged, or a kind we can’t read yet.'); }
  return new Blob([data], { type });
}

// ══ Mediabunny conversion ══
async function mbConvert(file, opts, { format = 'mp4', progress, msg, keep = false }) {
  const m = await mb();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  const fmt = format === 'webm' ? new m.WebMOutputFormat() : new m.Mp4OutputFormat({ fastStart: 'in-memory' });
  const output = new m.Output({ format: fmt, target: new m.BufferTarget() });
  // MP4 always gets H.264 + AAC and WebM gets VP9 + Opus, so the result plays everywhere (a copy when it already is).
  const [vc, ac] = format === 'webm' ? ['vp9', 'opus'] : ['avc', 'aac'];
  if (!keep) opts = { ...opts, video: opts.video?.discard ? opts.video : { codec: vc, ...opts.video }, audio: opts.audio?.discard ? opts.audio : { codec: ac, ...opts.audio } };
  const conv = await m.Conversion.init({ input, output, ...opts });
  const lost = conv.discardedTracks.filter(d => !['discarded_by_user'].includes(d.reason) && d.track.type === 'video');
  if (!conv.isValid || lost.length) throw new Error('mediabunny: ' + conv.discardedTracks.map(d => d.reason).join(','));
  conv.onProgress = p => progress(0.05 + 0.93 * p, msg);
  await conv.execute();
  const type = format === 'webm' ? 'video/webm' : format === 'm4a' ? 'audio/mp4' : 'video/mp4';
  return new Blob([output.target.buffer], { type });
}
// Try the fast engine, fall back to ffmpeg.
async function transcode(file, { mb: mbOpts, ff: ffArgs, format = 'mp4', keep = false }, progress, msg) {
  if (mbOpts && hasWebCodecs()) {
    try { return await mbConvert(file, mbOpts, { format, progress, msg, keep }); }
    catch (e) { if (!ffArgs) throw e; console.warn('Falling back to ffmpeg:', e); }
  }
  if (!ffArgs) throw new Error('This browser can’t change videos. Try the newest Chrome, Edge or Safari.');
  const info = await probe(file);
  const ext = lib.ext(file) || 'mp4';
  return ffRun([{ name: `in.${ext}`, data: file }], ['-i', `in.${ext}`, ...ffArgs], `out.${format === 'm4a' ? 'm4a' : format}`, format === 'webm' ? 'video/webm' : format === 'm4a' ? 'audio/mp4' : 'video/mp4', progress, msg, info?.duration || 0);
}
const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'];
const AAC = ['-c:a', 'aac', '-b:a', '128k'];

// A video tool that turns one video into another.
function videoTool(def) {
  return {
    cat: 'media', time: '10 sec',
    input: { type: 'files', kinds: ['video'], noun: 'video', accept: 'video/*,.mp4,.mov,.webm,.mkv,.m4v', label: 'Choose a video' },
    ...def,
  };
}
const needVideo = async file => {
  const info = await probe(file);
  if (!info?.video) throw new Error('We couldn’t find any pictures in this video. It may be damaged, or only sound.');
  return info;
};
const isVideo = items => items.length === 1 && items[0].kind === 'video';
const isAudio = items => items.length === 1 && items[0].kind === 'audio';
const audioExt = items => isAudio(items) ? lib.ext(items[0].file) : '';

// ══════════════════════════ SOUND TOOLS ══════════════════════════

register({
  id: 'media-audio-info', cat: 'media', name: 'See how long a recording is', help: 'Length, quality and kind of sound file', glyph: 'i', time: 'Instant',
  words: 'audio info duration length sample rate channels bitrate mp3 wav metadata properties',
  input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*', label: 'Choose a recording' },
  fits: items => isAudio(items) ? 35 : 0,
  async run({ items, progress }) {
    const file = items[0].file;
    progress(0.2, 'Looking inside…');
    const info = await probe(file);
    if (!info?.audio) throw new Error('We couldn’t find any sound in this file.');
    const a = info.audio, rows = [['Length', fmtTime(info.duration)], ['Kind', `${codecName(a.codec)}${info.format ? ` in ${info.format}` : ''}`],
      ['Sample rate', `${a.rate.toLocaleString()} per second (${(a.rate / 1000).toLocaleString()} kHz)`],
      ['Channels', a.channels === 1 ? 'Mono (one channel)' : a.channels === 2 ? 'Stereo (two channels)' : `${a.channels} channels`],
      ['Quality', kbps(a.bitrate)], ['File size', lib.size(file.size)]];
    const api = await core();
    const head = api.wavParse(new Uint8Array(await file.slice(0, 65536).arrayBuffer()));
    const bits = new DataView(head.buffer, head.byteOffset).getUint32(12, true);
    if (bits) rows.splice(3, 0, ['Bits per sample', String(bits)]);
    try {
      const d = await decodeAudio(file, () => {});
      const peak = await peakOf(toPcm(d.chans));
      rows.push(['Loudest point', peak ? `${(20 * Math.log10(peak / 32768)).toFixed(1)} dB (0 is the most it can be)` : 'Silent']);
    } catch {}
    return { headline: fmtTime(info.duration), sub: `${codecName(a.codec)} · ${lib.size(file.size)}`, rows, html: player(file) };
  },
});

register({
  id: 'media-waveform', cat: 'media', name: 'Draw a picture of a recording', help: 'A waveform picture (PNG) to share or print', glyph: '∿', time: '3 sec',
  words: 'waveform audio image png visualize sound wave picture',
  input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*', label: 'Choose a recording' },
  options: [{ id: 'color', label: 'Colour', type: 'color', default: '#A1462E' }],
  fits: items => isAudio(items) ? 30 : 0,
  async run({ items, options, progress }) {
    const a = await decodeAudio(items[0].file, progress);
    progress(0.6, 'Drawing…');
    const m = monoMix(a.chans), W = 1600, H = 400, pad = 30, c = lib.canvas(W, H + pad), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H + pad);
    g.fillStyle = options.color || '#A1462E';
    const per = m.length / W, mid = H / 2;
    let top = 0; for (let i = 0; i < m.length; i++) top = Math.max(top, Math.abs(m[i]));
    const k = top > 0 ? (H / 2 - 8) / top : 0;
    for (let x = 0; x < W; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor(x * per), e = Math.min(m.length, Math.floor((x + 1) * per) + 1); i < e; i++) { const v = m[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      g.fillRect(x, mid - hi * k, 1, Math.max(1, (hi - lo) * k));
    }
    g.fillStyle = '#555'; g.font = '16px system-ui, sans-serif'; g.textBaseline = 'top';
    for (let i = 0; i <= 8; i++) { const t = a.duration * i / 8, x = i * (W - 1) / 8; g.fillRect(x, H, 1, 6); g.textAlign = i === 0 ? 'left' : i === 8 ? 'right' : 'center'; g.fillText(clock(t), x, H + 8); }
    const blob = await lib.toBlob(c, 'image/png');
    return { headline: 'Your picture is ready', sub: `${fmtTime(a.duration)} of sound · ${lib.size(blob.size)}`, files: [{ blob, name: `${lib.baseName(items[0].file)}-waveform.png` }], preview: lib.url(blob), label: { save: 'Save the picture' } };
  },
});

register({
  id: 'media-spectrogram', cat: 'media', name: 'See the pitches in a recording', help: 'A spectrogram picture: low notes at the bottom, high at the top', glyph: 'Hz', time: '5 sec',
  words: 'spectrogram frequency spectrum fft analysis pitch sonogram',
  input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*', label: 'Choose a recording' },
  fits: items => isAudio(items) ? 20 : 0,
  async run({ items, progress }) {
    const a = await decodeAudio(items[0].file, progress);
    const m = monoMix(a.chans), N = a.rate > 30000 ? 2048 : 1024, W = 1200, H = 480, L = 70, B = 34;
    const top = Math.min(a.rate / 2, 16000), bins = Math.floor(N * top / a.rate);
    const c = lib.canvas(W + L, H + B), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    const img = g.createImageData(W, H), col = new Float32Array(bins), mags = new Float32Array(W * bins);
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    let max = -Infinity;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let x = 0; x < W; x++) {
      const start = Math.floor((m.length - N) * x / (W - 1));
      for (let i = 0; i < N; i++) { re[i] = (m[start + i] || 0) * win[i]; im[i] = 0; }
      fft(re, im);
      for (let b = 0; b < bins; b++) { const v = 10 * Math.log10(re[b] * re[b] + im[b] * im[b] + 1e-12); mags[x * bins + b] = v; if (v > max) max = v; }
      if (x % 200 === 199) { progress(0.3 + 0.6 * x / W, 'Working out the pitches…'); await new Promise(r => setTimeout(r)); }
    }
    // colour: black → purple → orange → pale yellow, over the top 90 dB
    const ramp = t => { const s = [[0, 0, 0, 4], [0.35, 90, 20, 120], [0.65, 230, 90, 50], [1, 255, 245, 180]]; let i = 1; while (i < s.length - 1 && t > s[i][0]) i++; const [a0, r0, g0, b0] = s[i - 1], [a1, r1, g1, b1] = s[i], f = Math.max(0, Math.min(1, (t - a0) / (a1 - a0))); return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f]; };
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
      const b = Math.floor((H - 1 - y) * bins / H), t = Math.max(0, (mags[x * bins + b] - max + 90) / 90);
      const [r, gg, bb] = ramp(t), p = (y * W + x) * 4; img.data[p] = r; img.data[p + 1] = gg; img.data[p + 2] = bb; img.data[p + 3] = 255;
    }
    g.putImageData(img, L, 0);
    g.fillStyle = '#333'; g.font = '15px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
    const stepHz = top > 8000 ? 2000 : 1000;
    for (let f = 0; f <= top; f += stepHz) { const y = H - f / top * H; g.fillText(f ? `${f / 1000} kHz` : '0', L - 8, Math.min(H - 8, Math.max(8, y))); g.fillRect(L - 5, y, 5, 1); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let i = 0; i <= 6; i++) { const x = L + i * (W - 1) / 6; g.fillRect(x, H, 1, 6); g.fillText(clock(a.duration * i / 6), Math.min(c.width - 20, x), H + 9); }
    const blob = await lib.toBlob(c, 'image/png');
    return { headline: 'Your picture is ready', sub: 'Low notes at the bottom, high notes at the top. Brighter is louder.', files: [{ blob, name: `${lib.baseName(items[0].file)}-spectrogram.png` }], preview: lib.url(blob), label: { save: 'Save the picture' } };
  },
});

register({ id: 'media-audio-trim', ...soundTool({
  name: 'Cut the start and end off a recording', help: 'Keep only the part of the recording you want', draw: 't-split', showOptions: true, action: 'Cut it',
  words: 'trim audio cut clip shorten mp3 crop recording start end',
  options: [timeOpt('start', 'Start at', '0:00', 'Minutes and seconds, like 0:05'), timeOpt('end', 'End at', '', 'Leave empty to keep it to the end')],
  fits: items => isAudio(items) ? 75 : 0, title: () => 'Cut it shorter',
}, async ({ pcm, rate, channels, options, duration }) => {
  const s = parseTime(options.start, 0, 'start time'), e = parseTime(options.end, duration, 'end time');
  if (s >= duration) throw new Error(`The recording is only ${fmtTime(duration)} long. Choose a start time before that.`);
  if (e <= s) throw new Error('The end time needs to be after the start time.');
  const fb = channels * 2, a = Math.floor(s * rate) * fb, b = Math.min(pcm.byteLength, Math.floor(Math.min(e, duration) * rate) * fb);
  return { pcm: pcm.slice(a, b), headline: 'Cut to the part you wanted' };
}, 'cut') });

register({ id: 'media-volume', ...soundTool({
  name: 'Make a recording louder or quieter', help: 'Turn the volume up or down', glyph: 'VOL', showOptions: true, action: 'Change the volume',
  words: 'volume gain louder quieter amplify boost increase decrease audio',
  verified: 'Proven: making it louder never adds crackle from overflow, and “same volume” changes nothing.',
  options: [{ id: 'level', label: 'How much', type: 'choice', default: '200', choices: [
    { value: '150', label: 'A bit louder' }, { value: '200', label: 'Twice as loud' }, { value: '400', label: 'Much louder', help: 'For very quiet recordings' },
    { value: '70', label: 'A bit quieter' }, { value: '50', label: 'Half as loud' }, { value: 'custom', label: 'My own amount' }] },
  { id: 'pct', label: 'My own amount', type: 'number', default: 120, unit: '%', min: 0, max: 1000, help: '100% is the same as now' }],
  fits: items => isAudio(items) ? 70 : 0, title: () => 'Make it louder',
}, async ({ pcm, api, options }) => {
  const pct = options.level === 'custom' ? Number(options.pct) : Number(options.level);
  if (!(pct >= 0 && pct <= 1000)) throw new Error('Choose an amount between 0% and 1000%.');
  const g = Math.round(pct / 100 * 32768), peak = api.pcmPeak(pcm);
  const out = api.pcmGain(pcm, g);
  const clipped = peak * pct / 100 > 32767;
  return { pcm: out, headline: pct > 100 ? 'Made louder' : pct < 100 ? 'Made quieter' : 'Volume unchanged', sub: clipped ? 'The loudest moments were already near the limit, so they are held at the limit instead of crackling.' : undefined };
}, 'volume') });

register({ id: 'media-normalize', ...soundTool({
  name: 'Make a quiet recording as loud as it can be', help: 'Turns it up evenly, without crackle', glyph: 'MAX',
  words: 'normalize normalise peak loudness volume maximize audio level',
  verified: 'Proven: turning it up never makes a sample wrap round, so it can’t crackle.',
  fits: items => isAudio(items) ? 50 : 0,
}, async ({ pcm, api }) => {
  const peak = api.pcmPeak(pcm);
  if (!peak) throw new Error('This recording is silent, so there is nothing to turn up.');
  const target = 0.89 * 32767; // −1 dB
  const g = Math.min(64 * 32768, Math.floor(target / peak * 32768));
  const x = g / 32768;
  return { pcm: api.pcmGain(pcm, g), headline: x > 1.02 ? `Made ${x.toFixed(1)} times louder` : x < 0.98 ? 'Made a little quieter' : 'It was already as loud as it can be' };
}, 'louder') });

register({ id: 'media-fade', ...soundTool({
  name: 'Fade a recording in and out', help: 'Starts softly and ends softly', glyph: '◢◣', showOptions: true, action: 'Add the fades',
  words: 'fade in fade out audio crossfade smooth start end',
  verified: 'Tested: fading keeps the length and never makes any moment louder.',
  options: [{ id: 'fin', label: 'Fade in over', type: 'number', default: 2, unit: 'seconds', min: 0 }, { id: 'fout', label: 'Fade out over', type: 'number', default: 3, unit: 'seconds', min: 0 }],
  fits: items => isAudio(items) ? 40 : 0,
}, async ({ pcm, api, rate, channels, options }) => {
  const fin = Math.max(0, Number(options.fin) || 0), fout = Math.max(0, Number(options.fout) || 0);
  return { pcm: api.pcmFade(pcm, channels, Math.round(fin * rate), Math.round(fout * rate)), headline: 'Fades added' };
}, 'faded') });

register({ id: 'media-audio-speed', ...soundTool({
  name: 'Speed up or slow down a recording', help: 'Keeps voices sounding normal', glyph: '×2', showOptions: true, action: 'Change the speed',
  words: 'speed tempo slow down speed up playback rate audio time stretch wsola',
  options: [{ id: 'speed', label: 'New speed', type: 'choice', default: '1.5', choices: [
    { value: '0.5', label: 'Half speed' }, { value: '0.75', label: 'A bit slower' }, { value: '1.25', label: 'A bit faster' },
    { value: '1.5', label: '1.5 times as fast' }, { value: '2', label: 'Twice as fast' }] },
  { id: 'keep', label: 'Keep voices at the same pitch', type: 'check', default: true }],
  fits: items => isAudio(items) ? 40 : 0,
}, async ({ chans, rate, options, progress }) => {
  const s = Number(options.speed) || 1;
  const out = options.keep ? await wsola(chans, s, rate, progress) : chans.map(c => resample(c, s));
  return { pcm: toPcm(out), headline: s > 1 ? 'Sped up' : 'Slowed down' };
}, 'speed') });

register({ id: 'media-pitch', ...soundTool({
  name: 'Make a voice higher or lower', help: 'Changes the pitch, keeps the speed', glyph: '♪↕', showOptions: true, action: 'Change the pitch',
  words: 'pitch shift semitones higher lower voice changer chipmunk deep',
  options: [{ id: 'semi', label: 'How much', type: 'choice', default: '4', choices: [
    { value: '12', label: 'Much higher', help: 'One octave up' }, { value: '4', label: 'Higher' }, { value: '2', label: 'A little higher' },
    { value: '-2', label: 'A little lower' }, { value: '-4', label: 'Lower' }, { value: '-12', label: 'Much lower', help: 'One octave down' }] }],
  fits: items => isAudio(items) ? 20 : 0,
}, async ({ chans, rate, options, progress }) => {
  const r = Math.pow(2, Number(options.semi) / 12);
  const stretched = await wsola(chans, 1 / r, rate, progress); // longer by r, same pitch
  const out = stretched.map(c => resample(c, r));               // back to the length, pitch × r
  return { pcm: toPcm(out), headline: r > 1 ? 'Made higher' : 'Made lower' };
}, 'pitch') });

register({ id: 'media-audio-reverse', ...soundTool({
  name: 'Play a recording backwards', help: 'Reverse the sound', glyph: '◀◀',
  words: 'reverse audio backwards backward play',
  verified: 'Tested: reversing twice gives back exactly the original, and the length never changes.',
  fits: items => isAudio(items) ? 15 : 0,
}, async ({ pcm, api, channels }) => ({ pcm: api.pcmReverse(pcm, channels), headline: 'Reversed' }), 'backwards') });

register({ id: 'media-silence', ...soundTool({
  name: 'Take the long pauses out of a recording', help: 'Cuts the quiet gaps between words', glyph: '‖✂',
  words: 'remove silence trim silence pauses gaps dead air quiet',
  verified: 'Tested: cutting silence never makes it longer, and only whole moments of sound are kept.',
  options: [{ id: 'gap', label: 'Cut pauses longer than', type: 'number', default: 0.7, unit: 'seconds', min: 0.1 },
    { id: 'quiet', label: 'What counts as quiet', type: 'choice', default: 'normal', choices: [{ value: 'strict', label: 'Only near silence' }, { value: 'normal', label: 'Quiet' }, { value: 'loose', label: 'Quiet, with some background noise' }] }],
  fits: items => isAudio(items) ? 45 : 0,
}, async ({ pcm, api, rate, channels, options }) => {
  const peak = api.pcmPeak(pcm);
  const frac = { strict: 0.01, normal: 0.03, loose: 0.08 }[options.quiet] || 0.03;
  const thr = Math.max(30, Math.round(peak * frac));
  const gap = Math.max(0.1, Number(options.gap) || 0.7);
  const out = api.pcmCutSilence(pcm, channels, thr, Math.round(gap * rate), Math.round(Math.min(0.25, gap / 2) * rate));
  const cut = (pcm.byteLength - out.byteLength) / 2 / channels / rate;
  return { pcm: out, headline: cut >= 0.1 ? `Took out ${fmtTime(cut)} of pauses` : 'There were no long pauses to take out' };
}, 'no-pauses') });

register({ id: 'media-mono', ...soundTool({
  name: 'Change a recording between stereo and mono', help: 'One channel or two', glyph: 'L R',
  words: 'stereo to mono mono to stereo channels mix down downmix',
  verified: 'Tested: mono made from a copied-to-stereo recording is exactly the original.',
  options: [{ id: 'to', label: 'Make it', type: 'choice', default: 'auto', choices: [{ value: 'auto', label: 'Switch it', help: 'Stereo becomes mono, mono becomes stereo' }, { value: 'mono', label: 'Mono (one channel)' }, { value: 'stereo', label: 'Stereo (two channels)' }] }],
  fits: items => isAudio(items) ? 20 : 0,
}, async ({ pcm, api, channels, options }) => {
  const to = options.to === 'auto' ? (channels === 1 ? 'stereo' : 'mono') : options.to;
  if (to === 'mono') return channels === 1 ? { pcm, headline: 'It was already mono' } : { pcm: api.pcmMono(pcm, channels), channels: 1, headline: 'Made mono' };
  const mono = channels === 1 ? pcm : api.pcmMono(pcm, channels);
  return { pcm: api.pcmStereo(mono), channels: 2, headline: 'Made stereo' };
}, 'mixed') });

register({
  id: 'media-to-wav', cat: 'media', name: 'Turn a recording into WAV', help: 'Best quality, for editing programs', glyph: 'WAV', time: '3 sec',
  words: 'convert to wav mp3 to wav m4a to wav ogg to wav uncompressed pcm audio converter',
  verified: 'Tested: the WAV header always says exactly how much sound follows it.',
  input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*', label: 'Choose a recording' },
  fits: items => isAudio(items) && audioExt(items) !== 'wav' ? 30 : 0,
  async run({ items, progress }) {
    const a = await decodeAudio(items[0].file, progress);
    progress(0.6, 'Making the WAV…');
    const blob = await wavBlob(toPcm(a.chans), a.rate, a.channels);
    return audioResult({ blob, name: `${lib.baseName(items[0].file)}.wav` }, 'Your WAV is ready', `${fmtTime(a.duration)} · ${lib.size(blob.size)}`);
  },
});

register({
  id: 'media-to-mp3', cat: 'media', name: 'Turn a recording into MP3', help: 'Small, and plays on everything', glyph: 'MP3', time: '5 sec',
  words: 'convert to mp3 wav to mp3 m4a to mp3 ogg to mp3 video to mp3 audio converter encoder lame',
  input: { type: 'files', kinds: ['audio', 'video'], noun: 'sound recording', accept: 'audio/*,video/*', label: 'Choose a recording' },
  options: [{ id: 'kb', label: 'Quality', type: 'choice', default: '128', choices: [{ value: '64', label: 'Smallest', help: 'Fine for voices' }, { value: '128', label: 'Good', help: 'Fine for most music' }, { value: '192', label: 'Best' }] }],
  fits: items => isAudio(items) && audioExt(items) !== 'mp3' ? 80 : 0, title: () => 'Turn it into an MP3',
  async run({ items, options, progress }) {
    const a = await decodeAudio(items[0].file, progress);
    const kb = Math.min(Number(options.kb) || 128, a.rate <= 24000 ? 64 : 320); // low sample rates can't use more
    const blob = await mp3Blob(toPcm(a.chans), a.rate, a.channels, kb, progress);
    return audioResult({ blob, name: `${lib.baseName(items[0].file)}.mp3` }, 'Your MP3 is ready', `${fmtTime(a.duration)} · ${lib.size(blob.size)}`, { before: items[0].size, after: blob.size });
  },
});

register({
  order: true, action: 'Join them', // views.js: set the order before joining
  id: 'media-audio-join', cat: 'media', name: 'Join recordings into one', help: 'One after the other, in the order you chose', draw: 't-join', time: '5 sec',
  words: 'join merge combine concatenate audio mp3 recordings together',
  input: { type: 'files', kinds: ['audio', 'video'], multiple: true, noun: 'sound recordings', accept: 'audio/*,video/*', label: 'Choose the recordings' },
  options: [{ id: 'gap', label: 'Pause between them', type: 'number', default: 0.5, unit: 'seconds', min: 0 }, SAVE_AS],
  fits: items => items.length > 1 && items.every(i => i.kind === 'audio') ? 92 : 0,
  title: items => `Join these ${items.length} recordings into one`,
  async run({ items, options, progress }) {
    if (items.length < 2) throw new Error('Choose two or more recordings to join.');
    const parts = [];
    for (const [i, it] of items.entries()) parts.push(await decodeAudio(it.file, f => progress(0.5 * (i + f) / items.length, `Reading ${i + 1} of ${items.length}…`)));
    const rate = Math.max(...parts.map(p => p.rate)), ch = Math.max(...parts.map(p => p.channels));
    const gap = Math.round(Math.max(0, Number(options.gap) || 0) * rate);
    const fixed = parts.map(p => { let c = p.rate === rate ? p.chans : p.chans.map(x => resample(x, p.rate / rate)); while (c.length < ch) c = [...c, c[0]]; return c.slice(0, ch); });
    const total = fixed.reduce((s, c) => s + c[0].length, 0) + gap * (fixed.length - 1);
    const out = Array.from({ length: ch }, () => new Float32Array(total));
    let at = 0;
    for (const c of fixed) { for (let k = 0; k < ch; k++) out[k].set(c[k], at); at += c[0].length + gap; }
    const f = await saveAudio({ pcm: toPcm(out), rate, channels: ch, src: parts.every(p => p.src === 'wav') ? 'wav' : 'mp3' }, options.format || 'auto', `${lib.baseName(items[0].file)}-joined`, progress);
    return { ...audioResult(f, `Joined ${items.length} recordings`, `${fmtTime(total / rate)} long · ${lib.size(f.blob.size)}`), view: 'join' };
  },
});

// ── Live tools: recorders and the camera. They add their own buttons to the working box. ──
function livePanel(progress) {
  const box = document.querySelector('#tool-flow .stage__view') || document.querySelector('.stage__view');
  box?.querySelector('.meter__bar')?.setAttribute('hidden', '');
  const num = box?.querySelector('[data-pct]'); if (num) num.hidden = true;
  const div = document.createElement('div');
  div.className = 'ui-stack ui-stack--center';
  box?.append(div);
  return div;
}
const button = (label, primary = true) => { const b = document.createElement('button'); b.type = 'button'; b.className = `btn ${primary ? 'btn--primary' : 'btn--secondary'} btn--lg press`; b.textContent = label; return b; };
const clicked = b => new Promise(ok => b.addEventListener('click', ok, { once: true }));
function leaving() { const start = location.pathname + location.hash; return new Promise(ok => { const h = () => { if (location.pathname + location.hash !== start) { for (const t of ['hashchange', 'popstate', 'ch:route']) removeEventListener(t, h); ok('left'); } }; for (const t of ['hashchange', 'popstate', 'ch:route']) addEventListener(t, h); }); } // ch:route: the app moved to another page
const stopAll = stream => stream?.getTracks().forEach(t => t.stop());
function mediaError(e, what) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return new Error(`We weren’t allowed to use the ${what}. Click the sign at the left of the address bar, choose Allow, then try again.`);
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return new Error(`We couldn’t find a ${what} on this computer. Check it is plugged in, then try again.`);
  if (e?.name === 'NotReadableError') return new Error(`The ${what} is being used by another app. Close that app, then try again.`);
  return new Error(`We couldn’t start the ${what}. ${e?.message || ''}`.trim());
}
function pickMime(kind) {
  const list = kind === 'audio' ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']
    : ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return list.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
}
// Record a stream until Stop is clicked, the stream ends, or the person leaves. → Blob
async function record(stream, { kind, progress, panel, max = 3600, label = 'Recording' }) {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser can’t record. Try the newest Chrome, Edge, Firefox or Safari.');
  const mime = pickMime(kind), rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {}), parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const stopBtn = button('Stop recording'); panel.append(stopBtn); stopBtn.focus();
  const t0 = Date.now();
  rec.start(1000);
  const timer = setInterval(() => progress(null, `${label}… ${clock((Date.now() - t0) / 1000)}`), 250);
  const ended = new Promise(ok => stream.getTracks().forEach(t => t.addEventListener('ended', ok)));
  const why = await Promise.race([clicked(stopBtn), ended, leaving(), new Promise(ok => setTimeout(ok, max * 1000))]);
  clearInterval(timer);
  const done = new Promise(ok => { rec.onstop = ok; });
  if (rec.state !== 'inactive') rec.stop();
  await done; stopAll(stream); stopBtn.remove();
  if (why === 'left') throw new Error('Recording stopped.');
  const blob = new Blob(parts, { type: rec.mimeType || mime || (kind === 'audio' ? 'audio/webm' : 'video/webm') });
  if (!blob.size) throw new Error('Nothing was recorded. Try again, and wait a moment before stopping.');
  return { blob, seconds: (Date.now() - t0) / 1000 };
}

register({
  id: 'media-voice', cat: 'media', name: 'Record a voice message', help: 'Talk, then save it as a sound file', glyph: 'REC', time: 'Instant', isNew: true,
  words: 'voice recorder microphone record audio dictaphone memo voice note',
  input: { type: 'none' }, action: 'Start recording',
  options: [{ id: 'format', label: 'Save it as', type: 'choice', default: 'mp3', choices: [{ value: 'mp3', label: 'MP3', help: 'Plays on everything' }, { value: 'wav', label: 'WAV', help: 'Best quality, much bigger' }] }],
  async run({ options, progress }) {
    const panel = livePanel(progress);
    progress(null, 'Asking to use the microphone…');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { throw mediaError(e, 'microphone'); }
    // a simple level bar so people can see it hears them
    const bar = document.createElement('div');
    bar.className = 'meter';
    bar.innerHTML = '<div class="meter__bar"><div class="meter__fill"></div></div>';
    const fill = bar.querySelector('.meter__fill');
    panel.append(bar);
    const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
    const data = new Uint8Array(an.fftSize); let raf;
    const tick = () => { an.getByteTimeDomainData(data); let p = 0; for (const v of data) p = Math.max(p, Math.abs(v - 128)); fill.style.setProperty('--value', Math.min(100, p / 1.1) + '%'); raf = requestAnimationFrame(tick); };
    tick();
    let rec;
    try { rec = await record(stream, { kind: 'audio', progress, panel, label: 'Recording' }); }
    finally { cancelAnimationFrame(raf); ctx.close(); bar.remove(); }
    progress(0.3, 'Saving…');
    const a = await decodeAudio(new File([rec.blob], 'voice.webm', { type: rec.blob.type }), () => {});
    const pcm = toPcm(a.chans);
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
    const f = await saveAudio({ pcm, rate: a.rate, channels: a.channels, src: '' }, options.format === 'wav' ? 'wav' : 'mp3', `Voice message ${stamp}`, progress);
    return audioResult(f, 'Your recording is ready', `${fmtTime(a.duration)} · ${lib.size(f.blob.size)}. Listen to it, then save it.`);
  },
});

// ── Sound makers ──
const RATE = 44100;
function synth(seconds, channels, fn) {
  const n = Math.round(seconds * RATE), out = Array.from({ length: channels }, () => new Float32Array(n));
  fn(out, n);
  return out;
}
async function finishSynth(chans, name, format, progress, headline, sub) {
  const api = await core();
  const pcm = api.pcmFade(toPcm(chans), chans.length, Math.round(RATE * 0.01), Math.round(RATE * 0.01)); // no click at the ends
  const f = await saveAudio({ pcm, rate: RATE, channels: chans.length, src: format === 'wav' ? 'wav' : '' }, format, name, progress);
  return audioResult(f, headline, sub ?? `${fmtTime(chans[0].length / RATE)} · ${lib.size(f.blob.size)}`);
}
const synthFormat = def => ({ id: 'format', label: 'Save it as', type: 'choice', default: def, choices: [{ value: 'wav', label: 'WAV', help: 'Exact, bigger' }, { value: 'mp3', label: 'MP3', help: 'Small' }] });

register({
  id: 'media-sweep', cat: 'media', name: 'Make a sound that slides from low to high', help: 'A frequency sweep, to test speakers or hearing', glyph: '/Hz', time: 'Instant',
  words: 'frequency sweep chirp sine sweep speaker test hearing test tone generator',
  input: { type: 'none' }, action: 'Make the sound', showOptions: true,
  options: [{ id: 'from', label: 'Start at', type: 'number', default: 20, unit: 'Hz', min: 1, max: 22000 }, { id: 'to', label: 'End at', type: 'number', default: 20000, unit: 'Hz', min: 1, max: 22000 },
    { id: 'secs', label: 'How long', type: 'number', default: 10, unit: 'seconds', min: 1, max: 600 },
    { id: 'shape', label: 'How it slides', type: 'choice', default: 'log', choices: [{ value: 'log', label: 'Evenly through the notes', help: 'Sounds natural' }, { value: 'lin', label: 'Evenly through the numbers' }] },
    { id: 'vol', label: 'Volume', type: 'range', default: 50, min: 5, max: 100, unit: '%' }, synthFormat('wav')],
  async run({ options, progress }) {
    const f0 = Math.min(22000, Math.max(1, Number(options.from) || 20)), f1 = Math.min(22000, Math.max(1, Number(options.to) || 20000)), T = Math.min(600, Math.max(1, Number(options.secs) || 10)), v = (Number(options.vol) || 50) / 100;
    const chans = synth(T, 1, ([c], n) => {
      let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / n, f = options.shape === 'lin' ? f0 + (f1 - f0) * t : f0 * Math.pow(f1 / f0, t); ph += 2 * Math.PI * f / RATE; c[i] = v * Math.sin(ph); }
    });
    return finishSynth(chans, `sweep-${f0}-${f1}Hz`, options.format, progress, 'Your sound is ready', `From ${f0.toLocaleString()} Hz to ${f1.toLocaleString()} Hz over ${fmtTime(T)}. Start with the volume low.`);
  },
});

register({
  id: 'media-binaural', cat: 'media', name: 'Make binaural beats', help: 'A slightly different note in each ear. Use headphones.', glyph: 'L≈R', time: '3 sec',
  words: 'binaural beats relaxation focus sleep meditation brainwave alpha theta headphones',
  input: { type: 'none' }, action: 'Make the sound', showOptions: true,
  options: [{ id: 'base', label: 'Base note', type: 'number', default: 200, unit: 'Hz', min: 40, max: 1000 },
    { id: 'beat', label: 'Beat', type: 'choice', default: '10', choices: [{ value: '2', label: '2 Hz (delta)', help: 'Deep sleep' }, { value: '6', label: '6 Hz (theta)', help: 'Meditation' }, { value: '10', label: '10 Hz (alpha)', help: 'Relaxed' }, { value: '16', label: '16 Hz (beta)', help: 'Focus' }] },
    { id: 'mins', label: 'How long', type: 'number', default: 5, unit: 'minutes', min: 1, max: 60 },
    { id: 'vol', label: 'Volume', type: 'range', default: 40, min: 5, max: 100, unit: '%' }, synthFormat('mp3')],
  async run({ options, progress }) {
    const base = Math.min(1000, Math.max(40, Number(options.base) || 200)), beat = Number(options.beat) || 10, T = Math.min(60, Math.max(1, Number(options.mins) || 5)) * 60, v = (Number(options.vol) || 40) / 100;
    progress(0.1, 'Making the sound…');
    const chans = synth(T, 2, ([l, r], n) => { const a = 2 * Math.PI * base / RATE, b = 2 * Math.PI * (base + beat) / RATE; for (let i = 0; i < n; i++) { l[i] = v * Math.sin(a * i); r[i] = v * Math.sin(b * i); } });
    const api = await core(); // fade in and out over 3 seconds
    const pcm = api.pcmFade(toPcm(chans), 2, RATE * 3, RATE * 3);
    const f = await saveAudio({ pcm, rate: RATE, channels: 2, src: options.format === 'wav' ? 'wav' : '' }, options.format, `binaural-${base}Hz-${beat}Hz`, progress);
    return audioResult(f, 'Your sound is ready', `${base} Hz in the left ear, ${base + beat} Hz in the right. ${fmtTime(T)} · ${lib.size(f.blob.size)}. Use headphones.`);
  },
});

const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], A: [697, 1633], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], B: [770, 1633],
  7: [852, 1209], 8: [852, 1336], 9: [852, 1477], C: [852, 1633], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477], D: [941, 1633] };
register({
  id: 'media-dtmf', cat: 'media', name: 'Make telephone keypad tones', help: 'The beeps a phone makes when you press keys (DTMF)', glyph: '#☎', time: 'Instant',
  words: 'dtmf touch tone phone keypad dial tones generator beeps',
  input: { type: 'none' }, action: 'Make the tones', showOptions: true,
  options: [{ id: 'keys', label: 'Keys to press', type: 'text', default: '0123456789', placeholder: 'like 01632 960123', help: 'Numbers, * and #. Spaces and dashes are skipped; a comma is a pause.' },
    { id: 'ms', label: 'Each tone lasts', type: 'number', default: 150, unit: 'milliseconds', min: 40, max: 2000 },
    { id: 'gap', label: 'Gap between tones', type: 'number', default: 100, unit: 'milliseconds', min: 20, max: 2000 }, synthFormat('wav')],
  async run({ options, progress }) {
    const keys = String(options.keys || '').toUpperCase().replace(/[\s\-().]/g, '');
    const bad = keys.replace(/[0-9*#A-D,]/g, '');
    if (!keys) throw new Error('Type the keys to press, like 0123.');
    if (bad) throw new Error(`Phones don’t have a “${bad[0]}” key. Use numbers, * and #.`);
    const ms = Math.min(2000, Math.max(40, Number(options.ms) || 150)) / 1000, gap = Math.min(2000, Math.max(20, Number(options.gap) || 100)) / 1000;
    const T = [...keys].reduce((s, k) => s + (k === ',' ? 0.5 : ms + gap), 0.1);
    const chans = synth(T, 1, ([c]) => {
      let at = Math.round(0.05 * RATE);
      for (const k of keys) {
        if (k === ',') { at += Math.round(0.5 * RATE); continue; }
        const [lo, hi] = DTMF[k], n = Math.round(ms * RATE), ramp = Math.round(0.004 * RATE);
        for (let i = 0; i < n && at + i < c.length; i++) { const env = Math.min(1, i / ramp, (n - i) / ramp); c[at + i] = 0.35 * env * (Math.sin(2 * Math.PI * lo * i / RATE) + Math.sin(2 * Math.PI * hi * i / RATE)); }
        at += n + Math.round(gap * RATE);
      }
    });
    return finishSynth(chans, `tones-${keys.replace(/[^0-9A-D]/g, '').slice(0, 20) || 'keys'}`, options.format, progress, 'Your tones are ready', `${keys.replace(/,/g, '').length} keys · ${fmtTime(T)}`);
  },
});

// ══════════════════════════ VIDEO TOOLS ══════════════════════════

const resLabel = (w, h) => { const p = Math.min(w, h); return p >= 2000 ? '4K' : p >= 1400 ? '1440p' : p >= 1000 ? 'Full HD (1080p)' : p >= 700 ? 'HD (720p)' : p >= 460 ? '480p' : p >= 340 ? '360p' : 'small'; };

register(videoTool({
  id: 'media-video-info', name: 'See how long a video is', help: 'Length, picture size and kind of video', glyph: 'i', time: 'Instant',
  words: 'video info duration length resolution frame rate fps codec bitrate metadata properties size',
  fits: items => isVideo(items) ? 30 : 0,
  async run({ items, progress }) {
    const file = items[0].file;
    progress(0.3, 'Looking inside…');
    const info = await needVideo(file);
    const v = info.video, a = info.audio;
    const rows = [['Length', fmtTime(info.duration)], ['Picture size', `${v.w} × ${v.h} (${resLabel(v.w, v.h)})`],
      ['Frames per second', v.fps ? String(Math.round(v.fps * 100) / 100) : 'unknown'], ['Video kind', `${codecName(v.codec)}${info.format ? ` in ${info.format}` : ''}`],
      ['Sound', a ? `${codecName(a.codec)}, ${a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : `${a.channels} channels`}, ${(a.rate / 1000).toLocaleString()} kHz` : 'No sound'],
      ['Quality', kbps((v.bitrate || 0) + (a?.bitrate || 0))], ['File size', lib.size(file.size)]];
    if (v.rotation) rows.push(['Turned', `${v.rotation}°`]);
    return { headline: fmtTime(info.duration), sub: `${v.w} × ${v.h} · ${lib.size(file.size)}`, rows, preview: items[0].preview };
  },
}));

// Pictures from a video at given times, via Mediabunny's CanvasSink (falls back to <video> seeking).
async function framesAt(file, times, maxEdge, progress) {
  const out = [];
  try {
    const m = await mb();
    const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('no decode');
    const k = Math.min(1, maxEdge / Math.max(track.displayWidth, track.displayHeight));
    const sink = new m.CanvasSink(track, { width: Math.round(track.displayWidth * k / 2) * 2, height: Math.round(track.displayHeight * k / 2) * 2, poolSize: 0 });
    let i = 0;
    for await (const w of sink.canvasesAtTimestamps(times)) {
      if (w) out.push({ t: times[i], canvas: w.canvas });
      progress(0.1 + 0.8 * ++i / times.length, `Taking picture ${i} of ${times.length}…`);
    }
    return out;
  } catch (e) { console.warn('CanvasSink failed, seeking instead', e); }
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = lib.url(file);
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('We couldn’t play this video in the browser, so we can’t take pictures from it.')); });
  for (const [i, t] of times.entries()) {
    await new Promise(ok => { v.onseeked = ok; v.currentTime = Math.min(t, v.duration - 0.01); });
    const k = Math.min(1, maxEdge / Math.max(v.videoWidth, v.videoHeight)), c = lib.canvas(v.videoWidth * k, v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); out.push({ t, canvas: c });
    progress(0.1 + 0.8 * (i + 1) / times.length, `Taking picture ${i + 1} of ${times.length}…`);
  }
  return out;
}
const stampName = t => `${String(Math.floor(t / 60)).padStart(2, '0')}m${(t % 60).toFixed(1).padStart(4, '0')}s`;

register(videoTool({
  id: 'media-video-frames', name: 'Take pictures from a video', help: 'Saves still photos at even times through the video', glyph: 'JPG', time: '5 sec',
  words: 'video thumbnails frame extractor screenshots stills snapshots jpg images from video capture frames',
  options: [{ id: 'how', label: 'How many pictures', type: 'choice', default: '12', choices: [{ value: '1', label: 'Just one, from the middle' }, { value: '6', label: '6' }, { value: '12', label: '12' }, { value: '24', label: '24' }, { value: 'sec', label: 'One every …', help: 'Type the seconds below' }] },
    { id: 'every', label: 'One every', type: 'number', default: 5, unit: 'seconds', min: 0.1 }],
  showOptions: true, action: 'Take the pictures',
  fits: items => isVideo(items) ? 40 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file), D = info.duration;
    let times;
    if (options.how === 'sec') { const e = Math.max(0.1, Number(options.every) || 5); times = []; for (let t = 0; t < D && times.length < 500; t += e) times.push(t); }
    else { const n = Number(options.how) || 12; times = n === 1 ? [D / 2] : Array.from({ length: n }, (_, i) => D * (i + 0.5) / n); }
    const frames = await framesAt(file, times, 1920, progress);
    if (!frames.length) throw new Error('We couldn’t take any pictures from this video.');
    progress(0.92, 'Saving the pictures…');
    const files = [];
    for (const f of frames) files.push({ blob: await lib.toBlob(f.canvas, 'image/jpeg', 0.9), name: `${lib.baseName(file)}-${stampName(f.t)}.jpg` });
    // a contact sheet as the preview
    const cols = Math.min(4, frames.length), rows = Math.ceil(Math.min(frames.length, 16) / cols), tw = 240, th = Math.round(tw * frames[0].canvas.height / frames[0].canvas.width);
    const sheet = lib.canvas(cols * tw, rows * th), g = sheet.getContext('2d');
    frames.slice(0, 16).forEach((f, i) => g.drawImage(f.canvas, (i % cols) * tw, Math.floor(i / cols) * th, tw, th));
    const preview = lib.url(await lib.toBlob(sheet, 'image/jpeg', 0.8));
    if (files.length === 1) return { headline: 'Your picture is ready', sub: `${frames[0].canvas.width} × ${frames[0].canvas.height}`, files, preview: lib.url(files[0].blob), label: { save: 'Save the picture' } };
    const z = await lib.zip(files, `${lib.baseName(file)}-pictures.zip`);
    return { headline: `${files.length} pictures`, sub: `In one ZIP folder · ${lib.size(z.blob.size)}`, files: [z], preview, label: { save: 'Save the pictures (ZIP)' } };
  },
}));

// A contact sheet: evenly spaced stills in a grid, with a title band and the time on each. The grid layout runs in the CleverLang core.
register(videoTool({
  id: 'media-video-sheet', name: 'Make a contact sheet of a video', help: 'One picture with a grid of stills from the whole video, each with its time', glyph: '▦', time: '5 sec', isNew: true,
  words: 'contact sheet video thumbnails grid storyboard preview sheet mosaic thumbnail grid screens overview vcsi mtn',
  options: [{ id: 'n', label: 'How many stills', type: 'choice', default: '16', choices: ['9', '16', '24', '36', '48'].map(v => ({ value: v, label: v })) },
    { id: 'cols', label: 'Across', type: 'choice', default: '4', choices: ['3', '4', '5', '6'].map(v => ({ value: v, label: `${v} columns` })) },
    { id: 'tile', label: 'Size of each still', type: 'choice', default: '360', choices: [{ value: '240', label: 'Small', help: '240 wide' }, { value: '360', label: 'Medium', help: '360 wide' }, { value: '480', label: 'Large', help: '480 wide' }] },
    { id: 'dark', label: 'Dark background', type: 'check', default: true }],
  showOptions: true, action: 'Make the sheet',
  verified: 'Proven for every size: stills side by side never overlap. Tested on thousands of random grids: every still sits inside the sheet and below the title, none overlap, and they come in reading order with exactly enough rows.',
  fits: items => isVideo(items) ? 30 : 0,
  async run({ items, options: o, progress }) {
    const file = items[0].file, info = await needVideo(file), D = info.duration;
    const n = Math.max(1, Math.min(48, Number(o.n) || 16)), tw = Math.min(480, Number(o.tile) || 360);
    const times = Array.from({ length: n }, (_, i) => D * (i + 0.5) / n);
    const frames = await framesAt(file, times, tw * 2, progress);
    if (!frames.length) throw new Error('We couldn’t take any pictures from this video.');
    progress(0.92, 'Laying out the sheet…');
    const f0 = frames[0].canvas, th = Math.max(1, Math.round(tw * f0.height / f0.width)), gap = 8, head = 64;
    const L = (await core()).sheetLayout(frames.length, Number(o.cols) || 4, tw, th, gap, head);
    const u = new DataView(L.buffer, L.byteOffset, L.byteLength), at = k => u.getUint32(k * 4, true);
    const W = at(2), H = at(3), c = lib.canvas(W, H), g = c.getContext('2d');
    const bg = o.dark ? '#111' : '#fff', fg = o.dark ? '#eee' : '#222', dim = o.dark ? '#999' : '#666';
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.textBaseline = 'top'; g.fillStyle = fg; g.font = '600 20px system-ui, sans-serif';
    let name = file.name || 'video';
    while (name.length > 4 && g.measureText(name).width > W - 2 * gap - 8) name = name.slice(0, -4) + '…';
    g.fillText(name, gap + 4, 12);
    g.fillStyle = dim; g.font = '15px system-ui, sans-serif';
    g.fillText(`${fmtTime(D)} · ${info.video.w} × ${info.video.h} · ${codecName(info.video.codec)} · ${lib.size(file.size)}`, gap + 4, 38);
    g.font = '600 13px ui-monospace, monospace';
    frames.forEach((f, i) => {
      const x = at(4 + 2 * i), y = at(5 + 2 * i);
      g.drawImage(f.canvas, x, y, tw, th);
      const s = clock(f.t), w = g.measureText(s).width + 10;
      g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(x + tw - w - 4, y + th - 22, w, 18);
      g.fillStyle = '#fff'; g.fillText(s, x + tw - w + 1, y + th - 19);
    });
    const blob = await lib.toBlob(c, 'image/jpeg', 0.88);
    return { headline: 'Your contact sheet is ready', sub: `${lib.plural(frames.length, 'still')} · ${W} × ${H} pixels · ${lib.size(blob.size)}`, files: [{ blob, name: `${lib.baseName(file)}-sheet.jpg` }], preview: lib.url(blob), label: { save: 'Save the picture' } };
  },
}));

const GIF_SIZE = { id: 'size', label: 'Size', type: 'choice', default: '480', choices: [{ value: '320', label: 'Small', help: '320 wide' }, { value: '480', label: 'Medium', help: '480 wide' }, { value: '720', label: 'Large', help: '720 wide, a much bigger file' }] };
const gifFilter = (w, fps) => `fps=${fps},scale=${w}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;

register(videoTool({
  id: 'media-video-gif', name: 'Turn a video into a moving picture (GIF)', help: 'A short clip that plays by itself in messages', glyph: 'GIF', time: '15 sec',
  words: 'video to gif convert mp4 to gif animated gif maker clip',
  options: [timeOpt('start', 'Start at', '0:00'), { id: 'len', label: 'How long', type: 'number', default: 5, unit: 'seconds', min: 0.5, max: 30 }, GIF_SIZE,
    { id: 'fps', label: 'Smoothness', type: 'choice', default: '10', choices: [{ value: '8', label: 'Normal', help: 'Smaller file' }, { value: '12', label: 'Smooth' }, { value: '20', label: 'Very smooth', help: 'Much bigger file' }] }],
  showOptions: true, action: 'Make the GIF',
  fits: items => isVideo(items) ? 45 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file);
    const s = parseTime(options.start, 0, 'start time');
    if (s >= info.duration) throw new Error(`The video is only ${fmtTime(info.duration)} long. Choose a start time before that.`);
    const len = Math.min(30, Math.max(0.5, Number(options.len) || 5), info.duration - s), w = Math.min(Number(options.size) || 480, info.video.w);
    const ext = lib.ext(file) || 'mp4';
    const blob = await ffRun([{ name: `in.${ext}`, data: file }], ['-ss', String(s), '-t', String(len), '-i', `in.${ext}`, '-vf', gifFilter(w - (w % 2), Number(options.fps) || 10), '-loop', '0'], 'out.gif', 'image/gif', progress, 'Making the GIF…', len);
    return { headline: 'Your GIF is ready', sub: `${fmtTime(len)} · ${lib.size(blob.size)}`, files: [{ blob, name: `${lib.baseName(file)}.gif` }], preview: lib.url(blob), label: { save: 'Save the GIF' } };
  },
}));

register({
  id: 'media-images-gif', cat: 'media', name: 'Turn photos into a moving picture (GIF)', help: 'A slideshow that plays by itself', glyph: 'GIF', time: '10 sec',
  words: 'images to gif photos to gif animated gif maker slideshow pictures frames',
  input: { type: 'files', kinds: ['image'], multiple: true, noun: 'photos', accept: 'image/*', label: 'Choose the photos' },
  options: [{ id: 'secs', label: 'Each photo shows for', type: 'number', default: 1, unit: 'seconds', min: 0.1, max: 20 }, GIF_SIZE],
  fits: items => items.length > 1 && items.every(i => lib.IMAGE_KINDS.has(i.kind)) ? 35 : 0,
  title: items => `Turn these ${items.length} photos into a GIF`,
  async run({ items, options, progress }) {
    if (items.length < 2) throw new Error('Choose two or more photos.');
    const W = Number(options.size) || 480;
    const bmps = [];
    for (const [i, it] of items.entries()) { bmps.push(await lib.decode(it)); progress(0.2 * (i + 1) / items.length, `Opening photo ${i + 1} of ${items.length}…`); }
    const ratio = bmps[0].height / bmps[0].width, w = W - (W % 2), h = Math.max(2, Math.round(w * ratio / 2) * 2);
    const inputs = [];
    for (const [i, b] of bmps.entries()) {
      const c = lib.canvas(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      const k = Math.min(w / b.width, h / b.height); g.drawImage(b, (w - b.width * k) / 2, (h - b.height * k) / 2, b.width * k, b.height * k);
      inputs.push({ name: `f${String(i).padStart(4, '0')}.png`, data: new Uint8Array(await (await lib.toBlob(c, 'image/png')).arrayBuffer()) });
    }
    const secs = Math.min(20, Math.max(0.05, Number(options.secs) || 1));
    const rate = `${100}/${Math.round(secs * 100)}`;
    const blob = await ffRun(inputs, ['-framerate', rate, '-i', 'f%04d.png', '-vf', 'split[a][b];[a]palettegen=max_colors=255[p];[b][p]paletteuse=dither=sierra2_4a', '-loop', '0'], 'out.gif', 'image/gif', progress, 'Making the GIF…', secs * items.length);
    return { headline: 'Your GIF is ready', sub: `${items.length} photos · ${lib.size(blob.size)}`, files: [{ blob, name: `${lib.baseName(items[0].file)}-slideshow.gif` }], preview: lib.url(blob), label: { save: 'Save the GIF' } };
  },
});

register(videoTool({
  id: 'media-video-trim', name: 'Cut a video shorter', help: 'Keep only the part of the video you want', draw: 't-split', showOptions: true, action: 'Cut it',
  words: 'trim video cut clip shorten crop length start end mp4',
  options: [timeOpt('start', 'Start at', '0:00', 'Minutes and seconds, like 0:05'), timeOpt('end', 'End at', '', 'Leave empty to keep it to the end')],
  fits: items => isVideo(items) ? 50 : 0, title: () => 'Cut it shorter',
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file);
    const s = parseTime(options.start, 0, 'start time'), e = Math.min(info.duration, parseTime(options.end, info.duration, 'end time'));
    if (s >= info.duration) throw new Error(`The video is only ${fmtTime(info.duration)} long. Choose a start time before that.`);
    if (e <= s) throw new Error('The end time needs to be after the start time.');
    const blob = await transcode(file, { mb: { trim: { start: s, end: e }, video: { forceTranscode: true } }, ff: ['-ss', String(s), '-to', String(e), ...H264, '-crf', '20', ...AAC] }, progress, 'Cutting the video…');
    return videoResult({ blob, name: `${lib.baseName(file)}-cut.mp4` }, 'Cut to the part you wanted', `${fmtTime(e - s)} long · ${lib.size(blob.size)}`);
  },
}));

const SHAPES = { '1:1': 1, '9:16': 9 / 16, '16:9': 16 / 9, '4:3': 4 / 3 };
register(videoTool({
  id: 'media-video-crop', name: 'Crop a video', help: 'Keep only the part of the picture you want', glyph: '⌗', showOptions: true, action: 'Crop it',
  words: 'crop video aspect ratio square vertical 9:16 16:9 instagram reels tiktok cut edges',
  options: [{ id: 'shape', label: 'Shape', type: 'choice', default: 'free', choices: [{ value: 'free', label: 'Any shape' }, { value: '1:1', label: 'Square', help: 'For Instagram posts' }, { value: '9:16', label: 'Tall', help: 'For phones, Reels, TikTok, Stories' }, { value: '16:9', label: 'Wide', help: 'For TV and YouTube' }, { value: '4:3', label: 'Classic 4:3' }] },
    { id: 'area', type: 'area', source: 'video', label: 'The part to keep', boxLabel: 'Keep this', default: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, aspect: v => SHAPES[v.shape] || 0 }],
  fits: items => isVideo(items) ? 30 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file), W = info.video.w, H = info.video.h;
    const a = options.area || { x: 0, y: 0, w: 1, h: 1 };
    // fractions → whole pixels; the encoders need even numbers
    const even = n => Math.round(n / 2) * 2;
    let left = even(Math.max(0, a.x) * W), top = even(Math.max(0, a.y) * H);
    const cw = Math.max(16, Math.min(even(a.w * W), even(W - left))), ch = Math.max(16, Math.min(even(a.h * H), even(H - top)));
    left = Math.min(left, even(W - cw)); top = Math.min(top, even(H - ch));
    if (cw >= W && ch >= H) throw new Error('The box covers the whole picture, so there is nothing to cut off. Make the box smaller, then try again.');
    const blob = await transcode(file, { mb: { video: { crop: { left, top, width: cw, height: ch } } }, ff: ['-vf', `crop=${cw}:${ch}:${left}:${top}`, ...H264, '-crf', '21', ...AAC] }, progress, 'Cropping the video…');
    return videoResult({ blob, name: `${lib.baseName(file)}-cropped.mp4` }, 'Cropped', `${cw} × ${ch} · ${lib.size(blob.size)}`);
  },
}));

register(videoTool({
  id: 'media-video-resize', name: 'Change the picture size of a video', help: 'Make it HD, or smaller for the web', glyph: '⤡', showOptions: true, action: 'Resize it',
  words: 'resize video scale resolution 1080p 720p 480p downscale smaller dimensions',
  options: [{ id: 'h', label: 'New size', type: 'choice', default: '720', choices: [{ value: '1080', label: 'Full HD (1080p)' }, { value: '720', label: 'HD (720p)', help: 'Good for most things' }, { value: '480', label: '480p', help: 'Small' }, { value: '360', label: '360p', help: 'Very small' }] }],
  fits: items => isVideo(items) ? 30 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file), W = info.video.w, H = info.video.h;
    const p = Number(options.h) || 720, short = Math.min(W, H), k = p / short;
    const w = Math.round(W * k / 2) * 2, h = Math.round(H * k / 2) * 2;
    if (w === W && h === H) throw new Error('The video is already that size.');
    const blob = await transcode(file, { mb: { video: { width: w, height: h, fit: 'fill' } }, ff: ['-vf', `scale=${w}:${h}`, ...H264, '-crf', '22', '-c:a', 'copy'] }, progress, 'Resizing the video…');
    return videoResult({ blob, name: `${lib.baseName(file)}-${p}p.mp4` }, 'Resized', `${w} × ${h} · ${lib.size(blob.size)}`, { before: file.size, after: blob.size });
  },
}));

const TARGET = { whatsapp: 15, email: 18, small: 8, tiny: 3 };
register(videoTool({
  id: 'media-video-small', name: 'Make a video smaller to send', help: 'So it fits on WhatsApp or in an email', draw: 't-shrink', time: '20 sec', isNew: true,
  words: 'compress video reduce size shrink mp4 smaller file whatsapp email send',
  options: [{ id: 'for', label: 'Make it small enough for', type: 'choice', default: 'whatsapp', choices: [
    { value: 'whatsapp', label: 'WhatsApp', help: 'Under 16 MB' }, { value: 'email', label: 'Email', help: 'Under 20 MB' }, { value: 'small', label: 'Under 8 MB' }, { value: 'tiny', label: 'As small as possible', help: 'Lower quality' }, { value: 'mb', label: 'My own size' }] },
  { id: 'mb', label: 'My own size', type: 'number', default: 25, unit: 'MB', min: 1 }],
  fits: items => isVideo(items) ? 90 : 0, title: () => 'Make it smaller to send', helpFor: items => `It’s ${lib.size(items[0].size)} now. We’ll make it fit on WhatsApp.`,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file), D = Math.max(0.5, info.duration);
    const limit = (options.for === 'mb' ? Math.max(1, Number(options.mb) || 25) : TARGET[options.for] || 15) * 1e6;
    const ab = options.for === 'tiny' || limit / D < 40e3 ? 48_000 : 96_000;
    let vb = Math.floor(limit * 8 * 0.92 / D - (info.audio ? ab : 0));
    if (file.size <= limit) vb = Math.min(vb, Math.max(150_000, Math.round((info.video.bitrate || 1e6) * 0.6))); // already fits: just make it lighter
    else if (vb < 60_000) throw new Error(`This video is ${fmtTime(D)} long, too long to fit in ${lib.size(limit)} and still be watchable. Cut it shorter first with “Cut a video shorter”.`);
    if (options.for === 'tiny') vb = Math.min(vb, 400_000);
    const short = Math.min(info.video.w, info.video.h);
    const p = Math.min(short, vb > 2.5e6 ? 1080 : vb > 1.1e6 ? 720 : vb > 500e3 ? 540 : vb > 250e3 ? 360 : 240);
    const k = p / short, w = Math.round(info.video.w * k / 2) * 2, h = Math.round(info.video.h * k / 2) * 2;
    let blob;
    for (let attempt = 0; attempt < 3; attempt++) {
      blob = await transcode(file, {
        mb: { video: { width: w, height: h, fit: 'fill', codec: 'avc', bitrate: vb, forceTranscode: true }, audio: { codec: 'aac', bitrate: ab, forceTranscode: true } },
        ff: ['-vf', `scale=${w}:${h}`, ...H264, '-b:v', String(vb), '-maxrate', String(Math.round(vb * 1.3)), '-bufsize', String(vb * 2), '-c:a', 'aac', '-b:a', String(ab)],
      }, f => progress(f, attempt ? 'Squeezing it a little more…' : 'Making it smaller…'), attempt ? 'Squeezing it a little more…' : 'Making it smaller…');
      if (blob.size <= limit) break;
      vb = Math.floor(vb * 0.85 * limit / blob.size);
    }
    if (blob.size >= file.size * 0.95) return { headline: 'It’s already small enough to send', sub: `${lib.size(file.size)}. You can send it as it is.`, files: [{ blob: file, name: file.name }], html: player(file, 'video'), label: { save: 'Save the video' } };
    const fits = blob.size <= limit;
    return videoResult({ blob, name: `${lib.baseName(file)}-small.mp4` }, fits ? 'Ready to send' : 'Smaller, but still big', fits ? `It’s ${lib.pct(file.size, blob.size)}% smaller · ${w} × ${h}` : `We couldn’t get it under ${lib.size(limit)}. Try cutting it shorter.`, { before: file.size, after: blob.size });
  },
}));

const flip = (h, v) => { let c; return s => { c ??= new OffscreenCanvas(s.displayWidth, s.displayHeight); const g = c.getContext('2d'); g.setTransform(h ? -1 : 1, 0, 0, v ? -1 : 1, h ? c.width : 0, v ? c.height : 0); s.draw(g, 0, 0); return c; }; };
register(videoTool({
  id: 'media-video-rotate', name: 'Turn a video the right way up', help: 'Rotate or flip a sideways video', draw: 't-rotate', showOptions: true, action: 'Turn it',
  words: 'rotate video flip mirror sideways upside down 90 degrees orientation',
  options: [{ id: 'how', label: 'Turn it', type: 'choice', default: '90', choices: [{ value: '90', label: 'A quarter turn to the right' }, { value: '270', label: 'A quarter turn to the left' }, { value: '180', label: 'Upside down' }, { value: 'h', label: 'Mirror it', help: 'Swap left and right' }, { value: 'v', label: 'Flip it top to bottom' }] }],
  fits: items => isVideo(items) ? 40 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file; await needVideo(file);
    const how = options.how;
    const mbOpts = how === 'h' || how === 'v' ? { video: { forceTranscode: true, process: flip(how === 'h', how === 'v') } } : { video: { rotate: Number(how), forceTranscode: true } };
    const vf = { 90: 'transpose=1', 270: 'transpose=2', 180: 'transpose=1,transpose=1', h: 'hflip', v: 'vflip' }[how];
    const blob = await transcode(file, { mb: mbOpts, ff: ['-vf', vf, ...H264, '-crf', '20', '-c:a', 'copy', '-metadata:s:v', 'rotate=0'] }, progress, 'Turning the video…');
    return { ...videoResult({ blob, name: `${lib.baseName(file)}-turned.mp4` }, 'Turned', lib.size(blob.size)), again: true, label: { save: 'Save the video', again: 'Turn it again' } };
  },
}));

register(videoTool({
  id: 'media-video-speed', name: 'Speed up or slow down a video', help: 'Fast-forward or slow motion', glyph: '×2', showOptions: true, action: 'Change the speed', time: '20 sec',
  words: 'video speed fast forward slow motion timelapse playback rate',
  options: [{ id: 'speed', label: 'New speed', type: 'choice', default: '2', choices: [{ value: '0.5', label: 'Slow motion (half speed)' }, { value: '0.75', label: 'A bit slower' }, { value: '1.5', label: '1.5 times as fast' }, { value: '2', label: 'Twice as fast' }, { value: '4', label: 'Four times as fast' }] },
    { id: 'sound', label: 'Sound', type: 'choice', default: 'keep', choices: [{ value: 'keep', label: 'Keep the sound', help: 'Voices keep their normal pitch' }, { value: 'off', label: 'No sound' }] }],
  fits: items => isVideo(items) ? 25 : 0,
  async run({ items, options, progress }) {
    const file = items[0].file, info = await needVideo(file), s = Number(options.speed) || 2;
    const at = []; let r = s; while (r > 2) { at.push('atempo=2'); r /= 2; } while (r < 0.5) { at.push('atempo=0.5'); r /= 0.5; } at.push(`atempo=${r}`);
    const ext = lib.ext(file) || 'mp4';
    const audio = info.audio && options.sound !== 'off' ? ['-map', '0:a:0', '-filter:a', at.join(','), ...AAC] : ['-an'];
    const blob = await ffRun([{ name: `in.${ext}`, data: file }], ['-i', `in.${ext}`, '-map', '0:v:0', '-filter:v', `setpts=PTS/${s}`, ...H264, '-crf', '22', ...audio], 'out.mp4', 'video/mp4', progress, 'Changing the speed…', info.duration / s);
    return videoResult({ blob, name: `${lib.baseName(file)}-x${s}.mp4` }, s > 1 ? 'Sped up' : 'Slowed down', `${fmtTime(info.duration / s)} long · ${lib.size(blob.size)}`);
  },
}));

register(videoTool({
  id: 'media-video-mute', name: 'Take the sound out of a video', help: 'The same video, silent', glyph: 'MUTE', time: '3 sec',
  words: 'remove audio mute video silent strip sound delete audio track',
  fits: items => isVideo(items) ? 60 : 0, title: () => 'Take the sound out',
  async run({ items, progress }) {
    const file = items[0].file, info = await needVideo(file);
    if (!info.audio) throw new Error('This video has no sound already.');
    const fmt = lib.ext(file) === 'webm' ? 'webm' : 'mp4';
    const blob = await transcode(file, { mb: { audio: { discard: true } }, ff: ['-c:v', 'copy', '-an'], format: fmt, keep: true }, progress, 'Taking the sound out…');
    return videoResult({ blob, name: `${lib.baseName(file)}-silent.${fmt}` }, 'The sound is gone', `Silent video · ${lib.size(blob.size)}`);
  },
}));

register(videoTool({
  id: 'media-video-audio', name: 'Save just the sound from a video', help: 'Keeps the sound as an MP3 or other sound file', glyph: '♪', time: '5 sec',
  words: 'extract audio from video mp4 to mp3 video to mp3 rip sound music convert',
  options: [{ id: 'as', label: 'Save it as', type: 'choice', default: 'mp3', choices: [{ value: 'mp3', label: 'MP3', help: 'Plays on everything' }, { value: 'm4a', label: 'M4A', help: 'Same quality as the video, fastest' }, { value: 'wav', label: 'WAV', help: 'For editing programs' }] }],
  showOptions: true, action: 'Save the sound',
  fits: items => isVideo(items) ? 55 : 0, title: () => 'Save just the sound',
  async run({ items, options, progress }) {
    const file = items[0].file, info = await probe(file);
    if (info && !info.audio) throw new Error('This video has no sound in it.');
    if (options.as === 'm4a') { // AAC is copied as it is; other sound is turned into AAC
      const blob = await transcode(file, { mb: { video: { discard: true } }, ff: ['-vn', ...(info?.audio?.codec === 'aac' ? ['-c:a', 'copy'] : AAC)], format: 'm4a' }, progress, 'Taking the sound out…');
      return audioResult({ blob, name: `${lib.baseName(file)}.m4a` }, 'Here is the sound', `${fmtTime(info.duration)} · ${lib.size(blob.size)}`);
    }
    const a = await decodeAudio(file, progress);
    const f = await saveAudio({ pcm: toPcm(a.chans), rate: a.rate, channels: a.channels, src: '' }, options.as === 'wav' ? 'wav' : 'mp3', lib.baseName(file), progress);
    return audioResult(f, 'Here is the sound', `${fmtTime(a.duration)} · ${lib.size(f.blob.size)}`);
  },
}));

register(videoTool({
  id: 'media-video-convert', name: 'Change a video to MP4 or WebM', help: 'MP4 plays on nearly everything', glyph: 'MP4', showOptions: true, action: 'Change it',
  words: 'convert video format mp4 webm mov mkv to mp4 h264 vp9 converter',
  options: [{ id: 'to', label: 'Change it to', type: 'choice', default: 'mp4', choices: [{ value: 'mp4', label: 'MP4', help: 'Plays on phones, computers and TVs' }, { value: 'webm', label: 'WebM', help: 'For websites' }] }],
  fits: items => isVideo(items) && !['mp4', 'm4v'].includes(lib.ext(items[0].file)) ? 60 : isVideo(items) ? 15 : 0,
  title: () => 'Change it to MP4',
  async run({ items, options, progress }) {
    const file = items[0].file; await needVideo(file);
    const webm = options.to === 'webm';
    const blob = await transcode(file, {
      mb: webm ? { video: { codec: 'vp9' }, audio: { codec: 'opus' } } : { video: { codec: 'avc' }, audio: { codec: 'aac' } },
      ff: webm ? ['-c:v', 'libvpx', '-b:v', '1.5M', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libvorbis'] : [...H264, '-crf', '21', ...AAC],
      format: webm ? 'webm' : 'mp4',
    }, progress, `Changing it to ${webm ? 'WebM' : 'MP4'}…`);
    return videoResult({ blob, name: `${lib.baseName(file)}.${webm ? 'webm' : 'mp4'}` }, `Your ${webm ? 'WebM' : 'MP4'} is ready`, lib.size(blob.size), { before: file.size, after: blob.size });
  },
}));

register({
  id: 'media-gif-frames', cat: 'media', name: 'Take the pictures out of a GIF', help: 'Every frame of a moving picture, as PNG files', glyph: 'GIF', time: '3 sec',
  words: 'gif frame extractor split gif frames to png extract frames animated',
  input: { type: 'files', kinds: ['gif'], noun: 'GIF', accept: '.gif,image/gif', label: 'Choose a GIF' },
  fits: items => items.length === 1 && items[0].kind === 'gif' ? 45 : 0,
  async run({ items, progress }) {
    const file = items[0].file, files = [];
    if (typeof ImageDecoder === 'function') {
      const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: 'image/gif' });
      await dec.tracks.ready; await dec.completed;
      const n = dec.tracks.selectedTrack.frameCount;
      if (n > 1000) throw new Error(`This GIF has ${n.toLocaleString()} pictures, too many to save one by one.`);
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        const c = lib.canvas(image.displayWidth, image.displayHeight); c.getContext('2d').drawImage(image, 0, 0); image.close();
        files.push({ blob: await lib.toBlob(c, 'image/png'), name: `${lib.baseName(file)}-${String(i + 1).padStart(3, '0')}.png` });
        progress((i + 1) / n, `Saving picture ${i + 1} of ${n}…`);
      }
    } else {
      const ff = await ffmpeg(progress);
      await ff.writeFile('in.gif', new Uint8Array(await file.arrayBuffer()));
      await ff.exec(['-i', 'in.gif', '-vsync', '0', 'f%04d.png']);
      for (const e of (await ff.listDir('/')).filter(e => /^f\d+\.png$/.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
        files.push({ blob: new Blob([await ff.readFile(e.name)], { type: 'image/png' }), name: `${lib.baseName(file)}-${e.name.slice(1)}` }); await ff.deleteFile(e.name);
      }
    }
    if (!files.length) throw new Error('We couldn’t find any pictures in this GIF.');
    if (files.length === 1) return { headline: 'This GIF has just one picture', files, preview: lib.url(files[0].blob) };
    const z = await lib.zip(files, `${lib.baseName(file)}-frames.zip`);
    return { headline: `${files.length} pictures`, sub: `In one ZIP folder · ${lib.size(z.blob.size)}`, files: [z], preview: lib.url(files[0].blob), label: { save: 'Save the pictures (ZIP)' } };
  },
});

// ── Recorders and the camera ──
register({
  id: 'media-screen-rec', cat: 'media', name: 'Record your screen', help: 'Make a video of what’s on your screen, to show someone how', glyph: 'REC', time: 'Instant',
  words: 'screen recorder capture screencast record screen video tutorial',
  input: { type: 'none' }, action: 'Choose what to record',
  options: [{ id: 'sound', label: 'Record the computer’s sound too (if your browser allows it)', type: 'check', default: true },
    { id: 'mic', label: 'Record my voice from the microphone', type: 'check', default: false }],
  async run({ options, progress }) {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('This browser can’t record the screen. Try Chrome, Edge or Firefox on a computer.');
    const panel = livePanel(progress);
    progress(null, 'Choose the screen, window or tab to record…');
    let screen, mic;
    try { screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: !!options.sound }); }
    catch (e) { if (e?.name === 'NotAllowedError') throw new Error('Nothing was chosen, so nothing was recorded. Press the button again and choose a screen, window or tab.'); throw mediaError(e, 'screen'); }
    let stream = screen;
    if (options.mic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        const ctx = new AudioContext(), dest = ctx.createMediaStreamDestination();
        ctx.createMediaStreamSource(mic).connect(dest);
        if (screen.getAudioTracks().length) ctx.createMediaStreamSource(new MediaStream(screen.getAudioTracks())).connect(dest);
        stream = new MediaStream([...screen.getVideoTracks(), ...dest.stream.getAudioTracks()]);
        screen.getVideoTracks()[0].addEventListener('ended', () => { stopAll(mic); ctx.close(); stopAll(stream); });
      } catch (e) { stopAll(screen); throw mediaError(e, 'microphone'); }
    }
    let rec;
    try { rec = await record(stream, { kind: 'video', progress, panel, label: 'Recording the screen' }); }
    finally { stopAll(screen); stopAll(mic); }
    const ext = rec.blob.type.includes('mp4') ? 'mp4' : 'webm';
    return videoResult({ blob: rec.blob, name: `Screen recording ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.${ext}` }, 'Your recording is ready', `${fmtTime(rec.seconds)} · ${lib.size(rec.blob.size)}`);
  },
});

async function camera(withAudio) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use a camera.');
  try { return await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: withAudio }); }
  catch (e) { throw mediaError(e, withAudio ? 'camera and microphone' : 'camera'); }
}
function preview(panel, stream) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.autoplay = true; v.srcObject = stream;
  v.className = 'ui-media'; v.style.transform = 'scaleX(-1)'; // a mirror, like a selfie camera
  panel.append(v); v.play().catch(() => {});
  return v;
}

register({
  id: 'media-webcam-rec', cat: 'media', name: 'Record a video of yourself', help: 'Uses the camera on your computer', glyph: 'CAM', time: 'Instant',
  words: 'webcam recorder camera video record selfie video message',
  input: { type: 'none' }, action: 'Turn on the camera',
  options: [{ id: 'sound', label: 'Record sound too', type: 'check', default: true }],
  async run({ options, progress }) {
    const panel = livePanel(progress);
    progress(null, 'Asking to use the camera…');
    const stream = await camera(!!options.sound);
    const v = preview(panel, stream);
    progress(null, 'When you’re ready, press Start.');
    const go = button('Start recording'); panel.append(go); go.focus();
    const why = await Promise.race([clicked(go), leaving()]);
    go.remove();
    if (why === 'left') { stopAll(stream); throw new Error('Camera turned off.'); }
    let rec;
    try { rec = await record(stream, { kind: 'video', progress, panel, label: 'Recording' }); }
    finally { stopAll(stream); v.remove(); }
    const ext = rec.blob.type.includes('mp4') ? 'mp4' : 'webm';
    return videoResult({ blob: rec.blob, name: `Video ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.${ext}` }, 'Your video is ready', `${fmtTime(rec.seconds)} · ${lib.size(rec.blob.size)}`);
  },
});

register({
  id: 'media-webcam-photo', cat: 'media', name: 'Take a photo with your camera', help: 'Uses the camera on your computer', glyph: 'CAM', time: 'Instant',
  words: 'webcam photo camera picture selfie snapshot capture',
  input: { type: 'none' }, action: 'Turn on the camera',
  options: [{ id: 'wait', label: 'Before the photo', type: 'choice', default: '3', choices: [{ value: '0', label: 'Take it straight away' }, { value: '3', label: 'Count down from 3' }, { value: '10', label: 'Count down from 10' }] }],
  async run({ options, progress }) {
    const panel = livePanel(progress);
    progress(null, 'Asking to use the camera…');
    const stream = await camera(false);
    const v = preview(panel, stream);
    progress(null, 'When you’re ready, press the button.');
    const go = button('Take the photo'); panel.append(go); go.focus();
    const why = await Promise.race([clicked(go), leaving()]);
    if (why === 'left') { stopAll(stream); throw new Error('Camera turned off.'); }
    go.disabled = true;
    for (let n = Number(options.wait) || 0; n > 0; n--) { progress(null, `${n}…`); go.textContent = `${n}…`; await new Promise(r => setTimeout(r, 1000)); }
    const c = lib.canvas(v.videoWidth || 1280, v.videoHeight || 720); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    stopAll(stream); v.remove(); go.remove();
    const blob = await lib.toBlob(c, 'image/jpeg', 0.92);
    return { headline: 'Your photo is ready', sub: `${c.width} × ${c.height} · ${lib.size(blob.size)}`, files: [{ blob, name: `Photo ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.jpg` }], preview: lib.url(blob), label: { save: 'Save the photo' } };
  },
});

// For tests: the engines, used by the browser test hook only.
export const _test = { parseTime, probe, decodeAudio, toPcm, wsola, resample, ffmpeg, mbConvert, record };
