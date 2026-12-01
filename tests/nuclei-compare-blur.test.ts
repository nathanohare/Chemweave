// @vitest-environment jsdom
//
// Three fixes: a spectrum file named for a nucleus other than the five common ones (29Si, 15N, 2H…)
// is not taken for a proton spectrum (#336); Presentation Compare tells a stereocentre from its
// mirror image by its hand, not by how its wedges happen to be drawn (#342); a highlight's shadow
// blurred past the highlight's own width no longer gives pieces a negative radius (#355).
// (Imports only modules that are on staging, so the tests can be run against it.)
import { describe, expect, it } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { nmrNucleus } from '../src/si/spectra';
import { Doc } from '../src/model';
import { slideDifferences } from '../src/deck/compare';
import { fullStyle, highlightPieces, highlightSizes, piecePoints, tracePieces, type Piece } from '../src/render/highlight';
import { highlightFx, unionOf } from '../src/render/highlight-fx';

describe('the type guessed for a spectrum file (#336)', () => {
  // (file names are made up; the nuclei are those NMR is run on, IUPAC 2001 NMR nomenclature
  // recommendations, Harris et al., Pure Appl. Chem. 73, 1795: 29Si, 15N, 2H, 77Se, 119Sn, 195Pt)
  it('a nucleus with its decoupled one in braces is that nucleus, not 1H', () => {
    expect(guessSpectrum('3a_29Si{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_15N{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_119Sn{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_13C{1H}.pdf')).toBe('13C');
    expect(nmrNucleus({ file: '3a_29Si{1H}.pdf', type: 'Other NMR' })).toBe('29Si');
  });
  it('deuterium named after a compound number is deuterium', () => {
    expect(guessSpectrum('3a_2H.pdf')).toBe('Other NMR');
    expect(nmrNucleus({ file: '3a_2H.pdf', type: 'Other NMR' })).toBe('2H');
  });
  it('a name’s indicated hydrogen (1H-indole, 2H-chromene) is not a nucleus', () => {
    expect(guessSpectrum('5-bromo-1H-indole_29Si.pdf')).toBe('Other NMR');
    expect(guessSpectrum('1H-indole_15N.pdf')).toBe('Other NMR');
    expect(guessSpectrum('1H-indole_13C.pdf')).toBe('13C');
    expect(guessSpectrum('3a-2H-chromene_13C.pdf')).toBe('13C');
  });
  it('a nucleus inside a formula is not one (C11H13ClO, C10H15N)', () => {
    // (molecular formulas as a file name might carry them; only the letters matter)
    expect(guessSpectrum('C11H13ClO.pdf')).toBe('1H');
    expect(guessSpectrum('C10H15N.pdf')).toBe('1H');
    expect(guessSpectrum('C10H15N_19F.pdf')).toBe('19F');
  });
  it('lower-case names and nuclei run on into NMR', () => {
    expect(guessSpectrum('3a_29si.pdf')).toBe('Other NMR');
    expect(nmrNucleus({ file: '3a_29si.pdf', type: 'Other NMR' })).toBe('29Si');
    expect(guessSpectrum('3a_13c.pdf')).toBe('13C');
    expect(guessSpectrum('3a_13CNMR.pdf')).toBe('13C');
    // (11b and 1h at the start are compound numbers)
    expect(guessSpectrum('11b_13C.pdf')).toBe('13C');
    expect(guessSpectrum('1h_19F.pdf')).toBe('19F');
  });
  it('a 2-D experiment is 2D NMR', () => {
    expect(guessSpectrum('3a_1H-15N HMBC.pdf')).toBe('2D NMR');
    expect(guessSpectrum('3a HSQC.pdf')).toBe('2D NMR');
    expect(guessSpectrum('3a 2D NMR.pdf')).toBe('2D NMR');
    expect(guessSpectrum('2d_NMR.pdf')).toBe('1H');
  });
  it('still reads the names it read before', () => {
    expect(guessSpectrum('29Si.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_15N.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a 77Se NMR.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_195Pt.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_1H.pdf')).toBe('1H');
    expect(guessSpectrum('3a_31P.pdf')).toBe('31P');
    expect(guessSpectrum('3a_11B.pdf')).toBe('11B');
    expect(guessSpectrum('2h_13C.pdf')).toBe('13C');
    expect(guessSpectrum('2h.pdf')).toBe('1H');
    expect(guessSpectrum('2H-chromene IR.pdf')).toBe('IR');
    expect(guessSpectrum('3a 2H NMR.pdf')).toBe('Other NMR');
    expect(nmrNucleus({ file: '3a_15N.pdf', type: 'Other NMR' })).toBe('15N');
  });
});

