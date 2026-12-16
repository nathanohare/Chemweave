// @vitest-environment jsdom
//
// Outside review of #1246 (side B), the fixes to the Canvas batches 1227 and 1229. One describe per
// Fixed line of changes/b-outside2-1246.md, in order. Every drawing, file and clipboard text is built
// here. No chemistry values: atoms and chains stand for any structure (pure geometry and text, no
// source needed); the pasted names ("1,2-diol", "N,N-DMF") are text to be split.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { ACS_1996 } from '../src/style';
import { newPlate, putPlate } from '../src/design/plates';
import { moCaptionRoles, moCounts, sources } from '../src/design/mo';
import { splitPasteLine } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, putEnergy, refitEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { putOrbital } from '../src/chem/orbitals';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

/** Atoms in a row, bonded in a chain: their ids. */
function chain(doc: Doc, n: number, x0 = 0, y = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + i * 14.4, y, 6).id);
  for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
  return ids;
}
const bondBetween = (doc: Doc, p: number, q: number): number => [...doc.bonds.values()].find((b) => (b.a1 === p && b.a2 === q) || (b.a1 === q && b.a2 === p))!.id;
const smartFrame = (doc: Doc, atoms: number[]): number => doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 80, y2: 10, smart: { species: [] }, frame: { atoms, captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
const framed = (doc: Doc, id: number) => [...doc.shapes.get(id)!.frame!.atoms].sort((a, b) => a - b);

describe('Canvas ▸ resizing an Energy Diagram frame by its left edge keeps each drawn structure once', () => {
  it('draws no second copy of a species structure after the left edge is dragged', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const two = new Doc();
    two.edit('draw', () => { const a = two.addAtom(0, 0).id, b = two.addAtom(14.4, 0).id; two.addBond(a, b, 1); });
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: two.contents() }, { label: 'P', g: -5 }] }],
    };
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, m, data, { x: 100, y: 100 }); });
    expect(doc.atoms.size).toBe(2);
    doc.beforeCommit = (before) => refitEnergy(doc, before, m);
    const b = doc.shapes.get(id)!;
    // (the left edge moved in by 20 points: the plot is drawn again narrower, its structure with it)
    doc.edit('Resize', () => doc.updateShape(id, { x1: b.x1 + 20 }));
    expect(doc.atoms.size).toBe(2);
    expect(doc.shapes.get(id)!.frame!.atoms.length).toBe(2);
  });
});

describe('Canvas ▸ pasting a species name with a comma into the Energy Diagram window keeps the name whole', () => {
  it('keeps "1,2-diol" and "N,N-DMF" as one cell, and still splits "TS,12"', () => {
    expect(splitPasteLine('1,2-diol, 0.0')).toEqual(['1,2-diol', '0.0']);
    expect(splitPasteLine('N,N-DMF, 12')).toEqual(['N,N-DMF', '12']);
    expect(splitPasteLine('TS,12, 15')).toEqual(['TS', '12', '15']);
  });
});

describe('Canvas ▸ erasing the name of an MO Diagram level keeps the bond order and the lines', () => {
  const make = () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    return { doc, id };
  };
  it('counts the same bonding electrons and finds the same atomic orbitals after the left 1s text is erased', () => {
    const { doc, id } = make();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const roles = moCaptionRoles(mo);
    const at = roles.findIndex((r) => 'level' in r && mo.levels[r.level].column === 'left');
    expect(at).toBeGreaterThanOrEqual(0);
    const before = moCounts(mo.levels).bondOrder;
    const bonding = mo.levels.findIndex((l) => l.column === 'middle' && l.from);
    const linked = sources(mo.levels, mo.levels[bonding]).length;
    expect(linked).toBeGreaterThan(1);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    expect(moCounts(now.levels).bondOrder).toBe(before);
    expect(sources(now.levels, now.levels[bonding]).length).toBe(linked);
    // (the texts still match their places)
    expect(moCaptionRoles(now).length).toBe(doc.shapes.get(id)!.frame!.captions.length);
  });
});

