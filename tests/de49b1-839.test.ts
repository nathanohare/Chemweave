// @vitest-environment jsdom
// SI Project lows (batch 839): note flags on a removed field, the size of SVG figures, a PNG
// that says 0 dots per meter, a figure whose picture can't be drawn, bold numbers after the
// references, an er under an "ee / er" column, the Greek mu in yield units, centroided scans
// with no intensity, JCAMP-DX comments on data lines, a references file that isn't a list, a
// copied figure paragraph deleted, a structure an import couldn't save, and the X-ray page in a
// project open read-only. Every input is built here; the example project is the hand-written
// test fixture (tests/fixtures/si-example).
import { crc32 } from '../src/render/image-header';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { SiProject, valuesOf, type Json, type SiSection } from '../src/si/project';
import { MemoryFolder } from '../src/si/folder';
import { compileSi } from '../src/si/compile-doc';
import { shownDpi } from '../src/render/images';
import { linkTypedIds, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import { rowFields, tableRecords } from '../src/si/ms-parse';
import { readJcamp } from '../src/si/ms-reports';
import { allWarnings } from '../src/si/checks';
import { molFacts } from '../src/si/chem';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';
import { applyPlan } from '../src/si/si-import-apply';
import { parseMarkup } from '../src/si/markup';
import { SiXrayPage } from '../src/ui/si-xray';
import { SiMode } from '../src/ui/si-mode';
import { plainText } from '../src/richtext';
import { exampleFolder, openProject, tick } from './review-batch06-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

const C0 = 'c-26c39a99';

describe('a comment on a field taken off the page', () => {
  it('is set aside with the field, as its flag is, and comes back with it', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const anchor = await p.addFlagNote({ compound: C0, field: 'hrms' }, 'Check the adduct.', false);
    const listed = (): boolean => p.allFlags().some((x) => x.anchor === anchor);
    expect(listed()).toBe(true);
    await p.removeField(c, 'hrms');
    await tick();
    expect(listed()).toBe(false);
    await p.addField(c, { key: 'hrms' });
    await tick();
    expect(listed()).toBe(true);
  });
});

