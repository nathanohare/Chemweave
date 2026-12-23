// @vitest-environment jsdom
//
// Schemes on the Canvas: Arrange Scheme, Clean Up Reaction over more than one scheme, and Smart
// Schemes when a species is dragged, the scheme is resized or a wrapped one is converted.
import { describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type StepRoles } from '../src/model';
import { ArrangeDialog } from '../src/ui/arrange-dialog';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Selection } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange, type Scope } from '../src/chem/scheme-arrange';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { arrangeSmart, cleanUpCycle, insertSlot, makeSmart, readSmart, refitSmart, resizeSmart, setStepText } from '../src/chem/smart-scheme';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;

const L = 14.4;
const all = (): Scope => ({ atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() });
const emptySel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
/** Ethane: the smallest structure with a bond. */
function ethane(doc: Doc, x: number, y: number): number {
  const a = doc.addAtom(x - 7.2, y, 6), b = doc.addAtom(x + 7.2, y, 6);
  doc.addBond(a.id, b.id);
  return a.id;
}
const step = (o: Partial<StepRoles>): StepRoles => ({ manual: true, reactants: [], products: [], above: [], below: [], ...o });
function arrow(doc: Doc, x1: number, y1: number, x2: number, y2: number, extra: Partial<Arrow> = {}): Arrow {
  return doc.addArrow({ tail: { x: x1, y: y1 }, head: { x: x2, y: y2 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, ...extra });
}
const text = (doc: Doc, t: string, x: number, y: number, size?: number): number => doc.addCaption({ x, y, runs: [{ text: t, ...(size ? { size } : {}) }], justify: 'center' }).id;
const picture = (doc: Doc, x: number, y: number, locked: boolean): number =>
  doc.addShape({ kind: 'picture', x1: x - 20, y1: y - 20, x2: x + 20, y2: y + 20, filled: false, lineWidth: 0, color: '#000000', src: 'data:image/png;base64,AA==', ...(locked ? { locked: true } : {}) } as Parameters<Doc['addShape']>[0]).id;
const at = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; };

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  const ed = new Editor(doc, Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox }), host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}

describe('Arrange Scheme and locked items', () => {
  const opts = { kind: 'line', perRow: 3, anticlockwise: false, reagentArrows: false, forked: false } as const;

  it('leaves a locked picture where it is and draws no arrow to it', () => {
    const doc = new Doc();
    const { pic } = doc.edit('draw', () => {
      const a = ethane(doc, 0, 0), b = ethane(doc, 120, 15);
      arrow(doc, 20, 4, 95, 10, { step: step({ reactants: ['a' + a], products: ['a' + b] }) });
      return { pic: picture(doc, 60, 150, true) };
    });
    const was = { ...doc.shapes.get(pic)! };
    expect(editorOf(doc).arrangeScheme({ ...opts })).toBe(true);
    expect(doc.arrows.size).toBe(1);
    expect(doc.shapes.get(pic)).toMatchObject({ x1: was.x1, y1: was.y1, x2: was.x2, y2: was.y2 });
    const r = [...doc.arrows.values()][0];
    expect(r.tail.y).toBeCloseTo(r.head.y, 6);
  });

  it('leaves the steps that lead to a locked picture as drawn, and lays out the others', () => {
    const doc = new Doc();
    const d = doc.edit('draw', () => {
      const a = ethane(doc, 0, 0), b = ethane(doc, 120, 15);
      const free = arrow(doc, 20, 4, 95, 10, { step: step({ reactants: ['a' + a], products: ['a' + b] }) });
      const c = ethane(doc, 0, 200), pic = picture(doc, 120, 215, true);
      const held = arrow(doc, 20, 204, 90, 210, { step: step({ reactants: ['a' + c], products: ['s' + pic] }) });
      return { c, free: free.id, held: held.id };
    });
    const c0 = at(doc, d.c), held0 = { ...doc.arrows.get(d.held)! };
    expect(editorOf(doc).arrangeScheme({ ...opts })).toBe(true);
    expect(at(doc, d.c)).toEqual(c0);
    expect(doc.arrows.get(d.held)).toMatchObject({ tail: held0.tail, head: held0.head });
    const r = doc.arrows.get(d.free)!;
    expect(r.tail.y).toBeCloseTo(r.head.y, 6);
  });

  it('says that a locked item holds the scheme, where it can lay out none of it', () => {
    const doc = new Doc();
    doc.edit('draw', () => {
      const a = ethane(doc, 0, 0), b = ethane(doc, 120, 15), c = ethane(doc, 240, 0), pic = picture(doc, 60, -30, true);
      arrow(doc, 20, 4, 95, 10, { step: step({ reactants: ['a' + a], products: ['a' + b], above: ['s' + pic] }) });
      arrow(doc, 140, 10, 215, 4, { step: step({ reactants: ['a' + b], products: ['a' + c] }) });
    });
    const ed = editorOf(doc);
    expect(ed.arrangeScheme({ ...opts })).toBe('locked');
    const dialog = new ArrangeDialog({ apply: (o) => ed.arrangeScheme(o), undo: () => doc.undo() });
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    void dialog.open();
    document.querySelector<HTMLButtonElement>('.arrange-tile')!.click();
    expect(document.querySelector('.name-status')!.textContent).toMatch(/locked item/);
    document.querySelector('.name-status')!.closest('dialog')!.remove();
  });
});

