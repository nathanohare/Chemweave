// @vitest-environment jsdom
//
// Coordinators #2236: small faults of the Canvas editor, groups and repeat brackets. Every drawing is built here.

import { describe, expect, it } from 'vitest';
import { checkDrawing } from '../src/accessibility';
import { parseOwnTemplates } from '../src/chem/templates';
import { bracketsUnsettled, timesUnsettled } from '../src/chem/bracket-refit';
import { repeatGroups } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { applyStyle } from '../src/drawing-styles';
import { Editor } from '../src/editor/editor';
import { groupMembers } from '../src/editor/groups';
import { keepSome } from '../src/geom';
import { Doc, type Shape } from '../src/model';
import { frame } from '../src/morph/frame';
import { paintFrame } from '../src/morph/paint';
import { sceneOf } from '../src/morph/scene';
import { whiteToClear } from '../src/render/background';
import { Renderer } from '../src/render/renderer';
import { importSettings, loadSettings, parseSettings, settingsText } from '../src/settings';

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

function rendererOf(): Renderer { return new Renderer(document.createElement('canvas'), document.createElement('canvas')); }
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}

/** Two bonded carbons, the first at x, y. */
const ethane = (doc: Doc, x: number, y: number, more = {}): number[] => {
  const a = doc.addAtom(x, y, 6, more).id, b = doc.addAtom(x + doc.style.bondLength, y, 6, more).id;
  doc.addBond(a, b, 1);
  return [a, b];
};

describe('the accessibility check of text on fills', () => {
  const issues = (shapes: Partial<Shape>[], color: string) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      for (const s of shapes) doc.addShape({ kind: 'rect', filled: true, ...s } as never);
      doc.addCaption({ x: 98, y: 102, runs: [{ text: 'A', color }], justify: 'left' });
    });
    return checkDrawing(doc, { captionBox: () => ({ x1: 98, y1: 98, x2: 102, y2: 102 }) }).filter((i) => i.rule === 'contrast').length;
  };

  it('sees a turned box where it shows', () => {
    // a black bar across the page turned upright: it is behind the text only as turned
    const bar = { x1: 60, y1: 145, x2: 140, y2: 155, fillColor: '#000000' };
    expect(issues([{ ...bar, x1: 60, x2: 140 }], '#000000')).toBe(0);
    expect(issues([{ kind: 'rect', x1: 50, y1: 135, x2: 150, y2: 145, rot: 90, fillColor: '#000000' }], '#000000')).toBe(1);
    // and one under the text until it is turned away from it
    expect(issues([{ x1: 50, y1: 95, x2: 250, y2: 105, rot: 90, fillColor: '#000000' }], '#000000')).toBe(0);
  });

  it('counts the middle of a gradient, not only its ends', () => {
    // (WCAG 2.2, 1.4.3: 4.5 to 1. #767676 is 4.54 to 1 on white and 4.62 to 1 on black)
    const box = { x1: 0, y1: 0, x2: 200, y2: 200, fill: 'gradient' as const, fillColor: '#000000', fill2: '#ffffff' };
    expect(issues([box], '#767676')).toBe(1);
    expect(issues([{ ...box, fillColor: '#ffffff' }], '#000000')).toBe(0);
  });
});

