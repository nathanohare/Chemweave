// @vitest-environment jsdom
//
// Canvas editor fixes from an outside review: descriptor signatures that tell regioisomers apart,
// a 3-D rotation that draws a centre's hydrogen, circled charges and radical-ion signs that always
// say the atom's charge, previews measured on their own page, chart arrows that are not reaction
// steps, mechanism arrows that bend the way the pointer swings, atoms that don't join multicentre
// points or move with a picked frame into others, and the . key placed as the Attachment Point command.

import { beforeAll, describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { Editor, removeShapeAndCharge } from '../src/editor/editor';

import { Renderer } from '../src/render/renderer';
import { descriptorSig, descriptorSigNow, structureSig } from '../src/editor/attached';
import type { RepeatGroup } from '../src/chem/polymer';
import { sheetTurn, stillMeans, type PerspectiveHost } from '../src/editor/perspective';
import { toMolfile } from '../src/chem/molfile';
import { plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { planCleanUp } from '../src/chem/scheme-layout';
import { writeCdxml } from '../src/io/cdxml-write';
import { ENERGY_DEFAULTS } from '../src/design/energy';
import { plainReactionArrow } from '../src/chem/arrow-text';
import { POINTS } from '../src/editor/arrange';
import { arcCenter, angleOf, fromAngle, add, sub } from '../src/geom';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (molblock: string): string | null => {
  const m = RDKit.get_mol(molblock);
  try { return m?.is_valid() ? m.get_smiles() : null; } finally { m?.delete(); }
};

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const a = r.toScreen(from), b = r.toScreen(to);
    overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true }));
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true }));
    for (let i = 1; i <= 5; i++) {
      const x = a.x + (b.x - a.x) * i / 5, y = a.y + (b.y - a.y) * i / 5;
      overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, buttons: 1, bubbles: true }));
    }
    overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, button: 0, bubbles: true }));
  };
  return { doc, ed, r, drag };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (ed: Editor): any => ed;

/** A benzene ring (alternating bonds) with methyls on the ring atoms numbered in `on` (1 to 6). */
function xylene(on: number[]): { doc: Doc; ids: Set<number> } {
  const doc = new Doc();
  const ids = new Set<number>();
  doc.edit('Build', () => {
    const L = 14.4;
    const ring: number[] = [];
    for (let i = 0; i < 6; i++) ring.push(doc.addAtom(L * Math.cos(i * Math.PI / 3), L * Math.sin(i * Math.PI / 3)).id);
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 1 : 2);
    for (const k of on) {
      const t = (k - 1) * Math.PI / 3;
      const me = doc.addAtom(2 * L * Math.cos(t), 2 * L * Math.sin(t));
      doc.addBond(ring[k - 1], me.id, 1);
    }
    for (const a of doc.atoms.keys()) ids.add(a);
  });
  return { doc, ids };
}

