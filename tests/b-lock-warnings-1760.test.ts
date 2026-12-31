// @vitest-environment jsdom
//
// Lock Structures (a slide's structures let clicks through to the text near them) refuses nothing
// that is drawn near a locked structure or inside a locked ring: a likely slip gets a chemistry
// warning instead, which Settings can turn off, and no warning is ever shown in a presentation.
// (The maintainer's choices, 2026-12-23.)

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { setWarningSwitches, switchOn, withOffEverywhere } from '../src/warnings/control';
import { onlyPlace, StructureChecks } from '../src/chem/warnings';
import { DEFAULT_SETTINGS, parseSettings, settingsText } from '../src/settings';
import { TEMPLATES, freePlacement, placeTemplate } from '../src/chem/templates';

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
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

const NEAR = /very close to another structure/, LOOSE = /inside a ring and not joined/;
const L = new Doc().style.bondLength;

afterEach(() => { setWarningSwitches({}); vi.restoreAllMocks(); });

function setup(doc: Doc) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  const ev = (type: string, p: { x: number; y: number }, o: PointerEventInit = {}) => {
    const s = r.toScreen(p);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: s.x, clientY: s.y, bubbles: true, pointerType: 'mouse', ...o }));
  };
  return { ed, ev };
}

/** The warnings of either kind in a drawing: how many atoms have each. */
function found(checks: StructureChecks) {
  checks.update();
  const all = checks.list().flatMap((w) => w.text);
  return { near: all.filter((t) => NEAR.test(t)).length, loose: all.filter((t) => LOOSE.test(t)).length };
}
const look = (doc: Doc) => found(new StructureChecks(doc));

/** A zigzag chain of three carbons going right from (x, y). */
function chain(doc: Doc, x: number, y: number, color?: string): number[] {
  const ids = [0, 1, 2].map((k) => doc.addAtom(x + k * L * 0.866, y + (k % 2) * L / 2).id);
  const bonds = [doc.addBond(ids[0], ids[1]).id, doc.addBond(ids[1], ids[2]).id];
  if (color) for (const b of bonds) doc.updateBond(b, { color });
  return ids;
}

/** A ring of `n` carbons round (x, y). */
function ring(doc: Doc, n: number, x = 200, y = 200): number[] {
  const R = L / (2 * Math.sin(Math.PI / n));
  const ids = Array.from({ length: n }, (_, k) => doc.addAtom(x + R * Math.cos((2 * Math.PI * k) / n), y + R * Math.sin((2 * Math.PI * k) / n)).id);
  ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n]));
  return ids;
}

it('a warning about where an atom is drawn is never given as why it could not be copied', () => {
  expect(onlyPlace(['This atom is inside a ring and not joined to it.'])).toBe(true);
  expect(onlyPlace(['This atom is inside a ring and not joined to it.', 'Too many bonds'])).toBe(false);
});

