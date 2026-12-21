// @vitest-environment jsdom
//
// Canvas lows (coordinators #1182, from #1144, #1151, #1158 and #1174): Delete and Cut straight
// after a variable attachment is dragged, a bond Shift+clicked out of a copy, Flip Keeping
// Configuration on part of a structure placed in 3-D, saved templates' bond orders, the bent rule
// for Si, P, P⁺, S⁺ and labels with a charge or mass typed in, turned shapes' boxes, a palm by the pen,
// electron-pushing arrows' swing, Shift-drag branches, and diagram items' signs and salts.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { copiedIds } from '../src/io/extract-drawing';
import { parseOwnTemplates } from '../src/chem/templates';
import { labelElement, linearDir, linearOrders, lonePairBent, sproutDir } from '../src/chem/chemgeom';
import { cleanUpOptions } from '../src/chem/cleanup';
import { schemeItems } from '../src/chem/reaction';
import { POINTS } from '../src/editor/arrange';
import { installPenAndTouch } from '../src/editor/touch';
import { pushArrow } from '../src/chem/mechanism';
import { arrowPoints } from '../src/objects';
import { makePin } from '../src/chem/pins';
import { applyDiagramStructures, newDiagram, putDiagram, readDiagramStructures, refitDiagramStructures, refitDiagrams, saltPartner } from '../src/design/diagrams';

// (no canvas in the test page: a context that does nothing, text five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

