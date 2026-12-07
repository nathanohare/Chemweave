// The hostile-input harness: runs a text reader on damaged, lying, huge and deeply nested versions
// of a good sample, in a worker with a time limit, and says how each one ended. A reader may give
// a result or refuse with its own Error (Error or a subclass, with a message people can read); it
// may not hang, take longer than its budget, run out of stack, or crash with a TypeError or
// RangeError from inside its code.
// Tests made from small, well-formed, hand-built inputs never met these (the Lessons log's "Test
// too weak" and "No test or check" rows: #595, #615, #617, #970, #979, #1000, #1010, #1023).
// Register a reader in tests/hostile-input.test.ts.
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// readers of XML use the browser's DOMParser: the worker gets jsdom's, as the jsdom test environment does
const JSDOM_PATH = createRequire(import.meta.url).resolve('jsdom');

export interface Variant { name: string; text: string }

/** How one variant ended: 'ok' (returned something), 'ok: nothing read' (null or an empty list), 'refused: <message>' (the reader's own Error), or a problem. */
export interface Outcome { name: string; ms: number; result: string }

/** The most cut points tried, spread evenly over the sample's lines. */
const MAX_CUTS = 40;

/** Damaged, lying, huge and nested versions of a good sample. */
export function hostileVariants(sample: string, o: { nest?: (depth: number) => string; depth?: number; bigBytes?: number } = {}): Variant[] {
  const out: Variant[] = [
    { name: 'the sample', text: sample },
    { name: 'empty', text: '' },
    { name: 'blank lines', text: ' \n\n\t\r\n' },
  ];
  const lines = sample.split('\n');
  const step = Math.max(1, Math.ceil(lines.length / MAX_CUTS));
  for (let i = 1; i < lines.length; i += step) out.push({ name: `cut after line ${i}`, text: lines.slice(0, i).join('\n') });
  out.push({ name: 'cut mid-line', text: sample.slice(0, Math.floor(sample.length / 2)) });
  // counts and ids that lie: far too big, negative, and gaps in numbering
  out.push({ name: 'huge numbers', text: sample.replace(/\b\d+\b/g, '999999999') });
  out.push({ name: 'negative numbers', text: sample.replace(/\b\d+\b/g, '-1') });
  out.push({ name: 'numbers with gaps', text: sample.replace(/\b\d+\b/g, (d) => String(Number(d) * 1000 + 7)) });
  out.push({ name: 'not numbers', text: sample.replace(/\b\d+(\.\d+)?\b/g, 'NaN') });
  out.push({ name: 'NUL and stray bytes', text: sample.replace(/\n/g, '\0\n').replace(/ /g, '� ') });
  out.push({ name: 'Windows line ends', text: sample.replace(/\n/g, '\r\n') });
  // huge: the sample many times over (about 2 MB), one very long line, a long run of digits
  const big = o.bigBytes ?? 2_000_000;
  out.push({ name: 'repeated many times', text: Array(Math.max(2, Math.ceil(big / Math.max(1, sample.length)))).fill(sample).join('\n') });
  out.push({ name: 'one very long line', text: 'A'.repeat(big / 2) });
  out.push({ name: 'long run of digits', text: '1'.repeat(400_000) });
  const depth = o.depth ?? 10_000;
  if (o.nest) out.push({ name: `nested ${depth.toLocaleString('en-US')} deep`, text: o.nest(depth) });
  return out;
}

/**
 * Runs `fn` exported by `entry` (a path in the repository) on each variant, with `args` after the
 * text, in a worker. A variant over `budgetMs` stops the run: it and every later one are reported
 * 'still running' / 'not run'.
 */
export async function runHostile(entry: string, fn: string, variants: Variant[], budgetMs = 4000, args: unknown[] = []): Promise<Outcome[]> {
  const out = await build({ entryPoints: [`${ROOT}/${entry}`], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const lib = out.outputFiles[0].text;
  const code = `const { parentPort, workerData } = require('node:worker_threads');
const module = { exports: {} }; const exports = module.exports;
{ const { JSDOM } = require(${JSON.stringify(JSDOM_PATH)}); const win = new JSDOM('').window;
  for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'document']) globalThis[k] = win[k]; }
(function (module, exports) { ${lib} })(module, exports);
const f = module.exports[${JSON.stringify(fn)}];
if (typeof f !== 'function') { parentPort.postMessage({ i: -1, ms: 0, result: 'no export named ${fn}' }); }
else workerData.texts.forEach((t, i) => {
  parentPort.postMessage({ i, start: true });
  const t0 = performance.now();
  let result = 'ok';
  try {
    const r = f(t, ...workerData.args);
    if (r && typeof r.then === 'function') result = 'returned a promise (not checked)';
    else if (r == null || (Array.isArray(r) && !r.length)) result = 'ok: nothing read';
  }
  catch (e) {
    const kind = e && e.constructor && e.constructor.name;
    const msg = String(e && e.message || e).split('\\n')[0].slice(0, 160);
    // a reader's own error (Error or a subclass of it) is a refusal; the language's own errors are crashes
    const own = e instanceof Error && !['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'InternalError', 'AggregateError'].includes(kind);
    result = own ? 'refused: ' + msg : 'crashed (' + (kind || typeof e) + '): ' + msg;
  }
  parentPort.postMessage({ i, ms: Math.round(performance.now() - t0), result });
});
parentPort.postMessage({ i: -2 });`;
  const w = new Worker(code, { eval: true, workerData: { texts: variants.map((v) => v.text), args }, resourceLimits: { maxOldGenerationSizeMb: 1024, stackSizeMb: 4 } });
  const results: Outcome[] = variants.map((v) => ({ name: v.name, ms: 0, result: 'not run' }));
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = -1;
    const finish = () => { if (timer) clearTimeout(timer); void w.terminate(); resolve(results); };
    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (current >= 0) results[current] = { name: variants[current].name, ms: budgetMs, result: 'still running' }; finish(); }, budgetMs + 1000);
    };
    arm();
    w.on('message', (m: { i: number; ms?: number; result?: string; start?: boolean }) => {
      if (m.i === -2) return finish();
      if (m.i === -1) { results.forEach((r) => { r.result = m.result!; }); return finish(); }
      if (m.start) { current = m.i; arm(); return; }
      results[m.i] = { name: variants[m.i].name, ms: m.ms ?? 0, result: m.ms! > budgetMs ? `too slow (${m.ms} ms)` : m.result! };
    });
    w.on('error', (e) => { if (current >= 0) results[current] = { name: variants[current].name, ms: 0, result: 'crashed the worker: ' + e.message.slice(0, 160) }; finish(); });
  });
}

/** The outcomes that break the rule: anything but a result, a refusal, or a promise. */
export function hostileProblems(outcomes: Outcome[]): string[] {
  return outcomes.filter((o) => !(o.result.startsWith('ok') || o.result.startsWith('refused: ') || o.result.startsWith('returned a promise'))).map((o) => `${o.name}: ${o.result}`);
}
