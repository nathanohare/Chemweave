// @vitest-environment jsdom
//
// High-severity batch coordinators #795 (from #190 and #393): a contracted label's stereo survives
// Expand Label, and a mirror image meant to keep the molecule keeps the Tebbe reagent readable.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { expandSmiles, expandWithMolblock, labelSmiles } from '../src/chem/expand';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { countElectrons } from '../src/chem/electrons';
import { addMolfile } from '../src/io/chem-formats';
import { buildPose } from '../src/chem/pose3d';
import { anglesTurn } from '../src/chem/perspective';
import { flatStandIn, stepRing, viewRingOf } from '../src/chem/ring-views';
import { prepareTurn, stillMeans, structuresOf, type PerspectiveHost } from '../src/editor/perspective';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); }, 30000);
const canon = (smi: string) => { const m = RDKit.get_mol(smi); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };
const smilesOf = (doc: Doc) => canon(toMolfile(doc, doc.atoms.keys()).molblock);

describe('a label holding a group with stereo, drawn out (#795, from #190)', () => {
  // (the group as a contracted label keeps it, its first atom where it joins; the whole molecule
  // read with the OH on that atom: (S)- and (R)-butan-2-ol, trans-2-methylcyclohexanol, D-alanine's
  // side reversed; each compared with RDKit's reading of the SMILES written out, OpenSMILES 3.9)
  for (const g of ['[C@H](C)CC', '[C@@H](C)CC', '[C@@H]1CCCC[C@H]1C', '/C=C/C', '/C=C\\C']) {
    it(`keeps ${g} when Expand Label draws it out`, () => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        const o = doc.addAtom(0, 0, 8);
        const x = doc.addAtom(doc.style.bondLength, 0, 6, { label: 'Xx', group: g });
        doc.addBond(o.id, x.id);
        id = x.id;
      });
      const mb = smilesMolblock(RDKit, expandSmiles(doc, id, labelSmiles(doc.atoms.get(id)!, 1)!))!;
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, mb));
      expect(smilesOf(doc)).toBe(canon('O' + g));
    });
  }
});

describe('the Tebbe reagent mirrored (#795, from #393)', () => {
  // Cp2Ti(μ-CH2)(μ-Cl)AlMe2: the chloride's bond to aluminum is the one it gives (an ate complex,
  // Cl⁺–Al⁻), whichever way round the drawing is. Mirrored, it was given to Ti instead, leaving Al
  // with four ordinary bonds, which the chemistry engine can't read.
  const want = () => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('tebbe')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    return smilesOf(doc);
  };
  it('reads the same placed mirrored as placed as drawn', () => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('tebbe')!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror: true }));
    expect(want()).not.toBeNull();
    expect(smilesOf(doc)).toBe(want());
    // (and its titanium is still Ti(IV), d0, 16 electrons, as drawn the right way round)
    const ti = [...doc.atoms.values()].find((a) => a.z === 22)!;
    expect(countElectrons(doc, ti.id).filter((c) => c.symbol === 'Ti').map((c) => [c.oxidation, c.dn, c.electrons])).toEqual([[4, 0, 16]]);
  });
});

describe('a chloride bridging two transition metals (#795 review)', () => {
  // Cl has one bond of its own (IUPAC valence 1), so one of its two bonds to metals is the pair it
  // gives. Which one must not depend on which metal was drawn first: the same structure drawn in
  // either order writes the same bonds.
  const datives = (first: number, second: number) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const cl = doc.addAtom(0, 0, 17);
      doc.addBond(cl.id, doc.addAtom(-30, 0, first).id);
      doc.addBond(cl.id, doc.addAtom(30, 0, second).id);
    });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n');
    const el = (n: number) => lines[3 + n].slice(31, 34).trim();
    return lines.slice(7, 9).filter((l) => l.slice(6, 9).trim() === '9').map((l) => el(+l.slice(3, 6)));
  };
  it('gives the same bond whichever metal was drawn first', () => {
    expect(datives(22, 40)).toEqual(datives(40, 22));
    expect(datives(22, 40)).toHaveLength(1);
  });
});