function editorWith(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

type Inner = {
  dragVariable(d: unknown, p: { x: number; y: number }): void;
  toggleSel(h: { kind: 'bond'; id: number }): void;
  onKey(e: KeyboardEvent): void;
  finishDraw(d: unknown, p: { x: number; y: number }): void;
};
const inner = (ed: Editor) => ed as unknown as Inner;

/** Cyclohexane centered on (200, 200), with a lone carbon at (100, 260). */
function ringAndLone() {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ring: number[] = [];
  let lone = 0;
  doc.edit('Draw', () => {
    for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
    lone = doc.addAtom(100, 260).id;
  });
  return { doc, ring, lone };
}

const dragAttachment = (doc: Doc, ed: Editor, from: { x: number; y: number }) => {
  const drag = { start: from, last: { x: 200, y: 200 } };
  doc.edit('Add Variable Attachment', () => inner(ed).dragVariable(drag, { x: 200, y: 200 }));
  const pt = [...doc.atoms.values()].find((a) => a.variable)!;
  return { pt, bond: doc.adj.get(pt.id)![0] };
};

describe('straight after a variable attachment is dragged from an atom', () => {
  it('Delete with the pointer on the new bond takes the attachment, not the atom it was dragged from', () => {
    const { doc, lone } = ringAndLone();
    const ed = editorWith(doc);
    const { bond } = dragAttachment(doc, ed, { x: 100, y: 260 });
    ed.paused = false;
    // (the pointer on the new bond, as it is at the end of the drag)
    ed.setKeyHot({ kind: 'bond', id: bond });
    inner(ed).onKey(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    expect(doc.atoms.has(lone)).toBe(true);
    expect([...doc.atoms.values()].some((a) => a.variable)).toBe(false);
  });

  it('Cut copies no atom it leaves in the drawing but the ring its point stands for', () => {
    const { doc, ring, lone } = ringAndLone();
    const ed = editorWith(doc);
    const { pt } = dragAttachment(doc, ed, { x: 100, y: 260 });
    // (what Cut copies, then what it deletes: the attachment, and never the atom it came from)
    const { took } = ed.cutTargets();
    const ids = copiedIds(doc, { ...took, leftOut: ed.leftOutOf(took) });
    ed.selectWithNotes(took, ed.selectionNotes());
    ed.deleteSelection({ asIs: true, whole: true });
    expect(ids.atoms.has(pt.id)).toBe(true);
    expect(ids.atoms.has(lone)).toBe(false);
    expect(doc.atoms.has(lone)).toBe(true);
    expect(doc.atoms.has(pt.id)).toBe(false);
    // (the point is copied with the ring it stands for, as Copy takes it; the ring stays)
    for (const id of [...ids.atoms]) if (id !== pt.id) expect(ring).toContain(id);
  });

  it('Delete with a ring and its middle selected and the pointer on the middle\'s bond takes only that bond, as before', () => {
    // (a ferrocene-like η⁵ bond: a metal bonded to the middle of a ring, the ring and its middle selected)
    const { doc, ring } = ringAndLone();
    const { mid, fe, bond } = doc.edit('Draw', () => {
      const at = doc.centreOf({ multi: ring })!;
      const mid = doc.addAtom(at.x, at.y, 0, { multi: ring.slice() }).id;
      const fe = doc.addAtom(at.x, at.y + 40, 26).id;
      return { mid, fe, bond: doc.addBond(mid, fe, 1).id };
    });
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set([...ring, mid]), bonds: new Set([...doc.bonds.values()].filter((b) => ring.includes(b.a1) && ring.includes(b.a2)).map((b) => b.id)), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.paused = false;
    ed.setKeyHot({ kind: 'bond', id: bond });
    inner(ed).onKey(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    expect(doc.bonds.has(bond)).toBe(false);
    expect(ring.every((id) => doc.atoms.has(id))).toBe(true);
    expect(doc.atoms.has(fe)).toBe(true);
  });
});

describe('a bond Shift+clicked out of the selection', () => {
  it('is left off the clipboard by Copy and Cut, as Delete leaves it in the drawing', () => {
    const { doc, ring } = ringAndLone();
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set(ring), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    // (both its atoms stay selected, through their other ring bonds)
    const out = doc.bondBetween(ring[0], ring[1])!.id;
    inner(ed).toggleSel({ kind: 'bond', id: out });
    expect(ed.sel.atoms.has(ring[0]) && ed.sel.atoms.has(ring[1])).toBe(true);
    const ids = copiedIds(doc, ed.copySelection());
    expect(ids.bonds.has(out)).toBe(false);
    expect(ids.bonds.size).toBe(5);
    expect(ids.atoms.size).toBe(6);
  });

  it('is copied when an atom of it is picked on its own, so Delete takes it with that atom', () => {
    const { doc, ring } = ringAndLone();
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set(ring), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    const out = doc.bondBetween(ring[0], ring[1])!.id;
    inner(ed).toggleSel({ kind: 'bond', id: out });
    // (C1 Shift+clicked off and on again: picked on its own, so Delete takes it, and the bond with it)
    inner(ed).toggleSel({ kind: 'atom', id: ring[0] } as never);
    inner(ed).toggleSel({ kind: 'atom', id: ring[0] } as never);
    expect(ed.sel.atoms.has(ring[0])).toBe(true);
    const ids = copiedIds(doc, ed.copySelection());
    ed.deleteSelection();
    expect(doc.bonds.has(out)).toBe(false);
    expect(ids.bonds.has(out)).toBe(true);
  });

  it('is left out of Ctrl+arrow\'s Reaction Step copy', () => {
    const { doc, ring } = ringAndLone();
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set(ring), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    inner(ed).toggleSel({ kind: 'bond', id: doc.bondBetween(ring[0], ring[1])!.id });
    const before = doc.bonds.size;
    expect(ed.reactionStep('right')).toBe(true);
    expect(doc.bonds.size - before).toBe(5);
  });

  it('is left out of a Ctrl+drag copy, with or without text tied to the structure', () => {
    for (const tied of [false, true]) {
      const { doc, ring } = ringAndLone();
      if (tied) doc.edit('t', () => doc.addCaption({ x: 200, y: 240, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [ring[0]], side: 'below', gap: 5, shift: 0, role: 'label' } }));
      const ed = editorWith(doc);
      const overlay = ed.r.overlay;
      overlay.setPointerCapture = () => {};
      ed.setTool('select');
      ed.sel = { atoms: new Set(ring), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
      inner(ed).toggleSel({ kind: 'bond', id: doc.bondBetween(ring[0], ring[1])!.id });
      const was = { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: doc.captions.size };
      const from = ed.r.toScreen(doc.atoms.get(ring[3])!);
      const send = (type: string, dx: number, buttons: number) => overlay.dispatchEvent(new PointerEvent(type, { clientX: from.x + dx, clientY: from.y, button: 0, buttons, bubbles: true, ctrlKey: true }));
      send('pointermove', 0, 0);
      send('pointerdown', 0, 1);
      for (const dx of [20, 100, 200]) send('pointermove', dx, 1);
      send('pointerup', 200, 0);
      expect([...doc.atoms.keys()].filter((id) => !was.atoms.has(id)).length).toBe(6);
      expect([...doc.bonds.keys()].filter((id) => !was.bonds.has(id)).length).toBe(5);
      expect(doc.captions.size - was.captions).toBe(tied ? 1 : 0);
      ed.r.overlay.parentElement?.remove();
    }
  });

  it('Cut copies just what its delete takes: not the bond, which stays', () => {
    const { doc, ring } = ringAndLone();
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set(ring), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    const out = doc.bondBetween(ring[0], ring[1])!.id;
    inner(ed).toggleSel({ kind: 'bond', id: out });
    // (as Cut in main.ts takes it: cutTargets, with the bonds Delete leaves, leftOutOf)
    const { took } = ed.cutTargets();
    const ids = copiedIds(doc, { ...took, leftOut: ed.leftOutOf(took) });
    ed.selectWithNotes(took, ed.selectionNotes());
    ed.deleteSelection({ asIs: true, whole: true });
    expect(ids.bonds.has(out)).toBe(false);
    expect(doc.bonds.has(out)).toBe(true);
    for (const id of ids.bonds) expect(doc.bonds.has(id)).toBe(false);
  });
});

describe('Flip, Keeping Configuration on part of a structure placed in 3-D', () => {
  it('mirrors the selected atoms about their own middle depth, so they stay on their side of the page', () => {
    const doc = new Doc();
    // a chain of three atoms with 3-D places, the last two selected, and one more with a depth
    const ids = doc.edit('b', () => {
      const a = doc.addAtom(100, 100, 6, { xyz: [100, 100, 0] }).id;
      const b = doc.addAtom(114, 100, 6, { xyz: [114, 100, 10] }).id;
      const c = doc.addAtom(128, 100, 6, { xyz: [128, 100, 14] }).id;
      doc.addBond(a, b, 1);
      doc.addBond(b, c, 1);
      return [a, b, c];
    });
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set([ids[1], ids[2]]), bonds: new Set([doc.bondBetween(ids[1], ids[2])!.id]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.flip('h', true);
    const z = (id: number) => doc.atoms.get(id)!.xyz![2];
    // turned over about their own middle depth, 12: the two swap depths, and stay in front of the page
    expect(z(ids[1])).toBeCloseTo(14, 6);
    expect(z(ids[2])).toBeCloseTo(10, 6);
    expect(z(ids[0])).toBe(0);
  });

  it('does the same for atoms drawn with a depth', () => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const a = doc.addAtom(100, 100, 6, { depth: 0 }).id;
      const b = doc.addAtom(114, 100, 6, { depth: -10 }).id;
      const c = doc.addAtom(128, 100, 6, { depth: -14 }).id;
      doc.addBond(a, b, 1);
      doc.addBond(b, c, 1);
      return [a, b, c];
    });
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set([ids[1], ids[2]]), bonds: new Set([doc.bondBetween(ids[1], ids[2])!.id]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.flip('h', true);
    expect(doc.atoms.get(ids[1])!.depth).toBeCloseTo(-14, 6);
    expect(doc.atoms.get(ids[2])!.depth).toBeCloseTo(-10, 6);
  });

  const chain = (depths: (number | undefined)[]) => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const ids = depths.map((d, i) => doc.addAtom(100 + 14 * i, 100, 6, d === undefined ? {} : { depth: d }).id);
      for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], 1);
      return ids;
    });
    const ed = editorWith(doc);
    const flip = (picked: number[]) => {
      ed.sel = { atoms: new Set(picked), bonds: new Set([...doc.bonds.values()].filter((b) => picked.includes(b.a1) && picked.includes(b.a2)).map((b) => b.id)), captions: new Set(), arrows: new Set(), shapes: new Set() };
      ed.flip('h', true);
    };
    const z = (id: number) => 0 - (doc.atoms.get(id)!.depth ?? 0);
    return { ids, flip, z };
  };

  it('turns a whole structure with a flat atom over through the page, the flat atom staying in it', () => {
    // a flat atom bonded to two drawn 10 and 14 in front: turned over whole, they go behind it
    const { ids, flip, z } = chain([undefined, -10, -14]);
    flip(ids);
    expect(z(ids[0])).toBe(0);
    expect(z(ids[1])).toBeCloseTo(-10, 6);
    expect(z(ids[2])).toBeCloseTo(-14, 6);
  });

  it('counts a flat atom of the part turned over at the page, and moves it with the rest', () => {
    // the part's atoms at z 0, 10 and 14 (middle 8), beside a flat atom that stays
    const { ids, flip, z } = chain([undefined, undefined, -10, -14]);
    flip(ids.slice(1));
    expect(z(ids[0])).toBe(0);
    expect(z(ids[1])).toBeCloseTo(16, 6);
    expect(z(ids[2])).toBeCloseTo(6, 6);
    expect(z(ids[3])).toBeCloseTo(2, 6);
  });

  it('counts a depth that is not a number at the page, not making every depth 0', () => {
    const { ids, flip, z } = chain([0, Number.NaN, -14]);
    flip(ids.slice(1));
    expect(z(ids[1])).toBeCloseTo(14, 6);
    expect(z(ids[2])).toBeCloseTo(0, 6);
  });
});

