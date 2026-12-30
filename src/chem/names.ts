// Name to structure. OPSIN reads the name (offline, in its own worker) and gives SMILES; RDKit
// then lays the structure out like a pasted SMILES. The structure is ordinary drawing, so
// anything OPSIN or RDKit decided can be changed by hand afterwards.

import type { NameRequest, NameResponse } from '../worker/opsin-worker';

export interface NameResult {
  ok: boolean;
  /** SMILES, possibly with CXSMILES extras (attachment points, polymer brackets, and/or groups). */
  smiles: string;
  /** Things OPSIN wants the person to know, such as ignored stereochemistry. */
  warnings: string[];
  /** Why the name could not be read. */
  message: string;
  /** The name reader itself failed (it couldn't start, or stopped): the name wasn't read at all, so it says nothing about the name. */
  failed?: true;
}

/** OPSIN's JSON reply as a NameResult; anything unexpected becomes a failure. */
export function parseReply(json: string): NameResult {
  try {
    const r = JSON.parse(json);
    if (r && r.ok === true && typeof r.smiles === 'string' && r.smiles) {
      const warnings = Array.isArray(r.warnings) ? r.warnings.filter((w: unknown) => typeof w === 'string' && w) : [];
      return { ok: true, smiles: r.smiles, warnings, message: '' };
    }
    return { ok: false, smiles: '', warnings: [], message: typeof r?.message === 'string' && r.message ? r.message : 'The name could not be read.' };
  } catch {
    return { ok: false, smiles: '', warnings: [], message: 'The name reader gave an answer that could not be understood.' };
  }
}

/**
 * Tidies a name typed or pasted from elsewhere: typographic dashes and quotes become plain ones,
 * odd spaces become ordinary spaces, and runs of spaces become one. Primes (′ ″) are kept, since
 * OPSIN reads them.
 */
export function cleanName(text: string): string {
  return text
    .replace(/[­​‌‍﻿]/g, '') // soft hyphen, zero-width characters
    .replace(/[‐‑‒–—−﹣－]/g, '-') // hyphens, dashes, minus sign
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\s  -   　]+/g, ' ')
    .trim();
}

/**
 * The name in a caption. A long name wrapped over several lines is put back together: a line
 * ending in a hyphen or comma (where names are usually broken) joins the next directly,
 * otherwise with a space.
 */
export function captionName(text: string): string {
  const lines = text.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  let out = '';
  for (const l of lines) out += !out || /[-,‐‑]$/.test(out) ? l : ' ' + l;
  return cleanName(out);
}

/**
 * Which atoms, counted in SMILES order, OPSIN marked as points of attachment: a substituent name
 * such as "4-methoxyphenyl" gives a * atom labelled _AP1 in the CXSMILES label layer
 * (`|$_AP1;;;$|`). RDKit keeps SMILES order, so these are also the molfile's atom positions.
 */
export function attachmentAtoms(smiles: string): number[] {
  const bar = smiles.indexOf('|');
  if (bar < 0) return [];
  // the label layer is the one starting "$" (atom values start "$_AV:")
  const m = /(?:^\||,)\$(?!_AV:)([^$]*)\$/.exec(smiles.slice(bar));
  if (!m) return [];
  const out: number[] = [];
  m[1].split(';').forEach((label, i) => { if (/^_AP\d*$/.test(label)) out.push(i); });
  return out;
}

/**
 * Things in OPSIN's CXSMILES extras that a plain drawing can't show yet, as notes for the
 * person: racemic (rac) and relative (rel) stereochemistry, which are drawn as the wedges of one
 * enantiomer, and polymer brackets.
 */
export function cxNotes(smiles: string): string[] {
  const bar = smiles.indexOf('|');
  if (bar < 0) return [];
  // the layers, without the label layer (whose text could contain anything)
  const layers = smiles.slice(bar + 1, smiles.lastIndexOf('|')).replace(/\$[^$]*\$/g, '').split(',');
  const notes: string[] = [];
  if (layers.some((l) => l === 'r' || /^&\d/.test(l))) notes.push('The name says racemic (rac): the wedges show one enantiomer, so add "rac" or (±) to the drawing if needed.');
  if (layers.some((l) => /^o\d/.test(l))) notes.push('The name gives relative stereochemistry (rel): the wedges show one enantiomer, so add "rel" to the drawing if needed.');
  if (layers.some((l) => l.startsWith('Sg:'))) notes.push('Polymer brackets are not drawn yet; the repeat unit\'s ends are shown as R.');
  return notes;
}

