//
// Limits of an old Word file's tables, and of a copy pasted from a document: a damaged file or a made-up
// copy is not slow to read, and what is pasted is drawn. All files and copies here are made up in the tests.
import { describe, expect, it } from 'vitest';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readDoc } from '../src/io/doc-binary';
import { checkedOwn } from '../src/document/own-clip';
import type { DocObject } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';
import { emptyTable } from '../src/table';
import { Buf, makeDoc, sprm } from './doc-binary-maker';

const OBJ = '\uFFFC';

describe('.doc table properties in the Data stream', () => {
  const u32 = (v: number) => new Buf().u32(v).b;
  const def = (...edges: number[]) => { const body = new Buf().u8(edges.length - 1); for (const x of edges) body.u16(x); return [...sprm(0xd608), ...new Buf().u16(body.length + 1).b, ...body.b]; };
  const inTable = sprm(0x2416, 1), rowEnd = sprm(0x2417, 1);

  /** A file whose paragraph page is there `pages` times over, each with a row of `count` cells that reads `data` of the Data stream over it. */
  function manyRows(pages: number, data: number[], count = 180, words = ['A']): Uint8Array {
    const edges = Array.from({ length: count + 1 }, (_, k) => k * (count > 100 ? 20 : 1000));
    const bytes = makeDoc([...words.map((w) => ({ text: `${w}\x07`, pap: inTable })), { text: '\x07', pap: [...inTable, ...rowEnd, ...def(...edges), ...sprm(0x646b, ...u32(0))] }, { text: 'After\r' }]);
    const s = cfbStreams(bytes);
    const wd = s.get('WordDocument')!, tbl = s.get('1Table')!;
    const at = (b: Uint8Array, k: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(k, true);
    // (FibRgFcLcb97 entry 13, fcPlcfBtePapx and lcbPlcfBtePapx: 34 + 28 + 2 + 88 + 2 bytes in, 8 for each; the page's number is after its two places)
    const entry = 154 + 8 * 13;
    const page = wd.slice(at(tbl, at(wd, entry) + 8) * 512).slice(0, 512);
    const first = Math.ceil(wd.length / 512);
    const long = new Uint8Array((first + pages) * 512);
    long.set(wd);
    const bin = new Buf();
    for (let k = 0; k <= pages; k++) bin.u32(0x400);
    for (let k = 0; k < pages; k++) { long.set(page, (first + k) * 512); bin.u32(first + k); }
    const table = new Uint8Array(tbl.length + bin.length);
    table.set(tbl);
    table.set(bin.b, tbl.length);
    const v = new DataView(long.buffer);
    v.setUint32(entry, tbl.length, true);
    v.setUint32(entry + 4, bin.length, true);
    return writeCfb([...[...s].map(([n, b]) => [n, n === 'WordDocument' ? long : n === '1Table' ? table : b]), ['Data', new Uint8Array(data)]] as [string, Uint8Array][]);
  }

  it('merging many cells of a row over and over takes no longer than merging one', () => {
    // (4,000 merges of four bytes each, that every row reads)
    const time = (cells: number) => {
      const merges = Array.from({ length: 4000 }, (_, k) => sprm(k % 2 ? 0x5625 : 0x5624, 0, cells)).flat();
      const bytes = manyRows(1300, new Buf().u16(merges.length).bytes(merges).b);
      const from = performance.now();
      const { doc } = readDoc(bytes);
      const ms = performance.now() - from;
      expect(rt.plainText(doc.runs)).toMatch(/After$/);
      return ms;
    };
    time(1);
    const one = time(1), all = time(180);
    // (180 times the cells: by far the longest before)
    expect(all).toBeLessThan(3 * one + 100);
  });

  it('still merges the cells of a row after thousands of others were read', () => {
    const { doc } = readDoc(manyRows(3000, new Buf().u16(12).bytes([...sprm(0x5624, 0, 4), ...sprm(0x5625, 0, 4), ...sprm(0x5624, 0, 2)]).b, 4, ['A', '', 'B', 'C']));
    const t = Object.values(doc.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(t.table.rows[0].map((c) => c.span ?? 1)[0]).toBe(2);
  });
});

describe('.doc footnotes', () => {
  it('that all have the same text in a damaged file are read once in all', () => {
    // (150 notes, every other one from the start of the footnotes' text to its end)
    const read = (n: number) => {
      const bytes = makeDoc([{ text: `${'\x02'.repeat(4)}Text\r` }], [0, 1, 2, 3].map((at) => ({ at, text: 'y'.repeat(12_000) })));
      const s = cfbStreams(bytes), wd = s.get('WordDocument')!, tbl = s.get('1Table')!;
      const v = new DataView(wd.buffer, wd.byteOffset, wd.byteLength), end = v.getUint32(64 + 16, true);
      // (FibRgFcLcb97 entries 2 and 3, PlcffndRef and PlcffndTxt, made longer at the end of the table stream)
      const ref = new Buf(), txt = new Buf();
      for (let k = 0; k <= n; k++) ref.u32(k % 4);
      for (let k = 0; k < n; k++) ref.u16(1);
      for (let k = 0; k <= n + 1; k++) txt.u32(k % 2 ? end - 1 : 0);
      const table = new Uint8Array(tbl.length + ref.length + txt.length);
      table.set(tbl); table.set(ref.b, tbl.length); table.set(txt.b, tbl.length + ref.length);
      [[2, tbl.length, ref.length], [3, tbl.length + ref.length, txt.length]].forEach(([k, at, size]) => { v.setUint32(154 + 8 * k, at, true); v.setUint32(158 + 8 * k, size, true); });
      const file = writeCfb([...s].map(([name, b]) => [name, name === '1Table' ? table : b]) as [string, Uint8Array][]);
      const from = performance.now();
      const { doc } = readDoc(file);
      const ms = performance.now() - from;
      expect(rt.plainText(doc.runs)).toContain('Text');
      return ms;
    };
    read(2);
    const few = read(2), many = read(150);
    expect(many).toBeLessThan(5 * few + 300);
  });
});

describe('a copy made up outside Document, pasted in one', () => {
  const bib = (n: number) => checkedOwn({ runs: [{ text: OBJ.repeat(n), obj: 0 }], paras: [{}], objects: { 0: { kind: 'bib' } } });

  it('takes a bibliography put in a few times, and refuses thousands of them', () => {
    expect(bib(3)).not.toBeNull();
    expect(bib(70_000)).toBeNull();
  });

  it('refuses many bibliographies that are each a figure of their own', () => {
    const many = (n: number) => checkedOwn({ runs: Array.from({ length: n }, (_, k) => ({ text: OBJ, obj: k })), paras: [{}], objects: Object.fromEntries(Array.from({ length: n }, (_, k) => [k, { kind: 'bib' }])) });
    expect(many(2)).not.toBeNull();
    expect(many(1000)).toBeNull();
  });

  it('takes no copy for a figure that is not there, or for a caption a reference points at', () => {
    // (each place without a figure would take the copy before it, and make another)
    const chain = checkedOwn({ runs: [9, 9, 0, 1, 2, 3, 4].map((obj) => ({ text: OBJ, obj })), paras: [{}], objects: { 9: { kind: 'math', tex: 'x' } } })!;
    expect(chain.runs).toHaveLength(2);
    expect(Object.keys(chain.objects)).toHaveLength(2);
    const ref = checkedOwn({ runs: [5, 5, 6].map((obj) => ({ text: OBJ, obj })), paras: [{}], objects: { 5: { kind: 'math', tex: 'x' }, 6: { kind: 'ref', target: 0 } }, hidden: [5] })!;
    expect(ref.objects[0]).toBeUndefined();
    expect(ref.hidden).toEqual(ref.runs.slice(0, 2).map((r) => r.obj));
  });

  it('refuses a big picture put in many times, which .rtf and .odt files hold each time', () => {
    const picture = { kind: 'picture', src: `data:image/png;base64,${'A'.repeat(200_000)}`, w: 10, h: 10 };
    const put = (n: number) => checkedOwn({ runs: Array.from({ length: n }, () => ({ text: OBJ, obj: 0 })), paras: [{}], objects: { 0: picture } });
    expect(put(90)).toBeNull();
    expect(put(1)?.objects[0]).toEqual(picture);
  });

  it('gives each place its own figure, those inside it too', () => {
    const table = emptyTable(1, 1, 10);
    table.rows[0][0] = { runs: [{ text: OBJ, obj: 5 }] };
    const got = checkedOwn({ runs: [{ text: OBJ + OBJ, obj: 0, bold: true }], paras: [{}], objects: { 0: { kind: 'table', table }, 5: { kind: 'math', tex: 'x' } } })!;
    expect(got.runs.map((r) => [r.text, r.bold])).toEqual([[OBJ, true], [OBJ, true]]);
    const [a, b] = got.runs.map((r) => r.obj!);
    expect(a).not.toBe(b);
    const inner = [a, b].map((id) => (got.objects[id] as Extract<DocObject, { kind: 'table' }>).table.rows[0][0].runs[0].obj!);
    expect(inner[0]).not.toBe(inner[1]);
    for (const id of inner) expect(got.objects[id]).toEqual({ kind: 'math', tex: 'x' });
    expect(Object.keys(got.objects)).toHaveLength(4);
    expect(got.objects[inner[0]]).not.toBe(got.objects[inner[1]]);
  });

  it('leaves a figure out of a table\'s title and notes, which hold words only, so it is not taken for another one', () => {
    const table = { ...emptyTable(1, 1, 10), title: [{ text: 'Rate ' }, { text: OBJ, obj: 1 }] as TextRun[], notes: [{ text: OBJ, obj: 1 }, { text: 'At 25 °C' }] as TextRun[] };
    const got = checkedOwn({ runs: [{ text: OBJ, obj: 3 }], paras: [{}], objects: { 1: { kind: 'math', tex: 'k' }, 3: { kind: 'table', table } } })!;
    const t = got.objects[3] as Extract<DocObject, { kind: 'table' }>;
    expect(t.table.title).toEqual([{ text: 'Rate ' }]);
    expect(t.table.notes).toEqual([{ text: 'At 25 °C' }]);
  });
});
