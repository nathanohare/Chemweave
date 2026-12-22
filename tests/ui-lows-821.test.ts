// @vitest-environment jsdom
//
// Small fixes to the canvas, template pictures, warnings, Map Atoms, the R-group grid and the
// sequence window. Each test fails without its fix. Structures are textbook ones (ferrocene's
// cyclopentadienyl ring, pyrrole, iron pentacarbonyl's C≡O, butane).

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { alkylPrefs } from '../src/chem/labels';
import { units, POINTS, type Selection } from '../src/editor/arrange';
import { bondHapto } from '../src/chem/hapto';
import { rGroupGrid } from '../src/ui/rgroup-grid';
import { rowNumbers } from '../src/chem/rgroup';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';
import { parseOwnTemplates, templateFromAtoms } from '../src/chem/templates';
import { circleRing } from '../src/chem/aromatic';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
import { drawnSignature } from '../src/chem/template-choices';
import { StructureChecks } from '../src/chem/warnings';
import { mapAtoms } from '../src/morph/atom-map';
import { SequenceDialog } from '../src/ui/sequence-dialog';
import { Sketcher, type SketchHost } from '../src/editor/sketch';
import { writeMark } from '../src/chem/label-marks';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

function editorWith(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, renderer };
}

afterEach(() => { alkylPrefs.look = 'typed'; });

describe('Repeat Label', () => {
  it('styles the typed text again, so tBu typed under the dash look repeats as t-Bu with matching marks', () => {
    alkylPrefs.look = 'both';
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Chain', () => {
      for (let i = 0; i < 3; i++) ids.push(doc.addAtom(100 + 13 * i, 100 + (i % 2) * 7.5).id);
      for (let i = 0; i < 2; i++) doc.addBond(ids[i], ids[i + 1], 1);
    });
    const { ed } = editorWith(doc);
    ed.editLabel(ids[0]);
    const box = document.querySelector<HTMLElement>('.label-input')!;
    box.textContent = 'tBu';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const typed = doc.atoms.get(ids[0])!;
    expect(ed.repeatLabel([ids[2]])).toBe(true);
    const again = doc.atoms.get(ids[2])!;
    expect(again.label).toBe(typed.label);
    expect(again.labelMarks).toBe(typed.labelMarks);
    expect((again.labelMarks ?? '').length).toBe((again.label ?? '').length);
  });

  it('puts an element symbol with a look of its own on through the label rules, as typing it does', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Chain', () => {
      for (let i = 0; i < 2; i++) ids.push(doc.addAtom(100 + 13 * i, 100).id);
      doc.addBond(ids[0], ids[1], 1);
      // (the second atom as a file left it: a label read with the file's hydrogen rule)
      doc.updateAtom(ids[1], { label: 'NH2', z: 7, fileLabel: true, hByRule: true });
    });
    const { ed } = editorWith(doc);
    const italic = writeMark({ italic: true });
    ed.lastLabel = { text: 'Cl', marks: italic + italic };
    expect(ed.repeatLabel([ids[1]])).toBe(true);
    const a = doc.atoms.get(ids[1])!;
    expect(a.z).toBe(17);
    expect(a.label).toBe('Cl');
    expect(a.labelMarks).toBe(italic + italic);
    expect(a.fileLabel).toBe(false);
    expect(a.hByRule).toBeUndefined();
  });
});

