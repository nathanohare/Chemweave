// @vitest-environment jsdom
//
// Regression tests for SI Project low-priority batch #1162.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { addChiralFlag, flagOwners } from '../src/chem/chiral-flag';
import { ACS_1996 } from '../src/style';
import { engineMolfileOf } from '../src/io/chem-formats';
import { saltMolfile, structuresIn, withSalts } from '../src/library/structures';
import { holdSaveQuestion } from '../src/io/files';
import { MemoryFolder, isAppFile } from '../src/si/folder';
import { ChangeCounter } from '../src/si/packed';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { JournalFolder } from '../src/si/journal';
import { SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { duplicateScheme } from '../src/si/duplicate';
import { nameRuns } from '../src/si/chem-names';
import { applyPrintedChange, applyToRaw, customSrc, shiftSpans } from '../src/si/preview-edit';
import { SnapshotKeeper, type SnapshotHost } from '../src/si/snapshot-docx';
import { SiMode } from '../src/ui/si-mode';
import { copyDrawing, forgetCopy, pasteHoldsDrawing } from '../src/io/clipboard';
import { handleCall, LiveSession, type LiveHost } from '../src/live/link';

type Any = Record<string, unknown>;
const L = 14.4;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
afterEach(() => { vi.useRealTimers(); forgetCopy(); });

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Textbook ethanol (C2H6O, PubChem CID 702), minimal 2-D V2000 molfile built here.
const ETHANOL_MOL = `ethanol
  sample

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
M  END
`;

function makeMode(flashes: string[] = [], extra: Record<string, unknown> = {}): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    ...extra,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}

describe('Desktop SI save: a project file gone or unreadable', () => {
  it('tells a missing file from one that cannot be looked at, and pauses AutoSave for a missing one', () => {
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    const start = main.indexOf('async function saveSiFile(');
    const body = main.slice(start, main.indexOf('\n}\n', start));
    expect(body).toContain('const missing = now ? undefined : await onDrive(st, fileMissing(file), slow);');
    expect(body).toMatch(/savedOverCheck\(st\.stamp, !!st\.stampUnknown, now, missing\)/);
    expect(body).toMatch(/seen === 'missing'[\s\S]{0,120}if \(how === 'autosaved'\)/);
    // (and a stamp that couldn't be read as it was opened makes the first save ask too)
    expect(main).toContain("stampUnknown: !!(file && !stamp && opts.create === undefined)");
  });
});

describe('SI mode paste after a refused copy', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  const realItem = g.ClipboardItem;
  const realPath = g.Path2D;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown; toBlob: unknown };
  const realCtx = proto.getContext;
  const realBlob = proto.toBlob;
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
    g.Path2D = realPath;
    proto.getContext = realCtx;
    proto.toBlob = realBlob;
  });

  it('refuses Keep Text Only and clipboardText/clipboardRich after a refused drawing copy', async () => {
    const flashes: string[] = [];
    let readCalled = 0;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => { readCalled++; return 'stale clipboard text'; },
        read: async () => { readCalled++; return []; },
        write: async () => { throw new Error('NotAllowedError'); },
      },
    });
    const mode = makeMode(flashes, { copyRefused: () => true });
    const inner = mode as unknown as { pasteTextOnly: () => Promise<void>; clipboardRich: () => Promise<unknown> };
    await inner.pasteTextOnly();
    expect(readCalled).toBe(0);
    expect(flashes[0]).toBe('There is no text to paste: the drawing copied last has none.');
    expect(await inner.clipboardRich()).toBeNull();
    expect(readCalled).toBe(0);
    // pasteHoldsDrawing also reports true when copyWasRefused() is set
    const ctx: unknown = new Proxy({}, {
      get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx),
      set: () => true,
    });
    proto.getContext = () => ctx;
    proto.toBlob = (cb: BlobCallback) => cb(new Blob(['png'], { type: 'image/png' }));
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    await copyDrawing(d, null);
    const ev = { clipboardData: { getData: () => 'stale text', items: [], files: [] } } as unknown as ClipboardEvent;
    expect(pasteHoldsDrawing(ev)).toBe(true);
  });
});

