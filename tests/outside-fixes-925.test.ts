// @vitest-environment jsdom
//
// Findings of the outside reviews of the spectrum-nucleus, Compare and highlight change, checked and
// fixed: Compare and a stereocentre's hand drawn flat, round a ring or on a metal; spectrum file
// names (a 1-D experiment, a compound number ending in d or h, a space before a decoupling brace,
// superscript mass numbers, a formula before the nucleus, impossible isotopes, long names); a
// highlight far from the page's origin; an oval's negative shadow size.
//
// Same or different molecules follow the IUPAC Recommendations 2006, "Graphical representation of
// stereochemical configuration" (Pure and Applied Chemistry 2006, 78, 1897): a wedge's far atom is
// toward the viewer, a hash's away; the same drawing mirrored with its wedges turned to hashes is the
// same molecule, mirrored as it is the mirror image.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { slideDifferences } from '../src/deck/compare';
import { guessSpectrum } from '../src/ui/si-mode';
import { nmrNucleus } from '../src/si/spectra';
import type { SiCompound } from '../src/si/project';
import { clockwise, fullStyle, highlightPieces, highlightSizes } from '../src/render/highlight';
import { readCdxml } from '../src/io/cdxml';

const Z: Record<string, number> = { C: 6, N: 7, O: 8, F: 9, Cl: 17, Br: 35, I: 53, Co: 27 };
type Spec = { atoms: [string, number, number][]; bonds: [number, number, string?][] };
function mk(s: Spec): Doc {
  const d = new Doc();
  const ids: number[] = [];
  d.edit('Build', () => {
    for (const [e, x, y] of s.atoms) ids.push(d.addAtom(x, y, Z[e]).id);
    for (const [a, b, disp] of s.bonds) d.addBond(ids[a], ids[b], 1, (disp ?? 'solid') as never);
  });
  return d;
}
const view = (d: Doc) => ({ layout: 'x', contents: d.contents(), notes: '' });
const changed = (a: Doc, b: Doc) => slideDifferences(view(a), view(b)).some((l) => l.startsWith('Structure'));
/** A point at this angle (degrees, counterclockwise on the page) from (300, 300). */
const at = (deg: number, r = 30): [number, number] => [300 + r * Math.cos((deg * Math.PI) / 180), 300 - r * Math.sin((deg * Math.PI) / 180)];
const mirror = (d: Doc, swap: boolean): Doc => {
  const c = d.contents();
  const m = new Doc();
  const ids = new Map<number, number>();
  m.edit('Mirror', () => {
    for (const a of c.atoms) ids.set(a.id, m.addAtom(600 - a.x, a.y, a.z).id);
    for (const b of c.bonds) m.addBond(ids.get(b.a1)!, ids.get(b.a2)!, b.order, (swap && b.display === 'wedge' ? 'hashWedge' : swap && b.display === 'hashWedge' ? 'wedge' : b.display) as never);
  });
  return m;
};

describe('Compare: a stereocentre drawn as a T (two bonds in a straight line)', () => {
  // CHFClBr with F and Br straight across and Cl wedged between them (the hydrogen not drawn)
  const T = (disp: string, br = 180) => mk({ atoms: [['C', 300, 300], ['F', ...at(0)], ['Cl', ...at(90)], ['Br', ...at(br)]], bonds: [[0, 1], [0, 2, disp], [0, 3]] });
  it('is the same with a hollow wedge, and mirrored with its wedge turned to a hash; mirrored as it is, the mirror image', () => {
    expect(changed(T('wedge'), T('hollowWedge'))).toBe(false);
    expect(changed(T('wedge'), mirror(T('wedge'), true))).toBe(false);
    expect(changed(T('wedge'), mirror(T('wedge'), false))).toBe(true);
  });
  it('is the same drawn a hair or a few degrees short of straight', () => {
    expect(changed(T('wedge', 179.9), T('wedge', 179.99))).toBe(false);
    expect(changed(T('wedge', 175), T('wedge'))).toBe(false);
    // (within a few degrees of straight, either side, it is drawn straight: one hand)
    expect(changed(T('wedge', 180.01), T('wedge', 179.99))).toBe(false);
    expect(changed(T('wedge', 182), T('wedge', 178))).toBe(false);
  });
});

