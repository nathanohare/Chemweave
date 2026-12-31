// @vitest-environment jsdom
//
// Coordinators #2345 and part of #2337: groups that count as different by mistake, heads of short curved arrows, repeat
// units of ChemDraw files, isotopes, the lasso, repeat brackets beside a structure made bigger, and typing in a diagram
// that ends as it began. Every drawing is built here.

import { describe, expect, it } from 'vitest';
import * as mechanism from '../src/chem/mechanism';
import { toMolfile } from '../src/chem/molfile';
import { repeatGroups } from '../src/chem/polymer';
import { ringStereocentre, viewRingOf } from '../src/chem/ring-views';
import { possibleStereocentres } from '../src/chem/stereo';
import { isotopeOk } from '../src/chem/warnings';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { POINTS } from '../src/editor/arrange';
import { Editor } from '../src/editor/editor';
import { readCdxml } from '../src/io/cdxml';
import { Doc, type Arrow } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { DiagramPane } from '../src/ui/diagram-pane';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
window.requestAnimationFrame = () => 0;
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, over);
  return new Editor(doc, new Renderer(scene, over), host);
}
type Group = (d: Doc, at: number, x: number, y: number) => void;
/** Whether a carbon with an O, a Cl and these two groups can be a stereocenter: when the two are different. */
const differ = (one: Group, other: Group): boolean => {
  const d = new Doc();
  let c = 0;
  d.edit('Draw', () => {
    c = d.addAtom(0, 0, 6).id;
    for (const [z, x] of [[8, -10], [17, 10]]) d.addBond(c, d.addAtom(x, -10, z).id, 1);
    one(d, c, -14, 8);
    other(d, c, 14, 8);
  });
  return possibleStereocentres(d, d.atoms.keys()).has(c);
};
const label = (text: string, z: number, meets?: number): Group => (d, at, x, y) => { const b = d.addBond(at, d.addAtom(x, y, z, { label: text }).id, 1)!; if (meets) d.updateBond(b.id, { endAttach: meets }); };
/** Atoms in a row from the carbon, each with its element, charge, mass and the order of the bond to it. */
const chain = (...atoms: { z: number; charge?: number; order?: number }[]): Group => (d, at, x, y) => {
  let last = at;
  atoms.forEach((a, k) => { const next = d.addAtom(x * (1 + k), y * (1 + k), a.z, a.charge ? { charge: a.charge } : {}).id; d.addBond(last, next, a.order ?? 1); last = next; });
};

describe('groups that are alike', () => {
  it('an azide drawn N=N≡N, or with its charges on the first and middle N, is an N3 label', () => {
    // (R–N=N⁺=N⁻ and R–N⁻–N⁺≡N: IUPAC Recommendations 2008 on graphical representation, GR-5.6)
    const five = chain({ z: 7 }, { z: 7, order: 2 }, { z: 7, order: 3 }), other = chain({ z: 7, charge: -1 }, { z: 7, charge: 1 }, { z: 7, order: 3 });
    expect(differ(five, label('N3', 7))).toBe(false);
    expect(differ(other, label('N3', 7))).toBe(false);
    expect(differ(five, chain({ z: 7 }, { z: 7, order: 2 }, { z: 7 }))).toBe(true);
  });

  it('a nitro group with one heavier oxygen is the same whichever oxygen has the charge', () => {
    const nitro = (minus: number): Group => (d, at, x, y) => {
      const n = d.addAtom(x, y, 7, { charge: 1 }).id;
      d.addBond(at, n, 1);
      [18, 0].forEach((isotope, k) => d.addBond(n, d.addAtom(2 * x + (k ? 8 : -8), 2 * y, 8, { isotope, charge: k === minus ? -1 : 0 }).id, k === minus ? 1 : 2));
    };
    expect(differ(nitro(0), nitro(1))).toBe(false);
  });

  it('one label joined by its N and by its C is two groups', () => {
    // (NH2CH2: the bond meets the N, or the C, character 3 counted from 0)
    expect(differ(label('NH2CH2', 7), label('NH2CH2', 7, 3))).toBe(true);
    const doc = new Doc();
    let all: number[] = [];
    doc.edit('Draw', () => {
      all = Array.from({ length: 6 }, (_, k) => doc.addAtom(14.4 * Math.cos((k * Math.PI) / 3), 14.4 * Math.sin((k * Math.PI) / 3), 6).id);
      all.forEach((id, k) => doc.addBond(id, all[(k + 1) % 6], 1));
      label('NH2CH2', 7)(doc, all[0], 26, -8);
      label('NH2CH2', 7, 3)(doc, all[0], 26, 8);
    });
    const found = viewRingOf(doc, all);
    if (!('ring' in found)) throw new Error(found.why);
    expect(ringStereocentre(doc, found.ring, all[0])).toBe(true);
  });

  it('two like branches with many labels on a ring atom are the same', () => {
    const doc = new Doc();
    let all: number[] = [];
    doc.edit('Draw', () => {
      all = Array.from({ length: 6 }, (_, k) => doc.addAtom(14.4 * Math.cos((k * Math.PI) / 3), 14.4 * Math.sin((k * Math.PI) / 3), 6).id);
      all.forEach((id, k) => doc.addBond(id, all[(k + 1) % 6], 1));
      for (const s of [1, -1]) {
        let last = all[0];
        for (let k = 0; k < 60; k++) { const next = doc.addAtom(26 + 13 * k, s * (8 + (k % 2) * 5), 6, { label: 'CH2' }).id; doc.addBond(last, next, 1); last = next; }
      }
    });
    const found = viewRingOf(doc, all);
    if (!('ring' in found)) throw new Error(found.why);
    expect(ringStereocentre(doc, found.ring, all[0])).toBe(false);
  });
});