describe('kept hidden files across moves and user .saving names', () => {
  it('keeps hidden files inside a moved folder in MemoryFolder, skips legacy SI temp files, and keeps user .saving files', async () => {
    expect(isAppFile('.~saving.project.json.12-3.saving')).toBe(true);
    expect(isAppFile('.~saving.x.1-2.saving')).toBe(true);
    expect(isAppFile('project.json.12-3.saving')).toBe(true);
    expect(isAppFile('entry.json.7-8.saving')).toBe(true);
    expect(isAppFile('x.1-2.saving')).toBe(false);
    expect(isAppFile('run.saving')).toBe(false);
    expect(isAppFile('.~saving..1-2.saving')).toBe(false);
    const zip = zipSync({
      'project.json': strToU8('{}'),
      'project.json.12-3.saving': strToU8('legacy-temp'),
      'sections/s1/.meta': strToU8('kept'),
      'x.1-2.saving': strToU8('user'),
      '.notes/x.1-2.saving': strToU8('user-hidden'),
      '.notes/.~saving.project.json.12-3.saving': strToU8('temp'),
    });
    const folder = unpackToMemory(zip, 'Example.chemsi');
    expect(folder.keptHidden.has('.notes/x.1-2.saving')).toBe(true);
    expect(folder.keptHidden.has('.notes/.~saving.project.json.12-3.saving')).toBe(false);
    await folder.move('sections/s1', 'trash/t1/s1');
    const packed = Object.keys(unzipSync(packMemory(folder))).sort();
    expect(packed).toEqual(['.notes/x.1-2.saving', 'project.json', 'trash/t1/s1/.meta', 'x.1-2.saving']);
    await folder.removeTrash('trash/t1');
    expect(folder.keptHidden.has('trash/t1/s1/.meta')).toBe(false);
  });
});

describe('missing tests from #1135: Canvas Add Selected racemate and snapshot timer guard', () => {
  it('keeps a racemic structure racemic through Canvas Add Selected (saltMolfile)', () => {
    // alanine, C3H7NO2 (CRC Handbook of Chemistry and Physics, 97th ed.), drawn with a hashed wedge and Rac flag
    const d = new Doc();
    d.edit('Ala', () => {
      const ca = d.addAtom(0, 0), me = d.addAtom(-L * 0.87, L / 2), n = d.addAtom(0, -L, 7);
      const c = d.addAtom(L * 0.87, L / 2), o1 = d.addAtom(L * 1.73, 0, 8), o2 = d.addAtom(L * 0.87, L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id);
      d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      addChiralFlag(d, [ca.id, me.id, n.id, c.id, o1.id, o2.id], 'Racemic');
    });
    const parts = withSalts(d, structuresIn(d));
    expect(parts).toHaveLength(1);
    const engineMb = saltMolfile(d, parts[0]);
    const keptMb = saltMolfile(d, parts[0], true, flagOwners(d));
    expect(engineMb).toMatch(/STERAC1/);
    const rdCanvas = RDKit.get_mol(engineMb);
    const rdKept = RDKit.get_mol(engineMolfileOf(keptMb, ACS_1996));
    const cxOpts = JSON.stringify({ CX_ENHANCEDSTEREO: true });
    try {
      expect(rdCanvas.get_cxsmiles(cxOpts)).toMatch(/&1:/);
      expect(rdCanvas.get_cxsmiles(cxOpts)).toBe(rdKept.get_cxsmiles(cxOpts));
    } finally {
      rdCanvas.delete();
      rdKept.delete();
    }
  });

  it('holds the Word snapshot timer while a save-changes question is open', async () => {
    const f = new MemoryFolder('Example');
    const p = await SiProject.create(f, 'Example SI');
    let writes = 0;
    const snapHost: SnapshotHost = {
      compileHost: () => ({ contentsOf: () => null, sizeOf: () => null, facts: async () => [] }),
      docx: async () => { writes++; return new Uint8Array([0x50, 0x4b, 0x03, 0x04]); },
      saved: async () => {},
      flash: () => {},
    };
    vi.useFakeTimers();
    const keeper = new SnapshotKeeper(snapHost, 1000);
    const release = holdSaveQuestion();
    try {
      keeper.changed(p);
      await vi.advanceTimersByTimeAsync(2500);
      expect(writes).toBe(0);
      expect(await keeper.snapshot(p, 'timer')).toBe('skipped');
      expect(writes).toBe(0);
    } finally {
      release();
    }
    await vi.advanceTimersByTimeAsync(1100);
    expect(writes).toBe(1);
  });
});

