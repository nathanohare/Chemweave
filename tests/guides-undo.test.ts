// @vitest-environment jsdom
//
// Each change to a canvas's guides (View ▸ Toolboxes ▸ Guides) is one step of Undo: adding one,
// Clear All Guides, the grid, ticks, snapping, color, a drag of the Transparency slider, and a
// guide dragged with the Select tool (or dropped off the drawing to remove it).

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { DEFAULT_GUIDES, guidesText, type CanvasGuides } from '../src/editor/guides';
import { buildGuidesToolbox } from '../src/ui/guides-toolbox';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

window.requestAnimationFrame = () => 0;

const cross = (x: number, y: number): CanvasGuides => ({ ...DEFAULT_GUIDES, list: [{ kind: 'cross', x, y }] });

/** The Guides toolbox on a drawing, wired as the app wires it: each change one step of Undo. */
function toolbox(doc: Doc) {
  const body = document.createElement('div');
  const tb = buildGuidesToolbox(body, false, {
    get: () => doc.guides,
    set: (g, label) => doc.edit(label, () => doc.setGuides(g)),
    preview: (g) => { doc.guides = g; },
    centre: () => ({ x: 200, y: 100 }),
    units: () => 'in',
  });
  const btn = (title: string) => body.querySelector<HTMLButtonElement>(`.gt-btn[title^="${title}"]`)!;
  return { body, tb, btn };
}

describe('guide changes are undone one step at a time', () => {
  it('in the drawing itself: undo and redo put the guides back, and no change makes no step', () => {
    const doc = new Doc();
    doc.edit('Add Crosshair', () => doc.setGuides(cross(72, 36)));
    expect(doc.undoLabel).toBe('Add Crosshair');
    doc.undo();
    expect(doc.guides).toBeNull();
    doc.redo();
    expect(doc.guides?.list).toEqual([{ kind: 'cross', x: 72, y: 36 }]);
    // the same guides again: nothing to undo
    doc.edit('Add Crosshair', () => doc.setGuides(cross(72, 36)));
    doc.undo();
    expect(doc.guides).toBeNull();
    expect(doc.canUndo()).toBe(false);
  });

  it('the step keeps its own copy, so a later change to the guides does not change it', () => {
    const doc = new Doc();
    const g = cross(10, 10);
    doc.edit('Add Crosshair', () => doc.setGuides(g));
    g.list[0].x = 999;
    expect(doc.guides?.list[0].x).toBe(10);
    doc.edit('Move Guide', () => doc.setGuides(cross(20, 10)));
    doc.undo();
    expect(doc.guides?.list[0].x).toBe(10);
  });

  it('Clear All Guides comes back with Ctrl+Z, without undoing the drawing', () => {
    const doc = new Doc();
    doc.edit('Add Atom', () => doc.addAtom(0, 0));
    const { btn } = toolbox(doc);
    btn('Add Horizontal Guide').click();
    btn('Add Vertical Guide').click();
    btn('Grid').click();
    expect(doc.guides?.list.length).toBe(2);
    btn('Clear All Guides').click();
    expect(doc.guides?.list).toEqual([]);
    expect(doc.undoLabel).toBe('Clear All Guides');
    doc.undo();
    expect(doc.guides?.list.map((x) => x.kind)).toEqual(['h', 'v']);
    expect(doc.guides?.grid).toBe(true);
    expect(doc.atoms.size).toBe(1);
    doc.undo();
    expect(doc.guides?.grid).toBe(false);
    doc.undo();
    expect(doc.guides?.list.map((x) => x.kind)).toEqual(['h']);
    doc.undo();
    expect(doc.guides).toBeNull();
    expect(doc.atoms.size).toBe(1);
    expect(doc.undoLabel).toBe('Add Atom');
  });

  it('tick spacing, snapping and color are each one step', () => {
    const doc = new Doc();
    const { body, btn } = toolbox(doc);
    btn('Add a crosshair').click();
    const major = body.querySelector<HTMLInputElement>('.gt-num')!;
    major.value = '2"';
    major.dispatchEvent(new Event('change'));
    expect(doc.undoLabel).toBe('Major Tick Spacing');
    [...body.querySelectorAll<HTMLButtonElement>('.gt-seg')].find((b) => b.textContent === 'Major')!.click();
    expect(doc.undoLabel).toBe('Guide Snapping');
    body.querySelector<HTMLButtonElement>('.gt-swatch[title="Red"]')!.click();
    expect(doc.guides?.color).toBe('#e53935');
    expect(doc.undoLabel).toBe('Guide Color');
    doc.undo();
    expect(doc.guides?.color).toBeUndefined();
    doc.undo();
    expect(doc.guides?.snap).toBe('both');
    doc.undo();
    expect(doc.guides?.major).toBe(72);
  });

  it('a drag of the Transparency slider is one step', () => {
    const doc = new Doc();
    const { body, btn } = toolbox(doc);
    btn('Add a crosshair').click();
    const steps = () => { let n = 0; const d = doc as unknown as { undoStack: unknown[] }; n = d.undoStack.length; return n; };
    const before = steps();
    const range = body.querySelector<HTMLInputElement>('.gt-range')!;
    for (const v of ['10', '20', '35', '50']) { range.value = v; range.dispatchEvent(new Event('input')); }
    // shown as it goes
    expect(doc.guides?.clear).toBe(0.5);
    range.dispatchEvent(new Event('change'));
    expect(steps()).toBe(before + 1);
    expect(doc.undoLabel).toBe('Guide Transparency');
    expect(doc.guides?.clear).toBe(0.5);
    doc.undo();
    expect(doc.guides?.clear).toBeUndefined();
    expect(doc.guides?.list.length).toBe(1);
    doc.redo();
    expect(doc.guides?.clear).toBe(0.5);
  });

  it('undone guides are saved as they are after the undo (CDXML round trip)', () => {
    const doc = new Doc();
    doc.edit('Add Crosshair', () => doc.setGuides(cross(144, 72)));
    doc.edit('Clear All Guides', () => doc.setGuides({ ...doc.guides!, list: [] }));
    doc.undo();
    const text = writeCdxml(doc, { name: 'g.cdxml', textMeasure: (t: string, s: number) => t.length * s * 0.5 });
    const back = readCdxml(text).doc;
    expect(guidesText(back.guides)).toBe(guidesText(doc.guides));
    expect(back.guides?.list).toEqual([{ kind: 'cross', x: 144, y: 72 }]);
  });
});

