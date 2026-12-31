// @vitest-environment jsdom
//
// Ignored warnings and types turned off for a file: what an ignored warning lasts through and what brings it
// back, and that both are kept by every kind of file. (Textbook structures; no chemistry value is checked.)
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { factsCode } from '../src/warnings/facts';
import { stereoKey } from '../src/chem/stereo';
import { StructureChecks } from '../src/chem/warnings';
import { fixWarning, ignoreWarnings, restoreWarnings, type Found } from '../src/warnings/drawing';
import { structureFound } from '../src/ui/mode-problems';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, runStyleOf } from '../src/document/document';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { copiedDrawing } from '../src/io/extract-drawing';
import { embedDrawingOf } from '../src/io/picture-embed';
import { plainMeasure } from '../src/chem/reaction';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);

/** A carbon at (x, 100) with five carbons on it: too many bonds. */
function crowded(doc: Doc, x = 100): number {
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(x, 100).id;
    for (let i = 0; i < 5; i++) doc.addBond(id, doc.addAtom(x + 14.4 * Math.cos(i * 1.257), 100 + 14.4 * Math.sin(i * 1.257)).id);
  });
  return id;
}
const listed = (doc: Doc, checks = new StructureChecks(doc)): Found[] => { checks.update(); return structureFound(doc, checks.list('list')); };
const types = (doc: Doc) => listed(doc).map((x) => x.f.type).sort();
function ignoreAll(doc: Doc, which: (x: Found) => boolean = () => true): void {
  const checks = new StructureChecks(doc), list = listed(doc, checks).filter(which);
  expect(list.length).toBeGreaterThan(0);
  doc.edit('Ignore Warnings', () => ignoreWarnings(doc, list, (kind, id) => (kind === 'caption' ? [] : checks.foundOn(kind, id))));
}
const saved = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;

