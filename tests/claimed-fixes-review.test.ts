// @vitest-environment jsdom
//
// Review findings on the claimed-issue fixes (batch 3). Each expected structure is a textbook
// compound with its source named beside it, never the program's own answer.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { circleRing, kekulize, ringBonds } from '../src/chem/aromatic';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { Editor, removeShapeAndCharge } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { stoichRows } from '../src/chem/stoich-rows';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml, RING_TAG } from '../src/io/cdxml';
import { inPlaceSmiles } from '../src/chem/expand';
import { bracketsAround } from '../src/objects';
import { expandNumbered, repeatGroups } from '../src/chem/polymer';
import { descriptorSig, structureSig } from '../src/editor/attached';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { bondHapto } from '../src/chem/hapto';
import { cleanUpWays } from '../src/chem/cleanup';
import { flatStandIn } from '../src/chem/ring-views';
import { buildVariant, drawCopies, genericSites } from '../src/chem/markush';
import { POINTS } from '../src/editor/arrange';
import { readSpecies } from '../src/chem/species';

/** A ring of n atoms (elements as given) with bond orders as given, round (cx, cy). */
function ring(doc: Doc, zs: number[], orders: number[], cx = 0, cy = 0): number[] {
  const n = zs.length, r = 14.4 / (2 * Math.sin(Math.PI / n));
  const ids = zs.map((z, i) => doc.addAtom(cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n), z).id);
  ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % n], orders[i]));
  return ids;
}
const orders = (doc: Doc, ids: number[]) => ringBonds(doc, ids).map((b) => doc.bonds.get(b)!.order);

describe('Remove Aromatic Circles on a ring bonded to a metal or boron', () => {
  it('takes the circle off a pyridine whose N is bonded to a metal or gives a pair to boron', () => {
    // Pyridine as a ligand gives its N lone pair to the metal (or to BF3 in pyridine–BF3) and keeps
    // its alternating double bonds: Crabtree, The Organometallic Chemistry of the Transition Metals,
    // ch. 4 (pyridine as an L ligand); Clayden, Organic Chemistry, 2nd ed., ch. 29 (pyridine N lone
    // pair in the ring plane, not part of the sextet).
    const cases: [number, BondDisplay][] = [[46, 'solid'], [46, 'dative'], [29, 'solid'], [3, 'solid'], [30, 'solid'], [5, 'dative']];
    for (const [z, display] of cases) {
      const doc = new Doc();
      const ids = doc.edit('r', () => {
        const py = ring(doc, [7, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]);
        const m = doc.addAtom(-30, 0, z).id;
        doc.addBond(m, py[0], 1, display);
        return py;
      });
      doc.edit('c', () => circleRing(doc, ids));
      expect(doc.edit('k', () => kekulize(doc, [])), `z ${z} ${display}`).toBe(1);
      expect(orders(doc, ids).filter((o) => o === 2), `z ${z} ${display}`).toHaveLength(3);
    }
  });

  it('does not give a ring atom labelled O a third bond', () => {
    // A neutral O is divalent (IUPAC Gold Book, "valence"); the six-membered aromatic ring with an
    // O is pyrylium, O⁺ (Clayden, Organic Chemistry, 2nd ed., ch. 29). A label "O" on the ring
    // atom says the same as the element.
    const doc = new Doc();
    const ids = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('l', () => doc.updateAtom(ids[0], { label: 'O' }));
    doc.edit('c', () => circleRing(doc, ids));
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(-1);
    // a furan with its O labelled still comes back with two double bonds
    const fur = new Doc();
    const f = fur.edit('r', () => ring(fur, [8, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5]));
    fur.edit('l', () => fur.updateAtom(f[0], { label: 'O' }));
    fur.edit('c', () => circleRing(fur, f));
    expect(fur.edit('k', () => kekulize(fur, []))).toBe(1);
    expect(orders(fur, f).filter((o) => o === 2)).toHaveLength(2);
  });
});

