// @vitest-environment jsdom
//
// High-severity review fixes in the chemistry model: the Style panel's Charge box and circled
// charges, CML spin multiplicity, saved templates, axial CIP ranking, hydrogens on aromatic S,
// bonds to metals from P(V) and S(VI), and group labels that start like a metal.

import { describe, expect, it } from 'vitest';
import { Doc, isMetalAtom } from '../src/model';
import { StylePanel } from '../src/ui/style-panel';
import { applyCharge, type Selection } from '../src/editor/editor';
import { readCmlFile } from '../src/io/chem-formats';
import { placeTemplate, templateFromAtoms, parseOwnTemplates } from '../src/chem/templates';
import { readMol, rankPair } from '../src/chem/axial';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
import { implicitHydrogens } from '../src/chem/elements';
import { countElectrons } from '../src/chem/electrons';

// ------------------------------------------------------------------ Style panel ▸ Charge

const sel = (atoms: Iterable<number>): Selection => ({ atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }) as Selection;
function panel(doc: Doc, atoms: Iterable<number>) {
  const section = document.createElement('section'), body = document.createElement('div');
  section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
  document.body.replaceChildren(section, body);
  const ids = [...atoms];
  const p = new StylePanel(section, body, doc, () => sel(ids), () => p.refresh());
  p.refresh(true);
  return { p, body };
}
const row = (body: HTMLElement, name: string) => [...body.querySelectorAll('.style-row')].find((r) => r.firstElementChild?.firstChild?.textContent === name)!;
const change = (el: HTMLElement) => el.dispatchEvent(new Event('change', { bubbles: true }));
const symbols = (doc: Doc) => [...doc.shapes.values()].filter((s) => s.kind === 'symbol').map((s) => s.symbol);

describe('Style panel Charge keeps a circled charge in step', () => {
  // (plumbing: an ammonium N⁺ drawn with a circled +; no chemistry value from a source)
  function circledAmmonium() {
    const doc = new Doc();
    const n = doc.edit('a', () => {
      const id = doc.addAtom(0, 0, 7).id;
      doc.addBond(id, doc.addAtom(14, 0, 6).id);
      applyCharge(doc, id, 1, true, (a, size) => ({ x: a.x, y: a.y - size * 2 }));
      return id;
    });
    return { doc, n };
  }
  it('turns the ⊕ into a ⊖ when the charge is changed to −1, in one undo step', () => {
    const { doc, n } = circledAmmonium();
    expect(symbols(doc)).toEqual(['CirclePlus']);
    const { body } = panel(doc, [n]);
    const q = row(body, 'Charge').querySelector('input')!;
    q.value = '-1';
    change(q);
    expect(doc.atoms.get(n)!.charge).toBe(-1);
    expect(doc.atoms.get(n)!.hideCharge).toBe(true);
    expect(symbols(doc)).toEqual(['CircleMinus']);
    doc.undo();
    expect(doc.atoms.get(n)!.charge).toBe(1);
    expect(symbols(doc)).toEqual(['CirclePlus']);
  });
  it('takes the circle away and shows the charge in the label when it is set to 0 or 2', () => {
    for (const v of [0, 2]) {
      const { doc, n } = circledAmmonium();
      const { body } = panel(doc, [n]);
      const q = row(body, 'Charge').querySelector('input')!;
      q.value = String(v);
      change(q);
      expect(doc.atoms.get(n)!.charge).toBe(v);
      expect(doc.atoms.get(n)!.hideCharge).toBeUndefined();
      expect(symbols(doc)).toEqual([]);
    }
  });
});

// ------------------------------------------------------------------ CML spinMultiplicity

describe('CML spinMultiplicity 1 is not a radical', () => {
  // The CML schema (xml-cml.org, schema 2.4, attribute spinMultiplicity): "the total spin
  // multiplicity" of the atom, 2S+1; an atom with no unpaired electrons has 1, so programs write
  // 1 on every ordinary atom (methanol: no unpaired electrons, CH₃OH).
  const cml = (spin: string) => `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray>
    <atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="${spin}"/>
    <atom id="a2" elementType="O" x2="1.54" y2="0" spinMultiplicity="${spin}"/>
  </atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></cml>`;
  it('reads methanol written with spinMultiplicity="1" on each atom as plain atoms', () => {
    const scene = readCmlFile(cml('1'))!;
    expect(scene.mols[0].atoms.map((a) => a.rad)).toEqual([undefined, undefined]);
  });
  it('still reads spinMultiplicity="2" as a doublet radical', () => {
    const scene = readCmlFile(cml('2'))!;
    expect(scene.mols[0].atoms.map((a) => a.rad)).toEqual([2, 2]);
  });
});

// ------------------------------------------------------------------ saved templates

