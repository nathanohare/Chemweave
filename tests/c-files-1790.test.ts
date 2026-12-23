// @vitest-environment jsdom
// Small losses in chemistry files (coordinators #1790): hydrogens on aluminum and gallium, typed
// superoxide and ozonide, a radical anion no program can read, the brackets of repeat groups beside
// or inside one another, a counterion in a polymer's brackets, a curved arrow's head, the bond looks
// of a CML file and a singlet carbene in a 3-D molfile.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { bracketsAround } from '../src/objects';
import { expandNumbered, leftUnitsProblem, repeatGroups } from '../src/chem/polymer';
import { toMolfile } from '../src/chem/molfile';
import { readScene, sceneToDoc, writeMolFile, writeSdfFile } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { writeCml } from '../src/io/cml';
import { flatten3D } from '../src/io/molfile-3d';
import { respond } from '../src/worker/chem-respond';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const smiles = (mb: string): string => {
  const m = RDKit.get_mol(mb);
  try { return m.get_smiles() as string; } finally { m.delete(); }
};
const smilesOf = (doc: Doc) => smiles(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const reopened = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;

type At = number | [number, Partial<Atom>];
/** A chain of atoms 20 apart, with pairs of brackets round atoms `from` to `to`, each with its label. */
function chain(atoms: At[], brackets: [from: number, to: number, label: string][] = []): Doc {
  const doc = new Doc();
  doc.edit('draw', () => {
    const ids = atoms.map((a, i) => (typeof a === 'number' ? doc.addAtom(100 + i * 20, 100, a) : doc.addAtom(100 + i * 20, 100, a[0], a[1])).id);
    ids.forEach((id, i) => { if (i) doc.addBond(ids[i - 1], id, 1); });
    brackets.forEach(([from, to, repeat], k) => {
      const half = 10 + 4 * (to - from);
      const [l, r] = bracketsAround({ x1: 90 + from * 20, y1: 100 - half, x2: 110 + to * 20, y2: 100 + half }, 'square');
      doc.addShape({ ...l, bracketPair: k + 1 });
      doc.addShape({ ...r, bracketPair: k + 1, repeat });
    });
  });
  return doc;
}

describe('labels in a CDXML file', () => {
  // (no source needed: the hydrogens are the ones the label gives)
  it.each([
    ['AlH2', 13, 0, '[CH3][AlH2]'], ['AlH3', 13, -1, '[CH3][AlH3-]'], ['GaH2', 31, 0, '[CH3][GaH2]'], ['InH3', 49, -1, '[CH3][InH3-]'],
  ] as const)('CH3-%s (%i, charge %i) keeps its hydrogens', (label, z, charge, want) => {
    const doc = chain([6, [z, { label, charge }]]);
    expect(smilesOf(doc)).toBe(want);
    const back = reopened(doc);
    expect(smilesOf(back)).toBe(want);
    expect([...back.atoms.values()][1].label).toBe(label);
  });

  it('an element with no hydrogens written stays plain', () => {
    const back = readCdxml(writeCdxml(chain([6, 13, 6]))).doc;
    expect([...back.atoms.values()].map((a) => a.label)).toEqual([null, null, null]);
  });

  // (superoxide, typed with its 2 lowered as O2- is oxide (the maintainer, 2026-12-23), and ozonide: IUPAC Red Book 2005, table IX, O2 with charge 1−, dioxide(1−), and O3 with charge 1−, trioxide(1−))
  it.each([['O₂-', 8, 2, '[O][O-]'], ['O3-', 8, 3, '[O]O[O-]'], ['N2-', 7, 2, '[N]=[N-]']] as const)('typed %s (element %i) is written as its %i atoms, one with the charge', (label, z, n, want) => {
    const xml = writeCdxml(chain([[z, { label }]]));
    const inner = [...xml.matchAll(/<n [^>]*>/g)].map((m) => m[0]).filter((t) => t.includes(` Element="${z}"`));
    expect(inner.length).toBe(n);
    expect(inner.filter((t) => t.includes('Charge="-1"')).length).toBe(1);
    expect(inner.filter((t) => t.includes('Radical="Doublet"')).length).toBe(1);
    expect(smilesOf(readCdxml(xml).doc)).toBe(want);
  });

  // (no source needed: the charge is the one drawn)
  it.each(['Cl2', 'Br2', 'I2', 'F2'])('%s with its − in a symbol beside it does not come back neutral', (label) => {
    const back = reopened(chain([[17, { label, charge: -1, hideCharge: true }]]));
    expect([...back.atoms.values()].map((a) => [a.label, a.charge])).toEqual([[label, -1]]);
    expect(back.captions.size).toBe(0);
  });
  it('a name no program can read, with no charge, is a text box as before', () => {
    expect(reopened(chain([[17, { label: 'Xyz' }]])).captions.size).toBe(1);
  });
});

/** Each bracket's place along the chain, in bonds from the first atom. */
const places = (doc: Doc, bond: number) => {
  const x0 = Math.min(...[...doc.atoms.values()].map((a) => a.x));
  return [...doc.shapes.values()].map((s) => [s.repeat ?? '', Math.round(((s.x1 - x0) / bond) * 100) / 100]);
};
/** What each S-group's brackets are round in a molfile: the atoms (counted from 1) between its two SDI lines. */
function between(mol: string): Map<string, number[]> {
  const lines = mol.split('\n');
  const xs = lines.slice(4, 4 + Number(lines[3].slice(0, 3))).map((l) => Number(l.slice(0, 10)));
  const out = new Map<string, number[]>(), at = new Map<string, number[]>();
  for (const l of lines) if (l.startsWith('M  SDI')) { const s = l.slice(6, 10).trim(); at.set(s, [...(at.get(s) ?? []), Number(l.slice(13, 23))]); }
  for (const l of lines) if (l.startsWith('M  SMT')) { const [a, b] = at.get(l.slice(6, 10).trim())!; out.set(l.slice(11).trim(), xs.flatMap((x, i) => (x > Math.min(a, b) && x < Math.max(a, b) ? [i + 1] : []))); }
  return out;
}

// (no source needed: the brackets are the ones drawn)
describe('repeat groups side by side or inside one another, in MOL and SD files', () => {
  const beside: [string, Doc][] = [
    ['n before 3', chain([6, 6, 7, 6, 6, 6, 6], [[1, 2, 'n'], [4, 5, '3']])],
    ['3 before n', chain([6, 6, 6, 6, 8, 6, 6], [[1, 2, '3'], [4, 5, 'n']])],
    ['3 next to 4 next to n', chain([6, 6, 6, 8, 6, 7, 9], [[1, 2, '3'], [3, 4, '4'], [5, 5, 'n']])],
  ];
  it.each(beside)('%s: each pair of brackets is round its own atoms in the file', (_, doc) => {
    const got = between(writeMolFile(doc).text);
    for (const g of repeatGroups(doc)) expect(got.get(g.text)!.slice(0, g.inner.length), g.text).toEqual(g.inner.map((id) => [...doc.atoms.keys()].indexOf(id) + 1));
  });
  const round = chain([6, 8, 6, 6, 7, 6], [[1, 4, 'n'], [2, 3, '3']]);
  it('n round 3: its brackets are round every copy', () => {
    expect(between(writeMolFile(round).text).get('n')).toEqual([2, 3, 4, 5, 7, 8, 9, 10]);
  });
  it.each([...beside, ['n round 3', round] as [string, Doc]])('%s: read back where they were drawn', (_, doc) => {
    for (const [format, text] of [['mol', writeMolFile(doc).text], ['sdf', writeSdfFile(doc).text]] as const) {
      const read = sceneToDoc(readScene(format, text)!, ACS_1996, null, { fromFile: true }).doc;
      expect(places(read, ACS_1996.bondLength)).toEqual(places(doc, 20));
      expect(repeatGroups(read).map((g) => [g.text, g.inner.length])).toEqual(repeatGroups(doc).map((g) => [g.text, g.inner.length]));
    }
  });
  it('a branch that leaves past the ends of the brackets: they still go with their own atoms', () => {
    const doc = chain([6, 6, 6, 6, 6, 6, 6], [[3, 3, '3'], [2, 4, 'n']]);
    doc.edit('branch', () => { const c = doc.addAtom(140, 60, 6); doc.addBond([...doc.atoms.keys()][2], c.id, 1); });
    for (const [format, text] of [['mol', writeMolFile(doc).text], ['sdf', writeSdfFile(doc).text]] as const) {
      const read = sceneToDoc(readScene(format, text)!, ACS_1996, null, { fromFile: true }).doc;
      expect(repeatGroups(read).map((g) => [g.text, g.inner.length])).toEqual([['3', 1], ['n', 3]]);
    }
  });
  it('a pair drawn as one shape round one atom, beside a 2: read back round its own atom', () => {
    const doc = chain([6, 7, 6, 9, 6], [[3, 3, '2']]);
    doc.edit('one', () => { doc.addShape({ kind: 'bracket', bracket: 'square', x1: 130, y1: 90, x2: 130, y2: 110, pair: true, repeat: 'n' }); });
    const inner = (d: Doc) => repeatGroups(d).map((g) => [g.text, g.inner.map((id) => d.atoms.get(id)!.z)]);
    expect(inner(doc)).toEqual([['2', [9]], ['n', [7]]]);
    const read = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, ACS_1996, null, { fromFile: true }).doc;
    expect(inner(read)).toEqual(inner(doc));
  });
  it('a file saved before, its brackets left where they were drawn, still reads right', () => {
    const doc = beside[0][1];
    // (the brackets as they were written: at the drawn places, 7.6389 to 10.4167 for the n)
    const now = writeMolFile(doc).text;
    const old = now.replace('M  SDI   1  4    2.0833', 'M  SDI   1  4    7.6389').replace('    2.0833   -', '    7.6389   -').replace('M  SDI   1  4    4.8611', 'M  SDI   1  4   10.4167').replace('    4.8611   -', '   10.4167   -');
    expect(old).not.toBe(now);
    const read = sceneToDoc(readScene('mol', old)!, ACS_1996, null, { fromFile: true }).doc;
    expect(repeatGroups(read).map((g) => [g.text, g.inner.length])).toEqual([['n', 2], ['3', 2]]);
    expect(places(read, ACS_1996.bondLength)).toEqual(places(doc, 20));
  });

  it('a 2 inside a 3 is written in full, and the save says its brackets are left out', () => {
    const doc = chain([6, 6, 6, 6, 6], [[1, 3, '3'], [2, 2, '2']]);
    const want = /^2 numbered repeat groups, one inside another, drawn out in full without their brackets and numbers \(a CDXML file keeps them\)$/;
    expect(writeMolFile(doc).notes).toEqual([expect.stringMatching(want)]);
    expect(writeSdfFile(doc).notes).toEqual([expect.stringMatching(want)]);
  });
  it('an n inside a 3 is said to be left out, and not to be kept by a MOL file', () => {
    const doc = chain([6, 6, 6, 6, 6, 6], [[1, 4, '3'], [2, 3, 'n']]);
    for (const { notes } of [writeMolFile(doc), writeSdfFile(doc)]) {
      expect(notes!.join(' ')).toMatch(/1 repeat unit .*without its brackets and label .*a CDXML file keeps it/);
      expect(notes!.join(' ')).not.toMatch(/MOL/);
    }
  });
  it('groups side by side are kept, with no note', () => {
    expect(writeMolFile(beside[0][1]).notes).toEqual([]);
  });
});