describe('Compare: stereocentres round a ring, alike until one is singled out', () => {
  // 1,2,3,4-tetramethylcyclobutane, a methyl wedged or hashed on each ring carbon
  const ring = (disps: string[]) => {
    const pts: [number, number][] = [[300, 300], [340, 300], [340, 340], [300, 340]];
    const out: [number, number][] = [[280, 280], [360, 280], [360, 360], [280, 360]];
    return mk({ atoms: [...pts.map((p) => ['C', ...p] as [string, number, number]), ...out.map((p) => ['C', ...p] as [string, number, number])], bonds: [[0, 1], [1, 2], [2, 3], [3, 0], ...disps.map((d, i) => [i, i + 4, d] as [number, number, string])] });
  };
  it('tells two diastereomers apart, and the same one drawn turned round as the same', () => {
    // up, up, down, down round the ring against up, down, up, down: different diastereomers
    expect(changed(ring(['wedge', 'wedge', 'hashWedge', 'hashWedge']), ring(['wedge', 'hashWedge', 'wedge', 'hashWedge']))).toBe(true);
    // down, up, up, down is up, up, down, down started one carbon on
    expect(changed(ring(['wedge', 'wedge', 'hashWedge', 'hashWedge']), ring(['hashWedge', 'wedge', 'wedge', 'hashWedge']))).toBe(false);
  });
  it('cis-4-methylcyclohexanol mirrored with its wedges turned to hashes is the same; trans is not', () => {
    const hex = (d1: string, d4: string) => {
      const pts = [0, 60, 120, 180, 240, 300].map((deg) => at(deg));
      return mk({ atoms: [...pts.map((p) => ['C', ...p] as [string, number, number]), ['C', ...at(0, 60)], ['O', ...at(180, 60)]], bonds: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6, d1], [3, 7, d4]] });
    };
    const cis = hex('wedge', 'wedge');
    expect(changed(cis, mirror(cis, true))).toBe(false);
    expect(changed(cis, hex('wedge', 'hashWedge'))).toBe(true);
  });
  /** A ring of n carbons with a group wedged or hashed on some ('-' none). */
  const ringN = (n: number, subs: string[], disps: string[]) => {
    const atoms: [string, number, number][] = [];
    for (let i = 0; i < n; i++) atoms.push(['C', ...at(90 + (360 * i) / n)]);
    const bonds: [number, number, string?][] = [];
    for (let i = 0; i < n; i++) bonds.push([i, (i + 1) % n]);
    subs.forEach((g, i) => { if (g === '-') return; atoms.push([g, ...at(90 + (360 * i) / n, 60)]); bonds.push([i, atoms.length - 1, disps[i]]); });
    return mk({ atoms, bonds });
  };
  const [w, h] = ['wedge', 'hashWedge'];
  it('a ring still alike with one atom singled out (centrosymmetric) is the same however it is drawn', () => {
    // 1,3-difluoro-2,4-dichlorocyclobutane: up, up, down, down and up, down, down, up are one molecule (turned over), up, down, up, down another
    expect(changed(ringN(4, ['F', 'Cl', 'F', 'Cl'], [w, w, h, h]), ringN(4, ['F', 'Cl', 'F', 'Cl'], [w, h, h, w]))).toBe(false);
    expect(changed(ringN(4, ['F', 'Cl', 'F', 'Cl'], [w, w, h, h]), ringN(4, ['F', 'Cl', 'F', 'Cl'], [w, h, w, h]))).toBe(true);
    // 1,3,5-trimethylcyclohexane: two up and one down, drawn either way up; all three up is the other diastereomer
    expect(changed(ringN(6, ['C', '-', 'C', '-', 'C', '-'], [w, '', w, '', h, '']), ringN(6, ['C', '-', 'C', '-', 'C', '-'], [h, '', h, '', w, '']))).toBe(false);
    expect(changed(ringN(6, ['C', '-', 'C', '-', 'C', '-'], [w, '', w, '', w, '']), ringN(6, ['C', '-', 'C', '-', 'C', '-'], [w, '', w, '', h, '']))).toBe(true);
    // tetramethylcyclobutane, three up and one down drawn either way up
    expect(changed(ringN(4, ['C', 'C', 'C', 'C'], [w, w, w, h]), ringN(4, ['C', 'C', 'C', 'C'], [h, h, h, w]))).toBe(false);
  });
  it('a big ring, one centre hashed among wedges, is the same turned round, flipped over or numbered otherwise', () => {
    // a ring of n carbons, each with a fluorine wedged on it but one hashed: too many alike to single each out, told by each
    // neighbouring pair's faces (the same or not) instead
    const big = (n: number, odd: number[], o: { turn?: number; flip?: boolean; shift?: number } = {}) => {
      const d = new Doc();
      const r = (15 * n) / Math.PI;
      d.edit('Build', () => {
        const ids = new Map<number, number>();
        const pos = (i: number, rr: number): [number, number] => { const a = (((360 * i) / n + (o.turn ?? 0)) * Math.PI) / 180; const x = 300 + rr * Math.cos(a); return [o.flip ? 600 - x : x, 300 - rr * Math.sin(a)]; };
        const order = Array.from({ length: n }, (_, i) => (i + (o.shift ?? 0)) % n);
        for (const i of order) ids.set(i, d.addAtom(...pos(i, r), 6).id);
        for (let i = 0; i < n; i++) d.addBond(ids.get(i)!, ids.get((i + 1) % n)!);
        for (const i of order) {
          const f = d.addAtom(...pos(i, r + 30), 9);
          const up = odd.includes(i) !== !!o.flip;
          d.addBond(ids.get(i)!, f.id, 1, (up ? 'hashWedge' : 'wedge') as never);
        }
      });
      return d;
    };
    for (const n of [30, 60]) {
      expect(changed(big(n, [0]), big(n, [0], { turn: 37 }))).toBe(false);
      expect(changed(big(n, [0]), big(n, [0], { flip: true }))).toBe(false);
      expect(changed(big(n, [0]), big(n, [0], { shift: 5 }))).toBe(false);
      expect(changed(big(n, []), big(n, [], { flip: true, turn: 11 }))).toBe(false);
      // (two hashed is another molecule)
      expect(changed(big(n, [0]), big(n, [0, 3]))).toBe(true);
    }
  }, 60000);
  it('a big ring with a wedge on every carbon is compared at once', () => {
    // (a 199-carbon ring with a methyl wedged on each, 398 atoms: no hand can be singled out within bounds, so the wedges are kept as drawn)
    const big = ringN(199, Array(199).fill('C'), Array(199).fill(w));
    const t0 = Date.now();
    expect(changed(big, big)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 60000);
});

