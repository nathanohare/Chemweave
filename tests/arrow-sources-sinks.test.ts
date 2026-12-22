// @vitest-environment jsdom
//
// The curved arrow tool starts at every kind of electron source, and ends at every kind of electron sink, that two
// textbooks of arrow pushing list: P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013, Tables 5.1 (twelve
// generic sources) and 6.1 (eighteen generic sinks), and R. B. Grossman, The Art of Writing Reasonable Organic Reaction
// Mechanisms, 3rd ed., 2019, section 1.6 (lone-pair, σ-bond and π-bond nucleophiles; Lewis-acid, π-bond and σ-bond
// electrophiles). Each row is drawn, and an arrow dragged with the tool as a person does.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

const L = new Doc().style.bondLength;
/** An atom: element, charge, more. The atoms of a row are a zigzag chain; `side` ones hang off the chain (atom, element, order). */
type A = [z: number, charge?: number, more?: object];
interface Mol { chain: A[]; orders?: (1 | 1.5 | 2 | 3)[]; side?: [at: number, z: number, order?: 1 | 2, charge?: number][]; ring?: boolean }
const place = (doc: Doc, m: Mol, x: number, y: number) => {
  const n = m.chain.length, r = 0.5 / Math.sin(Math.PI / n);
  const at = m.chain.map(([z, charge = 0, more = {}], i) => m.ring
    ? doc.addAtom(x + r * L * Math.cos((2 * Math.PI * i) / n), y + r * L * Math.sin((2 * Math.PI * i) / n), z, { charge, ...more }).id
    : doc.addAtom(x + 0.87 * L * i, y + (i % 2 ? -0.5 * L : 0), z, { charge, ...more }).id);
  const bonds = at.slice(1).map((id, i) => doc.addBond(at[i], id, m.orders?.[i] ?? 1).id);
  if (m.ring) bonds.push(doc.addBond(at[n - 1], at[0], m.orders?.[n - 1] ?? 1).id);
  const used = new Map<number, number>();
  for (const [i, z, order = 1, charge = 0] of m.side ?? []) {
    const a = doc.atoms.get(at[i])!, up = i % 2 ? -1 : 1, k = used.get(i) ?? 0;
    used.set(i, k + 1);
    const end = i === 0 || i === n - 1, t = k === 0 ? 90 : end ? 90 + (i ? -90 : 90) * k : 90 + 40 * k;
    const s = doc.addAtom(a.x + L * Math.cos((t * Math.PI) / 180), a.y + up * L * Math.sin((t * Math.PI) / 180), z, { charge });
    doc.addBond(at[i], s.id, order);
  }
  return { at, bonds };
};
function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  const said: string[] = [], ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  ed.onNotice = (t: string) => { said.push(t); };
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  const send = (type: string, p: Vec) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * v.scale, clientY: p.y * v.scale, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  return { ed, said, drag: (a: Vec, b: Vec) => { send('pointermove', a); send('pointerdown', a); send('pointermove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); send('pointermove', b); send('pointerup', b); } };
}
const point = (doc: Doc, e: { atom: number } | { bond: number }): Vec => {
  if ('atom' in e) { const a = doc.atoms.get(e.atom)!; return { x: a.x, y: a.y }; }
  const b = doc.bonds.get(e.bond)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
};
/** What an arrow dragged from one place to another is stuck to: its tail's atoms (or bond's two), and its head's. */
function dragged(doc: Doc, from: { atom: number } | { bond: number }, to: { atom: number } | { bond: number }, tool = 'arrow-curved') {
  const e = open(doc);
  e.ed.setTool(tool);
  e.drag(point(doc, from), point(doc, to));
  const r = [...doc.arrows.values()][0];
  return { said: e.said.join(), tail: r?.pin?.tail?.ref ?? null, head: r?.pin?.head?.ref ?? null };
}
const ends = (doc: Doc, bond: number) => { const b = doc.bonds.get(bond)!; return [b.a1, b.a2]; };

const C: A = [6], O: A = [8], N: A = [7];
const benzene: Mol = { chain: [C, C, C, C, C, C], orders: [2, 1, 2, 1, 2, 1], ring: true };
/** Each source, and which of its atoms ("a") or bonds ("b") the electrons are at. */
const SOURCES: [string, Mol, 'a' | 'b', number][] = [
  // lone pairs on heteroatoms
  ['iodide', { chain: [[53, -1]] }, 'a', 0], ['hydroxide', { chain: [[8, -1]] }, 'a', 0], ['water', { chain: [O] }, 'a', 0], ['ammonia', { chain: [N] }, 'a', 0],
  ['an alkoxide', { chain: [C, C, [8, -1]] }, 'a', 2], ['an amine', { chain: [C, C, N] }, 'a', 2], ['a thiol', { chain: [C, C, [16]] }, 'a', 2], ['a phosphine', { chain: [C, [15], C], side: [[1, 6]] }, 'a', 1],
  ['acetate, at its O−', { chain: [C, C, [8, -1]], side: [[1, 8, 2]] }, 'a', 2], ['a carbonyl O', { chain: [C, C, O], orders: [1, 2] }, 'a', 2],
  ['a carbanion', { chain: [C, [6, -1], C] }, 'a', 1], ['cyanide, at C', { chain: [[6, -1], N], orders: [3] }, 'a', 0], ['hydride', { chain: [[1, -1]] }, 'a', 0],
  // metals
  ['magnesium metal', { chain: [[12]] }, 'a', 0], ['zinc metal', { chain: [[30]] }, 'a', 0],
  // electron-rich σ bonds: organometallics and metal hydrides
  ['a Grignard reagent’s C–Mg', { chain: [C, [12], [35]] }, 'b', 0], ['an alkyllithium’s C–Li', { chain: [C, C, [3]] }, 'b', 1], ['a cuprate’s C–Cu', { chain: [C, [29, -1], C] }, 'b', 0],
  ['an Al–H of AlH4−', { chain: [[1], [13, -1], [1]], side: [[1, 1], [1, 1]] }, 'b', 0], ['a B–H of BH4−', { chain: [[1], [5, -1], [1]], side: [[1, 1], [1, 1]] }, 'b', 0], ['sodium hydride', { chain: [[11], [1]] }, 'b', 0],
  // electron-rich π bonds
  ['an enol', { chain: [C, C, O], orders: [2, 1] }, 'b', 0], ['an enolate’s C=C', { chain: [C, C, [8, -1]], orders: [2, 1] }, 'b', 0], ['an enamine', { chain: [C, C, N, C], orders: [2, 1, 1] }, 'b', 0], ['an ynamine', { chain: [C, C, C, N], orders: [1, 3, 1] }, 'b', 1],
  // simple π bonds and rings
  ['an alkene', { chain: [C, C], orders: [2] }, 'b', 0], ['a diene', { chain: [C, C, C, C], orders: [2, 1, 2] }, 'b', 0], ['an alkyne', { chain: [C, C], orders: [3] }, 'b', 0], ['an allene', { chain: [C, C, C], orders: [2, 2] }, 'b', 0],
  ['benzene', benzene, 'b', 0], ['benzene with aromatic bonds', { ...benzene, orders: [1.5, 1.5, 1.5, 1.5, 1.5, 1.5] }, 'b', 0], ['a cyclopropane’s C–C', { chain: [C, C, C], ring: true }, 'b', 0],
];
/** Each sink, and the atom an arrow from hydroxide goes to; then the bond that breaks and the atom its pair goes to, where one does. */
const SINKS: [string, Mol, number, [bond: number, to: number]?][] = [
  // electron-deficient species
  ['a carbocation', { chain: [C, [6, 1], C], side: [[1, 6]] }, 1], ['H+', { chain: [[1, 1]] }, 0], ['BF3', { chain: [[9], [5], [9]], side: [[1, 9]] }, 1], ['AlCl3', { chain: [[17], [13], [17]], side: [[1, 17]] }, 1], ['Hg2+', { chain: [[80, 2]] }, 0], ['Mg2+', { chain: [[12, 2]] }, 0],
  // weak single bonds
  ['HCl', { chain: [[1], [17]] }, 0, [0, 1]], ['the H of acetic acid', { chain: [C, C, O, [1]], side: [[1, 8, 2]] }, 3, [2, 2]], ['hydronium', { chain: [[1], [8, 1], [1]], side: [[1, 1]] }, 0, [0, 1]],
  ['a disulfide', { chain: [C, [16], [16], C] }, 1, [1, 2]], ['hydrogen peroxide', { chain: [O, O] }, 0, [0, 1]], ['bromine', { chain: [[35], [35]] }, 0, [0, 1]], ['HOCl', { chain: [O, [17]] }, 1, [0, 0]],
  ['bromoethane', { chain: [C, C, [35]] }, 1, [1, 2]], ['iodomethane', { chain: [C, [53]] }, 0, [0, 1]], ['a protonated alcohol', { chain: [C, C, [8, 1]] }, 1, [1, 2]], ['a sulfonium ion', { chain: [C, [16, 1], C], side: [[1, 6]] }, 0, [0, 1]], ['an epoxide', { chain: [C, C, O], ring: true }, 0, [2, 2]], ['a ketal', { chain: [C, O, C, O, C], side: [[2, 6], [2, 6]] }, 2, [1, 1]],
  // polarized multiple bonds
  ['an aldehyde', { chain: [C, C, O], orders: [1, 2] }, 1, [1, 2]], ['an imine', { chain: [C, C, N], orders: [1, 2] }, 1, [1, 2]], ['an iminium ion', { chain: [C, [7, 1], C], orders: [2, 1], side: [[1, 6]] }, 0, [0, 1]], ['a nitrile', { chain: [C, C, N], orders: [1, 3] }, 1, [1, 2]], ['a protonated ketone', { chain: [C, C, [8, 1]], orders: [1, 2] }, 1, [1, 2]],
  ['an enone, at its β carbon', { chain: [C, C, C, O], orders: [2, 1, 2] }, 0], ['an ynoate, at its β carbon', { chain: [C, C, C, O], orders: [3, 1, 2], side: [[2, 8]] }, 0], ['a ketene', { chain: [C, C, O], orders: [2, 2] }, 1, [1, 2]], ['carbon dioxide', { chain: [O, C, O], orders: [2, 2] }, 1, [0, 0]], ['an isocyanate', { chain: [C, N, C, O], orders: [1, 2, 2] }, 2, [2, 3]],
  // the same with a leaving group
  ['an acyl chloride', { chain: [C, C, [17]], side: [[1, 8, 2]] }, 1, [1, 2]], ['an anhydride', { chain: [C, C, O, C, C], side: [[1, 8, 2], [3, 8, 2]] }, 1, [1, 2]], ['a vinylogous acyl chloride', { chain: [[17], C, C, C, O], orders: [1, 2, 1, 2] }, 1, [0, 0]], ['cyanogen bromide', { chain: [[35], C, N], orders: [1, 3] }, 1, [0, 0]],
  // others Grossman names
  ['an acylium ion', { chain: [C, C, [8, 1]], orders: [1, 3] }, 1, [1, 2]], ['the nitronium ion', { chain: [O, [7, 1], O], orders: [2, 2] }, 1, [0, 0]], ['sulfur trioxide', { chain: [O, [16], O], orders: [2, 2], side: [[1, 8, 2]] }, 1, [0, 0]],
];

describe('electron sources', () => {
  it.each(SOURCES)('an arrow starts at %s', (_name, mol, kind, i) => {
    const doc = new Doc();
    const { from, c } = doc.edit('build', () => {
      const s = place(doc, mol, 150, 200), to = place(doc, { chain: [C, [53]] }, 150, 200 + 4 * L);
      return { from: kind === 'a' ? { atom: s.at[i] } : { bond: s.bonds[i] }, c: to.at[0] };
    });
    const got = dragged(doc, from, { atom: c });
    expect(got.said).toBe('');
    expect(got.head).toContain(c);
    // (a lone pair's arrow is stuck to its atom, a bond's to both of its atoms)
    if ('atom' in from) expect(got.tail?.[0]).toBe(from.atom);
    else expect(got.tail).toEqual(expect.arrayContaining(ends(doc, from.bond)));
  });

  it('a radical’s electron, a bond and a metal start a fishhook', () => {
    for (const [mol, from] of [[{ chain: [C, [6, 0, { radical: 'doublet' }]] }, { a: 1 }], [{ chain: [[35], [35]] }, { b: 0 }], [{ chain: [[11]] }, { a: 0 }]] as [Mol, { a?: number; b?: number }][]) {
      const doc = new Doc();
      const x = doc.edit('build', () => { const s = place(doc, mol, 150, 200), t = place(doc, { chain: [C, C], orders: [2] }, 150, 200 + 4 * L); return { s, c: t.at[0] }; });
      const got = dragged(doc, from.a !== undefined ? { atom: x.s.at[from.a] } : { bond: x.s.bonds[from.b!] }, { atom: x.c }, 'arrow-fishhook');
      expect(got.said).toBe('');
      expect(got.tail).not.toBeNull();
      expect(got.head).toContain(x.c);
    }
  });

  it('there are none at a carbocation or an ammonium ion', () => {
    for (const mol of [{ chain: [C, [6, 1], C] }, { chain: [C, [7, 1]] }] as Mol[]) {
      const doc = new Doc();
      const x = doc.edit('build', () => ({ s: place(doc, mol, 150, 200), t: place(doc, { chain: [C, [53]] }, 150, 200 + 4 * L) }));
      expect(dragged(doc, { atom: x.s.at[1] }, { atom: x.t.at[0] }).tail).toBeNull();
    }
  });

  it('BH4− with its hydrogens not drawn gives one of its bonds to them', () => {
    const doc = new Doc();
    const x = doc.edit('build', () => ({ b: doc.addAtom(150, 200, 5, { charge: -1 }).id, t: place(doc, { chain: [C, O], orders: [2] }, 150, 200 + 4 * L) }));
    const got = dragged(doc, { atom: x.b }, { atom: x.t.at[0] });
    expect(got.said).toBe('');
    expect(got.tail).toEqual(expect.arrayContaining([x.b, [...doc.atoms.values()].find((a) => a.z === 1)!.id]));
  });
});

describe('electron sinks', () => {
  it.each(SINKS)('an arrow ends at %s', (_name, mol, i, gives) => {
    const doc = new Doc();
    const { nu, s } = doc.edit('build', () => ({ nu: doc.addAtom(150, 200 - 4 * L, 8, { charge: -1 }).id, s: place(doc, mol, 150, 200) }));
    const got = dragged(doc, { atom: nu }, { atom: s.at[i] });
    expect(got.said).toBe('');
    expect(got.tail?.[0]).toBe(nu);
    expect(got.head?.[0]).toBe(s.at[i]);
    if (!gives) return;
    // and the bond that gives way sends its pair to the atom that takes it
    const two = new Doc();
    const t = two.edit('build', () => place(two, mol, 150, 200)), leave = dragged(two, { bond: t.bonds[gives[0]] }, { atom: t.at[gives[1]] });
    expect(leave.said).toBe('');
    expect(leave.tail).toEqual(expect.arrayContaining(ends(two, t.bonds[gives[0]])));
    expect(leave.head?.[0]).toBe(t.at[gives[1]]);
  });

  it('there is none at a lone chloride or an alkoxide’s O−', () => {
    for (const [mol, i] of [[{ chain: [[17, -1]] }, 0], [{ chain: [C, [8, -1]] }, 1]] as [Mol, number][]) {
      const doc = new Doc();
      const x = doc.edit('build', () => ({ nu: doc.addAtom(150, 200 - 4 * L, 8, { charge: -1 }).id, s: place(doc, mol, 150, 200) }));
      expect(dragged(doc, { atom: x.nu }, { atom: x.s.at[i] }).head).toBeNull();
    }
  });
});
