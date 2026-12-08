// @vitest-environment jsdom
//
// Structure chemistry fixes, low-severity batch (coordination batch 823): warnings, templates, label
// expansion, typed labels, molfiles past 999 atoms, ring doubles, label layout, axial chirality,
// SI formulas and citations, Gaussian logs and the Knowledge Base search box.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { atomWarnings, isLoneBond } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { parseOwnTemplates, placeTemplate, freePlacement, templateFromAtoms } from '../src/chem/templates';
import { expandWithMolblock } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { readCtab, stereoTags } from '../src/chem/stereo';
import { labelGraph, labelOverValent, labelSpec, layoutLabel } from '../src/chem/labels';
import { ringDoubles } from '../src/chem/chemgeom';
import { readMol } from '../src/chem/axial';
import { GLOSSARY } from '../src/kb/glossary';
import { SPECIES_ENTRIES } from '../src/chem/species-list';
import { respond } from '../src/worker/chem-respond';
import { linkCitations } from '../src/si/si-import-refs';
import { parseMFormulaAndCharge } from '../src/si/chem';
import { readQmOutput } from '../src/chem/qm-output';
import { looksLikeSmiles } from '../src/kb/tables';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** A V2000 molfile from atoms (symbol, x, y) and bonds (from, to, order, stereo), numbered from 0. */
const v2000 = (atoms: [string, number, number][], bonds: [number, number, number, number?][]): string => [
  '', '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...atoms.map(([s, x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${'0.0000'.padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...bonds.map(([a, b, o, st]) => `${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String(o).padStart(3)}${String(st ?? 0).padStart(3)}`),
  'M  END', '',
].join('\n');

describe('Check Structure on a ChemDraw file label', () => {
  it('does not say a label with no hydrogen count of its own has too few bonds', () => {
    // CDX SDK, Atom_NumHydrogens: when it is missing, "the number of hydrogens is assumed to be the
    // minimum value necessary to satisfy the valence requirements for the atom", so a bare N on one
    // bond is the amine N (nitrogen's usual valence is 3, IUPAC Gold Book "valence"), not N short of bonds
    const text = (label: string) => `<CDXML><page id="1"><fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" Element="7"><t><s font="3" size="10" face="96">${label}</s></t></n><b id="40" B="11" E="12"/></fragment></page></CDXML>`;
    const doc = readCdxml(text('N')).doc;
    const n = [...doc.atoms.values()].find((a) => a.z === 7)!;
    expect([n.fileLabel, n.hByRule]).toEqual([true, true]);
    expect(atomWarnings(doc, n)).toEqual([]);
    // an N the person typed over, which says what hydrogens it has, still gets the warning
    doc.edit('typed', () => doc.updateAtom(n.id, { fileLabel: false, hByRule: undefined }));
    expect(atomWarnings(doc, doc.atoms.get(n.id)!).join(' ')).toMatch(/has 1 bond \(min 3\)/);
  });
});

describe('Save as Template with a variable attachment', () => {
  /** A benzene ring with a group on a variable attachment point in its middle (as the Variable Attachment tool draws it). */
  const ringWithGroup = (): { doc: Doc; ids: number[] } => {
    const doc = new Doc();
    const ids = doc.edit('ring', () => {
      const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3)).id);
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2));
      const pt = doc.addAtom(0, 0, 0, { multi: ring.slice(), ringOf: ring.slice(), variable: true });
      const group = doc.addAtom(40, 0, 8, { label: 'OMe' });
      doc.addBond(group.id, pt.id, 1);
      return [...ring, group.id];
    });
    return { doc, ids };
  };

  it('keeps the attachment a variable attachment, not a hapto (η) bond', () => {
    const { doc, ids } = ringWithGroup();
    const t = templateFromAtoms(doc, ids, 'Anisole-like', 'own-1')!;
    expect(t.hapto).toBeUndefined();
    expect(t.variable).toHaveLength(1);
    // (saved in the settings file and read back)
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    expect(back.variable).toEqual(t.variable);
    const target = new Doc();
    target.edit('place', () => placeTemplate(target, back, freePlacement({ x: 100, y: 100 }, 14)));
    const point = [...target.atoms.values()].find((a) => a.multi)!;
    expect(point.variable).toBe(true);
    expect(point.multi).toHaveLength(6);
    expect(point.ringOf).toHaveLength(6);
    // the group is bonded to the point, and nothing else is: no metal's hapto bond
    expect([...target.atoms.values()].filter((a) => a.multi)).toHaveLength(1);
    expect(target.adj.get(point.id)).toHaveLength(1);
    const bond = target.bonds.get(target.adj.get(point.id)![0])!;
    expect(target.atoms.get(bond.a1 === point.id ? bond.a2 : bond.a1)!.label).toBe('OMe');
  });
});

