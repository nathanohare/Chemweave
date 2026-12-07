// @vitest-environment jsdom
//
// Removing a field from one compound's page in the SI builder (coordinators #649): the field is
// taken off that page only, its value is kept to come back, Apply Default Fields leaves it off, it
// isn't printed or counted, it survives a save and reopen (folder and .chemsi), and the page's
// remove button and Removed line are each one step of Undo. The project is the hand-made example in
// tests/fixtures/si-example; no chemistry values are checked here.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiProject, compoundsOf, defaultFieldsOf, fieldKeys, removedFieldsOf, valuesOf, type SiCompound } from '../src/si/project';
import { compoundBlock, compoundTitle } from '../src/si/blocks';
import { allWarnings } from '../src/si/checks';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { duplicateCompound } from '../src/si/duplicate';
import { buildRows, nmrNuclei, projectScope, sectionScope, spectrumTypes } from '../src/si/dashboard';
import { guessPastedType } from '../src/si/spectrum-paste';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { ALL_FIELDS } from '../src/si/fields';
import { siDataOf } from '../src/si/manuscript';
import { nmrConditions } from '../src/si/spectra';
import { planField, readSi } from '../src/si/live-si';
import { MemoryFolder } from '../src/si/folder';
import * as SiImport from '../src/si/si-import';
import * as SiApply from '../src/si/si-import-apply';
import * as Rd from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import type { Json } from '../src/si/project';
import { ask } from '../src/ui/ask';
import { exampleFolder, flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';

vi.mock('../src/ui/ask', async (orig) => {
  const actual = await orig<typeof import('../src/ui/ask')>();
  return { ...actual, ask: vi.fn(actual.ask) };
});

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; });

const DATA = 's-972b3c47';
const C0 = 'c-26c39a99';

const text = (runs: { text?: string }[]): string => runs.map((r) => r.text ?? '').join('');

