// @vitest-environment jsdom
//
// Three fixes: a spectrum file named for a nucleus other than the five common ones (29Si, 15N, 2H…)
// is not taken for a proton spectrum; Presentation Compare tells a stereocentre from its mirror
// image by its hand, not by how its wedges happen to be drawn; a highlight's shadow blurred past
// the highlight's own width, or a box with a negative corner radius in its file, no longer gives
// a canvas a negative radius.
// (Imports only modules that are on staging, so the tests can be run against it.)
import { describe, expect, it } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { nmrNucleus } from '../src/si/spectra';
import { Doc } from '../src/model';
import { slideDifferences } from '../src/deck/compare';
import { fullStyle, highlightPieces, highlightSizes, piecePoints, tracePieces, type Piece } from '../src/render/highlight';
import { highlightFx, unionOf } from '../src/render/highlight-fx';
import { readCdxml } from '../src/io/cdxml';
import { Renderer } from '../src/render/renderer';
import { VectorContext, VecPath } from '../src/render/vector';
import { shapePolygons } from '../src/render/fills';

describe('the type guessed for a spectrum file', () => {
  // (file names are made up; the nuclei are those NMR is run on, IUPAC 2001 NMR nomenclature
  // recommendations (NMR nomenclature: nuclear spin properties and conventions, Pure Appl. Chem. 73, 1795, 2001): 29Si, 15N, 2H, 77Se, 119Sn, 195Pt, 7Li, 17O, 27Al;
  // the compound names are textbook heterocycles and a fluorotelomer alcohol, indicated hydrogen as in the IUPAC 2013 recommendations, Favre and Powell, Nomenclature of Organic Chemistry)
  it('a nucleus with its decoupled one in braces is that nucleus, not 1H', () => {
    expect(guessSpectrum('3a_29Si{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_15N{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_119Sn{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_13C{1H}.pdf')).toBe('13C');
  });
  it('deuterium named after a compound number is deuterium', () => {
    expect(guessSpectrum('3a_2H.pdf')).toBe('Other NMR');
  });
  it('a name’s indicated hydrogen is not a nucleus', () => {
    expect(guessSpectrum('5-bromo-1H-indole_29Si.pdf')).toBe('Other NMR');
    expect(guessSpectrum('5-bromo-1H-Indole_29Si.pdf')).toBe('Other NMR');
    expect(guessSpectrum('1H-indole_15N.pdf')).toBe('Other NMR');
    expect(guessSpectrum('1H-1,2,4-triazole_15N.pdf')).toBe('Other NMR');
    expect(guessSpectrum('1H-indole_13C.pdf')).toBe('13C');
    expect(guessSpectrum('2(1H)-pyridone_13C.pdf')).toBe('13C');
    expect(guessSpectrum('quinolin-2(1H)-one_13C.pdf')).toBe('13C');
    expect(guessSpectrum('1H,1H,2H,2H-perfluorooctanol_19F.pdf')).toBe('19F');
  });
  it('a nucleus inside a formula is not one', () => {
    // (molecular formulas as a file name might carry them; only the letters matter)
    expect(guessSpectrum('C11H13ClO.pdf')).toBe('1H');
    expect(guessSpectrum('C10H15N.pdf')).toBe('1H');
    expect(guessSpectrum('C10H15N_19F.pdf')).toBe('19F');
  });
  it('a compound number at the start gives way to a nucleus named later', () => {
    expect(guessSpectrum('11b_13C.pdf')).toBe('13C');
    expect(guessSpectrum('1h_19F.pdf')).toBe('19F');
  });
  it('a nucleus followed by NMR comes first', () => {
    expect(guessSpectrum('compound 11B 1H NMR.pdf')).toBe('1H');
  });
  it('another isotope followed by NMR or a brace is another NMR', () => {
    expect(guessSpectrum('3a 7Li NMR.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a 27Al NMR.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_17O{1H}.pdf')).toBe('Other NMR');
  });
  it('the nucleus of a file already typed as Other NMR, whatever its case', () => {
    expect(nmrNucleus({ file: '3a_29si.pdf', type: 'Other NMR' })).toBe('29Si');
    expect(nmrNucleus({ file: '3a_7Li NMR.pdf', type: 'Other NMR' })).toBe('7Li');
  });
  it('still reads the nucleus of a file typed as Other NMR after a compound number or indicated hydrogen', () => {
    // (read right before the change too: this keeps it from going back; 2h a compound's number, 2H-azirine and 2H-chromene textbook heterocycles with indicated hydrogen)
    for (const [f, want] of [['2h_29Si.pdf', '29Si'], ['2H_29Si.pdf', '29Si'], ['2h_15N.pdf', '15N'], ['S2_2h_29Si.pdf', '29Si'], ['2-methyl-2H-indazole_15N.pdf', '15N'], ['2H-azirine_15N.pdf', '15N'], ['2H-chromene_29Si.pdf', '29Si'], ['3a_2H-chromene_77Se.pdf', '77Se']] as const) {
      expect(nmrNucleus({ file: f, type: 'Other NMR' }), f).toBe(want);
    }
  });
  it('a 2-D experiment run on from its nucleus is 2D NMR', () => {
    expect(guessSpectrum('3a_15NHMBC.pdf')).toBe('2D NMR');
    expect(guessSpectrum('3a_13CHSQC.pdf')).toBe('2D NMR');
  });
  it('a 2-D experiment is 2D NMR, a 1-D NOESY is not', () => {
    for (const n of ['3a_1H-15N HMBC.pdf', '3a HSQC.pdf', '3a COSY.pdf', '3a NOESY.pdf', '3a ROESY.pdf', '3a TOCSY.pdf', '3a HMQC.pdf', '3a gCOSY.pdf', '3a_gHSQC.pdf', '3a gHMBC.pdf', '3a HSQCAD.pdf', '3a edHSQC.pdf', '3a dqfCOSY.pdf', '3a HOESY.pdf', '3a DOSY.pdf', '3a INADEQUATE.pdf', '3a HETCOR.pdf', '3a 2D NMR.pdf']) {
      expect(guessSpectrum(n), n).toBe('2D NMR');
    }
  });
  it('still reads the names it read before', () => {
    // (these were read right before the change too: they keep it from going back)
    for (const [n, want] of [
      ['29Si.pdf', 'Other NMR'], ['3a_15N.pdf', 'Other NMR'], ['3a 77Se NMR.pdf', 'Other NMR'], ['3a_195Pt.pdf', 'Other NMR'],
      ['3a_1H.pdf', '1H'], ['3a_31P.pdf', '31P'], ['3a_11B.pdf', '11B'], ['2h_13C.pdf', '13C'], ['2h.pdf', '1H'], ['2H-chromene IR.pdf', 'IR'],
      ['3a 2H NMR.pdf', 'Other NMR'], ['3a_2H{1H}.pdf', 'Other NMR'], ['2h_29Si.pdf', 'Other NMR'], ['3a_13c.pdf', '13C'], ['3a_13CNMR.pdf', '13C'],
      ['3a_29si.pdf', 'Other NMR'], ['2d_NMR.pdf', '1H'], ['3a 1D NOESY.pdf', '1H'], ['3a_1D-TOCSY.pdf', '1H'],
      // (a letter run on after the nucleus, or a compound's letter or a word before it)
      ['3a_13Cdept.pdf', '13C'], ['3a_13CDEPT135.pdf', '13C'], ['3a_13Cspectrum.pdf', '13C'], ['3a_31Pdec.pdf', '31P'], ['3a_13CCDCl3.pdf', '13C'],
      ['3a13C.pdf', '13C'], ['5a19F.pdf', '19F'], ['Spectrum13C.pdf', '13C'], ['NMR13C.pdf', '13C'],
      // (2h in small letters is a compound's number unless NMR or a brace follows it directly)
      ['2h_NMR.pdf', '1H'], ['2h-NMR.pdf', '1H'], ['3a_2h_nmr.pdf', '1H'], ['2h_nmr_13C.pdf', '13C'],
      // (a nucleus at the start is used when no other is named)
      ['13c.pdf', '13C'], ['31p.pdf', '31P'], ['15n_3a.pdf', 'Other NMR'], ['11b_3a.pdf', '11B'],
      ['1H-13C.pdf', '1H'], ['1H,13C.pdf', '1H'], ['3a_1H-31P.pdf', '1H'],
      ['3a_{29Si}.pdf', 'Other NMR'], ['İ3a_13C.pdf', '13C'], ['3a.13C', '13C'], ['3a.29Si', 'Other NMR'],
    ] as const) expect(guessSpectrum(n), n).toBe(want);
    for (const [f, want] of [['3a_15N.pdf', '15N'], ['3a_29Si{1H}.pdf', '29Si'], ['3a_2H.pdf', '2H'], ['2H.pdf', '2H'], ['2H_3a.pdf', '2H'], ['3a_2H-cdcl3.pdf', '2H']] as const) {
      expect(nmrNucleus({ file: f, type: 'Other NMR' }), f).toBe(want);
    }
  });
});

