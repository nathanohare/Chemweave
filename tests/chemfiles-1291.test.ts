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
// three H of mass number 2 (IUPAC Red Book, 2005: D is ²H). Stannocene is Sn(C5H5)2, C10H10Sn, tin(II)
// with two η⁵-Cp and no hydrogen on the tin (PubChem, stannocene; Greenwood and Earnshaw, ch. 10.3).
// Phosphine borane is H3P→BH3 (PubChem, phosphine borane): three H on the P; PH2–BH2 drawn with a
// single bond has two on each (P and B trivalent). Dithioformate is HCS2⁻ (as formate, IUPAC Red
// Book IR-8), so CpFe(η³-S2CH) is C6H6FeS2. An O with one single bond and nothing else is OH (O
// divalent, IUPAC Gold Book, valence); an S, P or O between two such O, drawn with single bonds and
// with no room for a double bond (S and O divalent, P trivalent with its methyl), leaves each O an OH.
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
import { implicitHydrogens } from '../src/chem/elements';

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

/** CpFe with a three-atom chain of the given elements bonded η³ to the Fe through its middle (single bonds), and the chain's atom ids. */
const ironWithChain = (zs: [number, number, number], o: { charge?: number; methyl?: boolean; hapto?: boolean } = {}) => {
  const d = new Doc();
  let chain: number[] = [], fe = 0;
  d.edit('a', () => {
    fe = d.addAtom(0, 0, 26).id;
    const L = d.style.bondLength;
    const r = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id; });
    r.forEach((a, i) => d.addBond(a, r[(i + 1) % 5], 1.5, 'solid', { circle: true }));
    bondHapto(d, fe, r);
    chain = [d.addAtom(-14, -30, zs[0]).id, d.addAtom(0, -38, zs[1], o.charge ? { charge: o.charge } : {}).id, d.addAtom(14, -30, zs[2]).id];
    d.addBond(chain[0], chain[1], 1);
    d.addBond(chain[1], chain[2], 1);
    if (o.methyl) d.addBond(chain[1], d.addAtom(0, -52).id, 1);
    if (o.hapto !== false) bondHapto(d, fe, chain);
  });
  return { d, chain, fe };
};
const hOf = (d: Doc, id: number) => { const a = d.atoms.get(id)!; return implicitHydrogens(a.z, d.valenceSum(id), a.charge); };

describe('an η³ carboxylate\'s carbon', () => {
  it('has one hydrogen, as formate\'s, drawn O–C–O with single bonds', () => {
    const { d, chain } = ironWithChain([8, 6, 8]);
    expect(chain.map((id) => hOf(d, id))).toEqual([0, 1, 0]);
    expect(formulaOf(writeMolFile(d).text)).toBe('C6H6FeO2');
  });
});

describe('an η³ chain whose O ends the molfile writer leaves as drawn', () => {
  it('keeps each O an OH on the canvas and in CDXML: O–S–O, O–P(CH3)–O, O–O–O, a charged middle', () => {
    for (const [zs, o] of [[[8, 16, 8], {}], [[8, 15, 8], { methyl: true }], [[8, 8, 8], {}], [[8, 7, 8], { charge: 1 }]] as const) {
      const { d, chain } = ironWithChain(zs as unknown as [number, number, number], o);
      expect([hOf(d, chain[0]), hOf(d, chain[2])]).toEqual([1, 1]);
      const os = [...parse(writeCdxml(d)).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8' && n.getAttribute('NumHydrogens') !== null);
      expect(os.filter((n) => n.getAttribute('NumHydrogens') === '1')).toHaveLength(2);
    }
  });
});

describe('an unlabelled tin with hapto bonds saved to a molfile', () => {
  it('leaves stannocene\'s tin to the engine: C10H10Sn', () => {
    const d = new Doc();
    d.edit('a', () => {
      const sn = d.addAtom(0, 0, 50).id;
      const L = d.style.bondLength;
      for (const dy of [-30, 30]) {
        const r = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy).id; });
        r.forEach((a, i) => d.addBond(a, r[(i + 1) % 5], 1.5, 'solid', { circle: true }));
        bondHapto(d, sn, r);
      }
    });
    expect([formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)]).toEqual(['C10H10Sn', 'C10H10Sn']);
  });
});

