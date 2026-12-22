// @vitest-environment jsdom
//
// Diagram layouts and time axes: text sizes, the size a diagram keeps when it is drawn again, words
// typed into its shapes going back into its text, and the date ranges its lines can hold.

import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import {
  cleanDiagram, DIAGRAM_LAYOUTS, diagramParts, heldLines, newDiagram, putDiagram, refitDiagrams, retypedDiagram, textFromShapes, type DiagramData,
} from '../src/design/diagrams';
import { axisMarks, markedAxis, parseTaskLine, placeOnAxis } from '../src/design/timescale';

const said = (s: Pick<Shape, 'text'>): string => s.text?.runs.map((r) => r.text).join('') ?? '';
const day = (y: number, m: number, d: number): number => Date.UTC(y, m - 1, d) / 86400000;

function put(d: DiagramData) {
  const doc = new Doc();
  const id = doc.edit('Diagram', () => putDiagram(doc, POINTS, d, { x: 50, y: 40 }));
  return { doc, id, frame: () => doc.shapes.get(id)! };
}
const box = (s: Shape) => ({ x: s.x1, y: s.y1, w: s.x2 - s.x1, h: s.y2 - s.y1 });
/** Draws the diagram again where it is, with some of its settings changed, as every edit of it does. */
function again(p: ReturnType<typeof put>, patch: Partial<DiagramData> = {}): void {
  const f = p.frame();
  p.doc.edit('Change Diagram', () => putDiagram(p.doc, POINTS, { ...f.diagram!, ...patch }, { x: f.x1, y: f.y1 }, p.id));
}
/** The shape of the diagram that says these words. */
const saying = (p: ReturnType<typeof put>, words: string): Shape => p.frame().frame!.shapes.map((x) => p.doc.shapes.get(x)!).find((s) => said(s) === words)!;
function type(p: ReturnType<typeof put>, was: string, now: string): void {
  p.doc.beforeCommit = (b) => refitDiagrams(p.doc, b, POINTS);
  const s = saying(p, was);
  p.doc.edit('Type', () => p.doc.updateShape(s.id, { text: { runs: [{ text: now }] } }));
}
async function throughPptx(doc: Doc): Promise<Shape> {
  const deck = Deck.blank(new Doc());
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const file = await writePptx({ slides: [{ layout: 'blank', doc, notes: '' }], size: deck.size, master: deck.master }, { async picture() { return null; }, async svgToPng() { return PNG; } });
  return readPptx(file).slides[0].contents.shapes.find((s) => s.diagram)!;
}
const sizeOf = (d: DiagramData, words: string): number | undefined => diagramParts(d).shapes.find((s) => said(s) === words)?.text!.runs[0].size;

/** 1 to 8 items for a layout, dated or in lanes where it reads those. */
function outline(layout: string, n: number, kids: boolean): string {
  return Array.from({ length: n }, (_, i) => {
    const lane = layout === 'swimlane' ? `Lane ${'ABC'[i % 3]}: ` : '';
    const when = layout === 'gantt' || layout === 'dated-timeline' ? `: ${i % 2 ? 'Mar' : 'Jan – Apr'} ${2020 + i}` : '';
    return `${lane}Item ${i + 1}${when}${kids ? '\n\tone\n\ttwo' : ''}`;
  }).join('\n');
}