describe('descriptor signatures', () => {
  it('tell regioisomers apart', () => {
    // o-xylene (1,2-dimethylbenzene) and m-xylene (1,3-dimethylbenzene) are different compounds
    // with the same atoms and bonds (IUPAC Nomenclature of Organic Chemistry 2013, P-31.1.4)
    const o = xylene([1, 2]), m = xylene([1, 3]);
    expect(structureSig(o.doc, o.ids)).not.toBe(structureSig(m.doc, m.ids));
    // the same structure built again is the same
    expect(structureSig(o.doc, o.ids)).toBe(structureSig(xylene([1, 2]).doc, o.ids));
    // p-xylene (1,4-) too, and 1,2,3- and 1,2,4-trimethylbenzene (hemimellitene and
    // pseudocumene), isomers with the same atoms and bonds (same source)
    const p = xylene([1, 4]);
    expect(new Set([o, m, p].map((x) => structureSig(x.doc, x.ids))).size).toBe(3);
    const t3 = xylene([1, 2, 3]), t4 = xylene([1, 2, 4]);
    expect(structureSig(t3.doc, t3.ids)).not.toBe(structureSig(t4.doc, t4.ids));
  });

  it('are the same with a bond drawn the other way round', () => {
    // ethanol, C–C–O, its C–C bond drawn from either end
    const build = (flip: boolean) => {
      const doc = new Doc();
      doc.edit('Build', () => {
        const c1 = doc.addAtom(0, 0).id, c2 = doc.addAtom(12.5, 7.2).id, o = doc.addAtom(25, 0, 8).id;
        doc.updateAtom(o, { label: 'OH' });
        doc.addBond(flip ? c2 : c1, flip ? c1 : c2);
        doc.addBond(c2, o);
      });
      return { doc, ids: new Set(doc.atoms.keys()) };
    };
    const p = build(false), q = build(true);
    expect(structureSig(p.doc, p.ids)).toBe(structureSig(q.doc, q.ids));
  });

  it('of a long chain are quick to work out', () => {
    // a chain of 2000 carbons, drawn atom by atom (as a polymer might be)
    const doc = new Doc();
    doc.edit('Build', () => {
      let last = doc.addAtom(0, 0).id;
      for (let i = 1; i < 2000; i++) { const a = doc.addAtom(i * 12.5, i % 2 ? 7.2 : 0).id; doc.addBond(last, a); last = a; }
    });
    const ids = new Set(doc.atoms.keys());
    const t0 = performance.now();
    descriptorSig(doc, ids, POINTS, [], true);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('tell a dative bond turned round', () => {
    const build = (flip: boolean) => {
      const doc = new Doc();
      doc.edit('Build', () => {
        const n = doc.addAtom(0, 0, 7), b = doc.addAtom(14.4, 0, 5);
        doc.addBond(flip ? b.id : n.id, flip ? n.id : b.id, 1, 'dative');
      });
      return { doc, ids: new Set(doc.atoms.keys()) };
    };
    const p = build(false), q = build(true);
    expect(structureSig(p.doc, p.ids)).not.toBe(structureSig(q.doc, q.ids));
  });

  it('tell which atoms a repeat bracket holds', () => {
    const { doc, ids } = xylene([1, 3]);
    const all = [...ids];
    // a ring atom with a methyl and one without, in brackets with the same label and counts
    const group = (inner: number): RepeatGroup => ({ label: undefined as never, other: undefined as never, text: 'n', count: null, poly: [], spines: [], inner: [inner], crossing: [] });
    expect(descriptorSig(doc, ids, POINTS, [group(all[0])])).not.toBe(descriptorSig(doc, ids, POINTS, [group(all[1])]));
  });

  it('tell which bonds a repeat bracket crosses', () => {
    const { doc, ids } = xylene([1, 3]);
    // the first ring atom (with a methyl) in brackets that cross its bond to the methyl, or its
    // bond to the next ring atom: the same atoms held, the same number of bonds crossed
    const ring = [...ids].slice(0, 6), me = [...ids][6];
    const group = (out: number): RepeatGroup => ({ label: undefined as never, other: undefined as never, text: 'n', count: null, poly: [], spines: [], inner: [ring[0]], crossing: [{ bond: doc.bondBetween(ring[0], out)!.id, inner: ring[0] }] as never });
    expect(descriptorSig(doc, ids, POINTS, [group(me)])).not.toBe(descriptorSig(doc, ids, POINTS, [group(ring[1])]));
  });

  it('take up a signature saved the older way while the structure is as it was', () => {
    const { doc, ids } = xylene([1, 2]);
    const a = { role: 'descriptors' as const, atoms: [...ids], side: 'below' as const, gap: 4, shift: 0, show: ['formula' as const], sig: descriptorSig(doc, ids, POINTS, [], false, true) };
    expect(descriptorSigNow(doc, a, ids, POINTS, []).current).toBe(true);
    expect(a.sig).toBe(descriptorSig(doc, ids, POINTS, []));
  });
});

describe('a 3-D rotation that draws a centre\'s hydrogen', () => {
  it('still means the same structure', async () => {
    // bromochlorofluoromethane, one enantiomer: F, Cl and Br round the carbon, Br wedged
    const doc = new Doc();
    const L = 14.4;
    let c = 0, br = 0, wedge = 0;
    doc.edit('Build', () => {
      c = doc.addAtom(0, 0).id;
      const f = doc.addAtom(0, -L, 9), cl = doc.addAtom(-0.87 * L, 0.5 * L, 17);
      br = doc.addAtom(0.87 * L, 0.5 * L, 35).id;
      doc.updateAtom(f.id, { label: 'F' });
      doc.updateAtom(cl.id, { label: 'Cl' });
      doc.updateAtom(br, { label: 'Br' });
      doc.addBond(c, f.id);
      doc.addBond(c, cl.id);
      wedge = doc.addBond(c, br, 1, 'wedge').id;
    });
    const host: PerspectiveHost = { pose: () => Promise.reject(new Error('unused')), smiles: async (mb) => canon(mb) };
    const turn = sheetTurn(doc, [...doc.atoms.keys()]);
    const before = canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
    expect(before).toContain('@');
    turn.before = Promise.resolve([before]);
    // as a turn that leaves no bond to carry the wedge: the bromine's bond drawn plain and the
    // centre's hydrogen drawn hashed, pointing away, opposite the bromine
    doc.edit('3-D Rotation', () => {
      doc.updateBond(wedge, { display: 'solid' });
      const h = doc.addAtom(-0.3 * L, 0.2 * L, 1);
      doc.addBond(c, h.id, 1, 'hashWedge');
    });
    // (the same enantiomer, as the chemistry engine reads the whole drawing, its hydrogen shed
    // when the SMILES is read again: the engine keeps a wedged hydrogen drawn as an atom)
    const whole = canon(toMolfile(doc, [...doc.atoms.keys()]).molblock)!;
    expect(whole).toContain('[H]');
    expect(canon(whole)).toBe(before);
    expect(await stillMeans(doc, turn, host)).toBe(true);
  });
});

/** One nitrogen with a charge (shown in its label). */
function chargedN(charge: number) {
  const env = setup();
  let id = 0;
  env.doc.edit('Build', () => {
    const a = env.doc.addAtom(100, 100, 7);
    env.doc.updateAtom(a.id, { label: 'N', charge });
    id = a.id;
  });
  return { ...env, id };
}
const signs = (doc: Doc) => [...doc.shapes.values()].filter((s) => s.kind === 'symbol').map((s) => s.symbol);

describe('a circled charge clicked on an atom with a charge', () => {
  it('makes +1 into +2 shown in the label, with no single sign', () => {
    const { doc, ed, id } = chargedN(1);
    priv(ed).placeSymbol('CirclePlus', { kind: 'atom', id }, { x: 100, y: 100 });
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(2);
    expect(a.hideCharge).toBeFalsy();
    expect(signs(doc)).toEqual([]);
    // one step to undo
    doc.undo();
    expect(doc.atoms.get(id)!.charge).toBe(1);
  });

  it('leaves −1 neutral with no sign drawn', () => {
    const { doc, ed, id } = chargedN(-1);
    priv(ed).placeSymbol('CirclePlus', { kind: 'atom', id }, { x: 100, y: 100 });
    expect(doc.atoms.get(id)!.charge).toBe(0);
    expect(signs(doc)).toEqual([]);
  });

  it('selects the sign it leaves', () => {
    const { doc, ed, id } = chargedN(2);
    priv(ed).placeSymbol('CircleMinus', { kind: 'atom', id }, { x: 100, y: 100 });
    expect(doc.atoms.get(id)!.charge).toBe(1);
    const sign = [...doc.shapes.values()].find((x) => x.symbol === 'CirclePlus');
    expect([...ed.sel.shapes]).toEqual([sign!.id]);
  });

  it('leaves a neighbour\'s sign beside it alone', () => {
    const { doc, ed, id } = chargedN(1);
    let o = 0, minus = 0;
    doc.edit('Build', () => {
      // N⊕–O⊖, as in a nitro group drawn with circled charges, O's sign within reach of N
      doc.updateAtom(id, { hideCharge: true });
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: 92, y1: 90, x2: 96.5, y2: 94.5 });
      o = doc.addAtom(114.4, 100, 8).id;
      doc.updateAtom(o, { label: 'O', charge: -1, hideCharge: true });
      doc.addBond(id, o);
      minus = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 106.75, y1: 91.75, x2: 111.25, y2: 96.25 }).id;
    });
    // (not stuck to their atoms, as signs read from a file may be)
    doc.edit('Unpin', () => { for (const x of doc.shapes.values()) doc.updateShape(x.id, { pin: undefined }); });
    expect(doc.shapes.get(minus)!.pin).toBeUndefined();
    priv(ed).placeSymbol('CirclePlus', { kind: 'atom', id }, { x: 100, y: 100 });
    expect(doc.atoms.get(id)!.charge).toBe(2);
    expect(doc.shapes.has(minus)).toBe(true);
    expect(doc.atoms.get(o)!.charge).toBe(-1);
  });

  it('and a radical cation on an anion leaves a neutral radical, its dot drawn', () => {
    const { doc, ed, id } = chargedN(-1);
    priv(ed).placeSymbol('RadicalCation', { kind: 'atom', id }, { x: 100, y: 100 });
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(0);
    expect(a.radical).toBe('doublet');
    expect(signs(doc)).toEqual(['Electron']);
  });

  it('and a radical anion on +2 shown by two circled signs shows +1 once', () => {
    const { doc, ed, id } = chargedN(2);
    doc.edit('Build', () => {
      doc.updateAtom(id, { hideCharge: true });
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: 92, y1: 90, x2: 96.5, y2: 94.5 });
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: 103.5, y1: 90, x2: 108, y2: 94.5 });
    });
    priv(ed).placeSymbol('RadicalAnion', { kind: 'atom', id }, { x: 100, y: 100 });
    expect(doc.atoms.get(id)!.charge).toBe(1);
    expect(signs(doc)).toEqual(['RadicalCation']);
  });

  it('and a radical cation on a radical cation leaves one dot', () => {
    const { doc, ed, id } = chargedN(1);
    doc.edit('Build', () => {
      doc.updateAtom(id, { hideCharge: true, radical: 'doublet' });
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 98.5, y1: 92, x2: 101.5, y2: 92 });
    });
    priv(ed).placeSymbol('RadicalCation', { kind: 'atom', id }, { x: 100, y: 100 });
    expect(doc.atoms.get(id)!.charge).toBe(2);
    expect(signs(doc)).toEqual(['Electron']);
  });
});

