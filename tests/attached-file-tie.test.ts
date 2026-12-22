// @vitest-environment jsdom
//
// A label tied to a structure keeps that structure when the file is opened again (issue #573).
// The file now names one of the structure's atoms; before, the structure was guessed as the one
// nearest the label, and in a figure packed tight that could be the next row's, so the label
// jumped there at the next change (Number Compounds, a move).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { refitAttached, placeAttached, attachTag, attachedNode, attachFromTag } from '../src/editor/attached';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { plainMeasure } from '../src/chem/reaction';

/** Two structures one above the other, and a label well below the top one: nearer the bottom one. */
function figure() {
  const doc = new Doc();
  doc.beforeCommit = (before) => refitAttached(doc, before, POINTS);
  let top: number[] = [], bottom: number[] = [];
  doc.edit('Draw', () => {
    const chain = (y: number) => {
      const a = doc.addAtom(0, y), b = doc.addAtom(20, y), c = doc.addAtom(20, y + 10);
      doc.addBond(a.id, b.id);
      doc.addBond(b.id, c.id);
      return [a.id, b.id, c.id];
    };
    top = chain(0);
    bottom = chain(30);
  });
  doc.edit('Label', () => {
    const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: '3a' }], justify: 'center', attach: { atoms: [...top], side: 'below', gap: 14, shift: 0, role: 'label' } });
    placeAttached(doc, c, POINTS);
  });
  return { doc, top, bottom };
}

const label = (d: Doc) => [...d.captions.values()].find((c) => c.attach)!;