describe('Expand Label on a mapped atom', () => {
  it('keeps the atom-atom map number and atom number on the atom that takes the label\'s place', () => {
    // a methoxy group: its label OMe, mapped 7 in a reaction, hangs from a carbon; expanded it is O–CH3
    // from the group's "*" (the atom it hangs from), O and C, as Expand Generic Structure lays it out
    const doc = new Doc();
    const label = doc.edit('draw', () => {
      const c = doc.addAtom(0, 0, 6);
      const o = doc.addAtom(14, 0, 8, { label: 'OMe', mapNo: 7, atomNumber: '3', showNumber: true, numberLabel: { dx: 2, dy: -3, size: 8 } });
      doc.addBond(c.id, o.id, 1);
      return o.id;
    });
    const mb = v2000([['R', 0, 0], ['O', 1, 0], ['C', 2, 0]], [[0, 1, 1], [1, 2, 1]]);
    const ids = doc.edit('expand', () => expandWithMolblock(doc, label, mb));
    // the first atom the label stood for is the O, where the label was
    const o = doc.atoms.get(ids[0])!;
    expect(o.z).toBe(8);
    expect([o.mapNo, o.atomNumber, o.showNumber, o.numberLabel]).toEqual([7, '3', true, { dx: 2, dy: -3, size: 8 }]);
    // and no other atom is numbered
    expect([...doc.atoms.values()].filter((a) => a.mapNo === 7)).toHaveLength(1);
  });
});

describe('a charge typed in a one-atom label', () => {
  /** The valence field (vvv, columns 49 to 51) of the label's atom in the molfile, with its charge from M  CHG. */
  const written = (label: string) => {
    const doc = new Doc();
    doc.edit('draw', () => { const c = doc.addAtom(0, 0, 6); const n = doc.addAtom(30, 0, 7, { label }); doc.addBond(c.id, n.id, 1); });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n');
    const n = lines.filter((l) => /^\s+-?\d+\.\d+\s+-?\d+\.\d+/.test(l))[1];
    const chg = lines.find((l) => l.startsWith('M  CHG')) ?? '';
    return { val: n.slice(48, 51).trim(), charge: /M {2}CHG {2}1 {3}2 {3}(-?\d)/.exec(chg)?.[1] };
  };

  it('writes the valence the label shows, as for the bare N', () => {
    // BIOVIA CTfile Formats, atom block: the valence field vvv is the atom's number of bonds, hydrogens
    // included. A label that is the element and the hydrogens it shows (N, NH) is written that way, the
    // maintainer's rule (2026-11-23): N on one bond has valence 1, NH 2 and NH2 3 (as the same labels
    // with a + typed after them, whose atom is N⁺).
    expect(written('N').val).toBe('1');
    expect(written('N+')).toEqual({ val: '1', charge: '1' });
    expect(written('NH+')).toEqual({ val: '2', charge: '1' });
    expect(written('NH2+')).toEqual({ val: '3', charge: '1' });
  });
});

