// @vitest-environment jsdom
//
// SI Project batch 1510: each fix has its own test, which fails on the code before it. The projects
// and manuscripts are made here; every value typed into them is made up and only has to come back
// as it was written, except the one mass, which has its source beside it.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { DocBuilder } from '../src/io/doc-build';
import type { DocText } from '../src/document/document';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, fieldKeys, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { compileSi, type CompileHost, type SiTarget } from '../src/si/compile-doc';
import { compoundBlock, nmrSentence, stateAndYield } from '../src/si/blocks';
import { autoValues } from '../src/si/procedures';
import { chargeRuns, plain } from '../src/si/format';
import { adductDisplay, molFacts, parseAdduct } from '../src/si/chem';
import { checkAgainstSi, linkTypedIds, useSiValue, type SiData, type SiView } from '../src/si/manuscript';
import { undrawnPagesMessage } from '../src/si/checks';
import * as Custom from '../src/si/custom-text';
import { planNmr, planField, type LiveSiContext } from '../src/si/live-si';
import { pictureContentBox } from '../src/render/pdf-page';
import * as rt from '../src/richtext';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

const host: CompileHost = { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) };
/** A project with a Data section and one compound, 1a. */
async function project(): Promise<{ p: SiProject; c: SiCompound; ctx: LiveSiContext }> {
  const p = await SiProject.create(new MemoryFolder('Example'), 'Example SI');
  const s = await p.addSection('data', 'Synthesis');
  await p.setIdTable(s.id, ['1a']);
  const c = await p.addCompound(s.id, undefined, 'acetanilide');
  return { p, c, ctx: { p, ids: p.idReport() } as LiveSiContext };
}
const OPTS = { facts: null, helpers: true, leave: { words: [] } } as unknown as Parameters<typeof compoundBlock>[3];
/** The compiled paragraphs with words in them: text, style and breaks. */
async function compiled(p: SiProject): Promise<{ text: string; style: string; breaks: boolean }[]> {
  const { doc } = await compileSi(p, host);
  return rt.plainText(doc.runs).split('\n').map((text, i) => ({ text, style: doc.paras[i]?.style ?? '', breaks: !!(doc.paras[i]?.pageBreak || doc.paras[i]?.section) })).filter((x) => x.text.trim());
}

describe('a yield kept as "quant."', () => {
  it('prints without a % sign in the compound\'s data and in the {yield} of a procedure sentence', async () => {
    const { p, c } = await project();
    await p.setValue(c, 'physical_state', { text: 'colorless oil' });
    await p.setValue(c, 'yield', { percent: 'quant.', mass: '57.4', mass_unit: 'mg' });
    expect(plain(stateAndYield(c))).toBe('Colorless oil (57.4 mg, quant.).');
    expect(plain(autoValues(c, {}).yield)).toBe('quant.');
    await p.setValue(c, 'yield', { percent: '>95' });
    expect(plain(stateAndYield(c))).toBe('Colorless oil (>95%).');
    expect(plain(autoValues(c, {}).yield)).toBe('>95%');
  });
});

describe('a PDF page drawn without one of its pictures', () => {
  it('is said in the compile\'s notes, by page', async () => {
    const { p } = await project();
    const s = await p.addSection('file', 'Scan');
    s.data.file = 'scan.pdf';
    await p.folder.writeBytes(`${s.folder}/scan.pdf`, new Uint8Array([1]));
    const page = { src: 'data:image/png;base64,AAAA', w: 100, h: 100 };
    const { notes } = await compileSi(p, { ...host, pdfPages: async () => [page, { ...page, incomplete: true }] });
    expect(notes.join('\n')).toContain('a picture on page 2 of scan.pdf could not be read and is missing from the document');
    // (and is a warning of the project, as a page that could not be drawn is)
    expect(p.undrawnPages.get(s.id)?.get('file\nscan.pdf')).toEqual([-2]);
    expect(undrawnPagesMessage('scan.pdf', [1, -2])).toMatch(/^Page 1 of scan\.pdf could not be drawn, .* A picture on page 2 of scan\.pdf could not be read, so it is missing from the compiled SI\. Check the PDF/);
  });
});