describe('SiProject.removeField', () => {
  it('takes the field off one compound only, keeps its value, and notes it as removed', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const other = compoundsOf(p.section(DATA)).find((x) => x.id !== C0 && fieldKeys(x).includes('hrms'))!;
    const hrms = JSON.stringify(valuesOf(c).hrms);
    await p.removeField(c, 'hrms');
    expect(fieldKeys(c)).not.toContain('hrms');
    expect(removedFieldsOf(c).map((e) => e.key)).toEqual(['hrms']);
    expect(JSON.stringify(valuesOf(c).hrms)).toBe(hrms);
    expect(fieldKeys(other)).toContain('hrms');
    expect(defaultFieldsOf(p.section(DATA)).map((e) => e.key)).toContain('hrms');
  });

  it('adding the field back brings back its value and clears the note', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const hrms = JSON.stringify(valuesOf(c).hrms);
    await p.removeField(c, 'hrms');
    await p.addField(c, { key: 'hrms' });
    expect(fieldKeys(c)).toContain('hrms');
    expect(JSON.stringify(valuesOf(c).hrms)).toBe(hrms);
    expect(c.data.removed_fields).toBeUndefined();
  });

  it('a custom field comes back with its name and kind', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.addField(c, { key: 'custom_purity', custom: { label: 'Purity', type: 'number_unit' } });
    await p.removeField(c, 'custom_purity');
    expect(removedFieldsOf(c)).toEqual([{ key: 'custom_purity', custom: { label: 'Purity', type: 'number_unit' } }]);
    await p.addField(c, { key: 'custom_purity' });
    expect(c.data.fields).toContainEqual({ key: 'custom_purity', custom: { label: 'Purity', type: 'number_unit' } });
  });

  it('Notes and the Structure stay', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await expect(p.removeField(c, 'notes')).rejects.toThrow();
    await expect(p.removeField(c, 'structure')).rejects.toThrow();
    expect(fieldKeys(c)).toEqual(expect.arrayContaining(['notes', 'structure']));
  });

  it('Apply Default Fields leaves a removed field off that compound and still gives it to the others', async () => {
    const { p } = await openProject();
    const s = p.section(DATA);
    const c = p.compound(C0);
    const other = compoundsOf(s).find((x) => x.id !== C0)!;
    await p.removeField(c, 'hrms');
    if (fieldKeys(other).includes('hrms')) await p.removeField(other, 'hrms');
    // (the other one taken off by hand earlier, without the note, as an older project has it)
    other.data.fields = (other.data.fields as { key: string }[]).filter((e) => e.key !== 'hrms');
    delete other.data.removed_fields;
    await p.applyDefaultFields(s.id);
    expect(fieldKeys(p.compound(C0))).not.toContain('hrms');
    expect(fieldKeys(p.compound(other.id))).toContain('hrms');
  });

  it('a removed required field is not counted as missing nor warned about', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    valuesOf(c).hrms = {};
    await p.saveCompound(c);
    expect(p.completion(c).missing).toContain('HRMS');
    await p.removeField(c, 'hrms');
    expect(p.completion(c).missing).not.toContain('HRMS');
    expect(allWarnings(p, c, p.idReport(), null).filter((w) => w.field === 'hrms')).toEqual([]);
  });

  it('the compiled text leaves a removed field out, and a removed Name out of the title', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const before = compoundBlock(p, c, '1', { facts: null, helpers: false });
    expect(before.paragraphs.some((x) => text(x.runs).includes('HRMS'))).toBe(true);
    await p.removeField(c, 'hrms');
    const after = compoundBlock(p, c, '1', { facts: null, helpers: false });
    expect(after.paragraphs.some((x) => text(x.runs).includes('HRMS'))).toBe(false);
    expect(text(compoundTitle(c, '1'))).toContain('1-Phenylethan-1-ol');
    await p.removeField(c, 'name');
    expect(text(compoundTitle(c, '1'))).toBe('Compound 1.');
  });

  it('survives a save and reopen, as a folder and as a .chemsi file', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    await p.removeField(p.compound(C0), 'hrms');
    const again = await SiProject.open(f);
    expect(fieldKeys(again.compound(C0))).not.toContain('hrms');
    expect(removedFieldsOf(again.compound(C0)).map((e) => e.key)).toEqual(['hrms']);
    const packed = await SiProject.open(unpackToMemory(packMemory(f), 'Example'));
    expect(fieldKeys(packed.compound(C0))).not.toContain('hrms');
    expect(removedFieldsOf(packed.compound(C0)).map((e) => e.key)).toEqual(['hrms']);
    await packed.applyDefaultFields(DATA);
    expect(fieldKeys(packed.compound(C0))).not.toContain('hrms');
  });
});

