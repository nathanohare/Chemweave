// Fixes for batch 819 (B): each test fails on the code before its fix.
import { describe, expect, it } from 'vitest';
import { Renderer, carbonCharge } from '../src/render/renderer';
import { VecPath } from '../src/render/vector';
import { Doc } from '../src/model';
import { withoutHidden } from '../src/live/visible';
import { embedDrawingOf } from '../src/io/picture-embed';
import { writeMolFile, writeSdfFile, writeCmlFile } from '../src/io/chem-formats';

describe('MOL export of ionic and partial bonds', () => {
  // Sodium chloride drawn with an ionic bond (Na⁺ Cl⁻, textbook) and a partial bond in an SN2
  // transition state drawn on chloromethane. A molfile has bond types 1 to 10 only (BIOVIA CTfile
  // Formats, bond block), none for an ionic or partial bond, so the save must say it left them out.
  const salt = () => {
    const d = new Doc();
    d.edit('build', () => {
      const na = d.addAtom(0, 0, 11, { charge: 1 }).id;
      const cl = d.addAtom(20, 0, 17, { charge: -1 }).id;
      d.addBond(na, cl, 1, 'ionic');
    });
    return d;
  };
  const partial = () => {
    const d = new Doc();
    d.edit('build', () => {
      const c = d.addAtom(0, 0, 6).id;
      const cl = d.addAtom(20, 0, 17).id;
      d.addBond(c, cl, 0.5, 'dash');
    });
    return d;
  };
  it('a MOL file says ionic and partial bonds were left out', () => {
    expect(writeMolFile(salt()).notes?.join(' ')).toMatch(/^ionic bonds left out/);
    expect(writeMolFile(partial()).notes?.join(' ')).toMatch(/^partial bonds left out/);
  });
  it('SD files say so too, and a CML file keeps the partial ones', () => {
    expect(writeSdfFile(salt()).notes?.join(' ')).toMatch(/ionic bonds left out/);
    expect(writeSdfFile(partial()).notes?.join(' ')).toMatch(/partial bonds left out/);
    // (CML's own order for one is partial01; coordinators #1849)
    const cml = writeCmlFile(partial());
    expect(cml.text).toMatch(/order="partial01"/);
    expect((cml.notes ?? []).join(' ')).not.toMatch(/partial/);
  });
  it('a dative bond, which a molfile keeps, gives no such note', () => {
    const d = new Doc();
    d.edit('build', () => {
      const n = d.addAtom(0, 0, 7).id, b = d.addAtom(20, 0, 5).id;
      d.addBond(n, b, 1, 'dative');
    });
    expect((writeMolFile(d).notes ?? []).join(' ')).not.toMatch(/ionic and partial/);
  });
});

describe('13C NMR prediction of a carbon labeled 12C', () => {
  // Ethane with one carbon written [12C]. Natural carbon is about 1.1% 13C (IUPAC, Isotopic
  // compositions of the elements 2013, Pure Appl. Chem. 2016, 88, 293); 12C has no nuclear spin
  // (IUPAC, NMR nomenclature, Pure Appl. Chem. 2001, 73, 1795), so the labeled carbon gives no 13C
  // signal, while its hydrogens still give a 1H one.
  const ethane = {
    atoms: [{ el: 'C', q: 0, arom: false, h: 3, iso: 12 }, { el: 'C', q: 0, arom: false, h: 3 }],
    bonds: [{ u: 0, v: 1, o: 1 }],
  };
  const hit = { value: 7, spread: 1, radius: 2, n: 5 };
  it('the lookup gives the [12C] carbon no 13C shift, but keeps its 1H shift and the other carbon\'s', async () => {
    const { ShiftTable } = await import('../src/chem/nmr/lookup');
    const fake = { predict: () => hit };
    const out = ShiftTable.prototype.predictAll.call(fake as never, ethane);
    expect(out[0].c13).toBeNull();
    expect(out[0].h1).not.toBeNull();
    expect(out[1].c13).not.toBeNull();
  });
  it('the network blend adds no 13C shift to the [12C] carbon', async () => {
    const { blendNet } = await import('../src/chem/nmr/net');
    const shifts = [{ atom: 0, c13: null, h1: null, hCount: 3 }, { atom: 1, c13: null, h1: null, hCount: 3 }];
    const net = [0, 1].map(() => ({ c13: 7, c13sd: 1, h1: 0.9, h1sd: 0.1, h1gap: NaN }));
    blendNet(null, ethane, shifts as never, net as never);
    expect(shifts[0].c13).toBeNull();
    expect(shifts[1].c13).not.toBeNull();
  });
});

