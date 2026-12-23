// @vitest-environment jsdom
//
// PubChem looked up for a racemate, length boxes over unlike columns and paragraphs, and a save over a browser's file
// that can't be read. No network: PubChem's answers are made up in its own format.

import { afterEach, describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({ answer: 0, asked: [] as string[] }));
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: async (title: string) => { ui.asked.push(title); return ui.answer; },
}));

const fields = vi.hoisted(() => [] as { value: string }[][]);
vi.mock('../src/ui/ask', async (orig) => ({ ...await orig<typeof import('../src/ui/ask')>(), ask: async (_t: string, f: { value: string }[]) => { fields.push(f); return { px: f[0].value }; } }));

import { readFileSync } from 'node:fs';
import { rig, stubBrowser } from './review-batch12-harness';
import { docMode } from './doc-mode-harness';
import { askedAs, pubchemCard, pubchemCasOf, pubchemFind, type Fetch } from '../src/chem/pubchem';
import { CasMemory, casForStructure } from '../src/chem/cas';
import { casHtml } from '../src/ui/cas-panel';
import { pubchemHtml } from '../src/ui/pubchem-panel';
import { lookupName } from '../src/si/pubchem-name';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Tab, Workspace } from '../src/workspace';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ui.asked.length = 0; });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/**
 * PubChem as it answers for alanine: a SMILES's |…| extras are not read. L-alanine is CID 5950
 * (https://pubchem.ncbi.nlm.nih.gov/compound/5950), DL-alanine, with no configuration, CID 602
 * (https://pubchem.ncbi.nlm.nih.gov/compound/602).
 */
function pubchem(cids: Record<string, number>) {
  const asked: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (/\/compound\/smiles\//.test(url)) {
      const smiles = new URLSearchParams(String(init?.body)).get('smiles')!;
      asked.push(smiles);
      const cid = cids[smiles.split(' ')[0]];
      if (!cid) return json({}, 404);
      return json(/\/cids\//.test(url) ? { IdentifierList: { CID: [cid] } } : { PropertyTable: { Properties: [{ CID: cid, Title: `CID ${cid}` }] } });
    }
    const cid = Number(/cid\/(\d+)/.exec(url)?.[1]);
    if (/synonyms/.test(url)) return json({ InformationList: { Information: [{ Synonym: [cid === 602 ? '302-72-7' : '56-41-7'] }] } });
    return json({ PropertyTable: { Properties: [{ CID: cid, Title: `CID ${cid}` }] } });
  }) as unknown as Fetch;
  return { fetchFn, asked };
}
const ALANINE = { 'C[C@H](N)C(=O)O': 5950, 'C[CH](N)C(=O)O': 602 };