describe('electron count of labelled ligands', () => {
  it('a contracted PPh3 whose label can\'t be read counts as L by the group it keeps', () => {
    // Fe(CO)4(PPh3): Fe(0), group 8, four CO and one PPh3, each an L ligand giving 2 electrons:
    // 8 + 10 = 18 (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Table 13.1;
    // triphenylphosphine PubChem CID 11776)
    const doc = new Doc();
    const fe = doc.edit('b', () => {
      const fe = doc.addAtom(0, 0, 26).id;
      for (let k = 0; k < 4; k++) doc.addBond(fe, doc.addAtom(-5, 15 + 5 * k, 6, { label: 'CO' }).id);
      doc.addBond(fe, doc.addAtom(-20, 0, 15, { label: 'Lgx', group: 'P(c1ccccc1)(c1ccccc1)c1ccccc1' }).id);
      return fe;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([5, 0, 0, 18]);
  });

  it('a label or a ligand in a metal label that is a built-in word gives no NaN', () => {
    for (const label of ['constructor', 'toString', '__proto__', 'Pd(constructor)2']) {
      const doc = new Doc();
      const m = doc.edit('b', () => {
        if (label.startsWith('Pd')) return doc.addAtom(0, 0, 46, { label }).id;
        const m = doc.addAtom(0, 0, 46).id;
        doc.addBond(m, doc.addAtom(15, 0, 6, { label }).id);
        return m;
      });
      for (const c of countElectrons(doc, m)) for (const v of [c.l, c.x, c.z, c.electrons]) expect(Number.isNaN(v), label).toBe(false);
    }
  });
});

describe('warnings on a contracted label', () => {
  it('a contracted group whose label text can\'t be read gives no "can\'t be read" warning', () => {
    // a tert-butyl group (2-methylpropan-2-yl, PubChem CID 6386 for 2-methylpropane) contracted
    // under a label of the user's own making, bonded to a benzene carbon
    const doc = new Doc();
    const lab = doc.edit('b', () => {
      const c = doc.addAtom(0, 0).id;
      const g = doc.addAtom(15, 0, 6, { label: 'Grp', group: 'C(C)(C)C' }).id;
      doc.addBond(c, g);
      return g;
    });
    expect(atomWarnings(doc, doc.atoms.get(lab)!)).toEqual([]);
  });
});

describe('deleting a radical dot', () => {
  const editorOn = (doc: Doc) => {
    window.requestAnimationFrame = () => 0;
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    const host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    return { ed, host, place: (kind: string, id: number) => (ed as unknown as { placeSymbol(k: string, h: unknown, p: unknown): void }).placeSymbol(kind, { kind: 'atom', id }, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }) };
  };

  it('takes away the radical the dot gave its atom, in one undo step', () => {
    // the ethyl radical, CH3CH2• (one electron on the CH2: Clayden, Organic Chemistry, 2nd ed., ch. 37)
    const doc = new Doc();
    let c = 0;
    doc.edit('Build', () => { c = doc.addAtom(100, 100).id; doc.addBond(c, doc.addAtom(114.4, 100).id); });
    const { host, place } = editorOn(doc);
    place('Electron', c);
    expect(doc.atoms.get(c)!.radical).toBe('doublet');
    const dot = [...doc.shapes.values()].find((s) => s.symbol === 'Electron')!;
    doc.edit('Delete', () => removeShapeAndCharge(doc, dot.id));
    expect(doc.atoms.get(c)!.radical).toBeFalsy();
    doc.undo();
    expect(doc.atoms.get(c)!.radical).toBe('doublet');
    expect(doc.shapes.has(dot.id)).toBe(true);
    host.remove();
  });

  it('keeps the radical while another dot or radical-ion symbol still shows it', () => {
    const doc = new Doc();
    let c = 0;
    doc.edit('Build', () => { c = doc.addAtom(100, 100).id; doc.addBond(c, doc.addAtom(114.4, 100).id); });
    const { host, place } = editorOn(doc);
    place('Electron', c);
    place('RadicalCation', c);
    const dot = [...doc.shapes.values()].find((s) => s.symbol === 'Electron')!;
    doc.edit('Delete', () => removeShapeAndCharge(doc, dot.id));
    expect(doc.atoms.get(c)!.radical).toBe('doublet');
    expect(doc.atoms.get(c)!.charge).toBe(1);
    host.remove();
  });
});

describe('text with real subscripts and superscripts', () => {
  // sulfate, SO₄²⁻ (PubChem CID 1117), typed with its 4 as a subscript and its 2− raised
  const sulfate = [{ text: 'SO' }, { text: '4', sub: true }, { text: '2−', sup: true }];

  it('a Stoichiometry Table reads a condition typed as SO₄²⁻ as sulfate', async () => {
    const doc = new Doc();
    const cap = doc.edit('c', () => doc.addCaption({ x: 0, y: 0, runs: sulfate, justify: 'left' }));
    const asked: string[] = [];
    const rows = await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], async (mols) => {
      for (const m of mols) asked.push(m.molblock);
      return { results: mols.map(() => ({ formula: 'O4S', mw: 96.06 })) };
    });
    expect(rows.map((r) => r.role)).toEqual(['Reagent']);
    expect(asked).toHaveLength(1);
    // one S and four O
    const counts = asked[0].split('\n')[3];
    expect(Number(counts.slice(0, 3))).toBe(5);
  });

  it('a CDXML round trip leaves SO₄²⁻ read as chemistry by itself, not set to Chemical by hand', () => {
    const doc = new Doc();
    doc.edit('c', () => doc.addCaption({ x: 0, y: 0, runs: sulfate, justify: 'left' }));
    const back = readCdxml(writeCdxml(doc, { name: 't' })).doc;
    const c = [...back.captions.values()][0];
    expect(c.runs.map((r) => r.text).join('')).toBe('SO42−');
    expect(c.chem).toBeUndefined();
  });
});