describe('arrows down the page and the numbers under structures', () => {
  /** Ethane → … (n structures in a line), each with its number under it. */
  function numbered(n: number) {
    const doc = new Doc();
    const atoms: number[] = [], caps: number[] = [];
    doc.edit('draw', () => {
      for (let i = 0; i < n; i++) {
        const a = ethane(doc, i * 100, 0);
        atoms.push(a);
        caps.push(doc.addCaption({ x: i * 100, y: 1.4 * L, runs: [{ text: String(i + 1) }], justify: 'center', attach: { atoms: [a, a + 1], role: 'label' } } as Parameters<Doc['addCaption']>[0]).id);
      }
      for (let i = 0; i + 1 < n; i++) arrow(doc, i * 100 + 20, 0, i * 100 + 80, 0, { step: step({ reactants: ['a' + atoms[i]], products: ['a' + atoms[i + 1]] }) });
    });
    return { doc, m: plainMeasure(doc), atoms, caps };
  }
  /** Every arrow end nearest a number is outside its box. */
  const clear = (doc: Doc, m: ReturnType<typeof plainMeasure>, caps: number[]) => {
    for (const r of doc.arrows.values()) for (const c of caps) {
      const b = m.captionBox(doc.captions.get(c)!);
      for (let k = 0; k <= 40; k++) {
        const p = { x: r.tail.x + (r.head.x - r.tail.x) * k / 40, y: r.tail.y + (r.head.y - r.tail.y) * k / 40 };
        expect(p.x > b.x1 && p.x < b.x2 && p.y > b.y1 && p.y < b.y2, `arrow ${r.id} over number ${c}`).toBe(false);
      }
      // (one going down from this structure leaves the usual gap under its number, half a bond or more)
      if (Math.abs(r.tail.x - r.head.x) < 1 && r.step!.reactants[0] === 'a' + doc.captions.get(c)!.attach!.atoms[0]) expect(r.tail.y - b.y2, `arrow ${r.id} from number ${c}`).toBeGreaterThan(L / 2);
    }
  };

  it.each(['down', 'snake'] as const)('start below the number (%s)', (kind) => {
    const { doc, m, caps } = numbered(4);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind, perRow: 2 })!);
    expect(Math.max(...[...doc.arrows.values()].map((r) => Math.abs(r.head.y - r.tail.y)))).toBeGreaterThan(10);
    clear(doc, m, caps);
  });

  it('start below the number on a branch', () => {
    const { doc, m, atoms, caps } = numbered(3);
    // a branch off the middle structure
    doc.edit('branch', () => {
      const d = ethane(doc, 100, 120);
      arrow(doc, 100, 40, 100, 100, { step: step({ reactants: ['a' + atoms[1]], products: ['a' + d] }) });
    });
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line', branches: true })!);
    clear(doc, m, caps);
  });
});