describe('an ignored warning', () => {
  it('stays ignored when the structure is moved, colored, saved, reopened, or copied', () => {
    const doc = new Doc(), id = crowded(doc);
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
    ignoreAll(doc);
    expect(types(doc)).toEqual([]);
    doc.edit('Move', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x * 1.5 + 40, y: a.y * 1.5, color: '#0000ff' }); });
    expect(types(doc)).toEqual([]);
    expect(types(saved(saved(doc)))).toEqual([]);
    const other = new Doc();
    other.edit('Paste', () => { other.addAtom(500, 500); insertDrawing(other, extractDrawing(doc, null), { x: 100, y: 100 }); });
    expect(types(other)).toEqual([]);
    doc.undo(); doc.undo();
    expect(doc.atoms.get(id)!.ignored).toBeUndefined();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it.each([
    ['another charge', (d: Doc, id: number) => d.updateAtom(id, { charge: -1 })],
    ['another element', (d: Doc, id: number) => d.updateAtom(id, { z: 7 })],
    ['another bond', (d: Doc, id: number) => { d.addBond(id, d.addAtom(100, 60).id); }],
    ['another bond order', (d: Doc, id: number) => d.updateBond(d.adj.get(id)![0], { order: 2 })],
    ['another neighbor', (d: Doc, id: number) => { const b = d.bonds.get(d.adj.get(id)![0])!; d.updateAtom(b.a1 === id ? b.a2 : b.a1, { z: 9 }); }],
  ] as const)('comes back with %s, and is ignored again when that is undone', (_n, change) => {
    const doc = new Doc(), id = crowded(doc);
    ignoreAll(doc);
    doc.edit('Change', () => change(doc, id));
    expect(types(doc)).toContain('structure.too-many-bonds');
    doc.undo();
    expect(types(doc)).toEqual([]);
  });

  // (every label typed on a neighbor of the atom, and on the atom itself: a file keeps the text and not the element it was typed as)
  it.each(['OMe', 'OTBS', 'NMe2', 'NO2', 'OTf', 'SiMe3', 'PPh3', 'SO3-', 'NH3+', 'NMe3+', 'CO2-', 'O-', 'OH', 'NH2', 'HO', 'H2N', 'CH3', 'Cl', 'MgBr', 'SnBu3', 'B(OH)2', 'NHBoc', 'N3', 'CF3', 'Ph', 'Ar', 'R', 'D', 'N+'])('stays ignored on and beside %s after saving and opening', (label) => {
    const doc = new Doc(), id = crowded(doc);
    const beside = doc.adj.get(id)!.map((x) => { const b = doc.bonds.get(x)!; return b.a1 === id ? b.a2 : b.a1; })[0];
    const f = { type: 'structure.too-many-bonds', text: '' } as const, last = (d: Doc) => [...d.atoms.values()].find((a) => Math.abs(a.x - d.atoms.get(at(d))!.x) > 1 && d.adj.get(a.id)!.length === 1 && isBeside(d, a))!.id;
    const at = (d: Doc) => [...d.atoms.values()].find((a) => d.adj.get(a.id)!.length === 5)!.id;
    const isBeside = (d: Doc, a: { x: number; y: number }) => Math.abs(a.y - d.atoms.get(at(d))!.y) < 1 && a.x > d.atoms.get(at(d))!.x;
    doc.edit('Label', () => (Editor.prototype as unknown as { labelByRule(this: { doc: Doc }, id: number, text: string, el: boolean): void }).labelByRule.call({ doc }, beside, label, false));
    const back = saved(doc);
    expect(factsCode(back, 'atom', at(back), f)).toBe(factsCode(doc, 'atom', id, f));
    expect(factsCode(back, 'atom', last(back), f)).toBe(factsCode(doc, 'atom', beside, f));
  });

  it('tells labels, charges and elements apart', () => {
    const doc = new Doc(); let id = 0;
    doc.edit('Draw', () => { id = doc.addAtom(0, 0).id; });
    const f = { type: 'structure.isotope', text: '' } as const;
    const codes = [{ label: null, z: 6 }, { label: null, z: 7 }, { label: null, z: 7, charge: 1 }, { label: 'OMe', z: 8 }, { label: 'SMe', z: 16 }, { label: 'SO3', z: 16 }, { label: 'SO3-', z: 16 }, { label: 'D', z: 1 }, { label: null, z: 1 }]
      .map((x) => { doc.edit('Change', () => doc.updateAtom(id, { charge: 0, ...x })); return factsCode(doc, 'atom', id, f); });
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('on a double bond by an older version, kept on its first atom, stays ignored until it is restored', () => {
    const doc = new Doc();
    let b = 0;
    doc.edit('Draw', () => {
      const [p, q, r, s] = [[80, 107], [92, 100], [104, 107], [116, 100]].map(([x, y]) => doc.addAtom(x, y).id);
      doc.addBond(p, q); b = doc.addBond(q, r, 2).id; doc.addBond(r, s);
      doc.updateBond(b, { showStereo: true, stereoLabel: 'Z' } as never);
    });
    const checks = new StructureChecks(doc), f = { type: 'structure.stereo-label', text: 'x', facts: 'Z>E' } as const;
    const seen = () => (checks as unknown as { ignoredHere(k: string, x: unknown, f: unknown): boolean }).ignoredHere('bond', doc.bonds.get(b), f);
    expect(seen()).toBe(false);
    const a1 = doc.bonds.get(b)!.a1;
    doc.edit('Old', () => doc.updateAtom(a1, { ignoreWarnings: true }));
    expect(seen()).toBe(true);
    doc.edit('Restore', () => restoreWarnings(doc, [{ kind: 'bond', id: b, f }], () => []));
    expect(seen()).toBe(false);
  });

  it("on any bond of a ring by another program counts for the ring's warning, until it is restored", () => {
    const doc = new Doc(), bonds: number[] = [];
    doc.edit('Draw', () => { const at = [0, 1, 2].map((i) => doc.addAtom(100 + 14.4 * i, 100).id); at.forEach((a, i) => bonds.push(doc.addBond(a, at[(i + 1) % 3]).id)); });
    const checks = new StructureChecks(doc), f = { type: 'structure.not-aromatic', text: 'x', ring: bonds } as const;
    const seen = () => (checks as unknown as { ignoredHere(k: string, x: unknown, f: unknown): boolean }).ignoredHere('bond', doc.bonds.get(bonds[0]), f);
    expect(seen()).toBe(false);
    doc.edit('Mark', () => doc.updateBond(bonds[2], { ignoreWarnings: true }));
    expect(seen()).toBe(true);
    doc.edit('Restore', () => restoreWarnings(doc, [{ kind: 'bond', id: bonds[0], f: { ...f, ring: [...bonds] } }], () => []));
    expect(seen()).toBe(false);
  });

  it('is kept for what a stereo label says, however Settings shows it', () => {
    expect(['(R)', 'R'].map(stereoKey)).toEqual(['R', 'R']);
    expect(['(Ra)', 'M', '(M)'].map(stereoKey)).toEqual(['Ra', 'Ra', 'Ra']);
    expect(stereoKey('(R*)')).toBe('(R*)');
  });

  it('in a text box comes back when a digit is raised instead of lowered', () => {
    const doc = new Doc();
    let id = 0;
    const code = () => factsCode(doc, 'caption', id, { type: 'structure.ion-charge', text: 'x' });
    doc.edit('Type', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'SO' }, { text: '4', sub: true }, { text: '2+', sup: true }] } as never).id; });
    const was = code();
    doc.edit('Raise', () => doc.updateCaption(id, { runs: [{ text: 'SO' }, { text: '42+', sup: true }] } as never));
    expect(code()).not.toBe(was);
  });

  it('is not taken along by something elsewhere in the drawing', () => {
    const doc = new Doc();
    crowded(doc);
    ignoreAll(doc);
    crowded(doc, 400);
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it('is one of two on the same atom, and the other stays; other programs are told only once both are ignored', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Isotope', () => doc.updateAtom(id, { isotope: 99 }));
    expect(types(doc)).toEqual(['structure.isotope', 'structure.too-many-bonds']);
    ignoreAll(doc, (x) => x.f.type === 'structure.isotope');
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
    expect(writeCdxml(doc)).not.toContain('IgnoreWarnings="yes"');
    expect(types(saved(doc))).toEqual(['structure.too-many-bonds']);
    ignoreAll(doc);
    expect(writeCdxml(doc)).toContain('IgnoreWarnings="yes"');
    expect(types(saved(doc))).toEqual([]);
  });

  it('from an older version or another program covers everything on the atom, now and later', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Old', () => doc.updateAtom(id, { ignoreWarnings: true }));
    const back = saved(doc);
    expect(types(back)).toEqual([]);
    const at = [...back.atoms.values()].find((a) => a.ignoreWarnings)!;
    expect(at.ignored).toBeUndefined();
    back.edit('Isotope', () => back.updateAtom(at.id, { isotope: 99, charge: 1 }));
    expect(types(back)).toEqual([]);
  });

  it('comes back alone from Restore, the others on the atom staying ignored', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Old', () => doc.updateAtom(id, { isotope: 99, ignoreWarnings: true }));
    const checks = new StructureChecks(doc);
    checks.update();
    const all = structureFound(doc, checks.ignored());
    expect(all.map((x) => x.f.type).sort()).toEqual(['structure.isotope', 'structure.too-many-bonds']);
    doc.edit('Restore', () => restoreWarnings(doc, all.filter((x) => x.f.type === 'structure.isotope'), (k, i) => (k === 'caption' ? [] : checks.foundOn(k, i))));
    expect(types(doc)).toEqual(['structure.isotope']);
  });
});

