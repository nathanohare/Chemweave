// @vitest-environment jsdom
//
// Live Link's SI Project requests (src/live/link.ts → SiMode.liveRead and liveChange in
// src/ui/si-mode.ts → src/si/live-si.ts): an AI assistant reads an SI project open in Chemweave
// and fills in its fields, NMR reports and flags, each change one step of Undo, checked as the
// page checks it, never over text the chemist typed unless it says "replace".
//
// The project is made here. Its compounds are textbook ones (acetanilide, 4-fluoroacetanilide);
// every value typed into them is made up for the test, as the format guide's examples are
// (docs/guide/si-import-for-ai.md), and nothing here checks chemistry the program works out.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { SiMode } from '../src/ui/si-mode';
import { handleCall, LiveSession, siTabProblem, type LiveHost } from '../src/live/link';
import { nucleusOf } from '../src/si/live-si';
import { answer } from '../src/cli/mcp';

const flashes: string[] = [];
function makeMode(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  const host = new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) });
  return new SiMode(host as never);
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A project with one Data section (IDs 2a, 2b) and two compounds, the first partly filled in by the chemist. */
async function build(f: MemoryFolder): Promise<void> {
  const p = await SiProject.create(f, 'Example SI');
  const s = await p.addSection('data', 'Synthesis and Characterization');
  await p.setIdTable(s.id, ['2a', '2b']);
  const a = await p.addCompound(s.id, undefined, 'acetanilide');
  const b = await p.addCompound(s.id, undefined, 'fluoro');
  await p.setValue(a, 'name', { text: 'N-Phenylacetamide' });
  await p.setValue(a, 'physical_state', { text: 'white solid' });
  await p.setValue(b, 'name', { text: 'N-(4-Fluorophenyl)acetamide' });
  await p.writeCompoundText(a, 'procedure', 'The product was washed with cold water.');
  await p.setValue(a, 'nmr', [
    { id: 'r-00000001', nucleus: '1H', label: '', text: '1H NMR (400 MHz, CDCl3) δ 7.50 (d, J = 8.0 Hz, 2H).' },
    { id: 'r-00000002', nucleus: '13C', label: '', text: '' },
  ]);
  await p.setFlag(a, 'yield', true, '[MISSING: yield] not in the draft', { by: 'Researcher', at: '2026-01-15T09:30:00' });
}

interface Opened { f: MemoryFolder; j: JournalFolder; p: SiProject; mode: SiMode; tab: { id: number; mode: string; name: string; si: SiProject; sheetState: unknown } }
async function open(opts: { readOnly?: boolean } = {}): Promise<Opened> {
  const f = new MemoryFolder('Example SI');
  await build(f);
  const j = new JournalFolder(f);
  const p = await SiProject.open(j, { readOnly: opts.readOnly });
  const mode = makeMode();
  const tab = { id: 1, mode: 'si', name: 'Example SI.chemsi', si: p, sheetState: null };
  mode.show(tab as never);
  await tick(30);
  return { f, j, p, mode, tab };
}

const WHO = 'Claude Code';
/** The link's host as main.ts makes it, for the SI Project in front. */
function linkHost(o: Opened, allowed: string[] = [WHO]): LiveHost {
  return {
    prefs: () => ({ on: true, allowed }),
    savePrefs: () => {},
    tabs: () => [{ index: 1, name: o.tab.name, kind: 'SI Project', front: true, unsaved: false, readable: true, readWith: 'app_read_si' }],
    read: async () => { throw new Error('not a drawing'); },
    insert: async () => 'no', text: async () => 'no',
    siRead: (_tab, what) => o.mode.liveRead(o.tab as never, what),
    siChange: async (op, args, who) => (await o.mode.liveChange(o.tab as never, op, args, who)).done,
    ask: async () => 'once',
  };
}
/** A request through the link. A change's answer names the project's tab first ("In "Example SI.chemsi": …"): checked, then taken off. */
async function call(o: Opened, req: Json, s = new LiveSession(), host = linkHost(o)): Promise<Record<string, unknown>> {
  const got = await handleCall({ client: WHO, ...req }, host, s);
  const named = `In "${o.tab.name}": `;
  for (const k of ['done', 'error'] as const) {
    if (typeof got[k] !== 'string' || !String(req.op).startsWith('si-') || req.op === 'si-read') continue;
    if ((got[k] as string).startsWith(named)) got[k] = (got[k] as string).slice(named.length);
    else if (k === 'done') throw new Error(`The answer doesn't name its tab: ${String(got[k])}`);
  }
  return got;
}
const byPrinted = (o: Opened, id: string): SiCompound => o.p.compounds.find((c) => o.p.idReport().ids.get(c.id) === id)!;
const fileOf = (o: Opened, c: SiCompound): Json => JSON.parse(new TextDecoder().decode(o.f.files.get(`${c.folder}/compound.json`)!)) as Json;
const projectFiles = (o: Opened): string => JSON.stringify([...o.f.files].filter(([k]) => !k.startsWith('build/')).map(([k, v]) => [k, new TextDecoder().decode(v)]));

beforeEach(() => { flashes.length = 0; });

