// @vitest-environment jsdom
//
// Canvas lows (batch 1297): picking through a held figure (a locked or hidden figure, Lock Structures, a ChemDraw
// object hidden in PowerPoint), undo step names that match their commands, a salt grouped from typed ions,
// Map Atoms' partner cache, and two template thumbnail counts. One describe per fix; every drawing is built here.
// The chemistry in the tests is textbook (no source needed where a value is a count of atoms or a name).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { COMMAND_NAMES } from '../src/editor/keymap';
import { haptoTarget } from '../src/chem/hapto';
import { sceneOf } from '../src/morph/scene';
import { chemMap } from '../src/morph/atom-map';
import { kindOf } from '../src/morph/kind';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

const OLE = { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, renderer, p: ed as unknown as Any };
}

/** A hexagon of carbons (30 units from its middle) with alternate double bonds, at (cx, cy). */
function hexagon(doc: Doc, cx: number, cy: number, r = 30): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return ids;
}
/** A ring held in a locked (or hidden) Newman-style figure frame, or hidden as a ChemDraw object from PowerPoint. */
function heldRing(how: 'locked' | 'hidden' | 'ole', at = { x: 200, y: 200 }) {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = hexagon(doc, at.x, at.y);
    if (how === 'ole') for (const id of ids) doc.updateAtom(id, { ole: OLE });
    else doc.addShape({ kind: 'rect', x1: at.x - 50, y1: at.y - 50, x2: at.x + 50, y2: at.y + 50, energy: {} as never, [how]: true, frame: { atoms: ids, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
  });
  return { doc, ids };
}
const HOW = ['locked', 'hidden', 'ole'] as const;

describe('Set as Focal Point ▸ a held figure\'s ring is not picked', () => {
  for (const how of HOW) {
    it(`takes no ring of a ${how} figure`, () => {
      const { doc } = heldRing(how);
      const { p } = editor(doc);
      expect(p.focalSpotAt({ x: 200, y: 200 })).toBeNull();
    });
  }
  it('takes no ring through Lock Structures', () => {
    const { doc } = heldRing('hidden');
    doc.edit('x', () => { for (const s of doc.shapes.values()) doc.updateShape(s.id, { hidden: false, locked: false }); });
    const { ed, p } = editor(doc);
    ed.structuresLocked = true;
    expect(p.focalSpotAt({ x: 200, y: 200 })).toBeNull();
  });
  it('still takes a free ring', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200); });
    const { p } = editor(doc);
    expect(p.focalSpotAt({ x: 200, y: 200 })).toHaveLength(6);
    expect(ids).toHaveLength(6);
  });
});