describe('a counterion drawn inside a polymer\'s brackets', () => {
  const doc = chain([6, 6, [7, { label: 'NH2', charge: 1 }], 6], [[1, 2, 'n']]);
  let chloride = 0;
  doc.edit('ion', () => { chloride = doc.addAtom(130, 106, 17, { charge: -1 }).id; });
  // (no source needed: chloride is an ion of its own, with no bond to the chain)
  it('is weighed as the ion it is, not refused as a unit that can\'t be cut out', () => {
    const groups = repeatGroups(doc);
    expect(groups[0].inner).toContain(chloride);
    const ion = new Set([chloride]);
    expect(leftUnitsProblem(groups, groups, ion, false)).toBeNull();
    // the chain is the polymer still
    const rest = new Set([...doc.atoms.keys()].filter((id) => id !== chloride));
    expect(leftUnitsProblem(groups, groups, rest, false)).not.toBeNull();
  });
  it('and a numbered group round one is still told', () => {
    const three = chain([6, 6, [7, { label: 'NH2', charge: 1 }], 6], [[1, 2, '3']]);
    let ion = 0;
    three.edit('ion', () => { ion = three.addAtom(130, 106, 17, { charge: -1 }).id; });
    const groups = repeatGroups(three);
    expect(leftUnitsProblem(groups, groups, new Set([ion]), false)).not.toBeNull();
    expect(expandNumbered(three, [ion], groups)).toBeNull();
  });
});

