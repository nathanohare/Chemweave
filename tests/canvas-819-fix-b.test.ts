// @vitest-environment jsdom
//
// Review fixes for batch 819 (B). Some tests fail on the code before batch 819 (paths it had not
// fixed); the others cover gaps in the batch's own fixes.
import { describe, expect, it } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';
import { nmrListHtml, nmrRows } from '../src/ui/nmr-panel';
import { Doc, type StereoInfo } from '../src/model';
import { extractDrawing } from '../src/io/extract-drawing';
import { snapshotOf, embedDrawingOf } from '../src/io/picture-embed';
import { withoutHidden } from '../src/live/visible';
import { Renderer } from '../src/render/renderer';
import { VecPath } from '../src/render/vector';
import { readCdxml } from '../src/io/cdxml';
import { carbonCharge } from '../src/render/renderer';
import { writeMolFile, writeSdfFile, writeKetFile, writeChemDoodleJson } from '../src/io/chem-formats';

describe('13C NMR of carbons labeled with a mass number other than 13', () => {
  // Natural carbon is about 1.1% 13C (IUPAC, Isotopic compositions of the elements 2013, Pure Appl.
  // Chem. 2016, 88, 293); a carbon labeled [14C] or [12C] is that nuclide alone at that place, with
  // no 13C to give a 13C signal. Its hydrogens still give a 1H signal.
  const hit = { value: 7, spread: 1, radius: 2, n: 5 };
  it('the lookup gives a [14C] or [11C] carbon no 13C shift, and a [13C] one keeps it', async () => {
    const { ShiftTable } = await import('../src/chem/nmr/lookup');
    const fake = { predict: () => hit };
    const g = {
      atoms: [14, 11, 13, 0].map((iso) => ({ el: 'C', q: 0, arom: false, h: 3, iso })),
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 3, o: 1 }],
    };
    const out = ShiftTable.prototype.predictAll.call(fake as never, g);
    expect(out.map((s) => s.c13 !== null)).toEqual([false, false, true, true]);
    expect(out.every((s) => s.h1 !== null)).toBe(true);
  });

  // Ethane written [12C]H3–CH3: the two methyls are equivalent (the 12C label names carbon's most
  // abundant isotope), so they share a row, but only the natural carbon gives a 13C signal.
  const atom = (h: number, iso = 0) => ({ el: 'C', q: 0, iso, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 1 });
  const ethane: NamerGraph = { atoms: [atom(3, 12), atom(3)], bonds: [{ u: 0, v: 1, o: 1, ez: null, ring: false }] as never };
  const shifts = [
    { atom: 0, c13: null, h1: { ...hit, value: 0.86 }, hCount: 3 },
    { atom: 1, c13: { ...hit, value: 7.3 }, h1: { ...hit, value: 0.86 }, hCount: 3 },
  ];
  it('a [12C] grouped with an equivalent natural carbon is not counted or listed in the 13C line', () => {
    const rows = nmrRows(ethane, shifts);
    expect(rows).toHaveLength(1);
    expect(rows[0].c13?.value).toBe(7.3);
    expect(rows[0].hCount).toBe(6);
    const c = nmrListHtml(rows, '13C');
    expect(c).not.toContain('2C');
    expect(c).toMatch(/<td>2<\/td>/);
    expect(c).not.toMatch(/1, 2/);
    // (the 1H line still has both methyls' hydrogens)
    const h = nmrListHtml(rows, '1H');
    expect(h).toContain('6H');
    expect(h).toContain('1, 2');
  });
  it('the same with the [12C] written second', () => {
    const rev: NamerGraph = { ...ethane, atoms: [atom(3), atom(3, 12)] };
    const rows = nmrRows(rev, [{ ...shifts[1], atom: 0 }, { ...shifts[0], atom: 1 }]);
    expect(rows[0].c13?.value).toBe(7.3);
    expect(nmrListHtml(rows, '13C')).toMatch(/<td>1<\/td>/);
  });
});

