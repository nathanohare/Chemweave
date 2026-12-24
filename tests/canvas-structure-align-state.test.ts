// @vitest-environment jsdom
//
// Paragraph alignment buttons on the Canvas Home ribbon (and Slides/Design ribbons) must not
// show Align Left as active when only a chemical structure or an atom label box is active.

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { buildTextBar } from '../src/ui/text-bar';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

let last: Editor | null = null;
afterEach(() => {
  if (last) {
    last.closeCaption();
    last.paused = true;
    last = null;
  }
});

function setup() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  const font = document.createElement('div');
  const paragraph = document.createElement('div');
  document.body.append(host, font, paragraph);
  const doc = new Doc();
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  last = ed;
  ed.setTool('select');
  const bar = buildTextBar(font, {
    format: (f) => ed.formatText(f),
    type: () => false,
    link: () => {},
    state: () => {
      const l = ed.textLook();
      return l ? { style: l.style, align: l.align, list: l.list, line: l.line, before: l.before ?? 0, after: l.after ?? 0, wrap: l.wrap, link: !!l.link, defaultFont: l.defaultFont } : null;
    },
    back: () => ed.refocusText(),
  }, { ribbon: { paragraph } });
  const alignBtns = () => ['Align Left', 'Center', 'Align Right', 'Justify'].map((label) => paragraph.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!);
  return { doc, ed, bar, alignBtns };
}

/** Ethanol chain (C–C–O): textbook structure with both carbons and a heteroatom label. */
function ethanol(doc: Doc): number[] {
  const L = doc.style.bondLength;
  return doc.edit('build', () => {
    const a = doc.addAtom(100, 100).id;
    const b = doc.addAtom(100 + L, 100).id;
    const o = doc.addAtom(100 + 2 * L, 100 + L / 2, 8).id;
    doc.addBond(a, b, 1);
    doc.addBond(b, o, 1);
    return [a, b, o];
  });
}

describe('paragraph alignment active state with non-text selections', () => {
  it('shows no alignment button active when a chemical structure is selected', () => {
    const { doc, ed, bar, alignBtns } = setup();
    ethanol(doc);
    ed.selectAll();
    const look = ed.textLook();
    expect(look).not.toBeNull();
    expect(look!.align).toBeUndefined();
    bar.refresh();
    for (const b of alignBtns()) {
      expect(b.classList.contains('on'), b.title).toBe(false);
      expect(b.getAttribute('aria-pressed'), b.title).toBe('false');
    }
  });

  it('shows no alignment button active while editing an atom label', () => {
    const { doc, ed, bar, alignBtns } = setup();
    const [, , o] = ethanol(doc);
    ed.editLabel(o);
    expect(ed.textLook()?.align).toBeUndefined();
    bar.refresh();
    for (const b of alignBtns()) {
      expect(b.classList.contains('on'), b.title).toBe(false);
      expect(b.getAttribute('aria-pressed'), b.title).toBe('false');
    }
  });

  it('still shows the matching alignment button active when a text caption or text shape is selected', () => {
    const { doc, ed, bar, alignBtns } = setup();
    const capId = doc.edit('Caption', () => doc.addCaption({ x: 10, y: 20, runs: [{ text: 'EtOH' }], justify: 'left' }).id);
    ed.sel.captions.add(capId);
    expect(ed.textLook()?.align).toBe('left');
    bar.refresh();
    expect(alignBtns().map((b) => b.classList.contains('on'))).toEqual([true, false, false, false]);
    expect(alignBtns().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);

    doc.edit('Align', () => doc.updateCaption(capId, { justify: 'center' }));
    expect(ed.textLook()?.align).toBe('center');
    bar.refresh();
    expect(alignBtns().map((b) => b.classList.contains('on'))).toEqual([false, true, false, false]);

    ed.sel.captions.clear();
    const shapeId = doc.edit('Shape', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 80, y2: 40, text: { runs: [{ text: 'Step 1' }] } }).id);
    ed.sel.shapes.add(shapeId);
    expect(ed.textLook()?.align).toBe('center');
    bar.refresh();
    expect(alignBtns().map((b) => b.classList.contains('on'))).toEqual([false, true, false, false]);
  });

  it('leaves SlideTextRibbon alignment buttons inactive when a chemical structure is selected', () => {
    const { doc, ed } = setup();
    const root = document.createElement('div');
    root.innerHTML = [
      '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour">',
      '<select data-tx="line"><option value="1">1</option></select>',
      '<select data-tx="spacing"><option value="0">0</option></select>',
      '<select data-tx="dir"><option value="horz">H</option></select>',
      '<select data-tx="cols"><option value="1">1</option></select>',
      '<select data-tx="fit"><option value="grow">G</option></select>',
      '<button data-sl-fmt="align-left"></button>',
      '<button data-sl-fmt="align-center"></button>',
      '<button data-sl-fmt="align-right"></button>',
      '<button data-sl-fmt="justify"></button>',
    ].join('');
    document.body.append(root);
    const ribbon = new SlideTextRibbon(root, {
      format: (f) => ed.formatText(f),
      look: () => ed.textLook(),
      refocus: () => ed.refocusText(),
      nothing: () => {},
      say: () => {},
      box: (c) => ed.setTextBox(c),
      boxLook: () => ed.textBoxLook(),
    });
    ethanol(doc);
    ed.selectAll();
    ribbon.refresh();
    for (const id of ['align-left', 'align-center', 'align-right', 'justify']) {
      const b = root.querySelector<HTMLButtonElement>(`[data-sl-fmt="${id}"]`)!;
      expect(b.classList.contains('on'), id).toBe(false);
      expect(b.getAttribute('aria-pressed'), id).toBe('false');
    }
  });
});

describe('the space before and after paragraphs of what is picked', () => {
  it('is that of every text box and shape picked, null where they differ', () => {
    const { doc, ed } = setup();
    const add = (y: number, spaceBefore: number) => doc.edit('Text', () => doc.addCaption({ x: 100, y, runs: [{ text: 'one\ntwo' }], justify: 'left', paras: [{ spaceBefore }, { spaceBefore }] }).id);
    const a = add(100, 6), b = add(200, 6), c = add(300, 2);
    const shape = doc.edit('Shape', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 200, y1: 100, x2: 300, y2: 150, text: { runs: [{ text: 'one\ntwo' }], paras: [{ spaceBefore: 6 }, {}] } } as Parameters<Doc['addShape']>[0]).id);
    const look = (caps: number[], shapes: number[] = []) => { ed.sel.captions = new Set(caps); ed.sel.shapes = new Set(shapes); return ed.textLook()?.before; };
    expect([look([a, b]), look([a, c]), look([], [shape]), look([a], [shape])]).toEqual([6, null, null, null]);
  });
});
