// @vitest-environment jsdom
//
// Suggestions: an HRMS adduct that isn't printed is settled by the structure, the name or the mass
// when they leave one reading; otherwise its box stays empty, nothing is calculated or printed from
// it, and it waits to be accepted, rejected or typed (src/si/suggestions.ts, hrms-evidence.ts).
// Masses: IUPAC atomic masses (2021) less the electron's (CODATA 2018): C8H8Cl⁺ 139.0309,
// C8H10ClO⁺ 157.0415, C16H36N⁺ 242.2842, C8H9O⁺ 121.0648.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import * as I from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { molFacts, type MolFacts } from '../src/si/chem';
import { hrmsAdduct } from '../src/si/fields';
import { hrmsSentence } from '../src/si/blocks';
import { compoundHrms } from '../src/si/checks';
import { settleAdduct, withoutKnownFormula } from '../src/si/hrms-evidence';
import { accepted, isUndecided, rejected, reopened, suggestionOf, UNDECIDED_KEY } from '../src/si/suggestions';
import { suggestionsOf } from '../src/ui/si-suggestions';
import { SiMode } from '../src/ui/si-mode';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const molOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { m.set_new_coords(); return m.get_molblock(); } finally { m.delete(); } };
const factsOf = (smiles: string): MolFacts => molFacts(RDKit, molOf(smiles));
const CHLORO = 'CC(O)c1ccc(Cl)cc1', LINE = 'HRMS (ESI) m/z: calcd for C8H8Cl 139.0309, found 139.0313.';

type Json = Record<string, unknown>;
function read(line: string, more: Partial<I.ImportedCompound> = {}): I.ImportedCompound {
  const c = I.newCompound('2d', '', more);
  I.parseData(line, c);
  return c;
}
const hrms = (c: I.ImportedCompound): Json => c.values.hrms as Json;

describe('an HRMS line with no adduct', () => {
  it('is settled by the structure when one usual ion of it has the printed mass', () => {
    const c = read(LINE);
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c)).toMatchObject({ adduct: '[M−H2O+H]+' });
    expect(isUndecided(hrms(c), 'adduct')).toBe(false);
    expect(c.warnings.filter((w) => /adduct/i.test(w))).toEqual([]);
  });
  it('is asked about when nothing says which of two readings it is, and nothing is filled in', () => {
    const c = read(LINE);
    settleAdduct(c, null, { file: 'Example SI.pdf' });
    expect(hrms(c).adduct).toBeUndefined();
    expect(hrms(c).formula).toBeUndefined();
    expect(hrmsAdduct(hrms(c))).toBe('');
    const s = suggestionOf(hrms(c), 'adduct')!;
    expect(s.readings.map((r) => r.set.adduct)).toEqual(['[M+H]+']);
    expect(s.readings[0].set.formula).toBe('C8H7Cl');
    expect(s.source).toMatchObject({ file: 'Example SI.pdf', mark: 'calcd for C8H8Cl 139.0309' });
    expect(s.source!.text).toContain(s.source!.mark!);
    expect(c.warnings.join(' ')).toContain('Review Suggestions');
    // the structure found later settles it, and takes the warning back
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c).adduct).toBe('[M−H2O+H]+');
    expect(UNDECIDED_KEY in hrms(c)).toBe(false);
    expect(c.warnings.join(' ')).not.toContain('Review Suggestions');
  });
  it('offers the ion itself too when its formula allows a quaternary one', () => {
    const c = read('HRMS (ESI) m/z: calcd for C16H36N 242.2842; found 242.2840.');
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set)).toEqual([{ adduct: '[M+H]+', formula: 'C16H35N' }, { adduct: '[M]+', formula: 'C16H36N+' }]);
  });
  it('asks about the usual reading of an ion printed with its charge until the structure or the name bears it out', () => {
    const line = 'HRMS (ESI) m/z: calcd for C8H9O+ 121.0648, found 121.0650.', c = read(line), named = read(line);
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set)).toEqual([{ adduct: '[M+H]+', formula: 'C8H8O' }]);
    settleAdduct(named, factsOf('CC(=O)c1ccccc1'), { isName: true });
    expect(hrms(named).adduct).toBe('[M+H]+');
    // (settled stays settled when its page has nothing more to say, and a structure drawn there wins)
    settleAdduct(named, null);
    expect(hrms(named).adduct).toBe('[M+H]+');
    settleAdduct(named, factsOf('CC(O)(O)c1ccccc1'));
    expect(hrms(named).adduct).toBe('[M−H2O+H]+');
  });
  it('reads a quaternary ammonium ion as [M]+ from its drawing, and a protonated amine as [M+H]+', () => {
    const line = 'HRMS (ESI) m/z: calcd for C16H36N+ 242.2842; found 242.2840.';
    const salt = read(line), amine = read(line);
    settleAdduct(salt, factsOf('CCCC[N+](CCCC)(CCCC)CCCC'));
    expect(hrms(salt).adduct).toBe('[M]+');
    settleAdduct(amine, factsOf('CCCCCCCCN(CCCC)CCCC'));
    expect(hrms(amine).adduct).toBe('[M+H]+');
  });
  it('asks when the structure fits no usual ion', () => {
    const c = read(LINE);
    settleAdduct(c, factsOf('CC(O)c1ccccc1'));
    expect(hrms(c).adduct).toBeUndefined();
    expect(isUndecided(hrms(c), 'adduct')).toBe(true);
  });
  it('leaves an adduct typed in the import window alone', () => {
    const c = read(LINE);
    hrms(c).adduct = '[M+H]+';
    hrms(c).adduct_typed = true;
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c).adduct).toBe('[M+H]+');
  });
});

