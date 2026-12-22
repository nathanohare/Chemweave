// @vitest-environment jsdom
// SI Project lows (batch 839), the outside review's findings: two overlapping X-ray saves that both
// fail, a dr beside an er in an "ee / er" cell, an er bound beside an ee bound the other way, a
// figure placed with spaces in its id, a PDF figure's caption moved with its formatting, a mention
// of a figure left out, a structure saved without its compound's details, a JCAMP-DX line full of
// "$$", and the message for a references file that isn't a list. Every input is built here; the
// example project is the hand-written test fixture (tests/fixtures/si-example).
import { describe, expect, it, vi } from 'vitest';
import { SiProject, type Json, type SiSection } from '../src/si/project';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { rowFields } from '../src/si/ms-parse';
import { sameEe } from '../src/si/manuscript';
import { readJcamp } from '../src/si/ms-reports';
import { addFormat, PREVIEW_FORMAT_FILE, previewFormatsJson, readPreviewFormats } from '../src/si/preview-format';
import { captionSrc, sectionSrc } from '../src/si/source-map';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';
import { applyPlan } from '../src/si/si-import-apply';
import { parseMarkup } from '../src/si/markup';
import { SiXrayPage } from '../src/ui/si-xray';
import { plainText } from '../src/richtext';
import { exampleFolder, openProject, tick } from './review-batch06-helpers';

const C0 = 'c-26c39a99';
const host: CompileHost = { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) };

describe('the X-ray structure page, two saves of one setting', () => {
  it('both failing, puts the setting back as it is saved, not as the first one left it', async () => {
    const { p } = await openProject();
    const s = await p.addSection('xray', 'X-ray');
    // two carbon atoms 1.54 Å apart (the C–C single bond of ethane: CRC Handbook of Chemistry and
    // Physics, Bond Lengths in Organic Compounds) in a 10 Å cubic P1 cell
    await p.folder.writeText(`${s.folder}/x.cif`, 'data_x\n_cell_length_a 10\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_space_group_symop_operation_xyz\n\'x,y,z\'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0.5 0.5 0.5\nC2 C 0.654 0.5 0.5\n');
    s.data.file = 'x.cif';
    await p.saveSection(s);
    document.body.innerHTML = '';
    const page = new SiXrayPage({
      project: p, section: s, flash: () => {}, pickFiles: async () => [], label: (r) => r, mentionable: () => [],
      compounds: () => [{ id: C0, label: '1' }], idOf: () => '1', redraw: () => {}, copyRich: async () => {},
    });
    document.body.append(page.el);
    await vi.waitFor(() => expect(page.el.querySelector('.si-xray-value')).toBeTruthy(), { timeout: 3000 });
    const saved = JSON.stringify(s.data.table_values ?? {});
    vi.spyOn(p, 'saveSection')
      .mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error('the disk is full')), 30)))
      .mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error('the disk is full')), 40)));
    const [a, b] = [...page.el.querySelectorAll<HTMLInputElement>('.si-xray-value')];
    a.value = 'first';
    a.dispatchEvent(new Event('change'));
    b.value = 'second';
    b.dispatchEvent(new Event('change'));
    await tick(80);
    expect(JSON.stringify(s.data.table_values ?? {})).toBe(saved);
  });
});

describe('a table column headed "ee / er", a dr beside the er', () => {
  it('is not read as the ee', () => {
    const f = rowFields({ 'ee / er': '97:3 er (dr 10:1)' });
    expect(f.er).toBe('97:3');
    expect(f.ee).toBeUndefined();
    // (a dr alone under an ee column is no ee either)
    expect(rowFields({ 'ee (%)': 'dr 10:1' }).ee).toBeUndefined();
    // (and an ee beside a dr is still the ee)
    expect(rowFields({ 'ee (%)': 'dr 10:1, 92' }).ee).toBe('92');
  });
});

describe('an er bound beside an ee bound', () => {
  it('the other way does not agree with it', () => {
    // (er 97:3 is ee (97 − 3)/(97 + 3) = 94%: IUPAC Gold Book, enantiomer excess; ">97:3" is above it, "<94%" below)
    expect(sameEe('>97:3', '<94% ee')).toBe(false);
    expect(sameEe('<97:3', '>94')).toBe(false);
    expect(sameEe('>97:3', '>94% ee')).toBe(true);
    expect(sameEe('97:3', '94% ee')).toBe(true);
    // (a bound "or equal" beside one strictly above is a bound the same way)
    expect(sameEe('≥97:3', '>94% ee')).toBe(true);
  });
});

