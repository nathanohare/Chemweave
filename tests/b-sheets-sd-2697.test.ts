// @vitest-environment jsdom
//
// Chemistry in sheets, the library and the command line: a plate's lowercase rows and corner label, the enantiomeric excess template
// near 50:50, a report kept twice, charges on brackets written other ways, a long name in the command line's SD files, and a
// workbook's links read one after another.

import { describe, expect, it } from 'vitest';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { parseSdf } from '../src/io/sheet-files';
import { sdFile } from '../src/cli/ops';
import { ionLabel, isStateLabel } from '../src/chem/polymer';
import { Doc } from '../src/model';
import { emptyLibrary } from '../src/library/library';
import { addStructures, polymersToMark } from '../src/ui/compound-library';
import { measuredReports } from '../src/library/saved-reports';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { Workbook } from '../src/sheet/workbook';

/** A 2 × 3 plate from row 2 on, its title above and a corner label, with 90% typed in its second row. */
const plate = (rows: string[], corner: string, title = 'Yield (%) in each well') => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Type', () => {
    s.setInput(0, 0, title); s.setInput(1, 0, corner);
    for (const c of [1, 2, 3]) s.setInput(1, c, String(c));
    rows.forEach((l, r) => s.setInput(2 + r, 0, l));
    s.typeInput(3, 2, '90%');
  });
  return s.value(3, 2);
};

describe('a yield typed as 90% in a plate', () => {
  it('whose rows are lowercase letters', () => expect(plate(['a', 'b'], '')).toBe(90));
  it('with a label in its corner', () => { for (const x of ['Plate 1', 'Row', 'Plate (A)']) expect(plate(['A', 'B'], x), x).toBe(90); });
  it('stays 0.9 where the title or the corner names another unit, or two', () => {
    expect(plate(['A', 'B'], '', 'Conditions')).toBe(0.9);
    expect(plate(['A', 'B'], 'Loading (mg)')).toBe(0.9);
    expect(plate(['A', 'B'], '', 'Yield (%) at 5 (mM)')).toBe(0.9);
  });
});

describe('the enantiomeric excess template', () => {
  const ee = (a: number, b: number) => { const wb = SHEET_TEMPLATES.find((t) => t.id === 'ee-areas')!.make('header'), s = wb.sheets[0]; wb.edit('Type', () => { s.setInput(1, 1, String(a)); s.setInput(1, 2, String(b)); }); return s.value(1, 5); };
  // no source needed: arithmetic, 100·|a − b|/(a + b) to the one decimal place shown
  it('names no major peak where the excess shown is 0.0', () => { for (const [a, b] of [[50.0001, 50], [50, 50.0001], [50, 50]]) expect(ee(a, b), `${a}:${b}`).toBe('neither'); });
  it('names it from 0.1 on', () => { expect(ee(50.1, 49.9)).toBe('first'); expect(ee(49.9, 50.1)).toBe('second'); });
});

describe('a measured report kept with both of two entries of one compound', () => {
  it('is listed once', () => {
    const lib = addStructures(emptyLibrary(), [{ molfile: '', smiles: 'CCO', formula: '', mw: 0, label: '1' }], '', 1).lib;
    const one = lib.compounds[0], report = (text: string, saved: number) => ({ id: `s${saved}`, kind: 'measured', text, saved }) as never;
    const twice = { ...lib, compounds: [{ ...one, spectra: [report('same', 1), report('older', 2)] }, { ...one, id: 'other', spectra: [report('same', 3)] }] };
    expect(measuredReports({ now: twice, unreadWhy: '' }, 'CCO')).toEqual(['same', 'older']);
  });
});

describe('a bracket\'s charge', () => {
  it('written sign first, circled or raised is a charge', () => { for (const t of ['+2', '−2', '-1', '⊕', '⊖', '²⁺', '⁺', '²⁻', '•⁺', '+2•']) expect([ionLabel(t), isStateLabel(t)], t).toEqual([true, false]); });
  it('is no polymer\'s in the Compound Library', () => {
    const c = (repeat: string) => ({ id: repeat, molfile: '', drawing: { shapes: [{ kind: 'bracket', repeat }] } }) as never;
    expect(polymersToMark({ ...emptyLibrary(), compounds: ['n', '2+', '+2', '²⁺', '‡', '3'].map(c) }).map((x) => x.id)).toEqual(['n']);
  });
  it('a count, a range or a letter is none', () => { for (const t of ['n', '2', '²', '10-20', '10–20', '+n', '']) expect(ionLabel(t), t).toBe(false); });
});

describe('a name of more than 80 characters in an SD file from the command line', () => {
  const long = `2-${'(4-methylphenyl)methyl-'.repeat(4)}ethanol`;
  const ethane = () => { const d = new Doc(); d.edit('Draw', () => d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id, 1)); return d; };
  it('is whole in an item of its own', async () => {
    const w = await sdFile([{ name: long, doc: ethane(), record: true }, { name: 'ethane', doc: ethane(), record: true, fields: '> <Full Name>\nmine' }] as never);
    const records = parseSdf(w.data as string);
    expect(records.map((r) => r.title)).toEqual([long, 'ethane']);
    expect(records[1].data).toEqual([['Full Name', 'mine']]);
  });
});

describe('a workbook with a link of its own in each of very many cells', () => {
  it('has its links read one after another', async () => {
    const wb = new Workbook(), s = wb.sheets[0];
    wb.build(() => { for (let i = 0; i < 300; i++) { s.setInput(i, 0, `a${i}`); s.setLink(i, 0, `https://example.com/${i}`); } });
    const bytes = await writeXlsx(wb, {} as never);
    // (a list of all the elements of a name costs more for each the longer it is, in the command line's page)
    const lists = Document.prototype.getElementsByTagNameNS;
    let asked = 0;
    Document.prototype.getElementsByTagNameNS = function (this: Document, ns: string | null, name: string) { if (name === 'Relationship') asked++; return lists.call(this, ns as string, name); } as typeof lists;
    try {
      const { book } = await readXlsx(bytes);
      expect([0, 7, 299].map((r) => book.sheets[0].cell(r, 0)?.link)).toEqual([0, 7, 299].map((r) => `https://example.com/${r}`));
    } finally { Document.prototype.getElementsByTagNameNS = lists; }
    expect(asked).toBe(0);
  });
});
