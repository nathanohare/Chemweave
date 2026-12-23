// @vitest-environment jsdom
//
// Small faults left in energy diagrams, Animate Reaction, wavy arrows and raised signs (coordinators #2041, #2009).
// One describe per Fixed line of changes/c-lows-2041.md, in order.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { drawEnergy, ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { arrowHit } from '../src/objects';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

/** The texts (with room `off` taken from their tops and bottoms) and levels drawn in the middle column of a diagram with these levels there. */
function column(levels: [number, string][], h: number, look: EnergyData['look'] = undefined) {
  const doc = new Doc(), m = plainMeasure(doc);
  const data: EnergyData = {
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h, ...(look ? { look } : {}),
    paths: levels.map(([g, label]) => ({ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label, g }, { label: 'P', g: -10 }] })),
  };
  doc.edit('Draw', () => { drawEnergy(doc, m, data, { x: 0, y: 0 }); });
  const near = (x1: number, x2: number) => Math.abs((x1 + x2) / 2 - 150) < 20 && x2 - x1 < 70;
  const texts = [...doc.captions.values()].map((c) => m.captionBox(c)).filter((b) => near(b.x1, b.x2));
  const bars = [...doc.shapes.values()].filter((s) => s.kind === 'line' && s.bold && near(s.x1, s.x2)).map((s) => ({ y: s.y1, half: (s.lineWidth ?? doc.style.boldWidth) / 2 }));
  return { texts, bars };
}

// (no source needed: made-up energies)
describe('tight levels in one column of an energy diagram', () => {
  it('have no name or energy across a level where there is room for all', () => {
    for (const h of [200, 205, 210]) {
      const { texts, bars } = column([[10, ''], [20, 'A'], [20.5, ''], [12, 'B']], h);
      expect(texts).toHaveLength(6);
      for (const b of texts) for (const { y } of bars) expect(b.y1 < y && b.y2 > y, `${h}: ${b.y1} to ${b.y2} over ${y}`).toBe(false);
    }
  });
});

describe('thick levels in one column of an energy diagram', () => {
  it('have no text over their edges', () => {
    // (the middle one's energy fits under it, and over it only with the thick level's lower half left out)
    for (let h = 82; h <= 92; h++) {
      const { texts, bars } = column([[20, 'A'], [14, ''], [7, 'B']], h, { levelWidth: 8 });
      for (const b of texts) for (const { y, half } of bars) expect(Math.min(b.y2, y + half) - Math.max(b.y1, y - half), `${h}`).toBeLessThan(0.01);
    }
  });
  it('have their own texts clear of them, however thick', () => {
    for (const levelWidth of [8, 10, 12, 20]) {
      const { texts, bars } = column([[17, 'A'], [3, 'B']], 300, { levelWidth });
      expect(texts).toHaveLength(4);
      for (const b of texts) for (const { y, half } of bars) expect(Math.min(b.y2, y + half) - Math.max(b.y1, y - half), `${levelWidth}`).toBeLessThan(0.01);
    }
  });
  it('that touch still have their texts on the outer sides', () => {
    // (nearer each other than they are thick, as drawn or by default)
    for (const [levels, h, look] of [[[[20.5, 'B'], [20, 'A']], 100, undefined], [[[20, 'A'], [18, 'B']], 90, { levelWidth: 8 }]] as [[number, string][], number, EnergyData['look']][]) {
      const { texts, bars } = column(levels, h, look), ys = bars.map((b) => b.y);
      expect(texts.filter((b) => b.y2 < Math.min(...ys))).toHaveLength(2);
      expect(texts.filter((b) => b.y1 > Math.max(...ys))).toHaveLength(2);
    }
  });
});

describe('an acetal made beside an unsaturated ring of the same atoms', () => {
  it('keeps the diol whole in the animation, with 1,3-dioxole standing by', () => {
    // (no source needed: drawn input; the C=O oxygen leaves as water, Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 11)
    withMeasure((t, s) => arialWidth(t, s), () => {
      const doc = new Doc();
      const draw = (smiles: string[], x0: number) => smiles.map((s, n) => {
        const mol = RDKit.get_mol(s), lines = mol.get_molblock().split('\n');
        mol.delete();
        const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), ids: number[] = [];
        for (let i = 0; i < na; i++) ids.push(doc.addAtom(x0 + n * 120 + parseFloat(lines[4 + i].slice(0, 10)) * 9.6, parseFloat(lines[4 + i].slice(10, 20)) * 9.6, lines[4 + i].slice(31, 34).trim() === 'O' ? 8 : 6).id);
        for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2); }
        return ids;
      });
      let a: number[][] = [], b: number[][] = [];
      doc.edit('Draw', () => { a = draw(['CC=O', 'OCCO', 'CC1OC=CO1'], 0); b = draw(['CC1OCCO1', 'O', 'CC1OC=CO1'], 1000); });
      const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
      const map = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap, to = (id: number) => Number(map.get(String(id)));
      for (const id of a[1]) expect(b[0]).toContain(to(id));
      for (const id of a[2]) expect(b[2]).toContain(to(id));
    });
  });
});

describe('the click area of a wavy equilibrium arrow', () => {
  it('reaches no farther than its waves, which are lower than one arrow\'s', () => {
    const doc = new Doc();
    const at = (equilibrium: boolean, dy: number) => { let r!: Arrow; doc.edit('Draw', () => { r = doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 100, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'wavy', lineWidth: 1, noGo: false, equilibrium, sweep: 0, headLength: 8, headWidth: 3 }); }); return arrowHit(r, { x: 50, y: dy }, 0); };
    // (shafts 1.5 from the middle, waves half a point high; one arrow's waves are two line widths high)
    expect([at(true, 1.9), at(true, 2.6), at(true, 3.4)]).toEqual([true, false, false]);
    expect([at(false, 1.9), at(false, 2.6)]).toEqual([true, false]);
  });
});

describe('a raised zero, plus and minus', () => {
  it('are measured as raised signs, not as average letters', () => {
    // (no source needed: an estimate, between the raised digits of Arial's metrics, 333 to 430, and a letter's 556)
    for (const ch of '⁰⁺⁻₊₋') for (const bold of [false, true]) {
      expect(arialWidth(ch, 1000, bold), ch).toBeGreaterThan(333);
      expect(arialWidth(ch, 1000, bold), ch).toBeLessThan(500);
    }
  });
});
