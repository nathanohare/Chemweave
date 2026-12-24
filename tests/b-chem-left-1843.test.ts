// @vitest-environment jsdom
// Flash points of mixtures and impurities, charges typed in labels, and labels joined by their donor: one test for each fix (coordinators #1843).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { readFlashPoint } from '../src/chem/bench';
import { ownFlash } from '../src/chem/source-values';
import { writeCdxml } from '../src/io/cdxml-write';

const flash = (text: string) => readFlashPoint([ownFlash(text)]);
const smiles = async (d: Doc) => ((await structures(d)) as { smiles?: string; error?: string }[]).map((s) => s.smiles ?? s.error).join('.');
/** A cyclopentadienyl ring whose first carbon is a label. */
const ring = (d: Doc, label: string): number[] => {
  const ids = [0, 1, 2, 3, 4].map((k) => d.addAtom(12 * Math.cos(1.2566 * k), 12 * Math.sin(1.2566 * k), 6, k ? {} : { label }).id);
  ids.forEach((id, k) => d.addBond(id, ids[(k + 1) % 5], k === 1 || k === 3 ? 2 : 1));
  return ids;
};

describe('a flash point', () => {
  it('is the compound\'s own, not its impurities\'', () => {
    expect(flash('Flash point 55 °C, may contain impurities with flash point 8 °C (closed cup)')).toBe(55);
    expect(flash('Flash point 55 °C, may contain impurities')).toBe(55);
    expect(flash('Commercial grade, may contain impurities with a flash point of 8 °C. Pure compound: 55 °C')).toBe(55);
    expect(flash('may contain impurities with a flash point of 8 °C, flash point 55 °C')).toBe(55);
    for (const between of [', e.g., ', ', e.g. about ', ' (closed cup), ', ', ']) {
      expect(flash(`may contain impurities with a lower flash point${between}8 °C (closed cup)`), between).toBeNull();
      expect(flash(`Flash point 55 °C, may contain impurities with a lower flash point${between}8.5 °C (closed cup)`), between).toBe(55);
    }
    expect(flash('may contain impurities having a lower flash point, flash point 55 °C')).toBe(55);
    expect(flash('may contain impurities having a lower flash point. Pure compound: 127 °C')).toBe(127);
  });

  it('is read beside a remark of how much is anhydrous', () => {
    expect(flash('110 °C (76% anhydrous)')).toBe(110);
    expect(flash('110 °C (60% in water)')).toBeNull();
    expect(flash('12 °C (70% anhydrous isopropyl alcohol)')).toBeNull();
  });

  it('is not a named mixture\'s', () => {
    // (as CAMEO Chemicals words that of toluene 2,6-diisocyanate)
    expect(flash('270 °F for a 80% 2,4:20% 2,6 TDI mixture (EPA, 1998)')).toBeNull();
    expect(flash('270 °F for the 80:20 mixture')).toBeNull();
    // (only the mixture's, not the compound's own beside it, a small share's, or one in the sentence before)
    expect(flash('132 °C (open cup), 127 °C for a 65% 2,4:35% 2,6 TDI mixture')).toBe(132);
    expect(flash('127 °C (closed cup), 132 °C (open cup) for the 80:20 mixture')).toBe(127);
    expect(flash('127 °C and 132 °C for the 80:20 mixture')).toBe(127);
    expect(flash('132 °C, open cup, for the 80:20 mixture')).toBeNull();
    expect(flash('100 °C for a 5% w/w mixture')).toBe(100);
    expect(flash('Flash point 40 °C for a 50% sample. Mixture with air is explosive.')).toBe(40);
    expect(flash('270 °F (EPA, 1998)')).toBeCloseTo(132.2, 1);
  });
});