describe('Save as Template keeps isotopes and radicals', () => {
  // [¹³C]methanol's ¹³C (mass number 13) and a methyl radical's CH₂• carbon end (one unpaired
  // electron, a doublet): textbook examples, IUPAC Gold Book "isotopically modified compound" and "radical".
  it('places a ¹³C and a radical carbon as they were saved, after the settings file round trip', () => {
    const doc = new Doc();
    const ids = doc.edit('a', () => {
      const c = doc.addAtom(0, 0, 6, { isotope: 13 }).id;
      const o = doc.addAtom(14, 0, 8).id;
      const r = doc.addAtom(28, 0, 6, { radical: 'doublet' }).id;
      doc.addBond(c, o);
      doc.addBond(o, r);
      return [c, o, r];
    });
    const t = templateFromAtoms(doc, ids, 'Labelled', 'own-test')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    const out = new Doc();
    const placed = out.edit('p', () => placeTemplate(out, back, { origin: { x: 100, y: 100 }, angle: 0, scale: 14, mirror: false }));
    const atoms = placed.map((id) => out.atoms.get(id)!);
    expect(atoms.map((a) => a.isotope)).toEqual([13, 0, 0]);
    expect(atoms.map((a) => a.radical)).toEqual([undefined, undefined, 'doublet']);
    expect(atoms.map((a) => a.label)).toEqual([null, null, null]);
  });
});

// ------------------------------------------------------------------ axial CIP ranking

