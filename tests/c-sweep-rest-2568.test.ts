// @vitest-environment jsdom
//
// What the reviews of the second sweep of the SI Project's code left (coordinators #2568): manuscript names, NMR headings,
// couplings, yields, mentions, the dictionary and the Trash. Every text here is made up for the test.
import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { checkAgainstSi, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import { withoutUncertainties } from '../src/chem/nmr/j-label';
import { nmrSentence } from '../src/si/blocks';
import { leaveWords } from '../src/si/compile-doc';
import { mentionRanges, mentionsIn } from '../src/si/flag-threads';
import { MemoryFolder } from '../src/si/folder';
import { formatChemistry } from '../src/si/format';
import { addManuscriptFile } from '../src/si/ms-check';
import { SiProject } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';

const project = async (): Promise<SiProject> => SiProject.create(new MemoryFolder('example'), 'Example SI');
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('A manuscript file whose name starts with a dot', () => {
  it('keeps its extension where nothing else is left of the name', async () => {
    const p = await project();
    expect(await addManuscriptFile(p, '..docx', strToU8('x'))).toBe('file.docx');
    expect(await addManuscriptFile(p, '~$.docx', strToU8('x'))).toBe('file (2).docx');
    expect(await addManuscriptFile(p, '.draft.docx', strToU8('x'))).toBe('draft.docx');
    // (nor does it take the place of another file that has the name it is kept under)
    expect(await addManuscriptFile(p, '..docx', strToU8('y'), true)).toBe('file (3).docx');
    expect(await addManuscriptFile(p, 'draft.docx', strToU8('y'), true)).toBe('draft.docx');
  });
});

describe('NMR reports', () => {
  it('raise every mass number of 13C{1H, 19F} in a heading made for them', () => {
    const raised = (nucleus: string) => nmrSentence({ nucleus, text: 'δ 170.5, 21.0' }, {} as never).filter((r) => r.valign === 'super').map((r) => r.text);
    expect(raised('13C{1H, 19F}')).toEqual(['13', '1', '19']);
    expect(raised('13C{ 1H }')).toEqual(['13', '1']);
    expect(raised('13C{7Li}')).toEqual(['13', '7']);
    expect(raised('13C')).toEqual(['13']);
    // (a frequency is no nucleus)
    expect(raised('13C{1H, 500MHz}')).toEqual(['13', '1']);
  });
  it('read couplings joined by "AND", or with more spaces after the Hz', () => {
    expect(withoutUncertainties('J = 7.1 Hz AND 2.0 Hz')).toBe('J = 7.1, 2.0 Hz');
    expect(withoutUncertainties('J = 7.1 Hz,  and 2.0 Hz')).toBe('J = 7.1, 2.0 Hz');
    expect(withoutUncertainties('J = 7.1 Hz AND    2.0 Hz')).toBe('J = 7.1, 2.0 Hz');
  });
});

describe('Yields in a manuscript', () => {
  const noted = (said: string, si: string): string[] => {
    const b = new DocBuilder(); b.text('The reaction gave ', {}); b.text('2a', { bold: true }); b.text(said, {}); b.endPara({});
    const view = { title: 'T', targets: [{ key: 'k2a', kind: 'compound', label: '2a', caption: '' }], pages: new Map(), data: new Map([['k2a', { yield: si }]]) } as unknown as SiView;
    return checkAgainstSi(b.finish({}), view).filter((f) => f.what === 'yield').map((f) => f.manuscript);
  };
  it('are the isolated one also after a note in brackets, and not a byproduct\'s', () => {
    expect([noted(' in 95% NMR yield (CH2Br2 as standard) (85% isolated).', '85'), noted(' in 95% NMR yield (CH2Br2 as standard) (85% isolated).', '80')]).toEqual([[], ['85%']]);
    expect(noted(' in 95% NMR yield and isolated 10% byproduct.', '85')).toEqual([]);
    expect(noted(' in 95% NMR yield (along with the dimer) and isolated 10% dimer.', '85')).toEqual([]);
    for (const other of ['isolated 10% of the dimer', 'isolated 10% of a minor by-product', 'isolated 10% minor byproduct', '10% isolated by-product', 'isolated 10% starting material']) {
      expect(noted(` in 95% NMR yield (CH2Br2 as standard) and ${other}.`, '85'), other).toEqual([]);
      expect(noted(` in 95% NMR yield, ${other}.`, '85'), other).toEqual([]);
    }
    expect(noted(' in 95% NMR yield and isolated 85% after removal of byproducts.', '80')).toEqual(['85%']);
    expect(noted(' in 95% NMR yield, isolated 85% of the product.', '80')).toEqual(['85%']);
    expect(noted(' in 95% 13C NMR yield, 85% isolated yield.', '80')).toEqual(['85%']);
  });
});

describe('Names and words', () => {
  it('a mention is found whichever way its İ is typed', () => {
    const dotted = 'i\u0307rem Researcher';
    expect(mentionRanges(`see @${dotted} now`, ['İrem Researcher'])).toEqual([[4, 5 + dotted.length]]);
    expect(mentionRanges('see @İrem Researcher now', [dotted])).toEqual([[4, 20]]);
    expect(mentionsIn(`@${dotted}`, ['İrem Researcher', 'Jane Doe'])).toEqual(['İrem Researcher']);
    expect(mentionRanges('@Jan and @Janet', ['Jan'])).toEqual([[0, 4]]);
    // (the longest name that fits, however its letters are typed; and never past the text's end)
    expect(mentionRanges('@İAİB X', ['i\u0307ai\u0307b', 'İAİB X'])).toEqual([[0, 7]]);
    expect(mentionRanges('@İx', ['i\u0307x'])).toEqual([[0, 3]]);
    // (a very long name is given up at its first letter that differs)
    const from = performance.now();
    mentionRanges('@İ' + 'a'.repeat(100000) + 'c', ['i\u0307' + 'a'.repeat(100000) + 'b']);
    expect(performance.now() - from).toBeLessThan(1000);
  });
  it('a word of the dictionary with a non-breaking hyphen or an en dash is left as typed', async () => {
    const p = await project();
    await p.folder.writeText('dictionary.txt', 'DMSO\u2011d6\nd8–toluene\n');
    const words = await leaveWords(p);
    for (const t of ['DMSO-d6', 'DMSO\u2011d6', 'd8-toluene']) expect(formatChemistry([{ text: t }], { words }), t).toEqual([{ text: t }]);
  });
});

describe('Files of an SI project', () => {
  it('a figure is restored under another ID where its ID is in use with spaces around it', async () => {
    const p = await project(), s = await p.addSection('text', 'Notes'), other = await p.addSection('text', 'More');
    const id = await p.addTextFigure(s, png, '.png');
    await p.writeSectionText(s, `!figure{${id}} Example`);
    await p.deleteTextObject(s, 'figure', id);
    await p.writeSectionText(other, `!figure{ ${id} } Another`);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(/!figure\{([^}]*)\}/.exec(await p.readSectionText(p.sections.find((x) => x.id === s.id)!))![1]).not.toBe(id);
  });
});