describe('own templates read from the settings file', () => {
  it('leave out a template with a bond order or look the drawing does not have', () => {
    const t = { id: 'own-x', name: 'Mine', atoms: [[0, 0, 'C'], [14, 0, 'C']], bonds: [[0, 1, 1]] };
    expect(parseOwnTemplates([t])).toHaveLength(1);
    expect(parseOwnTemplates([{ ...t, bonds: [[0, 1, 7]] }])).toHaveLength(0);
    expect(parseOwnTemplates([{ ...t, bonds: [[0, 1, -1]] }])).toHaveLength(0);
    expect(parseOwnTemplates([{ ...t, bonds: [[0, 1, 1, 'sparkly']] }])).toHaveLength(0);
  });
});

describe('the bent rule for an atom with two double bonds', () => {
  it('the bond tool straightens an atom with two double bonds as VSEPR has it: CO₂, CS₂, allene, azide and SiO₂ straight; SO₂ and SeO₂ bent', () => {
    // VSEPR (an AX2 centre is linear, AX2E bent): Housecroft and Sharpe, Inorganic Chemistry, 5th
    // ed. (2018), ch. 2; geometries in the NIST CCCBDB (cccbdb.nist.gov), experimental: CO2 and CS2
    // linear, SiO2 linear, SO2 bent (119.3°), SeO2 bent (113.8°); allene's middle C linear (C=C=C
    // 180°), as the azide ion's middle N (N=N⁺=N⁻) is. Z: C 6, N 7, Si 14, S 16, Se 34.
    expect(linearOrders(6, [2, 2], 0)).toBe(true);
    expect(linearOrders(7, [2, 2], 1)).toBe(true);
    expect(linearOrders(14, [2, 2], 0)).toBe(true);
    expect(linearOrders(16, [2, 2], 0)).toBe(false);
    expect(linearOrders(34, [2, 2], 0)).toBe(false);
    // P⁺ and S²⁺ have silicon's four valence electrons, all in the two double bonds: straight too
    expect(linearOrders(15, [2, 2], 1)).toBe(true);
    expect(linearOrders(16, [2, 2], 2)).toBe(true);
    // (and Clean Up's rule, lonePairBent, says the same of each)
    expect([lonePairBent(6, 0), lonePairBent(7, 1), lonePairBent(14, 0), lonePairBent(16, 0), lonePairBent(34, 0)]).toEqual([false, false, false, true, true]);
  });

  it('the bond tool leaves a neutral P, As or Sb, and S⁺, room for a third bond: a second double bond goes on at 120°', () => {
    // VSEPR: five valence electrons, four of them in the two double bonds, leave one for a third bond, an
    // AX3 centre, trigonal planar at 120° (Housecroft and Sharpe, Inorganic Chemistry, 5th ed. (2018),
    // ch. 2). Z: P 15, As 33, Sb 51, S 16.
    for (const [z, charge] of [[15, 0], [33, 0], [51, 0], [16, 1]] as const) {
      expect(linearOrders(z, [2, 2], charge)).toBe(false);
      const doc = new Doc();
      const p = doc.edit('b', () => {
        const o = doc.addAtom(100, 100, 8).id, p = doc.addAtom(114, 100, z, charge ? { charge } : {}).id;
        doc.addBond(o, p, 2);
        return p;
      });
      expect(linearDir(doc, p, 2)).toBeNull();
      const d = sproutDir(doc, p, 2);
      // (from the first O, which lies straight to the left)
      expect(Math.acos(-d.x / Math.hypot(d.x, d.y)) * 180 / Math.PI).toBeCloseTo(120, 3);
    }
  });

  it('Clean Up draws a neutral P, As or Sb, and S⁺, with two double bonds at 120°, and P⁺ straight', () => {
    // (AX3 with the third bond still to be drawn, and AX2: Housecroft and Sharpe, as above)
    for (const [z, charge, want] of [[15, 0, 120], [33, 0, 120], [51, 0, 120], [16, 1, 120], [15, 1, 180]] as const) {
      const doc = new Doc();
      const ids = doc.edit('b', () => {
        const p = doc.addAtom(114, 100, z, charge ? { charge } : {}).id;
        const o1 = doc.addAtom(100, 100, 8).id, o2 = doc.addAtom(125, 108, 8).id;
        doc.addBond(o1, p, 2);
        doc.addBond(p, o2, 2);
        return [p, o1, o2];
      });
      const [best] = cleanUpOptions(doc, new Set(ids));
      const [p, a, b] = ids.map((id) => best.pos.get(id)!);
      const cos = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (Math.hypot(a.x - p.x, a.y - p.y) * Math.hypot(b.x - p.x, b.y - p.y));
      expect(Math.acos(Math.max(-1, cos)) * 180 / Math.PI).toBeCloseTo(want, 0);
    }
  });

  it('reads a charge typed into the label: an O=P+ straightens for a second double bond', () => {
    const doc = new Doc();
    const s = doc.edit('b', () => {
      const o = doc.addAtom(100, 100, 8).id;
      const s = doc.addAtom(114, 100, 15, { label: 'P+' }).id;
      doc.addBond(o, s, 2);
      return s;
    });
    const d = linearDir(doc, s, 2);
    expect(d).not.toBeNull();
    expect(d!.x).toBeCloseTo(1, 6);
  });

  it('Clean Up keeps O=S=O bent with a mass number typed into the label', () => {
    // SO2 is bent, O–S–O about 119° (NIST CCCBDB, sulfur dioxide experimental geometry)
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const s = doc.addAtom(114, 100, 16, { label: '³⁴S' }).id;
      const o1 = doc.addAtom(100, 100, 8).id, o2 = doc.addAtom(128, 100, 8).id;
      doc.addBond(o1, s, 2);
      doc.addBond(s, o2, 2);
      return [s, o1, o2];
    });
    const [best] = cleanUpOptions(doc, new Set(ids));
    const [p, a, b] = ids.map((id) => best.pos.get(id)!);
    const ang = Math.acos(((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (Math.hypot(a.x - p.x, a.y - p.y) * Math.hypot(b.x - p.x, b.y - p.y))) * 180 / Math.PI;
    // (drawn at the 120° of a trigonal centre, as near 119° as the page's angles go)
    expect(Math.abs(ang - 119)).toBeLessThan(2);
  });

  it('reads a charge from a label only as digits then one sign, or a sign alone', () => {
    // (S2, O2, N3: a count, a group of atoms, not one atom; S+-: no charge)
    expect(labelElement({ z: 16, label: 'S2' })).toBeNull();
    expect(labelElement({ z: 8, label: 'O2' })).toBeNull();
    expect(labelElement({ z: 7, label: 'N3' })).toBeNull();
    expect(labelElement({ z: 16, label: 'S+-' })).toBeNull();
    // (S2²⁻, the disulfide ion written whole: a count, then a charge)
    expect(labelElement({ z: 16, label: 'S2²⁻' })).toBeNull();
    expect(labelElement({ z: 8, label: 'O2²⁻' })).toBeNull();
    expect(labelElement({ z: 16, label: 'S²⁻' })).toEqual({ z: 16, charge: -2 });
    expect(labelElement({ z: 16, label: 'S+' })).toEqual({ z: 16, charge: 1 });
    expect(labelElement({ z: 16, label: 'S2+' })).toEqual({ z: 16, charge: 2 });
    expect(labelElement({ z: 16, label: 'S⁻' })).toEqual({ z: 16, charge: -1 });
    expect(labelElement({ z: 16, label: '³⁴S' })).toEqual({ z: 16, charge: 0 });
  });
});

