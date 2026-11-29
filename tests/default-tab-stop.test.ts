// @vitest-environment jsdom
//
// A document's default tab stops (Word's Paragraph ▸ Tabs ▸ Default tab stops; settings.xml's
// w:defaultTabStop, in twentieths of a point, ECMA-376 part 1, 17.15.1.25): read from a Word file,
// used to lay out tabs after a paragraph's own stops (on the page, in print and PDF, and on the
// ruler), changed by hand in the Tabs window, and saved back. 1 in = 72 pt; 1 cm = 72 / 2.54 pt.

import { afterEach, describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { defaultTabOf, newDocument, paraFromStyle, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { layoutText, DEFAULT_TAB, type Glyphs, type LaidLine } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { editTabs, editTabStops } from '../src/ui/tabs-dialog';
import { rulerGeometryOf } from '../src/ui/ruler';
import type { TextRun } from '../src/model';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { tocLines } from '../src/document/toc';
import { listLines } from '../src/document/index-toa';
import { styleOf } from '../src/document/document';

const NSS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
const measure = (t: string, s: number, _f: string, style: string) => arialWidth(t, s, /bold/.test(style));
const CM = 72 / 2.54;

function wordFile(body: string, settings?: string): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${settings ? `<Relationship Id="rIdS" Type="${R}settings" Target="settings.xml"/>` : ''}</Relationships>`),
  };
  if (settings) files['word/settings.xml'] = u8(`<?xml version="1.0"?><w:settings ${NSS}>${settings}</w:settings>`);
  return zipSync(files);
}
const P = '<w:p><w:r><w:t>a</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>b</w:t></w:r></w:p>';
const settingsOut = async (t: DocText) => strFromU8(unzipSync(await writeDocx(t, deps))['word/settings.xml']);

function docOf(runs: TextRun[], extra: Partial<DocText> = {}): DocText {
  const d = newDocument();
  return { ...d, runs, paras: [paraFromStyle(d.styles.Normal, {})], ...extra };
}
/** How far the text after the first tab starts from the line's start. */
const afterTab = (l: LaidLine) => {
  const tab = l.pieces.find((g: Glyphs) => g.tab)!;
  const next = l.pieces.find((g: Glyphs) => g.start > tab.start && !g.tab && g.text.trim())!;
  return next.x - l.pieces[0].x;
};

describe('default tab stops in layout', () => {
  it('a tab goes to the next multiple of the default tab stop', () => {
    const f = { runs: [{ text: '\tb' }], justify: 'left' as const, boxes: true, wrap: 400 };
    expect(afterTab(layoutText(f, 10, measure).lines[0])).toBeCloseTo(36, 5);
    expect(afterTab(layoutText({ ...f, defaultTab: 1.25 * CM }, 10, measure).lines[0])).toBeCloseTo(1.25 * CM, 5);
    // text before the tab: on to the next multiple after it
    const wide = { ...f, runs: [{ text: 'abcdefghijkl\tb' }], defaultTab: 18 };
    const w = arialWidth('abcdefghijkl', 10, false);
    expect(afterTab(layoutText(wide, 10, measure).lines[0])).toBeCloseTo((Math.floor(w / 18) + 1) * 18, 5);
  });

  it('a document is laid out with its own default tab stops, and Undo puts them back in one step', () => {
    const f = new DocFile(docOf([{ font: 'Arial', size: 11, text: '\tb' }]));
    const first = () => f.layout().text.lines[0];
    expect(afterTab(first())).toBeCloseTo(36, 5);
    f.ed.update({ ...f.t, defaultTab: 72 }, 'tabs');
    expect(afterTab(first())).toBeCloseTo(72, 5);
    f.ed.undo();
    expect(f.t.defaultTab).toBeUndefined();
    expect(afterTab(first())).toBeCloseTo(36, 5);
  });

  it('the ruler shows the document\'s default tab stops', () => {
    const f = new DocFile(docOf([{ font: 'Arial', size: 11, text: 'x' }], { defaultTab: 1.25 * CM }));
    const g = rulerGeometryOf(f, { toScreen: (x: number, y: number) => ({ x, y }), zoom: 1 });
    expect(g?.defaultTab).toBeCloseTo(1.25 * CM, 6);
    expect(defaultTabOf(newDocument())).toBe(DEFAULT_TAB);
  });
});

describe('default tab stops in Word files', () => {
  it('reads w:defaultTabStop into the document, and saves it back unchanged', async () => {
    // 709 twentieths of a point: 35.45 pt, 1.25 cm as Word rounds it
    const { doc } = await readDocx(wordFile(P, '<w:defaultTabStop w:val="709"/>'));
    expect(doc.defaultTab).toBeCloseTo(709 / 20, 6);
    expect(await settingsOut(doc)).toContain('<w:defaultTabStop w:val="709"/>');
    const again = (await readDocx(await writeDocx(doc, deps))).doc;
    expect(again.defaultTab).toBeCloseTo(709 / 20, 6);
  });

  it('Word\'s 0.5 in, or none, leaves the document\'s unset, and is written as 720', async () => {
    expect((await readDocx(wordFile(P, '<w:defaultTabStop w:val="720"/>'))).doc.defaultTab).toBeUndefined();
    expect((await readDocx(wordFile(P))).doc.defaultTab).toBeUndefined();
    expect(await settingsOut(newDocument())).toContain('<w:defaultTabStop w:val="720"/>');
  });

  it('opens a Word file saved by an earlier version (its settings in that order) with its default tab stops', async () => {
    const settings = '<w:zoom w:percent="100"/><w:defaultTabStop w:val="567"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>';
    const { doc } = await readDocx(wordFile(P, settings));
    expect(doc.defaultTab).toBeCloseTo(567 / 20, 6);
    expect(await settingsOut(doc)).toContain('<w:defaultTabStop w:val="567"/>');
  });

  it('saves one set by hand, and lays the file\'s out where Word puts it', async () => {
    expect(await settingsOut({ ...newDocument(), defaultTab: 1.25 * CM })).toContain('<w:defaultTabStop w:val="709"/>');
    const { doc } = await readDocx(wordFile(P, '<w:defaultTabStop w:val="1440"/>'));
    expect(doc.defaultTab).toBe(72);
    const f = new DocFile(doc);
    const l = f.layout().text.lines[0];
    expect(afterTab(l)).toBeCloseTo(72, 5);
  });
});

describe('default tab stops in RTF and OpenDocument files', () => {
  // RTF: \\deftabN, the default tab width in twips, 720 when not given (RTF 1.5 specification,
  // Document Formatting Properties: https://techshelps.github.io/MSDN/SPECS/newrtf/documentformattingproperties.htm)
  it('RTF: reads \\deftab and writes it back', async () => {
    const rtf = '{\\rtf1\\ansi\\deff0\\deftab709 a\\tab b\\par}';
    const { doc } = readRtf(u8(rtf));
    expect(doc.defaultTab).toBeCloseTo(709 / 20, 6);
    const out = strFromU8(await writeRtf(doc));
    expect(out).toContain('\\deftab709');
    expect(readRtf(await writeRtf({ ...newDocument(), defaultTab: 72 })).doc.defaultTab).toBe(72);
    // 720 (and none) is Word's 0.5 in: not set, and not written
    expect(readRtf(u8('{\\rtf1\\ansi\\deftab720 a\\par}')).doc.defaultTab).toBeUndefined();
    expect(strFromU8(await writeRtf(newDocument()))).not.toContain('\\deftab');
  });

  // OpenDocument: style:tab-stop-distance on style:paragraph-properties ([MS-OODF] 2.1.688,
  // https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oodf/7edac324-0739-453d-ba38-9ae39fc62227),
  // on the paragraphs' default style
  it('ODT: writes the default tab stops on the paragraphs\' default style and reads them back', async () => {
    const bytes = await writeOdt({ ...newDocument(), runs: [{ text: 'a\tb' }], defaultTab: 1.25 * CM });
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(styles).toMatch(/<style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="35.43pt"\/>/);
    expect(readOdt(bytes).doc.defaultTab).toBeCloseTo(1.25 * CM, 2);
    const plain = await writeOdt({ ...newDocument(), runs: [{ text: 'a' }] });
    expect(strFromU8(unzipSync(plain)['styles.xml'])).not.toContain('tab-stop-distance');
    expect(readOdt(plain).doc.defaultTab).toBeUndefined();
  });
});

describe('default tab stops in contents, indexes and boxes', () => {
  it('a contents line\'s tab after a heading\'s number goes to the document\'s default tab stop', () => {
    const st = styleOf(newDocument(), {});
    const entries = [{ level: 1, text: 'Results', para: 0, num: 'A.' }];
    const shift = (tab?: number) => {
      const l = tocLines(entries, () => '1', st, 1, 400, measure, undefined, true, undefined, true, tab)[0];
      return l.pieces.find((g) => g.text.includes('Results'))!.x - l.pieces[0].x;
    };
    expect(shift()).toBeCloseTo(36, 3);
    expect(shift(72)).toBeCloseTo(72, 3);
  });

  it('an index line takes the default tab stop', () => {
    const st = styleOf(newDocument(), {});
    // (the first tab goes to the hanging indent, a stop of its own; the second to a default stop)
    const items = [{ level: 1, text: 'a\tb\tc', pages: [] }];
    const at = (tab?: number) => {
      const l = listLines(items as never, st, 1, 400, measure, '', false, tab)[0];
      const c = l.pieces.find((g) => g.text.includes('c'))!;
      return c.x - l.x;
    };
    expect(at()).toBeCloseTo(36, 3);
    expect(at(72)).toBeCloseTo(72, 3);
  });

  it('a text box being typed into is laid out with the document\'s default tab stops, before the page is', () => {
    const f = new DocFile(docOf([{ font: 'Arial', size: 11, text: 'x' }]));
    f.layout();
    f.ed.update({ ...f.t, defaultTab: 72 }, 'tabs');
    // (the page not laid out again yet)
    const lay = f.layouter.boxText(f.t, [{ font: 'Arial', size: 11, text: '\tb' }], undefined, 300);
    expect(afterTab(lay.lines[0])).toBeCloseTo(72, 3);
  });
});

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

describe('Default tab stops in the Tabs window', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });
  const box = () => document.querySelector<HTMLInputElement>('dialog.tabs-dialog .tabs-default input')!;
  const ok = () => document.querySelector<HTMLFormElement>('dialog.tabs-dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));

  it('shows the box, and OK unchanged keeps the exact value (1.25 cm shows as 0.49 in)', async () => {
    const got = editTabs([], 1.25 * CM);
    expect(box().parentElement!.textContent).toContain('Default tab stops');
    expect(box().value).toBe('0.49 in');
    ok();
    expect(await got).toEqual({ stops: [], defaultTab: 1.25 * CM });
  });

  it('takes a typed value in cm, and turns away one that is not above 0', async () => {
    const got = editTabs([{ pos: 72, kind: 'left' }], 36);
    box().value = '0';
    ok();
    expect(document.querySelector('dialog.tabs-dialog')).toBeTruthy();
    expect(document.querySelector('dialog.tabs-dialog .tabs-status')!.textContent).toMatch(/default tab stop/i);
    box().value = '2 cm';
    ok();
    const r = await got;
    expect(r?.stops).toEqual([{ pos: 72, kind: 'left' }]);
    expect(r?.defaultTab).toBeCloseTo(2 * CM, 6);
  });

  it('turns away a default tab stop under 0.01 in', async () => {
    const got = editTabs([], 36);
    box().value = '0.001 in';
    ok();
    expect(document.querySelector('dialog.tabs-dialog .tabs-status')!.textContent).toContain('0.01 in');
    box().value = '0.01 in';
    ok();
    expect((await got)?.defaultTab).toBeCloseTo(0.72, 6);
  });

  it('has no box where there is no document (the SI preview\'s paragraphs)', async () => {
    const got = editTabStops([]);
    expect(box()).toBeNull();
    ok();
    expect(await got).toEqual([]);
  });
});
