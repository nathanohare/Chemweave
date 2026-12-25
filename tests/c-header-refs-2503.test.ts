// @vitest-environment jsdom
//
// Coordinators #2503: a Reference field in a header or footer to words there that have a field in them. No chemistry values.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { writeDocumentFile } from '../src/io/doc-files';
import { documentMeasure } from '../src/text/font-measure';

const field = (code: string, target?: string) => ({ kind: 'field', code, ...(target ? { target } : {}) }) as never as DocObject;
/** "About " and the title, bookmarked, in the header, and a reference to them in the footer after a page reference to them. */
const doc = (): DocText => ({ ...newDocument(), runs: [{ text: 'Text' }], paras: [{}], props: { title: 'Report' } as never,
  objects: { 1: field('title'), 2: field('pageref', 'Head'), 3: field('ref', 'Head') },
  hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'About ' }, objectRun(1, {})], paras: [{ marks: ['Head'] }] }, footer: { runs: [{ text: 'On ' }, objectRun(2, {}), { text: ': ' }, objectRun(3, {})], paras: [{}] } } } as never }) as DocText;
const saved = (name: string): Promise<Uint8Array> => writeDocumentFile(doc(), name, { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never);

describe('a Reference in a footer to words in the header with a field in them', () => {
  it('shows the field in them too on the page', () => {
    const lay = new DocLayouter({ measure: documentMeasure((t: string, size: number) => t.length * size * 0.5), drawingSize: () => ({ w: 200, h: 100 }) }).layout(doc());
    expect(JSON.stringify(lay.hfs.filter((h) => h.kind === 'footer').map((h) => h.whole.lines))).toContain('About Report');
  });
  it('is saved with them', async () => {
    const zip = unzipSync(await saved('a.docx')), foot = Object.keys(zip).filter((n) => /footer\d*\.xml$/.test(n)).map((n) => strFromU8(zip[n])).join('');
    expect(foot).toContain('About Report');
    expect(strFromU8(unzipSync(await saved('a.odt'))['styles.xml'])).toMatch(/<style:footer>.*About Report/s);
    expect(new TextDecoder('latin1').decode(await saved('a.rtf'))).toMatch(/\\footer.*About Report/s);
  }, 60_000);
});