describe('bridging chlorides spread their pairs over the metals (#1136 outside review)', () => {
  // Al2Cl6 has two bridging Cl, each giving a pair to the other Al, so each Al is four-coordinate
  // with one formal negative charge (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
  // 1997, ch. 7, the Al2Cl6 dimer); the mixed Al/Ga dimer is written the same way.
  const dimer = (m1: number, m2: number, flip: boolean) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const a = doc.addAtom(-20, 0, m1), b = doc.addAtom(20, 0, m2);
      const top = doc.addAtom(0, -15, 17), bot = doc.addAtom(0, 15, 17);
      // (drawn either way round: which metal each bridge was drawn to first)
      for (const [x, y] of flip ? [[b, top], [a, top], [a, bot], [b, bot]] : [[top, a], [top, b], [bot, b], [bot, a]]) doc.addBond(x.id, y.id);
      for (const [m, dx] of [[a, -1], [b, 1]] as const) for (const dy of [-1, 1]) doc.addBond(m.id, doc.addAtom(m.x + 15 * dx, 12 * dy, 17).id);
    });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n');
    const el = (n: number) => lines[3 + n].slice(31, 34).trim();
    const charges = new Map<string, number[]>();
    for (const l of lines.filter((x) => x.startsWith('M  CHG'))) {
      const p = l.trim().split(/\s+/).slice(3).map(Number);
      for (let i = 0; i < p.length; i += 2) charges.set(el(p[i]), [...(charges.get(el(p[i])) ?? []), p[i + 1]]);
    }
    return { metals: [m1, m2].map((z) => (z === 13 ? 'Al' : 'Ga')), charges };
  };
  for (const [m1, m2] of [[13, 13], [13, 31]]) for (const flip of [false, true]) {
    it(`gives each metal of ${m1 === m2 ? 'Al2Cl6' : 'AlGaCl6'} one pair (${flip ? 'drawn the other way' : 'as drawn'})`, () => {
      const { metals, charges } = dimer(m1, m2, flip);
      const neg = [...new Set(metals)].flatMap((m) => (charges.get(m) ?? []).filter((q) => q < 0));
      expect(neg).toEqual([-1, -1]);
      expect(charges.get('Cl')).toEqual([1, 1]);
    });
  }
  it('keeps a Ti=O double bond when the O also bonds a lighter metal', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ti = doc.addAtom(0, 0, 22), o = doc.addAtom(15, 0, 8), mg = doc.addAtom(30, 0, 12);
      doc.addBond(ti.id, o.id, 2);
      doc.addBond(o.id, mg.id, 1);
    });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n');
    const tio = lines.slice(7, 9).find((l) => +l.slice(0, 3) === 1 && +l.slice(3, 6) === 2)!;
    expect(tio.slice(6, 9).trim()).toBe('2');
  });
});