// (from the rule-6 reviews of the first version: other places that read or add a compound's fields)
describe('other paths respect a removed field', () => {
  it('a duplicate keeps the removal, so Apply Default Fields leaves the field off the copy too', async () => {
    const { p } = await openProject();
    await p.removeField(p.compound(C0), 'hrms');
    const [copy] = await duplicateCompound(p, p.compound(C0), ['name']);
    expect(removedFieldsOf(copy).map((e) => e.key)).toEqual(['hrms']);
    await p.applyDefaultFields(DATA);
    expect(fieldKeys(p.compound(copy.id))).not.toContain('hrms');
  });

  it('spectrum headers and captions take no conditions from a removed NMR field', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    expect(nmrConditions(c, '1H')[0]).not.toBe('');
    await p.removeField(c, 'nmr');
    expect(nmrConditions(c, '1H')).toEqual(['', '']);
  });

  it('the manuscript check compares no removed Yield or Name', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    expect(siDataOf(p).get(C0)).toMatchObject({ yield: expect.any(String), name: '1-Phenylethan-1-ol' });
    await p.removeField(c, 'yield');
    await p.removeField(c, 'name');
    expect(siDataOf(p).get(C0)).toEqual({});
  });

  it('a removed field’s flag is set aside with it and comes back with it', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.setFlag(c, 'hrms', true, 'check the adduct');
    const flagged = (): boolean => p.allFlags().some((x) => x.anchor.includes(C0) && x.anchor.includes('hrms') && !x.resolved);
    expect(flagged()).toBe(true);
    await p.removeField(c, 'hrms');
    expect(flagged()).toBe(false);
    await p.addField(c, { key: 'hrms' });
    expect(flagged()).toBe(true);
  });

  it('a new custom field doesn’t take the key of a removed one', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    show(mode, tabOf(p));
    const c = p.compound(C0);
    await p.addField(c, { key: 'custom_purity', custom: { label: 'Purity', type: 'number_unit' } });
    await p.removeField(c, 'custom_purity');
    vi.mocked(ask).mockImplementationOnce(async () => ({ key: '+custom' })).mockImplementationOnce(async () => ({ label: 'Purity', type: 'file' }));
    const priv = mode as unknown as { chooseField: (h: string[], l: string[], r: unknown[]) => Promise<unknown> };
    expect(await priv.chooseField(fieldKeys(c), [], removedFieldsOf(c))).toBeNull();
    expect(flashes.some((m) => /already/.test(m))).toBe(true);
  });

  it('the Name kept on the page prints even if an old note says it was removed', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    c.data.removed_fields = [{ key: 'name' }];
    expect(text(compoundTitle(c, '1'))).toContain('1-Phenylethan-1-ol');
  });

  it('removing a field the page doesn’t have changes nothing; odd notes are read safely', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.removeField(c, 'mp');
    expect(c.data.removed_fields).toBeUndefined();
    c.data.removed_fields = [{ key: 'hrms' }, { key: 'hrms' }, { key: 'notes' }, 'x', { key: 3 }];
    expect(removedFieldsOf(c).map((e) => e.key)).toEqual(['hrms']);
  });

  it('merging an import leaves a removed field off, even when it was empty', async () => {
    const para = (markup: string): Rd.Para => Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? []));
    const proj = await SiProject.create(new MemoryFolder('P'), 'P');
    // (textbook example compound; the numbers are placeholders, not checked as chemistry)
    const first = await SiApply.applyPlan(proj, SiImport.analyse([para('**Anisole (2a).** Colorless oil (10 mg, 80%).')]), 'a.docx');
    const c = proj.compound(first.created[0]);
    valuesOf(c).yield = {};
    await proj.saveCompound(c);
    await proj.removeField(c, 'yield');
    await SiApply.applyPlan(proj, SiImport.analyse([para('**Anisole (2a).** Colorless oil (9 mg, 75%).')]), 'b.docx', { sectionId: first.section_id });
    const after = proj.compound(first.created[0]);
    expect(fieldKeys(after)).not.toContain('yield');
    expect(removedFieldsOf(after).map((e) => e.key)).toEqual(['yield']);
    expect(valuesOf(after).yield).toEqual({});
  });

  it('the live link lists removed fields, and says when it adds one back', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.removeField(c, 'rf');
    const ctx = { p, ids: p.idReport() };
    const read = JSON.stringify(await readSi(ctx, { compound: C0 }));
    expect(read).toContain('"removed_fields":["rf"]');
    const plan = planField(ctx, { compound: C0, field: 'rf', value: { value: '0.5' }, replace: true } as Json);
    expect(plan.said).toContain('removed from this page on purpose');
  });
});