describe('reading an open SI project', () => {
  it('lists sections, general procedures, compounds with their fields and flags, and warnings', async () => {
    const o = await open();
    const s = o.p.dataSections[0];
    await o.p.addGeneralProcedure(s.id);
    const got = await call(o, { op: 'si-read' });
    expect(got.error).toBeUndefined();
    expect(got.title).toBe('Example SI');
    expect(got.read_only).toBe(false);
    const sections = got.sections as Json[];
    expect(sections.find((x) => x.id === s.id)).toMatchObject({ name: 'Synthesis and Characterization', type: 'Data', compounds: ['2a', '2b'] });
    expect((got.general_procedures as Json[])[0]).toMatchObject({ name: 'General Procedure A', section: s.id });
    const [a, b] = got.compounds as Json[];
    expect(a).toMatchObject({ printed_id: '2a', name: 'N-Phenylacetamide', id: byPrinted(o, '2a').id });
    expect(b.printed_id).toBe('2b');
    const fields = a.fields as Json[];
    expect(fields.find((x) => x.key === 'physical_state')).toMatchObject({ label: 'Physical state', kind: 'parts', value: { text: 'white solid' }, required: true, filled: true });
    expect(fields.find((x) => x.key === 'procedure')).toMatchObject({ kind: 'richtext', value: { text: 'The product was washed with cold water.', gp: null } });
    expect(fields.find((x) => x.key === 'yield')!.flag).toEqual({ comment: '[MISSING: yield] not in the draft', by: 'Researcher', at: '2026-01-15T09:30:00' });
    expect((fields.find((x) => x.key === 'nmr')!.value as Json[])[0].text).toMatch(/^1H NMR/);
    // the warnings the Warnings page lists (no structure drawn yet, for one)
    expect(Array.isArray(got.warnings)).toBe(true);
    expect((got.warnings as Json[]).some((w) => w.compound === '2a')).toBe(true);
    expect((got.warnings as Json[]).every((w) => typeof w.message === 'string' && typeof w.field === 'string')).toBe(true);
  });

  it('reads one compound, by printed ID or internal id, or one section', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    for (const ref of ['2b', ' 2B ', b.id]) {
      const got = await call(o, { op: 'si-read', compound: ref });
      expect((got.compounds as Json[]).map((c) => c.id)).toEqual([b.id]);
      expect(got.sections).toBeUndefined();
    }
    const sec = await call(o, { op: 'si-read', section: 'Synthesis and Characterization', brief: true });
    expect((sec.compounds as Json[]).map((c) => c.printed_id)).toEqual(['2a', '2b']);
    expect((sec.compounds as Json[])[0].fields).toBeUndefined();
  });

  it('says which compounds are closest to an ID that isn\'t there', async () => {
    const o = await open();
    const got = await call(o, { op: 'si-read', compound: '2c' });
    expect(got.error).toMatch(/No compound has the ID or internal id "2c".*Closest: 2a .*2b /);
  });

  it('says so when two compounds print the same ID', async () => {
    const o = await open();
    await o.p.setIdOverride(byPrinted(o, '2b'), '2a');
    const got = await call(o, { op: 'si-set-field', compound: '2a', field: 'physical_state', value: 'colorless oil' });
    expect(got.error).toMatch(/2 compounds print the ID "2a".*internal id/);
  });
});

describe('setting a field', () => {
  it('fills an empty field, as one step of Undo that Edit ▸ Undo takes back', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    const before = projectFiles(o);
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57', mass: '87.3', mass_unit: 'mg' } });
    expect(got.done).toBe('Set Yield of 2b.');
    expect(fileOf(o, b).values).toMatchObject({ yield: { percent: '57', mass: '87.3', mass_unit: 'mg', note: '' } });
    expect(o.j.history(false)).toBe('Set Yield (Claude Code)');
    expect(flashes).toEqual([]);
    await o.mode.undo();
    expect(projectFiles(o)).toBe(before);
    expect(valuesOf(o.p.compounds.find((c) => c.id === b.id)!).yield).toMatchObject({ percent: '' });
  });

  it('never replaces what the chemist typed unless told to replace it', async () => {
    const o = await open();
    const a = byPrinted(o, '2a');
    const before = projectFiles(o);
    const refused = await call(o, { op: 'si-set-field', compound: '2a', field: 'physical_state', value: 'colorless oil' });
    expect(refused.error).toMatch(/^Nothing was saved\. Physical state of 2a has “white solid”.*"replace": true/);
    const text = await call(o, { op: 'si-set-field', compound: a.id, field: 'procedure', value: 'Another procedure.' });
    expect(text.error).toMatch(/Experimental procedure of 2a has “The product was washed with cold water\.”/);
    expect(projectFiles(o)).toBe(before);
    expect(o.j.history(false)).toBeNull();
    // the same value again changes nothing, and makes no step
    expect((await call(o, { op: 'si-set-field', compound: '2a', field: 'physical_state', value: 'white solid' })).done).toMatch(/already has that value/);
    expect(o.j.history(false)).toBeNull();
    const replaced = await call(o, { op: 'si-set-field', compound: '2a', field: 'physical_state', value: 'colorless oil', replace: true });
    expect(replaced.done).toBe('Set Physical state of 2a.');
    expect(fileOf(o, a).values).toMatchObject({ physical_state: { text: 'colorless oil' } });
  });

  it('fills a part still at its default without "replace", and changes only the parts given', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    // (a new HRMS field holds ESI and an empty adduct (read as [M+H]+ by ESI), its defaults: not typed by the chemist)
    expect(valuesOf(b).hrms).toMatchObject({ ionization: 'ESI', adduct: '', found: '' });
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'hrms', value: { adduct: '[M+Na]+', found: '176.0482' } });
    expect(got.done).toBe('Set HRMS of 2b.');
    expect(fileOf(o, b).values).toMatchObject({ hrms: { ionization: 'ESI', adduct: '[M+Na]+', found: '176.0482' } });
  });

  it('returns the problems with a value, and saves none of it', async () => {
    const o = await open();
    const before = projectFiles(o);
    const cases: [Json, RegExp][] = [
      [{ field: 'hrms', value: { adduct: 'M plus H', found: '176.0482' } }, /HRMS ▸ Adduct: .*Could not parse adduct/],
      [{ field: 'hrms', value: { found: 'about 176' } }, /HRMS ▸ Found m\/z: "about 176" is not a number/],
      [{ field: 'yield', value: { percent: 57 } }, /Yield ▸ percent: give it as text, with the digits as printed \("57"\)/],
      [{ field: 'yield', value: { mass_unit: 'kg' } }, /"kg" is not one of its choices: "mg", "g" and "µg"/],
      [{ field: 'scale', value: { value: '[MISSING]' } }, /marker such as \[MISSING\].*app_flag_si_field/],
      [{ field: 'yield', value: { percnt: '57' } }, /Yield has no part "percnt"/],
      [{ field: 'nmr', value: [{ nucleus: '7Li', text: '7Li NMR δ 1.0.' }] }, /"7Li" is not a nucleus Chemweave lists/],
      [{ field: 'references', value: { refs: ['r-12345678'] } }, /no reference "r-12345678"/],
      [{ field: 'structure', value: 'not a molfile' }, /V2000 or V3000 molfile/],
      [{ field: 'spectra', value: [] }, /holds files/],
      [{ field: 'colour', value: 'red' }, /"colour" is not a field/],
    ];
    for (const [args, why] of cases) {
      const got = await call(o, { op: 'si-set-field', compound: '2b', ...args });
      expect(got.error, JSON.stringify(args)).toMatch(why);
      expect(got.error).toMatch(/^Nothing was saved\./);
    }
    expect(projectFiles(o)).toBe(before);
    expect(o.j.history(false)).toBeNull();
  });

  it('adds a field Chemweave has that the page lacks, in the same step', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'mp', value: { value: '150–152' } });
    expect(got.done).toMatch(/Set Melting point of 2b\. \(The field was added to the page\.\)/);
    const file = fileOf(o, b);
    expect((file.fields as Json[]).map((e) => e.key)).toContain('mp');
    expect(file.values).toMatchObject({ mp: { value: '150–152' } });
    await o.mode.undo();
    expect((fileOf(o, b).fields as Json[]).map((e) => e.key)).not.toContain('mp');
  });
});

