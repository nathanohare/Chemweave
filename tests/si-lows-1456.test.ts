// @vitest-environment jsdom
//
// SI Project lows (coordination batch 1456): spectra with no intensity, pictures whose file gives a
// resolution no picture has, the web Reload notice's words, compound numbers in a header or footer,
// a figure's line that prints as text, NMR headings from the Live Link, and pages that stay locked in
// a read-only project.
//
// The projects are made here, with textbook compounds; every value typed into them is made up for the
// test, and nothing here checks a chemistry value the program works out.
import { crc32 } from '../src/render/image-header';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8 } from 'fflate';

type Field = { name: string; value?: string; options?: { value: string; label: string }[] };
const asked: { title: string; fields: Field[] }[] = [];
let answers: Record<string, string> | null = {};
vi.mock('../src/ui/ask', async (load) => ({
  ...(await load<object>()),
  ask: vi.fn(async (title: string, fields: Field[]) => { asked.push({ title, fields }); return answers && { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...answers }; }),
}));

import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, type SiCompound } from '../src/si/project';
import { readReportBytes, summary } from '../src/si/ms-reports';
import { shownDpi } from '../src/render/images';
import { misplacedObjects, parseMarkup } from '../src/si/markup';
import { markupSrc } from '../src/si/preview-edit';
import { projectWarnings } from '../src/si/project-warnings';
import { planNmr, planField } from '../src/si/live-si';
import { WebUpdates } from '../src/ui/web-update';
import { closeNotice } from '../src/ui/keep-ui';
import { allowSiRead, DocSiUI, type DocSiHost } from '../src/ui/doc-si';
import { DocFile } from '../src/document/doc-file';
import { fieldTexts, newDocument, type DocText } from '../src/document/document';
import { lineForReview } from '../src/ui/si-import-dialog';
import { SiMode } from '../src/ui/si-mode';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('a mass spectrum with no peaks', () => {
  // (no source needed: the m/z values are made-up numbers for the file readers, not any compound's masses)
  it('says so in its report’s line, for a JCAMP-DX file and an MGF file', () => {
    const jcamp = strToU8('##TITLE=example\n##JCAMP-DX=5.01\n##DATA TYPE=MASS SPECTRUM\n##PEAK TABLE=(XY..XY)\n123.0446 0\n145.0265 0\n##END=\n');
    expect(summary(readReportBytes(jcamp, 'a.jdx'))).toMatch(/its spectrum has no peak with any intensity/);
    const ions = 'BEGIN IONS\nTITLE=example\n123.0446 0\n145.0265 0\nEND IONS\n';
    expect(summary(readReportBytes(strToU8(ions), 'a.mgf'))).toMatch(/its spectrum has no peak with any intensity/);
    expect(summary(readReportBytes(strToU8(ions + ions), 'a.mgf'))).toMatch(/its 2 spectra have no peak with any intensity/);
  });

  it('isn’t said of a spectrum whose intensities are real but give no peak', () => {
    const said = (rows: string[]): string => summary(readReportBytes(strToU8(['BEGIN IONS', 'TITLE=example', ...rows, 'END IONS', ''].join('\n')), 'a.mgf'));
    // (mzML that says it is profile data, with two points or an intensity that only rises: no top to pick)
    const b64 = (v: number[]): string => Buffer.from(new Float64Array(v).buffer).toString('base64');
    const array = (acc: string, v: number[]): string => `<binaryDataArray encodedLength="0"><cvParam accession="MS:1000523"/><cvParam accession="MS:1000576"/><cvParam accession="${acc}"/><binary>${b64(v)}</binary></binaryDataArray>`;
    const mzml = (mz: number[], y: number[]): string => summary(readReportBytes(strToU8(`<?xml version="1.0"?><mzML><run><spectrumList count="1"><spectrum index="0" defaultArrayLength="${mz.length}"><cvParam accession="MS:1000511" value="1"/><cvParam accession="MS:1000128"/><binaryDataArrayList count="2">${array('MS:1000514', mz)}${array('MS:1000515', y)}</binaryDataArrayList></spectrum></spectrumList></run></mzML>`), 'a.mzML'));
    const real = [mzml([100, 100.01], [500, 900]), mzml([100, 100.01, 100.02], [1, 2, 3]), mzml([100, 100.01, 100.02], [NaN, NaN, NaN]), mzml([0, 0], [5, 9]), said(['0 500', '0 900'])];
    for (const m of real) { expect(m).toMatch(/no peaks could be found/); expect(m).not.toContain('any intensity'); }
    for (const m of [mzml([100, 100.01, 100.02], [0, 0, 0]), mzml([100, 100.01], [0, -1]), said(['100 0'])]) expect(m).toContain('no peak with any intensity');
  });
});