describe('text sizes', () => {
  it('a bar too narrow for its word does not shrink the other text', () => {
    const d = newDiagram('dated-timeline', 'Course work: Jan 2026 – Jan 2027\nConference: 10 - 24 Jun 2026\nDefense: Dec 2026');
    expect(sizeOf(d, 'Course work')).toBeGreaterThan(8);
    expect(sizeOf(d, 'Defense')).toBeGreaterThan(8);
    expect(sizeOf(d, 'Conference')).toBe(4);
    // a word that fits its box at no size, beside ordinary ones
    const blocks = newDiagram('process', `Mix\n${'x'.repeat(200)}\nHeat`);
    expect(sizeOf(blocks, 'Mix')).toBeGreaterThan(8);
  });

  it('a sliver of a month at the end of the scale goes without its label', () => {
    const { shapes } = diagramParts(newDiagram('gantt', 'Synthesis: 1 Jan - 3 Sep 2026\nCoupling: Feb 2026'));
    const words = shapes.map(said);
    expect(words).toContain('Aug');
    expect(words).not.toContain('Sep');
    expect(shapes.find((s) => said(s) === 'Aug')!.text!.runs[0].size).toBeGreaterThan(8);
    // with room for it, it is there
    expect(diagramParts(newDiagram('gantt', 'Synthesis: 1 Jan - 30 Sep 2026')).shapes.map(said)).toContain('Sep');
  });
});

describe('words going back into the text', () => {
  const LINES = 'Synthesis: Jan – Jun 2026\n\tdr 20:1\n\tRoute scouting: Mar 2026\nOrder solvent\nGroup talk: 31 Feb 2026';

  it('a dated timeline\'s sub-lines keep their endings once', async () => {
    const p = put(newDiagram('dated-timeline', LINES));
    expect(textFromShapes(p.doc, p.frame())).toBe(LINES);
    expect((await throughPptx(p.doc)).diagram!.text).toBe(LINES);
    // a line of the other kind than the axis has no place on it either
    const mixed = 'Synthesis: Jan – Jun 2026\nScreen: Week 3';
    const q = put(newDiagram('dated-timeline', mixed));
    expect(textFromShapes(q.doc, q.frame())).toBe(mixed);
    // and a line on the axis still keeps its date when its words are typed over
    type(p, 'Synthesis\ndr 20:1\nRoute scouting: Mar 2026', 'Coupling\ndr 19:1\nRoute scouting: Apr 2026');
    expect(p.frame().diagram!.text).toBe(LINES.replace('Synthesis', 'Coupling').replace('20:1', '19:1').replace('Mar', 'Apr'));
  });

  it('undated lines apart from each other take the words typed for them', async () => {
    const p = put(newDiagram('dated-timeline', 'Order solvent\nSynthesis: Jan – Jun 2026\nBook NMR\nClean hood'));
    const list = saying(p, 'Order solvent\nBook NMR\nClean hood');
    expect(list.name).toBe('Items 1,3-4');
    expect(heldLines(list)).toEqual([1, 3, 4]);
    type(p, 'Order solvent\nBook NMR\nClean hood', 'Order solvent\nBook HPLC\nClean hood');
    const now = 'Order solvent\nSynthesis: Jan – Jun 2026\nBook HPLC\nClean hood';
    expect(p.frame().diagram!.text).toBe(now);
    expect((await throughPptx(p.doc)).diagram!.text).toBe(now);
    // names from earlier versions, and ones that make no sense
    expect(heldLines({ name: 'Items 2-4' })).toEqual([2, 3, 4]);
    for (const name of ['Items 1,', 'Items 4-2', 'Items 1-99999999', 'Items 1-9999,1-9999', 'Items a', 'Item']) expect(heldLines({ name }), name).toBeNull();
  });

  it('a lane retyped in its cell is renamed in every line that names it', async () => {
    const text = 'Student: Start\nFacility: Run HRMS\nrecord it\n- Student: Resubmit\nFacility: Student: check';
    const rich = { 2: [{ text: 'Facility: ' }, { text: 'Run', bold: true }, { text: ' HRMS' }] };
    const p = put(newDiagram('swimlane', text, { rich }));
    type(p, 'Facility', 'MS: core\nlab');
    expect(p.frame().diagram!.text).toBe('Student: Start\nMS core lab: Run HRMS\nrecord it\n- Student: Resubmit\nMS core lab: Student: check');
    again(p);
    expect(saying(p, 'MS core lab')).toBeDefined();
    // (the looks of a step stay, and one Undo takes the new name back)
    expect(saying(p, 'Run HRMS').text!.runs.find((r) => r.text === 'Run')?.bold).toBe(true);
    p.doc.undo(); p.doc.undo();
    expect(p.frame().diagram!.text).toBe(text);
    // steps before any lane: naming their lane puts the name on the first of them
    const q = put(newDiagram('swimlane', 'Weigh\nMix\nNMR: Run'));
    const cell = q.frame().frame!.shapes.map((x) => q.doc.shapes.get(x)!).find((s) => s.name === 'Lane 1')!;
    q.doc.beforeCommit = (b) => refitDiagrams(q.doc, b, POINTS);
    q.doc.edit('Type', () => q.doc.updateShape(cell.id, { text: { runs: [{ text: 'Bench' }] } }));
    expect(q.frame().diagram!.text).toBe('Bench: Weigh\nMix\nNMR: Run');
    // two names swapped at once, as in PowerPoint or Word
    const r = put(newDiagram('swimlane', 'A: x\nB: y\nA: z'));
    const c = retypedDiagram(r.doc.contents(), new Map([['Lane 1', 'B'], ['Lane 2', 'A']]));
    expect(c.shapes.find((s) => s.diagram)!.diagram!.text).toBe('B: x\nA: y\nB: z');
  });
});

