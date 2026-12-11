// @vitest-environment jsdom
//
// Canvas editor, diagrams and schemes mediums, coordinators batch #932 (picked up from the other account).

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Entity, type TableData } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { plainMeasure } from '../src/chem/reaction';
import { emptyTable, layoutTable } from '../src/table';
import { refitTableFigures, tableContents } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';

/** An editor on a page with no canvas (a context that does nothing, text five points a character). */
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
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

describe('Format ▸ Scale on boxes and frames (#932, from #905)', () => {
  it('scales a rounded box\'s corners and a frame\'s gap with it', () => {
    const { doc, ed } = editor();
    let box = 0, frame = 0;
    doc.edit('Build', () => {
      box = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 50, radius: 6 }).id;
      frame = doc.addShape({ kind: 'rect', x1: 120, y1: 0, x2: 200, y2: 50, frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 7, padY: 5 } }).id;
    });
    ed.sel.shapes = new Set([box, frame]);
    ed.scaleSelection(2);
    expect(doc.shapes.get(box)!.radius).toBeCloseTo(12, 6);
    expect(doc.shapes.get(frame)!.frame!.padX).toBeCloseTo(14, 6);
    expect(doc.shapes.get(frame)!.frame!.padY).toBeCloseTo(10, 6);
  });

  it('scales the corners of a rounded box drawn with the tool, which has no radius of its own', () => {
    const { doc, ed } = editor();
    let box = 0;
    doc.edit('Build', () => { box = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 50, rounded: true }).id; });
    ed.sel.shapes = new Set([box]);
    ed.scaleSelection(2);
    // (drawn with six line widths of the drawing's style when it has none: renderer.ts)
    expect(doc.shapes.get(box)!.radius).toBeCloseTo(12 * doc.style.lineWidth, 6);
  });
});

const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
function change(doc: Doc, f: () => void): void {
  doc.edit('change', () => {
    f();
    const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
    refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
  });
}

