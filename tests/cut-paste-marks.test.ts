// @vitest-environment jsdom
//
// Text cut and pasted in Document mode: the bookmarks, index entries and marked citations of its paragraphs
// come back once each, on their own text.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { OBJECT_CHAR, newDocument, type DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
import { bookmarksOf } from '../src/document/bookmarks';
import { decideEverywhere } from '../src/document/revisions';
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
