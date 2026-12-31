// @vitest-environment jsdom
//
// Found by the outside reviews of merged work: a wedge drawn on a ring bond of a chair's P=O or S=O (coordinators #2849), two
// alkylidenes on one metal (#2852), isotope ions with more than one charge (#2847), and an ion typed over an ion or a formula
// attached to a polymer before (#2848).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SYMBOLS } from '../src/chem/elements';
import { graphSmiles } from '../src/chem/group-smiles';
import { labelGraph } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { atomWarnings } from '../src/chem/warnings';
import { descriptorSigNow } from '../src/editor/attached';
import { applyCharge, Editor } from '../src/editor/editor';
import { flattenSafely } from '../src/editor/perspective';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile } from '../src/io/chem-formats';
import { Doc, type Attachment, type BondDisplay } from '../src/model';
import { bracketsAround } from '../src/objects';
import { Renderer } from '../src/render/renderer';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

type RDKitMol = { get_smiles(): string; get_molblock(): string; set_new_coords(force: boolean): void; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const drawnFrom = (smiles: string): Doc => {
  const m = RDKit.get_mol(smiles)!;
  m.set_new_coords(true);
  const doc = new Doc(), block = m.get_molblock();
  m.delete();
  doc.bulk(() => addMolfile(doc, block, 200, 200));
  return doc;
};
const turn = (doc: Doc, s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); };
/** The P or S of the ring, and its bonds in the ring and out of it. */
const centre = (doc: Doc) => {
  const at = [...doc.atoms.values()].find((a) => a.z === 15 || a.z === 16)!.id, all = [...doc.adj.get(at)!].map((id) => doc.bonds.get(id)!);
  return { at, ring: all.filter((b) => doc.ringThroughBond(b.id)), out: all.filter((b) => !doc.ringThroughBond(b.id)) };
};
const wedge = (doc: Doc, which: number, display: BondDisplay) => {
  const { at, ring } = centre(doc), b = ring[which];
  doc.edit('Wedge', () => doc.updateBond(b.id, { display, a1: at, a2: b.a1 === at ? b.a2 : b.a1 }));
};
/** Every wedge on a ring bond, then every other way of drawing the ring: the SMILES before and after where they differ. */
const changed = (smiles: string, before: (doc: Doc) => void): string[] => {
  const bad: string[] = [];
  for (const first of ['chair', 'chair-flip', 'boat'] as RingStep[]) for (const which of [0, 1]) for (const display of ['wedge', 'hashWedge'] as const) for (const then of ['flat', 'chair-flip', 'boat'] as RingStep[]) {
    const doc = drawnFrom(smiles);
    turn(doc, first);
    before(doc);
    wedge(doc, which, display);
    const was = smilesOf(doc);
    turn(doc, then);
    const now = smilesOf(doc);
    if (!/[PS]@/.test(was) || was !== now) bad.push(`${first} ${which} ${display} ${then}: ${was} ${now}`);
  }
  return bad;
};