/** The example project with a figure at the end of its Reaction Optimization text: `svg` as its picture, or no file at all (null). */
async function compiledWithFigure(svg: string | null): Promise<Awaited<ReturnType<typeof compileSi>>> {
  const f = exampleFolder();
  const p = await SiProject.open(f);
  const s = p.sections.find((x) => x.type === 'text' && x.folder.includes('reaction-optimizatio'))!;
  const rel = svg === null ? 'images/gone.svg' : await p.addSectionPicture(s, 'structure.svg', new TextEncoder().encode(svg));
  s.data.figures = { ...((s.data.figures as Json) ?? {}), 'f-0000abcd': { file: rel } };
  await p.saveSection(s);
  await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\n!figure{f-0000abcd} Structure of the product\nText after the figure.`);
  const again = await SiProject.open(f);
  return compileSi(again, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) });
}

describe('figures in a custom section', () => {
  it('print an SVG at the size it gives (144 × 48 pt), CSS pixels being 96 to the inch', async () => {
    // (CSS Values and Units Level 3: 1in = 96px = 72pt)
    const got = await compiledWithFigure('<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="48pt" viewBox="0 0 60 20"><path d="M0 0L60 20"/></svg>');
    const pic = Object.values(got.doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ kind: 'picture', w: 144, h: 48 });
  });

  // (the maintainer's decision of 2026-12-21: the caption prints, and the gap shows)
  it('print the caption of a figure whose picture is no longer in the project, under “Picture missing”', async () => {
    const got = await compiledWithFigure(null);
    expect(got.notes.some((n) => n.includes('gone.svg is no longer in the project'))).toBe(true);
    expect(plainText(got.doc.runs)).toMatch(/Picture missing\n.*Structure of the product/);
    expect(plainText(got.doc.runs)).toContain('Text after the figure.');
  });
});

describe('a PNG’s pHYs chunk', () => {
  /** A PNG's signature, IHDR (1 × 1) and a pHYs chunk of `ppm` pixels per meter (PNG 1.2, 4.1.2 and 4.2.4.2); the pHYs chunk's CRC right, as the reader checks it. */
  const png = (ppm: number): Uint8Array => {
    const b = new Uint8Array(8 + 25 + 21);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const dv = new DataView(b.buffer);
    dv.setUint32(8, 13); b.set([73, 72, 68, 82], 12); dv.setUint32(16, 1); dv.setUint32(20, 1); b[24] = 8; b[25] = 6;
    dv.setUint32(33, 9); b.set([112, 72, 89, 115], 37); dv.setUint32(41, ppm); dv.setUint32(45, ppm); b[49] = 1;
    dv.setUint32(50, crc32(b.subarray(37, 50)));
    return b;
  };

  it('saying 0 pixels per meter gives no dpi (the picture is then sized at 96 dpi)', () => {
    expect(shownDpi(png(0), 'image/png')).toBeNull();
    // (3780 pixels per meter is 96.012 dpi: 3780 × 0.0254)
    expect(shownDpi(png(3780), 'image/png')?.x).toBeCloseTo(96.012, 3);
  });
});

describe('bold numbers typed in a manuscript', () => {
  const tg = (key: string, id: string): SiView['targets'][number] => ({ key, kind: 'compound', label: id, caption: '', mark: '' } as unknown as SiView['targets'][number]);
  const view: SiView = { title: 'SI', targets: [tg('kA', '1'), tg('kB', '2')], pages: new Map(), data: new Map() } as unknown as SiView;

  it('are not linked after the References heading, also in one bold run over both', () => {
    const b = new DocBuilder();
    b.text('Ketone ', {});
    // (one bold run: the compound, the heading and a volume number after it)
    b.text('1\nReferences\n2', { bold: true });
    b.endPara({});
    const r = linkTypedIds(b.finish({}), view);
    expect(r.typed).toEqual(['1']);
  });
});

describe('a table column headed "ee / er"', () => {
  it('reads an er (97:3) as the er, not its first number as the ee', () => {
    const f = rowFields({ entry: '1', product: '2a', 'ee / er': '97:3' });
    expect(f.er).toBe('97:3');
    expect(f.ee).toBeUndefined();
    // (er 97:3 is ee (97 − 3)/(97 + 3) = 94%: IUPAC Gold Book, enantiomer excess)
    const [rec] = tableRecords({ columns: ['entry', 'product', 'ee / er'], rows: [{ cells: {}, fields: { entry: '1', product_id: '2a', er: '97:3' }, bbox: [0, 0, 1, 1] }], bbox: [0, 0, 1, 1] });
    expect(rec.ee_from_er).toBe(94);
  });

  it('still reads an ee as the ee', () => {
    expect(rowFields({ 'ee / er': '92%' }).ee).toBe('92');
  });

  it('keeps an ee written beside a dr or beside its er, and reads an er labelled as one', () => {
    // (a dr is no er: "92 (dr 10:1)" is an ee of 92 and a dr)
    const dr = rowFields({ 'ee (%)': '92 (dr 10:1)' });
    expect(dr.ee).toBe('92');
    expect(dr.er).toBeUndefined();
    // (ee 94 with er 97:3, which agree: (97 − 3)/(97 + 3) = 94%, IUPAC Gold Book, enantiomer excess)
    const both = rowFields({ 'ee (%)': '94 (97:3 er)' });
    expect(both.ee).toBe('94');
    expect(both.er).toBe('97:3');
    const labelled = rowFields({ 'ee / er': '(97:3 er)' });
    expect(labelled.er).toBe('97:3');
    expect(labelled.ee).toBeUndefined();
  });
});

describe('the yield check', () => {
  async function yieldWarnings(mass: string, massUnit: string, scale: string, scaleUnit: string): Promise<string[]> {
    const { p } = await openProject();
    const c = p.compound(C0);
    // 1-phenylethan-1-ol, C8H10O: M = 122.16 g/mol (IUPAC 2021 standard atomic weights: C 12.011,
    // H 1.008, O 15.999), so 12.2 mg from 0.100 mmol is 99.9%
    const v = valuesOf(c);
    v.yield = { ...(v.yield as Json), percent: '100', mass, mass_unit: massUnit };
    v.scale = { ...(v.scale as Json), value: scale, unit: scaleUnit };
    const mol = await p.readStructure(c);
    return allWarnings(p, c, p.idReport(), mol ? molFacts(RDKit, mol) : null).filter((w) => w.check === 'yield').map((w) => w.message);
  }

  it('reads a mass in μg and an amount in μmol typed with the Greek mu', async () => {
    expect(await yieldWarnings('12.2', 'mg', '0.100', 'mmol')).toEqual([]);
    expect(await yieldWarnings('122', '\u03bcg', '0.00100', 'mmol')).toEqual([]);
    expect(await yieldWarnings('12.2', 'mg', '100', '\u03bcmol')).toEqual([]);
    expect(await yieldWarnings('122', '\u00b5g', '0.00100', 'mmol')).toEqual([]);
    // (and is checked, not skipped as a unit it doesn't know: 61.1 μg from 1.00 μmol is 50%, not the 100% typed)
    expect(await yieldWarnings('61.1', '\u03bcg', '0.00100', 'mmol')).not.toEqual([]);
    expect(await yieldWarnings('12.2', 'mg', '200', '\u03bcmol')).not.toEqual([]);
  });
});

/** A JCAMP-DX mass spectrum's peak table (JCAMP-DX for mass spectrometry, Appl. Spectrosc. 1994, 48, 1545). */
const jcamp = (rows: string): string => `##TITLE=example\n##JCAMP-DX=5.01\n##DATA TYPE=MASS SPECTRUM\n##PEAK TABLE=(XY..XY)\n${rows}\n##END=\n`;

// (no source needed: the m/z values are made-up numbers for the file reader, not any compound's masses)
describe('mass spectra', () => {
  it('a centroided scan with no intensity anywhere gives no peaks', () => {
    const d = readJcamp(jcamp('123.0446 0\n145.0265 0\n161.0005 0'));
    expect(d.mz).toEqual([]);
  });

  it('numbers in a $$ comment after a line’s data are not peaks', () => {
    // (no source needed: made-up m/z values, as above)
    const d = readJcamp(jcamp('123.0446 100 $$ 999.5 50\n145.0265 40'));
    expect(d.mz).toEqual([123.0446, 145.0265]);
  });
});

describe('references.json', () => {
  it('holding one reference on its own, not a list, is not written over when a reference is added', async () => {
    const f = exampleFolder();
    const one = '{"id": "r-1", "title": "A reference"}';
    f.files.set('references.json', new TextEncoder().encode(one));
    const p = await SiProject.open(f);
    expect(p.warnings.some((w) => w.includes('references.json is not a list'))).toBe(true);
    await expect(p.addReference({ title: 'Another' })).rejects.toThrow(/not saved over/);
    expect(new TextDecoder().decode(f.files.get('references.json'))).toBe(one);
  });

  it('holding null, or a list with an entry that is not a reference, is not written over either', async () => {
    for (const [held, said] of [['null', 'references.json is not a list'], ['["A reference typed as text", {"id": "r-1", "title": "A reference"}]', 'references.json has an entry that isn’t a reference']]) {
      const f = exampleFolder();
      f.files.set('references.json', new TextEncoder().encode(held));
      const p = await SiProject.open(f);
      expect(p.warnings.some((w) => w.includes(said))).toBe(true);
      await expect(p.addReference({ title: 'Another' })).rejects.toThrow(/not saved over/);
      expect(new TextDecoder().decode(f.files.get('references.json'))).toBe(held);
    }
  });
});

describe('a figure paragraph copied in a custom section', () => {
  it('deleted in one place, keeps the figure and its picture for the other', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    const s = p.sections.find((x) => x.type === 'text' && x.folder.includes('reaction-optimizatio'))! as SiSection;
    const rel = await p.addSectionPicture(s, 'structure.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>'));
    s.data.figures = { ...((s.data.figures as Json) ?? {}), 'f-0000abcd': { file: rel } };
    await p.saveSection(s);
    await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\n!figure{f-0000abcd} The product\nBetween.\n!figure{f-0000abcd} The product`);
    await p.deleteTextObject(s, 'figure', 'f-0000abcd');
    const text = await p.readSectionText(s);
    expect(text.split('\n').filter((l) => l.startsWith('!figure{f-0000abcd}')).length).toBe(1);
    expect(Object.keys(s.data.figures as Json)).toContain('f-0000abcd');
    expect(await p.folder.exists(`${s.folder}/${rel}`)).toBe(true);
  });

  it('is asked about as one of its places, not as the figure going to the Trash', async () => {
    const p = await SiProject.open(exampleFolder());
    const s = p.sections.find((x) => x.type === 'text' && x.folder.includes('reaction-optimizatio'))! as SiSection;
    await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\n!figure{f-0000abcd} The product\nBetween.\n!figure{f-0000abcd} The product`);
    document.body.innerHTML = '';
    // (jsdom has no modal dialogs)
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
    const removeObject = (SiMode.prototype as unknown as { removeObject(this: unknown, s: SiSection, kind: 'figure', id: string): Promise<void> }).removeObject;
    const fake = { project: p, commitAll: async () => {}, kindLabels: new Map([['figure:f-0000abcd', 'Figure S2']]), act: async () => { throw new Error('not asked to delete'); } };
    const asked = removeObject.call(fake, s, 'figure', 'f-0000abcd');
    await vi.waitFor(() => expect(document.querySelector('.ask-message')).toBeTruthy());
    const text = document.querySelector('.ask-message')!.textContent!;
    expect(text).toContain('placed 2 times');
    expect(text).not.toContain('Trash');
    [...document.querySelectorAll<HTMLButtonElement>('.ask-buttons button')].find((b) => b.textContent === 'Cancel')!.click();
    await asked;
  });
});

