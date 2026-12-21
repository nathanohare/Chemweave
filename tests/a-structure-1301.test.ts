// Structure chemistry lows of batch 1301: labeled ring carbons, labels with a bond at a later atom,
// η-bonded ligands, R group counts, formula digits, joins and expansions. Structures are textbook ones,
// drawn here; each test fails on the code before its fix.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { circleRings, kekulize } from '../src/chem/aromatic';
import { selectedGroup } from '../src/chem/group-smiles';
import { atomWarnings } from '../src/chem/warnings';
import { mergeAtom } from '../src/chem/join';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { labelGraph, NICKNAMES } from '../src/chem/labels';
import { rNumberDigits } from '../src/chem/r-numbers';
import { chargedGroupSmiles, type NewmanMol } from '../src/chem/newman';
import { readSpecies } from '../src/chem/species';
import { moleculeSignature } from '../src/chem/template-choices';
import { freePlacement, templateBondEndsLeftOut, templateById, type Template } from '../src/chem/templates';
import { formulaMatches } from '../src/text/chemtext';
import { formulaMatches as siFormulaMatches } from '../src/si/chemtext';
import { chargeDigitEdits } from '../src/text/charge-digits';
import { oneBySalt } from '../src/ui/shell-guards';

interface Mol { get_smiles(): string; get_molblock(): string; delete(): void }
let RDKit: { get_mol(s: string): Mol | null };
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const load = require('@rdkit/rdkit') as () => Promise<typeof RDKit>;
  RDKit = await load();
});
const canonical = (smiles: string): string | null => {
  const m = RDKit.get_mol(smiles);
  if (!m) return null;
  const s = m.get_smiles();
  m.delete();
  return s;
};

const L = 14.4;
type Extra = { label?: string; charge?: number };
/** A regular ring of carbons joined by `orders` in turn, with labels and charges on some of them. */
function ring(orders: number[], on: Record<number, Extra> = {}): { doc: Doc; ids: number[] } {
  const doc = new Doc(), n = orders.length, r = L / (2 * Math.sin(Math.PI / n));
  let ids: number[] = [];
  doc.edit('ring', () => {
    ids = orders.map((_, i) => doc.addAtom(r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n), 6, on[i] ?? {}).id);
    orders.forEach((o, i) => doc.addBond(ids[i], ids[(i + 1) % n], o, 'solid', o === 1.5 ? { circle: true } : {}));
  });
  return { doc, ids };
}
const circled = (n: number, on?: Record<number, Extra>) => ring(Array<number>(n).fill(1.5), on);