describe('copies of a drawing keep its stereo labels, as they were when copied', () => {
  // (labels as the window's live ones: a map that changes when the drawing does or another tab comes up)
  const drawing = (hidden = false) => {
    const d = new Doc();
    let c = 0, b = 0;
    d.bulk(() => {
      c = d.addAtom(0, 0, 6).id;
      const o = d.addAtom(20, 0, 8).id;
      b = d.addBond(c, o, 1).id;
      if (hidden) d.addCaption({ x: 10, y: 40, runs: [{ text: 'Hidden note' }], justify: 'left', hidden: true });
    });
    const labels = new Map<string, string | null>([[`a${c}`, 'R'], [`b${b}`, 'E']]);
    const live: StereoInfo & { version: number } = {
      atom: (id) => labels.get(`a${id}`), bond: (id) => labels.get(`b${id}`),
      undecided: () => false, asFirst: () => false, version: 1,
    };
    d.stereo = live;
    d.onlyHighlights = true;
    return { d, c, b, labels };
  };
  const sel = (c: number) => ({ atoms: new Set([c]), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  it('a copy of a selection or of the whole drawing (Copy, Copy as SVG) keeps the labels and highlights-only setting', () => {
    const { d, c, b } = drawing();
    const part = extractDrawing(d, sel(c));
    expect(part.stereo?.atom(c)).toBe('R');
    expect(part.onlyHighlights).toBe(true);
    const all = extractDrawing(d, null);
    expect(all.stereo?.atom(c)).toBe('R');
    expect(all.stereo?.bond(b)).toBe('E');
  });
  it('a copy does not change when the drawing\'s labels do', () => {
    const { d, c, labels } = drawing();
    const part = extractDrawing(d, sel(c));
    const snap = snapshotOf(d);
    labels.set(`a${c}`, 'S');
    expect(part.stereo?.atom(c)).toBe('R');
    expect(snap.stereo?.atom(c)).toBe('R');
    expect(snap.stereo).not.toBe(d.stereo);
  });
  it('the drawing without its hidden things, and a picture\'s drawing, keep the labels as they were', () => {
    const { d, c, labels } = drawing(true);
    const shown = withoutHidden(d);
    const pic = embedDrawingOf(d, sel(c));
    labels.set(`a${c}`, 'S');
    expect(shown.stereo?.atom(c)).toBe('R');
    expect(pic.stereo?.atom(c)).toBe('R');
    expect(pic.onlyHighlights).toBe(true);
  });
  it('a drawing with no labels worked out gives copies with none', () => {
    const d = new Doc();
    d.bulk(() => { d.addAtom(0, 0, 6); });
    expect(extractDrawing(d, null).stereo).toBeNull();
    expect(snapshotOf(d).stereo).toBeNull();
  });
});

describe('centered wedged or hashed double bonds, drawn as the single bond is', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  // A centered double bond C1=C2 30 pt long, with `more` extra bonds on C1 (a ring atom, say).
  const paths = (display: string, opts: { more?: number; hashSpacing?: number } = {}) => {
    const d = new Doc();
    let id = 0;
    d.edit('build', () => {
      const a = d.addAtom(0, 0, 6).id, b = d.addAtom(30, 0, 6).id;
      id = d.addBond(a, b, 2, display as never, { dpos: 'center', ...(opts.hashSpacing !== undefined ? { hashSpacing: opts.hashSpacing } : {}) }).id;
      for (let k = 0; k < (opts.more ?? 0); k++) d.addBond(a, d.addAtom(-15, 26 * (k ? -1 : 1), 6).id, 1);
    });
    const r = new Renderer(noCanvas, noCanvas);
    r.makePath = () => new VecPath() as unknown as Path2D;
    const bb = { thin: new VecPath(), bold: new VecPath(), dashed: new VecPath(), fills: new VecPath(), tips: new VecPath() };
    const bond = d.bonds.get(id)!;
    (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(d, bond, d.atoms.get(bond.a1), d.atoms.get(bond.a2), bb);
    const segs = bb.thin.segs as { k: string; x: number; y: number }[];
    const moves = segs.filter((x) => x.k === 'M');
    // (the hashes: strokes straight across the bond, which runs along x)
    const hashes = segs.flatMap((m, i) => (m.k === 'M' && segs[i + 1]?.k === 'L' && Math.abs(segs[i + 1].x - m.x) < 1e-6 ? [m.x] : []));
    return { thin: segs.length, moves: moves.length, firstX: Math.min(...hashes) };
  };
  it('keeps hollow and wavy wedges on either side of an offset double bond', () => {
    for (const dpos of ['left', 'right'] as const) {
      for (const display of ['hollowWedge', 'wavyWedge'] as const) {
        const d = new Doc();
        const b = d.edit('Draw', () => d.addBond(d.addAtom(0, 0).id, d.addAtom(30, 0).id, 2, display, { dpos }));
        const r = new Renderer(noCanvas, noCanvas);
        r.makePath = () => new VecPath() as unknown as Path2D;
        const bb = { thin: new VecPath(), bold: new VecPath(), dashed: new VecPath(), fills: new VecPath(), tips: new VecPath() };
        (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(d, b, d.atoms.get(b.a1), d.atoms.get(b.a2), bb);
        // Two ordinary strokes would have only two moves and two lines.
        expect(bb.thin.segs.length).toBeGreaterThan(4);
      }
    }
  });

  it('a hash spacing that is no length draws the two lines, not nothing or a hash per point', () => {
    for (const hs of [0, NaN]) {
      expect(paths('hash', { hashSpacing: hs }).moves).toBe(2);
      expect(paths('hashWedge', { hashSpacing: hs }).moves).toBe(2);
    }
  });
  it('the hashes stop a hash spacing short at an atom with other bonds, as a single hashed bond\'s do', () => {
    // (ChemDraw 25's hashed bond, as the single-bond path of the renderer draws it)
    const free = paths('hash'), joined = paths('hash', { more: 2 });
    expect(joined.firstX).toBeGreaterThan(free.firstX + 1);
  });
  it('a centered hollow wedged double bond keeps its outline', () => {
    expect(paths('hollowWedge').thin).toBeGreaterThan(paths('solid').thin + 2);
  });
});

describe('the note for ionic and partial bonds left out of a file', () => {
  // A molfile has bond types 1 to 10 only (BIOVIA CTfile Formats, bond block), none for an ionic or
  // partial bond; the note names the kinds left out. Sodium chloride (Na⁺ Cl⁻) with an ionic bond and
  // chloromethane with a partial C–Cl bond (an SN2 transition state), textbook drawings.
  const draw = (ionic: boolean, partial: boolean) => {
    const d = new Doc();
    d.edit('build', () => {
      if (ionic) d.addBond(d.addAtom(0, 0, 11, { charge: 1 }).id, d.addAtom(20, 0, 17, { charge: -1 }).id, 1, 'ionic');
      if (partial) d.addBond(d.addAtom(0, 40, 6).id, d.addAtom(20, 40, 17).id, 0.5, 'dash');
    });
    return d;
  };
  it('names only the kind that was left out', () => {
    expect(writeMolFile(draw(true, false)).notes).toContain('ionic bonds left out (the file has no ionic bond)');
    expect(writeMolFile(draw(false, true)).notes).toContain('partial bonds left out (the file has no partial bond)');
    expect(writeSdfFile(draw(true, true)).notes).toContain('ionic and partial bonds left out (the file has no ionic or partial bond)');
  });
  it('Ketcher and ChemDoodle JSON files say so too', () => {
    expect(writeKetFile(draw(true, false)).notes?.join(' ')).toMatch(/ionic bonds left out/);
    expect(writeChemDoodleJson(draw(false, true)).notes?.join(' ')).toMatch(/partial bonds left out/);
  });
});

describe('an atom or bond size of no size in a CDXML file', () => {
  // (typed here in ChemDraw's CDXML layout; never a file ChemDraw made: CONTRIBUTING)
  const file = (ls: string, lw: string) => '<?xml version="1.0" encoding="UTF-8" ?><CDXML LabelFont="3" LabelSize="10" LineWidth="0.6"><fonttable><font id="3" name="Arial"/></fonttable><page id="1"><fragment id="2">'
    + `<n id="3" p="50 50" Charge="1" LabelSize="${ls}"/><n id="5" p="62 57"/><b id="6" B="3" E="5" LineWidth="${lw}"/></fragment></page></CDXML>`;
  it('a LabelSize or LineWidth of 0, negative or not a number is the document\'s size', () => {
    for (const [ls, lw] of [['0', '0'], ['-10', '-0.6'], ['x', 'x']]) {
      const d = readCdxml(file(ls, lw)).doc;
      const a = [...d.atoms.values()].find((x) => x.charge === 1)!;
      expect(a.s ?? 1).toBe(1);
      expect([...d.bonds.values()][0].s ?? 1).toBe(1);
      // (so its charge sign is drawn at a size, the right way up)
      expect(carbonCharge(d, a).size).toBeGreaterThan(0);
    }
  });
  it('a real size is still read', () => {
    const d = readCdxml(file('20', '1.2')).doc;
    expect([...d.atoms.values()].find((x) => x.charge === 1)!.s).toBe(2);
    expect([...d.bonds.values()][0].s).toBe(2);
  });
});
