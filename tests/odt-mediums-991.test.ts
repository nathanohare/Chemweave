// @vitest-environment jsdom
//
// OpenDocument text mediums (batch #991): a table's title inside a list item, and headers and
// footers (style:master-page in styles.xml) with their page number and page count fields.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { writeOdt, readOdt } from '../src/io/odt';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import * as rt from '../src/richtext';

describe('a table title inside a list item', () => {
  // ODF 1.3 Part 3, 5.3.4 text:list-item may hold tables as well as paragraphs; this program writes a
  // table's title as a paragraph in its Table Title style just above the table, and reads it back so.
  it("is read as the table's title, and its notes as its notes, not as paragraphs of the item", async () => {
    const d = newDocument();
    const table: TableData = { cols: [60, 60], head: 1, lines: 'acs', title: [{ text: 'Table 1. Yields' }], notes: [{ text: 'Isolated yields.' }], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]] };
    const N = runStyleOf(d.styles.Normal);
    const doc: DocText = { ...d, runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const files = unzipSync(await writeOdt(doc));
    const x = strFromU8(files['content.xml']);
    const from = x.indexOf('<text:p', x.indexOf('<office:text'));
    const to = x.indexOf('</office:text>');
    const body = x.slice(from, to);
    expect(body).toContain('Table 1. Yields');
    // the title, table and notes put in a numbered list's item, as a word processor may write them
    files['content.xml'] = strToU8(x.slice(0, from) + `<text:list><text:list-item>${body}</text:list-item></text:list>` + x.slice(to));
    const back = readOdt(zipSync(files)).doc;
    const t = Object.values(back.objects).find((o) => o.kind === 'table');
    expect(t?.kind === 'table' && rt.plainText(t.table.title ?? [])).toBe('Table 1. Yields');
    expect(t?.kind === 'table' && rt.plainText(t.table.notes ?? [])).toBe('Isolated yields.');
    expect(rt.plainText(back.runs)).not.toContain('Yields');
  });
});
