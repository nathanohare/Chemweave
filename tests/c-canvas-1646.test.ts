// @vitest-environment jsdom
//
// Canvas low-severity fixes (coordinators #1646): repeat brackets on pasting, Clean Up, page edges and
// energy diagrams, chiral axes, the Highlighter's Snap to Text and the NMR section. Drawings are built here.
//
// CH3-[CH2]4-CH3 is hexane: C6H14, SMILES CCCCCC (PubChem CID 8058). With the CH2 out of its brackets it
// reads as propane, C3H8 (PubChem CID 6334).

import { describe, expect, it, onTestFinished, vi } from 'vitest';
// (the fonts are Vite's to load; the windows only list them)
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { Doc, type BondDisplay, type Contents, type Shape, type TextRun } from '../src/model';
import type { Vec } from '../src/geom';
import { bracketsAround, shapeBox } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { relaidWithBrackets } from '../src/chem/bracket-refit';
import { structures } from '../src/cli/ops';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';
import { alongStroke, structureUnder, textUnder } from '../src/design/ink-snap';
import { newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { highlightUnder } from '../src/document/ink-highlight';
import { soundContents } from '../src/io/clip-check';
import { POINTS } from '../src/editor/arrange';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { LayersPanel } from '../src/ui/layers-panel';
import { axialTags } from '../src/chem/axial';
import { withAxes } from '../src/chem/axis-3d';
import { flipMadeOtherMolecule, flipMolfile } from '../src/chem/flip-mirror';
import { askEnergy } from '../src/ui/energy-dialog';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';

const L = 14.4;
interface Drawn { atoms: number[]; brackets: number[] }

/** CH3-[CH2]n-CH3 drawn flat, its CH3 at (x, y), brackets round the CH2. Call inside an edit. */
function chain(doc: Doc, x: number, y: number, label = '4'): Drawn {
  const a = [0, 1, 2].map((i) => doc.addAtom(x + i * L, y, 6).id);
  doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 1);
  return { atoms: a, brackets: around(doc, x + L, y, label) };
}
function around(doc: Doc, x: number, y: number, label: string): number[] {
  const [l, r] = bracketsAround({ x1: x - 5, y1: y - 6, x2: x + 5, y2: y + 6 }, 'square');
  return [doc.addShape(l).id, doc.addShape({ ...r, repeat: label }).id];
}
const read = async (doc: Doc) => (await structures(doc)).map((s) => `${s.formula} ${s.smiles}`);
const readContents = (c: Contents) => { const d = new Doc(); d.restoreContents(c); return read(d); };
const HEXANE = 'C6H14 CCCCCC';
const at = (doc: Doc, ids: number[]) => ids.map((id) => { const s = doc.shapes.get(id)!; return [s.x1, s.y1, s.x2, s.y2]; });

