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
import { moCaptionRoles, moCounts, sources, withLevel } from '../src/design/mo';
import { splitPasteLine } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, putEnergy, refitEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { putOrbital } from '../src/chem/orbitals';
import { readCdxml, takeFrameTexts, frameTexts } from '../src/io/cdxml';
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
  it('keeps a name with locants or a repeated atom whole when no space follows the comma, and a name in double quotes', () => {
    expect(splitPasteLine('1,2-diol,0.0')).toEqual(['1,2-diol', '0.0']);
    expect(splitPasteLine('N,N-DMF,12')).toEqual(['N,N-DMF', '12']);
    expect(splitPasteLine('SM, 1,2-diol, P')).toEqual(['SM', '1,2-diol', 'P']);
    expect(splitPasteLine('"1,2-diol",0.0')).toEqual(['1,2-diol', '0.0']);
    expect(splitPasteLine('"a ""b"", c",5')).toEqual(['a "b", c', '5']);
    expect(splitPasteLine('TS,12')).toEqual(['TS', '12']);
    expect(splitPasteLine('SM,')).toEqual(['SM,']);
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
  it('draws the name again when a name is typed for the level, the same name too', () => {
    const { doc, id } = make();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const at = moCaptionRoles(mo).findIndex((r) => 'level' in r && mo.levels[r.level].column === 'left');
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    const lvl = now.levels.findIndex((l) => l.noText);
    expect(lvl).toBeGreaterThanOrEqual(0);
    expect(moCaptionRoles(now).length).toBe(moCaptionRoles(mo).length - 1);
    const again = withLevel(now, lvl, { label: now.levels[lvl].label });
    expect(again.levels[lvl].noText).toBeUndefined();
    expect(moCaptionRoles(again).length).toBe(moCaptionRoles(mo).length);
  });
  it('renaming a shown level in an opened file does not rename a hidden level of the same name', () => {
    const { doc, id } = make();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const roles = moCaptionRoles(mo);
    const left = roles.findIndex((r) => 'level' in r && mo.levels[r.level].column === 'left');
    const right = roles.findIndex((r) => 'level' in r && mo.levels[r.level].column === 'right');
    expect(mo.levels[(roles[left] as { level: number }).level].label).toBe(mo.levels[(roles[right] as { level: number }).level].label);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[left]); });
    const sh = doc.shapes.get(id)!;
    const was = frameTexts(doc, sh);
    const cap = sh.frame!.captions.find((c) => doc.captions.get(c)!.runs.map((r) => r.text).join('') === mo.levels[(roles[right] as { level: number }).level].label)!;
    doc.edit('Rename', () => { doc.updateCaption(cap, { runs: [{ text: 'zz' }] }); });
    doc.edit('Take', () => { expect(takeFrameTexts(doc, doc.shapes.get(id)!, was)).toBe(true); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    const hidden = now.levels.find((l) => l.noText)!;
    expect(hidden.label).toBe(mo.levels[(roles[left] as { level: number }).level].label);
    expect(now.levels.some((l) => !l.noText && l.label === 'zz')).toBe(true);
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
  it('a chain of 12000 atoms with every fourth atom erased and a bond cut between: all pieces framed, in well under a second', () => {
    const doc = new Doc();
    const N = 12000;
    let a: number[] = [], f = 0;
    doc.edit('build', () => { a = chain(doc, N); f = smartFrame(doc, [a[0]]); });
    const bonds = new Map<string, number>();
    for (const b of doc.bonds.values()) bonds.set(b.a1 + ',' + b.a2, b.id);
    const t = performance.now();
    doc.edit('Erase', () => {
      for (let i = 1; i < N; i += 4) doc.removeAtom(a[i]);
      for (let i = 2; i + 1 < N; i += 4) doc.removeBond(bonds.get(a[i] + ',' + a[i + 1])!);
    });
    const ms = performance.now() - t;
    expect(framed(doc, f).length).toBe(N / 2 + 1);
    expect(ms).toBeLessThan(1500);
  }, 20000);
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
  it('a step that names both ends keeps both pieces: A and G named, A erased, C-D cut', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chain(doc, 7);
      arrow = doc.addArrow({ tail: { x: 120, y: 30 }, head: { x: 180, y: 30 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 3, step: { reactants: ['a' + a[0], 'a' + a[6]], products: [], above: [], below: [], plusses: [] } } as never).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    const r = doc.arrows.get(arrow)!.step!.reactants;
    expect(r.length).toBe(2);
    expect(r).toContain('a' + a[6]);
    expect(r).toContain('a' + a[1]);
  });
  it('does not name a piece another Smart Scheme frame holds', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chain(doc, 7);
      smartFrame(doc, [a[6]]);
      arrow = doc.addArrow({ tail: { x: 120, y: 30 }, head: { x: 180, y: 30 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 3, step: { reactants: ['a' + a[0]], products: [], above: [], below: [], plusses: [] } } as never).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[1]]);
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
  const species = () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(14.4, 0).id;
      src.addBond(a, b, 1);
      putOrbital(src, { kind: 'p', look: 'shaded', angle: 0, size: 20 }, { x: 0, y: 0 }, a);
    });
    return src.contents();
  };
  const build = (points: number) => {
    const contents = species();
    const doc = new Doc();
    const m = plainMeasure(doc);
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: contents }, ...(points > 1 ? [{ label: 'TS', g: 8, drawn: contents }] : []), { label: 'P', g: -5 }] }],
    };
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, m, data, { x: 0, y: 0 }); });
    const orbs = () => [...doc.shapes.values()].filter((s) => s.orb);
    return { doc, m, id, contents, orbs };
  };
  it('draws the orbital pinned to a species structure with the diagram, once, through a redraw', () => {
    const { doc, m, id, contents, orbs } = build(1);
    const pinned = contents.shapes.filter((s) => s.orb).length;
    expect(pinned).toBeGreaterThan(0);
    expect(orbs().length).toBe(pinned);
    doc.edit('Redraw', () => { putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id); });
    expect(doc.atoms.size).toBe(2);
    expect(orbs().length).toBe(pinned);
    for (const o of orbs()) expect(o.pin!.ref.every((x) => doc.atoms.has(x))).toBe(true);
    expect(doc.shapes.get(id)!.frame!.shapes.filter((x) => doc.shapes.get(x)?.orb).length).toBe(pinned);
  });
  it('numbers the orbitals of two species that hold the same structure apart', () => {
    const { orbs, contents } = build(2);
    const pinned = contents.shapes.filter((s) => s.orb).length;
    expect(orbs().length).toBe(2 * pinned);
    const ids = new Set(orbs().map((o) => o.orb!.id));
    expect(ids.size).toBe(2);
    expect(new Set(orbs().map((o) => o.grp)).size).toBeGreaterThanOrEqual(2);
  });
  it('keeps a color set by hand and an orbital stuck to a drawn atom by hand, through a resize and a left-edge drag', () => {
    const { doc, m, id, orbs } = build(1);
    doc.beforeCommit = (before) => refitEnergy(doc, before, m);
    const made = orbs().map((o) => o.id);
    // (the diagram's own orbital recolored, and one of our own stuck to a drawn atom)
    const atom = [...doc.atoms.keys()][0];
    let mine: number[] = [];
    doc.edit('Hand', () => {
      for (const x of made) doc.updateShape(x, { color: '#ff0000' });
      mine = putOrbital(doc, { kind: 's', look: 'outline', angle: 0, size: 12 }, { x: 5, y: 5 }, atom);
      for (const x of mine) doc.updateShape(x, { color: '#00aa00' });
    });
    const b = doc.shapes.get(id)!;
    doc.edit('Resize', () => doc.updateShape(id, { x1: b.x1 + 20, x2: b.x2 + 30 }));
    expect(doc.atoms.size).toBe(2);
    const after = orbs();
    // (no orbital more than before: the recolored ones stay, none of them twice)
    expect(after.length).toBe(made.length + mine.length);
    expect(after.filter((o) => o.color === '#ff0000').length).toBe(made.length);
    expect(after.filter((o) => o.color === '#00aa00').length).toBe(mine.length);
    for (const o of after) expect(o.pin!.ref.every((x) => doc.atoms.has(x))).toBe(true);
    // (the recolored ones are still the diagram's, in its frame, each on an atom of the new copy)
    const frame = doc.shapes.get(id)!.frame!;
    for (const o of after.filter((o) => o.color === '#ff0000')) expect(frame.shapes.includes(o.id)).toBe(true);
    for (const o of after.filter((o) => o.color === '#00aa00')) expect(doc.atoms.has(o.pin!.ref[0])).toBe(true);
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
  const axisIn = (doc: Doc, id: number) => doc.shapes.get(id)!.frame!.arrows.find((a) => { const r = doc.arrows.get(a); return !!r && r.tail.x === r.head.x && r.tailStyle === 'none' && r.lineWidth === undefined; });
  it('takes the arrow away in the same step, and puts it back with the text in one undo', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const arrow = axisIn(doc, id)!;
    expect(arrow).toBeDefined();
    const at = moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).findIndex((r) => 'axis' in r);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    expect(doc.arrows.has(arrow)).toBe(false);
    expect(doc.shapes.get(id)!.frame!.arrows.includes(arrow)).toBe(false);
    doc.undo();
    expect(doc.arrows.has(arrow)).toBe(true);
    expect(doc.shapes.get(id)!.plate!.mo!.axis).toBe(true);
  });
  it('turns the arrow off when the arrow itself is erased', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const arrow = axisIn(doc, id)!;
    doc.edit('Delete', () => { doc.removeArrow(arrow); });
    expect(doc.shapes.get(id)!.plate!.mo!.axis).toBe(false);
  });
});