describe('the smaller head of a short curved arrow', () => {
  /** Water's O with a curved arrow from it to an H close by, as Clean Up Arrow redraws it. */
  const cleaned = (style: Partial<Doc['style']>, own: Partial<Arrow> = {}): Arrow => withMeasure((t, f) => arialWidth(t, f), () => {
    const doc = new Doc(), ed = editorOf(doc);
    let id = 0;
    doc.edit('Draw', () => {
      doc.style = { ...doc.style };
      const o = doc.addAtom(0, 0, 8), h = doc.addAtom(9, 0, 1);
      const lw = doc.style.lineWidth;
      const push = mechanism.pushArrow(doc, POINTS, { kind: 'atom', id: o.id }, { kind: 'atom', id: h.id }, { addPair: true, lineWidth: lw })!;
      expect(push.small).toBe(true);
      id = doc.addArrow({ tail: { x: 0, y: -4 }, head: { x: 9, y: -4 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 2, headLength: 10 * lw, headWidth: 2.5 * lw, pin: mechanism.pushPins(doc, push), ...own } as Omit<Arrow, 'id'>).id;
      doc.style = { ...doc.style, ...style };
      ed.sel.arrows.add(id);
    });
    ed.cleanUpArrows();
    return doc.arrows.get(id)!;
  });
  it('is no larger than the head the drawing style sets', () => {
    const lw = new Doc().style.lineWidth;
    expect(cleaned({ arrowHeadLength: 4 * lw }).headLength).toBeCloseTo(4 * lw, 5);
    expect(cleaned({}).headLength).toBeCloseTo(7 * lw, 5);
    // (one drawn with the small head before the style's size was set)
    expect(cleaned({ arrowHeadLength: 4 * lw }, { headLength: 7 * lw, headWidth: 2 * lw }).headLength).toBeCloseTo(4 * lw, 5);
  });
  it('goes by the line the arrow is drawn with, not by the width new arrows get', () => {
    const lw = new Doc().style.lineWidth;
    expect(cleaned({ arrowWidth: 3 * lw }).headLength).toBeCloseTo(7 * lw, 5);
  });
});

describe('a ChemDraw file', () => {
  const opened = (pattern: string) => readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="4" p="14.4 0"/><n id="5" p="28.8 0"/><n id="6" p="43.2 0"/><b id="7" B="3" E="4"/><b id="8" B="4" E="5"/><b id="9" B="5" E="6"/></fragment><graphic id="10" BoundingBox="7 -10 7 10" GraphicType="Bracket" BracketType="Square"/><graphic id="11" BoundingBox="36 10 36 -10" GraphicType="Bracket" BracketType="Square"/><bracketedgroup id="12" BracketedObjectIDs="4 5" BracketUsage="SRU" SRULabel="n" ${pattern}><bracketattachment id="13" GraphicID="10"/><bracketattachment id="14" GraphicID="11"/></bracketedgroup></page></CDXML>`).stats.notes ?? [];
  it('with a repeat unit joined head-to-head says that it is read as head-to-tail', () => {
    for (const p of ['HeadToHead', 'EitherUnknown']) expect(opened(`PolymerRepeatPattern="${p}"`).join(' ')).toContain('A repeat unit in this file is joined head-to-head, or either way around, and read as head-to-tail');
    for (const p of ['', 'PolymerRepeatPattern="HeadToTail"']) expect(opened(p).join(' ')).not.toContain('head-to');
  });
});

describe('isotopes', () => {
  // (the heaviest hydrogen seen is ⁷H and the heaviest helium ¹⁰He: NUBASE2020, Chin. Phys. C 2021, 45, 030001)
  it('a mass number of 13 is none of hydrogen', () => {
    expect([1, 2, 3, 7].every((m) => isotopeOk(1, m))).toBe(true);
    expect([8, 13, 19].some((m) => isotopeOk(1, m))).toBe(false);
    expect(isotopeOk(2, 4) && isotopeOk(3, 7) && isotopeOk(6, 14) && !isotopeOk(2, 13)).toBe(true);
  });
  it('pasted with a raised charge or with deuterium are read', () => {
    const typed = (text: string) => {
      const doc = new Doc(), ed = editorOf(doc);
      let id = 0;
      doc.edit('Label', () => { id = doc.addAtom(0, 0, 6).id; ed.applyLabel(id, text); });
      const a = doc.atoms.get(id)!, block = toMolfile(doc, [id]).molblock;
      return { z: a.z, mass: a.isotope, ...(a.label?.startsWith('²') || a.label?.startsWith('¹') ? { label: a.label } : {}), charge: Number(/M {2}CHG +1 +1 +(-?\d+)/.exec(block)?.[1] ?? 0) };
    };
    expect(typed('⁵⁷Fe³⁺')).toEqual({ z: 26, mass: 57, charge: 3 });
    expect(typed('¹⁸O²⁻')).toEqual({ z: 8, mass: 18, charge: -2 });
    expect(typed('⁵¹V⁵⁺')).toEqual({ z: 23, mass: 51, charge: 5 });
    expect(typed('¹³CDH₂')).toEqual({ z: 6, mass: 13, charge: 0 });
    // (Ac3+ and N3- on the line are an acetyl and azide, but a mass number is an element's: actinium-225 and nitrogen-15 ions, tests/typed-ions-2744.test.ts)
    expect(typed('²²⁵Ac³⁺')).toEqual({ z: 89, mass: 225, charge: 3 });
    expect(typed('¹⁵N³⁻')).toEqual({ z: 7, mass: 15, charge: -3 });
    expect(typed('¹³CD₃')).toEqual({ z: 6, mass: 13, charge: 0 });
    expect(typed('¹³CH₂D')).toEqual({ z: 6, mass: 13, charge: 0 });
  });
});

describe('a charge typed after deuterium', () => {
  it('is on the atom the deuterium is on', () => {
    // (deuteroxide, ammonium-d4 and borohydride-d4: their charge is written on O, N and B, as in OH⁻, NH₄⁺ and BH₄⁻)
    const charged = (text: string, z: number) => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Label', () => { id = doc.addAtom(0, 0, z, { label: text }).id; });
      const lines = toMolfile(doc, [id]).molblock.split('\n'), m = /^M {2}CHG +1 +(\d+) +(-?\d+)/.exec(lines.find((l) => l.startsWith('M  CHG')) ?? '');
      return m && `${lines[3 + Number(m[1])].trim().split(/ +/)[3]} ${m[2]}`;
    };
    expect([charged('OD-', 8), charged('ND4+', 7), charged('BD4-', 5), charged('CD3+', 6), charged('D3O+', 8), charged('OH-', 8)]).toEqual(['O -1', 'N 1', 'B -1', 'C 1', 'O 1', 'O -1']);
  });
});

describe('on the canvas', () => {
  it('a lasso close round a turned oval or a slanted line picks it', () => {
    const doc = new Doc(), ed = editorOf(doc), ids: number[] = [];
    doc.edit('Draw', () => {
      ids.push(doc.addShape({ kind: 'oval', x1: -50, y1: -12, x2: 50, y2: 12, rot: 45 } as never).id);
      ids.push(doc.addShape({ kind: 'line', x1: 60, y1: 60, x2: 90, y2: 90 } as never).id);
    });
    const pick = (half: number) => {
      const inside = (x: number, y: number) => Math.abs(x - y) < half;
      (ed as unknown as { selectWithin(r: object, inside: (x: number, y: number) => boolean, add: boolean): void }).selectWithin({ x1: -99, y1: -99, x2: 99, y2: 99 }, inside, false);
      return [...ed.sel.shapes];
    };
    // (the oval is 12·√2 = 17 to each side of the band's middle; its box's corners are farther along it, not across)
    expect(pick(18)).toEqual(ids);
    expect(pick(10)).toEqual([ids[1]]);
  });

  it('a structure made bigger is not taken in by the repeat brackets of another', () => withMeasure((t, f) => arialWidth(t, f), () => {
    const doc = new Doc(), L = doc.style.bondLength, ed = editorOf(doc);
    let other: number[] = [];
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * L, 0, 6).id);
      ids.slice(1).forEach((id, k) => doc.addBond(ids[k], id, 1));
      doc.addShape({ kind: 'bracket', x1: 0.5 * L, y1: 0.8 * L, x2: 0.5 * L, y2: -0.8 * L, bracketPair: 1 } as never);
      doc.addShape({ kind: 'bracket', x1: 2.5 * L, y1: -0.8 * L, x2: 2.5 * L, y2: 0.8 * L, bracketPair: 1, repeat: 'n' } as never);
      other = [doc.addAtom(1.5 * L, -1.1 * L, 8).id, doc.addAtom(1.5 * L, -2.1 * L, 6).id];
      doc.addBond(other[0], other[1], 1);
    });
    const inner = () => repeatGroups(doc).map((g) => g.inner);
    const was = inner(), brackets = JSON.stringify([...doc.shapes.values()]);
    expect(was[0]).toHaveLength(2);
    ed.sel = { atoms: new Set(other), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ed.scaleSelection(2);
    expect(doc.atoms.get(other[0])!.y).toBeGreaterThan(-0.8 * L);
    expect(inner()).toEqual(was);
    doc.undo();
    expect(JSON.stringify([...doc.shapes.values()])).toBe(brackets);
  }));

  it('typing in a diagram that ends as it began leaves no Undo step', () => {
    const doc = new Doc(), ed = editorOf(doc);
    let id = 0;
    doc.edit('Put', () => { id = putDiagram(doc, POINTS, { ...newDiagram('process'), text: 'One\nTwo' }, { x: 0, y: 0 }); });
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, editDiagramStructure: () => {}, restyleEnergy: () => {}, restylePlate: () => {}, restyleNewman: () => {},
      restyleDiagram: (frame: number, patch: object, _: unknown, onto?: object) => { ed.putDiagramAt({ ...doc.shapes.get(frame)!.diagram!, ...patch }, { x: 0, y: 0 }, frame, undefined, undefined, onto); pane.refresh(); },
      forget: (frame: number, step: object) => { (ed as unknown as { forgetStep(id: number, step: object): void }).forgetStep(frame, step); pane.refresh(); },
    } as never);
    pane.refresh();
    const inp = pane.el.querySelector<HTMLInputElement>('input[aria-label="Item 1"]')!, before = doc.topStep;
    const type = (text: string) => { inp.value = text; inp.dispatchEvent(new Event('input', { bubbles: true })); };
    type('Onex');
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Onex\nTwo');
    expect(doc.topStep).not.toBe(before);
    type('One');
    expect(doc.shapes.get(id)!.diagram!.text).toBe('One\nTwo');
    expect(doc.topStep).toBe(before);
    // (typing that goes on is a step again, and one Undo takes it back)
    type('Oney'); type('Oneyz');
    doc.undo();
    expect(doc.shapes.get(id)!.diagram!.text).toBe('One\nTwo');
    expect(doc.topStep).toBe(before);
    pane.el.remove();
  });
});