/** An editor on an empty page (the test page has no canvas: text is measured as five points a character). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = noop;
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
  Object.assign(ed.r.view, { ox: 0, oy: 0, scale: 1 });
  return { doc, ed };
}

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function fromMain(name: string, deps: Record<string, unknown>): () => Promise<void> {
  const from = mainText.indexOf(`async function ${name}(`), src = mainText.slice(from, mainText.indexOf('\n}\n', from) + 2);
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const says = [...mainText.matchAll(/^const (BRACKETS_HELD|SOME_HELD) = .*$/gm)].map((m) => m[0]).join('\n');
  return new Function(...Object.keys(deps), `${says}\n${js}; return ${name};`)(...Object.values(deps)) as () => Promise<void>;
}

describe('a structure pasted inside empty repeat brackets', () => {
  it('leaves the brackets where they were when it is moved clear of what is there', () => {
    const { doc, ed } = editor();
    let old: number[] = [], id = 0;
    doc.edit('There before', () => { old = around(doc, 100, 100, 'n'); });
    const was = at(doc, old);
    doc.edit('Paste', () => {
      id = doc.addAtom(100, 100, 8).id;
      ed.sel.atoms = new Set([id]);
      ed.placeClear();
    });
    expect(Math.hypot(doc.atoms.get(id)!.x - 100, doc.atoms.get(id)!.y - 100)).toBeGreaterThan(5);
    expect(at(doc, old)).toEqual(was);
  });
});

describe('Clean Up beside a structure in repeat brackets', () => {
  it('leaves out a layout that would put atoms inside the brackets of a structure that stays', async () => {
    const doc = new Doc();
    let a!: Drawn, b: number[] = [], c!: Drawn;
    // (ethane, with no brackets of its own, between two hexanes)
    doc.edit('build', () => { a = chain(doc, 0, 0); b = [0, L].map((x) => doc.addAtom(x, 90, 6).id); doc.addBond(b[0], b[1], 1); c = chain(doc, 0, 180); });
    const to = (ids: number[], x: number, y: number) => ({ atoms: ids.map((id, i): [number, Vec] => [id, { x, y: y + i * L }]), bonds: [] });
    const into = to(b, L + 2.5, 2), clear = to(c.atoms, 300, 180);
    expect(relaidWithBrackets(doc, [into])).toMatchObject({ left: 1, layouts: [] });
    // (the one in the clear is still used, and its brackets go with it)
    const got = relaidWithBrackets(doc, [into, clear]);
    expect(got).toMatchObject({ left: 1, layouts: [clear] });
    expect([...got.brackets.keys()].sort()).toEqual([...c.brackets].sort());
    expect(repeatGroups(doc).find((g) => a.brackets.includes(g.label.id))!.inner).toEqual([a.atoms[1]]);
  });
});

describe('Clean Up that leaves some structures as drawn', () => {
  const run = async (held: boolean, r: unknown) => {
    const flash = vi.fn();
    await fromMain('cleanUpStructures', { sameDrawing: () => ({ left: () => false }), sameSelection: () => ({ changed: () => false }), engineLayouts: async () => [], editor: { cleanUp: () => r, bracketsHeld: held }, flash })();
    return flash.mock.calls.map((c) => c[0] as string);
  };
  it('says so, whether it is the first layout or a later one', async () => {
    const said = /^One or more structures were left as drawn: .*repeat brackets\.$/;
    expect(await run(true, { k: 0, of: 3, label: 'Zigzag' })).toEqual([expect.stringMatching(said)]);
    expect((await run(true, { k: 1, of: 3, label: 'Zigzag' }))[0]).toMatch(/^Zigzag \(2 of 3\)\. One or more structures were left as drawn/);
    expect(await run(false, { k: 0, of: 3, label: 'Zigzag' })).toEqual([]);
    expect((await run(false, { k: 1, of: 3, label: 'Zigzag' }))[0]).toContain('Clean Up again for the next');
  });
});

describe('Clean Up of two structures, one of which has no layout that keeps its repeat group', () => {
  it('lays out the other and keeps in mind that one was left, also when no other way can be used', () => {
    const { doc, ed } = editor();
    let a!: Drawn, b: number[] = [], far = 0;
    doc.edit('build', () => { a = chain(doc, 0, 0); b = [0, L].map((x) => doc.addAtom(x, 90, 6).id); doc.addBond(b[0], b[1], 1); far = doc.addAtom(200, 200, 8).id; });
    const way = (to: [number, Vec][]) => ({ pos: new Map(to), displays: new Map(), label: 'As Drawn' });
    const inside = way([[b[0], { x: L, y: 1 }], [b[1], { x: L, y: 1 + L }]]), clear = way([[far, { x: 220, y: 200 }]]);
    expect(ed.applyCleanUp([inside, clear])).toBe(true);
    expect(ed.bracketsHeld).toBe(true);
    expect([doc.atoms.get(b[0])!.y, doc.atoms.get(far)!.x]).toEqual([90, 220]);
    // (a way that can't be used is passed over, and what was said of the one on the page still holds)
    ed.bracketsHeld = false;
    expect(ed.nextCleanUp({ version: doc.version, options: [[way([])], [inside]], k: 0 })).toMatchObject({ k: 0, of: 2 });
    expect(ed.bracketsHeld).toBe(false);
    expect(repeatGroups(doc)[0].inner).toEqual([a.atoms[1]]);
  });
});

describe('a fixed page edge', () => {
  it('stops the repeat brackets that go with a structure moved with the arrow keys or dragged', () => {
    for (const how of ['keys', 'drag'] as const) {
      const { doc, ed } = editor();
      let a = 0, b = 0, brackets: number[] = [];
      // (its left atom in brackets, which reach farther than it does)
      doc.edit('build', () => { a = doc.addAtom(100, 100, 6).id; b = doc.addAtom(100 + L, 100, 6).id; doc.addBond(a, b, 1); brackets = around(doc, 100, 100, 'n'); });
      ed.sel.atoms = new Set([a, b]);
      ed.walls = () => ({ x1: 0, y1: 0, x2: 200, y2: 200 });
      if (how === 'keys') ed.nudge(-150, 0);
      else {
        const fire = (type: string, x: number, buttons: number) => ed.r.overlay.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: 100, button: 0, buttons, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse' }));
        ed.setTool('select');
        ed.sel.atoms = new Set([a, b]);
        fire('pointerdown', 100, 1); fire('pointermove', 60, 1); fire('pointermove', -50, 1); fire('pointerup', -50, 0);
      }
      const left = Math.min(...at(doc, brackets).flatMap(([x1, , x2]) => [x1, x2]));
      expect(left, how).toBeGreaterThanOrEqual(0);
      expect(left, how).toBeLessThan(10);
      expect(doc.atoms.get(a)!.x - left, how).toBeCloseTo(5, 6);
    }
  });
});

describe('Orient Like on a drawing with many repeat groups', () => {
  it('reads the repeat brackets once, not again for each structure', () => {
    const { doc, ed } = editor();
    const ds: Drawn[] = [];
    doc.edit('build', () => { for (let i = 0; i < 12; i++) ds.push(chain(doc, 100, 100 + i * 60)); });
    let reads = 0;
    const real = doc.shapes.values.bind(doc.shapes);
    const count = (n: number) => { reads = 0; doc.shapes.values = () => { reads++; return real(); }; ed.reorient(ds.slice(0, n).map((d) => ({ atoms: d.atoms, f: (p: Vec) => ({ x: p.x + 1, y: p.y }), mirror: false }))); return reads; };
    const few = count(2), many = count(12);
    expect(many).toBeLessThan(few * 1.5);
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual(ds.map(() => 1));
  });
});

/** An energy diagram whose transition state is drawn as a structure with a repeat group. */
function energy(counts = ['4']) {
  const drawn = (label: string) => { const d = new Doc(); d.edit('d', () => { chain(d, 0, 0, label); }); return d.contents(); };
  const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 260, h: 150, paths: counts.map((n, i) => ({ name: `P${i}`, color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 12, drawn: drawn(n) }, { label: 'P', g: -5 - i }] })) };
  const doc = new Doc();
  let id = 0;
  doc.edit('Energy', () => { id = putEnergy(doc, POINTS, data, { x: 100, y: 100 }); });
  const again = (f: (e: EnergyData) => void = () => undefined) => doc.edit('Energy', () => {
    const s = doc.shapes.get(id)!, e = structuredClone(s.energy!);
    f(e);
    putEnergy(doc, POINTS, e, plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength).at, id);
  });
  const brackets = () => [...doc.shapes.values()].filter((s) => s.kind === 'bracket');
  return { doc, id, again, brackets };
}