describe('Right-click ▸ a held small ring inside a free larger ring picks the larger ring', () => {
  // a free hexagon of side 30 with a small held hexagon of side 10 at its middle
  const build = (how: 'locked' | 'ole') => {
    const doc = new Doc();
    let big: number[] = [], small: number[] = [];
    doc.edit('Draw', () => {
      big = hexagon(doc, 200, 200, 30);
      small = hexagon(doc, 200, 200, 10);
      if (how === 'ole') for (const id of small) doc.updateAtom(id, { ole: OLE });
      else doc.addShape({ kind: 'rect', x1: 185, y1: 185, x2: 215, y2: 215, energy: {} as never, locked: true, frame: { atoms: small, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, big, small };
  };
  for (const how of ['locked', 'ole'] as const) {
    it(`picks the free ring round a ${how} one`, () => {
      const { doc, big } = build(how);
      const { ed, renderer } = editor(doc);
      const s = renderer.toScreen({ x: 200, y: 216 });
      ed.contextPick(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, button: 2 }));
      expect([...ed.sel.atoms].sort()).toEqual([...big].sort());
    });
  }
});

describe('Variable attachment ▸ a held figure\'s ring takes no attachment, drag or preview', () => {
  for (const how of HOW) {
    it(`adds nothing to a ${how} figure's ring`, () => {
      const { doc } = heldRing(how);
      const { p } = editor(doc);
      const before = doc.atoms.size;
      p.dragVariable({ start: { x: 400, y: 400 }, last: { x: 200, y: 200 } }, { x: 200, y: 200 });
      expect(doc.atoms.size).toBe(before);
    });
    it(`finds no ring of a ${how} figure for the preview`, () => {
      const { doc } = heldRing(how);
      const { p } = editor(doc);
      expect(p.ringAt({ x: 200, y: 200 })).toBeNull();
    });
  }
});

describe('Hapto drag ▸ no π-system in a held figure', () => {
  for (const how of HOW) {
    it(`snaps to no ring, bond or ring middle of a ${how} figure`, () => {
      const { doc, ids } = heldRing(how);
      const { p } = editor(doc);
      const a = doc.atoms.get(ids[0])!, b = doc.atoms.get(ids[1])!;
      expect(p.haptoEnd({ x: 200, y: 200 }).pi).toBeUndefined();
      expect(p.haptoEnd({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }).pi).toBeUndefined();
    });
  }
  it('haptoTarget leaves out what the caller says can\'t be picked', () => {
    const { doc, ids } = heldRing('ole');
    expect(haptoTarget(doc, { x: 200, y: 200 })).not.toBeNull();
    expect(haptoTarget(doc, { x: 200, y: 200 }, undefined, (id) => !ids.includes(id))).toBeNull();
  });
});

describe('Text to Atom ▸ typed text never labels a held figure\'s atom', () => {
  for (const how of HOW) {
    it(`leaves a ${how} figure's atom as it is`, () => {
      const { doc, ids } = heldRing(how);
      let cap = 0;
      doc.edit('Text', () => { cap = doc.addCaption({ x: 230, y: 200, runs: [{ text: 'OMe' }], justify: 'left' } as never).id; });
      const { p } = editor(doc);
      const a = doc.atoms.get(ids[0])!;
      p.labelFromText(cap, 'OMe', { x: a.x, y: a.y });
      for (const id of ids) expect(doc.atoms.get(id)!.label ?? null).toBeNull();
    });
  }
  it('still labels a free atom', () => {
    const doc = new Doc();
    let ids: number[] = [], cap = 0;
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200); cap = doc.addCaption({ x: 230, y: 200, runs: [{ text: 'OMe' }], justify: 'left' } as never).id; });
    const { p } = editor(doc);
    const a = doc.atoms.get(ids[0])!;
    expect(p.labelFromText(cap, 'OMe', { x: a.x, y: a.y })).toBe(true);
    expect(doc.atoms.get(ids[0])!.label).not.toBeNull();
  });
});

describe('Figure preflight ▸ selecting an issue leaves out held atoms, text and arrows', () => {
  it('selects nothing of a locked figure with its text and arrow', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ids = hexagon(doc, 200, 200);
      const c = doc.addCaption({ x: 160, y: 160, runs: [{ text: 'TS' }], justify: 'left' } as never).id;
      const r = doc.addArrow({ tail: { x: 160, y: 240 }, head: { x: 240, y: 240 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 4, headWidth: 1.5 } as never).id;
      doc.addShape({ kind: 'rect', x1: 150, y1: 150, x2: 250, y2: 250, energy: {} as never, locked: true, frame: { atoms: ids, captions: [c], arrows: [r], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const { ed } = editor(doc);
    const sel = ed.touching([{ x1: 100, y1: 100, x2: 300, y2: 300 }]);
    expect(sel.atoms.size + sel.bonds.size + sel.captions.size + sel.arrows.size).toBe(0);
  });
  it('selects nothing through Lock Structures, and still selects a free ring', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { hexagon(doc, 200, 200); });
    const { ed } = editor(doc);
    expect(ed.touching([{ x1: 100, y1: 100, x2: 300, y2: 300 }]).atoms.size).toBe(6);
    ed.structuresLocked = true;
    expect(ed.touching([{ x1: 100, y1: 100, x2: 300, y2: 300 }]).atoms.size).toBe(0);
  });
});

describe('Keyboard highlight ▸ never on or stepping into a held atom', () => {
  it('drops a highlight on an atom that has since been held', () => {
    const { doc, ids } = heldRing('locked');
    const { ed } = editor(doc);
    ed.setKeyHot({ kind: 'atom', id: ids[0] });
    expect(ed.hotspot()).toBeNull();
  });
  it('drops a highlight on a bond of a hidden ChemDraw object', () => {
    const { doc } = heldRing('ole');
    const { ed } = editor(doc);
    ed.setKeyHot({ kind: 'bond', id: [...doc.bonds.keys()][0] });
    expect(ed.hotspot()).toBeNull();
  });
  it('keeps a highlight on a free atom', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200); });
    const { ed } = editor(doc);
    ed.setKeyHot({ kind: 'atom', id: ids[0] });
    expect(ed.hotspot()).toEqual({ kind: 'atom', id: ids[0] });
  });
  it('steps no further than the last atom that is drawn (a chain end hidden as a ChemDraw object)', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 3; i++) ids.push(doc.addAtom(100 + 14.4 * i, 100).id);
      doc.addBond(ids[0], ids[1]); doc.addBond(ids[1], ids[2]);
      doc.updateAtom(ids[2], { ole: OLE });
    });
    const { p } = editor(doc);
    const right = { x: 1, y: 0 };
    expect(p.hotspotStep({ kind: 'atom', id: ids[1] }, right)).toBeNull();
    expect(p.hotspotStep({ kind: 'atom', id: ids[0] }, right)?.kind).toBe('bond');
  });
});

