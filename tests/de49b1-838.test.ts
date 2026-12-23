// @vitest-environment jsdom
//
// SI Project lows (coordination batch 838): the Live Link's checks of what an assistant sets
// (src/si/live-si.ts), the SI readers' formulas, a text figure's companions, X-ray messages, the
// NMR panel's frequency, Project Settings, the web Reload notice, adducts with no count, a
// dication's charge, SI Compound's new number, linked-SI paths and pasted inline structures.
//
// The projects are made here, with textbook compounds (ethanol, acetanilide); every value typed
// into them is made up for the test, and nothing here checks a chemistry value the program works out.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { linkProblems, planField, planFlag, planNmr, readSi, type LiveSiContext } from '../src/si/live-si';
import { editorData } from '../src/si/scheme-edit';
import { CUSTOM_TEXT_FILE } from '../src/si/custom-text';
import { nmrSentence } from '../src/si/blocks';
import { parseEa, parseHrms } from '../src/si/si-import';
import { listTrash } from '../src/si/trash';
import { xrayDrawing } from '../src/si/xray';
import { readCif } from '../src/chem/cif';
import { parseAdduct as calcAdduct } from '../src/chem/hrms';
import { parseAdduct as siAdduct } from '../src/si/chem';
import { nmrReportHtml, siText } from '../src/ui/nmr-panel';
import { SettingsWindow } from '../src/ui/settings-window';
import { WebUpdates } from '../src/ui/web-update';
import { formulaNode } from '../src/ui/si-mode';
import { newNumberAt } from '../src/ui/doc-si';
import { PathMap, samePath } from '../src/io/same-path';
import { DocumentMode } from '../src/ui/doc-mode';
import { cleanPastedHtml, pastedLooks } from '../src/ui/si-paste-html';
import { refKeeper } from '../src/ui/si-rich';

// (no source needed: an input structure, ethanol drawn as a V2000 molfile; no value is read from it)
const ETHANOL = `ethanol
  Example

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
M  END
`;

interface Made { f: MemoryFolder; p: SiProject; a: SiCompound; b: SiCompound; ctx: LiveSiContext; data: string }
async function made(): Promise<Made> {
  const f = new MemoryFolder('Example SI');
  const p = await SiProject.create(f, 'Example SI');
  const s = await p.addSection('data', 'Synthesis and Characterization');
  await p.setIdTable(s.id, ['2a', '2b']);
  const a = await p.addCompound(s.id, undefined, 'acetanilide');
  const b = await p.addCompound(s.id, undefined, 'ethanol');
  await p.setValue(a, 'name', { text: 'N-Phenylacetamide' });
  return { f, p, a, b, ctx: { p, ids: p.idReport() }, data: s.id };
}
const refresh = (m: Made): LiveSiContext => ({ ...m.ctx, ids: m.p.idReport() });

describe('Live Link: HRMS species and formula are checked', () => {
  it('refuses an M formula that cannot be read', async () => {
    const m = await made();
    expect(() => planField(m.ctx, { compound: m.a.id, field: 'hrms', value: { formula: 'C8H9NO((' } })).toThrow(/formula/);
  });
  it('refuses a species that is not one of the choices of M is', async () => {
    const m = await made();
    const ctx = { ...m.ctx, speciesKeys: () => ['whole', 'frag:CCO'] };
    expect(() => planField(ctx, { compound: m.a.id, field: 'hrms', value: { species: 'frag:CCCC' } })).toThrow(/not one of the choices/);
    expect(planField(ctx, { compound: m.a.id, field: 'hrms', value: { species: 'frag:CCO' } }).write).not.toBeNull();
  });
});

