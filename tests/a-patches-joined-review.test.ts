// @vitest-environment jsdom
// Chemistry files: findings of the review of the joined structure and file fixes. Structures are made up here in code.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { readScene, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const formula = (d: Doc): string => {
  const m = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock);
  try { return formulaFromJson(m.get_json()).formula!; } finally { m.delete(); }
};

/** ClPd with an O–C(=O)–O or C–C(=O)–C chain bonded η³ to it, its ends labeled or drawn plain. */
const chain = (z: number, labels: (string | undefined)[]): Doc => {
  const d = new Doc();
  d.bulk(() => {
    const pd = d.addAtom(0, 20, 46).id;
    d.addBond(pd, d.addAtom(-30, 20, 17).id);
    const [l, r] = labels.map((label, i) => d.addAtom(i ? 14 : -14, -10, z, label ? { label } : {}).id);
    const mid = d.addAtom(0, -18, 6).id;
    d.addBond(l, mid); d.addBond(mid, r);
    d.addBond(mid, d.addAtom(0, -33, 8).id, 2);
    bondHapto(d, pd, [l, mid, r]);
  });
  return d;
};

describe('an η³ chain O–C(=O)–O saved as CDXML and CDX', () => {
  // Carbonate is CO3²⁻ and hydrogencarbonate HCO3⁻ (IUPAC, Nomenclature of Inorganic Chemistry 2005,
  // Table IX), so on ClPd CClO3Pd and CHClO3Pd. Acetone C3H6O (PubChem CID 180) less two H on ClPd
  // is C3H4ClOPd (oxyallyl), and less one H C3H5ClOPd.
  it.each([
    [8, [undefined, 'OH'], 'CHClO3Pd'], [8, ['OH', undefined], 'CHClO3Pd'], [8, [undefined, undefined], 'CClO3Pd'],
    [6, [undefined, undefined], 'C3H4ClOPd'], [6, [undefined, 'CH3'], 'C3H5ClOPd'],
  ] as [number, (string | undefined)[], string][])('keeps the hydrogens of element %i with ends %j', (z, labels, want) => {
    const d = chain(z, labels);
    expect(formula(d)).toBe(want);
    const xml = writeCdxml(d);
    for (const text of [xml, cdxToCdxml(cdxmlToCdx(xml))]) {
      const once = readCdxml(text).doc;
      expect(formula(once)).toBe(want);
      expect(formula(readCdxml(writeCdxml(once)).doc)).toBe(want);
    }
  });

  it('opens a carbonate saved before, with OH written at both ends, as the carbonate', () => {
    const now = writeCdxml(chain(8, [undefined, undefined]));
    const ends = /(<n [^>]*Element="8"[^>]*)NumHydrogens="0"([^>]*>(?:(?!<\/n>)[\s\S])*?<s [^>]*>)O(<\/s>)/g;
    let k = 0;
    const before = now.replace(ends, (all, a: string, b: string, c: string) => (k++ < 2 ? `${a}NumHydrogens="1"${b}OH${c}` : all));
    expect(before.match(/>OH</g)?.length).toBe(2);
    expect(formula(readCdxml(before).doc)).toBe('CClO3Pd');
  });

  // Acetone C3H6O (PubChem CID 180) less two H on ClPd is C3H4ClOPd (oxyallyl)
  it('keeps the hydrogens of oxyallyl drawn with its end carbons shown', () => {
    const d = chain(6, [undefined, undefined]);
    d.bulk(() => { for (const a of d.atoms.values()) if (a.z === 6) a.showCarbon = true; });
    expect(formula(d)).toBe('C3H4ClOPd');
    const xml = writeCdxml(d);
    expect(xml.match(/NumHydrogens="2"/g)?.length).toBe(2);
    expect(formula(readCdxml(xml).doc)).toBe('C3H4ClOPd');
  });
});

