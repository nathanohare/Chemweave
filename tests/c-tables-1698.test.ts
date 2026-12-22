// @vitest-environment jsdom
//
// Document tables (coordinators issue 1698): Convert Text to Table and back, and Replace All in a table deleted
// with Track Changes. One describe for each line of
// changes/c-tables-1698.md, in its order; each has a test that fails on the code before the fix.

import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { flatText } from '../src/document/flat-text';
import { findToReplace } from '../src/document/find';
import { decideEverywhere, revText } from '../src/document/revisions';
import { tableToText, textToTable } from '../src/document/table-convert';
import * as rt from '../src/richtext';
import type { Justify, ParaStyle, TableData } from '../src/model';

const N = paraFromStyle(newDocument().styles.Normal, {});
/** A document of these lines, each with its paragraph settings. */
function doc(lines: [string, ParaStyle?][]): DocText {
  const d = newDocument();
  return { ...d, runs: [{ ...runStyleOf(d.styles.Normal), text: lines.map(([l]) => l).join('\n') }], paras: lines.map(([, p]) => ({ ...N, ...p })) };
}
const tableOf = (t: DocText, id: number): TableData => { const o = t.objects[id]; if (o?.kind !== 'table') throw new Error('no table'); return o.table; };
const words = (tab: TableData) => tab.rows.map((r) => r.map((c) => rt.plainText(c.runs)));
const soft = { soft: true };

describe('Convert Text to Table with a line break (Shift+Enter) in a paragraph', () => {
  it('keeps the paragraph in one row, its next line in the cell the break is in', () => {
    const got = textToTable(doc([['a\tb'], ['c\td', soft], ['e\tf']]), 0, 2, { sep: 'tab', width: 300 });
    const tab = tableOf(got.t, got.id);
    expect(words(tab)).toEqual([['a', 'b\nc', 'd'], ['e', 'f', '']]);
    expect(tab.rows[0][1].paras?.map((p) => !!p.soft)).toEqual([false, true]);
    const back = tableToText(got.t, got.id, 'tab')!.t;
    expect(rt.plainText(back.runs).trimEnd()).toBe('a\tb\nc\td\ne\tf\t'.trimEnd());
    expect(back.paras.slice(0, 3).map((p) => !!p.soft)).toEqual([false, true, false]);
  });
  it('and in one cell when each paragraph is a cell, with the number of a list item once', () => {
    const list: ParaStyle = { list: 'number' };
    const got = textToTable(doc([['one', list], ['more', { ...list, ...soft, cont: true }], ['two', list]]), 0, 2, { sep: 'para', cols: 1, width: 300 });
    const tab = tableOf(got.t, got.id);
    expect(words(tab)).toEqual([['one\nmore'], ['two']]);
    expect(tab.rows[0][0].paras?.map((p) => [p.list, !!p.cont])).toEqual([['number', false], ['number', true]]);
    // (the second item goes on as 2)
    expect(tab.rows[1][0].paras?.[0].startAt).toBe(2);
  });
  it('and comes back as text with its lines in one paragraph: the same list and alignment', () => {
    const list: ParaStyle = { list: 'number', indent: 36, firstLine: -18 };
    const t = doc([['a\tb', list], ['c\td', { ...list, ...soft, cont: true }], ['e\tf', list]]);
    const got = textToTable(t, 0, 2, { sep: 'tab', width: 300 });
    const o = tableOf(got.t, got.id);
    const right: DocText = { ...got.t, objects: { [got.id]: { kind: 'table', table: { ...o, align: ['left', 'right', 'right'] } } } };
    for (const x of [got.t, right]) {
      const back = tableToText(x, got.id, 'tab')!.t;
      expect(back.paras[1]).toEqual({ ...back.paras[0], soft: true, cont: true });
      expect(back.paras[2]).toEqual(back.paras[0]);
      expect(back.paras[2].restart).toBeUndefined();
    }
  });
  it('and its line break tracked, for Reject All to take it out', () => {
    const rev = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    for (const sep of ['para', 'tab'] as const) {
      const t = { ...doc([['a'], ['b', soft]]), runs: [{ text: 'a' }, { text: '\nb', rev }] };
      const got = textToTable(t, 0, 1, { sep, cols: 1, width: 300 });
      expect(words(tableOf(decideEverywhere(got.t, false), got.id)), sep).toEqual([['a']]);
    }
  });
  it('and is quick with thousands of line breaks', () => {
    const n = 4000, t = doc(Array.from({ length: n }, (_, i): [string, ParaStyle?] => [`line ${i}`, i ? soft : undefined]));
    const from = performance.now();
    const got = textToTable(t, 0, n - 1, { sep: 'tab', width: 300 });
    expect(words(tableOf(got.t, got.id))[0][0].split('\n')).toHaveLength(n);
    // (tens of ms; many seconds when each line made the whole cell again)
    expect(performance.now() - from).toBeLessThan(3000);
  });
  it('and a table of no more than 63 columns', () => {
    const long = Array.from({ length: 40 }, (_, i) => `x${i}`).join('\t');
    const got = textToTable(doc([[long], [long, soft]]), 0, 1, { sep: 'tab', width: 3000 });
    const tab = tableOf(got.t, got.id);
    expect(tab.cols).toHaveLength(63);
    expect(words(tab)[0].join('\t').replace('\n', '\t')).toBe(`${long}\t${long}`);
  });
});

describe('Convert to Text with a column aligned right', () => {
  it('gives the alignment to the paragraphs of its cells that have none of their own', () => {
    const table = (align: Justify[]): TableData => ({ cols: [80, 80], align, head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: '1' }] }], [{ runs: [{ text: 'b' }], align: 'center' }, { runs: [{ text: '2' }] }]] });
    const base = doc([['']]);
    const aligns = (align: Justify[]) => tableToText({ ...base, runs: [objectRun(1, {})], paras: [N], objects: { 1: { kind: 'table', table: table(align) } } }, 1, 'para')!.t.paras.map((p) => p.align ?? 'left');
    expect(aligns(['left', 'right'])).toEqual(['left', 'right', 'center', 'right']);
    expect(aligns(['left', 'left'])).toEqual(['left', 'left', 'center', 'left']);
  });
});

describe('Replace All with a table deleted with Track Changes', () => {
  it('leaves the words in its cells, as other deleted text', () => {
    const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    const table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'yield' }] }]] };
    const at = (deleted: boolean) => {
      const f = flatText({ ...doc([['']]), runs: [{ text: 'yield ' }, { ...objectRun(1, {}), ...(deleted ? { rev } : {}) }], objects: { 1: { kind: 'table', table } } });
      return findToReplace(f.runs, f.text, 'yield').length;
    };
    expect(at(true)).toBe(1);
    expect(at(false)).toBe(2);
  });
});
