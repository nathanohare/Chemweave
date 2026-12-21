// @vitest-environment jsdom
//
// SI Project lows, batch 1188: each fix has its own test, which fails on the code before it. Test
// inputs are built here (the SI example project is the hand-written fixture folder in tests/fixtures).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, SiProjectError, valuesOf, type Json, type SiSection } from '../src/si/project';
import { ALL_FIELDS } from '../src/si/fields';
import { molFacts } from '../src/si/chem';
import { allWarnings } from '../src/si/checks';
import { compileSi, labelKey, objectLabelSets, type CompileHost } from '../src/si/compile-doc';
import { readableStart } from '../src/io/cdxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { clipboardDrawing, OWN_FORMAT } from '../src/io/clipboard';
import { ACS_1996 } from '../src/style';
import * as E from '../src/si/scheme-edit';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';
import { applyPlan } from '../src/si/si-import-apply';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader, readDocx } from '../src/si/ms-read';
import { checkAgainstSi, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import { insertText } from '../src/si/custom-text';
import { FORMAT_KEY, merge, pastedCells } from '../src/si/tables';
import { addFormat, applyPreviewFormats } from '../src/si/preview-format';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { SiManuscriptPage, newManuscriptState } from '../src/ui/si-manuscript';
import { addManuscriptFile } from '../src/si/ms-check';
import { dashboardGrid } from '../src/ui/si-dashboard';
import { projectScope } from '../src/si/dashboard';
import { readList } from '../src/si/si-import-refs';
import { askImport } from '../src/ui/si-import-dialog';
import type { DocText } from '../src/document/document';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); await loadCdxmlReader(); }, 60000);
beforeEach(() => {
  document.body.innerHTML = '';
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
});
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown): Promise<void> => { for (let i = 0; i < 200 && !f(); i++) await tick(10); };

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

/** The example project with 1-phenylethanol's structure only a PDF picture, and a spectrum. */
async function pdfStructureProject(): Promise<SiProject> {
  const f = exampleFolder();
  f.files.delete(`${C2A}/structure.mol`);
  const c = JSON.parse(new TextDecoder().decode(f.files.get(`${C2A}/compound.json`))) as Json;
  (c.values as Json).structure = { image_override: 'structure.pdf', image_source: 'pdf' };
  f.files.set(`${C2A}/compound.json`, strToU8(JSON.stringify(c)));
  f.files.set(`${C2A}/structure.pdf`, strToU8('%PDF structure'));
  f.files.set(`${C2A}/spectra/2a_1H.pdf`, strToU8('%PDF spectrum'));
  return SiProject.open(f);
}
/** A PDF drawn: the structure's has two pages of 100 × 80 pt, a spectrum's one. */
const pdfPages = async (b: Uint8Array): Promise<{ src: string; w: number; h: number; of?: number }[]> => (new TextDecoder().decode(b).includes('structure')
  ? [{ src: 'data:image/png;base64,STRUCT', w: 100, h: 80, of: 2 }] : [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }]);
const compileHost: CompileHost = {
  contentsOf: (mol) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
  sizeOf: () => ({ w: 108, h: 79.2 }),
  facts: async (mols) => mols.map(() => null),
  pdfPages,
};

/** A folder in memory whose writes and moves the tests can refuse (as a file open in another program). */
class FailingFolder extends MemoryFolder {
  fail: ((rel: string) => boolean) | null = null;
  failMove: ((from: string, to: string) => boolean) | null = null;
  async writeText(rel: string, text: string): Promise<void> { if (this.fail?.(rel)) throw new Error(`could not write ${rel}`); return super.writeText(rel, text); }
  async move(from: string, to: string): Promise<void> { if (this.failMove?.(from, to)) throw new Error(`could not move ${from}`); return super.move(from, to); }
}
// (a two-carbon chain as a molfile: no chemistry is checked here)
const ETHANE = '\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  END';

/** The SI window over a project, with a stand-in for the rest of the app; what it says goes to `said`. */
function openMode(p: SiProject, pick: Json): { mode: SiMode; said: string[] } {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const said: string[] = [];
  const base: Record<string, unknown> = {
    flash: (m: string) => { said.push(m); }, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}),
    openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  const mode = new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
  mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } } as never);
  return { mode, said };
}