describe('Canvas ▸ a Smart Scheme piece between two frames goes to one frame only', () => {
  it('A-B-C-D-E with frames on A and E, B and D erased: C goes to the first frame only', () => {
    const doc = new Doc();
    let a: number[] = [], f1 = 0, f2 = 0;
    doc.edit('build', () => { a = chain(doc, 5); f1 = smartFrame(doc, [a[0]]); f2 = smartFrame(doc, [a[4]]); });
    doc.edit('Erase', () => { doc.removeAtom(a[1]); doc.removeAtom(a[3]); });
    const x = framed(doc, f1), y = framed(doc, f2);
    expect(x.includes(a[2]) && y.includes(a[2])).toBe(false);
    expect(x.includes(a[2]) || y.includes(a[2])).toBe(true);
    expect(x).toContain(a[0]);
    expect(y).toContain(a[4]);
  });
});

describe('Canvas ▸ a Smart Scheme frame keeps every piece when an atom and a bond are erased together', () => {
  it('A-B-C-D-E with a frame on A, bond A-B and atom C erased: B and D-E stay with the frame', () => {
    const doc = new Doc();
    let a: number[] = [], f = 0;
    doc.edit('build', () => { a = chain(doc, 5); f = smartFrame(doc, [a[0]]); });
    doc.edit('Erase', () => { doc.removeBond(bondBetween(doc, a[0], a[1])); doc.removeAtom(a[2]); });
    const held = framed(doc, f);
    expect(held).toContain(a[0]);
    expect(held).toContain(a[1]);
    expect(held).toContain(a[3]);
  });
});

describe('Canvas ▸ a reaction step names a structure cut in two by its larger piece', () => {
  it('A-B-C-D-E-F-G with A erased and C-D cut: the step names the D-G piece, not B-C', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chain(doc, 7);
      arrow = doc.addArrow({ tail: { x: 120, y: 30 }, head: { x: 180, y: 30 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 3, step: { reactants: ['a' + a[0]], products: [], above: [], below: [], plusses: [] } } as never).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[3]]);
  });
});

describe('Files ▸ saving a CDXML file after a text named inside a reaction step is deleted drops its id', () => {
  const frag = (id: number, x: number, y: number) => `<fragment id="${id + 10}"><n id="${id}" p="${x} ${y}"/></fragment>`;
  const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">' + frag(1, 100, 100) + frag(3, 400, 100)
    + '<arrow id="40" Head3D="360 100 0" Tail3D="180 100 0" FillType="None" ArrowheadHead="Full"/>'
    + '<t id="50" p="250 80"><s font="3" size="10">text</s></t>'
    + '<scheme id="30"><step id="31" ReactionStepReactants="11" ReactionStepProducts="13" ReactionStepArrows="40" ReactionStepObjectsBelowArrow="50">'
    + '<objecttag TagType="String" Name="Chem Illustrator inside" Value="50" Visible="no"/></step></scheme></page></CDXML>';
  it('leaves no id of the deleted text in the saved step', () => {
    const doc = readCdxml(file).doc;
    expect(writeCdxml(doc)).toContain('Name="Chem Illustrator inside" Value="50"');
    doc.edit('Delete', () => { for (const c of [...doc.captions.keys()]) doc.removeCaption(c); });
    const out = writeCdxml(doc);
    expect(out).not.toContain('Value="50"');
    expect(out).toContain('ReactionStepReactants="11"');
  });
});

describe('Canvas ▸ a decimal-comma energy with an exponent and a unit pasted into the Energy Diagram window stays one cell', () => {
  it('keeps "1,5e-3 a.u." and "1,5e-3 kJ" whole', () => {
    expect(splitPasteLine('TS,1,5e-3 a.u.')).toEqual(['TS', '1,5e-3 a.u.']);
    expect(splitPasteLine('1,5e-3 kJ')).toEqual(['1,5e-3 kJ']);
    expect(splitPasteLine('TS,1,5e-3 kJ')).toEqual(['TS', '1,5e-3 kJ']);
  });
});

