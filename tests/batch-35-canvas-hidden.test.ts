// @vitest-environment jsdom
//
// Canvas editor mediums (coordinators #1237): with nothing selected, whole-drawing commands leave a
// structure hidden in the Selection Pane (a ChemDraw object from PowerPoint hidden there) as it is:
// Clean Up, Arrange, the focal marks, smart-guide stops, Show Terminal Methyls and its question.

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import * as visible from '../src/live/visible';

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