describe('Live Link: an NMR list set as a whole', () => {
  it('empties a label given as ""', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: 'major isomer', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' }]);
    const plan = planField(m.ctx, { compound: m.a.id, field: 'nmr', replace: true, value: [{ nucleus: '1H', label: '', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' }] });
    expect(plan.write).not.toBeNull();
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[])[0].label).toBe('');
  });
  it('adds a new empty report box', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: '', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' }]);
    const plan = planField(m.ctx, { compound: m.a.id, field: 'nmr', value: [{ nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' }, { nucleus: '19F', text: '' }] });
    expect(plan.write).not.toBeNull();
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[]).map((r) => r.nucleus)).toEqual(['1H', '19F']);
  });
});

describe('Live Link: NMR report headings', () => {
  it('refuses a report headed with a nucleus Chemweave does not list', async () => {
    const m = await made();
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: '7Li NMR (155 MHz, CDCl3) δ 0.50.' })).toThrow(/7Li NMR/);
  });
  it('reads "13 C NMR" as 13C, and prints "1H-NMR" without a second heading', async () => {
    const m = await made();
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: '13 C NMR (101 MHz, CDCl3) δ 168.5.' })).toThrow(/starts with/);
    const runs = nmrSentence({ nucleus: '1H', text: '1H-NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' }, {});
    expect(runs.map((r) => r.text).join('').match(/NMR/g)).toHaveLength(1);
  });
});

describe('Live Link: replacing one of two reports of a nucleus', () => {
  it('refuses when which one is meant cannot be told, and takes the one by its id', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [
      { id: 'r-00000001', nucleus: '1H', label: 'CDCl3', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' },
      { id: 'r-00000002', nucleus: '1H', label: 'DMSO-d6', text: '1H NMR (400 MHz, DMSO-d6) δ 9.90 (s, 1H).' },
    ]);
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', replace: true, text: '1H NMR (500 MHz, CDCl3) δ 7.49 (d, 2H).' })).toThrow(/can't be told/);
    const plan = planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', replace: true, id: 'r-00000002', text: '1H NMR (500 MHz, DMSO-d6) δ 9.91 (s, 1H).' });
    await plan.write!();
    const list = valuesOf(m.a).nmr as Json[];
    expect(list[0].text).toContain('7.50');
    expect(list[1].text).toContain('9.91');
  });
});

describe('Live Link: general procedures of one name', () => {
  it('refuses a name two general procedures have', async () => {
    const m = await made();
    const s2 = await m.p.addSection('data', 'More Compounds');
    const g1 = await m.p.addGeneralProcedure(m.data);
    const g2 = await m.p.addGeneralProcedure(s2.id);
    await m.p.updateGeneralProcedure(String(g2.id), { name: String(g1.name) });
    expect(() => planField(m.ctx, { compound: m.a.id, field: 'procedure', value: { gp: String(g1.name) } })).toThrow(/2 general procedures/);
  });
});

describe('app_read_si: the Warnings page as a whole', () => {
  it('lists the Manuscript Check and custom text, and a one-compound brief read its warnings', async () => {
    const m = await made();
    await m.f.writeText(CUSTOM_TEXT_FILE, JSON.stringify({ version: 1, items: [{ id: 'k-1', node: 'project', after: '', gap: '', text: 'Typed in the preview.' }] }));
    const ctx: LiveSiContext = { ...m.ctx, warnings: () => [{ field: 'yield', message: 'Yield is missing.' } as never], projectWarnings: [], manuscript: [{ compound: m.a.id, message: 'Compound 2a is not mentioned in the manuscript.' }] };
    const all = await readSi(ctx);
    expect(all.manuscript_warnings).toEqual([{ compound: '2a', message: 'Compound 2a is not mentioned in the manuscript.' }]);
    expect(JSON.stringify(all.custom_text)).toContain('Typed in the preview.');
    const one = await readSi(ctx, { compound: m.a.id, brief: true });
    expect(JSON.stringify(one.compounds)).toContain('Yield is missing.');
  });
});

describe('app_read_si: warnings read before anything is awaited', () => {
  it('lists the warnings as they were when the read began', async () => {
    const m = await made();
    await m.p.addGeneralProcedure(m.data);
    let tab = 'this';
    const read = m.p.readGpText.bind(m.p);
    m.p.readGpText = async (...args: Parameters<SiProject['readGpText']>) => { tab = 'other'; return read(...args); };
    const ctx: LiveSiContext = { ...m.ctx, warnings: () => [{ field: 'yield', message: `${tab} project` } as never] };
    const got = await readSi(ctx);
    expect(JSON.stringify(got.warnings)).not.toContain('other project');
  });
});