describe('words read back from a shape are compared with what it was drawn to show', () => {
  /** The diagram as an earlier version saved it: no words kept as drawn, and these words in its shapes. */
  const earlier = (layout: string, text: string, shapes: Record<string, string>): Doc => {
    const p = put(newDiagram(layout, text));
    const f = p.frame();
    p.doc.edit('Old file', () => {
      p.doc.updateShape(p.id, { diagram: { ...f.diagram!, drawn: undefined } });
      const named = f.frame!.shapes.map((x) => p.doc.shapes.get(x)!).filter((s) => s.name);
      Object.entries(shapes).forEach(([name, words], i) => p.doc.updateShape(named[i].id, { name, text: { runs: [{ text: words }] } }));
    });
    return p.doc;
  };
  const textOf = (doc: Doc): string => textFromShapes(doc, [...doc.shapes.values()].find((s) => s.diagram)!);
  const cell = (p: ReturnType<typeof put>, name: string): Shape => p.frame().frame!.shapes.map((x) => p.doc.shapes.get(x)!).find((s) => s.name === name)!;
  const into = (p: ReturnType<typeof put>, name: string, now: string): string => {
    p.doc.beforeCommit = (b) => refitDiagrams(p.doc, b, POINTS);
    p.doc.edit('Type', () => p.doc.updateShape(cell(p, name).id, { text: { runs: [{ text: now }] } }));
    return p.frame().diagram!.text;
  };

  it('a shape name with a number past any text is read as none, at once', () => {
    for (const name of ['Item 9007199254740993', 'Items 99999999999999999999', 'Items 1,9007199254740993', 'Items 9007199254740992-9007199254740993']) expect(heldLines({ name }), name).toBeNull();
  });

  it('a file from an earlier version keeps its text, whichever dates that version read', async () => {
    const text = 'Coupling: Apr-May 2026\nScreen: Week 2-5\nRun: 3 – 7 Mar 2026\nTalk: Mar 14 – 20, 2026\nAldol, dr 20:1';
    // (an earlier version showed whole the ranges it couldn't read, and took ":1" for a step)
    const was = { 'Item 1': 'Coupling: Apr-May 2026', 'Item 2': 'Screen: Week 2-5', 'Item 3': 'Run', 'Item 4': 'Talk: Mar 14 – 20, 2026', 'Item 5': 'Aldol, dr 20' };
    const doc = earlier('gantt', text, was);
    expect(textOf(doc)).toBe(text);
    expect((await throughPptx(doc)).diagram!.text).toBe(text);
    // words typed there replace what was shown, and only that
    expect(textOf(earlier('gantt', text, { ...was, 'Item 3': 'Second run', 'Item 4': 'Talk: Mar 15 – 20, 2026' }))).toBe(text.replace('Run', 'Second run').replace('Mar 14', 'Mar 15'));
    const typed = earlier('gantt', text, was), first = [...typed.shapes.values()].find((s) => s.name === 'Item 1')!;
    typed.beforeCommit = (b) => refitDiagrams(typed, b, POINTS);
    typed.edit('Type', () => typed.updateShape(first.id, { text: { runs: [{ text: 'Amination: May 2026' }] } }));
    expect([...typed.shapes.values()].find((s) => s.diagram)!.diagram!.text).toBe(text.replace('Coupling: Apr-May 2026', 'Amination: May 2026'));
  });

  it('an earlier version\'s list of undated lines, named by its first and last, takes typed words', () => {
    const text = 'Order solvent\nSynthesis: Jan – Jun 2026\nBook NMR';
    expect(textOf(earlier('dated-timeline', text, { 'Item 2': 'Synthesis', 'Items 1-3': 'Order solvent\nBook HPLC' }))).toBe(text.replace('NMR', 'HPLC'));
    // a paragraph added there doesn't go into the dated line
    expect(textOf(earlier('dated-timeline', text, { 'Item 2': 'Synthesis', 'Items 1-3': 'Order solvent\nand gloves\nBook NMR' }))).toBe(text);
  });

  it('a date typed into a shape is written once, whatever is typed next', async () => {
    for (const layout of ['gantt', 'dated-timeline']) {
      const p = put(newDiagram(layout, 'Defense: Jun 2026\nOrder solvent'));
      expect(into(p, 'Item 2', 'Order solvent: Mar 2026')).toBe('Defense: Jun 2026\nOrder solvent: Mar 2026');
      expect(into(p, 'Item 1', 'Exam')).toBe('Exam: Jun 2026\nOrder solvent: Mar 2026');
      // over a name whose date is kept beside it, the new date takes the old one's place
      expect(into(p, 'Item 1', 'Exam: Jul 2026')).toBe('Exam: Jul 2026\nOrder solvent: Mar 2026');
      expect((await throughPptx(p.doc)).diagram!.text).toBe('Exam: Jul 2026\nOrder solvent: Mar 2026');
    }
  });

  it('words shown whole can lose their ending', () => {
    const p = put(newDiagram('gantt', 'Synthesis: Jan – Mar 2026\nScreen: Week 3'));
    expect(into(p, 'Item 2', 'Screen')).toBe('Synthesis: Jan – Mar 2026\nScreen');
  });

  it('a lane renamed to another\'s name leaves every other lane alone, saved and reopened too', async () => {
    const p = put(newDiagram('swimlane', 'Alice: weigh\nBob: run\nCarol: check'));
    expect(into(p, 'Lane 1', 'Bob')).toBe('Bob: weigh\nBob: run\nCarol: check');
    expect((await throughPptx(p.doc)).diagram!.text).toBe('Bob: weigh\nBob: run\nCarol: check');
    expect(into(p, 'Item 2', 'stir')).toBe('Bob: weigh\nBob: stir\nCarol: check');
    // each cell still stands for the lines it was drawn beside
    expect(into(p, 'Lane 2', 'Dan')).toBe('Bob: weigh\nDan: stir\nCarol: check');
    expect(into(p, 'Lane 3', 'Erin')).toBe('Bob: weigh\nDan: stir\nErin: check');
    expect((await throughPptx(p.doc)).diagram!.text).toBe('Bob: weigh\nDan: stir\nErin: check');
  });

  it('a lane named in a step\'s words is not written twice and renames no other', () => {
    const p = put(newDiagram('swimlane', 'Weigh\nNMR: Run\nMS: Check'));
    expect(into(p, 'Item 1', 'NMR: weigh')).toBe('NMR: weigh\nNMR: Run\nMS: Check');
    expect(into(p, 'Item 3', 'Look')).toBe('NMR: weigh\nNMR: Run\nMS: Look');
    expect(into(p, 'Item 2', 'NMR: Shim')).toBe('NMR: weigh\nNMR: Shim\nMS: Look');
  });

  it('a lane name cut to its longest is not cut through a letter', () => {
    const p = put(newDiagram('swimlane', 'A: x\nB: y'));
    const name = into(p, 'Lane 1', `a${'\u{1F9EA}'.repeat(25)}`).split(':')[0];
    expect(name).toBe(`a${'\u{1F9EA}'.repeat(19)}`);
  });

  it('a diagram an earlier version drew again keeps its dates when another line is typed into', () => {
    const text = 'Synthesis: Jan – Mar 2026\nScreen: Week 3\nOther';
    const p = put(newDiagram('gantt', text));
    // (the earlier version hands on what it doesn't know, and cuts the date off a row that has no place on the axis)
    p.doc.edit('Drawn by an earlier version', () => {
      const f = p.frame();
      const s = f.frame!.shapes.map((x) => p.doc.shapes.get(x)!).find((x) => said(x).startsWith('Screen'))!;
      p.doc.updateShape(s.id, { text: { ...s.text!, runs: [{ text: 'Screen' }] } });
      p.doc.updateShape(p.id, { madeLabels: f.madeLabels!.map((l) => (l.text === said(s) ? { text: 'Screen', runs: [{ text: 'Screen' }] } : l)) });
    });
    type(p, 'Other', 'Purify');
    expect(p.frame().diagram!.text).toBe(text.replace('Other', 'Purify'));
    type(p, 'Purify', 'Purification');
    expect(p.frame().diagram!.text).toBe(text.replace('Other', 'Purification'));
  });
  it('the words kept as drawn, from a damaged file, are read only when sound', () => {
    const d = newDiagram('blocks', 'A\nB');
    const good = { lines: [1], said: 'A' };
    expect(cleanDiagram({ ...d, drawn: { 'Item 1': good, 'Item 2': { lines: ['2'], said: 'B' }, 'Item 3': null, constructor: good, 'Items 1-2': { lines: [1, 2] } } })!.drawn).toEqual({ 'Item 1': good });
    for (const drawn of [null, 3, 'x', [], { 'Item 1': 4 }]) expect(cleanDiagram({ ...d, drawn })!.drawn).toBeUndefined();
  });
});