describe('own templates that can\'t be read', () => {
  const good = { id: 'own-1', name: 'Ethane', atoms: [[-0.5, 0, 'C'], [0.5, 0, 'C']], bonds: [[0, 1, 1]] };
  const bad = { ...good, id: 'own-2', name: 'Later', bonds: [[0, 1, 7]] };

  it('takes a look of null as none', () => {
    expect(parseOwnTemplates([{ ...good, bonds: [[0, 1, 1, null]] }])[0].bonds).toEqual([[0, 1, 1]]);
  });

  it('keeps a variable attachment with no look of its own, however often it is saved', () => {
    const ring = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3), 'C']);
    const own = (v: unknown[]) => ({ id: 'own-3', name: 'Ring', atoms: [...ring, [3, 0, 'C']], bonds: ring.map((_, k) => [k, (k + 1) % 6, 1]), variable: [v] });
    for (const [more, order] of [[[null], undefined], [[null, null], undefined], [[null, null, null], undefined], [['solid', null, null], undefined], [[null, 0], undefined], [[null, null, 2], 2]] as const) {
      let file: unknown = [own([6, [0, 1], [0, 1, 2, 3, 4, 5], ...more])];
      for (let k = 0; k < 3; k++) {
        const got = parseOwnTemplates(file);
        expect(got[0].variable, JSON.stringify(more)).toHaveLength(1);
        expect(got[0].variable![0][5]).toBe(order);
        file = JSON.parse(JSON.stringify(got));
      }
    }
  });

  it('says which are left out, once, and keeps them in the file', async () => {
    const said: string[] = [];
    let file = JSON.stringify({ app: 'Chem Illustrator', version: 1, templates: [good, bad] });
    const store = { read: async () => file, readBackup: async () => null, writeBackup: async () => {}, setAside: async () => '', write: async () => {}, location: async () => '' } as never;
    const s = await loadSettings((m) => said.push(m), store);
    expect(s.templates.map((t) => t.name)).toEqual(['Ethane']);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('Later');
    file = settingsText(s);
    const again = await loadSettings((m) => said.push(m), store);
    expect(said).toHaveLength(1);
    expect(again.templatesUnread).toEqual([bad]);
    // a version that can read it has it back
    const mended = parseSettings(settingsText({ ...again, templatesUnread: [{ ...bad, bonds: [[0, 1, 2]] }] }));
    expect(mended.templates.map((t) => t.name)).toEqual(['Ethane', 'Later']);
    expect(mended.templatesUnread).toBeUndefined();
    const twice = importSettings(JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', templates: [good, bad] }), again)!.settings;
    expect(twice.templatesUnread).toEqual([bad]);
    expect(importSettings(JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', templates: [bad] }), again)!.cut).toContain('Later');
  });
});

describe('bonds at labels', () => {
  const cut = (gap: number, own = {}, atom = {}) => {
    const doc = new Doc();
    let o = 0, c = 0;
    doc.edit('Draw', () => { o = doc.addAtom(0, 0, 8, atom).id; c = doc.addAtom(gap, 0, 6).id; doc.addBond(o, c, 1, 'solid', own); });
    return rendererOf().bondEnds(doc, doc.atoms.get(o)!, doc.atoms.get(c)!)[0].x;
  };

  it('keep the margin set on the bond itself, unless the atom has one', () => {
    const usual = cut(40), wide = new Doc().style.marginWidth + 3;
    expect(cut(40, { marginWidth: wide })).toBeCloseTo(usual + 3, 6);
    expect(cut(40, { marginWidth: wide }, { marginWidth: new Doc().style.marginWidth })).toBeCloseTo(usual, 6);
  });

  it('keep that margin in the animation too, and go to it by degrees', () => {
    const start = (own: object, to: object, t: number, atO: object = {}, atC: object = {}, turned = false) => {
      const make = (more: object, back = false) => {
        const doc = new Doc();
        doc.edit('Draw', () => { const o = doc.addAtom(0, 0, 8, atO).id, c = doc.addAtom(40, 0, 6, atC).id; doc.addBond(back ? c : o, back ? o : c, 1, 'solid', more); });
        return sceneOf(doc, [...doc.atoms.keys()], rendererOf());
      };
      const A = make(own), B = make(to, turned), same = (m: Iterable<string>): Map<string, string> => new Map([...m].map((k) => [k, k]));
      const F = frame(A, B, { nmap: same(A.nodes.keys()), bmap: same(A.bonds.keys()), shifts: new Map(), slides: [] }, t);
      const xs: number[] = [];
      const seen = new Proxy({}, { get: (_t, k) => (k === 'moveTo' || k === 'lineTo' ? (x: number) => xs.push(x) : () => ({ width: 0 })), set: () => true });
      paintFrame(seen as CanvasRenderingContext2D, F, A.style, t);
      // (the end at the label, not the far one)
      return Math.min(...xs.filter((x) => x > 1));
    };
    const wide = { marginWidth: new Doc().style.marginWidth + 3 }, usual = start({}, {}, 0);
    expect(start(wide, wide, 0)).toBeCloseTo(usual + 3, 6);
    // (each end by itself, as the drawing: the far atom's own margin says nothing of this end; and drawn from the other end)
    const own = { marginWidth: new Doc().style.marginWidth };
    expect(start(wide, wide, 0, {}, own)).toBeCloseTo(usual + 3, 6);
    expect(start(wide, wide, 0, own)).toBeCloseTo(usual, 6);
    for (const t of [0, 0.5, 1]) expect(start(wide, wide, t, {}, own, true), String(t)).toBeCloseTo(usual + 3, 6);
    const half = start({}, wide, 0.5);
    expect(half).toBeGreaterThan(usual + 0.5);
    expect(half).toBeLessThan(usual + 2.5);
  });

  it('change in length by degrees as they get too short for their labels', () => {
    for (const share of [0.5, 0.6, 0.75, 0.9]) {
      let last = NaN;
      for (let sum = 0.7; sum < 1.6; sum += 0.002) {
        const [a, b] = keepSome(sum * share, sum * (1 - share)), shown = 1 - a - b;
        expect(shown).toBeGreaterThan(0.0999);
        if (!Number.isNaN(last)) expect(Math.abs(shown - last)).toBeLessThan(0.02);
        last = shown;
      }
    }
    expect(keepSome(0.3, 0.4)).toEqual([0.3, 0.4]);
  });
});

/** A bracket pair with a count round x1 to x2 on the line y. */
const pair = (doc: Doc, x1: number, x2: number, y: number, h: number): number[] => {
  const one = doc.addShape({ kind: 'bracket', x1, y1: y + h, x2: x1, y2: y - h, bracketPair: 1 } as never).id;
  return [one, doc.addShape({ kind: 'bracket', x1: x2, y1: y - h, x2, y2: y + h, bracketPair: 1, repeat: 'n' } as never).id];
};

describe('repeat brackets', () => {
  it('don\'t take in an atom of a structure beside theirs when a new drawing style makes them bigger', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let far: number[] = [];
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * L, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      pair(doc, 0.5 * L, 2.5 * L, 0, 0.8 * L);
      // (a water between the brackets, just above them)
      far = [doc.addAtom(1.5 * L, -1.1 * L, 8).id];
    });
    const was = repeatGroups(doc)[0].inner;
    expect(was).toHaveLength(2);
    doc.edit('Drawing Style', () => applyStyle(doc, { ...doc.style, bondLength: 1.5 * L }, 'restyle'));
    const now = repeatGroups(doc);
    expect(now).toHaveLength(1);
    expect(now[0].inner).toEqual(was);
    expect(now[0].inner).not.toContain(far[0]);
  });

  it('keep their distance by the new style\'s bond length then', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * L, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      pair(doc, 0.5 * L, 2.5 * L, 0, 0.8 * L);
      doc.addAtom(1.5 * L, -1.1 * L, 8);
    });
    doc.edit('Drawing Style', () => applyStyle(doc, { ...doc.style, bondLength: 3 * L }, 'restyle'));
    const [g] = repeatGroups(doc), xs = g.inner.map((id) => doc.atoms.get(id)!.x), at = [g.label, g.other].map((s) => s.x1).sort((a, b) => a - b);
    expect(g.inner).toHaveLength(2);
    // (a quarter of a bond at least, as the brackets of any layout)
    expect(Math.min(...xs) - at[0]).toBeGreaterThan(0.249 * 3 * L);
    expect(at[1] - Math.max(...xs)).toBeGreaterThan(0.249 * 3 * L);
  });

  it('say so when no place keeps them round the same atoms, and take no long time over many', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    doc.edit('Draw', () => {
      for (let k = 0; k < 40; k++) {
        const x = (k % 8) * 8 * L, y = Math.floor(k / 8) * 5 * L;
        const ids = [0, 1, 2, 3].map((i) => doc.addAtom(x + i * L, y, 6).id);
        ids.slice(1).forEach((id, i) => doc.addBond(ids[i], id, 1));
        doc.addShape({ kind: 'bracket', x1: x + 0.5 * L, y1: y + 0.5 * L, x2: x + 0.5 * L, y2: y - 0.5 * L, bracketPair: k + 1 } as never);
        doc.addShape({ kind: 'bracket', x1: x + 2.5 * L, y1: y - 0.5 * L, x2: x + 2.5 * L, y2: y + 0.5 * L, bracketPair: k + 1, repeat: 'n' } as never);
        // (an atom so near the middle that brackets three bonds long can't miss it)
        doc.addAtom(x + 1.5 * L, y - 0.55 * L, 8);
      }
    });
    const t = performance.now(), times = timesUnsettled();
    doc.edit('Drawing Style', () => applyStyle(doc, { ...doc.style, bondLength: 6 * L }, 'restyle'));
    expect(performance.now() - t).toBeLessThan(5000);
    const wrong = repeatGroups(doc).filter((g) => g.inner.length !== 2).length;
    expect(wrong).toBeGreaterThan(0);
    expect(bracketsUnsettled(doc)).toBe(wrong > 0);
    // (a drawing in a slide or a document has no editor to ask: the command counts)
    expect(timesUnsettled() > times).toBe(wrong > 0);
  });

  it('stay round both ions of a salt when one of them is in a locked figure', () => {
    const doc = new Doc();
    const at = () => [...doc.atoms.values()].map((a) => [a.x, a.y]);
    let brackets: number[] = [], ions: number[] = [];
    doc.edit('Draw', () => {
      ethane(doc, 0, 0);
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, tail: { x: 30, y: 8 }, head: { x: 90, y: 8 } } as never);
      const na = doc.addAtom(130, 20, 11, { charge: 1 }).id, cl = doc.addAtom(155, 20, 17, { charge: -1 }).id;
      ions = [na, cl];
      brackets = pair(doc, 118, 170, 20, 12);
      doc.addShape({ kind: 'rect', x1: 120, y1: 10, x2: 140, y2: 30, locked: true, frame: { atoms: [na], captions: [], arrows: [], shapes: [], padX: 2, padY: 2, fit: false }, energy: {} } as never);
    });
    expect(repeatGroups(doc)[0].inner).toEqual(ions);
    const was = [ions.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y })), brackets.map((id) => doc.shapes.get(id)!.x1)];
    const m = plainMeasure(doc);
    // (a plan made elsewhere, as if nothing were locked)
    applySchemePlan(doc, m, { shifts: new Map(ions.map((id) => ['a' + id, { x: 25, y: 5 }])), arrows: new Map(), plusses: [] } as never);
    const plan = planCleanUp(doc, m);
    if (plan) applySchemePlan(doc, m, plan);
    expect([ions.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y })), brackets.map((id) => doc.shapes.get(id)!.x1)]).toEqual(was);
    expect(at()).toHaveLength(4);
  });
});

