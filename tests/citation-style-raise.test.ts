// Issue #521: changing the citation style moved citations in the body between superscript and the
// line, but left those in table cells, footnotes, text boxes and headers as they were.
// (ACS numbers its citations in superscript and Elsevier's numbered style puts them in square
// brackets on the line: ACS Style Guide, ch. 14; Elsevier Guide for Authors, References.)

import { describe, expect, it } from 'vitest';
import { docHolder } from '../src/ui/ref-holders';
import { newDocument, type DocText } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import type { TextRun } from '../src/model';

const cite = (obj: number): TextRun => ({ text: '1', obj, sup: true });
function doc(): DocText {
  const t = newDocument();
  return {
    ...t,
    citeStyle: 'acs',
    runs: [{ text: 'Body' }, cite(1), { text: 'x', obj: 2 }, { text: 'n', obj: 3 }, { text: 'b', obj: 4 }, { text: '\nAfter' }],
    objects: {
      1: { kind: 'cite', refs: ['a'] },
      2: { kind: 'table', table: { cols: [50], rows: [[{ runs: [{ text: 'Cell' }, cite(5)] }]], head: 0, lines: 'acs' } },
      3: { kind: 'note', runs: [{ text: 'Note' }, cite(6)] },
      4: { kind: 'textbox', runs: [{ text: 'Box' }, cite(7)], w: 100, float: { x: 0, y: 0, wrap: 'square' } } as never,
      5: { kind: 'cite', refs: ['a'] }, 6: { kind: 'cite', refs: ['a'] }, 7: { kind: 'cite', refs: ['a'] }, 8: { kind: 'cite', refs: ['a'] }, 9: { kind: 'cite', refs: ['a'] },
    },
    hf: { ...t.hf, bodies: { header: { runs: [{ text: 'Head' }, cite(8)] } } },
    paras: [{}, { section: { kind: 'nextPage', hf: { ...t.hf, bodies: { footer: { runs: [cite(9)] } } } } }],
    references: [],
  } as DocText;
}

describe('#521: Citation Style moves every citation between superscript and the line', () => {
  it('puts citations in table cells, notes, text boxes and headers on the line for a bracketed style', () => {
    const file = { t: doc(), ed: { update(t: DocText) { file.t = t; } } } as unknown as DocFile & { t: DocText };
    const h = docHolder('k', 'A.docx', file, () => {});
    h.setStyle('elsevier', {});
    const t = file.t;
    const sups = (runs: TextRun[]) => runs.filter((r) => r.obj !== undefined && t.objects[r.obj]?.kind === 'cite').map((r) => !!r.sup);
    const o = t.objects as Record<number, { table?: { rows: { runs: TextRun[] }[][] }; runs?: TextRun[] }>;
    expect(sups(t.runs)).toEqual([false]);
    expect(sups(o[2].table!.rows[0][0].runs)).toEqual([false]);
    expect(sups(o[3].runs!)).toEqual([false]);
    expect(sups(o[4].runs!)).toEqual([false]);
    expect(sups(t.hf.bodies!.header!.runs)).toEqual([false]);
    // (a later section's own footer too)
    expect(sups(t.paras[1].section!.hf!.bodies!.footer!.runs)).toEqual([false]);
    // and back up for ACS
    h.setStyle('acs', {});
    const u = file.t;
    const o2 = u.objects as typeof o;
    expect(o2[2].table!.rows[0][0].runs[1].sup).toBe(true);
    expect(o2[3].runs![1].sup).toBe(true);
    expect(u.hf.bodies!.header!.runs[1].sup).toBe(true);
  });
});
