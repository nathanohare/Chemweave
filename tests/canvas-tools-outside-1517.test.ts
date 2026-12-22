// @vitest-environment jsdom
// What the outside reviews of the attachment point, H-Dot and Aromatic Bond tools found: labels
// that kept a hydrogen too many, rings only partly aromatic, marks on carbons that a bond already
// describes, and signs drawn far from their atom.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Atom, type BondDisplay } from '../src/model';
import { Editor, type Hit } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { atomWarnings, StructureChecks } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

window.requestAnimationFrame = () => 0;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : /^create/.test(String(k)) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
const noop = () => undefined;
(globalThis as unknown as { Path2D: unknown }).Path2D ??= class { moveTo = noop; lineTo = noop; arc = noop; quadraticCurveTo = noop; bezierCurveTo = noop; closePath = noop; rect = noop; ellipse = noop; addPath = noop; };

let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; });

function setup() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const doc = new Doc(), ed = new Editor(doc, new Renderer(scene, overlay), host);
  last = ed;
  const said: string[] = [];
  ed.onNotice = (t) => { said.push(t); };
  const click = (tool: string, hit: Hit, p = { x: 0, y: 0 }) => {
    ed.setTool(tool);
    const at = hit?.kind === 'atom' ? doc.atoms.get(hit.id)! : p;
    (ed as unknown as { click(d: object, p: object): void }).click({ hit, start: { x: at.x, y: at.y }, path: [], alt: false, shift: false, ctrl: false, button: 0 }, { x: at.x, y: at.y });
  };
  return { doc, ed, said, click };
}
const L = 14.4;
const atom = (id: number): Hit => ({ kind: 'atom', id });
const points = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.attach);
const problems = (doc: Doc) => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a));
/** An ethyl group with an atom on its end. */
function ethyl(doc: Doc, z: number, more: Partial<Atom> = {}): number {
  return doc.edit('Draw', () => {
    const a = doc.addAtom(100, 100), b = doc.addAtom(100 + L, 100), c = doc.addAtom(100 + 2 * L, 100, z, more);
    doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
    return c.id;
  });
}
/** A ring of these elements, its bonds of these orders. */
function ring(doc: Doc, zs: number[], orders: number[]): { atoms: number[]; bonds: number[] } {
  return doc.edit('Draw', () => {
    const atoms = zs.map((z, i) => doc.addAtom(100 + L * Math.cos(i * Math.PI * 2 / zs.length), 100 + L * Math.sin(i * Math.PI * 2 / zs.length), z).id);
    return { atoms, bonds: atoms.map((id, i) => doc.addBond(id, atoms[(i + 1) % zs.length], orders[i]).id) };
  });
}

