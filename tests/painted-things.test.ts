// @vitest-environment jsdom
//
// Where the things on a drawing are as painted: what Expand Generic Structure draws clear of, and what
// the arrows at the window's edge point to. (Plumbing test: the sizes and places are invented. main.ts
// runs the app when imported, so its use of them is checked from its source.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { emptyTable } from '../src/table';
import { plainMeasure } from '../src/chem/reaction';
import { drawCopies } from '../src/chem/markush';
import { edgeTargets, rightOfEverything } from '../src/live/painted';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fnSource = (head: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };
const LONG = 'A long line of text that runs well past its start';

/** Ethane at the origin, and whatever `more` adds. */
function drawing(more: (d: Doc) => void = () => {}): Doc {
  const d = new Doc();
  d.edit('make', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(12, 7).id; d.addBond(a, b); more(d); });
  return d;
}

describe('where Expand Generic Structure draws its copies', () => {
  it.each([
    ['a table', 300, (d: Doc) => { d.addShape({ kind: 'table', x1: 0, y1: 50, x2: 300, y2: 120, table: emptyTable(3, 3, 10) }); }],
    ['a rectangle drawn from right to left', 250, (d: Doc) => { d.addShape({ kind: 'rect', x1: 250, y1: 50, x2: 20, y2: 120 }); }],
    ['a long text box', 150, (d: Doc) => { d.addCaption({ x: 0, y: 60, runs: [{ text: LONG }], justify: 'left' }); }],
    ['a curved arrow', 75, (d: Doc) => { d.addArrow({ tail: { x: 50, y: 0 }, head: { x: 50, y: 60 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 180, headLength: 10, headWidth: 3 }); }],
    ['a long atom label', 40, (d: Doc) => { d.addAtom(30, 0, 6, { label: 'OTBDPS' }); }],
  ] as const)('is right of %s, not only of where it starts', (_what, least, add) => {
    const d = drawing(add);
    expect(rightOfEverything(d, plainMeasure(d))()).toBeGreaterThanOrEqual(least);
    expect(fnSource('async function expandGeneric(')).toContain('rightOfEverything(doc, editor.measure())');
  });
  it('is not pushed aside by a title across the page above, when the copies are drawn below it', () => {
    const title = (d: Doc) => { d.addCaption({ x: 0, y: -200, runs: [{ text: LONG }], justify: 'left', wrap: 880 }); };
    const d = drawing(title);
    const chain = new Doc();
    chain.bulk(() => { chain.addBond(chain.addAtom(0, 0).id, chain.addAtom(12, 7).id); });
    let made: number[][] = [];
    const m = plainMeasure(d);
    const right = rightOfEverything(d, m);
    expect(right()).toBeGreaterThan(800);
    d.edit('copies', () => { made = drawCopies(d, d.atoms.keys(), [chain, chain], { right, top: 0 }, () => m); });
    for (const id of made.flat()) expect(d.atoms.get(id)!.x).toBeLessThan(200);
    // beside the rows the copies take, it still counts
    const wide = drawing((x) => { x.addShape({ kind: 'rect', x1: 0, y1: 20, x2: 300, y2: 30 }); });
    wide.edit('copies', () => { made = drawCopies(wide, wide.atoms.keys(), [chain, chain], { right: rightOfEverything(wide, m), top: 0 }, () => plainMeasure(wide)); });
    for (const id of made.flat()) expect(wide.atoms.get(id)!.x).toBeGreaterThan(300);
  });
  it('copes with a drawing of very many atoms', () => {
    const d = new Doc();
    d.bulk(() => { for (let i = 0; i < 200000; i++) d.addAtom(i, 0); });
    expect(rightOfEverything(d, plainMeasure(d))()).toBe(199999);
  });
});

describe('what the arrows at the window\'s edge point to', () => {
  it('is only what is shown: not a hidden structure, text box, arrow or shape', () => {
    const d = drawing((x) => {
      x.addAtom(500, 0, 8);
      x.addCaption({ x: 600, y: 0, runs: [{ text: 'hidden' }], justify: 'left', hidden: true });
      x.addShape({ kind: 'rect', x1: 700, y1: 0, x2: 720, y2: 20, hidden: true });
      x.addShape({ kind: 'rect', x1: 800, y1: 0, x2: 820, y2: 20 });
    });
    d.edit('hide', () => { for (const a of [...d.atoms.values()]) if (a.x === 500) d.updateAtom(a.id, { ole: { hidden: true } } as never); });
    expect(edgeTargets(d, true).map((t) => t.what)).toEqual(['structure', 'shape']);
    expect(edgeTargets(d, false).map((t) => t.what)).toEqual(['structure']);
  });
  it('takes a text box to be as wide and tall as its lines', () => {
    const d = drawing((x) => { x.addCaption({ x: 0, y: 100, runs: [{ text: `${LONG}\n${LONG}\n${LONG}` }], justify: 'left' }); });
    const box = edgeTargets(d, true).find((t) => t.what === 'text')!.box;
    expect(box.x2 - box.x1).toBeGreaterThan(150);
    expect(box.y2).toBeGreaterThan(115);
    expect(fnSource('function arrowTargets(')).toContain("edgeTargets(doc, orientPrefs.arrowsTo === 'everything')");
  });
});
