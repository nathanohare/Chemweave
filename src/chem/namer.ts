// Structure to name. OpenClatura (in src/worker/namer-worker.ts) proposes an IUPAC name; the name
// is shown only when OPSIN (our name reader) reads it back as the very structure drawn, stereo and
// charges included, so a name it gets wrong is never shown. The namer starts only when first
// asked for (it is about 14 MB).

import type { NamerRequest, NamerResponse } from '../worker/namer-worker';
import type { NamerGraph } from './namer-graph';
import type { TextRun } from '../model';
import { guardedAt, notAfter } from '../regex-behind';
import { descriptorLetters } from './stereo-descriptors';

/** How long a name, and the start, may take. */
const NO_ANSWER_MS = 120_000, START_MS = 900_000;

export class StructureNamer {
  private worker: Worker | null = null;
  private started: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (name: string) => void; reject: (e: Error) => void }>();
  /** How long starting took (download and set-up of Python and the rules), once ready. */
  loadMs = 0;
  /** True once the namer has started this session, so names can come without being asked for. */
  ready = false;

  constructor(private pyodideUrl: string, private wheelUrl: string) {}

  /** Starts the namer if needed; resolves when it is ready, or rejects with a readable reason. */
  start(): Promise<void> {
    if (this.started) return this.started;
    this.started = new Promise<void>((resolve, reject) => {
      try {
        // always a module worker: Pyodide refuses classic ones (the built script runs as either)
        this.worker = new Worker(new URL('../worker/namer-worker.ts', import.meta.url), { type: 'module' });
      } catch (e) {
        reject(new Error('The namer could not start: ' + String(e)));
        return;
      }
      this.worker.onmessage = (e: MessageEvent<NamerResponse>) => {
        const m = e.data;
        if (m.type === 'ready') { this.loadMs = m.ms; this.ready = true; resolve(); }
        else if (m.type === 'error') reject(new Error(m.message));
        else if (m.type === 'name') {
          const cb = this.pending.get(m.id);
          if (cb) { this.pending.delete(m.id); this.watch(); cb.resolve(m.name); }
        }
      };
      // (after it has started too: names waiting on it are refused with the reason, and the next one
      // starts it afresh)
      // (only this worker's: a late error from one already ended doesn't touch the one in its place)
      const w = this.worker;
      w.onerror = (e) => {
        if (this.worker !== w) return;
        const err = new Error('The namer failed: ' + (e.message || 'unknown error'));
        reject(err);
        for (const [, cb] of this.pending) cb.reject(err);
        this.pending.clear();
        if (this.started === started) { w.terminate(); this.worker = null; this.started = null; this.ready = false; }
      };
      setTimeout(() => reject(new Error('The namer took too long to start.')), START_MS);
      this.send({ type: 'init', pyodide: this.pyodideUrl, wheel: this.wheelUrl });
    });
    const started = this.started;
    // let a later call try again after a failure
    started.catch(() => { if (this.started !== started) return; this.worker?.terminate(); this.worker = null; this.started = null; });
    return started;
  }

  /** A name that gets no answer in all this time is given up, with those waiting behind it, and the next one starts the namer afresh. */
  private watch(): void {
    clearTimeout(this.waiting);
    if (!this.pending.size) return;
    const w = this.worker, set = Date.now();
    this.waiting = setTimeout(() => {
      if (this.worker !== w || !this.pending.size) return;
      // (a timer that goes off far later than set: the computer slept)
      if (Date.now() - set > NO_ANSWER_MS + 15_000) { this.watch(); return; }
      const err = new Error('The namer stopped answering. Try again, or a smaller structure.');
      w?.terminate();
      this.worker = null; this.started = null; this.ready = false;
      const left = [...this.pending.values()];
      this.pending.clear();
      for (const cb of left) cb.reject(err);
    }, NO_ANSWER_MS);
  }
  private waiting: ReturnType<typeof setTimeout> | undefined;

  private send(m: NamerRequest): void {
    this.worker?.postMessage(m);
  }

  /** OpenClatura's name for a structure graph, unchecked; "" when it has none. Rejects only if the namer can't start or fails. */
  async propose(graph: NamerGraph): Promise<string> {
    await this.start();
    const id = this.nextId++;
    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (this.pending.size === 1) this.watch();
      this.send({ type: 'name', id, graph });
    });
  }
}

export type NameCheck = { ok: true; name: string } | { ok: false; message: string };

/** What naming needs from the chemistry engine and the name reader. */
export interface NameTools {
  graph(molblock: string): Promise<{ graph: NamerGraph | null; smiles: string | null }>;
  propose(graph: NamerGraph): Promise<string>;
  /** OPSIN's structure for a name, as SMILES, or null when it can't read the name. */
  read(name: string): Promise<string | null>;
  canonical(smiles: string): Promise<string | null>;
}

