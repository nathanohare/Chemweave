// @vitest-environment jsdom
//
// Comments on text made into a table: splitting the table keeps each comment with its own rows.
import { describe, expect, it } from 'vitest';
import * as rt from '../src/richtext';
import { newDocument, type DocText } from '../src/document/document';
import { splitTable, tableToText, textToTable } from '../src/document/table-convert';
import { DocComments } from '../src/ui/doc-comments';

describe('a split table', () => {
  it('has a comment only on the half that holds its row', () => {
    const d = { ...newDocument(), runs: [{ text: 'a\tb\n' }, { text: 'c\td', cmt: '1' }], comments: { 1: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'check' } } } as unknown as DocText;
    const made = textToTable(d, 0, 1, { sep: 'tab', width: 400 });
    const two = splitTable(made.t, made.id, 1)!;
    const back = tableToText(two.t, made.id, 'tab')!;
    expect(back.t.runs.filter((r) => r.cmt && r.text.includes('a'))).toEqual([]);
    expect(rt.plainText(back.t.runs.filter((r) => r.cmt))).not.toContain('a');
    const other = tableToText(two.t, two.id, 'tab')!;
    expect(rt.plainText(other.t.runs.filter((r) => r.cmt))).toContain('c');
  });
});

describe('a deleted comment', () => {
  for (const all of [false, true]) it(`leaves nothing on a cell's text (${all ? 'Delete All' : 'Delete'})`, () => {
    const d = { ...newDocument(), runs: [{ text: 'a\t' }, { text: 'b', cmt: '0' }], comments: { 0: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'check' } } } as unknown as DocText;
    const file = { t: textToTable(d, 0, 0, { sep: 'tab', width: 400 }).t };
    const comments = Object.assign(Object.create(DocComments.prototype), { change: (t: DocText) => { file.t = t; return true; }, update() {}, h: { flash() {} } });
    Object.defineProperty(comments, 'file', { get: () => file });
    if (all) comments.removeAll(); else comments.remove(0);
    expect(JSON.stringify(file.t)).not.toContain('"cmt"');
  });
});
