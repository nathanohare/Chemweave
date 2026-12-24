// @vitest-environment jsdom
//
// Coordinators #2238: small faults of mechanism arrows, animation and what the drawing says of its bonds. Every drawing is built here.

import { describe, expect, it } from 'vitest';
import { axialTags } from '../src/chem/axial';
import { crossingBonds, crossingGaps, type FrontLine } from '../src/chem/crossing';
import { makeRoomForPair } from '../src/chem/lone-pairs';
import { toMolfile } from '../src/chem/molfile';
import { undrawnCount } from '../src/chem/undrawn-hydrogens';
import { Editor } from '../src/editor/editor';
import { Doc, type Bond, type BondDisplay } from '../src/model';
import { sceneOf } from '../src/morph/scene';
import { depthShadePrefs } from '../src/render/depth-shade';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
window.requestAnimationFrame = () => 0;
const rendererOf = (): Renderer => new Renderer(document.createElement('canvas'), document.createElement('canvas'));

describe('a label pasted with small Unicode digits and signs', () => {
  it('is the formula it shows, with its hydrogens and charge', () => {
    const doc = new Doc(), scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    const typed = (text: string) => {
      let id = 0;
      doc.edit('Label', () => { id = doc.addAtom(0, 0, 6).id; ed.applyLabel(id, text); });
      return [doc.atoms.get(id)!.label, undrawnCount(doc, id) > 0];
    };
    expect(typed('BH₄⁻')).toEqual(['BH4-', true]);
    expect(typed('NH₄⁺')).toEqual(['NH4+', true]);
    expect(typed('CO₂Me')[0]).toBe('CO2Me');
    expect(typed('SO₄²⁻')[0]).toBe('SO42-');
    // (raised digits that are no charge are no counts: isotopes and numbered groups stay as pasted, as do metals named like a group)
    for (const text of ['C²H₃', 'O²H', 'O¹³CH₃', 'H₂¹⁸O', 'CH₂¹³CH₃', 'PR¹₂', 'NR¹R²', '¹³CH₃', 'R²⁺', 'Pr³⁺', 'Ac³⁺', 'Np⁴⁺']) expect(typed(text)[0]).toBe(text);
    // (nor does what is no formula change)
    expect(typed('R¹')[0]).toBe('R¹');
    expect(typed('Q₇z')[0]).toBe('Q₇z');
  });
});

describe('a carbon that takes a pair', () => {
  it('keeps the hydrogen of its agostic C–H, which the metal holds too', () => {
    const made = (agostic: boolean) => {
      const doc = new Doc();
      let c = 0, h = 0;
      doc.edit('Draw', () => {
        c = doc.addAtom(0, 0, 6).id;
        h = doc.addAtom(14, 0, 1).id;
        doc.addBond(c, h, 1);
        for (const [x, y] of [[-10, 10], [-10, -10], [0, 14]]) doc.addBond(c, doc.addAtom(x, y, 6).id, 1);
        if (agostic) { const mid = doc.addAtom(7, 0, 6, { multi: [c, h] }), ti = doc.addAtom(7, -20, 22); doc.addBond(ti.id, mid.id, 1); }
      });
      doc.edit('Pair', () => { makeRoomForPair(doc, c, (id, to) => doc.updateAtom(id, { charge: to })); });
      return doc.atoms.has(h);
    };
    expect(made(false)).toBe(false);
    expect(made(true)).toBe(true);
  });
});