describe('a turned picture in a reaction scheme', () => {
  it('takes up the room its turned box does', () => {
    const doc = new Doc();
    doc.edit('p', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 100, y2: 20, rot: 90 }));
    const [it] = schemeItems(doc, POINTS);
    expect(it.box.y2 - it.box.y1).toBeCloseTo(100, 6);
    expect(it.box.x2 - it.box.x1).toBeCloseTo(20, 6);
  });
});

describe('a palm and the pen', () => {
  const setUp = () => {
    const el = document.createElement('div');
    document.body.append(el);
    let abandoned = 0;
    const view = { ox: 0, oy: 0, scale: 1 };
    installPenAndTouch({ overlay: el, view, requestScene: () => {}, abandonPress: () => { abandoned++; } });
    const reached: string[] = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) el.addEventListener(t, (e) => reached.push(`${t}:${(e as PointerEvent).pointerType}`));
    const ev = (type: string, id: number, kind: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    return { el, view, reached, ev, abandoned: () => abandoned };
  };

  it('a palm given to the editor is taken back when the pen only hovers', () => {
    const { el, reached, ev, abandoned } = setUp();
    ev('pointerdown', 1, 'touch', 100); // the palm, before any pen: given to the editor
    ev('pointermove', 2, 'pen', 300); // the pen hovering over the drawing
    reached.length = 0;
    ev('pointermove', 1, 'touch', 110);
    ev('pointerup', 1, 'touch', 110);
    expect(abandoned()).toBe(1);
    expect(reached).toEqual([]);
    el.remove();
  });

  it('two contacts of a palm while the pen draws start no pinch', () => {
    const { el, view, ev } = setUp();
    ev('pointerdown', 9, 'pen', 300);
    ev('pointerdown', 1, 'touch', 100);
    ev('pointerdown', 2, 'touch', 140);
    ev('pointermove', 1, 'touch', 60);
    ev('pointermove', 2, 'touch', 200);
    expect(view.scale).toBe(1);
    expect(view.ox).toBe(0);
    el.remove();
  });

  it('a finger down as the pen lands stays a palm, and starts no pinch with a finger after the pen lifts', () => {
    const { el, view, ev } = setUp();
    ev('pointerdown', 9, 'pen', 300);
    ev('pointerup', 9, 'pen', 300);
    ev('pointerdown', 1, 'touch', 100); // a finger, panning, after the pen was seen
    ev('pointerdown', 9, 'pen', 300);
    ev('pointerup', 9, 'pen', 300);
    ev('pointerdown', 2, 'touch', 140);
    ev('pointermove', 1, 'touch', 60);
    ev('pointermove', 2, 'touch', 200);
    expect(view.scale).toBe(1);
    el.remove();
  });

  it('a pan or a pinch already going stops when the pen comes to hover', () => {
    for (const fingers of [1, 2]) {
      const { el, view, ev } = setUp();
      ev('pointerdown', 9, 'pen', 300);
      ev('pointerup', 9, 'pen', 300);
      ev('pointerdown', 1, 'touch', 100);
      if (fingers === 2) ev('pointerdown', 2, 'touch', 140);
      ev('pointermove', 1, 'touch', 90);
      const was = { ...view };
      expect(was.ox).not.toBe(0);
      ev('pointermove', 9, 'pen', 300); // hovering
      ev('pointermove', 1, 'touch', 40);
      if (fingers === 2) ev('pointermove', 2, 'touch', 220);
      expect(view).toEqual(was);
      el.remove();
    }
  });

  it('a palm taken back as the pen hovers starts no pinch with a finger after the pen has gone', () => {
    const { el, view, ev } = setUp();
    ev('pointerdown', 1, 'touch', 100); // the palm, given to the editor
    ev('pointermove', 9, 'pen', 300);
    ev('pointerleave', 9, 'pen', 300);
    ev('pointerdown', 2, 'touch', 140);
    ev('pointermove', 1, 'touch', 60);
    expect(view).toEqual({ ox: 0, oy: 0, scale: 1 });
    // (the finger pans on its own, the palm left out)
    ev('pointermove', 2, 'touch', 170);
    expect(view).toEqual({ ox: 30, oy: 0, scale: 1 });
    el.remove();
  });

  it('a pen whose lift never came is up once its capture is lost, or the window is put away', () => {
    for (const end of ['capture', 'blur'] as const) {
      const { el, view, ev } = setUp();
      ev('pointerdown', 9, 'pen', 300);
      if (end === 'capture') el.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 9, pointerType: 'pen', bubbles: true }));
      else window.dispatchEvent(new Event('blur'));
      // (a finger then pans, as with the pen up)
      ev('pointerdown', 1, 'touch', 100);
      ev('pointermove', 1, 'touch', 130);
      expect(view.ox).toBe(30);
      el.remove();
    }
  });
});