describe('the engine\'s stereo labels past 999 atoms', () => {
  /** A stereocentre (F, Cl, CH3 and CH2 on an undefined group) with isolated carbons added to reach `n` atoms. */
  const padded = (n: number): string => {
    const atoms: [string, number, number][] = [['C', 0, 0], ['F', 0, 1], ['Cl', 1, 0], ['C', -1, 0], ['C', 0, -1], ['Og', 0, -2]];
    for (let k = atoms.length; k < n; k++) atoms.push(['C', 5 + (k % 40) * 2, Math.floor(k / 40) * 2]);
    return v2000(atoms, [[0, 1, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1], [4, 5, 1]]);
  };
  const v3000Of = (mb: string): string | null => { const m = RDKit.get_mol(mb); try { return m?.is_valid() ? m.get_v3Kmolblock() : null; } finally { m?.delete(); } };

  it('writes the probe atoms of a drawing near the limit as V3000, not with counts run together', () => {
    // BIOVIA CTfile Formats: the V2000 counts line has three columns each, so 999 is its largest count
    const mb = padded(998);
    // (one undefined-group atom on each of five of the isolated carbons)
    const added = [10, 11, 12, 13, 14].map((to) => ({ x: to, y: 0.5, sym: 'Og', to }));
    const table = readCtab(mb, v3000Of)!;
    expect(table.atoms).toHaveLength(998);
    const out = table.write(new Map(), added);
    const back = readCtab(out);
    expect(back).not.toBeNull();
    expect(back!.atoms).toHaveLength(1003);
    expect(back!.bonds).toHaveLength(5 + 5);
    expect(back!.atoms.slice(998).map((a) => a.sym)).toEqual(['Og', 'Og', 'Og', 'Og', 'Og']);
    // the engine reads it, as it does the original, with the same atoms in the same places
    const mol = RDKit.get_mol(out);
    try { expect(mol.is_valid()).toBe(true); } finally { mol.delete(); }
    expect(back!.atoms.slice(0, 6).map((a) => a.sym)).toEqual(['C', 'F', 'Cl', 'C', 'C', 'Og']);
  });

  it('labels a stereocenter in a drawing of 998 atoms as it does in a small one', () => {
    const small = stereoTags(RDKit, padded(6), [], 'undecided', []);
    const big = stereoTags(RDKit, padded(998), [], 'undecided', []);
    expect(big.ok).toBe(true);
    // (Og, the stand-in for an undefined group, is probed with other groups in its place: each probe of
    // the big drawing is one the molfile's three-column counts could not hold)
    expect(big.atoms).toHaveLength(1);
    expect([big.atoms, big.bonds, big.undecided, big.undecidedBonds]).toEqual([small.atoms, small.bonds, small.undecided, small.undecidedBonds]);
  });
});

describe('a formula typed backwards with its hydrogens first', () => {
  const carbons = (label: string) => labelGraph(label, 1)!.atoms.filter((a) => a.z === 6).length;
  const hydrogens = (label: string) => labelGraph(label, 1)!.atoms.reduce((n, a) => n + (a.hCount ?? 0), 0);

  it('reads H5C2, H7C3 and H5C6 as C2H5, C3H7 and C6H5, not all the hydrogens on the first carbon', () => {
    // ethyl C2H5, propyl C3H7 and phenyl C6H5 (IUPAC Recommendations 2013, Nomenclature of Organic
    // Chemistry, P-29.6: the substituent groups ethyl, propyl and phenyl); a carbon holds four bonds
    for (const [typed, c] of [['H5C2', 2], ['H7C3', 3], ['H5C6', 6]] as const) {
      expect(labelOverValent(typed, 1), typed).toEqual([]);
      expect(carbons(typed), typed).toBe(c);
    }
    // ethyl: the hydrogens are spread over both carbons, no more than three on one
    const ethyl = labelGraph('H5C2', 1)!;
    expect(Math.max(...ethyl.atoms.map((a) => a.hCount ?? 0))).toBeLessThanOrEqual(3);
    expect(hydrogens('H5C2')).toBe(5);
    expect(hydrogens('H7C3')).toBe(7);
  });

  it('leaves a formula whose hydrogens fit as it was read', () => {
    // H3C is methyl; H2C2 and H3C2 are not over-valent read forwards
    expect(labelGraph('H3C', 1)!.atoms).toHaveLength(1);
    expect(labelOverValent('H3C', 1)).toEqual([]);
    expect(carbons('H3C2')).toBe(2);
  });
});

describe('Ring tools beside a typed label', () => {
  /** A ring to fuse a benzene onto the bond between a carbon and the label's atom, which also bonds to a ring atom and holds the rest in its label. */
  const doubles = (end: { z: number; label?: string }, extraBonds: number) => {
    const doc = new Doc();
    let p = 0, q = 0;
    doc.edit('draw', () => {
      p = doc.addAtom(0, 0, 6).id;
      q = doc.addAtom(14, 0, end.z, end.label ? { label: end.label } : {}).id;
      doc.addBond(p, q, 1);
      for (let k = 0; k < extraBonds; k++) { const o = doc.addAtom(14 + 8 * k, 14, 6).id; doc.addBond(q, o, 1); }
      const o = doc.addAtom(-8, 14, 6).id;
      doc.addBond(p, o, 1);
    });
    // a six-ring through p and q with the other four atoms still to be made
    return ringDoubles(doc, [p, q, undefined, undefined, undefined, undefined], { aromatic: true });
  };

  it('does not put a ring double bond on a typed NMe or NH that has no room for it', () => {
    // N with three bonds is full (nitrogen's usual valence is 3: IUPAC Gold Book "valence"): the
    // methyl in NMe is one of them, the bond to p and the ring's own another, so N takes no ring double
    // bond, as N written as an atom with a drawn CH3 doesn't
    const asAtom = doubles({ z: 7 }, 1);
    const asLabel = doubles({ z: 7, label: 'NMe' }, 0);
    expect(asAtom.slice(0, 2)).toEqual([false, false]);
    expect(asLabel.slice(0, 2)).toEqual([false, false]);
    expect(asLabel).toEqual(asAtom);
    // the same for a typed O (divalent: p and the ring's own bond)
    expect(doubles({ z: 8, label: 'O' }, 0).slice(0, 2)).toEqual([false, false]);
  });
});

