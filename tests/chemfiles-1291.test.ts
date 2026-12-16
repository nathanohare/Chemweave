// @vitest-environment jsdom
// Chemistry file formats (CDXML, molfile): η³ chains with O, S or N ends, unlabelled tin, bonds made
// dative, isotopes in contracted labels, repeat-group patterns, curved no-go arrows and arrows made
// plain. Structures and files are made up here in code.
// Chemistry: formate is HCO2⁻ (IUPAC, Nomenclature of Inorganic Chemistry, 2005, IR-8 and Table IX),
// so CpFe(η³-O2CH) is C6H6FeO2 with no H on either O. Stannane is SnH4 and methylstannane CH3SnH3,
// tin(IV) with four bonds (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 10),
// so the formulas are H4Sn and CH6Sn. Ammonia borane is H3N→BH3 (PubChem, ammonia borane),
// three H on the N and on the B. The 1-azaallyl anion CH2–CH–N is C2H4N⁻ (ethanimine, CH3CH=NH, PubChem,
// ethanimine, C2H5N, less one H), so (η³-1-azaallyl)PdCl is C2H4ClNPd. CD3 is a trideuteriomethyl, its
// three H of mass number 2 (IUPAC Red Book, 2005: D is ²H).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile, addMolfile } from '../src/io/chem-formats';
import { formulaFromJson } from '../src/chem/formula';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { bracketsAround } from '../src/objects';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (mb: string) => {
  const m = RDKit.get_mol(mb);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
const charges = (mb: string): number[] => {
  const m = RDKit.get_mol(mb);
  try { return (JSON.parse(m.get_json()).molecules[0].atoms as { chg?: number }[]).map((a) => a.chg ?? 0).filter((c) => c).sort(); } finally { m.delete(); }
};
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const nodeOf = (xml: string, z: number) => [...parse(xml).getElementsByTagName('n')].find((n) => n.getAttribute('Element') === String(z))!;
const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

describe('an η³ carboxylate saved to CDXML', () => {
  it('writes each O of CpFe(η³-O2CH) with no hydrogen, as the molfile has it', () => {
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      const L = d.style.bondLength;
      const r = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id; });
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % 5], 1.5, 'solid', { circle: true }));
      bondHapto(d, fe, r);
      const o1 = d.addAtom(-14, -30, 8).id, c = d.addAtom(0, -38).id, o2 = d.addAtom(14, -30, 8).id;
      d.addBond(o1, c, 1);
      d.addBond(c, o2, 1);
      bondHapto(d, fe, [o1, c, o2]);
    });
    const os = [...parse(writeCdxml(d)).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8');
    expect(os.map((n) => [n.getAttribute('NumHydrogens'), n.textContent])).toEqual([['0', 'O'], ['0', 'O']]);
    expect(formulaOf(writeMolFile(d).text)).toBe('C6H6FeO2');
  });
});

describe('an unlabelled tin saved to a molfile', () => {
  it('keeps the hydrogens the app gives it: SnH4 and CH3SnH3, not SnH2 and CH3SnH', () => {
    for (const [n, want] of [[0, 'H4Sn'], [1, 'CH6Sn']] as const) {
      const d = new Doc();
      d.edit('a', () => { const sn = d.addAtom(0, 0, 50).id; for (let i = 0; i < n; i++) d.addBond(d.addAtom(20, 10).id, sn, 1); });
      expect([formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)]).toEqual([want, want]);
    }
  });
});

describe('an η³ chain with an N end saved to a molfile and opened again', () => {
  it('opens the 1-azaallyl with its CH2 end a plain carbon, as the anion on Pd⁺', () => {
    const d = new Doc();
    d.edit('a', () => {
      const pd = d.addAtom(0, 20, 46).id;
      d.addBond(pd, d.addAtom(-30, 20, 17).id, 1);
      const c = [d.addAtom(-20, -10).id, d.addAtom(0, -20).id, d.addAtom(20, -10, 7).id];
      d.addBond(c[0], c[1], 1);
      d.addBond(c[1], c[2], 1);
      bondHapto(d, pd, c);
    });
    const e = new Doc();
    e.edit('Paste', () => { addMolfile(e, writeMolFile(d).text, 0, 0, { fromFile: true }); });
    expect([...e.atoms.values()].filter((a) => a.z === 6 || a.z === 7).map((a) => a.label ?? null)).toEqual([null, null, null]);
    const again = toMolfile(e, e.atoms.keys()).molblock;
    expect(formulaOf(again)).toBe('C2H4ClNPd');
    expect(charges(again)).toEqual([-1, 1]);
  });
});

