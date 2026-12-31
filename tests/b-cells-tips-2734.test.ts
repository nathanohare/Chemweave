// @vitest-environment jsdom
//
// Labels looked at as a cell's drawing is done, file names in a Mac's tool tips, a flag at the end of a link, what is said
// of structures that can't be read, arrows read from ink close together, and how a bevel's outlines are made. The structures are
// ethane and methanol. The functions of main.ts are taken from its source and run with what they use passed in.

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { drawThings, type InkThing } from '../src/ai/ink-draw';
import { pastedLabelClashes } from '../src/chem/compound-numbers';
import { plainMeasure } from '../src/chem/reaction';
import * as leftOut from '../src/library/left-out';
import { Doc, type Contents, type Shape } from '../src/model';
import polygonClipping from 'polygon-clipping';
import { shapePolygons } from '../src/render/fills';
import { moveMP, polysMP, regionOf } from '../src/render/highlight-fx';
import { offsetArea } from '../src/render/shape-fx';
import { plainText } from '../src/richtext';
import { structureDoc } from '../src/sheet/structure-doc';
import * as invisible from '../src/text/invisible';
import * as macKeys from '../src/ui/mac-keys';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const part = (from: string, to = '\n}\n') => { const at = main.indexOf(from); expect(at, from).toBeGreaterThan(-1); return main.slice(at, main.indexOf(to, at) + to.length); };
const made = <T>(code: string, name: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return ${name};`)(...Object.values(deps)) as T;

function labelled(z: number, text = '1'): Doc {
  const d = new Doc();
  d.edit('build', () => { const a = d.addAtom(-6, 0), b = d.addAtom(6, 0, z); d.addBond(a.id, b.id); d.addCaption({ x: -3, y: 14, runs: [{ text, bold: true }], justify: 'left' }); });
  return d;
}

describe('a cell\'s structure drawn anew by hand', () => {
  const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(3).join('\n') })) });
  /** Done on a cell drawn from `from`, with `now` drawn in it, beside a cell with `beside`: the labels asked about, and whether the drawing went in. */
  async function done(from: Contents | null, now: Doc, beside: Doc, pick: boolean, more: object = {}, closed?: () => void, during?: () => void): Promise<{ asked: string[][]; went: boolean }> {
    const asked: string[][] = [], tab = { book: {} }, own = labelled(6), cellEdit = { from, ...more };
    let went = false;
    const run = made<() => Promise<void>>(`${['async function withinSeconds(', 'function readOnce(', 'async function clashesInFile(', 'async function labelsAllowDone(', 'async function doneCellStructure('].map((f) => (main.includes(f) ? part(f) : '')).join('\n')}`, 'doneCellStructure', {
      chem: { ready: true, smiles: analyze }, labelsWarned: () => true, askLabelClash: async (l: string[]) => { if (!l.length) return true; asked.push(l); return pick; }, plainText, plainMeasure, pastedLabelClashes, window, structureDoc,
      placedDrawings: () => { during?.(); return [{ where: 'Sheet1!A1', doc: own }, { where: 'Sheet1!A2', doc: beside }]; }, place: null, kbArea: null, editor: { closeCaption: () => { closed?.(); } }, flash: () => {}, overlay: { focus: () => {} },
      doc: now, focusTab: () => tab, cellEdit, checkedDocs: new WeakMap(from ? [[from, own]] : []), finishCellStructure: () => { went = true; },
    });
    await run();
    return { asked, went };
  }
  it('asks at Done about a label that a different compound in another cell has', async () => {
    const was = labelled(6).contents();
    expect(await done(was, labelled(8), labelled(6), true)).toEqual({ asked: [['1']], went: true });
    // (Cancel goes back to the drawing)
    expect(await done(was, labelled(8), labelled(6), false)).toEqual({ asked: [['1']], went: false });
    expect(await done(null, labelled(8), labelled(6), true)).toEqual({ asked: [['1']], went: true });
  });
  it('looks at a label still being typed too', async () => {
    const now = labelled(8, 'x'), c = [...now.captions.values()][0];
    expect(await done(labelled(6).contents(), now, labelled(6), true, {}, () => now.edit('type', () => { now.updateCaption(c.id, { runs: [{ text: '1' }] }); }))).toEqual({ asked: [['1']], went: true });
  });
  it('looks again at what is drawn while the labels are looked at, and asks nothing of a structure to search for', async () => {
    const now = labelled(8, 'x'), c = [...now.captions.values()][0];
    let once = false;
    // (the label is typed only once Done has begun to look at the others)
    const typed = (): void => { if (!once) { once = true; now.edit('type', () => { now.updateCaption(c.id, { runs: [{ text: '1' }] }); }); } };
    expect(await done(labelled(6).contents(), now, labelled(6), true, {}, undefined, typed)).toEqual({ asked: [['1']], went: true });
    expect(await done(labelled(6).contents(), labelled(8), labelled(6), true, { search: true })).toEqual({ asked: [], went: true });
  });
  it('asks nothing for the same compound, or a label that clashed before or was answered as it was pasted', async () => {
    const was = labelled(6).contents();
    expect(await done(was, labelled(6), labelled(6), false)).toEqual({ asked: [], went: true });
    expect(await done(was, labelled(8), labelled(7), false)).toEqual({ asked: [], went: true });
    expect(await done(was, labelled(8), labelled(6), false, { labelsKept: new Set(['1']) })).toEqual({ asked: [], went: true });
  });
});

describe('the tool tip of a file whose name has a key in it, on a Mac', () => {
  it('keeps the name as it is', () => {
    document.body.innerHTML = '<div id="strip" title="Files (Ctrl+O)"><div id="tab" data-own-names title="Ctrl+Z notes.cdxml"><b></b></div></div>';
    const strip = document.querySelector<HTMLElement>('#strip')!;
    macKeys.watchMacTips(strip, true);
    strip.querySelector('b')!.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect([strip.title, document.querySelector<HTMLElement>('#tab')!.title]).toEqual(['Files (Cmd+O)', 'Ctrl+Z notes.cdxml']);
    // (the tabs, the split screen's other file, and the recent files in both menus)
    expect(main.match(/dataset\.ownNames = /g)?.length).toBe(5);
  });
});

describe('a link that ends in a flag drawn as an emoji', () => {
  it('keeps the flag\'s tag characters after a variation selector', () => {
    const tags = '\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
    for (const end of [`\u{1F3F4}${tags}`, `\u{1F3F4}\ufe0f${tags}`, '\u2764\ufe0f']) expect(invisible.linkEnd(`Notes ${end}`), end).toBe(6 + end.length);
    expect(invisible.linkEnd(`Notes \u{1F3F4}\ufe0f\u{E0067}`)).toBe(9);
  });
});

describe('Copy Reaction as SMILES with a polymer the chemistry engine stopped on', () => {
  it('says so in the engine\'s words', async () => {
    const said: string[] = [], stop = 'The chemistry engine took too long on this structure and was stopped (it was restarted).';
    const run = (fails: string) => {
      const polymerFrom = made<unknown>(part('const polymerFrom = ', '\n').includes('=> {') ? part('const polymerFrom = ', '\n}) :').replace(/\}\) :$/, '}) : Promise.resolve(null));') : part('const polymerFrom = ', '\n'), 'polymerFrom', { polymerSmiles: async () => { throw new Error(fails); }, chem: {}, isEngineMessage: (t: string) => t.startsWith('The chemistry engine ') });
      return made<(as: string) => Promise<void>>(part('async function copyReaction('), 'copyReaction', {
        editor: { hasSelection: () => true }, chem: { ready: true }, pickedStep: () => ({}), chemistryFrom: () => null, polymerFrom, hasStereoGroups: () => false, flash: (t: string) => said.push(t),
        stepSpecies: async () => [{ role: 'Starting material', name: 'ethylene', smiles: 'C=C' }, { role: 'Product', name: 'P1', polymer: {} }], REPEAT_LEFT_SMILES: '',
      })('smiles');
    };
    await run(stop);
    await run('no');
    // (a structure that is no polymer, and one with wrong valences beside it)
    await made<(as: string) => Promise<void>>(part('async function copyReaction('), 'copyReaction', {
      editor: { hasSelection: () => true }, chem: { ready: true }, pickedStep: () => ({}), chemistryFrom: () => null, flash: (t: string) => said.push(t), REPEAT_LEFT_SMILES: '',
      stepSpecies: async () => [{ role: 'Starting material', name: 'A', stopped: stop }, { role: 'Product', name: 'B' }],
    })('smiles');
    expect(said.splice(2)).toEqual([`Not copied: B can't be read as a compound (check its valences). A: ${stop}`]);
    expect(said).toEqual([`Not copied: P1: ${stop}`, 'Not copied: P1 can\'t be read as a compound (check its valences).']);
  });
});