describe('deleting a radical-ion sign that left its atom neutral', () => {
  it('takes the radical away and gives the charge back', () => {
    const doc = new Doc();
    let id = 0, s = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', radical: 'doublet', charge: 0, hideCharge: true });
      id = a.id;
      s = doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 104.5, y1: 92, x2: 107.5, y2: 92 }).id;
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, s));
    const a = doc.atoms.get(id)!;
    expect(a.radical).toBeUndefined();
    expect(a.charge).toBe(-1);
    expect(a.hideCharge).toBeFalsy();
  });

  it('gives back the charge it took from a −2 atom', () => {
    // (as an earlier version left a •+ placed on a dianion: −1, shown by the •+)
    const doc = new Doc();
    let id = 0, s = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', radical: 'doublet', charge: -1, hideCharge: true });
      id = a.id;
      s = doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 104.5, y1: 92, x2: 107.5, y2: 92 }).id;
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, s));
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(-2);
    expect(a.hideCharge).toBeFalsy();
    expect(a.radical).toBeUndefined();
  });

  it('takes the charge from the atom it shows, not a neutral radical nearer it', () => {
    const doc = new Doc();
    let n = 0, c = 0, s = 0;
    doc.edit('Build', () => {
      // a radical cation N•+ bonded to a neutral radical carbon, its sign nearer the carbon
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', radical: 'doublet', charge: 1, hideCharge: true });
      n = a.id;
      c = doc.addAtom(114.4, 100).id;
      doc.updateAtom(c, { radical: 'doublet' });
      doc.addBond(n, c);
      s = doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 106.5, y1: 96, x2: 109.5, y2: 96 }).id;
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, s));
    expect(doc.atoms.get(n)!.charge).toBe(0);
    expect(doc.atoms.get(n)!.radical).toBeUndefined();
    expect(doc.atoms.get(c)!.charge).toBe(0);
    expect(doc.atoms.get(c)!.radical).toBe('doublet');
  });
});