describe('rings over eight atoms and contracted groups with two bonds', () => {
  it('a variable attachment round a ten-membered ring from a ChemDraw file keeps its ring', () => {
    // methylcyclodecane drawn with a variable attachment round the whole ring (cyclodecane,
    // PubChem CID 9265, a ten-membered carbocycle)
    const doc = new Doc();
    doc.edit('b', () => {
      const ids = ring(doc, Array(10).fill(6), Array(10).fill(1), 100, 100);
      const v = doc.addAtom(100, 100, 0, { multi: ids.slice(), ringOf: ids.slice(), variable: true });
      doc.addBond(v.id, doc.addAtom(100, 60).id);
    });
    // as ChemDraw writes it: without this program's tag for the ring
    const xml = writeCdxml(doc, { name: 't' }).split('<objecttag').map((part, i) => (i && part.includes(`Name="${RING_TAG}"`) ? part.slice(part.indexOf('/>') + 2) : (i ? '<objecttag' + part : part))).join('');
    expect(xml.includes(RING_TAG)).toBe(false);
    const back = readCdxml(xml).doc;
    const v = [...back.atoms.values()].find((a) => a.variable)!;
    expect(v.ringOf?.length).toBe(10);
  });

  it('a contracted label with two bonds is drawn out in place from the group it keeps', () => {
    // diphenylphosphino (PPh2, from diphenylphosphine, PubChem CID 70017) contracted under a
    // label of the user's own, bonded to a palladium and to a carbon as in a chelate
    const doc = new Doc();
    const p = doc.edit('b', () => {
      const p = doc.addAtom(0, 0, 15, { label: 'Lp', group: 'P(c1ccccc1)c1ccccc1' });
      doc.addBond(p.id, doc.addAtom(-15, 0, 46).id);
      doc.addBond(p.id, doc.addAtom(15, 0).id);
      return p.id;
    });
    expect(inPlaceSmiles(doc, doc.atoms.get(p)!)).toBe('P(c1ccccc1)c1ccccc1');
  });
});