describe('a suggestion', () => {
  const value = (): Json => { const c = read(LINE); settleAdduct(c, null); return hrms(c); };
  it('is accepted, rejected and opened again without touching the rest of its field', () => {
    const v = value(), s = suggestionOf(v, 'adduct')!;
    const yes = accepted(v, 'adduct', s.readings[0]);
    expect(yes).toMatchObject({ adduct: '[M+H]+', found: '139.0313' });
    expect(UNDECIDED_KEY in yes).toBe(false);
    const no = rejected(v, 'adduct', 'Researcher', '2027-01-02T00:00:00');
    expect(hrmsAdduct(no)).toBe('');
    expect(suggestionOf(no, 'adduct')).toMatchObject({ rejected: { by: 'Researcher' } });
    expect(suggestionOf(no, 'adduct')!.source).toBeUndefined();
    expect(suggestionOf(reopened(no, 'adduct'), 'adduct')!.rejected).toBeUndefined();
    expect(v).toEqual(value());
  });
  it('no longer counts once its box is filled, by an older version too', () => {
    const v = { ...value(), adduct: '[M+Na]+' };
    expect(isUndecided(v, 'adduct')).toBe(false);
    expect(hrmsAdduct(v)).toBe('[M+Na]+');
  });
  it('reads a damaged one as none, or without what is damaged', () => {
    for (const bad of [null, 3, 'x', [], { adduct: null }, { adduct: [] }, { adduct: 'x' }]) expect(suggestionOf({ [UNDECIDED_KEY]: bad }, 'adduct')).toBeNull();
    expect(suggestionOf({ [UNDECIDED_KEY]: {} }, 'constructor')).toBeNull();
    expect(suggestionOf({ [UNDECIDED_KEY]: { adduct: { why: 4, readings: [null, { label: 'x' }, { label: 'y', set: { formula: 'C' } }], source: 7 } } }, 'adduct')).toEqual({ why: '4', readings: [] });
  });
  it('drops the formula of a reading that the structure gives by itself', () => {
    const f = factsOf(CHLORO);
    expect(withoutKnownFormula(f, { adduct: '[M+H]+', formula: 'C8H9ClO' })).toEqual({ adduct: '[M+H]+' });
    expect(withoutKnownFormula(f, { adduct: '[M+H]+', formula: 'C8H7Cl' })).toEqual({ adduct: '[M+H]+', formula: 'C8H7Cl' });
  });
});

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function project(compounds: I.ImportedCompound[]): Promise<{ p: SiProject; result: Awaited<ReturnType<typeof applyPlan>> }> {
  const p = await SiProject.create(new JournalFolder(new MemoryFolder('Suggestions')), 'Example');
  const plan = { ...I.newPlan(), compounds };
  const result = await applyPlan(p, plan, 'Example SI.pdf', { factsOf: async (m) => molFacts(RDKit, m) });
  return { p, result };
}