describe('structures left out for more than one reason', () => {
  it('has each reason said for a search of the rest', () => {
    const got = leftOut.leftOfSearch({ stopped: '', long: 1, unread: 1 })!;
    expect(got).toContain('2 structures in the drawing couldn\'t be read');
    expect(got).toContain('Check the valences.');
    expect(got).toContain(leftOut.TOO_LONG_SEARCH);
    expect(leftOut.leftOfSearch({ stopped: '' })).toBeUndefined();
    expect(leftOut.noneToSearch({ stopped: '', long: 1, unread: 1 })).toContain(leftOut.TOO_LONG_SEARCH);
    expect(leftOut.noneToSearch({ stopped: 'The chemistry engine stopped.', long: 1 })).toBe(`The chemistry engine stopped. ${leftOut.TOO_LONG_SEARCH}`);
    expect(leftOut.noneToSearch({ stopped: '', unread: 1 })).toBe('The structure couldn\'t be read (check its valences).');
  });
});

describe('Add to SI Project of several structures with one that is too long', () => {
  it('says that it was left out, and puts no other in its place on a compound\'s page', async () => {
    const said: string[] = [], tab = { si: { title: 'Example', compounds: [{ id: 'a' }], readStructure: async () => '', folder: '' } };
    const add = made<(...a: unknown[]) => Promise<void>>(part('async function addStructureToSi('), 'addStructureToSi', {
      finishTyping: () => {}, selectedForLibrary: async (s?: { long?: number }) => { if (s) s.long = 1; return [{ molfile: 'm' }]; }, flash: (t: string) => said.push(t), leftOutNotes: leftOut.leftOutNotes,
      loadSiMode: async () => ({ addFromCanvas: async () => ({ id: 'b', label: '2' }), replaceFromCanvas: async () => true }), openSiCompound: () => {}, molNoteSentences: () => [], journalOf: () => null, scheduleAnalysis: () => {}, askChoice: async () => 'yes',
    });
    await add(tab, 's');
    expect(said[0]).toContain('Added to “Example” as 2.');
    expect(said[0]).toContain('more than 500 atoms in a row');
    await add(tab, 's', 'a', '1');
    expect(said[1]).toContain('more than 500 atoms in a row');
    expect(said[1]).toContain('Select one structure to put on an existing compound page.');
  });
});

