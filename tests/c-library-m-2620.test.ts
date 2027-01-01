// @vitest-environment jsdom
//
// The Compound Library, recovery copies and the command line: what a review of the merged fixes found on
// 28 December 2026. 2-Hexanol is C6H14O (PubChem CID 12297); its drawings are made here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, strFromU8 } from 'fflate';
import type RDKitModule from '@rdkit/rdkit';
import { asWordShows, writeDrawing, type Drawing } from '../src/cli/ops';
import { toMolfile } from '../src/chem/molfile';
import { writeCdxml } from '../src/io/cdxml-write';
import { Recovery, type Copyable } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';
import { checkCompounds, type CheckDeps } from '../src/library/check';
import { cleanCompound, parseLibrary } from '../src/library/library';
import { foundIn, foundInFile } from '../src/library/structures';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structureDoc } from '../src/sheet/structure-doc';
import { ACS_1996 } from '../src/style';
import { respond } from '../src/worker/chem-respond';

let R: RDKitModule;
beforeAll(async () => { R = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<RDKitModule>)(); }, 60000);
afterEach(() => vi.useRealTimers());

type Read = { smiles: string; formula: string; mw: number; error?: string };
const read = (mbs: string[]): Read[] => (mbs.length ? (respond(R, { type: 'analyze', id: 1, mols: mbs.map((molblock) => ({ molblock, map: [] })) } as never) as unknown as { results: Read[] }).results : []);

describe('Check Library ▸ a repeat group in the file of a compound marked racemic in the library', () => {
  /** CH3–CH(OH)–[CH2]3–CH3 with a wedge to its OH; `marked`: its stereocenter in an AND group. `diol`: the next carbon with an OH and a wedge too, in the same group ('both') or in none. */
  const hexanol = (marked: boolean, diol?: 'both' | 'one'): Doc => {
    const d = new Doc();
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0), o = d.addAtom(0, -14.4, 8), a = d.addAtom(-12.5, 7.2), b = d.addAtom(12.5, 7.2), e = d.addAtom(25, 0);
      d.addBond(c.id, o.id, 1, 'wedge'); d.addBond(c.id, a.id); d.addBond(c.id, b.id); d.addBond(b.id, e.id);
      if (marked) d.updateAtom(c.id, { enhStereo: { type: 'and', group: 1 } });
      if (diol) {
        const o2 = d.addAtom(-12.5, 21.6, 8), m = d.addAtom(-25, 0);
        d.addBond(a.id, o2.id, 1, 'wedge'); d.addBond(a.id, m.id);
        if (diol === 'both') d.updateAtom(a.id, { enhStereo: { type: 'and', group: 1 } });
      }
      const [l, r] = bracketsAround({ x1: 6.5, y1: 0, x2: 18.5, y2: 14 }, 'square');
      d.addShape(l); d.addShape({ ...r, repeat: '3' });
    });
    return d;
  };
  const PATH = 'C:\\Work\\scheme.cdxml';
  const check = async (marked: boolean, diol = false, silent = 0, unread = false) => {
    const d = hexanol(marked, diol ? 'both' : undefined), file = hexanol(diol, diol ? 'one' : undefined), c = d.contents();
    c.shapes = [];
    // (saved by an older version: no brackets, and its SMILES without the mark)
    const bare = structureDoc({ ...c, atoms: c.atoms.map((a) => ({ ...a, enhStereo: undefined })) }, ACS_1996), mb = toMolfile(bare, foundIn(d, { kind: 'drawing' })[0].atoms).molblock, r = read([mb])[0];
    const entry = cleanCompound({ id: 'c1', smiles: r.smiles, molfile: mb, formula: r.formula, mw: r.mw, drawing: c, added: 1, modified: 1, files: [{ path: PATH, seen: 1 }] })!;
    let asked = 0;
    const deps: CheckDeps = {
      // (`silent`: which time the engine is asked gets no answer: the first is for the library's own drawing, the third for the file's structures)
      smiles: async (mbs) => (++asked === silent ? mbs.map(() => undefined) : read(mbs).map((x) => (x.error ? null : x.smiles))),
      structure: async (doc, part) => { const f = foundIn(doc, { kind: 'drawing' }).find((x) => x.atoms[0] === part.atoms[0]), x = f && read([f.molblock])[0]; return f && x ? { molfile: f.molblock, smiles: x.smiles, formula: x.formula, mw: x.mw, drawing: doc.contents() } : null; },
      file: async (path) => { if (unread) throw new Error('it is not there'); return foundInFile(new TextEncoder().encode(writeCdxml(file)), path, {} as never); },
    };
    const found = (await checkCompounds([entry], deps))!;
    if (silent) expect(found.unanswered).toEqual(['c1']);
    return found.problems.map((p) => [p.kind, p.now.formula, p.doubt]);
  };
  it('is listed with a doubt, so that the mark isn\'t taken off unasked', async () => {
    expect(await check(false)).toEqual([['repeat', 'C6H14O', undefined]]);
    expect(await check(true)).toEqual([['repeat', 'C6H14O', 'its stereochemistry is marked in the library and not in the file']]);
  });
  it('is listed with a doubt, and as unanswered, where the engine says nothing of the library\'s own drawing or of the file', async () => {
    expect(await check(true, false, 1)).toEqual([['repeat', 'C6H14O', expect.stringContaining('gave no answer for its drawing')]]);
    // (or of its file's structures, one of which has the repeat group: only the mark on its atom is known)
    for (const call of [3, 4]) expect(await check(true, false, call)).toEqual([['stereo', 'C4H10O', expect.stringContaining('gave no answer for its file')]]);
  });
  it('is listed with a doubt where its file can\'t be read, as the repeat group shows only there', async () => {
    expect(await check(true, false, 0, true)).toEqual([['stereo', 'C4H10O', 'not all of its files could be read in full']]);
  });
  it('is listed with a doubt where its mark is on two stereocenters and the file\'s on one of them', async () => {
    expect(await check(true, true)).toEqual([['repeat', 'C7H16O2', 'its stereochemistry is marked in the library and not in the file']]);
  });
});

