// @vitest-environment jsdom
//
// Excel files of the older list (coordinators #2993): the copy of a threaded comment that Excel keeps for older
// versions, read back. The workbooks are built in the test; no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';

const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;

/** The workbook saved with only the parts an older Excel reads: the threads themselves taken out. */
async function oldOnly(wb: Workbook) {
  const parts = unzipSync(await writeXlsx(wb, deps));
  const kept = Object.fromEntries(Object.entries(parts).filter(([n]) => !/threadedComment|persons|chemweave/i.test(n))
    .map(([n, b]) => [n, /\.rels$|Content_Types/.test(n) ? strToU8(strFromU8(b).replace(/<(?:Relationship|Override)\b[^>]*(?:threadedComment|persons\/|chemweave)[^>]*\/>/gi, '')) : b]));
  return [...(await readXlsx(zipSync(kept))).book.sheet.notes.values()][0];
}

const noted = (wb: Workbook, note: Parameters<Workbook['sheet']['setNote']>[2]) => wb.edit('Comment', () => wb.sheet.setNote(0, 0, note));

describe('A comment read back from the copy kept for older Excel', () => {
  it('keeps a line that says Reply: with the line under it indented', async () => {
    const wb = new Workbook();
    noted(wb, { kind: 'comment', author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'See\nReply:\n    below', replies: [{ author: 'Researcher', date: '2026-01-05T11:00:00Z', text: 'Done' }] });
    const note = await oldOnly(wb);
    expect([note.text, note.replies?.map((r) => [r.author, r.text])]).toEqual(['See\nReply:\n    below', [['Researcher', 'Done']]]);
  });

  it('keeps a reply that reads as a name and a colon as the words they are', async () => {
    const wb = new Workbook();
    noted(wb, { kind: 'comment', author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'Check', replies: [{ author: '', date: '2026-01-05T11:00:00Z', text: 'Note: this one is dry' }] });
    const note = await oldOnly(wb);
    expect(note.replies?.map((r) => [r.author, r.text])).toEqual([['', 'Note: this one is dry']]);
  });

  it('keeps every line of a reply of several lines', async () => {
    const wb = new Workbook();
    noted(wb, { kind: 'comment', author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'One\nTwo', replies: [{ author: 'Example Lab', date: '2026-01-05T11:00:00Z', text: 'First\nSecond' }] });
    const note = await oldOnly(wb);
    expect([note.text, note.replies?.map((r) => [r.author, r.text])]).toEqual(['One\nTwo', [['Example Lab', 'First\nSecond']]]);
  });

  it('reads a copy Excel itself wrote, whose reply marker stands on a line of its own', async () => {
    const wb = new Workbook();
    noted(wb, { kind: 'comment', author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'x', replies: [{ author: 'Researcher', date: '2026-01-05T11:00:00Z', text: 'y' }] });
    // Excel's own copy: its own sentence at the top, no name on a marker line, the first line of each text indented
    const body = ['[Threaded comment]', '', 'Your version of Excel allows you to read this threaded comment.', '', 'Comment:', '    See', 'Reply: yes, agreed', 'Reply:', '    Done'].join('\n');
    const parts = unzipSync(await writeXlsx(wb, deps));
    const kept = Object.fromEntries(Object.entries(parts).filter(([n]) => !/threadedComment|persons|chemweave/i.test(n))
      .map(([n, b]) => [n, /\.rels$|Content_Types/.test(n) ? strToU8(strFromU8(b).replace(/<(?:Relationship|Override)\b[^>]*(?:threadedComment|persons\/|chemweave)[^>]*\/>/gi, ''))
        : /comments\d*\.xml$/.test(n) ? strToU8(strFromU8(b).replace(/<text>[\s\S]*?<\/text>/, `<text><r><t xml:space="preserve">${body}</t></r></text>`)) : b]));
    const note = [...(await readXlsx(zipSync(kept))).book.sheet.notes.values()][0];
    expect([note.text, note.replies?.map((r) => [r.author, r.text])]).toEqual(['See\nReply: yes, agreed', [['', 'Done']]]);
  });
});
