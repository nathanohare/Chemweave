// Reading structures from pictures, the one step File ▸ Import ▸ From PDF and From Picture share.
// Two readers: the one on this computer (MolScribe, in a worker; its model pack downloads once,
// in the desktop app), and the person's own AI model when they linked one (Edit ▸ Settings ▸ AI
// and Online). Nothing leaves the computer unless they chose the AI model for this read.

import { invoke, isTauri } from '@tauri-apps/api/core';
import type { RecogniseRequest, RecogniseResponse } from '../worker/recognise-worker';
import type { ReadGraph, Vocab } from './molscribe';
import type { Pixels } from './picture';
import { aiAsk, type AiPrefs } from '../ai/link';
import { parseDecoded } from './native-read';

/** The release the model pack is published as (.github/workflows/recognition-model.yml). */
export const PACK = 'recognition-model-1';
/** About how much it downloads, to say before it does. */
export const PACK_MB = 140;

/** Whether this computer can read structures without an AI model (the desktop app). */
export const canReadHere = isTauri();

export async function packReady(): Promise<boolean> {
  return canReadHere && invoke<boolean>('pack_ready', { pack: PACK }).catch(() => false);
}

/** Download the pack, telling `progress` the share done (0 to 1). */
export async function downloadPack(progress: (share: number) => void): Promise<void> {
  const { listen } = await import('@tauri-apps/api/event');
  const stop = await listen<{ done: number; total: number }>('pack-progress', (e) => progress(e.payload.total ? e.payload.done / e.payload.total : 0));
  try {
    await invoke('pack_download', { pack: PACK });
  } finally {
    stop();
  }
}

/** Stop a download under way: downloadPack then fails with "Canceled.". */
export async function cancelPack(): Promise<void> {
  await invoke('pack_cancel');
}

/** One structure read from a picture: the drawing's atoms and bonds, or SMILES (an AI model's answer). */
export type ReadResult =
  | { kind: 'graph'; graph: ReadGraph; w: number; h: number; ms: number; /** Of `ms`, the model's share, and where it ran. */ modelMs?: number; engine?: Engine }
  | { kind: 'smiles'; smiles: string; note: string; ms: number };

/** Where the model runs: native ONNX Runtime in the desktop app, or WebAssembly in the worker. */
export type Engine = 'native' | 'wasm';

/** The native reader failed: read again with the WebAssembly one. */
class NativeFailure extends Error {}

export class LocalReader {
  private worker: Worker | null = null;
  private loading: Promise<void> | null = null;
  /** Counts the loads begun and closed, so one closed while it was starting leaves nothing running. */
  private loads = 0;
  /** Ends the wait for a worker that is starting. */
  private giveUp: (() => void) | null = null;
  private nextId = 1;
  private pending = new Map<number, { ok: (r: Extract<RecogniseResponse, { type: 'read' }>) => void; fail: (e: Error) => void }>();
  /** Whether to try the native reader (src-tauri/src/recognise_native.rs) before the WebAssembly one. */
  private tryNative: boolean;
  /** Where the model runs once loaded. */
  engine: Engine | null = null;
  /** Why the native reader isn't used, when it isn't. */
  nativeProblem = '';

  constructor(opts: { native?: boolean } = {}) {
    this.tryNative = opts.native ?? true;
  }