/** A PNG's signature and header chunk only (PNG specification, 5.2 and 11.2.2): `w` × `h` pixels. */
function pngHeader(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w); dv.setUint32(20, h);
  b.set([8, 2, 0, 0, 0], 24);
  return b;
}

/** A Custom section with a figure and a table that share an id, as an older project can have. */
async function sharedId(): Promise<{ p: SiProject; s: SiSection; id: string }> {
  const f = new MemoryFolder('Example');
  const p0 = await SiProject.create(f, 'Example SI');
  const s0 = await p0.addSection('text', 'Methods');
  const id = await p0.addTextFigure(s0, pngHeader(40, 30), 'png');
  await p0.addTextTable(s0, { id, header_rows: 0, columns: [], rows: [[{ text: 'A' }]], footnotes: [] });
  await p0.writeSectionText(s0, `First words\n!figure{${id}}\nMore words\n!table{${id}}`);
  const p = await SiProject.open(new JournalFolder(f));
  return { p, s: p.sections.find((x) => x.id === s0.id)!, id };
}

describe('Custom sections: a figure and a table with one id', () => {
  it('gives each its own label', async () => {
    const { p, s, id } = await sharedId();
    const { byKind } = await objectLabelSets(p);
    expect(byKind.get(labelKey('figure', id))).toBe('Figure S1');
    expect(byKind.get(labelKey('table', id))).toBe('Table S1');
    openMode(p, { kind: 'section', id: s.id });
    await until(() => document.querySelector('.si-table-card')?.textContent?.includes('Table S1'));
    expect(document.querySelector('.si-table-card')!.textContent).not.toContain('Figure S1');
    expect(document.querySelector('.si-figure-card')!.textContent).toContain('Figure S1');
  });

  it('Go To Text on each goes to its own line in the text', async () => {
    const { p, s, id } = await sharedId();
    const { mode } = openMode(p, { kind: 'section', id: s.id });
    await until(() => document.querySelector('.si-table-card') && document.querySelector('.si-figure-card'));
    const went: string[] = [];
    const m = mode as unknown as { goToTag(box: unknown, kind: string, id: string): void; tables: { host: { goToText(id: string): void } }[]; figures: { host: { goToText(id: string): void } }[] };
    m.goToTag = (_b, kind, cid) => { went.push(`${kind}:${cid}`); };
    m.tables[0].host.goToText(id);
    m.figures[0].host.goToText(id);
    expect(went).toEqual([`table:${id}`, `figure:${id}`]);
  });

  it('a deleted figure comes back from the Trash as a figure, beside the table', async () => {
    const { p, s, id } = await sharedId();
    await p.deleteTextObject(s, 'figure', id);
    expect(await p.readSectionText(s)).not.toContain('!figure');
    const [e] = await listTrash(p);
    await restoreFromTrash(p, e.id);
    const s2 = p.sections.find((x) => x.id === s.id)!;
    const text = await p.readSectionText(s2);
    expect(text).toMatch(/!figure\{/);
    expect(text).toContain(`!table{${id}}`);
    const back = /!figure\{([^}]*)\}/.exec(text)![1];
    const file = String(((s2.data.figures as Json)[back] as Json).file);
    expect(await p.folder.exists(`${s2.folder}/${file}`)).toBe(true);
  });
});

/** In the import window: the page of what has this ID. */
function openRow(id: string): void {
  [...document.querySelectorAll<HTMLElement>('dialog button, dialog [role="treeitem"], dialog .si-imp-row, dialog li')].find((x) => x.textContent?.includes(id))?.click();
}

// (a ChemDraw drawing whose second atom is an element list, N or O, with no label text; CDXML, the n object's NodeType ElementList)
const listedCdxml = (label = '', listed = true): string => '<?xml version="1.0"?><CDXML><page id="1">'
  + `<fragment id="2" BoundingBox="10 10 38 10"><n id="3" p="10 10"/><n id="4" p="24 10"${listed ? ' NodeType="ElementList" ElementList="7 8"' : ''}/><n id="6" p="38 10"/><b id="5" B="3" E="4"/><b id="7" B="4" E="6"/></fragment>`
  + (label ? `<t id="9" p="20 40" BoundingBox="18 32 30 42"><s font="3" size="10">${label}</s></t>` : '') + '</page></CDXML>';

