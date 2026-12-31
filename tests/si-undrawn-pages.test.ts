// A page of an attached PDF (a spectrum, another attachment, an HRMS report) that could not be
// drawn is printed as a gray box in its place, noted in the compile notes, and is a warning on
// the compound's page too (counted with the others), naming the file and the pages. Drawn again
// without the problem, the warning goes. PDFs placed in a section (a figure, a table's picture,
// an Attachment section's file) are a warning in the project's own warnings the same way.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { allWarnings, isDismissed, undrawnPagesMessage } from '../src/si/checks';
import { CHECK_LABELS } from '../src/si/dashboard';
import { compileSi, type CompileHost, type PagePicture } from '../src/si/compile-doc';
import { projectWarnings } from '../src/si/project-warnings';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

function folder(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}
const C2A = 'sections/s-972b3c47_synthesis-and-charac/compounds/c-26c39a99_1-phenylethan';

const page = (src: string, failed = false): PagePicture => ({ src, w: 792, h: 612, of: 3, ...(failed ? { failed: true } : {}) });
const host = (pages: () => PagePicture[]): CompileHost => ({
  contentsOf: (mol) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
  sizeOf: () => ({ w: 108, h: 79.2 }),
  facts: async (mols) => mols.map((m) => (m ? molFacts(RDKit, m) : null)),
  pdfPages: async () => pages(),
});

async function project(): Promise<SiProject> {
  const f = folder();
  const cj = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
  (cj.values as Json).spectra = [{ file: '2a_1H.pdf', type: '1H', title: '', struct_caption: '' }];
  f.files.set(`${C2A}/compound.json`, new TextEncoder().encode(JSON.stringify(cj)));
  f.files.set(`${C2A}/spectra/2a_1H.pdf`, new Uint8Array([37, 80, 68, 70]));
  return SiProject.open(f);
}

async function warningsOf(p: SiProject) {
  const c = p.compounds.find((x) => x.folder === C2A)!;
  const facts = molFacts(RDKit, await p.readStructure(c));
  return { c, list: allWarnings(p, c, p.idReport(), facts).filter((w) => w.check === 'pdf_pages') };
}

