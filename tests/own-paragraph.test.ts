import { expect, test } from 'vitest';
import { newDocument, objectParas, ownParagraph, type DocText } from '../src/document/document';
import { paragraphMarks } from '../src/text/paragraphs';
import type { TextRun } from '../src/model';

const run = (text: string, more: Partial<TextRun> = {}): TextRun => ({ text, ...more } as TextRun);
const own = (runs: TextRun[], kinds: string[], n: number): number[] => {
  const objects = Object.fromEntries(kinds.map((kind, i) => [i + 1, { kind }])) as unknown as DocText['objects'];
  const at = ownParagraph({ ...newDocument(), runs, objects });
  return Array.from({ length: n }, (_, p) => p).filter(at);
};

test('the paragraphs that are an object of their own are found wherever the line breaks before them are', () => {
  // (paragraphs: 0 'a', 1 a table, 2 a picture beside text, 3 empty, 4 a table of contents, 5 'end')
  const runs = [run('a\n'), run('\ufffc', { obj: 1 }), run('\nb'), run('\ufffc', { obj: 2 }), run('c\n\n'), run('\ufffc', { obj: 3 }), run('\nend')];
  expect(own(runs, ['table', 'drawing', 'toc'], 6)).toEqual([1, 4]);
});

test('two objects in a row, one at the very start, and an object that is gone', () => {
  const runs = [run('\ufffc', { obj: 1 }), run('\n'), run('\ufffc', { obj: 2 }), run('\ufffc', { obj: 9 }), run('\n\n'), run('\ufffc', { obj: 3 })];
  expect(own(runs, ['bib', 'index', 'toa'], 5)).toEqual([0, 1, 3]);
  expect(own([run('one\ntwo\nthree')], [], 3)).toEqual([]);
  expect(own([], [], 1)).toEqual([]);
});

test('each paragraph mark is the run that holds its line break', () => {
  const a = run('one\n\ntwo'), b = run(''), c = run('\n');
  expect(paragraphMarks([a, b, c])).toEqual([a, a, c, undefined]);
  expect(paragraphMarks([a, b, c])[2]).toBe(c);
  expect(paragraphMarks([])).toEqual([undefined]);
});

test('the paragraph of each object, with text after the last one; what an object run says is no line break', () => {
  const runs = [run('a\n\n'), run('\n', { obj: 1 }), run('b\nc'), run('\ufffc', { obj: 2 }), run('\n\nend')];
  const objects = { 1: { kind: 'drawing' }, 2: { kind: 'field' } } as unknown as DocText['objects'];
  expect([...objectParas({ runs, objects })]).toEqual([[1, 2], [2, 3]]);
  expect(own(runs, ['table', 'toc'], 6)).toEqual([2, 3]);
  expect(paragraphMarks(runs).map((r) => r && runs.indexOf(r))).toEqual([0, 0, 1, 2, 4, 4, undefined]);
});