describe('ChemDraw element lists', () => {
  it('Paste Structure on a scheme page refuses a drawing with one', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Products');
    const k = await p.addScheme(s.id);
    const said: string[] = [];
    let listed = true, read = 0;
    const page = new SiSchemePage({
      project: p, scheme: k, flash: (m) => { said.push(m); }, label: (r) => r, mentionable: () => [], contentsOf: () => null,
      molfileOf: () => { read++; return { molblock: ETHANE }; }, pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
      readClipboard: async () => ({ kind: 'drawing', doc: clipboardDrawing(OWN_FORMAT, strToU8(listedCdxml('', listed)))! }) as never,
      idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {},
    });
    const box = E.editorData(k).steps[0].products[0];
    page.picked = { kind: 'box', id: String(box.id), where: E.editorData(k).steps[0].id };
    await page.command('paste');
    expect(said.join(' ')).toMatch(/element list/);
    expect(read).toBe(0);
    expect(await E.boxMol(p, k, box)).toBe('');
    // (the same drawing without the list is taken)
    listed = false;
    await page.command('paste');
    expect(await E.boxMol(p, k, box)).toContain('V2000');
  });

  it('Import SI keeps the drawing’s picture for a compound drawn with one', async () => {
    const plan = I.analyse([]);
    const picture = strToU8('emf');
    plan.objects = [{ kind: 'chemdraw', prog: 'ChemDraw.Document.6.0', name: '', picture, picture_name: 'image1.emf', group: 0, width_in: null, cdx: cdxmlToCdx(listedCdxml()) }];
    plan.compounds = [I.newCompound('3a', 'Listed')];
    plan.own_objects = [[...plan.objects]];
    await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: cdxmlMolfile });
    const [c] = plan.compounds;
    expect(c.structure).toBe('');
    // (the import window shows it, to be left out by hand)
    void askImport(plan, { paras: [], notes: [] } as never, { pictureOf: () => null, analyze: async () => null, sections: () => [] } as never);
    openRow('3a');
    expect(document.querySelector('dialog')!.textContent).toContain('only its picture');
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const got = await applyPlan(p, plan, 'si.docx', { pictureFor: async () => [pngHeader(30, 20), '.png', null, ''] });
    const made = p.compound(got.created[0]);
    expect(p.hasStructure(made)).toBe(false);
    const file = String((valuesOf(made).structure as Json | undefined)?.image_override ?? '');
    expect(file).not.toBe('');
    expect(await p.folder.exists(`${made.folder}/${file}`)).toBe(true);
  });
});

