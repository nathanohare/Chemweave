// Small faults in labels, Electron Count, compound numbers and reaction arrows (coordinators #2623). Each failed before its fix. No
// chemistry value is taken from the code under test: a structure is compared with the same one written another way, and where a value
// stands on its own its source is in a comment.
import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { labelClashes, pastedLabelClashes, type AnalyzeMols } from '../src/chem/compound-numbers';
import { labelGraph, labelOverValent } from '../src/chem/labels';
import { unsaidWedges } from '../src/chem/label-sides';
import { metalEnds } from '../src/chem/later-joins';
import { readPushes } from '../src/chem/push-electrons';
import { findIds } from '../src/si/ms-parse';
import { resolver } from '../src/si/ms-check';
import { plainMeasure } from '../src/chem/reaction';
import { toMolfile } from '../src/chem/molfile';

const L = 14.4;
/** Atoms at these places with these bonds, each by the two atoms' places in the list. */
function drawing(atoms: [x: number, y: number, z: number, more?: Partial<Atom>][], bonds: [a: number, b: number, order?: number, display?: Bond['display'], more?: Partial<Bond>][]) {
  const doc = new Doc();
  const ids: number[] = [], lines: number[] = [];
  doc.edit('Draw', () => {
    for (const [x, y, z, more] of atoms) ids.push(doc.addAtom(x * L, y * L, z, more ?? {}).id);
    for (const [a, b, order, display, more] of bonds) { const id = doc.addBond(ids[a], ids[b], order ?? 1, display ?? undefined).id; if (more) doc.updateBond(id, more); lines.push(id); }
  });
  return { doc, ids, lines };
}
const charged = (molblock: string) => {
  const lines = molblock.split('\n');
  const chg = lines.find((l) => l.startsWith('M  CHG'))?.trim().split(/\s+/).slice(3) ?? [];
  return chg.filter((_, i) => i % 2 === 0).map((n) => lines[3 + Number(n)].slice(31, 34).trim());
};

describe('labels', () => {
  it('with a double or triple bond to a hydrogen are not read', () => {
    // no source needed: none of these is given a structure
    for (const t of ['C(=H)3', 'C(=D)3', 'C(#H)', 'C(=H)', 'CH2(≡H)']) expect(labelGraph(t, 1), t).toBeNull();
    // (a hydrogen that is not at the end of the bond's own group)
    for (const t of ['CH=NH', 'C(=NH)NH2', 'CH=CHMe']) expect(labelGraph(t, 1), t).not.toBeNull();
  });
  it('MeO2CCO2H with a − beside it is the half-ester’s anion, with no warning', () => {
    for (const label of ['MeO2CCO2H', 'EtO2CCH2CO2H', 'HO2CCO2Me']) {
      const { doc, ids } = drawing([[0, 0, 6, { label, charge: -1 }]], []);
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!), label).toEqual([]);
    }
    // (an ester has no proton to give)
    expect(labelOverValent('MeO2CCO2Me', 0, -1).length).toBe(1);
  });
  it('a group of one’s own named CpTest has its charge where one named XyTest has', () => {
    const at = (label: string) => {
      const one = drawing([[0, 0, 7, { label, group: 'N(C)(C)C[Sn](C)(C)C', charge: 1 }]], []);
      return charged(toMolfile(one.doc, one.ids).molblock);
    };
    expect([at('CpTest'), at('IndTest'), at('XyTest')]).toEqual([['N'], ['N'], ['N']]);
    // (the metal its name says, on a ring the group is written from)
    const tin = drawing([[0, 0, 50, { label: 'CpSn', group: 'C1=CC=CC1[SnH3]', charge: 1 }]], []);
    expect(charged(toMolfile(tin.doc, tin.ids).molblock)).toEqual(['Sn']);
  });
});

