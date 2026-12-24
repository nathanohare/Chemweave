// @vitest-environment jsdom
//
// Charges beside atom labels keep clear of bonds (a bond under the sign starts past it, and a
// charge that would leave almost nothing of a short bond moves), and lone pairs dragged round
// an atom keep the way they were aimed through a CDXML save.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { chargeInk, chargePrefs, labelBonds, labelSpec, layoutLabel, type LabelBond } from '../src/chem/labels';
import { plainMeasure } from '../src/chem/reaction';
import { symbolAt } from '../src/chem/mechanism';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { distToSegment, exitParam, fromAngle, inPolygon, passParam, DEG } from '../src/geom';
import { arialWidth } from '../src/text-metrics';
import { carbonCharge, Renderer, withMeasure } from '../src/render/renderer';
import { sceneOf } from '../src/morph/scene';

const measure = (t: string, s: number) => arialWidth(t, s);
const bond = (deg: number, extra: Partial<LabelBond> = {}): LabelBond => ({ ...fromAngle(deg * DEG), len: 14.4, spread: 0.3, ...extra });
const chargeRun = (bonds: LabelBond[], charge = 1, h = 0) => {
  const spec = labelSpec(7, null, charge, 0, bonds.length + h, bonds.length)!;
  const lay = layoutLabel(spec, bonds, 10, measure);
  return lay.runs[lay.charge!];
};

/** Where the middle of the sign is, from the atom. */
const middle = (run: { dx: number; dy: number; size: number; text: string }) => ({ x: run.dx + arialWidth(run.text, run.size) / 2, y: run.dy - 0.35 * run.size });
/** Whether a bond at this angle runs into the sign. */
const hits = (run: { dx: number; dy: number; size: number; text: string }, deg: number) => {
  const d = fromAngle(deg * DEG);
  return chargeInk(run.text, run.dx, run.dy, run.size, measure).some((r) => passParam({ x: 0, y: 0 }, { x: d.x * 14.4, y: d.y * 14.4 }, r) > 0);
};

afterEach(() => { chargePrefs.clear = chargePrefs.outside = false; });

/** An O⁻ at the wide end of a wedge drawn at this angle from its carbon: where the sign goes, and how much of the wedge is left past it. */
const wedgeOnOxide = (deg: number, look: BondDisplay = 'wedge') => {
  const doc = new Doc();
  let id = 0;
  doc.edit('draw', () => { const c = doc.addAtom(0, 0, 6).id, d = fromAngle(deg * DEG); id = doc.addAtom(14.4 * d.x, 14.4 * d.y, 8, { charge: -1 }).id; doc.addBond(c, id, 1, look); });
  const lay = layoutLabel(labelSpec(8, null, -1, 0, 1, 1)!, labelBonds(doc, doc.atoms.get(id)!), 10, measure), run = lay.runs[lay.charge!];
  const back = fromAngle((deg + 180) * DEG), end = { x: back.x * 14.4, y: back.y * 14.4 };
  // (the wedge is 1.5 pt to each side of its middle at the O)
  const under = chargeInk(run.text, run.dx, run.dy, run.size, measure).map((r) => passParam({ x: 0, y: 0 }, end, { x1: r.x1 - 1.5, y1: r.y1 - 1.5, x2: r.x2 + 1.5, y2: r.y2 + 1.5 }));
  return 14.4 * (1 - Math.max(...under));
};

describe('a wedge whose wide end is at an O⁻', () => {
  it('is not cut to a stub by the sign', () => {
    for (let deg = 0; deg < 360; deg += 5) expect(wedgeOnOxide(deg), String(deg)).toBeGreaterThan(5.5);
  });
  it('nor is a bold bond', () => {
    for (let deg = 0; deg < 360; deg += 5) expect(wedgeOnOxide(deg, 'bold'), String(deg)).toBeGreaterThan(5.5);
  });
});