describe('Live Link: values set back as app_read_si gives them', () => {
  it('takes the HRMS reports list and the structure back unchanged', async () => {
    const m = await made();
    const hrms = { ...(valuesOf(m.a).hrms as Json ?? {}), reports: [] };
    const set = planField(m.ctx, { compound: m.a.id, field: 'hrms', value: { found: '136.0757', reports: hrms.reports ?? [] } });
    expect(set.write).not.toBeNull();
    expect(planField(m.ctx, { compound: m.a.id, field: 'structure', value: { drawn: false, from_scheme: false } }).write).toBeNull();
  });
});

describe('Live Link: a structure for a compound of a scheme page', () => {
  it('can be set when no box of the scheme draws it, and not when one does', async () => {
    const m = await made();
    const k = await m.p.addScheme(m.data);
    const c = await m.p.addSchemeCompound(k, 0, 'ethanol');
    const ctx = refresh(m);
    expect(planField(ctx, { compound: c.id, field: 'structure', value: ETHANOL }).write).not.toBeNull();
    editorData(k).starting.push({ id: 'b-1', compound: c.id });
    expect(() => planField(ctx, { compound: c.id, field: 'structure', value: ETHANOL })).toThrow(/drawn in a box/);
  });
});

describe('Live Link: a flag someone else raised', () => {
  it('is not taken over without replace, even with no comment', async () => {
    const m = await made();
    await m.p.setFlag(m.a, 'name', true, '', { by: 'Researcher', at: '2026-01-15T09:30:00' });
    expect(() => planFlag(m.ctx, { compound: m.a.id, field: 'name', comment: 'Check the name.' }, 'Claude Code')).toThrow(/flagged already by Researcher/);
  });
});

describe('Live Link: a field taken off the page', () => {
  it('comes back when set to the value it kept', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'physical_state', { text: 'white solid' });
    await m.p.removeField(m.a, 'physical_state');
    const plan = planField(m.ctx, { compound: m.a.id, field: 'physical_state', value: 'white solid' });
    expect(plan.write).not.toBeNull();
    await plan.write!();
    expect(m.a.data.fields).toContainEqual(expect.objectContaining({ key: 'physical_state' }));
  });
});

describe('Live Link: mentions', () => {
  it('refuses a mention of a scheme page printed without its label', async () => {
    const m = await made();
    const k = await m.p.addScheme(m.data);
    const ctx = { ...m.ctx, objects: new Set<string>() };
    expect(linkProblems(ctx, 'Notes', `See @{${k.id}}.`).join(' ')).toMatch(/without a label/);
  });
  it('checks a mention after an escaped backslash', async () => {
    const m = await made();
    expect(linkProblems(m.ctx, 'Notes', 'A \\\\@{c-00000000} here.').length).toBe(1);
    expect(linkProblems(m.ctx, 'Notes', 'A \\\\@cite{r-00000000} here.').length).toBe(1);
    expect(linkProblems(m.ctx, 'Notes', 'A \\@{c-00000000} here.').length).toBe(0);
  });
});

describe('NMR panel: the spectrometer frequency chosen', () => {
  afterEach(() => localStorage.removeItem('ci-nmr-mhz'));
  it('is the one the Peak Report and the SI text write', () => {
    localStorage.setItem('ci-nmr-mhz', '300');
    // (13C at a 300 MHz spectrometer: 75 MHz, the ratio of the frequencies 0.2515; IUPAC Recommendations 2001, NMR nomenclature: nuclear spin properties, Pure Appl. Chem. 2001, 73, 1795, Table 1)
    // (one made-up signal of each nucleus: a nucleus with none is left out)
    const hit = { value: 1, spread: 0.1, radius: 3, n: 12 };
    expect(siText([{ atoms: [0], numbers: [1], label: '1', c13: hit, h1: hit, hCount: 3 }], 'CDCl3')).toMatch(/^¹H NMR \(300 MHz.*¹³C NMR \(75 MHz/);
    expect(nmrReportHtml([{ atoms: [0], numbers: [1], label: '1', h1: hit, hCount: 3 }], 'CDCl3')).toContain('H NMR (300 MHz');
  });
});

describe('Project Settings', () => {
  it('takes its window out of the page when it closes', async () => {
    const before = document.querySelectorAll('dialog.settings-window').length;
    const w = new SettingsWindow([{ id: 'a', title: 'Page', open: () => {} } as never], null, { title: 'Project Settings', noDefault: true, once: true });
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    w.open('a');
    await w.close();
    expect(document.querySelectorAll('dialog.settings-window').length).toBe(before);
  });
});

describe('Web version: the Reload notice', () => {
  it('does not promise to copy an unsaved SI project', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ build: 'new' }))) as typeof fetch;
    const u = new WebUpdates({ finishTyping: () => {}, anyDirty: () => true, recoveryOn: () => true, keepForReload: async () => false, reloading: () => {}, uncopyable: () => true }, 'old', fetcher);
    await u.check();
    const text = document.querySelector('.keep-notice')?.textContent ?? '';
    expect(text).not.toContain('copied first');
    expect(text).toContain('SI project');
  });
});