// Cyclopentadienide (C5H5−) and tropylium (C7H7+) are aromatic with six π electrons: the charged carbon
// has no double bond in the ring (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 7;
// IUPAC Gold Book, "Hückel (4n + 2) rule"). Cycloheptatrienide would have eight and is not circled.
describe('a ring carbon with a label and a charge', () => {
  it('is circled by Circle Rings whether the charge is typed or on the atom', () => {
    for (const c of [{ label: 'CH-' }, { label: 'C-' }, { label: 'CMe-' }, { label: 'CMe', charge: -1 }]) {
      const { doc } = ring([1, 2, 1, 2, 1], { 0: c });
      doc.edit('circle', () => { expect(circleRings(doc, []), JSON.stringify(c)).toBe(1); });
    }
    const { doc } = ring([1, 2, 1, 2, 1, 2, 1], { 0: { label: 'CH+' } });
    doc.edit('circle', () => { expect(circleRings(doc, [])).toBe(1); });
  });
  it('is not circled where the label leaves no lone pair or empty orbital in the ring', () => {
    for (const c of [{ label: 'CH2' }, { label: 'CH2-' }, { label: 'CMe2', charge: -1 }, { label: 'CH+' }]) {
      const { doc } = ring([1, 2, 1, 2, 1], { 0: c });
      doc.edit('circle', () => { expect(circleRings(doc, []), JSON.stringify(c)).toBe(0); });
    }
  });
  it('counts two ring bonds, not three, as the plain one does', () => {
    for (const c of [{ charge: -1 }, { label: 'CH', charge: -1 }, { label: 'CH-' }, { label: 'CMe', charge: -1 }]) {
      const { doc, ids } = circled(5, { 0: c });
      expect(doc.valenceSum(ids[0]), JSON.stringify(c)).toBe(2);
    }
    // (a phenyl anion's carbon keeps its double bond: the lone pair is in the ring's plane)
    const { doc, ids } = circled(6, { 0: { label: 'C-' } });
    expect(doc.valenceSum(ids[0])).toBe(3);
  });
  it('gives no valence warning with a methyl on it, and still warns in a six-membered ring', () => {
    for (const c of [{ label: 'CMe', charge: -1 }, { label: 'CMe-' }]) {
      const five = circled(5, { 0: c });
      expect(atomWarnings(five.doc, five.doc.atoms.get(five.ids[0])!)).toEqual([]);
      const six = circled(6, { 0: c });
      expect(atomWarnings(six.doc, six.doc.atoms.get(six.ids[0])!)).toHaveLength(1);
    }
  });
  it('a carboxylate written on the ring carbon keeps its own charge', () => {
    // (C–CO2 with a −: the charge is the carboxylate's (IUPAC 2013 Recommendations, P-72.2.2.2), so this ring is no anion)
    const { doc } = ring([1, 2, 1, 2, 1], { 0: { label: 'CCO2', charge: -1 } });
    doc.edit('circle', () => { expect(circleRings(doc, [])).toBe(0); });
  });
  it('is written in a group\'s SMILES as the plain one is', () => {
    const want = canonical('[cH-]1cccc1');
    for (const c of [{ label: 'C', charge: -1 }, { label: 'C-' }, { label: 'CH', charge: -1 }, { label: 'CH-' }]) {
      const { doc, ids } = circled(5, { 0: c });
      const got = selectedGroup(doc, ids);
      expect('smiles' in got ? canonical(got.smiles.replace(/\*/g, '')) : got.error, JSON.stringify(c)).toBe(want);
    }
    // (methylcyclopentadienide, no source needed: the ring drawn here, with a methyl for one H)
    const { doc, ids } = circled(5, { 0: { label: 'CMe', charge: -1 } });
    const got = selectedGroup(doc, ids);
    expect('smiles' in got ? canonical(got.smiles) : got.error).toBe(canonical('C[c-]1cccc1'));
  });
  it('in a benzo ring beside a pyrrole NH takes the ring\'s double bond, so the N keeps its H', () => {
    // (indole: N1 has the H; Clayden, as above, ch. 29. An aryl anion's lone pair is not one of the ring's π electrons)
    const draw = (c: Extra) => {
      const doc = new Doc();
      let n = 0;
      doc.edit('indole', () => {
        const six = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos(Math.PI * i / 3), L * Math.sin(Math.PI * i / 3), 6, i === 3 ? c : {}).id);
        for (let i = 0; i < 6; i++) doc.addBond(six[i], six[(i + 1) % 6], 1.5);
        n = doc.addAtom(30, 0, 7).id;
        const c2 = doc.addAtom(36, 12, 6).id, c3 = doc.addAtom(25, 20, 6).id;
        for (const [a, b] of [[six[0], n], [n, c2], [c2, c3], [c3, six[1]]]) doc.addBond(a, b, 1.5);
      });
      return doc.valenceSum(n);
    };
    expect(draw({ charge: -1 })).toBe(2);
    expect(draw({ label: 'C', charge: -1 })).toBe(2);
    expect(draw({ label: 'C-' })).toBe(2);
  });
});

describe('a label on a ring with a bond that meets a later atom of it', () => {
  it('has room for the ring\'s double bond: that bond is the later atom\'s', () => {
    // (ethylbenzene: the ring carbon's CH2 carries the methyl. (no source needed: carbon makes four bonds))
    const { doc, ids } = circled(6, { 0: { label: 'CCH2' } });
    doc.edit('methyl', () => { doc.addBond(ids[0], doc.addAtom(40, 0, 6).id, 1, 'solid', { beginAttach: 2 }); });
    doc.edit('kekulize', () => { expect(kekulize(doc, [])).toBe(1); });
    const at = (doc.adj.get(ids[0]) ?? []).map((b) => doc.bonds.get(b)!.order).sort();
    expect(at).toEqual([1, 1, 2]);
  });
});