describe('a numbered repeat beside a polymer bracket', () => {
  it('the polymer unit is cut where the bonds now are after the numbered group is drawn out', () => {
    // CH3–[O]n–[CH2]3–CH3 and the same drawn the other way round: the n unit is the single O
    // (the oxy repeat unit of a polyether; IUPAC, Glossary of basic terms in polymer science,
    // Pure Appl. Chem. 1996, 68, 2287, "constitutional repeating unit")
    for (const flip of [false, true]) {
      const doc = new Doc();
      doc.edit('d', () => {
        const a = Array.from({ length: 4 }, (_, i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100, i === (flip ? 2 : 1) ? 8 : 6));
        for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
        const [l1, r1] = bracketsAround({ x1: 318, y1: 84, x2: 330, y2: 108 }, 'square');
        doc.addShape(l1);
        doc.addShape({ ...r1, repeat: flip ? '3' : 'n' });
        const [l2, r2] = bracketsAround({ x1: 331.5, y1: 84, x2: 343, y2: 108 }, 'square');
        doc.addShape(l2);
        doc.addShape({ ...r2, repeat: flip ? 'n' : '3' });
      });
      const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
      const n = x.left.find((g) => g.text === 'n')!;
      for (const c of n.crossing) {
        const b = doc.bonds.get(c.bond)!;
        const [p, q] = x.moved.get(c.bond) ?? [b.a1, b.a2];
        expect(x.doc.bondBetween(p, q), `flip ${flip}`).toBeTruthy();
        // one end is the O of the n unit
        expect([p, q].includes(n.inner[0]), `flip ${flip}`).toBe(true);
      }
    }
  });
});

describe('descriptors are worked out again when what they weigh changes', () => {
  it('a repeat count or a grouped ion\'s text changes the signature; the structure alone keeps the old one', () => {
    // CH3–[CH2CH2]3–CH3 (n-octane, PubChem CID 356) and methylammonium (PubChem CID 6364) with a
    // bromide text box grouped with it (methylamine hydrobromide)
    const doc = new Doc();
    const { atoms, rb } = doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      const rb = doc.addShape({ ...r, repeat: '3' });
      return { atoms: new Set(a.map((x) => x.id)), rb: rb.id };
    });
    const before = descriptorSig(doc, atoms), structure = structureSig(doc, atoms);
    doc.edit('n', () => doc.updateShape(rb, { repeat: '4' }));
    // (the structure's own signature can't see the count: that was why descriptors went stale)
    expect(structureSig(doc, atoms)).toBe(structure);
    expect(descriptorSig(doc, atoms)).not.toBe(before);
    doc.edit('n', () => doc.updateShape(rb, { repeat: '3' }));
    expect(descriptorSig(doc, atoms)).toBe(before);

    const salt = new Doc();
    const { n, c } = salt.edit('s', () => {
      const n = salt.addAtom(0, 0, 7, { charge: 1, grp: 1 }), me = salt.addAtom(14.4, 0, 6, { grp: 1 });
      salt.addBond(n.id, me.id);
      const c = salt.addCaption({ x: 40, y: 0, runs: [{ text: 'Br' }, { text: '−', sup: true }], justify: 'left', grp: 1 });
      return { n: n.id, c: c.id };
    });
    const f = salt.fragmentOf(n);
    const withBr = descriptorSig(salt, f);
    salt.edit('t', () => salt.updateCaption(c, { runs: [{ text: 'Cl' }, { text: '−', sup: true }] }));
    expect(descriptorSig(salt, f)).not.toBe(withBr);
    // a structure with no ions and no brackets keeps the signature it was saved with
    const plain = new Doc();
    plain.edit('p', () => { const a = plain.addAtom(0, 0), b = plain.addAtom(14.4, 0); plain.addBond(a.id, b.id); });
    const pf = new Set(plain.atoms.keys());
    expect(descriptorSig(plain, pf)).toBe(structureSig(plain, pf));
  });
});