describe('fused and bridged templates drawn in perspective read their configuration by depth (#795, from #393)', () => {
  const placed = (id: string, mirror = false) => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror }));
    return smilesOf(doc);
  };
  // cis ring fusions, as the templates are named (the trans forms are different compounds).
  // cis-Hydrindane is PubChem CID 643587, C1CC[C@H]2CCC[C@H]2C1: written the same way round (one
  // ring opened, the fusion atoms, the other ring, the second fusion atom, the first ring closed),
  // the two fusion atoms carry the same mark in a cis fusion. cis-Bicyclo[3.3.0]octane and
  // cis-decahydroazulene are written below on that pattern; the trans forms have opposite marks.
  it('cis-bicyclo[3.3.0]octane is cis', () => {
    expect(placed('bicyclo330')).toBe(canon('C1C[C@H]2CCC[C@H]2C1'));
    expect(placed('bicyclo330', true)).toBe(canon('C1C[C@H]2CCC[C@H]2C1'));
    expect(canon('C1C[C@H]2CCC[C@H]2C1')).not.toBe(canon('C1C[C@H]2CCC[C@@H]2C1'));
  });
  it('cis-perhydroazulene is cis', () => {
    expect(placed('perhydroazulene')).toBe(canon('C1CC[C@H]2CCC[C@H]2CC1'));
    expect(canon('C1CC[C@H]2CCC[C@H]2CC1')).not.toBe(canon('C1CC[C@H]2CCC[C@@H]2CC1'));
  });
  it('camphor reads as one enantiomer, the one its 3-D shape is, placed mirrored too (turned over, as a template placed mirrored is)', () => {
    // (1R,4R)-camphor, PubChem CID 159055, and (1S,4S)-camphor, CID 444294 (isomeric SMILES)
    const got = placed('camphor');
    expect([canon('C[C@@]12CC[C@@H](C1(C)C)CC2=O'), canon('C[C@]12CC[C@H](C1(C)C)CC2=O')]).toContain(got);
    expect(got).toBe(canon(templateXyzSmiles('camphor')));
    expect(placed('camphor', true)).toBe(got);
  });
});

describe('a cage bonded to a ring drawn as a chair keeps its configuration (#1136 outside review)', () => {
  // cis-bicyclo[3.3.0]octane with a cyclohexyl on C3, the cyclohexane then drawn as a chair: a
  // redraw changes no configuration, so the SMILES read before and after are the same (the ring
  // fusion cis, as the template is named; C3's face, never drawn, stays open)
  for (const mirror of [false, true]) it(`reads the same after Chair${mirror ? ' (placed mirrored)' : ''}`, () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.bulk(() => {
      placeTemplate(doc, templateById('bicyclo330')!, { ...freePlacement({ x: 200, y: 200 }, L), mirror });
      const a0 = [...doc.atoms.values()].reduce((m, a) => (a.x > m.x ? a : m));
      for (let k = 0; k < 6; k++) { const t = (180 + 60 * k) * Math.PI / 180; ring.push(doc.addAtom(a0.x + 2 * L + L * Math.cos(t), a0.y + L * Math.sin(t)).id); }
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
      doc.addBond(a0.id, ring[0], 1);
    });
    const before = smilesOf(doc);
    expect(before).toBe(canon('C1CCC(C2C[C@H]3CCC[C@H]3C2)CC1'));
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    doc.edit('Chair', () => { stepRing(doc, got.ring, 'chair'); });
    expect(smilesOf(doc)).toBe(before);
  });
});

describe('a cage reads no configuration for atoms it didn\'t draw (#1136 outside review)', () => {
  // cis-bicyclo[3.3.0]octane with a sec-butyl on C3 (its centre's face never drawn)
  const build = (mark: (doc: Doc, fusion: number[], centre: number) => void) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let centre = 0;
    doc.bulk(() => {
      placeTemplate(doc, templateById('bicyclo330')!, freePlacement({ x: 200, y: 200 }, L));
      const a0 = [...doc.atoms.values()].reduce((m, a) => (a.x > m.x ? a : m));
      const c = doc.addAtom(a0.x + L, a0.y);
      const me = doc.addAtom(c.x + L / 2, c.y - L * 0.8);
      const et = doc.addAtom(c.x + L / 2, c.y + L * 0.8);
      const et2 = doc.addAtom(et.x + L, et.y);
      doc.addBond(a0.id, c.id, 1); doc.addBond(c.id, me.id, 1); doc.addBond(c.id, et.id, 1); doc.addBond(et.id, et2.id, 1);
      centre = c.id;
    });
    const fusion = [...doc.atoms.keys()].filter((id) => doc.degree(id) === 3 && id !== centre && [...doc.adj.get(id)!].every((b) => doc.atoms.get(doc.bonds.get(b)!.a1 === id ? doc.bonds.get(b)!.a2 : doc.bonds.get(b)!.a1)!.depth !== undefined));
    doc.edit('Mark', () => mark(doc, fusion, centre));
    return { doc, centre, fusion };
  };
  const wedgedFrom = (doc: Doc) => new Set([...(flatStandIn(doc, new Set(doc.atoms.keys()))?.bonds.values() ?? [])].filter((b) => b.display === 'wedge' || b.display === 'hashWedge').map((b) => b.a1));
  it('a centre placed by Turn in 3-D (an xyz, the conformer\'s guess) gets no wedge', () => {
    const { doc, centre } = build((d, _f, c) => {
      // as Turn in 3-D leaves the chain: depths and an xyz on each atom it placed
      for (const id of [...d.fragmentOf(c)].filter((id) => d.atoms.get(id)!.depth === undefined)) {
        const a = d.atoms.get(id)!;
        const z = id === c ? 0 : (id % 2 ? 9 : -9);
        d.updateAtom(id, { depth: z, xyz: [a.x, a.y, z] });
      }
    });
    expect(wedgedFrom(doc).has(centre)).toBe(false);
  });
  it('a ring-fusion atom with an H-Dot gets no wedge (its dot says its face)', () => {
    const { doc, fusion } = build((d, f) => { d.updateAtom(f[0], { hDot: 'dot' }); });
    expect(fusion.length).toBe(2);
    expect(wedgedFrom(doc).has(fusion[0])).toBe(false);
    expect(wedgedFrom(doc).has(fusion[1])).toBe(true);
  });
});

