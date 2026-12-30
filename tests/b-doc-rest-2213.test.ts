// @vitest-environment jsdom
//
// Lock Structures with schemes drawn since, Rich Text files, comments on copied tables, and the picture of a workbook.
// The control words are those of the Rich Text Format Specification 1.9.1 (Microsoft, 2008).
// (no source needed for chemistry: the drawings are plain chains)
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { docMode } from './doc-mode-harness';
import { Doc } from '../src/model';
import type { ParaStyle } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import { readRtf, writeRtf } from '../src/io/rtf';
import { cellsPicture } from '../src/render/object-picture';
import { Workbook } from '../src/sheet/workbook';

const OBJ = '￼';
const read = async (s: string) => (await readRtf(Uint8Array.from(`{\\rtf1\\ansi ${s}}`, (c) => c.charCodeAt(0)))).doc;

const chain = (doc: Doc, x: number, y: number) => { const a = doc.addAtom(x, y), b = doc.addAtom(x + 0.866 * doc.style.bondLength, y - 0.5 * doc.style.bondLength); doc.addBond(a.id, b.id); return a.id; };
const step = (doc: Doc, y: number) => doc.edit('Draw', () => {
  const L = doc.style.bondLength;
  chain(doc, 100, y);
  const r = doc.addArrow({ tail: { x: 100 + 2 * L, y }, head: { x: 100 + 5 * L, y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
  chain(doc, 100 + 6 * L, y + 0.9 * L);
  return r.id;
});
const editor = (doc: Doc) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
};

describe('Lock Structures', () => {
  it('lets a scheme drawn since be tidied, and holds one that was there', () => {
    const doc = new Doc(), ed = editor(doc);
    ed.structuresLocked = true;
    const drawn = step(doc, 100), where = () => JSON.stringify([...doc.atoms.values()].map((a) => [a.x, a.y]));
    expect(ed.reactionHoldsStructures()).toBe(false);
    expect(ed.arrangeHoldsStructures()).toBe(false);
    const was = where();
    expect(withMeasure((t, z) => arialWidth(t, z), () => ed.cleanUpReaction())).not.toBe(false);
    expect(where()).not.toBe(was);
    // (Clean Up of the same structures lines them up as well)
    const other = new Doc(), ed2 = editor(other);
    ed2.structuresLocked = true;
    step(other, 100);
    ed2.selectAll();
    const before = JSON.stringify([...other.atoms.values()].map((a) => a.y));
    withMeasure((t, z) => arialWidth(t, z), () => ed2.cleanUp([]));
    expect(JSON.stringify([...other.atoms.values()].map((a) => a.y))).not.toBe(before);
    // (locked again: held, and a new scheme beside it is still free by itself)
    ed.lockAnew();
    expect(ed.reactionHoldsStructures()).toBe(true);
    const more = step(doc, 400);
    // (with nothing selected, the new one is what is laid out)
    expect(ed.reactionHoldsStructures()).toBe(false);
    ed.sel.arrows.clear();
    ed.sel.arrows.add(more);
    expect(ed.reactionHoldsStructures()).toBe(false);
    ed.sel.arrows.clear();
    ed.sel.arrows.add(drawn);
    expect(ed.reactionHoldsStructures()).toBe(true);
    expect(ed.cleanUpReaction()).toBe(false);
  });
});

describe('A reaction pasted over a structure', () => {
  it('is tidied by itself: the structure near its arrow is no reagent of it', () => {
    const doc = new Doc(), ed = editor(doc), L = doc.style.bondLength;
    ed.structuresLocked = true;
    const arrow = step(doc, 100);
    const made = [...doc.atoms.keys()], near = doc.edit('Draw', () => chain(doc, 100 + 3 * L, 100 - L)), own = { atoms: new Set(made), captions: new Set<number>(), shapes: new Set<number>() };
    const at = (id: number) => { const a = doc.atoms.get(id)!; return [a.x, a.y]; }, was = at(near), first = made.map(at);
    ed.sel.arrows.add(arrow);
    withMeasure((t, z) => arialWidth(t, z), () => { expect(ed.reactionHoldsStructures(own)).toBe(false); ed.cleanUpReaction(own); });
    expect(at(near)).toEqual(was);
    expect(made.map(at)).not.toEqual(first);
    // (without its own parts named, the structure is read as a reagent and moved)
    const other = new Doc(), ed2 = editor(other);
    ed2.sel.arrows.add(step(other, 100));
    const reagent = other.edit('Draw', () => chain(other, 100 + 3 * L, 100 - L)), y = other.atoms.get(reagent)!.y;
    withMeasure((t, z) => arialWidth(t, z), () => ed2.cleanUpReaction());
    expect(other.atoms.get(reagent)!.y).not.toBe(y);
  });
  it('is tidied with only its own parts where it is pasted', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    expect(main).toMatch(/const own = \{ atoms: new Set\(made\), captions: new Set\(caps\), shapes: new Set\(brackets\) \};\r?\n[^\n]*\r?\n\s*editor\.cleanUpReaction\(own\);/);
  });
});

describe('A Rich Text file', () => {
  it('keeps two column breaks in a row, read and saved', async () => {
    const t = await read('One\\par{\\column}{\\column}Two\\par');
    const shape = (d: DocText) => [d.runs.map((r) => r.text).join(''), d.paras.map((p) => !!p.colBreak)];
    expect(shape(t)).toEqual(['One\n\nTwo', [false, true, true]]);
    expect(shape((await readRtf(await writeRtf(t))).doc)).toEqual(shape(t));
    // (one, before text of its own paragraph or after some, is one)
    expect(shape(await read('One\\par{\\column}Two\\column Three\\par'))).toEqual(['One\nTwo\nThree', [false, true, true]]);
  });
  it('keeps a bookmark in the last cell of a header’s table, with no end of its own', async () => {
    const t = await read('{\\header \\trowd\\cellx2000\\cellx4000\\intbl A\\cell{\\*\\bkmkstart m}{\\*\\bkmkend m}\\row\\pard After\\par}Body\\par');
    const table = Object.values(t.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && table.table.rows[0][1].paras?.[0]?.marks).toEqual(['m']);
    expect(JSON.stringify(t.hf)).not.toContain('"m"');
  });
});

describe('A copied table', () => {
  it('has none of the comments on the text in its cells', async () => {
    const d = newDocument();
    const { dm, f } = await docMode({ ...d, runs: [{ text: OBJ, obj: 1 }, { text: '\nEnd' }], paras: [{}, {}], objects: { 1: { kind: 'table', table: { cols: [60], rows: [[{ runs: [{ text: 'a', cmt: '3' }] }]], head: 0, lines: 'none' } } } as DocText['objects'] });
    const mode = dm as unknown as { keepOwnCopy(f: unknown, sel: unknown, plain: string, data: DataTransfer): void; clip: { objects: Record<number, DocObject> } };
    const kept = vi.fn();
    mode.keepOwnCopy(f, { runs: [{ text: OBJ, obj: 1 }], paras: [{}] }, '', { setData: kept } as never);
    expect(JSON.stringify(mode.clip.objects[1])).toContain('"text":"a"');
    expect(JSON.stringify(mode.clip.objects[1])).not.toContain('cmt');
    // (the one in the document keeps it)
    expect(JSON.stringify(f.t.objects[1])).toContain('"cmt":"3"');
  });
});

describe('A caption’s label with very long references', () => {
  it('is never cut inside a number', () => {
    const d = newDocument();
    // (the second caption refers to the first, whose own label is just past the most letters kept)
    const label = (number: string, x: number) => {
      const objects = { 1: { kind: 'seq', name: 'Figure', text: number }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'seq', name: 'Figure', text: '7' }, 4: { kind: 'ref', target: 3 } } as unknown as DocText['objects'];
      const runs = [{ text: 'x'.repeat(x) + ' Figure ' }, { text: OBJ, obj: 1 }, { text: '\nAs in ' }, { text: OBJ, obj: 2 }, { text: ', Figure ' }, { text: OBJ, obj: 3 }, { text: '\n' }, { text: OBJ, obj: 4 }];
      return fieldTexts({ ...d, runs, paras: [{}, {}, {}], objects }).get(4)!.replace(/x+/, 'x');
    };
    for (const [number, x] of [['1234', 4990], ['XII', 4991], ['12a', 4990], ['2.12', 4989], ['2-12', 4989], ['1,234', 4990]] as const) expect(label(number, x), number).toBe('As in x Figure , Figure 7');
    // (one that fits is whole)
    expect(label('1234', 4900)).toBe('As in x Figure 1234, Figure 7');
  });
});

describe('The picture of an embedded workbook', () => {
  it('shows the error of a number too large for its percent format, not ###, in a narrow column', () => {
    const wb = new Workbook(), s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '9e307'); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt: '0%' }); s.colWidths.set(0, 24); s.setInput(0, 1, '1234567'); s.colWidths.set(1, 24); });
    const svg = atob(cellsPicture(wb)!.src.split(',')[1]);
    expect(svg).toContain('>#NUM!<');
    // (a number that is only too wide is still #)
    expect(svg).toMatch(/>#+</);
    // (turned text too)
    wb.edit('t', () => s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { rotate: 45 }));
    expect(atob(cellsPicture(wb)!.src.split(',')[1])).toContain('>#NUM!<');
  });
});