describe('a Gantt chart', () => {
  it('shows a line whole when its date has no place on the axis', () => {
    for (const line of ['dr 20:1', 'Scale-up: Batch 2-5', 'Beta: Week 5-2', 'Screen: Week 3']) {
      const words = diagramParts(newDiagram('gantt', `Synthesis: Jan – Mar 2026\n${line}`)).shapes.map(said);
      expect(words).toContain(line);
      expect(words).toContain('Synthesis');
    }
  });
});

describe('a diagram\'s size', () => {
  it('stays the same however often it is drawn again, in every layout with 1 to 8 items', () => {
    for (const l of DIAGRAM_LAYOUTS) for (let n = 1; n <= 8; n++) for (const kids of [false, true]) {
      const p = put(newDiagram(l.id, outline(l.id, n, kids)));
      const first = box(p.frame());
      expect(first.w, l.id).toBeLessThanOrEqual(l.size[0] + 0.5);
      expect(first.h, l.id).toBeLessThanOrEqual(l.size[1] + 0.5);
      for (let k = 0; k < 5; k++) again(p);
      const last = box(p.frame());
      for (const side of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(last[side] - first[side]), `${l.id} ${n} ${side}`).toBeLessThan(0.1);
    }
  }, 60000);

  it('a cycle fills its box, and a process keeps its height for another layout', () => {
    const cycle = put(newDiagram('cycle', null));
    expect(box(cycle.frame()).w).toBeCloseTo(380, 1);
    const p = put(newDiagram('process', null));
    const mid = p.frame().y1 + p.frame().y2;
    again(p, { text: 'A\nB\nC\nD\nE' });
    again(p, { layout: 'blocks' });
    expect(box(p.frame())).toMatchObject({ w: 560, h: 180 });
    expect(p.frame().y1 + p.frame().y2).toBeCloseTo(mid, 3);
  });

  it('one saved by an earlier version, with its frame\'s size kept, stays as it is', () => {
    for (const l of DIAGRAM_LAYOUTS) for (const n of [1, 2, 3, 5, 8]) {
      const p = put(newDiagram(l.id, outline(l.id, n, false)));
      const was = box(p.frame());
      p.doc.edit('Old file', () => p.doc.updateShape(p.id, { diagram: { ...p.frame().diagram!, w: Math.round(was.w * 100) / 100, h: Math.round(was.h * 100) / 100 } }));
      for (let k = 0; k < 5; k++) again(p);
      // (an equation's gaps go by its height, which was lost: it may come out a few points narrower, once)
      expect(Math.abs(box(p.frame()).w - was.w), `${l.id} ${n}`).toBeLessThan(l.id === 'equation' ? 0.05 * was.w : 0.3);
      expect(Math.abs(box(p.frame()).h - was.h), `${l.id} ${n}`).toBeLessThan(0.3);
    }
  }, 60000);

  it('resized by hand it fills the new box, and goes back with the drag', () => {
    for (const layout of ['blocks', 'cycle', 'radial', 'ring', 'process', 'timeline', 'gantt']) {
      const p = put(newDiagram(layout, null));
      p.doc.beforeCommit = (b) => refitDiagrams(p.doc, b, POINTS);
      const was = box(p.frame());
      const drag = (x2: number, y2: number) => p.doc.edit('Resize', () => p.doc.updateShape(p.id, { x2, y2 }));
      drag(was.x + was.w / 2, was.y + was.h / 2);
      expect(Math.abs(box(p.frame()).w - was.w / 2), layout).toBeLessThan(1.5);
      expect(Math.abs(box(p.frame()).h - was.h / 2), layout).toBeLessThan(1.5);
      drag(was.x + was.w, was.y + was.h);
      const now = box(p.frame());
      for (const side of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(now[side] - was[side]), `${layout} ${side}`).toBeLessThan(1.5);
    }
    // from its left side, a layout that can't fill the box stays by its right one
    const c = put(newDiagram('cycle', null));
    c.doc.beforeCommit = (b) => refitDiagrams(c.doc, b, POINTS);
    const right = c.frame().x2;
    c.doc.edit('Resize', () => c.doc.updateShape(c.id, { x1: c.frame().x1 - 200 }));
    expect(c.frame().x2).toBeCloseTo(right, 3);
  });

  it('dragged longer, it never asks for less room than before', () => {
    const p = put(newDiagram('process', null));
    p.doc.beforeCommit = (b) => refitDiagrams(p.doc, b, POINTS);
    p.doc.edit('Resize', () => p.doc.updateShape(p.id, { y2: p.frame().y2 + 100 }));
    expect(p.frame().diagram!.h).toBe(180);
  });

  it('comes back from a .pptx with the box it fills', async () => {
    const p = put(newDiagram('process', null));
    const f = await throughPptx(p.doc);
    expect(f.diagram).toMatchObject({ w: 560, h: 180 });
    expect(box(f).h).toBeLessThan(100);
  });
});