describe('a wedge drawn on a ring bond of a chair’s P=O or S=O', () => {
  // (no source needed: made-up rings, each read before and after its ring is drawn another way)
  it.each(['C[C@H]1CCCP(=O)(C=C)C1', 'C[C@H]1CCCP(=O)(C=O)C1', 'C[C@H]1CCCP(=O)(C)C1'])('gives both groups on the phosphorus their faces once the other one’s bond is plain: %s', (smiles) => {
    expect(changed(smiles, (doc) => {
      const { at, out } = centre(doc), b = out.find((x) => x.order === 1)!;
      doc.edit('Wedge', () => doc.updateBond(b.id, { display: 'wedge', a1: at, a2: b.a1 === at ? b.a2 : b.a1 }));
      turn(doc, 'chair-flip');
    })).toEqual([]);
  });
  it('is read by the chair’s shape where its depths were forgotten', () => {
    // (no source needed: made-up rings, as above)
    for (const smiles of ['C[C@H]1CCCS(=O)C1', 'C[C@H]1CCCP(=O)(C=C)C1', 'C[C@H]1CCCS(=N)(=O)C1']) {
      expect(changed(smiles, (doc) => doc.edit('Forget 3-D Depth', () => { flattenSafely(doc, [[...doc.atoms.keys()]]); })), smiles).toEqual([]);
    }
  });
  it('takes the place of the wavy bond the chair drew there, until it is plain again', () => {
    // (no source needed: a made-up ring, as above)
    expect(changed('C[C@H]1CCCP(=O)(C)C1', () => {})).toEqual([]);
    const doc = drawnFrom('C[C@H]1CCCP(=O)(C)C1');
    turn(doc, 'chair');
    expect(centre(doc).out.map((b) => b.display)).toContain('wavy');
    const none = smilesOf(doc);
    wedge(doc, 0, 'wedge');
    expect(centre(doc).out.map((b) => b.display)).not.toContain('wavy');
    // (a configuration the chair's places never gave is not left behind)
    doc.edit('Plain', () => doc.updateBond(centre(doc).ring.find((b) => b.display === 'wedge')!.id, { display: 'solid' }));
    for (const s of ['chair-flip', 'flat'] as RingStep[]) { turn(doc, s); expect(smilesOf(doc)).toBe(none); }
    doc.undo(); doc.undo(); doc.undo(); doc.undo();
    expect(centre(doc).out.map((b) => b.display)).toContain('wavy');
  });
  it('leaves the wavy bond for a wedge of another ring', () => {
    const doc = drawnFrom('C[C@H]1CCCC(C)(C2CC2)C1'); // (no source needed: a made-up ring)
    const six = () => { const ring = [...doc.bonds.keys()].map((id) => doc.ringThroughBond(id)).find((r) => r?.length === 6)!; return viewRingOf(doc, ring) as { ring: Parameters<typeof stepRing>[1] }; };
    doc.edit('Turn', () => stepRing(doc, six().ring, 'chair'));
    const wavy = () => [...doc.bonds.values()].filter((b) => b.display === 'wavy').length, before = wavy();
    const small = [...doc.bonds.values()].find((b) => doc.ringThroughBond(b.id)?.length === 3 && [b.a1, b.a2].some((id) => doc.degree(id) === 3))!;
    const at = doc.degree(small.a1) === 3 ? small.a1 : small.a2;
    doc.edit('Wedge', () => doc.updateBond(small.id, { display: 'wedge', a1: at, a2: small.a1 === at ? small.a2 : small.a1 }));
    expect(before).toBeGreaterThan(0);
    expect(wavy()).toBe(before);
  });
  it('leaves a wavy bond someone drew', () => {
    const doc = drawnFrom('C[C@H]1CCCP(=O)(C)C1'); // (no source needed: a made-up ring)
    turn(doc, 'chair');
    const b = centre(doc).out.find((x) => x.order === 1)!;
    doc.edit('Wavy', () => doc.updateBond(b.id, { display: 'wavy' }));
    wedge(doc, 0, 'wedge');
    expect(doc.bonds.get(b.id)!.display).toBe('wavy');
  });
});

const editorOf = (doc: Doc): Editor => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  return new Editor(doc, new Renderer(scene, overlay), host);
};
const chargeOf = (doc: Doc, id: number): number => [...toMolfile(doc, [id]).molblock.matchAll(/^M {2}CHG +\d+(.*)$/gm)].reduce((t, m) => t + m[1].trim().split(/\s+/).reduce((s, q, i) => s + (i % 2 ? Number(q) : 0), 0), 0);
/** `text` typed as the label of an atom of element `z` and charge `charge`. */
const typedOver = (text: string, z = 6, charge = 0) => {
  const doc = new Doc(), ed = editorOf(doc), id = doc.edit('Draw', () => doc.addAtom(0, 0, z, { charge }).id);
  doc.edit('Label', () => ed.applyLabel(id, text));
  return { doc, id, a: () => doc.atoms.get(id)! };
};

