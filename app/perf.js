// Timing of the file pipeline, only when the page is opened with ?perf (http://localhost:4791/app/?perf).
// Each stage is a performance.measure named "ch:<stage>"; window.CH_PERF holds { stage, start, end, ms } rows
// (times from page load, in ms) and console.table(CH_PERF) prints them. Costs nothing without ?perf.
export const ON = typeof location !== 'undefined' && /[?&]perf\b/.test(location.search);
const rows = ON ? (globalThis.CH_PERF = []) : null;
let seq = 0;
// const end = perf.begin('analyze'); …; end();   (end() is safe to call more than once)
export function begin(stage) {
  if (!ON) return () => {};
  const id = `ch:${stage}#${++seq}`, start = performance.now();
  performance.mark(id);
  let done = false;
  return (extra) => {
    if (done) return; done = true;
    const end = performance.now();
    try { performance.measure(`ch:${stage}`, { start, end, detail: extra }); } catch {}
    rows.push({ stage, start: +start.toFixed(1), end: +end.toFixed(1), ms: +(end - start).toFixed(1), ...(extra || {}) });
  };
}
// Time a promise: await perf.time('decode', decode(x))
export const time = (stage, p) => { const end = begin(stage); return Promise.resolve(p).finally(() => end()); };
export const mark = name => { if (ON) { performance.mark(`ch:${name}`); rows.push({ stage: name, start: +performance.now().toFixed(1), end: +performance.now().toFixed(1), ms: 0 }); } };
export const reset = () => { if (ON) { rows.length = 0; performance.clearMarks(); performance.clearMeasures(); } };