describe('a type turned off for a file', () => {
  const OFF = ['structure.too-many-bonds', 'type.of-a-newer-version'], SLIPS = ['text.misspelled|stirrd', 'text.formula|PdCl2', 'text.article|a “hour” & <more>'];
  it('is kept by CDXML, and a file with nothing ignored or off has no trace of it', () => {
    const doc = new Doc();
    crowded(doc);
    expect(writeCdxml(doc)).not.toMatch(/warnings off|ignored text|warnings ignored|IgnoreWarnings/);
    doc.edit('texts', () => { for (const text of ['A stirrd solution of PdCl2', 'for a\u00a0\n“hour” & <more>']) doc.addCaption({ x: 300, y: 300, runs: [{ text }] } as never); });
    doc.edit('Turn Off Warning', () => doc.setStyle({ ...doc.style, warningsOff: OFF, textIgnored: SLIPS }));
    expect(types(doc)).toEqual([]);
    // (the tags of the page are kept on its first text, as other programs drop the page's own)
    const page = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml').querySelector('page')!;
    expect([...page.children].filter((e) => /warnings off|ignored text/.test(e.getAttribute('Name') ?? ''))).toEqual([]);
    const back = saved(saved(doc));
    expect(back.style.warningsOff).toEqual(OFF);
    expect(back.style.textIgnored).toEqual(SLIPS);
    expect(types(back)).toEqual([]);
    doc.undo();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it('ignored words go with a copy or a picture only when what is copied has them', () => {
    const doc = new Doc(), KEY = 'text.extra-space|Project Example';
    let atom = 0, words = 0, cell = 0;
    doc.edit('Draw', () => {
      atom = doc.addAtom(100, 100).id;
      words = doc.addCaption({ x: 300, y: 300, runs: [{ text: 'Project  ' }, { text: 'Example is new' }] } as never).id;
      cell = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, table: { cols: [10], head: 0, notes: [{ text: 'stirrd' }], rows: [[{ runs: [] }]] } } as never).id;
      doc.setStyle({ ...doc.style, textIgnored: [KEY, 'text.misspelled|stirrd', 'text.misspelled|goneword'] });
    });
    const sel = (more: object) => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>(), ...more });
    const ignoredIn = (cdxml: string) => readCdxml(cdxml).doc.style.textIgnored;
    const written = (more: object) => writeCdxml(copiedDrawing(doc, sel(more)));
    expect(written({ atoms: new Set([atom]) })).not.toMatch(/Example|stirrd|goneword|ignored text/);
    expect(ignoredIn(written({ captions: new Set([words]) }))).toEqual([KEY]);
    expect(ignoredIn(written({ shapes: new Set([cell]) }))).toEqual(['text.misspelled|stirrd']);
    // (the whole drawing: not the words of text deleted since, or of what is hidden)
    expect(ignoredIn(writeCdxml(doc))).toEqual([KEY, 'text.misspelled|stirrd']);
    doc.edit('Hide', () => doc.updateCaption(words, { hidden: true }));
    expect(writeCdxml(embedDrawingOf(doc))).not.toMatch(/Example/);
    expect(doc.style.textIgnored).toHaveLength(3);
  });

  it('is not carried into another file with a copy', () => {
    const doc = new Doc();
    crowded(doc);
    doc.edit('Turn Off Warning', () => doc.setStyle({ ...doc.style, warningsOff: OFF, textIgnored: SLIPS }));
    const other = new Doc();
    other.edit('Paste', () => insertDrawing(other, extractDrawing(doc, null), { x: 100, y: 100 }));
    expect(other.style.warningsOff ?? other.style.textIgnored).toBeUndefined();
    expect(types(other)).toEqual(['structure.too-many-bonds']);
  });

  it('is kept by .pptx, .docx and .xlsx, and is one step for Undo', async () => {
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    d.setWarningChoices({ warningsOff: OFF, textIgnored: SLIPS }, 'Turn Off Warning');
    const opts: PptxOptions = { async picture(x) { const b = x.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
    const slide = new Doc();
    crowded(slide);
    const deck = readPptx(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, opts));
    expect(deck.master.drawing).toMatchObject({ warningsOff: OFF, textIgnored: SLIPS });

    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setStructure(0, 0, slide.contents()));
    wb.setWarningChoices({ warningsOff: OFF, textIgnored: SLIPS }, 'Turn Off Warning');
    expect((await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => PNG }))).book.drawingStyle).toMatchObject({ warningsOff: OFF, textIgnored: SLIPS });
    wb.undo();
    expect(wb.drawingStyle.warningsOff ?? wb.drawingStyle.textIgnored).toBeUndefined();

    const base = newDocument(), n = runStyleOf(base.styles.Normal);
    const t = { ...base, runs: [objectRun(1, n), { ...n, text: '\n' }], objects: { 1: { kind: 'drawing' as const, contents: slide.contents() } }, drawingStyle: { ...(base.drawingStyle ?? slide.style), warningsOff: OFF, textIgnored: SLIPS } };
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    expect((await readDocx(await writeDocx(t as never, deps))).doc.drawingStyle).toMatchObject({ warningsOff: OFF, textIgnored: SLIPS });
  });
});