describe('condensed labels read as the groups they stand for', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const canon = (input: string) => { const m = RDKit.get_mol(input); try { return m && m.is_valid() ? m.get_smiles() : 'INVALID'; } finally { m?.delete(); } };
  /** A methyl bonded to a label (on the left of it when `left`), as the chemistry engine reads it. */
  const methylWith = (label: string, left: boolean) => {
    const doc = new Doc();
    doc.edit('e', () => { const c = doc.addAtom(0, 0, 6); const x = doc.addAtom(left ? -14 : 14, 0, 6, { label }); doc.addBond(c.id, x.id); });
    return canon(toMolfile(doc, doc.atoms.keys()).molblock);
  };
  // [label, written on the left, the whole molecule CH3–label, its source]
  const cases: [string, boolean, string, string][] = [
    // acyl groups written on the left (#190 regression): the C=O, not an ether
    ['H3CCO', true, 'CC(C)=O', 'acetone, PubChem CID 180'],
    ['MeCO', true, 'CC(C)=O', 'acetone, PubChem CID 180'],
    ['H3CCONH', true, 'CNC(C)=O', 'N-methylacetamide, PubChem CID 31374'],
    ['H3CCOCH2', true, 'CCC(C)=O', 'butan-2-one, PubChem CID 6569'],
    ['H2NCO', true, 'CC(N)=O', 'acetamide, PubChem CID 178'],
    // an ether stays one (ethers R–O–R′: IUPAC Gold Book, "ethers")
    ['F3CO', true, 'COC(F)(F)F', 'methyl trifluoromethyl ether, an ether R–O–CF3'],
    ['H3CO', true, 'COC', 'dimethyl ether, PubChem CID 8254'],
    // formula groups after a counted atom, and nitriles and azides written from their far end
    // (azides R–N=N⁺=N⁻, isocyanates R–N=C=O and nitriles R–C≡N: IUPAC Gold Book)
    ['SO2N3', false, 'CS(=O)(=O)N=[N+]=[N-]', 'methanesulfonyl azide'],
    ['SO2NCO', false, 'CS(=O)(=O)N=C=O', 'methanesulfonyl isocyanate'],
    ['CF2CN', false, 'CC(F)(F)C#N', '2,2-difluoropropanenitrile'],
    ['CCl2CN', false, 'CC(Cl)(Cl)C#N', '2,2-dichloropropanenitrile'],
    ['NCCH2', true, 'CCC#N', 'propionitrile, PubChem CID 7854'],
    ['N3CH2', true, 'CCN=[N+]=[N-]', 'ethyl azide'],
    ['(NC)2CH', true, 'CC(C#N)C#N', 'methylmalononitrile, a 1,1-dinitrile'],
    // an ester's O written forwards on the right (O2CMe is –O–C(=O)CH3, acetoxy)
    ['O2CMe', false, 'COC(C)=O', 'methyl acetate, PubChem CID 6584'],
    ['O2CCH3', false, 'COC(C)=O', 'methyl acetate, PubChem CID 6584'],
    ['O2CPh', false, 'COC(=O)c1ccccc1', 'methyl benzoate, PubChem CID 7150'],
    ['O2CEt', false, 'CCC(=O)OC', 'methyl propanoate, PubChem CID 11124'],
    ['O2SMe', false, 'COS(C)=O', 'methyl methanesulfinate, a sulfinic ester R–S(=O)–OR′ (IUPAC Gold Book, "sulfinic acids")'],
    // a carboxyl written backwards still joins at its C
    ['O2C', true, 'CC(=O)O', 'acetic acid, PubChem CID 176'],
    // deuterium on the vinyl carbons, not a double bond to D (propene, PubChem CID 8252, as its 1,1,2-d3 isotopologue)
    ['CD=CD2', false, '[2H]C([2H])=C([2H])C', 'propene-1,1,2-d3'],
  ];
  for (const [label, left, smiles, source] of cases) {
    it(`${label} (${source})`, () => expect(methylWith(label, left)).toBe(canon(smiles)));
  }

  it('O2CR joins at its O, with the R on the C', () => {
    // an acyloxy group R–C(=O)–O– (IUPAC Gold Book, "acyloxy groups")
    const g = labelGraph('O2CR')!;
    expect(g.atoms[0].z).toBe(8);
    expect(g.atoms.some((a) => a.dummy)).toBe(true);
    expect(g.atoms[g.atoms.length - 1].dummy).toBe(true);
  });
});