describe('a hapto bond added to or taken off a chain in a CDXML file', () => {
  it('saves each O of the chain again with its new hydrogens', () => {
    // added: the O–C–O was drawn beside the Fe, then bonded η³ to it
    const { d } = ironWithChain([8, 6, 8], { hapto: false });
    const back = readCdxml(writeCdxml(d)).doc;
    const os = () => [...back.atoms.values()].filter((a) => a.z === 8).map((a) => a.id);
    const feB = [...back.atoms.values()].find((a) => a.z === 26)!.id;
    const cB = [...back.atoms.values()].find((a) => a.z === 6 && (back.adj.get(a.id) ?? []).every((bid) => { const b = back.bonds.get(bid)!; return back.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!.z === 8; }))!.id;
    expect([...parse(writeCdxml(back)).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8').map((n) => n.getAttribute('NumHydrogens'))).toEqual(['1', '1']);
    back.edit('Hapto', () => { bondHapto(back, feB, [os()[0], cB, os()[1]]); });
    const added = writeCdxml(back);
    expect([...parse(added).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8').map((n) => n.getAttribute('NumHydrogens'))).toEqual(['0', '0']);
    // taken off again, in the file saved with it
    const again = readCdxml(added).doc;
    const centre = [...again.atoms.values()].find((a) => a.multi?.length === 3)!;
    again.edit('Delete', () => again.removeAtom(centre.id));
    expect([...parse(writeCdxml(again)).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8').map((n) => n.getAttribute('NumHydrogens'))).toEqual(['1', '1']);
  });
});

describe('an η³ chain with an O, S or P end saved to a molfile and opened again', () => {
  it('opens formate, dithioformate and a 1-phosphaallyl with their atoms plain', () => {
    for (const [zs, want] of [[[8, 6, 8], 'C6H6FeO2'], [[16, 6, 16], 'C6H6FeS2'], [[6, 6, 15], null]] as const) {
      const { d } = ironWithChain(zs as unknown as [number, number, number]);
      const e = new Doc();
      e.edit('Paste', () => { addMolfile(e, writeMolFile(d).text, 0, 0, { fromFile: true }); });
      expect([...e.atoms.values()].filter((a) => !a.multi && a.z !== 26).map((a) => a.label ?? null).filter(Boolean)).toEqual([]);
      const before = formulaOf(toMolfile(d, d.atoms.keys()).molblock);
      if (want) expect(before).toBe(want);
      expect(formulaOf(toMolfile(e, e.atoms.keys()).molblock)).toBe(before);
    }
  });
});

describe('a bond made dative, or plain again, in a CDXML file', () => {
  it('saves the new hydrogen counts of a P→B bond and of an N→B bond made single again', () => {
    const d = new Doc();
    d.edit('a', () => { d.addBond(d.addAtom(0, 0, 15).id, d.addAtom(14.4, 0, 5).id, 1); });
    const back = readCdxml(writeCdxml(d)).doc;
    expect(nodeOf(writeCdxml(back), 15).getAttribute('NumHydrogens')).toBe('2');
    const [bid] = [...back.bonds.keys()];
    back.edit('Dative', () => back.updateBond(bid, { display: 'dative' }));
    expect(nodeOf(writeCdxml(back), 15).getAttribute('NumHydrogens')).toBe('3');
    const n = new Doc();
    n.edit('a', () => { n.addBond(n.addAtom(0, 0, 7).id, n.addAtom(14.4, 0, 5).id, 1, 'solid', { display: 'dative' }); });
    const nb = readCdxml(writeCdxml(n)).doc;
    expect(nodeOf(writeCdxml(nb), 7).getAttribute('NumHydrogens')).toBe('3');
    const [nbid] = [...nb.bonds.keys()];
    nb.edit('Single', () => nb.updateBond(nbid, { display: undefined }));
    expect(nodeOf(writeCdxml(nb), 7).getAttribute('NumHydrogens')).toBe('2');
  });
});

/** A row: a structure, an arrow, a structure, an arrow, a structure; the CDXML with both arrows in one step. */
const twoArrowsOneStep = () => {
  const d = new Doc();
  d.edit('a', () => {
    for (const x of [0, 100, 200]) d.addBond(d.addAtom(x, 0).id, d.addAtom(x + 14.4, 0).id, 1);
    d.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } });
    d.addArrow({ ...ARROW, tail: { x: 130, y: 0 }, head: { x: 180, y: 0 } });
  });
  const doc = parse(writeCdxml(d));
  const steps = [...doc.getElementsByTagName('step')];
  expect(steps).toHaveLength(2);
  const ids = steps.map((st) => st.getAttribute('ReactionStepArrows'));
  steps[0].setAttribute('ReactionStepArrows', ids.join(' '));
  steps[1].parentNode!.removeChild(steps[1]);
  return { xml: new XMLSerializer().serializeToString(doc), ids: ids as string[] };
};
const stepArrows = (xml: string) => [...parse(xml).getElementsByTagName('step')].map((st) => st.getAttribute('ReactionStepArrows'));

describe('one arrow of a step with two arrows made plain in a CDXML file', () => {
  it('keeps the step for the other arrow, whichever is made plain', () => {
    for (const which of [0, 1]) {
      const { xml, ids } = twoArrowsOneStep();
      const back = readCdxml(xml).doc;
      const arrows = [...back.arrows.values()].sort((p, q) => p.tail.x - q.tail.x);
      back.edit('Arrow Type', () => back.updateArrow(arrows[which].id, { kind: 'plain' }));
      const out = writeCdxml(back);
      expect(stepArrows(out)).toEqual([ids[1 - which]]);
      const again = [...readCdxml(out).doc.arrows.values()].sort((p, q) => p.tail.x - q.tail.x);
      expect([!!again[which].step, !!again[1 - which].step]).toEqual([false, true]);
    }
  });
});

describe('a reaction arrow put in a chart in a CDXML file', () => {
  it('loses its reaction step', () => {
    const d = new Doc();
    d.edit('a', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id, 1);
      d.addBond(d.addAtom(100, 0).id, d.addAtom(114.4, 0).id, 1);
      d.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } });
    });
    const back = readCdxml(writeCdxml(d)).doc;
    const [r] = [...back.arrows.values()];
    back.edit('Chart', () => back.addShape({ kind: 'rect', x1: 20, y1: -20, x2: 90, y2: 20, energy: {} as never, frame: { atoms: [], captions: [], arrows: [r.id], shapes: [], padX: 4, padY: 4, fit: false } } as never));
    expect(writeCdxml(back)).not.toMatch(/<step /);
  });
});