describe('passParam', () => {
  const r = { x1: 2, y1: -2, x2: 6, y2: 2 };
  it('gives where a segment comes out of a box it passes through', () => {
    expect(passParam({ x: 0, y: 0 }, { x: 10, y: 0 }, r)).toBeCloseTo(0.6);
  });
  it('is 0 for a segment that misses the box', () => {
    expect(passParam({ x: 0, y: 5 }, { x: 10, y: 5 }, r)).toBe(0);
  });
  it('matches exitParam when the segment starts inside', () => {
    const a = { x: 3, y: 0 }, b = { x: 13, y: 4 };
    expect(passParam(a, b, r)).toBeCloseTo(exitParam(a, b, r));
  });
});

describe('where a charge goes by its label', () => {
  it('stays raised after the label in a pyridinium ring, as in ChemDraw (the bond is cut short instead)', () => {
    // N at the bottom of the ring: ring bonds up and to each side, a methyl straight down
    const run = chargeRun([bond(-30, { spread: 2.9 }), bond(-150), bond(90)], 1, 1);
    const alone = chargeRun([-30, -150, 90].map((d) => fromAngle(d * DEG)), 1, 1);
    expect([run.dx, run.dy]).toEqual([alone.dx, alone.dy]);
  });

  it('moves off a short bond to another label (a bent C=N⁺=N⁻)', () => {
    const run = chargeRun([bond(-30, { spread: 2.9, far: true }), bond(150, { spread: 2.9 })], 1);
    const home = chargeRun([bond(-30, { spread: 2.9 }), bond(150, { spread: 2.9 })], 1);
    expect(run.dx !== home.dx || run.dy !== home.dy).toBe(true);
    for (const deg of [-30, 150]) expect(hits(run, deg)).toBe(false);
  });

  it('stays put when bond lengths are not given', () => {
    const run = chargeRun([{ ...fromAngle(-30 * DEG), far: true }, fromAngle(150 * DEG)]);
    const home = chargeRun([fromAngle(-30 * DEG), fromAngle(150 * DEG)]);
    expect([run.dx, run.dy]).toEqual([home.dx, home.dy]);
  });

  it('reads bond lengths, widths and labelled ends from the drawing', () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const c = doc.addAtom(100, 100), n = doc.addAtom(112.5, 92.8, 7, { charge: 1 }), n2 = doc.addAtom(125, 100, 7, { charge: -1 });
      doc.addBond(c.id, n.id, 2);
      doc.addBond(n.id, n2.id, 2);
      return { n: n.id };
    });
    const b = labelBonds(doc, doc.atoms.get(ids.n)!);
    expect(b.map((x) => x.far).sort()).toEqual([false, true]);
    expect(b[0].len).toBeCloseTo(14.43, 1);
    expect(b[0].spread).toBeGreaterThan(doc.style.lineWidth);
  });
});

describe('Settings ▸ Structure Drawing ▸ Move charges out of the way of bonds', () => {
  beforeEach(() => { chargePrefs.clear = true; });

  it('keeps the charge raised after the label when no bond runs into it there', () => {
    const run = chargeRun([bond(90), bond(-150)]), alone = chargeRun([fromAngle(90 * DEG)]);
    expect([run.dx, run.dy]).toEqual([alone.dx, alone.dy]);
  });

  it('keeps off the bonds whichever way they point, above the atom when there is a clear place there', () => {
    for (let d = 0; d < 360; d += 3) for (const [n, charge] of [[1, -1], [2, -1], [4, 1]]) {
      const angles = Array.from({ length: n }, (_, i) => d + (i * 360) / n);
      const run = chargeRun(angles.map((a) => bond(a)), charge, charge < 0 ? 2 - n : 0);
      for (const a of angles) expect(hits(run, a), `${n} bonds at ${d}`).toBe(false);
      if (n < 4) expect(middle(run).y, `${n} bonds at ${d}`).toBeLessThan(0);
    }
  });

  it('stays nearer its own atom than a hydrogen stacked above or below it', () => {
    for (let d = 0; d < 360; d += 5) {
      const lay = layoutLabel(labelSpec(7, null, 1, 0, 3, 3)!, [0, 120, 240].map((k) => bond(d + k)), 10, measure);
      const h = lay.runs.find((r) => r.text === 'H');
      if (!h || Math.abs(h.dy) < 6) continue; // (beside the N, the sign comes after it)
      const m = middle(lay.runs[lay.charge!]), hx = h.dx + arialWidth('H', 10) / 2, hy = h.dy - 3.6;
      expect(Math.hypot(m.x, m.y), String(d)).toBeLessThan(Math.hypot(m.x - hx, m.y - hy));
    }
  });
});