describe('turning circles back into double bonds', () => {
  it('counts every ring of a fused system that has no pattern, as it counts those it changes', () => {
    // (naphthalene with a saturated carbon for one CH: nine sp² carbons are left, and an odd number can't pair; no source needed)
    const doc = new Doc();
    const bonds: number[] = [];
    doc.edit('fused', () => {
      const p = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos(Math.PI * i / 3), L * Math.sin(Math.PI * i / 3), 6).id);
      const q = Array.from({ length: 4 }, (_, i) => doc.addAtom(30 + i * 3, i * 10, 6).id);
      const add = (a: number, b: number) => bonds.push(doc.addBond(a, b, 1.5, 'solid', { circle: true }).id);
      for (let i = 0; i < 6; i++) add(p[i], p[(i + 1) % 6]);
      add(p[0], q[0]); add(q[0], q[1]); add(q[1], q[2]); add(q[2], q[3]); add(q[3], p[1]);
      // (two methyls on q[0]: a saturated carbon)
      doc.addBond(q[0], doc.addAtom(60, 0, 6).id, 1); doc.addBond(q[0], doc.addAtom(60, 10, 6).id, 1);
    });
    const failed = { rings: 0 };
    // (one bond of the first ring picked, one only in that ring)
    doc.edit('kekulize', () => { expect(kekulize(doc, [bonds[3]], failed)).toBe(-1); });
    expect(failed.rings).toBe(2);
  });
});

describe('joining and expanding atoms', () => {
  it('Join drops the place on the lost atom\'s label and keeps the far end\'s', () => {
    const doc = new Doc();
    let keep = 0, drop = 0, far = 0;
    doc.edit('d', () => {
      keep = doc.addAtom(0, 0, 6).id;
      drop = doc.addAtom(1, 0, 6, { label: 'CH2NH2' }).id;
      far = doc.addAtom(30, 0, 6, { label: 'CH2OH' }).id;
      doc.addBond(drop, far, 1, 'solid', { beginAttach: 4, endAttach: 4 });
      mergeAtom(doc, keep, drop);
    });
    const b = doc.bondBetween(keep, far)!;
    expect([b.beginAttach, b.endAttach]).toEqual([undefined, 4]);
  });
  it('and the same for a bond drawn the other way round', () => {
    const doc = new Doc();
    let keep = 0, far = 0;
    doc.edit('d', () => {
      keep = doc.addAtom(0, 0, 6).id;
      const drop = doc.addAtom(1, 0, 6, { label: 'CH2NH2' }).id;
      far = doc.addAtom(30, 0, 6, { label: 'CH2OH' }).id;
      doc.addBond(far, drop, 1, 'solid', { beginAttach: 4, endAttach: 4 });
      mergeAtom(doc, keep, drop);
    });
    const b = doc.bondBetween(keep, far)!;
    expect([b.beginAttach, b.endAttach]).toEqual([4, undefined]);
  });
  it('a label that gives a metal its lone pair, expanded, keeps where the bond meets the metal\'s label', () => {
    // (an amine is an L ligand: Hartwig, Organotransition Metal Chemistry, 2010, ch. 2)
    const doc = new Doc();
    let metal = 0, lab = 0;
    doc.edit('d', () => {
      metal = doc.addAtom(0, 0, 78, { label: 'Cl2Pt' }).id;
      lab = doc.addAtom(30, 0, 6, { label: 'CH2NH2' }).id;
      doc.addBond(metal, lab, 1, 'solid', { beginAttach: 4, endAttach: 4 });
    });
    const m = RDKit.get_mol(expandSmiles(doc, lab, oneBondSmiles(doc, doc.atoms.get(lab)!)!))!;
    const mb = m.get_molblock();
    m.delete();
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
    const b = [...doc.bonds.values()].find((x) => x.a1 === metal || x.a2 === metal)!;
    expect(b.display).toBe('dative');
    expect(b.a2 === metal ? b.endAttach : b.beginAttach).toBe(4);
  });
});