describe('a picture whose file gives a resolution no picture has', () => {
  const be = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (type: string, data: number[]): number[] => [...be(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, ...be(crc32(Uint8Array.from([...[...type].map((c) => c.charCodeAt(0)), ...data])))];
  /** A 200 × 100 PNG with its resolution in pixels a meter (pHYs: PNG 1.2, 4.2.4.2). */
  const png = (perMeter: number): Uint8Array => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(200), ...be(100), 8, 6, 0, 0, 0]), ...chunk('pHYs', [...be(perMeter), ...be(perMeter), 1]), ...chunk('IEND', [])]);
  /** A 200 × 100 JPEG's start: its JFIF header (JFIF 1.02: unit 1 an inch, 2 a centimeter) and frame header. */
  const jpeg = (unit: number, density: number): Uint8Array => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, unit, density >> 8, density & 255, density >> 8, density & 255, 0, 0,
    0xff, 0xc0, 0, 11, 8, 0, 100, 0, 200, 1, 1, 0x11, 0, 0xff, 0xd9]);

  it('is not sized by it in the SI', () => {
    // 1 pixel a meter is 0.0254 dpi; 4 billion a meter is 101.6 million
    expect(shownDpi(png(1), 'image/png')).toBeNull();
    expect(shownDpi(png(4_000_000_000), 'image/png')).toBeNull();
    expect(shownDpi(jpeg(1, 2), 'image/jpeg')).toBeNull();
    expect(shownDpi(jpeg(2, 60000), 'image/jpeg')).toBeNull();
    // 11811 pixels a meter is 299.9994 dpi (11811 × 0.0254); 118 a centimeter is 299.72 (118 × 2.54)
    expect(shownDpi(png(11811), 'image/png')?.x).toBeCloseTo(299.9994, 3);
    expect(shownDpi(jpeg(1, 300), 'image/jpeg')?.x).toBe(300);
    // (film and drum scans are made at thousands of dots an inch)
    for (const dpi of [6400, 9600, 12000]) expect(shownDpi(jpeg(1, dpi), 'image/jpeg')?.x).toBe(dpi);
    expect(shownDpi(jpeg(2, 118), 'image/jpeg')?.x).toBeCloseTo(299.72, 5);
  });
});