describe('Settings ▸ Structure Drawing ▸ Place charges outside rings', () => {
  beforeEach(() => { chargePrefs.outside = true; });

  /** A ring of n with an N⁺ on it that has methyls (turned `leans` from straight out), the N at this angle from the ring's middle, and where its sign goes. */
  const ringCharge = (deg: number, n = 6, leans = [0], double = true) => {
    const doc = new Doc(), R = 14.4 / (2 * Math.sin(Math.PI / n));
    const ids = doc.edit('build', () => {
      const at = Array.from({ length: n }, (_, i) => fromAngle((deg + (i * 360) / n) * DEG, R));
      const ring = at.map((p, i) => doc.addAtom(p.x, p.y, i ? 6 : 7, i ? {} : { charge: 1 }).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % n], !double || i % 2 || i === n - 1 ? 1 : 2));
      for (const lean of leans) {
        const m = fromAngle((deg + lean) * DEG, 14.4);
        doc.addBond(ring[0], doc.addAtom(at[0].x + m.x, at[0].y + m.y).id, 1);
      }
      return ring;
    });
    const a = doc.atoms.get(ids[0])!, bonds = labelBonds(doc, a);
    const lay = layoutLabel(labelSpec(7, null, 1, 0, 4, bonds.length)!, bonds, 10, measure), run = lay.runs[lay.charge!], m = middle(run);
    return { run, from: m, at: { x: a.x + m.x, y: a.y + m.y }, poly: ids.map((id) => doc.atoms.get(id)!), angles: bonds.map((b) => Math.atan2(b.y, b.x) / DEG) };
  };

  it('puts a pyridinium\'s + down and to the right of an N at the bottom', () => {
    const { from } = ringCharge(90);
    expect(from.x).toBeGreaterThan(3);
    expect(from.y).toBeGreaterThan(1);
  });

  it('is outside the ring and off its bonds whichever way the ring is turned', () => {
    for (const n of [5, 6, 7]) for (let d = 0; d < 360; d += 5) {
      const { run, at, poly, angles } = ringCharge(d, n);
      expect(inPolygon(at, poly), `ring of ${n} at ${d}`).toBe(false);
      for (const a of angles) expect(hits(run, a), `ring of ${n} at ${d}`).toBe(false);
    }
  });

  it('stays outside the ring when both settings are on and a bond off the ring pushes it away', () => {
    chargePrefs.clear = true;
    for (const n of [4, 5, 6, 7]) for (const leans of [[-80], [0], [40], [80], [-55, 55], [-90, 0]]) for (let d = 0; d < 360; d += 3) {
      const { run, at, poly, angles } = ringCharge(d, n, leans, false);
      expect(inPolygon(at, poly), `ring of ${n} at ${d}, methyls turned ${leans}`).toBe(false);
      for (const a of angles) expect(hits(run, a), `ring of ${n} at ${d}`).toBe(false);
    }
  });

  it('leaves the charge of an atom that is on no ring where it is', () => {
    const run = chargeRun([bond(-30)]);
    chargePrefs.outside = false;
    const off = chargeRun([bond(-30)]);
    expect([run.dx, run.dy]).toEqual([off.dx, off.dy]);
  });
});