describe('a figure paragraph copied with spaces in its id', () => {
  it('deleted in its other place, keeps the figure and its picture for this one', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    const s = p.sections.find((x) => x.type === 'text' && x.folder.includes('reaction-optimizatio'))! as SiSection;
    const rel = await p.addSectionPicture(s, 'structure.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>'));
    s.data.figures = { ...((s.data.figures as Json) ?? {}), 'f-0000abcd': { file: rel } };
    await p.saveSection(s);
    // (the text prints "!figure{ f-0000abcd }" as the same figure: its id is read trimmed)
    await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\n!figure{f-0000abcd} The product\nBetween.\n!align{center} !figure{ f-0000abcd } The product`);
    expect(await p.textObjectUses(s, 'figure', 'f-0000abcd')).toBe(2);
    await p.deleteTextObject(s, 'figure', 'f-0000abcd');
    expect(Object.keys(s.data.figures as Json)).toContain('f-0000abcd');
    expect(await p.folder.exists(`${s.folder}/${rel}`)).toBe(true);
    expect(parseMarkup(await p.readSectionText(s)).filter((q) => q.figure === 'f-0000abcd').length).toBe(1);
  });
});

describe('an older project’s PDF figure caption, moved', () => {
  it('moves its Live Preview formatting to the caption’s source', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder()), 'Example project');
    const s = await p.addSection('text', 'Example section');
    // (no source needed: a PDF's first bytes, for the file type; the page is drawn by the host below)
    const file = await p.addSectionPicture(s, 'example.pdf', new TextEncoder().encode('%PDF-1.4\n%%EOF\n'));
    s.data.figures = { 'f-example': { file } };
    await p.saveSection(s);
    await p.writeSectionText(s, 'Before.\n!figure{f-example} Figure notes');
    const printed = 'Before.\nFigure notes';
    const at = printed.indexOf('Figure notes');
    await p.folder.writeText(PREVIEW_FORMAT_FILE, previewFormatsJson(addFormat([], sectionSrc(s.id), printed, at, printed.length, { color: '#0055aa' })));
    const pdfHost: CompileHost = { ...host, pdfPages: async () => [{ src: 'data:image/png;base64,', w: 100, h: 100 }] };
    const before = await compileSi(p, pdfHost, { kind: 'section', id: s.id });
    expect(before.doc.runs.filter((r) => r.color === '#0055aa').map((r) => r.text).join('')).toBe('Figure notes');
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect((await readPreviewFormats(p.folder)).map((x) => x.src)).toEqual([captionSrc(s.id, 'figure', 'f-example')]);
    const after = await compileSi(p, pdfHost, { kind: 'section', id: s.id });
    expect(after.doc.runs.filter((r) => r.color === '#0055aa').map((r) => r.text).join('')).toBe('Figure notes');
  });
});

describe('a mention of a figure whose picture is missing', () => {
  // (the maintainer's decision of 2026-12-21: such a figure is printed, with its number and caption)
  it('has the figure’s number to point at, over its caption, with “Picture missing” in its place', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    const s = p.sections.find((x) => x.type === 'text' && x.folder.includes('reaction-optimizatio'))!;
    s.data.figures = { ...((s.data.figures as Json) ?? {}), 'f-0000abcd': { file: 'images/gone.svg' } };
    await p.saveSection(s);
    await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\nAs @{f-0000abcd} shows.\n!figure{f-0000abcd} Structure of the product`);
    const got = await compileSi(await SiProject.open(f), host);
    const text = plainText(got.doc.runs);
    const label = /As (Figure S\d+) shows/.exec(text)![1];
    expect(/Picture missing\n(Figure S\d+).*Structure of the product/.exec(text)![1]).toBe(label);
    expect(got.notes.some((n) => /A mention points to/.test(n))).toBe(false);
  });
});

describe('Import SI, a structure saved without the compound’s details', () => {
  it('says the structure was imported, not that it was not', async () => {
    const para = (markup: string): Rd.Para => Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0].runs));
    const plan = I.analyse([para('**1-Phenylethan-1-ol (2a).** Colorless oil (55 mg, 90%).')]);
    // (methane, one carbon, as a V2000 molfile: BIOVIA CTfile Formats 2020)
    plan.compounds[0].structure = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
    plan.compounds[0].use_structure = true;
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    // (the molfile is written, then the compound's own file can't be)
    const real = p.saveCompound.bind(p);
    let made = false;
    vi.spyOn(p, 'saveCompound').mockImplementation(async (c) => {
      if (made && p.hasStructure(c)) throw new Error('the disk is full');
      made = true;
      return real(c);
    });
    const result = await applyPlan(p, plan, 'si.docx');
    expect(result.created.length).toBe(1);
    const c = p.compound(result.created[0]);
    expect(p.hasStructure(c)).toBe(true);
    const note = result.notes.find((n) => n.includes('2a') && n.includes('the disk is full'));
    expect(note).toContain('structure was imported');
    expect(note).not.toContain('not imported');
  });
});

describe('a JCAMP-DX line full of "$$"', () => {
  it('is cut at its first "$$", with no list made of its pieces', () => {
    // (no source needed: made-up m/z values for the file reader, not any compound's masses)
    const split = vi.spyOn(String.prototype, 'split');
    try {
      const d = readJcamp(`##TITLE=example $$ a $$ b\n##JCAMP-DX=5.01\n##DATA TYPE=MASS SPECTRUM\n##PEAK TABLE=(XY..XY)\n123.0446 100 ${'$$'.repeat(1000)}\n145.0265 40\n##END=\n`);
      expect(d.mz).toEqual([123.0446, 145.0265]);
      expect(split.mock.calls.some(([sep]) => sep === '$$')).toBe(false);
    } finally { split.mockRestore(); }
  });
});

describe('references.json that is not a list', () => {
  it('says so again when a reference is added, not that it could not be read', async () => {
    const f = exampleFolder();
    f.files.set('references.json', new TextEncoder().encode('{"id": "r-1", "title": "A reference"}'));
    const p = await SiProject.open(f);
    await expect(p.addReference({ title: 'Another' })).rejects.toThrow('references.json is not a list of references, so it is not saved over');
  });
});
