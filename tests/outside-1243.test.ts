// @vitest-environment jsdom
//
// Outside review of the numbered repeat group fixes (Chemweave #1243):
// - a group drawn out keeps the stereo of what is beyond it: the copies are laid out toward the far
//   bracket and the rest of the structure beyond it moves along with them (in the drawn-out copy
//   only), so a double bond or a stereocentre there keeps its sense; the kept molfile reads back as
//   drawn;
// - a polymer's n or a count too large to draw out, round a numbered group that is drawn out, keeps
//   its brackets in the kept molfile (a structural repeat unit with every atom it holds), so no
//   formula, weight or SMILES of one unit is given for it.
//
// Sources: (E)-oct-2-ene, SMILES CCCCC/C=C/C (PubChem CID 5364448); (Z)-oct-2-ene, SMILES
// CCCCC/C=C\C (PubChem CID 5356796); n-octane, SMILES CCCCCCCC (PubChem CID 356); n-butane, SMILES CCCC (PubChem CID 7843);
// n-tetradecane, SMILES CCCCCCCCCCCCCC (PubChem CID 12389); (R)-octan-2-ol, SMILES
// CCCCCC[C@@H](C)O (PubChem CID 80080).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { numberedLeft, repeatGroups } from '../src/chem/polymer';
import { smilesMolfile } from '../src/chem/molfile';
import { addMolfile, drawingMolfileToKeep, engineMolfileOf, keptMolfileDoc, keptNumberedLeft, molfileToSave } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlMolfile, loadCdxmlReader, readCdxml } from '../src/si/ms-read';
import { drawingStructures } from '../src/si/si-import-structures';
import { foundIn } from '../src/library/structures';
import { INDEX_VERSION, parseIndex } from '../src/library/file-index';
import { REPEAT_ATOM_CAP } from '../src/chem/polymer';
import { speciesMolfiles } from '../src/chem/molfile';
import { stoichRows } from '../src/chem/stoich-rows';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { saltMolfile } from '../src/library/structures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); await loadCdxmlReader(); }, 30000);
const smilesOfMol = (mb: string) => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };
const canonical = (smi: string) => smilesOfMol(smi);

/** A zig-zag chain of `n` carbons (all trans), bonds single except `double` (by the first atom's index). */
function chain(doc: Doc, n: number, double: number[] = []): number[] {
  const a = Array.from({ length: n }, (_, i) => doc.addAtom(300 + i * 12.47, i % 2 ? 92.8 : 100));
  for (let i = 0; i < n - 1; i++) doc.addBond(a[i].id, a[i + 1].id, double.includes(i) ? 2 : 1);
  return a.map((x) => x.id);
}

/** Brackets round atoms `from`..`to` of the chain (by index), the label on the right one (or the left one). */
function bracket(doc: Doc, from: number, to: number, label: string, labelLeft = false, pad = 5) {
  const [l, r] = bracketsAround({ x1: 300 + from * 12.47 - pad, y1: 84 - pad, x2: 300 + to * 12.47 + pad, y2: 108 + pad }, 'square');
  doc.addShape(labelLeft ? { ...l, repeat: label } : l);
  doc.addShape(labelLeft ? r : { ...r, repeat: label });
}

/** CH3–CH=CH–[CH2]4–CH3 drawn all trans: (E)-oct-2-ene. */
function octene(labelLeft: boolean): Doc {
  const doc = new Doc();
  doc.edit('d', () => { chain(doc, 5, [1]); bracket(doc, 3, 3, '4', labelLeft); });
  return doc;
}

/** CH3–[CH2–[CH2]2–CH2]`outer`–CH3: a numbered group of 2 inside brackets labelled `outer`. */
function nested(outer: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => { chain(doc, 6); bracket(doc, 2, 3, '2', false, 3); bracket(doc, 1, 4, outer, false, 8); });
  return doc;
}

describe('a numbered repeat group drawn out keeps the stereo beyond it', () => {
  for (const labelLeft of [false, true]) {
    it(`CH3-CH=CH-[CH2]4-CH3 drawn trans is (E)-oct-2-ene, not (Z) (label on the ${labelLeft ? 'left' : 'right'} bracket)`, () => {
      const doc = octene(labelLeft);
      // (E)-oct-2-ene: PubChem CID 5364448, CCCCC/C=C/C
      const e = canonical('CCCCC/C=C/C');
      expect(e).not.toBe(canonical('CCCCC/C=C\\C'));
      expect(smilesOfMol(smilesMolfile(doc, doc.atoms.keys()).molblock)).toBe(e);
      // the kept molfile (SI structure.mol, the library's) holds the (E) isomer, reads back as drawn
      // and is weighed as the (E) isomer again
      const kept = drawingMolfileToKeep(doc);
      expect(smilesOfMol(kept)).toBe(e);
      const back = keptMolfileDoc(kept, ACS_1996)!;
      expect(back.atoms.size).toBe(5);
      const was = [...doc.atoms.values()].map((a) => [a.x, a.y]);
      const now = [...back.atoms.values()].map((a) => [a.x, a.y]);
      // (the same places as drawn, as the picture is laid out from the file: one offset for all)
      const dx = now[0][0] - was[0][0], dy = now[0][1] - was[0][1];
      now.forEach(([x, y], i) => { expect(x - dx).toBeCloseTo(was[i][0], 1); expect(y - dy).toBeCloseTo(was[i][1], 1); });
      expect(repeatGroups(back).map((g) => g.text)).toEqual(['4']);
      expect(smilesOfMol(engineMolfileOf(kept, ACS_1996))).toBe(e);
    });
  }
});