describe('a salt in a table cell (#932, from #905)', () => {
  it('is held whole: both ions move with the table, and a counter-ion added later joins its partner', () => {
    const doc = new Doc();
    const t = { ...emptyTable(2, 2, 10), align: ['center', 'center'] as ('center')[] };
    const lay = layoutOf(t);
    let tid = 0;
    doc.edit('build', () => { tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
    let c = 0, o = 0, na = 0;
    change(doc, () => {
      c = doc.addAtom(cell.x - 7, cell.y, 6).id;
      o = doc.addAtom(cell.x + 7, cell.y, 8).id;
      doc.addBond(c, o, 1);
    });
    change(doc, () => { na = doc.addAtom(doc.atoms.get(o)!.x + 20, doc.atoms.get(o)!.y, 11).id; doc.updateAtom(na, { label: 'Na', charge: 1 }); });
    // the sodium stays 20 pt from the oxygen, centred with it, not dropped on the bond
    expect(doc.atoms.get(na)!.x - doc.atoms.get(o)!.x).toBeCloseTo(20, 1);
    const s = doc.shapes.get(tid)!;
    expect(new Set(tableContents(doc, s, layoutOf))).toEqual(new Set([c, o, na]));
    // the cell's room is the whole salt's
    expect(s.table!.rows[1][1].fig!.w).toBeGreaterThan(34);
  });
});

describe('fusing a chiral 3-D template (#932, from #911)', () => {
  // Chiral molecules: β-D-glucopyranose (its mirror image is β-L-glucopyranose) and 5α-androstane;
  // achiral: cyclohexane, trans-decalin, and cis-decalin, whose two chair-chair conformers are mirror
  // images of each other but interconvert, so the compound is achiral (Eliel, Wilen and Mander,
  // Stereochemistry of Organic Compounds, Wiley, 1994, on the decalins).
  it('is told from one whose mirror image is itself, by configuration, not conformation', async () => {
    const { templateChiral, template3d } = await import('../src/chem/fuse3d');
    const { templateById } = await import('../src/chem/templates');
    const chiral = (id: string) => { const t = templateById(id)!; return templateChiral(t, template3d(t)!); };
    expect(chiral('b-glc-chair')).toBe(true);
    expect(chiral('steroid-5a')).toBe(true);
    expect(chiral('chair')).toBe(false);
    expect(chiral('trans-decalin')).toBe(false);
    expect(chiral('cis-decalin')).toBe(false);
    expect(chiral('twist-boat')).toBe(false);
  });

  // 4-Methylcyclohexene (PubChem CID 11572, SMILES CC1CCC=CC1) has one stereocentre, so it is
  // chiral; methylcyclohexane (CID 7962) has none. Only the ring's C=C tells them apart.
  it('reads the bond orders: a ring\'s double bond makes a methyl ring chiral', async () => {
    const { templateChiral } = await import('../src/chem/fuse3d');
    const ring: [number, number, number][] = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3), 0]);
    const xyz = [...ring, [2 * Math.cos(Math.PI), 2 * Math.sin(Math.PI), 0.8] as [number, number, number]];
    const make = (double: boolean) => ({
      id: 'x', name: 'x', group: 'own' as never, attach: 0,
      atoms: xyz.map(([x, y]) => [x, y, 6] as never),
      bonds: [[0, 1, double ? 2 : 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [3, 6, 1]] as [number, number, number][],
    });
    expect(templateChiral(make(true), xyz)).toBe(true);
    expect(templateChiral(make(false), xyz)).toBe(false);
  });

  it('puts the template\'s own molecule on a chair however its depths were read, never its mirror image', () => {
    type V = [number, number, number];
    const vol = (c: V, a: V, b: V, d: V) => {
      const u = [a[0] - c[0], a[1] - c[1], a[2] - c[2]], v = [b[0] - c[0], b[1] - c[1], b[2] - c[2]], w = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
      return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
    };
    const t = templateById('steroid-5a')!;
    const nb = t.atoms.map(() => [] as number[]);
    for (const [i, j] of t.bonds) { nb[i].push(j); nb[j].push(i); }
    const centres = nb.map((n, i) => (n.length >= 3 ? i : -1)).filter((i) => i >= 0);
    const signs = (P: V[]) => centres.map((c) => Math.sign(vol(P[c], P[nb[c][0]], P[nb[c][1]], P[nb[c][2]])));
    // the template placed on its own: its handedness as drawn
    const own = new Doc();
    let oid: number[] = [];
    own.bulk(() => { oid = placeTemplate(own, t, freePlacement({ x: 100, y: 100 }, 14.4)); });
    const want = signs(oid.map((i) => { const a = own.atoms.get(i)!; return [a.x, a.y, a.depth ?? 0] as V; }));
    // a chair, then the same chair with its depths turned the other way (a chair's mirror image is a chair)
    for (const turn of [1, -1]) {
      const doc = new Doc();
      let ids: number[] = [];
      doc.bulk(() => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, 14.4)); });
      if (turn < 0) doc.bulk(() => { for (const i of ids) doc.updateAtom(i, { depth: -(doc.atoms.get(i)!.depth ?? 0) }); });
      let n = 0;
      for (const b of doc.bonds.values()) {
        for (const f of fusions3d(doc, t, b.id) ?? []) {
          n += 1;
          expect(signs(f.pts.map((p, i) => [p.x, p.y, f.depth![i]] as V)), `turn ${turn}, bond ${b.id}`).toEqual(want);
        }
      }
      expect(n).toBeGreaterThan(0);
    }
  });
});

describe('Clean Up Cycle on four species near a rectangle\'s corners (#932, from #911)', () => {
  it('fits a curve of about their own size, not one hundreds of points away', async () => {
    const { fitEllipse } = await import('../src/chem/cycle-path');
    for (const [a, b, c, d] of [[0, 2, 0, -2], [3, -2, 1, 2]]) {
      const e = fitEllipse([{ x: 0, y: a }, { x: 100, y: b }, { x: 100, y: 60 + c }, { x: 0, y: 60 + d }])!;
      expect(Math.max(e.rx, e.ry)).toBeLessThan(150);
      expect(Math.max(e.rx, e.ry) / Math.min(e.rx, e.ry)).toBeLessThanOrEqual(4);
    }
  });

  it('keeps a long ellipse that the points really lie on', async () => {
    const { fitEllipse } = await import('../src/chem/cycle-path');
    const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: 300 * Math.cos(k * Math.PI / 4), y: 40 * Math.sin(k * Math.PI / 4) }));
    const e = fitEllipse(pts)!;
    expect(e.rx).toBeCloseTo(300, 3);
    expect(e.ry).toBeCloseTo(40, 3);
  });

  it('gives no curve for points nearly in a line, rather than a huge circle', async () => {
    const { fitEllipse } = await import('../src/chem/cycle-path');
    expect(fitEllipse([{ x: 0, y: 0 }, { x: 50, y: 0.5 }, { x: 100, y: 0 }])).toBeNull();
  });
});