describe('Nothing selected ▸ Lock Structures leaves structures out of Clean Up, chain ends and rings', () => {
  const chain = () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + 12.5 * i, 100 + (i % 2) * 7.2).id);
      for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1]);
    });
    return { doc, ids };
  };
  it('Clean Up has no structure to work on', () => {
    const { doc } = chain();
    const { ed } = editor(doc);
    expect(ed.cleanUpTargets()).toHaveLength(1);
    ed.structuresLocked = true;
    expect(ed.cleanUpTargets()).toEqual([]);
  });
  it('Show/Hide Terminal Methyls changes nothing', () => {
    const { doc } = chain();
    const { ed } = editor(doc);
    ed.structuresLocked = true;
    const v = doc.version;
    ed.toggleChainEnds();
    expect(doc.version).toBe(v);
    expect(ed.shownAtoms()).toEqual([]);
  });
  it('a locked figure\'s structure is left out of what a command with nothing selected works on', () => {
    const { doc } = heldRing('locked');
    const { ed } = editor(doc);
    expect(ed.shownAtoms()).toEqual([]);
  });
});

describe('Undo step names ▸ the name of the command', () => {
  const chain = () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + 12.5 * i, 100 + (i % 2) * 7.2).id);
      for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1]);
    });
    return { doc, ids };
  };
  it('Repeat Last Label', () => {
    const { doc, ids } = chain();
    const { ed } = editor(doc);
    // (the label last typed, as the label box leaves it)
    ed.editLabel(ids[0]);
    const box = document.querySelector<HTMLElement>('.label-input')!;
    box.textContent = 'NHAc';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(ed.repeatLabel([ids[3]])).toBe(true);
    expect(doc.undoLabel).toBe(COMMAND_NAMES['repeat-label']);
  });
  it('Show/Hide Terminal Methyls', () => {
    const { doc } = chain();
    const { ed } = editor(doc);
    ed.toggleChainEnds();
    expect(doc.undoLabel).toBe(COMMAND_NAMES['chain-ends']);
  });
  it('Show/Hide Explicit Hydrogens', () => {
    const { doc } = chain();
    const { ed } = editor(doc);
    // (an atom picked: its hydrogens are drawn as atoms)
    ed.selectOnly({ kind: 'atom', id: [...doc.atoms.keys()][1] });
    ed.toggleHydrogens();
    expect(doc.undoLabel).toBe(COMMAND_NAMES['explicit-h']);
  });
  it('Show Reaction Roles', () => {
    const doc = new Doc();
    let arrow = 0, caption = 0;
    doc.edit('Draw', () => {
      caption = doc.addCaption({ x: 200, y: 80, runs: [{ text: 'heat' }], justify: 'left' } as never).id;
      arrow = doc.addArrow({ tail: { x: 160, y: 100 }, head: { x: 240, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 4, step: { reactants: [], products: [], above: [], below: [], plusses: [] } } as never).id;
    });
    const { ed } = editor(doc);
    ed.selectOnly({ kind: 'caption', id: caption });
    expect(ed.setReactionRole(arrow, 'above')).toBe(true);
    expect(doc.undoLabel).toBe(COMMAND_NAMES['show-roles']);
    expect(ed.resetReactionRoles(arrow)).toBeUndefined();
    expect(doc.undoLabel).toBe(COMMAND_NAMES['show-roles']);
  });
  it('Set as Focal Point', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { hexagon(doc, 200, 200); });
    const { ed } = editor(doc);
    ed.selectOnly({ kind: 'atom', id: [...doc.atoms.keys()][0] });
    expect(ed.setFocalPoint()).toBe(true);
    expect(doc.undoLabel).toBe(COMMAND_NAMES['set-focal-point']);
  });
});