describe('charges on atoms next to each other', () => {
  it('keeps the + and the − of a nitro group apart, whichever is drawn first and whichever way it is turned', () => {
    for (const prefs of [{ clear: true, outside: false }, { clear: true, outside: true }]) for (const oFirst of [false, true]) for (let d = 0; d < 360; d += 5) {
      Object.assign(chargePrefs, prefs);
      const doc = new Doc();
      const pair = doc.edit('nitro', () => {
        const at = (deg: number) => fromAngle(deg * DEG, 14.4), m = at(d);
        const early = oFirst ? doc.addAtom(m.x, m.y, 8, { charge: -1 }) : null;
        const n = doc.addAtom(0, 0, 7, { charge: 1 });
        const o = early ?? doc.addAtom(m.x, m.y, 8, { charge: -1 });
        const o2 = at(d + 120), c = at(d + 240);
        doc.addBond(n.id, o.id, 1); doc.addBond(n.id, doc.addAtom(o2.x, o2.y, 8).id, 2); doc.addBond(n.id, doc.addAtom(c.x, c.y).id, 1);
        return [n.id, o.id];
      });
      const [plus, minus] = pair.map((id) => {
        const a = doc.atoms.get(id)!;
        const lay = layoutLabel(labelSpec(a.z, null, a.charge, 0, doc.valenceSum(id), doc.degree(id))!, labelBonds(doc, a), 10, measure), r = lay.runs[lay.charge!];
        return chargeInk(r.text, a.x + r.dx, a.y + r.dy, r.size, measure);
      });
      const gap = Math.min(...plus.flatMap((p) => minus.map((q) => Math.hypot(Math.max(p.x1 - q.x2, q.x1 - p.x2, 0), Math.max(p.y1 - q.y2, q.y1 - p.y2, 0)))));
      expect(gap, `${d}${oFirst ? ', O first' : ''}`).toBeGreaterThan(1);
    }
  });
});

describe('nitro, azoxy, diazonium, azide and N-oxide groups at every angle, with any of the settings', () => {
  // atoms as [x, y, element, charge] in bond lengths, the N⁺ first and its multiple bond first of the bonds
  type Group = { atoms: [number, number, number, number][]; bonds: [number, number, 1 | 2 | 3][] };
  const H = Math.sqrt(3) / 2;
  const groups: Record<string, Group> = {
    nitro: { atoms: [[0, 0, 7, 1], [1, 0, 8, 0], [-0.5, H, 8, -1], [-0.5, -H, 6, 0]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1]] },
    azoxy: { atoms: [[0, 0, 7, 1], [1, 0, 7, 0], [-0.5, H, 8, -1], [-0.5, -H, 6, 0], [1.5, H, 6, 0]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1]] },
    diazonium: { atoms: [[0, 0, 7, 1], [1, 0, 7, 0], [-1, 0, 6, 0]], bonds: [[0, 1, 3], [0, 2, 1]] },
    azide: { atoms: [[0, 0, 7, 1], [1, 0, 7, -1], [-1, 0, 7, 0], [-1.5, H, 6, 0]], bonds: [[0, 1, 2], [0, 2, 2], [2, 3, 1]] },
    'pyridine N-oxide': { atoms: [[0, 0, 7, 1], [0.5, H, 6, 0], [1.5, H, 6, 0], [2, 0, 6, 0], [1.5, -H, 6, 0], [0.5, -H, 6, 0], [-1, 0, 8, -1]], bonds: [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]] },
  };
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

  /** How long each line of a multiple bond is drawn. */
  const lineLengths = (r: Renderer, doc: Doc, id: number): number[] => {
    const b = doc.bonds.get(id)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    const l = Math.hypot(q.x - p.x, q.y - p.y), ux = (q.x - p.x) / l, uy = (q.y - p.y) / l;
    const lines: { off: number; long: number }[] = [];
    let at = { x: 0, y: 0 };
    const path = {
      moveTo: (x: number, y: number) => { at = { x, y }; },
      lineTo: (x: number, y: number) => {
        const dx = x - at.x, dy = y - at.y, long = Math.hypot(dx, dy), off = (x - p.x) * uy - (y - p.y) * ux;
        // (along the bond, so not the short strokes of a line's round end)
        if (long > 1e-6 && Math.abs(dx * uy - dy * ux) < 0.05 * long) {
          const same = lines.find((o) => Math.abs(o.off - off) < 0.8);
          if (same) same.long = Math.max(same.long, long); else lines.push({ off, long });
        }
        at = { x, y };
      },
      closePath: () => {}, arc: () => {}, quadraticCurveTo: () => {},
    };
    (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(doc, b, p, q, { thin: path, bold: path, dashed: path, fills: path, tips: path });
    return lines.map((o) => o.long);
  };

  it.each(Object.keys(groups))('%s: every line of the multiple bond is there to see, and the signs are apart', (name) => withMeasure(measure, () => {
    const { atoms, bonds } = groups[name];
    // (one check for both: a sign moved off a bond's line must not land on the other sign)
    for (const [clear, outside] of [[false, false], [true, false], [false, true], [true, true]]) for (const mirror of [1, -1]) for (const last of [false, true]) for (let d = 0; d < 360; d++) {
      Object.assign(chargePrefs, { clear, outside });
      const doc = new Doc(), u = fromAngle(d * DEG, 14.4), ids: number[] = [];
      const first = doc.edit('Draw', () => {
        const order = atoms.map((_, i) => i);
        for (const i of last ? order.reverse() : order) {
          const [x, y, z, charge] = atoms[i];
          ids[i] = doc.addAtom(x * u.x - mirror * y * u.y, x * u.y + mirror * y * u.x, z, { charge }).id;
        }
        return bonds.map(([i, j, order]) => doc.addBond(ids[i], ids[j], order))[0]!;
      });
      const r = new Renderer(noCanvas, noCanvas), where = `${d}, mirror ${mirror}, N ${last ? 'last' : 'first'}, clear ${clear}, outside ${outside}`;
      const lines = lineLengths(r, doc, first.id);
      if (lines.length !== first.order || Math.min(...lines) < 0.33 * Math.max(...lines)) expect.fail(`lines ${lines.map((l) => l.toFixed(1)).join(', ')} at ${where}`);
      const signs = atoms.flatMap(([, , , charge], i) => {
        if (!charge) return [];
        const a = doc.atoms.get(ids[i])!, lay = r.atomInfo(doc, a).layout!, run = lay.runs[lay.charge!];
        return [chargeInk(run.text, a.x + run.dx, a.y + run.dy, run.size, measure)];
      });
      if (signs.length < 2) continue;
      const gap = Math.min(...signs[0].flatMap((p) => signs[1].map((q) => Math.hypot(Math.max(p.x1 - q.x2, q.x1 - p.x2, 0), Math.max(p.y1 - q.y2, q.y1 - p.y2, 0)))));
      if (gap <= 1) expect.fail(`signs ${gap.toFixed(1)} apart at ${where}`);
    }
  }));
});