describe('a stereocenter beside a numbered group drawn out keeps its configuration', () => {
  for (const labelLeft of [false, true]) {
    it(`CH3-CH(OH)-[CH2]5-CH3 with the OH wedged up is (R)-octan-2-ol (label on the ${labelLeft ? 'left' : 'right'} bracket)`, () => {
      const doc = new Doc();
      doc.edit('d', () => {
        const ids = chain(doc, 4);
        const o = doc.addAtom(312.47, 78.4, 8);
        doc.addBond(ids[1], o.id, 1, 'wedge');
        bracket(doc, 2, 2, '5', labelLeft);
      });
      // (R)-octan-2-ol: PubChem CID 80080, CCCCCC[C@@H](C)O (O up toward the reader, C3 lower right,
      // C1 lower left: O, C3, C1 clockwise with the H away, R)
      const r = canonical('CCCCCC[C@@H](C)O');
      expect(smilesOfMol(smilesMolfile(doc, doc.atoms.keys()).molblock)).toBe(r);
      const kept = drawingMolfileToKeep(doc);
      expect(smilesOfMol(kept)).toBe(r);
      expect(smilesOfMol(engineMolfileOf(kept, ACS_1996))).toBe(r);
    });
  }
});

describe('brackets round a numbered group drawn out are kept', () => {
  it('a count too large round a group of 2: kept as a structural repeat unit, so no formula or weight is given', () => {
    const doc = nested('1000');
    expect(numberedLeft(doc, [...doc.atoms.keys()])).toBe(true);
    const kept = drawingMolfileToKeep(doc);
    expect(kept).toMatch(/SRU/);
    expect(repeatGroups(keptMolfileDoc(kept, ACS_1996)!).map((g) => g.text).sort()).toEqual(['1000', '2']);
    expect(keptNumberedLeft(kept, ACS_1996)).toBe(true);
  });

  it('a polymer\'s n round a group of 2 keeps its brackets, holding every atom of its unit', () => {
    const doc = nested('n');
    const kept = drawingMolfileToKeep(doc);
    expect(repeatGroups(keptMolfileDoc(kept, ACS_1996)!).map((g) => g.text).sort()).toEqual(['2', 'n']);
    // the structural repeat unit holds the unit's own two carbons and the inner group's four
    const lines = kept.split('\n');
    const sty = lines.find((l) => l.startsWith('M  STY') && / SRU/.test(l))!;
    const idx = /(\d+) SRU/.exec(sty)![1];
    const atoms = lines.filter((l) => l.startsWith('M  SAL') && Number(l.slice(7, 10)) === Number(idx)).reduce((t, l) => t + Number(l.slice(10, 13)), 0);
    expect(atoms).toBe(6);
  });

  it('a count drawn out round a group of 2 is still drawn out whole: CH3-[CH2-[CH2]2-CH2]2-CH3 is n-tetradecane', () => {
    const doc = nested('2');
    // n-tetradecane: PubChem CID 12389 (C14: two units of six carbons and the two CH3)
    expect(smilesOfMol(smilesMolfile(doc, doc.atoms.keys()).molblock)).toBe('CCCCCCCCCCCCCC');
  });
});

describe('an SI import from a CDXML or Word drawing keeps the repeat brackets', () => {
  /** CH3–[CH2–CH2]3–CH3: n-octane. */
  function octane(): Doc {
    const doc = new Doc();
    doc.edit('d', () => { chain(doc, 4); bracket(doc, 1, 2, '3'); });
    return doc;
  }

  it('a structure of a drawing (SI import) is n-octane, not n-butane', () => {
    const cdxml = writeCdxml(octane(), { name: 'Test.cdxml' });
    const [s] = drawingStructures(cdxml, { molfileOf: (x) => cdxmlMolfile(x) });
    // n-octane: PubChem CID 356
    expect(smilesOfMol(s.molblock)).toBe('CCCCCCCC');
  });

  it('a CDXML file read for the SI (scheme labels and structures) reads n-octane', async () => {
    const cdxml = writeCdxml(octane(), { name: 'Test.cdxml' });
    const seen: string[] = [];
    await readCdxml('Test.cdxml', new TextEncoder().encode(cdxml), async (mb) => { seen.push(smilesOfMol(mb)); return null; });
    // n-octane: PubChem CID 356
    expect(seen).toEqual(['CCCCCCCC']);
  });
});