describe('Lock Structures', () => {
  it('right-clicking inside a ring of a locked structure picks nothing', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.edit('Cyclohexane', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
    });
    const { ed, renderer } = editorWith(doc);
    ed.structuresLocked = true;
    const s = renderer.toScreen({ x: 200, y: 200 });
    ed.contextPick(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, button: 2 }));
    expect(ed.sel.atoms.size).toBe(0);
    expect(ed.sel.bonds.size).toBe(0);
  });

  /** Cyclohexane centered on (200, 200). */
  const lockedRing = () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.edit('Cyclohexane', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
    });
    return { doc, L, ring };
  };

  it('picking a focal point inside a ring of a locked structure sets none', () => {
    const { doc, ring } = lockedRing();
    const { ed } = editorWith(doc);
    ed.structuresLocked = true;
    let picked: string | null = 'not told';
    ed.onFocalPicked = (k) => { picked = k; };
    ed.startFocalPick();
    (ed as unknown as { pickFocalAt(p: { x: number; y: number }): void }).pickFocalAt({ x: 200, y: 200 });
    expect(picked).toBeNull();
    expect(ring.some((id) => doc.atoms.get(id)!.focal)).toBe(false);
  });

  it('a variable attachment dragged into a ring of a locked structure adds nothing', () => {
    const { doc } = lockedRing();
    const { ed } = editorWith(doc);
    ed.structuresLocked = true;
    const before = doc.atoms.size;
    const drag = { start: { x: 100, y: 200 }, last: { x: 200, y: 200 } };
    doc.edit('Add Variable Attachment', () => (ed as unknown as { dragVariable(d: unknown, p: { x: number; y: number }): void }).dragVariable(drag, { x: 200, y: 200 }));
    expect(doc.atoms.size).toBe(before);
    expect([...doc.atoms.values()].some((a) => a.variable)).toBe(false);
  });

  it('a circle written by hand inside a ring of a locked structure leaves the ring as it is', () => {
    const circleIn = (locked: boolean) => {
      const { doc, L, ring } = lockedRing();
      const h: SketchHost = { doc, label: noop, atomKey: noop, setHot: noop, done: noop, repaint: noop, say: noop, locked: () => locked };
      new Sketcher(h).stroke(Array.from({ length: 61 }, (_, i) => ({ x: 200 + 0.5 * L * Math.cos(i * Math.PI / 30), y: 200 + 0.5 * L * Math.sin(i * Math.PI / 30) })));
      return [...doc.bonds.values()].filter((b) => ring.includes(b.a1) && ring.includes(b.a2)).map((b) => b.order);
    };
    expect(circleIn(true).every((o) => o === 1)).toBe(true);
    // (unlocked, the same circle makes it aromatic)
    expect(circleIn(false).some((o) => o !== 1)).toBe(true);
  });

});

describe('Arrange and hapto ligands', () => {
  it('keeps a metal and its cyclopentadienyl ring in one object', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    let fe = 0;
    doc.edit('Ferrocene half', () => {
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.85 - 30).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      fe = doc.addAtom(0, 0, 26).id;
      bondHapto(doc, fe, ring);
    });
    const sel: Selection = { atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    const us = units(doc, sel, POINTS);
    expect(us).toHaveLength(1);
    expect(us[0].atoms).toContain(fe);
    expect(us[0].atoms).toContain(ring[0]);
  });
});

describe('R-group grid numbers', () => {
  it('numbers a row as the table will: blank rows before it do not count', () => {
    const g = rGroupGrid(['R1'], [{ values: [''] }, { values: ['Me'] }, { values: ['Et'] }], (i) => rowNumbers(i + 1, '2')[i]);
    document.body.append(g.el);
    const hint = (n: number) => g.el.querySelector<HTMLInputElement>(`input[aria-label="Compound ${n} number"]`)!.placeholder;
    expect(hint(2)).toBe('2a');
    expect(hint(3)).toBe('2b');
    expect(g.read().map((r) => r.values[0])).toEqual(['Me', 'Et']);
  });
});

