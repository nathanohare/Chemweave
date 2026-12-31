// The growth check: opens and lays out small files with more and more copies of each part a file can
// repeat, and says which take much longer than the copies explain. Four times the copies should take
// about four times as long; where it is sixteen, a file of ordinary size stops the program.
// Times are compared with each other, in one worker; the few that are counted in milliseconds are for one
// machine, and are scaled by how long a fixed piece of work takes on this one.
// Sizes: 500 copies of everything first, and 125 and 1,000 of what takes long. What looks out of step is
// timed at 2,000 and 4,000, and at both again before it counts; then all of it once more, in a new worker.
// Add a reader to tests/growth-files.ts and a sample to tests/growth-samples.ts.
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Took } from './growth-run';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const JSDOM_PATH = createRequire(import.meta.url).resolve('jsdom');
const KEPT_BY_ID = join(dirname(JSDOM_PATH), 'jsdom/living/window-properties.js');

/** What the fixed piece of work (`machine`, tests/growth-run.ts) took where the times below were set, ms. */
const MACHINE = 4;
/** What takes less than this with 500 copies isn't looked at further, ms (with 2,000 it takes 16 times that at most, with 4,000 64 times). */
const SMALL = 15;
/** Four times the copies may take this many times as long: 4 is in step, 16 is with their square. */
const MOST = 6.25;
/** And twice the copies this many times: 2 is in step, 4 is with their square. */
const TWICE = 2.8;
/** And eight times the copies more than this many times as long: 8 would be in step, 64 the square. */
const ALL = 24;
/** What is still running after this is stopped, ms (for each run, and for each 1,000 copies: jsdom's parser takes long too). */
const LIMIT = 8_000;
const MEMORY_MB = 700;
/** What the longest label that is read (tests/growth-cases.ts) may take, ms. */
const READ_MS = 5000;
/** What may be kept in memory of a file with 500 copies, MB: with their square, it is over a gigabyte at 2,000. */
const HELD_MB = 80;

/** One repeat: what opening and showing it takes, ms, by the number of copies. */
export interface Growth { name: string; times: Record<number, number[]>; problem?: string; /** The steps, opening (0) and showing (1), somewhat out of step, or worse. */ near: number[]; /** The steps the problem is in; none for one that isn't a step's, such as running out of time. */ steps?: number[] }

let bundled: Promise<string> | undefined;
const bundle = () => (bundled ??= build({ entryPoints: [`${ROOT}/tests/growth-run.ts`], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' }).then((r) => r.outputFiles[0].text));

/** A worker that answers one question at a time; a question it can't answer in time ends it. */
class Runner {
  private w?: Worker;
  constructor(private kind: string, private labels: string[]) {}
  names: string[] = [];
  /** How many times slower than the machine the times were set on. */
  slow = 1;
  async start(): Promise<void> {
    const code = `const { parentPort } = require('node:worker_threads');
const { JSDOM } = require(${JSON.stringify(JSDOM_PATH)}); const win = new JSDOM('').window;
win.addEventListener = () => {}; // (jsdom listens for keys once more for each document parsed, and looks through all those before it)
Object.assign(require(${JSON.stringify(KEPT_BY_ID)}), { elementAttached() {}, elementDetached() {}, elementAttributeModified() {} }); // (jsdom keeps every element with an id, and so its document, as a property of the window)
for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'document']) globalThis[k] = win[k];
const module = { exports: {} }; (function (module, exports) { ${await bundle()} })(module, module.exports);
parentPort.on('message', async ([f, ...a]) => { try { parentPort.postMessage({ got: await module.exports[f](...a) }); } catch (e) { parentPort.postMessage({ error: String(e && e.stack || e) }); } });`;
    const w = this.w = new Worker(code, { eval: true, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB } });
    w.on('message', (m: { got?: unknown; error?: string }) => { if (this.w === w) this.answer(m.error ?? m.got); });
    // (one stopped for its time says nothing more)
    w.on('error', (e: Error & { code?: string }) => { if (this.w !== w) return; this.w = undefined; this.answer(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? `over ${MEMORY_MB} MB of memory` : String(e)); });
    const got = await this.ask<{ names: string[]; machine: number }>(['start', this.kind, this.labels], 60_000);
    if (typeof got === 'string') throw new Error(`the growth check of ${this.kind} did not start: ${got}`);
    this.names = got.names;
    this.slow = Math.min(4, Math.max(0.5, got.machine / MACHINE));
  }
  private answer: (r: unknown) => void = () => {};
  /** The answer, or what went wrong as a text. */
  private ask<T>(q: unknown[], limit: number): Promise<T | string> {
    const w = this.w!;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { void w.terminate(); this.w = undefined; resolve(`still running after ${Math.round(limit / 1000)} s`); }, limit);
      this.answer = (r) => { clearTimeout(timer); resolve(r as T | string); };
      w.postMessage(q);
    });
  }
  async time(n: number, k: number, runs: number, rest = false): Promise<Took | string | undefined> {
    if (!this.w) await this.start();
    return this.ask(['time', this.kind, n, k, runs, rest], LIMIT * Math.max(1, this.slow) * runs * Math.max(1, k / 1000));
  }
  stop(): void { void this.w?.terminate(); this.w = undefined; }
}

function say(g: Growth, steps: number[], copies: string, by: (i: number) => number): void {
  g.steps = steps;
  g.problem = steps.map((i) => `${copies} the copies take ${by(i).toFixed(1)} times as long to ${i ? 'show' : 'open'} (${Object.entries(g.times).map(([k, ms]) => `${Number(k).toLocaleString('en-US')}: ${Math.round(ms[i])} ms`).join(', ')})`).join('; ');
}