describe('alkylidenes on a metal, in brackets with a count', () => {
  /** The orders of the metal's bonds to carbons. */
  const read = (label: string) => {
    const g = labelGraph(label, 0)!;
    const m = g.atoms.findIndex((a) => ['Pd', 'Ru', 'W', 'Ta'].includes(SYMBOLS[a.z]));
    return g.bonds.filter((b) => (b.a === m || b.b === m) && g.atoms[b.a === m ? b.b : b.a].z === 6).map((b) => b.order).sort();
  };
  it('are each on the metal by a double bond, and no chain', () => {
    // (Grubbs and Schrock alkylidenes, M=CHR: Crabtree, The Organometallic Chemistry of the Transition Metals, chapter 11)
    expect(read('Pd(CHPh)2')).toEqual([2, 2]);
    expect(read('RuCl2(CHPh)(PCy3)2')).toEqual([2]);
    expect(read('W(CHtBu)2Cl2')).toEqual([2, 2]);
  });
  it('are read beside other ligands with a D or hydrogens of their own', () => {
    // (Grubbs's second catalyst, RuCl2(=CHPh)(H2IMes)(PCy3): Scholl et al., Org. Lett. 1999, 1, 953; the others made up of textbook ligands)
    expect(read('RuCl2(CHPh)(H2IMes)(PCy3)')).toContain(2);
    expect(read('Pd(CHPh)2(DMSO)')).toEqual([2, 2]);
    expect(read('Pd(CHC6H4Me)2')).toEqual([2, 2]);
  });
  it('are not a CHR of a chain or of a ligand', () => {
    // (no source needed: each read by its letters, atom by atom, hydrogens left out)
    for (const [label, atoms] of [['NaO2C(CHPh)CH3', 12], ['BrZn(CHMe)CO2Et', 9], ['ClMg(CHMe)Et', 6], ['PdCl(CHMe)Ph', 10], ['Pd(O(CMe2)2O)(PPh3)2', 47], ['PtCl2(NH2(CHPh)2NH2)', 19], ['Bu3Sn(CHMe)2Ph', 23]] as const) {
      const g = labelGraph(label, 0);
      expect(g?.atoms.length, label).toBe(atoms);
      expect(g!.bonds.some((b) => b.order === 2 && [b.a, b.b].some((i) => ['Pd', 'Pt', 'Zn', 'Mg', 'Na', 'Sn'].includes(SYMBOLS[g!.atoms[i].z]))), label).toBe(false);
    }
  });
  it('are not read on a metal that can’t have them, and it says so', () => {
    // (a zirconocene has two bonds to give, zinc and magnesium two: a CH2Ph or CHPh2 mistyped)
    for (const label of ['Zn(CHSiMe3)2', 'Cp2Zr(CHPh)2', 'Mg(CHPh)2']) {
      const { doc, a } = typedOver(label);
      expect(labelGraph(label, 0), label).toBeNull();
      expect(atomWarnings(doc, a()).length, label).toBeGreaterThan(0);
    }
  });
  it('are read in square brackets with a charge typed after them, and saved', () => {
    // (coordinators #2873: a TypeError on the first three, and the last saved as an atom with no structure. No source needed: the
    // atoms each label writes, hydrogens left out; 0 for one with an = and more than one charge, which is not read, and says so)
    for (const [label, atoms] of [['[CpFe(CHPh)(CO)2]2+', 17], ['[CpFe(=CHPh)(CO)2]2+', 17], ['[Rh(PPh3)2(=CHPh)Cl2]2+', 0], ['CpFe(=CHPh)(CO)22+', 17], ['[CpFe(CHSiMe3)(CO)2]2+', 15]] as const) {
      const { doc, a } = typedOver(label);
      expect(atomWarnings(doc, a()).length > 0, label).toBe(!atoms);
      const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n').filter((l) => /^(?: +-?\d+\.\d{4}){3} [A-Z]/.test(l));
      expect(lines.filter((l) => !/ H /.test(l)).length, label).toBe(atoms);
    }
  });
  it('are read with a deuterium in the label as they are without it', () => {
    // (no source needed: each label is compared with the same one written with H)
    const plain = (label: string) => { const g = labelGraph(label, 0); return g && graphSmiles(g).replace(/\(\[2H\]\)|\[2H\]/g, '').replace(/\[(?:CH\d?|C)\]/g, 'C'); };
    for (const [deuterated, label] of [['RuCl2(CHPh)(PCy3)2(NCCD3)', 'RuCl2(CHPh)(PCy3)2(NCMe)'], ['Pd(CHPh)2(NCCD3)', 'Pd(CHPh)2(NCMe)'], ['Pd(CHC6D5)2', 'Pd(CHPh)2'], ['Ru(CHCD3)Cl2(PCy3)2', 'Ru(CHMe)Cl2(PCy3)2'],
      ['W(CHPh)(CO)4(CD3CN)', 'W(CHPh)(CO)4(MeCN)'], ['RuCl2(CDPh)(PCy3)2', 'RuCl2(CHPh)(PCy3)2']]) {
      expect(labelGraph(deuterated, 0)!.atoms.some((a) => a.iso === 2), deuterated).toBe(true);
      expect(labelGraph(deuterated, 0)!.atoms.some((a) => a.iso === 3), deuterated).toBe(false);
      expect(plain(deuterated), deuterated).toBe(plain(label));
    }
    expect(read('Cp2Ta(CHPh)D')).toEqual(read('Cp2Ta(CHPh)H'));
    // (six bonds on a palladium with four to give, as with OMe and Ph)
    expect([labelGraph('Pd(CHPh)2(OCD3)2', 0), labelGraph('Pd(CHPh)2(OMe)2', 0)]).toEqual([null, null]);
  });
});