describe('Template pictures', () => {
  const two = (disp?: 'hollowWedge' | 'wavyWedge' | 'wavy' | 'wedge'): Template => ({
    id: 't', name: 'Test', group: 'own', atoms: [[0, 0, 'C'], [1, 0, 'C']], bonds: [[0, 1, 1, disp]], attach: 0,
  } as Template);
  it('draws a hollow wedge as an outline, not a plain line', () => {
    const svg = templateIcon(two('hollowWedge'));
    expect(svg).toContain('<polygon');
    expect(svg).not.toContain('fill="currentColor" stroke="none"/>');
    expect(svg).not.toContain('<line');
  });
  it('draws wavy bonds and wavy wedges as waves, not a plain line', () => {
    for (const d of ['wavy', 'wavyWedge'] as const) {
      const svg = templateIcon(two(d));
      expect(svg, d).toContain('<path');
      expect(svg, d).not.toContain('<line');
    }
  });
  it('a highlighted hollow wedge or wavy bond stays unfilled', () => {
    for (const d of ['hollowWedge', 'wavy', 'wavyWedge'] as const) {
      const svg = templateIcon({ ...two(d), highlight: { color: '#c00', bonds: [0] } } as Template);
      expect(svg, d).toMatch(/<g [^>]*fill="#c00"/);
      expect(svg, d).toMatch(/<(?:polygon|path) [^>]*fill="none"/);
    }
  });
  it('keeps aromatic circles through saving and loading and draws uncircled aromatic bonds', () => {
    // Benzene, PubChem CID 241. The circle and the dashed inner lines denote aromatic bonds.
    const doc = new Doc();
    const ids = doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(14 * Math.cos(k * Math.PI / 3), 14 * Math.sin(k * Math.PI / 3)).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % ring.length], 1.5));
      return ring;
    });
    const plain = templateFromAtoms(doc, ids, 'Ring', 'ring')!;
    expect(templateIcon(plain)).toContain('stroke-dasharray');
    doc.edit('Circle', () => circleRing(doc, ids));
    const saved = templateFromAtoms(doc, ids, 'Ring', 'ring')!;
    expect(saved.circle).toHaveLength(1);
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([saved])));
    expect(back.circle).toEqual(saved.circle);
    expect(templateIcon(back)).toMatch(/<(?:circle|ellipse) /);
    expect(templateIcon(back)).not.toContain('stroke-dasharray');
    expect(parseOwnTemplates([{ ...saved, circle: [[0, 1, 7]] }])[0].circle).toBeUndefined();
  });

  it('draws charge signs and radical dots on skeletal carbons', () => {
    // Radical and carbocation notation: IUPAC Gold Book, "radical" and "carbocation".
    const t: Template = { id: 'ion', name: 'Ion', group: 'own', attach: 0, atoms: [[0, 0, 'C'], [1, 0, 'C', 1]], bonds: [[0, 1, 1]] };
    expect(templateIcon(t)).toContain('>+</text>');
    t.atoms[1] = [1, 0, 'C', 0, '', { rad: 'doublet' }];
    expect(templateIcon(t)).toMatch(/<circle [^>]*fill="currentColor"/);
  });

  it('puts no H on an aromatic-circle ring N that has a radical', () => {
    // the pyrrolyl radical C4H4N: the N's radical electron takes the place of pyrrole's N–H
    const pts = [0, 1, 2, 3, 4].map((i) => [Math.cos(i * 1.2566 - 1.5708), Math.sin(i * 1.2566 - 1.5708)] as const);
    const t = {
      id: 'pr', name: 'Pyrrolyl', group: 'own', attach: 0,
      atoms: [[pts[0][0], pts[0][1], 'N', 0, undefined, { rad: 'doublet' }], ...pts.slice(1).map(([x, y]) => [x, y, 'C'])],
      bonds: [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5], [3, 4, 1.5], [4, 0, 1.5]], circle: [[0, 1, 2, 3, 4]],
    } as unknown as Template;
    const texts = [...templateIcon(t).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).toContain('N');
    expect(texts).not.toContain('H');
  });
  it('shows the H of an aromatic-circle pyrrole N', () => {
    // pyrrole: five ring atoms, every ring bond 1.5, the N bearing the H
    const pts = [0, 1, 2, 3, 4].map((i) => [Math.cos(i * 1.2566 - 1.5708), Math.sin(i * 1.2566 - 1.5708)] as const);
    const t = {
      id: 'p', name: 'Pyrrole', group: 'own', attach: 0,
      atoms: [[pts[0][0], pts[0][1], 'N'], ...pts.slice(1).map(([x, y]) => [x, y, 'C'])],
      bonds: [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5], [3, 4, 1.5], [4, 0, 1.5]], circle: [[0, 1, 2, 3, 4]],
    } as unknown as Template;
    const svg = templateIcon(t);
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).toContain('H');
  });
  it('leaves a pyridine-type N bare', () => {
    const pts = [0, 1, 2, 3, 4, 5].map((i) => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)] as const);
    const t = {
      id: 'py', name: 'Pyridine', group: 'own', attach: 0,
      atoms: [[pts[0][0], pts[0][1], 'N'], ...pts.slice(1).map(([x, y]) => [x, y, 'C'])],
      bonds: [0, 1, 2, 3, 4, 5].map((i) => [i, (i + 1) % 6, 1.5]), circle: [[0, 1, 2, 3, 4, 5]],
    } as unknown as Template;
    const texts = [...templateIcon(t).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).not.toContain('H');
  });
});

