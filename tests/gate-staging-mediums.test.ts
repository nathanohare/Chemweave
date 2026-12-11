// @vitest-environment jsdom
//
// Staging fixes from the outside reviews of #1089, #1090 and #1094 (coordinators #1131-#1133):
// the medium items.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { makePin } from '../src/chem/pins';
import { fitPasted } from '../src/io/fit-drawing';
import { ACS_1996 } from '../src/style';
import { joinAtoms } from '../src/chem/join';
import { toMolfile } from '../src/chem/molfile';
import { freePlacement, parseOwnTemplates, placeTemplate, templateFromAtoms } from '../src/chem/templates';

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

/** Cyclohexane centered on (200, 200), with an ethyl chain off to the left. */
function ringAndChain() {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ring: number[] = [];
  let from = 0, tail = 0;
  doc.edit('Draw', () => {
    for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
    from = doc.addAtom(100, 200).id;
    tail = doc.addAtom(100 - L, 200).id;
    doc.addBond(tail, from, 1);
  });
  return { doc, ring, from, tail };
}

describe('Delete straight after a variable attachment is dragged (#1131, from #1089)', () => {
  it('removes the new attachment, not the atom it was dragged from', () => {
    const { doc, from, tail } = ringAndChain();
    const ed = editorWith(doc);
    const drag = { start: { x: 100, y: 200 }, last: { x: 200, y: 200 } };
    doc.edit('Add Variable Attachment', () => (ed as unknown as { dragVariable(d: unknown, p: { x: number; y: number }): void }).dragVariable(drag, { x: 200, y: 200 }));
    expect([...doc.atoms.values()].some((a) => a.variable)).toBe(true);
    ed.deleteSelection();
    expect(doc.atoms.has(from)).toBe(true);
    expect(doc.bondBetween(tail, from)).toBeTruthy();
    expect([...doc.atoms.values()].some((a) => a.variable)).toBe(false);
  });
  it('keeps an isolated carbon it was dragged from', () => {
    const { doc, tail } = ringAndChain();
    const lone = doc.edit('Lone', () => doc.addAtom(100, 260).id);
    const ed = editorWith(doc);
    const drag = { start: { x: 100, y: 260 }, last: { x: 200, y: 200 } };
    doc.edit('Add Variable Attachment', () => (ed as unknown as { dragVariable(d: unknown, p: { x: number; y: number }): void }).dragVariable(drag, { x: 200, y: 200 }));
    expect(doc.degree(lone)).toBe(1);
    ed.deleteSelection();
    expect(doc.atoms.has(lone)).toBe(true);
    expect(doc.atoms.has(tail)).toBe(true);
    expect([...doc.atoms.values()].some((a) => a.variable)).toBe(false);
  });
});

describe('saved templates keep their variable attachments (#1132, from #1090)', () => {
  /** Benzene, with groups on a variable point over `on` (its own ring set or not). */
  const drawn = (groups: number, on: number[] | 'ring', ringOf: boolean) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    const group: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 2 : 1);
      const multi = on === 'ring' ? ring.slice() : on.map((k) => ring[k]);
      const at = doc.centreOf({ multi, ...(ringOf ? { ringOf: ring } : {}) })!;
      const pt = doc.addAtom(at.x, at.y, 0, { multi, ...(ringOf ? { ringOf: ring.slice() } : {}), variable: true });
      for (let g = 0; g < groups; g++) {
        const a = doc.addAtom(at.x + 3 * L, at.y + g * L, 17);
        doc.updateAtom(a.id, { label: 'Cl' });
        group.push(a.id);
        doc.addBond(a.id, pt.id, 1);
      }
    });
    return { doc, ring, group };
  };
  /** Saved (as the settings file keeps it) and placed again in a new drawing. */
  const roundTrip = (doc: Doc) => {
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Mine', 'own-1')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    expect(back).toBeDefined();
    const out = new Doc();
    out.edit('Place', () => placeTemplate(out, back, freePlacement({ x: 300, y: 300 }, out.style.bondLength)));
    return { out, t: back };
  };
  const points = (d: Doc) => [...d.atoms.values()].filter((a) => a.variable);

  it('keeps a point on two ring atoms with no ring of its own (as a file gives it)', () => {
    const { doc } = drawn(1, [0, 1], false);
    const { out, t } = roundTrip(doc);
    expect(t.variable).toHaveLength(1);
    const [pt] = points(out);
    expect(pt.multi).toHaveLength(2);
    expect(pt.ringOf).toBeUndefined();
  });

  it('keeps two groups on one point as one point', () => {
    const { doc } = drawn(2, 'ring', true);
    const { out } = roundTrip(doc);
    const pts = points(out);
    expect(pts).toHaveLength(1);
    expect(out.degree(pts[0].id)).toBe(2);
    expect(pts[0].ringOf).toHaveLength(6);
  });

  it('saves a point with one group without a point number', () => {
    const { doc } = drawn(1, 'ring', true);
    const { out, t } = roundTrip(doc);
    expect(t.variable![0]).toHaveLength(3);
    expect(points(out)).toHaveLength(1);
  });

  it('reads a point number shared by groups on different atoms as no shared point', () => {
    const { doc } = drawn(2, 'ring', true);
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Mine', 'own-1')!;
    const raw = JSON.parse(JSON.stringify([t]));
    // (a hand-edited file: the second group's atoms changed, its number kept)
    raw[0].variable[1][1] = raw[0].variable[1][1].slice(0, 2);
    const [back] = parseOwnTemplates(raw);
    expect(back.variable![1][4]).toBeUndefined();
    const out = new Doc();
    out.edit('Place', () => placeTemplate(out, back, freePlacement({ x: 300, y: 300 }, out.style.bondLength)));
    expect(points(out)).toHaveLength(2);
    expect(parseOwnTemplates([{ ...raw[0], variable: [[...raw[0].variable[0].slice(0, 4), -1]] }])[0].variable).toBeUndefined();
  });
});

