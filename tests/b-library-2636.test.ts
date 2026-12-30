// @vitest-environment jsdom
//
// Small faults of the Compound Library, My Library, CSV files, Find Structure in Files, Presenter View, the Assistant
// and the command line (coordinators #2636). The ions' formulas are those of their names (superoxide, oxide,
// azide and nitride: IUPAC Nomenclature of Inorganic Chemistry, 2005, table IX).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { foundIn, foundInFile } from '../src/library/structures';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';
import { bracketsAround } from '../src/objects';
import { structureDoc } from '../src/sheet/structure-doc';
import { ACS_1996 } from '../src/style';
import { respond } from '../src/worker/chem-respond';
import { parsePmids, applyZotero } from '../src/library/online';
import { cleanCompound, emptyLibrary, mergeLibraries, parseLibrary, type LibCompound, type LibraryData } from '../src/library/library';
import { repairCompounds, undoRepair, type LibraryProblem, type Repaired } from '../src/library/repair';
import * as repair from '../src/library/repair';
import { checkCompounds, type CheckDeps } from '../src/library/check';
import { leftOutNotes } from '../src/library/left-out';
import { emptyIndex, searchFiles, type EngineSmiles } from '../src/library/file-index';
import type { Library } from '../src/library/library-store';
import { ENGINE_BROKE, ENGINE_LOAD_SLOW } from '../src/chem/client';
import { CompoundLibraryWindow, type CompoundLibraryHost } from '../src/ui/compound-library';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { clearRequestLog, type SendItem } from '../src/ai/assistant';
import { detectSeparator, parseDelimited } from '../src/sheet/csv';
import { bookFromText, csvText } from '../src/io/sheet-files';
import { Workbook } from '../src/sheet/workbook';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import { deckData, deckFromData } from '../src/deck/show-link';
import * as showLink from '../src/deck/show-link';
import { onAnotherComputer, onOtherComputerThan } from '../src/io/network-place';
import type { Drawing } from '../src/cli/ops';

vi.mock('../src/render/picture', async (orig) => ({ ...(await orig<typeof import('../src/render/picture')>()), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); clearRequestLog(); document.body.replaceChildren(); });

const compound = (id: string, o: Partial<LibCompound> = {}): LibCompound => cleanCompound({ id, name: id, smiles: 'CC', molfile: '', formula: 'C2H6', mw: 30.07, added: 1, modified: 1, files: [], ...o })!;
const library = (compounds: LibCompound[]) => {
  let data: LibraryData = { ...emptyLibrary(), compounds };
  return { load: async () => {}, reload: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '', unreadWhy: '' } as unknown as Library;
};

describe('PubMed IDs pasted with list numbers over and over', () => {
  it('are read at once', () => {
    const t = performance.now();
    expect(() => parsePmids('PMID: ' + '1) '.repeat(8000))).not.toThrow();
    expect(performance.now() - t).toBeLessThan(1500);
    // (a list's numbers are still taken off)
    expect(parsePmids('PMIDs: 1) 31234567 2) 31234568')).toEqual(['31234567', '31234568']);
    // (more numbers in a row than a list has: none is taken for an ID)
    expect(parsePmids('PMID: ' + '1) '.repeat(7) + '31234567')).toEqual(['31234567']);
  });
});

describe('a compound repaired twice, and changed by hand between', () => {
  const problem = (smiles: string): LibraryProblem => ({ id: 'c1', kind: 'stereo', now: { smiles, molfile: '', formula: 'C2H6', mw: 30.07 } });
  it('goes back to what the change by hand made of it on Undo Repair', async () => {
    let lib: LibraryData = { ...emptyLibrary(), compounds: [compound('c1')] }, repaired: Repaired[] = [];
    const fix = (smiles: string, now: number) => {
      const r = repairCompounds(lib, [problem(smiles)], new Set(['c1']), new Map(lib.compounds.map((c) => [c.id, c])), now);
      lib = r.lib;
      repaired = (repair as unknown as { withRepairs: typeof repair.withRepairs }).withRepairs(repaired, r.done);
    };
    fix('CC |&1:0|', 10);
    fix('CC |&1:1|', 20);
    // (nothing changed between: both are taken back)
    expect(undoRepair(lib, repaired, 30).lib.compounds[0].smiles).toBe('CC');
    lib = { ...lib, compounds: lib.compounds.map((c) => ({ ...c, notes: 'by hand', modified: 40 })) };
    fix('CC |&1:0,1|', 50);
    expect(undoRepair(lib, repaired, 60).lib.compounds[0]).toMatchObject({ notes: 'by hand', smiles: 'CC |&1:1|' });
  });
});