describe('a tied label saved in CDXML', () => {
  it('names an atom of its structure', () => {
    const tag = attachTag({ atoms: [1, 2], side: 'below', gap: 3, shift: 0, role: 'label' }, '17');
    expect(attachedNode(tag)).toBe('17');
    expect(attachFromTag(tag)).toEqual({ atoms: [], side: 'below', gap: 3, shift: 0, role: 'label' });
    expect(attachedNode('{"side":"below"}')).toBeUndefined();
    expect(attachedNode('not json')).toBeUndefined();
  });

  it('is tied to the same structure when opened again, though it sits nearer another', () => {
    const { doc, top } = figure();
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(new Set(label(back).attach!.atoms)).toEqual(new Set(top));
  });

  it('stays in place when the drawing changes after opening', () => {
    const { doc } = figure();
    const back = readCdxml(writeCdxml(doc)).doc;
    back.beforeCommit = (before) => refitAttached(back, before, POINTS);
    const { x, y } = label(back);
    back.edit('Number', () => back.updateCaption(label(back).id, { runs: [{ text: '3b' }] }));
    expect([label(back).x, label(back).y]).toEqual([x, y]);
  });

  it('finds its structure by its saved place in a file written before atoms were named', () => {
    const { doc, top } = figure();
    const old = writeCdxml(doc).replace(/,&quot;on&quot;:&quot;[^&]*&quot;/, '');
    expect(old).not.toContain('&quot;on&quot;');
    expect(new Set(label(readCdxml(old).doc).attach!.atoms)).toEqual(new Set(top));
  });

  it('without its box or atom in the file is tied by its whole text as laid out, not by where it starts', () => {
    // two short chains 140 pt apart; a long left-aligned label starting below the left one runs on
    // under the right one, the one it was written for: its text, not its start, is nearest that one
    const doc = new Doc();
    let right: number[] = [];
    doc.edit('Draw', () => {
      const chain = (x: number) => { const p = doc.addAtom(x, 0), q = doc.addAtom(x + 20, 0); doc.addBond(p.id, q.id); return [p.id, q.id]; };
      chain(0);
      right = chain(160);
      doc.addCaption({ x: 40, y: 40, runs: [{ text: 'A long label for the right one' }], justify: 'left', attach: { atoms: right, side: 'below', gap: 14, shift: 0, role: 'label' } });
    });
    // (a file that names no atom and gives the text no box)
    const bare = writeCdxml(doc).replace(/,&quot;on&quot;:&quot;[^&]*&quot;/, '').replace(/(<t [^>]*?) BoundingBox="[^"]*"/, '$1');
    expect(bare).not.toContain('&quot;on&quot;');
    expect(bare).not.toMatch(/<t [^>]*BoundingBox/);
    expect(new Set(label(readCdxml(bare).doc).attach!.atoms)).toEqual(new Set(right));
  });

  /** Two short chains 200 pt apart, the left one's label where `at` puts it, saved. */
  function apart(at: { x: number; y: number }): { doc: Doc; left: number[]; right: number[]; cap: number } {
    const doc = new Doc();
    doc.beforeCommit = (before) => refitAttached(doc, before, plainMeasure(doc));
    const chain = (x: number) => { const p = doc.addAtom(x, 0), q = doc.addAtom(x + 14, 0); doc.addBond(p.id, q.id); return [p.id, q.id]; };
    let left: number[] = [], right: number[] = [], cap = 0;
    doc.edit('Draw', () => {
      left = chain(0);
      right = chain(200);
      cap = doc.addCaption({ x: 0, y: 0, runs: [{ text: '3a' }], justify: 'center', attach: { atoms: [...left], side: 'below', gap: 6, shift: 0, role: 'label' } }).id;
    });
    doc.edit('Move', () => doc.updateCaption(cap, at));
    return { doc, left, right, cap };
  }
  /** The file opened, with the canvas's own refit. */
  function open(xml: string): Doc {
    const back = readCdxml(xml).doc;
    back.beforeCommit = (before) => refitAttached(back, before, plainMeasure(back));
    return back;
  }
  const only = (d: Doc, x: number) => [...d.atoms.values()].filter((a) => Math.abs(a.x - x) < 20).map((a) => a.id);

  it('keeps its structure when it was moved far from it, next to another', () => {
    const { doc, left } = apart({ x: 207, y: 25 });
    const back = open(writeCdxml(doc));
    expect(new Set(label(back).attach!.atoms)).toEqual(new Set(left));
    const at = { x: label(back).x, y: label(back).y };
    // it goes with its own structure, not with the one it is beside
    back.edit('Move', () => back.moveAtoms(only(back, 0), 0, 30));
    expect(label(back).x).toBeCloseTo(at.x, 1);
    expect(label(back).y).toBeCloseTo(at.y + 30, 1);
  });

  for (const old of [false, true]) it(`moved in another program stays where it was put at the next change${old ? ', in a file from before its place was saved' : ''}`, () => {
    const { doc } = apart({ x: 7, y: 30 });
    // the text moved 25 pt to the right and 10 down in the file, as ChemDraw writes it back
    const xml = writeCdxml(doc).replace(/(<t )([^>]*)>/, (_all, t: string, attrs: string) => t + attrs
      .replace(/\bp="([-\d.]+) ([-\d.]+)"/, (_m, x, y) => `p="${Number(x) + 25} ${Number(y) + 10}"`)
      .replace(/BoundingBox="([^"]+)"/, (_m, b: string) => { const v = b.split(' ').map(Number); return `BoundingBox="${v[0] + 25} ${v[1] + 10} ${v[2] + 25} ${v[3] + 10}"`; }) + '>');
    expect(xml).toContain('&quot;by&quot;:[');
    const back = open(old ? xml.replace(/,?&quot;by&quot;:\[[^\]]*\]/g, '') : xml);
    const was = { x: label(back).x, y: label(back).y };
    back.edit('Move', () => back.moveAtoms(only(back, 0), 0, 5));
    expect(label(back).x).toBeCloseTo(was.x, 1);
    expect(label(back).y).toBeCloseTo(was.y + 5, 1);
  });

  it('put beside another structure in another program is tied to it where it is', () => {
    const { doc, right } = apart({ x: 7, y: 30 });
    const xml = writeCdxml(doc).replace(/(<t )([^>]*)>/, (_all, t: string, attrs: string) => t + attrs
      .replace(/\bp="([-\d.]+) ([-\d.]+)"/, (_m, x, y) => `p="${Number(x) + 200} ${y}"`)
      .replace(/BoundingBox="([^"]+)"/, (_m, b: string) => { const v = b.split(' ').map(Number); return `BoundingBox="${v[0] + 200} ${v[1]} ${v[2] + 200} ${v[3]}"`; }) + '>');
    const back = open(xml);
    expect(new Set(label(back).attach!.atoms)).toEqual(new Set(right));
    const was = { x: label(back).x, y: label(back).y };
    back.edit('Move', () => back.moveAtoms(only(back, 200), 0, 5));
    expect(label(back).x).toBeCloseTo(was.x, 1);
    expect(label(back).y).toBeCloseTo(was.y + 5, 1);
  });
});

describe('text stacked under a structure', () => {
  for (const [name, off, closes] of [
    ['closes up when the ID label above it is deleted', (d: Doc, id: number) => d.removeCaption(id), true],
    ['stays below an ID label that is unlinked, which is there still', (d: Doc, id: number) => d.updateCaption(id, { attach: undefined }), false],
  ] as const) it(name, () => {
    const doc = new Doc();
    doc.beforeCommit = (before) => refitAttached(doc, before, plainMeasure(doc));
    let lab = 0, desc = 0;
    doc.edit('Draw', () => {
      const p = doc.addAtom(0, 0), q = doc.addAtom(14, 0);
      doc.addBond(p.id, q.id);
      const tied = (text: string, role: 'label' | 'descriptors') => doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'center', attach: { atoms: [p.id, q.id], side: 'below', gap: 6, shift: 0, role } }).id;
      desc = tied('C2H6', 'descriptors');
    });
    const alone = doc.captions.get(desc)!.y;
    doc.edit('Label', () => {
      lab = doc.addCaption({ x: 0, y: 0, runs: [{ text: '1' }], justify: 'center', attach: { ...doc.captions.get(desc)!.attach!, role: 'label' } }).id;
    });
    const below = doc.captions.get(desc)!.y;
    expect(below).toBeGreaterThan(alone + 5);
    doc.edit('Off', () => off(doc, lab));
    expect(doc.captions.get(desc)!.y).toBeCloseTo(closes ? alone : below, 6);
  });
});