describe('the charge of a carbon drawn without a label', () => {
  /** A C⁺ with neighbors at these angles, the first two in a ring of six when asked, and where its sign goes from it. */
  const cation = (angles: number[], ring = false) => {
    const doc = new Doc();
    const a = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 6, { charge: 1 });
      const n = angles.map((d) => { const p = fromAngle(d * DEG, 14.4); const o = doc.addAtom(p.x, p.y); doc.addBond(a.id, o.id); return o; });
      if (ring) {
        const m = fromAngle(((angles[0] + angles[1]) / 2) * DEG, 28.8), f = (p: { x: number; y: number }) => doc.addAtom(p.x + m.x, p.y + m.y);
        const x = f(fromAngle((angles[0] + 180) * DEG, 14.4)), y = f({ x: 0, y: 0 }), z = f(fromAngle((angles[1] + 180) * DEG, 14.4));
        // (the ring's far side: across from each neighbor through its middle)
        doc.addBond(n[0].id, z.id); doc.addBond(z.id, y.id); doc.addBond(y.id, x.id); doc.addBond(x.id, n[1].id);
      }
      return a;
    });
    const { at, size } = carbonCharge(doc, a);
    return { at, size };
  };
  const nearest = (at: { x: number; y: number }, angles: number[]) => Math.min(...angles.map((d) => distToSegment(at, { x: 0, y: 0 }, fromAngle(d * DEG, 14.4))));

  it('is off its bonds where they cancel, whichever way they point', () => {
    for (let d = 0; d < 120; d += 5) {
      const angles = [d, d + 120, d + 240], { at, size } = cation(angles);
      expect(nearest(at, angles), String(d)).toBeGreaterThan(0.35 * size);
    }
  });

  it('keeps the whole of a 2+ off its bonds', () => {
    for (let d = 0; d < 120; d += 5) {
      const doc = new Doc(), angles = [d, d + 120, d + 240];
      const a = doc.edit('build', () => {
        const a = doc.addAtom(0, 0, 6, { charge: 2 });
        for (const g of angles) { const p = fromAngle(g * DEG, 14.4); doc.addBond(a.id, doc.addAtom(p.x, p.y).id); }
        return a;
      });
      const { at, size, text } = carbonCharge(doc, a), w = arialWidth(text, size);
      const box = { x1: at.x - w / 2, x2: at.x + w / 2, y1: at.y - 0.3 * size, y2: at.y + 0.3 * size };
      for (const g of angles) expect(passParam({ x: 0, y: 0 }, fromAngle(g * DEG, 14.4), box), String(d)).toBe(0);
    }
  });

  it('is in the same place in the animation', () => withMeasure(measure, () => {
    const doc = new Doc();
    const a = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 6, { charge: 1 });
      for (const g of [-45, 75, 195]) { const p = fromAngle(g * DEG, 14.4); doc.addBond(a.id, doc.addAtom(p.x, p.y).id); }
      return a;
    });
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const node = [...sceneOf(doc, doc.atoms.keys(), new Renderer(noCanvas, noCanvas)).nodes.values()].find((n) => n.charge)!, { at, size, text } = carbonCharge(doc, a);
    expect(node.charge!.glyph.dx).toBeCloseTo(at.x - arialWidth(text, size) / 2, 6);
    expect(node.charge!.glyph.dy).toBeCloseTo(at.y + 0.35 * size, 6);
  }));

  it('is outside the ring with that setting on', () => {
    chargePrefs.outside = true;
    for (let d = 0; d < 360; d += 15) {
      const angles = [d, d + 120, d + 240], { at, size } = cation(angles, true), dir = Math.atan2(at.y, at.x) / DEG;
      // (the ring takes the 120° between the first two)
      expect((((dir - d) % 360) + 360) % 360, String(d)).toBeGreaterThan(120);
      expect(nearest(at, angles), String(d)).toBeGreaterThan(0.35 * size);
    }
  });
});

