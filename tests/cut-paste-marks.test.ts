// @vitest-environment jsdom
//
// Text cut and pasted in Document mode: the bookmarks, index entries and marked citations of its paragraphs
// come back once each, on their own text.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { OBJECT_CHAR, newDocument, type DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
import { bookmarksOf } from '../src/document/bookmarks';
import { decide, decideEverywhere } from '../src/document/revisions';
import * as rt from '../src/richtext';

const marked = (n: string): ParaStyle => ({ marks: [n], xe: [{ main: `Entry ${n}` }], ta: [{ short: n, long: `Citation ${n}`, cat: 1 }] });
const bare: ParaStyle = {};
/** Each paragraph's text, with the names of its bookmarks, index entries and citations. */
const shown = (t: Pick<DocText, 'runs' | 'paras'>) => rt.plainText(t.runs).split('\n').map((s, i) => {
  const p = t.paras[i] ?? {}, names = (p.marks ?? []).join('+');
  const xe = (p.xe ?? []).map((x) => x.main.slice(6)).join('+'), ta = (p.ta ?? []).map((x) => x.short).join('+');
  return `${s}[${names}|${xe}|${ta}]`;
});
const on = (n: string) => `[${n}|${n}|${n}]`;

const open = async (lines: string[], paras: ParaStyle[], extra: Partial<DocText> = {}) => {
  let clip: { text?: string; html?: string } = {};
  const { f, ta, dm } = await docMode({ runs: [{ text: lines.join('\n') }], paras, ...extra } as never, { readPaste: async () => clip, flash: () => {} });
  const send = (kind: 'cut' | 'copy') => {
    const set: Record<string, string> = {}, e = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
  };
  return { f, dm, take: (kind: 'cut' | 'copy', a: number, b: number) => { f.ed.select(a, b); send(kind); }, paste: async (at?: number) => { if (at !== undefined) f.ed.select(at, at); await dm.paste(null); } };
};

