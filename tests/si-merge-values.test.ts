// One text, list, table, section tree or thread of an SI project changed by two people
// (src/si/merge), as short as they get: what both have in the end, and how much waits.

import { describe, expect, it } from 'vitest';
import type { Files } from '../src/si/merge/items';
import { splitText } from '../src/si/merge/values';
import { fixture } from './si-merge-fixture';
import { apart, C, dec, enc, inApp, Person, read, shared } from './si-merge-helpers';

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
/** `base` changed to `one` and to `two`, in that order: what is there, and how many conflicts. */
function both<T>(put: (p: Person, v: T) => void, look: (f: Files) => T, base: T, one: T, two: T): [T, number] {
  const p = new Person('p', fixture()); put(p, base); p.save();
  const { s } = apart((q) => put(q, one), (q) => put(q, two), p.files);
  return [look(shared(s)), s.open.length];
}

describe('paragraphs and rows', () => {
  // (a letter for each paragraph)
  const lists = (b: string, c: string, a: string) => both<string>((p, v) => p.text(p.path(TEXT, 'content.txt'), () => [...v].join('\n')), (f) => dec([...f].find(([k]) => k.includes(TEXT) && k.endsWith('/content.txt'))![1]).split('\n').join(''), b, c, a);
  it('keeps changes to different entries', () => {
    expect(lists('abcde', 'aXcde', 'abcYe')).toEqual(['aXcYe', 0]);
    expect(lists('abc', 'abcQ', 'Pabc')).toEqual(['PabcQ', 0]);
    expect(lists('abcd', 'acd', 'abcD')).toEqual(['acD', 0]);
  });
  it('takes the same change made twice once', () => {
    expect(lists('abc', 'aXc', 'aXc')).toEqual(['aXc', 0]);
    expect(lists('abc', 'abcN', 'abcN')).toEqual(['abcN', 0]);
  });
  it('keeps both additions in one place', () => { const [t, n] = lists('ab', 'aPb', 'aQb'); expect([[...t].sort().join(''), t[0], t[3], n]).toEqual(['PQab', 'a', 'b', 0]); });
  it('asks about one entry both changed, keeping the first', () => {
    expect(lists('abc', 'aXc', 'aYc')).toEqual(['aXc', 1]);
    expect(lists('abc', 'ac', 'aYc')).toEqual(['ac', 1]);
  });
  it('asks only about the entry both changed when both also changed its neighbors', () => {
    expect(lists('abcd', 'aXYd', 'abZd')).toEqual(['aXYd', 1]);
  });
  it('splits text so it joins to the same text', () => {
    for (const t of ['', 'a', 'a\n', 'a\r\nb', '\n\n']) expect(splitText(t).join('\n')).toBe(t);
  });
});

describe('order', () => {
  // (a letter for each reference)
  const o = (b: string, c: string, a: string) => both<string>((p, v) => p.files.set('references.json', enc(JSON.stringify([...v].map((id) => ({ id: `r-${id}`, title: id }))))), (f) => (JSON.parse(dec(f.get('references.json'))) as { title: string }[]).map((x) => x.title).join(''), b, c, a);
  it('keeps moves, additions and removals from both', () => {
    expect(o('abcd', 'bacd', 'abdc')).toEqual(['badc', 0]);
    expect(o('abc', 'abcP', 'abcQ')[0]).toMatch(/^abc(PQ|QP)$/);
    expect(o('abc', 'ac', 'abQc')).toEqual(['aQc', 0]);
    expect(o('abcd', 'bcd', 'acdb')).toEqual(['cdb', 0]);
  });
  // (references: which of two places one has does not matter enough to ask)
  it('takes the first place when both moved the same one to different places', () => {
    expect(o('abcde', 'bcdea', 'bcade')).toEqual(['bcdea', 0]);
    expect(o('abcde', 'bcdea', 'bcdea')).toEqual(['bcdea', 0]);
  });
  it('does not bring back what the other removed', () => expect(o('abc', 'bc', 'bca')).toEqual(['bc', 0]));
});