// (the low-impact readers the first version left: a general procedure's users, references' uses,
// the Dashboard's split NMR columns, and a file restored from the Trash)
describe('more readers leave a removed field out', () => {
  it('a compound whose Experimental procedure is removed no longer uses its general procedure', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const gp = (valuesOf(c).procedure as Json).gp as string;
    expect(p.gpUsers(gp).map((x) => x.id)).toContain(C0);
    await p.removeField(c, 'procedure');
    expect(p.gpUsers(gp).map((x) => x.id)).not.toContain(C0);
  });

  it('references cited only in a removed field aren’t counted as cited by the compound', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    const refs = ((valuesOf(c).references as Json).refs as unknown[]).map(String);
    const by = async (): Promise<boolean> => { const u = await p.referenceUses(); return refs.some((r) => u.get(r)?.compounds.includes(C0)); };
    expect(await by()).toBe(true);
    await p.removeField(c, 'references');
    expect(await by()).toBe(false);
  });

  it('the Dashboard’s split NMR columns come only from NMR fields on the pages', async () => {
    const { p } = await openProject();
    const extra = (): string[] => nmrNuclei(projectScope(p)).filter((n) => n !== '1H' && n !== '13C');
    const withExtra = p.compounds.filter((c) => fieldKeys(c).includes('nmr') && (valuesOf(c).nmr as Json[]).some((r) => !['1H', '13C'].includes(String(r.nucleus))));
    expect(withExtra.length).toBeGreaterThan(0);
    expect(extra().length).toBeGreaterThan(0);
    for (const c of withExtra) await p.removeField(c, 'nmr');
    expect(extra()).toEqual([]);
  });

  it('restoring a file of a removed field from the Trash puts the field back with it', async () => {
    const { p, f } = await openProject();
    const c = p.compound(C0);
    const def = ALL_FIELDS.get('spectra')!;
    const file = 'pasted 1H.svg';
    f.files.set(`${c.folder}/${def.subdir}/${file}`, new TextEncoder().encode('<svg>spectrum</svg>'));
    (valuesOf(c).spectra as Json[]).push({ file, type: '1H' });
    await p.saveCompound(c);
    await p.removeAttachment(c, def, file);
    await p.removeField(c, 'spectra');
    const entry = (await listTrash(p)).find((e) => e.kind === 'compound_file')!;
    const said = await restoreFromTrash(p, entry.id);
    await p.reload();
    const back = p.compound(C0);
    expect(fieldKeys(back)).toContain('spectra');
    expect(removedFieldsOf(back)).toEqual([]);
    expect((valuesOf(back).spectra as Json[]).some((i) => i.file === file)).toBe(true);
    expect(String(said)).toContain('restored its Spectra field');
  });

  it('an HRMS report restored from the Trash brings its removed HRMS field back', async () => {
    const { p, f } = await openProject();
    const c = p.compound(C0);
    f.files.set(`${c.folder}/hrms/report.txt`, new TextEncoder().encode('a report'));
    const v = p.hrmsValue(c);
    v.reports = [...(Array.isArray(v.reports) ? (v.reports as Json[]) : []), { kind: 'file', file: 'report.txt' }];
    await p.saveCompound(c);
    await p.removeHrmsReport(c, 'report.txt');
    await p.removeField(c, 'hrms');
    const entry = (await listTrash(p)).find((e) => e.kind === 'compound_file')!;
    const said = await restoreFromTrash(p, entry.id);
    await p.reload();
    expect(fieldKeys(p.compound(C0))).toContain('hrms');
    expect(String(said)).toContain('restored its HRMS field');
  });

  it('the Dashboard and the tree don’t count a flag set aside with a removed field', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.setFlag(c, 'hrms', true, 'check');
    const flagsOfRow = (): number => buildRows(p, sectionScope(p.section(DATA)), new Proxy({ idOf: () => '', warnings: () => [], label: (r: string) => r, formula: () => null }, { get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : () => null) }) as never).find((r) => r.compound.id === C0)!.flags;
    expect(flagsOfRow()).toBe(1);
    await p.removeField(c, 'hrms');
    expect(flagsOfRow()).toBe(0);
  });

  it('the Dashboard’s spectrum columns and the pasted-spectrum guess ignore removed fields', async () => {
    const { p } = await openProject();
    const extra = (): string[] => spectrumTypes(projectScope(p)).filter((t) => !['1H', '13C'].includes(t));
    const withExtra = p.compounds.filter((c) => fieldKeys(c).includes('spectra') && (valuesOf(c).spectra as Json[]).some((i) => !['1H', '13C'].includes(String(i.type))));
    for (const c of p.compounds) { valuesOf(c).nmr = (valuesOf(c).nmr as Json[] | undefined)?.filter((r) => ['1H', '13C'].includes(String(r.nucleus))); }
    if (withExtra.length) {
      expect(extra().length).toBeGreaterThan(0);
      for (const c of withExtra) await p.removeField(c, 'spectra');
    }
    expect(extra()).toEqual([]);
    const c = p.compound(C0);
    valuesOf(c).spectra = [{ file: 'a.pdf', type: '1H' }, { file: 'b.pdf', type: '13C' }];
    valuesOf(c).nmr = [{ nucleus: '31P', text: '31P NMR' }];
    expect(guessPastedType(c)).toBe('31P');
    await p.removeField(c, 'nmr');
    expect(guessPastedType(c)).toBe('Other');
  });

  it('the live link can add back a removed custom field', async () => {
    const { p } = await openProject();
    const c = p.compound(C0);
    await p.addField(c, { key: 'custom_purity', custom: { label: 'Purity', type: 'short_text' } });
    await p.removeField(c, 'custom_purity');
    const plan = planField({ p, ids: p.idReport() }, { compound: C0, field: 'custom_purity', value: { text: '99%' } } as Json);
    await plan.write!();
    expect(c.data.fields).toContainEqual({ key: 'custom_purity', custom: { label: 'Purity', type: 'short_text' } });
  });
});