describe('Structures that nearly touch', () => {
  /** Two chains, the second starting `gap` bond lengths right of the first one's end. */
  function pair(gap: number, color?: string) {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Chains', () => {
      a = chain(doc, 100, 100);
      b = chain(doc, 100 + 2 * L * 0.866 + gap * L, 100, color);
    });
    return { doc, a, b };
  }

  it('marks both ends from 0.2 to 0.8 of a bond length apart', () => {
    for (const gap of [0.3, 0.5, 0.65, 0.78]) expect(look(pair(gap).doc)).toEqual({ near: 2, loose: 0 });
  });

  it('marks nothing a full bond length apart, nor structures drawn in color', () => {
    expect(look(pair(0.9).doc).near).toBe(0);
    expect(look(pair(0.65, '#cc0000').doc).near).toBe(0);
    expect(look(pair(0.65, '#000000').doc).near).toBe(2);
  });

  it('marks no ion or metal beside a structure', () => {
    const ion = pair(0.65), metal = pair(0.65);
    ion.doc.edit('Charge', () => ion.doc.updateAtom(ion.b[0], { charge: 1 }));
    metal.doc.edit('Metal', () => metal.doc.updateAtom(metal.b[0], { z: 30 }));
    expect(look(ion.doc).near).toBe(0);
    expect(look(metal.doc).near).toBe(0);
  });

  it('follows the drawing as one is moved away, moved back and joined', () => {
    const { doc, a, b } = pair(0.65);
    const checks = new StructureChecks(doc);
    expect(found(checks).near).toBe(2);
    const move = (dx: number) => doc.edit('Move', () => { for (const id of b) { const p = doc.atoms.get(id)!; doc.updateAtom(id, { x: p.x + dx, y: p.y }); } });
    move(2 * L);
    expect(found(checks).near).toBe(0);
    move(-2 * L);
    expect(found(checks).near).toBe(2);
    doc.edit('Join', () => doc.addBond(a[2], b[0]));
    expect(found(checks).near).toBe(0);
  });

  it('marks a single atom beside a chain with the chain atom, and neither once it is moved off', () => {
    const doc = new Doc();
    let end = 0, one = 0;
    doc.edit('Drawing', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0);
      doc.addBond(a.id, b.id);
      end = b.id;
      one = doc.addAtom(1.5 * L, 0).id;
      doc.updateAtom(one, { z: 7 });
    });
    const checks = new StructureChecks(doc);
    expect(found(checks)).toEqual({ near: 2, loose: 0 });
    expect(checks.list().filter((w) => w.kind === 'atom').map((w) => w.id).sort()).toEqual([end, one].sort());
    doc.edit('Move', () => doc.updateAtom(one, { x: 3 * L }));
    expect(found(checks)).toEqual({ near: 0, loose: 0 });
    doc.edit('Move', () => doc.updateAtom(one, { x: 1.5 * L }));
    expect(found(checks)).toEqual({ near: 2, loose: 0 });
  });

  it('walks two large structures lying over each other once each', () => {
    const doc = new Doc();
    doc.edit('Chains', () => {
      for (const dy of [0, 0.4 * L]) for (let k = 0, last = 0; k < 300; k++) {
        const id = doc.addAtom(k * L * 0.87, dy + (k % 2) * 0.5 * L).id;
        if (k) doc.addBond(last, id);
        last = id;
      }
    });
    const walks = vi.spyOn(doc, 'fragmentOf');
    expect(look(doc).near).toBeGreaterThan(500);
    expect(walks.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('marks nothing within any template', () => {
    const marked = TEMPLATES.filter((t) => {
      const doc = new Doc();
      doc.edit('Template', () => { placeTemplate(doc, t, freePlacement({ x: 200, y: 200 }, L)); });
      const w = look(doc);
      return w.near + w.loose > 0;
    });
    expect(marked.map((t) => t.id)).toEqual([]);
  });
});

describe('A loose atom inside a ring', () => {
  const inRing = (n: number, more: object = {}) => {
    const doc = new Doc();
    let loose = 0, ids: number[] = [];
    doc.edit('Ring', () => { ids = ring(doc, n); loose = doc.addAtom(200, 200).id; doc.updateAtom(loose, { z: 7, ...more }); });
    return { doc, loose, ids };
  };

  it('is marked in rings of up to 8 atoms, and not in a larger one', () => {
    for (const n of [5, 6, 7, 8]) expect(look(inRing(n).doc)).toEqual({ near: 0, loose: 1 });
    expect(look(inRing(9).doc).loose).toBe(0);
  });

  it('is not marked as an ion, a metal or in color', () => {
    for (const more of [{ charge: 1 }, { z: 26 }, { color: '#cc0000' }]) expect(look(inRing(6, more).doc).loose).toBe(0);
  });

  it('is not marked when its label writes the charge, nor inside a ring drawn in color', () => {
    const typed = (label: string) => look(inRing(6, { z: 6, label }).doc);
    expect(typed('OH').loose).toBe(1);
    for (const ion of ['Cl-', 'SO42-', 'BF4-', 'NH4+']) expect(typed(ion), ion).toEqual({ near: 0, loose: 0 });
    const { doc } = inRing(6);
    doc.edit('Color', () => { for (const b of doc.bonds.values()) doc.updateBond(b.id, { color: '#cc0000' }); });
    expect(look(doc).loose).toBe(0);
  });
  it('is marked when the ring is moved round it, and not once the ring has moved off', () => {
    const { doc, ids } = inRing(6);
    const checks = new StructureChecks(doc);
    expect(found(checks).loose).toBe(1);
    const move = (dx: number) => doc.edit('Move', () => { for (const id of ids) { const p = doc.atoms.get(id)!; doc.updateAtom(id, { x: p.x + dx, y: p.y }); } });
    move(5 * L);
    expect(found(checks).loose).toBe(0);
    move(-5 * L);
    expect(found(checks).loose).toBe(1);
  });
});

describe('The setting', () => {
  const TYPES = ['structure.near-structure', 'structure.inside-ring'];
  it('is on from the start, and is kept when turned off, also by a version that had one setting for both', () => {
    for (const id of TYPES) expect(switchOn(id, 'list', DEFAULT_SETTINGS.warningTypes)).toBe(true);
    expect(parseSettings('{}').warningTypes).toEqual({});
    const off = withOffEverywhere({}, TYPES[0], true);
    expect(parseSettings(settingsText({ ...DEFAULT_SETTINGS, warningTypes: off })).warningTypes).toEqual(off);
    const old = parseSettings('{"nearWarnings":false}').warningTypes;
    for (const id of TYPES) for (const place of ['list', 'review'] as const) expect(switchOn(id, place, old)).toBe(false);
    expect(parseSettings('{"nearWarnings":true}').warningTypes).toEqual({});
    // (saved again by this version: what was turned on since stays on)
    expect(parseSettings(settingsText({ ...parseSettings('{"nearWarnings":false}'), warningTypes: {} })).warningTypes).toEqual({});
  });

  it('turned off, takes both marks away and leaves the others', () => {
    const doc = new Doc();
    doc.edit('Drawing', () => {
      ring(doc, 6);
      doc.addAtom(200, 200);
      chain(doc, 300, 300);
      chain(doc, 300 + 2 * L * 0.866 + 0.6 * L, 300);
      // (an oxygen with three bonds and no charge: too many)
      const o = chain(doc, 400, 400)[1];
      doc.updateAtom(o, { z: 8 });
      doc.addBond(o, doc.addAtom(400, 440).id);
    });
    const checks = new StructureChecks(doc);
    expect(found(checks)).toEqual({ near: 2, loose: 1 });
    setWarningSwitches(TYPES.reduce((x, id) => withOffEverywhere(x, id, true), {}));
    expect(found(checks)).toEqual({ near: 0, loose: 0 });
    expect(checks.list()).toHaveLength(1);
    setWarningSwitches({});
    expect(found(checks)).toEqual({ near: 2, loose: 1 });
  });
});

describe('With Lock Structures on', () => {
  it('a bond ending near a locked structure, or an atom in a locked ring, is drawn and marked, and the locked structure stays as it was', () => {
    const doc = new Doc();
    let locked: number[] = [];
    doc.edit('Drawing', () => { locked = [...chain(doc, 100, 100), ...ring(doc, 6)]; });
    const was = locked.map((id) => ({ ...doc.atoms.get(id)! }));
    const { ed, ev } = setup(doc);
    ed.structuresLocked = true;
    ed.setTool('bond-single');
    const end = doc.atoms.get(locked[2])!;
    const from = { x: end.x + 1.6 * L, y: end.y }, to = { x: end.x + 0.6 * L, y: end.y };
    ev('pointermove', from);
    ev('pointerdown', from, { button: 0, buttons: 1 });
    ev('pointermove', { x: (from.x + to.x) / 2, y: from.y }, { buttons: 1 });
    ev('pointermove', to, { buttons: 1 });
    ev('pointerup', to, { button: 0 });
    expect(doc.atoms.size).toBe(locked.length + 2);
    expect(look(doc).near).toBe(2);
    doc.edit('Atom', () => doc.updateAtom(doc.addAtom(200, 200).id, { z: 7 }));
    expect(look(doc).loose).toBe(1);
    expect(locked.map((id) => ({ ...doc.atoms.get(id)! }))).toEqual(was);
    expect(locked.every((id) => doc.neighbors(id).every((n) => locked.includes(n.id)))).toBe(true);
  });
});

describe('In a presentation', () => {
  it('no slide is drawn with a warning on it, even by a renderer that has the checks', () => {
    const deck = Deck.blank(new Doc()), doc = deck.docOf(0);
    doc.edit('Drawing', () => { ring(doc, 6); doc.updateAtom(doc.addAtom(200, 200).id, { z: 7 }); });
    const plain = JSON.stringify(recordSlide(deck.page(0), doc));
    const draw = Renderer.prototype.drawDocument;
    let withChecks = 0;
    vi.spyOn(Renderer.prototype, 'drawDocument').mockImplementation(function (this: Renderer, ...args: Parameters<typeof draw>) {
      this.checks = new StructureChecks(args[1]);
      this.checks.update();
      withChecks += this.checks.list().length;
      return draw.apply(this, args);
    });
    expect(JSON.stringify(recordSlide(deck.page(0), doc))).toBe(plain);
    expect(withChecks).toBeGreaterThan(0);
  });

  it('every renderer the slides and the show make has the warnings off', () => {
    const files = [...readdirSync('src/deck').map((f) => `src/deck/${f}`), ...readdirSync('src/ui').filter((f) => /^(present|show-)/.test(f)).map((f) => `src/ui/${f}`)].filter((f) => f.endsWith('.ts'));
    let made = 0;
    for (const f of files) {
      const parts = readFileSync(f, 'utf8').split('new Renderer(').slice(1);
      for (const after of parts) {
        const next = after.split('\n').slice(1, 3).join('\n');
        // (one that only measures text draws nothing)
        if (/^\s*r\.useStyle\(doc\);\n\s*return \(c\) => r\.captionBox/.test(next)) continue;
        made++;
        expect(next, f).toContain('r.showWarnings = false;');
      }
    }
    expect(made).toBeGreaterThanOrEqual(4);
  });
});