describe('joining an atom whose charge its circled sign shows (#1133, from #1094)', () => {
  it('takes the charge over with the sign, so the file is charged as drawn', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c2 = 0, n = 0, sign = 0;
    doc.edit('Draw', () => {
      const c1 = doc.addAtom(100, 100).id;
      c2 = doc.addAtom(100 + L, 100).id;
      doc.addBond(c1, c2, 1);
      n = doc.addAtom(300, 100, 7).id;
      doc.updateAtom(n, { label: 'N', charge: 1, hideCharge: true });
      const at = { x: 306, y: 94 };
      sign = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [n], at) ?? undefined }).id;
    });
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    const kept = doc.atoms.get(c2)!;
    expect(doc.shapes.get(sign)!.pin?.ref[0]).toBe(c2);
    expect(kept.charge).toBe(1);
    expect(kept.hideCharge).toBe(true);
    expect(toMolfile(doc, doc.atoms.keys()).molblock).toMatch(/M {2}CHG {2}1 +\d+ +1/);
  });
  /** Ethane, and an N whose `patch` is set, with a `symbol` stuck to it (or lying far off). */
  const withSign = (patch: object, symbol: string, stuck = true, keepCharge = 0) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c2 = 0, n = 0, sign = 0;
    doc.edit('Draw', () => {
      const c1 = doc.addAtom(100, 100).id;
      c2 = doc.addAtom(100 + L, 100).id;
      doc.addBond(c1, c2, 1);
      if (keepCharge) doc.updateAtom(c2, { charge: keepCharge });
      n = doc.addAtom(300, 100, 7).id;
      doc.updateAtom(n, { label: 'N', ...patch });
      const at = stuck ? { x: 306, y: 94 } : { x: 500, y: 500 };
      sign = doc.addShape({ kind: 'symbol', symbol, x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, ...(stuck ? { pin: makePin(doc, 'atom', [n], at) ?? undefined } : {}) }).id;
    });
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    return { doc, kept: doc.atoms.get(c2)!, sign };
  };
  it('takes a radical over with its dot', () => {
    const { kept } = withSign({ radical: 'doublet' }, 'Electron');
    expect(kept.radical).toBe('doublet');
  });
  it('takes no charge over that no sign stuck to the atom shows', () => {
    const { kept } = withSign({ charge: 1, hideCharge: true }, 'CirclePlus', false);
    expect(kept.charge).toBe(0);
  });
  it('shows the sum in the label of an atom that shows its charge there, without the sign', () => {
    const { doc, kept, sign } = withSign({ charge: 1, hideCharge: true }, 'CirclePlus', true, 1);
    expect(kept.charge).toBe(2);
    expect(kept.hideCharge).toBeFalsy();
    expect(doc.shapes.has(sign)).toBe(false);
  });
});