describe('Clean Up Reaction with more than one scheme', () => {
  it('starts the later rows of each scheme under its own first row', () => {
    const doc = new Doc();
    const scheme = (x: number, y: number) => {
      const a = ethane(doc, x, y), b = ethane(doc, x + 120, y), c = ethane(doc, x + 120, y + 80);
      arrow(doc, x + 25, y, x + 95, y, { step: step({ reactants: ['a' + a], products: ['a' + b] }) });
      const second = arrow(doc, x + 8, y + 80, x + 95, y + 80, { step: step({ reactants: ['a' + b], products: ['a' + c] }) });
      return { a, second: second.id };
    };
    const { one, two } = doc.edit('draw', () => ({ one: scheme(50, 0), two: scheme(200, 300) }));
    const m = plainMeasure(doc);
    doc.edit('nudge', () => { const r = doc.arrows.get(two.second)!; doc.updateArrow(r.id, { tail: { x: r.tail.x + 6, y: r.tail.y } }); });
    const plan = planCleanUp(doc, m);
    expect(plan).not.toBeNull();
    applySchemePlan(doc, m, plan!);
    for (const s of [one, two]) {
      const left = at(doc, s.a).x, x = doc.arrows.get(s.second)!.tail.x;
      expect(Math.abs(x - left)).toBeLessThan(L);
    }
  });
});

