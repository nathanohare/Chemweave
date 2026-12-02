// @vitest-environment jsdom
//
// Word files (coordinators #224): an isotope's mass or a charge's number set in superscript by
// hand inside Word's Chemical Formula style stays raised; tracked changes inside an equation are
// kept as the equation before them (deleted) and after them (inserted); a blank header or footer
// in a later section is written, so Word doesn't show the one before's. Word files are built here
// in code, the way Word writes them (simulated, not made in Word).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { changeSection } from '../src/document/sections';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { parseRev } from '../src/document/revisions';
import type { ParaStyle, TextRun } from '../src/model';

const deps: DocxDeps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

/** A Word file of this body, with a Chemical Formula character style. */
function wordFile(body: string): Uint8Array {
  const styles = `<?xml version="1.0"?><w:styles ${W}><w:style w:type="character" w:customStyle="1" w:styleId="ChemicalFormula"><w:name w:val="Chemical Formula"/></w:style></w:styles>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rS" Type="${R}styles" Target="styles.xml"/></Relationships>`),
    'word/styles.xml': strToU8(styles),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  });
}

const parts = (bytes: Uint8Array): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(unzipSync(bytes))) if (/\.(xml|rels)$/.test(k)) out[k] = strFromU8(v);
  return out;
};

const formulaRun = (text: string, pos?: 'superscript' | 'subscript') => `<w:r><w:rPr><w:rStyle w:val="ChemicalFormula"/>${pos ? `<w:vertAlign w:val="${pos}"/>` : ''}</w:rPr><w:t>${text}</w:t></w:r>`;
const look = (runs: TextRun[]) => runs.filter((r) => r.text !== '\n').map((r) => [r.text, !!r.formula, r.sup ? 'sup' : r.sub ? 'sub' : 'base']);

describe('superscripts set by hand in Chemical Formula style', () => {
  it('stay raised: an isotope\'s mass, and a charge\'s number', async () => {
    // ¹³CO₂ and Fe²⁺: Word's runs as typed with the style, the raised digits set in superscript
    const { doc } = await readDocx(wordFile(`<w:p>${formulaRun('13', 'superscript')}${formulaRun('CO')}${formulaRun('2', 'subscript')}<w:r><w:t xml:space="preserve"> and </w:t></w:r>${formulaRun('Fe')}${formulaRun('2+', 'superscript')}</w:p>`));
    expect(look(doc.runs)).toEqual([['13', true, 'sup'], ['CO2', true, 'base'], [' and ', false, 'base'], ['Fe', true, 'base'], ['2+', true, 'sup']]);
  });

  it('are taken off where the style puts the text there anyway, so a formula saved here comes back as one', async () => {
    const d = newDocument();
    const s = d.styles.Normal;
    const runs: TextRun[] = [{ ...runStyleOf(s), text: 'CH3COO- ions', formula: true }];
    const t: DocText = { ...d, runs, paras: [{ ...paraFromStyle(s, {}) } as ParaStyle] };
    const { doc } = await readDocx(await writeDocx(t, deps));
    expect(look(doc.runs)).toEqual([['CH3COO- ions', true, 'base']]);
  });
});

describe('tracked changes inside an equation', () => {
  // x = 1 changed to x = 2 with Track Changes on: Word marks each changed math run
  const del = '<w:del w:id="1" w:author="Researcher" w:date="2026-01-05T10:00:00Z"/>', ins = '<w:ins w:id="2" w:author="Researcher" w:date="2026-01-05T10:00:00Z"/>';
  const eq = `<w:p><m:oMath><m:r><m:t>x=</m:t></m:r><m:r><w:rPr>${del}</w:rPr><m:t>1</m:t></m:r><m:r><w:rPr>${ins}</w:rPr><m:t>2</m:t></m:r></m:oMath></w:p>`;

  it('are kept as the equation before them, deleted, and after them, inserted', async () => {
    const { doc } = await readDocx(wordFile(eq));
    const maths = doc.runs.filter((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'math');
    expect(maths.map((r) => [(doc.objects[r.obj!] as { tex: string }).tex, parseRev(r.rev)?.kind, parseRev(r.rev)?.author])).toEqual([['x=1', 'del', 'Researcher'], ['x=2', 'ins', 'Researcher']]);
  });

  it('are saved as Word marks them, and read back the same', async () => {
    const { doc } = await readDocx(wordFile(eq));
    const out = await writeDocx(doc, deps);
    const xml = parts(out)['word/document.xml'];
    expect(xml).toMatch(/<m:r>(<m:rPr>.*?<\/m:rPr>)?<w:rPr><w:del [^>]*w:author="Researcher"/);
    expect(xml).toMatch(/<m:r>(<m:rPr>.*?<\/m:rPr>)?<w:rPr><w:ins [^>]*w:author="Researcher"/);
    const { doc: back } = await readDocx(out);
    const maths = back.runs.filter((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'math');
    expect(maths.map((r) => [(back.objects[r.obj!] as { tex: string }).tex, parseRev(r.rev)?.kind])).toEqual([['x=1', 'del'], ['x=2', 'ins']]);
  });
});

describe('a blank header in a later section', () => {
  it('is written, so Word doesn\'t show the section before\'s', async () => {
    const d = newDocument();
    const s = d.styles.Normal;
    let t: DocText = { ...d, runs: [{ ...runStyleOf(s), text: 'one\ntwo' }], paras: [{ ...paraFromStyle(s, {}) }, { ...paraFromStyle(s, {}), section: { kind: 'nextPage' } }] as ParaStyle[] };
    t = { ...t, hf: { ...t.hf, header: ['Front matter', '', ''] } };
    t = changeSection(t, 1, { hf: { ...t.hf, header: ['', '', ''] } });
    const out = await writeDocx(t, deps);
    const p = parts(out);
    const sects = p['word/document.xml'].match(/<w:sectPr>.*?<\/w:sectPr>/g)!;
    expect(sects).toHaveLength(2);
    const ref = /<w:headerReference w:type="default" r:id="([^"]+)"\/>/.exec(sects[1]);
    expect(ref).not.toBeNull();
    const { doc } = await readDocx(out);
    const { sectionsOf } = await import('../src/document/sections');
    const secs = sectionsOf(doc);
    expect(secs[0].hf.header[0]).toBe('Front matter');
    expect(secs[1].hf.header).toEqual(['', '', '']);
  });
});

describe('a later section on a page of another size', () => {
  it('measures a table\'s width in percent against its own page, not the first section\'s', async () => {
    // section 1: Letter, 1 in margins (468 pt of text); section 2: Letter landscape (648 pt of
    // text), with a table as wide as the text (tcW in fiftieths of a percent, 17.18.107)
    const cell = (text: string) => `<w:tc><w:tcPr><w:tcW w:w="2500" w:type="pct"/></w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const mar = '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
    const body = `<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/>${mar}</w:sectPr></w:pPr><w:r><w:t>Portrait</w:t></w:r></w:p>` +
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tr>${cell('a')}${cell('b')}</w:tr></w:tbl><w:p/>`;
    const file = wordFile(body).slice();
    const files = unzipSync(file);
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>', `<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>${mar}</w:sectPr></w:body>`));
    const { doc } = await readDocx(zipSync(files));
    const tables = Object.values(doc.objects).filter((o) => o.kind === 'table') as { kind: 'table'; table: { cols: number[] } }[];
    expect(tables).toHaveLength(1);
    expect(tables[0].table.cols.reduce((a, b) => a + b, 0)).toBeCloseTo(648, 0);
    expect(doc.page.w).toBe(612);
  });
});
