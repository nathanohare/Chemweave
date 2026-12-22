// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// cdxmorph's .mapping.json files name atoms by ChemDraw's atom numbers (the AtomID each node
// carries in a CDXML file). Reading and writing them here lets a pairing made in either program
// be used in the other.

import type { Doc, MorphStep } from '../model';
import { descendants, withoutDoctype } from '../io/xml';

/** An attribute of each atom's node in the file the drawing was read from (atoms drawn since have none). */
export function sourceAttr(doc: Doc, name: string): Map<number, string> {
  const out = new Map<number, string>();
  const src = doc.source;
  if (!src) return out;
  const xml = new DOMParser().parseFromString(withoutDoctype(src.text), 'application/xml');
  const all = xml.documentElement ? descendants(xml.documentElement) : [];
  for (const id of doc.atoms.keys()) {
    const i = src.ord.get('a' + id);
    const v = i !== undefined ? all[i]?.getAttribute(name) : null;
    if (v) out.set(id, v);
  }
  return out;
}

/**
 * Each atom's number as cdxmorph names it: the AtomID from the file it was read from, and for
 * atoms drawn since (or carrying a number another atom has already, a copy's), numbers after the
 * highest one in use.
 */
export function atomNumbers(doc: Doc): Map<number, string> {
  const out = sourceAttr(doc, 'AtomID');
  let next = Math.max(0, ...[...out.values()].map(Number).filter(Number.isFinite)) + 1;
  const taken = new Set<string>();
  for (const id of [...doc.atoms.keys()].sort((a, b) => a - b)) {
    const v = out.get(id);
    if (v === undefined || taken.has(v)) out.set(id, String(next++)); else taken.add(v);
  }
  return out;
}

/** One step's block of a .mapping.json, in atom numbers. */
interface Block {
  pairs?: Record<string, string>;
  exact?: boolean;
  shifts?: [string, string][];
  slides?: [string, string][];
}

/** Steps' settings as a .mapping.json (flat for one step, a "stages" list for more). */
export function writeMapping(doc: Doc, steps: (MorphStep | undefined)[]): string {
  const num = atomNumbers(doc);
  const n = (id: number) => num.get(id) ?? String(id);
  const blocks: Block[] = steps.map((m) => {
    const b: Block = {};
    if (!m) return b;
    if (m.pairs?.length) b.pairs = Object.fromEntries(m.pairs.map(([x, y]) => [n(x), n(y)]));
    if (m.exact) b.exact = true;
    if (m.shifts?.length) b.shifts = m.shifts.map(([u, v, d]) => [`${n(u)}-${n(v)}`, n(d)]);
    if (m.slides?.length) b.slides = m.slides.map(([[a, b2], [c, d]]) => [`${n(a)}-${n(b2)}`, `${n(c)}-${n(d)}`]);
    return b;
  });
  return JSON.stringify(blocks.length === 1 ? blocks[0] : { stages: blocks }, null, 1) + '\n';
}

export class MappingFileError extends Error {}