describe('a file\'s step on an arrow that is no reaction arrow', () => {
  it('is left as the file has it when the drawing is saved', () => {
    const d = new Doc();
    d.edit('a', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id, 1);
      d.addBond(d.addAtom(100, 0).id, d.addAtom(114.4, 0).id, 1);
      d.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } });
      d.addArrow({ ...ARROW, headStyle: 'none', tail: { x: 30, y: 40 }, head: { x: 80, y: 40 } });
    });
    const doc = parse(writeCdxml(d));
    const line = [...doc.getElementsByTagName('arrow')].find((e) => e.getAttribute('ArrowheadHead') === null && e.getAttribute('ArrowheadType') === null) ?? [...doc.getElementsByTagName('arrow')][1];
    const [st] = [...doc.getElementsByTagName('step')];
    st.setAttribute('ReactionStepArrows', line.getAttribute('id')!);
    const back = readCdxml(new XMLSerializer().serializeToString(doc)).doc;
    const plain = [...back.arrows.values()].find((a) => a.headStyle === 'none')!;
    expect(plain.step).toBeTruthy();
    back.edit('Move', () => back.updateAtom([...back.atoms.keys()][0], { x: -5 }));
    expect(stepArrows(writeCdxml(back))).toContain(line.getAttribute('id'));
  });
});

