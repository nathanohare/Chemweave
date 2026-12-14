// @vitest-environment jsdom
//
// Canvas editor mediums (coordinators #1237): with nothing selected, whole-drawing commands leave a
// structure hidden in the Selection Pane (a ChemDraw object from PowerPoint hidden there) as it is:
// Clean Up, Clean Up Reaction, Arrange, the focal marks, smart-guide stops, Show Terminal Methyls and CH₃ or Me.

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import * as visible from '../src/live/visible';
import * as reaction from '../src/chem/reaction';

window.requestAnimationFrame = () => 0;
// (a canvas that measures text: 5 px a character, as tests/review-batch04-editor.test.ts)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const PROG = 'ChemDraw.Document.6.0';
let lastEditor: Editor | null = null;
afterEach(() => { if (lastEditor) lastEditor.paused = true; });

function setup(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  lastEditor = ed;
  ed.setTool('select');
  return ed;
}

/** A zigzag propane at (x, y); `hidden`: part of a ChemDraw object hidden in the Selection Pane. */
function propane(doc: Doc, x: number, y: number, hidden: boolean): number[] {
  const L = doc.style.bondLength;
  const ids: number[] = [];
  doc.edit('Draw', () => {
    const ole = hidden ? { ole: { id: 1, prog: PROG, hidden: true } } : {};
    const a = doc.addAtom(x, y), b = doc.addAtom(x + L * 0.87, y - L / 2), c = doc.addAtom(x + L * 1.74, y);
    doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
    ids.push(a.id, b.id, c.id);
    if (hidden) for (const id of ids) doc.updateAtom(id, ole);
  });
  return ids;
}

describe('whole-drawing commands and a hidden ChemDraw object', () => {
  it('leave the hidden structure out of the structures they work on', async () => {
    const doc = new Doc();
    const hid = propane(doc, 100, 100, true);
    const shown = propane(doc, 400, 100, false);
    expect(visible.shownFragments(doc).map((f) => [...f].sort())).toEqual([shown.slice().sort()]);
    const ed = setup(doc);
    expect(ed.cleanUpTargets().map((f) => [...f].sort())).toEqual([shown.slice().sort()]);
    // (smart guides: a moved structure lines up with the shown one only)
    const targets = (ed as unknown as { guideTargets(): { box: { x1: number } }[] }).guideTargets();
    const hiddenBox = Math.min(...hid.map((id) => doc.atoms.get(id)!.x));
    expect(targets.some((t) => t.box.x1 <= hiddenBox + 1 && t.box.x1 >= hiddenBox - 30)).toBe(false);
    expect(targets.length).toBeGreaterThan(0);
  });

  it('Show Terminal Methyls with nothing selected writes out the shown structure\'s chain ends only', () => {
    const doc = new Doc();
    const hid = propane(doc, 100, 100, true);
    const shown = propane(doc, 400, 100, false);
    const ed = setup(doc);
    ed.toggleChainEnds();
    const out = (id: number) => !!doc.atoms.get(id)!.showCarbon || !!doc.atoms.get(id)!.label;
    expect([shown[0], shown[2]].map(out)).toEqual([true, true]);
    expect([hid[0], hid[2]].map(out)).toEqual([false, false]);
  });
});

describe('whole-drawing scheme, number and style commands and a hidden ChemDraw object', () => {
  const where = (doc: Doc, ids: number[]) => ids.map((id) => { const a = doc.atoms.get(id)!; return [a.x, a.y, a.label ?? '', !!a.showCarbon]; });

  it('Clean Up of a drawing with a reaction arrow, and the scheme it reads, leave the hidden structure where it is', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    propane(doc, 0, 0, false);
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 2.4 * L, y: 6 }, head: { x: 5 * L, y: 6 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
    const hid = propane(doc, 6 * L, 30, true);
    expect(reaction.schemeItems(doc, reaction.plainMeasure(doc)).filter((it) => it.atoms.length).map((it) => it.atoms.some((id) => hid.includes(id)))).toEqual([false]);
    const before = where(doc, hid);
    const ed = setup(doc);
    ed.cleanUp();
    ed.cleanUpReaction();
    expect(where(doc, hid)).toEqual(before);
  });

  it('Arrange leaves the hidden structure and the number under it where they are', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const hid = propane(doc, 0, 0, true);
    const num = doc.edit('Number', () => doc.addCaption({ x: 0.6 * L, y: 1.4 * L, runs: [{ text: '1a' }], justify: 'left' }).id);
    propane(doc, 5 * L, 40, false);
    propane(doc, 10 * L, 0, false);
    const ed = setup(doc);
    expect(ed.gridCount()).toBe(2);
    const cap = { ...doc.captions.get(num)! };
    const before = where(doc, hid);
    ed.arrangeGrid({ kind: 'column', gap: 20 });
    expect(where(doc, hid)).toEqual(before);
    expect([doc.captions.get(num)!.x, doc.captions.get(num)!.y]).toEqual([cap.x, cap.y]);
  });

  it('CH₃ or Me with nothing selected rewrites the shown structure\'s chain ends only', () => {
    const doc = new Doc();
    const hid = propane(doc, 100, 100, true);
    const shown = propane(doc, 400, 100, false);
    const ed = setup(doc);
    ed.sel.atoms = new Set([...hid, ...shown]);
    ed.toggleChainEnds();
    ed.sel.atoms = new Set();
    const hidBefore = where(doc, hid);
    const shownBefore = where(doc, shown);
    ed.setMethylStyle('CH3');
    expect(where(doc, hid)).toEqual(hidBefore);
    expect(where(doc, shown)).not.toEqual(shownBefore);
  });
});