/** The systematic name of a structure (a molfile), only if OPSIN reads it back as the same structure. */
export async function confirmedName(molblock: string, tools: NameTools): Promise<NameCheck> {
  const { graph, smiles } = await tools.graph(molblock);
  if (!graph || !smiles) return { ok: false, message: 'This structure can\'t be read (check valences).' };
  if (graph.atoms.some((a) => a.el === '*')) return { ok: false, message: 'Structures with R groups or other unknown atoms have no name.' };
  const raw = await tools.propose(graph);
  if (!raw) return { ok: false, message: 'The namer has no rule for this structure yet.' };
  const tidy = iupacEnclosures(raw);
  for (const name of tidy === raw ? [raw] : [tidy, raw]) {
    const back = await tools.read(name);
    const same = back ? await tools.canonical(back) : null;
    if (same && same === smiles) return { ok: true, name };
  }
  return { ok: false, message: 'The namer\'s name didn\'t read back as this exact structure, so it isn\'t shown.' };
}

/**
 * A name with its enclosing marks nested the IUPAC way (P-16.5.4): parentheses inside square
 * brackets inside braces, so 2-(4-(2-methylpropyl)phenyl) becomes 2-[4-(2-methylpropyl)phenyl].
 * OpenClatura writes parentheses at every level. Compound locants such as 1(7) are not enclosing
 * marks and are left alone, as are the brackets of fusion and von Baeyer descriptors.
 */
export function iupacEnclosures(name: string): string {
  // already nested by some other rule, or brackets that enclose words: leave it as it is
  if (/[{}]/.test(name) || [...name.matchAll(/\[([^[\]]*)\]/g)].some((m) => /[A-Za-z]{2}/.test(m[1]))) return name;
  const out = [...name];
  const open: { at: number; deepest: number }[] = [];
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '(') open.push({ at: i, deepest: 0 });
    else if (out[i] === ')') {
      const g = open.pop();
      if (!g) return name;
      const inside = name.slice(g.at + 1, i);
      if (/[A-Za-z\d]/.test(name[g.at - 1] ?? '') && /^\d+[a-z]?[′″']*$/.test(inside)) continue; // a compound locant
      const depth = g.deepest + 1;
      if (open.length) open[open.length - 1].deepest = Math.max(open[open.length - 1].deepest, depth);
      const [l, r] = (['()', '[]', '{}'] as const)[(depth - 1) % 3];
      out[g.at] = l;
      out[i] = r;
    }
  }
  return open.length ? name : out.join('');
}

/**
 * The and/or stereo groups a CXSMILES names (|&1:1,3,o2:5|: Daylight / ChemAxon CXSMILES, enhanced
 * stereo): each group's kind (a for absolute, & for and, o for or) and its atoms.
 */
export function cxStereoGroups(smiles: string): { kind: 'a' | '&' | 'o'; atoms: number[] }[] {
  const bar = smiles.indexOf('|');
  if (bar < 0) return [];
  const end = smiles.indexOf('|', bar + 1);
  const out: { kind: 'a' | '&' | 'o'; atoms: number[] }[] = [];
  let cur: { kind: 'a' | '&' | 'o'; atoms: number[] } | null = null;
  for (const part of smiles.slice(bar + 1, end < 0 ? undefined : end).split(',')) {
    const head = /^([a&o])\d*:(\d+)$/.exec(part);
    if (head) { cur = { kind: head[1] as 'a' | '&' | 'o', atoms: [Number(head[2])] }; out.push(cur); continue; }
    if (cur && /^\d+$/.test(part)) cur.atoms.push(Number(part));
    else cur = null;
  }
  return out;
}

/** Why a racemic or relative structure's name can't be given: `mixed` when it has absolute centres beside its racemic or relative ones. */
export type StereoGroupProblem = 'mixed' | 'unmatched';

/**
 * A checked name for a structure whose SMILES (a CXSMILES) puts its stereocentres in one and group
 * (a racemate, Rac) or one or group (relative configuration, Rel): the namer names the enantiomer
 * drawn, so the name gets rac- or rel- (IUPAC 2013 Recommendations, P-93.1.3), its R and S
 * descriptors given so the first is R, as P-93.1.3 cites them. The prefix goes on the word that
 * holds the descriptors, so a salt is "sodium rac-(2R)-…", not "rac-sodium …".
 * The name as it is when the SMILES has no such group, when the structure is its own mirror image
 * and its one group holds every centre (`achiral`: a meso compound, a cis/trans ring, pseudoasymmetric r/s centres: P-93.1.3 uses rac-
 * and rel- with R and S, and such a name already says the configuration), or, when `achiral` isn't
 * known, when the name has no R or S to put them on (cis/trans, r/s), as before rac- was added.
 * Pseudoasymmetric r and s are kept as they are: a mirror image doesn't change them (P-92.1.4).
 * A problem when its groups can't be said so (an absolute centre beside a racemic one, two
 * groups, or a group that doesn't match the centres the name describes).
 */