describe('a plain arrow made a reaction arrow in a CDXML file', () => {
  it('gets a reaction step', () => {
    const d = new Doc();
    d.edit('a', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id, 1);
      d.addBond(d.addAtom(100, 0).id, d.addAtom(114.4, 0).id, 1);
      d.addArrow({ ...ARROW, kind: 'plain', tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } });
    });
    const xml = writeCdxml(d);
    expect(xml).not.toMatch(/<step /);
    const back = readCdxml(xml).doc;
    const [r] = [...back.arrows.values()];
    expect(r.kind).toBe('plain');
    back.edit('Arrow Type', () => back.updateArrow(r.id, { kind: 'reaction' }));
    const [again] = [...readCdxml(writeCdxml(back)).doc.arrows.values()];
    expect(again.step).toBeTruthy();
  });
});

// Outside review fixes.
// Chemistry: formamidine is HC(=NH)NH2, CH4N2 (PubChem, formamidine), so the formamidinate anion
// HC(NH)2⁻ is CH3N2⁻ and CpFe(η³-HN–CH–NH) is C5H5 + CH3N2 + Fe, C6H8FeN2, one H on each N.

describe('an η³-amidinate saved to a molfile and opened again', () => {
  it('keeps one hydrogen on each N: CpFe(η³-HN–CH–NH) stays C6H8FeN2', () => {
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      const L = d.style.bondLength;
      const r = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id; });
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % 5], 1.5, 'solid', { circle: true }));
      bondHapto(d, fe, r);
      const c = [d.addAtom(-14, -30, 7).id, d.addAtom(0, -38).id, d.addAtom(14, -30, 7).id];
      d.addBond(c[0], c[1], 1.5);
      d.addBond(c[1], c[2], 1.5);
      bondHapto(d, fe, c);
    });
    const text = writeMolFile(d).text;
    expect(formulaOf(text)).toBe('C6H8FeN2');
    const e = new Doc();
    e.edit('Paste', () => { addMolfile(e, text, 0, 0, { fromFile: true }); });
    expect(formulaOf(toMolfile(e, e.atoms.keys()).molblock)).toBe('C6H8FeN2');
  });
});

describe('another atom of an η³ chain edited in a CDXML file', () => {
  it('saves each O of the chain again with its new hydrogens when the middle carbon is charged', () => {
    const { d } = ironWithChain([8, 6, 8]);
    const back = readCdxml(writeCdxml(d)).doc;
    const c = [...back.atoms.values()].find((a) => a.z === 6 && (back.adj.get(a.id) ?? []).some((bid) => { const b = back.bonds.get(bid)!; return back.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!.z === 8; }))!;
    back.edit('Charge', () => back.updateAtom(c.id, { charge: 1 }));
    // (the canvas count: a charged middle leaves each O an OH, as the molfile writer does)
    expect([...back.atoms.values()].filter((a) => a.z === 8).map((a) => hOf(back, a.id))).toEqual([1, 1]);
    const os = [...parse(writeCdxml(back)).getElementsByTagName('n')].filter((n) => n.getAttribute('Element') === '8');
    expect(os.map((n) => n.getAttribute('NumHydrogens'))).toEqual(['1', '1']);
  });
});

/** A CDXML page: a benzene ring with a variable attachment (a Cl) over three of its atoms, drawn at the ring's middle, every ring bond with a BondCircularOrdering, and a separate ethane. */
const variableRingCdxml = () => {
  const ring = [10, 11, 12, 13, 14, 15].map((id, k) => `<n id="${id}" p="${(100 + 14.4 * Math.cos(k * Math.PI / 3)).toFixed(2)} ${(100 + 14.4 * Math.sin(k * Math.PI / 3)).toFixed(2)}"/>`).join('');
  const bonds = [0, 1, 2, 3, 4, 5].map((k) => `<b id="${20 + k}" B="${10 + k}" E="${10 + ((k + 1) % 6)}"${k % 2 ? ' Order="2"' : ''} BondCircularOrdering="0 0 0 0"/>`).join('');
  // (at the middle of the ring, not of its three atoms: its ring is the whole ring, Atom.ringOf)
  return `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1"><fragment id="2">${ring}<n id="40" p="100 100" NodeType="VariableAttachment" Attachments="10 11 12"/><n id="41" p="140 140" Element="17"><t><s>Cl</s></t></n>${bonds}<b id="30" B="40" E="41"/></fragment>`
    + '<fragment id="50"><n id="51" p="300 100"/><n id="52" p="314.4 100"/><b id="53" B="51" E="52"/></fragment></page></CDXML>';
};