describe('a compound repaired to a polymer', () => {
  it('gets its repeat unit too, and one repaired to a plain compound loses it', () => {
    const lib: LibraryData = { ...emptyLibrary(), compounds: [compound('c1', { unit: '*CC*', parts: '*CC*' }), compound('c2')] };
    const now = (extra: object) => ({ smiles: 'CCC', molfile: '', formula: '', mw: 0, ...extra });
    const listed: LibraryProblem[] = [{ id: 'c1', kind: 'repeat', now: now({}) }, { id: 'c2', kind: 'repeat', now: now({ unit: '*CCO*', parts: '*CCO*.CC' }) }];
    const { compounds } = repairCompounds(lib, listed, new Set(['c1', 'c2']), new Map(lib.compounds.map((c) => [c.id, c]))).lib;
    // no source needed: made-up repeat units, only carried over
    expect(compounds.map((c) => [c.unit, c.parts])).toEqual([[undefined, undefined], ['*CCO*', '*CCO*.CC']]);
  });
});

describe('Check Library on a racemic compound that may be one of two repeat counts in its file', () => {
  /** CH3–CH(OH)–[CH2]n–CH3 with a wedge to its OH, its stereocenter in an AND group. */
  const alcohol = (n: string): Doc => {
    const d = new Doc();
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0), o = d.addAtom(0, -14.4, 8), a = d.addAtom(-12.5, 7.2), b = d.addAtom(12.5, 7.2), e = d.addAtom(25, 0);
      d.addBond(c.id, o.id, 1, 'wedge'); d.addBond(c.id, a.id); d.addBond(c.id, b.id); d.addBond(b.id, e.id);
      d.updateAtom(c.id, { enhStereo: { type: 'and', group: 1 } });
      const [l, r] = bracketsAround({ x1: 6.5, y1: 0, x2: 18.5, y2: 14 }, 'square');
      d.addShape(l); d.addShape({ ...r, repeat: n });
    });
    return d;
  };
  it('leaves the repair of its stereo alone unchecked, as it would keep the lost count', async () => {
    const R = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<never>)();
    const read = (mbs: string[]) => (respond(R, { type: 'analyze', id: 1, mols: mbs.map((molblock) => ({ molblock, map: [] })) } as never) as unknown as { results: { smiles: string; formula: string; mw: number; error?: string }[] }).results;
    const d = alcohol('3'), c = d.contents();
    c.shapes = [];
    // (saved by an older version: no brackets, and its SMILES without the mark)
    const bare = structureDoc({ ...c, atoms: c.atoms.map((a) => ({ ...a, enhStereo: undefined })) }, ACS_1996), mb = toMolfile(bare, foundIn(d, { kind: 'drawing' })[0].atoms).molblock, r = read([mb])[0];
    const entry = compound('c1', { smiles: r.smiles, molfile: mb, formula: r.formula, mw: r.mw, drawing: c, files: [{ path: '/w/a.cdxml', seen: 1 }] });
    const found = await Promise.all(['3', '4'].map((n) => foundInFile(new TextEncoder().encode(writeCdxml(alcohol(n))), 'a.cdxml', {} as never)));
    const got = (await checkCompounds([entry], {
      smiles: async (mbs) => (mbs.length ? read(mbs).map((x) => (x.error ? null : x.smiles)) : []),
      structure: async (doc, part) => { const f = foundIn(doc, { kind: 'drawing' }).find((x) => x.atoms[0] === part.atoms[0])!, x = read([f.molblock])[0]; return { molfile: f.molblock, smiles: x.smiles, formula: x.formula, mw: x.mw, drawing: doc.contents() }; },
      file: async () => found.flat(),
    }))!;
    expect(got.unsure.map((u) => u.id)).toEqual(['c1']);
    expect(got.problems.map((p) => [p.id, p.kind])).toEqual([['c1', 'stereo']]);
    expect(got.problems[0].doubt).toContain('more than one structure');
  }, 60_000);
});