describe('a cycle Smart Scheme where a species is dragged', () => {
  /** Three typed species round a circle; the first step has an ethane coming in and a dashed box going out. */
  function cycle() {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const made = doc.edit('draw', () => {
      const p = [0, 1, 2].map((i) => ({ x: 300 + 90 * Math.sin(i * 2 * Math.PI / 3), y: 300 - 90 * Math.cos(i * 2 * Math.PI / 3) }));
      const caps = p.map((q, i) => text(doc, ['Pd(0)', 'Pd(II)', 'Pd(IV)'][i], q.x, q.y));
      const reagent = ethane(doc, 420, 220);
      const box = doc.addShape({ kind: 'geo', geo: 'rect', x1: 330, y1: 180, x2: 370, y2: 200, filled: false, lineWidth: 1, color: '#000000', holder: { runs: [{ text: 'Reagent' }] } } as unknown as Parameters<Doc['addShape']>[0]).id;
      const name = text(doc, 'step', 330, 290);
      const s = emptySel();
      p.forEach((q, i) => {
        const n = p[(i + 1) % 3];
        const t = (k: number) => ({ x: q.x + (n.x - q.x) * k, y: q.y + (n.y - q.y) * k });
        const r = arrow(doc, t(0.25).x, t(0.25).y, t(0.75).x, t(0.75).y, {
          sweep: 60 * Math.PI / 180,
          step: step({ reactants: ['c' + caps[i]], products: ['c' + caps[(i + 1) % 3]], ...(i === 0 ? { above: ['a' + reagent], below: ['s' + box], inside: ['c' + name] } : {}) }),
        });
        s.arrows.add(r.id);
      });
      for (const c of [...caps, name]) s.captions.add(c);
      s.atoms.add(reagent); s.atoms.add(reagent + 1); s.shapes.add(box);
      const id = makeSmart(doc, m, s, { layout: 'cycle' })!;
      arrangeSmart(doc, m, id);
      return { caps, reagent, box, name, id };
    });
    const first = () => readSmart(doc, m, made.id)!.links.find((l) => l.above.length)!.arrow;
    return { doc, m, first, ...made };
  }
  const middle = (r: Arrow) => ({ x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 });
  type Before = Parameters<typeof refitSmart>[1];

  it('takes its drawn reagents and reagent boxes along with the arrow', () => {
    const c = cycle();
    const { doc, m } = c;
    const near = () => {
      const a = middle(doc.arrows.get(c.first().id)!), r = at(doc, c.reagent), b = doc.shapes.get(c.box)!;
      return { reagent: { x: r.x - a.x, y: r.y - a.y }, box: { x: (b.x1 + b.x2) / 2 - a.x, y: (b.y1 + b.y2) / 2 - a.y } };
    };
    const r0 = at(doc, c.reagent), b0 = { ...doc.shapes.get(c.box)! }, w = near();
    doc.edit('drag', () => {
      const cap = { ...doc.captions.get(c.caps[1])! };
      doc.updateCaption(cap.id, { x: cap.x + 120, y: cap.y });
      refitSmart(doc, new Map([['c' + cap.id, { ...cap }]]) as Before, m);
    });
    expect(at(doc, c.reagent)).not.toEqual(r0);
    expect(doc.shapes.get(c.box)!.x1).not.toBeCloseTo(b0.x1, 1);
    // as far from the arrow as before (it may turn with it)
    const n = near();
    expect(Math.abs(Math.hypot(n.reagent.x, n.reagent.y) - Math.hypot(w.reagent.x, w.reagent.y))).toBeLessThan(2 * L);
    expect(Math.abs(Math.hypot(n.box.x, n.box.y) - Math.hypot(w.box.x, w.box.y))).toBeLessThan(2 * L);
    // the box keeps its size, the structure its bond
    const b = doc.shapes.get(c.box)!;
    expect(b.x2 - b.x1).toBeCloseTo(b0.x2 - b0.x1, 6);
    expect(at(doc, c.reagent + 1).x - at(doc, c.reagent).x).toBeCloseTo(14.4, 6);
  });

  it('does not move a text again that was dragged along with the species', () => {
    const c = cycle();
    const { doc, m } = c;
    const want = doc.edit('drag', () => {
      const cap = { ...doc.captions.get(c.caps[1])! }, name = { ...doc.captions.get(c.name)! };
      doc.updateCaption(cap.id, { x: cap.x + 60, y: cap.y });
      doc.updateCaption(name.id, { x: name.x + 60, y: name.y });
      const to = { x: name.x + 60, y: name.y };
      refitSmart(doc, new Map([['c' + cap.id, { ...cap }], ['c' + name.id, { ...name }]]) as Before, m);
      return to;
    });
    expect(doc.captions.get(c.name)!.x).toBeCloseTo(want.x, 6);
    expect(doc.captions.get(c.name)!.y).toBeCloseTo(want.y, 6);
  });

  it('takes them along when Clean Up Cycle moves the arrows', () => {
    const c = cycle();
    const { doc, m } = c;
    // (moved by hand with nothing following)
    doc.edit('nudge', () => { const cap = doc.captions.get(c.caps[1])!; doc.updateCaption(cap.id, { x: cap.x + 70, y: cap.y + 40 }); });
    const r0 = at(doc, c.reagent), a0 = middle(c.first());
    doc.edit('clean', () => { expect(cleanUpCycle(doc, m, c.id)).toBe(true); });
    const a1 = middle(c.first());
    expect(Math.hypot(a1.x - a0.x, a1.y - a0.y)).toBeGreaterThan(1);
    expect(at(doc, c.reagent)).not.toEqual(r0);
  });
});