describe('a library file with thousands of items of one ID', () => {
  it('has each written out once to compare it, however large', () => {
    const item = (i: number, notes = '') => ({ id: 'c1', name: `Compound ${i}`, smiles: 'CC', molfile: '', added: 5, modified: 5, notes });
    const n = 300, text = JSON.stringify({ version: 1, references: [], compounds: [item(0, 'x'.repeat(1000)), ...Array.from({ length: n }, (_, i) => item(i + 1))], collections: [], deleted: {} });
    const spy = vi.spyOn(JSON, 'stringify');
    try {
      expect(parseLibrary(text).compounds).toHaveLength(n + 1);
      expect(spy.mock.calls.filter(([x]) => (x as { name?: string } | null)?.name?.startsWith('Compound')).length).toBeLessThanOrEqual(n + 1);
    } finally { spy.mockRestore(); }
  });
});

describe('a recovery copy that takes longer than half a minute of a tab that is being typed in', () => {
  const tab = (token: number, copy: Copyable['copy'], more: Partial<Copyable> = {}): Copyable => ({ id: 1, name: '1.cdxml', mode: 'drawing', path: null, stamp: null, dirty: true, token, copy, ...more });
  /** Five rounds, each with the tab changed since the last and a copy of 35 s; what the store holds at the end. */
  const rounds = async (more: (k: number) => Partial<Copyable> = () => ({})) => {
    vi.useFakeTimers();
    const store = memoryStore(), r = new Recovery(store, 's'), kept: number[] = [];
    for (let k = 1; k <= 5; k++) {
      const done = r.copy([tab(k, () => new Promise((ok) => { setTimeout(() => ok({ name: '1.cdxml', data: new Uint8Array([k]) }), 35_000); }), more(k))]).catch(() => 0);
      await vi.advanceTimersByTimeAsync(40_000);
      await done;
      const got = await store.get('recovery/s/tab-1.cdxml');
      kept.push(got ? got[0] : 0);
    }
    return kept;
  };
  it('is kept when it is done, and the tab copied again after it', async () => {
    expect(await rounds()).toEqual([0, 1, 2, 3, 4]);
  });
  it('but not once the tab was saved since', async () => {
    expect(await rounds((k) => ({ path: 'a.cdxml', stamp: { modified: k, size: 1 } }))).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('a figure flipped in Word that the command line writes to another file', () => {
  it('stays where it was, on the slide', async () => {
    const make = (figureTransform?: Drawing['figureTransform']): Drawing => {
      const doc = new Doc();
      doc.bulk(() => { const a = doc.addAtom(100, 100), b = doc.addAtom(112.5, 107.2), o = doc.addAtom(125, 100, 8); doc.addBond(a.id, b.id); doc.addBond(b.id, o.id); });
      return { name: 'a', doc, figureTransform };
    };
    const box = (d: Drawing) => { const b = d.doc.bounds()!; return [b.x1, b.y1].map((v) => Math.round(v * 10) / 10); };
    for (const flip of [{ flipH: true }, { flipV: true }]) {
      expect(box(asWordShows(make(flip))), JSON.stringify(flip)).toEqual(box(make()));
      const { data, notes } = await writeDrawing(make(flip), 'pptx');
      expect(notes.join()).not.toContain('off the');
      expect(strFromU8(unzipSync(data as Uint8Array)['ppt/slides/slide1.xml'])).not.toMatch(/<a:off x="-/);
    }
  }, 30000);
});
