// Paragraphs split at their tables for the document writers (src/document/split-tables.ts).

import { describe, it, expect } from 'vitest';
import { tablesApart } from '../src/document/split-tables';
import { newDocument, objectRun, type DocObject } from '../src/document/document';
import type { TextRun } from '../src/model';

const table = (runs: TextRun[] = [{ text: 'a' }]): DocObject => ({ kind: 'table', table: { cols: [50], rows: [[{ runs }]], head: 0, lines: 'grid' } });

describe('tablesApart', () => {
  it('splits a paragraph with a table and very many runs', () => {
    const runs: TextRun[] = [objectRun(1, {})];
    for (let i = 0; i < 200_000; i++) runs.push({ text: 'x', bold: i % 2 === 0 });
    expect(tablesApart({ ...newDocument(), runs, paras: [{}], objects: { 1: table() } }, true).t.runs).toHaveLength(200_002);
  });

  it('gives back the same document when each table has its own paragraph', () => {
    const t = { ...newDocument(), runs: [{ text: 'a\n' }, objectRun(1, {}), { text: '\nb' }], paras: [{}, {}, {}], objects: { 1: table() } };
    expect(tablesApart(t, true).t).toBe(t);
  });

  it('puts the break between inserted text and an inserted table in the same change and content control', () => {
    const rev = 'ins|Researcher|2026-01-01T00:00:00Z';
    const t = { ...newDocument(), runs: [{ text: 'a', rev, cc: 'k' }, { ...objectRun(1, {}), rev, cc: 'k' }, { text: 'b' }], paras: [{}], objects: { 1: table() } };
    const breaks = tablesApart(t, true).t.runs.filter((r) => r.text === '\n');
    expect(breaks).toEqual([{ text: '\n', rev, cc: 'k' }, { text: '\n' }]);
  });
});