describe('a molfile', () => {
  /** 2-Bromo-2',6-dichloro-6'-bromobiphenyl with one ring edge at the axis wedged, its rings with circles or alternating bonds. */
  const biaryl = (circle: boolean, display: BondDisplay): Doc => {
    const doc = new Doc(), L = 30, H = Math.sqrt(3) / 2;
    const half: [number, number][] = [[-0.5, 0], [-1, H], [-2, H], [-2.5, 0], [-2, -H], [-1, -H]];
    doc.edit('Draw', () => {
      const ids = [...half, ...half.map(([x, y]): [number, number] => [-x, y])].map(([x, y]) => doc.addAtom(x * L, -y * L, 6).id);
      for (const o of [0, 6]) for (let k = 0; k < 6; k++) {
        const edge = o === 0 && k === 5;
        doc.addBond(ids[edge ? 0 : o + k], ids[edge ? 5 : o + (k + 1) % 6], circle ? 1.5 : k % 2 ? 1 : 2, edge ? display : 'solid', circle ? { circle: true } : {});
      }
      doc.addBond(ids[0], ids[6], 1);
      for (const [k, z] of [[1, 17], [5, 35], [7, 17], [11, 35]]) { const p = doc.atoms.get(ids[k])!; doc.addBond(p.id, doc.addAtom(p.x + (k < 6 ? 0.5 : -0.5) * L, p.y + Math.sign(p.y) * H * L, z).id, 1); }
    });
    return doc;
  };
  const hand = (doc: Doc) => axialTags(toMolfile(doc, doc.atoms.keys()).molblock).bonds.map((b) => b[2]);

  it('says which atropisomer a hindered biaryl is with circles in its rings, as with alternating bonds', () => {
    // (the reference is the same drawing with alternating bonds, whose Ra and Sa are checked by hand in tests/axial.test.ts)
    const [up, down] = (['wedge', 'hashWedge'] as const).map((d) => hand(biaryl(false, d)));
    expect(up).toHaveLength(1);
    expect(up).not.toEqual(down);
    expect(hand(biaryl(true, 'wedge'))).toEqual(up);
    expect(hand(biaryl(true, 'hashWedge'))).toEqual(down);
    // (with no wedge, the rings are written as before)
    expect(toMolfile(biaryl(true, 'solid'), biaryl(true, 'solid').atoms.keys()).molblock).toMatch(/^ {2}2 {2}3 {2}4 {2}0/m);
  });

  it('writes the same bonds with a wedge as without one where the wedge says nothing or would move an N–H or a charge', () => {
    /** A circled ring of `zs` with a phenyl (or, `acetyl`, a C(=O)CH3) on atom `at` and the bond after it drawn as `display`. */
    const ring = (zs: { z: number; charge?: number }[], at: number, display: BondDisplay, acetyl = false): string[] => {
      const doc = new Doc(), n = zs.length, L = 14.4, R = L / (2 * Math.sin(Math.PI / n));
      doc.edit('Draw', () => {
        const put = (cx: number, cy: number, m: number, r: number, turn: number) => Array.from({ length: m }, (_, k) => ({ x: cx + r * Math.cos(turn + 2 * Math.PI * k / m), y: cy + r * Math.sin(turn + 2 * Math.PI * k / m) }));
        const ids = put(0, 0, n, R, 0).map((p, k) => doc.addAtom(p.x, p.y, zs[k].z, zs[k].charge ? { charge: zs[k].charge } : {}).id);
        ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n], 1.5, k === at ? display : 'solid', { circle: true }));
        const way = 2 * Math.PI * at / n, far = (d: number) => ({ x: d * Math.cos(way), y: d * Math.sin(way) });
        if (acetyl) {
          const c = far(R + L), x = doc.addAtom(c.x, c.y, 6).id;
          doc.addBond(ids[at], x, 1);
          for (const [turn, z, order] of [[1, 8, 2], [-1, 6, 1]]) doc.addBond(x, doc.addAtom(c.x + L * Math.cos(way + turn), c.y + L * Math.sin(way + turn), z).id, order);
        } else {
          const mid = far(R + 2 * L), ph = put(mid.x, mid.y, 6, L, way + Math.PI).map((p) => doc.addAtom(p.x, p.y, 6).id);
          ph.forEach((id, k) => doc.addBond(id, ph[(k + 1) % 6], k % 2 ? 1 : 2));
          doc.addBond(ids[at], ph[0], 1);
        }
      });
      // (atoms and orders of the bonds, whatever wedge they have)
      return toMolfile(doc, doc.atoms.keys()).molblock.split('\n').filter((l) => /^( *\d+){4}$/.test(l) && l.length === 12).map((l) => l.slice(0, 9)).sort();
    };
    const C = { z: 6 }, N = { z: 7 }, plus = { z: 6, charge: 1 };
    for (const zs of [[C, C, N, C, C], [N, C, N, C, C], [N, N, C, C, C], [plus, C, C, C, C, C, C]]) for (let at = 0; at < zs.length; at++) {
      if (zs[at] !== C) continue;
      const plain = ring(zs, at, 'solid'), wedged = ring(zs, at, 'wedge');
      const doubled = (bonds: string[]) => new Set(bonds.filter((b) => b.endsWith('2')).flatMap((b) => [Number(b.slice(0, 3)), Number(b.slice(3, 6))]));
      expect(plain.length).toBeGreaterThan(zs.length);
      expect(wedged.some((b) => b.endsWith('4'))).toBe(false);
      expect([zs.map((x) => x.z), at, [...doubled(wedged)].sort()]).toEqual([zs.map((x) => x.z), at, [...doubled(plain)].sort()]);
    }
    expect(ring([C, C, C, C, C, C], 0, 'wedge', true)).toEqual(ring([C, C, C, C, C, C], 0, 'solid', true));
  });
});