describe('adding NMR reports', () => {
  it('fills the empty report of that nucleus first, then adds; never over typed text without "replace"', async () => {
    const o = await open();
    const a = byPrinted(o, '2a');
    const c13 = '13C NMR (101 MHz, CDCl3) δ 168.5, 138.0.';
    const got = await call(o, { op: 'si-add-nmr', compound: '2a', nucleus: '13C', text: c13 });
    expect(got.done).toBe('2a: filled the empty 13C report.');
    let nmr = fileOf(o, a).values as Json;
    expect((nmr.nmr as Json[]).map((r) => [r.id, r.nucleus, r.text])).toEqual([
      ['r-00000001', '1H', '1H NMR (400 MHz, CDCl3) δ 7.50 (d, J = 8.0 Hz, 2H).'],
      ['r-00000002', '13C', c13],
    ]);
    // a second 1H report (another solvent) is added beside the typed one
    const h2 = '1H NMR (400 MHz, DMSO-d6) δ 9.90 (s, 1H).';
    const added = await call(o, { op: 'si-add-nmr', compound: '2a', text: h2 });
    expect(added.done).toMatch(/^2a: added a 1H report \(it has another 1H report, left as it was/);
    nmr = fileOf(o, a).values as Json;
    expect((nmr.nmr as Json[]).map((r) => r.text)).toEqual(['1H NMR (400 MHz, CDCl3) δ 7.50 (d, J = 8.0 Hz, 2H).', c13, h2]);
    expect((nmr.nmr as Json[])[2].id).toMatch(/^r-[0-9a-f]{8}$/);
    // with "replace" and two 1H reports, which one is meant can't be told: the one named by its id gets the new text
    const fixed = '1H NMR (400 MHz, CDCl3) δ 7.49 (d, J = 8.0 Hz, 2H).';
    expect((await call(o, { op: 'si-add-nmr', compound: '2a', nucleus: '1H', text: fixed, replace: true })).error).toMatch(/can't be told/);
    expect((await call(o, { op: 'si-add-nmr', compound: '2a', nucleus: '1H', id: 'r-00000001', text: fixed, replace: true })).done).toBe('2a: replaced the 1H report.');
    expect(((fileOf(o, a).values as Json).nmr as Json[])[0]).toMatchObject({ id: 'r-00000001', text: fixed });
  });

  it('adds reports to many compounds as one step of Undo, or none when one has a problem', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    const before = projectFiles(o);
    const bad = await call(o, { op: 'si-add-nmr', reports: [
      { compound: '2b', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' },
      { compound: '2b', nucleus: '1H', text: '19F NMR (376 MHz, CDCl3) δ −118.0.' },
      { compound: '9z', nucleus: '1H', text: '1H NMR δ 1.0.' },
    ] });
    expect(bad.error).toMatch(/Report 2: the nucleus is 1H, but the text starts with ¹⁹F NMR/);
    expect(bad.error).toMatch(/Report 3: No compound has the ID or internal id "9z"/);
    expect(projectFiles(o)).toBe(before);
    const got = await call(o, { op: 'si-add-nmr', reports: [
      { compound: '2b', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' },
      { compound: '2b', text: '19F NMR (376 MHz, CDCl3) δ −118.0.' },
      { compound: '2a', nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 168.5.' },
    ] });
    expect(got.done).toBe('2b: filled the empty 1H report.\n2b: added a 19F report.\n2a: filled the empty 13C report.');
    expect(((fileOf(o, b).values as Json).nmr as Json[]).map((r) => r.nucleus)).toEqual(['1H', '13C', '19F']);
    expect(o.j.history(false)).toBe('Add NMR Reports (Claude Code)');
    await o.mode.undo();
    expect(projectFiles(o)).toBe(before);
    expect(o.j.history(false)).toBeNull();
  });
});

describe('flags', () => {
  it('flags a field as compound.json keeps flags, keeps a flag there unless replaced, and resolves it', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    const got = await call(o, { op: 'si-flag', compound: '2b', field: 'physical_state', comment: '[MISSING: physical state]' });
    expect(got.done).toMatch(/^Flagged Physical state of 2b: \{"comment":"\[MISSING: physical state\]","by":"Claude Code","at":"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d"\}\.$/);
    const flag = (fileOf(o, b).flags as Json).physical_state as Json;
    expect(flag).toMatchObject({ comment: '[MISSING: physical state]', by: 'Claude Code' });
    expect(flag.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
    expect(o.j.history(false)).toBe('Flag (Claude Code)');
    // a flag the chemist set stays as it is
    const kept = await call(o, { op: 'si-flag', compound: '2a', field: 'yield', comment: '[CHECK: yield]' });
    expect(kept.error).toMatch(/Yield of 2a is flagged already: “\[MISSING: yield\] not in the draft”/);
    expect(((fileOf(o, byPrinted(o, '2a')).flags as Json).yield as Json).comment).toBe('[MISSING: yield] not in the draft');
    // resolved: off compound.json, listed as resolved
    // (a flag the chemist raised is resolved only when the call says so)
    const theirs = await call(o, { op: 'si-flag', compound: '2a', field: 'yield', resolve: true });
    expect(theirs.error).toMatch(/^Nothing was saved\. The flag on Yield of 2a was raised by Researcher: .*"replace": true/);
    const done = await call(o, { op: 'si-flag', compound: '2a', field: 'yield', resolve: true, replace: true });
    expect(done.done).toBe('Resolved the flag on Yield of 2a.');
    expect((fileOf(o, byPrinted(o, '2a')).flags as Json).yield).toBeUndefined();
    expect(o.p.allFlags().find((x) => x.anchor.endsWith('/yield'))).toMatchObject({ resolved: true });
    expect(o.p.allFlags().find((x) => x.anchor.endsWith('/yield'))!.thread.resolved).toMatchObject({ by: 'Claude Code' });
    expect(o.j.history(false)).toBe('Resolve Flag (Claude Code)');
    await o.mode.undo();
    expect(((fileOf(o, byPrinted(o, '2a')).flags as Json).yield as Json).comment).toBe('[MISSING: yield] not in the draft');
    expect((await call(o, { op: 'si-flag', compound: '2b', field: 'yield', resolve: true })).error).toMatch(/no open flag/);
    expect((await call(o, { op: 'si-flag', compound: '2b', field: 'ee', comment: 'x' })).error).toMatch(/"ee" is not a field of 2b's page/);
  });
});

describe('who may change an SI project', () => {
  it('changes nothing in a project open read-only', async () => {
    const o = await open({ readOnly: true });
    const before = projectFiles(o);
    expect((await call(o, { op: 'si-read' })).read_only).toBe(true);
    for (const req of [
      { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' },
      { op: 'si-add-nmr', compound: '2b', nucleus: '1H', text: '1H NMR δ 1.0.' },
      { op: 'si-flag', compound: '2b', field: 'yield', comment: '[CHECK]' },
    ]) expect((await call(o, req)).error).toMatch(/^Nothing was saved\. This SI project is open read-only/);
    expect(projectFiles(o)).toBe(before);
  });

  it('carries out no change, and reads nothing, before the person allows the assistant', async () => {
    const o = await open();
    const before = projectFiles(o);
    const s = new LiveSession();
    const host = linkHost(o, []);
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' }, s, host);
    expect(got.waiting).toBe(true);
    expect(got.done).toBeUndefined();
    await tick();
    // (allowed now, by the answer to the question: the request sent before it was not kept)
    expect(projectFiles(o)).toBe(before);
    expect(s.allowedNow.has(WHO)).toBe(true);
    const again = await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' }, s, host);
    expect(again.done).toBe('Set Physical state of 2b.');
    const refused = new LiveSession();
    refused.refused.add(WHO);
    expect((await call(o, { op: 'si-read' }, refused, host)).refused).toBe(true);
  });
});

describe('while the person works in the project', () => {
  const pageInput = (key: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`.si-page .si-field[data-key="${key}"] input`)!;
  const showCompound = async (o: Opened, id: string): Promise<void> => {
    o.tab.sheetState = { pick: { kind: 'compound', id: byPrinted(o, id).id } };
    o.mode.show(o.tab as never);
    await tick(30);
  };

  it('waits while the person is typing in the page, also when they start while the change waits its turn', async () => {
    const o = await open();
    await showCompound(o, '2a');
    const before = projectFiles(o);
    pageInput('name').focus();
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' });
    expect(got.error).toBe('The user is typing in the SI project in Chemweave. Try again in a moment.');
    // (a contenteditable text box counts too)
    pageInput('name').blur();
    // (jsdom has no contentEditable property: the attribute, as a text box has it in the app)
    const rich = document.createElement('div');
    rich.setAttribute('contenteditable', 'true');
    rich.tabIndex = 0;
    document.querySelector('.si-page')!.append(rich);
    rich.focus();
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' })).error).toMatch(/is typing/);
    rich.blur();
    // the change waits behind another; meanwhile the person clicks into a box
    let free!: () => void;
    void o.mode.change(o.p, 'Earlier', () => new Promise<void>((r) => { free = r; }));
    const later = call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' });
    await tick(10);
    pageInput('name').focus();
    free();
    expect((await later).error).toMatch(/^Nothing was saved\. The user is typing/);
    expect(projectFiles(o)).toBe(before);
  });

  it('changes nothing when the person brings another tab to the front while the change waits', async () => {
    const o = await open();
    const before = projectFiles(o);
    let free!: () => void;
    void o.mode.change(o.p, 'Earlier', () => new Promise<void>((r) => { free = r; }));
    const later = call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' });
    await tick(10);
    const other = new MemoryFolder('Other SI');
    await build(other);
    o.mode.show({ id: 2, mode: 'si', name: 'Other SI.chemsi', si: await SiProject.open(new JournalFolder(other)), sheetState: null } as never);
    free();
    expect((await later).error).toMatch(/^Nothing was saved\. "Example SI\.chemsi" is no longer the tab in front/);
    expect(projectFiles(o)).toBe(before);
  });

  it('reads the project as saved, leaving what the person is half-way through typing to them', async () => {
    const o = await open();
    await showCompound(o, '2a');
    const box = pageInput('name');
    box.focus();
    box.value = 'Half typ';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const got = await call(o, { op: 'si-read', compound: '2a' });
    expect((got.compounds as Json[])[0].name).toBe('N-Phenylacetamide');
    expect(JSON.stringify(fileOf(o, byPrinted(o, '2a')).values)).not.toContain('Half typ');
    expect(box.value).toBe('Half typ');
  });

  it('draws the page again only when it shows what changed', async () => {
    const o = await open();
    await showCompound(o, '2a');
    const shown = pageInput('name');
    await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' });
    await tick(10);
    expect(shown.isConnected).toBe(true);
    await call(o, { op: 'si-set-field', compound: '2a', field: 'physical_state', value: 'white powder', replace: true });
    await tick(10);
    expect(shown.isConnected).toBe(false);
    expect(document.querySelector<HTMLInputElement>('.si-page .si-field[data-key="physical_state"] input')!.value).toBe('white powder');
  });

  it('takes back a change that failed part way, leaving nothing to Redo', async () => {
    const o = await open();
    const a = byPrinted(o, '2a');
    const before = projectFiles(o);
    const write = o.f.writeText.bind(o.f);
    o.f.writeText = async (rel, text) => { if (rel.startsWith(a.folder + '/')) throw new Error('The disk is full.'); return write(rel, text); };
    const got = await call(o, { op: 'si-add-nmr', reports: [
      { compound: '2b', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' },
      { compound: '2a', nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 168.5.' },
    ] });
    expect(got.error).toMatch(/^Nothing was saved: the change failed partway through, and partial writes were rolled back\. .*The disk is full/);
    o.f.writeText = write;
    expect(projectFiles(o)).toBe(before);
    expect(o.j.history(false)).toBeNull();
    expect(o.j.history(true)).toBeNull();
    expect(valuesOf(o.p.compounds.find((c) => c.id === byPrinted(o, '2b').id)!).nmr).toMatchObject([{ text: '' }, { text: '' }]);
  });
});

describe('a change whose first write fails', () => {
  // The change counted as written as soon as a write began, so a first write that failed was
  // "taken back" by undoing the step before, which has the same name when it set the same field
  // on another compound: that compound's change was lost and its Redo dropped.
  it('changes nothing, and leaves the step before with the same name alone', async () => {
    const o = await open();
    const a = byPrinted(o, '2a'), b = byPrinted(o, '2b');
    const first = await call(o, { op: 'si-set-field', compound: '2a', field: 'yield', value: { percent: '81' } });
    expect(first.done).toBe('Set Yield of 2a.');
    await tick(700);
    const after = projectFiles(o);
    const write = o.f.writeText.bind(o.f);
    o.f.writeText = async (rel, text) => { if (rel.startsWith(b.folder + '/')) throw new Error('The disk is full.'); return write(rel, text); };
    const got = await call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57' } });
    o.f.writeText = write;
    expect(got.error).toMatch(/The disk is full/);
    expect(got.error).not.toMatch(/taken back|part of it was saved/);
    // 2a keeps its yield, and its step is still the one Undo takes back
    expect(projectFiles(o)).toBe(after);
    expect((fileOf(o, a).values as Json).yield).toMatchObject({ percent: '81' });
    expect(o.j.history(false)).toBe('Set Yield (Claude Code)');
    await o.mode.undo();
    expect((fileOf(o, a).values as Json).yield).toMatchObject({ percent: '' });
  });

  it('counts as written only a file that changed: not a failed write, nor one that wrote what was there', async () => {
    const f = new MemoryFolder('Journal');
    await f.writeText('a.txt', 'one');
    const j = new JournalFolder(f);
    const step = await j.step('Write', async () => {
      const at = j.written;
      await j.writeText('a.txt', 'one');
      expect(j.written).toBe(at);
      const write = f.writeText.bind(f);
      f.writeText = async () => { throw new Error('The disk is full.'); };
      await expect(j.writeText('a.txt', 'two')).rejects.toThrow(/disk is full/);
      f.writeText = write;
      expect(j.written).toBe(at);
      await j.writeText('a.txt', 'two');
      expect(j.written).toBe(at + 1);
      return j.openStep;
    });
    // taken back by the step itself
    expect(await j.takeBack({ label: 'Write', changes: [] })).toBe(false);
    expect(await j.takeBack(step!)).toBe(true);
    expect(await f.readText('a.txt')).toBe('one');
    expect(j.history(true)).toBeNull();
  });
});

describe('the changes asked for in review', () => {
  it('sends a change only to the SI Project in front, named in its answer', async () => {
    const tabs = [
      { index: 1, name: 'Canvas 1', kind: 'Canvas', front: false, unsaved: false, readable: true },
      { index: 2, name: 'Example SI.chemsi', kind: 'SI Project', front: true, unsaved: false, readable: true },
      { index: 3, name: 'Other SI.chemsi', kind: 'SI Project', front: false, unsaved: false, readable: true },
    ];
    expect(siTabProblem(undefined, tabs)).toBeNull();
    expect(siTabProblem(2, tabs)).toBeNull();
    expect(siTabProblem('example si.chemsi', tabs)).toBeNull();
    expect(siTabProblem('Other SI.chemsi', tabs)).toMatch(/"Other SI\.chemsi" is not the tab in front.*Nothing was saved/);
    expect(siTabProblem(1, tabs)).toMatch(/"Canvas 1", is a Canvas, not an SI Project/);
    expect(siTabProblem('Nope', tabs)).toMatch(/No tab named "Nope" is open/);
    expect(siTabProblem(undefined, tabs.map((t) => ({ ...t, front: t.index === 1 })))).toMatch(/The tab in front, "Canvas 1", is a Canvas.*bring the SI Project to the front/);
    const o = await open();
    const raw = await handleCall({ client: WHO, op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' }, linkHost(o), new LiveSession());
    expect(raw.done).toBe('In "Example SI.chemsi": Set Physical state of 2b.');
  });

  it('sets the HRMS species and formula, but not its report files; drops spaces around values', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    // (a piece's key can't be checked while the structure isn't read, as here with no chemistry engine: refused, with when to try again; outside review of #1295)
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'hrms', value: { species: 'frag:CC', formula: 'C8H8FNO' } })).error).toMatch(/try again in a moment/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'hrms', value: { species: 'whole', formula: 'C8H8FNO' } })).done).toBe('Set HRMS of 2b.');
    expect(fileOf(o, b).values).toMatchObject({ hrms: { species: 'whole', formula: 'C8H8FNO' } });
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'hrms', value: { reports: ['spectrum.pdf'] } })).error).toMatch(/report files, which can't be added through the live link/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: ' 57 ', mass_unit: ' mg' } })).done).toBe('Set Yield of 2b.');
    expect(fileOf(o, b).values).toMatchObject({ yield: { percent: '57', mass_unit: 'mg' } });
  });

  it('sets back what it read unchanged, with no step of Undo (HRMS, procedure, NMR reports)', async () => {
    const o = await open();
    const s = o.p.dataSections[0];
    const gp = await o.p.addGeneralProcedure(s.id);
    await o.p.setValue(byPrinted(o, '2b'), 'procedure', { gp: gp.id, values: { aniline: '4-fluoroaniline' } });
    const top = o.j.history(false);
    for (const id of ['2a', '2b']) {
      const fields = ((await call(o, { op: 'si-read', compound: id })).compounds as Json[])[0].fields as Json[];
      for (const key of ['hrms', 'procedure', 'nmr']) {
        const value = fields.find((f) => f.key === key)!.value;
        const got = await call(o, { op: 'si-set-field', compound: id, field: key, value });
        expect(`${String(got.done)} ${String(got.error)}`, `${id} ${key}`).toMatch(/already has|nothing was changed/);
      }
    }
    expect(o.j.history(false)).toBe(top);
  });

  it('gives a field added to the page what a new one holds (the defaults), then the value', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'ir', value: { bands: '3290, 1665' } })).done).toMatch(/^Set IR of 2b\./);
    expect(fileOf(o, b).values).toMatchObject({ ir: { method: 'ATR', bands: '3290, 1665' } });
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'ee', value: { value: '94%' } })).done).toMatch(/^Set Enantiomeric/);
    expect(fileOf(o, b).values).toMatchObject({ ee: { value: '94%', method: 'HPLC' } });
  });

  it('keeps NMR reports\' ids and labels, and makes no step when nothing changes', async () => {
    const o = await open();
    const a = byPrinted(o, '2a');
    const b = byPrinted(o, '2b');
    // (2b's reports are both empty: an empty list changes nothing)
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'nmr', value: [] })).done).toMatch(/nothing was changed/);
    expect(o.j.history(false)).toBeNull();
    const h1 = '1H NMR (400 MHz, CDCl3) δ 7.50 (d, J = 8.0 Hz, 2H).';
    const c13 = '13C{1H} NMR (101 MHz, CDCl3) δ 168.5.';
    expect((await call(o, { op: 'si-set-field', compound: '2a', field: 'nmr', value: [{ text: h1 }, { text: c13 }] })).done).toBe('Set NMR peak reports of 2a (2 reports).');
    expect(((fileOf(o, a).values as Json).nmr as Json[]).map((r) => [r.id, r.nucleus])).toEqual([['r-00000001', '1H'], ['r-00000002', '13C']]);
    // a label the chemist typed on an empty report stays unless replaced
    const reports = valuesOf(b).nmr as Json[];
    await o.p.setValue(b, 'nmr', [{ ...reports[0], label: 'major rotamer' }, reports[1]]);
    const clash = await call(o, { op: 'si-add-nmr', compound: '2b', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).', label: 'minor' });
    expect(clash.error).toMatch(/The 1H report of 2b ▸ label has “major rotamer”/);
    expect((await call(o, { op: 'si-add-nmr', compound: '2b', text: '1H-NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' })).done).toBe('2b: filled the empty 1H report.');
    expect(((fileOf(o, b).values as Json).nmr as Json[])[0]).toMatchObject({ label: 'major rotamer', nucleus: '1H' });
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'nmr', value: [{ text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' }] })).error).toMatch(/text or a label already/);
  });

  it('reads nuclei written as 13C{1H}, 1H-NMR and ¹⁹F', () => {
    expect(['13C{1H}', '1H-NMR', '¹⁹F NMR', 'H1', '13C{1H} NMR (101 MHz)', '7Li'].map(nucleusOf)).toEqual(['13C', '1H', '19F', '1H', '13C', '']);
  });

  it('reads a compound given as a number', async () => {
    const o = await open();
    await o.p.setIdOverride(byPrinted(o, '2b'), '7');
    const got = await call(o, { op: 'si-read', compound: 7 });
    expect((got.compounds as Json[])[0].printed_id).toBe('7');
  });

  it('reminds to flag a marker put in a text, and checks mentions and citations', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    expect((await call(o, { op: 'si-add-nmr', compound: '2b', nucleus: '13C', text: '[MISSING: 13C NMR peak list]' })).done).toMatch(/filled the empty 13C report\. It holds a marker: flag the field too/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'procedure', value: 'As for @{c-deadbeef}.' })).error).toMatch(/the mention @\{c-deadbeef\} names nothing in this project/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'procedure', value: 'As for @{t-00000000}.' })).error).toMatch(/@\{t-00000000\} names nothing/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'references', value: { text: 'Known.@cite{r-12345678}' } })).error).toMatch(/@cite\{r-12345678\} names no reference/);
    // A second mention right after a good one is still checked; an escaped \@{…} is literal text.
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'procedure', value: `As for @{${byPrinted(o, '2a').id}}@{c-deadbeef}.` })).error).toMatch(/@\{c-deadbeef\} names nothing/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'notes', value: 'Typed \\@{c-deadbeef} as text.' })).error).toBeUndefined();
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'procedure', value: `As for @{${byPrinted(o, '2a').id}}.` })).done).toBe('Set Experimental procedure of 2b.');
    expect(o.p.compoundText(b, 'procedure')).toMatch(/^As for @\{c-/);
  });

  it('reads a molfile as the page does, and says what it can\'t use', async () => {
    const o = await open();
    const head = '\n  test\n\n';
    const bad: [string, RegExp][] = [
      [head + '  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.0000    0.0000    0.0000 O   0  0\n  1  5  1  0\nM  END\n', /counts line says 2 atoms and 1 bonds, and 2 atoms and 0 bonds could be read/],
      [head + '  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 Qq  0  0\n    1.0000    0.0000    0.0000 O   0  0\n  1  2  1  0\nM  END\n', /"Qq" is not an element/],
      ['CCO', /^Nothing was saved\. Structure: give a V2000 or V3000 molfile with 2D coordinates \(line 4 must be its counts line\)\.$/],
    ];
    for (const [value, why] of bad) expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'structure', value })).error).toMatch(why);
    // a picture pasted for the structure is the chemist's too
    await o.p.setValue(byPrinted(o, '2b'), 'structure', { from_scheme: false, image_override: 'pasted.png', image_source: 'chemdraw' });
    const ok = head + '  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.0000    0.0000    0.0000 O   0  0\n  1  2  1  0\nM  END\n';
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'structure', value: ok })).error).toMatch(/has a picture the chemist pasted for it/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'structure', value: ok, replace: true })).done).toBe('Set Structure of 2b.');
  });

  it('names the step of Undo after the field, whatever its length', async () => {
    const o = await open();
    await call(o, { op: 'si-set-field', compound: '2b', field: 'ea', value: { calcd: 'C, 62.74; H, 5.27' } });
    expect(o.j.history(false)).toBe('Set Elemental Analysis (Claude Code)');
    await call(o, { op: 'si-set-field', compound: '2b', field: 'physical_state', value: 'colorless oil' });
    expect(o.j.history(false)).toBe('Set Physical State (Claude Code)');
  });

  it('refuses the JSON text of an object where the object belongs', async () => {
    const o = await open();
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: '{"percent": "57"}' })).error).toMatch(/is the text of a JSON object\. Give the object itself/);
    expect((await call(o, { op: 'si-set-field', compound: '2b', field: 'name', value: '{"text": "x"}' })).error).toMatch(/is the text of a JSON object/);
    expect(o.j.history(false)).toBeNull();
  });
});

