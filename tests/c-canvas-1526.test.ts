// @vitest-environment jsdom
//
// Follow-ups of the Canvas fixes (coordinators #1748 and the outside findings of #1526): repeat brackets in Clean Up, on
// pasting and at page edges, chiral axes, Flip, the Highlighter, the NMR window and the Energy Diagram window.
//
// CH3-[CH2]4-CH3 is hexane, C6H14 (PubChem CID 8058); propane is C3H8 (PubChem CID 6334).

import { describe, expect, it, onTestFinished, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { Doc, type Contents } from '../src/model';
import type { Vec } from '../src/geom';
import { bracketsAround, paintedBox } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { relaidWithBrackets } from '../src/chem/bracket-refit';
import { structures } from '../src/cli/ops';
import { ENERGY_DEFAULTS } from '../src/design/energy';
import { alongStroke, structureUnder } from '../src/design/ink-snap';
import { soundContents } from '../src/io/clip-check';
import { moveUnit, units } from '../src/editor/arrange';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { axialTags } from '../src/chem/axial';
import { flipMadeOtherMolecule } from '../src/chem/flip-mirror';
import { askEnergy } from '../src/ui/energy-dialog';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';

const L = 14.4;
const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** Two ends of a pair of brackets round a point, the closing one numbered. Call inside an edit. */
function around(doc: Doc, x: number, y: number, label: string, w = 5, h = 6): number[] {
  const [l, r] = bracketsAround({ x1: x - w, y1: y - h, x2: x + w, y2: y + h }, 'square');
  return [doc.addShape(l).id, doc.addShape({ ...r, repeat: label }).id];
}
/** A carbon chain through these points. Call inside an edit. */
function chain(doc: Doc, at: [number, number][]): number[] {
  const a = at.map(([x, y]) => doc.addAtom(x, y, 6).id);
  for (let i = 1; i < a.length; i++) doc.addBond(a[i - 1], a[i], 1);
  return a;
}
const formulas = async (doc: Doc) => (await structures(doc)).map((s) => s.formula).sort();
const spines = (doc: Doc, ids: number[]) => ids.map((id) => { const s = doc.shapes.get(id)!; return [s.x1, s.y1, s.x2, s.y2]; });

/** An editor on an empty page (the test page has no canvas: text is measured as five points a character). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc(), scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = noop;
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
  Object.assign(ed.r.view, { ox: 0, oy: 0, scale: 1 });
  return { doc, ed };
}

describe('Clean Up that evens out a row beside a structure in repeat brackets', () => {
  it('does not put a structure of the row inside those brackets', async () => {
    const { doc, ed } = editor();
    const rows: number[][] = [];
    doc.edit('build', () => {
      for (const [x, y] of [[0, 0], [100, 5], [200, 0]]) rows.push(chain(doc, [[x, y], [x, y + L]]));
      // (hexane, its brackets where an atom of the row's middle ethane would go)
      chain(doc, [[107, -14], [107, 0.5], [107, 60]]);
      around(doc, 107, -2.5, '4', 9, 6);
    });
    const was = await formulas(doc);
    ed.sel.atoms = new Set(rows.flat());
    const off = ed.gridMoves(ed.gridUnits(), { kind: 'row', gap: 85 }) as Vec[];
    expect(off.some((d) => Math.abs(d.y) > 2)).toBe(true);
    ed.arrangeGrid({ kind: 'row', gap: 85 });
    expect(await formulas(doc)).not.toEqual(was);
    doc.undo();
    ed.sel.atoms = new Set(rows.flat());
    expect(ed.autoArrange()).toBe(false);
    expect(await formulas(doc)).toEqual(was);
    expect(was).toContain('C6H14');
    // (with no such brackets in the way the row is evened out)
    doc.edit('Move', () => { for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { y1: s.y1 + 400, y2: s.y2 + 400 }); });
    expect(ed.autoArrange()).toBe(true);
  });
});

describe('Clean Up beside empty numbered repeat brackets', () => {
  it('leaves out a layout that would put an atom inside them', async () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.edit('build', () => { a = chain(doc, [[0, 0], [L, 0], [2 * L, 0]]); around(doc, L, 30, '4'); });
    const into = { atoms: a.map((id, i): [number, Vec] => [id, { x: i * L, y: 30 }]), bonds: [] }, clear = { atoms: a.map((id, i): [number, Vec] => [id, { x: i * L, y: 80 }]), bonds: [] };
    expect(relaidWithBrackets(doc, [into])).toMatchObject({ left: 1, layouts: [] });
    expect(relaidWithBrackets(doc, [clear])).toMatchObject({ left: 0, layouts: [clear] });
    expect(await formulas(doc)).toEqual(['C3H8']);
  });
});

describe('Clean Up pressed again when no other layout keeps the repeat groups', () => {
  it('says so', async () => {
    const { doc, ed } = editor();
    let b: number[] = [];
    doc.edit('build', () => { chain(doc, [[0, 0], [L, 0], [2 * L, 0]]); around(doc, L, 0, '4'); b = chain(doc, [[0, 90], [0, 90 + L]]); });
    const way = (to: [number, Vec][]) => ({ pos: new Map(to), displays: new Map(), label: 'As Drawn' });
    const r = ed.nextCleanUp({ version: doc.version, options: [[way([])], [way([[b[0], { x: L, y: 1 }], [b[1], { x: L, y: 1 + L }]])]], k: 0 });
    const from = mainText.indexOf('async function cleanUpStructures('), src = mainText.slice(from, mainText.indexOf('\n}\n', from) + 2);
    const says = [...mainText.matchAll(/^const (BRACKETS_HELD|SOME_HELD|NO_OTHER) = .*$/gm)].map((m) => m[0]).join('\n');
    const flash = vi.fn(), deps = { sameDrawing: () => ({ left: () => false }), sameSelection: () => ({ changed: () => false }), engineLayouts: async () => [], editor: { cleanUp: () => r, bracketsHeld: false }, flash };
    await (new Function(...Object.keys(deps), `${says}\n${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return cleanUpStructures;`)(...Object.values(deps)) as () => Promise<void>)();
    expect(flash.mock.calls.map((c) => c[0])).toEqual([expect.stringMatching(/^No other layout keeps/)]);
  });
});

describe('a pair of repeat brackets drawn as one shape at a fixed page edge', () => {
  it('stops with both its halves inside', () => {
    const { doc, ed } = editor();
    let id = 0;
    // (its spine runs up the page, so the other half is to the left of it)
    doc.edit('build', () => { id = doc.addShape({ kind: 'bracket', x1: 100, y1: 100, x2: 100, y2: 120, pair: true, bracket: 'square' } as never).id; });
    const box = () => paintedBox(doc.shapes.get(id)!, doc.style.lineWidth);
    ed.sel.shapes = new Set([id]);
    ed.walls = () => ({ x1: 0, y1: 0, x2: 200, y2: 200 });
    ed.nudge(-150, 0);
    expect(box().x1).toBeGreaterThanOrEqual(-1e-6);
    ed.nudge(400, 0);
    expect(box().x2).toBeLessThanOrEqual(200 + 1e-6);
    // (a paste is kept inside by the same box: main.ts, keepPasteInsideTold)
    expect(ed.movingBox([]).x1).toBeCloseTo(box().x1, 6);
    const from = mainText.indexOf('async function keepPasteInsideTold('), body = mainText.slice(from, mainText.indexOf('\n}\n', from));
    expect(body).not.toContain('selBox()');
  });
  it('is pasted clear of a structure beside it by both its halves', async () => {
    const { doc, ed } = editor();
    let id = 0;
    // (the reviewer's place for it: its other half is to the left, over propane's middle carbon)
    doc.edit('There before', () => { chain(doc, [[41, 110], [55.5, 110], [70, 110]]); });
    const was = await formulas(doc);
    ed.walls = () => ({ x1: 0, y1: 0, x2: 400, y2: 400 });
    doc.edit('Paste', () => {
      id = doc.addShape({ kind: 'bracket', x1: 62, y1: 100, x2: 62, y2: 120, pair: true, bracket: 'square', repeat: '4' } as never).id;
      ed.sel.shapes = new Set([id]);
      ed.placeClear();
    });
    const b = paintedBox(doc.shapes.get(id)!, doc.style.lineWidth);
    expect(b.x2 < 41 || b.x1 > 70 || b.y2 < 110 || b.y1 > 110).toBe(true);
    expect(await formulas(doc)).toEqual(was);
  });
});

describe('a paste inside empty repeat brackets near a fixed page edge', () => {
  it('leaves the brackets where they were when it is moved in from the edge', () => {
    const { doc, ed } = editor();
    let old: number[] = [], id = 0;
    doc.edit('There before', () => { old = around(doc, 10, 100, 'n'); });
    const was = spines(doc, old);
    doc.edit('Paste', () => { id = doc.addAtom(10, 100, 8).id; });
    ed.sel.atoms = new Set([id]);
    // (as keepPasteInside does it, joined to the paste's step)
    doc.amend('Paste', () => { for (const u of units(doc, ed.sel, ed.measure())) moveUnit(doc, u, { x: 6, y: 0 }); });
    expect(spines(doc, old)).toEqual(was);
    doc.amend('Paste', () => ed.moveSelection(6, 0));
    expect(spines(doc, old)).toEqual(was);
    expect(doc.atoms.get(id)!.x).toBe(22);
  });
});

const f = (v: number) => v.toFixed(4).padStart(10), n3 = (v: number) => String(v).padStart(3);
type At = [symbol: string, x: number, y: number];
const molfile = (at: At[], bonds: [number, number, number, number?][]) => ['x', '', '', `${n3(at.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`, ...at.map(([s, x, y]) => `${f(x)}${f(y)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...bonds.map(([a, b, o, s]) => `${n3(a + 1)}${n3(b + 1)}${n3(o)}${n3(s ?? 0)}`), 'M  END', ''].join('\n');

describe('a wedge from the end of an allene or an alkylidenecycloalkane', () => {
  // (CIP 1966 and IUPAC 2013 P-92.1.2.2.1: the axis is that of the cumulated double bonds)
  it('gives no Ra or Sa to the bond between two carbonyl carbons beside an allene', () => {
    // CH3CO–CO–C(CH3)=C=C(H)CH3, the wedge from the allene's end to its CH3
    const at: At[] = [['C', 0, 0], ['C', 1.3, 0], ['C', 2.6, 0], ['C', -0.75, -1.3], ['C', -0.75, 1.3], ['O', 0, 2.4], ['C', -2.2, 1.3], ['O', -2.9, 0.1], ['C', -2.9, 2.5], ['C', 3.35, 1.3]];
    const got = axialTags(molfile(at, [[0, 1, 2], [1, 2, 2], [0, 3, 1, 1], [0, 4, 1], [4, 5, 2], [4, 6, 1], [6, 7, 2], [6, 8, 1], [2, 9, 1]]));
    expect(got.atoms.map(([i]) => i)).toEqual([1]);
    expect(got.bonds).toEqual([]);
  });
  it('nor to the bond from an alkylidenecyclohexane\'s end to its acyl group', () => {
    // 4-methylcyclohexylidene=C(CH3)–COCH3, the wedge from the =C to its CH3
    const at: At[] = [['C', 0, 0], ['C', 0.7, 1.2], ['C', 2.1, 1.2], ['C', 2.8, 0], ['C', 2.1, -1.2], ['C', 0.7, -1.2], ['C', 4.2, 0], ['C', -1.4, 0], ['C', -2.1, -1.2], ['C', -2.1, 1.2], ['O', -1.4, 2.4], ['C', -3.5, 1.2]];
    const got = axialTags(molfile(at, [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [3, 6, 1], [0, 7, 2], [7, 8, 1, 1], [7, 9, 1], [9, 10, 2], [9, 11, 1]]));
    expect(got.bonds.filter(([a, b]) => a !== 0 && b !== 0)).toEqual([]);
  });
  it('and gives the axis of the double bond its own', () => {
    // (the same, its ring CH3 beside the line of the axis, so its place shows)
    const at: At[] = [['C', 0, 0], ['C', 0.7, 1.2], ['C', 2.1, 1.2], ['C', 2.8, 0], ['C', 2.1, -1.2], ['C', 0.7, -1.2], ['C', 3.5, 1.2], ['C', -1.4, 0], ['C', -2.1, -1.2], ['C', -2.1, 1.2], ['O', -1.4, 2.4], ['C', -3.5, 1.2]];
    const got = axialTags(molfile(at, [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [3, 6, 1], [0, 7, 2], [7, 8, 1, 1], [7, 9, 1], [9, 10, 2], [9, 11, 1]]));
    expect(got.bonds.map(([a, b]) => [a, b])).toEqual([[0, 7]]);
  });
  it('but leaves the single bond its label where the ring\'s two ways round differ, so the double bond is E or Z', () => {
    // 2,4-dimethylcyclohexylidene=C(CH3)–COCH3 (no source needed: its double bond is E or Z, so it is no axis, as axialTags has it)
    const at: At[] = [['C', 0, 0], ['C', 0.7, 1.2], ['C', 2.1, 1.2], ['C', 2.8, 0], ['C', 2.1, -1.2], ['C', 0.7, -1.2], ['C', 4.2, 0], ['C', -1.4, 0], ['C', -2.1, -1.2], ['C', -2.1, 1.2], ['O', -1.4, 2.4], ['C', -3.5, 1.2], ['C', 0, 2.4]];
    const got = axialTags(molfile(at, [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [3, 6, 1], [0, 7, 2], [7, 8, 1, 1], [7, 9, 1], [9, 10, 2], [9, 11, 1], [1, 12, 1]]));
    expect(got.bonds.map(([a, b]) => [a, b])).toEqual([[7, 9]]);
  });
});

const hex = (cx: number, cy = 0): At[] => Array.from({ length: 6 }, (_, k): At => ['C', cx + 1.4 * Math.cos((k * Math.PI) / 3), cy + 1.4 * Math.sin((k * Math.PI) / 3)]);
const ring = (o: number, wedge = false): [number, number, number, number?][] => Array.from({ length: 6 }, (_, k) => [o + k, o + ((k + 1) % 6), k % 2 ? 1 : 2, wedge && k === 1 ? 1 : 0]);

describe('a plain Flip of alike axes', () => {
  // a biphenyl's two sides are alike, so it has no mirror image of its own; [2.2]paracyclophane with one group is chiral by its plane
  // (Cram and Allinger, J. Am. Chem. Soc. 1955, 77, 6289)
  const biphenyl = (o: number, y: number): [At[], [number, number, number, number?][]] => [[...hex(0, y), ...hex(4.3, y)], [...ring(o, true), ...ring(o + 6), [o, o + 9, 1]]];
  it('of two biphenyls together makes no other molecule', async () => {
    const [a, b] = [biphenyl(0, 0), biphenyl(12, 6)], mol = molfile([...a[0], ...b[0]], [...a[1], ...b[1]]);
    expect(await flipMadeOtherMolecule(mol, mol, async () => 'c1ccc(-c2ccccc2)cc1.c1ccc(-c2ccccc2)cc1')).toBe(false);
  });
  it('still warns of 4-phenyl[2.2]paracyclophane drawn with a wedged ring edge', async () => {
    // (rings 0–5 and 12–17 stacked and joined by two CH2CH2, a phenyl 6–11 on the first)
    const at: At[] = [...hex(0), ...hex(4.3), ...hex(0, 5), ['C', 2, 2], ['C', 2, 3.4], ['C', -2.4, 2], ['C', -2.4, 3.4]];
    const mol = molfile(at, [...ring(0, true), ...ring(6), [0, 9, 1], ...ring(12), [1, 18, 1], [18, 19, 1], [19, 13, 1], [4, 20, 1], [20, 21, 1], [21, 16, 1]]);
    expect(await flipMadeOtherMolecule(mol, mol, async () => 'C')).toBe(true);
    // (and with the wedge to a CH3 on that ring)
    const out = molfile([...at, ['C', 1.4, -2.4]], [...ring(0), ...ring(6), [0, 9, 1], ...ring(12), [1, 18, 1], [18, 19, 1], [19, 13, 1], [4, 20, 1], [20, 21, 1], [21, 16, 1], [5, 22, 1, 1]]);
    expect(await flipMadeOtherMolecule(out, out, async () => 'C')).toBe(true);
    // (and beside a double bond the engine reads as E: E-but-2-ene in the same selection)
    expect(await flipMadeOtherMolecule(mol, mol, async () => 'C/C=C/C.C')).toBe(true);
  });
  it('makes no other molecule of a [2.2]paracyclophane with a phenyl on each side of one bridge, or of a meso bicycle', async () => {
    // (no source needed: the plane through both bridges mirrors it onto itself; norbornane-2,3-diol, both OH exo, has a mirror plane too)
    const at: At[] = [...hex(0), ...hex(4.3), ...hex(0, 5), ['C', 2, 2], ['C', 2, 3.4], ['C', -2.4, 2], ['C', -2.4, 3.4], ...hex(-0.5, 9)];
    const two = molfile(at, [...ring(0, true), ...ring(6), [0, 9, 1], ...ring(12), [1, 18, 1], [18, 19, 1], [19, 13, 1], [4, 20, 1], [20, 21, 1], [21, 16, 1], ...ring(22), [2, 23, 1]]);
    expect(await flipMadeOtherMolecule(two, two, async () => 'C')).toBe(false);
    const diol: At[] = [['C', 0, 0], ['C', 1.2, 0.7], ['C', 1.2, 2.1], ['C', 0, 2.8], ['C', -1.2, 2.1], ['C', -1.2, 0.7], ['C', 0.3, 1.4], ['O', 2.4, 0], ['O', 2.4, 2.8]];
    const meso = molfile(diol, [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [0, 6, 1, 1], [6, 3, 1], [1, 7, 1, 1], [2, 8, 1, 1]]);
    expect(await flipMadeOtherMolecule(meso, meso, async () => 'O[C@H]1[C@@H](O)[C@@H]2CC[C@H]1C2')).toBe(false);
  });
  it('makes no other molecule of 1-phenylpyrene, whose rings are fused and not bridged', async () => {
    const at: At[] = [], bonds: [number, number, number, number?][] = [], s = 1.4, d = s * Math.sqrt(3);
    const near = (x: number, y: number) => { const k = at.findIndex((a) => Math.hypot(a[1] - x, a[2] - y) < 0.1); return k < 0 ? at.push(['C', x, y]) - 1 : k; };
    for (const [cx, cy] of [[0, 0], [d * Math.cos(Math.PI / 6), d / 2], [0, d], [d * Math.cos(Math.PI / 6), 1.5 * d]]) {
      const ids = hex(cx, cy).map(([, x, y]) => near(x, y));
      ids.forEach((a, k) => { const b = ids[(k + 1) % 6]; if (!bonds.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) bonds.push([a, b, 1]); });
    }
    expect([at.length, bonds.length]).toEqual([16, 19]); // C16H10 (PubChem CID 31423)
    // (its double bonds, one at each atom)
    const pair = (free: Set<number>): boolean => {
      const a = [...free][0];
      if (a === undefined) return true;
      return bonds.some((b) => {
        const o = b[0] === a ? b[1] : b[1] === a ? b[0] : -1;
        if (!free.has(o)) return false;
        b[2] = 2;
        if (pair(new Set([...free].filter((x) => x !== a && x !== o)))) return true;
        b[2] = 1;
        return false;
      });
    };
    expect(pair(new Set(at.keys()))).toBe(true);
    // the phenyl on atom 4 (at 240°), the wedge on the edge from atom 5 beside it
    const o = at.length, edge = bonds.find(([a, b]) => a === 5 && b === 0)!;
    edge[3] = 1;
    const mol = molfile([...at, ...hex(-2.15, -3.72)], [...bonds, ...ring(o), [4, o + 1, 1]]);
    expect(await flipMadeOtherMolecule(mol, mol, async () => 'C')).toBe(false);
  });
});

describe('the Highlighter over a hapto ligand', () => {
  it('leaves out the point at the ring\'s middle, where nothing is drawn', () => {
    const doc = new Doc();
    let middle = 0, c: number[] = [];
    doc.edit('build', () => {
      const m = doc.addAtom(100, 100, 26).id;
      c = [60, 85, 115, 140].map((x) => doc.addAtom(x, 160, 6).id);
      middle = doc.addAtom(100, 160, 6, { multi: c }).id;
      doc.addBond(m, middle, 1, 'solid', { spokes: true });
      for (let i = 1; i < 4; i++) doc.addBond(c[i - 1], c[i], 1);
    });
    const got = structureUnder(doc, alongStroke([{ x: 55, y: 160 }, { x: 145, y: 160 }]), 6, 30, () => true)!;
    expect(got.atoms.sort()).toEqual([...c].sort());
    // (nor is one highlighted before drawn with a dot there)
    doc.edit('Highlight', () => doc.updateAtom(middle, { highlight: '#ffeb3b' }));
    const { ed } = editor();
    expect([...ed.r.highlightGroups(doc, doc.atoms.values(), []).values()]).toEqual([]);
  });
});

describe('Check Data in the NMR window after the selection is cleared', () => {
  it('says at once that no structure is selected', () => {
    const flash = vi.fn(), wait = vi.spyOn(window, 'setTimeout');
    onTestFinished(() => wait.mockRestore());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const panel = new NmrPanel({ url: 'nmr.bin', flash, redraw: vi.fn() } as unknown as NmrHost) as any;
    panel.win = { visible: true, refresh: vi.fn() };
    panel.winItem = 0;
    panel.attach(document.createElement('div'), [], true);
    panel.openCheck(panel.winItem);
    expect(flash).toHaveBeenCalledWith('Select a structure to check its NMR data.');
    expect(wait).not.toHaveBeenCalled();
    // (a list still on its way keeps the window's structure)
    panel.winItem = 0;
    panel.attach(document.createElement('div'), []);
    expect(panel.winItem).toBe(0);
    expect(mainText).toMatch(/Select a structure to see its formula[^]{0,400}nmrPanel\.attach\(panel, \[\], true\)/);
  });
});

describe('a connector pressed in the Energy Diagram window while a name is typed', () => {
  it('takes the keyboard from the name', async () => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
    editor();
    const proto = HTMLDialogElement.prototype, was = { showModal: proto.showModal, close: proto.close };
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function () { this.removeAttribute('open'); };
    void askEnergy({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', barrier: true, w: 300, h: 180, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }] }, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    onTestFinished(() => { d.remove(); Object.assign(proto, was); });
    const name = d.querySelector<HTMLElement>('.energy-sel-name')!, span = () => d.querySelector<SVGGElement>('[data-span-kind="barrier"]')!;
    name.focus();
    expect(document.activeElement).toBe(name);
    span().dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }), { pointerId: 1 }));
    expect(document.activeElement).toBe(span());
  });
});

describe('a damaged energy diagram on the clipboard', () => {
  it('is refused where a structure\'s atoms or bonds are no list', () => {
    const drawn = (atoms: unknown, bonds: unknown) => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'rect', x1: 0, y1: 0, x2: 300, y2: 180, energy: { ...ENERGY_DEFAULTS, paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: { atoms, bonds, captions: [], arrows: [], shapes: [] } }] }] } }] }) as unknown as Contents;
    expect(soundContents(drawn([], []))).not.toBeNull();
    expect(soundContents(drawn(5, []))).toBeNull();
    expect(soundContents(drawn([], 'x'))).toBeNull();
    expect(soundContents(drawn([null], []))).toBeNull();
    expect(soundContents(drawn(undefined, undefined))).toBeNull();
    const with_ = (d: unknown) => { const c = drawn([], []) as unknown as { shapes: { energy: { paths: { points: { drawn: unknown }[] }[] } }[] }; c.shapes[0].energy.paths[0].points[0].drawn = d; return c as unknown as Contents; };
    for (const bad of [5, 'x', {}, { atoms: [], bonds: [], captions: 5, arrows: [], shapes: [] }]) expect(soundContents(with_(bad))).toBeNull();
    expect(soundContents(with_(undefined))).not.toBeNull();
  });
});
