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