describe('a late Newman recalculation folded into the step that made it stale (#932, from #916)', () => {
  it('joins that step only while it is still the last; otherwise it is a step of its own', () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0, 6).id; });
    const stale = doc.lastStep();
    doc.edit('Move', () => doc.updateAtom(a, { x: 10 }));
    // the recalculation lands after another step: a step of its own, so Undo takes back only it
    doc.amend('Recalculate', () => doc.updateAtom(a, { y: 5 }), stale);
    doc.undo();
    expect(doc.atoms.get(a)!.x).toBe(10);
    expect(doc.atoms.get(a)!.y).toBe(0);
    // with its step still on top, it joins it
    const top = doc.lastStep();
    doc.amend('Recalculate', () => doc.updateAtom(a, { y: 7 }), top);
    doc.undo();
    expect(doc.atoms.get(a)!.x).toBe(0);
  });
});

describe('Diagram window items that hold structures (#932, from #955)', () => {
  const chain = (): import('../src/model').Contents => {
    const d = new Doc();
    d.edit('Chain', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14, 8, 6).id, 1); });
    return d.contents();
  };
  async function open(kind: string, text: string, structures: Record<number, import('../src/model').Contents>) {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { askDiagram } = await import('../src/ui/diagram-dialog');
    const { newDiagram } = await import('../src/design/diagrams');
    let saved: Record<string, unknown> | undefined;
    const pending = askDiagram(newDiagram(kind as never, text), {
      preview: () => '', scale: 1, structures,
      structureHooks: { edit: async () => null, paste: async () => null as never, fromText: async () => ({ error: 'none' }), thumb: () => {} },
      onSaveStructures: (s) => { saved = s; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    onTestFinished(() => document.body.replaceChildren());
    /** A key pressed with the caret at the start of item i. */
    const key = (i: number, k: string) => {
      const el = dlg.querySelectorAll<HTMLElement>('.dg-row')[i];
      const r = document.createRange();
      r.setStart(el.firstChild ?? el, 0); r.collapse(true);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(r);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    };
    const save = async () => { dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await pending; return saved ?? {}; };
    return { key, save };
  }

  it('are not joined by Backspace, so neither structure is lost', async () => {
    const { key, save } = await open('process', 'Reactant\nProduct', { 1: chain(), 2: chain() });
    key(1, 'Backspace');
    expect(Object.keys(await save()).sort()).toEqual(['1', '2']);
  });

  it('is not indented under another in a Block list, where its structure would be lost', async () => {
    const { key, save } = await open('blocks', 'First\nSecond', { 1: chain(), 2: chain() });
    key(1, 'Tab');
    expect(Object.keys(await save()).sort()).toEqual(['1', '2']);
  });

  it('is not indented by the Indent button either', async () => {
    const { save } = await open('blocks', 'First\nSecond', { 1: chain(), 2: chain() });
    const btns = document.querySelectorAll<HTMLButtonElement>('dialog.diagram-studio [data-act="indent"]');
    btns[btns.length - 1].click();
    expect(Object.keys(await save()).sort()).toEqual(['1', '2']);
  });

  it('is not joined by Backspace into a sub-item above it, where its structure would be lost', async () => {
    const { key, save } = await open('blocks', 'First\n\tSub\nSecond', { 3: chain() });
    key(2, 'Backspace');
    expect(Object.keys(await save())).toEqual(['3']);
  });
});

describe('Cut on a curved arrow with one of its joins pressed (#932, from #972)', () => {
  it('takes the whole arrow, as it was copied, where Delete takes the join', async () => {
    const make = () => {
      const { doc, ed } = editor();
      let id = 0;
      doc.edit('Arrow', () => {
        id = doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 100, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 2,
          bez: [{ x: 0.2, y: 0.3 }, { x: 0.35, y: 0.3 }, { x: 0.5, y: 0.3 }, { x: 0.65, y: 0.3 }, { x: 0.8, y: 0.3 }] } as never).id;
      });
      ed.sel.arrows = new Set([id]);
      ed.activeHandle = { id, which: 'b2' };
      return { doc, ed, id };
    };
    const del = make();
    del.ed.deleteSelection();
    expect(del.doc.arrows.has(del.id)).toBe(true);
    const cut = make();
    cut.ed.deleteSelection({ asIs: true, whole: true });
    expect(cut.doc.arrows.has(cut.id)).toBe(false);
    // and Cut asks for the whole selection to go
    const { readFileSync } = await import('node:fs');
    const main = readFileSync('src/main.ts', 'utf8');
    const body = main.slice(main.indexOf('async function cut('), main.indexOf('async function cut(') + 3000);
    expect(body).toMatch(/deleteSelection\(\{[^}]*\bwhole: true[^}]*\}\)/);
  });
});
