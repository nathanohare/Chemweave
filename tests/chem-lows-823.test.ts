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
import { parseOwnTemplates, placeTemplate, freePlacement, fusePlacements, templateById, templateFromAtoms, type Template, type TemplateAtom } from '../src/chem/templates';
import { templateIcon } from '../src/ui/template-icons';
import { expandLigand, expandWithMolblock, freeLigandTemplate } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { readCtab, stereoTags, v2000AsV3000 } from '../src/chem/stereo';
import { labelGraph, labelOverValent, labelSpec, layoutLabel } from '../src/chem/labels';
import { ringDoubles } from '../src/chem/chemgeom';
import { readMol } from '../src/chem/axial';
import { GLOSSARY } from '../src/kb/glossary';
import { SPECIES_ENTRIES } from '../src/chem/species-list';
import { respond } from '../src/worker/chem-respond';
import { hammettSites } from '../src/chem/hammett-match';
import { linkCitations } from '../src/si/si-import-refs';
import { parseMFormulaAndCharge } from '../src/si/chem';
import { readQmOutput } from '../src/chem/qm-output';
import { looksLikeSmiles } from '../src/kb/tables';
import { adductHtml } from '../src/ui/analysis-panel';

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
    // bond is the amine N (nitrogen's standard bonding number is 3, IUPAC Recommendations 2013, Nomenclature of Organic Chemistry, P-14.1), not N short of bonds
    const text = (label: string) => `<CDXML><page id="1"><fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" Element="7"><t><s font="3" size="10" face="96">${label}</s></t></n><b id="40" B="11" E="12"/></fragment></page></CDXML>`;
    const doc = readCdxml(text('N')).doc;
    const n = [...doc.atoms.values()].find((a) => a.z === 7)!;
    expect([n.fileLabel, n.hByRule]).toEqual([true, true]);
    expect(atomWarnings(doc, n)).toEqual([]);
    // the same with a charge written in the label and no Charge or NumHydrogens: still the rule's
    // hydrogens (N+ on one bond is the ammonium NH3+), written for the engine with no valence of its
    // own, and no warning
    for (const label of ['N+', 'NH+', 'N-', 'NH2+']) {
      const charged = readCdxml(text(label)).doc;
      const m = [...charged.atoms.values()].find((a) => a.z === 7)!;
      expect([label, m.fileLabel, m.hByRule, atomWarnings(charged, m)], label).toEqual([label, true, true, []]);
      const line = toMolfile(charged, charged.atoms.keys()).molblock.split('\n').filter((l) => /^\s+-?\d+\.\d+\s+-?\d+\.\d+/.test(l)).find((l) => l.slice(31, 34).trim() === 'N')!;
      expect([label, line.slice(48, 51).trim()]).toEqual([label, '0']);
    }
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

  it('draws the variable attachment in the template\'s picture, from the group to the ring', () => {
    const { doc, ids } = ringWithGroup();
    const t = templateFromAtoms(doc, ids, 'Anisole-like', 'own-1')!;
    const lines = (svg: string) => svg.match(/<line /g)?.length ?? 0;
    // (the same template without the attachment: one line fewer, the group floating beside the ring)
    expect(lines(templateIcon(t))).toBe(lines(templateIcon({ ...t, variable: undefined })) + 1);
  });

  it('drops a variable attachment from the settings file that makes no sense', () => {
    const { doc, ids } = ringWithGroup();
    const t = templateFromAtoms(doc, ids, 'Anisole-like', 'own-1')!;
    const [good] = t.variable!;
    const [from, on, ring] = good;
    const bad: unknown[] = [
      [from, [...on.slice(0, 2), 6], ring], // an atom it may be on that isn't in the ring (6 is the group)
      [from, [on[0], on[0], on[1]], ring], // an atom twice
      [ring[0], on.slice(1), ring], // the group's atom is in the ring
      [from, on, ring, 'zigzag'], // no such bond display
      [from, on, [...ring, ring[0]]], // a ring atom twice
    ];
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([{ ...t, variable: [...bad, good, [from, on, ring, 'bold']] }])));
    expect(back.variable).toEqual([good, [from, on, ring, 'bold']]);
  });

  it('keeps a ligand\'s variable attachments when it is drawn without its metal', () => {
    // a made-up two-donor ligand on M (atom 0): N 1 in a six-membered ring 1 to 6, N 7 on C 6, and a
    // group 8 on a variable attachment to ring atoms 2 to 5
    const hex = Array.from({ length: 6 }, (_, k) => [1 + Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), k ? 'C' : 'N'] as TemplateAtom);
    const t: Template = {
      id: 'made-up', name: 'Made-up ligand', group: 'own', onMetal: true, attach: 0,
      atoms: [[0, 0, 'C', 0, 'M'], ...hex, [1, -1.5, 'N'], [3.5, 0, 'C', 0, 'OMe']],
      bonds: [[0, 1, 1], [0, 7, 1], [1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1], [6, 7, 1]],
      variable: [[8, [2, 3, 4, 5], [1, 2, 3, 4, 5, 6], 'bold']],
    };
    // (every atom one place earlier once the metal is gone)
    expect(freeLigandTemplate(t)!.variable).toEqual([[7, [1, 2, 3, 4], [0, 1, 2, 3, 4, 5], 'bold']]);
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

  /** The atoms numbered 7 after a ligand label on a metal (or on its own) is drawn out: their elements. */
  const mapped = (label: string, onMetal = true) => {
    const doc = new Doc();
    const id = doc.edit('draw', () => {
      const l = doc.addAtom(14, 0, 6, { label, mapNo: 7, atomNumber: '3' });
      if (onMetal) { const pd = doc.addAtom(0, 0, 46); doc.addBond(pd.id, l.id, 1); }
      return l.id;
    });
    expect(doc.edit('expand', () => expandLigand(doc, id)), label).not.toBeNull();
    return [...doc.atoms.values()].filter((a) => a.mapNo === 7 && a.atomNumber === '3').map((a) => a.z);
  };

  it('keeps the numbers of a two-donor, a π-bonded and a free ligand, on one donor atom', () => {
    // dppe (Ph2PCH2CH2PPh2) binds by its two P, acac by its two O, Cp by its five C (η⁵) and COD by its
    // four alkene C (η⁴) (IUPAC Red Book 2005: donor atoms and κ in IR-9, η in IR-10); BINAP on its own is
    // the free bisphosphine
    expect(mapped('dppe')).toEqual([15]);
    expect(mapped('acac')).toEqual([8]);
    expect(mapped('Cp')).toEqual([6]);
    expect(mapped('COD')).toEqual([6]);
    expect(mapped('BINAP', false)).toEqual([15]);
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

  it('writes a typed N+ to a file as the element, as it does N, not as an abbreviation', () => {
    // (a superatom S-group, M  STY … SUP, is how a label that is more than its atom is kept: BIOVIA CTfile Formats)
    const sgroups = (label: string) => {
      const doc = new Doc();
      doc.edit('draw', () => { const c = doc.addAtom(0, 0, 6); const n = doc.addAtom(30, 0, 7, { label }); doc.addBond(c.id, n.id, 1); });
      return toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock.split('\n').filter((l) => l.startsWith('M  STY')).length;
    };
    expect(['N', 'N+', 'NH2+', 'NMe'].map(sgroups)).toEqual([0, 0, 0, 1]);
  });
});

describe('the engine\'s stereo labels past 999 atoms', () => {
  /** A stereocenter (F, Cl, CH3 and CH2 on an undefined group) with isolated carbons added to reach `n` atoms. */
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

  /**
   * 1,3-dichloroallene, Cl–CH=C=CH–Cl (atoms 0 to 4), drawn as in tests/axial.test.ts: the left Cl in
   * the page, the right Cl wedged toward the viewer; then a separate C–R (an undefined group, Og) and
   * lone carbons to make `n` atoms.
   */
  const allene = (n: number, extra: string[] = []): string => {
    const atoms: [string, number, number][] = [['C', 0, 0], ['C', 1, 0], ['C', 2, 0], ['Cl', -0.5, 0.87], ['Cl', 2.5, 0.87], ['C', 0, -3], ['Og', 1, -3]];
    for (let k = atoms.length; k < n; k++) atoms.push(['C', 5 + (k % 40) * 2, Math.floor(k / 40) * 2]);
    return v2000(atoms, [[0, 1, 2], [1, 2, 2], [0, 3, 1], [2, 4, 1, 1], [5, 6, 1]]).replace('M  END', [...extra, 'M  END'].join('\n'));
  };
  // IUPAC 2013 Recommendations (Nomenclature of Organic Chemistry), P-93.5.1.1.1, worked by hand:
  // looking along the axis from the left end, its Cl (up) ranks before its H (down), and of the far
  // end the Cl (toward the viewer, seen on the right) ranks first; up, down, right is anticlockwise: Sa
  const SA = [[1, 'Sa']];

  it('keeps the Ra/Sa label of an allene when its probes go past 999 atoms', () => {
    // (998 atoms: each probe that puts a carbon with three heavy groups in the R's place has 1001)
    for (const n of [7, 998]) {
      const r = stereoTags(RDKit, allene(n), [], 'undecided', []);
      expect([n, r.ok, r.atoms, r.undecided]).toEqual([n, true, SA, []]);
    }
  });

  it('writes a molfile past 999 atoms as V3000 with every wedge, which the axial labels read', () => {
    const v3 = v2000AsV3000(allene(7))!;
    expect(v3).toContain('M  V30 4 1 3 5 CFG=1');
    expect(readMol(v3)!.bonds.map((b) => b.stereo)).toEqual([0, 0, 0, 1, 0]);
    expect(readMol(v3)!.atoms.map((a) => a.z)).toEqual([6, 6, 6, 17, 17, 6, 118]);
  });

  it('keeps the labels a group can\'t change when the probes can\'t be written', () => {
    // (a property line the V3000 writer doesn't know: the probes past 999 atoms can't be made; the
    // allene isn't joined to the R, so its label holds whatever the R is)
    const r = stereoTags(RDKit, allene(998, ['M  ZZZ  1   1   1']), [], 'undecided', []);
    expect([r.ok, r.atoms, r.undecided]).toEqual([true, SA, []]);
    // while a stereocenter joined to the R through its CH2 is undecided
    const joined = stereoTags(RDKit, padded(998).replace('M  END', 'M  ZZZ  1   1   1\nM  END'), [], 'undecided', []);
    expect([joined.ok, joined.atoms, joined.undecided]).toEqual([true, [], [0]]);
  });
});

describe('a formula typed backwards with its hydrogens first', () => {
  const carbons = (label: string) => labelGraph(label, 1)!.atoms.filter((a) => a.z === 6).length;
  const hydrogens = (label: string) => labelGraph(label, 1)!.atoms.reduce((n, a) => n + (a.hCount ?? 0), 0);

  it('reads H5C2, H7C3 and H5C6 as C2H5, C3H7 and C6H5, not all the hydrogens on the first carbon', () => {
    // ethyl C2H5 and propyl C3H7 (IUPAC Recommendations 2013, Nomenclature of Organic Chemistry,
    // P-29.2: an alkane with a hydrogen taken off) and phenyl C6H5 (P-29.6, retained prefixes); a carbon holds four bonds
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

  it('reads H5C6O, H5C6CH2, H6C2 and H4N2 with the hydrogens on the atoms that hold them', () => {
    // phenoxy C6H5O– and benzyl C6H5CH2– (a phenyl, IUPAC 2013 P-29.6, on O or on CH2): joined by the O
    // or the CH2, with the six ring carbons as for C6H5O and C6H5CH2 typed forwards
    const shape = (label: string, ext: number) => labelGraph(label, ext)!.atoms.map((a) => [a.z, a.hCount ?? 0]);
    expect(shape('H5C6O', 1)).toEqual(shape('C6H5O', 1));
    expect(shape('H5C6O', 1)[0][0]).toBe(8);
    expect(shape('H5C6CH2', 1)).toEqual(shape('C6H5CH2', 1));
    expect(shape('H5C6CH2', 1)[0]).toEqual([6, 2]);
    // ethane C2H6 (PubChem CID 6324) and hydrazine N2H4 (PubChem CID 9321), each a label on its own: three
    // hydrogens on each carbon, two on each nitrogen
    expect(shape('H6C2', 0)).toEqual([[6, 3], [6, 3]]);
    expect(shape('H4N2', 0)).toEqual([[7, 2], [7, 2]]);
    for (const [l, ext] of [['H5C6O', 1], ['H5C6CH2', 1], ['H6C2', 0], ['H4N2', 0]] as const) expect(labelOverValent(l, ext), l).toEqual([]);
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
    // N with three bonds is full (nitrogen's standard bonding number is 3: IUPAC Recommendations 2013, P-14.1): the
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

  it('does not put a double bond on a typed NMe when the Pyridine template is fused onto its bond', () => {
    // (the same rule, nitrogen's usual valence 3, for a template from the gallery: NMe with the bond to
    // the carbon and the ring's own is full)
    const t = templateById('pyridine')!;
    for (const flip of [false, true]) {
      for (let k = 0; k < fusePlacements(t, { x: 0, y: 0 }, { x: 14, y: 0 }).length; k++) {
        const doc = new Doc();
        let p = 0, q = 0;
        doc.edit('draw', () => { p = doc.addAtom(0, 0, 6).id; q = doc.addAtom(14, 0, 7, { label: 'NMe' }).id; doc.addBond(p, q, 1); });
        const [i, j] = flip ? [t.fuse![1], t.fuse![0]] : t.fuse!;
        const pl = fusePlacements(t, doc.atoms.get(p)!, doc.atoms.get(q)!)[k];
        doc.edit('fuse', () => placeTemplate(doc, t, pl, { existing: new Map([[i, p], [j, q]]) }));
        const orders = (doc.adj.get(q) ?? []).map((b) => doc.bonds.get(b)!.order).sort();
        expect([flip, k, orders]).toEqual([flip, k, [1, 1]]);
      }
    }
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

  it('raises every sign of an adduct\'s charge written with several', () => {
    expect(adductHtml('[M-2H]--')).toBe('[M-2H]<sup>−−</sup>');
    expect(adductHtml('[M+2H]++')).toBe('[M+2H]<sup>++</sup>');
    expect(adductHtml('[M+2H]2+')).toBe('[M+2H]<sup>2+</sup>');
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
    // Gold Book, "aromatic": cyclically conjugated, with the stability of delocalization; with two of its
    // C=C bonds outside it, the middle ring has only two C=C of its own and is not cyclically conjugated)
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

  it('still makes both benzene rings of biphenylene aromatic, whichever Kekulé form is drawn', () => {
    // biphenylene C12H8 (PubChem CID 9214): two benzene rings fused to a four-membered ring; drawn
    // with the four-membered ring's two bonds between the benzene rings double, or with them single
    const s = Math.sqrt(3) / 2;
    const hex = (cx: number, start: number, step: number): [string, number, number][] => Array.from({ length: 6 }, (_, k) => ['C', cx + Math.cos(start + k * step), Math.sin(start + k * step)] as [string, number, number]);
    // ring A 0-5 (0 at upper right, 5 at lower right), ring B 6-11 (6 at upper left, 11 at lower left)
    const atoms = [...hex(0, Math.PI / 6, Math.PI / 3), ...hex(2 * s + 1, (5 * Math.PI) / 6, -Math.PI / 3)];
    const a = [0, 1, 2, 3, 4, 5], b = [6, 7, 8, 9, 10, 11];
    // the four-membered ring: 0–6 and 5–11 (both across), with A's 5–0 and B's 6–11
    expect([Math.abs(atoms[0][2] - atoms[6][2]), Math.abs(atoms[5][2] - atoms[11][2])].every((d) => d < 1e-6)).toBe(true);
    const crossDouble = [...ring(a, [1, 2, 1, 2, 1, 1]), ...ring(b, [1, 2, 1, 2, 1, 1]), [0, 6, 2], [5, 11, 2]] as [number, number, number][];
    const crossSingle = [...ring(a, [2, 1, 2, 1, 2, 1]), ...ring(b, [2, 1, 2, 1, 2, 1]), [0, 6, 1], [5, 11, 1]] as [number, number, number][];
    for (const bonds of [crossDouble, crossSingle]) expect(orders(v2000(atoms, bonds)).slice(0, 12).every((o) => o === 4)).toBe(true);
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

  it('reads the reaction center\'s :1 of a Hammett core of more than 999 atoms', () => {
    // a core with the amine N mapped :1 and a methyl beside the marked place (so the :1 alone says
    // which group is the center), with 1,000 methanes after it (and after the structure it is matched in): the engine writes it as V3000
    const core = '[NH2:1]c1cc(C)c(*)cc1' + '.C'.repeat(1000);
    const r = hammettSites(RDKit, 'Nc1cc(C)c(F)cc1' + '.C'.repeat(1000), core);
    expect('error' in r ? r.error : r.sites.map((x) => x.place)).toEqual(['para']);
  }, 60000);
});

describe('citations after a bracketed orbital set', () => {
  it('does not link (t_{2g})^{6} as a citation, but still links a bracketed formula', () => {
    // the t2g set holding six electrons (a d6 low-spin octahedral ion, t2g⁶), written (t_{2g})^{6}: t2g and
    // eg are Mulliken symmetry symbols, lowercase for orbitals (IUPAC Green Book, Quantities, Units and
    // Symbols in Physical Chemistry, 3rd ed., 2007, symmetry species); a superscript number after one
    // counts electrons, not a reference
    const refs = new Map([['6', ['r-6']], ['2', ['r-2']]]);
    for (const t of ['a (t_{2g})^{6} ion', 'the (t_{2g})^{6}(e_{g})^{2} set']) expect(linkCitations(t, refs), t).toBe(t);
    expect(linkCitations('in (CDCl_{3})^{6}', refs)).toBe('in (CDCl_{3})@cite{r-6}');
  });

  it('does not link an orbital set written without subscripts, in square brackets, starred or with a spin', () => {
    const refs = new Map([['6', ['r-6']], ['2', ['r-2']], ['3', ['r-3']]]);
    for (const t of ['a (t2g)^{6} ion', 'a [t_{2g}]^{6} ion', 'the (e_{g}*)^{2} set', 'the (t_{2g}↑)^{3} set', 'the (a_{1g})^{2} orbital']) expect(linkCitations(t, refs), t).toBe(t);
  });

  it('still links a number after another bracketed subscript, as before', () => {
    // (a rate constant, a triplet state, an acidity constant and a retention factor: none is an orbital set)
    const refs = new Map([['12', ['r-12']], ['3', ['r-3']]]);
    expect(['(k_{obs})^{12}', '(T_{1})^{12}', '(pK_{a})^{3}', '(R_{f})^{12}'].map((t) => linkCitations(`the ${t} value`, refs)))
      .toEqual(['the (k_{obs})@cite{r-12} value', 'the (T_{1})@cite{r-12} value', 'the (pK_{a})@cite{r-3} value', 'the (R_{f})@cite{r-12} value']);
  });
});

describe('a bracketed ion typed with spaces', () => {
  it('reads [Fe(C5H5)2]2 + as a 2+ ion and [ Fe(CN)6]3- as 3−, not 1', () => {
    // hexacyanoferrate(3−), [Fe(CN)6]3−: Fe, 6 C and 6 N (IUPAC Red Book 2005, IR-4.3, indication of
    // ionic charge: the charge as a right upper index, outside the enclosing marks); the space changes nothing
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

  it('keeps a spaced number a count when it can\'t be the charge: two signs, or more than one digit', () => {
    // ferrocenium [Fe(C5H5)2]+ (Fe, 10 C, 10 H): [Fe(C5H5)2]2 ++ is two of them, 2+ in all; [Fe(C5H5)2]12 + twelve, 1+
    const read = (t: string) => { const [c, q] = parseMFormulaAndCharge(t); return [q, c.get('Fe'), c.get('C')]; };
    expect(read('[Fe(C5H5)2]2 ++')).toEqual([2, 2, 20]);
    expect(read('[Fe(C5H5)2]12 +')).toEqual([1, 12, 120]);
    // and a lone digit before one sign is the charge, as with [Fe(C5H5)2]2 + above: hexaamminecobalt(3+),
    // [Co(NH3)6]3+ (IUPAC Red Book 2005, IR-4.3), Co and 6 N
    const [co, q] = parseMFormulaAndCharge('[Co(NH3)6]3 +');
    expect([q, co.get('Co'), co.get('N')]).toEqual([3, 1, 6]);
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

  it('reads a double hybrid\'s energy when the archive block echoes a title naming E2(…)', () => {
    // (Gaussian 16 User's Reference: the job title is repeated in the archive block at the end of the log)
    const r = readQmOutput(log('#p b2plyp/6-31g(d)', 'compare E2(B2PLYP) with MP2', [
      ' E2(B2PLYP) =    -0.3301476052D+00 E(B2PLYP) =    -0.23224187937D+03',
      ' 1\\1\\GINC-NODE\\SP\\RB2PLYP\\6-31G(d)\\C2H6\\RESEARCHER\\\\#p b2plyp/6-31g(d)\\\\compare E2(B2PLYP) with MP2\\\\0,1\\@',
    ]), 'a.log')!;
    expect(r.missing).toBeUndefined();
    expect(r.scf).toBeCloseTo(-232.24187937, 8);
  });

  it('reads a line of thousands of "E2(" with no ")" in time that grows with its length', () => {
    // (5,000 of them on one line of about a megabyte: looked at once each, well under a second)
    const long = ' ' + Array.from({ length: 5000 }, () => 'E2(' + 'x'.repeat(200)).join('');
    for (const route of ['#p zindo/6-31g(d)', '#p pbe1pbe/6-31g(d)', '#p b2plyp/6-31g(d)']) {
      const t0 = performance.now();
      readQmOutput(log(route, 'a test job', [long]), 'a.log');
      expect([route, performance.now() - t0 < 1000]).toEqual([route, true]);
    }
  });
});

describe('Knowledge Base search for a name with a stereodescriptor', () => {
  it('does not take (S)-proline for SMILES, but still reads real SMILES', () => {
    // a SMILES can't begin with a bracket "(": a branch needs an atom before it (OpenSMILES specification)
    for (const name of ['(S)-proline', '(R)-BINOL', '(2S,3R)-threonine']) expect(looksLikeSmiles(name), name).toBe(false);
    // L-proline N1CCC[C@H]1C(=O)O, acetic acid CC(=O)O (PubChem CID 176), isobutane CC(C)C
    for (const smiles of ['N1CCC[C@H]1C(=O)O', 'CC(=O)O', 'CC(C)C', 'C(C)(C)C']) expect(looksLikeSmiles(smiles), smiles).toBe(true);
  });

  it('does not take a name with a stereodescriptor or a group in brackets inside it for SMILES', () => {
    for (const name of ['L-(+)-tartaric', 'D-(+)-glucose', 'L-(-)-menthol', 'N-Boc-(S)-proline', 'rac-(R)-BINOL', '2-(S)-butanol',
      'N-[(S)-1-phenylethyl]acetamide', '[(S)-proline]', '[S]-proline', '[18]crown-6', '4-(dimethylamino)pyridine']) expect(looksLikeSmiles(name), name).toBe(false);
  });

  it('still takes SMILES with brackets, branches and charges for SMILES', () => {
    // (OpenSMILES specification) L-alanine C[C@@H](C(=O)O)N (PubChem CID 5950), pyrrole c1cc[nH]c1
    // (PubChem CID 8027), propane-2-thiol CC(S)C (PubChem CID 6364), sodium chloride [Na+].[Cl-],
    // (E)-but-2-ene C/C=C/C (PubChem CID 62695), nitromethane C[N+](=O)[O-] (PubChem CID 6375),
    // cyclohexane with a two-digit ring number C%10CCCCC%10, deuteriomethane [2H]C
    for (const smiles of ['C[C@@H](C(=O)O)N', 'c1cc[nH]c1', 'CC(S)C', '[Na+].[Cl-]', 'C/C=C/C', 'C[N+](=O)[O-]', 'C%10CCCCC%10', '[2H]C', 'C1=CC=CC=C1', 'OC(=O)[C@@H](N)Cc1c[nH]c2ccccc12'])
      expect(looksLikeSmiles(smiles), smiles).toBe(true);
  });
});