describe('Trash restore and scheme duplication with hidden files', () => {
  it('preserves hidden leftovers in a Trash entry instead of deleting them with removeTrash', async () => {
    const f = new MemoryFolder('Example');
    const p = await SiProject.create(f, 'Example SI');
    const s = await p.addSection('data', 'Synthesis');
    const c = await p.addCompound(s.id, undefined, 'acetanilide');
    await p.deleteCompound(c.id);
    const entries = await listTrash(p);
    expect(entries).toHaveLength(1);
    const trashDir = `trash/${entries[0].id}`;
    await f.writeText(`${trashDir}/.extra-notes`, 'keep me');
    await restoreFromTrash(p, entries[0].id);
    expect(await f.readText(`${trashDir}/.extra-notes`)).toBe('keep me');
    const after = await listTrash(p);
    expect(after).toHaveLength(1);
    expect(after[0].kind).toBe('incomplete');
    expect(after[0].name).toContain('.extra-notes');
  });

  it('preserves hidden leftovers when restoring section files, structures, figures and tables', async () => {
    const f = new MemoryFolder('Example');
    const p = await SiProject.create(f, 'Example SI');
    const data = await p.addSection('data', 'Synthesis');
    const c = await p.addCompound(data.id, undefined, 'ethanol');
    const xray = await p.addSection('xray', 'Crystal');
    await p.attachSectionFile(xray, 'a.cif', strToU8('data_a\n'));
    await p.attachSectionFile(xray, 'b.cif', strToU8('data_b\n'));
    const fileEntry = (await listTrash(p)).find((e) => e.kind === 'file')!;
    await f.writeText(`trash/${fileEntry.id}/.extra-file`, 'keep-file');
    await restoreFromTrash(p, fileEntry.id);
    expect(await f.readText(`trash/${fileEntry.id}/.extra-file`)).toBe('keep-file');
    expect(await f.readBytes(`trash/${fileEntry.id}/a.cif`)).toBeNull();
    expect((await listTrash(p)).some((e) => e.id === fileEntry.id && e.kind === 'incomplete' && e.name.includes('.extra-file'))).toBe(true);

    // compound_file (structure key)
    const strId = '20261201-120000-str1';
    await f.writeText(`trash/${strId}/entry.json`, JSON.stringify({ kind: 'compound_file', name: 'ethanol', item: 'structure.mol', compound_id: c.id, field_key: 'structure' }));
    await f.writeText(`trash/${strId}/structure.mol`, ETHANOL_MOL);
    await f.writeText(`trash/${strId}/.extra-struct`, 'keep-struct');
    await restoreFromTrash(p, strId);
    expect(await p.readStructure(c)).toContain('M  END');
    expect(await f.readText(`trash/${strId}/.extra-struct`)).toBe('keep-struct');
    expect((await listTrash(p)).some((e) => e.id === strId && e.kind === 'incomplete' && e.name.includes('.extra-struct'))).toBe(true);

    // figure and table (restoreObject)
    const text = await p.addSection('text', 'Discussion');
    const figPath = await p.addSectionPicture(text, 'plot.png', new Uint8Array([1, 2, 3]));
    text.data.figures = { 'f-1': { file: figPath, label: 'Figure A' } };
    await p.saveSection(text);
    await p.writeTable(text, { id: 't-1', headers: ['Entry', 'Yield'], rows: [['1', '90%']] });
    await p.writeTable(text, { id: 't-2', headers: ['Entry', 'Yield'], rows: [['2', '85%']] });
    await p.writeSectionText(text, 'Intro.\n!figure{f-1}\n!table{t-1}\n!table{t-2}');
    await p.deleteTextObject(text, 'figure', 'f-1');
    await p.deleteTextObject(text, 'table', 't-1');
    await p.deleteTextObject(text, 'table', 't-2');
    const figEntry = (await listTrash(p)).find((e) => e.kind === 'figure')!;
    const tblKeep = (await listTrash(p)).find((e) => e.kind === 'table' && e.info.object_id === 't-1')!;
    const tblClean = (await listTrash(p)).find((e) => e.kind === 'table' && e.info.object_id === 't-2')!;
    await f.writeText(`trash/${figEntry.id}/.extra-fig`, 'keep-fig');
    await f.writeText(`trash/${tblKeep.id}/.extra-tbl`, 'keep-tbl');
    await f.writeText(`trash/${tblClean.id}/.DS_Store`, 'finder');
    await restoreFromTrash(p, figEntry.id);
    await restoreFromTrash(p, tblKeep.id);
    await restoreFromTrash(p, tblClean.id);
    expect(await f.readText(`trash/${figEntry.id}/.extra-fig`)).toBe('keep-fig');
    expect(await f.readText(`trash/${tblKeep.id}/.extra-tbl`)).toBe('keep-tbl');
    expect(await f.exists(`trash/${tblClean.id}`)).toBe(false);
    const remaining = await listTrash(p);
    expect(remaining.some((e) => e.id === figEntry.id && e.kind === 'incomplete' && e.name.includes('.extra-fig'))).toBe(true);
    expect(remaining.some((e) => e.id === tblKeep.id && e.kind === 'incomplete' && e.name.includes('.extra-tbl'))).toBe(true);
  });

  it('copies kept hidden files in editor/ when duplicating a scheme page and keeps them when saving .chemsi', async () => {
    const seed = new MemoryFolder('Example');
    const p0 = await SiProject.create(seed, 'Example SI');
    const s0 = await p0.addSection('data', 'Synthesis');
    const k0 = await p0.addScheme(s0.id, undefined, 'Route');
    const noteRel = `${k0.folder}/editor/.note`;
    await seed.writeText(noteRel, 'hidden note');
    seed.keptHidden.add(noteRel);
    // open as a .chemsi through the full JournalFolder -> ChangeCounter -> MemoryFolder stack
    const folder = unpackToMemory(packMemory(seed), 'Example SI.chemsi');
    const p = await SiProject.open(new JournalFolder(new ChangeCounter(folder)));
    const k = p.schemes.find((x) => x.id === k0.id)!;
    await folder.writeText(`${k.folder}/editor/.swap`, 'editor swap');
    await folder.writeText(`${k.folder}/editor/.DS_Store`, 'finder');
    const [copy] = await duplicateScheme(p, k, [], 1, 'end');
    expect(await folder.readText(`${copy.folder}/editor/.note`)).toBe('hidden note');
    expect(await folder.readText(`${copy.folder}/editor/.DS_Store`)).toBeNull();
    expect(folder.keptHidden.has(`${copy.folder}/editor/.note`)).toBe(true);
    expect(folder.keptHidden.has(`${copy.folder}/editor/.swap`)).toBe(false);
    const packed = Object.keys(unzipSync(packMemory(folder)));
    expect(packed).toContain(noteRel);
    expect(packed).toContain(`${copy.folder}/editor/.note`);
    expect(packed).not.toContain(`${copy.folder}/editor/.swap`);
    expect(packed).not.toContain(`${copy.folder}/editor/.DS_Store`);
  });
});