describe('Check Structure', () => {
  it('warns of an amine on two metals whatever else touches it', () => {
    const amine = (more?: Bond['display'] | 'plain') => drawing([[0, 0, 7], [0, 1, 6], [0.8, 0.8, 6], [-0.8, 0.8, 6], [-1, -1, 46], [1, -1, 78], [-1.8, 0, 6]],
      [[0, 1], [0, 2], [0, 3], [0, 4, 1, 'dative'], [0, 5, 1, 'dative'], ...(more ? [[6, 4] as [number, number], [6, 0, 1, more === 'plain' ? null : more] as [number, number, number, Bond['display']]] : [])]);
    const said = (d: ReturnType<typeof amine>) => atomWarnings(d.doc, d.doc.atoms.get(d.ids[0])!).length > 0;
    expect(said(amine())).toBe(true);
    expect(said(amine('hydrogen'))).toBe(true);
    expect(said(amine('ionic'))).toBe(true);
    // (its CH2 on one of the metals, an aminomethyl)
    const on = drawing([[0, 0, 7], [0, 1, 6], [0.8, 0.8, 6], [-0.8, 0.8, 6], [-1, -1, 46], [1, -1, 78]], [[0, 1], [0, 2], [0, 3], [0, 4, 1, 'dative'], [0, 5, 1, 'dative'], [3, 4]]);
    expect(said(on)).toBe(true);
    // (a pyridine whose C2 is on one of them may be side-on: silent whichever way its ring's bonds are drawn)
    for (const first of [1, 2]) {
      const ring = drawing([[0, 0, 7], [0.87, 0.5, 6], [0.87, 1.5, 6], [0, 2, 6], [-0.87, 1.5, 6], [-0.87, 0.5, 6], [1, -1, 46], [-1, -1, 78]],
        [...[0, 1, 2, 3, 4, 5].map((k) => [k, (k + 1) % 6, k % 2 ? 3 - first : first] as [number, number, number]), [0, 6, 1, 'dative'], [0, 7, 1, 'dative'], [1, 6]]);
      expect(said(ring), String(first)).toBe(false);
    }
  });
  it('asks which nitro group holds a boron when the two differ', () => {
    const several = (label: string, more?: Partial<Atom>) => { const { doc, ids } = drawing([[0, 0, 6, { label, ...more }], [1, 0, 5]], [[0, 1, 1, 'dative']]); const say: { several?: boolean } = {}; metalEnds(doc, ids[0], say); return !!say.several; };
    expect(several('CH3CH(NO2)CH2NO2')).toBe(true);
    expect(several('CH3CH(OMe)CH2OMe')).toBe(true);
    // (one nitro group, or two that are alike)
    for (const t of ['CH3NO2', 'O2NCH2CH2NO2']) expect(several(t), t).toBe(false);
    expect(several('O2NCH2CH2NO2', { isotope: 13 })).toBe(false);
  });
  it('shows no R or S for a label with one of two alike groups on a boron', () => {
    const wedges = (dative: boolean) => {
      const { doc, ids } = drawing([[0, 0, 6], [1, 0, 6, { label: 'C(CH2OH)CH2OH' }], [2, 0, 5], [-0.5, 0.8, 8]], [[1, 0, 1, 'wedge'], ...(dative ? [[1, 2, 1, 'dative', { beginAttach: 5 }] as [number, number, number, Bond['display'], Partial<Bond>]] : []), [0, 3]]);
      return unsaidWedges(doc, doc.atoms.get(ids[1])!).length;
    };
    expect([wedges(true), wedges(false)]).toEqual([1, 0]);
    // (each on something else, or both on the same)
    const both = (z: number) => {
      const { doc, ids } = drawing([[0, 0, 6], [1, 0, 6, { label: 'C(CH2OH)CH2OH' }], [2, 0, 5], [2, 1, z]], [[1, 0, 1, 'wedge'], [1, 2, 1, 'dative', { beginAttach: 5 }], [1, 3, 1, 'dative', { beginAttach: 11 }]]);
      return unsaidWedges(doc, doc.atoms.get(ids[1])!).length;
    };
    expect([both(22), both(5)]).toEqual([1, 0]);
  });
});