describe('Compare: a metal with five or six ligands', () => {
  // an octahedral cobalt: two bonds in the plane straight across, and two wedges and two hashes, each wedge trans to the hash opposite it
  const oct = (labels: string[], turn = 0) => {
    const disp = ['solid', 'wedge', 'hashWedge', 'solid', 'hashWedge', 'wedge'];
    return mk({ atoms: [['Co', 300, 300], ...labels.map((l, i) => [l, ...at(60 * i + turn)] as [string, number, number])], bonds: labels.map((_, i) => [0, i + 1, disp[i]] as [number, number, string]) });
  };
  // a trigonal bipyramid: two axial bonds up and down, three equatorial (one in the plane, a wedge and a hash)
  const tbp = (l: string[]) => mk({ atoms: [['P', 300, 300], [l[0], ...at(90)], [l[1], ...at(270)], [l[2], ...at(180)], [l[3], ...at(-30)], [l[4], ...at(30)]], bonds: [[0, 1], [0, 2], [0, 3], [0, 4, 'wedge'], [0, 5, 'hashWedge']] });
  it('is a change when two ligands swap places, not when the drawing is turned round', () => {
    expect(changed(oct(['F', 'Cl', 'Br', 'I', 'N', 'O']), oct(['F', 'N', 'Br', 'I', 'Cl', 'O']))).toBe(true);
    expect(changed(oct(['F', 'Cl', 'Br', 'I', 'N', 'O']), oct(['F', 'Cl', 'Br', 'I', 'N', 'O'], 180))).toBe(false);
  });
  it('a complex that is its own mirror image is the same mirrored; an all-cis MA2B2C2 is not', () => {
    // PF5 and mer-[CoF3Cl3] have mirror planes; all-cis [CoF2Cl2Br2] is chiral (IUPAC Nomenclature of Inorganic Chemistry, 2005, IR-9.3)
    expect(changed(tbp(['F', 'F', 'F', 'F', 'F']), mirror(tbp(['F', 'F', 'F', 'F', 'F']), false))).toBe(false);
    const mer = ['F', 'F', 'Cl', 'F', 'Cl', 'Cl'];
    expect(changed(oct(mer), mirror(oct(mer), false))).toBe(false);
    expect(changed(oct(mer), oct(['F', 'Cl', 'F', 'Cl', 'F', 'Cl']))).toBe(true);
    const allCis = ['F', 'Cl', 'Br', 'Cl', 'Br', 'F'];
    expect(changed(oct(allCis), mirror(oct(allCis), false))).toBe(true);
    expect(changed(oct(allCis), mirror(oct(allCis), true))).toBe(false);
  });
  it('an axial ligand is not an equatorial one', () => {
    expect(changed(tbp(['Cl', 'F', 'F', 'F', 'F']), tbp(['F', 'F', 'Cl', 'F', 'F']))).toBe(true);
  });
});