describe('Find in Files: a numbered group too large to draw out is no hit', () => {
  it('a structure with one is not indexed as one unit of it; one drawn out is the whole molecule', () => {
    const big = new Doc();
    big.edit('d', () => { chain(big, 4); bracket(big, 1, 2, String(REPEAT_ATOM_CAP)); });
    expect(foundIn(big, { kind: 'drawing' })).toEqual([]);
    const small = new Doc();
    small.edit('d', () => { chain(small, 4); bracket(small, 1, 2, '3'); });
    const [f] = foundIn(small, { kind: 'drawing' });
    // n-octane: PubChem CID 356
    expect(smilesOfMol(f.molblock)).toBe('CCCCCCCC');
    // (files indexed before are read again)
    // (9 since a polymer is kept as one, 10 since a flipped figure is read as it is shown, 11 since slides go by their own numbers, 12 since a structure keeps which isomer it is)
    expect(INDEX_VERSION).toBe(12);
    // (an index of an earlier version is dropped, so each file in it is read again)
    expect(Object.keys(parseIndex(JSON.stringify({ version: 6, files: { '/Example Lab/a.cdxml': { size: 10, modified: 1, read: 1, structures: [] } } })).files)).toEqual([]);
    expect(Object.keys(parseIndex(JSON.stringify({ version: 12, files: { '/Example Lab/a.cdxml': { size: 10, modified: 1, read: 1, structures: [] } } })).files)).toEqual(['/Example Lab/a.cdxml']);
  });
});

describe('reaction species draw numbered repeat groups out', () => {
  const octane = () => { const d = new Doc(); d.edit('d', () => { chain(d, 4); bracket(d, 1, 2, '3'); }); return d; };
  const huge = () => { const d = new Doc(); d.edit('d', () => { chain(d, 4); bracket(d, 1, 2, String(REPEAT_ATOM_CAP)); }); return d; };

  it('Copy As Reaction SMILES and the Assistant\'s steps: a species CH3-[CH2CH2]3-CH3 is n-octane; one too large to draw out is said', () => {
    for (const smiles of [true, false]) {
      const d = octane();
      const { engine } = speciesMolfiles(d, new Set(d.atoms.keys()), '', { smiles });
      // n-octane: PubChem CID 356
      expect(smilesOfMol(engine.molblock)).toBe('CCCCCCCC');
      expect(engine.repeatLeft).toBeFalsy();
    }
    const big = huge();
    expect(speciesMolfiles(big, new Set(big.atoms.keys()), '', { smiles: true }).engine.repeatLeft).toBe(true);
  });

  it('Stoichiometry Table: weighed as n-octane; one too large to draw out has no formula or weight (typed by hand)', async () => {
    const seen: string[] = [];
    const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((m) => { seen.push(smilesOfMol(m.molblock)); return { formula: 'X', mw: 1 }; }) });
    const d = octane();
    const rows = await stoichRows(d, [{ role: 'Starting material', atoms: [...d.atoms.keys()], species: [] }], analyze);
    // n-octane: PubChem CID 356
    expect(seen).toEqual(['CCCCCCCC']);
    expect(rows[0].generic).toBeFalsy();
    const big = huge();
    const [row] = await stoichRows(big, [{ role: 'Starting material', atoms: [...big.atoms.keys()], species: [] }], analyze);
    expect(row.generic).toBe(true);
    expect(row.mw).toBeUndefined();
    expect(row.name).toMatch(/repeat group that can't be drawn out/);
  });
});

describe('Save As MOL, Copy as Molfile Text and Batch Convert keep repeat groups', () => {
  it('CH3-[CH2CH2]3-CH3 is written as n-octane with its brackets, and a molfile of this program\'s opened and written again is still n-octane', () => {
    const d = new Doc();
    d.edit('d', () => { chain(d, 4); bracket(d, 1, 2, '3'); });
    const saved = molfileToSave(d, [...d.atoms.keys()]).molblock;
    // n-octane: PubChem CID 356
    expect(smilesOfMol(saved)).toBe('CCCCCCCC');
    expect(saved).toMatch(/MUL/);
    // opened here (as drawn: four carbons and the brackets) and written again, as Batch Convert does
    const opened = new Doc();
    opened.bulk(() => addMolfile(opened, saved, 0, 0));
    expect(opened.atoms.size).toBe(4);
    expect(repeatGroups(opened).map((g) => g.text)).toEqual(['3']);
    expect(smilesOfMol(molfileToSave(opened, [...opened.atoms.keys()]).molblock)).toBe('CCCCCCCC');
  });

  it('a drawing with no repeat group is written as before', () => {
    const d = new Doc();
    d.edit('d', () => { chain(d, 4); });
    // n-butane: PubChem CID 7843
    expect(smilesOfMol(molfileToSave(d, [...d.atoms.keys()]).molblock)).toBe('CCCC');
  });
});

