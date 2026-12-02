// @vitest-environment jsdom
//
// Outside code review, batch E:
// - A label typed hydrogen first (HN, H2C) on a bonded atom is that element with the hydrogens it
//   shows, as NH and CH2 are: its valence is written (BIOVIA CTfile Formats 2020, V2000 atom block
//   vvv and V3000 VAL=) and it is no superatom group (CTfile Formats, Sgroups: SUP is for an
//   abbreviation). Methylamine's N with one hydrogen shown is the aminyl radical CH3NH, C[NH]
//   (OpenSMILES specification, Atoms: a bracket atom has exactly the hydrogens written); ethane's
//   C with two shown is the ethyl radical, [CH2]C.
// - Insert as Picture, offered after a picture's own drawing is placed, takes the drawing back
//   only while it is still the last thing done in the tab in front (main.ts runs the app when
//   imported, so placeDrawingInside is run from its source with the rest of the app stubbed).
// - A saved reaction step whose arrow has the same id as a font (fonts are numbered on their own
//   in CDXML's fonttable) is kept, not written again beside the old one each time it is saved.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { ACS_1996 } from '../src/style';

const L = ACS_1996.bondLength;
const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const smiles = (mb: string) => { const m = RDKit.get_mol(mb); try { return m ? m.get_smiles() : ''; } finally { m?.delete(); } };

describe('a label typed hydrogen first on a bonded atom (HN, H2C)', () => {
  /** A methyl bonded to an atom labelled `label`, with the element number typing the label gives it (its first element's: H for HN). */
  const methylWith = (label: string, z = 1) => {
    const d = newDoc();
    d.bulk(() => { const c = d.addAtom(0, 0); const a = d.addAtom(L, 0, z, { label }); d.addBond(c.id, a.id); });
    return d;
  };
  it('HN on a methyl is NH, written with its valence, as the label NH is', () => {
    for (const [label, z] of [['NH', 7], ['HN', 1]] as const) {
      const d = methylWith(label, z);
      expect(smiles(toMolfile(d, [...d.atoms.keys()]).molblock), label).toBe('C[NH]');
      const v3 = writeMolFile(d, '', { v3000: true }).text;
      expect(v3, label).toMatch(/^M {2}V30 2 N [-\d.]+ [-\d.]+ [-\d.]+ 0 VAL=2$/m);
      expect(smiles(v3), label).toBe('C[NH]');
      // no superatom group for a label that is one atom with its hydrogens
      expect(v3, label).not.toMatch(/SUP/);
      expect(writeMolFile(d).text, label).not.toMatch(/^M {2}STY/m);
    }
  });
  it('H2C on a methyl is CH2', () => {
    const d = methylWith('H2C');
    expect(smiles(toMolfile(d, [...d.atoms.keys()]).molblock)).toBe('[CH2]C');
    expect(writeMolFile(d, '', { v3000: true }).text).not.toMatch(/SUP/);
  });
  it('HN on its own, with no bonds, is no superatom group either', () => {
    const d = newDoc();
    d.bulk(() => { d.addAtom(0, 0, 1, { label: 'HN' }); });
    expect(writeMolFile(d, '', { v3000: true }).text).not.toMatch(/SUP/);
  });
});

describe('Insert as Picture after the drawing inside a picture is placed', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const at = main.indexOf('async function placeDrawingInside(');
  const src = main.slice(at, main.indexOf('\n}\n', at) + 2);

  /** placeDrawingInside run against a made-up history (each step an object; undo() takes the last off), the paste adding two steps. */
  async function setUp(deckLength?: number) {
    const steps: object[] = [{}];
    let contents = {};
    const doc = { get topStep() { return steps[steps.length - 1]; }, get contentsKey() { return contents; }, canUndo: () => steps.length > 0 };
    const state = { mode: 'drawing', deckLength, placed: 0, toast: null as null | (() => void) };
    const deps = {
      doc,
      drawingInPicture: () => '<CDXML/>',
      readCdxml: () => ({ doc: {} }),
      isEmpty: () => false,
      pasteFrom: async () => { steps.push({}, {}); },
      flash: (_msg: string, _ms?: number, action?: { run: () => void }) => { if (action) state.toast = action.run; },
      // (Undo acts on the tab in front: only a drawing's is this history)
      undo: () => { if (state.mode === 'drawing') steps.pop(); },
      placePicture: () => { state.placed++; },
      deckNow: () => (state.deckLength === undefined ? null : { historyLength: state.deckLength }),
      siActive: () => state.mode === 'si',
      sheetActive: () => state.mode === 'sheet',
      docActive: () => state.mode === 'document',
    };
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const fn = new Function(...Object.keys(deps), `${js}; return placeDrawingInside;`)(...Object.values(deps)) as (b: Uint8Array, m: string, at: null) => Promise<boolean>;
    expect(await fn(new Uint8Array(), 'image/png', null)).toBe(true);
    expect(steps.length).toBe(3);
    return { steps, state, swap: () => { contents = {}; } };
  }

  it('takes back the paste and places the picture while the paste is the last thing done', async () => {
    const { steps, state } = await setUp();
    state.toast!();
    expect(steps.length).toBe(1);
    expect(state.placed).toBe(1);
  });
  for (const mode of ['document', 'sheet', 'si']) {
    it(`does nothing when a ${mode} tab is in front`, async () => {
      const { steps, state } = await setUp();
      state.mode = mode;
      state.toast!();
      expect(steps.length).toBe(3);
      expect(state.placed).toBe(0);
    });
  }
  it('does nothing after another drawing tab is brought to the front', async () => {
    const { steps, state, swap } = await setUp();
    swap();
    state.toast!();
    expect(steps.length).toBe(3);
    expect(state.placed).toBe(0);
  });
  it('does nothing after a change to the presentation itself', async () => {
    const { steps, state } = await setUp(5);
    state.deckLength = 6;
    state.toast!();
    expect(steps.length).toBe(3);
    expect(state.placed).toBe(0);
  });
});

describe('a saved reaction step whose arrow has a font\'s id', () => {
  /** Ethanol, an arrow, acetaldehyde; the arrow made third, so it is saved with id 3, the font's. */
  const scheme = () => {
    const d = newDoc();
    d.bulk(() => {
      const a = d.addAtom(0, 0), b = d.addAtom(L, 0, 8);
      d.addArrow({ tail: { x: 3 * L, y: 0 }, head: { x: 5 * L, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as never);
      d.addBond(a.id, b.id);
      const c = d.addAtom(7 * L, 0), e = d.addAtom(8 * L, 0, 8);
      d.addBond(c.id, e.id, 2);
    });
    return d;
  };
  it('is kept as the one step when the file is edited and saved again', () => {
    let out = writeCdxml(scheme());
    expect(out).toMatch(/<font id="3"/);
    expect(out).toMatch(/<arrow id="3"/);
    for (let n = 0; n < 2; n++) {
      const back = readCdxml(out).doc;
      back.edit('move', () => back.moveAtoms([[...back.atoms.keys()][0]], 1, 0));
      out = writeCdxml(back);
    }
    expect(out.match(/<step /g)?.length).toBe(1);
  });
});
