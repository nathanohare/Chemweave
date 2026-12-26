// @vitest-environment jsdom
//
// Coordinators #2275, #2304, #2316 and #2335: small faults left in the Canvas editor. Every drawing is built here.

import { describe, expect, it } from 'vitest';
import { textRuns } from '../src/chem/arrow-text';
import { axialTags } from '../src/chem/axial';
import { toMolfile } from '../src/chem/molfile';
import { repeatGroups } from '../src/chem/polymer';
import { Editor } from '../src/editor/editor';
import { withGroups } from '../src/editor/groups';
import { Doc, type BondDisplay, type Shape } from '../src/model';
import { sceneOf } from '../src/morph/scene';
import { depthShadePrefs } from '../src/render/depth-shade';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
window.requestAnimationFrame = () => 0;
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, over);
  return new Editor(doc, new Renderer(scene, over), host);
}

describe('a label pasted with raised digits', () => {
  const typed = (text: string, was: object = {}) => {
    const doc = new Doc(), ed = editorOf(doc);
    let id = 0;
    doc.edit('Label', () => { id = doc.addAtom(0, 0, 6, was).id; doc.addBond(doc.addAtom(20, 0, 6).id, id, 1); ed.applyLabel(id, text); });
    const a = doc.atoms.get(id)!;
    return { z: a.z, mass: a.isotope, label: a.label };
  };

  // (stable isotopes and the longest-lived ones: Meija et al., Pure Appl. Chem. 2016, 88, 293)
  it('is that isotope where they are the mass of its element', () => {
    expect(typed('¹³CH₃')).toEqual({ z: 6, mass: 13, label: null });
    expect(typed('¹⁵NH₂')).toEqual({ z: 7, mass: 15, label: null });
    expect(typed('¹⁸OH')).toEqual({ z: 8, mass: 18, label: null });
    // (the element, not the group of the same name)
    expect(typed('¹⁴¹Pr')).toMatchObject({ z: 59, mass: 141 });
    expect(typed('⁴⁰Ar')).toMatchObject({ z: 18, mass: 40 });
    // (another isotope there before)
    expect(typed('¹⁵NH₂', { isotope: 13 })).toMatchObject({ z: 7, mass: 15 });
    // (no element has that mass, or more than one atom is there)
    for (const text of ['⁹⁹CH₃', '¹³CO₂Me', '¹⁰Et', '¹⁴Ph', '¹³']) expect(typed(text)).toMatchObject({ label: text, mass: 0 });
  });

  it('stays as pasted where its charge would be read as another once it is on the line', () => {
    // (N³⁻ is nitride, N3- azide, and O₂⁻ superoxide, not oxide: IUPAC Red Book 2005, Table IX)
    for (const text of ['N³⁻', 'O₂⁻', 'O¹⁸⁻', 'C¹³⁻']) expect(typed(text).label).toBe(text);
    expect(typed('SO₄²⁻').label).toBe('SO42-');
    expect(typed('Fe³⁺').label).toBe('Fe3+');
  });
});

describe('text over an arrow', () => {
  const marked = (text: string) => textRuns(text).map((r) => (r.sub ? '_' : r.sup ? '^' : '') + r.text).join('|');

  it('raises the charge of an ion of one element, and keeps the count of an azide', () => {
    expect(['Fe2+', 'Mg2+ (aq)', 'Cu2+, air', 'Fe3+/H2O2', 'S2-', 'N3-', 'I3-, hv', 'HCOO-', 'PhS-'].map(marked)).toEqual(
      ['Fe|^2+', 'Mg|^2+| (aq)', 'Cu|^2+|, air', 'Fe|^3+|/H|_2|O|_2', 'S|^2-', 'N|_3|^-', 'I|_3|^-|, hv', 'HCOO|^-', 'PhS|^-']);
    // (a gas or a halogen and the next reagent, a longer word, a bond)
    for (const text of ['H2+ Pd', 'Br2+ hv', 'Fe2+x', 'alloy-Fe2+', 'S2-S2', 'PhS-Me', 'N3- and N1-alkylation', 'S2- to S8-rings']) expect(textRuns(text).filter((r) => r.sup), text).toEqual([]);
  });

  it('raises the charge of an anion before "and" or "or" and something that is no substituent', () => {
    expect(['Cl- and water', 'OH- or heat', 'I- and ethyl acetate', 'Cl- and chloroform', 'Cl- and chlorobenzene', 'OH- and t-BuOH'].map(marked)).toEqual(['Cl|^-| and water', 'OH|^-| or heat', 'I|^-| and ethyl acetate', 'Cl|^-| and chloroform', 'Cl|^-| and chlorobenzene', 'OH|^-| and t-BuOH']);
    for (const text of ['F- and Cl-substituted', 'I- and bromoarenes', 'Cl- and brominated arenes']) expect(textRuns(text).filter((r) => r.sup), text).toEqual([]);
  });
});