describe('Add to SI Project when the project can\'t be written', () => {
  it('leaves what went wrong showing, and says how many of several were not added', async () => {
    const said: string[] = [], tab = { si: { title: 'Example', compounds: [], folder: '' } }, wrong = 'Could not add the compound: the disk is full';
    const add = (writes: boolean[]) => made<(...a: unknown[]) => Promise<void>>(part('async function addStructureToSi('), 'addStructureToSi', {
      finishTyping: () => {}, selectedForLibrary: async (s?: { long?: number }) => { if (s) s.long = 1; return writes.map(() => ({ molfile: 'm' })); }, flash: (t: string) => said.push(t), leftOutNotes: leftOut.leftOutNotes,
      loadSiMode: async () => ({ addFromCanvas: async () => { if (writes.shift()) return { id: 'b', label: '2' }; said.push(wrong); return null; } }), openSiCompound: () => {}, molNoteSentences: () => [], journalOf: () => null, scheduleAnalysis: () => {}, askChoice: async () => 'yes',
    })(tab, 's');
    await add([false]);
    expect(said).toEqual([wrong]);
    await add([true, false]);
    expect(said[2]).toContain('as 2. One structure could not be added.');
  });
});

describe('retrosynthetic arrows read from ink a few points apart', () => {
  const arrow = (y: number, x = 0): InkThing => ({ item: { marks: [1], note: '', sure: true, kind: 'arrow', arrow: 'retro', direction: null, above: '', below: '' }, box: { x1: x, y1: y - 3, x2: x + 200, y2: y + 3 }, line: { tail: { x, y }, head: { x: x + 200, y }, sweep: 0 } } as unknown as InkThing);
  const reach = (r: { shaftSpacing?: number; headWidth: number }) => (r.shaftSpacing ?? 0) / 2 + r.headWidth;
  it('are drawn clear of one another in a style with wide arrows, and the rest stays near', () => {
    for (const ys of [[0, 3], [0, 7], [0, 3, 5, 9]]) {
      const doc = new Doc();
      doc.style = { ...doc.style, arrowWidth: 4 };
      doc.edit('c', () => { drawThings(doc, [...ys.map((y) => arrow(y)), arrow(300)]); });
      const all = [...doc.arrows.values()].sort((a, b) => a.tail.y - b.tail.y);
      all.slice(1).forEach((q, i) => expect(q.tail.y - all[i].tail.y, `${ys}`).toBeGreaterThanOrEqual(reach(q) + reach(all[i])));
      // (room only where it is needed: not the whole scheme many times its size)
      expect(all[all.length - 1].tail.y - all[0].tail.y).toBeLessThan(300 + ys.length * 60);
    }
  });
  it('leaves a row of the same page as it is drawn without them', () => {
    const text = (x: number, y: number): InkThing => ({ item: { marks: [1], note: '', sure: true, kind: 'text', text: 'a name of thirty letters or so' }, box: { x1: x - 15, y1: y - 5, x2: x + 15, y2: y + 5 } } as unknown as InkThing);
    const rows = (more: InkThing[]) => { const doc = new Doc(); doc.style = { ...doc.style, arrowWidth: 4 }; doc.edit('c', () => { drawThings(doc, [text(0, 0), text(80, -1), text(160, 1), ...more]); }); return [...doc.captions.values()].map((c) => c.y); };
    const y = rows([arrow(300), arrow(303)]);
    expect(Math.max(...y) - Math.min(...y)).toBeLessThan(5);
  });
});