describe('a PDF page that could not be drawn is a warning on the compound', () => {
  it('names the file and the pages, on the spectra field, and goes when the pages draw again', async () => {
    const p = await project();
    const told: string[] = [];
    p.onUndrawnPages = (id) => told.push(id);
    expect((await warningsOf(p)).list).toEqual([]);
    let pages = [page('AAAA'), page('FAILED', true), page('CCCC', true)];
    const got = await compileSi(p, host(() => pages));
    // the box and the compile note are as before
    expect(got.notes.some((n) => n.includes('pages 2, 3 of 2a_1H.pdf could not be drawn'))).toBe(true);
    const { c, list } = await warningsOf(p);
    expect(told).toEqual([c.id]);
    expect(list.length).toBe(1);
    expect(list[0].field).toBe('spectra');
    expect(list[0].message).toBe(undrawnPagesMessage('2a_1H.pdf', [2, 3]));
    expect(list[0].message).toMatch(/^Pages 2, 3 of 2a_1H\.pdf could not be drawn/);
    expect(isDismissed(c, list[0])).toBe(false);
    // compiled again unchanged: nothing new to tell
    await compileSi(p, host(() => pages));
    expect(told.length).toBe(1);
    // the PDF attached again, every page drawn: the warning goes
    pages = [page('AAAA'), page('BBBB'), page('CCCC')];
    await compileSi(p, host(() => pages));
    expect((await warningsOf(p)).list).toEqual([]);
    expect(told.length).toBe(2);
  });

  it('keeps what a fuller drawing found when only the first page is drawn again (the Live Preview)', async () => {
    const p = await project();
    const c = p.compounds.find((x) => x.folder === C2A)!;
    p.noteUndrawnPages(c.id, 'spectra', '2a_1H.pdf', [3], 3);
    p.noteUndrawnPages(c.id, 'spectra', '2a_1H.pdf', [], 1, true);
    expect(p.undrawnPages.get(c.id)?.get('spectra\n2a_1H.pdf')).toEqual([3]);
    p.noteUndrawnPages(c.id, 'spectra', '2a_1H.pdf', [1], 1, true);
    expect(p.undrawnPages.get(c.id)?.get('spectra\n2a_1H.pdf')).toEqual([1, 3]);
    expect((await warningsOf(p)).list[0].message).toMatch(/^Pages 1, 3 of/);
    // a full drawing says it all: page 3 drew this time
    p.noteUndrawnPages(c.id, 'spectra', '2a_1H.pdf', [1], 1);
    expect(p.undrawnPages.get(c.id)?.get('spectra\n2a_1H.pdf')).toEqual([1]);
    p.noteUndrawnPages(c.id, 'spectra', '2a_1H.pdf', [], 3);
    expect(p.undrawnPages.has(c.id)).toBe(false);
  });

  it('the Live Preview of the compound does not clear what Compile found on later pages', async () => {
    const p = await project();
    const c = p.compounds.find((x) => x.folder === C2A)!;
    await compileSi(p, host(() => [page('AAAA'), page('BBBB'), page('CCCC', true)]));
    // the preview draws the first page only, and it draws
    let drawn = 0;
    await compileSi(p, host(() => { drawn++; return [page('AAAA')]; }), { kind: 'spectra', id: c.id });
    expect(drawn).toBeGreaterThan(0);
    expect((await warningsOf(p)).list.map((x) => x.message)).toEqual([undrawnPagesMessage('2a_1H.pdf', [3])]);
  });

  it('is not shown once the file is taken off, and is forgotten then', async () => {
    const p = await project();
    await compileSi(p, host(() => [page('AAAA', true)]));
    const { c, list } = await warningsOf(p);
    expect(list.length).toBe(1);
    // (the list of spectra changed by hand: the file is no longer attached, so the warning goes)
    const values = c.data.values as Json;
    const was = values.spectra;
    values.spectra = [];
    expect((await warningsOf(p)).list).toEqual([]);
    values.spectra = was;
    expect((await warningsOf(p)).list.length).toBe(1);
    // taken off with the app's own command: forgotten
    const { fieldDef } = await import('../src/si/fields');
    await p.removeAttachment(c, fieldDef({ key: 'spectra' })!, '2a_1H.pdf');
    expect(p.undrawnPages.has(c.id)).toBe(false);
  });

  it('a full compile forgets what it no longer finds, and warns of a PDF that cannot be read at all', async () => {
    const p = await project();
    const c = p.compounds.find((x) => x.folder === C2A)!;
    // something found earlier about a file this compile doesn't print
    p.noteUndrawnPages(c.id, 'spectra', 'old.pdf', [2], 2);
    await compileSi(p, host(() => []));
    expect([...(p.undrawnPages.get(c.id)?.keys() ?? [])]).toEqual(['spectra\n2a_1H.pdf']);
    const { list } = await warningsOf(p);
    expect(list.map((x) => x.message)).toEqual([undrawnPagesMessage('2a_1H.pdf', [])]);
    expect(list[0].message).toMatch(/^2a_1H\.pdf could not be read as a PDF, so the compiled SI leaves it out\./);
    // readable again: the warning goes
    await compileSi(p, host(() => [page('AAAA')]));
    expect(p.undrawnPages.has(c.id)).toBe(false);
  });

  it('warns of an HRMS report PDF with a page that could not be drawn, until the report is taken off', async () => {
    const p = await project();
    const c = p.compounds.find((x) => x.folder === C2A)!;
    await p.addHrmsReport(c, 'HRMS 2a.pdf', new Uint8Array([37, 80, 68, 70]));
    p.hrmsValue(c).print_reports = true;
    const got = await compileSi(p, host(() => [page('AAAA'), page('BBBB', true)]));
    expect(got.notes.some((n) => n.includes('page 2 of HRMS 2a.pdf could not be drawn'))).toBe(true);
    const hrms = (await warningsOf(p)).list.filter((x) => x.field === 'hrms');
    expect(hrms.map((x) => x.message)).toEqual([undrawnPagesMessage('HRMS 2a.pdf', [2])]);
    await p.removeHrmsReport(c, 'HRMS 2a.pdf');
    expect((await warningsOf(p)).list.filter((x) => x.field === 'hrms')).toEqual([]);
    expect(p.undrawnPages.get(c.id)?.has('hrms\nHRMS 2a.pdf') ?? false).toBe(false);
  });

  it('says one page in the singular, and has a name on the project dashboard', () => {
    expect(undrawnPagesMessage('HRMS.pdf', [4])).toMatch(/^Page 4 of HRMS\.pdf could not be drawn, so the compiled SI prints a gray box saying so in its place\./);
    expect(CHECK_LABELS.pdf_pages).toBe('PDF pages that can’t be drawn');
  });
});