// (the CDX file format's ArrowheadCenterSize: ChemDraw draws a missing one as 87.5% of the head)
describe('a curved arrow from a ChemDraw file', () => {
  const curve = (extra: string) => `<?xml version="1.0"?><CDXML BondLength="14.4" LineWidth="0.6"><page id="1"><curve id="2" CurveType="8" ${extra}CurvePoints="10 10 10 10 20 0 40 0 50 10 50 10"/></page></CDXML>`;
  const center = (xml: string) => [...readCdxml(xml).doc.arrows.values()][0].headCenter;
  it('with no notch given has the 7/8 a straight arrow has', () => {
    expect(center(curve(''))).toBe(0.875);
    expect(center(curve('ArrowheadCenterSize="500" HeadSize="1000" '))).toBe(0.5);
  });
  it('keeps it when saved and opened again', () => {
    expect(center(writeCdxml(readCdxml(curve('')).doc))).toBe(0.875);
  });
});

describe('a Chem4Word CML file opened with File ▸ Open', () => {
  const open = (doc: Doc) => sceneToDoc(readScene('cml', writeCml(doc.contents(), 'g'))!, ACS_1996, null, { fromFile: true }).doc;
  it.each(['bold', 'dash', 'hash', 'hollowWedge', 'dative', 'ionic', 'hydrogen'] as const)('keeps a %s bond', (display) => {
    const doc = chain([6, 7]);
    doc.edit('look', () => { doc.updateBond([...doc.bonds.keys()][0], { display }); });
    expect([...open(doc).bonds.values()].map((b) => b.display)).toEqual([display]);
  });
  it.each([[0.5, 'solid'], [0.5, 'dash'], [4, 'solid'], [1.5, 'solid'], [3, 'solid']] as const)('keeps a bond of order %f drawn %s, and the structure', (order, display) => {
    const doc = order === 4 ? chain([75, 75]) : chain([6, 6, 7]);
    doc.edit('order', () => { doc.updateBond([...doc.bonds.keys()][0], { order, display }); });
    const back = open(doc), first = [...back.bonds.values()][0];
    expect([first.order, first.display]).toEqual([order, display]);
    expect(smilesOf(back)).toBe(smilesOf(doc));
  });
  it('reads a partial bond of another program as dashed', () => {
    const doc = chain([6, 7]);
    doc.edit('order', () => { doc.updateBond([...doc.bonds.keys()][0], { order: 0.5 }); });
    const text = writeCml(doc.contents(), 'g').replace(/ c4w:display="\w+"/g, '');
    expect([...sceneToDoc(readScene('cml', text)!, ACS_1996, null, { fromFile: true }).doc.bonds.values()].map((b) => [b.order, b.display])).toEqual([[0.5, 'dash']]);
  });
  it('keeps the mark of a group placed on a chair with no face given', () => {
    const doc = chain([6, 8]);
    doc.edit('face', () => { doc.updateBond([...doc.bonds.keys()][0], { faceGuessed: true }); });
    expect([...open(doc).bonds.values()][0].faceGuessed).toBe(true);
  });
  it('leaves a plain bond plain', () => {
    expect([...open(chain([6, 8])).bonds.values()].map((b) => [b.display, b.faceGuessed])).toEqual([['solid', undefined]]);
  });
});