describe('a ligand drawn with a line to each atom', () => {
  it('leaves no gap in the ring for the line to its middle, which isn\'t drawn', () => {
    const doc = new Doc();
    let hapto: Bond, edges: Bond[] = [];
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(20 * Math.cos(k * Math.PI / 3), 8 * Math.sin(k * Math.PI / 3), 6).id);
      edges = ring.map((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1)!);
      hapto = doc.addBond(doc.addAtom(1, 40, 26).id, doc.addAtom(0, 0, 6, { multi: ring }).id, 1)!;
    });
    const r = rendererOf() as unknown as { frontLines: (doc: Doc, o: Bond) => FrontLine[] };
    const gaps = () => edges.flatMap((b) => crossingGaps(doc, b, 2, crossingBonds(doc, b), (o) => r.frontLines(doc, o))).length;
    expect(gaps()).toBe(1);
    doc.edit('Hapto Bond to Each Atom', () => doc.updateBond(hapto!.id, { spokes: true }));
    expect(gaps()).toBe(0);
  });
});

describe('the reaction animation', () => {
  it('shades structures by depth where the drawing does', () => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    let ids: number[] = [], b1 = 0, b2 = 0, red = 0;
    doc.edit('Draw', () => {
      ids = [0, 1, 2, 3].map((k) => doc.addAtom(14 * k, 0, k === 3 ? 8 : 6, { depth: -14 * k }).id);
      b1 = doc.addBond(ids[0], ids[1], 1)!.id;
      red = doc.addBond(ids[1], ids[2], 1, 'solid', { color: '#ff0000' })!.id;
      b2 = doc.addBond(ids[2], ids[3], 1)!.id;
    });
    const was = { ...depthShadePrefs };
    const look = () => { const sc = sceneOf(doc, ids, rendererOf()); return { near: sc.bonds.get(String(b1))!, far: sc.bonds.get(String(b2))!, red: sc.bonds.get(String(red))!, o: sc.nodes.get(String(ids[3]))!.label! }; };
    try {
      Object.assign(depthShadePrefs, { on: false });
      const plain = look();
      expect(plain.near.color).toEqual(plain.far.color);
      Object.assign(depthShadePrefs, { on: true, near: '#000000', far: '#999999', curve: 'linear', thin: true, thinTo: 0.5 });
      const deep = look();
      // (the back end of the colors is 0x99 of 0xff)
      expect(deep.o.color.map((c) => Math.round(c * 255))).toEqual([153, 153, 153]);
      expect(deep.far.color[0]).toBeGreaterThan(deep.near.color[0] + 0.2);
      expect(deep.far.w).toBeLessThan(deep.near.w);
      expect(deep.red.color).toEqual(plain.red.color);
    } finally { Object.assign(depthShadePrefs, was); }
  }));
});
