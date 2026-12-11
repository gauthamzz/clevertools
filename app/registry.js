// CleverTools tool registry. Every tool registers itself here with one shape (see TOOL CONTRACT below).
// Category files in app/jobs/*.js each call register(...). The page renders any tool from its definition.

/*
TOOL CONTRACT
─────────────
register({
  id:    'pdf-small',             // unique, kebab-case, starts with the category id
  cat:   'pdf',                   // one of CATS below
  name:  'Make a PDF smaller',    // plain words, verb first, no jargon. Shown on cards and as the page title.
  help:  'So it fits in an email',// one short line under the name
  words: 'compress reduce shrink',// search words: technical names, synonyms, JellyKit-style names
  glyph: 'PDF' | draw: 't-shrink', // thumbnail: up to ~4 characters of text, or an SVG symbol id from design/shell.js
  time:  '5 sec' | 'Instant',     // badge on the thumbnail
  isNew: false,

  input: { type: 'files', kinds: ['pdf'], multiple: false, accept: '.pdf,application/pdf', label: 'Choose a PDF' }
       | { type: 'text', label: 'Paste your text', placeholder: '…' }
       | { type: 'none' },        // generators and calculators
  options: [                       // optional; rendered as a form
    { id, label, type: 'choice'|'number'|'text'|'textarea'|'check'|'color'|'date'|'time'|'range'|'select'|'area'|'place'|'password',
      default, help, choices: [{ value, label, help }], min, max, step, unit, placeholder, required: true }
  ],
  // WHERE ON THE PAGE/PHOTO matters? Never use a corner dropdown: use 'area' (choose a part: crop, blur, black out, trim)
  // or 'place' (put something somewhere: signature, text, stamp, watermark). The person drags a box on the real photo / PDF page
  // (with page buttons) / video frame. Spec:
  //   { id, type: 'area'|'place', label, boxLabel, source: 'pdf'|'image'|'video', default: { x, y, w, h, page: 1|'last' },
  //     aspect: number | (values) => number   (lock the box to width÷height in real units, e.g. 1 for a square crop),
  //     ghost: (values, items) => string     (text shown in the box, e.g. the typed name) }
  //   run() gets options[id] = { x, y, w, h, page }: fractions of the shown page/photo/frame, TOP-LEFT origin (PDF y is bottom-up: convert).
  //   Tools with these options always show their settings first.
  showOptions: false,             // true: options are shown open (needed before running). false: behind "Change settings".
  live: false,                    // true: re-run on every change (calculators, converters, generators). No button.
  action: 'Do it',                // button label when not live and not auto (verb + thing: "Make the password")
  auto: true,                     // files tools: start as soon as files are chosen (default true unless showOptions)
  fits(items) { return 0..100 },  // optional: score for "Bring any file" suggestions. items = analyzed files (see analyze.js)
  title(items), helpFor(items),   // optional: wording for the suggestion button for these files

  async run({ items, files, text, options, progress, lib }) {
    // items: analyzed files [{ file, kind, size, pages?, preview? }] ; files: File[] ; text: string ; options: { id: value }
    // progress(fraction 0..1, 'What we are doing…') ; lib: helpers from lib.js
    return Result
  },
})

Result (all optional):
  headline: 'Done' | '4,213 words'   big line in the stage
  value:    'k9#Lm2...'              one big copyable value (password, hash, number). Monospace.
  sub:      'It’s 74% smaller.'      line under the headline
  compare:  { before: bytes, after: bytes }   shown as "4.2 MB → 1.1 MB"
  files:    [{ blob, name }]         → "Save" (and "Send it" when the device can share)
  text:     'long output'            → shown in a box with "Copy"
  rows:     [[label, value], …]      → a two-column list (metadata, stats, results). Plain text only.
  table:    { head: [..], rows: [[..]] }  → a table. Plain text only.
  preview:  'blob: or data: url'     → a picture of the result
  again:    true                     → "Do it again" re-runs on the result (e.g. rotate)
  label:    { save: 'Save the smaller PDF' }  button wording
  checks:   [{ doing: 'Checking every file…', run: async () => ({ ok, text }) }]  run AFTER the result is shown;
            for cross-checks that don't change the result (a second way of working it out, a read-back). Shown as
            “Checking…”, then a ✓ or warning notice in place. Keep anything the result depends on in run().
Throw new Error('Plain words about what went wrong and what to do') for problems; the message is shown to the person.
*/

export const CATS = {
  pdf:    { short: 'PDFs', name: 'PDFs',                 icon: 'i-file',  color: '#B3432B' },
  photo:  { short: 'Photos', name: 'Photos & pictures',    icon: 'i-image', color: '#9C2F63' },
  text:   { short: 'Writing', name: 'Writing',              icon: 'i-pen',   color: '#2F56A6' },
  data:   { short: 'Tables', name: 'Tables & data',        icon: 'i-grid',  color: '#1F5F8B' },
  dev:    { short: 'Code', name: 'For programmers',      icon: 'i-text',  color: '#3D3D3D' },
  design: { short: 'Colour', name: 'Design & colour',      icon: 'i-sun',   color: '#8A4B12' },
  social: { short: 'Social', name: 'Social media',         icon: 'i-send',  color: '#7A3E8E' },
  calc:   { short: 'Numbers', name: 'Numbers, dates & money', icon: 'i-clock', color: '#4F7A28' },
  files:  { short: 'Files', name: 'Files & folders',      icon: 'i-file',  color: '#6B5B2E' },
  safety: { short: 'Privacy', name: 'Passwords & privacy',  icon: 'i-lock',  color: '#5A4636' },
  media:  { short: 'Sound & video', name: 'Sound & video',        icon: 'i-again', color: '#A1462E' },
  check:  { short: 'Test', name: 'Test & measure',       icon: 'i-check', color: '#1E6B73' },
  print:  { short: 'Print', name: 'Things to print',      icon: 'i-print', color: '#5B4FA0' },
};

export const JOBS = new Map();

export function register(...defs) {
  for (const d of defs) {
    if (!d.id || !d.cat || !d.name || typeof d.run !== 'function') throw new Error(`Bad tool definition: ${d.id || d.name}`);
    if (!CATS[d.cat]) throw new Error(`Unknown category "${d.cat}" for ${d.id}`);
    if (JOBS.has(d.id) && !JOBS.get(d.id).$stub) console.warn(`Tool ${d.id} registered twice; keeping the last one`); // a $stub is its list entry (jobs/manifest.js)
    JOBS.set(d.id, {
      input: { type: 'none' }, options: [], time: 'Instant', help: '', words: '',
      auto: !d.showOptions, ...d,
    });
  }
}

// One fixed order for every list, however the job files happened to arrive: kinds in CATS order, then as each file registered them.
// (app/jobs/index.js calls it after loading; seo/build.mjs too, so built pages list tools in the same order the app does.)
export function sortJobs() {
  const ks = Object.keys(CATS), all = [...JOBS.values()].sort((a, b) => ks.indexOf(a.cat) - ks.indexOf(b.cat));
  JOBS.clear(); for (const j of all) JOBS.set(j.id, j);
}

export const optionDefaults = job => Object.fromEntries((job.options || []).map(o => [o.id, o.default ?? (o.type === 'check' ? false : o.type === 'choice' || o.type === 'select' ? o.choices?.[0]?.value : '')]));
