// @vitest-environment jsdom
//
// What the reviews of the second joined Word pull request found: the Thesaurus in a table cell, contents with levels past the
// third, bullets of sign fonts, and the bibliography, references and index entries of OpenDocument files. Every file is built here.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { blankRef } from '../src/document/references';
import { bulletIn } from '../src/text/paragraphs';
import { DocProofingUI, type DocProofingHost } from '../src/ui/doc-proofing-ui';
import * as rt from '../src/richtext';

afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const deps: DocxDeps = { async picture() { return null; } };
const MAIN = 'word/document.xml';
const plain = (d: DocText) => rt.plainText(d.runs);
/** `file` with a part changed. */
const changed = (file: Uint8Array, part: string, f: (xml: string) => string) => { const files = unzipSync(file); files[part] = strToU8(f(strFromU8(files[part]))); return zipSync(files); };

describe('the Thesaurus in a table cell or text box', () => {
  it('puts the synonym in the text typed in, whatever letters were deleted in it with Track Changes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [{ word: 'glad' }] })));
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'Body text, a longer one' }], paras: [{}] } as DocText);
    const cell = new DocFile({ ...newDocument(), runs: [{ text: 'a hap' }, { text: 'xyz', rev: 'del|Researcher|2026-02-02T00:00:00Z' }, { text: 'py cell' }], paras: [{}] } as never).ed;
    cell.setCaret(3);
    const flash = vi.fn(), file = { t: f.t, ed: f.ed, textEd: cell };
    await new DocProofingUI({ file: () => file as never, flash, focus() {} } as unknown as DocProofingHost).lookUp();
    await vi.waitFor(() => expect(document.querySelector('.thesaurus .th-list button')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('.thesaurus .th-list button')!.click();
    expect(flash).not.toHaveBeenCalled();
    expect(cell.text.replace('xyz', '')).toBe('a glad cell');
  });
});

describe('a Word table of contents with levels past the third', () => {
  /** A file of two headings under a contents with this field code; each line [style level, text]. */
  async function kept(code: string, lines: [number, string][]): Promise<boolean> {
    const d = newDocument();
    const file = await writeDocx({ ...d, runs: [{ ...runStyleOf(d.styles.Heading1), text: 'Opening\nResults' }], paras: [{ style: 'Heading1' }, { style: 'Heading1' }] }, deps);
    const r = (t: string) => `<w:r>${t}</w:r>`, ch = (k: string) => r(`<w:fldChar w:fldCharType="${k}"/>`);
    const rows = lines.map(([n, l], i) => `<w:p><w:pPr><w:pStyle w:val="TOC${n}"/></w:pPr>${i ? '' : ch('begin') + r(`<w:instrText xml:space="preserve"> ${code} </w:instrText>`) + ch('separate')}${r(`<w:t>${l}</w:t>`)}${i === lines.length - 1 ? ch('end') : ''}</w:p>`).join('');
    const styles = [1, 4].map((n) => `<w:style w:type="paragraph" w:styleId="TOC${n}"><w:name w:val="toc ${n}"/></w:style>`).join('');
    const { doc } = await readDocx(changed(changed(file, 'word/styles.xml', (x) => x.replace('</w:styles>', `${styles}</w:styles>`)), MAIN, (x) => x.replace('<w:body>', `<w:body>${rows}`)));
    return !Object.values(doc.objects).some((o) => o.kind === 'toc');
  }
  it('keeps its lines only where one of them is past the third level', async () => {
    // (a heading changed since Word last updated its contents: a live one shows it as it is now)
    expect(await kept('TOC \\o "1-4" \\h', [[1, 'An old heading'], [1, 'Results']])).toBe(false);
    expect(await kept('TOC \\o "1-4" \\h', [[1, 'Opening'], [4, 'A small part']])).toBe(true);
    // (no range: every level)
    expect(await kept('TOC \\h', [[1, 'Opening'], [4, 'A small part']])).toBe(true);
    expect(await kept('TOC \\h', [[1, 'An old heading']])).toBe(false);
    expect(await kept('TOC \\o "1-3" \\h', [[1, 'An old heading']])).toBe(false);
  });
});

describe('bullets of sign fonts', () => {
  it('are the signs known here, never another font\'s', () => {
    // OpenSymbol and StarSymbol have Unicode's own characters
    for (const ch of ['»', '·', '×', '-', '•']) for (const f of ['OpenSymbol', 'StarSymbol, "Arial Unicode MS"']) expect(bulletIn(ch, f), `${ch} ${f}`).toBe(ch);
    // Symbol 0xB7 is the bullet; Wingdings 0xA7 a small square, 0xFC a check mark (Microsoft's Wingdings character map)
    expect(bulletIn('·', 'Symbol')).toBe('•');
    expect([bulletIn('§', 'Wingdings'), bulletIn('ü', '"Wingdings"'), bulletIn('\uf0fc', 'Wingdings')]).toEqual(['■', '✓', '✓']);
    // (the same place in Wingdings 2 and 3 is another sign)
    for (const f of ['Wingdings 2', 'Wingdings 3', 'Webdings']) expect(bulletIn('\uf0a7', f), f).toBeUndefined();
    for (const ch of ['\u200b', '\u00ad', ' ', '']) expect(bulletIn(ch, 'Arial')).toBeUndefined();
  });
});

describe('OpenDocument files', () => {
  it('begin a page at the bibliography once, not at each entry', async () => {
    const d = newDocument();
    // (no source needed: made-up references)
    const ref = (id: string) => ({ ...blankRef('article', id), authors: ['Doe, J.'], title: `Title ${id}`, journal: 'Example J.', year: '2020' });
    const t = { ...d, runs: [{ text: 'One' }, objectRun(1, {}), objectRun(2, {}), { text: '\n' }, objectRun(3, {})], paras: [{}, { pageBreak: true }], references: [ref('a'), ref('b')],
      objects: { 1: { kind: 'cite', refs: ['a'] }, 2: { kind: 'cite', refs: ['b'] }, 3: { kind: 'bib' } } } as unknown as DocText;
    const back = readOdt(await writeOdt(t)).doc;
    expect(back.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
  });
  const withBody = async (body: string) => changed(await writeOdt({ ...newDocument(), runs: [{ text: 'HERE' }], paras: [{}] }), 'content.xml', (x) => x.replace(/<text:p\b[^>]*>(?:<[^>]*>)*HERE(?:<[^>]*>)*<\/text:p>/, body));
  it('read a reference to a caption with its spaces, on one line', async () => {
    const { doc } = readOdt(await withBody('<text:p>See <text:sequence-ref text:ref-name="gone" text:reference-format="category-and-value">Figure<text:s/>1\n   A</text:sequence-ref>.</text:p>'));
    expect(plain(doc)).toBe('See Figure 1 A.');
    expect(doc.paras).toHaveLength(1);
  });
  it('with thousands of index entries that never end open quickly', async () => {
    const file = await withBody(`<text:p>${Array.from({ length: 5000 }, (_x, i) => `<text:alphabetical-index-mark-start text:id="m${i}"/>`).join('')}End</text:p>`);
    const start = performance.now();
    expect(plain(readOdt(file).doc)).toBe('End');
    // (a generous limit; 10 s before)
    expect(performance.now() - start).toBeLessThan(8000);
  }, 60_000);
});