describe('groups and their structures', () => {
  it('become one group when a bond is drawn between them, in one step', () => {
    const doc = new Doc();
    editorOf(doc);
    let a: number[] = [], b: number[] = [], text = 0;
    doc.edit('Draw', () => { a = ethane(doc, 0, 0, { grp: 1 }); b = ethane(doc, 60, 0, { grp: 2 }); text = doc.addCaption({ x: 60, y: 30, runs: [{ text: '2' }], justify: 'left', grp: 2 }).id; });
    doc.edit('Bond', () => doc.addBond(a[1], b[0], 1));
    expect([...a, ...b].map((id) => doc.atoms.get(id)!.grp)).toEqual([1, 1, 1, 1]);
    expect(doc.captions.get(text)!.grp).toBe(1);
    doc.undo();
    expect(b.map((id) => doc.atoms.get(id)!.grp)).toEqual([2, 2]);
    expect(doc.captions.get(text)!.grp).toBe(2);
  });

  it('keep the only name there is', () => {
    const doc = new Doc();
    editorOf(doc);
    let a: number[] = [], b: number[] = [];
    doc.edit('Draw', () => { a = ethane(doc, 0, 0, { grp: 1 }); b = ethane(doc, 80, 0, { grp: 2, grpName: 'Product' }); });
    doc.edit('Bond', () => doc.addBond(a[1], b[0], 1));
    expect([...a, ...b].map((id) => [doc.atoms.get(id)!.grp, doc.atoms.get(id)!.grpName])).toEqual(Array(4).fill([2, 'Product']));
  });

  it('take along an atom an earlier version left out of the group', () => {
    const doc = new Doc();
    let a: number[] = [], loose = 0, other = 0;
    doc.edit('Draw', () => {
      a = ethane(doc, 0, 0, { grp: 1 });
      loose = doc.addAtom(40, 0, 6).id; doc.addBond(a[1], loose, 1);
      other = doc.addAtom(90, 0, 6).id;
      doc.addCaption({ x: 0, y: 30, runs: [{ text: '1' }], justify: 'left', grp: 1 });
    });
    const m = groupMembers(doc, 1);
    expect([...m.atoms].sort()).toEqual([...a, loose].sort());
    expect(m.bonds.size).toBe(2);
    expect(m.atoms.has(other)).toBe(false);
    // the whole group picked: one box of handles on it
    const ed = editorOf(doc);
    for (const k of ['atoms', 'bonds', 'captions'] as const) for (const id of m[k]) ed.sel[k].add(id);
    expect(ed.handles().length).toBeGreaterThan(0);
  });
});

describe('Remove White', () => {
  it('done again takes nothing more off a soft edge', () => {
    // from white through a gray 36 from it to black
    const px = new Uint8ClampedArray([255, 255, 255, 255, 219, 219, 219, 255, 0, 0, 0, 255]);
    whiteToClear(px, 3, 1, 24, true);
    const once = [...px];
    expect(once[7]).toBe(128);
    expect(whiteToClear(px, 3, 1, 24, true)).toBe(0);
    expect([...px]).toEqual(once);
  });
});