describe('Presentation Compare and a stereocentre’s hand', () => {
  // Bromochlorofluoromethane, CHFClBr, the textbook chiral molecule (one carbon with four different
  // groups; its two enantiomers are mirror images that can't be laid on each other: IUPAC Gold Book,
  // "enantiomer"). Coordinates are made up; only how the groups go round the carbon matters.
  type Sub = { label: string; z: number; dx: number; dy: number; display?: 'wedge' | 'hashWedge' | 'hollowWedge' };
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
  const hashed = (subs: Sub[]) => subs.map((s) => (s.display ? { ...s, display: s.display === 'hashWedge' ? 'wedge' as const : 'hashWedge' as const } : s));
  /** Groups at angles (degrees, y down) round the carbon, `len` long (40 if not given). */
  const at = (subs: (Omit<Sub, 'dx' | 'dy'> & { deg: number; len?: number })[]): Sub[] =>
    subs.map(({ deg, len = 40, ...s }) => ({ ...s, dx: len * Math.cos((deg * Math.PI) / 180), dy: len * Math.sin((deg * Math.PI) / 180) }));
  const mirrorX = (x: number, y: number): [number, number] => [600 - x, y];

  it('the same molecule flipped over with its wedge turned to a hash is not a change', () => {
    // (a mirror flip makes the enantiomer; turning the wedge to a hash makes it back)
    expect(differ(drawn(one), drawn(hashed(one), mirrorX))).toEqual([]);
    expect(differ(drawn(one), drawn(hashed(one), (x, y) => [x, 600 - y]))).toEqual([]);
  });
  it('the wedged group drawn at another angle round the carbon is not a change of structure', () => {
    // (Br's wedge drawn up between F and Cl: the same three groups go round the same way in the page, Br still toward the viewer)
    const moved = [one[0], one[1], { ...Br, dx: 0, dy: -42, display: 'wedge' as const }, one[3]];
    // (only the structure's middle moved, with its Br)
    expect(differ(drawn(one), drawn(moved))).toEqual(['Moved: 1 object']);
  });
  it('the same hand with the wedge on another of the carbon’s bonds is not a change', () => {
    // (the hydrogen left out and so behind: F up, Cl down left, Br down right; Br or Cl wedged, both toward the viewer, the same enantiomer)
    const brUp = at([{ ...F, deg: 270 }, { ...Cl, deg: 150 }, { ...Br, deg: 30, display: 'wedge' }]);
    const clUp = at([{ ...F, deg: 270 }, { ...Cl, deg: 150, display: 'wedge' }, { ...Br, deg: 30 }]);
    expect(differ(drawn(brUp), drawn(clUp))).toEqual([]);
    // (four drawn: a wedge with a hash on the hydrogen says no more than the wedge alone)
    const both = at([{ ...F, deg: 0 }, { ...Cl, deg: 100 }, { ...Br, deg: 200, display: 'wedge' }, { ...H, deg: 290, display: 'hashWedge' }]);
    expect(differ(drawn(both), drawn(both.map((s) => (s.label === 'H' ? { ...s, display: undefined } : s))))).toEqual([]);
  });
  it('a hollow wedge is a wedge for the hand', () => {
    const filled = at([{ ...F, deg: 270 }, { ...Cl, deg: 150 }, { ...Br, deg: 30, display: 'wedge' }]);
    expect(differ(drawn(filled), drawn(filled.map((s) => (s.display ? { ...s, display: 'hollowWedge' as const } : s))))).toEqual([]);
  });
  it('the length a bond is drawn does not change the hand', () => {
    // (a wedged group at 0°, the others at 120°, 180° and 240°; the middle bond drawn 40 long, then 15)
    const O = { label: 'O', z: 8 };
    const spread = (len: number) => at([{ ...O, deg: 0, display: 'wedge' }, { ...F, deg: 120 }, { ...Cl, deg: 180, len }, { ...Br, deg: 240 }]);
    expect(differ(drawn(spread(40)), drawn(spread(15)))).not.toContain('Structure changed');
    expect(differ(drawn(spread(40)), drawn(spread(15), mirrorX))).toContain('Structure changed');
  });
  it('a centre drawn flat (a T, a cross, a square of two wedges) still tells its mirror image', () => {
    const T = at([{ ...F, deg: 0 }, { ...Cl, deg: 90, display: 'wedge' }, { ...Br, deg: 180 }]);
    const cross = at([{ ...F, deg: 0 }, { ...Cl, deg: 90, display: 'wedge' }, { ...Br, deg: 180 }, { ...H, deg: 270, display: 'hashWedge' }]);
    const square = at([{ ...F, deg: 45, display: 'wedge' }, { ...Cl, deg: 135, display: 'wedge' }, { ...Br, deg: 225 }, { ...H, deg: 315 }]);
    for (const subs of [T, cross, square]) {
      expect(differ(drawn(subs), drawn(subs))).toEqual([]);
      expect(differ(drawn(subs), drawn(subs, mirrorX))).toContain('Structure changed');
    }
  });
  it('a diastereomer is a change: the centres’ hands relative to each other count', () => {
    // (rings with methyl and chloro groups wedged or hashed: cis and trans ring substituents are
    // diastereomers, IUPAC Gold Book "cis, trans"; atoms placed on a made-up regular polygon)
    const ring = (n: number, subs: Record<number, [number, string, 'wedge' | 'hashWedge']>, mx = 1): Doc => {
      const d = new Doc();
      d.edit('Add', () => {
        const ids: number[] = [];
        for (let i = 0; i < n; i++) ids.push(d.addAtom(300 + mx * 40 * Math.cos((2 * Math.PI * i) / n), 300 + 40 * Math.sin((2 * Math.PI * i) / n)).id);
        for (let i = 0; i < n; i++) d.addBond(ids[i], ids[(i + 1) % n], 1);
        for (const [k, [z, label, display]] of Object.entries(subs)) {
          const t = (2 * Math.PI * Number(k)) / n;
          const a = d.addAtom(300 + mx * 75 * Math.cos(t), 300 + 75 * Math.sin(t), z, label ? { label } as never : {});
          d.addBond(ids[Number(k)], a.id, 1, display);
        }
      });
      return d;
    };
    // 1,2-dimethyl-4-chlorocyclopentane: the methyls and Cl on one side, or the methyls on the other side from the Cl
    expect(differ(ring(5, { 0: [6, '', 'wedge'], 1: [6, '', 'wedge'], 3: [17, 'Cl', 'wedge'] }), ring(5, { 0: [6, '', 'hashWedge'], 1: [6, '', 'hashWedge'], 3: [17, 'Cl', 'wedge'] }))).toContain('Structure changed');
    // 1,2-dichloro-4,5-dimethylcyclohexane, the same
    expect(differ(ring(6, { 0: [6, '', 'wedge'], 1: [6, '', 'wedge'], 3: [17, 'Cl', 'wedge'], 4: [17, 'Cl', 'wedge'] }), ring(6, { 0: [6, '', 'hashWedge'], 1: [6, '', 'hashWedge'], 3: [17, 'Cl', 'wedge'], 4: [17, 'Cl', 'wedge'] }))).toContain('Structure changed');
    // (all of it flipped over with every wedge turned to a hash: the same molecule)
    expect(differ(ring(5, { 0: [6, '', 'wedge'], 1: [6, '', 'wedge'], 3: [17, 'Cl', 'wedge'] }), ring(5, { 0: [6, '', 'hashWedge'], 1: [6, '', 'hashWedge'], 3: [17, 'Cl', 'hashWedge'] }, -1))).not.toContain('Structure changed');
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

describe('a highlight shadow blurred past the highlight', () => {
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

describe('a box with a negative corner radius in its file', () => {
  // (a made-up drawing: one rounded box with a shadow, its corner radius and shadow size written negative)
  const file = (cr: string, ss: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6" BondLength="30"><page id="1" BoundingBox="0 0 400 200" HeightPages="1" WidthPages="1"><graphic id="30" BoundingBox="300 120 200 60" Z="50" GraphicType="Rectangle" RectangleType="RoundEdge Shadow" CornerRadius="${cr}" ShadowSize="${ss}"/></page></CDXML>`;
  /** A recording context that throws on a negative radius, as a browser's canvas does (IndexSizeError, RangeError). */
  class StrictContext extends VectorContext {
    override arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean): void {
      if (r < 0) throw new DOMException('The radius provided is negative.', 'IndexSizeError');
      super.arc(x, y, r, a0, a1, ccw);
    }
    override ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw?: boolean): void {
      if (rx < 0 || ry < 0) throw new DOMException('The radius provided is negative.', 'IndexSizeError');
      super.ellipse(x, y, rx, ry, rot, a0, a1, ccw);
    }
    override roundRect(x: number, y: number, w: number, h: number, r?: number | number[]): void {
      if ([r ?? 0].flat().some((v) => v < 0)) throw new RangeError('The radius provided is negative.');
      super.roundRect(x, y, w, h, r);
    }
  }
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  const draw = (doc: Doc) => {
    const r = new Renderer(noCanvas, noCanvas);
    r.makePath = () => new VecPath() as unknown as Path2D;
    r.drawDocument(new StrictContext(() => 0.5) as unknown as CanvasRenderingContext2D, doc);
  };
  it('reads it as no radius and no shadow size', () => {
    const shape = [...readCdxml(file('-300', '-400')).doc.shapes.values()].find((s) => s.kind === 'rect')!;
    expect(shape.radius).toBe(0);
    expect(shape.shadowSize).toBe(0);
  });
  it('draws a box given a negative radius without throwing', () => {
    const doc = readCdxml(file('300', '400')).doc;
    const shape = [...doc.shapes.values()].find((s) => s.kind === 'rect')!;
    doc.edit('Radius', () => doc.updateShape(shape.id, { radius: -1.8, shadowSize: -2 }));
    expect(() => draw(doc)).not.toThrow();
    for (const outline of shapePolygons({ ...doc.shapes.get(shape.id)!, radius: -1.8 })) for (const p of outline) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
});
