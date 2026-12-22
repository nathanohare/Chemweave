// @vitest-environment jsdom
//
// Text cut and pasted in Document mode: the bookmarks, index entries and marked citations of its paragraphs
// come back once each, on their own text.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import type { DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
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
  return { f, take: (kind: 'cut' | 'copy', a: number, b: number) => { f.ed.select(a, b); send(kind); }, paste: async (at?: number) => { if (at !== undefined) f.ed.select(at, at); await dm.paste(null); } };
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

describe('a bookmark on text that is copied', () => {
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
});