describe('a moved charge in a CDXML file', () => {
  it('leaves the label where it starts without the settings', () => {
    const where = () => {
      const doc = new Doc();
      doc.edit('build', () => {
        const ring = Array.from({ length: 6 }, (_, i) => { const p = fromAngle((90 + 60 * i) * DEG, 14.4); return doc.addAtom(p.x, p.y, i ? 6 : 7, i ? {} : { charge: 1 }).id; });
        ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      });
      return /<t [^>]*p="[^"]*"/.exec(writeCdxml(doc))![0].match(/ p="([^"]*)"/)![1];
    };
    const plain = where();
    chargePrefs.outside = chargePrefs.clear = true;
    expect(where()).toBe(plain);
  });
});

describe('lone pairs aimed by dragging', () => {
  function pyridine() {
    const doc = new Doc();
    const n = doc.edit('build', () => {
      const n = doc.addAtom(100, 100, 7);
      const a = doc.addAtom(87.5, 92.8), b = doc.addAtom(112.5, 92.8);
      doc.addBond(n.id, a.id);
      doc.addBond(n.id, b.id, 2);
      return n.id;
    });
    return { doc, n };
  }

  it('puts the pair just clear of the label, the way it was aimed', () => {
    const { doc, n } = pyridine();
    const d = fromAngle(37 * DEG);
    const at = symbolAt(doc, plainMeasure(doc), n, d, 2.6);
    const v = { x: at.x - 100, y: at.y - 100 };
    expect(Math.atan2(v.y, v.x) / DEG).toBeCloseTo(37, 5);
    expect(Math.hypot(v.x, v.y)).toBeGreaterThan(5);
    expect(Math.hypot(v.x, v.y)).toBeLessThan(12);
  });

  it('keeps a pair at any angle through a CDXML save and open', () => {
    const { doc } = pyridine();
    // dots across the direction 37° below the right-hand side
    const c = { x: 106, y: 105 }, n = fromAngle((37 + 90) * DEG);
    doc.edit('pair', () => doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: c.x - n.x * 1.12, y1: c.y - n.y * 1.12, x2: c.x + n.x * 1.12, y2: c.y + n.y * 1.12 }));
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()].find((x) => x.symbol === 'LonePair')!;
    expect(Math.atan2(s.y2 - s.y1, s.x2 - s.x1) / DEG).toBeCloseTo(127, 0);
    expect((s.x1 + s.x2) / 2).toBeCloseTo(106, 1);
    expect((s.y1 + s.y2) / 2).toBeCloseTo(105, 1);
  });
});
