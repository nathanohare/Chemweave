// @vitest-environment jsdom
//
// Small faults a sweep of the SI Project's code found (coordinators #2568): text marks, the Trash, NMR reports, molfiles,
// drawings, hand-edited files and messages.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { formatChemistry, plainWhereFormatted } from '../src/si/format';
import { parseMarkup, writeMarkup } from '../src/si/markup';
import { molfileProblems, planField } from '../src/si/live-si';
import { nmrSentence } from '../src/si/blocks';
import { bracketsFor } from '../src/si/cdxml-brackets';
import { xlsxRows } from '../src/si/ms-reports';
import { couplings } from '../src/si/nmr';
import { withoutUncertainties } from '../src/chem/nmr/j-label';
import { addManuscriptFile, manuscriptFiles } from '../src/si/ms-check';
import { xrayDrawing } from '../src/si/xray';
import { readCif } from '../src/chem/cif';
import { mentionRanges } from '../src/si/flag-threads';
import { allWarnings } from '../src/si/checks';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json } from '../src/si/project';

const text = (runs: { text: string }[]): string => runs.map((r) => r.text).join('');
const project = async (): Promise<SiProject> => SiProject.create(new MemoryFolder('example'), 'Example SI');
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('SI text', () => {
  const leave = { words: new Set(['d6-dmso', 'dmso-d6']) };
  it('leaves d6-DMSO as typed where it is a word to leave alone, as it does DMSO-d6', () => {
    for (const t of ['DMSO-d6', 'd6-DMSO']) {
      expect(formatChemistry([{ text: t }], leave), t).toEqual([{ text: t }]);
      expect(formatChemistry([{ text: t }]).length, t).toBeGreaterThan(1);
    }
    expect(formatChemistry([{ text: 'd4-acetic acid' }], { words: new Set(['d4-acetic acid']) })).toEqual([{ text: 'd4-acetic acid' }]);
    expect(plainWhereFormatted('d₆-DMSO', leave)).toBe('d₆-DMSO');
  });
  it('keeps an empty @{} or @struct{} what it is', () => {
    for (const t of ['see @{} here', 'see @struct{} here', 'see @{c-1} here']) expect(writeMarkup(parseMarkup(t)), t).toBe(t);
  });
  it('keeps typed text that looks like a figure after an alignment and a space', () => {
    const p = [{ runs: [{ text: '  !figure{f-1}' }], align: 'center' as const }];
    const back = parseMarkup(writeMarkup(p));
    expect(back[0]).not.toHaveProperty('figure');
    expect(text(back[0].runs)).toBe('  !figure{f-1}');
  });
});

describe('NMR reports', () => {
  it('raise the 1 of a decoupled 13C{1H} in a heading made for them', () => {
    const runs = nmrSentence({ nucleus: '13C{1H}', text: 'δ 170.5, 21.0' }, {} as never);
    expect(text(runs)).toMatch(/^13C\{1H\} NMR δ 170\.5/);
    expect(runs.filter((r) => r.valign === 'super').map((r) => r.text)).toEqual(['13', '1']);
  });
  it('read two equal couplings joined by "and", each with its Hz', () => {
    expect(withoutUncertainties('J = 7.1 Hz and 7.1 Hz')).toBe('J = 7.1, 7.1 Hz');
    // (not two before the J: they are read as before)
    expect(withoutUncertainties('7.40 (ddd, 9.0 Hz and 4.0 Hz, J = 1.5 Hz, 1H)')).toBe('7.40 (ddd, 9.0 Hz and 4.0 Hz, J = 1.5 Hz, 1H)');
    expect(couplings('4.12 (dd, J = 8.0 Hz and 7.1 Hz, 1H)').map((c) => c.value)).toEqual([8, 7.1]);
  });
});

describe('A molfile set for a compound', () => {
  it('that sets reports with the same text keeps each with its id, or its label', async () => {
    const t = '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).';
    for (const [send, want] of [
      [[{ id: 'r-1', label: 'minor' }, { id: 'r-2' }], [['r-1', 'minor'], ['r-2', 'minor']]],
      [[{}, { label: 'major' }], [['r-2', 'minor'], ['r-1', 'major']]],
    ] as const) {
      const p = await project(), s = await p.addSection('data', 'Data'), c = await p.addCompound(s.id, undefined, 'example');
      await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: 'major', text: t }, { id: 'r-2', nucleus: '1H', label: 'minor', text: t }]);
      const plan = planField({ p, ids: p.idReport() }, { compound: c.id, field: 'nmr', replace: true, value: send.map((x) => ({ nucleus: '1H', text: t, ...x })) });
      await plan.write!();
      expect((valuesOf(c).nmr as { id: string; label: string }[]).map((r) => [r.id, r.label])).toEqual(want);
    }
  });
  it('has two atoms on one spot where their coordinates are the same number written two ways', () => {
    const mol = (x: string) => ['', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', `${x}    0.0000    0.0000 C   0  0`, '  1  2  1  0', 'M  END'].join('\n');
    expect(molfileProblems(mol('   -0.0000')).join()).toContain('on the same spot');
    expect(molfileProblems(mol('    1.5000')).join()).not.toContain('on the same spot');
  });
});