it('adding explicit H beside another molecule leaves the molecules separate', () => {
  // Ethyne, PubChem CID 6326. Its terminal carbon has one hydrogen along the triple bond.
  const doc = new Doc(), L = doc.style.bondLength;
  const [end, other] = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0);
    doc.addBond(a.id, b.id, 3);
    return [a.id, doc.addAtom(-L, 0, 8).id];
  });
  expect(doc.edit('Add H', () => addExplicitHydrogens(doc, [end]))).toBe(1);
  expect(doc.bondBetween(end, other)).toBeFalsy();
  expect(doc.neighbors(end).some((a) => a.z === 1)).toBe(true);
  expect(doc.fragments()).toHaveLength(2);
  doc.undo();
  expect(doc.atoms.size).toBe(3);
  expect(doc.bonds.size).toBe(1);
});

it('an explicit H is never drawn on another molecule\'s atom, at either length', () => {
  const doc = new Doc(), L = doc.style.bondLength;
  const end = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0);
    doc.addBond(a.id, b.id, 3);
    doc.addAtom(-L, 0, 8); doc.addAtom(-0.65 * L, 0, 7);
    return a.id;
  });
  doc.edit('Add H', () => addExplicitHydrogens(doc, [end]));
  const h = doc.neighbors(end).find((a) => a.z === 1)!;
  for (const o of doc.atoms.values()) if (o.id !== h.id) expect(Math.hypot(o.x - h.x, o.y - h.y) / L).toBeGreaterThan(0.25);
  expect(doc.fragments()).toHaveLength(3);
});

describe('Template choices', () => {
  it('tell two ways that draw the same atoms with a wedge turned round', () => {
    const t = { id: 'w', name: 'Wedge', group: 'own', attach: 0, atoms: [[0, 0, 'C'], [1, 0, 'C']], bonds: [[0, 1, 1, 'wedge']] } as unknown as Template;
    const a = drawnSignature(t, { origin: { x: 0, y: 0 }, scale: 10, angle: 0, mirror: false });
    const b = drawnSignature(t, { origin: { x: 10, y: 0 }, scale: 10, angle: Math.PI, mirror: false });
    expect(a).not.toBe(b);
    // and the same way twice is the same drawing
    expect(drawnSignature(t, { origin: { x: 0, y: 0 }, scale: 10, angle: 0, mirror: false })).toBe(a);
  });
  it('tell apart two ways that put a cyclohexene\'s C=C in different places, not a benzene\'s', () => {
    const hex = (orders: number[]) => ({
      id: 'h', name: 'Ring', group: 'own', attach: 0,
      atoms: [0, 1, 2, 3, 4, 5].map((i) => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3), 'C']),
      bonds: orders.map((o, i) => [i, (i + 1) % 6, o]),
    } as unknown as Template);
    const turned = (k: number) => ({ origin: { x: 0, y: 0 }, scale: 10, angle: (k * Math.PI) / 3, mirror: false });
    // cyclohexene: one C=C; turned by one ring position its C=C lands on another bond
    const ene = hex([2, 1, 1, 1, 1, 1]);
    expect(drawnSignature(ene, turned(1))).not.toBe(drawnSignature(ene, turned(0)));
    expect(drawnSignature(ene, turned(6))).toBe(drawnSignature(ene, turned(0)));
    // benzene drawn as a Kekulé form: turned by one position is the other Kekulé form, the same drawing
    const benzene = hex([2, 1, 2, 1, 2, 1]);
    expect(drawnSignature(benzene, turned(1))).toBe(drawnSignature(benzene, turned(0)));
  });
});

