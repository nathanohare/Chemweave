// @vitest-environment jsdom
//
// A Reference to a caption with another Reference in it, inside a table cell (coordinators #2519); a table put in and then taken
// out, as text (#2576); what a reaction SMILES can't say of its arrow (#2589); and
// the picture Word gets of a flipped structure with labels (#2348). The texts are made up. No chemistry values.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere, parseRev, revText } from '../src/document/revisions';
import { tableToText } from '../src/document/table-convert';
import * as formats from '../src/io/chem-formats';
import { writeDocumentFile } from '../src/io/doc-files';
import { docxDepsWith } from '../src/io/office-options';
import { readDocx } from '../src/io/docx-read';
import { Doc } from '../src/model';
import * as rt from '../src/richtext';
import { emptyTable } from '../src/table';

const ref = (target: string): DocObject => ({ kind: 'field', code: 'ref', target }) as never;
const doc = (o: Partial<DocText>): DocText => ({ ...newDocument(), ...o });

describe('a Reference to a caption with a number and a Reference in it', () => {
  it('is still one from a Word file where the caption is in a table cell', async () => {
    const table = emptyTable(1, 1, 10), cell = table.rows[0][0];
    cell.runs = [{ text: 'Figure ' }, objectRun(5, {}), { text: ' as ' }, objectRun(3, {})];
    cell.paras = [{ marks: ['C'] }];
    const t = doc({
      runs: [{ text: 'End\n' }, objectRun(1, {}), { text: '\nSee ' }, objectRun(6, {})],
      paras: [{ marks: ['A'] }, {}, {}], objects: { 1: { kind: 'table', table } as never, 3: ref('A'), 5: { kind: 'seq', name: 'Figure' } as DocObject, 6: ref('C') },
    });
    const back = (await readDocx(await writeDocumentFile(t, 'docx'))).doc;
    expect(back.runs.filter((r) => r.obj !== undefined).map((r) => { const o = back.objects[r.obj!]; return o.kind === 'field' ? o.target : o.kind; })).toEqual(['table', 'C']);
  });
  it('takes no copy of a long caption in a cell for each bookmark on it', async () => {
    // (20,000 copies of 300,000 letters are 6 GB, more than the app or a test has)
    const files = unzipSync(await writeDocumentFile(newDocument(), 'docx')), D = 'word/document.xml';
    const n = 20_000, field = (code: string, shown: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const marks = Array.from({ length: n }, (_, i) => `<w:bookmarkStart w:id="${i + 10}" w:name="m${i}"/>`).join(''), ends = Array.from({ length: n }, (_, i) => `<w:bookmarkEnd w:id="${i + 10}"/>`).join('');
    const body = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:tcPr/><w:p>${marks}<w:bookmarkStart w:id="5" w:name="num"/><w:r><w:t xml:space="preserve">Figure </w:t></w:r>${field('SEQ Figure \\* ARABIC', '1')}<w:bookmarkEnd w:id="5"/><w:r><w:t>${'word '.repeat(60_000)}</w:t></w:r>${ends}</w:p></w:tc></w:tr></w:tbl><w:p>${field('REF num \\h', 'Figure 1')}</w:p>`;
    files[D] = strToU8(strFromU8(files[D]).replace(/<w:body>/, `<w:body>${body}`));
    const back = (await readDocx(zipSync(files))).doc;
    expect(Object.values(back.objects ?? {}).map((o) => o.kind)).toContain('ref');
  }, 60_000);
});

describe('Convert Table to Text of a table put in and then taken out, both tracked', () => {
  it('takes away with it, on Reject All, what someone else had deleted in it', () => {
    const at = (kind: 'ins' | 'del', author: string) => ({ kind, author, date: '2026-12-16T10:00:00Z' });
    const table = emptyTable(1, 1, 10), theirs = at('del', 'Reviewer'), put = { author: 'Researcher', date: '2026-12-14T10:00:00Z' };
    table.rows[0][0].runs = [{ text: 'one' }, { text: ' old', rev: revText(theirs) }];
    const t = doc({ runs: [{ text: 'Before\n' }, { ...objectRun(1), rev: revText({ ...at('del', 'Researcher'), over: put }) }, { text: '\nAfter' }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table } as never } });
    const got = tableToText(t, 1, 'tab')!.t, old = got.runs.find((r) => r.text === ' old');
    // (theirs still)
    expect(parseRev(old?.rev)).toMatchObject(theirs);
    expect(rt.plainText(decideEverywhere(got, false).runs)).not.toMatch(/one|old/);
    expect(rt.plainText(decideEverywhere(got, true).runs)).not.toMatch(/one|old/);
  });
});

describe('a step copied as a reaction SMILES', () => {
  const arrow = (o: object) => ({ id: 1, tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, ...o }) as never;
  it('says that its arrow was a no-go or an equilibrium one, as a copied RXN does, and so does the text for the Assistant', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/`Copied reaction SMILES: \$\{text\}\$\{left\}\$\{arrow\}`/);
    expect(main).toContain('(arrow: ${arrow})');
    const said = (o: object) => (formats.stepArrowNotes as (r: never, by?: string) => string[])(arrow(o), 'a reaction SMILES').join(' ');
    expect(said({ noGo: true })).toContain('not kept by a reaction SMILES');
    expect(said({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' })).toContain('a reaction SMILES holds');
    expect(formats.arrowWords(arrow({}))).toBe('');
    expect(formats.arrowWords(arrow({ noGo: true }))).toContain('no-go');
    expect(formats.arrowWords(arrow({ equilibrium: true }))).toBe('equilibrium');
    expect(formats.arrowWords(arrow({ line: 'bold' }))).toBe('bold');
    expect(formats.arrowWords(arrow({ line: 'wavy', headType: 'hollow' }))).toBe('wavy, hollow head');
  });
});

describe('a structure flipped in the Document, saved for Word', () => {
  const png = async (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]);
  const deps = docxDepsWith({ png: () => png(1), svgToPng: () => png(2), chemdraw: () => false } as never);
  const flipped = async (flip: { flipH?: true; flipV?: true }) => {
    const d = new Doc();
    d.edit('draw', () => { const a = d.addAtom(0, 0), b = d.addAtom(12, -7), n = d.addAtom(24, 0, 7, { label: 'NH2' }); d.addBond(a.id, b.id); d.addBond(b.id, n.id); });
    const t = doc({ runs: [objectRun(1)], paras: [{}], objects: { 1: { kind: 'drawing', contents: d.contents(), ...flip } as never } });
    const bytes = await writeDocumentFile(t, 'docx', deps);
    const parts = unzipSync(bytes), svg = Object.keys(parts).find((n) => n.endsWith('.svg'))!;
    const back = (await readDocx(bytes)).doc;
    return { xml: strFromU8(parts['word/document.xml']), svg: strFromU8(parts[svg]), back: Object.values(back.objects).find((o) => o.kind === 'drawing') as { flipH?: boolean; flipV?: boolean } };
  };
  it('has its labels turned over beforehand, so Word, which flips the whole picture, shows them the right way round', async () => {
    const plain = await flipped({}), h = await flipped({ flipH: true }), v = await flipped({ flipV: true }), both = await flipped({ flipH: true, flipV: true });
    expect(plain.svg).not.toContain('<g transform="matrix(-1 0 0 1');
    expect(h.svg).toContain('<g transform="matrix(-1 0 0 1');
    expect(v.svg).toContain('<g transform="matrix(1 0 0 -1');
    // (a half turn mirrors nothing)
    expect(both.svg).toBe(plain.svg);
    // (still flipped in Word and when opened again)
    expect(h.xml).toContain('flipH="1"');
    expect([h.back.flipH, v.back.flipV]).toEqual([true, true]);
  });
});