describe('Adducts with no count', () => {
  it('refuses [0M+H]+ and a part counted 0', () => {
    expect(() => calcAdduct('[0M+H]+')).toThrow();
    expect(() => calcAdduct('[M+0Na]+')).toThrow();
    expect(() => siAdduct('[M+0Na]+')).toThrow();
  });
});

describe('SI compound page: a dication', () => {
  it('raises the charge digit rather than subscripting it', () => {
    // (no source needed: the formula is only typeset; 4,4'-bipyridinium dication, C10H10N2 2+, written as the analysis gives it)
    const n = formulaNode('C10H10N2 2+') as HTMLElement;
    expect(n.querySelector('sup')?.textContent).toBe('2+');
    expect([...n.querySelectorAll('sub')].map((x) => x.textContent)).toEqual(['10', '10', '2']);
  });
});

describe('SI import: subscript digits', () => {
  it('reads an HRMS adduct and formula and an EA formula written with subscripts', () => {
    // (no source needed: only the text is read back; a made-up ammonium adduct formula, C8H14NO, as written)
    const [v, , formula] = parseHrms('HRMS (ESI) m/z: [M+NH₄]⁺ calcd for C₈H₁₄NO 140.1070; found 140.1068.');
    expect(v.adduct).toBe('[M+NH4]+');
    expect(formula).toBe('C8H14NO');
    expect(parseEa('Anal. Calcd for C₈H₉NO: C, 71.09; H, 6.71. Found: C, 71.00; H, 6.75.').formula).toBe('C8H9NO');
  });
});

describe('Text figure deleted', () => {
  it('takes its PDF and CDX copies to the Trash too', async () => {
    const m = await made();
    const text = await m.p.addSection('text', 'Discussion');
    const id = await m.p.addTextFigure(text, new Uint8Array([1, 2, 3]), 'png', { vector: new Uint8Array([4]), vectorExt: 'pdf' });
    await m.f.writeBytes(`${text.folder}/images/figure.cdx`, new Uint8Array([5]));
    await m.p.writeSectionText(text, `Intro.\n!figure{${id}}`);
    await m.p.deleteTextObject(text, 'figure', id);
    expect(await m.f.exists(`${text.folder}/images/figure.pdf`)).toBe(false);
    expect(await m.f.exists(`${text.folder}/images/figure.cdx`)).toBe(false);
    expect((await listTrash(m.p)).some((e) => e.kind === 'figure')).toBe(true);
  });
});

describe('X-ray structure messages', () => {
  it('give the error without its own full stop, for the callers to end', () => {
    // (no source needed: a made-up CIF with no unit cell, which can't be drawn)
    const cif = `data_x
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.1 0.1 0.1
`;
    const got = xrayDrawing(readCif(cif)[0], {}, 400);
    expect('error' in got && got.error).toBeTruthy();
    expect((got as { error: string }).error).not.toMatch(/\.$/);
  });
});

