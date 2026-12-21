// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { atomWarnings, isTooMany } from '../src/chem/warnings';
import { labelGraph, NICKNAMES, readAsWritten } from '../src/chem/labels';
import { FORMULA_GROUP_NAMES, rNumberDigits } from '../src/chem/r-numbers';
import { formulaDigits } from '../src/text/chemtext';
import { isFormula } from '../src/si/chemtext';
import { chargeDigitEdits } from '../src/text/charge-digits';
import { circleRings, kekulize, systemKekule } from '../src/chem/aromatic';
import { groupGraph, selectedGroup } from '../src/chem/group-smiles';
import { mergeAtom } from '../src/chem/join';
import { expandWithMolblock, inPlaceSmiles } from '../src/chem/expand';
import { bondHapto } from '../src/chem/hapto';
import { countElectrons } from '../src/chem/electrons';
import { labelTipBonds } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';

describe('formula counts and named groups', () => {
  it('uses the label reader’s names in both formula matchers', () => {
    // Greene’s Protective Groups in Organic Synthesis, 5th ed., protecting-group abbreviations.
    for (const name of FORMULA_GROUP_NAMES) expect(NICKNAMES[name], name).toBeDefined();
    for (const word of ['TosNH2', 'TrtNH2', 'MOMO2', 'TBDMSO2', 'BocNH2']) {
      expect(formulaDigits(word)).toEqual([word.length - 1]);
      expect(isFormula(word)).toBe(true);
    }
    expect(chargeDigitEdits('TosNH22+', () => false).map((e) => e.start)).toEqual([6, 7]);
  });

  it('distinguishes R counts from R numbers', () => {
    // IUPAC Gold Book, “oxonium compounds” and “sulfonium compounds”.
    for (const word of ['OR3+', 'SR3+', 'AlR3+', 'OR3⁺']) expect(rNumberDigits(word)).toEqual([]);
    expect(rNumberDigits('OR2')).toEqual([2]);
    expect(rNumberDigits('OR3+HCl')).toEqual([2]);
    expect(labelGraph('OR3+', 0)?.atoms.filter((a) => a.dummy)).toHaveLength(3);
  });
});

describe('label attachments', () => {
  it('checks the combined load of plain metal lines on a later atom', () => {
    // Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., chs. 12 and 15.
    // Miessler, Inorganic Chemistry, 5th ed., ch. 9, amine lone-pair donation.
    for (const label of ['CH2S', 'CH2PH', 'CH2NH2']) {
      const d = new Doc();
      const a = d.edit('Draw', () => {
        const l = d.addAtom(0, 0, 6, { label });
        for (const y of [-14, 14]) d.addBond(l.id, d.addAtom(20, y, 78).id, 1, 'solid', { beginAttach: 3 });
        return l;
      });
      expect(atomWarnings(d, a).some(isTooMany), label).toBe(true);
    }
  });

  it('compares isotope and charge before using attachment character indices', () => {
    // IUPAC Red Book 2005, IR-3.3, isotope notation.
    const g = labelGraph('CH2CH2', 2)!;
    for (const extra of [{ iso: 13 }, { charge: -1 }]) {
      const kept = { ...g, atoms: g.atoms.map((a, i) => i ? { ...a, ...extra } : a) };
      expect(readAsWritten(g, kept)).toBe(false);
    }
  });

  it('refuses a fifth bond to carbon when a later attachment cannot fit', () => {
    // Clayden, Organic Chemistry, 2nd ed., ch. 4, carbon has four bonds.
    const d = new Doc();
    const [f, a, cl] = d.edit('Draw', () => {
      const f = d.addAtom(0, 0, 9), a = d.addAtom(14, 0, 6, { label: 'CH2CH3' }), cl = d.addAtom(40, 0, 17);
      d.addBond(f.id, a.id);
      d.addBond(a.id, cl.id, 1, 'solid', { beginAttach: 3 });
      return [f, a, cl];
    });
    expect(groupGraph(d, new Set([f.id, a.id, cl.id]), f.id)).toBeNull();
    d.edit('Keep', () => d.updateAtom(a.id, { group: '[CH2][CH3]' }));
    expect(inPlaceSmiles(d, d.atoms.get(a.id)!)).toBeNull();
  });

  it('discards only the replaced end’s attachment in Join', () => {
    for (const reverse of [false, true]) {
      const d = new Doc();
      d.edit('Join', () => {
        const keep = d.addAtom(0, 0), drop = d.addAtom(10, 0), other = d.addAtom(20, 0);
        d.addBond(reverse ? other.id : drop.id, reverse ? drop.id : other.id, 1, 'solid', { beginAttach: 2, endAttach: 3 });
        mergeAtom(d, keep.id, drop.id);
        const b = d.bondBetween(keep.id, other.id)!;
        expect([b.beginAttach, b.endAttach]).toEqual(reverse ? [2, undefined] : [undefined, 3]);
      });
    }
  });

  it('keeps the metal attachment when expansion reverses a styled donor line', () => {
    // Miessler, Inorganic Chemistry, 5th ed., ch. 9, amine nitrogen is a donor.
    const d = new Doc(), fragment = new Doc();
    fragment.edit('Draw', () => fragment.addBond(fragment.addAtom(0, 0, 7).id, fragment.addAtom(14, 0).id));
    const mb = toMolfile(fragment, fragment.atoms.keys()).molblock;
    d.edit('Expand', () => {
      const pt = d.addAtom(0, 0, 78, { label: 'PtCl2' }), l = d.addAtom(20, 0, 6, { label: 'CH2NH2' });
      d.addBond(pt.id, l.id, 1, 'bold', { beginAttach: 2, endAttach: 3, color: '#123456' });
      expandWithMolblock(d, l.id, mb);
      const b = d.bonds.get(d.adj.get(pt.id)![0])!;
      expect([b.a2, b.display, b.beginAttach, b.endAttach, b.color]).toEqual([pt.id, 'dative', undefined, 2, '#123456']);
    });
  });
});