describe('the MCP server\'s SI tools', () => {
  const dirs: string[] = [];
  const servers: Server[] = [];
  afterEach(() => {
    for (const x of servers.splice(0)) x.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    delete process.env.CHEMWEAVE_LIVE_FILE;
  });
  /** The app's listener (src-tauri/src/live.rs) for the project `o`, handing each request to the link. */
  async function listenFor(o: Opened): Promise<void> {
    const s = new LiveSession();
    const host = linkHost(o);
    const server = createServer((q, res) => {
      let body = '';
      q.on('data', (c) => { body += c; });
      q.on('end', () => { void handleCall(JSON.parse(body), host, s).then((out) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out))); });
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const dir = mkdtempSync(join(tmpdir(), 'cw-live-si-'));
    dirs.push(dir);
    process.env.CHEMWEAVE_LIVE_FILE = join(dir, 'live-link.json');
    writeFileSync(process.env.CHEMWEAVE_LIVE_FILE, JSON.stringify({ port: (server.address() as { port: number }).port, key: 'k'.repeat(64), pid: process.pid }));
  }
  const tool = async (name: string, args: Json): Promise<{ text: string; isError?: boolean }> => {
    const r = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'test') as { result: { content: { text: string }[]; isError?: boolean } };
    return { text: r.result.content.map((x) => x.text).join('\n'), isError: r.result.isError };
  };

  it('read, fill in and flag the open project through the link', async () => {
    const o = await open();
    await listenFor(o);
    await answer({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '2' } } }, 'test');
    const read = await tool('app_read_si', { compound: '2b' });
    expect(read.isError, read.text).toBeUndefined();
    expect((JSON.parse(read.text) as Json).compounds).toMatchObject([{ printed_id: '2b' }]);
    // a structure given as SMILES is drawn by the server and stored as a V2000 molfile (ethanol, as a stand-in)
    const set = await tool('app_set_si_field', { compound: '2b', field: 'structure', value: 'CCO' });
    expect(set.text).toMatch(/^In "Example SI\.chemsi": Set Structure of 2b\.\nIts layout was made here/);
    const mol = new TextDecoder().decode(o.f.files.get(`${byPrinted(o, '2b').folder}/structure.mol`)!);
    expect(mol.split('\n')[3]).toMatch(/^\s*3\s+2\b.*V2000/);
    const again = await tool('app_set_si_field', { compound: '2b', field: 'structure', value: 'CCO' });
    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/Structure of 2b is drawn already/);
    expect((await tool('app_add_si_nmr', { compound: '2b', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' })).text).toBe('In "Example SI.chemsi": 2b: filled the empty 1H report.');
    // (the tool passes a label on, alone and in a list)
    await tool('app_add_si_nmr', { compound: '2b', text: '1H NMR (400 MHz, CDCl3) δ 7.40 (m, 2H).', label: 'major rotamer' });
    await tool('app_add_si_nmr', { reports: [{ compound: '2b', text: '1H NMR (400 MHz, CDCl3) δ 7.30 (m, 2H).', label: 'minor rotamer' }] });
    expect((valuesOf(byPrinted(o, '2b')).nmr as Json[]).map((r) => r.label).filter(Boolean)).toEqual(['major rotamer', 'minor rotamer']);
    expect((await tool('app_flag_si_field', { compound: '2b', field: 'structure', comment: '[CHECK: layout generated]' })).text).toMatch(/^In "Example SI\.chemsi": Flagged Structure of 2b/);
    expect(o.j.history(false)).toBe('Flag (Claude Code)');
  }, 120_000);

  it('lists them with their arguments', async () => {
    const got = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, '0') as { result: { tools: { name: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }[] } };
    const tools = new Map(got.result.tools.map((t) => [t.name, t]));
    expect(Object.keys(tools.get('app_read_si')!.inputSchema.properties)).toEqual(['tab', 'compound', 'section', 'brief']);
    expect(tools.get('app_set_si_field')!.inputSchema.required).toEqual(['compound', 'field', 'value']);
    expect(Object.keys(tools.get('app_add_si_nmr')!.inputSchema.properties)).toEqual(['tab', 'compound', 'nucleus', 'text', 'label', 'id', 'reports', 'replace']);
    expect(Object.keys(tools.get('app_flag_si_field')!.inputSchema.properties)).toEqual(['tab', 'compound', 'field', 'comment', 'resolve', 'replace']);
    // (the guide for AI assistants names the same tools and arguments, and tells them to use them while the project is open)
    const guide = readFileSync(join(__dirname, '..', 'docs', 'guide', 'si-import-for-ai.md'), 'utf8');
    for (const [name, t] of tools) if (/^app_.*si/.test(name)) {
      expect(guide).toContain(`\`${name}\``);
      for (const arg of Object.keys(t.inputSchema.properties).filter((x) => x !== 'tab')) expect((guide.split('\n').find((l) => l.startsWith(`- \`${name}\``)) ?? '')).toContain(`\`${arg}\``);
    }
    const nuclei = /nucleus 1H, 13C, 19F, 31P, 11B, 15N, 29Si, 2H, 77Se, 119Sn, 195Pt/;
    expect(guide).toMatch(nuclei);
    expect((tools.get('app_add_si_nmr') as unknown as { description: string }).description).toContain('1H, 13C, 19F, 31P, 11B, 15N, 29Si, 2H, 77Se, 119Sn or 195Pt');
  });
});

