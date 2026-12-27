// @vitest-environment jsdom
//
// Which structures under one compound label are different compounds: isomers with one SMILES, and salts whose ion is
// typed as text. Through the real engine. No chemistry values, only same or different: cisplatin and transplatin are
// two compounds, as are ammonium chlorides and bromides (IUPAC Red Book 2005, IR-9.3 and IR-5).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { respond } from '../src/worker/chem-respond';
import { labelClashes, pastedLabelClashes, structureKeys, wholeKey, type AnalyzeMols } from '../src/chem/compound-numbers';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const analyze: AnalyzeMols = (mols) => {
  const r = respond(RDKit, { type: 'smiles', id: 1, mols });
  if (r.type !== 'smiles') throw new Error('no SMILES');
  return Promise.resolve(r);
};

/** Platinum with these ligands to the right, below, left and above, and a label under it; `flat`: drawn so that it shows no isomer. */
const platinum = (d: Doc, ligands: string[], label: string, x = 0, flat = false) => {
  const pt = d.addAtom(x, 0, 78);
  ligands.forEach((l, i) => {
    const t = flat ? (i * 40 * Math.PI) / 180 : (i * Math.PI) / 2;
    const a = l === 'Cl' ? d.addAtom(x + 15 * Math.cos(t), 15 * Math.sin(t), 17) : d.addAtom(x + 15 * Math.cos(t), 15 * Math.sin(t), 7);
    d.addBond(pt.id, a.id);
  });
  d.addCaption({ x, y: 34, justify: 'center', runs: [{ text: label }] });
  return pt.id;
};
const cis = ['Cl', 'Cl', 'N', 'N'], trans = ['Cl', 'N', 'Cl', 'N'];
const drawing = (f: (d: Doc) => void) => { const d = new Doc(); d.edit('draw', () => f(d)); return d; };
const one = (l: string[], flat = false) => drawing((d) => { platinum(d, l, '1', 0, flat); });
/** Tetramethylammonium with its ion beside it, typed or drawn, grouped with it. */
const salt = (ion: string, drawn = false) => drawing((d) => {
  const n = d.addAtom(0, 0, 7, { charge: 1, grp: 1 });
  for (const [x, y] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) d.addBond(n.id, d.addAtom(x, y, 6, { grp: 1 }).id);
  if (drawn) d.addAtom(34, 0, ion === 'Cl' ? 17 : 35, { charge: -1, grp: 1 });
  else if (ion) d.addCaption({ x: 34, y: 4, justify: 'center', runs: [{ text: ion }, { text: '–', script: 'super' }], grp: 1 });
  d.addCaption({ x: 0, y: 34, justify: 'center', runs: [{ text: '1' }] });
});
const clash = (a: Doc, b: Doc) => pastedLabelClashes(a, b, plainMeasure(a), plainMeasure(b), analyze);

describe('One compound label on two structures', () => {
  it('has one key for a salt drawn as one structure and as its ions, also with what the drawing says of the isomer, and with an ion typed', () => {
    // (sodium, and a carboxylate with a stereo axis)
    const [na, acid, br] = ['[Na+]', 'O=C([O-])c1ccccc1-c1ccccc1', '[Br-]'], isomer = ' isomer x=R';
    const key = (...keys: string[]) => { const d = drawing((x) => { keys.forEach((_, i) => x.addAtom(i * 40, 0, 6)); }), ids = [...d.atoms.keys()]; return wholeKey(d, new Map(ids.map((id, i) => [id, keys[i]])), ids); };
    expect(key(`${na}.${acid}${isomer}`)).toBe(key(acid + isomer, na));
    expect(key(`${acid}.${na}${isomer}`)).not.toBe(key(acid, na));
    // (one key made before with an ion typed, joined again with another)
    expect(key(key(na, br)!, acid)).toBe(key(acid, br, na));
  });
  it('is a clash where they are isomers on a metal that SMILES does not tell apart', async () => {
    expect(await clash(one(cis), one(trans))).toEqual(['1']);
    expect(await clash(one(cis), one(['N', 'Cl', 'Cl', 'N']))).toEqual([]);
  });
  it('is none where one drawing does not show the isomer', async () => {
    expect(await clash(one(cis), one(cis, true))).toEqual([]);
    expect(await clash(one(cis, true), one(trans))).toEqual([]);
  });
  it('is a clash where they are salts of different ions typed as text', async () => {
    expect(await clash(salt('Cl'), salt('Br'))).toEqual(['1']);
    expect(await clash(salt('Cl'), salt('Cl'))).toEqual([]);
    // (typed here and drawn there, and left out there)
    expect(await clash(salt('Cl'), salt('Cl', true))).toEqual([]);
    expect(await clash(salt('Br'), salt('Cl', true))).toEqual(['1']);
    expect(await clash(salt('Cl'), salt(''))).toEqual([]);
  });
  it('counts a drawing that does not show the isomer with one that does', async () => {
    const d = drawing((x) => { platinum(x, cis, '1'); platinum(x, trans, '1', 200); platinum(x, cis, '1', 400, true); });
    const keys = await structureKeys(d, d.fragments(), analyze, undefined, true);
    const labels = [...d.captions.values()].map((c, i) => ({ caption: c.id, text: '1', key: keys.get(d.fragments()[i].values().next().value!) }));
    expect([...labelClashes(labels).values()]).toEqual(Array(3).fill('The label “1” is used for 2 different structures.'));
  });
  it('gives the isomers numbers of their own, and one that does not show it the first one', async () => {
    const ids: number[] = [];
    const d = drawing((x) => { ids.push(platinum(x, cis, '1'), platinum(x, trans, '1', 200), platinum(x, cis, '1', 400, true), platinum(x, trans, '1', 600)); });
    const keys = await structureKeys(d, d.fragments(), analyze), [a, b, c, e] = ids.map((i) => keys.get(i));
    expect(a).not.toBe(b);
    expect(c).toBe(a);
    expect(e).toBe(b);
  });
});