describe('after an import', () => {
  it('is in the project and its saved file, listed, and never calculated or printed', async () => {
    const { p, result } = await project([read(LINE, { cid: '2d' })]);
    const c = p.compounds[0];
    expect(result.undecided).toEqual([{ compound: c.id, field: 'hrms', part: 'adduct' }]);
    expect(suggestionsOf(p)).toHaveLength(1);
    await p.reload();
    expect(suggestionsOf(p)).toHaveLength(1);
    const v = valuesOf(p.compounds[0]).hrms as Json;
    expect(compoundHrms(p, p.compounds[0], factsOf(CHLORO))).toEqual([null, '']);
    expect(v.found).toBe('139.0313');
    expect(hrmsSentence(p, p.compounds[0], null).map((r) => r.text).join('')).toBe('HRMS (ESI) m/z: found 139.0313.');
  });
  it('is settled by the structure of the page it is merged into', async () => {
    const first = read('', { cid: '2d', structure: molOf(CHLORO), use_structure: true });
    const { p } = await project([first]);
    await applyPlan(p, { ...I.newPlan(), compounds: [read(LINE, { cid: '2d' })] }, 'Example SI.pdf', { factsOf: async (m) => molFacts(RDKit, m), sectionId: p.dataSections[0].id });
    expect(p.compounds).toHaveLength(1);
    expect(hrmsAdduct(valuesOf(p.compounds[0]).hrms as Json)).toBe('[M−H2O+H]+');
  });
});

function makeMode(): { mode: SiMode; said: string[] } {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const said: string[] = [];
  const base: Record<string, unknown> = {
    flash: (t: string) => { said.push(t); }, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    siFacts: async (ms: string[]) => ms.map((m) => (m ? molFacts(RDKit, m) : null)),
  };
  return { mode: new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never), said };
}
const press = (key: string): void => { document.querySelector('.si-sug-body')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
const shown = (): string => document.querySelector('.si-sug')?.textContent ?? '';

describe('Review Suggestions', () => {
  const two = (): I.ImportedCompound[] => [read(LINE, { cid: '2d' }), read('HRMS (ESI) m/z: calcd for C8H9O 121.0648, found 121.0650.', { cid: '2a' })];
  async function open(list: I.ImportedCompound[], pick: object = { kind: 'suggestions' }): Promise<{ p: SiProject; mode: SiMode; said: string[] }> {
    const { p } = await project(list), { mode, said } = makeMode();
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } } as never);
    await tick(50);
    return { p, mode, said };
  }
  const adductOf = (p: SiProject, i: number): unknown => (valuesOf(p.compounds[i]).hrms as Json).adduct;

  it('goes through them by key, each one step of Undo', async () => {
    const { p, mode } = await open(two());
    expect(shown()).toContain('0 of 2 decided');
    expect(document.querySelector('.si-sug mark')?.textContent).toBe('calcd for C8H8Cl 139.0309');
    press('a');
    await tick(50);
    expect(adductOf(p, 0)).toBe('[M+H]+');
    expect(shown()).toContain('1 of 2 decided');
    // (on to the next one)
    expect(document.querySelector('.si-sug mark')?.textContent).toContain('C8H9O');
    press('r');
    await tick(50);
    expect(adductOf(p, 1)).toBeUndefined();
    expect(suggestionsOf(p)).toHaveLength(0);
    expect(shown()).toContain('2 of 2 decided');
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(1);
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
    expect(adductOf(p, 0)).toBeUndefined();
  });
  it('takes a value typed in place of the readings', async () => {
    const { p } = await open(two());
    press('e');
    await tick(20);
    const input = document.querySelector<HTMLInputElement>('.si-sug-decide input')!;
    input.value = '[M−H2O+H]+';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await tick(50);
    expect(adductOf(p, 0)).toBe('[M−H2O+H]+');
    expect(suggestionsOf(p)).toHaveLength(1);
  });
  it('accepts one kind at once, as one step', async () => {
    const { p, mode } = await open(two());
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Show Together')!.click();
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Accept All (2)')!.click();
    await tick(80);
    expect([adductOf(p, 0), adductOf(p, 1)]).toEqual(['[M+H]+', '[M+H]+']);
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
  });
  it('shows it beside the empty box of the compound’s page, and typing there decides it', async () => {
    const { p, mode } = await open(two());
    (mode as unknown as { go(x: object): void }).go({ kind: 'compound', id: p.compounds[0].id });
    await tick(50);
    const chip = document.querySelector<HTMLElement>('.si-sug-chip')!;
    expect(chip.textContent).toContain('No adduct is printed');
    const box = document.querySelector<HTMLInputElement>('input[aria-label="HRMS Adduct"]')!;
    expect([box.value, box.placeholder]).toEqual(['', '']);
    await p.setPart(p.compounds[0], 'hrms', 'adduct', '[M+Na]+');
    expect(suggestionsOf(p)).toHaveLength(1);
    expect(UNDECIDED_KEY in (valuesOf(p.compounds[0]).hrms as Json)).toBe(false);
  });
  it('changes nothing in a project open read-only', async () => {
    const { p } = await open(two());
    Object.defineProperty(p, 'readOnly', { get: () => true });
    press('1');
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
  });
});