// ------------------------------------------------------------------ PDFs placed in sections

const OPT = 'sections/s-c1aa3466_reaction-optimizatio';
const OPT_ID = 's-c1aa3466';
const TABLE = `${OPT}/tables/t-1ece4eb2.json`;
/** A made-up PDF's bytes, told apart by its last byte (only the header is real: the host below draws it). */
const pdf = (n: number) => new Uint8Array([37, 80, 68, 70, n]);

/**
 * The example project with PDFs placed in its Reaction Optimization section: a figure (marked 1),
 * a picture in its table's first cell (2), and a picture in General Information's text (3).
 */
async function sectionProject(): Promise<SiProject> {
  const f = folder();
  const dec = (path: string) => new TextDecoder().decode(f.files.get(path));
  const enc = (path: string, text: string) => f.files.set(path, new TextEncoder().encode(text));
  const sj = JSON.parse(dec(`${OPT}/section.json`)) as Json;
  sj.figures = { 'f-0001': { file: 'images/fig.pdf', label: '' } };
  enc(`${OPT}/section.json`, JSON.stringify(sj));
  enc(`${OPT}/content.txt`, dec(`${OPT}/content.txt`) + '\n!figure{f-0001} The reduction set up.\n');
  f.files.set(`${OPT}/images/fig.pdf`, pdf(1));
  const t = JSON.parse(dec(TABLE)) as Json;
  ((t.rows as Json[][])[1][0] as Json).image = 'images/cell.pdf';
  enc(TABLE, JSON.stringify(t));
  f.files.set(`${OPT}/images/cell.pdf`, pdf(2));
  enc('front/general_information.txt', dec('front/general_information.txt') + '\n!image{images/gi.pdf} A picture.\n');
  f.files.set('front/images/gi.pdf', pdf(3));
  return SiProject.open(f);
}

/** A host drawing each PDF by its mark: `pages[mark]` (a PDF not listed draws one page). */
const byMark = (pages: Record<number, PagePicture[]>): CompileHost => ({
  ...host(() => []),
  pdfPages: async (bytes, most) => {
    const got = bytes.length > 4 ? pages[bytes[4]] ?? [page('OK')] : [page('OK')];
    return most ? got.slice(0, most) : got;
  },
});

const pdfWarnings = async (p: SiProject) => (await projectWarnings(p)).filter((w) => w.check === 'pdf_pages');