describe('#1139 outside review: a change that fails while others wait behind it', () => {
  // A change already waiting in the project's queue (a box left, a box ticked) ran before the read-back
  // that follows a failed write, and saved the compound with the refused value still in memory.
  async function failing(o: Opened, folder: string): Promise<{ entered: Promise<void>; release: () => void; restore: () => void }> {
    const write = o.f.writeText.bind(o.f);
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => { enter = r; });
    const gate = new Promise<void>((r) => { release = r; });
    let once = true;
    o.f.writeText = async (rel, text) => {
      if (once && rel.startsWith(folder + '/')) { once = false; enter(); await gate; throw new Error('The disk is full.'); }
      return write(rel, text);
    };
    return { entered, release, restore: () => { o.f.writeText = write; } };
  }
  it('refuses a change already waiting behind it, which would save the refused value', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    await tick(700);
    const f = await failing(o, b.folder);
    const live = call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57' } });
    await f.entered;
    // (a save of the same compound queued behind it, as leaving one of its boxes makes)
    const box = (o.mode as unknown as { act: (f: () => Promise<unknown>, redraw?: boolean) => Promise<void> }).act(() => o.p.saveCompound(b), false);
    f.release();
    const got = await live;
    await box;
    f.restore();
    expect(got.error).toMatch(/The disk is full/);
    expect(JSON.stringify(fileOf(o, b))).not.toContain('"57"');
    expect(JSON.stringify((o.p.compounds.find((c) => c.id === b.id)!.data.values as Json).yield ?? {})).not.toContain('"57"');
  });
  it('makes the project read-only when it cannot be read back either, so the refused value is never saved', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    await tick(700);
    const f = await failing(o, b.folder);
    const read = o.f.readText.bind(o.f);
    const live = call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57' } });
    await f.entered;
    o.f.readText = async () => { throw new Error('The drive went away.'); };
    f.release();
    const got = await live;
    o.f.readText = read;
    f.restore();
    expect(got.error).toMatch(/The disk is full/);
    expect(o.p.readOnly).toBe(true);
    await expect(o.p.saveCompound(b)).rejects.toThrow(/could not read the project again/);
    expect(JSON.stringify(fileOf(o, b))).not.toContain('"57"');
  });
});