describe('a preview on a page of its own', () => {
  it('measures its own atoms, not the drawing\'s atoms of the same number', () => {
    const { doc, ed } = setup();
    let first = 0;
    doc.edit('Build', () => { const a = doc.addAtom(500, 500, 14); doc.updateAtom(a.id, { label: 'Si(CH3)3' }); first = a.id; });
    // the drawing's label is laid out (and kept) first
    expect(ed.fullMeasure().atomBoxes(doc.atoms.get(first)!).length).toBeGreaterThan(0);
    const tmp = new Doc();
    tmp.style = { ...doc.style };
    let own: Atom | undefined;
    tmp.edit('Preview', () => { own = tmp.addAtom(0, 0); tmp.addBond(own.id, tmp.addAtom(14.4, 0).id); });
    expect(own!.id).toBe(first);
    // a carbon in a chain has no label box
    expect(ed.pageMeasure(tmp).atomBoxes(own!)).toEqual([]);
  });

  it('is what an energy diagram\'s preview is laid out with', () => {
    const { ed } = setup();
    const spy = vi.spyOn(ed, 'pageMeasure');
    const out = ed.energyPreview({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120, paths: [{ name: 'A', color: '#000000', points: [{ label: 'X', g: 0 }, { label: 'Y', g: 10 }] }], brackets: [] });
    expect(spy).toHaveBeenCalledWith(out.doc);
  });
});

