// @vitest-environment jsdom
//
// Batch 1040: NMR, properties and analysis low-severity fixes in windows and panels. Each fix's
// test fails on the code before it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contents } from '../src/model';
import { makeStructure } from '../src/sheet/workbook';
import type { MolProps } from '../src/sheet/properties';
import { minusSigns } from '../src/ui/knowledge-base';
import { analysisHtml } from '../src/ui/analysis-panel';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { rig, stubBrowser } from './review-batch12-harness';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Spreadsheet ▸ the structure panel\'s logS row', () => {
  beforeEach(() => stubBrowser());
  it('shows a dash with the reason for a salt, as cLogP does', () => {
    // sodium acetate, PubChem CID 517045: C2H3NaO2, 82.03 g/mol, monoisotopic mass 82.0031 u
    const salt: MolProps = { formula: 'C2H3NaO2', mw: 82.03, exact: 82.0031, charge: 0, smiles: 'CC(=O)[O-].[Na+]', inchikey: '', clogp: null, tpsa: 40.1, hbd: 0, hba: 2, rotb: 0 };
    const { priv } = rig();
    const drawing: Contents = { atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: 'C' }] }] };
    vi.spyOn(priv.chem, 'structure').mockReturnValue(salt);
    const box = priv.structureTable(makeStructure(drawing), 0) as HTMLElement;
    const row = (label: string) => [...box.querySelectorAll('tr')].find((tr) => tr.querySelector('th')?.firstChild?.textContent === label);
    expect(row('cLogP')?.querySelector('td')?.textContent).toBe('—');
    expect(row('logS')?.querySelector('td')?.textContent).toBe('—');
    expect(row('logS')?.querySelector<HTMLElement>('th .info-icon')?.dataset.tip).toMatch(/more than one molecule or ion/);
  });
});

describe('Knowledge Base ▸ minus signs in a range written with a space', () => {
  it('keeps the hyphen of "5 -10" and still writes a minus sign for a negative value', () => {
    expect(minusSigns('5 -10')).toBe('5 -10');
    expect(minusSigns('12  -20 (est.)')).toBe('12  -20 (est.)');
    expect(minusSigns('-94.3')).toBe('−94.3');
    expect(minusSigns('ca. -40')).toBe('ca. −40');
    expect(minusSigns('4.2, -1.3')).toBe('4.2, −1.3');
  });
  it('still writes a minus sign for each negative value of a cell of several values', () => {
    expect(minusSigns('-0.07 -0.17')).toBe('−0.07 −0.17');
    expect(minusSigns('-94.3 -88.1')).toBe('−94.3 −88.1');
    expect(minusSigns('1 -2 -3')).toBe('1 −2 −3');
    expect(minusSigns('0.12 -0.17')).toBe('0.12 −0.17');
    expect(minusSigns('4.2 -1.3')).toBe('4.2 −1.3');
    expect(minusSigns('10 -5')).toBe('10 −5');
  });
});

describe('Analysis panel ▸ a repeat group counted unit by unit', () => {
  it('says why logP and the other estimates are not shown', () => {
    const props = { countsOnly: true, counts: { C: 2, H: 4 }, weights: {}, clogp: 1, mr: 1, tpsa: 0, hbd: 0, hba: 0, rotb: 0, heavy: 2, fsp3: 1, joback: { tb: null, tm: null, groups: {} }, logS: null, vp: null, henry: null, pka: [], density: null };
    // (polyethylene's unit, C2H4, PubChem CID 6325 for ethylene: 28.05 g/mol; the whole made up)
    const prefs = { ...DEFAULT_ANALYSIS, rows: DEFAULT_ANALYSIS.rows.map((r) => (r.key === 'clogp' ? { ...r, on: true } : r)) };
    const html = analysisHtml({ formula: 'C200H402', exact: 2807.15, mw: 2808.4, charge: 0, smiles: '', props } as never, 0, '[M+H]+', { prefs });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const why = /numbered repeat group counted unit by unit/;
    expect([...doc.querySelectorAll('p')].some((p) => why.test(p.textContent ?? ''))).toBe(true);
    const logp = doc.querySelector('tr[data-row="clogp"]');
    expect(logp?.querySelector('td')?.textContent).toBe('—');
    expect(logp?.querySelector('th')?.getAttribute('title')).toMatch(why);
  });
});