describe('an attachment point on a label with a hydrogen', () => {
  it.each([
    ['NHBoc', 7, 'NBoc'], ['BocHN', 6, 'NBoc'], ['AcNH', 6, 'NAc'], ['NHMe', 7, 'NMe'], ['OH', 8, null], ['HO', 8, null], ['NH2', 7, null], ['H2N', 7, null], ['SH', 16, null],
  ] as const)('%s gives it up to the point, with no warning', (label, z, after) => {
    const { doc, click } = setup();
    const x = ethyl(doc, z, { label });
    click('attach-point-star', atom(x));
    expect(points(doc)).toHaveLength(1);
    expect(doc.atoms.get(x)!.label).toBe(after);
    expect(doc.atoms.get(x)!.z).toBe(/N/.test(label) ? 7 : z);
    expect(doc.degree(x)).toBe(2);
    expect(problems(doc)).toEqual([]);
    doc.undo();
    expect(doc.atoms.get(x)!.label).toBe(label);
  });
  it('is not put on an atom with no hydrogen left: a second on NHBoc, or one on a full ammonium', () => {
    const { doc, click, said } = setup();
    const x = ethyl(doc, 7, { label: 'NHBoc' });
    click('attach-point-star', atom(x));
    click('attach-point-star', atom(x));
    expect(points(doc)).toHaveLength(1);
    const n = doc.edit('Draw', () => { const c = doc.addAtom(200, 200, 7, { charge: 1 }); for (const [dx, dy] of [[L, 0], [-L, 0], [0, L], [0, -L]]) doc.addBond(c.id, doc.addAtom(200 + dx, 200 + dy).id); return c.id; });
    click('attach-point-bead', atom(n));
    expect(points(doc)).toHaveLength(1);
    expect(said).toHaveLength(2);
  });
  it('never takes over an atom of another structure where the new bond lands', () => {
    const { doc, click } = setup();
    const o = doc.edit('Draw', () => doc.addAtom(100, 100, 8).id);
    click('attach-point-star', atom(o));
    const { x, y } = points(doc)[0];
    doc.undo();
    const n = doc.edit('Draw', () => doc.addAtom(x, y, 7).id);
    click('attach-point-star', atom(o));
    expect(doc.atoms.get(n)).toMatchObject({ z: 7 });
    expect(doc.atoms.get(n)!.attach).toBeUndefined();
  });
  it('is toggled off by the drawing it was made in, not by another tab\'s with the same atom number', () => {
    const { doc, click } = setup();
    const x = ethyl(doc, 8);
    click('attach-point-star', atom(x));
    const p = points(doc)[0], other = new Doc();
    other.bulk(() => { for (const a of doc.atoms.values()) other.atoms.set(a.id, { ...a }); for (const b of doc.bonds.values()) { other.bonds.set(b.id, { ...b }); other.adj.set(b.a1, [...(other.adj.get(b.a1) ?? []), b.id]); other.adj.set(b.a2, [...(other.adj.get(b.a2) ?? []), b.id]); } });
    doc.swap(other);
    click('attach-point-star', atom(p.id));
    expect(doc.atoms.get(p.id)).toMatchObject({ z: 6 });
  });
});

describe('rings with only some bonds aromatic', () => {
  const said = (doc: Doc) => [...(() => { const c = new StructureChecks(doc); c.update(); return c.bonds; })().keys()].sort((a, b) => a - b);
  it('are warned about at each bond that counts as single, as it is drawn', () => {
    const { doc, click } = setup();
    const { bonds } = ring(doc, [7, 6, 6, 6, 6, 6], [2, 1, 2, 1, 2, 1]);
    const live = new StructureChecks(doc);
    live.update();
    expect(live.bonds.size).toBe(0);
    const at = (i: number) => { click('bond-aromatic', { kind: 'bond', id: bonds[i] }, { x: 100, y: 100 }); live.update(); };
    at(0); at(2); at(4);
    expect([...live.bonds.keys()].sort((a, b) => a - b)).toEqual([bonds[0], bonds[2], bonds[4]]);
    expect(live.bonds.get(bonds[0])![0]).toMatch(/counts as a single bond/);
    at(1); at(3);
    expect(live.bonds.size).toBe(5);
    at(5);
    expect(live.bonds.size).toBe(0);
  });
  it.each([
    ['benzene but one bond', [6, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1], 5],
    ['a five-ring of carbons, with no Kekulé structure', [6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5], 5],
    ['benzene', [6, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5], 0],
    ['furan', [8, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5], 0],
    ['pyrrole', [7, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5], 0],
  ] as const)('%s', (_name, zs, orders, n) => {
    const { doc } = setup();
    ring(doc, [...zs], [...orders]);
    expect(said(doc)).toHaveLength(n);
  });
  it('says nothing of bonds a file draws as plain lines, and the tool gives such a bond its dashed line', () => {
    const { doc, click } = setup();
    const { bonds } = ring(doc, [6, 6, 6, 6, 6, 6], [1.5, 1, 1, 1, 1, 1]);
    doc.edit('Draw', () => doc.updateBond(bonds[0], { plain: true }));
    expect(said(doc)).toEqual([]);
    click('bond-aromatic', { kind: 'bond', id: bonds[0] }, { x: 100, y: 100 });
    expect(doc.bonds.get(bonds[0])).toMatchObject({ order: 1.5 });
    expect(doc.bonds.get(bonds[0])!.plain).toBeUndefined();
  });
});