describe('an isotope’s ion with more than one charge, on its own', () => {
  it('has no hydrogens', () => {
    // (tin 50, oxygen 8 and nitrogen 7: IUPAC Periodic Table of the Elements)
    for (const [text, z, mass] of [['¹¹⁹Sn2+', 50, 119], ['¹⁸O²⁺', 8, 18], ['¹⁵N²⁺', 7, 15]] as const) {
      const { doc, id, a } = typedOver(text);
      expect(a(), text).toMatchObject({ z, isotope: mass, charge: 2 });
      expect(smilesOf(doc), text).toBe(`[${mass}${SYMBOLS[z]}+2]`);
      expect(chargeOf(doc, id), text).toBe(2);
      expect(smilesOf(readCdxml(writeCdxml(doc)).doc), `${text} saved and opened`).toBe(`[${mass}${SYMBOLS[z]}+2]`);
    }
  });
  it('is an atom as any other once its charge is changed', () => {
    // (¹⁵N-ammonium, [15NH4+], and ¹⁵N-ammonia: textbook ions)
    const { doc, id, a } = typedOver('¹⁵N²⁺');
    doc.edit('Charge', () => applyCharge(doc, id, 1, false, () => ({ x: 0, y: 0 })));
    expect([a().label, smilesOf(doc)]).toEqual([null, '[15NH4+]']);
  });
});

describe('an ion typed over an ion', () => {
  it('of the same charge has its charge once', () => {
    // (textbook ions: hydrosulfide's and superoxide's −)
    for (const text of ['S-', 'O₂⁻', 'Cl-', 'O-']) {
      const { doc, id, a } = typedOver(text, 8, -1);
      expect([a().charge, chargeOf(doc, id)], text).toEqual([0, -1]);
      expect(chargeOf(typedOver(text, 26, 3).doc, id), text).toBe(-1);
    }
    const { doc, id } = typedOver('Fe3+', 26, 3);
    doc.edit('Charge', () => applyCharge(doc, id, 1, false, () => ({ x: 0, y: 0 })));
    expect(chargeOf(doc, id)).toBe(chargeOf(typedOver('Fe3+').doc, id) + 1);
  });
  it('whose letters are a group’s too has the charge typed', () => {
    // (praseodymium(III) and actinium(III), textbook ions)
    for (const text of ['Pr3+', 'Ac3+']) for (const [z, q] of [[26, 2], [7, -3], [8, -1]] as const) { const { doc, id } = typedOver(text, z, q); expect(chargeOf(doc, id), `${text} over ${q}`).toBe(3); }
  });
  it('with its charge after a space, or a lowered count, is read', () => {
    // (sulfate, carbonate, copper(II), hexafluorophosphate and superoxide, textbook ions)
    for (const [text, charge] of [['SO4 2-', -2], ['CO3 2-', -2], ['Cu 2+', 2], ['PF6 -', -1], ['O₂⁻', -1]] as const) for (const [z, q] of [[8, -1], [26, 3], [7, -3]] as const) {
      const { doc, id, a } = typedOver(text, z, q);
      expect([chargeOf(doc, id), atomWarnings(doc, a()).length], `${text} over ${q}`).toEqual([charge, 0]);
    }
    // (nor is the hyphen of a word a charge)
    expect(typedOver('anti-', 7, 1).a().charge).toBe(1);
    // (a salt's last charge is not all of its charge, so the atom keeps its own)
    expect(typedOver('O-Na+', 8, -1).a().charge).toBe(-1);
  });
});

describe('a formula attached to a polymer before it had the polymer’s own', () => {
  const chain = (text: string) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((i) => doc.addAtom(100 + i * 15, 100 + (i % 2) * 8).id);
      ids.slice(1).forEach((id, i) => doc.addBond(ids[i], id));
      const [l, r] = bracketsAround({ x1: 108, y1: 92, x2: 137, y2: 116 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: text });
    });
    return { doc, atoms: new Set(doc.atoms.keys()) };
  };
  it('is worked out again', () => {
    // (the signatures as saved before)
    const now = (text: string, sig: string) => { const { doc, atoms } = chain(text); return descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['formula'], sig } as unknown as Attachment, atoms); };
    expect(now('3', '29bh56hoqgs9').current).toBe(true);
    expect(now('n', '18mwku9qdds53').current).toBe(false);
  });
});