  /** Load the model (it must be downloaded already). */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    // (dispose() while it loads: nothing it starts from then on is kept, and what waits for it is told)
    const mine = ++this.loads;
    const check = () => { if (mine !== this.loads) throw new Error('The structure reader was closed while it was starting.'); };
    const loading = this.loading = (async () => {
      const native = this.tryNative && (await invoke('recognise_native_ready', { pack: PACK }).then(() => true, (e) => { this.nativeProblem = String(e); return false; }));
      const file = async (name: string) => invoke<ArrayBuffer>('pack_read', { pack: PACK, name });
      // the encoder and decoder are most of the pack (135 MB): not read into the worker when they run natively
      const [encoder, step, edges, wasm, vocabBytes] = await Promise.all([native ? null : 'encoder.onnx', native ? null : 'step.onnx', 'edges.onnx', 'ort-wasm-simd-threaded.wasm', 'vocab.json'].map((n) => (n ? file(n) : null)));
      check();
      const vocab = JSON.parse(new TextDecoder().decode(vocabBytes!)) as Vocab;
      // Vite's development server can only serve workers that use `import` as modules
      const w = import.meta.env.DEV
        ? new Worker(new URL('../worker/recognise-worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('../worker/recognise-worker.ts', import.meta.url));
      this.worker = w;
      await new Promise<void>((resolve, reject) => {
        this.giveUp = () => reject(new Error('The structure reader was closed while it was starting.'));
        w.onmessage = (e: MessageEvent<RecogniseResponse>) => {
          const m = e.data;
          if (m.type === 'ready') {
            w.onmessage = (ev) => this.receive(w, ev.data);
            // from now on an error stops the reads waiting, and the next read starts the reader again
            w.onerror = (ev) => this.stopped(w, new Error('The structure reader stopped unexpectedly: ' + (ev.message || 'unknown error') + '. Try again.'));
            resolve();
          }
          else if (m.type === 'error') reject(new Error(m.message));
        };
        w.onerror = (e) => reject(new Error('The structure reader could not start: ' + (e.message || 'unknown error')));
        const msg: RecogniseRequest = { type: 'init', encoder, step, edges: edges!, wasm: wasm!, vocab, loader: new URL('ort-wasm-simd-threaded.mjs', document.baseURI).href };
        w.postMessage(msg, [encoder, step, edges!, wasm!].filter((b): b is ArrayBuffer => !!b));
      });
      check();
      this.giveUp = null;
      this.engine = native ? 'native' : 'wasm';
    })();
    loading.catch(() => {
      if (mine !== this.loads) return;
      this.loading = null;
      this.giveUp = null;
      this.worker?.terminate();
      this.worker = null;
    });
    return loading;
  }

  /** The worker failed after it was ready: fail what waits for it, and let the next read load it again. */
  private stopped(w: Worker, e: Error): void {
    if (this.worker !== w) return;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    w.terminate();
    this.worker = null;
    this.loading = null;
    this.engine = null;
    for (const p of waiting) p.fail(e);
  }

  private receive(w: Worker, m: RecogniseResponse): void {
    if (m.type === 'decode') { void this.decodeNatively(w, m.req, m.rgba); return; }
    if (m.type === 'ready' || m.id === undefined) return;
    const p = this.pending.get(m.id);
    if (!p) return;
    this.pending.delete(m.id);
    if (m.type === 'read') p.ok(m);
    else p.fail(m.native ? new NativeFailure(m.message) : new Error(m.message));
  }

  /** A picture the worker sent to read natively: what the decoder wrote goes back to it, or why not. */
  private async decodeNatively(w: Worker, req: number, rgba: Uint8ClampedArray): Promise<void> {
    let answer: RecogniseRequest;
    try {
      const d = parseDecoded(await invoke<ArrayBuffer>('recognise_decode', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), { headers: { pack: PACK } }));
      answer = { type: 'decoded', req, ...d };
    } catch (e) {
      answer = { type: 'decoded', req, error: e instanceof Error ? e.message : String(e) };
    }
    w.postMessage(answer, answer.seq && answer.scores && answer.hidden ? [answer.seq.buffer, answer.scores.buffer, answer.hidden.buffer] : []);
  }

  /** Give up on the native reader for this session: the worker starts again with the WebAssembly one. */
  private useWasm(why: string): void {
    this.tryNative = false;
    // the native model's memory isn't needed any more
    void invoke('recognise_native_release').catch(() => {});
    this.nativeProblem = why;
    this.engine = null;
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
    // pictures waiting in the old worker are read again by the new one
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.fail(new NativeFailure(why));
  }