describe('η-bonded ligands', () => {
  const chain = (os: number[], labels: (string | null)[] = []) => {
    const doc = new Doc();
    let fe = 0;
    let c: number[] = [];
    doc.edit('d', () => {
      fe = doc.addAtom(0, 20, 26).id;
      c = os.concat(0).map((_, i) => doc.addAtom(-14 + 14 * i, -10 - (i % 2) * 8, 6, labels[i] ? { label: labels[i]! } : {}).id);
      os.forEach((o, i) => doc.addBond(c[i], c[i + 1], o));
      bondHapto(doc, fe, c);
    });
    return { doc, fe, c };
  };
  it('an allene bonded through its middle is a neutral four-electron ligand, an allyl still LX', () => {
    // (each C=C gives a metal two electrons, an allyl three as LX: Miessler, Fischer and Tarr,
    // Inorganic Chemistry, 5th ed., 2014, section 13.3.1, Table 13.1; Green, J. Organomet. Chem. 1995, 500, 127)
    for (const labels of [[], ['CH2', 'C', 'CH2']]) {
      const a = chain([2, 2], labels);
      const [m] = countElectrons(a.doc, a.fe);
      expect([m.l, m.x]).toEqual([2, 0]);
    }
    const b = chain([1, 2]);
    const [m] = countElectrons(b.doc, b.fe);
    expect([m.l, m.x]).toEqual([1, 1]);
  });
  it('an allyl or Cp labeled CH2 and CH gives no warning however its double bonds are drawn', () => {
    // (η³-C3H5 is CH2–CH–CH2 and η⁵-C5H5 five CH: Miessler, as above)
    for (const os of [[1, 2], [2, 1], [1.5, 1.5], [1, 1]]) {
      const { doc, c } = chain(os, ['CH2', 'CH', 'CH2']);
      expect(c.flatMap((id) => atomWarnings(doc, doc.atoms.get(id)!)), String(os)).toEqual([]);
    }
    for (const os of [[1, 2, 1, 2, 1], [1, 1, 1, 1, 1]]) {
      const { doc, ids } = ring(os, Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, { label: 'CH' }])));
      doc.edit('Fe', () => { bondHapto(doc, doc.addAtom(0, 40, 26).id, ids); });
      expect(ids.flatMap((id) => atomWarnings(doc, doc.atoms.get(id)!)), String(os)).toEqual([]);
    }
  });
  it('a carbon short of bonds is still said, on the ligand and off the metal', () => {
    const { doc, c } = chain([1, 2], ['CH', 'CH', 'CH2']);
    expect(atomWarnings(doc, doc.atoms.get(c[0])!)).toHaveLength(1);
    const free = ring([1, 1, 1, 1, 1], { 0: { label: 'CH' } });
    expect(atomWarnings(free.doc, free.doc.atoms.get(free.ids[0])!)).toHaveLength(1);
  });
  it('the tooltip of a CMe on a Cp drawn with single bonds shows C2H3, the group it is in C5H4Me', () => {
    // (Cp* is C5(CH3)5: a ring carbon and its methyl are C2H3; Miessler, as above)
    const { doc, ids } = ring([1, 1, 1, 1, 1], { 0: { label: 'CMe' } });
    doc.edit('Fe', () => { bondHapto(doc, doc.addAtom(0, 40, 26).id, ids); });
    expect(labelTip('CMe', labelTipBonds(doc, doc.atoms.get(ids[0])!))?.formula).toBe('C2H3');
  });
});

describe('R groups counted on an ion', () => {
  // (oxonium, sulfonium, selenonium and telluronium ions have three groups, R3O+, R3S+: IUPAC Gold Book,
  // "onium compounds"; tetraorganoborates and -aluminates four, [BPh4]−, [AlEt4]−: IUPAC Red Book 2005, ch. IR-7)
  const groups = (label: string) => labelGraph(label, 0)!.atoms.filter((a) => a.generic).length;
  it('OR3+, SR3+, SeR3+ and TeR3+ have three, not R³', () => {
    for (const l of ['OR3+', 'SR3+', 'SeR3+', 'TeR3+']) { expect(rNumberDigits(l), l).toEqual([]); expect(groups(l), l).toBe(3); }
    expect(groups('PhSR2+')).toBe(2);
  });
  it('BR4− and AlR4− have four, and HBR3− three', () => {
    for (const l of ['BR4-', 'AlR4−', 'GaR4-']) { expect(rNumberDigits(l), l).toEqual([]); expect(groups(l), l).toBe(4); }
    expect(groups('HBR3-')).toBe(3);
  });
  it('a neutral or overfilled one still has a numbered R', () => {
    expect(rNumberDigits('OR2')).toEqual([2]);
    expect(rNumberDigits('SR3')).toEqual([2]);
    expect(rNumberDigits('OR4+')).toEqual([2]);
    expect(rNumberDigits('BR4')).toEqual([2]);
    expect(rNumberDigits('BR4-catalyzed')).toEqual([2]);
  });
});