export function stereoGroupNaming(name: string, smiles: string, achiral?: boolean): { name: string } | { problem: StereoGroupProblem } {
  const groups = cxStereoGroups(smiles);
  if (!groups.some((g) => g.kind !== 'a')) return { name };
  // (its own mirror image as a whole only when one group holds every centre: a meso diol with one
  // centre racemic is the meso compound and a chiral diastereomer, which its plain name isn't)
  if (achiral && groups.length === 1 && stereoAtoms(smiles).every((i) => groups[0].atoms.includes(i))) return { name };
  if (groups.some((g) => g.kind === 'a')) return { problem: 'mixed' };
  const sets = /\(((?:\d+[a-z]?[′″']*)?[RSEZrs](?:,(?:\d+[a-z]?[′″']*)?[RSEZrs])*)\)/g;
  const letters: number[] = [];
  let pseudo = 0;
  let first = -1;
  let m: RegExpExecArray | null;
  while ((m = sets.exec(name))) {
    const start = m.index + 1;
    for (const i of descriptorLetters(m[1], true)) {
      const c = name[start + i];
      if (c === 'R' || c === 'S') { letters.push(start + i); if (first < 0) first = m.index; } else if (c === 'r' || c === 's') pseudo++;
    }
  }
  if (!letters.length) return achiral === undefined ? { name } : { problem: 'unmatched' };
  if (groups.length !== 1) return { problem: 'unmatched' };
  const size = groups[0].atoms.length;
  // (centres the name describes beyond the group's are absolute ones)
  if (letters.length > size) return { problem: 'mixed' };
  if (letters.length !== size && letters.length + pseudo !== size) return { problem: 'unmatched' };
  const out = [...name];
  if (out[letters[0]] === 'S') for (const i of letters) out[i] = out[i] === 'R' ? 'S' : 'R';
  const at = name.lastIndexOf(' ', first) + 1;
  const flipped = out.join('');
  return { name: `${flipped.slice(0, at)}${groups[0].kind === '&' ? 'rac' : 'rel'}-${flipped.slice(at)}` };
}

/**
 * The atoms of a SMILES (its CXSMILES part left off) with a tetrahedral @ or @@, by their index
 * in the SMILES's atom order, which CXSMILES atom lists use (Daylight SMILES theory; ChemAxon
 * CXSMILES): bracket atoms and the organic subset, Cl and Br before C and B.
 */
export function stereoAtoms(smiles: string): number[] {
  const out: number[] = [];
  let i = 0;
  for (const m of smiles.split(' ')[0].matchAll(/\[[^\]]*\]|Cl|Br|[BCNOPSFIbcnops*]/g)) {
    if (m[0].startsWith('[') && /@/.test(m[0])) out.push(i);
    i++;
  }
  return out;
}

/** stereoGroupNaming's name, or null when it can't be given. */
export function stereoGroupName(name: string, smiles: string, achiral?: boolean): string | null {
  const r = stereoGroupNaming(name, smiles, achiral);
  return 'name' in r ? r.name : null;
}

/**
 * The SMILES of the mirror image of `smiles` (its CXSMILES part left off): every tetrahedral
 * centre's @ and @@ swapped (Daylight SMILES theory: @ and @@ are the two senses of a centre;
 * double-bond / and \ are unchanged by reflection).
 */
export function mirrorSmiles(smiles: string): string {
  const plain = smiles.split(' ')[0];
  return plain.replace(/@@?/g, (x) => (x === '@' ? '@@' : '@'));
}

/**
 * mirrorSmiles with the stereo groups after the SMILES (|&1:1|) kept, as a mirror image has the same ones; null where the
 * mirror image can't be said so: a centre of another class (@SP1, @TB1), or an axis given by its wedges in the CXSMILES part.
 */
export function mirrorCxSmiles(smiles: string): string | null {
  const bar = smiles.indexOf(' ');
  const plain = bar < 0 ? smiles : smiles.slice(0, bar), rest = bar < 0 ? '' : smiles.slice(bar);
  if (/@(?:TH|AL|SP|TB|OH)\d/.test(plain) || /\bw[UD]:/.test(rest)) return null;
  return mirrorSmiles(plain) + rest;
}

/**
 * stereoGroupNaming for a name the namer gave, with whether the structure is its own mirror image
 * worked out by the engine (its canonical SMILES and its mirror image's the same); not known when
 * the engine can't say.
 */