describe('Clean Up on an ansa-metallocene', () => {
  it('keeps both rings at the ends of their hapto bonds when a bridge ties them into one piece', () => {
    // an ansa-zirconocene: Zr between two η⁵-Cp rings joined by a Me2Si bridge (Crabtree, The
    // Organometallic Chemistry of the Transition Metals, ch. 5, ansa-metallocenes); two Cl on the Zr
    const doc = new Doc();
    let zr = 0;
    const rings: number[][] = [];
    doc.edit('b', () => {
      zr = doc.addAtom(100, 100, 40).id;
      for (const cy of [60, 140]) {
        const n = 5, r = 14.4 / (2 * Math.sin(Math.PI / n));
        const cp = Array.from({ length: n }, (_, i) => doc.addAtom(100 + 1.3 * r * Math.cos((2 * Math.PI * i) / n + 0.3), cy + 0.8 * r * Math.sin((2 * Math.PI * i) / n + 0.3)).id);
        cp.forEach((id, i) => doc.addBond(id, cp[(i + 1) % n], i === 0 || i === 2 ? 2 : 1));
        bondHapto(doc, zr, cp);
        rings.push(cp);
      }
      const si = doc.addAtom(70, 100, 14).id;
      doc.addBond(si, rings[0][2]);
      doc.addBond(si, rings[1][2]);
      for (const dx of [-14, 0]) doc.addBond(si, doc.addAtom(55 + dx, 100 + (dx ? 8 : -8)).id);
      for (const dy of [-12, 12]) doc.addBond(zr, doc.addAtom(125, 100 + dy, 17).id);
    });
    const ways = cleanUpWays(doc, doc.fragmentOf(zr));
    expect(ways[0].moves.length).toBeGreaterThan(0);
    const pos = new Map([...doc.atoms.values()].map((a) => [a.id, { x: a.x, y: a.y }]));
    for (const [id, p] of ways[0].moves) pos.set(id, p);
    for (const cp of rings) {
      const centre = [...doc.atoms.values()].find((a) => a.multi && a.multi.every((m) => cp.includes(m)))!;
      const mx = cp.reduce((s, i) => s + pos.get(i)!.x, 0) / cp.length, my = cp.reduce((s, i) => s + pos.get(i)!.y, 0) / cp.length;
      expect(pos.get(centre.id)!.x).toBeCloseTo(mx, 6);
      expect(pos.get(centre.id)!.y).toBeCloseTo(my, 6);
      // and each ring's middle stays within reach of its metal (not left a structure's width away)
      expect(Math.hypot(mx - pos.get(zr)!.x, my - pos.get(zr)!.y)).toBeLessThan(4 * 14.4);
    }
  });
});