describe('a PDF placed in a section with a page that could not be drawn is a project warning', () => {
  it('a section figure: named with its section and pages, opening the section, gone when the pages draw again', async () => {
    const p = await sectionProject();
    const told: string[] = [];
    p.onUndrawnPages = (id) => told.push(id);
    expect(await pdfWarnings(p)).toEqual([]);
    let pages: Record<number, PagePicture[]> = { 1: [page('A'), page('B', true), page('C')] };
    const got = await compileSi(p, byMark(pages));
    expect(got.notes.some((n) => n.includes('page 2 of fig.pdf could not be drawn'))).toBe(true);
    expect(told).toContain(OPT_ID);
    const list = await pdfWarnings(p);
    expect(list).toMatchObject([{ check: 'pdf_pages', message: `Reaction Optimization: ${undrawnPagesMessage('fig.pdf', [2])}`, place: ['section', OPT_ID], field: '' }]);
    // the PDF replaced, every page drawn: the warning goes
    pages = { 1: [page('A'), page('B'), page('C')] };
    await compileSi(p, byMark(pages));
    expect(await pdfWarnings(p)).toEqual([]);
    expect(p.undrawnPages.has(OPT_ID)).toBe(false);
  });

  it('a table picture that cannot be read at all, and a picture in General Information', async () => {
    const p = await sectionProject();
    await compileSi(p, byMark({ 2: [], 3: [page('A', true)] }));
    const list = await pdfWarnings(p);
    expect(list.map((w) => [w.message, w.place])).toEqual([
      [`General Information: ${undrawnPagesMessage('gi.pdf', [1])}`, ['front', 'general']],
      [`Reaction Optimization: ${undrawnPagesMessage('cell.pdf', [])}`, ['section', OPT_ID]],
    ]);
    expect(list[1].message).toMatch(/^Reaction Optimization: cell\.pdf could not be read as a PDF/);
  });

  it('is not shown once the file is no longer placed there, and is forgotten then', async () => {
    const p = await sectionProject();
    await compileSi(p, byMark({ 1: [page('A', true)], 2: [page('A', true)] }));
    expect((await pdfWarnings(p)).length).toBe(2);
    // the picture taken out of the table cell: its warning goes at once, and what was found is forgotten
    const s = p.section(OPT_ID);
    const t = JSON.parse((await p.folder.readText(TABLE))!) as Json;
    const cell = (t.rows as Json[][])[1][0] as Json;
    delete cell.image;
    await p.writeTable(s, t);
    expect((await pdfWarnings(p)).map((w) => w.message)).toEqual([`Reaction Optimization: ${undrawnPagesMessage('fig.pdf', [1])}`]);
    expect([...(p.undrawnPages.get(OPT_ID)?.keys() ?? [])]).toEqual(['figure\nimages/fig.pdf']);
    // a fixed PDF of the same name put back: no old warning comes back with it
    await p.folder.writeBytes(`${OPT}/images/cell.pdf`, pdf(6));
    cell.image = 'images/cell.pdf';
    await p.writeTable(s, t);
    expect((await pdfWarnings(p)).map((w) => w.message)).toEqual([`Reaction Optimization: ${undrawnPagesMessage('fig.pdf', [1])}`]);
    // the figure taken out of the text: no warning, nothing kept
    await p.writeSectionText(s, (await p.readSectionText(s)).replace(/\n!figure\{f-0001\}[^\n]*/, ''));
    expect(await pdfWarnings(p)).toEqual([]);
    expect(p.undrawnPages.has(OPT_ID)).toBe(false);
    await compileSi(p, byMark({}));
    expect(p.undrawnPages.has(OPT_ID)).toBe(false);
  });

  it('the Live Preview of the section, which draws first pages only, keeps what Compile found on later pages', async () => {
    const p = await sectionProject();
    await compileSi(p, byMark({ 1: [page('A'), page('B'), page('C', true)] }));
    await compileSi(p, byMark({ 1: [page('A'), page('B'), page('C')] }), { kind: 'section', id: OPT_ID });
    expect((await pdfWarnings(p)).map((w) => w.message)).toEqual([`Reaction Optimization: ${undrawnPagesMessage('fig.pdf', [3])}`]);
  });

  it('an Attachment section\'s PDF', async () => {
    const p = await sectionProject();
    const s = await p.addSection('file', 'Crude NMR');
    s.data.file = 'crude.pdf';
    await p.folder.writeBytes(`${s.folder}/crude.pdf`, pdf(4));
    await compileSi(p, byMark({ 4: [page('A'), page('B', true)] }));
    expect((await pdfWarnings(p)).filter((w) => w.place[1] === s.id).map((w) => w.message)).toEqual([`Crude NMR: ${undrawnPagesMessage('crude.pdf', [2])}`]);
    s.data.file = 'other.pdf';
    expect((await pdfWarnings(p)).filter((w) => w.place[1] === s.id)).toEqual([]);
  });
});

describe('a compound\'s structure given as a PDF picture', () => {
  it('is a warning on the compound\'s structure while the picture is its structure', async () => {
    const p = await project();
    const c = p.compounds.find((x) => x.folder === C2A)!;
    const values = c.data.values as Json;
    const st = (values.structure ??= {}) as Json;
    st.image_override = 'structure.pdf';
    await p.folder.writeBytes(`${C2A}/structure.pdf`, pdf(5));
    // (a structure that can't be drawn: the picture prints instead)
    await compileSi(p, { ...byMark({ 5: [page('A', true)] }), contentsOf: () => null });
    const list = (await warningsOf(p)).list.filter((w) => w.field === 'structure');
    expect(list.map((w) => w.message)).toEqual([undrawnPagesMessage('structure.pdf', [1])]);
    delete st.image_override;
    expect((await warningsOf(p)).list.filter((w) => w.field === 'structure')).toEqual([]);
  });
});