describe('on the canvas', () => {
  it('a click on an atom left out of its structure\'s group picks the group', () => {
    const doc = new Doc();
    let ids: number[] = [], text = 0;
    doc.edit('Draw', () => {
      ids = [0, 1, 2, 3].map((k) => doc.addAtom(14 * k, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      text = doc.addCaption({ x: 0, y: 40, runs: [{ text: 'A' }] } as never).id;
    });
    // (as an earlier version left it: the last two atoms drawn on later)
    doc.edit('Group', () => { for (const id of ids.slice(0, 2)) doc.updateAtom(id, { grp: 1 }); doc.updateCaption(text, { grp: 1 }); });
    const got = withGroups(doc, { atoms: new Set([ids[3]]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([...got.atoms].sort((a, b) => a - b)).toEqual(ids);
    expect([...got.captions]).toEqual([text]);
  });

  it('repeat brackets made bigger with their structure do not take in an atom beside it, in one step', () => {
    const doc = new Doc(), L = doc.style.bondLength, ed = editorOf(doc);
    let ids: number[] = [];
    doc.edit('Draw', () => {
      ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * L, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      doc.addShape({ kind: 'bracket', x1: 0.5 * L, y1: 0.8 * L, x2: 0.5 * L, y2: -0.8 * L, bracketPair: 1 } as never);
      doc.addShape({ kind: 'bracket', x1: 2.5 * L, y1: -0.8 * L, x2: 2.5 * L, y2: 0.8 * L, bracketPair: 1, repeat: 'n' } as never);
      doc.addAtom(1.5 * L, -1.1 * L, 8);
    });
    const inner = () => repeatGroups(doc).map((g) => g.inner);
    const was = inner(), before = JSON.stringify([...doc.shapes.values()]);
    expect(was[0]).toHaveLength(2);
    ed.sel = { atoms: new Set(ids), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.scaleSelection(1.5);
    expect(inner()).toEqual(was);
    // (bigger all the same, as far as that atom lets them)
    const [g] = repeatGroups(doc);
    expect(Math.abs(g.label.y2 - g.label.y1)).toBeGreaterThan(1.6 * L);
    doc.undo();
    expect(JSON.stringify([...doc.shapes.values()])).toBe(before);
  });

  it('a loop drawn round a turned shape or text picks it, though the box round it is wider', () => withMeasure((t, f) => arialWidth(t, f), () => {
    const doc = new Doc(), ed = editorOf(doc);
    let bar: Shape, text = 0;
    doc.edit('Draw', () => { text = doc.addCaption({ x: 0, y: 0, rot: 45, runs: [{ text: 'A long line of text' }] } as never).id; bar = doc.addShape({ kind: 'rect', x1: -50, y1: -2, x2: 50, y2: 2, rot: 45 } as never); });
    // (a band along the turned bar, 20 wide)
    const inside = (x: number, y: number) => Math.abs(x - y) < 20;
    (ed as unknown as { selectWithin(r: object, inside: (x: number, y: number) => boolean, add: boolean): void }).selectWithin({ x1: -60, y1: -60, x2: 60, y2: 60 }, inside, false);
    expect([...ed.sel.shapes]).toEqual([bar!.id]);
    expect([...ed.sel.captions]).toEqual([text]);
  }));
});

describe('a molfile', () => {
  it('says which atropisomer an N-arylpyrrole or an anilide is with a circle in its benzene ring, as with alternating bonds', () => {
    const drawn = (circle: boolean, display: BondDisplay, anilide = '') => {
      const doc = new Doc(), L = 14.4, R5 = L / (2 * Math.sin(Math.PI / 5));
      doc.edit('Draw', () => {
        const at = (cx: number, r: number, m: number, turn: number, z: (k: number) => number) => Array.from({ length: m }, (_, k) => doc.addAtom(cx + r * Math.cos(turn + 2 * Math.PI * k / m), r * Math.sin(turn + 2 * Math.PI * k / m), z(k)).id);
        const ph = at(0, L, 6, 0, () => 6);
        ph.forEach((id, k) => doc.addBond(id, ph[(k + 1) % 6], circle ? 1.5 : k % 2 ? 2 : 1, k ? 'solid' : display, circle ? { circle: true } : {}));
        for (const [k, z] of [[1, 17], [5, 35]]) { const p = doc.atoms.get(ph[k])!; doc.addBond(p.id, doc.addAtom(2 * p.x, 2 * p.y, z).id, 1); }
        if (anilide) {
          // (N-(2-bromo-6-chlorophenyl)acetamide, its N–H drawn or not)
          const n = doc.addAtom(2 * L, 0, 7, anilide === 'N' ? {} : { label: anilide }).id, c = doc.addAtom(2.5 * L, 0.87 * L, 6).id;
          for (const [p, q, o] of [[ph[0], n, 1], [n, c, 1], [c, doc.addAtom(2 * L, 1.73 * L, 8).id, 2], [c, doc.addAtom(3.5 * L, 0.87 * L, 6).id, 1]]) doc.addBond(p, q, o);
          return;
        }
        const py = at(2 * L + R5, R5, 5, Math.PI, (k) => (k ? 6 : 7));
        py.forEach((id, k) => doc.addBond(id, py[(k + 1) % 5], k === 1 || k === 3 ? 2 : 1));
        doc.addBond(ph[0], py[0], 1);
        // (all four places beside the axis taken, the two on each ring by different halogens)
        const mid = 2 * L + R5;
        for (const [k, z] of [[1, 17], [4, 35]]) { const p = doc.atoms.get(py[k])!; doc.addBond(p.id, doc.addAtom(p.x + (p.x - mid) / R5 * L, p.y + p.y / R5 * L, z).id, 1); }
      });
      return axialTags(toMolfile(doc, doc.atoms.keys()).molblock, [], 'rings').bonds.map((b) => b[2]);
    };
    // (the reference is the same drawing with alternating bonds: how the labels are given is tested in tests/axial.test.ts)
    for (const anilide of ['', 'N', 'NH', 'HN']) {
      const [up, down] = [drawn(false, 'wedge', anilide), drawn(false, 'hashWedge', anilide)];
      expect(up).toHaveLength(1);
      expect(up).not.toEqual(down);
      expect(drawn(true, 'wedge', anilide)).toEqual(up);
      expect(drawn(true, 'hashWedge', anilide)).toEqual(down);
    }
  });
});

describe('the reaction animation', () => {
  it('shades the sign of a label\'s charge with its letters', () => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => {
      ids = [0, 1].map((k) => doc.addAtom(14 * k, 0, k ? 8 : 6, { depth: -14 * k, ...(k ? { charge: -1 } : {}) }).id);
      doc.addBond(ids[0], ids[1], 1);
    });
    const was = { ...depthShadePrefs };
    try {
      Object.assign(depthShadePrefs, { on: true, near: '#000000', far: '#999999', curve: 'linear', thin: true, thinTo: 0.5 });
      const o = sceneOf(doc, ids, new Renderer(document.createElement('canvas'), document.createElement('canvas'))).nodes.get(String(ids[1]))!;
      expect(o.label!.color[0]).toBeGreaterThan(0.5);
      expect(o.charge!.color).toEqual(o.label!.color);
    } finally { Object.assign(depthShadePrefs, was); }
  }));
});