describe('SI Project ▸ NMR Impurities cites its source by title', () => {
  it('names the paper by its title, not its first author', async () => {
    const at = '../src/ui/si-settings';
    const { siSettingsWindow } = await import(/* @vite-ignore */ at) as typeof import('../src/ui/si-settings');
    siSettingsWindow({ settings: {}, readOnly: false } as never, { save: async () => {}, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} } as never, 'impurities');
    await tick(10);
    const text = [...document.querySelectorAll<HTMLElement>('dialog, dialog *')].map((d) => `${d.dataset.tip ?? ''} ${d.title} ${d.getAttribute('aria-label') ?? ''}`).join(' ');
    expect(text).toContain('Organometallics 2010, 29, 2176');
    expect(text).toContain('NMR Chemical Shifts of Trace Impurities');
    expect(text).not.toMatch(/et al\./);
    for (const d of document.querySelectorAll('dialog')) d.close();
    await tick(60);
  });
});

describe('Knowledge Base ▸ Copy Table and folded groups', () => {
  it('copies only the rows showing, and every row again once the group is opened', async () => {
    const { KnowledgeBaseWindow } = await import('../src/ui/knowledge-base');
    const { KEY_PKA_TABLE } = await import('../src/kb/pka-key');
    const copied: string[] = [];
    await new KnowledgeBaseWindow({
      flash: () => {}, readImported: async () => null, writeImported: async () => {}, pickTable: async () => null,
      copyText: async (t: string) => { copied.push(t); }, openUrl: () => {}, canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    } as never).open();
    [...document.querySelectorAll<HTMLElement>('.kb-tab')].find((b) => b.textContent?.startsWith('Key pKa'))!.click();
    const copy = () => [...document.querySelectorAll<HTMLButtonElement>('.kb-window button')].find((b) => b.textContent === 'Copy Table')!.click();
    const lines = () => copied[copied.length - 1].trimEnd().split('\n').length - 1;
    const head = () => document.querySelector<HTMLElement>('.kb-window .kb-fold th')!;
    const folded = Number(head().querySelector('.kb-fold-count')!.textContent);
    expect(folded).toBeGreaterThan(0);
    head().click();
    copy();
    await tick();
    expect(lines()).toBe(KEY_PKA_TABLE.rows.length - folded);
    // (opened again, its rows are copied too)
    head().click();
    copy();
    await tick();
    expect(lines()).toBe(KEY_PKA_TABLE.rows.length);
  });
  it('copies every row when every group is folded and says so', async () => {
    const { KnowledgeBaseWindow } = await import('../src/ui/knowledge-base');
    const { KEY_PKA_TABLE } = await import('../src/kb/pka-key');
    const copied: string[] = [], flashed: string[] = [];
    await new KnowledgeBaseWindow({
      flash: (m: string) => { flashed.push(m); }, readImported: async () => null, writeImported: async () => {}, pickTable: async () => null,
      copyText: async (t: string) => { copied.push(t); }, openUrl: () => {}, canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    } as never).open();
    [...document.querySelectorAll<HTMLElement>('.kb-tab')].find((b) => b.textContent?.startsWith('Key pKa'))!.click();
    const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-window button')].find((b) => b.textContent === name)!;
    button('Collapse All').click();
    button('Copy Table').click();
    await tick();
    expect(copied[copied.length - 1].trimEnd().split('\n').length - 1).toBe(KEY_PKA_TABLE.rows.length);
    expect(flashed[flashed.length - 1]).toMatch(/^Copied all \d+ rows .*\(every group is folded\)/);
  });
});