describe('text cut and pasted back', () => {
  it('from the middle of one marked paragraph to the middle of the next gives each its own marks again', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    const was = shown(f.t);
    take('cut', 5, 14);
    expect(shown(f.t)).toEqual(['Alpha two[A+B|A+B|A+B]', 'End[||]']);
    await paste();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
  it('from the start of a marked paragraph to the middle of the next gives each its own marks again', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    const was = shown(f.t);
    take('cut', 0, 14);
    await paste();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
  it('across three marked paragraphs gives each its own marks again', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Mid', 'Beta two'], [marked('A'), marked('M'), marked('B')]);
    const was = shown(f.t);
    take('cut', 5, 18);
    await paste();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
});

describe('a marked paragraph cut whole', () => {
  it('and pasted right before another leaves that one its own marks', async () => {
    const { f, take, paste } = await open(['Alpha', 'Plain', 'Beta', 'End'], [marked('A'), bare, marked('B'), bare]);
    take('cut', 0, 6);
    await paste(6);
    expect(shown(f.t)).toEqual(['Plain[||]', `Alpha${on('A')}`, `Beta${on('B')}`, 'End[||]']);
  }, 60000);
  it('keeps a page break before the paragraph pasted into in front of what was pasted', async () => {
    const { f, take, paste } = await open(['Alpha', 'Plain', 'Beta'], [marked('A'), bare, { ...marked('B'), pageBreak: true }]);
    take('cut', 0, 6);
    await paste(6);
    expect(f.t.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
    expect(shown(f.t).slice(1)).toEqual([`Alpha${on('A')}`, `Beta${on('B')}`]);
  }, 60000);
});

describe('index entries and citations that read the same in two paragraphs', () => {
  const same = (n: string): ParaStyle => ({ ...marked('X'), marks: [n] });
  it('are all kept when text is cut and pasted back', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [same('A'), same('B'), bare]);
    const was = shown(f.t);
    take('cut', 5, 14);
    await paste();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
  it('are all kept when a paragraph is pasted before one', async () => {
    const { f, take, paste } = await open(['Plain', 'Alpha', 'Beta', 'End'], [bare, same('A'), same('B'), bare]);
    take('cut', 0, 12);
    await paste(0);
    expect(shown(f.t)).toEqual(['Plain[||]', 'Alpha[A|X|X]', 'Beta[B|X|X]', 'End[||]']);
  }, 60000);
  it('are all kept when a line typed before one with Track Changes is rejected', async () => {
    const { f } = await open(['Alpha', 'Beta', 'End'], [same('A'), same('B'), bare], { track: true } as never);
    const was = shown(f.t);
    f.ed.setCaret(6, false);
    f.ed.type('New\n');
    expect(shown(decideEverywhere(f.t, false))).toEqual(was);
  }, 60000);
});

describe('a marked paragraph pasted into or after other text', () => {
  it('brings its marks, wherever it goes', async () => {
    for (const [at, want] of [[2, ['PlAlpha', 'ain', 'End']], [5, ['PlainAlpha', '', 'End']], [9, ['Plain', 'EndAlpha', '']]] as [number, string[]][]) {
      const { f, take, paste } = await open(['Alpha', 'Plain', 'End'], [marked('A'), bare, bare]);
      take('cut', 0, 6);
      await paste(at);
      expect(shown(f.t), `at ${at}`).toEqual(want.map((w) => w + (w.endsWith('Alpha') ? on('A') : '[||]')));
    }
  }, 90000);
  it('cut in part takes the marks of the paragraphs it has the start of', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    take('cut', 5, 14);
    await paste(11);
    expect(shown(f.t)).toEqual([`Alpha two${on('A')}`, 'E one[||]', `Betand${on('B')}`]);
  }, 60000);
  it('cut from partway to the end of its line, with the line break, leaves each its own', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    const was = shown(f.t);
    take('cut', 5, 10);
    await paste();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
  it('cut the same way and pasted elsewhere takes no other paragraph\'s marks', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    take('cut', 5, 10);
    await paste(15);
    expect(shown(f.t)).toEqual(['AlphaBeta two[A+B|A+B|A+B]', 'E one[||]', 'nd[||]']);
  }, 60000);
  it('pasted in the wrong place, undone, and pasted in the right one, moves them there; after Undo of the cut it is a copy', async () => {
    const { f, dm, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    const was = shown(f.t), step = (redo: boolean) => (dm as never as { undo(r: boolean): void }).undo(redo);
    take('cut', 5, 14);
    await paste(11);
    step(false);
    await paste(5);
    expect(shown(f.t)).toEqual(was);
    step(false); step(false);
    expect(shown(f.t)).toEqual(was);
    await paste(21);
    expect(shown(f.t).slice(0, 2)).toEqual(was.slice(0, 2));
  }, 60000);
  it('is one step of Undo, and one more for the cut', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare]);
    const was = shown(f.t);
    take('cut', 5, 14);
    const cut = shown(f.t);
    await paste(11);
    f.ed.undo();
    expect(shown(f.t)).toEqual(cut);
    f.ed.undo();
    expect(shown(f.t)).toEqual(was);
  }, 60000);
});

describe('a bookmark on text that is copied', () => {
  it('stays on the text copied when the copy goes right before, into or after it', async () => {
    const paras = [marked('A'), marked('B'), bare];
    const a = await open(['Alpha', 'Beta', 'End'], paras);
    a.take('copy', 0, 6);
    await a.paste(0);
    expect(shown(a.f.t)).toEqual(['Alpha[|A|A]', `Alpha${on('A')}`, `Beta${on('B')}`, 'End[||]']);
    const b = await open(['Alpha', 'Beta', 'End'], paras);
    b.take('copy', 0, 10);
    await b.paste(10);
    expect(shown(b.f.t)).toEqual([`Alpha${on('A')}`, 'BetaAlpha[B|B+A|B+A]', 'Beta[|B|B]', 'End[||]']);
  }, 60000);
  it('in a table cell stays there, and the copy of the table has none', async () => {
    const table = { cols: [100], rows: [[{ runs: [{ text: 'Cell' }], paras: [marked('T')] }]] };
    const { f, take, paste } = await open(['', 'End'], [bare, bare], { runs: [{ text: OBJECT_CHAR, obj: 1 }, { text: '\nEnd' }], objects: { 1: { kind: 'table', table } } } as never);
    take('copy', 0, 2);
    await paste(5);
    const names = Object.values(f.t.objects).map((o) => (o.kind === 'table' ? o.table.rows[0][0].paras?.[0] : undefined)).map((p) => [p?.marks ?? [], p?.xe?.length]);
    expect(names).toEqual([[['T'], 1], [[], 1]]);
  }, 60000);
  it('in a table or a footnote stays when the copy goes over it', async () => {
    const table = { cols: [100], rows: [[{ runs: [{ text: 'Cell' }], paras: [marked('T')] }]] };
    for (const [o, end] of [[{ kind: 'table', table }, 2], [{ kind: 'note', runs: [{ text: 'Note' }], paras: [marked('T')] }, 1]] as const) {
      const { f, take, paste } = await open(['', 'End'], [bare, bare], { runs: [{ text: OBJECT_CHAR, obj: 1 }, { text: '\nEnd' }], objects: { 1: o } } as never);
      take('copy', 0, end);
      f.ed.select(0, end);
      await paste();
      const id = f.t.runs.find((r) => r.obj !== undefined)!.obj!, now = f.t.objects[id];
      expect(bookmarksOf(f.t).map((b) => b.name), o.kind).toEqual(['T']);
      expect((now.kind === 'table' ? now.table.rows[0][0].paras : now.kind === 'note' ? now.paras : undefined)?.[0].marks, o.kind).toEqual(['T']);
    }
  }, 60000);

  it('stays on the text copied, and the copy has none', async () => {
    const { f, take, paste } = await open(['Alpha', 'Plain', 'End'], [marked('A'), bare, bare]);
    take('copy', 0, 6);
    await paste(12);
    expect(f.t.paras.map((p) => p.marks ?? [])).toEqual([['A'], [], [], []]);
    expect(rt.plainText(f.t.runs)).toBe('Alpha\nPlain\nAlpha\nEnd');
  }, 60000);
});

describe('a marked paragraph cut and pasted with Track Changes on', () => {
  const moved = async (at: number) => {
    const got = await open(['Alpha', 'Plain', 'Beta', 'End'], [marked('A'), bare, marked('B'), bare], { track: true } as never);
    got.take('cut', 0, 6);
    await got.paste(at);
    return got.f;
  };
  it('has its marks once when everything is rejected, wherever it was pasted', async () => {
    for (const at of [12, 17]) expect(shown(decideEverywhere((await moved(at)).t, false)), `at ${at}`).toEqual([`Alpha${on('A')}`, 'Plain[||]', `Beta${on('B')}`, 'End[||]']);
  }, 60000);
  it('has its marks once when it was pasted into or after another paragraph and everything is rejected', async () => {
    for (const at of [8, 11, 16, 20]) {
      const t = (await moved(at)).t;
      expect(shown(decideEverywhere(t, false)), `at ${at}`).toEqual([`Alpha${on('A')}`, 'Plain[||]', `Beta${on('B')}`, 'End[||]']);
      const kept = decideEverywhere(t, true).paras;
      expect([kept.flatMap((p) => p.marks ?? []), kept.flatMap((p) => p.xe ?? []), kept.flatMap((p) => p.ta ?? [])].map((x) => x.length), `at ${at}`).toEqual([2, 2, 2]);
    }
  }, 60000);
  it('that was the person\'s own tracked text, which a cut takes away, has its marks once', async () => {
    const rev = 'ins|Author|2026-02-02T00:00:00Z';
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare], { track: true, runs: [{ text: 'Alpha one\nBeta two\nEnd', rev }] } as never);
    take('cut', 5, 14);
    expect(f.ed.text).toBe('Alpha two\nEnd');
    await paste();
    expect(shown(f.t)).toEqual([`Alpha one${on('A')}`, `Beta two${on('B')}`, 'End[||]']);
  }, 60000);
  it('copied and pasted into or after another leaves that one its own marks when the copy is rejected', async () => {
    const paras = [marked('A'), marked('G'), bare];
    for (const at of [9, 11, 15]) {
      const { f, take, paste } = await open(['Alpha', 'Gamma', 'End'], paras, { track: true } as never);
      const was = shown(f.t);
      take('copy', 0, 6);
      await paste(at);
      expect(f.ed.text.match(/Alpha/g), `at ${at}`).toHaveLength(2);
      expect(shown(decideEverywhere(f.t, false)), `at ${at}`).toEqual(was);
    }
    // (in a paragraph of its own the copy has an entry and a citation, as without Track Changes)
    const { f, take, paste } = await open(['Alpha', 'Beta', 'Gamma', 'End'], [marked('A'), marked('B'), marked('G'), bare], { track: true } as never);
    take('copy', 0, 11);
    await paste(14);
    expect(shown(decideEverywhere(f.t, true))).toEqual([`Alpha${on('A')}`, `Beta${on('B')}`, `GamAlpha${on('G')}`, 'Beta[|B|B]', 'ma[||]', 'End[||]']);
  }, 60000);
  it('takes its marks along when everything is accepted', async () => {
    expect(shown(decideEverywhere((await moved(17)).t, true))).toEqual(['Plain[||]', `Beta${on('B')}`, `Alpha${on('A')}`, 'End[||]']);
  }, 60000);
  it('part of it to part of the next has them once, rejected or accepted', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare], { track: true } as never);
    const was = shown(f.t);
    take('cut', 5, 14);
    await paste(14);
    expect(shown(decideEverywhere(f.t, false))).toEqual(was);
    expect(shown(decideEverywhere(f.t, true))).toEqual(was);
  }, 60000);
  it('has its marks once when it was moved twice, rejected or accepted', async () => {
    const lines = ['Alpha', 'Beta', 'Gamma', 'Delta'], own = [marked('A'), marked('B'), marked('G'), marked('D')];
    const { f, take, paste } = await open(lines, own, { track: true } as never);
    const was = shown(f.t);
    take('cut', 0, 6);
    await paste(f.ed.text.indexOf('Gamma'));
    const at = f.ed.text.lastIndexOf('Alpha');
    take('cut', at, at + 6);
    await paste(f.ed.text.indexOf('Delta'));
    expect(shown(decideEverywhere(f.t, false))).toEqual(was);
    expect(shown(decideEverywhere(f.t, true))).toEqual([was[1], was[2], was[0], was[3]]);
  }, 60000);
  it('up to partway into the next has them once when it was pasted before another, rejected or accepted', async () => {
    const { f, take, paste } = await open(['Start', 'Alpha 1', 'Beta 2', 'End'], [marked('S'), marked('A'), marked('B'), bare], { track: true } as never);
    const was = shown(f.t);
    take('cut', 6, 18);
    await paste(0);
    expect(shown(decideEverywhere(f.t, false))).toEqual(was);
    const kept = decideEverywhere(f.t, true);
    expect([kept.paras.flatMap((p) => p.marks ?? []), kept.paras.flatMap((p) => p.xe ?? []).map((x) => x.main), kept.paras.flatMap((p) => p.ta ?? []).map((x) => x.short)].map((x) => x.sort())).toEqual([['A', 'B', 'S'], ['Entry A', 'Entry B', 'Entry S'], ['A', 'B', 'S']]);
    expect(shown(kept)[0]).toBe(`Alpha 1${on('A')}`);
  }, 60000);
});