/** Times every repeat of a kind of file (for 'label', of each of `labels`); a step `known` to be out of step only until that shows; `only` picks some, by name. */
export async function growthOf(kind: string, labels: string[] = [], known: (name: string, step: number) => boolean = () => false, only: (name: string) => boolean = () => true, seen: (g: Growth) => void = () => {}): Promise<Growth[]> {
  const run = new Runner(kind, labels), out: Growth[] = [];
  await run.start();
  const one = async (n: number, name: string): Promise<Growth> => {
    const g: Growth = { name, times: {}, near: [] }, small = SMALL * run.slow;
    const at = async (k: number, runs: number, rest = false): Promise<number[] | undefined> => {
      let r = await run.time(n, k, runs, rest);
      // (the files read before it in the same worker may not have been cleared away yet: a file is over the limit when it is on its own, in a new worker)
      if (typeof r === 'string' && r.includes(' MB of memory')) r = await run.time(n, k, runs, rest);
      if (typeof r === 'string') { g.problem = `${k.toLocaleString('en-US')} copies: ${r}`; return undefined; }
      if (r?.refused) { g.problem = `${k.toLocaleString('en-US')} copies: ${r.refused}`; return undefined; }
      if (r && k === 500 && r.held > HELD_MB) { g.problem = `${k} copies: ${Math.round(r.held)} MB kept in memory`; return undefined; }
      return rest ? r?.ms : (g.times[k] = r!.ms);
    };
    if (name.endsWith('to be read')) {
      // (no longer label is read, so only what the longest takes counts; once, as what was read of one is kept for the next)
      // (a known one is only asked whether it is mended: it takes a fifth of that, on any machine)
      const had = [0, 1].some((i) => known(name, i)), half = had ? undefined : await at(1000, 1);
      const whole = had || half?.some((ms) => ms >= 25 * small) ? await at(2000, 1) : undefined;
      if (whole && had) { g.near = [0, 1].filter((i) => whole[i] >= READ_MS / 5); return g; }
      g.near = whole ? [0, 1].filter((i) => whole[i] >= READ_MS * run.slow) : [];
      if (whole && g.near.length) { g.steps = g.near; g.problem = `the longest label that is read takes ${(Math.max(...whole) / 1000).toFixed(1)} s`; }
      return g;
    }
    // (there are many labels: only one that takes long at the most copies is looked into)
    if (kind === 'label') { const past = await at(2000, 1); if (!past?.some((ms) => ms >= 16 * small)) return g; }
    const some = await at(500, 1);
    if (!some) return g;
    // (a known step is only asked whether it is mended, and that takes a clear answer: no more than five times as long for four times the copies)
    const had = [0, 1].filter((i) => known(name, i));
    if (had.length) {
      const most = await at(2000, 1), least = most && await at(500, 3);
      if (!least) return g;
      g.near = had.filter((i) => most[i] >= 5 * least[i]);
    }
    // the steps, opening and showing, that may be out of step
    let left = [0, 1].filter((i) => !had.includes(i) && some[i] >= small);
    if (!left.length) return g;
    // the part of each that goes with the square of the copies, from a quarter as many
    const few = await at(125, 3);
    if (!few) return g;
    left = left.filter((i) => (some[i] - 4 * few[i]) / 0.75 >= Math.max(small / 2, some[i] / 10));
    if (!left.length) return g;
    // (the first 500 may have been slow for another reason, so what a quarter as many took counts too)
    const least = (i: number) => Math.min(some[i], 4 * few[i]);
    const t1 = await at(1000, 1);
    if (!t1) return g;
    left = left.filter((i) => t1[i] > 2.4 * least(i));
    if (!left.length) return g;
    const t2 = await at(2000, 1);
    if (!t2) return g;
    left = left.filter((i) => t2[i] >= MOST * 0.9 * least(i));
    if (!left.length) return g;
    const t0 = await at(500, 3);
    if (!t0) return g;
    left = left.filter((i) => t2[i] / t0[i] >= MOST);
    if (!left.length) return g;
    g.near.push(...left);
    const t3 = await at(4000, 1);
    if (!t3) return g;
    left = left.filter((i) => t3[i] / t2[i] > TWICE);
    if (!left.length) return g;
    // (in turn, so that a busy moment slows both)
    const again = await at(2000, 1), more = again && await at(4000, 1);
    if (!more) return g;
    const [two, four] = [[t2, again], [t3, more]].map((of) => [0, 1].map((i) => Math.min(...of.map((ms) => ms[i]))));
    left = left.filter((i) => four[i] >= 64 * small && four[i] / two[i] > TWICE && four[i] / t0[i] > ALL);
    if (!left.length) return g;
    // (most of it may be the long texts beside the part, which are a case of their own)
    const rest = await at(4000, 1, true);
    left = left.filter((i) => !rest || rest[i] <= four[i] / 2);
    if (left.length) say(g, left, 'twice', (i) => four[i] / two[i]);
    return g;
  };
  try {
    for (const [n, name] of run.names.entries()) if (only(name)) {
      let g = await one(n, name);
      // (what isn't known already is looked at again from the start, in a new worker: a busy moment doesn't come twice)
      if (g.problem && (g.steps ? g.steps.some((i) => !known(name, i)) : !known(name, 0) && !known(name, 1))) { run.stop(); await run.start(); g = await one(n, name); }
      out.push(g); seen(g);
    }
  } finally { run.stop(); }
  return out;
}