describe('#1139 outside review: a change asked for while the project is read again', () => {
  it('is refused once the new compounds are in, though it was asked for after the reading began', async () => {
    const o = await open();
    const read = o.f.readText.bind(o.f);
    let during: number | null = null;
    o.f.readText = async (rel) => { during ??= o.p.revision; return read(rel); };
    await o.p.reload();
    o.f.readText = read;
    // (a change asked for while the folder was being read saw `during`: it no longer matches)
    expect(during).not.toBeNull();
    expect(o.p.revision).not.toBe(during);
  });
  it('checks in its turn that the compound is still in the project', () => {
    const src = readFileSync('src/ui/si-mode.ts', 'utf8');
    for (const name of ['private async pasteStructure(', 'private async structureFromName(', 'private editStructure(']) {
      const a = src.indexOf(name);
      const body = src.slice(a, src.indexOf('\n  }\n', a));
      // (each saves through the one way in, which looks)
      expect(body, name).toContain('this.putStructure(p, c, ');
      expect(body, name).not.toContain('p.setStructure(');
    }
    const a = src.indexOf('private async putStructure('), body = src.slice(a, src.indexOf('\n  }\n', a)), act = body.slice(body.indexOf('this.act('));
    expect(act.indexOf('this.stillIn(p, c)')).toBeGreaterThan(0);
    expect(act.indexOf('this.stillIn(p, c)')).toBeLessThan(act.indexOf('p.setStructure('));
  });
});