const bold = { bold: true };
const target = (key: string, label: string): SiTarget => ({ key, kind: 'compound', label, caption: '', mark: '' });
const view = (data: Record<string, SiData>): SiView => ({ title: 'SI', targets: Object.keys(data).map((k) => target(k, k)), pages: new Map(), data: new Map(Object.entries(data)) });
const cell = (text: string, look = {}) => ({ runs: text ? [{ text, ...look }] : [] });
/** A manuscript with one table: Entry, Product and columns under `heads` (rows of headings), and 2a's row. */
function table(heads: string[][], values: string[]): DocText {
  const b = new DocBuilder();
  b.text('Table 1. Scope', {});
  b.endPara({});
  const rows = [...heads.map((h, i) => [cell(i ? '' : 'Entry'), cell(i ? '' : 'Product'), ...h.map((x) => cell(x))]), [cell('1'), cell('2a', bold), ...values.map((x) => cell(x))]];
  b.table({ kind: 'table', table: { cols: rows[0].map(() => 60), head: heads.length, rows } }, {});
  return b.finish({});
}
/** A manuscript of one paragraph, its pieces bold or not. */
function para(...pieces: (string | [string])[]): DocText {
  const b = new DocBuilder();
  for (const x of pieces) if (typeof x === 'string') b.text(x, {}); else b.text(x[0], bold);
  b.endPara({});
  return b.finish({});
}

describe('Check Against SI', () => {
  const si = view({ '2a': { yield: '82' } });
  const yields = (t: DocText) => checkAgainstSi(t, si).filter((f) => f.what === 'yield');
  it('compares the isolated yield only, not an NMR, GC or HPLC yield beside it', () => {
    for (const head of ['NMR yield (%)', 'GC yield (%)', 'Yield (HPLC)', 'NMR yield (%) (GC yield)']) expect(yields(table([[head, 'Isolated yield (%)']], ['95', '82'])), head).toEqual([]);
    expect(yields(table([['Yield (%)', 'Yield (%)'], ['NMR', 'isolated']], ['95', '82']))).toEqual([]);
    // (a quantum yield, its heading over one row or two, is not the reaction's)
    expect(yields(table([['Quantum yield (%)']], ['95']))).toEqual([]);
    expect(yields(table([['Quantum'], ['yield (%)']], ['95']))).toEqual([]);
    // (one heading merged over two columns is over both)
    const merged = table([['Recovered SM', ''], ['ee (%)', 'yield (%)']], ['40', '95']);
    const o1 = Object.values(merged.objects).find((x) => x.kind === 'table') as Extract<DocText['objects'][number], { kind: 'table' }>;
    o1.table.rows[0].find((x) => rt.plainText(x.runs) === 'Recovered SM')!.span = 2;
    expect(yields(merged)).toEqual([]);
    const titled = table([['', ''], ['ee (%)', 'yield (%)']], ['40', '95']);
    const o2 = Object.values(titled.objects).find((x) => x.kind === 'table') as Extract<DocText['objects'][number], { kind: 'table' }>;
    o2.table.rows[0][0] = { runs: [{ text: 'Resolution with recovered 1a' }], span: o2.table.rows[0].length };
    expect(yields(titled)).toHaveLength(1);
    // (the isolated one is still compared, and still replaced)
    const t = table([['NMR yield (%)', 'Isolated yield (%)']], ['95', '85']);
    const found = yields(t);
    expect(found).toMatchObject([{ manuscript: '85', si: '82' }]);
    // (a header naming two yields has the isolated one first)
    for (const head of ['Yield (%) [NMR yield in parentheses]', 'Yield (%) (NMR yield in parentheses)', 'Yield (NMR yield) (%)b', 'Isolated yield (NMR yield)']) {
      expect(yields(table([[head]], ['70 (95)'])), head).toHaveLength(1);
      expect(yields(table([[head]], ['82 (95)'])), head).toEqual([]);
    }
    const o = Object.values(useSiValue(t, found[0])!.objects).find((x) => x.kind === 'table') as Extract<DocText['objects'][number], { kind: 'table' }>;
    expect(o.table.rows[1].slice(2).map((x) => rt.plainText(x.runs))).toEqual(['95', '82']);
  });
  it('makes no note of an NMR yield in a sentence', () => {
    expect(yields(para('Heating gave ', ['2a'], ' in 95% NMR yield.'))).toEqual([]);
    expect(yields(para('Heating gave ', ['2a'], ' in 95% yield.'))).toMatchObject([{ level: 'note', manuscript: '95%' }]);
    expect(yields(para('Heating gave ', ['2a'], ' in 95% NMR yield (82% isolated).'))).toEqual([]);
    expect(yields(para('Heating gave ', ['2a'], ' in 95% NMR yield (85% isolated).'))).toMatchObject([{ manuscript: '85%' }]);
    const quant = yields(para('Heating gave ', ['2a'], ' in quant. yield.'));
    expect(quant[0].message).toBe('2a: yield quant. in the text, 82% in the SI.');
  });
});