describe('axial ranking explores tied branches in rank order, not file order', () => {
  // IUPAC 2013 Recommendations P-92.1.4 (hierarchical digraphs): branches are explored in order
  // of their rank, so the sets compared first at each sphere are those of the higher-ranked
  // branches (Hanson et al., J. Chem. Inf. Model. 2018, 58, 1755, the same rule for machines).
  // Root C1 bears two groups, each a CH with two CH₂ branches:
  //   g1 = CH(CH₂Br)(CH₂CH₃), g2 = CH(CH₂Cl)(CH₂Cl).
  // Sphere 1: {C,C,H} = {C,C,H}. Sphere 2, highest branch first: g1's CH₂Br {Br,H,H} against
  // g2's CH₂Cl {Cl,H,H}: Br > Cl, so g1 ranks higher, whichever way the bonds are listed.
  type A = [string, number, number];
  const mol = (atoms: A[], bonds: [number, number][]) => {
    const f = (v: number) => v.toFixed(4).padStart(10), i3 = (v: number) => String(v).padStart(3);
    return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([s, x, y]) => `${f(x)}${f(y)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b]) => `${i3(a)}${i3(b)}  1  0`), 'M  END', ''].join('\n');
  };
  // 1 root C; 2 g1's CH; 3 g2's CH; g1: 4 CH₂ (to Br 5), 6 CH₂ (to CH₃ 7); g2: 8 CH₂ (Cl 9), 10 CH₂ (Cl 11)
  const atoms: A[] = [['C', 0, 0], ['C', 1, 0], ['C', -1, 0], ['C', 2, 1], ['Br', 3, 1], ['C', 2, -1], ['C', 3, -1],
    ['C', -2, 1], ['Cl', -3, 1], ['C', -2, -1], ['Cl', -3, -1]];
  const common: [number, number][] = [[1, 2], [1, 3], [4, 5], [6, 7], [3, 8], [8, 9], [3, 10], [10, 11]];
  it('ranks CH(CH₂Br)(CH₂CH₃) above CH(CH₂Cl)₂ with the bromo branch listed first', () => {
    const m = readMol(mol(atoms, [[2, 4], [2, 6], ...common]))!;
    expect(rankPair(m, 0, 1, 2)).toBeGreaterThan(0);
  });
  it('ranks CH(CH₂Br)(CH₂CH₃) above CH(CH₂Cl)₂ with the ethyl branch listed first', () => {
    const m = readMol(mol(atoms, [[2, 6], [2, 4], ...common]))!;
    expect(rankPair(m, 0, 1, 2)).toBeGreaterThan(0);
    expect(rankPair(m, 0, 2, 1)).toBeLessThan(0);
  });
});

// ------------------------------------------------------------------ Add Explicit Hydrogens on aromatic S

/** A five-membered ring drawn with aromatic (1.5) bonds, `het` at the first place. */
function aromaticFive(doc: Doc, het: number): number[] {
  return doc.edit('ring', () => {
    const p = [0, 1, 2, 3, 4].map((k) => doc.addAtom(20 * Math.cos((2 * Math.PI * k) / 5), 20 * Math.sin((2 * Math.PI * k) / 5), k === 0 ? het : 6).id);
    for (let k = 0; k < 5; k++) doc.addBond(p[k], p[(k + 1) % 5], 1.5);
    return p;
  });
}

describe('aromatic thiophene S takes no hydrogen', () => {
  // Thiophene is C₄H₄S (PubChem CID 8030): four H, all on carbon; its S gives the ring a lone pair.
  it('Add Explicit Hydrogens draws four H on the carbons and none on S', () => {
    const doc = new Doc();
    const ring = aromaticFive(doc, 16);
    const added = doc.edit('h', () => addExplicitHydrogens(doc, ring));
    expect(added).toBe(4);
    expect(doc.neighbors(ring[0]).filter((a) => a.z === 1)).toHaveLength(0);
    for (const c of ring.slice(1)) expect(doc.neighbors(c).filter((a) => a.z === 1)).toHaveLength(1);
  });
  it('furan O stays without H too (C₄H₄O, PubChem CID 8029)', () => {
    const doc = new Doc();
    const ring = aromaticFive(doc, 8);
    expect(implicitHydrogens(8, doc.valenceSum(ring[0]), 0)).toBe(0);
  });
});

// ------------------------------------------------------------------ bonds from P(V) and S(VI) to a metal

describe('a P(V) or S(VI) bonded to a metal gains no hydrogen', () => {
  // A phosphonate ester group, M–P(=O)(OMe)₂, is P(V) with no P–H, and a methanesulfonyl,
  // M–S(=O)₂CH₃, S(VI) with no S–H (IUPAC Gold Book, "phosphonic acids" and "sulfones": all of
  // P's or S's bonds go to O and C or the metal). Triphenylphosphine on a metal stays PPh₃ (no P–H).
  it('Pd–P(=O)(OMe)₂: P has no hydrogen', () => {
    const doc = new Doc();
    const p = doc.edit('a', () => {
      const pd = doc.addAtom(0, 0, 46).id, pp = doc.addAtom(14, 0, 15).id;
      doc.addBond(pd, pp);
      doc.addBond(pp, doc.addAtom(14, 14, 8).id, 2);
      for (const y of [-14, 0]) { const o = doc.addAtom(28, y, 8).id; doc.addBond(pp, o); doc.addBond(o, doc.addAtom(42, y, 6).id); }
      return pp;
    });
    expect(implicitHydrogens(15, doc.valenceSum(p), 0)).toBe(0);
  });
  it('Pd–SO₂CH₃: S has no hydrogen', () => {
    const doc = new Doc();
    const s = doc.edit('a', () => {
      const pd = doc.addAtom(0, 0, 46).id, ss = doc.addAtom(14, 0, 16).id;
      doc.addBond(pd, ss);
      doc.addBond(ss, doc.addAtom(14, 14, 8).id, 2);
      doc.addBond(ss, doc.addAtom(14, -14, 8).id, 2);
      doc.addBond(ss, doc.addAtom(28, 0, 6).id);
      return ss;
    });
    expect(implicitHydrogens(16, doc.valenceSum(s), 0)).toBe(0);
  });
  it('Pd–PPh₃ drawn as P with three phenyl carbons still has no P–H', () => {
    const doc = new Doc();
    const p = doc.edit('a', () => {
      const pd = doc.addAtom(0, 0, 46).id, pp = doc.addAtom(14, 0, 15).id;
      doc.addBond(pd, pp);
      for (const y of [-14, 0, 14]) doc.addBond(pp, doc.addAtom(28, y, 6, { label: 'Ph' }).id);
      return pp;
    });
    expect(implicitHydrogens(15, doc.valenceSum(p), 0)).toBe(0);
  });
});

// ------------------------------------------------------------------ group labels that start like a metal

describe('group labels that start like a metal symbol are not metals', () => {
  // PtBu₂ is di-tert-butylphosphino, MOMO a methoxymethyl ether's O (MOM: CH₃OCH₂–), Ala the
  // alanine residue (IUPAC-IUB three-letter code); PdCl₂, LnPd and SnBu₃ do stand for metals.
  const label = (l: string) => isMetalAtom({ id: 1, x: 0, y: 0, z: 6, label: l, charge: 0, isotope: 0, just: 'auto' } as never);
  it('reads PtBu2, MOMO and Ala as groups and PdCl2, LnPd and SnBu3 as metals', () => {
    expect(['PtBu2', 'MOMO', 'Ala'].map(label)).toEqual([false, false, false]);
    expect(['PdCl2', 'LnPd', 'SnBu3'].map(label)).toEqual([true, true, true]);
  });
  it('counts no metal electrons for benzyl di-tert-butylphosphine drawn as PhCH₂–PtBu2', () => {
    const doc = new Doc();
    const c = doc.edit('a', () => {
      const ch2 = doc.addAtom(0, 0, 6).id;
      doc.addBond(ch2, doc.addAtom(-14, 0, 6, { label: 'Ph' }).id);
      doc.addBond(ch2, doc.addAtom(14, 0, 6, { label: 'PtBu2' }).id);
      return ch2;
    });
    expect(countElectrons(doc, c)).toEqual([]);
  });
});