describe('H-Dot and H-Dash', () => {
  const butanol = (doc: Doc, more: Partial<Atom> = {}) => doc.edit('Draw', () => {
    const c = doc.addAtom(100, 100, 6, more).id;
    return { c, b: [[-L, 0, 6], [L, 0, 6], [0, -L, 8]].map(([dx, dy, z]) => doc.addBond(c, doc.addAtom(100 + dx, 100 + dy, z).id).id) };
  });
  it.each(['wedge', 'hashWedge', 'hollowWedge', 'wavy', 'bold', 'hash', 'dash'] as BondDisplay[])('are refused, with a reason, on a carbon a %s bond already describes', (display) => {
    for (const flip of [false, true]) {
      const { doc, click, said } = setup();
      const { c, b } = butanol(doc);
      const o = doc.bonds.get(b[2])!;
      const narrow = !['bold', 'hash', 'dash'].includes(display);
      doc.edit('Draw', () => doc.updateBond(b[2], { display, ...(flip ? { a1: o.a2, a2: o.a1 } : {}) }));
      click('sym-hdot', atom(c));
      // (a wedge or wavy bond that starts at the other end describes that end)
      expect(!!doc.atoms.get(c)!.hDot).toBe(flip && narrow);
      expect(said).toHaveLength(flip && narrow ? 0 : 1);
    }
  });
  it('are refused on a carbon whose mass number would hide them', () => {
    const { doc, click } = setup();
    const { c } = butanol(doc, { isotope: 13 });
    click('sym-hdash', atom(c));
    expect(doc.atoms.get(c)!.hDot).toBeUndefined();
  });
  it('go when a click on a bond leaves the carbon with no such hydrogen, in the same undo step', () => {
    const { doc, click } = setup();
    const { c, b } = butanol(doc);
    click('sym-hdot', atom(c));
    click('bond-double', { kind: 'bond', id: b[2] }, { x: 100, y: 90 });
    expect(doc.atoms.get(c)!.hDot).toBeUndefined();
    doc.undo();
    expect(doc.atoms.get(c)!.hDot).toBe('dot');
    click('bond-single', atom(c));
    expect(doc.degree(c)).toBe(4);
    expect(doc.atoms.get(c)!.hDot).toBeUndefined();
  });
});

describe('a charge sign placed on an atom', () => {
  it.each(['Minus', 'CircleMinus', 'Plus', 'RadicalAnion'])('%s takes its charge with it when deleted, however far out it was put', (kind) => {
    for (const aim of [{ x: 1, y: 0 }, { x: 0, y: -1 }]) {
      const { doc, ed } = setup();
      const x = ethyl(doc, 7, { label: 'NHCH2CH2CH2CH2CH3' });
      const place = ed as unknown as { placeSymbol(k: string, h: Hit, p: object, aim?: object): void };
      place.placeSymbol(kind, atom(x), doc.atoms.get(x)!, aim);
      expect(Math.abs(doc.atoms.get(x)!.charge)).toBe(1);
      expect([...doc.shapes.values()][0].pin?.ref[0]).toBe(x);
      ed.deleteSelection();
      expect(doc.shapes.size).toBe(0);
      expect(doc.atoms.get(x)!.charge).toBe(0);
      expect(doc.atoms.get(x)!.hideCharge).toBeFalsy();
    }
  });
  it('keeps to its atom when the drawing is saved and opened', () => {
    const { doc, ed } = setup();
    const x = ethyl(doc, 7, { label: 'NHCH2CH2CH2CH2CH3' });
    (ed as unknown as { placeSymbol(k: string, h: Hit, p: object, aim?: object): void }).placeSymbol('Minus', atom(x), doc.atoms.get(x)!, { x: 1, y: 0 });
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()][0], n = [...back.atoms.values()].find((a) => a.label)!;
    expect(n.charge).toBe(-1);
    expect(s.pin?.ref[0]).toBe(n.id);
  });
});

describe('the Double Bond tool', () => {
  it('makes a bold C=O beside a wedge plain: it is in no ring', () => {
    const { doc, click } = setup();
    const id = doc.edit('Draw', () => {
      const c = doc.addAtom(100, 100), o = doc.addAtom(100, 100 - L, 8), a = doc.addAtom(100 + L, 100);
      doc.addBond(a.id, c.id, 1, 'wedge');
      return doc.addBond(c.id, o.id, 2, 'bold').id;
    });
    click('bond-double', { kind: 'bond', id }, { x: 100, y: 93 });
    expect(doc.bonds.get(id)).toMatchObject({ order: 2, display: 'solid' });
  });
});