describe('a charge at the end of a bracketed label', () => {
  const lay = (z: number, label: string) => {
    const lay = layoutLabel(labelSpec(z, label, 0, 0, 1, 1)!, [{ x: 1, y: 0 }], 10, (t, s) => t.length * s * 0.6);
    return [...lay.runs].sort((a, b) => a.dx - b.dx).map((r) => r.text).join('');
  };

  it('stays at the end of the label written backwards, (HO)4B−, not inside it', () => {
    // tetrahydroxyborate(1−), B(OH)4−, and the hydroxy groups written first on a label that goes on the left of the structure
    expect(lay(5, 'B(OH)4-')).toBe('(HO)4B−');
    expect(lay(5, 'B(OH)3-')).toBe('(HO)3B−');
    // as for a charge on a plain atom
    expect(lay(7, 'NMe3+')).toBe('Me3N+');
  });

  it('shows every minus of a charge written with several, O−− and SO₃−−', () => {
    // oxide O²⁻ typed O-- and sulfite SO3²⁻ typed SO3--: each minus is a minus sign
    expect(lay(8, 'O--')).toBe('O−−');
    expect(lay(16, 'SO3--')).toBe('O3S−−');
  });
});

describe('aromatic rings in axial chirality', () => {
  /** Ring bonds of the atoms listed, closed, each with its order. */
  const ring = (atoms: number[], orders: number[]): [number, number, number][] => atoms.map((a, k) => [a, atoms[(k + 1) % atoms.length], orders[k]]);
  const hexagon = (cx: number, cy: number): [string, number, number][] => Array.from({ length: 6 }, (_, k) => ['C', cx + Math.cos((k * Math.PI) / 3), cy + Math.sin((k * Math.PI) / 3)] as [string, number, number]);
  const orders = (mb: string) => readMol(mb)!.bonds.map((b) => b.order);

  it('does not make a quinoid ring aromatic when its double bonds go to rings of other systems', () => {
    // 1,4-bis(cyclohexylidene)cyclohexa-2,5-diene: each ring carbon of the middle ring has one double
    // bond, but two of them go out of the ring to the carbons of separate cyclohexane rings, so the
    // middle ring is a quinodimethane (a cross-conjugated ring, as in a quinone), not benzene (IUPAC
    // Gold Book, "aromatic": a ring with delocalized pi electrons, here two C=C are exocyclic)
    const atoms = [...hexagon(0, 0), ...hexagon(-4, 0), ...hexagon(4, 0)];
    // middle ring 0-5 with C1 (0) and C4 (3) double bonded out to ring atoms 6 and 9... (the carbons facing the middle)
    const bonds: [number, number, number][] = [
      ...ring([0, 1, 2, 3, 4, 5], [1, 2, 1, 1, 2, 1]),
      ...ring([6, 7, 8, 9, 10, 11], [1, 1, 1, 1, 1, 1]),
      ...ring([12, 13, 14, 15, 16, 17], [1, 1, 1, 1, 1, 1]),
      [0, 9, 2], [3, 12, 2],
    ];
    expect(orders(v2000(atoms, bonds)).filter((o) => o === 4)).toEqual([]);
  });

  it('still makes both rings of naphthalene aromatic, whichever Kekulé form is drawn', () => {
    // naphthalene C10H8 (PubChem CID 931): rings share the bond 4–5; its two Kekulé structures
    const atoms: [string, number, number][] = [...hexagon(0, 0), ...Array.from({ length: 4 }, (_, k) => ['C', 3 + k, 2] as [string, number, number])];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 9], [9, 5]];
    const draw = (doubles: number[][]) => orders(v2000(atoms, edges.map(([a, b]) => [a, b, doubles.some(([p, q]) => (p === a && q === b) || (p === b && q === a)) ? 2 : 1])));
    // 0=1, 2=3, 4=5, 6=7, 8=9 and 0=1, 2=3, 4=6, 5=9, 7=8
    for (const d of [[[0, 1], [2, 3], [4, 5], [6, 7], [8, 9]], [[0, 1], [2, 3], [4, 6], [5, 9], [7, 8]]]) expect(draw(d).every((o) => o === 4)).toBe(true);
  });
});