describe('thousands of marked paragraphs put in with Track Changes', () => {
  it('are rejected in time in step with their number', () => {
    const n = 20000, lines = Array.from({ length: n }, (_x, i) => ({ text: `Line ${i}\n`, ...(i % 2 ? { rev: 'ins|Researcher|2026-02-02T00:00:00Z' } : {}) }));
    const t = { ...newDocument(), runs: lines, paras: Array.from({ length: n + 1 }, (_x, i) => ({ xe: [{ main: `Entry ${i % 50}` }] })) } as unknown as DocText;
    const start = performance.now();
    expect(decideEverywhere(t, false).paras).toHaveLength(n / 2 + 1);
    // (a generous limit; about 90 s when each compared itself with all the others)
    expect(performance.now() - start).toBeLessThan(10000);
  }, 200_000);
});

describe('marks of text moved more than once, or partly put in, with Track Changes on', () => {
  const all = ['1', '2', '3', '4', '5'];
  /** Each bookmark, index entry and citation in the document, in order. */
  const each = (t: Pick<DocText, 'paras'>) => [t.paras.flatMap((p) => p.marks ?? []), t.paras.flatMap((p) => p.xe ?? []).map((x) => x.main.slice(6)), t.paras.flatMap((p) => p.ta ?? []).map((x) => x.short)].map((x) => x.sort());
  const edit = async (lines: string[], paras: ParaStyle[], steps: (string | [string, number, number, number?])[]) => {
    const { f, take, paste } = await open(lines, paras, { track: true });
    const was = shown(f.t);
    for (const s of steps) {
      if (typeof s === 'string') { f.ed.update({ ...f.t, track: s === 'on' } as DocText, 'Track Changes'); continue; }
      take(s[0] as 'cut' | 'copy', s[1], s[2]);
      await paste(s[3]);
    }
    return { f, was, yes: decideEverywhere(f.t, true), no: decideEverywhere(f.t, false) };
  };
  it('are there once when text the document had is cut with a paragraph typed after it', async () => {
    const { f, take, paste } = await open(['Alpha one', 'End'], [marked('A'), bare], { track: true });
    f.ed.replace(9, 9, [{ text: '\nBeta two' }], [bare, marked('B')]);
    expect(shown(f.t)).toEqual([`Alpha one${on('A')}`, `Beta two${on('B')}`, 'End[||]']);
    take('cut', 5, 14);
    await paste();
    const once = [['A', 'B'], ['A', 'B'], ['A', 'B']];
    expect(each(f.t)).toEqual(once);
    expect(shown(decideEverywhere(f.t, true))).toEqual([`Alpha one${on('A')}`, `Beta two${on('B')}`, 'End[||]']);
  }, 60000);
  it('are there once after a second move that takes text moved before', async () => {
    const { was, yes, no } = await edit(['hij mno hij', 'rst', 'cde ab', 'fg', 'hij cde'], all.map(marked), [['cut', 12, 33, 4], ['cut', 0, 16, 21]]);
    expect(each(yes)).toEqual([all, all, all]);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it.each([
    [['abc', 'abc', 'abc'], [['cut', 4, 9, 2], ['cut', 2, 11, 5]]],
    [['fg', 'fg'], [['cut', 1, 5, 2], ['cut', 2, 9, 5]]],
    [['', 'cde ab', '', 'cde ab', ''], [['cut', 9, 16, 2], ['cut', 5, 10, 18]]],
    [['rst', 'rst', 'rst', 'rst'], [['cut', 0, 12, 9], ['cut', 11, 13, 13]]],
    [['rst', 'rst', 'rst', 'rst'], [['cut', 2, 14, 14], ['cut', 21, 27, 7]]],
  ] as [string[], [string, number, number, number][]][])('are there once, or as they were, after two moves in %j', async (lines, steps) => {
    const names = all.slice(0, lines.length);
    const { was, yes, no } = await edit(lines, names.map(marked), steps);
    expect(each(yes)).toEqual([names, names, names]);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it('are there once after a move with Track Changes on and one with it off', async () => {
    const names = all.slice(0, 4);
    const { yes, no } = await edit(['abc', 'xy z', 'fg', 'rst'], names.map(marked), [['cut', 9, 12, 12], 'off', ['cut', 1, 9, 6]]);
    expect(each(yes)).toEqual([names, names, names]);
    expect(each(no)).toEqual([names, names, names]);
  }, 60000);
  it.each([undefined, 0, 2, 9, 10, 14, 18])('of a copy across a paragraph break are gone when it is rejected (pasted at %s)', async (at) => {
    const { was, no } = await edit(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare], [['copy', 6, 14, at]]);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it('of a whole paragraph copied stay when the copy is accepted, and are its own from then on', async () => {
    const { f, take, paste } = await open(['Alpha', 'End'], [marked('A'), bare], { track: true });
    take('copy', 0, 6);
    await paste(6);
    f.ed.update(decideEverywhere(f.t, true), 'Accept All');
    expect(shown(f.t)).toEqual([`Alpha${on('A')}`, 'Alpha[|A|A]', 'End[||]']);
    // (typed before it and rejected: the entry is the paragraph's)
    f.ed.replace(6, 6, [{ text: 'New\n' }]);
    expect(shown(decideEverywhere(f.t, false))).toEqual([`Alpha${on('A')}`, 'Alpha[|A|A]', 'End[||]']);
  }, 60000);
  it('go back to a paragraph moved away when text was typed where it was', async () => {
    const { f, take, paste } = await open(['xy', 'q', 'abc'], [marked('1'), marked('2'), marked('3')], { track: true });
    const was = shown(f.t);
    take('cut', 3, 5);
    await paste(6);
    f.ed.replace(3, 3, [{ text: 'Z' }]);
    expect(shown(decideEverywhere(f.t, false))).toEqual(was);
  }, 60000);
  it.each([
    [['xy', '', 'abc'], [['cut', 3, 4, 5], ['cut', 4, 5, 3]]],
    [['abc', 'rst'], [['cut', 2, 5, 0], ['cut', 8, 9, 3], ['cut', 1, 8, 4]]],
    [['', 'rst'], [['cut', 0, 1, 4], ['cut', 3, 4, 0]]],
  ] as [string[], [string, number, number, number][]][])('are as they were when moves over each other in %j are rejected', async (lines, steps) => {
    const { was, no } = await edit(lines, all.slice(0, lines.length).map(marked), steps);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it('stay on a paragraph pasted text was cut out of again', async () => {
    const { was, no } = await edit(['Intro', 'Aaaa', 'Outro'], [bare, marked('A'), bare], [['copy', 0, 8, 6], ['cut', 10, 18, 24]]);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it('stay in the table cell when text is moved out of it and that is rejected', async () => {
    const cell = { kind: 'table', table: { cols: [200], head: 0, rows: [[{ runs: [{ text: 'Aaaa\nBbbb\nTail' }], paras: [marked('A'), marked('B'), bare] }]] } };
    const { f, dm, paste } = await open([OBJECT_CHAR, 'End'], [bare, bare], { track: true, runs: [{ text: OBJECT_CHAR, obj: 1 }, { text: '\nEnd' }], objects: { 1: cell } } as never);
    (dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    f.box!.ed.select(0, 9);
    const e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: () => {}, getData: () => '', types: [], files: [] } });
    document.querySelector('.doc-input')!.dispatchEvent(e);
    const inCell = (t: DocText) => shown((t.objects[1] as unknown as { table: { rows: DocText[][] } }).table.rows[0][0]);
    const own = (dm as never as { clip: { text: string } }).clip;
    expect(own.text).toBe('Aaaa\nBbbb');
    (dm as never as { stopBox(): void }).stopBox();
    await paste(5);
    expect(inCell(f.t).slice(0, 2)).toEqual([`Aaaa${on('A')}`, `Bbbb${on('B')}`]);
    expect(inCell(decideEverywhere(f.t, false))).toEqual([`Aaaa${on('A')}`, `Bbbb${on('B')}`, 'Tail[||]']);
  }, 60000);
  it('stay on moved text when text typed before it is deleted again', async () => {
    const { f, take, paste } = await open(['Alpha', 'Beta', 'End'], [marked('A'), marked('B'), bare], { track: true });
    take('cut', 0, 6);
    await paste(8);
    const at = rt.plainText(f.t.runs).indexOf('Alpha', 6);
    f.ed.replace(at, at, [{ text: 'Q' }]);
    f.ed.replace(at, at + 1, []);
    expect(each(decideEverywhere(f.t, true))).toEqual([['A', 'B'], ['A', 'B'], ['A', 'B']]);
  }, 60000);
  it('of a copy\'s second paragraph stay when its first is rejected, or deleted with the start of the second', async () => {
    const { f, take, paste } = await open(['Alpha', 'Beta', 'End'], [marked('A'), marked('B'), bare], { track: true });
    take('copy', 0, 11);
    await paste(11);
    expect(shown(decide(f.t, false, 11, 17))[2]).toBe('Beta[|B|B]');
    f.ed.replace(11, 19, []);
    expect(shown(f.t)[2]).toBe('ta[|A+B|A+B]');
    expect(shown(decideEverywhere(f.t, false))).toEqual([`Alpha${on('A')}`, `Beta${on('B')}`, 'End[||]']);
  }, 60000);
  it('of an empty last paragraph are as they were when two moves of its line break are rejected', async () => {
    const { was, no } = await edit(['cde', ''], [marked('1'), marked('2')], [['cut', 3, 4, 4], ['cut', 2, 5, 3]]);
    expect(shown(no)).toEqual(was);
  }, 60000);
  it('of a copy stay when only text typed inside it is rejected, or part of it is deleted', async () => {
    const { f, take, paste } = await open(['Alpha one', 'Beta two', 'End'], [marked('A'), marked('B'), bare], { track: true });
    take('copy', 0, 19);
    await paste(19);
    const at = 19 + 3;
    f.ed.replace(at, at, [{ text: 'X\nY' }]);
    expect(shown(decide(f.t, false, at, at + 3)).slice(2, 4)).toEqual(['Alpha one[|A|A]', 'Beta two[|B|B]']);
    f.ed.undo();
    f.ed.replace(at, at + 9, []);
    expect(shown(f.t)[2]).toBe('Alpta two[|A+B|A+B]');
  }, 60000);
});