describe('bold numbers after a plural', () => {
  const ids = (t: DocText): string[] => checkAgainstSi(t, view({ '9z': {} })).filter((f) => f.what === 'compound').map((f) => f.id);
  it('"Figures 1 and 2" and "Tables 1–3" are no compounds', () => {
    for (const w of ['Figures', 'Tables', 'Schemes', 'Figs.', 'Eqs.', 'Charts', 'Pages', 'Entries']) for (const list of ['1 and 2', '1–3', '1 to 3', '1–3 and 5']) expect(ids(para([`${w} ${list}`], ' show it.')), `${w} ${list}`).toEqual([]);
    expect(ids(para('Figures ', ['4'], '–', ['6'], ' show it.'))).toEqual([]);
    // (Make Compound Numbers leaves them as they are too)
    const t = para(['Figures 1 and 2'], ' show it.');
    expect(linkTypedIds(t, view({ '1': {}, '2': {} })).changed).toEqual([]);
  });
});

describe('a compound after a list of figures, tables or entries', () => {
  const ids = (t: DocText): string[] => checkAgainstSi(t, view({ '9z': {} })).filter((f) => f.what === 'compound').map((f) => f.id);
  it('is still a compound', () => {
    const cases: [string[], string[]][] = [
      [['Table 2, entries 1–3, ', '3a', ' was obtained'], ['3a']], [['After steps 1–3, ', '4a', ' formed'], ['4a']],
      [['(Table 1, entries 5–8, ', '2e', '–', '2h', ')'], ['2e', '2h']], [['In Schemes 1, 2, ', '3a', ' formed'], ['3a']],
      [['See pages 3, ', '6', ' and ', '7', ' here'], ['6', '7']], [['After two steps ', '4a', ' was isolated'], ['4a']],
      [['Over three steps ', '4a', ' and ', '3a', ' formed'], ['4a', '3a']], [['As shown in Figures 1, ', '2a', ' formed'], ['2a']],
      [['Going from Schemes 1 to ', '4a', ' gave'], ['4a']], [['In Table 1, ', '3a', ' is listed'], ['3a']],
    ];
    for (const [pieces, want] of cases) expect(ids(para(...pieces.map((x, i): string | [string] => (i % 2 ? [x] : x)))), pieces.join('')).toEqual(want);
  });
});

describe('the content box of a spectrum', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('is worked out once for each of 100 pictures, however often they are asked for in turn', async () => {
    let read = 0;
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 4; naturalHeight = 4; async decode(): Promise<void> { read++; } });
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas'
      ? { width: 0, height: 0, getContext: () => ({ fillRect: () => undefined, drawImage: () => undefined, getImageData: () => ({ data: new Uint8ClampedArray(64) }) }) }
      : create(tag))) as typeof document.createElement);
    const pictures = Array.from({ length: 100 }, (_, i) => `data:image/png;base64,${String(i).padStart(4, '0')}AAAA`);
    for (let round = 0; round < 3; round++) for (const src of pictures) await pictureContentBox(src);
    expect(read).toBe(100);
    // (two photos alike but for one character are two)
    const photo = (x: string): string => `data:image/jpeg;base64,${'A'.repeat(9001)}${x}${'A'.repeat(9001)}`;
    for (const x of ['B', 'C', 'B', 'C']) await pictureContentBox(photo(x));
    expect(read).toBe(102);
  });
});