describe('a single bond on its own', () => {
  const bond = (patch: { p?: object; q?: object; display?: 'solid' | 'ionic' | 'hydrogen' | 'dative' }) => {
    const doc = new Doc();
    const b = doc.edit('draw', () => {
      const p = doc.addAtom(0, 0, 6, patch.p ?? {}), q = doc.addAtom(14, 0, 6, patch.q ?? {});
      return doc.addBond(p.id, q.id, 1, patch.display ?? 'solid');
    });
    return isLoneBond(doc, b);
  };

  it('reads as ethane only when nothing on it says otherwise', () => {
    expect(bond({})).toBe(true);
    // an ethyl radical (one carbon with an unpaired electron), a labeled ¹³C, a shown carbon (H3C–CH3)
    expect(bond({ p: { radical: 'doublet' } })).toBe(false);
    expect(bond({ q: { isotope: 13 } })).toBe(false);
    expect(bond({ p: { showCarbon: true } })).toBe(false);
    // an ionic or hydrogen contact is no ethane bond
    expect(bond({ display: 'ionic' })).toBe(false);
    expect(bond({ display: 'hydrogen' })).toBe(false);
  });
});

describe('British spellings in names people read', () => {
  it('spells aluminum the American way in the glossary and the reagent names', () => {
    // American spelling in the user interface (the UI style guide); IUPAC allows both
    expect(GLOSSARY.find((g) => g.term === 'DIBAL')!.full).toBe('Diisobutylaluminum hydride');
    expect(SPECIES_ENTRIES.filter((e) => /aluminium/i.test(e.name)).map((e) => e.name)).toEqual([]);
    expect(SPECIES_ENTRIES.find((e) => e.names.includes('LAH'))!.name).toBe('lithium aluminum hydride');
  });
});

