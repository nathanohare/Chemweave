// @vitest-environment jsdom
//
// Excel files of the older list (coordinators #2993): a number format an .xls file writes out itself, whose code is
// also one of Excel's built-in ones. The files are built here record by record as [MS-XLS] lays them out (FORMAT, XF,
// NUMBER); no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeXlsx } from '../src/io/xlsx';
import { writeCfb } from '../src/io/cfb';

const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
const utf16 = (t: string) => [...t].flatMap((c) => u16(c.charCodeAt(0)));
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, xf: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(xf), ...f64(v)]);
const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
/** A FORMAT record: the number this file gives the code, and the code itself (BIFF8 text, two bytes a character). */
const FORMAT = (id: number, code: string) => rec(0x041e, [...u16(id), ...u16(code.length), 1, ...utf16(code)]);
/** An XF record pointing at a number format; the rest is the plain look. */
const XF = (fmt: number) => rec(0x00e0, [...u16(0), ...u16(fmt), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u16(0)]);

const DOLLARS = '"$"#,##0.00_);("$"#,##0.00)';

function one(globals: number[], sheet: number[]): Uint8Array {
  const head = (at: number) => [...BOF(5), ...BOUNDSHEET(at, 'Data'), ...globals, ...EOF];
  const at = head(0).length;
  return writeCfb([['Workbook', Uint8Array.from([head(at), [...BOF(0x10), ...sheet, ...EOF]].flat())]]);
}

describe('A number format an .xls file writes out itself', () => {
  it('is saved as written, not as the built-in number whose currency is the reader\u2019s own', () => {
    // the file gives the dollar code a number of its own (164) and also uses built-in 7, whose code it leaves unsaid
    const xfs = [...XF(164), ...XF(7)];
    const { book } = readXls(one([...FORMAT(164, DOLLARS), ...xfs], [...NUMBER(0, 0, 0, 12), ...NUMBER(1, 0, 1, 13)]));
    expect(book.sheet.styleAt(0, 0)?.numFmt).toBe(DOLLARS);
    return writeXlsx(book, deps).then((file) => {
      const styles = strFromU8(unzipSync(file)['xl/styles.xml']);
      expect(styles).toContain('formatCode="&quot;$&quot;#,##0.00_);(&quot;$&quot;#,##0.00)"');
      expect(styles).not.toMatch(/<xf[^>]*numFmtId="7"/);
    });
  });

  it('says nothing of a built-in number where no cell uses the format written out', async () => {
    const { book } = readXls(one([...FORMAT(164, DOLLARS), ...FORMAT(165, 'm/d/yyyy'), ...XF(7), ...XF(14)], [...NUMBER(0, 0, 0, 12), ...NUMBER(1, 0, 1, 45000)]));
    const styles = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/styles.xml']);
    expect(styles).toMatch(/<xf[^>]*numFmtId="7"/);
    expect(styles).toMatch(/<xf[^>]*numFmtId="14"/);
    expect(styles).not.toContain('formatCode=');
  });

  it('keeps a date code of its own out of the built-in numbers too', async () => {
    const { book } = readXls(one([...FORMAT(165, 'm/d/yyyy'), ...XF(165)], [...NUMBER(0, 0, 0, 45000)]));
    const styles = strFromU8(unzipSync(await writeXlsx(book, deps))['xl/styles.xml']);
    expect(styles).toContain('formatCode="m/d/yyyy"');
    expect(styles).not.toMatch(/<xf[^>]*numFmtId="14"/);
  });
});