describe('a procedure with a heading in it', () => {
  it('prints the heading as one, the sentences before and after it on lines of their own', async () => {
    const { p, c } = await project();
    await p.addField(c, { key: 'purification' });
    await p.setValue(c, 'purification', { method: 'recrystallization' });
    await p.writeCompoundText(c, 'procedure', 'The solids were mixed.\n# Workup\nWater was added.\n# Notes');
    const got = compoundBlock(p, c, '1a', OPTS).paragraphs.map((x) => [plain(x.runs), x.heading ?? 0]);
    expect(got.slice(0, 4)).toEqual([['The solids were mixed.', 0], ['Workup', 1], ['Water was added.', 0], ['Notes', 1]]);
    expect(got[4][0]).toMatch(/recrystallization/);
    expect((await compiled(p)).find((x) => x.text === 'Workup')?.style).toMatch(/Heading/i);
  });
  it('a first line that is a heading stays below the general procedure\'s sentence', async () => {
    const { p, c } = await project();
    const s = p.sections.find((x) => x.type === 'data')!.id;
    const gp = await p.addGeneralProcedure(s);
    await p.setValue(c, 'procedure', { gp: gp.id });
    await p.writeCompoundText(c, 'procedure', '# Step 1\nMixed.');
    const got = compoundBlock(p, c, '1a', OPTS).paragraphs.map((x) => [plain(x.runs), x.heading ?? 0]);
    expect(got[0][1]).toBe(0);
    expect(got[1]).toEqual(['Step 1', 1]);
  });
});

describe('an NMR report\'s label', () => {
  it('goes at the end of the header when the solvent has brackets of its own', () => {
    for (const solvent of ['(CD3)2SO', '(CD3)2CO', '(CD3)2NCD']) {
      const runs = nmrSentence({ nucleus: '1H', label: 'major rotamer', text: `1H NMR (500 MHz, ${solvent}) δ 8.10 (s, 1H)` }, OPTS);
      expect(plain(runs)).toContain(`(500 MHz, ${solvent}, major rotamer) δ 8.10`);
    }
  });
});

describe('the adduct of a radical ion', () => {
  it('is read and shown with its dot before the charge as after it', () => {
    const { label: _a, ...before } = parseAdduct('[M]•+');
    const { label: _b, ...after } = parseAdduct('[M]+•');
    expect(before).toEqual(after);
    expect(parseAdduct('[M+H]+').radical).toBe(false);
    expect(parseAdduct('[M]•2+')).toMatchObject({ charge: 2, radical: true });
    expect(adductDisplay('[M]•2+')).toBe('[M]•²⁺');
    expect(adductDisplay('[M] •+')).toBe('[M]•⁺');
    expect(chargeRuns('[M] •+')[1]).toMatchObject({ text: '•+', valign: 'super' });
    expect(adductDisplay('[M]•+')).toBe('[M]•⁺');
    expect(chargeRuns('[M]•+')).toEqual([{ text: '[M]' }, { text: '•+', valign: 'super' }].map((r) => expect.objectContaining(r)));
  });
  it('gives the HRMS sentence its calculated m/z', async () => {
    const { p, c } = await project();
    await p.setValue(c, 'hrms', { ionization: 'EI', adduct: '[M]•+', found: '78.0466' });
    // (benzene, SMILES and monoisotopic mass 78.046950 from PubChem CID 241, less an electron, 0.000549 u, CODATA 2018)
    const mol = RDKit.get_mol('c1ccccc1');
    const facts = molFacts(RDKit, mol.get_molblock());
    mol.delete();
    const text = compoundBlock(p, c, '1a', { ...OPTS, facts }).paragraphs.map((x) => plain(x.runs)).join('\n');
    expect(text).toContain('calcd for C6H6 78.0464; found 78.0466.');
  });
});

describe('two landscape sections in a row', () => {
  it('the second starts a new page when it is set to', async () => {
    const make = async (next: boolean): Promise<boolean> => {
      const { p } = await project();
      for (const name of ['Wide One', 'Wide Two']) {
        const s = await p.addSection('text', name);
        s.data.orientation = 'landscape';
        if (next && name === 'Wide Two') s.data.page_flow = { new_page: true };
        await p.writeSectionText(s, `Words of ${name}.`);
      }
      return (await compiled(p)).find((x) => x.text === 'Wide Two')!.breaks;
    };
    expect(await make(false)).toBe(false);
    expect(await make(true)).toBe(true);
  });
});