describe('Group counterions ▸ the partner of a typed ion', () => {
  const at = '../src/chem/counterion';
  // Sodium chloride: Na is +1 and chloride is −1 (any general chemistry text)
  const boxes = (doc: Doc) => (n: number) => { const c = doc.captions.get(n)!; return { x1: c.x, y1: c.y - 5, x2: c.x + 20, y2: c.y + 5 }; };
  const cation = (doc: Doc, x: number, y: number) => doc.addCaption({ x, y, runs: [{ text: 'Na+' }], justify: 'left' } as never).id;
  const chargeOf = (doc: Doc) => (n: number) => (doc.captions.has(n) && doc.captions.get(n)!.runs.some((r) => r.text.includes('Na')) ? 1 : null);

  it('finds a drawn chloride beside a typed sodium ion, as before', async () => {
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/counterion');
    const doc = new Doc();
    let cl = 0, na = 0;
    doc.edit('Draw', () => { cl = doc.addAtom(100, 100, 17, { charge: -1 } as never).id; na = cation(doc, 120, 100); });
    expect(m.counterionPartner(doc, na, 1, boxes(doc), chargeOf(doc))?.atoms).toEqual([cl]);
  });
  it('passes over a chloride hidden as a ChemDraw object', async () => {
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/counterion');
    const doc = new Doc();
    let na = 0;
    doc.edit('Draw', () => { doc.addAtom(100, 100, 17, { charge: -1, ole: OLE } as never); na = cation(doc, 120, 100); });
    expect(m.counterionPartner(doc, na, 1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('passes over a hidden text box holding an anion', async () => {
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/counterion');
    const doc = new Doc();
    let na = 0;
    doc.edit('Draw', () => {
      na = cation(doc, 120, 100);
      doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Cl-' }], justify: 'left', hidden: true } as never);
    });
    expect(m.counterionPartner(doc, na, 1, boxes(doc), (n) => (n === na ? 1 : -1))).toBeNull();
  });
  it('does not add a second sodium ion to a salt that is neutral already', async () => {
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/counterion');
    const doc = new Doc();
    let second = 0;
    doc.edit('Draw', () => {
      doc.addAtom(100, 100, 17, { charge: -1, grp: 1 } as never);
      const first = cation(doc, 100, 100);
      doc.updateCaption(first, { grp: 1 });
      second = cation(doc, 130, 100);
    });
    expect(m.counterionPartner(doc, second, 1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('still adds a second chloride to calcium chloride\'s first (Ca is +2, Cl is −1: one Cl leaves +1)', async () => {
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/counterion');
    const doc = new Doc();
    let ca = 0;
    doc.edit('Draw', () => {
      ca = doc.addAtom(100, 100, 20, { charge: 2, grp: 1 } as never).id;
      doc.addAtom(70, 100, 17, { charge: -1, grp: 1 } as never);
    });
    const cap = doc.edit('Draw', () => doc.addCaption({ x: 110, y: 100, runs: [{ text: 'Cl-' }], justify: 'left' } as never).id);
    const found = m.counterionPartner(doc, cap, -1, boxes(doc), (n) => (n === cap ? -1 : null));
    expect(found?.atoms.sort()).toEqual([ca]);
  });
});

describe('Map Atoms ▸ the partner cache tells Boc from CO2tBu', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  it('maps a CO2tBu label to the carbon drawn plainly even when a Boc label of the same group comes first', () => {
    const doc = new Doc();
    let boc = 0, ester = 0, c1 = 0, c2 = 0;
    doc.edit('Draw', () => {
      boc = doc.addAtom(0, 0, 6, { label: 'Boc' } as never).id;
      ester = doc.addAtom(14, 0, 6, { label: 'CO2tBu' } as never).id;
      doc.addBond(boc, ester);
      c1 = doc.addAtom(300, 0, 6).id; c2 = doc.addAtom(314, 0, 6).id;
      doc.addBond(c1, c2);
    });
    // (one group, spelled two ways: the same key, but a different main atom in the buckets)
    const kb = kindOf({ z: 6, label: 'Boc', isotope: 0 }, 1), ke = kindOf({ z: 6, label: 'CO2tBu', isotope: 0 }, 1);
    expect(kb.key).toBe(ke.key);
    expect(kb.main).not.toBe(ke.main);
    const r = new Renderer(noCanvas, noCanvas);
    const m = chemMap(doc, sceneOf(doc, [boc, ester], r), sceneOf(doc, [c1, c2], r), new Map());
    expect(m.get(String(ester))).toBeDefined();
  });
});

describe('Template thumbnails ▸ hydrogens as the drawing counts them', () => {
  const drawnText = (r: Renderer, doc: Doc, ids: number[]) => ids.map((id) => r.atomInfo(doc, doc.atoms.get(id)!).layout?.runs.map((x) => x.text).join('') ?? '').join('');
  const hydrogens = (text: string) => [...text].filter((c) => c === 'H' || /[0-9₀-₉]/.test(c)).join('');
  const labels = (svg: string) => (svg.match(/>[^<]+</g) ?? []).map((s) => s.slice(1, -1)).join('');
  it('counts an onium across an ionic bond as no ylide\'s: the amide N on Pd keeps no extra H', () => {
    // Pd–NH⁻ with Me4N⁺ held to the N by an ionic bond. Only a bonded saturated onium makes the N⁻ an L donor that
    // keeps its hydrogens (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section 13.3.1); an ionic
    // bond is not a bond that counts, so the thumbnail must write what the drawing writes (Doc.valenceSum).
    const atoms: Template['atoms'] = [[0, 0, 'Pd'], [1, 0, 'N', -1], [2, 0, 'N', 1], [3, 0, 'C'], [2, 1, 'C'], [2, -1, 'C'], [1, 1, 'C']];
    const bonds: Template['bonds'] = [[0, 1, 1], [1, 2, 1, 'ionic'], [2, 3, 1], [2, 4, 1], [2, 5, 1], [2, 6, 1]];
    const t = { id: 'x', name: 'x', group: 'own', atoms, bonds, attach: 0 } as unknown as Template;
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (const [x, y, el, charge] of atoms) ids.push(doc.addAtom(x * 14.4, y * 14.4, el === 'Pd' ? 46 : el === 'N' ? 7 : 6, { charge: charge ?? 0 } as never).id);
      for (const [a, b, o, d] of bonds) doc.addBond(ids[a], ids[b], o, d);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    // the hydrogens the drawing writes on its atoms are the ones the thumbnail writes
    expect(hydrogens(labels(templateIcon(t, 120)))).toBe(hydrogens(drawnText(r, doc, ids)));
  });
  it('counts an aromatic radical atom\'s electron once', () => {
    const ring = (rad?: 'doublet'): Template => ({ id: 'x', name: 'x', group: 'own', atoms: [[0, 0, 'S', 0, undefined, rad ? { rad } : undefined], [1, 0, 'C'], [1.5, 0.87, 'C'], [1, 1.73, 'C'], [0, 1.73, 'C'], [-0.5, 0.87, 'C']], bonds: [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5], [3, 4, 1.5], [4, 5, 1.5], [5, 0, 1.5]], attach: 0 } as unknown as Template);
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      [[0, 0], [14, 0], [21, 12], [14, 24], [0, 24], [-7, 12]].forEach(([x, y], i) => ids.push(doc.addAtom(x, y, i === 0 ? 16 : 6, i === 0 ? { radical: 'doublet' } as never : {}).id));
      for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], 1.5);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    expect(hydrogens(labels(templateIcon(ring('doublet'), 120)))).toBe(hydrogens(drawnText(r, doc, ids)));
  });
});