describe('Cut after a bond is Shift+clicked out of the selection (#1133, from #1094)', () => {
  it('leaves that bond, as Delete does, when the selection is rebuilt for the delete', () => {
    const doc = new Doc();
    // (a chain a–b–c: the a–b bond taken out; a stays for it, b is still selected through b–c)
    const { a, b, c, bond } = doc.edit('b', () => {
      const a = doc.addAtom(200, 0, 6).id, b = doc.addAtom(214, 0, 6).id, c = doc.addAtom(228, 0, 6).id;
      const bond = doc.addBond(a, b).id;
      doc.addBond(b, c);
      return { a, b, c, bond };
    });
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set([a, b, c]), bonds: new Set([...doc.bonds.keys()]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    (ed as unknown as { toggleSel(h: { kind: 'bond'; id: number }): void }).toggleSel({ kind: 'bond', id: bond });
    // as Cut does: the selection copied when the cut starts, put back as a new object to delete
    const notes = ed.selectionNotes();
    const s = ed.sel;
    ed.selectWithNotes({ atoms: new Set(s.atoms), bonds: new Set(s.bonds), captions: new Set(s.captions), arrows: new Set(s.arrows), shapes: new Set(s.shapes) }, notes);
    ed.deleteSelection();
    expect(doc.bonds.has(bond)).toBe(true);
    expect(doc.atoms.has(a) && doc.atoms.has(b)).toBe(true);
    expect(doc.atoms.has(c)).toBe(false);
  });
  it('is what Cut does (main.ts)', async () => {
    const src = (await import('node:fs')).readFileSync('src/main.ts', 'utf8');
    const body = src.slice(src.indexOf('async function cut('), src.indexOf('function paste('));
    expect(body).toMatch(/editor\.selectionNotes\(\)/);
    expect(body).toMatch(/editor\.selectWithNotes\(/);
    expect(body).not.toMatch(/editor\.sel = /);
  });
});

describe('Flip, Keeping Configuration on atoms placed in 3-D with no depth (#1133, from #1094)', () => {
  it('keeps the handedness of their 3-D places', () => {
    const doc = new Doc();
    // a centre and three neighbours with 3-D places (as a file can give them) and no depth
    const pts: [number, number, number][] = [[0, 0, 0], [14, 0, 0], [-7, 12, 0], [-7, -6, 10]];
    const ids = doc.edit('b', () => {
      const ids = pts.map(([x, y, z]) => doc.addAtom(100 + x, 100 + y, 6, { xyz: [100 + x, 100 + y, z] }).id);
      for (const id of ids.slice(1)) doc.addBond(ids[0], id, 1);
      return ids;
    });
    const hand = () => {
      const p = ids.map((id) => doc.atoms.get(id)!.xyz!);
      const v = p.slice(1).map((q) => q.map((t, k) => t - p[0][k]));
      return Math.sign(v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0]));
    };
    const before = hand();
    expect(before).not.toBe(0);
    const ed = editorWith(doc);
    ed.sel = { atoms: new Set(ids), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.flip('h', true);
    expect(doc.atoms.get(ids[1])!.x).toBeLessThan(doc.atoms.get(ids[0])!.x);
    expect(hand()).toBe(before);
  });
});

describe('shape text resized on paste (#1133, from #1094)', () => {
  it('keeps its size as its own when it comes out the caption size (on a slide it would take the body size)', () => {
    const src = new Doc();
    src.style = { ...ACS_1996 };
    const L = ACS_1996.bondLength;
    const geo = src.edit('Build', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(2 * L, 0).id;
      src.addBond(a, b);
      // twice the caption size, halved by the fit: the caption size exactly
      return src.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 40, y2: 40, text: { runs: [{ text: 'Note', size: 2 * ACS_1996.captionSize }] } }).id;
    });
    fitPasted(src, { ...ACS_1996 }, L);
    expect(src.shapes.get(geo)!.text!.runs[0].size).toBeCloseTo(ACS_1996.captionSize, 6);
  });
  it('leaves text with no size of its own as it was (it comes out the caption size)', () => {
    const src = new Doc();
    src.style = { ...ACS_1996, captionSize: 2 * ACS_1996.captionSize };
    const L = ACS_1996.bondLength;
    const geo = src.edit('Build', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(2 * L, 0).id;
      src.addBond(a, b);
      return src.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 40, y2: 40, text: { runs: [{ text: 'Note' }] } }).id;
    });
    fitPasted(src, { ...ACS_1996 }, L);
    expect(src.shapes.get(geo)!.text!.runs[0].size).toBeUndefined();
  });
});
