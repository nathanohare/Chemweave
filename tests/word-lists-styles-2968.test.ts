// List numbers in RTF rows with no row settings (\trowd) of their own, and a character style's size beside sizes set by hand in tables.
import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { readRtf } from '../src/io/rtf';
import { changeCharStyle, newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { ListCounter } from '../src/text/paragraphs';

const row = (text: string, def: string) => `${def}\\pard\\intbl{\\listtext 1.\\tab}\\ls1\\ilvl0 ${text}\\cell\\row`;
const D = '\\trowd\\cellx3000';
const rtf = (body: string) => `{\\rtf1{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0\\levelstartat5{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}${body}\\pard After\\par}`;
/** The number each paragraph of each cell shows (each cell's are counted by themselves). */
const numbers = async (body: string): Promise<(number | undefined)[][]> => {
  const { doc } = await readRtf(strToU8(rtf(body)));
  return Object.values(doc.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flat().map((c) => { const count = new ListCounter(); return (c.paras ?? []).map((p) => count.step(p).n); }) : []));
};

describe('RTF table rows without \\trowd of their own', () => {
  it('go on with the numbers of the list, as rows with one do', async () => {
    expect(await numbers(row('A', D) + row('B', '') + row('C', D))).toEqual([[5], [6], [7]]);
    expect(await numbers(row('A', D) + row('B', D) + row('C', D))).toEqual([[5], [6], [7]]);
    // (two paragraphs in one cell)
    expect(await numbers(row('A', D) + row('B\\par C', '') + row('D', D))).toEqual([[5], [6, 7], [8]]);
    // (cells before the \trowd that sets their row out)
    expect(await numbers(`${row('A', D)}\\pard\\intbl\\ls1\\ilvl0 B\\cell${D}\\row${row('C', D)}`)).toEqual([[5], [6], [7]]);
  });
});

describe('a character style given a size', () => {
  const sizes = (cells: [number, boolean][][]): (number | undefined)[][] => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal);
    const rows = [cells.map((c) => ({ runs: c.map(([size, styled], i) => ({ ...n, size, text: `w${i} `, ...(styled ? { cstyle: 'A' } : {}) })), paras: [{}] }))];
    const t = { ...d, charStyles: { A: { id: 'A', name: 'A' } }, runs: [objectRun(1)], paras: [{}], objects: { 1: { kind: 'table', table: { cols: cells.map(() => 50), rows } } } } as unknown as DocText;
    const o = changeCharStyle(t, { id: 'A', name: 'A', size: 16 }).objects[1];
    return o.kind === 'table' ? o.table.rows[0].map((c) => c.runs.map((r) => r.size)) : [];
  };
  it('leaves a size set by hand on words alone in their table cell', () => {
    expect(sizes([[[8, true]], [[10, false]]])).toEqual([[8], [10]]);
    // (the table's own size is still changed, and in a table with no other words)
    expect(sizes([[[10, true]], [[10, false]]])).toEqual([[16], [10]]);
    expect(sizes([[[10, true]]])).toEqual([[16]]);
    // (a heading row of its own size, and every other cell in the style)
    expect(sizes([[[12, false]], [[10, true]], [[10, true]]])).toEqual([[12], [16], [16]]);
  });
});