  /** Stop the reader's worker (the self-test's readers, which aren't kept). */
  dispose(): void {
    this.loads++;
    this.giveUp?.();
    this.giveUp = null;
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
    this.engine = null;
  }

  async read(pixels: Pixels, tries = 0): Promise<ReadResult> {
    await this.load();
    // (taken now, as one step: a picture that failed natively meanwhile has taken the worker away to start the WebAssembly one)
    const w = this.worker;
    if (!w) {
      if (tries >= 3) throw new Error('The structure reader could not be started. Try again.');
      return this.read(pixels, tries + 1);
    }
    const engine = this.engine ?? undefined;
    const id = this.nextId++;
    try {
      const r = await new Promise<Extract<RecogniseResponse, { type: 'read' }>>((ok, fail) => {
        this.pending.set(id, { ok, fail });
        const msg: RecogniseRequest = { type: 'read', id, pixels };
        w.postMessage(msg);
      });
      return { kind: 'graph', graph: r.graph, w: r.w, h: r.h, ms: r.ms, modelMs: r.modelMs, engine };
    } catch (e) {
      if (!(e instanceof NativeFailure)) throw e;
      if (this.tryNative) {
        console.warn('The native structure reader failed; using the WebAssembly one.', e.message);
        this.useWasm(e.message);
      }
      return this.read(pixels);
    }
  }
}

export const localReader = new LocalReader();

const AI_SYSTEM = 'You are an expert synthetic organic chemist transcribing chemical structure drawings exactly as drawn. '
  + 'Work atom by atom: count ring sizes and chain carbons, place every heteroatom, charge and multiple bond, and keep the stereochemistry the wedges and hashes show. '
  + 'Expand abbreviations (Ph, OMe, Boc, Ts, TBS, CO2Et) into atoms. Hand drawings may be messy: read what the chemist meant.';

const AI_ASK = 'Give the structure in this picture as one SMILES string. Answer with JSON only: {"smiles": "...", "note": "anything unclear, or empty"}. '
  + 'If there are several separate molecules, join them with a dot. If there is no chemical structure, give "smiles": "".';

/** Ask the linked AI model for the SMILES of the structure in a picture (a PNG, as base64). */
export async function readWithAi(prefs: AiPrefs, png: string): Promise<ReadResult> {
  const t0 = performance.now();
  const text = await aiAsk(prefs, { system: AI_SYSTEM, text: AI_ASK, images: [{ mime: 'image/png', data: png }], maxTokens: 2000 });
  const { smiles, note } = parseAiAnswer(text);
  return { kind: 'smiles', smiles, note, ms: Math.round(performance.now() - t0) };
}

const count = (w: string, c: string) => w.split(c).length - 1;

/** How many "{" with no "}" of their own are passed over before the search for objects ends. */
const MAX_OPEN = 20;

/** Each JSON object in `text`, from each "{" not inside an earlier one to its matching "}" (strings and
 * their escaped quotes skipped, so a brace in a note doesn't end it). */
function objects(text: string): string[] {
  const found: string[] = [];
  let from = 0, open = 0;
  for (;;) {
    const start = text.indexOf('{', from);
    if (start < 0) return found;
    let depth = 0, inString = false, end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { end = i; break; }
    }
    if (end < 0) {
      // (a "{" never closed, in the words before the answer or a first try broken off: the next one is
      // tried, at most MAX_OPEN times, as each looks through the rest of the text)
      if (++open >= MAX_OPEN) return found;
      from = start + 1;
      continue;
    }
    found.push(text.slice(start, end + 1));
    from = end + 1;
  }
}

/** JSON's escapes read by hand (\" \\ \/ \n \t \r \b \f \uXXXX), for a string the parser refuses. */
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };
function unescapeJson(s: string): string {
  return s.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (_, c: string) =>
    c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ESCAPES[c] ?? c);
}

/** A JSON string's text decoded: by the parser when it takes it, else by hand. */
function decodeString(s: string): string {
  try { return JSON.parse('"' + s + '"') as string; } catch { return unescapeJson(s); }
}