describe('a note typed in the Live Preview after another note', () => {
  it('stays where it is when the one before it is deleted', () => {
    const text = 'One field. 145.0624 more', node = 'compound:c-1';
    const spans = [{ start: 0, end: 10, src: 'c:c-1|yield' }];
    const doc: DocText = { runs: [{ text }], paras: [{}], objects: {} } as unknown as DocText;
    const blocks = [{ start: 0, end: text.length, node }];
    const first: Custom.CustomText = { id: 'k-1', ...Custom.customAnchor(text, spans, blocks, 11), text: 'NOTE ' };
    const one = Custom.placeCustomText(doc, spans, blocks, [first]);
    const now = rt.plainText(one.doc.runs);
    const second: Custom.CustomText = { id: 'k-2', ...Custom.customAnchor(now, one.sources, one.blocks, now.indexOf(' more')), text: ' SECOND' };
    expect(second.after).toContain('custom:');
    const left = Custom.followGone([second], new Map([['k-1', first]]));
    const put = Custom.placeCustomText(doc, spans, blocks, left);
    expect(rt.plainText(put.doc.runs)).toBe('One field. 145.0624 SECOND more');
    expect(put.placed[0].anchored).toBe(true);
    // (one that is back, or never went, is followed as before)
    expect(Custom.followGone([first, second], new Map([['k-1', first]]))).toEqual([first, second]);
  });
});

describe('a flag on a custom field', () => {
  it('names the field as its page does', async () => {
    const { p, c } = await project();
    await p.addField(c, { key: 'custom_purity', custom: { label: 'Purity', type: 'number_unit' } } as never);
    await p.setFlag(c, 'custom_purity', true, 'by HPLC?', { by: 'Researcher', at: '2026-01-15T09:30:00' });
    const { doc } = await compileSi(p, host, undefined, { flagComments: true });
    expect(Object.values(doc.comments ?? {}).map((x) => x.text)).toEqual(['Flagged for checking (Purity): by HPLC?']);
    const { addFlagComments } = await import('../src/si/flag-comments');
    const labels = new Map<number, string>();
    addFlagComments({ runs: [{ text: '1a' }], paras: [{}], objects: {} } as unknown as DocText, [], [{ start: 0, end: 2, node: `compound:${c.id}` }], p, { raw: true, labels });
    expect([...labels.values()]).toEqual(['Flag · Purity']);
  });
});

describe('the assistant setting fields', () => {
  const REPORT = '1H NMR (400 MHz, CDCl3) δ 7.50 (d, J = 8.0 Hz, 2H).';
  it('Add NMR brings back a field that was taken off the page, and says so', async () => {
    const { p, c, ctx } = await project();
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: '', text: REPORT }]);
    await p.removeField(c, 'nmr');
    const same = planNmr(ctx, { compound: '1a', nucleus: '1H', text: REPORT });
    expect(same.said).toMatch(/there already[\s\S]*removed from this page on purpose; the field was added back\./);
    await same.write!();
    expect(fieldKeys(c)).toContain('nmr');
    expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual([REPORT]);
    // (another report: the one kept with the field comes back with it, and that is said)
    await p.removeField(c, 'nmr');
    expect(planNmr(ctx, { compound: '1a', nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 168.7.' }).said).toContain('added back, with the other report it had.');
  });
  it('a yield read back with "quant." or a number in it can be set with another part changed', async () => {
    for (const percent of ['quant.', 92]) {
      const { p, c, ctx } = await project();
      await p.setValue(c, 'yield', { percent, mass: '', mass_unit: 'mg' });
      await planField(ctx, { compound: '1a', field: 'yield', value: { percent, mass: '57.4', mass_unit: 'mg' } }).write!();
      expect(valuesOf(c).yield).toMatchObject({ percent, mass: '57.4' });
    }
    const { ctx } = await project();
    expect(() => planField(ctx, { compound: '1a', field: 'yield', value: { percent: 'lots' } })).toThrow(/number/);
  });
});
