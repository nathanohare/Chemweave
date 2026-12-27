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
export interface Outcome {
  name: string; ms: number; result: string;
  /** For the good sample only: a digest of what the reader returned (scripts/apply-outside-patch.mjs compares it before and after a patch). */
  out?: string;
}

/**
 * A number given to an angle, sweep, rotation, step or length, in XML attributes (AngularSize="90"),
 * key = value and "key": value forms; group 1 is everything up to the number, group 2 any quote.
 */
const ANGLE_ATTR = /\b((?:[\w:]*?(?:[Aa]ng(?:le|ular\w*)?|[Ss]weep|[Rr]ot(?:ation)?|[Ss]tep|[Ll]ength|swAng|stAng|adj\d*)\w*["']?)\s*[=:]\s*)(["']?)-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g;

/** The most cut points tried, spread evenly over the sample's lines (every line of a sample up to 40 lines). */
const MAX_CUTS = 40;

/**
 * Damaged, lying, huge and nested versions of a good sample. `grow(n)` gives a well-formed file with
 * n items (atoms, records, spectra): repeats of the sample are no well-formed XML or JSON, so for
 * those formats only a grown file reaches the reader's own work on a big input.
 */
export function hostileVariants(sample: string, o: { nest?: (depth: number) => string; depth?: number; bigBytes?: number; grow?: (n: number) => string; growTo?: number } = {}): Variant[] {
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
  // numbers no drawing holds: an arc or angle past many turns, Infinity, and lengths next to nothing.
  // Huge, NaN or Infinity angles hung the app three times (#1163, #1165, #1166) and a tiny bond length
  // made a loop step 1e13 times; "huge numbers" above only replaces whole numbers.
  out.push({ name: 'huge decimals', text: sample.replace(/(?<![\w.])-?\d+\.\d+(?![\w.])/g, '1e300') });
  out.push({ name: 'Infinity for decimals', text: sample.replace(/(?<![\w.])-?\d+\.\d+(?![\w.])/g, 'Infinity') });
  out.push({ name: 'tiny decimals', text: sample.replace(/(?<![\w.])(-?)\d+\.\d+(?![\w.])/g, '$11e-300') });
  out.push({ name: 'angles and steps past many turns', text: sample.replace(ANGLE_ATTR, (_m, name: string, q: string) => `${name}${q}1e15`) });
  out.push({ name: 'NUL and stray bytes', text: sample.replace(/\n/g, '\0\n').replace(/ /g, '� ') });
  out.push({ name: 'Windows line ends', text: sample.replace(/\n/g, '\r\n') });
  // huge: the sample many times over (about 2 MB), one very long line, a long run of digits
  const big = o.bigBytes ?? 2_000_000;
  out.push({ name: 'repeated many times', text: Array(Math.max(2, Math.ceil(big / Math.max(1, sample.length)))).fill(sample).join('\n') });
  out.push({ name: 'one very long line', text: 'A'.repeat(big / 2) });
  out.push({ name: 'long run of digits', text: '1'.repeat(400_000) });
  if (o.grow) { const n = o.growTo ?? 20_000; out.push({ name: `well-formed with ${n.toLocaleString('en-US')} items`, text: o.grow(n) }); }
  const depth = o.depth ?? 10_000;
  if (o.nest) out.push({ name: `nested ${depth.toLocaleString('en-US')} deep`, text: o.nest(depth) });
  return out;
}

const bundles = new Map<string, Promise<string>>();
/** The entry bundled once per run of the tests (several readers share a file). */
function bundle(entry: string): Promise<string> {
  let b = bundles.get(entry);
  if (!b) {
    b = build({ entryPoints: [`${ROOT}/${entry}`], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' }).then((r) => r.outputFiles[0].text);
    bundles.set(entry, b);
  }
  return b;
}

/** What `reference` takes on an idle machine of the kind the budgets were set on, ms. */
export const REFERENCE_MS = 40;
/** The most a budget grows on a slow or busy machine: a reader that hangs is stopped all the same. */
export const MOST_SLOWER = 4;
/** A fixed piece of the work readers do (patterns over a long text, short strings and objects made), and how long it takes now, ms: the best of three, so that one short pause doesn't count. */
function reference(): number {
  const line = '1.22 (t, J = 7.0 Hz, 3H), 58.3, 18.4. ', text = line.repeat(60_000);
  let best = Infinity;
  for (let round = 0; round < 3; round++) {
    const start = performance.now(), kept: { at: number; text: string }[] = [];
    for (const m of text.matchAll(/(-?\d{1,6}(?:\.\d{1,8})?)(?:\s*(\([^()]{0,300}\)))?/g)) kept.push({ at: m.index, text: m[0].replace(/\s+/g, ' ').trim() });
    if (kept.length !== 180_000) throw new Error(`the reference work found ${kept.length} numbers`);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}
/**
 * How many times slower than that machine this one is now, 1 to MOST_SLOWER. Asked only once a
 * reader is over its budget: on a test machine three times slower, or busy with other work, a
 * reader well within its budget would go over it. It never makes a budget smaller, and less than half
 * slower counts as no slower, so an ordinary machine keeps the budget as it is.
 */
export const machineSlowness = (took = reference()): number => (took < 1.5 * REFERENCE_MS ? 1 : Math.min(MOST_SLOWER, took / REFERENCE_MS));

/**
 * Runs `fn` exported by `entry` (a path in the repository) on each variant, with `args` after the
 * text, in a worker; a reader that returns a promise is awaited. A variant over `budgetMs` (times how
 * much slower the machine is just then, `slowness`) stops the run: it and every later one are
 * reported 'still running' / 'not run'. The worker's stack is 1 MB,
 * Node's own default, so recursion that only just fits here has little room in a browser either.
 */
export async function runHostile(entry: string, fn: string, variants: Variant[], budgetMs = 4000, args: unknown[] = [], slowness: () => number = machineSlowness): Promise<Outcome[]> {
  const lib = await bundle(entry);
  const code = `const { parentPort, workerData } = require('node:worker_threads');
const module = { exports: {} }; const exports = module.exports;
{ const { JSDOM } = require(${JSON.stringify(JSDOM_PATH)}); const win = new JSDOM('').window;
  for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'document']) globalThis[k] = win[k]; }
(function (module, exports) { ${lib} })(module, exports);
const f = module.exports[${JSON.stringify(fn)}];
if (typeof f !== 'function') { parentPort.postMessage({ i: -1, ms: 0, result: ${JSON.stringify(`no export named ${fn}`)} }); }
else (async () => { for (const [i, t] of workerData.texts.entries()) {
  parentPort.postMessage({ i, start: true });
  const t0 = performance.now();
  let result = 'ok', out;
  try {
    let r = f(t, ...workerData.args);
    if (r && typeof r.then === 'function') r = await r;
    if (r == null || (Array.isArray(r) && !r.length)) result = 'ok: nothing read';
    // what the good sample gave, as a digest (Maps and Sets as lists; a cycle or a function as its kind)
    if (i === 0 && r != null) {
      const seen = new WeakSet();
      let json;
      try { json = JSON.stringify(r, (k, v) => { if (v instanceof Map) return [...v]; if (v instanceof Set) return [...v]; if (typeof v === 'function') return 'function'; if (v && typeof v === 'object') { if (seen.has(v)) return 'cycle'; seen.add(v); } return v; }); }
      catch (e) { json = 'unserializable'; }
      out = require('node:crypto').createHash('sha1').update(String(json)).digest('hex').slice(0, 12);
    }
  }
  catch (e) {
    const kind = e && e.constructor && e.constructor.name;
    const msg = String(e && e.message || e).split('\\n')[0].slice(0, 160);
    // a reader's own error (Error or a subclass of it) is a refusal; the language's own errors are crashes
    const own = e instanceof Error && !['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'InternalError', 'AggregateError'].includes(kind);
    result = own ? 'refused: ' + msg : 'crashed (' + (kind || typeof e) + '): ' + msg;
  }
  parentPort.postMessage({ i, ms: Math.round(performance.now() - t0), result, out });
} parentPort.postMessage({ i: -2 }); })();`;
  const w = new Worker(code, { eval: true, workerData: { texts: variants.map((v) => v.text), args }, resourceLimits: { maxOldGenerationSizeMb: 1024, stackSizeMb: 1 } });
  const results: Outcome[] = variants.map((v) => ({ name: v.name, ms: 0, result: 'not run' }));
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = -1;
    let done = false;
    // why the rest never ran (a worker that failed to load, or stopped), so 'not run' says so
    let why = '';
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      void w.terminate();
      if (why) for (const r of results) if (r.result === 'not run') r.result = `not run (${why})`;
      resolve(results);
    };
    // loading jsdom and the bundle gets its own, longer limit, so a slow machine isn't taken for a hang
    // how much slower the machine was while the variant was running, once it was over its budget
    let slower = 1;
    const arm = (ms = budgetMs) => {
      if (timer) clearTimeout(timer);
      slower = 1;
      timer = setTimeout(() => {
        if (current < 0) { stop(); return; }
        // (a slow machine's reader gets the rest of its longer budget)
        slower = slowness();
        timer = setTimeout(stop, budgetMs * (slower - 1) + 1000);
      }, ms);
      const stop = (): void => {
        if (current >= 0 && results[current].result === 'not run') { results[current] = { name: variants[current].name, ms: budgetMs, result: 'still running' }; why = `stopped: ${variants[current].name} was still running`; }
        else why = current >= 0 ? `the worker stopped after ${variants[current].name}` : 'the worker did not start within 30 s';
        finish();
      };
    };
    arm(30_000);
    w.on('message', (m: { i: number; ms?: number; result?: string; out?: string; start?: boolean }) => {
      // (what came while the run was being stopped changes nothing any more)
      if (done) return;
      if (m.i === -2) return finish();
      if (m.i === -1) { results.forEach((r) => { r.result = m.result!; }); return finish(); }
      if (m.start) { current = m.i; arm(); return; }
      // (how slow the machine is now is measured only when what was known does not settle it)
      const over = m.ms! > budgetMs * slower && (slower >= MOST_SLOWER || m.ms! > budgetMs * Math.max(slower, slowness()));
      results[m.i] = { name: variants[m.i].name, ms: m.ms ?? 0, result: over ? `too slow (${m.ms} ms)` : m.result!, ...(m.out ? { out: m.out } : {}) };
      // (the next one says when it starts: until then the time is the worker's, not a reader's)
      arm(30_000);
    });
    w.on('error', (e) => {
      const msg = String((e as Error)?.message ?? e).slice(0, 160);
      if (current >= 0 && results[current].result === 'not run') results[current] = { name: variants[current].name, ms: 0, result: 'crashed the worker: ' + msg };
      why = current >= 0 ? `the worker crashed: ${msg}` : `the reader failed to load: ${msg}`;
      finish();
    });
  });
}

/** The outcomes that break the rule: anything but a result, a refusal, or a promise. */
export function hostileProblems(outcomes: Outcome[]): string[] {
  return outcomes.filter((o) => !(o.result.startsWith('ok') || o.result.startsWith('refused: ') || o.result.startsWith('returned a promise'))).map((o) => `${o.name}: ${o.result}`);
}