describe('SI Compound: the new number at the caret', () => {
  it('counts the compound numbers in tables, and the caret in a table cell', () => {
    // (a number, a table whose cell holds a number, then the caret: the new one is the third)
    const t = {
      runs: [{ text: '\uFFFC', obj: 1 }, { text: ' and ' }, { text: '\uFFFC', obj: 2 }, { text: ' then' }],
      objects: {
        1: { kind: 'seq', name: 'Compound' },
        2: { kind: 'table', table: { rows: [[{ runs: [{ text: '\uFFFC', obj: 3 }] }, { runs: [{ text: 'x' }] }]] } },
        3: { kind: 'seq', name: 'Compound' },
      },
    } as never;
    const shown = new Set([1, 3]);
    expect(newNumberAt(t, shown, 9)).toBe(3);
    expect(newNumberAt(t, shown, 0, { id: 2, cell: { r: 0, c: 1 }, runs: [{ text: 'x' }], caret: 1 })).toBe(3);
    expect(newNumberAt(t, shown, 0, { id: 2, cell: { r: 0, c: 0 }, runs: [{ text: '\uFFFC', obj: 3 }], caret: 0 })).toBe(2);
  });
});

describe('Linked SI: two spellings of a path', () => {
  it('find the same entry', () => {
    const m = new PathMap<number>(true);
    m.set('C:\\SI\\Project', 1);
    expect(m.get('c:/si/project')).toBe(1);
    expect(m.has('C:/SI/Project/')).toBe(true);
  });
});

describe('Pasting an inline structure', () => {
  it('leaves it out of a box that does not have it', () => {
    const html = '<span data-ref="struct:s-1"><svg></svg></span> then';
    expect(cleanPastedHtml(html, true, refKeeper({}))).not.toContain('struct:');
    expect(cleanPastedHtml(html, true, refKeeper({ hasStructure: () => true }))).toContain('struct:s-1');
  });
});

// ---------------------------------------------------------------- review round

describe('Live Link: an HRMS value set back as app_read_si gives it', () => {
  it('takes back its printed ion label, report files and their choices unchanged', async () => {
    const m = await made();
    await m.p.addField(m.a, { key: 'hrms' });
    await m.p.setValue(m.a, 'hrms', {
      ionization: 'ESI', adduct: '[M+H]+', found: '136.0757', ion_label: '[M+H]+',
      reports: [{ file: 'hrms/2a.pdf' }], print_reports: true, found_from: { file: 'hrms/2a.pdf', mz: '136.0757' },
    });
    const got = await readSi(m.ctx, { compound: m.a.id });
    const field = ((got.compounds as Json[])[0].fields as Json[]).find((f) => f.key === 'hrms')!;
    expect(planField(m.ctx, { compound: m.a.id, field: 'hrms', value: field.value }).write).toBeNull();
    expect(() => planField(m.ctx, { compound: m.a.id, field: 'hrms', value: { ...(field.value as Json), print_reports: false } })).toThrow(/print/i);
  });
});

describe('Linked SI: the document showing follows a second spelling of its path', () => {
  it('is told when its project changes', () => {
    const forget = vi.fn();
    const me = {
      siTick: 0, siSeen: new WeakMap(), file: { t: { siLink: { path: 'C:\\SI\\Project.chemsi' } } },
      siPanel: { forget, refresh: () => {} }, siUi: { update: async () => {} },
    };
    DocumentMode.prototype.siChanged.call(me as never, 'C:/SI/Project.chemsi');
    expect(forget).toHaveBeenCalled();
  });
});

describe('Linked SI: read again once for two spellings of its path', () => {
  it('reads the project once when asked by both at once', async () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const i = main.indexOf('const siRereading = ');
    const src = main.slice(i, main.indexOf('\n}\n', i) + 3);
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const siLinked = new PathMap<object>(false);
    const siLinkedCopies = new PathMap<object>(false);
    siLinked.set('C:\\SI\\Project.chemsi', {});
    siLinkedCopies.set('C:\\SI\\Project.chemsi', { w: {}, stamp: 1 });
    const siProjectAt = vi.fn(async () => ({}));
    const deps: Record<string, unknown> = {
      ws: { tabs: [] }, siLinked, siLinkedCopies, samePath, PathMap, sameStamp: () => false, stampOf: async () => 2,
      siProjectAt, siFiles: async () => ({ discard: async () => {} }), dropLinkedCopy: () => {}, siSignature: async () => 'x', keepKnownFiles: async () => {}, siBump: () => {},
    };
    const reread = new Function(...Object.keys(deps), `${js}; return rereadLinkedSi;`)(...Object.values(deps)) as (p: string, a: boolean) => Promise<boolean>;
    await Promise.all([reread('C:\\SI\\Project.chemsi', false), reread('c:/si/project.chemsi', false)]);
    expect(siProjectAt).toHaveBeenCalledTimes(1);
  });
});