export async function namedWithStereoGroups(name: string, smiles: string, tools: Pick<NameTools, 'canonical'>): Promise<{ name: string } | { problem: StereoGroupProblem }> {
  if (!cxStereoGroups(smiles).some((g) => g.kind !== 'a')) return { name };
  const plain = smiles.split(' ')[0];
  let achiral: boolean | undefined;
  // (a centre of another class, @SP1 or @TB1, isn't mirrored by swapping @ and @@: not known)
  if (!/@(?:TH|AL|SP|TB|OH)\d/.test(plain)) {
    try {
      const [a, b] = await Promise.all([tools.canonical(plain), tools.canonical(mirrorSmiles(plain))]);
      if (a && b) achiral = a === b;
    } catch { /* not known */ }
  }
  return stereoGroupNaming(name, smiles, achiral);
}

/**
 * A name as caption text, with the italics IUPAC uses (P-16.6, P-93): stereodescriptors (R, S,
 * E, Z, r, s, cis, trans, rac, rel), element-symbol locants (N, O, S, …), indicated hydrogen (1H),
 * tert and sec, and the letters of fusion locants ([b], [2,3-c]).
 */
export function nameRuns(name: string): TextRun[] {
  const italic = new Array<boolean>(name.length).fill(false);
  const mark = (from: number, to: number) => { for (let i = from; i < to; i++) italic[i] = true; };
  let m: RegExpExecArray | null;
  // stereodescriptor sets: (2S), (1R,3aS,7S), (2Z,4E), (R)
  const sets = /\(((?:\d+[a-z]?[′″']*)?[RSEZrs](?:,(?:\d+[a-z]?[′″']*)?[RSEZrs])*)\)/g;
  while ((m = sets.exec(name))) {
    const start = m.index + 1;
    // (the last letter of each item, r and s too: descriptorLetters)
    for (const i of descriptorLetters(m[1], true)) mark(start + i, start + i + 1);
  }
  const words = notAfter(/(cis|trans|rac|rel|tert|sec)(?=-)/g, /[A-Za-z]/);
  while ((m = words.exec(name))) mark(m.index, m.index + m[1].length);
  // element-symbol locants: N-methyl, N,N-diethyl, N′-, O-acetyl, S-benzyl, N1-
  const atomLocants = notAfter(/(N|O|S|P|Se|Te|B|Si|As)(?=\d*[′″']*[,\-])/g, /[A-Za-z]/);
  while ((m = atomLocants.exec(name))) mark(m.index, m.index + m[1].length);
  // indicated and added hydrogen: 1H-, 2H,4H-, 4aH-, quinolin-2(1H)-one
  // (in round brackets only after the locant it goes with: (2H) alone is deuterium)
  const hydrogen = guardedAt(/H(?=[,\-\])])/g, (at, s) => /\d[a-z]?$/.test(s.slice(Math.max(0, at - 2), at))
    && (s[at + 1] !== ')' || /\d[a-z]?[′″']*\((?:\d+[a-z]?H,)*\d+[a-z]?$/.test(s.slice(Math.max(0, at - 40), at)))); // redos-ok: read in the 40 characters before the H only
  while ((m = hydrogen.exec(name))) mark(m.index, m.index + 1);
  // fusion locants: the letters inside [b], [2,3-c], [1,2-a:4,5-a′], and more than one for a longer edge, [1,2,3-cd]
  const fusion = /\[([0-9,′″'\-:a-z]+)\]/g;
  const letters = /^(?:[\d,′″']+-)?[a-z]{1,9}[′″']*(?:,[a-z]{1,9}[′″']*)*(?::(?:[\d,′″']+-)?[a-z]{1,9}[′″']*(?:,[a-z]{1,9}[′″']*)*)*$/;
  while ((m = fusion.exec(name))) {
    // (the sides of a ring are lettered in turn: cd, def, or the other way, ed, but no methyl)
    const inTurn = (run: string) => [1, -1].some((by) => [...run].every((c, i) => c.charCodeAt(0) === run.charCodeAt(0) + by * i));
    if (!letters.test(m[1]) || !(m[1].match(/[a-z]+/g) ?? []).every(inTurn)) continue;
    const start = m.index + 1;
    for (let i = 0; i < m[1].length; i++) if (/[a-z]/.test(m[1][i])) mark(start + i, start + i + 1);
  }
  const runs: TextRun[] = [];
  for (let i = 0; i < name.length; i++) {
    const last = runs[runs.length - 1];
    if (last && !!last.italic === italic[i]) last.text += name[i];
    else runs.push(italic[i] ? { text: name[i], italic: true } : { text: name[i] });
  }
  return runs;
}