describe('a damaged multiple group in a molfile of this program\'s', () => {
  it('one naming an atom twice is read as written, every atom kept, and opening it does not fail', () => {
    const d = new Doc();
    d.edit('d', () => { chain(d, 4); bracket(d, 1, 2, '3'); });
    const saved = molfileToSave(d, [...d.atoms.keys()]).molblock;
    const sal = saved.split('\n').find((l) => l.startsWith('M  SAL'))!;
    const n = sal.slice(10).trim().split(/\s+/).slice(1);
    // (the first copy's two atoms named as the shown unit's again)
    const bad = saved.replace(sal, `M  SAL   1  6${[n[0], n[1], n[0], n[1], n[4], n[5]].map((k) => k.padStart(4)).join('')}`);
    const opened = new Doc();
    expect(() => opened.bulk(() => addMolfile(opened, bad, 0, 0))).not.toThrow();
    expect(opened.atoms.size).toBe(8);
  });
});

describe('Compound Library: a Rac flag is kept for a structure with a numbered repeat group', () => {
  it('the molfile weighed for the library\'s SMILES keeps the racemic group (V3000 STERAC1)', () => {
    const d = new Doc();
    d.edit('d', () => {
      const ids = chain(d, 6);
      const o = d.addAtom(300 + 4 * 12.47, 78, 8);
      d.addBond(ids[4], o.id, 1, 'hashWedge');
      bracket(d, 1, 1, '3');
      addChiralFlag(d, [...ids, o.id], 'Racemic');
    });
    const part = { atoms: [...d.atoms.keys()], ions: [] };
    // (as without the repeat group: a racemate, not one enantiomer)
    expect(saltMolfile(d, part)).toMatch(/STERAC1/);
  });
});

describe('the app\'s paths give no one unit\'s SMILES, InChIKey or name for a group that can\'t be drawn out', () => {
  it('Compound Library, Find in Files selection, Knowledge Base, SI facts, Name from PubChem, Copy As Reaction and Structure to Name', () => {
    // main.ts runs the whole app when imported: what these paths do is read from its source
    const src = (f: string) => readFileSync(join(__dirname, '..', 'src', ...f.split('/')), 'utf8').replace(/\r\n/g, '\n');
    const main = src('main.ts');
    const body = (start: string, end: string, text = main) => { const i = text.indexOf(start); expect(i, start).toBeGreaterThan(-1); return text.slice(i, text.indexOf(end, i)); };
    // the library's entry: no SMILES (by which it would be taken for one unit's compound)
    expect(body('async function structuresFor(', '\n}\n')).toMatch(/smiles: left\[i\] \? '' : r\.smiles/);
    // Add Selected, Find in Files' and the Knowledge Base's selected structure: said, not searched for
    expect(body('async function selectedForLibrary(', '\n}\n')).toMatch(/withSmiles\(await structuresFor/);
    expect(body('function withSmiles(', '\n}\n')).toMatch(/REPEAT_LEFT_SMILES/);
    expect(body('smiles: async (c, on) => {', 'group: () =>')).toMatch(/got\.some\(\(g\) => !g\.smiles\)\) return REPEAT_LEFT_SMILES/);
    // SI facts: no InChIKey or pieces (Name from PubChem, the checks)
    expect(body('const siFactsOf = async', '\n};\n')).toMatch(/keptNumberedLeft\(mols\[i\], style\) \? \{ info: null, generic: f\.generic, pieces: \[\],[^}]*error: NUMBERED_LEFT_NOTE \}/);
    expect(body('private async nameFromPubChem(', 'lookupName(', src('ui/si-mode.ts'))).toMatch(/!facts\.inchikey && !facts\.info && facts\.error/);
    // Copy As Reaction SMILES or RXN: refused, with the reason
    expect(body('async function copyReaction(', 'const deep')).toMatch(/r\.repeatLeft[\s\S]*REPEAT_LEFT_SMILES/);
    expect(body('async function stepSpecies(', 'at.push(rows.length)')).toMatch(/engine\.repeatLeft\) \{ rows\.push\(\{ role: w\.role, name, atoms: w\.atoms, repeatLeft: true \}\); continue; \}/);
    // Structure to Name: a count changed while the name is worked out gets no name
    expect(body('async function structureToName(', 'for (const f of frags)')).toMatch(/const sigOf = [^\n]*repeatGroups\(doc\)[^\n]*g\.text/);
  });
});