/** The text of the string value of `"key"` in `text`, raw (escapes as written), up to its closing
 * quote: the first quote after an even number of backslashes (null when there is no such value). */
function rawValue(text: string, key: string): string | null {
  const name = '"' + key + '"';
  // (each place the key is written, until one with a string for its value: the words before the answer
  // may name it, as may an object that holds none, "smiles": null)
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + name.length)) {
    const open = /^\s*:\s*"/.exec(text.slice(at + name.length));
    if (!open) continue;
    const start = at + name.length + open[0].length;
    for (let i = start; i < text.length; i++) {
      if (text[i] !== '"') continue;
      let slashes = 0;
      for (let j = i - 1; j >= start && text[j] === '\\'; j--) slashes++;
      if (slashes % 2 === 0) return text.slice(start, i);
    }
    // (not closed, so nor is any after it)
    return null;
  }
  return null;
}

/** A SMILES from a string the parser refuses: \" \\ \/ and \uXXXX decoded, any other backslash a stereo bond, kept. */
const decodeSmiles = (s: string): string =>
  s.replace(/\\(?:u([0-9a-fA-F]{4})|(["\\/]))/g, (_all, hex: string | undefined, c: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : c));

/** JSON's control-character escapes, by the character they make. */
const CONTROL: Record<string, string> = { '\n': 'n', '\t': 't', '\r': 'r', '\b': 'b', '\f': 'f' };

/** The SMILES and note in a model's answer (JSON, perhaps in a code block or with words round it). */
export function parseAiAnswer(text: string): { smiles: string; note: string } {
  // each object in turn (a brace in a note doesn't end one), then everything to the last brace as
  // before; an object without a "smiles" string (a model's {"thought": …} first) is passed over
  const whole = /\{[\s\S]*\}/.exec(text)?.[0];
  for (const json of new Set([...objects(text), whole])) {
    if (!json) continue;
    try {
      const o = JSON.parse(json) as { smiles?: unknown; note?: unknown } | null;
      if (!o || typeof o.smiles !== 'string') continue;
      // a single backslash before n, t, r, b or f is JSON's control character, but in a SMILES it
      // was a stereo bond ("C/C=C\n1…" read as a new line): put the backslash back
      const smiles = o.smiles.trim().replace(/[\n\t\r\b\f]/g, (c) => '\\' + CONTROL[c]);
      return { smiles, note: typeof o.note === 'string' ? o.note.trim() : '' };
    } catch { /* not JSON after all */ }
  }
  // JSON the parser refuses, most often a stereo bond's backslash not doubled ("C/C=C\C"): each
  // value read up to its closing quote (one after an even number of backslashes), an escaped quote
  // (\") kept inside it
  const raw = rawValue(text, 'smiles');
  if (raw !== null) {
    const note = rawValue(text, 'note') ?? '';
    return { smiles: decodeSmiles(raw).trim(), note: decodeString(note).trim() };
  }
  // words round a SMILES: a word that only a SMILES would be (brackets, bonds, ring numbers, or
  // organic atoms only: CCO), never a plain English word ("The", "Here")
  const words = text.trim().split(/\s+/).map((w) => w.replace(/^[`'"“‘]+|[`'"”’,;:]+$/g, '').replace(/\.$/, ''));
  const smiles = (w: string) => /^[A-Za-z0-9@+\-[\]()=#$/\\%.:*]+$/.test(w) && /[A-Za-z]/.test(w) && w.length > 1
    && count(w, '(') === count(w, ')') && count(w, '[') === count(w, ']');
  // first a word with a SMILES's own marks (ring numbers, brackets, bonds); then one of capital
  // organic atoms only (CCO, ClCCl), so "No", "In", "Is", "On" and "So" are never taken
  const marked = words.find((w) => smiles(w) && /[0-9()=#@[\]/\\]/.test(w));
  const plain = words.find((w) => smiles(w) && /^(?:Cl|Br|[BCNOSPFI])+$/.test(w));
  return { smiles: marked ?? plain ?? '', note: '' };
}