describe('the fixes', () => {
  const only = (doc: Doc) => { const l = listed(doc); expect(l).toHaveLength(1); return l[0]; };
  it('add the + of a nitrogen with four bonds', () => {
    const doc = new Doc();
    let n = 0;
    doc.edit('Draw', () => { n = doc.addAtom(100, 100, 7).id; for (const [x, y] of [[86, 100], [114, 100], [100, 86], [100, 114]]) doc.addBond(n, doc.addAtom(x, y).id); });
    const f = only(doc);
    doc.edit('Add + Charge', () => { fixWarning(doc, f, plainMeasure(doc)); });
    expect(doc.atoms.get(n)!.charge).toBe(1);
    expect(types(doc)).toEqual([]);
    doc.undo();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });
  // (its charge is not all that is missing in these, or another bond is meant: IUPAC Gold Book, azides, diazo compounds, nitro compounds, isocyanides)
  it.each([
    ['an azide', [[7, 2], [7, 2]]], ['a diazo compound', [[6, 2], [7, 2]]], ['an isocyanide', [[6, 1], [6, 3]]], ['an N-oxide', [[8, 1], [6, 1], [6, 1], [6, 1]]], ['a nitro group', [[8, 2], [8, 1], [6, 1]]],
  ] as const)('do not offer + for %s', (_n, on) => {
    const doc = new Doc();
    doc.edit('Draw', () => { const n = doc.addAtom(100, 100, 7).id; on.forEach(([z, order], i) => doc.addBond(n, doc.addAtom(100 + 14.4 * Math.cos(i * 1.57), 100 + 14.4 * Math.sin(i * 1.57), z).id, order)); });
    const many = listed(doc).filter((x) => x.f.type === 'structure.too-many-bonds');
    expect(many.length).toBeGreaterThan(0);
    expect(many.every((x) => !x.f.fix)).toBe(true);
  });
  it('turn a bond on its own into a line in its place', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(120, 110).id); doc.addBond(doc.addAtom(300, 100).id, doc.addBond(doc.addAtom(312, 107).id, doc.addAtom(324, 100).id).a1); });
    const f = listed(doc).find((x) => x.f.type === 'structure.lone-bond')!;
    expect(f).toBeDefined();
    let made: { shape: number } | null = null;
    doc.edit('Change to Line', () => { made = fixWarning(doc, f, plainMeasure(doc)); });
    expect(doc.shapes.get(made!.shape)).toMatchObject({ kind: 'line', x1: 100, y1: 100, x2: 120, y2: 110 });
    expect(doc.atoms.size).toBe(3);
  });
});