describe('a charge typed in a label', () => {
  it('is read with two signs after a metal written last', () => {
    // (tetrachloroplatinate(2−): Pt(II), d⁸, 16 electrons; Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., chapter 2)
    for (const label of ['Cl4Pt--', 'Cl4Pt−−', 'PtCl4--']) {
      const d = new Doc();
      let m = 0;
      d.edit('Label', () => { m = d.addAtom(0, 0, 78, { label }).id; });
      const c = countElectrons(d, m)[0];
      expect([c.oxidation, c.charge, c.electrons], label).toEqual([2, -2, 16]);
    }
  });

  it('is on the ring carbon where the group after it is full, CCH3− and CCF3−', async () => {
    // (methylcyclopentadienide and its trifluoromethyl analog: the ring has the −; IUPAC Red Book 2005, IR-10.2.5)
    for (const [label, want] of [['CCH3-', 'C[c-]1cccc1'], ['CMe-', 'C[c-]1cccc1'], ['CCF3-', 'FC(F)(F)[c-]1cccc1'], ['CSiMe3-', 'C[Si](C)(C)[c-]1cccc1']]) {
      const d = new Doc();
      d.edit('Ring', () => { ring(d, label); });
      expect(await smiles(d), label).toBe(want);
      // (Fe²⁺ with one Cp⁻: Fe(II), 12 electrons, charge 1+; Green, J. Organomet. Chem. 1995, 500, 127)
      const on = new Doc();
      let fe = 0;
      on.edit('Cp', () => { const ids = ring(on, label); fe = on.addAtom(0, 40, 26, { charge: 2 }).id; bondHapto(on, fe, ids); });
      const c = countElectrons(on, fe)[0];
      expect([c.oxidation, c.charge, c.electrons], label).toEqual([2, 1, 12]);
    }
    // (a carbon with a double bond too has no room for it: read as before; no source needed: the benzyl anion, the one place left for the −)
    const full = new Doc();
    full.edit('Ring', () => {
      const ids = [0, 1, 2, 3, 4, 5].map((k) => full.addAtom(14 * Math.cos(k * Math.PI / 3), 14 * Math.sin(k * Math.PI / 3), 6, k ? {} : { label: 'CCH3-' }).id);
      ids.forEach((id, k) => full.addBond(id, ids[(k + 1) % 6], k % 2 ? 1 : 2));
    });
    expect(await smiles(full)).toBe('[CH2-]c1ccccc1');
    // (a carboxylate keeps it)
    const acid = new Doc();
    acid.edit('Ring', () => { ring(acid, 'CCO2-'); });
    expect(await smiles(acid)).toContain('C([O-])');
  }, 30000);
});

describe('a label that is a whole molecule', () => {
  it('is joined to aluminum by its N or O, whichever end is written first', async () => {
    const on = (label: string, metal = 13) => {
      const d = new Doc();
      d.edit('Adduct', () => {
        const al = d.addAtom(0, 0, metal).id;
        for (const [x, y] of [[0, 20], [0, -20], [20, 0]]) d.addBond(al, d.addAtom(x, y, 17).id);
        d.addBond(d.addAtom(-20, 0, 6, { label }).id, al);
      });
      return smiles(d);
    };
    for (const [first, last] of [['H2NCH2Ph', 'PhCH2NH2'], ['HOCH2Ph', 'PhCH2OH'], ['H2NMe', 'MeNH2']]) {
      const got = await on(first);
      expect(got, first).toBe(await on(last));
      for (const metal of [31, 49]) expect(await on(first, metal), first).toBe(await on(last, metal));
      expect(got, first).toMatch(/\[(?:NH2|OH)\+\]/);
    }
  }, 30000);

  it('gives its O to an arrow drawn at its first letter, in CDXML', () => {
    const ends = [0, 1, 5].map((at) => {
      const d = new Doc();
      d.edit('Arrow', () => {
        const pt = d.addAtom(0, 0, 78).id;
        for (const [x, y] of [[0, 20], [20, 0]]) d.addBond(pt, d.addAtom(x, y, 17).id);
        d.addBond(d.addAtom(-20, 0, 6, { label: 'PhCH2OH' }).id, pt, 1, 'dative', at ? { beginAttach: at } : {});
      });
      const xml = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
      const inner = [...xml.querySelectorAll('n > fragment')][0];
      const to = [...inner.querySelectorAll('b')].map((b) => [b.getAttribute('B'), b.getAttribute('E')]);
      const point = inner.querySelector('n[NodeType="ExternalConnectionPoint"]')?.getAttribute('id');
      const far = to.flatMap(([b, e]) => (b === point ? [e] : e === point ? [b] : []))[0];
      return inner.querySelector(`n[id="${far}"]`)?.getAttribute('Element') ?? 'C';
    });
    expect(ends).toEqual(['8', '8', '8']);
  });
});
