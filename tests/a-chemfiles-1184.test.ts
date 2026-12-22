// @vitest-environment jsdom
// Chemistry file formats, low findings (batch 1184): unlabelled tin in a molfile, a labelled atom's
// isotope and radical in CDXML, a metal's line to a later donor atom of a label in CDXML, and repeat
// groups whose bracket was reused. Structures and files are made up here in code.
// Chemistry: stannane is SnH4 and methylstannane CH3SnH3, tin(IV) with four bonds (Greenwood and
// Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 10). Hydroxymethyl is CH2OH, its carbon the
// one bonded to the structure (IUPAC, Nomenclature of Organic Chemistry, 2013, P-29.6). 2-Aminoethyl
// bonded to Pt at C and by its N's lone pair (an N,C chelate) is H2NCH2CH2–Pt, and an amine's N is a
// σ-donor that keeps its two H (Miessler, Inorganic Chemistry, 5th ed., ch. 9; Crabtree, The
// Organometallic Chemistry of the Transition Metals, ch. 2-4). A chlorocarbon's Cl binds a metal as a
// neutral L ligand (Kulawiec and Crabtree, Coord. Chem. Rev. 1990, 99, 89). cis- and
// trans-4-methylthiane 1-oxide and trans-1,2-dimethylcyclohexane, their SMILES as OpenSMILES 3.8
// writes a centre (a sulfoxide's S is one: IUPAC 2013 recommendations, P-93.5.1).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { readScene, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { bracketsAround } from '../src/objects';
import { clipboardDrawing, nativeDrawing, nativeDrawingText, OWN_FORMAT, pasteDrawing, setPasteFallback } from '../src/io/clipboard';
import { formulaFromJson } from '../src/chem/formula';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { drawnDepthWedges, stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { readCml, writeCml } from '../src/io/cml';
import { labelSpec } from '../src/chem/labels';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
/** The structure's one six-membered ring (found from an atom of this element in it), drawn as `shape`. */
function shaped(doc: Doc, shape: RingStep, element = 6): void {
  const at = [...doc.atoms.values()].find((a) => a.z === element && (element !== 6 || (doc.degree(a.id) === 3 && [...doc.adj.get(a.id)!].every((b) => doc.bonds.get(b)!.order === 1))))!.id;
  const v = viewRingOf(doc, [at]);
  if (!('ring' in v)) throw new Error(v.why);
  doc.edit('Ring', () => stepRing(doc, v.ring, shape));
}
const SYM: Record<number, string> = { 6: 'C', 8: 'O', 16: 'S' };
/**
 * What another program reads: a V2000 molfile of the drawn places, flat (BIOVIA CTfile Formats:
 * bond stereo 1 up, 6 down, from the first atom), with these wedges, read by RDKit.
 */
function outsideSmiles(atoms: { id: number; z: number; x: number; y: number }[], bonds: { a1: number; a2: number; order: number; stereo: number }[]): string {
  const idx = new Map(atoms.map((a, i) => [a.id, i + 1]));
  const lines = ['', '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const a of atoms) lines.push(`${a.x.toFixed(4).padStart(10)}${(-a.y).toFixed(4).padStart(10)}${'0.0000'.padStart(10)} ${SYM[a.z].padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  for (const b of bonds) lines.push(`${String(idx.get(b.a1)).padStart(3)}${String(idx.get(b.a2)).padStart(3)}${String(b.order).padStart(3)}${String(b.stereo).padStart(3)}`);
  lines.push('M  END');
  const m = RDKit.get_mol(lines.join('\n'));
  try { return m.get_smiles(); } finally { m.delete(); }
}
/** The drawing as another program reads it from a saved file: the drawn places and the file's wedges (drawnDepthWedges). */
function savedSmiles(doc: Doc): string {
  const w = drawnDepthWedges(doc, new Set(doc.atoms.keys()));
  return outsideSmiles([...doc.atoms.values()].map((a) => ({ id: a.id, z: a.z, x: a.x / 14.4, y: a.y / 14.4 })), [...doc.bonds.values()].map((b) => {
    const g = w.get(b.id);
    return g ? { a1: g.a1, a2: g.a2, order: b.order, stereo: g.display === 'wedge' ? 1 : 6 } : { a1: b.a1, a2: b.a2, order: b.order, stereo: b.display === 'wedge' ? 1 : b.display === 'hashWedge' ? 6 : 0 };
  }));
}
const formulaOf = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  expect(m).toBeTruthy();
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
/** The inner fragment of the first label written as a fragment, its atoms and bonds. */
const innerOf = (xml: string) => {
  const f = [...parse(xml).getElementsByTagName('fragment')].find((e) => e.parentElement?.nodeName === 'n')!;
  const ns = [...f.getElementsByTagName('n')];
  const bs = [...f.getElementsByTagName('b')];
  return { f, ns, bs, byId: new Map(ns.map((n) => [n.getAttribute('id')!, n])) };
};

describe('an unlabelled tin saved as a molfile', () => {
  it('opens again as a plain Sn, not a typed SnH4 label', () => {
    for (const bonded of [false, true]) {
      const d = new Doc();
      d.edit('d', () => {
        const sn = d.addAtom(100, 100, 50);
        if (bonded) d.addBond(d.addAtom(80, 100, 6).id, sn.id);
      });
      const back = sceneToDoc(readScene('mol', writeMolFile(d).text)!, d.style).doc;
      const sn = [...back.atoms.values()].find((a) => a.z === 50)!;
      expect(sn.label ?? null).toBeNull();
      // (and still stannane, H4Sn, or methylstannane, CH6Sn)
      expect(formulaOf(back)).toBe(bonded ? 'CH6Sn' : 'H4Sn');
    }
  });
});

describe('an unlabelled tin radical saved as a molfile', () => {
  it('keeps its hydrogens, SnH3 and CH3SnH2', () => {
    // (the stannyl radical SnH3•: Greenwood and Earnshaw, ch. 10; one H fewer for each methyl)
    for (const [bonded, formula] of [[false, 'H3Sn'], [true, 'CH5Sn']] as const) {
      const d = new Doc();
      d.edit('d', () => {
        const sn = d.addAtom(100, 100, 50, { radical: 'doublet' });
        if (bonded) d.addBond(d.addAtom(80, 100, 6).id, sn.id);
      });
      expect(formulaOf(d)).toBe(formula);
      expect(formulaOf(sceneToDoc(readScene('mol', writeMolFile(d).text)!, d.style).doc)).toBe(formula);
    }
  });
});

describe('tin saved as a CML (Chem4Word) file', () => {
  const contents = (d: Doc) => ({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] });
  it('opens again as a plain Sn, a stannyl radical too', () => {
    // (stannane SnH4, methylstannane CH3SnH3 and the stannyl radical SnH3•: Greenwood and Earnshaw, ch. 10)
    for (const [bonded, radical] of [[false, false], [true, false], [false, true]] as const) {
      const d = new Doc();
      d.edit('d', () => {
        const sn = d.addAtom(100, 100, 50, radical ? { radical: 'doublet' } : {});
        if (bonded) d.addBond(d.addAtom(80, 100, 6).id, sn.id);
      });
      const back = readCml(writeCml(contents(d), 'g'))!;
      expect(back.atoms.find((a) => a.z === 50)!.label ?? null).toBeNull();
    }
  });
  it('a tin radical read from it is saved to a molfile with its valence', () => {
    // (the stannyl radical SnH3•, and the trimethylstannyl radical (CH3)3Sn•: Greenwood and Earnshaw, ch. 10)
    for (const [methyls, formula] of [[0, 'H3Sn'], [3, 'C3H9Sn']] as const) {
      const d = new Doc();
      d.edit('d', () => {
        const sn = d.addAtom(100, 100, 50, { radical: 'doublet' });
        for (let i = 0; i < methyls; i++) d.addBond(d.addAtom(100 + 14.4 * Math.cos(i * 2.09), 100 + 14.4 * Math.sin(i * 2.09), 6).id, sn.id);
      });
      const back = new Doc();
      back.restoreContents(readCml(writeCml(contents(d), 'g'))!);
      expect(formulaOf(back)).toBe(formula);
    }
  });
  it('a typed SnH4 or SnH3 label opens again showing the same hydrogens, as a typed SiH3 or OH does', () => {
    for (const [label, bonded, z, h] of [['SnH4', false, 50, 4], ['SnH3', true, 50, 3], ['SiH3', true, 14, 3]] as const) {
      const d = new Doc();
      d.edit('d', () => {
        const x = d.addAtom(100, 100, z, { label });
        if (bonded) d.addBond(d.addAtom(80, 100, 6).id, x.id);
      });
      for (const back of [sceneToDoc(readScene('mol', writeMolFile(d).text)!, d.style).doc, (() => { const b = new Doc(); b.restoreContents(readCml(writeCml(contents(d), 'g'))!); return b; })()]) {
        const x = [...back.atoms.values()].find((a) => a.z === z)!;
        // (the label the rule shows for it: its element and as many hydrogens)
        const spec = labelSpec(x.z, x.label ?? null, x.charge, x.isotope ?? 0, back.valenceSum(x.id), back.degree(x.id))!;
        expect(x.label ? x.label : `${spec.tokens[0].text}H${spec.hCount}`).toBe(label);
      }
    }
  });
});

describe('a labelled atom with an isotope saved to CDXML', () => {
  it('puts the isotope and radical on the label\'s first inner atom', () => {
    const d = new Doc();
    d.edit('d', () => {
      const c = d.addAtom(100, 100, 6), m = d.addAtom(114.4, 100, 6, { label: 'CH2OH', isotope: 13, radical: 'doublet' });
      d.addBond(c.id, m.id);
    });
    const { ns } = innerOf(writeCdxml(d));
    const first = ns[0];
    // (the first inner atom is the CH2OH's carbon: no Element attribute, carbon)
    expect(first.getAttribute('Element')).toBeNull();
    expect(first.getAttribute('Isotope')).toBe('13');
    expect(first.getAttribute('Radical')).toBe('Doublet');
    // (the O gets neither)
    const o = ns.find((n) => n.getAttribute('Element') === '8')!;
    expect([o.getAttribute('Isotope'), o.getAttribute('Radical')]).toEqual([null, null]);
  });
});

describe('a label\'s isotope or radical changed after its CDXML file is opened', () => {
  const file = () => {
    const d = new Doc();
    d.edit('d', () => { d.addBond(d.addAtom(100, 100, 6).id, d.addAtom(114.4, 100, 6, { label: 'CH2OH', isotope: 13, radical: 'doublet' }).id); });
    return readCdxml(writeCdxml(d)).doc;
  };
  const marks = (d: Doc) => { const c = innerOf(writeCdxml(d)).ns[0]; return [c.getAttribute('Isotope'), c.getAttribute('Radical')]; };
  const label = (d: Doc) => [...d.atoms.values()].find((a) => a.label)!.id;
  it('is changed on the atom inside the label too', () => {
    expect(marks(file())).toEqual(['13', 'Doublet']);
    const iso = file();
    iso.edit('Isotope', () => iso.updateAtom(label(iso), { isotope: 0 }));
    expect(marks(iso)).toEqual([null, 'Doublet']);
    const rad = file();
    rad.edit('Radical', () => rad.updateAtom(label(rad), { radical: undefined }));
    expect(marks(rad)).toEqual(['13', null]);
    const other = file();
    other.edit('Isotope', () => other.updateAtom(label(other), { isotope: 14 }));
    expect(marks(other)).toEqual(['14', 'Doublet']);
    // (a copy written afresh, without the file it came from)
    const copy = new Doc();
    copy.restoreContents(iso.contents());
    expect(marks(copy)).toEqual([null, 'Doublet']);
  });
  it('leaves an isotope only the file\'s inner atom has, while the label is unchanged', () => {
    const d = readCdxml(writeCdxml(file()).replace(/(<n [^>]*NodeType="Fragment"[^>]*) Isotope="13"|( Isotope="13")([^>]*NodeType="Fragment")/, '$1$3')).doc;
    expect(d.atoms.get(label(d))!.isotope || 0).toBe(0);
    const copy = new Doc();
    copy.restoreContents(d.contents());
    expect(marks(copy)).toEqual(['13', 'Doublet']);
  });
});

describe('a metal\'s line to a later atom of a label saved to CDXML', () => {
  it('writes the N of a CH2CH2NH2 chelate on Pt as a dative bond from the N', () => {
    const d = new Doc();
    d.edit('d', () => {
      const pt = d.addAtom(0, 0, 78), l = d.addAtom(20, 0, 6, { label: 'CH2CH2NH2' });
      d.addBond(pt.id, l.id, 1, 'solid');
      // (the second line meets the label's N, its 7th character)
      d.addBond(pt.id, l.id, 1, 'solid', { endAttach: 6 });
    });
    const xml = writeCdxml(d);
    const { ns, bs, byId } = innerOf(xml);
    const points = ns.filter((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint').map((n) => n.getAttribute('id'));
    expect(points).toHaveLength(2);
    const toPoint = bs.filter((b) => points.includes(b.getAttribute('B')) || points.includes(b.getAttribute('E')));
    const inner = (b: Element) => byId.get(points.includes(b.getAttribute('B')) ? b.getAttribute('E')! : b.getAttribute('B')!)!;
    // one line to the first carbon, an ordinary bond; the other a dative bond from the N
    expect(toPoint.map((b) => [inner(b).getAttribute('Element'), b.getAttribute('Order')])).toEqual([[null, null], ['7', 'dative']]);
    // (both lines from the label to the Pt are kept, each its own bond, outside the label too)
    const label = [...parse(xml).getElementsByTagName('n')].find((n) => n.getAttribute('NodeType') === 'Fragment')!;
    const outer = [...label.parentElement!.children].filter((e) => e.nodeName === 'b' && [e.getAttribute('B'), e.getAttribute('E')].includes(label.getAttribute('id')));
    expect(outer).toHaveLength(2);
    expect(new Set(outer.map((b) => b.getAttribute('id'))).size).toBe(2);
  });

  it('states the hydrogens of both N of an H2NCH2CH2NH2 chelate on Pt', () => {
    // (ethylenediamine, H2NCH2CH2NH2, binds by both N, each keeping its two H: Miessler, ch. 9)
    const d = new Doc();
    d.edit('d', () => {
      const pt = d.addAtom(0, 0, 78), l = d.addAtom(20, 0, 7, { label: 'NH2CH2CH2NH2' });
      d.addBond(pt.id, l.id, 1, 'solid');
      // (the second line meets the label's last N, its 10th character)
      d.addBond(pt.id, l.id, 1, 'solid', { endAttach: 9 });
    });
    const { ns } = innerOf(writeCdxml(d));
    const nitrogens = ns.filter((n) => n.getAttribute('Element') === '7');
    expect(nitrogens.map((n) => n.getAttribute('NumHydrogens'))).toEqual(['2', '2']);
  });

  it('joins a dative bond drawn by hand to a later atom of a label to that atom', () => {
    const d = new Doc();
    d.edit('d', () => {
      const pt = d.addAtom(0, 0, 78), l = d.addAtom(20, 0, 6, { label: 'CH2CH2NH2' });
      d.addBond(pt.id, l.id, 1, 'solid');
      // (drawn with the Dative Bond tool to the label's N, its 7th character)
      d.addBond(pt.id, l.id, 1, 'dative', { endAttach: 6 });
    });
    const { ns, bs, byId } = innerOf(writeCdxml(d));
    const points = ns.filter((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint').map((n) => n.getAttribute('id'));
    const joined = points.map((p) => { const b = bs.find((x) => x.getAttribute('B') === p || x.getAttribute('E') === p)!; return byId.get(b.getAttribute('B') === p ? b.getAttribute('E')! : b.getAttribute('B')!)!.getAttribute('Element'); });
    expect(joined).toEqual([null, '7']);
    // (the N's lone pair: a dative bond from it, as the bond outside is, its two H stated; Miessler, ch. 9)
    const inner = bs.find((b) => [b.getAttribute('B'), b.getAttribute('E')].includes(points[1]))!;
    expect([inner.getAttribute('Order'), byId.get(inner.getAttribute('B')!)!.getAttribute('Element'), byId.get(inner.getAttribute('B')!)!.getAttribute('NumHydrogens')]).toEqual(['dative', '7', '2']);
  });

  it('keeps the carbonyl of C(O)P(CH3)2 when an =O is drawn at its P', () => {
    // (an acyl phosphine oxide, R–C(=O)–P(=O)(CH3)2: the C has its own =O and the P five bonds;
    // Clayden, Organic Chemistry, 2nd ed., ch. 27, phosphine oxides P(V))
    const d = new Doc();
    d.edit('d', () => {
      const c = d.addAtom(0, 0, 6), l = d.addAtom(14.4, 0, 6, { label: 'C(O)P(CH3)2' }), o = d.addAtom(28.8, 0, 8);
      d.addBond(c.id, l.id);
      d.addBond(l.id, o.id, 2, 'solid', { beginAttach: 4 });
    });
    const { bs, byId } = innerOf(writeCdxml(d));
    const element = (id: string | null) => byId.get(id!)!.getAttribute('NodeType') ? 'out' : byId.get(id!)!.getAttribute('Element') ?? '6';
    const bonds = bs.map((b) => [[element(b.getAttribute('B')), element(b.getAttribute('E'))].sort().join(' '), b.getAttribute('Order') ?? '1'].join(' x')).sort();
    expect(bonds).toEqual(['15 6 x1', '15 6 x1', '15 6 x1', '15 out x1', '6 8 x2', '6 out x1']);
  });

  it('writes a CH2Cl\'s line from Pt at the Cl as a dative bond from the Cl', () => {
    const d = new Doc();
    d.edit('d', () => {
      const c = d.addAtom(-20, 0, 6), l = d.addAtom(0, 0, 6, { label: 'CH2Cl' }), pt = d.addAtom(30, 0, 78);
      d.addBond(c.id, l.id);
      d.addBond(l.id, pt.id, 1, 'solid', { beginAttach: 3 });
    });
    const { ns, bs, byId } = innerOf(writeCdxml(d));
    const points = ns.filter((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint').map((n) => n.getAttribute('id'));
    const toPoint = bs.filter((b) => points.includes(b.getAttribute('B')) || points.includes(b.getAttribute('E')));
    const inner = (b: Element) => byId.get(points.includes(b.getAttribute('B')) ? b.getAttribute('E')! : b.getAttribute('B')!)!;
    expect(toPoint.map((b) => [inner(b).getAttribute('Element'), b.getAttribute('Order')])).toEqual([[null, null], ['17', 'dative']]);
  });

  it('joins a line drawn to a later atom of a label to that atom (F–CH2CH2–Cl)', () => {
    const d = new Doc();
    d.edit('d', () => {
      const f = d.addAtom(0, 0, 9), l = d.addAtom(20, 0, 6, { label: 'CH2CH2' }), cl = d.addAtom(40, 0, 17);
      d.addBond(f.id, l.id);
      d.addBond(l.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    const { ns, bs } = innerOf(writeCdxml(d));
    const carbons = ns.filter((n) => !n.getAttribute('NodeType')).map((n) => n.getAttribute('id'));
    const points = ns.filter((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint').map((n) => n.getAttribute('id'));
    const joined = points.map((p) => { const b = bs.find((x) => x.getAttribute('B') === p || x.getAttribute('E') === p)!; return b.getAttribute('B') === p ? b.getAttribute('E') : b.getAttribute('B'); });
    // (the F's line on the first carbon, the Cl's on the second)
    expect(joined).toEqual(carbons);
  });
});

describe('repeat groups rewritten in a CDXML file', () => {
  it('does not give a group the pattern of another group whose bracket it took', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      for (const y of [100, 200]) {
        const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, y + (i % 2 ? -7.2 : 0)));
        for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
        const [l, r] = bracketsAround({ x1: 318, y1: y - 16, x2: 343, y2: y + 8 }, 'square');
        doc.addShape(l);
        doc.addShape({ ...r, repeat: y === 100 ? 'n' : 'm' });
      }
    });
    // (the file's first group, the n chain, is head-to-head)
    const xml = writeCdxml(doc).replace('<bracketedgroup ', '<bracketedgroup PolymerRepeatPattern="HeadToHead" PolymerFlipType="Flip" ');
    expect(parse(xml).querySelector('bracketedgroup[SRULabel="n"]')!.getAttribute('PolymerRepeatPattern')).toBe('HeadToHead');
    const back = readCdxml(xml).doc;
    // the n chain's brackets moved onto the m chain (its own brackets deleted; the n goes with
    // them), and the first chain given new ones, labelled p
    const shapes = [...back.shapes.values()].filter((s) => s.kind === 'bracket');
    const upper = shapes.filter((s) => Math.min(s.y1, s.y2) < 150), lower = shapes.filter((s) => Math.min(s.y1, s.y2) > 150);
    back.edit('Move', () => {
      for (const s of lower) back.removeShape(s.id);
      for (const s of upper) back.updateShape(s.id, { y1: s.y1 + 100, y2: s.y2 + 100 });
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      back.addShape(l);
      back.addShape({ ...r, repeat: 'p' });
    });
    const groups = [...parse(writeCdxml(back)).getElementsByTagName('bracketedgroup')];
    expect(groups).toHaveLength(2);
    // (the first chain keeps its file group's pattern; the second, now in the first's old brackets,
    // is not head-to-head: its own file group wasn't)
    const pattern = (label: string) => groups.find((g) => g.getAttribute('SRULabel') === label)!.getAttribute('PolymerRepeatPattern');
    expect(pattern('p')).toBe('HeadToHead');
    expect(pattern('n')).toBeNull();
  });
});

describe('a paste whose CDXML copy went in instead', () => {
  it('says the element lists of the CDXML copy pasted, not of the drawing that failed', async () => {
    // (a copied drawing of our own, ethane, whose paste fails half way; the CDXML copied beside it
    // has an element list N or O with no label text: ChemDraw CDXML, NodeType ElementList, element
    // numbers 7 and 8, IUPAC)
    const ethane = new Doc();
    ethane.edit('d', () => { ethane.addBond(ethane.addAtom(0, 0).id, ethane.addAtom(14.4, 0).id); });
    const src = nativeDrawing(nativeDrawingText(ethane))!;
    const cdxml = '<?xml version="1.0"?><CDXML><page id="1"><fragment id="2">'
      + '<n id="3" p="10 10"/><n id="4" p="24 10" NodeType="ElementList" ElementList="7 8"/><b id="5" B="3" E="4"/>'
      + '</fragment></page></CDXML>';
    setPasteFallback(src, async () => clipboardDrawing(OWN_FORMAT, new TextEncoder().encode(cdxml)));
    let first = true;
    const into = new Doc();
    const got = await pasteDrawing(into, src, () => ({ x: 200, y: 0 }), () => { if (first) { first = false; throw new Error('broken'); } });
    expect('sel' in got && got.listNote).toMatch(/element list/);
    // (and a paste that goes in first time says none for a drawing with none)
    const plain = await pasteDrawing(new Doc(), nativeDrawing(nativeDrawingText(ethane))!, () => ({ x: 0, y: 0 }));
    expect('sel' in plain && plain.listNote).toBe('');
  });
});

describe('a thiane S-oxide drawn as a chair or boat, saved for other programs', () => {
  for (const smi of ['C[C@H]1CC[S@](=O)CC1', 'C[C@H]1CC[S@@](=O)CC1']) {
    for (const shape of ['chair', 'boat'] as RingStep[]) {
      it(`${smi} as a ${shape}: the file's wedges give the sulfur's configuration`, () => {
        const doc = drawn(smi);
        shaped(doc, shape, 16);
        // (as drawn, and with its depths gone, as a file from another program has it)
        expect(savedSmiles(doc)).toBe(canonical(smi));
        for (const a of doc.atoms.values()) delete a.depth;
        expect(savedSmiles(doc)).toBe(canonical(smi));
      });
    }
  }
  it('a chair with the sulfur\'s wedge taken off by hand: the file still wedges the sulfur', () => {
    // (4-methylthiane 1-oxide, OpenSMILES 3.8; IUPAC 2013 recommendations, P-93.5.1)
    const doc = drawn('C[C@H]1CC[S@](=O)CC1');
    shaped(doc, 'chair', 16);
    doc.edit('Plain', () => { for (const b of [...doc.bonds.values()]) if (b.display !== 'solid') doc.updateBond(b.id, { display: 'solid' }); });
    // (the engine reads the sulfur from the shape; cis-4-methylthiane 1-oxide as drawn, OpenSMILES
    // 3.8, a sulfoxide's S a centre: IUPAC 2013 recommendations, P-93.5.1)
    expect(canonical(toMolfile(doc, doc.atoms.keys()).molblock)).toBe(canonical('C[C@H]1CC[S@](=O)CC1'));
    expect(savedSmiles(doc)).toBe(canonical('C[C@H]1CC[S@](=O)CC1'));
  });
});

describe('a thiane S-oxide whose sulfur was drawn with no configuration', () => {
  for (const shape of ['chair', 'boat'] as RingStep[]) {
    it(`as a ${shape} is saved with no wedge for it`, () => {
      // (no source needed: the SMILES the drawing is made from, which has no @ and so gives no
      // configuration, OpenSMILES 3.8, comes back as it was)
      const doc = drawn('CC1CCS(=O)CC1');
      shaped(doc, shape, 16);
      const s = [...doc.atoms.values()].find((a) => a.z === 16)!.id;
      expect([...drawnDepthWedges(doc, new Set(doc.atoms.keys())).values()].filter((w) => w.a1 === s)).toEqual([]);
      expect(savedSmiles(doc)).toBe(canonical('CC1CCS(=O)CC1'));
      const xml = parse(writeCdxml(doc));
      expect([...xml.getElementsByTagName('b')].filter((b) => /Wedge/.test(b.getAttribute('Display') ?? ''))).toEqual([]);
      expect(writeCml(doc.contents(), 'g')).not.toMatch(/bondStereo>[WH]</);
    });
  }
});

describe('a vinyl group on a chair with no face given', () => {
  it('gives the saved file no wedge', () => {
    // (1-ethenyl-4-methylcyclohexane, neither cis nor trans given)
    const doc = drawn('C=CC1CCC(C)CC1');
    shaped(doc, 'chair');
    expect([...drawnDepthWedges(doc, new Set(doc.atoms.keys())).values()]).toEqual([]);
  });
});

describe('a chair in a Chem4Word structure (Word)', () => {
  const NAMED = '<cml:molecule id="m1"><cml:name>kept name</cml:name>';
  const named = (cml: string) => cml.replace('<cml:molecule id="m1">', NAMED);
  const contentsOf = (d: Doc) => ({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] });
  const chairOf = (smi: string) => { const d = drawn(smi); shaped(d, 'chair'); return d; };
  /** The CML as earlier versions saved it, each wedge a chair's shape shows a wedge Chem4Word draws (coordinators #1629). */
  const earlier = (cml: string) => cml.replace(/ c4w:shapeWedge="([WH])"\/>/g, '><cml:bondStereo>$1</cml:bondStereo></cml:bond>');
  /** The configuration the engine reads for contents. */
  const read = (c: ReturnType<typeof readCml>) => { const d = new Doc(); d.restoreContents(c!); return canonical(toMolfile(d, d.atoms.keys()).molblock); };

  it('keeps bonds of Chem4Word\'s length, 20, when drawn smaller, and each copy its own name', () => {
    // (opened from Word: fitted to 14.4 points, its atoms' size 0.72 with it; ethanol twice)
    const d = new Doc();
    d.edit('d', () => { for (const x of [0, 60]) { const a = [0, 1, 2].map((i) => d.addAtom(x + i * 12.47, i % 2 ? -7.2 : 0, i === 2 ? 8 : 6, { s: 0.72 })); d.addBond(a[0].id, a[1].id); d.addBond(a[1].id, a[2].id); } });
    const lengths = (cml: string) => { const c = readCml(cml)!; return c.bonds.map((b) => { const [p, q] = [b.a1, b.a2].map((id) => c.atoms.find((a) => a.id === id)!); return Math.hypot(p.x - q.x, p.y - q.y); }); };
    const first = writeCml(contentsOf(d), 'g');
    for (const l of lengths(first)) expect(l).toBeCloseTo(20, 1);
    const old = first.replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name>one</cml:name>').replace('<cml:molecule id="m2">', '<cml:molecule id="m2"><cml:name>two</cml:name>');
    // (the first copy deleted: the second keeps its own name, matched by its place)
    const c = contentsOf(d), gone = new Set([...d.atoms.keys()].slice(0, 3));
    const left = writeCml({ ...c, atoms: c.atoms.filter((a) => !gone.has(a.id)), bonds: c.bonds.filter((b) => !gone.has(b.a1)) }, 'g', old);
    expect(left).toContain('two');
    expect(left).not.toContain('>one<');
  });

  it('keeps the configuration of fused rings drawn in perspective when opened again', () => {
    for (const id of ['bicyclo330', 'camphor']) {
      const d = new Doc();
      d.bulk(() => placeTemplate(d, templateById(id)!, freePlacement({ x: 200, y: 200 }, d.style.bondLength)));
      const smi = canonical(toMolfile(d, d.atoms.keys()).molblock);
      if (id === 'camphor') expect(smi).toMatch(/@/);
      const cml = writeCml(d.contents(), 'g');
      const back = readCml(cml)!;
      expect(read(back)).toBe(smi);
      // (and from a file an earlier version saved)
      expect(earlier(cml)).toMatch(/bondStereo>[WH]</);
      expect(read(readCml(earlier(cml)))).toBe(smi);
      expect(writeCml(d.contents(), 'g', named(earlier(cml)))).toContain('kept name');
      // (and saved again, from the drawing or as opened from the file, it keeps its name)
      expect(writeCml(d.contents(), 'g', named(cml))).toContain('kept name');
      expect(writeCml(back, 'g', named(cml))).toContain('kept name');
    }
  });

  it('opens fused rings drawn in perspective with plain bonds, as drawn, and saves them so again', () => {
    for (const id of ['trans-decalin', 'cis-decalin', 'cis-decalin-2', 'trans-hydrindane', 'cis-hydrindane', 'trans-perhydrophenanthrene', 'trans-perhydroanthracene', 'steroid-5a', 'steroid-5b', 'cis-bicyclooctane', 'perhydroazulene', 'camphor', 'pinane', 'bch-12', 'twistane', 'tropane', 'bicyclo321', 'bicyclo330', 'bicyclo410', 'bicyclo420', 'bicyclo421', 'bicyclo431']) {
      const d = new Doc();
      d.bulk(() => placeTemplate(d, templateById(id)!, freePlacement({ x: 200, y: 200 }, d.style.bondLength)));
      const smi = canonical(toMolfile(d, d.atoms.keys()).molblock);
      const cml = writeCml(d.contents(), 'g');
      const back = readCml(cml)!;
      expect(back.bonds.map((b) => b.display), id).toEqual([...d.bonds.values()].map((b) => b.display));
      expect(read(back), id).toBe(smi);
      const again = writeCml(back, 'g');
      expect(again, id).not.toContain('bondStereo');
      expect(read(readCml(again)!), id).toBe(smi);
      // (its shape changed by another program, the depths no longer fitting it: the wedge noted is
      // drawn, so the configuration isn't lost)
      const flipped = cml.replace(/c4w:depth="([^"]*)"/g, (_, z) => `c4w:depth="${-Number(z)}"`);
      expect(flipped, id).not.toBe(cml);
      expect(read(readCml(flipped)!), id).toBe(smi);
    }
  });

  it('gives no kept name to a chair whose cis or trans was changed', () => {
    // (cis and trans, OpenSMILES 3.8.3 and IUPAC 2013 recommendations, P-93.5.2.2)
    for (const [cis, trans] of [['C[C@H]1CCCC[C@H]1C', 'C[C@@H]1CCCC[C@H]1C'], ['C[C@H]1CC[C@@H](C)CC1', 'C[C@H]1CC[C@H](C)CC1'], ['C[C@H]1CCC[C@@H](C)C1', 'C[C@H]1CCC[C@H](C)C1']]) {
      expect(canonical(cis)).not.toBe(canonical(trans));
      for (const [was, now] of [[cis, trans], [trans, cis]]) {
        for (const depths of [true, false]) {
          const a = contentsOf(chairOf(was)), b = contentsOf(chairOf(now));
          if (!depths) for (const x of [...a.atoms, ...b.atoms]) delete x.depth;
          const old = named(writeCml(a, 'g'));
          expect(writeCml(a, 'g', old)).toContain('kept name');
          expect(writeCml(readCml(old)!, 'g', old)).toContain('kept name');
          // (turned on the page and moved, and from a file saved with no wedges, too)
          const turned = { ...a, atoms: a.atoms.map((x) => ({ ...x, x: 50 + x.x * 0.8 - x.y * 0.6, y: x.x * 0.6 + x.y * 0.8 })) };
          expect(writeCml(turned, 'g', old)).toContain('kept name');
          const bare = old.replace(/ c4w:display="solid" c4w:shapeWedge="[WH]"/g, '');
          expect(bare).not.toBe(old);
          expect(bare).not.toMatch(/bondStereo|shapeWedge/);
          expect(writeCml(readCml(bare)!, 'g', bare)).toContain('kept name');
          expect(writeCml(b, 'g', old)).not.toContain('kept name');
          expect(writeCml(a, 'g', earlier(old))).toContain('kept name');
          expect(writeCml(b, 'g', earlier(old))).not.toContain('kept name');
        }
      }
    }
  });

  it('is written with plain bonds, as drawn, and reads back the same', () => {
    const smi = 'C[C@@H]1CCCC[C@H]1C';
    for (const keepDepth of [true, false]) {
      const doc = drawn(smi);
      shaped(doc, 'chair');
      if (!keepDepth) for (const a of doc.atoms.values()) delete a.depth;
      const c = { atoms: [...doc.atoms.values()], bonds: [...doc.bonds.values()], captions: [], arrows: [], shapes: [] };
      // (Chem4Word's x2 and y2 are its page's, y down, as this program's: writeCml)
      const text = writeCml(c, 'guid-1');
      expect(text).not.toContain('bondStereo');
      // (the wedges its shape shows, noted for this program, give its configuration)
      const cml = new DOMParser().parseFromString(earlier(text), 'text/xml');
      const atoms = [...cml.getElementsByTagName('cml:atom')].map((a, i) => ({ id: i + 1, key: a.getAttribute('id')!, z: 6, x: +a.getAttribute('x2')!, y: +a.getAttribute('y2')! }));
      const key = new Map(atoms.map((a) => [a.key, a.id]));
      const bonds = [...cml.getElementsByTagName('cml:bond')].map((b) => {
        const [p, q] = b.getAttribute('atomRefs2')!.split(' ');
        const st = b.getElementsByTagName('cml:bondStereo')[0]?.textContent;
        return { a1: key.get(p)!, a2: key.get(q)!, order: ({ S: 1, D: 2, T: 3 } as Record<string, number>)[b.getAttribute('order')!] ?? +b.getAttribute('order')!, stereo: st === 'W' ? 1 : st === 'H' ? 6 : 0 };
      });
      expect(bonds.filter((b) => b.stereo).length).toBeGreaterThan(0);
      expect(outsideSmiles(atoms, bonds)).toBe(canonical(smi));
      // (opened here again, from this file or an earlier version's: the chair's bonds plain, as drawn)
      for (const saved of [text, earlier(text)]) {
        const back = readCml(saved)!;
        expect(back.bonds.every((b) => b.display === 'solid')).toBe(true);
        expect(read(back)).toBe(canonical(smi));
        expect(writeCml(back, 'guid-1')).not.toContain('bondStereo');
      }
    }
  });

  it('keeps Chem4Word\'s name when saved again, as written and as read back', () => {
    // (trans-1,2-dimethylcyclohexane, OpenSMILES 3.8; its name is IUPAC's, P-93.5.1.1)
    const doc = drawn('C[C@@H]1CCCC[C@H]1C');
    shaped(doc, 'chair');
    const c = { atoms: [...doc.atoms.values()], bonds: [...doc.bonds.values()], captions: [], arrows: [], shapes: [] };
    const old = writeCml(c, 'g').replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name>trans-1,2-dimethylcyclohexane</cml:name>');
    expect(writeCml(c, 'g', old)).toContain('trans-1,2-dimethylcyclohexane');
    // (as a Word file opened again gives it: read from that CML, then saved)
    expect(writeCml(readCml(old)!, 'g', old)).toContain('trans-1,2-dimethylcyclohexane');
  });

  it('is written plain, its configuration noted, when drawn at another bond length', () => {
    const smi = 'C[C@@H]1CCCC[C@H]1C';
    const doc = drawn(smi);
    shaped(doc, 'chair');
    for (const a of doc.atoms.values()) delete a.depth;
    // (the drawing three times as large, as a Word drawing's contents carry no style)
    const c = { atoms: [...doc.atoms.values()].map((a) => ({ ...a, x: a.x * 3, y: a.y * 3 })), bonds: [...doc.bonds.values()], captions: [], arrows: [], shapes: [] };
    const cml = writeCml(c, 'g');
    expect(cml).not.toContain('bondStereo');
    expect(cml).toMatch(/c4w:shapeWedge="[WH]"/);
  });
});