function ring(n: number, label: string, charge = 0, aromatic = true) {
  const d = new Doc();
  const ids = d.edit('Draw', () => {
    const ids = Array.from({ length: n }, (_, i) => d.addAtom(20 * Math.cos(2 * Math.PI * i / n), 20 * Math.sin(2 * Math.PI * i / n)).id);
    d.updateAtom(ids[0], { label, charge });
    ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % n], aromatic ? 1.5 : i % 2 ? 2 : 1));
    return ids;
  });
  return { d, ids };
}

describe('aromatic carbon ions', () => {
  it('circles ions with a typed charge', () => {
    // IUPAC Gold Book, “Hückel (4n + 2) rule”, cyclopentadienide and tropylium.
    for (const [n, label] of [[5, 'CH-'], [7, 'CH+']] as const) {
      const { d } = ring(n, label, 0, false);
      expect(d.edit('Circle', () => circleRings(d, d.bonds.keys()))).toBe(1);
    }
  });

  it('keeps the ring hydrogen and accepts substituted cyclopentadienide', () => {
    // PubChem CID 3490527, cyclopentadienide, and IUPAC Gold Book, “carbanion”.
    const { d, ids } = ring(5, 'C-');
    expect(d.valenceSum(ids[0])).toBe(2);
    const result = selectedGroup(d, ids);
    expect('smiles' in result && result.smiles).toContain('[CH-]');
    d.edit('Label', () => d.updateAtom(ids[0], { label: 'CMe', charge: -1 }));
    expect(atomWarnings(d, d.atoms.get(ids[0])!).filter(isTooMany)).toEqual([]);
  });

  it('keeps a double bond on an even-ring carbon with a separate charge', () => {
    // IUPAC Gold Book, “Hückel (4n + 2) rule”, six π electrons in the phenyl ring.
    const { d, ids } = ring(6, 'C', -1);
    const solution = systemKekule(d, new Set(d.bonds.keys()), ids);
    expect(solution?.doubles.size).toBe(3);
  });

  it('counts both rings of an unsuccessful fused system', () => {
    // OpenStax Chemistry 2e, §7.3, carbon valence. Nine carbons cannot form five disjoint pairs.
    const { d, ids } = ring(6, 'C');
    const picked = [...d.bonds.keys()].slice(1);
    d.edit('Fuse', () => {
      const extra = [0, 1, 2].map((i) => d.addAtom(40, i * 14).id);
      const path = [ids[1], ...extra, ids[0]];
      for (let i = 1; i < path.length; i++) d.addBond(path[i - 1], path[i], 1.5);
      for (const b of d.bonds.values()) d.updateBond(b.id, { circle: true });
      d.updateAtom(ids[0], { label: null });
    });
    const failed = { rings: 0 };
    expect(d.edit('Kekulé', () => kekulize(d, picked, failed))).toBe(-1);
    expect(failed.rings).toBe(2);
  });
});

describe('metal ligands', () => {
  it('uses the written allyl orders and distinguishes a neutral allene', () => {
    // Elschenbroich, Organometallics, 3rd ed., allyl complexes and π ligands.
    // Green, J. Organomet. Chem. 1995, 500, 127, covalent bond classification.
    for (const allene of [false, true]) {
      const d = new Doc();
      const { metal, ids } = d.edit('Draw', () => {
        const metal = d.addAtom(0, 0, 46).id;
        const ids = [-14, 0, 14].map((x, i) => d.addAtom(x, 20, 6, { label: i === 1 ? allene ? 'C' : 'CH' : 'CH2' }).id);
        d.addBond(ids[0], ids[1], allene ? 2 : 1);
        d.addBond(ids[1], ids[2], allene ? 2 : 1);
        bondHapto(d, metal, ids);
        return { metal, ids };
      });
      const ligand = countElectrons(d, metal)[0].ligands.find((l) => l.hapto === 3)!;
      expect([ligand.l, ligand.x]).toEqual(allene ? [2, 0] : [1, 1]);
      if (!allene) {
        expect(labelTipBonds(d, d.atoms.get(ids[1])!).sort()).toEqual([1, 2]);
        for (const id of ids) expect(atomWarnings(d, d.atoms.get(id)!)).toEqual([]);
      }
    }
  });
});
