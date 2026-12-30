// Word, OpenDocument, RTF, PowerPoint and old Word files nested very deep: tables in table cells,
// content controls in content controls, sections in table cells, groups in groups, fields in
// fields. Each reader must return or refuse with a plain Error, within its budget, on a 1 MB stack
// (tests/hostile-input.ts runs it in a worker). The files are built round one string
// (tests/hostile-office-files.ts); nothing here was made by another program.
import { describe, expect, it } from 'vitest';
import { hostileProblems, runHostile, type Variant } from './hostile-input';

const ENTRY = 'tests/hostile-office-files.ts';
const P = '<w:p><w:r><w:t>x</w:t></w:r></w:p>';
const wTbl = (inner: string) => `<w:tbl><w:tr><w:tc>${inner}${P}</w:tc></w:tr></w:tbl>`;
const wSdt = (inner: string) => `<w:sdt><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const nest = (n: number, wrap: (inner: string) => string, core: string) => { let s = core; for (let i = 0; i < n; i++) s = wrap(s); return s; };

const oCell = (inner: string) => `<table:table><table:table-row><table:table-cell>${inner}<text:p>x</text:p></table:table-cell></table:table-row></table:table>`;
const oSection = (inner: string) => `<text:section text:name="s">${inner}</text:section>`;
const oList = (inner: string) => `<text:list><text:list-item>${inner}<text:p>x</text:p></text:list-item></text:list>`;
const oSpan = (inner: string) => `<text:span>${inner}</text:span>`;

// (130,000 elements side by side: more than a function call's arguments may number on a 1 MB stack, so a list of them spread into a call overflows it)
const WIDE = '<w:bookmarkEnd w:id="1"/>'.repeat(130_000);
const wAlt = (inner: string) => `<mc:AlternateContent><mc:Fallback>${inner}</mc:Fallback></mc:AlternateContent>`;
const mD = (inner: string) => `<m:d><m:e>${inner}</m:e></m:d>`;
const mF = (inner: string) => `<m:f><m:num>${inner}</m:num><m:den><m:r><m:t>1</m:t></m:r></m:den></m:f>`;
const MR = '<m:r><m:t>x</m:t></m:r>';
const wMath = (inner: string) => `<w:p><m:oMath>${inner}</m:oMath></w:p>`;
const slideMath = (inner: string) => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="t"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12700" cy="12700"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a14:m><m:oMathPara><m:oMath>${inner}</m:oMath></m:oMathPara></a14:m></a:p></p:txBody></p:sp>`;