describe('a variable attachment over part of a ring in a CDXML file', () => {
  it('leaves the ring\'s bonds as the file has them when something else is edited', () => {
    const back = readCdxml(variableRingCdxml()).doc;
    expect([...back.atoms.values()].some((a) => a.ringOf?.length === 6)).toBe(true);
    const eth = [...back.atoms.values()].find((a) => a.x > 250)!;
    back.edit('Move', () => back.updateAtom(eth.id, { x: eth.x + 5 }));
    const out = parse(writeCdxml(back));
    const ringBonds = [...out.getElementsByTagName('b')].filter((b) => Number(b.getAttribute('id')) >= 20 && Number(b.getAttribute('id')) <= 25);
    expect(ringBonds.map((b) => b.getAttribute('BondCircularOrdering'))).toEqual(Array(6).fill('0 0 0 0'));
  });
});

describe('a multicentre attachment that lists itself in a CDXML file', () => {
  it('saves after an edit without running out of stack', () => {
    const ring = [10, 11, 12].map((id, k) => `<n id="${id}" p="${100 + 14.4 * k} 100"/>`).join('');
    const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1"><fragment id="2">${ring}<n id="40" p="114.4 100" NodeType="MultiAttachment" Attachments="10 11 12 40"/><n id="41" p="114.4 130" Element="26"/><b id="20" B="10" E="11"/><b id="21" B="11" E="12"/><b id="30" B="40" E="41"/></fragment></page></CDXML>`;
    const back = readCdxml(xml).doc;
    const fe = [...back.atoms.values()].find((a) => a.z === 26)!;
    back.edit('Move', () => back.updateAtom(fe.id, { x: fe.x + 5 }));
    expect(() => writeCdxml(back)).not.toThrow();
  });
});

/** Two ethanes and a ChemDraw step from a line graphic arrow (an older ChemDraw's) between them; with `second`, a second step arrow, an arrow element, named by the same step. */
const graphicStepCdxml = (second: boolean) => {
  const eth = (f: number, x: number) => `<fragment id="${f}"><n id="${f + 1}" p="${x} 100"/><n id="${f + 2}" p="${x + 14.4} 100"/><b id="${f + 3}" B="${f + 1}" E="${f + 2}"/></fragment>`;
  return `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1">${eth(10, 0)}${eth(20, 100)}${second ? eth(30, 200) : ''}`
    + '<graphic id="60" GraphicType="Line" ArrowType="FullHead" BoundingBox="80 100 30 100"/>'
    + (second ? '<arrow id="61" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="180 100 0" Tail3D="130 100 0"/>' : '')
    + `<scheme id="70"><step id="71" ReactionStepArrows="60${second ? ' 61' : ''}"/></scheme></page></CDXML>`;
};

describe('a step from an older ChemDraw\'s line arrow in a CDXML file', () => {
  it('leaves with the arrow put in a chart, and stays for it when the step\'s other arrow is made plain', () => {
    const back = readCdxml(graphicStepCdxml(false)).doc;
    const [g] = [...back.arrows.values()];
    expect(g.step).toBeTruthy();
    back.edit('Chart', () => back.addShape({ kind: 'rect', x1: 20, y1: 80, x2: 90, y2: 120, energy: {} as never, frame: { atoms: [], captions: [], arrows: [g.id], shapes: [], padX: 4, padY: 4, fit: false } } as never));
    const out = writeCdxml(back);
    expect(out).toMatch(/<graphic id="60"/);
    expect(out).not.toMatch(/<step /);
    const two = readCdxml(graphicStepCdxml(true)).doc;
    const a = [...two.arrows.values()].sort((p, q) => p.tail.x - q.tail.x)[1];
    two.edit('Arrow Type', () => two.updateArrow(a.id, { kind: 'plain' }));
    expect(stepArrows(writeCdxml(two))).toEqual(['60']);
  });
});