describe('Import SI', () => {
  it('says so when a compound’s structure could not be saved', async () => {
    const para = (markup: string): Rd.Para => Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0].runs));
    const plan = I.analyse([para('**1-Phenylethan-1-ol (2a).** Colorless oil (55 mg, 90%).')]);
    expect(plan.compounds.length).toBe(1);
    // (methane, one carbon, as a V2000 molfile: BIOVIA CTfile Formats 2020)
    plan.compounds[0].structure = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
    plan.compounds[0].use_structure = true;
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    vi.spyOn(p, 'setStructure').mockRejectedValue(new Error('the disk is full'));
    const result = await applyPlan(p, plan, 'si.docx');
    expect(result.created.length).toBe(1);
    expect(result.notes.some((n) => n.includes('2a') && n.includes('structure could not be saved') && n.includes('the disk is full'))).toBe(true);
  });
});

describe('the X-ray structure page', () => {
  async function xrayPage(readOnly: boolean): Promise<{ p: SiProject; s: SiSection; page: SiXrayPage; flashed: string[]; picked: string[]; redraws: () => number }> {
    const { p } = await openProject();
    const s = await p.addSection('xray', 'X-ray');
    // two carbon atoms 1.54 Å apart (the C–C single bond of ethane: CRC Handbook of Chemistry and
    // Physics, Bond Lengths in Organic Compounds) in a 10 Å cubic P1 cell
    await p.folder.writeText(`${s.folder}/x.cif`, 'data_x\n_cell_length_a 10\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_space_group_symop_operation_xyz\n\'x,y,z\'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0.5 0.5 0.5\nC2 C 0.654 0.5 0.5\n');
    s.data.file = 'x.cif';
    await p.saveSection(s);
    p.readOnly = readOnly;
    document.body.innerHTML = '';
    const flashed: string[] = [], picked: string[] = [];
    let redrawn = 0;
    const page = new SiXrayPage({
      project: p, section: s, flash: (m) => { flashed.push(m); }, pickFiles: async (l) => { picked.push(l); return []; }, label: (r) => r, mentionable: () => [],
      compounds: () => [{ id: C0, label: '1' }], idOf: () => '1', redraw: () => { redrawn++; }, copyRich: async () => {},
    });
    document.body.append(page.el);
    await vi.waitFor(() => expect(page.el.querySelector('input[aria-label="CCDC deposition number"]')).toBeTruthy(), { timeout: 3000 });
    return { p, s, page, flashed, picked, redraws: () => redrawn };
  }

  it('changes nothing in a project open read-only', async () => {
    const { s, page, flashed, picked } = await xrayPage(true);
    const shows = page.el.querySelector<HTMLSelectElement>('select:not([aria-label])')!;
    shows.value = C0;
    shows.dispatchEvent(new Event('change'));
    await tick(20);
    expect(s.data.compound ?? '').toBe('');
    await page.command('choose-cif');
    expect(picked).toEqual([]);
    expect(flashed.filter((m) => m.includes('read-only')).length).toBe(2);
  });

  it('puts the section back as it was when a change can’t be saved', async () => {
    const { p, s, page, flashed } = await xrayPage(false);
    vi.spyOn(p, 'saveSection').mockRejectedValue(new Error('the disk is full'));
    const shows = page.el.querySelector<HTMLSelectElement>('select:not([aria-label])')!;
    shows.value = C0;
    shows.dispatchEvent(new Event('change'));
    await tick(20);
    expect(flashed.some((m) => m.includes('could not be saved'))).toBe(true);
    expect(s.data.compound ?? '').toBe('');
  });

  it('draws the page again when a change of a control that doesn’t redraw is refused or put back', async () => {
    // (read-only: the Print the Table checkbox shows the table as still printed)
    const ro = await xrayPage(true);
    const print = [...ro.page.el.querySelectorAll<HTMLLabelElement>('label')].find((l) => l.textContent === 'Print the table')!.querySelector('input')!;
    const before = ro.redraws();
    print.checked = false;
    print.dispatchEvent(new Event('change'));
    await tick(20);
    expect(ro.s.data.table).not.toBe(false);
    expect(ro.redraws()).toBeGreaterThan(before);
    // (a failed save of a typed table value)
    const { p, s, page, redraws } = await xrayPage(false);
    vi.spyOn(p, 'saveSection').mockRejectedValue(new Error('the disk is full'));
    const value = page.el.querySelector<HTMLInputElement>('input[aria-label="CCDC deposition number"]')!;
    const at = redraws();
    value.value = '1234567';
    value.dispatchEvent(new Event('change'));
    await tick(20);
    expect(JSON.stringify(s.data.table_values ?? {})).not.toContain('1234567');
    expect(redraws()).toBeGreaterThan(at);
  });

  it('keeps a later change to the same setting when an earlier save of it fails', async () => {
    const { p, s, page } = await xrayPage(false);
    const real = p.saveSection.bind(p);
    vi.spyOn(p, 'saveSection')
      .mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error('the disk is full')), 30)))
      .mockImplementation(real);
    const [a, b] = [...page.el.querySelectorAll<HTMLInputElement>('.si-xray-value')];
    a.value = 'first';
    a.dispatchEvent(new Event('change'));
    b.value = 'second';
    b.dispatchEvent(new Event('change'));
    await tick(60);
    expect(Object.values(s.data.table_values as Json)).toContain('second');
  });
});