const grp = (inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;
const SP = '<p:sp><p:nvSpPr><p:cNvPr id="3" name="t"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12700" cy="12700"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>x</a:t></a:r></a:p></p:txBody></p:sp>';

/**
 * A reader of tests/hostile-office-files.ts, its good sample, its deep files by name, those that
 * jsdom's parser and the reader take seconds over (`slow`: 2,400 to 4,900 levels, under the most a
 * part is read with, or 130,000 things side by side), the part its file's text is (named when one is refused), and what its refusal
 * starts with when that isn't the part's own message (`refusal`).
 */
interface Case { fn: string; sample: string; deep: Record<string, string>; slow?: Record<string, string>; part?: string; refusal?: string }
// (each at most about 1,000 levels deep, past where the readers' own caps start, so jsdom's XML parser, which
// takes time growing with the square of the depth, parses it in a fraction of a second; and one past the most
// levels a part is read with, MAX_PART_NESTING, 5,000, which is refused before it is parsed)
const CASES: Case[] = [
  {
    fn: 'docxBody', sample: wTbl(P), part: 'word/document.xml',
    deep: {
      'tables in table cells, 300 deep': nest(300, wTbl, P),
      'content controls in a table cell, 490 deep': wTbl(nest(490, wSdt, P)),
      'content controls in the body, 495 deep': nest(495, wSdt, P),
      'content controls round a run, 495 deep': `<w:p>${nest(495, wSdt, '<w:r><w:t>x</w:t></w:r>')}</w:p>`,
      'content controls round rows, 495 deep': `<w:tbl>${nest(495, wSdt, `<w:tr><w:tc>${P}</w:tc></w:tr>`)}</w:tbl>`,
      'hyperlinks in hyperlinks, 990 deep': `<w:p>${nest(990, (i) => `<w:hyperlink w:anchor="a">${i}</w:hyperlink>`, '<w:r><w:t>x</w:t></w:r>')}</w:p>`,
      'insertions in insertions, 990 deep': `<w:p>${nest(990, (i) => `<w:ins w:id="1" w:author="Researcher">${i}</w:ins>`, '<w:r><w:t>x</w:t></w:r>')}</w:p>`,
      'custom XML in custom XML, 990 deep': nest(990, (i) => `<w:customXml>${i}</w:customXml>`, P),
      'text boxes in text boxes, 160 deep': nest(160, (i) => `<w:p><w:r><w:pict><v:shape><v:textbox><w:txbxContent>${i}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`, P),
      'tables in table cells, 1,700 deep (refused)': nest(1_700, wTbl, P),
      'choices of a run in choices, 990 deep': `<w:p><w:r>${nest(990, wAlt, '<w:t>x</w:t>')}</w:r></w:p>`,
      'choices of a run, text beside each, 990 deep': `<w:p><w:r>${nest(990, (i) => wAlt(`<w:t>x</w:t>${i}`), '<w:t>x</w:t>')}</w:r></w:p>`,
      'brackets in an equation, 490 deep': wMath(nest(490, mD, MR)),
      'fractions in an equation, 330 deep': wMath(nest(330, mF, MR)),
    },
    slow: {
      '130,000 things in a content control round rows': `<w:tbl><w:sdt><w:sdtContent>${WIDE}<w:tr><w:tc>${P}</w:tc></w:tr></w:sdtContent></w:sdt></w:tbl>`,
      '130,000 things in custom XML round rows': `<w:tbl><w:customXml>${WIDE}<w:tr><w:tc>${P}</w:tc></w:tr></w:customXml></w:tbl>`,
      '130,000 things in a content control in a first cell': `<w:tbl><w:tr><w:tc><w:sdt><w:sdtContent>${WIDE}${P}</w:sdtContent></w:sdt></w:tc></w:tr></w:tbl>`,
      'choices of a run in choices, 2,400 deep': `<w:p><w:r>${nest(2_400, wAlt, '<w:t>x</w:t>')}</w:r></w:p>`,
      'fractions in an equation, 2,400 deep': wMath(nest(2_400, mF, MR)),
      'content controls in the body, 2,400 deep': nest(2_400, wSdt, P),
    },
  },
  ...(['siSourceDocxBody', 'siImportDocxBody'] as const).map((fn): Case => ({
    fn, sample: wTbl(P), refusal: 'example.docx',
    deep: {
      'content controls in the body, 495 deep': nest(495, wSdt, P),
      'custom XML in custom XML, 990 deep': nest(990, (i) => `<w:customXml>${i}</w:customXml>`, P),
      'tables in table cells, 300 deep': nest(300, wTbl, P),
      'tables in table cells, 1,700 deep (refused)': nest(1_700, wTbl, P),
    },
    slow: {
      'content controls in the body, 2,400 deep': nest(2_400, wSdt, P),
      'content controls round a run, 2,400 deep': `<w:p>${nest(2_400, wSdt, '<w:r><w:t>x</w:t></w:r>')}</w:p>`,
    },
  })),
  {
    fn: 'docxHeader', sample: wTbl(P),
    deep: {
      'tables in table cells in a header, 300 deep': nest(300, wTbl, P),
      'content controls in a header, 495 deep': nest(495, wSdt, P),
    },
  },
  {
    fn: 'odtHeader', sample: oCell('<text:p>x</text:p>'),
    deep: {
      'tables in table cells in a header, 330 deep': nest(330, oCell, '<text:p>x</text:p>'),
      'lists in lists in a header, 495 deep': nest(495, oList, '<text:p>x</text:p>'),
      'frames in frames in a header, 330 deep': `<text:p>${nest(330, (i) => `<draw:frame text:anchor-type="as-char"><draw:text-box><text:p>${i}</text:p></draw:text-box></draw:frame>`, 'x')}</text:p>`,
    },
  },
  {
    fn: 'odtBody', sample: oCell('<text:p>x</text:p>'), part: 'content.xml',
    deep: {
      'sections in table cells, 245 deep': nest(245, (i) => oCell(oSection(i)), '<text:p>x</text:p>'),
      'tables in table cells, 330 deep': nest(330, oCell, '<text:p>x</text:p>'),
      'sections in sections, 990 deep': nest(990, oSection, '<text:p>x</text:p>'),
      'lists in lists, 495 deep': nest(495, oList, '<text:p>x</text:p>'),
      'spans in spans, 990 deep': `<text:p>${nest(990, oSpan, 'x')}</text:p>`,
      'frames in frames, 330 deep': `<text:p>${nest(330, (i) => `<draw:frame><draw:text-box><text:p>${i}</text:p></draw:text-box></draw:frame>`, 'x')}</text:p>`,
      'notes in notes, 245 deep': `<text:p>${nest(245, (i) => `<text:note text:note-class="footnote"><text:note-body><text:p>${i}</text:p></text:note-body></text:note>`, 'x')}</text:p>`,
      'sections in table cells, 3,000 deep (refused)': nest(3_000, (i) => oCell(oSection(i)), '<text:p>x</text:p>'),
    },
    slow: {
      'sections in sections, 4,900 deep': nest(4_900, oSection, '<text:p>x</text:p>'),
    },
  },
  {
    fn: 'rtfText', sample: '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 x\\par}',
    deep: {
      'groups in groups, 50,000 deep': `{\\rtf1\\ansi ${'{'.repeat(50_000)}x${'}'.repeat(50_000)}\\par}`,
      'fields in fields, 10,000 deep': `{\\rtf1\\ansi ${'{\\field{\\*\\fldinst HYPERLINK "#a"}{\\fldrslt '.repeat(10_000)}x${'}}'.repeat(10_000)}\\par}`,
      'shapes in shapes, 10,000 deep': `{\\rtf1\\ansi ${'{\\shp{\\*\\shpinst{\\shptxt '.repeat(10_000)}x${'}}}'.repeat(10_000)}\\par}`,
      'footnotes in footnotes, 10,000 deep': `{\\rtf1\\ansi ${'{\\footnote '.repeat(10_000)}x${'}'.repeat(10_000)}\\par}`,
      'tables in table cells, 10,000 deep': `{\\rtf1\\ansi ${Array.from({ length: 10_000 }, (_, i) => `\\pard\\intbl\\itap${i + 1} x\\nestcell`).join('')}\\row\\par}`,
    },
  },
  {
    fn: 'pptxShapes', sample: grp(SP), part: 'ppt/slides/slide1.xml',
    deep: {
      'groups in groups, 990 deep': nest(990, (i) => `<p:grpSp>${i}</p:grpSp>`, SP), 'groups in groups, 5,100 deep (refused)': nest(5_100, grp, SP),
      'brackets in an equation, 490 deep': slideMath(nest(490, mD, MR)),
      'fractions in an equation, 330 deep': slideMath(nest(330, mF, MR)),
    },
    slow: {
      'groups in groups, 4,900 deep': nest(4_900, (i) => `<p:grpSp>${i}</p:grpSp>`, SP),
      'brackets in an equation, 2,400 deep': slideMath(nest(2_400, mD, MR)),
    },
  },
  {
    fn: 'docText', sample: '\x13 HYPERLINK "#a" \x14x\x15',
    deep: { 'fields in fields, 10,000 deep': '\x13 HYPERLINK "#a" \x14'.repeat(10_000) + 'x' + '\x15'.repeat(10_000) },
  },
];

describe('Office files nested very deep', () => {
  const want = (c: Case, name: string) => (!name.endsWith('(refused)') ? 'ok'
    : c.refusal ? `refused: “${c.refusal}” cannot be read: it has parts nested more than 5,000 levels deep.`
    : `refused: ${c.part} cannot be read: it has parts nested more than 5,000 levels deep.`);
  for (const c of CASES) {
    it(`${c.fn} reads the sample and survives deep nesting`, async () => {
      const variants: Variant[] = [{ name: 'the sample', text: c.sample }, ...Object.entries(c.deep).map(([name, text]) => ({ name, text }))];
      // (each takes well under a second here, most of it in jsdom's XML parser; the budget leaves room for a
      // machine busy with other tests)
      const outcomes = await runHostile(ENTRY, c.fn, variants, 4_000);
      expect(hostileProblems(outcomes)).toEqual([]);
      // read within the most levels; refused, with its own message, past them
      expect(outcomes.map((o) => `${o.name}: ${o.result.replace(/^ok: nothing read$/, 'ok')}`)).toEqual(variants.map((v) => `${v.name}: ${want(c, v.name)}`));
    }, 120_000);
    if (!c.slow) continue;
    it(`${c.fn} survives files it takes seconds over: nesting 2,400 to 4,900 levels deep, or very wide`, async () => {
      const variants: Variant[] = [{ name: 'the sample', text: c.sample }, ...Object.entries(c.slow!).map(([name, text]) => ({ name, text }))];
      // (jsdom's parser alone takes seconds over each, growing with the square of the depth: the budget only catches a hang)
      const outcomes = await runHostile(ENTRY, c.fn, variants, 30_000);
      expect(hostileProblems(outcomes)).toEqual([]);
      expect(outcomes.map((o) => `${o.name}: ${o.result.replace(/^ok: nothing read$/, 'ok')}`)).toEqual(variants.map((v) => `${v.name}: ok`));
    }, 300_000);
  }
});