describe('a singlet carbene copied from 3-D Model', () => {
  const engine = { flatten3D: async (molblock: string) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock }) as { molblock: string | null }).molblock };
  /** (CH3)2C: in space, its hydrogens drawn, with the radical `rad` on its middle atom (CTfile Formats, M  RAD: 1 singlet, 3 triplet). */
  const model = (rad: number) => ['carbene', '  Chemweav          3D', '', '  9  8  0  0  0  0  0  0  0  0999 V2000',
    ...([['H', 2, 0, -1], ['C', 1.4, 0.3, 0.2], ['C', 0, 0, 0], ['C', -1.4, 0.3, 0.2], ['H', 1.8, 1, 1], ['H', 1.8, -1, 0.4], ['H', -1.8, 1, 1], ['H', -1.8, -1, 0.4], ['H', -2, 0, -1]] as const)
      .map(([s, x, y, z]) => `${[x, y, z].map((v) => v.toFixed(4).padStart(10)).join('')} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...[[2, 3], [3, 4], [1, 2], [2, 5], [2, 6], [4, 7], [4, 8], [4, 9]].map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`),
    `M  RAD  1   3   ${rad}`, 'M  END', ''].join('\n');
  it.each([[1, 'singlet'], [3, 'triplet']] as const)('with M  RAD %i is pasted as a %s', async (rad, spin) => {
    const flat = await flatten3D(model(rad), engine);
    expect(flat.flattened).toBe(true);
    const doc = sceneToDoc(readScene('mol', flat.molblock)!, ACS_1996, null, { fromFile: true }).doc;
    expect([...doc.atoms.values()].map((a) => a.radical).filter(Boolean)).toEqual([spin]);
  });
});