describe('A damaged ChemDraw file', () => {
  it('with many unclosed comments is read quickly', () => {
    const text = `<?xml version="1.0"?><CDXML><page id="1">${'<!-- '.repeat(60000)}`;
    const t0 = performance.now();
    expect(readableStart(text)).toContain('<CDXML');
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('Moving a compound that can’t be saved', () => {
  it('puts it back where it was, in the folder and on both pages', async () => {
    const f = new FailingFolder('P');
    const p = await SiProject.create(f, 'P');
    const a = await p.addSection('data', 'Products'), b = await p.addSection('data', 'Reagents');
    const c = await p.addCompound(a.id, undefined, 'Benzyl alcohol');
    const was = c.folder;
    f.fail = (rel) => rel === `${b.folder}/section.json`;
    await expect(p.moveCompound(c.id, b.id, 0)).rejects.toThrow(/could not write/);
    f.fail = null;
    expect(p.section(a.id).items.map((x) => x.id)).toEqual([c.id]);
    expect(p.section(b.id).items).toEqual([]);
    expect(p.compound(c.id).folder).toBe(was);
    const again = await SiProject.open(f);
    expect(again.section(a.id).items.map((x) => x.id)).toEqual([c.id]);
    expect(again.section(b.id).items).toEqual([]);
  });
});

describe('Old files that can’t go to the Trash', () => {
  it('are said after the change', async () => {
    const f = new FailingFolder('P');
    const p = await SiProject.create(new JournalFolder(f), 'P');
    const s = await p.addSection('data', 'Products');
    const k = await p.addScheme(s.id);
    const id = String(E.editorData(k).steps[0].products[0].id);
    await E.setBoxStructure(p, k, id, ETHANE);
    const { mode, said } = openMode(p, { kind: 'section', id: s.id });
    f.failMove = (from) => from.includes('/editor/');
    await mode.change(p, 'Remove Structure', () => E.removeBox(p, k, id));
    await tick(20);
    expect(said.join(' ')).toMatch(/could not be moved to the Trash/);
    expect(E.findBox(k, id)).toBeNull();
    // (said once)
    said.length = 0;
    f.failMove = null;
    await mode.change(p, 'Add Box', () => E.addBox(p, k, E.START));
    await tick(20);
    expect(said).toEqual([]);
  });
});

describe('HRMS by EI with [M+H]+ in the Adduct box', () => {
  it('says to clear the box to use the radical ion', async () => {
    // methyl benzoate C8H8O2 (PubChem CID 7150), from NIST monoisotopic masses (¹²C 12, ¹H 1.00782503223,
    // ¹⁶O 15.99491461957) and the electron's mass (CODATA 2018, 0.000548579909065 u): [M]+• 136.0519
    const m = RDKit.get_mol('COC(=O)c1ccccc1');
    const mol = m.get_molblock() as string;
    m.delete();
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Products');
    const c = await p.addCompound(s.id, undefined, 'Methyl benzoate');
    await p.setStructure(c, mol);
    const facts = molFacts(RDKit, mol);
    const said = (hrms: Json): string => { valuesOf(c).hrms = hrms; return allWarnings(p, c, p.idReport(), facts).filter((w) => w.check === 'hrms').map((w) => w.message).join('\n'); };
    await p.addField(c, { key: 'hrms' });
    expect(said({ ionization: 'EI', adduct: '[M+H]+', found: '136.0520' })).toMatch(/clear the Adduct box/);
    expect(said({ ionization: 'EI', adduct: '', found: '136.0520' })).toBe('');
    expect(said({ ionization: 'ESI', adduct: '[M+H]+', found: '136.0520' })).not.toMatch(/Adduct box/);
  });
});

describe('A structure kept as a PDF picture', () => {
  it('with more pages: the note on the spectra says which page the structure box shows', async () => {
    const got = await compileSi(await pdfStructureProject(), compileHost);
    const note = got.notes.filter((n) => n.includes('structure.pdf') && n.includes('Spectra')).join('\n');
    expect(note).toContain('2 pages');
    expect(note).not.toContain('In Line with Text');
  });

  it('shows in the Spectra page’s structure box', async () => {
    const p = await pdfStructureProject();
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages, contentBox: async () => null, inkMap: async () => null,
      act: async (g: () => Promise<unknown>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.append(page.el);
    await until(() => page.el.querySelector('.si-spectra-struct'));
    expect(page.el.querySelector<HTMLImageElement>('.si-spectra-struct img')?.src).toContain('STRUCT');
  });
});

describe('Checking a document against the SI', () => {
  it('takes “rac” for a compound with no ee in the SI as nothing to say', () => {
    const cell = (text: string, look = {}) => ({ runs: [{ text, ...look }] });
    const b = new DocBuilder();
    b.text('Table 1. Scope', {});
    b.endPara({});
    b.table({ kind: 'table', table: { cols: [60, 60, 60], head: 1, rows: [[cell('Entry'), cell('Product'), cell('ee (%)')], [cell('1'), cell('2a', { bold: true }), cell('rac')], [cell('2'), cell('2b', { bold: true }), cell('95')]] } }, {});
    const view = { title: 'SI', targets: ['2a', '2b'].map((l) => ({ key: `k${l}`, kind: 'compound', label: l, caption: '', mark: '' })), pages: new Map(), data: new Map([['k2a', {}], ['k2b', {}]]) } as unknown as SiView;
    const found = checkAgainstSi(b.finish({}), view).filter((x) => x.what === 'ee');
    // (a measured ee the SI doesn't have is still said)
    expect(found.map((x) => x.id)).toEqual(['2b']);
  });
});

describe('Import SI', () => {
  const para = (text: string) => Rd.newPara([Rd.R(text)]);

  it('makes no empty section when no compound is ticked', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const before = p.sections.length;
    const plan = I.analyse([]);
    plan.compounds = [I.newCompound('3a', 'Benzyl alcohol')];
    plan.compounds[0].keep = false;
    plan.own_objects = [[]];
    const got = await applyPlan(p, plan, 'si.docx');
    expect(got.sections).toEqual([]);
    expect(p.sections).toHaveLength(before);
  });

  it('links the citations in what a general procedure’s blanks are filled with', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const plan = I.analyse([
      Rd.newPara([Rd.R('General Procedure A: Reduction', true)]),
      para('To a solution of the ketone (1.0 equiv) in MeOH was added NaBH4 (1.5 equiv).'),
    ]);
    const c = I.newCompound('3a', '1-Phenylethanol');
    c.gp_key = plan.gps[0].key;
    c.gp_values = { 'starting material': 'acetophenone[1]' };
    c.gp_sentence = 'Prepared according to General Procedure A from acetophenone[1].';
    plan.compounds = [c];
    plan.own_objects = [[]];
    plan.references = [...readList(['(1) Smith, J. Org. Synth. 1950, 1, 1.'])];
    const got = await applyPlan(p, plan, 'si.docx');
    const v = valuesOf(p.compound(got.created[0])).procedure as { values: Record<string, string> };
    expect(v.values['starting material']).toMatch(/^acetophenone@cite\{/);
  });

  it('leaves out a drawing deleted with Track Changes on', () => {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const pic = (rid: string) => `<w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:embed="${rid}"/></w:drawing></w:r>`;
    const doc = `<w:document xmlns:w="${W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>`
      + `<w:p><w:r><w:t>Words</w:t></w:r><w:del w:id="1" w:author="Researcher">${pic('r1')}</w:del><w:moveFrom w:id="2" w:author="Researcher">${pic('r1')}</w:moveFrom>${pic('r2')}</w:p></w:body></w:document>`;
    const rel = (id: string, t: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${t}"/>`;
    const bytes = zipSync({
      'word/document.xml': strToU8(doc),
      'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('r1', 'media/old.png')}${rel('r2', 'media/new.png')}</Relationships>`),
      'word/media/old.png': pngHeader(10, 10), 'word/media/new.png': pngHeader(20, 20),
    });
    const names = Rd.readSiDocx('si.docx', bytes).paras.flatMap((x) => x.objects.map((o) => o.picture_name));
    expect(names).toEqual(['media/new.png']);
  });

  it('shows a WebP picture found in the document as one', async () => {
    const URLs = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const types: string[] = [];
    const kept = [URLs.createObjectURL, URLs.revokeObjectURL];
    URLs.createObjectURL = (b: Blob) => { types.push(b.type); return 'blob:x'; };
    URLs.revokeObjectURL = () => {};
    try {
      const plan = I.analyse([]);
      const c = I.newCompound('3a', 'Benzyl alcohol');
      c.picture_pdf = strToU8('RIFF....WEBP');
      c.picture_ext = '.webp';
      plan.compounds = [c];
      plan.own_objects = [[]];
      void askImport(plan, { paras: [], notes: [] } as never, { pictureOf: () => null, analyze: async () => null, sections: () => [] } as never);
      openRow('3a');
      await until(() => types.length);
      expect(types).toContain('image/webp');
    } finally { [URLs.createObjectURL, URLs.revokeObjectURL] = kept; }
  });
});

describe('Custom text', () => {
  it('typed over several lines after a section break adds no more breaks', () => {
    const t = { runs: [{ text: 'One\nTwo' }], paras: [{ section: { orient: 'landscape' } }, {}], objects: {} } as unknown as DocText;
    const got = insertText(t, 3, ' more\nand more');
    expect(got.paras).toHaveLength(3);
    expect(got.paras.filter((x) => (x as Json).section)).toHaveLength(1);
  });
});

describe('Tables of a Custom section', () => {
  it('merged with a merged cell keep that cell’s border at their edge', () => {
    // B1:B2 is merged already, with a line along its bottom; A1:B2 is merged into one
    const line = { style: 'single', width: 1, color: '#000000' };
    const t: Json = { id: 't-1', header_rows: 0, columns: [], footnotes: [], rows: [[{ text: 'A' }, { text: 'B', rowspan: 2, [FORMAT_KEY]: { borders: { right: line } } }], [{ text: 'C' }, null]] };
    // (the block's first row holds the merged cell itself; from the second row up, its right edge is a covered cell's)
    const u: Json = { id: 't-2', header_rows: 0, columns: [], footnotes: [], rows: [[{ text: 'A', colspan: 2, [FORMAT_KEY]: { borders: { bottom: line } }, rowspan: 2 }, null], [null, null], [{ text: 'C' }, { text: 'D' }]] };
    merge(t, { r: 0, c: 0, rows: 2, cols: 2 });
    merge(u, { r: 0, c: 0, rows: 3, cols: 2 });
    const right = (((t.rows as Json[][])[0][0][FORMAT_KEY] as Json | undefined)?.borders as Json | undefined)?.right;
    expect(right).toEqual(line);
    // B1:C1 merged across, its line at the right; merged with A1, the block's right edge is C1, covered by B1
    const w: Json = { id: 't-3', header_rows: 0, columns: [], footnotes: [], rows: [[{ text: 'A' }, { text: 'B', colspan: 2, [FORMAT_KEY]: { borders: { right: line } } }, null]] };
    merge(w, { r: 0, c: 0, rows: 1, cols: 3 });
    expect((((w.rows as Json[][])[0][0][FORMAT_KEY] as Json | undefined)?.borders as Json | undefined)?.right).toEqual(line);
  });

  it('take a pasted cell that starts with spaces and “##” as those words', () => {
    const [[cell]] = pastedCells([[{ runs: [{ text: '  ## runs' }] }]] as never);
    expect(String(cell.text)).toMatch(/^\\#/);
  });
});

describe('Live Preview formatting', () => {
  it('a subscript turned off again does not bring back the superscript it took the place of', () => {
    const src = 's:s1|text', text = 'H2O';
    let items = addFormat([], src, text, 1, 2, { sup: true } as never);
    items = addFormat(items, src, text, 1, 2, { sub: true } as never);
    items = addFormat(items, src, text, 1, 2, { sub: false } as never);
    const doc = { runs: [{ text }], paras: [{}], objects: {} } as unknown as DocText;
    const got = applyPreviewFormats(doc, [{ start: 0, end: 3, src }], [], items);
    expect(got.runs.some((r) => r.sup || r.sub)).toBe(false);
  });
});

describe('Manuscript Check', () => {
  it('reads the text of a Word text box once', () => {
    const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const body = `<w:p><w:r><w:t>Before </w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><w:txbxContent>${p('compound 2a, 94% yield')}</w:txbxContent></w:drawing></mc:Choice>`
      + `<mc:Fallback><w:pict><w:txbxContent>${p('compound 2a, 94% yield')}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body>${body}</w:body></w:document>`;
    const src = readDocx('ms.docx', zipSync({ 'word/document.xml': strToU8(xml) }));
    expect(src.error ?? '').toBe('');
    expect(JSON.stringify(src).split('94').length - 1).toBe(JSON.stringify(readDocx('ms.docx', zipSync({ 'word/document.xml': strToU8(xml.replace(/<mc:Fallback>.*<\/mc:Fallback>/, '')) }))).split('94').length - 1);
  });

  it('Remove File that failed is not said to be done', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    await addManuscriptFile(p, 'ms.txt', strToU8('words'));
    const said: string[] = [];
    const state = newManuscriptState();
    const page = new SiManuscriptPage({
      project: p, flash: (m) => { said.push(m); }, pickFiles: async () => [], openDocuments: () => [], smiles: async () => null, facts: async () => [],
      // (as the SI window's: a failure is said there, not thrown)
      act: async () => { said.push('Could not save the change'); }, openAt: () => {}, resultChanged: () => {},
    }, state);
    await until(() => (page as unknown as { names: string[] }).names.length);
    state.file = 'ms.txt';
    await page.command('ms-remove');
    expect(said.join('\n')).toContain('Could not save');
    expect(said.join('\n')).not.toContain('Moved ms.txt');
    expect(state.file).toBe('ms.txt');
  });
});

describe('A damaged project file', () => {
  it('deleting a spectrum that names no file keeps the compound’s other files', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Products');
    const c = await p.addCompound(s.id, undefined, 'Benzyl alcohol');
    await p.folder.writeText(`${c.folder}/spectra/3a_1H.pdf`, 'a spectrum');
    valuesOf(c).spectra = [{ file: '', type: '1H' }, { file: '3a_1H.pdf', type: '1H' }];
    await p.saveCompound(c);
    await p.removeAttachment(c, ALL_FIELDS.get('spectra')!, '');
    expect(await p.folder.exists(`${c.folder}/spectra/3a_1H.pdf`)).toBe(true);
    expect((valuesOf(c).spectra as Json[]).map((x) => x.file)).toEqual(['3a_1H.pdf']);
    expect(await listTrash(p)).toHaveLength(0);
  });
});

describe('Captions', () => {
  it('keep a mentioned compound’s ID in what a document’s cross-reference shows', async () => {
    const p = await SiProject.open(exampleFolder());
    const s = p.sections.find((x) => x.id === 's-c1aa3466')!;
    const t = (await p.readTable(s, 't-1ece4eb2'))!;
    await p.writeTable(s, { ...t, caption: 'Reduction to @{c-26c39a99} over time' });
    const got = await compileSi(p, compileHost);
    const target = got.targets.find((x) => x.kind === 'table')!;
    expect(target.caption).toMatch(/^Reduction to 2a over time/);
  });
});

describe('The menu of compounds after “@”', () => {
  it('puts the mention where the “@” was typed when the caret has moved since', () => {
    const saved: string[] = [];
    const box = new SiRichBox('', { label: () => '2a', mentionable: () => [{ id: 'c-1', label: '2a', text: '1-Phenylethanol' }], changed: (t) => { saved.push(t); } });
    document.body.append(box.el);
    box.el.textContent = 'Made from @2a';
    const node = box.el.firstChild!;
    getSelection()!.collapse(node, 13);
    Range.prototype.getBoundingClientRect ??= () => ({ left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0 }) as DOMRect;
    box.el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const item = document.querySelector<HTMLButtonElement>('.si-mention-menu button')!;
    getSelection()!.collapse(node, 4);
    item.click();
    expect(box.el.textContent!.trim()).toBe('Made from 2a');
    expect(saved.at(-1)).toMatch(/^Made from @\{?c-1/);
  });
});

describe('Dashboard columns', () => {
  it('stay as they were when a drag is cancelled', async () => {
    const p = await SiProject.open(exampleFolder());
    const c = p.compounds[0];
    const resized: unknown[] = [], moved: unknown[] = [];
    const wrap = dashboardGrid({
      project: p, scope: projectScope(p), rows: [{ compound: c, id: '2a', name: 'x', idWarnings: [], filled: 0, total: 0, missing: [], cells: new Map(), checks: new Map(), flags: 0, warnings: 0 }], colors: {} as never, showSection: true, picture: () => null, open: () => {},
      columns: { resize: (...a) => { resized.push(a); }, move: (...a) => { moved.push(a); }, menu: () => {} },
    } as never);
    document.body.append(wrap);
    const th = wrap.querySelector<HTMLElement>('th[data-col="name"]')!;
    th.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 20, height: 20 }) as DOMRect;
    th.setPointerCapture = () => {};
    const fire = (type: string, x: number) => th.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, button: 0, buttons: 1 }), { pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
    fire('pointerdown', 99);
    fire('pointermove', 160);
    expect(th.style.width).toBe('161px');
    fire('pointercancel', 0);
    expect(resized).toEqual([]);
    expect(th.style.width).toBe('');
    // (a drag let go still counts)
    fire('pointerdown', 99);
    fire('pointermove', 160);
    fire('pointerup', 160);
    expect(resized).toEqual([['name', 161]]);
    expect(moved).toEqual([]);
  });
});

describe('Delete with the Spectra section picked', () => {
  it('says why it can’t be deleted without asking first', async () => {
    const p = await SiProject.open(new JournalFolder(exampleFolder()));
    const { mode, said } = openMode(p, { kind: 'section', id: 's-d79a6040' });
    void mode.run('delete');
    await until(() => said.length || document.querySelector('.ask-message'));
    expect(document.querySelector('.ask-message')).toBeNull();
    expect(said.join(' ')).toContain('The Spectra section can’t be deleted');
    await expect(p.deleteSection('s-d79a6040')).rejects.toBeInstanceOf(SiProjectError);
  });
});