describe('compound names mixing a stereo asterisk and typed italics', () => {
  it('prints the stereo asterisk in nameRuns and aligns it in Live Preview edits', () => {
    const raw = '(1R*)-*tert*-butylbenzene';
    expect(nameRuns(raw).map((r) => [r.text, !!r.italic])).toEqual([
      ['(1R*)-', false],
      ['tert', true],
      ['-butylbenzene', false],
    ]);
    const raw2 = '*tert*-Butyl (1R*,2S*)-2-methylcyclohexan-1-ol';
    expect(nameRuns(raw2).map((r) => [r.text, !!r.italic])).toEqual([
      ['tert', true],
      ['-Butyl (1R*,2S*)-2-methylcyclohexan-1-ol', false],
    ]);
    // manual italics around R inside parens still close cleanly
    expect(nameRuns('(1*R*)-2-methylbutane').map((r) => [r.text, !!r.italic])).toEqual([
      ['(1', false],
      ['R', true],
      [')-2-methylbutane', false],
    ]);
    const printed = '(1R*)-tert-butylbenzene';
    expect(applyToRaw(raw, printed, 3, 4, '', 'name')).toBe('(1R)-*tert*-butylbenzene');
    expect(applyPrintedChange(raw, printed, '(1R*)-sec-butylbenzene', 'name')).toBe('(1R*)-*sec*-butylbenzene');
    expect(applyPrintedChange(raw, printed, '(1R*)--butylbenzene', 'name')).toBe('(1R*)--butylbenzene');
  });

  it('keeps a stereo asterisk an asterisk when an edit in a name with typed italics takes its ")" away', () => {
    const raw = '*tert*-butyl (1R*)-2-methyl';
    const printed = 'tert-butyl (1R*)-2-methyl';
    const got = applyPrintedChange(raw, printed, 'tert-butyl (1R*-2-methyl', 'name')!;
    expect(got).toBe('*tert*-butyl (1R\\*-2-methyl');
    expect(nameRuns(got).map((r) => [r.text, !!r.italic])).toEqual([['tert', true], ['-butyl (1R*-2-methyl', false]]);
    // (a letter typed between the R and the asterisk)
    const typed = applyPrintedChange(raw, printed, 'tert-butyl (1Rx*)-2-methyl', 'name')!;
    expect(nameRuns(typed).map((r) => r.text).join('')).toBe('tert-butyl (1Rx*)-2-methyl');
  });
});