describe('tables', () => {
  // (as many cells as there were: they are typed in Chemweave; else another program put the table there)
  const put = (o: any, l: string[][]): void => { o.rows = l.map((r) => r.map((text) => ({ text }))); o.columns = l[0].map(() => 'center'); };
  const isLike = (o: any, l: string[][]): boolean => o.rows.length === l.length && o.rows.every((r: unknown[], i: number) => r.length === l[i].length);
  const t = (b: string, c: string, a: string) => both<string>((p, v) => { const l = v.split('/').map((r) => [...r]); p.json(p.path(TEXT, TABLE), (o) => (isLike(o, l) ? inApp((x) => put(x, l))(o) : put(o, l))); },
    (f) => (read(f, TEXT, TABLE).rows as { text: string }[][]).map((r) => r.map((x) => x.text).join('')).join('/'), b, c, a);
  it('keeps changes to different cells of one row, and rows added', () => {
    expect(t('abc/def', 'abc/dXf', 'abc/deY')).toEqual(['abc/dXY', 0]);
    // (whether that is of the row it is now is asked)
    expect(t('abc/def', 'abc/Xef', 'abc/deY')).toEqual(['abc/XeY', 1]);
    expect(t('abc/def', 'abc/deX', 'abc/def/new')).toEqual(['abc/deX/new', 0]);
    // (so is whether what was put under a heading is of the one it is now)
    expect(t('abc/def', 'Xbc/def', 'abc/def/new')).toEqual(['Xbc/def/new', 1]);
  });
  it('keeps a cell changed by one when the other adds a column', () => {
    expect(t('ab/cd', 'aZb/cZd', 'ab/cX')).toEqual(['aZb/cZX', 0]);
    expect(t('ab/cd', 'ab/cX', 'aZb/cZd')).toEqual(['aZb/cZX', 0]);
  });
  it('asks about the same cell, and a row deleted that the other changed', () => {
    expect(t('ab/cd', 'Xb/cd', 'Yb/cd')).toEqual(['Xb/cd', 1]);
    expect(t('ab/cd', 'ab', 'ab/cX')).toEqual(['ab', 1]);
  });
});

describe('sections', () => {
  type Node = { id: string; children?: Node[] };
  const [a, b, c] = [TEXT, 's-972b3c47', 's-d79a6040'], n = (id: string, ...children: Node[]): Node => (children.length ? { id, children } : { id });
  const tree = (one: Node[], two: Node[]) => both<Node[]>((p, v) => p.json('project.json', (o) => { o.section_tree = v; }), (f) => JSON.parse(dec(f.get('project.json'))).section_tree, [n(a), n(b), n(c)], one, two);
  it('keeps both reorders and a section moved under another', () => {
    expect(tree([n(b), n(a), n(c)], [n(a, n(c)), n(b)])).toEqual([[n(b), n(a, n(c))], 0]);
  });
  it('asks when both moved one to different places, and never loses one to a loop', () => {
    expect(tree([n(a, n(c)), n(b)], [n(a), n(b, n(c))])).toEqual([[n(a, n(c)), n(b)], 1]);
    const [loop] = tree([n(b, n(a)), n(c)], [n(a, n(b)), n(c)]);
    expect(JSON.stringify(loop).match(/"id"/g)).toHaveLength(3);
  });
});

describe('comment threads', () => {
  const file = 'chemweave-flags.json', r = (text: string) => ({ text, by: 'A', at: text });
  const done = { by: 'B', at: '9' }, held = { ...done, flag: { comment: 'x', by: 'A', at: '1' } };
  const t = (b: unknown, c: unknown, a: unknown) => both<unknown>((p, v) => p.files.set(file, enc(JSON.stringify({ version: 1, threads: { [`c:${C}/name`]: v }, notes: {} }))), (f) => JSON.parse(dec(f.get(file))).threads[`c:${C}/name`], b, c, a);
  it('keeps every reply, also in a thread that was resolved meanwhile, which is to be looked at', () => {
    expect(t({ replies: [r('1')] }, { replies: [r('1'), r('2')] }, { replies: [r('1'), r('3')] })).toEqual([{ replies: expect.arrayContaining([r('1'), r('2'), r('3')]) }, 0]);
    expect(t({ replies: [] }, { replies: [], resolved: done }, { replies: [r('2')] })).toEqual([{ replies: [r('2')], resolved: done }, 1]);
    expect(t({ replies: [] }, { replies: [r('2')] }, { replies: [], resolved: done })).toEqual([{ replies: [r('2')], resolved: done }, 1]);
    expect(t({ replies: [] }, { replies: [], resolved: held }, { replies: [r('2')] })).toEqual([{ replies: [r('2')], resolved: held }, 1]);
    expect(t({ replies: [r('1')] }, { replies: [r('1')], resolved: done }, { replies: [] })).toEqual([{ replies: [], resolved: done }, 0]);
  });
});