describe('Live Link: one report id named twice', () => {
  it('is refused, not overwritten twice', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: '', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' }]);
    expect(() => planNmr(m.ctx, { compound: m.a.id, replace: true, reports: [
      { nucleus: '1H', id: 'r-00000001', text: '1H NMR (400 MHz, CDCl3) δ 7.51 (d, 2H).' },
      { nucleus: '1H', id: 'r-00000001', text: '1H NMR (400 MHz, CDCl3) δ 7.52 (d, 2H).' },
    ] })).toThrow(/twice/);
  });
});

describe('Live Link: NMR headings with a dash or a list of decoupled nuclei', () => {
  it('reads them as printing does', async () => {
    const m = await made();
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: '13C{1H, 19F} NMR (101 MHz, CDCl3) δ 170.1.' })).toThrow(/starts with/);
    const runs = nmrSentence({ nucleus: '1H', text: '1H–NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' }, {});
    expect(runs.map((r) => r.text).join('').match(/NMR/g)).toHaveLength(1);
  });
});

describe('Live Link: a report label emptied through app_add_si_nmr', () => {
  it('is emptied with replace, and kept without it', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: 'major isomer', text: '' }]);
    const item = { nucleus: '1H', id: 'r-00000001', label: '', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).' };
    expect(() => planNmr(m.ctx, { compound: m.a.id, reports: [item] })).toThrow(/label/);
    const plan = planNmr(m.ctx, { compound: m.a.id, replace: true, reports: [item] });
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[])[0].label).toBe('');
  });
});

describe('Text figure deleted beside another figure of the same name', () => {
  it('leaves the other figure\'s own file', async () => {
    const m = await made();
    const text = await m.p.addSection('text', 'Discussion');
    const id = await m.p.addTextFigure(text, new Uint8Array([1, 2, 3]), 'png');
    const figs = text.data.figures as Json;
    const file = String((figs[id] as Json).file);
    // (a vector copy's name: the .emf a figure made elsewhere shows as its own picture)
    const other = file.replace(/\.png$/, '.emf');
    await m.f.writeBytes(`${text.folder}/${other}`, new Uint8Array([4]));
    figs['fig-other'] = { file: other };
    await m.p.writeSectionText(text, `Intro.\n!figure{${id}}\n!figure{fig-other}`);
    await m.p.deleteTextObject(text, 'figure', id);
    expect(await m.f.exists(`${text.folder}/${other}`)).toBe(true);
  });
});

describe('Live Preview: pasting an inline structure', () => {
  it('leaves it out instead of pasting "?"', () => {
    expect(pastedLooks('<b>Then</b> <span data-ref="struct:s-1"><svg></svg></span> it').text).not.toContain('?');
  });
});

describe('Web version: the Reload notice with recovery copies switched off', () => {
  it('says so, also with an unsaved SI project', async () => {
    document.querySelector('.keep-notice')?.remove();
    const fetcher = (async () => new Response(JSON.stringify({ build: 'newer' }))) as typeof fetch;
    const u = new WebUpdates({ finishTyping: () => {}, anyDirty: () => true, recoveryOn: () => false, keepForReload: async () => false, reloading: () => {}, uncopyable: () => true }, 'old', fetcher);
    await u.check();
    expect(document.querySelector('.keep-notice')?.textContent ?? '').toContain('recovery copies are switched off');
  });
  it('says the other tabs are still kept when recovery copies are on', async () => {
    document.querySelector('.keep-notice')?.remove();
    const fetcher = (async () => new Response(JSON.stringify({ build: 'newest' }))) as typeof fetch;
    const u = new WebUpdates({ finishTyping: () => {}, anyDirty: () => true, recoveryOn: () => true, keepForReload: async () => false, reloading: () => {}, uncopyable: () => true }, 'old', fetcher);
    await u.check();
    expect(document.querySelector('.keep-notice')?.textContent ?? '').toContain('Other unsaved work is kept');
  });
});