describe('Electron Count', () => {
  it('gives three electrons from a nitrosyl over three metals, some or all of its lines dative', () => {
    // (a capping nitrosyl gives three electrons, as in Cp3Mn3(NO)4: the count in tests/b-electrons-2195.test.ts)
    const given = (label: boolean, dative: number) => {
      const { doc, ids } = drawing([[0, 0, 7, label ? { label: 'NO' } : {}], [-1, 1, 27], [1, 1, 27], [0, 1.4, 27], ...(label ? [] : [[0, -1, 8] as [number, number, number]])],
        [...[1, 2, 3].map((k) => [0, k, 1, k <= dative ? 'dative' : null] as [number, number, number, Bond['display']]), ...(label ? [] : [[0, 4, 2] as [number, number, number]])]);
      return countElectrons(doc, ids[1]).flatMap((m) => m.ligands).filter((r) => /N/.test(r.name)).reduce((t, r) => t + (2 * r.l + r.x) * r.count, 0);
    };
    for (const label of [true, false]) for (const dative of [0, 1, 2, 3]) expect(given(label, dative), `${label} ${dative}`).toBe(3);
    // (a file may give a label NO no element: it is on a carbon then, and a nitrosyl all the same)
    const { doc, ids } = drawing([[0, 0, 6, { label: 'NO' }], [-1, 1, 27], [1, 1, 27], [0, 1.4, 27]], [1, 2, 3].map((k) => [0, k, 1, 'dative'] as [number, number, number, Bond['display']]));
    expect(countElectrons(doc, ids[1]).flatMap((m) => m.ligands).filter((r) => /N/.test(r.name)).reduce((t, r) => t + (2 * r.l + r.x) * r.count, 0)).toBe(3);
  });
  it('counts a metal the nitrosyl only touches as none of the three', () => {
    // (a bridging nitrosyl with one dative line gives its pair there, whether or not it touches a third metal)
    const row = (touch: boolean) => {
      const { doc, ids } = drawing([[0, 0, 7, { label: 'NO' }], [-1, 1, 27], [1, 1, 27], [0, 1.4, 27]],
        [[0, 1, 1, 'dative'], [0, 2, 1, null], ...(touch ? [[0, 3, 1, 'ionic'] as [number, number, number, Bond['display']]] : [])]);
      return countElectrons(doc, ids[1]).filter((m) => m.metal === ids[1]).flatMap((m) => m.ligands.map((l) => [l.name, l.l, l.x]));
    };
    expect(row(true)).toEqual(row(false));
    expect(row(true)).toHaveLength(1);
  });
  it('takes [NiBu2Me]− as a nickel’s ion, as [NiBu2Cl]−', () => {
    for (const label of ['[NiBu2Me]-', '[NiPr2Et]-', '[NiBu2Cl]-']) {
      const { doc, ids } = drawing([[0, 0, 28, { label }]], []);
      expect(countElectrons(doc, ids[0]).map((m) => [m.symbol, m.charge]), label).toEqual([['Ni', -1]]);
      expect(labelGraph(label, 0)!.atoms[0].z, label).toBe(28);
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!), label).toEqual([]);
    }
    // (the amine, and its ammonium's neighbor NiPr2, as before)
    for (const t of ['[NiPr2Me]+', '[NiPr2]-', 'NiPr2Me', 'NiPr2-']) expect(labelGraph(t, 0)!.atoms[0].z, t).toBe(7);
  });
});

describe('compound IDs', () => {
  it('count sodium, chloride and potassium as three structures beside sodium chloride', () => {
    const say = (keys: string[]) => labelClashes(keys.map((key, i) => ({ caption: i, text: '1', key }))).get(0) ?? '';
    const ions = ['[Na+]', '[Cl-]', '[K+]'];
    expect(say(ions)).toMatch(/\b3 different/);
    expect(say([...ions, '[Cl-] . [Na+]'])).toMatch(/\b3 different/);
    expect(say(['[Na+]', '[Cl-] . [Na+]'])).toBe('');
  });
  it('of a pasted sodium bromide clash with sodium chloride’s, a lone sodium ion there or not', async () => {
    const salt = (d: Doc, y: number, zs: [number, number][]) => d.edit('Draw', () => {
      const grp = zs.length > 1 ? { grp: 1 } : {};
      zs.forEach(([z, charge], i) => d.addAtom(i * 12, y, z, { charge, ...grp }));
      d.addCaption({ x: 0, y: y + 22, runs: [{ text: '1', bold: true }], justify: 'left', attach: { role: 'label', atoms: [...d.atoms.keys()].slice(-zs.length) } } as never);
    });
    const NAMES: Record<string, string> = { Na: '[Na+]', Cl: '[Cl-]', Br: '[Br-]' };
    const analyze: AnalyzeMols = (mols) => Promise.resolve({ results: mols.map((m) => ({ smiles: [...m.molblock.matchAll(/ (Na|Cl|Br) /g)].map((x) => NAMES[x[1]]).sort().join('.') })) });
    const src = new Doc(); salt(src, 0, [[11, 1], [35, -1]]);
    const m = plainMeasure(src);
    for (const lone of [false, true]) {
      const doc = new Doc(); salt(doc, 0, [[11, 1], [17, -1]]);
      if (lone) salt(doc, 200, [[11, 1]]);
      expect(await pastedLabelClashes(doc, src, m, plainMeasure(src), analyze), String(lone)).toEqual(['1']);
    }
  });
});

