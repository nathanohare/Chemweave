// @vitest-environment jsdom
//
// Orbitals that follow their molecule, and the orbitals of a π system, are the same objects after they are
// saved and opened again or copied: on the same atoms, at the same level, with the values and the paint
// given by hand, and still able to be redrawn. What a damaged or hostile file says of them is made sound.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Doc, type Contents, type OrbitalTag, type Shape } from '../src/model';
import { readPi, redrawPi, shows, solutionOf } from '../src/chem/pi-orbitals';
import { orbitalsAmong, putOrbital, readOrbital } from '../src/chem/orbitals';
import { MAX_PI_ATOMS } from '../src/chem/huckel';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { soundContents } from '../src/io/clip-check';
import { pinAxes, soundOrbitalTag, soundPiTag } from '../src/io/orbital-tag';
import { nativeDrawing, nativeDrawingText } from '../src/io/clipboard';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { newDocument, objectRun, paraFromStyle, runStyleOf } from '../src/document/document';
import * as rt from '../src/richtext';
import { Deck } from '../src/deck/deck';
import { Workbook } from '../src/sheet/workbook';
import { addPi, build, piParts, polyene, turn } from './orbital-kit';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pptxOpts: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
const docxDeps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const xlsxDeps: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => PNG };

const docOf = (c: Contents): Doc => { const d = new Doc(); d.restoreContents(c); return d; };
const TRIPS: Record<string, (d: Doc) => Promise<Doc>> = {
  cdxml: async (d) => readCdxml(writeCdxml(d)).doc,
  cdx: async (d) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(d)))).doc,
  clipboard: async (d) => nativeDrawing(nativeDrawingText(d))!,
  pptx: async (d) => {
    const deck = Deck.blank(new Doc());
    const back = readPptx(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: d, notes: '' }] }, pptxOpts));
    return docOf(back.slides[0].contents);
  },
  docx: async (d) => {
    const base = newDocument(), n = runStyleOf(base.styles.Normal), N = paraFromStyle(base.styles.Normal, {});
    const runs = [{ ...n, text: 'Figure\n' }, objectRun(1, n), { ...n, text: '\n' }];
    const back = (await readDocx(await writeDocx({ ...base, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'drawing', contents: d.contents() } } }, docxDeps))).doc;
    return docOf((Object.values(back.objects).find((o) => o.kind === 'drawing') as { contents: Contents }).contents);
  },
  xlsx: async (d) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setStructure(0, 0, d.contents()));
    return docOf((await readXlsx(await writeXlsx(wb, xlsxDeps))).book.sheet.cell(0, 0)!.structure!.contents);
  },
};

/** The allyl cation's nonbonding orbital, tilted: a node, a lobe painted by hand and values set by hand. */
function allyl() {
  const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
  addPi(doc, atoms, { level: 1, look: 'colour', colours: ['#228833', '#aa3377'], size: 13 });
  doc.edit('Values', () => redrawPi(doc, piParts(doc), {}, { electrons: 3, atoms: new Map([[atoms[2], { e: 1, h: 0.2 }]]), bonds: new Map([[`${atoms[0]}-${atoms[1]}`, 0.9]]), set: 'streitwieser' }));
  turn(doc, [0.8, 0.6, 0], 60);
  const one = piParts(doc).find(shows)!;
  doc.edit('Fill', () => doc.updateShape(one.id, { fillColor: '#ffcc00' }));
  return doc;
}
/** What an object is, with its atoms by their places in the drawing. */
function told(doc: Doc) {
  const o = readPi(piParts(doc))!, ids = [...doc.atoms.values()].sort((a, b) => a.x - b.x).map((a) => a.id), at = (id: number | undefined) => ids.indexOf(id!);
  return {
    atoms: o.atoms.map(at), look: { ...o.look, size: Math.round(o.look.size * 10) }, c: o.c, part: o.part, electrons: o.settings.electrons, set: o.settings.set,
    byAtom: [...o.settings.atoms ?? []].map(([k, v]) => [at(k), v]), byBond: [...o.settings.bonds ?? []].map(([k, v]) => [k.split('-').map((x) => at(Number(x))).sort(), v]),
    painted: o.parts.filter((s) => s.fillColor?.toLowerCase() === '#ffcc00').map((s) => s.orb!.part), shown: o.parts.filter(shows).map((s) => s.orb!.part).sort(), front: o.parts.filter((s) => s.orb!.front).map((s) => s.orb!.part).sort(),
  };
}

