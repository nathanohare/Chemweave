// @vitest-environment jsdom
//
// SI Project lows, batch 840: each test fails on the code before its fix. Test inputs are built here
// (the SI example project is the hand-written fixture folder in tests/fixtures).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, TRASH_DIR, valuesOf, type Json } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { compileSi, dropDeadLinks, type CompileHost } from '../src/si/compile-doc';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import * as I from '../src/si/si-import';
import { allWarnings } from '../src/si/checks';
import { formatMz, foundIsFromReport, isMeasured, readReport, readXlsx, tableValues, updateFound } from '../src/si/ms-reports';
import { compareStructures, eeValue, sameEe } from '../src/si/ms-check';
import { headerField, tableRecords } from '../src/si/ms-parse';
import { READER_VERSION, wordTable } from '../src/si/ms-read';
import { cloneJson } from '../src/si/pyjson';
import { squareUp } from '../src/si/tables';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { ALL_FIELDS, isFilled } from '../src/si/fields';
import { svgText } from '../src/si/picture-edit';
import { pastedLooks } from '../src/ui/si-paste-html';
import { readSchemeLayout } from '../src/ui/si-scheme';
import { PICTURE_MIME } from '../src/ui/si-picture';
import { SiMode } from '../src/ui/si-mode';
import type { DocObject, DocText } from '../src/document/document';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const facts = async (ms: string[]) => ms.map((m) => molFacts(RDKit, m));
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

function exampleFolder(): MemoryFolder {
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

/** A PNG's signature and header chunk only (PNG specification, 5.2 and 11.2.2): `w` × `h` pixels. */
function pngHeader(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w); dv.setUint32(20, h);
  b.set([8, 2, 0, 0, 0], 24);
  return b;
}

describe('Spectra: a compound whose structure is only a picture', () => {
  it('shows that picture in its spectra’s structure box', async () => {
    const f = exampleFolder();
    f.files.delete(`${C2A}/structure.mol`);
    const c = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
    (c.values as Json).structure = { image_override: 'structure.png', image_source: 'pdf' };
    f.files.set(`${C2A}/compound.json`, new TextEncoder().encode(JSON.stringify(c)));
    f.files.set(`${C2A}/structure.png`, pngHeader(300, 200));
    f.files.set(`${C2A}/spectra/2a_1H.pdf`, new Uint8Array([37, 80, 68, 70]));
    const p = await SiProject.open(f);
    const host: CompileHost = {
      contentsOf: (mol) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
      sizeOf: () => ({ w: 108, h: 79.2 }),
      facts: async (mols) => mols.map(() => null),
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }],
    };
    const got = await compileSi(p, host);
    const objs = Object.values(got.doc.objects) as DocObject[];
    const named = (o: DocObject, start: string) => 'float' in o && !!(o as { float?: { name?: string } }).float?.name?.startsWith(start);
    expect(objs.some((o) => named(o, 'Structure box'))).toBe(true);
    const pic = objs.find((o) => o.kind === 'picture' && named(o, 'Structure ') && !named(o, 'Structure box'));
    expect(pic).toBeTruthy();
  });
});

describe('Import SI: optical rotation at another wavelength', () => {
  it('does not take the wavelength for the temperature', () => {
    // ([α] measured at the mercury line, 546 nm, as well as the sodium D line, 589 nm: IUPAC Gold Book, "specific rotation")
    expect(I.parseRotation('[α]546 +12.3 (c 1.0, CHCl3)').temperature).toBeUndefined();
    expect(I.parseRotation('[α]D20 +12.3 (c 1.0, CHCl3)').temperature).toBe('20');
  });
});