describe('live R/S on a large structure drawn flat', () => {
  it('finds no chair or boat in a lattice of about 1,800 atoms of regular hexagons, quickly', () => {
    // a honeycomb of cyclohexane rings drawn flat (regular hexagons, as rings are drawn by default)
    const doc = new Doc();
    const L = doc.style.bondLength;
    const at = new Map<string, number>();
    const get = (x: number, y: number) => { const k = `${Math.round(x * 100)},${Math.round(y * 100)}`; let id = at.get(k); if (id === undefined) { id = doc.addAtom(x, y).id; at.set(k, id); } return id; };
    doc.bulk(() => {
      for (let r = 0; r < 29; r++) for (let c = 0; c < 29; c++) {
        const cx = c * L * Math.sqrt(3) + (r % 2) * L * Math.sqrt(3) / 2, cy = r * 1.5 * L;
        const ids = Array.from({ length: 6 }, (_, k) => get(cx + L * Math.cos(Math.PI / 6 + k * Math.PI / 3), cy + L * Math.sin(Math.PI / 6 + k * Math.PI / 3)));
        ids.forEach((id, k) => { const o = ids[(k + 1) % 6]; if (!doc.bondBetween(id, o)) doc.addBond(id, o, 1); });
      }
    });
    expect(doc.atoms.size).toBeGreaterThan(1750);
    const f = new Set(doc.atoms.keys());
    expect(flatStandIn(doc, f)).toBeNull();
    // (the fastest of five: a pause of a busy machine in one of them says nothing about the code)
    const took = Array.from({ length: 5 }, () => { const t = performance.now(); flatStandIn(doc, f); return performance.now() - t; });
    // (a ring search of every bond took several times this; a look at each atom's bonds is far under it)
    expect(Math.min(...took)).toBeLessThan(10);
  });
});

describe('Expand Generic Structure: things stuck to an atom', () => {
  it('a lone pair stays stuck to its atom in a copy where an atom that gave it its direction is not there', () => {
    // anisole (methoxybenzene, PubChem CID 7519) drawn with its OMe on a variable attachment point
    // round the ring; a lone pair on the O takes its direction from that point, which the copies
    // (one for each ring position) don't have
    const doc = new Doc();
    let o = 0, p = 0;
    doc.edit('d', () => {
      const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(14 * Math.cos((i * Math.PI) / 3), 14 * Math.sin((i * Math.PI) / 3)).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6], i % 2 ? 1 : 2));
      p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2]], variable: true, ringOf: r }).id;
      o = doc.addAtom(7, 30, 8).id;
      doc.addBond(p, o);
      doc.addBond(o, doc.addAtom(21, 30).id);
      const c = { x: 7, y: 36 };
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: c.x - 1.12, y1: c.y, x2: c.x + 1.12, y2: c.y, pin: { on: 'atom', ref: [o, p], at: { x: 0.2, y: 0.2 }, hand: 1, was: c } });
    });
    const ids = [...doc.atoms.keys()];
    const sites = genericSites(doc, ids);
    const ringAtoms = (sites[0] as { ring: number[] }).ring;
    const variants = ringAtoms.slice(0, 2).map((at) => buildVariant(doc, ids, sites, [String(at)]));
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, ids, variants, { right: 40, top: 0 }, () => POINTS); });
    const pairs = [...doc.shapes.values()].filter((s) => s.symbol === 'LonePair');
    expect(made).toHaveLength(2);
    for (const atoms of made) {
      const set = new Set(atoms);
      const mine = pairs.filter((s) => s.pin && set.has(s.pin.ref[0]));
      expect(mine).toHaveLength(1);
      expect(doc.atoms.get(mine[0].pin!.ref[0])!.z).toBe(8);
      expect(mine[0].pin!.ref.every((id) => set.has(id))).toBe(true);
    }
  });
});

describe('salts written with counts', () => {
  it('a count of 0 is no salt; MgCl2 still is', () => {
    // magnesium chloride, MgCl2 (PubChem CID 5360315): one Mg2+ and two Cl−
    for (const t of ['Na0Cl0', 'Na0Cl', 'Mg0Cl2', 'MgCl0', 'Na2(SO4)0']) expect(readSpecies(t), t).toBeNull();
    const mg = readSpecies('MgCl2')!;
    expect(mg.graph.atoms.map((a) => a.z).sort((p, q) => p - q)).toEqual([12, 17, 17]);
  });
});
