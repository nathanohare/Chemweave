// @vitest-environment node
// SI Project, review of the SI core (medium findings): reference import, SI import of NMR
// headers, PDF pages and spectra, peak-report labels, Live Preview typing, merging an import
// into a compound, and Use SI Value. Everything is built in the test; the only chemistry is the
// residual solvent signals of CDCl3 (Fulmer, G. R. et al., Organometallics 2010, 29, 2176–2179:
// ¹H 7.26, ¹³C 77.16) and the textbook reference of flash chromatography.

import { describe, expect, it } from 'vitest';
import { parseReference } from '../src/si/si-import-refs';
import * as I from '../src/si/si-import';
import { findId, typeFromText } from '../src/si/si-import-spectra';
import { nmrSentence } from '../src/si/blocks';
import { applyToRaw } from '../src/si/preview-edit';
import { parseMarkup, CITE, MENTION } from '../src/si/markup';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import * as Rd from '../src/si/si-import-read';
import * as A from '../src/si/si-import-apply';
import { PdfPages } from '../src/si/si-import-pdf';
import { DocBuilder } from '../src/io/doc-build';
import { checkAgainstSi, useSiValue, type SiData, type SiView } from '../src/si/manuscript';
import type { SiTarget } from '../src/si/compile-doc';
import type { DocText } from '../src/document/document';

describe('Reference import: surnames', () => {
  it('a long accented name that is no author is read quickly', () => {
    // (each took seconds before: a name could be split into parts in a great many ways)
    const t0 = performance.now();
    // (about a second and a half before, doubling with every two more letters; well under a millisecond now)
    parseReference('W. C. ' + 'Ā'.repeat(34) + '1');
    expect(performance.now() - t0).toBeLessThan(300);
  });

  it('a long run of initials that is no author is read quickly', () => {
    const t0 = performance.now();
    // (about half a second for 22 initials before, eight seconds for 26; each two more doubled it)
    parseReference('A. '.repeat(26) + '1');
    expect(performance.now() - t0).toBeLessThan(300);
  });

  it('ordinary surnames are read as before', () => {
    // Still, W. C.; Kahn, M.; Mitra, A. J. Org. Chem. 1978, 43, 2923–2925 (flash chromatography)
    const r = parseReference('Still, W. C.; Kahn, M.; Mitra, A. Rapid Chromatographic Technique for Preparative Separations with Moderate Resolution. J. Org. Chem. 1978, 43, 2923–2925.');
    expect(r.authors).toEqual(['Still, W. C.', 'Kahn, M.', 'Mitra, A.']);
    expect([r.journal, r.year, r.volume, r.pages]).toEqual(['J. Org. Chem.', '1978', '43', '2923–2925']);
    // (made-up names: a hyphen, an apostrophe, a capital inside, Latin Extended-A letters, a particle, two words)
    const s = parseReference("Smith-Jones, A.; O'Neil, B.; McAdam, C.; Łąkowski, D.; van der Berg, E.; Garcia Lopez, F. A Title. Org. Lett. 2001, 3, 101–103.");
    expect(s.authors).toEqual(['Smith-Jones, A.', "O'Neil, B.", 'McAdam, C.', 'Łąkowski, D.', 'van der Berg, E.', 'Garcia Lopez, F.']);
    const f = parseReference('A. Smith-Jones, B. Łąkowski and C. McAdam, Org. Lett., 2001, 3, 101.');
    expect(f.authors).toEqual(['Smith-Jones, A.', 'Łąkowski, B.', 'McAdam, C.']);
  });
});

describe('SI import: NMR headers typed with superscript digits', () => {
  it('"¹H NMR" and "¹³C NMR" are peak reports with their nuclei', () => {
    const text = '¹H NMR (400 MHz, CDCl₃) δ 7.26 (s, 1H). ¹³C NMR (101 MHz, CDCl₃) δ 77.16.';
    expect(I.isData(text)).toBe(true);
    const c = I.newCompound('2a', 'x');
    I.parseData(text, c);
    expect(c.unrecognised).toEqual([]);
    expect((c.values.nmr as { nucleus: string }[]).map((r) => r.nucleus)).toEqual(['1H', '13C']);
    expect(I.nucleusOf('¹⁹F{¹H} NMR (376 MHz, CDCl₃)')).toBe('19F');
  });

  it('a spectrum header names its type', () => {
    expect(typeFromText('2a — ¹³C NMR (101 MHz, CDCl₃)')).toBe('13C');
    expect(typeFromText('¹H NMR of 2a')).toBe('1H');
  });
});