describe.each(Object.keys(TRIPS))('saved in %s', (format) => {
  it('the coefficients beside a π system’s atoms are the same numbers in the same places, still the orbital’s', async () => {
    const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, { z: 8 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1]], 6);
    addPi(doc, atoms, { level: 1, cut: 0.75, coef: 'left', size: 11 });
    const numbers = (d: Doc) => { const x0 = Math.min(...[...d.atoms.values()].map((a) => a.x)), y0 = Math.min(...[...d.atoms.values()].map((a) => a.y)); return piParts(d).filter((s) => s.orb!.pi!.mark).map((s) => [s.text!.runs.map((r) => r.text).join(''), s.text!.runs[0].color, s.text!.runs[0].size, Math.round((s.x1 + s.x2) / 2 - x0), Math.round((s.y1 + s.y2) / 2 - y0), s.rot ?? 0, !!s.pin]).sort(); };
    const was = numbers(doc);
    expect(was.length).toBeGreaterThan(1);
    const back = await TRIPS[format](doc);
    expect(numbers(back)).toEqual(was);
    // (and once opened, they rotate about their atoms and stay upright)
    turn(back, [0, 0, 1], 90);
    expect(numbers(back).every((n) => n[5] === 0 && n[6])).toBe(true);
    expect(numbers(back)).toHaveLength(was.length);
    back.edit('All', () => redrawPi(back, piParts(back), { coef: 'all' }));
    expect(numbers(back)).toHaveLength(7);
  });

  it('a π system’s orbital is the same object, and is redrawn with its hand-painted lobe', async () => {
    const doc = allyl(), back = await TRIPS[format](doc);
    expect(told(back)).toEqual(told(doc));
    expect(solutionOf(back, readPi(piParts(back))!)).not.toBeNull();
    // turned further, only the lobe painted by hand has a paint of its own
    turn(back, [1, 0, 0], 20);
    expect(told(back).painted.length).toBe(1);
    back.edit('Phases', () => redrawPi(back, piParts(back), { look: 'shaded' }));
    expect(new Set(piParts(back).filter(shows).map((s) => s.fillColor!.toLowerCase()))).toEqual(new Set(['#1c1c1c', '#ffffff']));
  });

  it.each(['3d', 'mo'] as const)('a π system drawn in the style %s goes on being drawn as it would have', async (style) => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1, look: 'colour', size: 13, style, ...(style === '3d' ? { near: true } : { clear: 0.4 }) });
    turn(doc, [0.8, 0.6, 0], 60);
    const back = await TRIPS[format](doc);
    for (const d of [doc, back]) turn(d, [1, 0, 0], 15);
    const paint = (d: Doc) => piParts(d).filter(shows).sort((a, b) => a.orb!.part - b.orb!.part).map((s) => [s.orb!.part, s.fill, s.fillColor?.toLowerCase(), s.color?.toLowerCase(), s.lineWidth, +(s.transparency ?? 0).toFixed(3), +(s.lineTransparency ?? 0).toFixed(3)]);
    expect(paint(back)).toEqual(paint(doc));
    const { size: a, ...look } = readPi(piParts(back))!.look, { size: b, ...was } = readPi(piParts(doc))!.look;
    expect(look).toEqual(was);
    expect(a).toBeCloseTo(b, 1);
  });

  it('hybrid and d orbitals go on turning with their atom as they would have', async () => {
    const { doc, atoms } = build([{}, {}, {}], [[0, 1, 1], [1, 2, 1]]);
    turn(doc, [0.8, 0.6, 0], 40);
    for (const kind of ['sp3', 'd', 'dz2'] as const) doc.edit('Orbital', () => putOrbital(doc, { kind, look: 'shaded', angle: 30, size: 12 }, doc.atoms.get(atoms[0])!, atoms[0]));
    const back = await TRIPS[format](doc);
    for (const d of [doc, back]) turn(d, [0, 1, 0], 50);
    const specs = (d: Doc) => new Map(orbitalsAmong(d, d.shapes.keys()).map((p) => { const s = readOrbital(p)!.spec; return [s.kind, [...s.up!, ...(s.right ?? [])]]; }));
    const was = specs(doc), now = specs(back);
    expect([...now.keys()].sort()).toEqual(['d', 'dz2', 'sp3']);
    for (const [kind, v] of was) v.forEach((x, i) => expect(now.get(kind)![i], `${kind} ${i}`).toBeCloseTo(x, 2));
  });
});