describe('copies of a drawing keep its stereo labels and highlights-only setting', () => {
  const drawing = () => {
    const d = new Doc();
    let c = 0;
    d.bulk(() => {
      c = d.addAtom(0, 0, 6).id;
      d.addBond(c, d.addAtom(20, 0, 8).id, 1);
      d.addCaption({ x: 10, y: 40, runs: [{ text: 'Hidden note' }], justify: 'left', hidden: true });
    });
    d.stereo = { atom: (id) => (id === c ? 'R' : null), bond: () => null };
    d.onlyHighlights = true;
    return { d, c };
  };
  it('the drawing without its hidden things keeps them', () => {
    const { d, c } = drawing();
    const out = withoutHidden(d);
    expect(out).not.toBe(d);
    expect(out.stereo?.atom(c)).toBe('R');
    expect(out.onlyHighlights).toBe(true);
  });
  it('a picture\'s drawing of a selection keeps them, with or without hidden things', () => {
    const { d, c } = drawing();
    const sel = { atoms: new Set([c]), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    const part = embedDrawingOf(d, sel as never);
    expect(part.stereo?.atom(c)).toBe('R');
    expect(part.onlyHighlights).toBe(true);
    for (const x of d.captions.values()) d.bulk(() => d.updateCaption(x.id, { hidden: false }));
    const plain = embedDrawingOf(d, sel as never);
    expect(plain.stereo?.atom(c)).toBe('R');
    expect(plain.onlyHighlights).toBe(true);
  });
});

describe('centered wedged or hashed double bonds', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  const paths = (display: 'wedge' | 'hashWedge' | 'hash' | 'solid') => {
    const d = new Doc();
    let id = 0;
    d.edit('build', () => {
      const a = d.addAtom(0, 0, 6).id, b = d.addAtom(30, 0, 6).id;
      id = d.addBond(a, b, 2, display, { dpos: 'center' }).id;
    });
    const r = new Renderer(noCanvas, noCanvas);
    r.makePath = () => new VecPath() as unknown as Path2D;
    const bb = { thin: new VecPath(), bold: new VecPath(), dashed: new VecPath(), fills: new VecPath(), tips: new VecPath() };
    const bond = d.bonds.get(id)!;
    (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(d, bond, d.atoms.get(bond.a1), d.atoms.get(bond.a2), bb);
    return { thinMoves: bb.thin.segs.filter((x) => x.k === 'M').length, fills: bb.fills.segs.length };
  };
  it('a centered wedged double bond is drawn with its wedge', () => {
    expect(paths('solid').fills).toBe(0);
    expect(paths('wedge').fills).toBeGreaterThan(0);
  });
  it('a centered hashed or hashed-wedge double bond is drawn with its hashes', () => {
    // (a plain centered double bond is two strokes; hashes add many)
    expect(paths('solid').thinMoves).toBe(2);
    expect(paths('hashWedge').thinMoves).toBeGreaterThan(3);
    expect(paths('hash').thinMoves).toBeGreaterThan(3);
  });
});

describe('the charge sign of a resized skeletal carbon', () => {
  it('is drawn at the carbon\'s own size', () => {
    const d = new Doc();
    let big = 0, plain = 0;
    d.edit('build', () => {
      plain = d.addAtom(0, 0, 6, { charge: 1 }).id;
      big = d.addAtom(100, 0, 6, { charge: 1, s: 2 }).id;
    });
    const p = carbonCharge(d, d.atoms.get(plain)!), b = carbonCharge(d, d.atoms.get(big)!);
    expect(b.size).toBeCloseTo(2 * p.size, 6);
    // (and set off from the carbon by twice as much)
    expect(Math.hypot(b.at.x - 100, b.at.y)).toBeCloseTo(2 * Math.hypot(p.at.x, p.at.y), 6);
  });
});