describe('the compound page', () => {
  async function open() {
    const proj = await openProject();
    const mode = makeMode();
    const tab = tabOf(proj.p);
    tab.sheetState = { pick: { kind: 'compound', id: C0 } };
    show(mode, tab);
    await tick(60);
    return { ...proj, mode };
  }
  const row = (key: string): HTMLElement | null => document.querySelector<HTMLElement>(`.si-field[data-key="${key}"]`);

  it('the remove button takes the field off as one step of Undo, and the Removed line adds it back', async () => {
    const { p, j, mode } = await open();
    expect(row('notes')!.querySelector('.si-fremove')).toBeNull();
    row('hrms')!.querySelector<HTMLButtonElement>('.si-fremove')!.click();
    await mode.saved();
    j.settle();
    await tick(60);
    expect(fieldKeys(p.compound(C0))).not.toContain('hrms');
    expect(row('hrms')).toBeNull();
    const back = [...document.querySelectorAll<HTMLButtonElement>('.si-removed-btn')];
    expect(back.map((b) => b.textContent)).toEqual(['HRMS']);
    await mode.undo();
    await tick(60);
    expect(fieldKeys(p.compound(C0))).toContain('hrms');
    expect(p.compound(C0).data.removed_fields).toBeUndefined();
    expect(document.querySelector('.si-removed')).toBeNull();

    row('hrms')!.querySelector<HTMLButtonElement>('.si-fremove')!.click();
    await mode.saved();
    j.settle();
    await tick(60);
    document.querySelector<HTMLButtonElement>('.si-removed-btn')!.click();
    await mode.saved();
    await tick(60);
    expect(fieldKeys(p.compound(C0))).toContain('hrms');
    expect(row('hrms')).not.toBeNull();
  });

  it('Remove Field… on the ribbon offers the field last worked in', async () => {
    const { p, mode } = await open();
    row('rf')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    let offered = '';
    vi.mocked(ask).mockImplementationOnce(async (_t, fields) => { offered = String(fields[0].value); return { key: offered }; });
    await mode.run('remove-field');
    await mode.saved();
    expect(offered).toBe('rf');
    expect(fieldKeys(p.compound(C0) as SiCompound)).not.toContain('rf');
    expect(flashes.some((m) => m.startsWith('Removed Rf from this compound only'))).toBe(true);
  });
});