describe('repeat brackets on an energy diagram', () => {
  it('two pathways alike but for their repeat counts each keep their own', async () => {
    // (hexane and octane, C8H18, PubChem CID 356)
    const { doc, id, again, brackets } = energy(['4', '6']);
    doc.edit('Color', () => { doc.updateShape(brackets().find((s) => s.repeat === '4')!.id, { color: '#ff0000' }); });
    again();
    const stored = doc.shapes.get(id)!.energy!.paths.map((p) => p.points[1].drawn!);
    expect(await Promise.all(stored.map(readContents))).toEqual([[HEXANE], ['C8H18 CCCCCCCC']]);
  });
  it('are hidden, locked and shown again with the diagram, and stay so when it is drawn again', () => {
    const { doc, id, again, brackets } = energy();
    const section = document.createElement('section');
    document.body.append(section);
    onTestFinished(() => section.remove());
    const panel = new LayersPanel(section, { select: () => undefined, selected: () => [], edit: (label, f) => doc.edit(label, f) } as never);
    panel.show(doc);
    const row = (x: number) => section.querySelector<HTMLElement>(`.layer[data-id="${x}"]`), press = (k: number) => { row(id)!.querySelectorAll<HTMLButtonElement>('.layer-toggle')[k].click(); panel.refresh(); };
    expect(brackets().map((s) => row(s.id))).toEqual([null, null]);
    press(0);
    expect(brackets().map((s) => !!s.hidden)).toEqual([true, true]);
    again((e) => { e.paths[0].points[2].g = -9; });
    panel.refresh();
    expect(brackets().map((s) => !!s.hidden)).toEqual([true, true]);
    press(0);
    expect(brackets().map((s) => !!s.hidden)).toEqual([false, false]);
    press(1);
    expect(brackets().map((s) => !!s.locked)).toEqual([true, true]);
    // (brackets put on the diagram by hand, round nothing of its, keep a row of their own)
    const mine = doc.edit('Mine', () => around(doc, 600, 600, 'n'));
    panel.refresh();
    expect(mine.map((x) => !!row(x))).toEqual([true, true]);
  });
  it('with a number for a count are refused from the clipboard, where the diagram could not be drawn again', () => {
    const { doc } = energy();
    const raw = JSON.parse(JSON.stringify(doc.contents())) as Contents;
    expect(soundContents(raw)).not.toBeNull();
    const stored = raw.shapes.find((s) => s.energy)!.energy!.paths[0].points[1].drawn!;
    (stored.shapes.find((s) => s.repeat) as unknown as { repeat: number }).repeat = 4;
    expect(soundContents(raw)).toBeNull();
  });
});

