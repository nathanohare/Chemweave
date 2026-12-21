// @vitest-environment jsdom
//
// Canvas lows (coordinators #1182, from #1144, #1151, #1158 and #1174): Delete and Cut straight
// after a variable attachment is dragged, a bond Shift+clicked out of a copy, Flip Keeping
// Configuration on part of a structure placed in 3-D, saved templates' bond orders, the bent rule
// for Si, P, S⁺ and labels with a charge or mass typed in, turned shapes' boxes, a palm by the pen,
// electron-pushing arrows' swing, Shift-drag branches, and diagram items' signs and salts.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { copiedIds } from '../src/io/extract-drawing';
import { parseOwnTemplates } from '../src/chem/templates';
import { linearDir, linearOrders, lonePairBent } from '../src/chem/chemgeom';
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

  it('Cut copies the group with the attachment it deletes', () => {
    const { doc, lone } = ringAndLone();
    const ed = editorWith(doc);
    const { bond } = dragAttachment(doc, ed, { x: 100, y: 260 });
    const ids = copiedIds(doc, ed.sel);
    expect(ids.atoms.has(lone)).toBe(true);
    expect(ids.bonds.has(bond)).toBe(true);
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

  it('Cut and Copy in main.ts take the selection as Copy takes it', async () => {
    const src = (await import('node:fs')).readFileSync('src/main.ts', 'utf8');
    const copy = src.slice(src.indexOf('function copy(): Promise<void>'), src.indexOf('async function cut('));
    expect(copy).toMatch(/editor\.copySelection\(\)/);
    const cut = src.slice(src.indexOf('async function cut('), src.indexOf('function paste('));
    expect(cut).toMatch(/leftOut/);
  });
});

describe('Flip, Keeping Configuration on part of a structure placed in 3-D', () => {
  it('keeps the selected atoms at their depth beside the atoms bonded to them that stay', () => {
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
    // turned over about their own middle depth, 12: the two swap depths, and stay 10 to 14 in front of the first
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
  it('the bond tool straightens what Clean Up draws straight: Si, P and S⁺ as well as C and N', () => {
    // (no source needed: the two rules are checked to agree, not a chemistry answer; Si is element
    // 14, P 15, S 16, as in the IUPAC periodic table)
    for (const [z, q] of [[6, 0], [7, 0], [14, 0], [15, 0], [16, 1], [16, 0], [34, 0], [7, -1]] as const) {
      expect(linearOrders(z, [2, 2], q)).toBe(!lonePairBent(z, q));
    }
  });

  it('reads a charge typed into the label: an O=S+ straightens for a second double bond', () => {
    const doc = new Doc();
    const s = doc.edit('b', () => {
      const o = doc.addAtom(100, 100, 8).id;
      const s = doc.addAtom(114, 100, 16, { label: 'S+' }).id;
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
    expect(ang).toBeLessThan(170);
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

  it('is worked out with one search for each drawing of it (editor.ts pushFor)', async () => {
    const src = (await import('node:fs')).readFileSync('src/editor/editor.ts', 'utf8');
    const start = src.indexOf('  private pushFor(');
    const body = src.slice(start, src.indexOf('\n  }\n', start));
    expect(body.split('pushArrow(').length - 1).toBe(1);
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

  it('takes a sign moved round its atom in the item\'s structure editor, with nothing else changed', () => {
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
});
