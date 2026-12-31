// @vitest-environment jsdom
//
// A formula of an OpenDocument spreadsheet that is no array formula takes one value where a block of cells stands
// for one: the cell in its own row or column (OpenDocument 1.3, Part 4: OpenFormula, 3.3 "Non-Scalar Evaluation",
// implicit intersection). One with table:number-matrix-rows-spanned is worked out as an array.
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readOds } from '../src/io/ods';

const NS = ['office', 'table', 'text', 'style'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ');
/** A sheet with 1, 2 and 4 in A1:A3 and these formulas in row 2, from column C. */
function open(formulas: string[], names = '', attrs = '') {
  const f = (x: string): string => `<table:table-cell table:formula="of:=${x.replace(/</g, '&lt;')}" ${attrs} office:value-type="float" office:value="0"/>`;
  const row = (v: number, more = ''): string => `<table:table-row><table:table-cell office:value-type="float" office:value="${v}"/><table:table-cell/>${more}</table:table-row>`;
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="S">${row(1)}${row(2, formulas.map(f).join(''))}${row(4)}</table:table>${names}</office:spreadsheet></office:body></office:document-content>`;
  const { book } = readOds(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) }));
  book.recalc();
  return formulas.map((_, i) => [book.sheets[0].value(1, i + 2), book.sheets[0].value(2, i + 2) ?? null]);
}

describe('a formula of an OpenDocument spreadsheet over a block of cells', () => {
  it('takes the cell of its own row where it takes one value, as LibreOffice does', () => {
    const names = '<table:named-expressions><table:named-range table:name="data" table:base-cell-address="$S.$A$1" table:cell-range-address="$S.$A$1:.$A$3"/></table:named-expressions>';
    expect(open(['[.A1:.A3]*2', 'SUM([.A1:.A3]*2)', 'data*2', 'SUM([.A1:.A3])', 'SUMPRODUCT([.A1:.A3]*2)'], names)).toEqual([[4, null], [4, null], [4, null], [7, null], [14, null]]);
  });
  it('is worked out as an array in the arguments LibreOffice gives arrays, an IF in them too (coordinators #2937)', () => {
    // (A1:A3 is 1, 2, 4 and the formulas are in row 2; what each gives follows from OpenDocument 1.3, Part 4, 6.14 and 6.16, and LibreOffice 26.8.3 gave the like)
    for (const [f, want] of [['SUM(FILTER([.A1:.A3];[.A1:.A3]>1))', 6], ['SUM(COM.MICROSOFT.FILTER([.A1:.A3];([.A1:.A3]>1)*([.A1:.A3]<4)))', 2], ['COM.MICROSOFT.XLOOKUP(1;([.A1:.A3]>2)*([.A1:.A3]<5);[.A1:.A3])', 4], ['COM.MICROSOFT.XMATCH(1;([.A1:.A3]=4)*1)', 3],
      ['MATCH(1;([.A1:.A3]=4)*1;0)', 3], ['VLOOKUP(8;[.A1:.A3]*2;1;0)', 8], ['SUMPRODUCT(IF([.A1:.A3]>1;[.A1:.A3];0))', 6], ['SUMPRODUCT(ROUND(IF([.A1:.A3]>1;[.A1:.A3];0);0)*2)', 12], ['SUM(IF([.A1:.A3]>1;[.A1:.A3]*2;0))', 4], ['LOOKUP(2;1/([.A1:.A3]>1);[.A1:.A3])', 4]] as const)
      expect(open([f])[0][0], f).toBe(want);
  });
  it('is still worked out as an array where the file says so', () => {
    expect(open(['SUM([.A1:.A3]*2)'], '', 'table:number-matrix-columns-spanned="1" table:number-matrix-rows-spanned="1"')).toEqual([[14, null]]);
  });
});