describe('Presentation Compare and a stereocentre’s hand (#342)', () => {
  // Bromochlorofluoromethane, CHFClBr, the textbook chiral molecule (one carbon with four different
  // groups; its two enantiomers are mirror images that can't be laid on each other: IUPAC Gold Book,
  // "enantiomer"). Coordinates are made up; only how the groups go round the carbon matters.
  type Sub = { label: string; z: number; dx: number; dy: number; display?: 'wedge' | 'hashWedge' };
  const F = { label: 'F', z: 9 }, Cl = { label: 'Cl', z: 17 }, Br = { label: 'Br', z: 35 }, H = { label: 'H', z: 1 };
  const drawn = (subs: Sub[], place: (x: number, y: number) => [number, number] = (x, y) => [x, y]): Doc => {
    const d = new Doc();
    d.edit('Add', () => {
      const [cx, cy] = place(300, 300);
      const c = d.addAtom(cx, cy);
      for (const s of subs) {
        const [x, y] = place(300 + s.dx, 300 + s.dy);
        const a = d.addAtom(x, y, s.z, { label: s.label } as never);
        d.addBond(c.id, a.id, 1, s.display ?? 'solid');
      }
    });
    return d;
  };
  const view = (d: Doc) => ({ layout: 'x', contents: d.contents(), notes: '' });
  const differ = (a: Doc, b: Doc) => slideDifferences(view(a), view(b));
  // the carbon with F up right, Cl up left, Br wedged down right and H down left
  const one: Sub[] = [{ ...F, dx: 30, dy: -30 }, { ...Cl, dx: -30, dy: -30 }, { ...Br, dx: 30, dy: 30, display: 'wedge' }, { ...H, dx: -30, dy: 30 }];
  const hashed = (subs: Sub[]) => subs.map((s) => (s.display ? { ...s, display: s.display === 'wedge' ? 'hashWedge' as const : 'wedge' as const } : s));
  const mirrorX = (x: number, y: number): [number, number] => [600 - x, y];

  it('the same molecule flipped over with its wedge turned to a hash is not a change', () => {
    // (a mirror flip makes the enantiomer; turning the wedge to a hash makes it back)
    expect(differ(drawn(one), drawn(hashed(one), mirrorX))).toEqual([]);
    expect(differ(drawn(one), drawn(hashed(one), (x, y) => [x, 600 - y]))).toEqual([]);
  });
  it('the wedged group drawn at another angle round the carbon is not a change of structure', () => {
    // (Br's wedge drawn up between F and Cl: the same three groups go round the same way in the page, Br still toward the viewer)
    const moved = [one[0], one[1], { ...Br, dx: 0, dy: -42, display: 'wedge' as const }, one[3]];
    expect(differ(drawn(one), drawn(moved))).not.toContain('Structure changed');
  });
  it('two groups swapped is a change (the other enantiomer)', () => {
    const swapped = [{ ...Cl, dx: 30, dy: -30 }, { ...F, dx: -30, dy: -30 }, one[2], one[3]];
    expect(differ(drawn(one), drawn(swapped))).toContain('Structure changed');
    // (the wedged group swapped with another, each keeping its place's bond)
    const swappedWedge = [one[0], one[1], { ...H, dx: 30, dy: 30, display: 'wedge' as const }, { ...Br, dx: -30, dy: 30 }];
    expect(differ(drawn(one), drawn(swappedWedge))).toContain('Structure changed');
  });
  it('a mirror flip that keeps the wedge, or the wedge turned to a hash, is a change', () => {
    expect(differ(drawn(one), drawn(one, mirrorX))).toContain('Structure changed');
    expect(differ(drawn(one), drawn(hashed(one)))).toContain('Structure changed');
  });
  it('turned round or moved, it is the same structure', () => {
    const turn = (k: number) => (x: number, y: number): [number, number] => [300 + Math.cos(k) * (x - 300) - Math.sin(k) * (y - 300), 300 + Math.sin(k) * (x - 300) + Math.cos(k) * (y - 300)];
    for (const k of [0.4, Math.PI / 2, 2.5, Math.PI]) expect(differ(drawn(one), drawn(one, turn(k)))).toEqual([]);
    expect(differ(drawn(one), drawn(one, (x, y) => [x + 80, y + 15]))).not.toContain('Structure changed');
  });
  it('with three groups drawn (the hydrogen left out), the same holds', () => {
    const three: Sub[] = [{ ...F, dx: 0, dy: -40 }, { ...Cl, dx: -35, dy: 20 }, { ...Br, dx: 35, dy: 20, display: 'wedge' }];
    expect(differ(drawn(three), drawn(hashed(three), mirrorX))).toEqual([]);
    expect(differ(drawn(three), drawn(three, mirrorX))).toContain('Structure changed');
    expect(differ(drawn(three), drawn([{ ...Cl, dx: 0, dy: -40 }, { ...F, dx: -35, dy: 20 }, three[2]]))).toContain('Structure changed');
  });
});