describe('PubChem ▸ a racemate', () => {
  it('is looked up as the compound with no configuration, not as the enantiomer drawn', async () => {
    const p = pubchem(ALANINE);
    expect(await pubchemFind('C[C@H](N)C(=O)O |&1:1|', p.fetchFn)).toEqual({ cid: 602, as: 'without' });
    expect(await pubchemFind('C[C@H](N)C(=O)O', p.fetchFn)).toEqual({ cid: 5950 });
    const said: string[] = [];
    expect((await pubchemCard({ smiles: 'C[C@H](N)C(=O)O |&1:1|' }, false, p.fetchFn, (as) => said.push(as)))?.cid).toBe(602);
    expect((await pubchemCard({ smiles: 'C[C@H](N)C(=O)O' }, false, p.fetchFn, (as) => said.push(as)))?.cid).toBe(5950);
    expect(said).toEqual(['without']);
    // (CAS RNs of DL- and L-alanine: the PubChem records above)
    expect((await pubchemCasOf('C[C@H](N)C(=O)O |&1:1|', p.fetchFn))?.cas).toEqual(['302-72-7']);
    // (the extras themselves are never sent)
    expect(p.asked.every((s) => !s.includes('|'))).toBe(true);
  });

  it('keeps the configuration its centers have to each other, and the rest of the structure’s', () => {
    // (no source needed: each is the SMILES given, with marks taken off as its groups say)
    // (racemic threonine: both centers in one group; an epimer at one center of two; two groups of one)
    expect(askedAs('C[C@@H](O)[C@H](N)C(=O)O |&1:1,3|')).toEqual([{ smiles: 'C[C@@H](O)[C@H](N)C(=O)O', as: 'drawn' }]);
    expect(askedAs('C[C@@H](O)[C@H](N)C(=O)O |a:3,&1:1|')[0]).toEqual({ smiles: 'C[CH](O)[C@H](N)C(=O)O', as: 'without' });
    expect(askedAs('C[C@@H](O)[C@H](N)C(=O)O |&1:1,&2:3|')[0]).toEqual({ smiles: 'C[CH](O)[CH](N)C(=O)O', as: 'without' });
    // (another group beside it: nothing is taken off, and it is said)
    for (const g of ['&1:1,o1:3', '&1:1,&2:3,99,&2:1']) expect(askedAs(`C[C@@H](O)[C@H](N)C(=O)O |${g}|`)).toEqual([{ smiles: 'C[C@@H](O)[C@H](N)C(=O)O', as: 'drawn' }]);
    // (a group with no configuration drawn: no source needed)
    expect(askedAs('CC(N)C(=O)O |&1:1|')).toEqual([{ smiles: 'CC(N)C(=O)O' }]);
    // (one enantiomer, which one unknown; no source needed: the SMILES given, as it is)
    expect(askedAs('C[C@H](N)C(=O)O |o1:1|')).toEqual([{ smiles: 'C[C@H](N)C(=O)O', as: 'drawn' }]);
    // (extras with no group in them are left off)
    expect(askedAs('C[C@H](N)C(=O)O |(0,0,;1,0,;1,1,;2,0,;3,0,;2,1,)|')).toEqual([{ smiles: 'C[C@H](N)C(=O)O' }]);
  });

  it('is said to be the enantiomer drawn where PubChem has only that', async () => {
    const p = pubchem({ 'C[C@H](N)C(=O)O': 5950 });
    expect(await pubchemFind('C[C@H](N)C(=O)O |&1:1|', p.fetchFn)).toEqual({ cid: 5950, as: 'drawn' });
    let kept: string | null = null;
    const memory = new CasMemory({ read: () => kept, write: (t) => { kept = t; } });
    const deps = { library: async () => [], memory, online: true, canonical: async (s: string) => s, fetchFn: p.fetchFn };
    const key = 'C[C@H](N)C(=O)O |&1:1|';
    // (an answer kept by an earlier version, which doesn't say how it was found, is asked for again)
    memory.remember([{ cas: '56-41-7', smiles: key, key, whole: true, source: 'PubChem', found: '2026-01-01' }]);
    expect(memory.byKey(key)).toBeNull();
    const got = await casForStructure(key, deps);
    expect(got).toMatchObject({ kind: 'found', cas: ['56-41-7'], note: expect.stringContaining('enantiomer drawn') });
    expect(await casForStructure(key, deps)).toMatchObject({ note: expect.stringContaining('enantiomer drawn') });
    // (nor does L-alanine's number bring back the racemate)
    expect(memory.byCas('56-41-7')).toBeNull();
    expect(casHtml(got, 0).row).toContain('(enantiomer)');
    const c = { cid: 5950, title: 'L-alanine', iupac: '', cas: [], hazards: { signal: null, pictograms: [], statements: [] }, meltingPoint: [], boilingPoint: [], density: [] };
    expect(pubchemHtml({ kind: 'found', c, as: 'drawn' }, 0)).toContain('enantiomer drawn');
    expect(pubchemHtml({ kind: 'found', c, as: 'without' }, 0)).not.toContain('enantiomer drawn');
  });

  it('is not looked up by its SMILES alone anywhere in the Analysis panel', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    for (const by of ['lookUpOnPubChem(r.smiles', 'findCas(r.smiles', 'pubchemStates.get(r.smiles', 'casStateOf(r.smiles', 'casStates.has(r.smiles', 'pubchemStates.has(r.smiles']) expect(main).not.toContain(by);
  });

  it('gets no enantiomer’s name in an SI Project without asking', async () => {
    const fetchFn = (async () => json({ PropertyTable: { Properties: [{ CID: 5950, IUPACName: '(2S)-2-aminopropanoic acid', Title: 'Alanine' }] } })) as unknown as Fetch;
    expect((await lookupName('QNAYBMKLOCPYGJ-REOHCLBHSA-N', 1, fetchFn)).status).toBe('found');
    expect(await lookupName('QNAYBMKLOCPYGJ-REOHCLBHSA-N', 1, fetchFn, true)).toMatchObject({ status: 'no_stereo', message: expect.stringContaining('enantiomer drawn') });
  });
});

const box = (id: string) => document.querySelector<HTMLInputElement>(id)!;
const enter = (el: HTMLElement) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };

describe('Document ▸ a length box where what is picked differs', () => {
  it('is empty for paragraphs with other indents, and Enter with nothing typed changes none', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{ indent: 18 }, { indent: 36 }] });
    const ribbon = () => (dm as never as { updateRibbon(): void }).updateRibbon();
    f.ed.select(0, 7);
    ribbon();
    expect([box('#doc-ind-left').value, box('#doc-ind-right').value]).toEqual(['', '0']);
    enter(box('#doc-ind-left'));
    expect(f.t.paras!.map((p) => p.indent)).toEqual([18, 36]);
    // (what is typed goes to both)
    const el = box('#doc-ind-left');
    el.focus(); el.value = '1'; enter(el);
    expect(f.t.paras!.map((p) => p.indent)).toEqual([72, 72]);
  }, 60_000);
  it('is empty for cells dragged across whose paragraphs differ', async () => {
    const cell = (text: string, indent: number) => ({ runs: [{ text }], paras: [{ indent }] });
    const { dm, f } = await docMode({ runs: [{ text: '\ufffc', obj: 2 }, { text: '\n' }], paras: [{}, {}], objects: { 2: { kind: 'table', table: { cols: [100, 100], rows: [[cell('Entry', 18), cell('Yield', 36)]], head: 1 } } } } as never);
    const p = dm as never as { startCell(id: number, r: number, c: number): boolean; cellRange: unknown; updateRibbon(): void };
    p.startCell(2, 0, 0);
    p.cellRange = { id: 2, r0: 0, c0: 0, r1: 0, c1: 1 };
    p.updateRibbon();
    expect(box('#doc-ind-left').value).toBe('');
    enter(box('#doc-ind-left'));
    expect((f.t.objects[2] as never as { table: { rows: { paras: { indent?: number }[] }[][] } }).table.rows[0].map((c) => c.paras[0].indent)).toEqual([18, 36]);
  }, 60_000);
  it('is empty for a table picked whole whose columns differ', async () => {
    const cell = (text: string) => ({ runs: [{ text }] });
    const { dm, f } = await docMode({ runs: [{ text: '\ufffc', obj: 2 }], paras: [{}], objects: { 2: { kind: 'table', table: { cols: [100, 60], rows: [[cell('Entry'), cell('Yield')]], head: 1 } } } } as never);
    vi.spyOn(dm as never as { pickedTable(): number }, 'pickedTable').mockReturnValue(2);
    const ribbon = () => (dm as never as { updateRibbon(): void }).updateRibbon();
    const cols = () => (f.t.objects[2] as never as { table: { cols: number[] } }).table.cols;
    ribbon();
    const el = box('#doc-tbl-width');
    expect(el.value).toBe('');
    enter(el);
    expect(cols()).toEqual([100, 60]);
    el.focus(); el.value = '1'; enter(el);
    expect(cols()).toEqual([72, 72]);
    ribbon();
    el.blur();
    ribbon();
    expect(el.value).toBe('1');
  }, 60_000);
});

describe('Spreadsheet ▸ Row Height and Column Width', () => {
  it('are empty for rows or columns of other sizes, and OK then changes none', async () => {
    stubBrowser();
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { s.setRowHeight(1, 50); s.setColWidth(2, 90); });
    const ask = async (kind: 'row' | 'col', a: number, b: number) => {
      mode.view.select({ r1: a, c1: a, r2: b, c2: b }, { r: a, c: a });
      await (priv as never as { askSize(kind: string): Promise<void> }).askSize(kind);
      return fields.pop()![0].value;
    };
    expect([await ask('row', 0, 2), await ask('col', 1, 3)]).toEqual(['', '']);
    expect([s.rowHeights.get(1), s.rowHeights.get(2), s.colWidths.get(2), s.colWidths.get(3)]).toEqual([50, undefined, 90, undefined]);
    expect([await ask('row', 1, 1), await ask('col', 2, 2)]).toEqual(['50', '90']);
  });
});

describe('Save over a browser’s file that can’t be read', () => {
  const run = async (error: string, how: 'saved' | 'autosaved') => {
    const handle = { name: 'a.cdxml', getFile: async () => { throw new DOMException('no', error); }, queryPermission: async () => (error === 'NotAllowedError' ? 'prompt' : 'granted') };
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'handle', handle }, stamp: { modified: 1, size: 2 }, dirty: true } as unknown as Tab;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, versionsDays: 0, autoSave: true, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws: { tabs: [tab], fileTabs: [tab] } as unknown as Workspace, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    return keeper.beforeWrite(tab, tab.ref, tab.name, how);
  };
  it('asks first when it is there, and not when it is gone or the browser has to ask for permission', async () => {
    ui.answer = 0;
    expect(await run('NotReadableError', 'saved')).toBe('stop');
    expect(ui.asked).toEqual(['File Changed on Disk']);
    expect(await run('NotReadableError', 'autosaved')).toBe('stop');
    expect(await run('UnknownError', 'saved')).toBe('stop');
    for (const gone of ['NotFoundError', 'NotAllowedError']) expect(await run(gone, 'saved')).toBe('go');
    expect(ui.asked).toHaveLength(2);
  });
});