describe('Yield check: kilograms', () => {
  it('reads a mass in kg as 10⁶ mg', async () => {
    // 1-phenylethan-1-ol, C8H10O, MW 122.16 g/mol (PubChem CID 7409): 0.0574 kg (57.4 g) from 0.50 mol (61.08 g) is 94 %
    const p = await SiProject.open(exampleFolder());
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    const [f] = await facts([await p.readStructure(c)]);
    const v = valuesOf(c);
    v.yield = { percent: '94', mass: '0.0574', mass_unit: 'kg' };
    v.scale = { value: '0.50', unit: 'mol' };
    expect(allWarnings(p, c, p.idReport(), f).filter((w) => w.check === 'yield')).toEqual([]);
    // (and a yield that is wrong is still said)
    v.yield = { percent: '50', mass: '0.0574', mass_unit: 'kg' };
    expect(allWarnings(p, c, p.idReport(), f).filter((w) => w.check === 'yield')).toHaveLength(1);
  });
});

describe('HRMS reports', () => {
  it('takes a column headed “Measured m/z” as measured with no calculated column beside it', () => {
    const d = tableValues([['Measured m/z', 'Intensity'], ['181.0497', '100'], ['203.0316', '40']])!;
    expect(isMeasured(d, 181.0497)).toBe(true);
    // (a column headed only “m/z” says nothing of being measured)
    const plain = tableValues([['m/z', 'Intensity'], ['181.0497', '100'], ['203.0316', '40']])!;
    expect(isMeasured(plain, 181.0497)).toBe(false);
  });

  it('reads the peaks of every sheet of an Excel report', () => {
    const cell = (r: number, c: string, t: string) => `<c r="${c}${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const sheet = (rows: string[]) => strToU8(`<worksheet><sheetData>${rows.map((v, i) => `<row r="${i + 1}">${cell(i + 1, 'A', v)}</row>`).join('')}</sheetData></worksheet>`);
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': sheet(['m/z', '100.0754', '200.1612', '300.2471']), 'xl/worksheets/sheet2.xml': sheet(['m/z', '181.0497']) });
    const d = readXlsx(xlsx);
    // (no source needed: made-up peak lists, the values only have to come back as they were written above)
    expect(d.mz).toContain(181.0497);
    expect(d.mz).toContain(100.0754);
  });

  it('keeps a Found m/z filled from a report as filled after rounding to four decimals', () => {
    const mz = 100.0937499;
    const value: Record<string, unknown> = { found: '' };
    expect(updateFound(value, { mz, file: 'report.csv', peak: { mz, intensity: 1, mono: true } as never, ppm: 0, measured: true })).toBe('filled');
    expect(value.found).toBe(formatMz(mz));
    expect(foundIsFromReport(value)).toBe(true);
  });
});

describe('Manuscript Check', () => {
  it('compares the inequality sign of an ee with a converted er', () => {
    // ee = (major − minor)/(major + minor): 95:5 er is 90 % ee (IUPAC Gold Book, "enantiomeric excess")
    expect(sameEe(eeValue('<90% ee')!, eeValue('>95:5 er')!)).toBe(false);
    expect(sameEe(eeValue('>90% ee')!, eeValue('>95:5 er')!)).toBe(true);
  });

  it('says an isotope label difference is one, not a difference of stereochemistry', async () => {
    // ethanol and ethan-2,2,2-d3-ol: InChIKeys share the first block; the second holds the stereo and isotopic layers
    // (IUPAC InChI Technical Manual, InChIKey)
    const mol = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };
    expect((await compareStructures(facts, '[2H]C([2H])([2H])CO', mol('CCO')))[0]).toBe('isotope');
    // ((R)- and (S)-1-phenylethan-1-ol still differ in their stereochemistry)
    expect((await compareStructures(facts, 'C[C@@H](O)c1ccccc1', mol('C[C@H](O)c1ccccc1')))[0]).toBe('stereo');
  });
});

/** A project with a Custom section and its text; `objects` adds figures and tables to it. */
async function customSection(text: (fig: string) => string, table?: (fig: string) => Json) {
  const f = new MemoryFolder('Example');
  const p0 = await SiProject.create(f, 'Example SI');
  const s0 = await p0.addSection('text', 'Methods');
  const fig = await p0.addTextFigure(s0, pngHeader(40, 30), 'png');
  if (table) await p0.addTextTable(s0, table(fig));
  await p0.writeSectionText(s0, text(fig));
  const j = new JournalFolder(f);
  const p = await SiProject.open(j);
  return { f, p, s: p.sections.find((x) => x.id === s0.id)!, fig };
}

describe('Custom sections: a figure and a table with one id', () => {
  it('gives each its own editor', async () => {
    const { p, s } = await customSection((fig) => `!figure{${fig}}\n!table{${fig}}`, (fig) => ({ id: fig, header_rows: 0, columns: [], rows: [[{ text: 'A' }]], footnotes: [] }));
    document.body.innerHTML = '<div id="work"></div>';
    try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
    const base: Record<string, unknown> = {
      flash: () => {}, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
      analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}),
      openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    };
    const mode = new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick: { kind: 'section', id: s.id } } } as never);
    for (let i = 0; i < 40 && !document.querySelector('.si-table-card'); i++) await tick(20);
    expect(document.querySelectorAll('.si-table-card')).toHaveLength(1);
    expect(document.querySelectorAll('.si-figure-card')).toHaveLength(1);
  });
});

describe('Custom sections: tables and their placements', () => {
  const table = (fig: string): Json => ({ id: 't-1', header_rows: 0, columns: [{ width: 2 }], rows: [[{ text: fig ? 'A' : '' }]], footnotes: [] });

  it('keeps a change made elsewhere to what the table editor did not change', async () => {
    const { p, s } = await customSection(() => '!table{t-1}', table);
    const loaded = (await p.readTable(s, 't-1'))!;
    const base = JSON.parse(JSON.stringify(loaded)) as Json;
    // (the Live Preview drags the column wider meanwhile)
    await p.writeTable(s, { ...loaded, columns: [{ width: 5 }] });
    const mine = JSON.parse(JSON.stringify(loaded)) as Json;
    (mine.rows as Json[][])[0][0] = { text: 'B' };
    await p.saveTableEdits(s, 't-1', mine, undefined, base);
    const back = (await p.readTable(s, 't-1'))!;
    expect(back.columns).toEqual([{ width: 5 }]);
    expect((back.rows as Json[][])[0][0]).toEqual({ text: 'B' });
    // (and the editor's own copy has it, for its next save)
    expect(mine.columns).toEqual([{ width: 5 }]);
  });

  it('takes every placement of a deleted table out of the text', async () => {
    const { p, s } = await customSection(() => 'Before\n!table{t-1}\nBetween\n!align{center} !table{t-1}\nAfter', table);
    // (placed twice, the first Delete takes only its first place and the table stays for the other,
    // as for a copied paragraph; the second takes the last place and the table with it, leaving no
    // placement that names a table that is gone)
    await p.deleteTextObject(s, 'table', 't-1');
    expect(await p.readSectionText(s)).toBe('Before\nBetween\n!align{center} !table{t-1}\nAfter');
    expect(await p.readTable(s, 't-1')).toBeTruthy();
    await p.deleteTextObject(s, 'table', 't-1');
    expect(await p.readSectionText(s)).toBe('Before\nBetween\nAfter');
  });

  it('reads placements as the text prints them: a line that is no placement gives no Trash caption', async () => {
    const { p, s } = await customSection(() => 'Before\n!align{center}  !table{t-1} cap', table);
    await p.deleteTextObject(s, 'table', 't-1');
    const [e] = await listTrash(p);
    expect(String(e.info.caption ?? '')).not.toContain('!table');
  });

  it('restores an older Trash entry’s caption that starts like a heading as text', async () => {
    const { f, p, s } = await customSection(() => '!table{t-1} Runs', table);
    await p.deleteTextObject(s, 'table', 't-1');
    const [e] = await listTrash(p);
    // (as an older Chemweave wrote it: the caption taken from its line as it was, not escaped)
    const at = `${TRASH_DIR}/${e.id}/entry.json`;
    const info = JSON.parse(new TextDecoder().decode(await f.readBytes(at) ?? new Uint8Array())) as Json;
    info.caption = '# of runs';
    await f.writeText(at, JSON.stringify(info));
    await restoreFromTrash(p, e.id);
    const s2 = p.sections.find((x) => x.id === s.id)!;
    const ids = [...(await p.readSectionText(s2)).matchAll(/!table\{([^}]*)\}/g)].map((m) => m[1]);
    const back = (await p.readTable(s2, ids[0]))!;
    expect(back.caption).toBe('\\# of runs');
  });
});

describe('Re-checked lows of the SI core and screens reviews', () => {
  it('counts a required ee as filled with its value alone', () => {
    const ee = ALL_FIELDS.get('ee')!;
    expect(isFilled(ee, { value: '94% ee', method: 'HPLC' })).toBe(true);
    expect(isFilled(ee, { method: 'HPLC' })).toBe(false);
  });

  it('reads a UTF-16 big-endian SVG in that byte order', () => {
    const text = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) { bytes[2 + 2 * i] = text.charCodeAt(i) >> 8; bytes[3 + 2 * i] = text.charCodeAt(i) & 0xff; }
    expect(svgText(bytes)).toContain('<svg');
  });

  it('reads a PDF report with bytes before its header as a PDF', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('%PDF-1.4\n%%EOF\n')]);
    // (aspirin, C9H8O4, [M+H]+ C9H9O4+ calculated 181.0495: monoisotopic mass 180.0423, PubChem CID 2244, plus a proton 1.0073)
    const d = await readReport(bytes, 'report.pdf', async () => 'HRMS (ESI) m/z: [M+H]+ calcd for C9H9O4 181.0495; found 181.0497.');
    expect(d.mz).toContain(181.0497);
  });

  it('reads an “NMR yield” column apart from the isolated yield', () => {
    expect(headerField('NMR yield (%)')).toBe('yield_nmr');
    expect(headerField('GC yield')).toBe('yield_nmr');
    expect(headerField('Yield (%)')).toBe('yield');
  });

  it('leaves the text of an SVG’s style and title out of pasted text', () => {
    const got = pastedLooks('<p>Benzene</p><svg><style>.bond{stroke:#000}</style><title>Ring</title></svg>');
    expect(got.text).toContain('Benzene');
    expect(got.text).not.toContain('stroke');
    expect(got.text).not.toContain('Ring');
  });

  it('keeps a Scheme Layout number box left empty at its value', () => {
    const got = readSchemeLayout({ scale_pct: '', fit: 'wrap' });
    expect('scale_pct' in got).toBe(false);
    expect(readSchemeLayout({ scale_pct: '80' }).scale_pct).toBe(80);
  });

  it('shows WebP pictures on the SI pages', () => {
    expect(PICTURE_MIME.webp).toBe('image/webp');
  });

  it('drops a dead link inside a table cell', () => {
    const t = {
      runs: [{ text: 'See the table.' }], paras: [{}],
      objects: { 1: { kind: 'table', table: { rows: [[{ runs: [{ text: '2a', link: '#si_c_gone', underline: true }] }]] } } },
    } as unknown as DocText;
    const out = dropDeadLinks(t, { underline: true });
    const run = (out.objects[1] as Extract<DocObject, { kind: 'table' }>).table.rows[0][0].runs[0];
    expect(run.link).toBeUndefined();
    expect(run.text).toBe('2a');
  });
});

describe('Review round', () => {
  it('says (R)- and (S)-forms with the same isotope label differ in their stereochemistry', async () => {
    // (R)- and (S)-ethan-1-d-1-ol: the stereocentre is one only by its deuterium, and both carry it
    // (IUPAC Recommendations 2013, P-82 and P-93: isotopically substituted compounds and their CIP descriptors)
    const mol = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };
    expect((await compareStructures(facts, 'C[C@H]([2H])O', mol('C[C@@H]([2H])O')))[0]).toBe('stereo');
    // (and a label on one side only is still an isotope difference)
    expect((await compareStructures(facts, '[2H]C([2H])([2H])CO', mol('CCO')))[0]).toBe('isotope');
  });

  it('reads a results table whose only yield is an NMR yield', () => {
    // (no source needed: a made-up table, the values only have to come back as they were written)
    const t = wordTable([['Entry', 'Product', 'NMR yield (%)'], ['1', '2a', '85b']]);
    expect(t).not.toBeNull();
    expect(t!.rows[0].fields.yield_nmr).toBe('85');
    const [rec] = tableRecords(t!);
    expect(rec.yield_nmr).toBe('85');
    expect(rec.yield).toBeUndefined();
  });

  it('takes a yield column whose header names HPLC for the ee as the isolated yield', () => {
    expect(headerField('Yield (%) / ee (HPLC)')).toBe('yield');
    expect(headerField('qNMR yield')).toBe('yield_nmr');
    expect(headerField('Yield (GC, %)')).toBe('yield_nmr');
  });

  it('reads a zip or CSV report that mentions %PDF- as what it is', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
    const zipped = zipSync({ 'readme.txt': [strToU8('Report'), { level: 0 }], 'report.pdf': [pdf, { level: 0 }] });
    const z = await readReport(zipped, 'reports.zip', async () => '');
    expect(z.message ?? '').toContain('zip archive');
    // (aspirin, C9H8O4, [M+H]+ C9H9O4+ calculated 181.0495: monoisotopic mass 180.0423, PubChem CID 2244, plus a proton 1.0073; 181.0497 a made-up found value)
    const csv = strToU8('Note,exported from %PDF-to-CSV\nm/z,Intensity\n181.0497,100\n182.0530,10\n');
    const d = await readReport(csv, 'peaks.csv', async () => '');
    expect(d.mz).toContain(181.0497);
  });

  it('leaves an Excel sheet of numbers alone out when another sheet has an m/z header', () => {
    const cell = (r: number, c: string, t: string) => `<c r="${c}${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const sheet = (rows: string[]) => strToU8(`<worksheet><sheetData>${rows.map((v, i) => `<row r="${i + 1}">${cell(i + 1, 'A', v)}</row>`).join('')}</sheetData></worksheet>`);
    // (no source needed: made-up lists; the second is a calibration list with no header)
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': sheet(['m/z', '181.0497']), 'xl/worksheets/sheet2.xml': sheet(['250.123', '251.456', '252.789', '253.012']) });
    const d = readXlsx(xlsx);
    expect(d.mz).toContain(181.0497);
    expect(d.mz).not.toContain(250.123);
  });

  it('keeps the table editor’s filled-in cells when its file has short rows', async () => {
    const ragged = (): Json => ({ id: 't-1', header_rows: 0, columns: [], rows: [[{ text: 'A' }, { text: 'B' }], [{ text: 'C' }]], footnotes: [] });
    const { p, s } = await customSection(() => '!table{t-1}', ragged);
    await p.writeTable(s, ragged());
    const loaded = (await p.readTable(s, 't-1'))!;
    squareUp(loaded);
    const base = JSON.parse(JSON.stringify(loaded)) as Json;
    const mine = JSON.parse(JSON.stringify(loaded)) as Json;
    (mine.columns as Json[])[0] = { width: 3 };
    await p.saveTableEdits(s, 't-1', mine, undefined, base);
    expect((mine.rows as Json[][])[1]).toHaveLength(2);
    expect(((await p.readTable(s, 't-1'))!.rows as Json[][])[1]).toHaveLength(2);
  });

  it('shows a picture-only compound’s picture in the Spectra page’s structure box', async () => {
    const f = exampleFolder();
    f.files.delete(`${C2A}/structure.mol`);
    const c0 = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
    (c0.values as Json).structure = { image_override: 'structure.png', image_source: 'pdf' };
    f.files.set(`${C2A}/compound.json`, new TextEncoder().encode(JSON.stringify(c0)));
    f.files.set(`${C2A}/structure.png`, pngHeader(300, 200));
    f.files.set(`${C2A}/spectra/2a_1H.pdf`, new Uint8Array([37, 80, 68, 70]));
    const p = await SiProject.open(f);
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    document.body.innerHTML = '';
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: async (g) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.append(page.el);
    for (let i = 0; i < 100 && !page.el.querySelector('.si-spectra-struct'); i++) await tick(10);
    const box = page.el.querySelector('.si-spectra-struct')!;
    expect(box.querySelector('img')).toBeTruthy();
    expect(box.textContent).not.toContain('No structure');
  });

  it('leaves the text of an SVG’s description, metadata and definitions out of pasted text', () => {
    const got = pastedLooks('<p>Benzene</p><svg><desc>Drawn ring</desc><metadata>Made by a program</metadata><defs><text>marker</text></defs></svg>');
    expect(got.text).toContain('Benzene');
    expect(got.text).not.toContain('Drawn ring');
    expect(got.text).not.toContain('Made by');
    expect(got.text).not.toContain('marker');
  });

  it('does not check the yield of a mass in a unit it does not know', async () => {
    // 1-phenylethan-1-ol, C8H10O, MW 122.16 g/mol (PubChem CID 7409): any percent, the unit "lb" is not one the check reads
    const p = await SiProject.open(exampleFolder());
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    const [f] = await facts([await p.readStructure(c)]);
    const v = valuesOf(c);
    v.yield = { percent: '50', mass: '0.0574', mass_unit: 'lb' };
    v.scale = { value: '0.50', unit: 'mol' };
    expect(allWarnings(p, c, p.idReport(), f).filter((w) => w.check === 'yield')).toEqual([]);
  });
});