/** A structure, a reaction arrow and another structure in a row. */
function step() {
  const doc = new Doc();
  let arrow = 0;
  const L = doc.style.bondLength;
  doc.edit('Build', () => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0);
    doc.addBond(a.id, b.id);
    arrow = doc.addArrow({ tail: { x: 1.6 * L, y: 0 }, head: { x: 4 * L, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id;
    const c = doc.addAtom(4.6 * L, 0), d = doc.addAtom(5.6 * L, 0);
    doc.addBond(c.id, d.id);
  });
  return { doc, arrow };
}

describe('an arrow of a chart drawn in a frame', () => {
  it('is not a reaction step', () => {
    const { doc, arrow } = step();
    // (the same arrow on its own is one)
    expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc))).map((x) => x.arrow.id)).toEqual([arrow]);
    expect(planCleanUp(doc, plainMeasure(doc))).not.toBeNull();
    doc.edit('Chart', () => {
      doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: -10, x2: 1, y2: 10, filled: false, lineWidth: 0, color: '#000000', frame: { atoms: [], captions: [], arrows: [arrow], shapes: [], padX: 0, padY: 0 }, torsion: {} as never });
    });
    expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc)))).toEqual([]);
    expect(planCleanUp(doc, plainMeasure(doc))).toBeNull();
    const { ed } = setup(doc);
    expect(ed.reactionRoles(arrow)).toBeNull();
    expect(ed.sequenceRoles(arrow)).toBeNull();
  });

  it('has no step in a CDXML file, nor the side panel\'s arrow text', () => {
    const { doc, arrow } = step();
    // (the same arrow on its own is a step, and has the fields)
    expect(writeCdxml(doc)).toContain('<step');
    expect(setup(doc).ed.arrowSideText(arrow)).not.toBeNull();
    doc.edit('Chart', () => {
      doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: -10, x2: 1, y2: 10, filled: false, lineWidth: 0, color: '#000000', frame: { atoms: [], captions: [], arrows: [arrow], shapes: [], padX: 0, padY: 0 }, torsion: {} as never });
    });
    expect(writeCdxml(doc)).not.toContain('<step');
    expect(setup(doc).ed.arrowSideText(arrow)).toBeNull();
    // nor does it show text guides by default
    expect(plainReactionArrow(doc.arrows.get(arrow)!)).toBe(true);
    expect(plainReactionArrow(doc.arrows.get(arrow)!, doc)).toBe(false);
  });
});

