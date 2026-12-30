// @vitest-environment jsdom
//
// Small faults left from the reviews of batch 62 (coordinators #2761). Each failed before its fix. No chemistry value is taken
// from the code under test: atoms are counted by hand, butane with its two middle carbons repeated three times having eight carbons.
import { describe, expect, it } from 'vitest';
import { repeatBracketsOf } from '../src/chem/move-structure';
import { expandNumbered, hasNumbered, numberedLeft, visibleRepeatGroups, weighLeftUnits } from '../src/chem/polymer';
import { drawingMolfileToKeep, keptMolfileDoc, writeSdfFile } from '../src/io/chem-formats';
import { copiedIds } from '../src/io/extract-drawing';
import { libraryPart, saltMolfile } from '../src/library/structures';
import { Doc, type Atom } from '../src/model';
import { bracketsAround } from '../src/objects';
import { hasFormatting } from '../src/text/html';

/** Butane with its two middle carbons in brackets labeled `repeat`. */
function chainInBrackets(more: (doc: Doc, chain: number[]) => void, repeat = '3'): { doc: Doc; chain: number[] } {
  const doc = new Doc(), chain: number[] = [];
  doc.edit('Draw', () => {
    for (let k = 0; k < 4; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
    more(doc, chain);
    for (const s of bracketsAround({ x1: 6, y1: -14, x2: 31, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
    doc.updateShape([...doc.shapes.keys()][1], { repeat });
  });
  return { doc, chain };
}
const carbons = (doc: Doc, atoms: number[], forFile = false) => (saltMolfile(doc, { atoms, ions: [] }, forFile).match(/^.{30} C  /gm) ?? []).length;
const bracketsCopied = (doc: Doc, atoms: number[]) => copiedIds(doc, { atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }).shapes.size;
const hydrogens = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.z === 1).length;

describe('a repeat group with a hydrogen bond across its brackets', () => {
  it('is drawn out all the same, the hydrogen bond staying on the first unit', () => {
    const { doc, chain } = chainInBrackets((d, c) => { d.addBond(c[1], d.addAtom(12.5, 40, 8).id, 1, 'hydrogen'); });
    expect([carbons(doc, chain), carbons(doc, [...doc.atoms.keys()])]).toEqual([8, 8]);
    expect(saltMolfile(doc, { atoms: chain, ions: [] }, true)).toMatch(/M {2}STY.*MUL/);
    const x = expandNumbered(doc, doc.atoms.keys(), visibleRepeatGroups(doc))!;
    expect([...x.doc.bonds.values()].filter((b) => b.display === 'hydrogen').length).toBe(1);
  });
  it('is drawn out when the hydrogen bond goes to an end of the same chain, which moves along with it', () => {
    const { doc, chain } = chainInBrackets((d, c) => { d.addBond(c[1], c[3], 1, 'hydrogen'); d.addBond(c[2], c[0], 1, 'hydrogen'); });
    const x = expandNumbered(doc, chain, visibleRepeatGroups(doc))!, by = (id: number) => Math.abs(x.doc.atoms.get(id)!.x - doc.atoms.get(id)!.x);
    expect(x.doc.atoms.size).toBe(8);
    // (two units of 25 further out, at one end or the other)
    expect(Math.max(by(chain[0]), by(chain[3]))).toBeCloseTo(50, 0);
    // (and it is back in its place when the file kept of it is opened)
    const back = [...keptMolfileDoc(drawingMolfileToKeep(doc), doc.style)!.atoms.values()].map((a) => a.x).sort((p, q) => p - q);
    expect(back.length).toBe(4);
    for (const k of [1, 2, 3]) expect(back[k] - back[k - 1]).toBeCloseTo(12.5, 0);
  });
});

describe('a molecule in repeat brackets that only hydrogen bonds cross', () => {
  it('has the molecules on both sides where they were when its kept file is opened', () => {
    // (formaldehyde, water three times, formaldehyde)
    const doc = new Doc();
    doc.edit('Draw', () => {
      const [c, o, w, p, d] = [[-52, 0, 6], [-40, 0, 8], [0, 0, 8], [40, 0, 8], [52, 0, 6]].map(([x, y, z]) => doc.addAtom(x, y, z).id);
      doc.addBond(c, o, 2); doc.addBond(p, d, 2);
      doc.addBond(o, w, 1, 'hydrogen'); doc.addBond(w, p, 1, 'hydrogen');
      for (const s of bracketsAround({ x1: -10, y1: -10, x2: 10, y2: 10 }, 'square', { pad: 0 } as never)) doc.addShape(s);
      doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
    });
    const back = [...keptMolfileDoc(drawingMolfileToKeep(doc), doc.style)!.atoms.values()].map((a) => a.x).sort((p, q) => p - q), gaps = back.slice(1).map((x, k) => x - back[k]);
    expect(back.length).toBe(5);
    // (in proportion: the kept file is in its own units)
    const unit = (back[4] - back[0]) / 104;
    for (const [k, want] of [12, 40, 40, 12].entries()) expect(gaps[k] / unit).toBeCloseTo(want, 0);
  });
});

describe('a loose hydrogen inside repeat brackets', () => {
  const kinds: [string, Partial<Atom>][] = [['H', {}], ['D', { isotope: 2 }], ['D typed', { label: 'D' }]];
  it('that is deuterium keeps neither the chain from being drawn out nor its brackets from being copied', () => {
    for (const [, more] of kinds) {
      const { doc, chain } = chainInBrackets((d) => { d.addAtom(18, -10, 1, more); });
      expect([carbons(doc, chain), bracketsCopied(doc, chain)]).toEqual([8, 2]);
    }
  });
  it('that has a hydrogen bond to a structure outside lets the brackets go with their chain', () => {
    let h = 0, o = 0;
    const { doc, chain } = chainInBrackets((d) => { h = d.addAtom(18, -10, 1).id; o = d.addAtom(18, -40, 8).id; d.addBond(h, o, 1, 'hydrogen'); });
    const go = repeatBracketsOf(doc);
    expect([go(new Set(chain)).length, go(new Set([h, o])).length, carbons(doc, chain)]).toEqual([2, 0, 8]);
  });
  it('takes no brackets along to the Compound Library with the structure it touches', () => {
    let d = 0, o = 0;
    const { doc, chain } = chainInBrackets((x) => { d = x.addAtom(18, -10, 1, { isotope: 2 }).id; o = x.addAtom(18, -40, 8).id; x.addBond(d, o, 1, 'hydrogen'); });
    const taken = (atoms: number[]) => libraryPart(doc, { atoms, ions: [] }, new Map()).shapes.size;
    expect([taken([d, o]), taken(chain)]).toEqual([0, 2]);
  });
  it('is there once in a file of the whole page, not once for each unit', () => {
    const { doc } = chainInBrackets((d) => { d.addAtom(18, -10, 1); });
    const x = expandNumbered(doc, doc.atoms.keys(), visibleRepeatGroups(doc))!;
    expect([hydrogens(x.doc), x.doc.atoms.size]).toEqual([1, 9]);
    const h = [...doc.atoms.values()].find((a) => a.z === 1)!.id;
    expect([numberedLeft(doc, [h]), hasNumbered(doc, [h]), writeSdfFile(doc).notes?.some((n) => /one unit/.test(n)) ?? false]).toEqual([false, false, false]);
  });
  it('that is typed D is there once after the kept file of it is opened too', () => {
    const { doc } = chainInBrackets((d) => { d.addAtom(18, -10, 1, { label: 'D' }); });
    const back = keptMolfileDoc(drawingMolfileToKeep(doc), doc.style)!;
    expect(expandNumbered(back, back.atoms.keys(), visibleRepeatGroups(back))!.doc.atoms.size).toBe(9);
  });
  it('is asked of a drawing changed meanwhile without a fault', async () => {
    const { doc, chain } = chainInBrackets(() => {}, 'n'), groups = visibleRepeatGroups(doc);
    doc.edit('Delete', () => doc.removeAtom(chain[1]));
    expect(await weighLeftUnits(doc, { molblock: '', map: chain, bondAt: new Map() }, groups, async () => null)).toEqual([null]);
  });
  it('still leaves a hydrogen ion there in every unit, as a counterion is', () => {
    const { doc } = chainInBrackets((d) => { d.addAtom(18, -10, 1, { charge: 1 }); });
    expect(hydrogens(expandNumbered(doc, doc.atoms.keys(), visibleRepeatGroups(doc))!.doc)).toBe(3);
  });
  it('is no part of a polymer’s unit', async () => {
    const { doc, chain } = chainInBrackets((d) => { d.addAtom(18, -10, 1); }, 'n');
    const ids = [...doc.atoms.keys()], groups = visibleRepeatGroups(doc);
    // (what the chemistry engine is asked for: the pieces round the atoms given)
    const asked: number[] = [];
    await weighLeftUnits(doc, { molblock: '', map: ids, bondAt: new Map([...doc.bonds.values()].map((b) => [b.id, [ids.indexOf(b.a1), ids.indexOf(b.a2)]])) }, groups, async (_m, cuts) => { asked.push(...cuts.filter(([a, b]) => a === b).map(([a]) => ids[a])); return null; });
    expect(asked.sort()).toEqual([chain[1], chain[2]]);
  });
});

describe('text copied from a page', () => {
  const chrome = (more: string) => `<meta charset='utf-8'><span style="color: rgb(31, 41, 55); font-family: monospace; font-size: 14px; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; text-transform: none; -webkit-text-stroke-width: 0px; white-space: normal; background-color: rgb(255, 255, 255); text-decoration-thickness: initial; text-decoration-style: initial; display: inline !important; float: none;${more}">CCO</span>`;
  it('has no formatting of its own in the style a browser writes on all it copies', () => {
    expect(hasFormatting(chrome(''))).toBe(false);
    expect(['font-weight: 700;', 'font-style: italic;', 'color: rgb(200, 0, 0);', 'text-decoration: underline;'].map((s) => hasFormatting(chrome(s)))).toEqual([true, true, true, true]);
    expect(['background-color: rgb(255, 255, 0);', 'color: color(srgb 0.8 0 0);', 'color: oklch(0.6 0.25 29);', 'font-weight: bolder;'].map((s) => hasFormatting(chrome(s)))).toEqual([true, true, true, true]);
    // (a dark gray as a page may write it, and the line break a triple click takes along)
    expect(hasFormatting(`${chrome('color: oklch(0.278 0.033 256.848);')}<br class="Apple-interchange-newline">`)).toBe(false);
    expect(hasFormatting('<span style="font-size: 20px">CCO</span>')).toBe(true);
  });
});