describe('a highlight shadow blurred past the highlight (#355)', () => {
  /** A context that throws on a negative radius, as a browser's canvas does (IndexSizeError). */
  const strictCtx = () => ({
    moveTo() {}, lineTo() {}, closePath() {},
    arc(_x: number, _y: number, r: number) { if (r < 0) throw new DOMException('The radius provided is negative.', 'IndexSizeError'); },
  });
  const L = 30;
  const sizes = highlightSizes(L);
  it('every step of a blur up to five bonds wide traces without a negative radius', () => {
    for (const shape of ['round', 'straight'] as const) for (const smooth of [false, true]) for (const shadowBlur of [0.3, 0.45, 1, 5]) {
      const style = fullStyle({ shape, smooth, shadow: true, shadowBlur });
      const fx = highlightFx(style, '#ffcc00', L);
      const a = { x: 0, y: 0 }, b = { x: L, y: 0 }, c = { x: 1.5 * L, y: 0.87 * L }, lone = { x: 4 * L, y: 0 };
      const label = { x1: 1.3 * L, y1: 0.7 * L, x2: 1.7 * L, y2: 1.05 * L };
      for (const st of fx.shadow!.steps) {
        const ps: Piece[] = highlightPieces([[a, b], [b, c]], [{ at: a, label: null }, { at: b, label: null }, { at: c, label }, { at: lone, label: null }], sizes, style, 0.04 * L, st.grow);
        for (const pc of ps) if (pc.kind !== 'poly') expect(pc.r).toBeGreaterThanOrEqual(0);
        expect(() => tracePieces(strictCtx(), ps)).not.toThrow();
      }
    }
  });
  it('a piece shrunk past nothing is gone, in pictures and copies too', () => {
    // (a blur of one bond length: the innermost step shrinks by half a bond, more than a lone atom's disc)
    const style = fullStyle({ shadow: true, shadowBlur: 1 });
    const inner = highlightFx(style, '#ffcc00', L).shadow!.steps.at(-1)!;
    expect(inner.grow).toBeCloseTo(-L / 2);
    const ps = highlightPieces([], [{ at: { x: 0, y: 0 }, label: null }], sizes, style, 0.04 * L, inner.grow);
    expect(ps.flatMap((p) => piecePoints(p))).toEqual([]);
    expect(unionOf(ps)).toEqual([]);
  });
});