/** The atom inside a label that its dative bond to the metal starts from: element and hydrogens as CDXML has them. */
const donorIn = (xml: string): [string, string | null] | null => {
  const root = new DOMParser().parseFromString(xml, 'text/xml');
  const inner = root.querySelector('n > fragment')!;
  const b = [...inner.children].filter((e) => e.nodeName === 'b').find((e) => e.getAttribute('Order') === 'dative');
  const n = b && [...inner.children].find((e) => e.getAttribute('id') === b.getAttribute('B'));
  return n ? [n.getAttribute('Element') ?? '6', n.getAttribute('NumHydrogens')] : null;
};

describe('a whole-molecule label on a metal saved as CDXML', () => {
  // Benzyl alcohol, acetone and benzyl methyl sulfide bind a metal by the lone pair of their O or S, benzylamine
  // by its N (Crabtree, The Organometallic Chemistry of the Transition Metals, section 2.2: L ligands).
  it.each([['PhCH2OH', '8', '1'], ['CH3COCH3', '8', null], ['PhCH2SMe', '16', null], ['PhCH2NH2', '7', '2'], ['H2NCH2Ph', '7', '2']] as [string, string, string | null][])('writes %s bonded by its donor atom', (label, z, h) => {
    const d = new Doc();
    d.bulk(() => { d.addBond(d.addAtom(0, 0, 78).id, d.addAtom(20, 0, 6, { label }).id); });
    const xml = writeCdxml(d);
    expect(donorIn(xml)).toEqual([z, h]);
    const back = readCdxml(xml).doc;
    expect([...back.atoms.values()].map((a) => a.label)).toContain(label);
    expect(formula(back)).toBe(formula(d));
  });
});

describe('an Abs flag beside a structure whose only R/S is inside its label', () => {
  // (a 1-chloro-1-fluoromethyl abbreviation defined by hand, its carbon the center)
  const nick = 'Xkc';
  afterEach(() => { removeNickname(nick); });
  const flags = (d: Doc) => [...d.shapes.values()].filter((s) => JSON.stringify(s).includes('Absolute')).length;
  const open = (text: string) => sceneToDoc(readScene('mol', text)!, new Doc().style).doc;
  const labeled = (d: Doc, x: number, flag: boolean) => {
    const a = d.addAtom(x, 0, 6).id, b = d.addAtom(x + 14, 0, 6, { label: nick }).id;
    d.addBond(a, b);
    if (flag) addChiralFlag(d, [a, b], 'Absolute');
  };

  it('comes back from a molfile, and is saved again', () => {
    addNicknames({ [nick]: '[C@H](F)Cl' });
    const d = new Doc();
    d.bulk(() => labeled(d, 0, true));
    const text = writeMolFile(d).text;
    expect(text.split('\n')[3].slice(12, 15).trim()).toBe('1');
    const back = open(text);
    expect([...back.atoms.values()].map((a) => a.label)).toContain(nick);
    expect(flags(back)).toBe(1);
    expect(writeMolFile(back).text.split('\n')[3].slice(12, 15).trim()).toBe('1');
  });

  it('is not made up for one saved without it', () => {
    addNicknames({ [nick]: '[C@H](F)Cl' });
    const d = new Doc();
    d.bulk(() => labeled(d, 0, false));
    expect(flags(open(writeMolFile(d).text))).toBe(0);
  });

  it('comes back beside a wedged structure with no flag', () => {
    addNicknames({ [nick]: '[C@H](F)Cl' });
    const d = new Doc();
    d.bulk(() => {
      labeled(d, 0, true);
      const c = d.addAtom(100, 0, 6).id;
      d.addBond(c, d.addAtom(100, -14, 9).id, 1, 'wedge');
      d.addBond(c, d.addAtom(88, 7, 17).id); d.addBond(c, d.addAtom(112, 7, 35).id);
    });
    const text = writeMolFile(d).text;
    const back = open(text);
    expect(flags(back)).toBe(1);
    expect(flags(open(writeMolFile(back).text))).toBe(1);
  });
});