describe('date ranges', () => {
  const span = (when: string) => { const p = parseTaskLine(`Task: ${when}`); return p ? placeOnAxis([p.when]).spans[0] : null; };

  it('reads two dates or steps joined by a hyphen with no spaces', () => {
    const apr = { from: day(2026, 4, 1), to: day(2026, 6, 1), point: false };
    for (const t of ['Apr-May 2026', 'Apr -May 2026', 'Apr- May 2026', 'Apr\u2011May 2026', 'April-May 2026']) expect(span(t), t).toEqual(apr);
    expect(span('3-7 Mar 2026')).toEqual({ from: day(2026, 3, 3), to: day(2026, 3, 8), point: false });
    expect(span('2026-03-14-2026-03-20')).toEqual({ from: day(2026, 3, 14), to: day(2026, 3, 21), point: false });
    expect(span('Q1-Q3 2026')).toEqual({ from: day(2026, 1, 1), to: day(2026, 10, 1), point: false });
    for (const t of ['Week 2-5', 'Weeks 2-5', 'Week 2-Week 5']) expect(span(t), t).toEqual({ from: 2, to: 6, point: false });
  });

  it('takes no name, list of compounds or single date for a hyphened range', () => {
    // (not read before either)
    for (const t of ['3-7', '20-1', '3-7-9', 'compounds 2-5', 'BINAP 2-5', 'C 1-3', '1-octene', 'dec-1-ene', 'June-Miller', 'Diels-Alder', '2-bromo-5-may',
      '2026-13', '2026-02-31', '2026-2027', '14-Mar-2026', 'Mar-7', 'Mar-2026', '-78', '0 to -78', '-', '--', 'Week 2-', `${'1-'.repeat(5000)}2`]) expect(parseTaskLine(`Task: ${t}`), t).toBeNull();
    // ISO dates stay single points
    expect(span('2026-03-14')).toEqual({ from: day(2026, 3, 14), to: day(2026, 3, 14), point: true });
    expect(span('2026-3-4')).toEqual({ from: day(2026, 3, 4), to: day(2026, 3, 4), point: true });
    expect(span('2026-03')!.point).toBe(true);
  });

  it('reads a range written the American way', () => {
    const want = { from: day(2026, 3, 14), to: day(2026, 3, 21), point: false };
    for (const t of ['Mar 14 – 20, 2026', 'March 14 – 20 2026', 'Mar 14 to 20, 2026', 'Mar 14-20, 2026', 'Mar 14 – 20,2026']) expect(span(t), t).toEqual(want);
    for (const t of ['Mar 14 – 32, 2026', 'Feb 27 – 30, 2026', 'Mar 14 – 3, 2026', 'Mar – 20, 2026']) expect(span(t), t).toBeNull();
  });

  it('marks the first and last milestone\'s own week, month or quarter', () => {
    const marks = (whens: string[], most = 12) => axisMarks(placeOnAxis(whens).axis!, most).map((m) => m.text);
    expect(marks(['Week 1', 'Week 2', 'Week 3'])).toEqual(['Week 1', 'Week 2', 'Week 3']);
    expect(marks(['Mar 2026', 'Jun 2026'])).toEqual(['Mar 2026', 'Apr', 'May', 'Jun']);
    expect(marks(['Q1 2026', 'Q3 2026'], 4)).toEqual(['Q1 2026', 'Q2', 'Q3']);
    expect(marks(['Week 3'])).toEqual(['Week 3']);
    // a scale coarser than the first line starts at the mark before it
    const drawn = (whens: string[], most: number) => { const { axis, marks: all } = markedAxis(placeOnAxis(whens).axis!, most); expect(all[0].at).toBe(axis.lo); return all.map((m) => m.text); };
    expect(drawn(['14 Mar 2026', 'Jun 2026'], 9)).toEqual(['Mar 2026', 'Apr', 'May', 'Jun']);
    expect(drawn(['Feb 2026', 'Dec 2027'], 9)[0]).toBe('Q1 2026');
    expect(drawn(['Jun 2024', 'Dec 2030'], 9)[0]).toBe('2024');
    expect(drawn(['Week 1', 'Week 30'], 9)).toEqual(['Week 1', 'Week 6', 'Week 11', 'Week 16', 'Week 21', 'Week 26']);
    // a single day keeps a day on each side of it
    expect(marks(['14 Mar 2026'])).toEqual(['13 Mar', '14 Mar', '15 Mar']);
  });
});