describe('a bond made dative in a CDXML file', () => {
  it('saves the new hydrogen counts of both atoms (H3N→BH3)', () => {
    const d = new Doc();
    d.edit('a', () => { d.addBond(d.addAtom(0, 0, 7).id, d.addAtom(14.4, 0, 5).id, 1); });
    const back = readCdxml(writeCdxml(d)).doc;
    expect(nodeOf(writeCdxml(back), 7).getAttribute('NumHydrogens')).toBe('2');
    const [bid] = [...back.bonds.keys()];
    back.edit('Dative', () => back.updateBond(bid, { display: 'dative' }));
    const out = writeCdxml(back);
    expect([nodeOf(out, 7).getAttribute('NumHydrogens'), nodeOf(out, 5).getAttribute('NumHydrogens')]).toEqual(['3', '3']);
  });
});

describe('a contracted CD3 label saved to CDXML', () => {
  it('gives the inner hydrogens their mass number', () => {
    const d = new Doc();
    d.edit('a', () => { const c = d.addAtom(0, 0).id; d.addBond(c, d.addAtom(14.4, 0, 6, { label: 'CD3' }).id, 1); });
    const inner = [...parse(writeCdxml(d)).getElementsByTagName('fragment')].find((f) => f.parentElement?.nodeName === 'n')!;
    const hs = [...inner.getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '1');
    expect(hs.map((n) => n.getAttribute('Isotope'))).toEqual(['2', '2', '2']);
  });
});

describe('a repeat group edited in a CDXML file', () => {
  it('keeps the file\'s head-to-head pattern and flip type', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: 'n' });
    });
    const xml = writeCdxml(doc).replace('<bracketedgroup ', '<bracketedgroup PolymerRepeatPattern="HeadToHead" PolymerFlipType="Flip" ');
    const back = readCdxml(xml).doc;
    const br = [...back.shapes.values()].find((s) => s.repeat)!;
    back.edit('Repeat', () => back.updateShape(br.id, { repeat: 'm' }));
    const g = parse(writeCdxml(back)).getElementsByTagName('bracketedgroup')[0];
    expect([g.getAttribute('SRULabel'), g.getAttribute('PolymerRepeatPattern'), g.getAttribute('PolymerFlipType')]).toEqual(['m', 'HeadToHead', 'Flip']);
  });
});

describe('an S-shaped arrow saved to CDXML', () => {
  it('keeps its no-go hash and its dipole stroke', () => {
    for (const p of [{ noGo: true, noGoKind: 'hash' }, { noGo: true }, { dipole: true }] as Partial<Arrow>[]) {
      const d = new Doc();
      d.edit('a', () => d.addArrow({ ...ARROW, tail: { x: 0, y: 0 }, head: { x: 100, y: 0 }, bez: [{ x: 0.25, y: 0.8 }, { x: 0.75, y: -0.8 }], ...p }));
      const xml = writeCdxml(d);
      expect(xml).toMatch(/<curve /);
      const [r] = [...readCdxml(xml).doc.arrows.values()];
      expect([r.noGo, r.noGoKind ?? null, r.dipole ?? false]).toEqual([!!p.noGo, p.noGoKind ?? null, !!p.dipole]);
    }
  });
});

describe('a reaction arrow made plain in a CDXML file', () => {
  it('loses its reaction step, so it opens as a plain arrow', () => {
    const d = new Doc();
    d.edit('a', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id, 1);
      d.addBond(d.addAtom(100, 0).id, d.addAtom(114.4, 0).id, 1);
      d.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } });
    });
    const xml = writeCdxml(d);
    expect(xml).toMatch(/<step /);
    const back = readCdxml(xml).doc;
    const [r] = [...back.arrows.values()];
    back.edit('Arrow Type', () => back.updateArrow(r.id, { kind: 'plain' }));
    const out = writeCdxml(back);
    expect(out).not.toMatch(/<step /);
    expect(out).not.toMatch(/<scheme /);
    const [again] = [...readCdxml(out).doc.arrows.values()];
    expect([again.kind, again.step ?? null]).toEqual(['plain', null]);
  });
});
