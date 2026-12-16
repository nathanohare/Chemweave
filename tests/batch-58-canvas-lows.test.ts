// @vitest-environment jsdom
//
// [C] batch 58: Canvas editor, diagrams and schemes lows (coordinators #1209). Each test fails
// before its fix. The structures are made-up carbon skeletons at a 14.4 pt bond length.
import { describe, expect, it } from 'vitest';
import * as rotate from '../src/morph/rotate';
import { MScene, type MBond, type MNode, type MStyle } from '../src/morph/scene';
import { Doc } from '../src/model';
import type { Vec } from '../src/geom';
import { Sketcher, type SketchHost } from '../src/editor/sketch';
import { docHolder } from '../src/ui/ref-holders';
import { newDocument, type DocText } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';

const L = 14.4;
const STYLE: MStyle = { lineWidth: 0.6, boldWidth: 2, marginWidth: 1.6, hashSpacing: 2.5, bondLength: L, gap: 2.6, wedge: 4.5, labelSize: 10, font: 'Arial' };

function scene(pts: [string, number, number, number?][], bonds: [string, string][]): MScene {
  const sc = new MScene(STYLE);
  for (const [k, x, y, z] of pts) {
    sc.nodes.set(k, { key: k, atom: Number(k), p: { x, y }, label: null, charge: null, color: [0, 0, 0], frag: '1', el: '6', ...(z !== undefined ? { xyz: [x, y, z] } : {}) } as MNode);
  }
  bonds.forEach(([b, e], i) => sc.bonds.set(String(i + 1), { key: String(i + 1), id: 1000 + i, b, e, order: 1, aromatic: false, display: 'solid', dpos: 'center', z: 0, color: [0, 0, 0], w: 0.6, s: 1, rungs: 0 } as unknown as MBond));
  return sc;
}

describe('Animate ▸ a turn measured in 3-D', () => {
  it('takes its scale from the real bonds when most bonds of a pose are collapsed', () => {
    // (two bonds of 0.00001 pt and one of 14.4 pt: the scale is the one real bond)
    const sc = scene([['1', 0, 0], ['2', 0.00001, 0], ['3', 0.00002, 0], ['4', 14.40002, 0]], [['1', '2'], ['2', '3'], ['3', '4']]);
    expect(rotate.medianBond(sc)).toBeCloseTo(14.4, 3);
    // (four collapsed bonds to one real one)
    const four = scene([['1', 0, 0], ['2', 0.00001, 0], ['3', 0.00002, 0], ['4', 0.00003, 0], ['5', 0.00004, 0], ['6', 14.40004, 0]], [['1', '2'], ['2', '3'], ['3', '4'], ['4', '5'], ['5', '6']]);
    expect(rotate.medianBond(four)).toBeCloseTo(14.4, 3);
  });

  it('is not reported as measured from a single pair of atoms', () => {
    // (a two-carbon skeleton in each pose, paired by hand at one atom only)
    const A = scene([['1', 0, 0, 0], ['2', L, 0, 0]], [['1', '2']]);
    const B = scene([['11', 0, 0, 0], ['12', 0, L, 0]], [['11', '12']]);
    expect(() => rotate.setupTurn(A, B, null, null, new Map([['1', '11']]))).toThrow(rotate.TurnError);
  });

  it('still measures a turn from three pairs or more', () => {
    const A = scene([['1', 0, 0, 0], ['2', L, 0, 0], ['3', 0, L, 0]], [['1', '2'], ['1', '3']]);
    const B = scene([['11', 0, 0, 0], ['12', 0, L, 0], ['13', -L, 0, 0]], [['11', '12'], ['11', '13']]);
    const { setup } = rotate.setupTurn(A, B, null, null, new Map([['1', '11'], ['2', '12'], ['3', '13']]));
    expect(setup.note).toBeTruthy();
  });
});

// a pentagon drawn freehand, away from everything
const pentagon = (c: Vec, r: number): Vec[] => {
  const out: Vec[] = [];
  const corner = (i: number) => ({ x: c.x + r * Math.cos((-90 + 72 * i) * Math.PI / 180), y: c.y + r * Math.sin((-90 + 72 * i) * Math.PI / 180) });
  for (let i = 0; i < 5; i++) for (let j = 0; j < 8; j++) { const a = corner(i), b = corner(i + 1), t = j / 8; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  out.push(corner(5));
  return out;
};

describe('Undo names', () => {
  it('read in Title Case for a sketched ring and the citation manager', () => {
    const doc = new Doc();
    const h: SketchHost = { doc, label: () => {}, atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: () => {} };
    new Sketcher(h).stroke(pentagon({ x: 0, y: 0 }, doc.style.bondLength * 0.85));
    expect(doc.atoms.size).toBe(5);
    expect(doc.undoLabel).toBe('Sketch 5-Ring');

    const labels: string[] = [];
    const file = { t: newDocument() as DocText, ed: { update(t: DocText, label: string) { file.t = t; labels.push(label); } } } as unknown as DocFile & { t: DocText };
    docHolder('k', 'A.docx', file, () => {}).manager!.set('zotero');
    expect(labels).toEqual(['Citation Manager']);
  });
});