describe('Clean Up Structure on a structure of more than 999 atoms', () => {
  /** A V3000 molfile of `n` carbons in bonded pairs (ethane units), as the engine writes past 999 atoms. */
  const pairs = (n: number): string => ['', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${n} ${n / 2} 0 0 0`, 'M  V30 BEGIN ATOM',
    ...Array.from({ length: n }, (_, i) => `M  V30 ${i + 1} C ${((i >> 1) * 2).toFixed(4)} ${((i & 1) * 1.5).toFixed(4)} 0 0`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
    ...Array.from({ length: n / 2 }, (_, i) => `M  V30 ${i + 1} 1 ${2 * i + 1} ${2 * i + 2}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');

  it('gets the engine\'s layouts with every atom\'s place, not none', () => {
    const r = respond(RDKit, { type: 'layouts', id: 1, molblock: pairs(1000) });
    expect(r.type).toBe('layouts');
    if (r.type !== 'layouts') return;
    expect(r.coords.length).toBeGreaterThan(0);
    for (const layout of r.coords) {
      expect(layout).toHaveLength(1000);
      expect(layout.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    }
  }, 60000);
});

describe('citations after a bracketed orbital set', () => {
  it('does not link (t_{2g})^{6} as a citation, but still links a bracketed formula', () => {
    // the t2g set holding six electrons (a d6 low-spin octahedral ion, t2g⁶), written (t_{2g})^{6} (IUPAC
    // Red Book 2005, IR-9.3.2.3, orbital labels): a superscript number there counts electrons, not a reference
    const refs = new Map([['6', ['r-6']], ['2', ['r-2']]]);
    for (const t of ['a (t_{2g})^{6} ion', 'the (t_{2g})^{6}(e_{g})^{2} set']) expect(linkCitations(t, refs), t).toBe(t);
    expect(linkCitations('in (CDCl_{3})^{6}', refs)).toBe('in (CDCl_{3})@cite{r-6}');
  });
});

describe('a bracketed ion typed with spaces', () => {
  it('reads [Fe(C5H5)2]2 + as a 2+ ion and [ Fe(CN)6]3- as 3−, not 1', () => {
    // hexacyanoferrate(3−), [Fe(CN)6]3−: Fe, 6 C and 6 N (IUPAC Red Book 2005, IR-4.6 formulae of
    // ions: the charge number after the closing bracket); the space changes nothing
    for (const t of ['[Fe(CN)6]3-', '[ Fe(CN)6]3-', '[Fe(CN)6] 3-', '[ Fe(CN)6 ]3 -']) {
      const [counts, charge] = parseMFormulaAndCharge(t);
      expect([t, charge, counts.get('Fe'), counts.get('C'), counts.get('N')]).toEqual([t, -3, 1, 6, 6]);
    }
    const [counts, charge] = parseMFormulaAndCharge('[Fe(C5H5)2]2 +');
    expect([charge, counts.get('Fe'), counts.get('C'), counts.get('H')]).toEqual([2, 1, 10, 10]);
    // a count before a spaced charge is still a count: [(C5H5)2Fe]2 2+ is two ferrocene units, 2+
    const [two, q] = parseMFormulaAndCharge('[(C5H5)2Fe]2 2+');
    expect([q, two.get('Fe'), two.get('C')]).toEqual([2, 2, 20]);
  });
});

describe('Gaussian logs and double hybrids', () => {
  /** A Gaussian 16 log in the form it prints (Gaussian 16 User's Reference): route, title, SCF line; the number is made up. */
  const log = (route: string, title: string, extra: string[] = []) => [
    ' Entering Gaussian System, Link 0=g16',
    ' ----------------------------------------------------------------------',
    ` ${route}`,
    ' ----------------------------------------------------------------------',
    ' Title Card Required',
    ' ----------------------------------------------------------------------',
    ` ${title}`,
    ' ----------------------------------------------------------------------',
    ' SCF Done:  E(UPBE2DHX) =  -114.500000000     A.U. after   12 cycles',
    ...extra,
    ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
  ].join('\n');

  it('does not say the energy is missing because a title names a double hybrid', () => {
    const plain = readQmOutput(log('#p upbe2dhx/6-31g(d)', 'a test job'), 'a.log')!;
    const titled = readQmOutput(log('#p upbe2dhx/6-31g(d)', 'compare with E2(PBE2DHX) from the paper'), 'a.log')!;
    expect(plain.missing).toBeUndefined();
    expect(titled.missing).toBeUndefined();
    expect(titled.scf).toBeCloseTo(-114.5, 9);
  });

  it('still says it when the log has the E2 line of the method', () => {
    const r = readQmOutput(log('#p upbe2dhx/6-31g(d)', 'a test job', [' E2(PBE2DHX) =  -0.1200000000D+00 E(PBE2DHX) =  -114.600000000D+00']), 'a.log')!;
    expect(r.missing).toBe('UPBE2DHX');
  });

  it('reads an E2( record only to the end of its line', () => {
    // a record broken over lines is no E2 energy line: a method the reader doesn't know is not called a post-SCF one for it
    const broken = readQmOutput(log('#p zindo/6-31g(d)', 'a test job', [' E2(abc', ' ) =  -0.1200000000D+00']), 'a.log')!;
    expect(broken.missing).toBeUndefined();
    const whole = readQmOutput(log('#p zindo/6-31g(d)', 'a test job', [' E2(abc) =  -0.1200000000D+00']), 'a.log')!;
    expect(whole.missing).toBe('ZINDO');
  });
});

describe('Knowledge Base search for a name with a stereodescriptor', () => {
  it('does not take (S)-proline for SMILES, but still reads real SMILES', () => {
    // a SMILES can't begin with a bracket "(": a branch needs an atom before it (OpenSMILES specification)
    for (const name of ['(S)-proline', '(R)-BINOL', '(2S,3R)-threonine']) expect(looksLikeSmiles(name), name).toBe(false);
    // L-proline N1CCC[C@H]1C(=O)O, acetic acid CC(=O)O (PubChem CID 176), isobutane CC(C)C
    for (const smiles of ['N1CCC[C@H]1C(=O)O', 'CC(=O)O', 'CC(C)C', 'C(C)(C)C']) expect(looksLikeSmiles(smiles), smiles).toBe(true);
  });
});