describe('a product at the right of two retrosynthetic arrows drawn close together', () => {
  it('stays level with its starting material', () => {
    const arrow = (y: number): InkThing => ({ item: { marks: [1], note: '', sure: true, kind: 'arrow', arrow: 'retro', direction: null, above: '', below: '' }, box: { x1: 60, y1: y - 3, x2: 160, y2: y + 3 }, line: { tail: { x: 60, y }, head: { x: 160, y }, sweep: 0 } } as unknown as InkThing);
    const text = (x: number, y: number): InkThing => ({ item: { marks: [1], note: '', sure: true, kind: 'text', text: 'ethane' }, box: { x1: x - 15, y1: y - 8, x2: x + 15, y2: y + 8 } } as unknown as InkThing);
    const doc = new Doc();
    doc.style = { ...doc.style, arrowWidth: 4 };
    doc.edit('c', () => { drawThings(doc, [text(20, 0), arrow(0), arrow(3), text(200, 4)]); });
    const [a, b] = [...doc.captions.values()].map((c) => c.y);
    expect(Math.abs(a - b)).toBeLessThan(10);
  });
});

describe('a round shape\'s bevel', () => {
  it('has the same outlines as before, made without the slow overlap of eight copies', () => {
    const area = (rings: { x: number; y: number }[][]) => Math.abs(rings.reduce((t, r) => t + r.reduce((a, u, i) => { const v = r[(i + 1) % r.length]; return a + (u.x * v.y - v.x * u.y) / 2; }, 0), 0));
    for (const geo of ['ellipse', 'roundRect', 'fcTerminator', 'rect'] as Shape['geo'][]) for (const g of [2, 12, 28, 40]) {
      const a = polysMP(shapePolygons({ id: 1, kind: 'geo', geo, x1: 3, y1: 5, x2: 103, y2: 65, color: '#000000', fill: 'solid' } as Shape));
      const slow = polygonClipping.intersection(a, ...Array.from({ length: 8 }, (_, i) => moveMP(a, { x: g * Math.cos((i * Math.PI) / 4), y: g * Math.sin((i * Math.PI) / 4) })));
      const spy = vi.spyOn(polygonClipping, 'intersection'), quick = offsetArea(a, -g), n = spy.mock.calls.length;
      spy.mockRestore();
      expect(n, `${geo} ${g}`).toBe(0);
      expect(area(regionOf(quick)), `${geo} ${g}`).toBeCloseTo(area(regionOf(slow)), 3);
      const ends = (m: typeof a) => { const p = regionOf(m).flat(), of = (k: 'x' | 'y') => p.map((v) => v[k]); return p.length ? [Math.min(...of('x')), Math.max(...of('x')), Math.min(...of('y')), Math.max(...of('y'))] : []; };
      ends(quick).forEach((v, i) => expect(v, `${geo} ${g}`).toBeCloseTo(ends(slow)[i], 3));
    }
    // (one with a corner that goes in, or a hole, is done as before)
    const box = (d: number): [number, number][] => [[d, d], [100 - d, d], [100 - d, 100 - d], [d, 100 - d], [d, d]];
    const star = polysMP(shapePolygons({ id: 1, kind: 'geo', geo: 'star5', x1: 0, y1: 0, x2: 100, y2: 100, color: '#000000', fill: 'solid' } as Shape));
    for (const a of [star, [[box(0), box(30).reverse()]]]) {
      const spy = vi.spyOn(polygonClipping, 'intersection');
      offsetArea(a, -3);
      expect(spy.mock.calls.length).toBeGreaterThan(0);
      spy.mockRestore();
    }
  });
});