/** A template's own 3-D shape (its xyz) as SMILES, read by RDKit from 3-D (no drawing involved). */
function templateXyzSmiles(id: string): string {
  const t = templateById(id) as unknown as { atoms: [number, number, string][]; bonds: [number, number, number][]; xyz: [number, number, number][] };
  const f = (v: number) => v.toFixed(4).padStart(10);
  const lines = ['', '  xyz', '', `${String(t.atoms.length).padStart(3)}${String(t.bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...t.atoms.map((a, i) => `${f(t.xyz[i][0])}${f(t.xyz[i][1])}${f(t.xyz[i][2])} ${a[2].padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...t.bonds.map(([a, b, o]) => `${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String(o).padStart(3)}  0`), 'M  END'];
  const m = RDKit.get_mol(lines.join('\n'));
  try { return m.get_smiles(); } finally { m.delete(); }
}

describe('Turn in 3-D reads no configuration a drawing didn\'t give (review of #795)', () => {
  // A structure turned with its real shape gets the depths of a conformer built for the turn; where
  // the drawing left a ring fusion or centre open, that conformer's is a guess, and must not be read.
  const host: PerspectiveHost = {
    pose: async (molblock, cues, L) => buildPose(molblock, cues, L),
    smiles: async (molblock) => canon(molblock),
  };
  const drawn = (smi: string) => {
    const m = RDKit.get_mol(smi);
    const doc = new Doc();
    doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
    m.delete();
    return doc;
  };
  const turned = async (doc: Doc) => {
    const want = smilesOf(doc);
    const prep = await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host);
    doc.bulk(() => prep.turn.apply(doc, anglesTurn(35, 50, 10), true));
    return { want, got: smilesOf(doc), still: await stillMeans(doc, prep.turn, host) };
  };
  // (decalin, hydrindane, bicyclo[3.3.0]octane, 2-methylnorbornane and a steroid skeleton, all drawn
  // flat with no stereo)
  for (const smi of ['C1CCC2CCCCC2C1', 'C1CCC2CCCC2C1', 'C1CC2CCCC2C1', 'CC1CC2CCC1C2', 'C1CCC2C(C1)CCC1C2CCC2CCCC12']) {
    it(`${smi} turned keeps its meaning`, async () => {
      const r = await turned(drawn(smi));
      expect(r.got).toBe(r.want);
      expect(r.still).toBe(true);
    }, 120_000);
  }
  it('a camphor template turned keeps the configuration its shape gave', async () => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('camphor')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    const r = await turned(doc);
    expect(r.want).toMatch(/@/);
    expect(r.got).toBe(r.want);
  }, 120_000);
});