describe('Spectra import: the compound a header names', () => {
  it('a figure number is not a compound ID', () => {
    expect(findId('Figure S1. ¹H NMR spectrum of 5', ['S1', '5', '1'])).toBe('5');
    expect(findId('Fig. 3: 13C NMR of 2a', ['3', '2a'])).toBe('2a');
  });

  it('nor is the mass number of a spaced "1 H NMR"', () => {
    expect(findId('1 H NMR (400 MHz, CDCl3) of 5', ['1', '5'])).toBe('5');
    expect(findId('13 C{1H} NMR of 5', ['13', '5'])).toBe('5');
    expect(findId('2a — 1H NMR', ['2a', '1'])).toBe('2a');       // (as before)
  });
});

describe('Peak report with a label', () => {
  it('keeps the mentions and citations in its text', () => {
    const report = { nucleus: '1H', label: 'major isomer', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), as for @{c1} @cite{r1}.' };
    for (const helpers of [false, true]) {
      const runs = nmrSentence(report, { facts: null, helpers });
      expect(runs.map((r) => r.ref).filter(Boolean)).toEqual([MENTION + 'c1', CITE + 'r1']);
      expect(runs.map((r) => r.text).join('')).toContain('CDCl3, major isomer)');
    }
  });

  it('goes after a citation or mention that ends the header\'s parentheses', () => {
    const runs = nmrSentence({ nucleus: '1H', label: 'A', text: '1H NMR (CDCl3, @cite{r1}) δ 7.26 (s, 1H).' }, { facts: null, helpers: false });
    const shown = runs.map((r) => r.ref ? '[' + r.ref + ']' : r.text).join('');
    expect(shown).toContain(`CDCl3, [${CITE}r1], A)`);
  });

  it('with no parentheses after the header the label goes in its own', () => {
    const runs = nmrSentence({ nucleus: '1H', label: 'minor', text: '1H NMR δ 7.26 (s, 1H) @{c1}.' }, { facts: null, helpers: false });
    expect(runs.filter((r) => r.ref).length).toBe(1);
    expect(runs.map((r) => r.text).join('')).toContain('NMR (minor) δ');
  });
});

describe('Live Preview: typing at the start of a heading or captioned object', () => {
  it('goes after its marker', () => {
    expect(applyToRaw('Intro\n# General', 'Intro\nGeneral', 6, 6, 'Note: ', true)).toBe('Intro\n# Note: General');
    expect(applyToRaw('Intro\n!figure{f1} Caption', 'Intro\nCaption', 6, 6, 'A ', true)).toBe('Intro\n!figure{f1} A Caption');
  });

  it('a paragraph mark typed there makes a paragraph before it, the heading kept', () => {
    expect(applyToRaw('Intro\n# General', 'Intro\nGeneral', 6, 6, '\n', true)).toBe('Intro\n\n# General');
    expect(applyToRaw('Intro\n# General', 'Intro\nGeneral', 6, 6, 'New\nMore ', true)).toBe('Intro\nNew\n# More General');
    expect(applyToRaw('# Heading', 'Heading', 0, 0, '\n', true)).toBe('\n# Heading');
  });
});

describe('Live Preview: taking out italic text', () => {
  it('takes its markers out too, leaving nothing bold', () => {
    const out = applyToRaw('The *quick* fox', 'The quick fox', 4, 9, '', true)!;
    expect(out).toBe('The  fox');
    expect(parseMarkup(out)[0].runs.some((r) => r.bold)).toBe(false);
  });

  it('joins two italic words when the space between goes', () => {
    const out = applyToRaw('*a* *b*', 'a b', 1, 2, '', true)!;
    expect(out).toBe('*ab*');
    expect(parseMarkup(out)[0].runs).toEqual([{ text: 'ab', italic: true }]);
  });

  it('text typed over an italic word and the plain one after it is plain', () => {
    const out = applyToRaw('x *y* z', 'x y z', 2, 5, 'Q', true)!;
    expect(parseMarkup(out)[0].runs.some((r) => r.bold)).toBe(false);
    expect(parseMarkup(out)[0].runs.map((r) => r.text).join('')).toBe('x Q');
  });
});