describe('Web version: the Reload notice while it waits', () => {
  afterEach(() => { closeNotice('web-update'); vi.useRealTimers(); });
  it('says what becomes of work begun after it was shown', async () => {
    vi.useFakeTimers();
    let dirty = false, uncopyable = false;
    const fetcher = (async () => new Response(JSON.stringify({ build: 'new' }))) as typeof fetch;
    const u = new WebUpdates({ finishTyping: () => {}, anyDirty: () => dirty, recoveryOn: () => true, keepForReload: async () => false, reloading: () => {}, uncopyable: () => uncopyable }, 'old', fetcher);
    await u.check();
    const text = (): string => document.querySelector('.keep-notice p')?.textContent ?? '';
    expect(text()).toBe('A newer version of Chemweave has been published. Reload to use it.');
    const button = document.querySelector<HTMLButtonElement>('.keep-notice button')!;
    dirty = true;
    vi.advanceTimersByTime(5000);
    expect(text()).toContain('copied first');
    uncopyable = true;
    vi.advanceTimersByTime(5000);
    expect(text()).toContain('Save your SI projects first');
    // (the same notice, its buttons where they were)
    expect(document.querySelector('.keep-notice button')).toBe(button);
    // once it is closed nothing keeps running
    closeNotice('web-update');
    vi.advanceTimersByTime(5000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('References: SI Compound and SI Reference', () => {
  const view = { title: 'Example SI', targets: [{ key: 'kA', kind: 'compound', label: '1', caption: 'acetanilide', mark: '' }, { key: 'kB', kind: 'compound', label: '2', caption: 'ethanol', mark: '' }], pages: new Map(), data: new Map() };
  const flashes: string[] = [];
  const inserted: unknown[] = [];
  function ui(t: Partial<DocText>): { f: DocFile; si: DocSiUI } {
    const path = '/example/si.chemsi';
    allowSiRead(path);
    const f = new DocFile({ ...newDocument(), ...t, siLink: { path, title: 'Example SI' } } as DocText);
    const host = { file: () => f, ed: () => f.box?.ed ?? f.ed, insertObject: (o: unknown) => { inserted.push(o); return 1; }, flash: (m: string) => { flashes.push(m); }, focus: () => {}, si: () => ({ open: () => [], pick: async () => null, view: async () => view, openCompound() {}, openProject() {}, renumber: async () => 0 }) } as unknown as DocSiHost;
    return { f, si: new DocSiUI(host) };
  }
  beforeEach(() => { flashes.length = 0; inserted.length = 0; asked.length = 0; answers = {}; });

  it('say that a header or footer can’t hold one, and insert nothing', async () => {
    const { f, si } = ui({});
    expect(f.editHf(0, 'header')).toBeTruthy();
    await si.insertCompound();
    await si.insertReference();
    expect(asked).toEqual([]);
    expect(inserted).toEqual([]);
    expect(flashes).toHaveLength(2);
    for (const m of flashes) expect(m).toMatch(/can’t go in a header or footer/);
    // (why: a number that is only in a header gets no text to show)
    expect(fieldTexts({ ...f.t, runs: [{ text: 'Text' }], objects: { 9: { kind: 'seq', name: 'Compound' } } } as never).get(9)).toBeUndefined();
  });

  it('offer the number a new compound gets where the caret is, in a table cell', async () => {
    const cell = (runs: unknown[]): unknown => ({ runs });
    // (a compound number, then a table: the caret in its second cell, after the number in its first)
    const { f, si } = ui({
      runs: [{ text: '\uFFFC', obj: 1 }, { text: ' and ' }, { text: '\uFFFC', obj: 2 }],
      objects: { 1: { kind: 'seq', name: 'Compound' }, 2: { kind: 'table', table: { cols: [100, 100], rows: [[cell([{ text: '\uFFFC', obj: 3 }]), cell([{ text: 'x' }])]] } }, 3: { kind: 'seq', name: 'Compound' } },
    } as never);
    f.ed.anchor = f.ed.focus = 0;
    expect(f.editCell(2, 0, 1)).toBeTruthy();
    await si.insertCompound();
    const as = asked.flatMap((a) => a.fields).find((x) => x.name === 'as');
    expect(as?.options?.[0].label).toBe('A new compound number (3)');
  });
});

describe('a figure’s line that prints as text', () => {
  it('is found when an alignment isn’t read, or spaces come before the marker', () => {
    const found = (t: string): string[] => misplacedObjects(t).map((m) => `${m.kind} ${m.id}`);
    expect(found('!align{middle} !figure{f1}\n  !table{t1}\n!align{center} # !figure{f2} and more')).toEqual(['figure f1', 'table t1', 'figure f2']);
    expect(found('!figure{f1}\n!align{center}  !figure{f4}\n!align{center} !figure{f2}\nSee !figure{f3}.\n!align{center} Text\n!align{middle} Text')).toEqual([]);
  });

  it('is found however its marker is mistyped, and nothing else is', () => {
    const ids = (t: string): string[] => misplacedObjects(t).map((m) => m.id);
    const before = ['', ' ', '# ', '### ', '!align{middle} ', '!Align{middle} ', '!align {center} ', '!align{center}  ', '!align{center} # ', '# !align{center} '];
    const markers = ['!figure{f1}', '!Figure{f1}', '!FIGURE{f1}', '!figure {f1}', '! figure{f1}', '!Table{f1}', '!image {f1}'];
    for (const x of before) for (const m of markers) {
      const line = `${x}${m} A caption`;
      const p = parseMarkup(line)[0];
      const read = p.figure !== undefined || p.table !== undefined || p.image !== undefined;
      expect([line, ids(line)]).toEqual([line, read ? [] : ['f1']]);
    }
    expect(ids('\\!figure{f1}\n!figures{f1}\n!Figure 1 shows it.\n# Heading\n!align{middle} Text !figure{f1}\nfigure{f1}\n!figure f1\n!figure{f1')).toEqual([]);
  });

  it('is quoted in part when it is very long', async () => {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    const s = await p.addSection('text', 'Procedures');
    await p.writeSectionText(s, `!Figure{${'x'.repeat(5000)}}\n`);
    const w = (await projectWarnings(p)).filter((x) => x.message.includes('prints as text'));
    expect(w).toHaveLength(1);
    expect(w[0].message.length).toBeLessThan(500);
  });

  it('is in the project’s warnings, with how to write it', async () => {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    const s = await p.addSection('text', 'Procedures');
    await p.writeSectionText(s, 'Text before.\n!align{middle} !figure{f1}\n');
    const w = (await projectWarnings(p)).filter((x) => x.message.includes('prints as text'));
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('!align{center}');
  });
});

describe('Live Link: an NMR report’s heading', () => {
  it('in lower case or with no mass number is refused, with how to write it', async () => {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    const s = await p.addSection('data', 'Characterization');
    await p.setIdTable(s.id, ['1']);
    const c = await p.addCompound(s.id, undefined, 'acetanilide');
    const plan = (text: string, nucleus?: string): unknown => planNmr({ p, ids: p.idReport() }, { compound: c.id, nucleus, text });
    expect(() => plan('1h nmr (400 MHz, CDCl3) δ 7.49 (d, 2H).', '1H')).toThrow(/Write it as "1H NMR"/);
    expect(() => plan('H NMR (400 MHz, CDCl3) δ 7.49 (d, 2H).', '1H')).toThrow(/Write it as "1H NMR"/);
    expect(() => plan('C NMR (101 MHz, CDCl3) δ 168.5.', '13C')).toThrow(/Write it as "13C NMR"/);
    expect(() => plan('1H NMR (400 MHz, CDCl3) δ 7.49 (d, 2H).')).not.toThrow();
    expect(() => plan('(400 MHz, CDCl3) δ 7.49 (d, 2H).', '1H')).not.toThrow();
  });
});

describe('Live Link: what is and isn’t an NMR heading', () => {
  const project = async (): Promise<{ p: SiProject; c: SiCompound }> => {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    const s = await p.addSection('data', 'Characterization');
    await p.setIdTable(s.id, ['1']);
    return { p, c: await p.addCompound(s.id, undefined, 'acetanilide') };
  };
  const refused = (p: SiProject, c: SiCompound, text: string, nucleus: string): boolean => {
    try { planNmr({ p, ids: p.idReport() }, { compound: c.id, nucleus, text }); return false; } catch (e) { expect((e as Error).message).toContain(`Write it as "${nucleus} NMR"`); return true; }
  };

  it('takes a sentence that only begins as a heading does, and refuses the headings', async () => {
    const { p, c } = await project();
    const after = [' (400 MHz, CDCl3) δ 7.49 (d, 2H).', ': δ 7.49 (d, 2H).', ' δ 7.49 (d, 2H).', ' 400 MHz, CDCl3, δ 7.49.'];
    const heads: [string, string][] = [['1h nmr', '1H'], ['H NMR', '1H'], ['h-nmr', '1H'], ['H1 NMR', '1H'], ['H-1 NMR', '1H'], ['proton NMR', '1H'], ['Proton nmr', '1H'], ['D NMR', '2H'], ['Deuterium NMR', '2H'], ['C13 NMR', '13C'], ['Carbon-13 NMR', '13C'], ['c nmr', '13C'], ['13c{1h} nmr', '13C'], ['F NMR', '19F'], ['P NMR', '31P'], ['Phosphorus NMR', '31P']];
    for (const [h, n] of heads) for (const a of after) expect([h + a, refused(p, c, h + a, n)]).toEqual([h + a, true]);
    const sentences: [string, string][] = [['P NMR spectroscopy showed one signal at δ 30.', '31P'], ['F NMR yield was 50%.', '19F'], ['Proton NMR data matched the literature (400 MHz).', '1H'], ['By NMR (400 MHz), pure.', '1H'], ['No NMR: insoluble.', '1H'], ['(400 MHz, CDCl3) δ 7.49.', '1H'], ['1H NMR (400 MHz, CDCl3) δ 7.49.', '1H']];
    for (const [t, n] of sentences) expect([t, refused(p, c, t, n)]).toEqual([t, false]);
  });

  it('lets a report the compound has already be set back as it is, or given a label', async () => {
    const { p, c } = await project();
    const old = 'H NMR (400 MHz, CDCl3) δ 7.49 (d, 2H).';
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: '', text: old }]);
    const ctx = { p, ids: p.idReport() };
    const add = { nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 168.5.' };
    const set = (value: unknown[]): unknown => planField(ctx, { compound: c.id, field: 'nmr', value });
    expect(() => set([{ id: 'r-1', nucleus: '1H', text: old }, add])).not.toThrow();
    expect(() => planNmr(ctx, { compound: c.id, id: 'r-1', nucleus: '1H', text: old, label: 'major' })).not.toThrow();
    // (a new one, or one changed, is still refused)
    expect(() => set([{ id: 'r-1', nucleus: '1H', text: old }, { nucleus: '13C', text: 'C NMR (101 MHz) δ 168.5.' }])).toThrow(/Write it as "13C NMR"/);
    expect(() => planNmr(ctx, { compound: c.id, id: 'r-1', nucleus: '1H', text: old.replace('7.49', '7.50'), replace: true })).toThrow(/Write it as "1H NMR"/);
  });
});

describe('Import SI’s review of a section’s text', () => {
  it('shows a figure by its label with an alignment before it too', () => {
    const figs = new Map([['f1', { label: 'Figure S1' }], ['t1', { label: '' }]]) as never;
    expect(lineForReview('!figure{f1} A caption', figs)).toBe('[Figure S1: A caption]');
    expect(lineForReview('!align{center} !figure{f1} A **bold** caption', figs)).toBe('[Figure S1: A bold caption]');
    expect(lineForReview('!table{t1}  Data', figs)).toBe('[table: Data]');
    expect(lineForReview('!figure{f9} gone', figs)).toBe('gone');
    expect(lineForReview('# *Heading*', figs)).toBe('Heading');
  });
});

describe('small rules kept in one place', () => {
  it('a compound’s name isn’t typed as marked-up text', () => {
    expect(markupSrc('c:c-1|name|text')).toBe(false);
    expect(markupSrc('c:c-1|nmr|text')).toBe(true);
  });
});

describe('an X-ray page in a project open read-only', () => {
  it('has every box and checkbox locked', async () => {
    const f = new MemoryFolder('Example SI');
    const made = await SiProject.create(f, 'Example SI');
    const s = await made.addSection('xray', 'X-ray');
    // two carbon atoms 1.54 Å apart (the C–C single bond of ethane: CRC Handbook of Chemistry and
    // Physics, Bond Lengths in Organic Compounds) in a 10 Å cubic P1 cell
    await made.attachSectionFile(s, 'x.cif', strToU8(`data_x
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x, y, z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.1 0.1 0.1
C2 C 0.254 0.1 0.1
`));
    const p = await SiProject.open(new JournalFolder(f), { readOnly: true });
    document.body.innerHTML = '<div id="work"></div>';
    localStorage.setItem('si.livePreview', 'off');
    const base: Record<string, unknown> = {
      flash: () => {}, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
      analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}),
      openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    };
    const mode = new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick: { kind: 'section', id: s.id } } } as never);
    await tick(150);
    const page = document.querySelector('.si-xray')!;
    expect(page).toBeTruthy();
    const boxes = [...page.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
    expect(boxes.some((b) => b.type === 'checkbox')).toBe(true);
    expect(boxes.some((b) => b.type !== 'checkbox')).toBe(true);
    expect(boxes.filter((b) => !b.disabled && !b.readOnly).map((b) => b.outerHTML)).toEqual([]);
    expect([...page.querySelectorAll<HTMLElement>('[contenteditable="true"]')]).toEqual([]);
  });
});