describe('Warnings two bonds from an edit', () => {
  it("clears a carbonyl oxygen's warning when the atom beyond its carbon is made a metal", () => {
    // O≡C–X: with X a carbon, the oxygen has three bonds; with X iron it is a carbonyl ligand, M–C≡O
    // (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 13: the normal way CO binds a metal)
    const doc = new Doc();
    let o = 0, x = 0;
    doc.edit('CO', () => {
      o = doc.addAtom(0, 0, 8).id;
      const c = doc.addAtom(14, 0).id;
      x = doc.addAtom(28, 0).id;
      doc.addBond(o, c, 3);
      doc.addBond(c, x, 1);
    });
    const checks = new StructureChecks(doc);
    checks.update();
    expect(checks.atoms.get(o)?.[0]).toContain('O has 3 bonds');
    doc.edit('Make X iron', () => doc.updateAtom(x, { z: 26 }));
    checks.update();
    expect(checks.atoms.get(o)).toBeUndefined();
  });

  it('still looks past the edit when the edit itself takes in hundreds of atoms', () => {
    // the same O≡C–X, edited along with a 300-atom chain elsewhere
    const doc = new Doc();
    let o = 0, x = 0;
    const chain: number[] = [];
    doc.edit('CO', () => {
      o = doc.addAtom(0, 0, 8).id;
      const c = doc.addAtom(14, 0).id;
      x = doc.addAtom(28, 0).id;
      doc.addBond(o, c, 3);
      doc.addBond(c, x, 1);
      for (let i = 0; i < 300; i++) chain.push(doc.addAtom(13 * i, 500 + (i % 2) * 7.5).id);
      for (let i = 0; i + 1 < 300; i++) doc.addBond(chain[i], chain[i + 1], 1);
    });
    const checks = new StructureChecks(doc);
    checks.update();
    expect(checks.atoms.get(o)?.[0]).toContain('O has 3 bonds');
    doc.edit('Move and make X iron', () => {
      for (const id of chain) doc.updateAtom(id, { y: doc.atoms.get(id)!.y + 10 });
      doc.updateAtom(x, { z: 26 });
    });
    checks.update();
    expect(checks.atoms.get(o)).toBeUndefined();
  });

  it('follows a multicenter point from a metal to the atoms of its η ring', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    let fe = 0;
    doc.edit('Cp–Fe', () => {
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.85).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1);
      fe = doc.addAtom(0, L * 0.4, 26).id;
      bondHapto(doc, fe, ring);
    });
    const checks = new StructureChecks(doc);
    checks.update();
    const looked: number[] = [];
    const proto = StructureChecks.prototype as unknown as { checkAtom(a: { id: number }, add: unknown): void };
    const orig = proto.checkAtom;
    proto.checkAtom = function (this: unknown, a: { id: number }, add: unknown) { looked.push(a.id); return orig.call(this, a, add); };
    try {
      doc.edit('Charge', () => doc.updateAtom(fe, { charge: 1 }));
      checks.update();
    } finally { proto.checkAtom = orig; }
    for (const id of ring) expect(looked, String(id)).toContain(id);
  });
});