describe('Spectrum file names: 1-D experiments and compound numbers', () => {
  it('a compound number ending in d before a 2-D experiment is 2D NMR', () => {
    expect(guessSpectrum('11d_NOESY.pdf')).toBe('2D NMR');
    expect(guessSpectrum('21d-COSY.pdf')).toBe('2D NMR');
  });
  it('a capital 1D right before the experiment keeps it from being 2D NMR; a compound 1d or a name that says 2D does not', () => {
    for (const f of ['3a_1D_1H_NOESY.pdf', '3a_1D NOESY.pdf', '3a_1D-TOCSY.pdf']) expect(guessSpectrum(f), f).toBe('1H');
    for (const f of ['1d_13C_HSQC.pdf', 'HSQC_1d.pdf', '2D NOESY of 1d.pdf', '3a_2D.pdf']) expect(guessSpectrum(f), f).toBe('2D NMR');
  });
});

describe('Spectrum file names: the nucleus', () => {
  const compound = (nuclei: string[]): SiCompound => ({ kind: 'compound', id: '2h', folder: '2h', sectionId: 's', schemeId: null, data: { id: '2h', fields: [{ key: 'nmr' }], values: { nmr: nuclei.map((n) => ({ nucleus: n, text: `${n} NMR (400 MHz, CDCl3)` })) } } });
  it('a compound number 2h does not override the compound\'s one NMR report of another nucleus', () => {
    expect(nmrNucleus({ file: '2h.pdf', type: 'Other NMR' }, compound(['15N']))).toBe('15N');
    expect(nmrNucleus({ file: '2h_spectrum.pdf', type: 'Other NMR' }, compound(['29Si']))).toBe('29Si');
    // (with no such report, 2h is still read as deuterium)
    expect(nmrNucleus({ file: '2h.pdf', type: 'Other NMR' })).toBe('2H');
  });
  it('reads a nucleus with a space before its decoupling brace, and superscript mass numbers', () => {
    for (const [f, want] of [['3a_2h {1H}.pdf', '2H'], ['3a_7Li {1H}.pdf', '7Li'], ['3a_²⁹Si{¹H}.pdf', '29Si'], ['3a_²⁹Si{1H}.pdf', '29Si']] as const) {
      expect(nmrNucleus({ file: f, type: 'Other NMR' }), f).toBe(want);
    }
    expect(guessSpectrum('3a_²⁹Si{¹H}.pdf')).toBe('Other NMR');
    // (a superscript after the nucleus is no mass number)
    expect(guessSpectrum('3a_13C².pdf')).toBe('13C');
  });
  it('a formula\'s count before the nucleus is no nucleus: CF2=CHCO2H_19F is 19F', () => {
    expect(guessSpectrum('CF2=CHCO2H_19F.pdf')).toBe('19F');
    // (decoupled in square brackets, as in braces)
    for (const f of ['[1H]19F 1D NOESY.pdf', '[1H]19F 1D selective NOESY.pdf', '3a_[1H]_19F.pdf', '{1H}19F.pdf']) expect(guessSpectrum(f), f).toBe('19F');
    expect(guessSpectrum('3a_[13C].pdf')).toBe('13C');
    // (after a word made of element symbols, a nucleus other than hydrogen is still read)
    for (const [f, want] of [['BOC13C.pdf', '13C'], ['POCl31P.pdf', '31P']] as const) expect(guessSpectrum(f), f).toBe(want);
  });
  it('a mass number smaller than the element\'s number of protons is no isotope: 1B NMR is compound 1B\'s proton spectrum', () => {
    // (boron has five protons: Periodic Table of the Elements, IUPAC)
    expect(guessSpectrum('1B NMR.pdf')).toBe('1H');
  });
  it('a very long name full of braced nuclei is read at once', () => {
    const t0 = Date.now();
    nmrNucleus({ file: `${'{29Si}'.repeat(100000)}.pdf`, type: 'Other NMR' });
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 60000);
  it('a name is read no further than a file name can be long', () => {
    expect(nmrNucleus({ file: `${'x'.repeat(300)}_29Si.pdf`, type: 'Other NMR' })).toBeNull();
  });
});

describe('Highlights and shapes', () => {
  it('a straight highlight far from the page\'s origin keeps its band', () => {
    // (a straight band, one bond long, whose corners are 2^34 from the origin: their products lose the band's area to rounding)
    const style = fullStyle({ shape: 'straight' });
    const sizes = highlightSizes(30);
    const band = (x: number) => { const a = { x, y: x }, b = { x: x + 100, y: x }; return highlightPieces([[a, b]], [{ at: a, label: null }, { at: b, label: null }], sizes, style, 1).filter((p) => p.kind === 'poly'); };
    const near = band(0), far = band(2 ** 34);
    expect(near.length).toBeGreaterThan(0);
    expect(far.length).toBe(near.length);
  });
  it('a polygon far from the page\'s origin is turned clockwise as one near it is', () => {
    // (both ways round: one is turned, the other kept)
    for (const sq of [(o: number) => [{ x: o, y: o }, { x: o, y: o + 1 }, { x: o + 1, y: o + 1 }, { x: o + 1, y: o }], (o: number) => [{ x: o, y: o }, { x: o + 1, y: o }, { x: o + 1, y: o + 1 }, { x: o, y: o + 1 }]]) {
      const near = clockwise(sq(0)), far = clockwise(sq(2 ** 34));
      expect(far.map((p) => [p.x - 2 ** 34, p.y - 2 ** 34])).toEqual(near.map((p) => [p.x, p.y]));
    }
  });
  it('an oval with a negative shadow size is read with none', () => {
    const xml = '<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6" BondLength="30"><page id="1" BoundingBox="0 0 400 200" HeightPages="1" WidthPages="1"><graphic id="30" BoundingBox="300 120 200 60" Z="50" GraphicType="Oval" OvalType="Circle Shadow" Center3D="250 90 0" MajorAxisEnd3D="300 90 0" MinorAxisEnd3D="250 120 0" ShadowSize="-300"/></page></CDXML>';
    const oval = [...readCdxml(xml).doc.shapes.values()].find((s) => s.kind === 'oval')!;
    expect(oval.shadowSize).toBe(0);
  });
});