describe('Outside review round', () => {
  it('says isotope labels on different atoms are an isotope difference, not one of stereochemistry', async () => {
    // ethan-2-d-1-ol and ethan-1-d-1-ol: one deuterium each, on different carbons (positional isotopomers;
    // IUPAC Recommendations 2013, P-82.2: isotopically substituted compounds)
    const mol = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };
    expect((await compareStructures(facts, '[2H]CCO', mol('CC([2H])O')))[0]).toBe('isotope');
    // ((R)- and (S)-ethan-1-d-1-ol still differ in their stereochemistry)
    expect((await compareStructures(facts, 'C[C@H]([2H])O', mol('C[C@@H]([2H])O')))[0]).toBe('stereo');
  });

  it('copies a table file with nested "__proto__" keys once per object, not twice', () => {
    // (no source needed: made-up data; a getter counts how often the deepest object is copied)
    let reads = 0;
    const leaf = Object.defineProperty({}, 'n', { get: () => { reads++; return 1; }, enumerable: true });
    let v: object = leaf;
    for (let i = 0; i < 12; i++) { const o = {}; Object.defineProperty(o, '__proto__', { value: v, enumerable: true, writable: true, configurable: true }); v = o; }
    const copy = cloneJson(v) as Record<string, unknown>;
    expect(reads).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(copy, '__proto__')).toBe(true);
  });

  it('reads an optical rotation measured at another wavelength with its wavelength, never as [α]D', () => {
    // ([α] measured at the mercury line, 546 nm, as well as the sodium D line, 589 nm: IUPAC Gold Book, "specific rotation")
    expect(I.parseRotation('[α]546 +12.3 (c 1.0, CHCl3)')).toEqual({ value: '+12.3', wavelength: '546', c: '1.0', solvent: 'CHCl3' });
    expect(I.parseRotation('[α]546 20 = +12.3 (c 1.0, CHCl3)')).toMatchObject({ value: '+12.3', wavelength: '546', temperature: '20' });
    // (589 nm is the D line itself)
    expect(I.parseRotation('[α]589 20 = +12.3 (c 1.0, CHCl3)')).toMatchObject({ value: '+12.3', temperature: '20' });
    expect(I.parseRotation('[α]D20 +12.3 (c 1.0, CHCl3)')).toMatchObject({ value: '+12.3', temperature: '20' });
  });

  it('keeps a plain peak of one Excel sheet that equals a calculated mass on another sheet', () => {
    // (no source needed: made-up peak lists, the values only have to come back as they were written)
    const cell = (r: number, c: string, t: string) => `<c r="${c}${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const sheet = (rows: string[][]) => strToU8(`<worksheet><sheetData>${rows.map((row, i) => `<row r="${i + 1}">${row.map((v, k) => cell(i + 1, 'AB'[k], v)).join('')}</row>`).join('')}</sheetData></worksheet>`);
    const xlsx = zipSync({
      'xl/worksheets/sheet1.xml': sheet([['m/z'], ['181.0497'], ['203.0316']]),
      'xl/worksheets/sheet2.xml': sheet([['Calculated m/z', 'Measured m/z'], ['181.0497', '181.0499']]),
    });
    const d = readXlsx(xlsx);
    // (no source needed: the made-up values written above)
    expect(d.mz).toContain(181.0499);
    expect(d.mz).toContain(181.0497);
  });

  it('reads the manuscript again now that yields are read differently', () => {
    // (the NMR and GC yield columns are read on their own since reader version 7)
    expect(READER_VERSION).toBeGreaterThanOrEqual(7);
  });

  it('reads an NMR yield header with a long run of spaces quickly', () => {
    // (no source needed: a made-up header; the time only has to stay short)
    const s = `yield${'\u00a0'.repeat(60000)}x`;
    const t0 = performance.now();
    headerField(s);
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it('reads "quant." in an NMR yield column', () => {
    // (no source needed: a made-up table, the values only have to come back as they were written)
    const t = wordTable([['Entry', 'Product', 'NMR yield (%)'], ['1', '2a', 'quant.']]);
    const [rec] = tableRecords(t!);
    expect(rec.yield_nmr).toBe('quant.');
  });

  it('keeps a structure PDF’s page warning when Compile reads only its first page', async () => {
    const f = exampleFolder();
    f.files.delete(`${C2A}/structure.mol`);
    const c0 = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
    (c0.values as Json).structure = { image_override: 'structure.pdf', image_source: 'pdf' };
    f.files.set(`${C2A}/compound.json`, new TextEncoder().encode(JSON.stringify(c0)));
    f.files.set(`${C2A}/structure.pdf`, new Uint8Array([37, 80, 68, 70]));
    f.files.set(`${C2A}/spectra/2a_1H.pdf`, new Uint8Array([37, 80, 68, 70]));
    const p = await SiProject.open(f);
    const pages = [{ src: 'data:image/png;base64,AAAA', w: 300, h: 200, of: 2 }, { src: '', w: 300, h: 200, of: 2, failed: true }];
    const host: CompileHost = {
      contentsOf: () => null,
      sizeOf: () => ({ w: 108, h: 79.2 }),
      facts: async (mols) => mols.map(() => null),
      pdfPages: async (_b, most) => pages.slice(0, most ?? pages.length),
    };
    // (an earlier drawing of all its pages, In Line with Text, found that page 2 could not be drawn)
    p.noteUndrawnPages('c-26c39a99', 'structure', 'structure.pdf', [2], 2);
    await compileSi(p, host);
    expect(p.undrawnPages.get('c-26c39a99')?.get('structure\nstructure.pdf')).toEqual([2]);
  });
});