describe('Map Atoms with saved pairs that no longer fit', () => {
  it('keeps the saved pairs that still fit', () => {
    const doc = new Doc();
    const n = 55, W = 13, L = 7.5;
    const chain = (x0: number) => {
      const ids: number[] = [];
      // (a snake of five rows of eleven, so the step is compact)
      for (let i = 0; i < n; i++) { const r = Math.floor(i / 11), c = i % 11; ids.push(doc.addAtom(x0 + W * (r % 2 ? 10 - c : c), 400 + r * 14 + (c % 2) * L).id); }
      for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
      return ids;
    };
    let A: number[] = [], B: number[] = [], arrow = 0;
    doc.edit('Build', () => {
      A = chain(0);
      arrow = doc.addArrow({ tail: { x: 160, y: 430 }, head: { x: 200, y: 430 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
      B = chain(240);
    });
    // use only my pairs, two of them for one product atom: the saved setup is refused, though its first pair
    // (the chain turned end for end) still fits
    doc.edit('Pairs', () => doc.updateArrow(arrow, { morph: { exact: true, pairs: [[A[0], B[n - 1]], [A[1], B[n - 1]]] } } as never));
    const m = mapAtoms(doc, new Renderer({ getContext: () => null } as unknown as HTMLCanvasElement, { getContext: () => null } as unknown as HTMLCanvasElement), { arrow });
    expect(m.steps).toBe(1);
    expect(m.errors.length).toBeGreaterThan(0);
    expect(m.numbers.get(A[0])).toBe(m.numbers.get(B[n - 1]));
    // and 'Use only my pairs' stays on: no other atom is paired by the matcher
    expect(m.unmatched).toBe(n - 1);
  }, 60000);

  it('keeps the saved pairs that still fit on a small step too', () => {
    const doc = new Doc();
    const n = 6, W = 13, L = 7.5;
    const chain = (x0: number) => {
      const ids: number[] = [];
      for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + W * i, 400 + (i % 2) * L).id);
      for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
      return ids;
    };
    let A: number[] = [], B: number[] = [], arrow = 0;
    doc.edit('Build', () => {
      A = chain(0);
      arrow = doc.addArrow({ tail: { x: 90, y: 400 }, head: { x: 130, y: 400 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
      B = chain(150);
    });
    // two pairs for one product atom: refused, though the first (the chain turned end for end) fits
    doc.edit('Pairs', () => doc.updateArrow(arrow, { morph: { pairs: [[A[0], B[n - 1]], [A[1], B[n - 1]]] } } as never));
    const m = mapAtoms(doc, new Renderer({ getContext: () => null } as unknown as HTMLCanvasElement, { getContext: () => null } as unknown as HTMLCanvasElement), { arrow });
    expect(m.errors.length).toBeGreaterThan(0);
    expect(m.numbers.get(A[0])).toBe(m.numbers.get(B[n - 1]));
    expect(m.numbers.get(A[n - 1])).toBe(m.numbers.get(B[0]));
  });
});

describe('Sequence window', () => {
  it('keeps the lowercase example in the info tip beside the checkbox', () => {
    (HTMLDialogElement.prototype as { showModal?: () => void }).showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    new SequenceDialog(() => null).open();
    const d = document.querySelector('dialog.sequence-dialog')!;
    expect(d.querySelector('.sequence-opts label')!.textContent).toContain('Small letters are D-amino acids');
    expect(d.querySelector('.sequence-opts label')!.textContent).not.toContain('AfA');
    expect(d.querySelector<HTMLElement>('.sequence-opts .info-icon')!.dataset.tip).toContain('AfA');
    d.remove();
  });

  it('shows an empty status for input with no residues', () => {
    (HTMLDialogElement.prototype as { showModal?: () => void }).showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    new SequenceDialog(() => null).open();
    const d = document.querySelector('dialog.sequence-dialog')!;
    const input = d.querySelector<HTMLTextAreaElement>('textarea')!;
    input.value = '123-456';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const status = d.querySelector('.name-status')!;
    expect(status.textContent).toBe('');
    expect(status.classList.contains('error')).toBe(false);
  });
});