describe('compound IDs in Manuscript Check', () => {
  it('say racemic as (RS)-3, DL-3 and 3-rac do', () => {
    // (IUPAC Recommendations 2013, P-93)
    const find = resolver(['3', '4a', '5a']);
    for (const t of ['(RS)-3', 'DL-3', '(DL)-3', '(D,L)-3', 'D,L-3', '3-rac', '3(rac)', '3(±)', '(3(rac))', 'rac-3']) {
      expect(findIds(`The alcohol ${t} was isolated.`), t).toHaveLength(1);
      expect(find(findIds(`The alcohol ${t} was isolated.`)[0]), t).toBe('3');
    }
    expect(find('5a-rel')).toBe('5a');
    // (kept apart where the SI has both, however each writes the racemate)
    for (const t of ['(RS)-3', '3-rac', '3(rac)', 'DL-3', '(±)-3']) expect(resolver(['3', 'rac-3'])(t), t).toBe('rac-3');
    expect(resolver(['3', 'rac-3'])('ent-3')).toBe('3');
    expect(resolver(['3', '3-rac'])('3-rac')).toBe('3-rac');
    expect(findIds('(4a) and 3-ene')).toEqual(['4a']);
  });
});

describe('reaction arrows', () => {
  // (to a carbon cation above it)
  const push = (d: ReturnType<typeof drawing>, from: number) => {
    const r = d.doc.edit('Arrow', () => { const a = d.doc.atoms.get(d.ids[from])!, c = d.doc.addAtom(a.x, a.y - 40, 6, { charge: 1 }); return d.doc.addArrow({ tail: { x: a.x, y: a.y }, head: { x: c.x, y: c.y }, headStyle: 'full', tailStyle: 'none', sweep: 90 } as never); });
    return readPushes(d.doc, plainMeasure(d.doc), [r]).issues.map((i) => i.text).join(' ');
  };
  it('take the pair of an amine whose oxygen is the one on the boron', () => {
    const on = (at: number, z = 5, display: Bond['display'] = 'dative') => push(drawing([[0, 0, 7, { label: 'NMe2CH2CH2OH' }], [2, 0, z]], [[0, 1, 1, display, { beginAttach: at }]]), 0);
    expect(on(11)).not.toMatch(/pair is in the bond/);
    expect(on(0)).toMatch(/pair is in the bond/);
    // (a plain line to a metal too)
    expect(on(11, 46, null)).not.toMatch(/pair is in the bond/);
    expect(on(0, 46, null)).toMatch(/pair is in the bond/);
  });
  it('take a contracted trimethylamine named LAH as the amine it is', () => {
    const group = 'N(C)(C)C';
    expect(push(drawing([[0, 0, 7, { label: 'LAH', group }]], []), 0)).not.toMatch(/bond\. /);
    expect(push(drawing([[0, 0, 7, { label: 'NaH', group }]], []), 0)).not.toMatch(/hydride/);
    expect(push(drawing([[0, 0, 13, { label: 'LAH' }]], []), 0)).toMatch(/an Al–H bond/);
    // (the reagent itself, contracted from another of its atoms: diisobutylaluminum hydride and 9-borabicyclo[3.3.1]nonane)
    expect(push(drawing([[0, 0, 6, { label: 'DIBAL-H', group: 'CC(C)C[AlH]CC(C)C' }]], []), 0)).toMatch(/an Al–H bond/);
    expect(push(drawing([[0, 0, 5, { label: '9-BBN', group: 'B1C2CCCC1CCC2' }]], []), 0)).toMatch(/a B–H bond/);
  });
});