describe('an electron-pushing arrow whose pointer swung out', () => {
  it('bends to the side the path is on from its own line, its tail to what it points at', () => {
    const doc = new Doc();
    const { bond, far } = doc.edit('b', () => {
      const a = doc.addAtom(100, 100, 6).id, b = doc.addAtom(114, 100, 6).id;
      const bond = doc.addBond(a, b, 2).id;
      const far = doc.addAtom(107, 160, 8).id;
      return { bond, far };
    });
    const from = { kind: 'bond' as const, id: bond }, to = { kind: 'atom' as const, id: far };
    const bulge = (r: NonNullable<ReturnType<typeof pushArrow>>) => {
      const pts = arrowPoints({ tail: r.tail, head: r.head, sweep: r.sweep, ...(r.bez ? { bez: r.bez } : {}) });
      const n = { x: -(r.head.y - r.tail.y), y: r.head.x - r.tail.x };
      let most = 0;
      for (const q of pts) { const o = (q.x - r.tail.x) * n.x + (q.y - r.tail.y) * n.y; if (Math.abs(o) > Math.abs(most)) most = o; }
      return Math.sign(most);
    };
    const usual = pushArrow(doc, POINTS, from, to)!;
    const side = bulge(usual);
    expect(side).not.toBe(0);
    // a path out to the other side of the line from the bond's middle to the O
    const other = { x: 107 + side * 30, y: 130 };
    const swung = pushArrow(doc, POINTS, from, to, { swungPath: [{ x: 107, y: 100 }, other, { x: 107, y: 160 }] })!;
    expect(bulge(swung)).toBe(-side);
  });

  it('takes where it swung to from the pointer\'s own line, so a long bond it points at does not turn it', () => {
    // a lone pair's atom at (0, 0) and a long bond from (30, 0) to (30, −36), whose middle the arrow
    // points at; the pointer pressed at the atom, swung up to (15, −12), and let go at the bond's end
    const doc = new Doc();
    const { o, bond } = doc.edit('b', () => {
      const o = doc.addAtom(0, 0, 8).id;
      const b1 = doc.addAtom(30, 0, 6).id, b2 = doc.addAtom(30, -36, 6).id;
      return { o, bond: doc.addBond(b1, b2, 1).id };
    });
    const swing = { x: 15, y: -12 };
    const r = pushArrow(doc, POINTS, { kind: 'atom', id: o }, { kind: 'bond', id: bond }, { swungPath: [{ x: 0, y: 0 }, swing, { x: 30, y: 0 }] })!;
    expect(r).not.toBeNull();
    // (the side of the arrow's own line the swing is on: the bulge is on that side, not the side of
    // the pointer's end, the point of the path farthest from that line)
    const side = Math.sign(-(r.head.y - r.tail.y) * (swing.x - r.tail.x) + (r.head.x - r.tail.x) * (swing.y - r.tail.y));
    expect(side).not.toBe(0);
    const pts = arrowPoints({ tail: r.tail, head: r.head, sweep: r.sweep, ...(r.bez ? { bez: r.bez } : {}) });
    let most = 0;
    for (const q of pts) { const v = -(r.head.y - r.tail.y) * (q.x - r.tail.x) + (r.head.x - r.tail.x) * (q.y - r.tail.y); if (Math.abs(v) > Math.abs(most)) most = v; }
    expect(Math.sign(most)).toBe(side);
  });
});