describe('A ChemDraw file with a bracket that names no drawing', () => {
  it('takes no drawing that has no name either', () => {
    const root = new DOMParser().parseFromString('<CDXML><page><fragment id="1"><n id="2"/></fragment><bracketedgroup BracketedObjectIDs="2"><bracketattachment/></bracketedgroup><graphic GraphicType="Line"/></page></CDXML>', 'application/xml').documentElement;
    expect(bracketsFor([...root.getElementsByTagName('fragment')], root).map((e) => e.tagName)).toEqual(['bracketedgroup']);
  });
});

describe('A spreadsheet of peaks with no cell addresses', () => {
  it('is read in a time that grows with its size', () => {
    const book = (n: number) => zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${`<row>${'<c><v>1</v></c>'.repeat(n)}</row>`.repeat(4)}</sheetData></worksheet>`),
    });
    expect(xlsxRows(book(5))[0][0]).toEqual(['1', '1', '1', '1', '1']);
    const s = performance.now(); xlsxRows(book(16000)); // (Excel's most columns, 16,384)
    expect(performance.now() - s).toBeLessThan(1000);
  });
});

describe('Files of an SI project', () => {
  it('keep a manuscript whose name starts with a dot in the list', async () => {
    const p = await project();
    expect(await addManuscriptFile(p, '.draft.docx', strToU8('x'))).toBe('draft.docx');
    expect(await addManuscriptFile(p, '.docx', strToU8('x'))).toBe('file.docx');
    expect((await manuscriptFiles(p)).sort()).toEqual(['draft.docx', 'file.docx']);
  });
  it('read an empty label gap or fade of a crystal picture as not set, not as 0', () => {
    const block = readCif(readFileSync(join(__dirname, 'crystal', 'test-acid.cif'), 'utf8'))[0];
    const viewOf = (stored: Json) => { const got = xrayDrawing(block, stored, 400); if ('error' in got) throw new Error(got.error); return got.spec.view; };
    for (const bad of [null, '', false]) {
      const view = viewOf({ label_gap: bad, fade: bad }), unset = viewOf({});
      expect([view.labelGap, view.fade], String(bad)).toEqual([unset.labelGap, unset.fade]);
    }
    expect(viewOf({ label_gap: 0, fade: 0.5 })).toMatchObject({ labelGap: 0, fade: 0.5 });
  });
  it('restore a figure under another ID where General Information uses its ID by now', async () => {
    const p = await project(), s = await p.addSection('text', 'Notes');
    const id = await p.addTextFigure(s, png, '.png');
    await p.writeSectionText(s, `!figure{${id}} Example`);
    await p.deleteTextObject(s, 'figure', id);
    const other = await p.addTextFigure('general', png, '.png');
    const front = JSON.parse(new TextDecoder().decode((await p.folder.readBytes('front/front.json'))!)) as { figures: Record<string, unknown> };
    front.figures[id] = front.figures[other];
    await p.folder.writeText('front/front.json', JSON.stringify(front));
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    const back = /!figure\{([^}]*)\}/.exec(await p.readSectionText(p.sections.find((x) => x.id === s.id)!))![1];
    expect(back).not.toBe(id);
  });
});

describe('A mention after a letter that is longer in small letters', () => {
  it('is marked where it stands', () => {
    expect(mentionRanges('@İrem Example and @Jane Doe', ['İrem Example', 'Jane Doe'])).toEqual([[0, 13], [18, 27]]);
  });
});

describe('Messages of the Warnings page', () => {
  it('say that a broad singlet is one', async () => {
    const p = await project(), s = await p.addSection('data', 'Synthesis'), c = await p.addCompound(s.id, undefined, 'x');
    c.data.fields = [{ key: 'nmr' }];
    // (water in CDCl3 at 1.56 ppm. Source: Fulmer, G. R. et al. Organometallics 2010, 29, 2176, Table 1)
    c.data.values = { nmr: [{ id: 'r1', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 1.56 (br s, 2H)' }] };
    const said = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message).join();
    expect(said).toContain('δ 1.56 (br s) is where');
  });
});