/** How long a name, and the start, may take. */
const NO_ANSWER_MS = 120_000, START_MS = 900_000;

/** Talks to the name worker, starting it on first use. */
export class NameReader {
  private worker: Worker | null = null;
  private started: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, (r: NameResult) => void>();
  /** How long starting took (download, unpack and set-up), once ready. */
  loadMs = 0;

  constructor(private dataUrl: string) {}

  /** Starts the reader if needed; resolves when it is ready, or rejects with a readable reason. */
  start(): Promise<void> {
    if (this.started) return this.started;
    this.started = new Promise<void>((resolve, reject) => {
      try {
        this.worker = import.meta.env.DEV
          ? new Worker(new URL('../worker/opsin-worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('../worker/opsin-worker.ts', import.meta.url));
      } catch (e) {
        reject(new Error('The name reader could not start: ' + String(e)));
        return;
      }
      this.worker.onmessage = (e: MessageEvent<NameResponse>) => {
        const m = e.data;
        if (m.type === 'ready') { this.loadMs = m.ms; resolve(); }
        else if (m.type === 'error') reject(new Error(m.message));
        else if (m.type === 'parse') {
          const cb = this.pending.get(m.id);
          if (cb) { this.pending.delete(m.id); this.watch(); cb(parseReply(m.json)); }
        }
      };
      // (after it has started too: names waiting on it come back failed with the reason, and the next
      // one starts it afresh)
      // (only this worker's: a late error from one already ended doesn't touch the one in its place)
      const w = this.worker;
      w.onerror = (e) => {
        if (this.worker !== w) return;
        const message = 'The name reader failed: ' + (e.message || 'unknown error');
        reject(new Error(message));
        for (const [, cb] of this.pending) cb({ ok: false, smiles: '', warnings: [], message, failed: true });
        this.pending.clear();
        if (this.started === started) { w.terminate(); this.worker = null; this.started = null; }
      };
      setTimeout(() => reject(new Error('The name reader took too long to start.')), START_MS);
      this.send({ type: 'init', data: this.dataUrl });
    });
    const started = this.started;
    // let a later call try again after a failure
    started.catch(() => { if (this.started !== started) return; this.worker?.terminate(); this.worker = null; this.started = null; });
    return started;
  }

  /** A name that gets no answer in all this time is given up, with those waiting behind it, and the next one starts the reader afresh. */
  private watch(): void {
    clearTimeout(this.waiting);
    if (!this.pending.size) return;
    const w = this.worker, set = Date.now();
    this.waiting = setTimeout(() => {
      if (this.worker !== w || !this.pending.size) return;
      // (a timer that goes off far later than set: the computer slept)
      if (Date.now() - set > NO_ANSWER_MS + 15_000) { this.watch(); return; }
      w?.terminate();
      this.worker = null; this.started = null;
      const left = [...this.pending.values()];
      this.pending.clear();
      for (const cb of left) cb({ ok: false, smiles: '', warnings: [], message: 'The name reader stopped answering. Try again, or a shorter name.', failed: true });
    }, NO_ANSWER_MS);
  }
  private waiting: ReturnType<typeof setTimeout> | undefined;

  private send(m: NameRequest): void {
    this.worker?.postMessage(m);
  }

  /** Reads one name. Never rejects: problems come back as a failed NameResult. */
  async read(name: string): Promise<NameResult> {
    const clean = cleanName(name);
    if (!clean) return { ok: false, smiles: '', warnings: [], message: 'Type a chemical name.' };
    try {
      await this.start();
    } catch (e) {
      return { ok: false, smiles: '', warnings: [], message: (e as Error).message, failed: true };
    }
    const id = this.nextId++;
    return new Promise<NameResult>((resolve) => {
      this.pending.set(id, resolve);
      if (this.pending.size === 1) this.watch();
      this.send({ type: 'parse', id, name: clean });
    });
  }
}