/** A .mapping.json read back into each step's settings (atom ids of this drawing). */
export function readMapping(doc: Doc, text: string, steps: number): MorphStep[] {
  let cfg: Block & { stages?: Block[] };
  try { cfg = JSON.parse(text); } catch { throw new MappingFileError('This is not a mapping file (it is not JSON).'); }
  if (!cfg || typeof cfg !== 'object') throw new MappingFileError('This is not a mapping file.');
  // (a file whose steps are not a list, or that has none of a step's settings at all, is not a pairing: reading it as an empty one would clear the saved ones)
  if ('stages' in cfg && !Array.isArray(cfg.stages)) throw new MappingFileError('This is not a mapping file (its steps are not a list).');
  const named = Object.keys(cfg);
  if (named.length && !named.some((k) => ['stages', 'pairs', 'shifts', 'slides', 'exact'].includes(k))) throw new MappingFileError('This is not a mapping file (it has no pairs, shifts or slides).');
  let blocks: Block[];
  if (Array.isArray(cfg.stages)) {
    if (cfg.stages.length !== steps) throw new MappingFileError(`The file has ${cfg.stages.length} steps but this scheme has ${steps}.`);
    blocks = cfg.stages;
  } else {
    // (anything a step's settings can hold: a file with only a slide is one step's too; review F650)
    // (and an empty one is the writer's file for one step with nothing set: for several steps it would clear every one's pairing)
    if (steps > 1) throw new MappingFileError(`The file is for one step but this scheme has ${steps}.`);
    blocks = [cfg];
  }
  const byNum = new Map<string, number>();
  for (const [id, v] of atomNumbers(doc)) byNum.set(v, id);
  const at = (v: string) => {
    const id = byNum.get(String(v).trim());
    if (id === undefined) throw new MappingFileError(`The drawing has no atom numbered ${v}.`);
    return id;
  };
  const pair = (s: string): [number, number] => {
    const [u, v] = String(s).split('-');
    if (v === undefined) throw new MappingFileError(`"${s}" should name a bond as two atom numbers, like "7-8".`);
    return [at(u), at(v)];
  };
  // each step's block as the file format has it, else a message rather than a script error
  // (atom numbers and bonds written as text, or as plain numbers)
  const word = (x: unknown) => typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x));
  const twos = (v: unknown): v is unknown[][] => Array.isArray(v) && v.every((x) => Array.isArray(x) && x.length === 2 && x.every(word));
  for (const [i, b] of blocks.entries()) {
    const where = blocks.length > 1 ? `Step ${i + 1} of the file` : 'The file';
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new MappingFileError(`${where} holds no settings for its step.`);
    // (a step with only names a file doesn't have, a misspelled "pairs", would clear that step's saved pairing)
    const keys = Object.keys(b);
    if (keys.length && !keys.some((k) => ['pairs', 'shifts', 'slides', 'exact'].includes(k))) throw new MappingFileError(`${where} has no pairs, shifts or slides.`);
    if (b.pairs !== undefined && (!b.pairs || typeof b.pairs !== 'object' || Array.isArray(b.pairs) || !Object.values(b.pairs).every(word))) throw new MappingFileError(`${where} lists its pairs in the wrong form.`);
    if (b.shifts !== undefined && !twos(b.shifts)) throw new MappingFileError(`${where} lists its shifts in the wrong form.`);
    if (b.slides !== undefined && !twos(b.slides)) throw new MappingFileError(`${where} lists its slides in the wrong form.`);
  }
  const nn = (id: number) => atomNumbers(doc).get(id);
  return blocks.map((b, i) => {
    const m: MorphStep = {};
    const where = blocks.length > 1 ? `Step ${i + 1} of the file` : 'The file';
    if (b.pairs && Object.keys(b.pairs).length) {
      m.pairs = Object.entries(b.pairs).map(([x, y]) => [at(x), at(y)]);
      // (an atom named twice as a start, or two starting atoms paired with one product atom, would make the whole step fail when it is run: said here instead)
      const starts = new Set<number>(), ends = new Set<number>();
      for (const [s, e] of m.pairs) {
        if (starts.has(s)) throw new MappingFileError(`${where} pairs atom ${nn(s)} twice.`);
        if (ends.has(e)) throw new MappingFileError(`${where} pairs two atoms with atom ${nn(e)}.`);
        starts.add(s); ends.add(e);
      }
    }
    if (b.exact) m.exact = true;
    // (a bond from an atom to itself, and a shift to an end of its own bond, are not moves: said here, naming the atom, rather than failing when the step runs)
    const bond = (s: string, what: string): [number, number] => {
      const e = pair(s);
      if (e[0] === e[1]) throw new MappingFileError(`${where} has a ${what} of atom ${nn(e[0])} with itself ("${s}").`);
      return e;
    };
    if (b.shifts?.length) {
      m.shifts = b.shifts.map(([x, d]) => {
        const [u, v] = bond(x, 'shift');
        const w = at(d);
        if (w === u || w === v) throw new MappingFileError(`${where} shifts bond ${x} to atom ${nn(w)}, one of its own atoms.`);
        return [u, v, w] as [number, number, number];
      });
    }
    if (b.slides?.length) {
      m.slides = b.slides.map(([x, t]) => {
        const from = bond(x, 'slide'), to = bond(t, 'slide');
        // (a bond slid onto itself, its atoms named either way round, moves nothing: the step would leave it out without a word)
        if (from.every((id) => to.includes(id))) throw new MappingFileError(`${where} slides bond ${x} onto itself.`);
        return [from, to];
      });
    }
    return m;
  });
}
