// @vitest-environment jsdom
//
// Coordinators #1989: small faults left on the Canvas and in its diagrams. One describe per Fixed line of
// changes/c-canvas-1989.md. Every drawing is built here; the energies are made up, to be told apart.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { refitTableFigures } from '../src/editor/table-figs';
import { deleteRow, emptyTable, layoutTable, type TableLayout } from '../src/table';
import type { TableData } from '../src/model';
import { arialWidth } from '../src/text-metrics';
import { plainMeasure } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { NEWMAN_LOOK, putMark, putNewman, refitNewman, structureKey, type NewmanData } from '../src/design/newman';
import { drawEnergy, ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';
import { Renderer, withMeasure } from '../src/render/renderer';
import { changedRange, retextRuns } from '../src/richtext';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

describe('a table row with a structure in repeat brackets, deleted', () => {
  it('takes the brackets with the structure, and Undo brings both back', () => {
    const doc = new Doc(), layoutOf = (t: TableData): TableLayout => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const L = doc.style.bondLength, t = emptyTable(3, 2, 10);
    let table = 0;
    doc.beforeCommit = (before) => refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
    const structure = (r: number, repeat: string) => {
      const s = doc.shapes.get(table)!, lay = layoutOf(s.table!), x = s.x1 + lay.xs[1] + 12, y = s.y1 + (lay.ys[r] + lay.ys[r + 1]) / 2;
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(x + k * 0.87 * L, y + (k % 2 ? -L / 4 : L / 4)).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      const [l, right] = bracketsAround({ x1: x + 0.43 * L, y1: y - L, x2: x + 3 * 0.87 * L - 0.43 * L, y2: y + L }, 'square');
      doc.addShape({ ...l, bracketPair: r });
      doc.addShape({ ...right, repeat, bracketPair: r });
      return ids;
    };
    doc.edit('Table', () => { const lay = layoutOf(t); table = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    doc.edit('Draw', () => { structure(1, 'n'); });
    doc.edit('Draw', () => { structure(2, 'm'); });
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([2, 2]);
    doc.edit('Delete Row', () => { doc.updateShape(table, { table: deleteRow(doc.shapes.get(table)!.table!, 1) }); });
    expect(doc.atoms.size).toBe(4);
    expect([...doc.shapes.values()].filter((s) => s.kind === 'bracket')).toHaveLength(2);
    expect(repeatGroups(doc).map((g) => [g.label.repeat, g.inner.length])).toEqual([['m', 2]]);
    doc.undo();
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([2, 2]);
  });

  it('takes a pair round the structures of two cells of the row too', () => {
    const doc = new Doc(), layoutOf = (t: TableData): TableLayout => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const L = doc.style.bondLength, t = emptyTable(3, 3, 10), lay = layoutOf(t);
    let table = 0;
    doc.edit('Draw', () => {
      table = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      const y = (lay.ys[1] + lay.ys[2]) / 2;
      for (const c of [1, 2]) { const x = (lay.xs[c] + lay.xs[c + 1]) / 2 - L / 2; doc.addBond(doc.addAtom(x, y).id, doc.addAtom(x + L, y).id, 1); }
      const [l, r] = bracketsAround({ x1: (lay.xs[1] + lay.xs[2]) / 2 - L, y1: y - L, x2: (lay.xs[2] + lay.xs[3]) / 2 + L, y2: y + L }, 'square');
      doc.addShape({ ...l, bracketPair: 1 });
      doc.addShape({ ...r, repeat: 'n', bracketPair: 1 });
    });
    expect(repeatGroups(doc)[0].inner).toHaveLength(4);
    doc.beforeCommit = (before) => refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
    doc.edit('Delete Row', () => { doc.updateShape(table, { table: deleteRow(doc.shapes.get(table)!.table!, 1) }); });
    expect([doc.atoms.size, [...doc.shapes.values()].filter((s) => s.kind === 'bracket').length]).toEqual([0, 0]);
  });
});

describe('a hidden viewing mark of a Newman projection', () => {
  function project(eye?: 'lashes') {
    const doc = new Doc();
    let ids: number[] = [], id = 0;
    doc.edit('Draw', () => {
      ids = [0, 1, 2, 3].map((k) => doc.addAtom(100 + 12 * k, 100 + (k % 2 ? -7 : 0)).id);
      ids.slice(1).forEach((x, k) => doc.addBond(ids[k], x, 1));
      const g = (label: string, angle: number) => ({ label, angle }) as NewmanData['front'][number];
      const d: NewmanData = {
        kind: 'newman', front: [g('CH3', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('CH3', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable',
        look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front: ids[1], back: ids[2], key: structureKey(doc, ids) },
      };
      d.mark = putMark(doc, d, '#1a56db');
      id = putNewman(doc, plainMeasure(doc), d, { x: 500, y: 200 });
      if (eye) doc.updateShape(id, { newman: { ...doc.shapes.get(id)!.newman!, look: { ...structuredClone(NEWMAN_LOOK), eye } } });
    });
    const mark = () => doc.shapes.get(id)!.newman!.mark!;
    const hide = (arrows: number[]) => doc.edit('Hide', () => { for (const x of mark().shapes) doc.updateShape(x, { hidden: true }); for (const x of arrows) doc.updateArrow(x, { hidden: true }); });
    const move = () => { doc.beforeCommit = (before) => { refitNewman(doc, before); }; doc.edit('Move', () => { for (const x of ids) doc.updateAtom(x, { x: doc.atoms.get(x)!.x + 30 }); }); };
    return { doc, mark, hide, move };
  }

  it('stays hidden, its arrows too, when the structure moves', () => {
    const { doc, mark, hide, move } = project(), was = mark().arrows;
    hide(was);
    move();
    expect(mark().arrows).not.toEqual(was);
    expect(mark().arrows.map((x) => !!doc.arrows.get(x)!.hidden)).toEqual(was.map(() => true));
  });

  it('stays hidden when the new eye has another number of arrows, and one arrow alone as it was', () => {
    const other = project('lashes');
    other.hide(other.mark().arrows);
    const n = other.mark().arrows.length;
    other.move();
    expect(other.mark().arrows.length).not.toBe(n);
    expect(other.mark().arrows.every((x) => other.doc.arrows.get(x)!.hidden)).toBe(true);
    const one = project();
    one.hide([one.mark().arrows[0]]);
    one.move();
    expect(one.mark().arrows.map((x) => !!one.doc.arrows.get(x)!.hidden)).toEqual([true, false]);
  });
});

describe('close levels in one column of an energy diagram', () => {
  // (no source needed: made-up energies)
  it.each([
    [[20, 'TS1'], [17.5, '']], [[20, 'TS1'], [18.5, 'TS2']], [[20, 'TS1'], [19.5, 'TS2']], [[20, 'TS1'], [15, 'TS2']], [[20, ''], [16, 'TS2']],
    // three or more, and two names at one level
    [[20, ''], [17.5, ''], [13.5, '']], [[20, 'TS1'], [15.5, 'TS2'], [10.5, 'TS3']], [[20, ''], [17.5, 'B'], [12.5, '']], [[13.7, ''], [10.3, ''], [15.8, '']],
    [[15, 'A'], [15, 'B'], [12.5, '']],
  ] as [number, string][][])('have no text over a level or over another: %j %j %j', (...levels) => {
      const doc = new Doc(), m = plainMeasure(doc), given = levels.filter(Boolean);
      const data: EnergyData = {
        ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 200,
        paths: given.map(([g, label], i) => ({ name: '', color: ['#c00000', '#000000', '#1a56db'][i], points: [{ label: 'SM', g: 0 }, { label, g }, { label: 'P', g: -10 }] })),
      };
      doc.edit('Draw', () => { drawEnergy(doc, m, data, { x: 0, y: 0 }); });
      const near = (x1: number, x2: number) => Math.abs((x1 + x2) / 2 - 150) < 20 && x2 - x1 < 70;
      const texts = [...doc.captions.values()].map((c) => m.captionBox(c)).filter((b) => near(b.x1, b.x2));
      const bars = [...doc.shapes.values()].filter((s) => s.kind === 'line' && s.bold && near(s.x1, s.x2)).map((s) => s.y1);
      const heights = new Set(given.map(([g]) => g)).size;
      expect(bars).toHaveLength(heights);
      expect(texts).toHaveLength(heights + given.filter(([, name]) => name).length);
      for (const [i, b] of texts.entries()) {
        for (const y of bars) expect(b.y1 < y && b.y2 > y).toBe(false);
        for (const o of texts.slice(i + 1)) expect(Math.min(b.y2, o.y2) - Math.max(b.y1, o.y1)).toBeLessThan(1);
      }
    });
});

describe('an acetal made beside a solvent of the same formula', () => {
  it('keeps the diol whole in the animation, with dioxane or ethyl acetate standing by', () => {
    // (no source needed: drawn input; the C=O oxygen leaves as water, Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 11)
    for (const solvent of ['C1COCCO1', 'CCOC(C)=O']) withMeasure((t, s) => arialWidth(t, s), () => {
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
      doc.edit('Draw', () => { a = draw(['CC=O', 'OCCO', solvent], 0); b = draw(['CC1OCCO1', 'O', solvent], 1000); });
      const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
      const map = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap, to = (id: number) => Number(map.get(String(id)));
      for (const id of a[1]) expect(b[0]).toContain(to(id));
      expect(to(a[0][2])).toBe(b[1][0]);
      for (const id of a[2]) expect(b[2]).toContain(to(id));
    });
  });
});

describe('an emoji typed over by one like it', () => {
  it('is changed whole, and its neighbors keep their formatting', () => {
    // (😀 and 😁 begin with the same half, 😀 and 🨀 end with the same one)
    expect(changedRange('a😀b', 'a😁b')).toEqual({ start: 1, end: 3, tail: 1 });
    expect(changedRange('a\u{1F600}b', 'a\u{1FA00}b')).toEqual({ start: 1, end: 3, tail: 1 });
    expect(changedRange('😀', '😀😀')).toEqual({ start: 2, end: 2, tail: 0 });
    expect(changedRange('ab', 'acb')).toEqual({ start: 1, end: 1, tail: 1 });
    const runs = retextRuns([{ text: 'a😀', bold: true }, { text: 'b' }], 'a😁b');
    expect(runs.every((r) => r.text.isWellFormed())).toBe(true);
    expect(runs.map((r) => r.text).join('')).toBe('a😁b');
  });
});

describe('the width of letters and signs outside plain English', () => {
  it('is the font\'s own, not an average letter\'s', () => {
    // Adobe Font Metrics of Helvetica, whose widths Arial shares: AE 1000, Oslash 778, lslash 222, iacute 278,
    // germandbls 611, twosuperior 333, onehalf 834 thousandths of the size
    for (const [ch, w] of [['Æ', 1000], ['Ø', 778], ['ł', 222], ['í', 278], ['ß', 611], ['²', 333], ['½', 834]] as const) expect(arialWidth(ch, 1000), ch).toBe(w);
    expect(arialWidth('é', 1000)).toBe(arialWidth('e', 1000));
  });
});