describe('what a damaged file says', () => {
  const tag = (pi: unknown, more: object = {}) => soundOrbitalTag({ kind: 'pi', look: 'shaded', part: 0, pi, ...more });
  it('a π part with no level or coefficient, or one out of range, is no orbital', () => {
    for (const pi of [undefined, null, 'x', 4, [], {}, { level: 1 }, { c: 0.5 }, { level: 1.5, c: 0 }, { level: -2, c: 0 }, { level: MAX_PI_ATOMS + 1, c: 0 }, { level: 1, c: NaN }, { level: 1, c: 7 }, { level: 1, c: Infinity }]) expect(tag(pi), JSON.stringify(pi)).toBeUndefined();
    expect(tag({ level: 1, c: 0.5 })).toBeDefined();
  });

  it('values that aren’t sound are left off, and the rest kept', () => {
    expect(soundPiTag({ level: 0, c: 0.5, e: 9, h: 'x', k: [[0, 1, 1e9], [0, 1], 'k', [0, 1, 0.8], [-1, 1, 1]], electrons: -3, set: '__proto__', side: 'yes', equal: 1, part: {}, cut: 1e9, coef: '__proto__', mark: 1 })).toEqual({ level: 0, c: 0.5, k: [[0, 1, 0.8]] });
    const k = Array.from({ length: 1e5 }, () => [0, 1, 1]);
    expect(soundPiTag({ level: 0, c: 0.5, k })!.k!.length).toBeLessThanOrEqual(4 * MAX_PI_ATOMS);
  });

  it('directions that aren’t unit vectors are left off a tag and a pin', () => {
    for (const up of [[0, 0, 0], [1, 0], [1, 0, 0, 0], [2, 0, 0], [NaN, 1, 0], ['1', 0, 0], 'up', { 0: 1 }, null]) {
      expect(soundOrbitalTag({ kind: 'p', look: 'shaded', part: 0, up })).toEqual({ kind: 'p', look: 'shaded', part: 0 });
      expect(pinAxes({ dir3: up })).toEqual({});
    }
    expect(pinAxes({ dir3: [0, 0, 1], right3: [3, 0, 0] })).toEqual({ dir3: [0, 0, 1] });
  });

  it('an object with parts that disagree, repeat or are missing opens, turns and redraws without an error', () => {
    const spoil: ((s: Shape, i: number) => Partial<OrbitalTag>)[] = [
      () => ({ part: 0 }), (_, i) => ({ part: i * 1000 }), () => ({ part: 2 ** 31 + 5 }), () => ({ up: [0, 0, 1] }), (s) => ({ pi: { ...s.orb!.pi!, level: MAX_PI_ATOMS } }),
      (s) => ({ pi: { ...s.orb!.pi!, c: 0 } }), (s) => ({ pi: { ...s.orb!.pi!, k: [[200, 0, 1], [0, 0, 1]] } }), (_, i) => ({ look: i % 2 ? 'none' : 'colour', colours: ['red', 'nonsense'] }),
    ];
    for (const [n, f] of spoil.entries()) {
      const doc = allyl(), c = structuredClone(doc.contents());
      c.shapes.forEach((s, i) => { if (s.orb) s.orb = { ...s.orb, ...f(s, i) }; });
      const got = soundContents(c);
      if (!got) continue;
      const d = docOf(got);
      expect(() => { turn(d, [1, 0, 0], 30); d.edit('Level', () => redrawPi(d, piParts(d), { level: 0 })); }, `case ${n}`).not.toThrow();
      for (const s of d.shapes.values()) for (const v of [s.x1, s.y1, s.x2, s.y2]) expect(Number.isFinite(v), `case ${n}`).toBe(true);
      expect(d.shapes.size).toBeLessThan(40);
    }
  });
});

describe('lobes in no group, put into one group in PowerPoint', () => {
  const S1 = 'ppt/slides/slide1.xml', GRP = '<p:nvGrpSpPr><p:cNvPr id="900" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  /** The slide with all its shapes in one group, `times` over (simulated, by ECMA-376 Part 1, 19.3.1.22). */
  async function grouped(times: number): Promise<Doc> {
    const { doc, atoms } = polyene(4), deck = Deck.blank(new Doc());
    addPi(doc, atoms, { level: 0 });
    turn(doc, [1, 0, 0], 60);
    doc.edit('Ungroup', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { grp: undefined }); });
    const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '' }] }, pptxOpts));
    const x = strFromU8(files[S1]), all = x.match(/<p:sp>.*?<\/p:sp>/gs)!.filter((s) => s.includes('custGeom')), first = x.indexOf(all[0]);
    expect(all).toHaveLength(8);
    let rest = x;
    for (const s of all) rest = rest.replace(s, '');
    const now = `${rest.slice(0, first)}<p:grpSp>${GRP}${all.join('').repeat(times)}</p:grpSp>${rest.slice(first)}`;
    return docOf(readPptx(zipSync({ ...files, [S1]: strToU8(now) })).slides[0].contents);
  }
  it('are still one orbital, and two copies are two', async () => {
    expect(orbitalsAmong(await grouped(1), piParts(await grouped(1)).map((s) => s.id))).toHaveLength(1);
    const two = await grouped(2), ids = new Map<number | undefined, number>();
    for (const s of piParts(two)) ids.set(s.orb!.id, (ids.get(s.orb!.id) ?? 0) + 1);
    expect([...ids.values()]).toEqual([8, 8]);
  });
});

it('a coefficient is written for PowerPoint as one line, never wrapped in its small box', async () => {
  const { doc, atoms } = polyene(4), deck = Deck.blank(new Doc());
  addPi(doc, atoms, { level: 1, coef: 'all' });
  const x = strFromU8(unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '' }] }, pptxOpts))['ppt/slides/slide1.xml']);
  const numbers = x.match(/<p:sp>.*?<\/p:sp>/gs)!.filter((s) => /<a:t>−?0\.\d\d<\/a:t>/.test(s));
  expect(numbers).toHaveLength(4);
  for (const s of numbers) expect(s).toMatch(/<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"/);
});