describe('Import SI into an existing compound', () => {
  it('keeps its HRMS reports and their print setting when Found is empty', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder('P')), 'P');
    const data = await p.addSection('data', 'Products');
    await p.setIdTable(data.id, ['5a']);
    const mine = await p.addCompound(data.id, undefined, 'My name');
    await p.addField(mine, { key: 'hrms' });
    await p.addHrmsReport(mine, 'report.csv', new TextEncoder().encode('m/z,Abund\n'));
    await p.setHrmsPrint(mine, true);
    // [M+H]+ of C8H10O (4-methylanisole): 122.0732 (monoisotopic mass, PubChem) + 1.0073 (a proton)
    const paras = [Rd.newPara(Rd.mergeRuns(parseMarkup('**4-Methylanisole (5a).** Colorless oil (49.5 mg, 81%). HRMS (ESI) m/z: [M+H]+ calcd for C8H11O 123.0804; found 123.0806.')[0].runs))];
    await A.applyPlan(p, I.analyse(paras), 'si.pdf', { sectionId: data.id });
    const hrms = valuesOf(mine).hrms as Json;
    expect(hrms.found).toBe('123.0806');
    expect(hrms.reports).toEqual([{ file: 'report.csv', kind: 'file' }]);
    expect(hrms.print_reports).toBe(true);
  });
});

/** A one-page PDF turned by /Rotate 90 (a landscape page), with two lines of text upright as the page is shown. */
function rotatedPdf(): Uint8Array {
  // (user space turned a quarter turn the other way: on the shown page x runs along user y, and y down along user x)
  const lines = ['All reactions were carried out under an atmosphere of nitrogen in dried glassware.', 'Solvents were dried by passing them through columns of activated alumina.'];
  const content = lines.map((t, i) => `BT /F1 11 Tf 0 1 -1 0 ${100 + 14 * i} 72 Tm (${t}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate 90 /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

describe('PDF pages turned with /Rotate', () => {
  it('are read as shown: their text upright, their size turned', async () => {
    const pdf = (await PdfPages.open(rotatedPdf()))!;
    try {
      expect(await pdf.size(1)).toEqual([792, 612]);
      const spans = await pdf.spans(1);
      expect(spans.map((s) => s.text).join(' ')).toContain('atmosphere of nitrogen');
      // (on the page as shown: the first line 100 pt down, starting 72 pt from the left)
      const first = spans.find((s) => s.text.includes('All reactions'))!;
      expect(first.x0).toBeCloseTo(72, 0);
      expect(first.y1).toBeGreaterThan(95);
      expect(first.y1).toBeLessThan(105);
    } finally { pdf.close(); }
  }, 30_000);

  it('give their text to the SI import', async () => {
    const read = await Rd.readSiPdf('turned.pdf', rotatedPdf());
    expect(read.error).toBe('');
    expect(read.paras.map((p) => Rd.paraText(p)).join(' ')).toContain('activated alumina');
  }, 30_000);
});

describe('Use SI Value with a value in brackets', () => {
  const target = (key: string, label: string): SiTarget => ({ key, kind: 'compound', label, caption: '', mark: '' });
  const view = (data: Record<string, SiData>, labels: Record<string, string>): SiView =>
    ({ title: 'SI', targets: Object.entries(labels).map(([k, l]) => target(k, l)), pages: new Map(), data: new Map(Object.entries(data)) });
  const cell = (text: string, look = {}) => ({ runs: text ? [{ text, ...look }] : [] });
  function table(rows: [string, string][]): DocText {
    const b = new DocBuilder();
    b.text('Table 1. Scope', {});
    b.endPara({});
    b.table({ kind: 'table', table: { cols: [60, 60, 60], head: 1, rows: [[cell('Entry'), cell('Product'), cell('yield (%)')], ...rows.map(([id, v], i) => [cell(String(i + 1)), cell(id, { bold: true }), cell(v)])] } }, {});
    return b.finish({});
  }
  const use = (cellText: string, si: string): string | null => {
    const t = table([['2a', cellText]]);
    const f = checkAgainstSi(t, view({ k2a: { yield: si } }, { k2a: '2a' })).find((x) => x.what === 'yield');
    if (!f) return 'no finding';
    const fixed = useSiValue(t, f);
    if (!fixed) return null;
    const o = Object.values(fixed.objects).find((x) => x.kind === 'table') as Extract<DocText['objects'][number], { kind: 'table' }>;
    return o.table.rows[1][2].runs.map((r) => r.text).join('');
  };

  it('never puts the SI\'s yield in place of the scale', () => {
    expect(use('quant. (1 mmol)', '82')).toBeNull();
    // (a scale alone in the brackets is not read as a yield that differs either)
    expect(use('n.d. (0.5 mmol)', '82')).toBe('no finding');
  });

  it('still puts it in place of a yield with a footnote letter, but not of a mass', () => {
    expect(use('85a', '82')).toBe('82a');
    expect(use('85 b', '82')).toBe('82 b');
    expect(use('85 mg', '82')).toBeNull();
  });

  it('still puts it in place of a yield in brackets', () => {
    expect(use('quant. (90%)', '85')).toBe('quant. (85%)');
  });
});
