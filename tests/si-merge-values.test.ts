// One piece of an SI project changed by two people (src/si/merge/values.ts).

import { describe, expect, it } from 'vitest';
import { mergeList, mergeOrder, mergeRows, mergeThread, mergeTree, splitText } from '../src/si/merge/values';

const L = (s: string) => s.split('');
const lists = (b: string, c: string, a: string) => { const r = mergeList(L(b), L(c), L(a)); return [r.out.join(''), r.regions.map((x) => [x.at, x.base.join(''), x.kept.join(''), x.other.join('')])]; };

describe('paragraphs and rows', () => {
  it('keeps changes to different entries', () => {
    expect(lists('abcde', 'aXcde', 'abcYe')).toEqual(['aXcYe', []]);
    expect(lists('abc', 'abcQ', 'Pabc')).toEqual(['PabcQ', []]);
    expect(lists('abcd', 'acd', 'abcD')).toEqual(['acD', []]);
  });
  it('takes the same change made twice once', () => {
    expect(lists('abc', 'aXc', 'aXc')).toEqual(['aXc', []]);
    expect(lists('abc', 'abcN', 'abcN')).toEqual(['abcN', []]);
  });
  it('keeps both additions in one place, the first first', () => expect(lists('ab', 'aPb', 'aQb')).toEqual(['aPQb', []]));
  it('asks about one entry both changed, keeping the first', () => {
    expect(lists('abc', 'aXc', 'aYc')).toEqual(['aXc', [[1, 'b', 'X', 'Y']]]);
    expect(lists('abc', 'ac', 'aYc')).toEqual(['ac', [[1, 'b', '', 'Y']]]);
  });
  it('asks only about the entry both changed when both also changed its neighbors', () => {
    expect(lists('abcd', 'aXYd', 'abZd')).toEqual(['aXYd', [[2, 'c', 'Y', 'Z']]]);
  });
  it('splits text so it joins to the same text', () => {
    for (const t of ['', 'a', 'a\n', 'a\r\nb', '\n\n']) expect(splitText(t).join('\n')).toBe(t);
  });
});

describe('order', () => {
  const o = (b: string, c: string, a: string) => { const r = mergeOrder(L(b), L(c), L(a)); return [r.out.join(''), r.moved.join('')]; };
  it('keeps moves, additions and removals from both', () => {
    expect(o('abcd', 'bacd', 'abdc')).toEqual(['badc', '']);
    expect(o('abc', 'abcP', 'abcQ')).toEqual(['abcPQ', '']);
    expect(o('abc', 'ac', 'abQc')).toEqual(['aQc', '']);
    expect(o('abcd', 'bcd', 'acdb')).toEqual(['cdb', '']);
  });
  it('asks when both moved the same one to different places', () => {
    expect(o('abcde', 'bcdea', 'bcade')).toEqual(['bcdea', 'a']);
    expect(o('abcde', 'bcdea', 'bcdea')).toEqual(['bcdea', '']);
  });
  it('does not bring back what the other removed', () => expect(o('abc', 'bc', 'bca')).toEqual(['bc', '']));
});

describe('tables', () => {
  const rows = (s: string) => s.split('/').map((r) => L(r).map((t) => ({ text: t })));
  const t = (b: string, c: string, a: string) => { const r = mergeRows(rows(b), rows(c), rows(a)); return [r.out.map((x) => (x as { text: string }[]).map((y) => y.text).join('')).join('/'), r.regions.length]; };
  it('keeps changes to different cells of one row, and rows added', () => {
    expect(t('abc/def', 'Xbc/def', 'abY/def')).toEqual(['XbY/def', 0]);
    expect(t('abc/def', 'Xbc/def', 'abc/def/new')).toEqual(['Xbc/def/new', 0]);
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
  const n = (id: string, ...children: unknown[]) => (children.length ? { id, children } : { id });
  it('keeps both reorders and a section moved under another', () => {
    const r = mergeTree([n('a'), n('b'), n('c')], [n('b'), n('a'), n('c')], [n('a', n('c')), n('b')]);
    expect(r.out).toEqual([n('b'), n('a', n('c'))]);
    expect(r.moved).toEqual([]);
  });
  it('asks when both moved one to different places, and never loses one to a loop', () => {
    const two = mergeTree([n('a'), n('b'), n('c')], [n('a', n('c')), n('b')], [n('a'), n('b', n('c'))]);
    expect(two.out).toEqual([n('a', n('c')), n('b')]);
    expect(two.moved).toEqual(['c']);
    const loop = mergeTree([n('a'), n('b')], [n('b', n('a'))], [n('a', n('b'))]);
    expect(JSON.stringify(loop.out).match(/"id"/g)).toHaveLength(2);
    expect(loop.moved).toEqual(['b']);
  });
});

describe('comment threads', () => {
  const r = (text: string) => ({ text, by: 'A', at: text });
  const done = { by: 'B', at: '9', flag: { comment: 'x', by: 'A', at: '1' } };
  it('keeps every reply, and a reply to a resolved thread reopens it', () => {
    expect(mergeThread({ replies: [r('1')] }, { replies: [r('1'), r('2')] }, { replies: [r('1'), r('3')] })).toEqual({ out: { replies: [r('1'), r('2'), r('3')] }, reopened: null });
    expect(mergeThread({ replies: [] }, { replies: [], resolved: done }, { replies: [r('2')] })).toEqual({ out: { replies: [r('2')] }, reopened: done });
    expect(mergeThread({ replies: [] }, { replies: [r('2')] }, { replies: [], resolved: done })).toEqual({ out: { replies: [r('2')] }, reopened: done });
    expect(mergeThread({ replies: [r('1')] }, { replies: [r('1')], resolved: done }, { replies: [] })).toEqual({ out: { replies: [], resolved: done }, reopened: null });
  });
});