describe('a curved arrow Shift+dragged straight from an existing arrow', () => {
  it('bends the usual way, though it branches from that arrow\'s tail, away from the press', () => {
    const doc = new Doc();
    const ed = editorWith(doc);
    ed.setTool('arrow-curved');
    const r = doc.edit('a', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 100, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 }));
    // pressed at (20, 15), nearer the tail than the middle, and dragged straight to the right
    const path = Array.from({ length: 11 }, (_, i) => ({ x: 20 + 10 * i, y: 15 }));
    const p = path[path.length - 1];
    const d = { start: path[0], startScreen: path[0], hit: { kind: 'arrow', id: r.id }, button: 0, moved: true, shift: true, pressShift: true, alt: false, ctrl: false, mode: 'draw', last: p, path };
    inner(ed).finishDraw(d, p);
    const made = [...doc.arrows.values()].find((x) => x.id !== r.id)!;
    expect(made.tail).toEqual({ x: 0, y: 0 });
    expect(made.sweep).toBeGreaterThan(0);
  });
});

describe('a diagram item\'s structure', () => {
  const setUp = () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    return { doc, frame, m: { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 } };
  };

  it('takes a sign moved around its atom in the item\'s structure editor, with nothing else changed', () => {
    const { doc, frame, m } = setUp();
    let o = 0;
    doc.edit('Draw', () => {
      const c = doc.addAtom(m.x - 7, m.y, 6).id;
      o = doc.addAtom(m.x + 7, m.y, 8).id;
      doc.addBond(c, o, 1);
      doc.updateAtom(o, { charge: -1, hideCharge: true });
      const at = { x: m.x + 7, y: m.y - 8 };
      const pin = makePin(doc, 'atom', [o], at)!;
      doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: at.x - 2, y1: at.y - 2, x2: at.x + 2, y2: at.y + 2, pin });
    });
    const read = readDiagramStructures(doc, frame, POINTS);
    const item = read['2'];
    const oa = item.atoms.find((a) => a.z === 8)!;
    const sg = item.shapes[0];
    // (moved from above the O to below it, as dragging it round there does)
    const dy = 2 * (oa.y - (sg.y1 + sg.y2) / 2);
    item.shapes[0] = { ...sg, y1: sg.y1 + dy, y2: sg.y2 + dy, pin: makePin(doc, 'atom', [o], { x: (sg.x1 + sg.x2) / 2, y: (sg.y1 + sg.y2) / 2 + dy })! };
    doc.edit('Change', () => applyDiagramStructures(doc, frame, read, POINTS));
    const nowO = [...doc.atoms.values()].find((a) => a.z === 8)!;
    const nowSign = [...doc.shapes.values()].find((s) => s.symbol === 'CircleMinus')!;
    expect((nowSign.y1 + nowSign.y2) / 2).toBeGreaterThan(nowO.y);
  });

  it('takes no charged stray beside a salt that nets to 0 already', () => {
    const doc = new Doc();
    const { na, cl, br } = doc.edit('b', () => {
      const na = doc.addAtom(100, 100, 11, { label: 'Na', charge: 1 }).id;
      const cl = doc.addAtom(120, 100, 17, { label: 'Cl', charge: -1 }).id;
      const br = doc.addAtom(140, 100, 35, { label: 'Br', charge: -1 }).id;
      return { na, cl, br };
    });
    // (Na+ with Cl− are a salt; Br− is still the partner of Na+ alone)
    expect(saltPartner(doc, new Set([na]), new Set([cl]))).toBe(true);
    expect(saltPartner(doc, new Set([na]), new Set([br]))).toBe(true);
    expect(saltPartner(doc, new Set([na, cl]), new Set([br]))).toBe(false);
  });

  it('still takes a counter-ion drawn neutral with a charge pair inside it, a nitro group, beside Na+', () => {
    // (4-nitrobenzoate cut down to a nitro group drawn N⁺(=O)O⁻, its usual Lewis structure, on a
    // carboxylate whose O is drawn without its charge, beside Na⁺: sodium nitrobenzoate)
    const doc = new Doc();
    const L = doc.style.bondLength;
    const { na, anion } = doc.edit('b', () => {
      const c = doc.addAtom(100, 100, 6).id;
      const o1 = doc.addAtom(100 + L, 100, 8).id, o2 = doc.addAtom(100, 100 - L, 8).id;
      doc.addBond(c, o1, 1);
      doc.addBond(c, o2, 2);
      const c2 = doc.addAtom(100 - L, 100, 6).id;
      doc.addBond(c, c2, 1);
      const n = doc.addAtom(100 - 2 * L, 100, 7, { charge: 1 }).id;
      const on1 = doc.addAtom(100 - 3 * L, 100, 8, { charge: -1 }).id, on2 = doc.addAtom(100 - 2 * L, 100 + L, 8).id;
      doc.addBond(c2, n, 1);
      doc.addBond(n, on1, 1);
      doc.addBond(n, on2, 2);
      const na = doc.addAtom(100 + 2 * L, 100, 11, { label: 'Na', charge: 1 }).id;
      return { na, anion: new Set([c, o1, o2, c2, n, on1, on2]) };
    });
    expect(saltPartner(doc, new Set([na]), anion)).toBe(true);
  });
});
