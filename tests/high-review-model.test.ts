// @vitest-environment jsdom
//
// High-severity review fixes in the chemistry model: the Style panel's Charge box and circled
// charges, CML spin multiplicity, saved templates, axial CIP ranking, hydrogens on aromatic S,
// bonds to metals from P(V) and S(VI), and group labels that start like a metal.

import { describe, expect, it } from 'vitest';
import { Doc, isMetalAtom } from '../src/model';
import { StylePanel } from '../src/ui/style-panel';
import { applyCharge, type Selection } from '../src/editor/editor';
import { readCmlFile, writeCmlFile } from '../src/io/chem-formats';
import { placeTemplate, templateFromAtoms, parseOwnTemplates, type Template, type TemplateAtomMore } from '../src/chem/templates';
import { moleculeSignature } from '../src/chem/template-choices';
import { readMol, rankPair, axialTags } from '../src/chem/axial';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
import { implicitHydrogens, isMetalLabel } from '../src/chem/elements';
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
  it('keeps a ⊕ moved by hand where it was when it becomes a ⊖', () => {
    const { doc, n } = circledAmmonium();
    const circle = [...doc.shapes.values()][0];
    doc.edit('move', () => doc.updateShape(circle.id, { x1: -8, y1: -6, x2: -3.5, y2: -1.5 }));
    const { body } = panel(doc, [n]);
    const q = row(body, 'Charge').querySelector('input')!;
    q.value = '-1';
    change(q);
    const [after] = [...doc.shapes.values()];
    expect([after.symbol, after.x1, after.y1]).toEqual(['CircleMinus', -8, -6]);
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

describe('Style panel Charge keeps a radical cation symbol in step', () => {
  // (plumbing: a carbon radical cation drawn with the •+ symbol; no chemistry value from a source)
  function radicalCation() {
    const doc = new Doc();
    const c = doc.edit('a', () => {
      const id = doc.addAtom(0, 0, 6).id;
      doc.addBond(id, doc.addAtom(14, 0, 6).id);
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: -3, y1: -6, x2: 0, y2: -6 });
      doc.updateAtom(id, { radical: 'doublet', charge: 1, hideCharge: true });
      return id;
    });
    return { doc, c };
  }
  const setQ = (doc: Doc, c: number, v: number) => {
    const { body } = panel(doc, [c]);
    const q = row(body, 'Charge').querySelector('input')!;
    q.value = String(v);
    change(q);
  };
  it('turns •+ into •− when the charge is changed to −1, in one undo step', () => {
    const { doc, c } = radicalCation();
    setQ(doc, c, -1);
    expect(symbols(doc)).toEqual(['RadicalAnion']);
    expect(doc.atoms.get(c)!.radical).toBe('doublet');
    doc.undo();
    expect(symbols(doc)).toEqual(['RadicalCation']);
    expect(doc.atoms.get(c)!.charge).toBe(1);
  });
  it('leaves a radical dot where the •+ was when the charge is set to 0', () => {
    const { doc, c } = radicalCation();
    setQ(doc, c, 0);
    expect(symbols(doc)).toEqual(['Electron']);
    const dot = [...doc.shapes.values()][0];
    expect([dot.x1, dot.y1]).toEqual([-3, -6]);
    expect(doc.atoms.get(c)).toMatchObject({ charge: 0, radical: 'doublet' });
    expect(doc.atoms.get(c)!.hideCharge).toBeUndefined();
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
  it('keeps a singlet carbene through Save As CML and Open', () => {
    // dichlorocarbene, :CCl₂, has a singlet ground state: its two non-bonding electrons paired
    // (Clayden, Organic Chemistry, 2nd ed., ch. 38, "Carbenes")
    const doc = new Doc();
    doc.edit('a', () => {
      const c = doc.addAtom(0, 0, 6, { radical: 'singlet' }).id;
      doc.addBond(c, doc.addAtom(14, 8, 17).id);
      doc.addBond(c, doc.addAtom(14, -8, 17).id);
    });
    const scene = readCmlFile(writeCmlFile(doc).text)!;
    expect(scene.mols[0].atoms.map((a) => [a.sym, a.rad])).toEqual([['C', 1], ['Cl', undefined], ['Cl', undefined]]);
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

describe('template choices tell a ¹³C or radical template from a plain one', () => {
  // [1-¹³C]ethyl and ethyl are different groups (mass numbers 13 and 12; IUPAC Gold Book,
  // "isotopically modified compound"), as an ethyl radical's CH₂• end differs from a CH₃
  const ethyl = (more?: TemplateAtomMore): Template => ({ id: 'own-et', name: 'Et', group: 'own', attach: 0, join: 'bond',
    atoms: [[0, 0, 'C'], [1, 0, 'C', ...(more ? [0, '', more] as const : [])]], bonds: [[0, 1, 1]] });
  it('gives the two ethyls, joined to the same atom the same way, different molecule signatures', () => {
    const doc = new Doc();
    const a = doc.edit('a', () => doc.addAtom(0, 0, 6));
    const choice = () => ({ pl: { origin: { x: 14.4, y: 0 }, scale: 14.4, angle: 0, mirror: false }, existing: new Map<number, number>(), bondFrom: a.id });
    const plain = moleculeSignature(doc, ethyl(), choice());
    expect(moleculeSignature(doc, ethyl({ iso: 13 }), choice())).not.toBe(plain);
    expect(moleculeSignature(doc, ethyl({ rad: 'doublet' }), choice())).not.toBe(plain);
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

describe('axial ranking compares mass numbers only after atomic numbers', () => {
  // IUPAC 2013 P-92.1.4 and P-92.3: Rule 1 (atomic number) is applied to the whole hierarchical
  // digraph before Rule 2 (mass number) is used at all, so a ¹³C cannot put its branch ahead of an
  // ordinary carbon while atomic numbers further out still tell the branches apart.
  //   g1 = CH(¹³CH₃)(CH₂Br), g2 = CH(CH₂Cl)₂. Sphere 1: {C,C,H} = {C,C,H}. Sphere 2 explored from
  //   the branch that ranks higher by Rule 1: g1's CH₂Br {Br,H,H} against g2's CH₂Cl {Cl,H,H}:
  //   Br > Cl, so g1 ranks higher. (Taking ¹³CH₃ {H,H,H} first, for its mass, would wrongly give g2.)
  const mol = (atoms: [string, number, number][], bonds: [number, number][], iso: [number, number][]) => {
    const f = (v: number) => v.toFixed(4).padStart(10), i3 = (v: number) => String(v).padStart(3);
    return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([s, x, y]) => `${f(x)}${f(y)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b]) => `${i3(a)}${i3(b)}  1  0`),
      `M  ISO${i3(iso.length)}${iso.map(([a, v]) => ` ${i3(a)} ${i3(v)}`).join('')}`, 'M  END', ''].join('\n');
  };
  // 1 root C; 2 g1's CH; 3 g2's CH; g1: 4 ¹³CH₃, 5 CH₂ (to Br 6); g2: 7 CH₂ (Cl 8), 9 CH₂ (Cl 10)
  const atoms: [string, number, number][] = [['C', 0, 0], ['C', 1, 0], ['C', -1, 0], ['C', 2, 1], ['C', 2, -1], ['Br', 3, -1],
    ['C', -2, 1], ['Cl', -3, 1], ['C', -2, -1], ['Cl', -3, -1]];
  it('ranks CH(¹³CH₃)(CH₂Br) above CH(CH₂Cl)₂', () => {
    const m = readMol(mol(atoms, [[1, 2], [1, 3], [2, 4], [2, 5], [5, 6], [3, 7], [7, 8], [3, 9], [9, 10]], [[4, 13]]))!;
    expect(rankPair(m, 0, 1, 2)).toBeGreaterThan(0);
    expect(rankPair(m, 0, 2, 1)).toBeLessThan(0);
  });
});

describe('axial labels on a large polycyclic aromatic finish quickly', () => {
  // A flake of fused benzene rings cut from the graphene (honeycomb) lattice, about the size of
  // a C₆₀ or ovalene (C₃₂H₁₄) graph, with every bond aromatic: each atom's two ring branches look
  // alike for many spheres, the case that made the ranking explore without end.
  function flake(radius: number) {
    const pts: [number, number][] = [];
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      const x = 1.5 * (i + j), y = (Math.sqrt(3) / 2) * (i - j);
      for (const p of [[x, y], [x + 1, y]] as [number, number][]) if (Math.hypot(p[0] - 0.5, p[1]) <= radius) pts.push(p);
    }
    const near = (p: [number, number], q: [number, number]) => Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1]) - 1) < 1e-6;
    let keep = pts;
    // drop atoms left hanging by one bond, so every atom is in a ring
    for (;;) { const k = keep.filter((p) => keep.filter((q) => near(p, q)).length >= 2); if (k.length === keep.length) break; keep = k; }
    const bonds: [number, number, number, number][] = [];
    keep.forEach((p, a) => keep.forEach((q, b) => { if (b > a && near(p, q)) bonds.push([a + 1, b + 1, 4, 0]); }));
    return { atoms: keep.map(([x, y]) => ['C', x, y] as [string, number, number]), bonds };
  }
  const molfile = (atoms: [string, number, number][], bonds: [number, number, number, number][]) => {
    const f = (v: number) => v.toFixed(4).padStart(10), i3 = (v: number) => String(v).padStart(3);
    return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([s, x, y]) => `${f(x)}${f(y)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b, o, st]) => `${i3(a)}${i3(b)}${i3(o)}${i3(st)}`), 'M  END', ''].join('\n');
  };
  it('ranks the two ring branches of ten inner atoms of a 42-atom flake within a second', () => {
    const { atoms, bonds } = flake(4.6);
    expect(atoms.length).toBe(42);
    const m = readMol(molfile(atoms, bonds))!;
    const inner = m.atoms.map((_, c) => c).filter((c) => m.nbrs[c].length === 3).slice(0, 10);
    expect(inner).toHaveLength(10);
    const t = performance.now();
    for (const c of inner) rankPair(m, c, m.nbrs[c][0].to, m.nbrs[c][1].to);
    expect(performance.now() - t).toBeLessThan(1000);
  }, 20000);
  it('finds no axis on aryl bonds drawn flat, though another bond is wedged, within a second', () => {
    const { atoms, bonds } = flake(4.6);
    // a phenyl on each atom at the edge (one ring bond short), and one wedge on a methyl far away
    const all = [...atoms], allBonds = [...bonds];
    const deg = (k: number) => bonds.filter((b) => b[0] === k + 1 || b[1] === k + 1).length;
    atoms.forEach(([, x, y], k) => {
      if (deg(k) !== 2) return;
      const r = Math.hypot(x - 0.5, y), ux = (x - 0.5) / r, uy = y / r, first = all.length + 1;
      for (let j = 0; j < 6; j++) {
        const cx = x + ux * 2, cy = y + uy * 2, t = Math.atan2(-uy, -ux) + (j * Math.PI) / 3;
        all.push(['C', cx + Math.cos(t), cy + Math.sin(t)]);
        allBonds.push([first + j, first + ((j + 1) % 6), j % 2 ? 1 : 2, 0]);
      }
      allBonds.push([k + 1, first, 1, 0]);
    });
    all.push(['C', 40, 40], ['C', 41, 40]);
    allBonds.push([all.length - 1, all.length, 1, 1]);
    const t = performance.now();
    const tags = axialTags(molfile(all, allBonds));
    expect(performance.now() - t).toBeLessThan(1000);
    expect(tags).toEqual({ bonds: [], atoms: [] });
  }, 20000);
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

describe('a delocalized carboxylate or nitro O drawn with one 1.5 bond gains no hydrogen', () => {
  // The acetate ion, CH₃CO₂⁻ (PubChem CID 175), has its two C–O bonds alike (bond order 1.5 each)
  // and no H on either O; nitromethane, CH₃NO₂ (PubChem CID 6375), likewise has none on its O.
  it('acetate drawn with two 1.5 C–O bonds: neither O has a hydrogen', () => {
    const doc = new Doc();
    const os = doc.edit('a', () => {
      const me = doc.addAtom(0, 0, 6).id, c = doc.addAtom(14, 0, 6).id;
      doc.addBond(me, c);
      const o1 = doc.addAtom(21, 12, 8).id, o2 = doc.addAtom(21, -12, 8).id;
      doc.addBond(c, o1, 1.5);
      doc.addBond(c, o2, 1.5);
      return [o1, o2];
    });
    expect(os.map((o) => implicitHydrogens(8, doc.valenceSum(o), 0))).toEqual([0, 0]);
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
  it('reads Am, Cm, Pm, Es, No and Bk as the groups they name, and NiPr2 as diisopropylamino', () => {
    // (plumbing: these element symbols are written as group labels, Am amyl among them, and the
    // app keeps them as groups, its GROUP_LIKE list.) NiPr₂ is diisopropylamino, –N(CH(CH₃)₂)₂,
    // as in LDA, lithium diisopropylamide, LiN(iPr)₂ (PubChem CID 2724682)
    expect(['Am', 'Cm', 'Pm', 'Es', 'No', 'Bk', 'NiPr2'].map(label)).toEqual([false, false, false, false, false, false, false]);
  });
  it('reads L2PdCl2, Cs2CO3 and LiNMe2 as metals though another atom comes first in the group', () => {
    // a palladium(II) dichloride with two ligands, caesium carbonate (PubChem CID 10796) and
    // lithium dimethylamide (PubChem CID 10931048): each holds the metal written first
    expect(['L2PdCl2', 'Cs2CO3', 'LiNMe2'].map(label)).toEqual([true, true, true]);
  });
  it('isMetalLabel says PtBu2 and MOMO are not metals and keeps M, MLn and [M]', () => {
    expect(['PtBu2', 'MOMO', 'NiPr2'].map(isMetalLabel)).toEqual([false, false, false]);
    expect(['M', 'MLn', '[M]', 'PtCl2', 'NiCl2'].map(isMetalLabel)).toEqual([true, true, true, true, true]);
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