describe('a mechanism arrow', () => {
  it('bends to the side the pointer swung out to', () => {
    const { doc, ed } = setup();
    let o = 0, c = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 8); doc.updateAtom(a.id, { label: 'O' }); o = a.id;
      c = doc.addAtom(160, 100).id;
    });
    priv(ed).tool = { kind: 'arrow', style: { sweep: 2 } };
    for (const way of [1, -1]) {
      // from the oxygen to the carbon, the pointer swung well below (way 1) or above (−1) the line
      const d = { start: { x: 100, y: 100 }, path: [{ x: 100, y: 100 }, { x: 130, y: 100 + way * 25 }, { x: 160, y: 100 }], hit: { kind: 'atom', id: o }, alt: false };
      const push = priv(ed).pushFor(d, doc.atoms.get(c)!);
      expect(push).toBeTruthy();
      expect(push.bez).toBeUndefined();
      const { center, radius } = arcCenter(push.tail, push.head, push.sweep);
      const mid = add(center, fromAngle(angleOf(sub(push.tail, center)) + push.sweep / 2, radius));
      expect(Math.sign(mid.y - 100)).toBe(way);
    }
  });
});

describe('dragging an atom', () => {
  it('does not join a multicentre point', () => {
    const { doc, drag } = setup();
    let a = 0, m = 0;
    doc.edit('Build', () => {
      const p = doc.addAtom(100, 100), q = doc.addAtom(114.4, 100);
      doc.addBond(p.id, q.id);
      a = q.id;
      m = doc.addAtom(160, 100).id;
      doc.updateAtom(m, { multi: [p.id, q.id] as never });
    });
    drag(doc.atoms.get(a)!, doc.atoms.get(m)!);
    expect(doc.atoms.has(a)).toBe(true);
    expect(doc.atoms.has(m)).toBe(true);
  });

  it('that only moves with the chart frame round it does not join another atom', () => {
    const { doc, ed, drag } = setup();
    let a = 0, b = 0;
    doc.edit('Build', () => {
      // a torsional energy chart's sawhorse atom (pressed, it picks the chart) and an atom outside
      a = doc.addAtom(100, 100).id;
      b = doc.addAtom(160, 100).id;
      doc.addShape({ kind: 'geo', geo: 'rect', x1: 80, y1: 80, x2: 120, y2: 120, filled: false, lineWidth: 0, color: '#000000', frame: { atoms: [a], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: true }, torsion: {} as never });
    });
    drag(doc.atoms.get(a)!, doc.atoms.get(b)!);
    expect(ed.sel.atoms.has(a)).toBe(false);
    // (it moved, with the chart, but stays an atom of its own)
    expect(doc.atoms.get(a)!.x).toBeGreaterThan(150);
    expect(doc.atoms.has(b)).toBe(true);
  });
});

describe('the . key', () => {
  it('on a ring atom puts the attachment point on a new bond out from it, as the command does', () => {
    const { doc, ed } = setup();
    const ring: number[] = [];
    doc.edit('Build', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(100 + 14.4 * Math.cos(i * Math.PI / 3), 100 + 14.4 * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6]);
    });
    expect(ed.atomKey(ring[0], 'attach')).toBe(true);
    const a = doc.atoms.get(ring[0])!;
    expect(a.attach).toBeUndefined();
    expect(a.z).toBe(6);
    const point = doc.neighbors(ring[0]).find((n) => n.attach);
    expect(point?.attach).toBe('Unspecified');
    // the new point is selected, as the command selects it, and the keys go on from it (so .
    // again takes it away, not another point)
    expect([...ed.sel.atoms]).toEqual([point!.id]);
    expect(priv(ed).keyHot).toEqual({ kind: 'atom', id: point!.id });
    expect(doc.atoms.size).toBe(7);
    // one step to undo
    doc.undo();
    expect(doc.atoms.size).toBe(6);
  });

  it('does nothing on a multicentre point', () => {
    const { doc, ed } = setup();
    let m = 0;
    doc.edit('Build', () => {
      const p = doc.addAtom(100, 100), q = doc.addAtom(114.4, 100);
      doc.addBond(p.id, q.id);
      m = doc.addAtom(107, 120).id;
      doc.updateAtom(m, { multi: [p.id, q.id] as never });
    });
    expect(ed.atomKey(m, 'attach')).toBe(false);
    expect(doc.atoms.get(m)!.attach).toBeUndefined();
  });
});