describe('a guide dragged with the Select tool', () => {
  let last: Editor | null = null;
  afterEach(() => { if (last) last.paused = true; });

  function setup() {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    const host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc();
    const r = new Renderer(scene, overlay);
    overlay.setPointerCapture = () => {};
    // (the drawing fills a window 800 by 600 on the screen)
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) });
    const ed = new Editor(doc, r, host);
    last = ed;
    ed.setTool('select');
    let told = 0;
    ed.onGuides = () => { told++; };
    const drag = (from: { x: number; y: number }, toScreen: { x: number; y: number }) => {
      const a = r.toScreen(from), b = toScreen;
      overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true }));
      overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true }));
      for (let i = 1; i <= 5; i++) {
        const x = a.x + (b.x - a.x) * i / 5, y = a.y + (b.y - a.y) * i / 5;
        overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, buttons: 1, bubbles: true }));
      }
      overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, button: 0, bubbles: true }));
    };
    return { doc, ed, r, drag, told: () => told };
  }

  it('moves as one step of Undo', () => {
    const { doc, ed, r, drag, told } = setup();
    doc.edit('Add Crosshair', () => doc.setGuides(cross(90, 90)));
    const to = r.toScreen({ x: 180, y: 162 });
    drag({ x: 90, y: 90 }, to);
    const moved = doc.guides!.list[0];
    expect(moved.x).not.toBe(90);
    expect(doc.undoLabel).toBe('Move Guide');
    ed.undo();
    expect(doc.guides?.list).toEqual([{ kind: 'cross', x: 90, y: 90 }]);
    // the Guides toolbox is told, so it shows the guides as they are now
    expect(told()).toBeGreaterThan(0);
    expect(doc.undoLabel).toBe('Add Crosshair');
    ed.redo();
    expect(doc.guides?.list).toEqual([moved]);
  });

  it('dropped off the drawing is removed, and Undo brings it back', () => {
    const { doc, ed, drag } = setup();
    doc.edit('Add Crosshair', () => doc.setGuides(cross(90, 90)));
    drag({ x: 90, y: 90 }, { x: 900, y: 300 });
    expect(doc.guides?.list).toEqual([]);
    expect(doc.undoLabel).toBe('Remove Guide');
    ed.undo();
    expect(doc.guides?.list).toEqual([{ kind: 'cross', x: 90, y: 90 }]);
  });
});
