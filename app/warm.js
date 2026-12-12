// Get things ready before they are needed, so pressing a tool doesn't start with a download or a compile.
//   idle():      when the page has nothing to do, compile the file-sniffing cores (WebAssembly)
//   forItems():  the moment files are dropped, start loading what those kinds of file will need
//   forJob():    when someone points at, focuses or is shown a tool as the best match, load that tool's parts
// Only loading here: nothing is run on the person's files, and every loader is the same one-at-a-time
// lazy() the tools use, so warming twice (or warming then running) never loads anything twice.
import * as lib from './lib.js';
import { isImage } from './analyze.js';

const MEDIABUNNY = 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm'; // keep in step with jobs/media.js
const CORES = new Set(['calc', 'data', 'design', 'dev', 'files', 'media', 'money', 'pdf', 'photo', 'safety', 'social', 'text']);
const quiet = p => { Promise.resolve(p).catch(() => {}); };
const later = fn => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200));

export function idle() {
  later(() => { quiet(lib.core('filekit')); quiet(lib.core('peek')); });
}

export function forItems(items) {
  const kinds = new Set(items.map(i => i.kind));
  if (kinds.has('pdf')) { quiet(lib.pdfjs()); quiet(lib.pdfLib()); }
  if ([...kinds].some(isImage)) { quiet(lib.core('photo')); if (items.length > 1) quiet(lib.pdfLib()); } // several photos: "put them in one PDF" is the best match
  if (kinds.has('zip') || kinds.has('gz')) { quiet(lib.core('files')); quiet(lib.zipkit().then(z => z.warm('zip'))); }
  if (kinds.has('video') || kinds.has('audio')) { quiet(lib.core('media')); quiet(lib.esm(MEDIABUNNY)); }
}

const warmed = new Set();
export function forJob(job) {
  if (!job || warmed.has(job.id)) return;
  warmed.add(job.id);
  if (CORES.has(job.cat)) quiet(lib.core(job.cat));
  const kinds = job.input?.kinds || [];
  if (job.cat === 'pdf' || kinds.includes('pdf')) { quiet(lib.pdfLib()); quiet(lib.pdfjs()); }
  if (job.cat === 'files') quiet(lib.zipkit().then(z => z.warm('zip')));
  if (job.cat === 'media') quiet(lib.esm(MEDIABUNNY));
  if (job.id === 'photo-pdf') { quiet(lib.pdfLib()); quiet(lib.pdfjs()); } // pdfjs draws the result's first page
  if (job.id.startsWith('photo-small')) { quiet(import('./photosmall.js')); quiet(import('./quality.js')); quiet(lib.core('quality')); }
  if (job.id === 'pdf-small') quiet(import('./pdfsmall.js'));
  // images lane: clever-jpeg / clever-png (app/clever/), compiled ahead for the tools that make smaller pictures
  if (job.id.startsWith('photo-small') || job.id === 'photo-target' || job.id === 'pdf-small') quiet(import('./clever/codecs.js').then(C => Promise.all([C.warm('jpeg'), C.warm('png')])));
}