describe('Check Library on thousands of compounds in one file', () => {
  it('is quick, and can be canceled while it reads the file', async () => {
    const n = 3000, compounds = Array.from({ length: n }, (_, i) => compound(`c${i}`, { smiles: `S${i}`, files: [{ path: '/w/all.cdxml', seen: 1 }] }));
    const doc = new Doc();
    doc.bulk(() => { doc.addAtom(0, 0); });
    let read = false, after = 0;
    const deps: CheckDeps = {
      smiles: async (mbs) => mbs.map((_, i) => `T${i}`),
      structure: async () => null,
      file: async () => { read = true; return Array.from({ length: n }, () => ({ spot: { kind: 'drawing' as const }, atoms: [[...doc.atoms.keys()][0]], molblock: '', older: doc })); },
      progress: () => { if (read) after++; return after < 3; },
    };
    const t = performance.now();
    expect(await checkCompounds(compounds, deps)).toBeNull();
    expect(after).toBe(3);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('two items of one ID in a library file', () => {
  it('that hold the same become one as new as the newer, so an older deletion doesn’t take it', () => {
    const item = (added: number, modified: number) => ({ id: 'c1', name: 'ethane', smiles: 'CC', molfile: '', added, modified });
    for (const two of [[item(1, 1), item(5, 10)], [item(5, 10), item(1, 1)]]) {
      const lib = parseLibrary(JSON.stringify({ version: 1, references: [], compounds: two, collections: [], deleted: { c1: 5 } }));
      expect(lib.compounds.map((c) => c.modified)).toEqual([10]);
      expect(mergeLibraries(lib, emptyLibrary()).compounds).toHaveLength(1);
    }
    // (the one kept was seen in the files of both)
    const seen = (path: string, modified: number) => ({ ...item(1, modified), files: [{ path, seen: modified }] });
    const lib = parseLibrary(JSON.stringify({ version: 1, references: [], compounds: [seen('/w/a.cdxml', 1), seen('/w/b.cdxml', 2)], collections: [] }));
    expect(lib.compounds.map((c) => c.files.map((f) => f.path).sort())).toEqual([['/w/a.cdxml', '/w/b.cdxml']]);
  });
  it('are read quickly where thousands have it', () => {
    const many = Array.from({ length: 12_000 }, (_, i) => ({ id: 'c1', name: 'ethane', smiles: 'CC', molfile: '', added: 1, modified: i + 1, files: [{ path: `/w/${i}.cdxml`, seen: i + 1 }] }));
    const from = performance.now();
    expect(parseLibrary(JSON.stringify({ version: 1, references: [], compounds: many, collections: [] })).compounds.map((c) => c.modified)).toEqual([12_000]);
    expect(performance.now() - from).toBeLessThan(4000);
  });
});

describe('a Zotero collection deleted while a paper in it was changed on another computer', () => {
  const item = (key: string) => ({ key, version: 1, data: { itemType: 'journalArticle', title: key, collections: ['KEY'] } });
  const sync = (n: number, lib = emptyLibrary(), gone = false) => applyZotero(lib, gone ? { collections: [], items: [] } : { collections: [{ key: 'KEY', data: { name: `Of ${n}` } }], items: [item(`I${n}`)] }, { library: `users/${n}`, key: 'k', version: 0 }, 100).lib;
  it('doesn’t put the paper in another library’s collection of the same key', () => {
    const mine = sync(1), changed = { ...mine, references: mine.references.map((r) => ({ ...r, tags: ['read'], modified: 9e12 })) };
    const all = mergeLibraries(mergeLibraries(sync(1, mine, true), changed), sync(2));
    expect(all.collections.map((c) => c.name)).toEqual(['Of 2']);
    expect(all.references.map((r) => [r.title, r.collections])).toEqual([['I1', undefined], ['I2', ['z-KEY']]]);
  });
});

describe('thousands of Zotero collections deleted at once', () => {
  it('are merged quickly', () => {
    const n = 6000, cols = { ...emptyLibrary(), collections: Array.from({ length: n }, (_, i) => ({ id: `z-K${i}`, name: `C${i}`, zotero: 'users/1', modified: 1 })) } as LibraryData;
    const gone = applyZotero(cols, { collections: [], items: [] }, { library: 'users/1', key: 'k', version: 0 }, 5).lib;
    const t = performance.now();
    expect(mergeLibraries(cols, gone).collections).toEqual([]);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('a file whose structures the chemistry engine stops on one after another', () => {
  it('is searched in full once the engine reads each', async () => {
    const runs: EngineSmiles[][] = [[false, 'CCO'], ['CCN', undefined], ['CCN', false], ['CCN', 'CCO']];
    const files = [{ path: '/w/a.cdxml', size: 1, modified: 1 }], ix = emptyIndex();
    for (const [i, run] of runs.entries()) {
      const r = await searchFiles(files, 'CCO', 'exact', ix, {
        read: async () => new Uint8Array(), found: async () => run.map(() => ({ spot: { kind: 'drawing' as const }, atoms: [1], molblock: '' })),
        smiles: async () => run, contains: async () => [],
      });
      expect(r.failed, String(i)).toHaveLength(i < 3 ? 1 : 0);
      if (i === 3) expect(r.hits).toHaveLength(1);
    }
  });
  it('is not read again and again once it stopped on each of them twice', async () => {
    const files = [{ path: '/w/a.cdxml', size: 1, modified: 1 }], ix = emptyIndex();
    let reads = 0;
    // (one stop at a reading, on the first and the second by turns)
    for (let i = 0; i < 8; i++) await searchFiles(files, 'CCO', 'exact', ix, {
      read: async () => { reads++; return new Uint8Array(); }, found: async () => [0, 1].map(() => ({ spot: { kind: 'drawing' as const }, atoms: [1], molblock: '' })),
      smiles: async () => (i % 2 ? ['CCN', false] : [false, 'CCN']), contains: async () => [],
    });
    expect(reads).toBeLessThan(8);
  });
});

describe('a formula with raised digits searched for in the Compound Library', () => {
  it('finds that ion, not the one with another charge and count', async () => {
    const lib = library([
      compound('superoxide', { smiles: '[O][O-]', formula: 'O2−' }), compound('oxide', { smiles: '[O-2]', formula: 'O 2−' }),
      compound('azide', { smiles: '[N-]=[N+]=[N-]', formula: 'N3−' }), compound('nitride', { smiles: '[N-3]', formula: 'N 3−' }),
      compound('diammonium', { smiles: 'C[N+](C)(C)CC[N+](C)(C)C', formula: 'C8H22N2 2+' }),
    ]);
    const w = new CompoundLibraryWindow(lib, { flash: () => {}, picture: () => null, contains: vi.fn(), fileName: () => '', location: async () => {}, insertsInto: () => 'the drawing' } as unknown as CompoundLibraryHost);
    await w.open([]);
    const find = (q: string) => { const s = w as unknown as { search: HTMLInputElement; shown(): LibCompound[] }; s.search.value = q; return s.shown().map((c) => c.name).sort(); };
    expect(find('O₂⁻')).toEqual(['superoxide']);
    expect(find('O²⁻')).toEqual(['oxide']);
    expect(find('N₃⁻')).toEqual(['azide']);
    expect(find('N³⁻')).toEqual(['nitride']);
    expect(find('C₈H₂₂N₂²⁺')).toEqual(['diammonium']);
    // (its sign typed on the line)
    expect([find('O²-'), find('O²−'), find('C₈H₂₂N₂²+')]).toEqual([['oxide'], ['oxide'], ['diammonium']]);
    // (its sign not typed yet)
    expect(find('N³')).toEqual(['nitride']);
    // (typed plain it can be either)
    expect(find('O2-')).toEqual(['oxide', 'superoxide']);
  });
});

describe('structures left out because the chemistry engine never loaded', () => {
  it('are not said to be the only ones it can’t read', () => {
    expect(leftOutNotes({ stopped: ENGINE_LOAD_SLOW, missed: 2 })[0]).toBe(`2 structures weren't added: ${ENGINE_LOAD_SLOW}`);
    expect(leftOutNotes({ stopped: ENGINE_BROKE, missed: 2 })[0]).toContain('It was restarted and works for everything else.');
  });
});

describe('a CSV file whose first field is longer than what is looked at', () => {
  it('is opened with its own separator', () => {
    for (const sep of [';', '\t'] as const) {
      const wb = new Workbook(), s = wb.sheets[0];
      s.setInput(0, 0, 'x'.repeat(25_000)); s.setInput(0, 1, 'b'); s.setInput(0, 2, 'c');
      s.setInput(1, 0, 'd'); s.setInput(1, 1, 'e'); s.setInput(1, 2, 'f');
      expect(detectSeparator(csvText(s, sep))).toBe(sep);
      const back = bookFromText(csvText(s, sep), 'auto').sheets[0];
      expect([0, 1, 2].map((c) => back.cell(1, c)?.input)).toEqual(['d', 'e', 'f']);
    }
  });
  it('is told from more lines than its long first one', () => {
    // (a wide header with a tab in one name, and a title line with commas and no separator)
    const wide = Array.from({ length: 4000 }, (_, i) => (i ? `column ${i}` : 'a\tb')).join(','), row = Array.from({ length: 4000 }, (_, i) => i).join(',');
    expect(detectSeparator([wide, row, row, ''].join('\r\n'))).toBe(',');
    expect(detectSeparator(['one, two and three '.repeat(1200), 'a;b;c', 'd;e;f', 'g;h;i', ''].join('\r\n'))).toBe(';');
    // (a short header with a tab in one name, over rows longer than what is looked at)
    const long = ['a\tb,c,d', `1,${'x'.repeat(30_000)},3`, `4,${'y'.repeat(30_000)},6`, ''].join('\r\n');
    expect(detectSeparator(long)).toBe(',');
    expect(detectSeparator(['a title '.repeat(3000), 'a;b;c', 'd;e;f', ''].join('\r\n'))).toBe(';');
  });
  it('is written as before where semicolons could be taken for its separator', () => {
    const wb = new Workbook(), s = wb.sheets[0];
    for (let r = 0; r < 900; r++) { s.setInput(r, 0, 'a;b;c;d;e;f'); s.setInput(r, 1, 'abc'.repeat(20)); }
    const text = csvText(s, ',');
    expect(text.split('\r\n').slice(0, -1).every((l) => l === `"a;b;c;d;e;f",${'abc'.repeat(20)}`)).toBe(true);
    // a formula look-alike far down keeps its apostrophe
    s.setInput(899, 0, "'=1+1"); s.setInput(0, 0, 'a'); for (let r = 1; r < 899; r++) s.setInput(r, 0, 'plain text '.repeat(8));
    expect(parseDelimited(csvText(s, ','), ',')[899][0]).toBe("'=1+1");
  });
});

describe('the whole document turned on for one question', () => {
  it('is off again after a question asked while the document was empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Fine.' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })));
    let items: SendItem[] = [{ id: 'document', label: 'the whole text', text: 'BODY', on: false }];
    const tab = {};
    const bar = new AssistantBar({
      prefs: () => ({ provider: 'compatible', model: 'qwen3', base: 'http://localhost:11434/v1', localOnly: true, assistant: true }), savePrefs: () => {}, mode: () => 'document',
      items: async () => items.map((i) => ({ ...i })), apply: async () => '', markStep: () => true, undo: vi.fn(), openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700), tab: () => tab,
    } as unknown as AssistantHost);
    const chip = () => [...bar.el.querySelectorAll<HTMLButtonElement>('.ai-chip')].find((c) => c.textContent === 'the whole text');
    await bar.show();
    chip()!.click();
    expect(chip()!.getAttribute('aria-pressed')).toBe('true');
    const had = items;
    items = [];
    await bar.show();
    bar.el.querySelector('textarea')!.value = 'Anything?';
    [...bar.el.querySelectorAll('button')].find((b) => b.textContent === 'Send')!.click();
    await vi.waitFor(() => expect(bar.el.textContent).toContain('Fine.'));
    items = had;
    await bar.show();
    expect(chip()!.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('a stereo label on the slide master, in the audience’s window', () => {
  it('is drawn as in the presenter’s', () => {
    const item = new Doc();
    let at = 0;
    item.bulk(() => { const c = item.addAtom(100, 100); at = c.id; for (const [x, y, z] of [[112, 93, 8], [88, 93, 7], [100, 114, 6]]) item.addBond(c.id, item.addAtom(x, y, z).id, 1); item.updateAtom(c.id, { showStereo: true }); });
    const deck = Deck.blank(new Doc());
    deck.attach();
    deck.master.items = item.contents();
    const words = (d: Deck) => JSON.stringify(recordSlide({ size: d.size, master: d.master, layout: d.slides[0].layout, n: 1, count: 1 } as never, d.docOf(0)));
    const was = Doc.offScreenStereo;
    // (a stand-in for the engine: the label is made up)
    Doc.offScreenStereo = (d) => (d.atoms.size === 4 ? { atom: (id: number) => (id === at ? 'S' : null), bond: () => null, version: 1 } as never : null);
    let sent: showLink.DeckData;
    try {
      expect(words(deck)).toContain('(S)');
      sent = structuredClone(deckData(deck));
    } finally { Doc.offScreenStereo = was; }
    expect(words(deckFromData(sent))).toContain('(S)');
  });
});

describe('hundreds of files listed in a workspace', () => {
  it('are looked up a few at a time, and one drive that never answers isn’t waited for by each', async () => {
    let now = 0, most = 0;
    const invoke = async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 1)); now--; return false; };
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => invoke(), transformCallback: () => 0 });
    expect(await onAnotherComputer('/w/a.cdxml')).toBe(false);
    expect(await onOtherComputerThan('/w/list.ciworkspace', Array.from({ length: 200 }, (_, i) => `/w/${i}.cdxml`))).toEqual([]);
    expect(most).toBeLessThanOrEqual(8);
    vi.useFakeTimers();
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => new Promise(() => {}), transformCallback: () => 0 });
    const asked = onOtherComputerThan('', Array.from({ length: 200 }, (_, i) => `/away/${i}.cdxml`));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await Promise.race([asked, Promise.resolve(null)])).toHaveLength(200);
    // (files on this computer after those of a drive that is away)
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: (_: string, a: { path: string }) => (a.path.startsWith('/away/') ? new Promise(() => {}) : Promise.resolve(false)), transformCallback: () => 0 });
    const mixed = onOtherComputerThan('', Array.from({ length: 60 }, (_, i) => (i < 30 ? `/away/${i}.cdxml` : `/w/${i}.cdxml`)));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await Promise.race([mixed, Promise.resolve(null)])).toHaveLength(30);
  });
});

describe('something added by the command line to a figure flipped up and down in Word', () => {
  it('stands upright, and the figure is as Word shows it', async () => {
    const { asWordShows } = await import('../src/cli/ops');
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(0, 0), b = doc.addAtom(12, 7, 8); doc.addBond(a.id, b.id, 1); doc.addAtom(30, 20); });
    const d: Drawing = { name: 'Example', doc, figureTransform: { flipV: true } };
    const got = asWordShows(d, true), ys = [...got.doc.atoms.values()].map((a) => a.y), xs = [...got.doc.atoms.values()].map((a) => a.x);
    expect(got.figureTransform).toEqual({ rot: 0 });
    // (top and bottom changed over, left and right as they were)
    expect(ys[0]).toBeGreaterThan(ys[2]);
    expect(xs[0]).toBeLessThan(xs[2]);
    // written to another kind of file it is turned over left for right, as before
    expect(asWordShows(d).figureTransform).toEqual({ rot: 180 });
  });
});