describe('#1139 review: compounds from before the project was read again', () => {
  it('are never saved over what was read', async () => {
    const o = await open();
    const old = byPrinted(o, '2b');
    await o.p.reload();
    (old.data.values as Json).yield = { percent: '57' };
    await expect(o.p.saveCompound(old)).rejects.toThrow(/read again from its files/);
    expect(JSON.stringify(fileOf(o, old))).not.toContain('"57"');
    // (the compound as read now is saved as before)
    await o.p.saveCompound(byPrinted(o, '2b'));
  });
  it('Undo that cannot read the project again makes it read-only', async () => {
    const o = await open();
    await call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57' } });
    await tick(700);
    const read = o.f.readText.bind(o.f);
    o.f.readText = async (rel) => { if (rel === 'project.json') throw new Error('The drive went away.'); return read(rel); };
    await o.mode.undo();
    o.f.readText = read;
    expect(o.p.readOnly).toBe(true);
  });
});

describe('#1139 outside review round 2', () => {
  const METHANE = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
  it('a Canvas structure put on a compound while a Live Link write fails never saves the refused value', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    await tick(700);
    const write = o.f.writeText.bind(o.f);
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => { enter = r; });
    const gate = new Promise<void>((r) => { release = r; });
    let once = true;
    o.f.writeText = async (rel, text) => {
      if (once && rel.startsWith(b.folder + '/')) { once = false; enter(); await gate; throw new Error('The disk is full.'); }
      return write(rel, text);
    };
    const live = call(o, { op: 'si-set-field', compound: '2b', field: 'yield', value: { percent: '57' } });
    await entered;
    const put = o.mode.replaceFromCanvas(o.tab as never, b.id, METHANE);
    release();
    await live; await put;
    o.f.writeText = write;
    expect(JSON.stringify(fileOf(o, byPrinted(o, '2b')))).not.toContain('"57"');
  });
  it('a report or file is not taken off a compound from before the project was read again', async () => {
    const o = await open();
    const b = byPrinted(o, '2b');
    await o.p.addHrmsReport(b, 'report.txt', new TextEncoder().encode('m/z 137.0597'));
    const there = () => [...o.f.files.keys()].some((k) => k.startsWith(b.folder + '/') && k.endsWith('/report.txt'));
    expect(there()).toBe(true);
    await o.p.reload();
    await expect(o.p.removeHrmsReport(b, 'report.txt')).rejects.toThrow(/read again from its files/);
    expect(there()).toBe(true);
    const src = readFileSync('src/si/project.ts', 'utf8');
    const rm = src.slice(src.indexOf('  async removeAttachment('));
    expect(rm.indexOf('this.checkThere(c')).toBeLessThan(rm.indexOf('moveToTrash('));
  });
  it('a project made read-only because it could not be read again keeps its changes on close (web)', () => {
    const p = new SiProject(new MemoryFolder('x'), '0');
    p.stopSaving('test');
    expect(p.readOnly).toBe(true);
    expect(p.stoppedSaving).toBe(true);
    const src = readFileSync('src/main.ts', 'utf8');
    expect(src).toMatch(/t\.si!\.readOnly && !t\.si!\.stoppedSaving/);
    expect(src).toMatch(/web\.discarded \|\| \(si\.readOnly && !si\.stoppedSaving\)/);
    expect(src).toMatch(/\(!si\.readOnly \|\| si\.stoppedSaving\) && si\.lock/);
  });
});

describe('#1139 Claude review of the round-2 fixes', () => {
  it('a section from before the project was read again has no text written or file put on it', async () => {
    const o = await open();
    const s = await o.p.addSection('text', 'Notes');
    await o.p.reload();
    await expect(o.p.writeSectionText(s, 'Old text.')).rejects.toThrow(/read again from its files/);
    await expect(o.p.attachSectionFile(s, 'a.pdf', new Uint8Array([37, 80, 68, 70]))).rejects.toThrow(/read again from its files/);
  });
  it('a structure added from the Canvas waits its turn in the project queue', () => {
    const src = readFileSync('src/ui/si-mode.ts', 'utf8');
    const a = src.indexOf('  async addFromCanvas(');
    expect(src.slice(a, src.indexOf('\n  }\n', a))).toMatch(/await this\.change\(p, 'Add from Canvas'/);
  });
});