describe('SI Live Link: failed read-back after a failed assistant write', () => {
  it('reports that the page may not match the files instead of swallowing the reload error', async () => {
    const f = new MemoryFolder('Example SI');
    const p0 = await SiProject.create(f, 'Example SI');
    const s = await p0.addSection('data', 'Synthesis');
    await p0.setIdTable(s.id, ['2a', '2b']);
    const a = await p0.addCompound(s.id, undefined, 'acetanilide');
    const b = await p0.addCompound(s.id, undefined, 'fluoro');
    const j = new JournalFolder(f);
    const p = await SiProject.open(j);
    const flashes: string[] = [];
    const mode = makeMode(flashes);
    const tab = { id: 1, mode: 'si', name: 'Example SI.chemsi', si: p, sheetState: null };
    mode.show(tab as never);
    await tick(30);
    const write = f.writeText.bind(f);
    f.writeText = async (rel, text) => { if (rel.startsWith(a.folder + '/')) throw new Error('The disk is full.'); return write(rel, text); };
    p.reload = async () => { throw new Error('Permission denied'); };
    const host: LiveHost = {
      prefs: () => ({ on: true, allowed: ['Claude Code'] }),
      savePrefs: () => {},
      tabs: () => [{ index: 1, name: tab.name, kind: 'SI Project', front: true, unsaved: false, readable: true, readWith: 'app_read_si' }],
      read: async () => { throw new Error('not a drawing'); },
      insert: async () => 'no', text: async () => 'no',
      siRead: (_t, what) => mode.liveRead(tab as never, what),
      siChange: async (op, args, who) => (await mode.liveChange(tab as never, op, args, who)).done,
      ask: async () => 'once',
    };
    const got = await handleCall({
      client: 'Claude Code', op: 'si-add-nmr', reports: [
        { compound: '2b', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.45 (m, 2H).' },
        { compound: '2a', nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 168.5.' },
      ],
    }, host, new LiveSession());
    expect(got.error).toMatch(/partial writes were rolled back/);
    expect(got.error).toMatch(/page may not match the files/);
    // (and the project is read-only, so nothing in memory is saved over the files)
    expect(p.readOnly).toBe(true);
    void b;
  });
});

describe('#600: HRMS auto-fill from a report undoes in one step', () => {
  it('folds the automatic report fill into the compound change that triggered it', async () => {
    const f = new MemoryFolder('Example');
    const p0 = await SiProject.create(f, 'Example SI');
    const s = await p0.addSection('data', 'Synthesis');
    const c = await p0.addCompound(s.id, undefined, 'acetanilide');
    const d = await p0.addCompound(s.id, undefined, 'benzamide');
    Object.assign(valuesOf(c).hrms as Json, { found: '136.0757', found_from: { file: 'report.csv', mz: 136.0757 }, reports: [{ file: 'report.csv' }] });
    await p0.saveCompound(c);
    const j = new JournalFolder(f);
    const p = await SiProject.open(j);
    const mode = makeMode();
    const inner = mode as unknown as Any;
    const match = (mz: number) => ({ mz, file: 'report.csv', peak: { mz, intensity: 100 }, ppm: 0, measured: true });
    let now = match(136.0757);
    inner.reportMatch = async () => now;
    const tab = { id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick: { kind: 'compound', id: c.id } } };
    mode.show(tab as never);
    await tick(50);
    await mode.saved();
    const origName = (valuesOf(c).name as Json).text;
    await (inner.act as (fn: () => Promise<unknown>) => Promise<void>).call(mode, async () => {
      const curC = p.compounds.find((x) => x.id === c.id)!;
      await p.setPart(curC, 'name', 'text', 'Updated');
      now = match(136.0801);
    });
    await tick(100);
    await mode.saved();
    const cur = (id: string): SiCompound => p.compounds.find((x) => x.id === id)!;
    expect((valuesOf(cur(c.id)).hrms as Json).found).toBe('136.0801');
    // ONE Undo takes back both the auto-filled Found m/z and the change that triggered it
    await mode.undo();
    await tick(100);
    await mode.saved();
    expect((valuesOf(cur(c.id)).hrms as Json).found).toBe('136.0757');
    expect((valuesOf(cur(c.id)).name as Json).text).toBe(origName);
    // editing another compound does not fold a later auto-fill of c into d's step
    await (inner.act as (fn: () => Promise<unknown>) => Promise<void>).call(mode, async () => {
      await p.setPart(cur(d.id), 'name', 'text', 'Other');
    });
    now = match(136.0900);
    await (inner.act as (fn: () => Promise<unknown>, r: boolean, o: SiCompound, t: undefined, l: string, fold: string) => Promise<void>)
      .call(mode, async () => { if (await (inner.syncFound as (x: SiCompound, of: SiProject) => Promise<boolean>).call(mode, cur(c.id), p)) await p.saveCompound(cur(c.id)); }, false, cur(c.id), undefined, 'Edit', cur(c.id).folder);
    await mode.undo();
    expect((valuesOf(cur(c.id)).hrms as Json).found).toBe('136.0757');
    expect((valuesOf(cur(d.id)).name as Json).text).toBe('Other');
  }, 20000);
});

describe('Live Preview shiftSpans with empty custom-text spans at the same place', () => {
  it('grows only the empty custom-text span typed into', () => {
    const a = customSrc('a'), b = customSrc('b');
    expect(shiftSpans([{ start: 5, end: 5, src: a }, { start: 5, end: 5, src: b }], 5, 5, 2, a)).toEqual([
      { start: 5, end: 7, src: a },
      { start: 7, end: 7, src: b },
    ]);
    expect(shiftSpans([{ start: 5, end: 5, src: a }, { start: 5, end: 5, src: b }], 5, 5, 2, b)).toEqual([
      { start: 5, end: 5, src: a },
      { start: 5, end: 7, src: b },
    ]);
    expect(shiftSpans([{ start: 5, end: 5, src: a }], 5, 5, 3, a)).toEqual([
      { start: 5, end: 8, src: a },
    ]);
    expect(shiftSpans([{ start: 5, end: 5, src: a }, { start: 5, end: 5, src: a }], 5, 5, 2, a)).toEqual([
      { start: 5, end: 7, src: a },
      { start: 7, end: 7, src: a },
    ]);
  });
});

describe('HRMS auto-fill fold ▸ a write to a file the step already wrote', () => {
  it('still says the project changed, so the Word snapshot is made again', async () => {
    const f = new MemoryFolder('Example');
    await f.writeText('project.json', '{}');
    const j = new JournalFolder(f);
    let told = 0;
    j.onChange = () => { told++; };
    await j.step('Edit', () => j.writeText('compounds/c1/compound.json', '{"a":1}'));
    const before = told;
    // (the fill writes the same file the edit wrote: no new change in the step, but the file changed)
    await j.foldStep('Edit', 'compounds/c1', () => j.writeText('compounds/c1/compound.json', '{"a":2}'));
    expect(told).toBeGreaterThan(before);
    expect(await f.readText('compounds/c1/compound.json')).toBe('{"a":2}');
  });
});