describe('a resized Smart Scheme', () => {
  function line(opts: { sizes?: number[]; results?: number } = {}) {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const made = doc.edit('draw', () => {
      const s = emptySel();
      const caps = ['ArBr', 'ArPdBr', 'ArR'].map((t, i) => text(doc, t, i * 120, 0, opts.sizes?.[i]));
      const cond = text(doc, 'THF', 60, -8);
      const res = opts.results ? text(doc, '95%', 60, 18, opts.results) : null;
      if (res !== null) doc.updateCaption(res, { results: true });
      for (let i = 0; i < 2; i++) s.arrows.add(arrow(doc, i * 120 + 25, -3, i * 120 + 95, -3, { step: step({ reactants: ['c' + caps[i]], products: ['c' + caps[i + 1]], ...(i ? {} : { above: ['c' + cond], below: res !== null ? ['c' + res] : [] }) }) }).id);
      for (const c of [...caps, cond, ...(res !== null ? [res] : [])]) s.captions.add(c);
      const id = makeSmart(doc, m, s, { layout: 'line' })!;
      arrangeSmart(doc, m, id);
      return { caps, cond, res, id };
    });
    const resize = (k: number) => doc.edit('resize', () => {
      const s = doc.shapes.get(made.id)!;
      expect(resizeSmart(doc, m, made.id, (s.x2 - s.x1) * k, (s.y2 - s.y1) * k)).toBe(true);
    });
    const size = (id: number) => doc.captions.get(id)!.runs[0].size ?? doc.style.captionSize;
    return { doc, m, resize, size, ...made };
  }

  it('gives species and conditions added later the resized text size', () => {
    const { doc, m, resize, size, id, caps, cond } = line();
    resize(0.5);
    let added = 0;
    doc.edit('add', () => { added = insertSlot(doc, m, id, 2, 'ArH')!; });
    expect(size(added)).toBeCloseTo(size(caps[0]), 2);
    expect(size(added)).toBeCloseTo(doc.style.captionSize / 2, 2);
    // (under Lock Structures too, where nothing is laid out again)
    for (const keep of [false, true]) {
      doc.edit('text', () => { setStepText(doc, m, id, 1, keep ? 'below' : 'above', 'rt', keep); });
      const l = readSmart(doc, m, id)!.links[1];
      expect(size((keep ? l.below : l.above)[0].caption!)).toBeCloseTo(size(cond), 2);
    }
    // and the arrows match
    const [r0, ...rest] = [...doc.arrows.values()];
    expect(r0.headLength).toBeCloseTo(5, 2);
    for (const r of rest) { expect(r.headLength).toBeCloseTo(r0.headLength, 2); expect(r.lineWidth).toBeCloseTo(r0.lineWidth!, 2); }
  });

  it('keeps text given a size of its own by hand, and the size of the Results text', () => {
    const { doc, m, resize, size, id, caps, res, cond } = line({ sizes: [10, 14, 10], results: 8 });
    resize(2);
    doc.edit('lay out', () => { arrangeSmart(doc, m, id); });
    expect(caps.map(size)).toEqual([20, 28, 20]);
    expect(size(res!)).toBe(16);
    expect(size(cond)).toBe(doc.style.captionSize * 2);
  });
});

describe('Convert to Smart Scheme', () => {
  const converted = (kind: 'rows' | 'snake', perRow: number, n: number) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    doc.edit('draw', () => {
      const a = Array.from({ length: n }, (_, i) => ethane(doc, i * 100, 0));
      for (let i = 0; i + 1 < n; i++) arrow(doc, i * 100 + 20, 0, i * 100 + 80, 0, { step: step({ reactants: ['a' + a[i]], products: ['a' + a[i + 1]] }) });
    });
    applyArrange(doc, m, planArrange(doc, m, all(), { kind, perRow })!);
    const s = emptySel();
    for (const a of doc.atoms.keys()) s.atoms.add(a);
    for (const r of doc.arrows.keys()) s.arrows.add(r);
    const id = doc.edit('smart', () => makeSmart(doc, m, s))!;
    return doc.shapes.get(id)!.smart!;
  };

  it('remembers how many steps each row had', () => {
    expect(converted('rows', 2, 6)).toMatchObject({ layout: 'rows', perRow: 2 });
    expect(converted('rows', 4, 7)).toMatchObject({ layout: 'rows', perRow: 4 });
  });

  it('gives a scheme in one line no row length', () => {
    const got = converted('rows', 6, 4);
    expect(got.layout).toBe('line');
    expect(got.perRow).toBeUndefined();
  });
});