type A = [z: number, x: number, y: number];
type B = [a: number, b: number, order: number, display?: BondDisplay];
const hex = (cx: number): A[] => Array.from({ length: 6 }, (_, k): A => [6, cx + Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
const ring = (o: number): B[] => Array.from({ length: 6 }, (_, k): B => [o + k, o + ((k + 1) % 6), k % 2 ? 1 : 2]);

describe('a plain Flip of a biphenyl drawn with a wedged ring edge', () => {
  /** The molfiles of biphenyl with a wedge on a ring edge, and its other groups, before and after a flip. */
  function flipped(extra: [A[], B[]] = [[], []]) {
    const { doc, ed } = editor();
    const ids: number[] = [];
    doc.edit('build', () => {
      for (const [z, x, y] of [...hex(0), ...hex(3), ...extra[0]]) ids.push(doc.addAtom(x * 30, -y * 30, z).id);
      for (const [a, b, o, s] of [...ring(0).map((x, k): B => (k === 1 ? [1, 2, 1, 'wedge'] : x)), ...ring(6), [0, 9, 1] as B, ...extra[1]]) doc.addBond(ids[a], ids[b], o, s ?? 'solid');
    });
    const before = flipMolfile(doc, ids);
    ed.sel.atoms = new Set(ids);
    expect(ed.flip('v')).toBe('stereo');
    return [before, flipMolfile(doc, ids)] as const;
  }
  it('makes no other molecule: its groups are alike', async () => {
    expect(await flipMadeOtherMolecule(...flipped(), async () => 'c1ccc(-c2ccccc2)cc1')).toBe(false);
  });
  it('still warns where another wedge shows something the engine reads nothing of', async () => {
    // (a wedge on a group's own bond, away from the axis)
    const groups: [A[], B[]] = [[[7, 5, 0], [6, 6, 1]], [[6, 12, 1], [12, 13, 1, 'wedge']]];
    expect(await flipMadeOtherMolecule(...flipped(groups), async () => 'CNc1ccc(-c2ccccc2)cc1')).toBe(true);
  });
});

describe('a 3-D molfile of an allene whose groups are all acyl', () => {
  const f = (v: number) => v.toFixed(4).padStart(10), n3 = (v: number) => String(v).padStart(3);
  /** CH3CO and C2H5CO on each end of C=C=C, one end in the page and the other across it (or all in the page). */
  function allene(flat: boolean): string {
    const atoms: [string, number, number, number][] = [['C', 0, 0, 0], ['C', 1.3, 0, 0], ['C', 2.6, 0, 0]], bonds: [number, number, number][] = [[0, 1, 2], [1, 2, 2]];
    for (let k = 0; k < 4; k++) {
      const end = k < 2 ? 0 : 2, side = k % 2 ? -1 : 1, x0 = end ? 2.6 : 0, dir = end ? 1 : -1, b = atoms.length;
      const put = (along: number, across: number): [number, number, number] => (flat || k < 2 ? [x0 + dir * along, side * across, 0] : [x0 + dir * along, 0, side * across]);
      atoms.push(['C', ...put(0.75, 1.3)], ['O', ...put(0, 2.4)], ['C', ...put(2.2, 1.3)]);
      bonds.push([end, b, 1], [b, b + 1, 2], [b, b + 2, 1]);
      if (k % 2) { atoms.push(['C', ...put(2.9, 2.5)]); bonds.push([b + 2, b + 3, 1]); }
    }
    return ['x', '  test'.padEnd(20) + '3D', '', `${n3(atoms.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([s, x, y, z]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b, o]) => `${n3(a + 1)}${n3(b + 1)}${n3(o)}  0`), 'M  END', ''].join('\n');
  }
  it('gets its own Ra or Sa and none on the single bonds beside it', () => {
    const got = withAxes(allene(false), allene(true))!;
    expect(got.shown).toBe(1);
    const tags = axialTags(got.molblock);
    expect(tags.atoms.map(([i, l]) => [i, /^[RS]a$/.test(l)])).toEqual([[1, true]]);
    expect(tags.bonds).toEqual([]);
  });
  it('but a hindered aryl keeps its own beside a ketene or an allene that ends in CH2, which are no axis', () => {
    // 2-chloro-6-methylphenyl–C(CH3)=C=X, the wedge to the CH3: only the aryl's bond can be the axis
    for (const x of ['O', 'C']) {
      const at: [string, number, number][] = [...hex(0).map(([, px, py]): [string, number, number] => ['C', px, py]), ['Cl', 1, 1.9], ['C', 1, -1.9], ['C', 2, 0], ['C', 2.5, 0.9], ['C', 2.5, -0.9], [x, 3, -1.8]];
      const bonds = [...ring(0).map(([a, b, o]) => [a, b, o, 0]), [1, 6, 1, 0], [5, 7, 1, 0], [0, 8, 1, 0], [8, 9, 1, 1], [8, 10, 2, 0], [10, 11, 2, 0]];
      const mol = ['x', '', '', `${n3(at.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`, ...at.map(([s, px, py]) => `${f(px)}${f(py)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
        ...bonds.map(([a, b, o, s]) => `${n3(a + 1)}${n3(b + 1)}${n3(o)}${n3(s)}`), 'M  END', ''].join('\n');
      expect(axialTags(mol).bonds.map(([a, b]) => [a, b]), x).toEqual([[0, 8]]);
    }
  });
});

const line = (x1: number, y1: number, x2: number, y2: number): Vec[] => alongStroke([{ x: x1, y: y1 }, { x: x2, y: y2 }]);
const lit = (runs: TextRun[]) => runs.filter((r) => r.highlight).map((r) => r.text);

describe('the Highlighter over a hapto bond drawn as a line to each atom', () => {
  it('colors the bond along those lines, not where only the ring\'s middle is', () => {
    const doc = new Doc();
    let bond = 0;
    const metal: Vec = { x: 100, y: 100 }, carbons = [60, 85, 115, 140].map((x) => ({ x, y: 160 }));
    doc.edit('build', () => {
      const m = doc.addAtom(metal.x, metal.y, 26).id, c = carbons.map((p) => doc.addAtom(p.x, p.y, 6).id);
      const middle = doc.addAtom(100, 160, 6, { multi: c }).id;
      bond = doc.addBond(m, middle, 1, 'solid', { spokes: true })!.id;
    });
    const got = (to: Vec) => structureUnder(doc, line(metal.x, metal.y, to.x, to.y), 2, 30, () => true)?.bonds ?? [];
    expect(got(carbons[0])).toEqual([bond]);
    expect(got(carbons[3])).toEqual([bond]);
    expect(got({ x: 100, y: 160 })).toEqual([]);
    // (and the highlight is drawn along them too)
    doc.edit('Highlight', () => doc.updateBond(bond, { highlight: '#ffeb3b' }));
    const { ed } = editor(), groups = [...ed.r.highlightGroups(doc, [], doc.bonds.values()).values()] as { bonds: [Vec, Vec][] }[];
    expect(groups[0].bonds.map(([, q]) => q.x)).toEqual([60, 85, 115, 140]);
  });
});

describe('the Highlighter in a document', () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  const laid = (runs: TextRun[], objects: Record<number, unknown>) => {
    const t = { ...newDocument(), runs, objects } as unknown as DocText;
    return { t, lay: new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t) };
  };
  it('reaches the text a turned picture\'s box covers but the picture does not', () => {
    const words = 'Stir the mixture and then filter it well';
    const pic = (rot: number) => ({ 1: { kind: 'picture', src: 'data:image/png;base64,', w: 300, h: 20, rot, float: { wrap: 'front', xFrom: 'page', yFrom: 'page', x: 0, y: 0 } } });
    const runs = [{ text: words, size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }] as TextRun[];
    const first = laid(runs, pic(0)).lay.text.lines[0];
    const over = (rot: number) => {
      const objects = pic(rot);
      objects[1].float = { ...objects[1].float, x: first.x, y: first.y - 13 };
      const { t, lay } = laid(runs, objects), l = lay.text.lines[0];
      return highlightUnder(t, lay, line(l.x, l.y - 3, l.x + 24 * 3, l.y - 3), '#ffeb3b', null);
    };
    expect(over(0)).toBeNull();
    // (stood on end, it crosses the line only at its middle)
    expect(lit(over(90)!.runs).join('')).toBe('Stir the mix');
  });
  it('is not on the text in the blank space above it beside a tall picture', () => {
    const { t, lay } = laid([{ text: 'Some words here ', size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }] as TextRun[], { 1: { kind: 'picture', src: 'data:image/png;base64,', w: 100, h: 100 } });
    const l = lay.text.lines[0];
    expect(l.ascent).toBeGreaterThan(80);
    expect(textUnder(lay.text, line(l.x, l.y - 60, l.x + 60, l.y - 60))).toBeNull();
    expect(lit(highlightUnder(t, lay, line(l.x, l.y - 3, l.x + 24, l.y - 3), '#ffeb3b', null)!.runs)).toEqual(['Some']);
  });
});

describe('Check Data in the Spectrum window', () => {
  it('says at once that no structure is selected when its structure is gone, rather than after 3 s', () => {
    const flash = vi.fn(), wait = vi.spyOn(window, 'setTimeout');
    const panel = new NmrPanel({ url: 'nmr.bin', flash, redraw: vi.fn() } as unknown as NmrHost) as unknown as { openCheck(i: number): void; win: unknown; winItem: number };
    panel.win = { visible: true };
    panel.winItem = -1;
    panel.openCheck(-1);
    expect(flash).toHaveBeenCalledWith('Select a structure to check its NMR data.');
    expect(wait).not.toHaveBeenCalled();
    wait.mockRestore();
  });
});

describe('a closed NMR section', () => {
  it('works out no small spectrum, which nobody would see', () => {
    const panel = new NmrPanel({ url: 'nmr.bin', flash: vi.fn(), redraw: vi.fn() } as unknown as NmrHost) as unknown as { drawStrip(i: number, d: HTMLElement, hot: null): void; dataFor(): unknown };
    const asked = vi.spyOn(panel, 'dataFor').mockReturnValue(null);
    const d = document.createElement('details');
    d.innerHTML = '<div class="nmr-strip"></div>';
    panel.drawStrip(0, d, null);
    expect(asked).not.toHaveBeenCalled();
    d.open = true;
    panel.drawStrip(0, d, null);
    expect(asked).toHaveBeenCalled();
  });
});

describe('a level pressed in the Energy Diagram window', () => {
  const open = async () => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
    editor();
    const proto = HTMLDialogElement.prototype, was = { showModal: proto.showModal, close: proto.close };
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function () { this.removeAttribute('open'); };
    void askEnergy({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', barrier: true, w: 300, h: 180, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }] }, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    onTestFinished(() => { d.remove(); Object.assign(proto, was); });
    return {
      handle: (col: number) => d.querySelector<SVGGElement>(`[data-hit-path="0"][data-hit-col="${col}"]`)!,
      span: () => d.querySelector<SVGGElement>('[data-span-kind="barrier"]')!,
      energies: () => [...d.querySelectorAll<HTMLInputElement>('.energy-table tbody [data-g]')],
      press: (el: Element) => { for (const type of ['pointerdown', 'pointerup']) el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { pointerId: 1 })); },
    };
  };

  it('is the one the arrow keys move, though another had the keyboard', async () => {
    const w = await open();
    w.handle(0).focus();
    w.press(w.handle(1));
    expect(document.activeElement).toBe(w.handle(1));
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(w.energies().map((x) => x.value)).toEqual(['0', '10.5', '-5']);
  });

  it('takes the keyboard from the table too, and a connector pressed takes it from a level', async () => {
    const w = await open();
    w.energies()[0].focus();
    w.press(w.handle(1));
    expect(document.activeElement).toBe(w.handle(1));
    w.press(w.span());
    expect(document.activeElement).toBe(w.span());
  });
});