describe('Slides ▸ opening a PowerPoint group of thousands of copies of one orbital reads it once per shape', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const opts: PptxOptions = {
    async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PNG, box: { x1: 0, y1: 0, x2: 10, y2: 10 } }; },
    async svgToPng() { return PNG; },
  };
  it('copies no set the size of the group for each orbital', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('Draw', () => {
      const a = putOrbital(host, { kind: 's', look: 'outline', angle: 0, size: 20 }, { x: 200, y: 300 });
      for (const id of a) host.updateShape(id, { orb: { ...host.shapes.get(id)!.orb!, id: 1 } });
    });
    const p = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((sl, i) => ({ layout: sl.layout, doc: deck.docOf(i), notes: sl.notes })) }, opts));
    const xml = strFromU8(p['ppt/slides/slide2.xml']);
    const first = xml.indexOf('<p:pic>'), last = xml.lastIndexOf('</p:pic>') + '</p:pic>'.length;
    const pic = xml.slice(first, last);
    const N = 400;
    let many = '';
    for (let i = 0; i < N; i++) many += pic.replace(/(<p:cNvPr id=")\d+(")/, `$1${2000 + i}$2`);
    const frame = '<a:off x="0" y="0"/><a:ext cx="9144000" cy="6858000"/><a:chOff x="0" y="0"/><a:chExt cx="9144000" cy="6858000"/>';
    const outer = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="Group 900"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${frame}</a:xfrm></p:grpSpPr>${many}</p:grpSp>`;
    const regrouped = xml.slice(0, first) + outer + xml.slice(last);
    const iter = Set.prototype[Symbol.iterator];
    let big = 0;
    Set.prototype[Symbol.iterator] = function (this: Set<unknown>) { if (this.size >= N / 2 && typeof iter.call(this).next().value === 'string') big++; return iter.call(this); } as never;
    let shapes: unknown[] = [];
    try {
      shapes = [...readPptx(zipSync({ ...p, ['ppt/slides/slide2.xml']: new Uint8Array(strToU8(regrouped)) })).slides[1].contents.shapes.values()].filter((x) => (x as { orb?: unknown }).orb);
    } finally { Set.prototype[Symbol.iterator] = iter; }
    expect(shapes.length).toBe(N);
    expect(big).toBeLessThan(N / 4);
  });
});

describe('Canvas ▸ orbitals pinned to structures held in an Energy Diagram are placed on the canvas', () => {
  it('draws the orbital pinned to a species structure with the diagram, once, through a redraw', () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(14.4, 0).id;
      src.addBond(a, b, 1);
      putOrbital(src, { kind: 'p', look: 'shaded', angle: 0, size: 20 }, { x: 0, y: 0 }, a);
    });
    const contents = src.contents();
    const pinned = contents.shapes.filter((s) => s.orb).length;
    expect(pinned).toBeGreaterThan(0);
    const doc = new Doc();
    const m = plainMeasure(doc);
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: contents }, { label: 'P', g: -5 }] }],
    };
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, m, data, { x: 0, y: 0 }); });
    const orbitals = () => [...doc.shapes.values()].filter((s) => s.orb).length;
    expect(orbitals()).toBe(pinned);
    doc.edit('Redraw', () => { putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id); });
    expect(doc.atoms.size).toBe(2);
    expect(orbitals()).toBe(pinned);
  });
});

describe('Canvas ▸ erasing the energy arrow text of an MO Diagram turns the arrow off', () => {
  it('clears the diagram\'s axis, so it is not drawn again with its text', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const mo = doc.shapes.get(id)!.plate!.mo!;
    expect(mo.axis).toBe(true);
    const roles = moCaptionRoles(mo);
    const at = roles.findIndex((r) => 'axis' in r);
    expect(at).toBe(roles.length - 1);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    expect(now.axis).toBe(false);
    expect(moCaptionRoles(now).length).toBe(doc.shapes.get(id)!.frame!.captions.length);
  });
});

describe('Under the hood ▸ the change file for the earlier fixes has no overlapping lines', () => {
  it('says text box, not a text, and names an orbital number once', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync('changes/b-outside-1227-1229.md', 'utf8');
    expect(text).not.toMatch(/\ba text(?! box)/);
    expect(text).not.toContain('Smart Scheme clip');
    expect(text.split('\n').filter((l) => /orbital number is not a whole number/.test(l)).length).toBeLessThanOrEqual(1);
  });
});
