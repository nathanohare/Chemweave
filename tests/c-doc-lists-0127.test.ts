// @vitest-environment jsdom
//
// Pasting from Excel: its HTML keeps the looks of the cells in a style sheet, by class (Microsoft, "Microsoft Office HTML and XML
// Reference", Excel: .xl24 and the like). The HTML here is typed for the test, in that shape.
import { describe, expect, it } from 'vitest';
import { parseHtmlTable } from '../src/io/table-clip';
import { htmlToRich } from '../src/text/html';
import { tablesIn } from '../src/ui/doc-mode';

const page = (css: string, body: string): string => `<html><head><meta name=ProgId content=Excel.Sheet><style>\n<!--table\n\t{mso-displayed-decimal-separator:"\\.";}\n${css}\n-->\n</style></head><body>${body}</body></html>`;
const CSS = `td {color:black; font-weight:400; vertical-align:bottom;}
.xl65 {font-weight:700;} .xl66 {color:red; font-style:italic;} .xl67 {color:white; background:navy; mso-pattern:black none;}
.font5 {vertical-align:sub;} td.xl68 {text-decoration:line-through;} p.MsoNormal {font-size:11.0pt; font-weight:700;}
@media print { .xl65 {font-style:italic;} }`;
const cells = (row: string): unknown[] => parseHtmlTable(page(CSS, `<table><tr>${row}</tr></table>`))![0].map((c) => c.runs);

describe('a table pasted from Excel', () => {
  it('keeps what its style sheet says of its cells', () => {
    expect(cells('<td class=xl65>Run</td><td class=xl66>failed</td><td class=xl68>12</td><td>7</td>')).toEqual([
      [{ text: 'Run', bold: true }], [{ text: 'failed', italic: true, color: expect.stringMatching(/^#ff0000$/i) }], [{ text: '12', strike: true }], [{ text: '7' }]]);
    expect(cells('<td>H<font class="font5">2</font>O</td><td class=xl65 style="font-weight:400">a</td>')).toEqual([[{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }], [{ text: 'a' }]]);
  });
  it('shows white text of a filled cell in the text’s own color, as the fill is not pasted', () => {
    expect(cells('<td class=xl67>Yield</td>')).toEqual([[{ text: 'Yield' }]]);
  });
  it('keeps it in a table pasted into a document, which is read on its own', () => {
    expect(tablesIn(page(CSS, '<table><tr><td class=xl65>Run</td></tr></table>')).map((t) => parseHtmlTable(t)![0][0].runs)).toEqual([[{ text: 'Run', bold: true }]]);
  });
  it('reads the rules after an @import, and leaves out the size and font, which plain cells have too', () => {
    expect(htmlToRich(page('@import url("a.css"); .xl70 {font-weight:700; font-size:20.0pt; display:none;}', '<span class=xl70>Run</span>'))!.runs).toEqual([{ text: 'Run', bold: true }]);
  });
  it('reads a page that is not from Excel as before: a Word list keeps its own level', () => {
    const css = '<style>p.Bulleted {mso-list:l0 level1 lfo1; font-weight:700;}</style>';
    expect(htmlToRich(`${css}<p class=Bulleted style='mso-list:none'>Text</p>`)).toMatchObject({ runs: [{ text: 'Text' }] });
    expect(htmlToRich(`${css}<p class=Bulleted>Text</p>`)!.runs).toEqual([{ text: 'Text' }]);
  });
});