describe('formula digits after a named group', () => {
  // (tosylamide TsNH2, tritylamine TrNH2 and the ethers: Wuts, Greene's Protective Groups in Organic Synthesis, 5th ed., 2014)
  const words = ['TosNH2', 'TrtNH2', 'TrNH2', 'PvNH2', 'MOMO2', 'MEMO2', 'TBDMSO2', 'NsNH2', 'PMBNH2', 'Troc2O', 'SEMCl2', 'AllocNH2', 'AllylNH2', 'AdNH2', 'PMPNH2', 'HetNH2', 'BocNH2', 'TBSO2'];
  it('are lowered in captions and in the SI alike', () => {
    const text = words.join(' ');
    expect(formulaMatches(text).map((m) => m.text)).toEqual(words);
    expect(siFormulaMatches(text).map((m) => m.groups[0])).toEqual(words);
  });
  it('but not in a virus, gene or protein name', () => {
    for (const w of ['AdV5', 'MEMO1', 'NsP2', 'Ad5']) { expect(formulaMatches(w), w).toEqual([]); expect(siFormulaMatches(w), w).toEqual([]); }
  });
  it('every named group with an NH2 is read as one the label reader knows', () => {
    for (const w of words) expect(Object.keys(NICKNAMES).some((n) => w.startsWith(n)), w).toBe(true);
  });
  it('and a long word of them is checked quickly', () => {
    const t0 = performance.now();
    formulaMatches(`${'PrAcArNpTBS'.repeat(9)}!2`);
    siFormulaMatches(`${'PrAcArNpTBS'.repeat(9)}!2`);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('Raise Charge Digits reads the same groups', () => {
    // (a sulfonate's charge of two after its count of three: IUPAC Red Book 2005, IR-4.4.2.2; the ions here are made up)
    expect(chargeDigitEdits('TosPO32-', () => false).map((e) => e.start)).toEqual([6, 7]);
    expect(chargeDigitEdits('FmocPO32-', () => false).map((e) => e.start)).toEqual([7, 8]);
    expect(chargeDigitEdits('PhPO32-', () => false).map((e) => e.start)).toEqual([5, 6]);
  });
});

describe('text read as chemistry', () => {
  it('a lead or aluminum with a bond free pairs it with its neighbor, as tin does', () => {
    // (diplumbenes R2Pb=PbR2 and dialumenes RAl=AlR, formal double bonds: Fischer and Power, Chem. Rev. 2010, 110, 3877)
    const order = (t: string) => readSpecies(t, { asked: true } as never)?.graph.bonds.map((b) => b.order);
    expect(order('H2SnSnH2')).toEqual([2]);
    expect(order('H2PbPbH2')).toEqual([2]);
    expect(order('HAlAlH')).toEqual([2]);
    expect(order('H2CPbH2')).toEqual([2]);
    expect(order('H3PbPbH3')).toEqual([1]);
    expect(order('H2AlAlH2')).toEqual([1]);
  });
});

describe('a charged group with deuterium', () => {
  it('keeps it in its SMILES as atoms of their own', () => {
    // ([2H] is a deuterium atom: OpenSMILES specification, Isotopes)
    const mol = (mass: (number | undefined)[]): NewmanMol => ({
      atoms: [{ z: 6, charge: 0 }, { z: 7, charge: 1 }, ...mass.map((m) => ({ z: 1, charge: 0, ...(m ? { mass: m } : {}) }))],
      bonds: [{ a: 0, b: 1, order: 1 }, ...mass.map((_, i) => ({ a: 1, b: 2 + i, order: 1 }))],
    });
    // (no source needed: the group built above, an N⁺ with its three deuteriums written out)
    expect(canonical(chargedGroupSmiles(mol([2, 2, 2]), 1, 0)!)).toBe(canonical('[2H][N+]([2H])[2H]'));
    expect(canonical(chargedGroupSmiles(mol([2, undefined, undefined]), 1, 0)!)).toBe(canonical('[2H][NH2+]'));
    expect(chargedGroupSmiles(mol([undefined, undefined, undefined]), 1, 0)).toBe('[NH3+]');
  });
});

describe('Tab\'s template choices', () => {
  it('compare the molecule without the bond ends placing leaves out', () => {
    // (a neutral amine N takes three bonds: Clayden, as above, ch. 4)
    const t = templateById('sawhorse-staggered')!;
    const doc = new Doc();
    const n = doc.edit('a', () => {
      const nn = doc.addAtom(0, 0, 7), m1 = doc.addAtom(-14, 0, 6), m2 = doc.addAtom(0, -14, 6);
      doc.addBond(nn.id, m1.id); doc.addBond(nn.id, m2.id);
      return nn.id;
    });
    const pl = freePlacement({ x: 0, y: 0 }, 14);
    const c = { pl, existing: new Map([[0, n]]), noMerge: true };
    const out = templateBondEndsLeftOut(doc, t, pl, c);
    expect(out.size).toBe(3);
    // the template with those ends gone, its atoms renumbered
    const kept = t.atoms.map((_, i) => i).filter((i) => !out.has(i));
    const at = new Map(kept.map((i, k) => [i, k]));
    const less = {
      ...t,
      atoms: kept.map((i) => t.atoms[i]),
      ...(t.z ? { z: kept.map((i) => t.z![i]) } : {}),
      bonds: t.bonds.filter(([p, q]) => at.has(p) && at.has(q)).map(([p, q, ...r]) => [at.get(p)!, at.get(q)!, ...r]),
    } as Template;
    expect(moleculeSignature(doc, t, c)).toBe(moleculeSignature(doc, less, { ...c, existing: new Map([[at.get(0)!, n]]) }));
  });
});

describe('commands on the chosen structures', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  const body = (start: string) => { const at = main.indexOf(start); expect(at, start).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };
  const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T =>
    new Function(...Object.keys(deps), `${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return ${name};`)(...Object.values(deps)) as T;
  it('Add Caption gives a grouped salt one caption, whichever of its ions were picked', async () => {
    const doc = new Doc();
    let na = 0, cl = 0;
    doc.edit('salt', () => { na = doc.addAtom(0, 0, 11, { charge: 1 }).id; cl = doc.addAtom(20, 0, 17, { charge: -1 }).id; });
    const salt = new Set([na, cl]);
    const made: number[][] = [];
    const add = runnable<(role: string) => Promise<void>>(body('async function addTiedText('), 'addTiedText', {
      doc, chosenStructures: () => [new Set([na]), new Set([cl])], oneBySalt, saltFragment: () => salt, WHY: {}, flash: () => {}, numbering: { style: 'numbers' },
      sameDrawing: () => ({ left: () => false }), structureKeys: async () => new Map(), plainText: () => '', idText: () => '1', placeAttached: () => {},
      lookCaption: (_d: Doc, _r: string, f: Set<number>) => { made.push([...f]); return { x: 0, y: 0, runs: [{ text: 'x' }], justify: 'left' }; },
      editor: { measure: () => null, nextCompoundNumber: () => 1, changed: () => {}, typeInto: () => {}, clearSelection: () => {}, sel: { captions: new Set() } },
    });
    await add('caption');
    expect(made).toEqual([[na, cl]]);
  });
  it('Expand Label says the engine is not ready rather than that the label isn\'t chemistry', async () => {
    const said: string[] = [];
    const doc = new Doc();
    const id = doc.edit('d', () => doc.addAtom(0, 0, 6, { label: 'Boc' }).id);
    const expandLabel = runnable<(full?: boolean) => Promise<void>>(body('async function expandLabel('), 'expandLabel', {
      doc, sameDrawing: () => ({ left: () => false }), selectedSpecies: () => [], WHY: {}, expandSmiles: () => '', flash: (m: string) => said.push(m),
      engineDownText: () => 'engine loading', chem: { ready: false, smilesToMol: async () => null }, editor: { expandableLabels: () => [{ id, smiles: 'C' }], expandLabels: () => 0, sel: { atoms: new Set() } },
    });
    await expandLabel();
    expect(said.join()).not.toContain('not read as chemistry');
    expect(said).toEqual(['engine loading']);
  });
});
