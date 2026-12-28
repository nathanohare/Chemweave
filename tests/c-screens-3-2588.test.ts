// @vitest-environment jsdom
//
// Fixes to dialogs, the library, picture recognition, the Knowledge Base, SD files and diagrams: one
// describe per Fixed line of changes/c-screens-3-2588.md. Everything read is made here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { turnAbout } from '../src/geom';
import { cropTo } from '../src/objects';
import { blankRef } from '../src/document/references';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { fromAtoms } from '../src/design/mo';
import { newPlate, putPlate } from '../src/design/plates';
import { readSdf } from '../src/io/sheet-files';
import { cellShiftRanges, findRows, type KbTable } from '../src/kb/tables';
import { emptyLibrary, parseLibrary } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { applyZotero, fetchZotero } from '../src/library/online';
import { pictureDpi } from '../src/preflight';
import { checkRead } from '../src/recognise/check';
import { leftover } from '../src/recognise/leftover';
import type { Item } from '../src/render/vector';
import { layoutTable, emptyTable } from '../src/table';
import { askMo } from '../src/ui/mo-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';
import { inkFixes, type InkFill, type InkText } from '../src/ui/print-ink';
import { StylePanel } from '../src/ui/style-panel';
import { editTabStops } from '../src/ui/tabs-dialog';
import { dragTile } from '../src/ui/tile-drag';
import { openTurn3d } from '../src/ui/turn3d-dialog';

beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { document.body.replaceChildren(); });
const settle = () => new Promise((r) => setTimeout(r, 0));

/** The first of three icons pressed in a window, with what came of it. */
function pressed() {
  const d = document.createElement('dialog'), grid = document.createElement('div');
  const tiles = ['a', 'b', 'c'].map((k) => { const t = document.createElement('div'); t.className = 'tbe-tile'; t.textContent = k; grid.append(t); return t; });
  d.append(grid);
  document.body.append(d);
  d.showModal();
  const drop = vi.fn(), click = vi.fn(), cancel = vi.fn();
  const event = (type: string, id: number, x: number, y: number) => Object.assign(new MouseEvent(type, { button: 0, clientX: x, clientY: y, cancelable: true }), { pointerId: id, isPrimary: id === 1 });
  const send = (type: string, id: number, x: number, y: number) => window.dispatchEvent(event(type, id, x, y));
  const press = (i: number, id: number) => dragTile(event('pointerdown', id, 0, 0) as never, { grid, layer: d, from: i, el: tiles[i], ghost: () => document.createElement('span'), stand: () => document.createElement('div'), drop, click, cancel });
  press(0, 1);
  return { d, grid, tiles, send, press, drop, click, cancel };
}

describe('a window closed with Esc while an icon is dragged', () => {
  it('takes nothing off the ribbon when the button is let go, and puts the icon back', () => {
    const { d, grid, tiles, send, drop, click, cancel } = pressed();
    send('pointermove', 1, 500, 500);
    d.close();
    send('pointerup', 1, 500, 500);
    expect(drop).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect([...grid.children].map((t) => t.textContent)).toEqual(['a', 'b', 'c']);
    expect(tiles[0].hidden).toBe(false);
  });
  it('is so when the window says it closed only after the button is let go', () => {
    const { d, send, drop } = pressed();
    send('pointermove', 1, 500, 500);
    d.open = false;
    send('pointerup', 1, 500, 500);
    expect(drop).not.toHaveBeenCalled();
  });
});

describe('a second finger while an icon is dragged', () => {
  it('neither moves nor drops it, and the first still does', () => {
    const { send, press, drop } = pressed();
    send('pointermove', 1, 10, 0);
    send('pointermove', 2, 500, 500);
    send('pointerup', 2, 500, 500);
    press(1, 2);
    send('pointermove', 2, 500, 500);
    send('pointerup', 2, 500, 500);
    expect(drop).not.toHaveBeenCalled();
    send('pointermove', 1, 600, 600);
    send('pointerup', 1, 600, 600);
    expect(drop.mock.calls).toEqual([[{ kind: 'out' }]]);
  });
  it('nor does a press on an icon that stopping the first takes off the list', () => {
    const { grid, tiles, send, press, drop, click, cancel } = pressed();
    cancel.mockImplementation(() => grid.replaceChildren());
    send('pointermove', 1, 10, 0);
    press(1, 1);
    expect(tiles[1].isConnected).toBe(false);
    send('pointermove', 1, 500, 500);
    send('pointerup', 1, 500, 500);
    expect(drop).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});

/** A library's folder, in memory. */
const place = (text: string) => {
  const p = {
    text, async read() { return p.text; }, async write(t: string) { p.text = t; },
    async readFile() { return null; }, async writeFile() {}, async removeFile() {}, async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as typeof p & LibraryPlace;
};

describe('a library file whose items don’t say when they were changed', () => {
  const bare = (id: string, title: string) => { const r: Record<string, unknown> = { ...blankRef('article', id), title }; delete r.added; delete r.modified; return r; };
  it('keeps an edit and a deletion made in it', async () => {
    const p = place(JSON.stringify({ version: 1, references: [bare('r1', 'Old title'), bare('r2', 'Other')], compounds: [], collections: [], deleted: {} }));
    const lib = new Library(p, 0, 60_000);
    await lib.load();
    const now = Date.now();
    lib.change((l) => ({ ...l, references: l.references.filter((r) => r.id !== 'r2').map((r) => ({ ...r, title: 'New title', modified: now })), deleted: { r2: now } }));
    await new Promise((r) => setTimeout(r, 15));
    await lib.saveNow();
    expect(parseLibrary(p.text).references.map((r) => r.title)).toEqual(['New title']);
    expect(lib.now.references.map((r) => r.title)).toEqual(['New title']);
  });
  it('gives an id that two have to the one that says when it was added', () => {
    const own = { ...blankRef('article', 'r1'), title: 'Own', added: 5, modified: 5 };
    for (const references of [[bare('r1', 'Bare'), own], [own, bare('r1', 'Bare')]]) {
      const got = parseLibrary(JSON.stringify({ version: 1, references, compounds: [], collections: [], deleted: {} })).references;
      expect(got).toHaveLength(2);
      expect(got.find((x) => x.id === 'r1')!.title).toBe('Own');
    }
  });
});

describe('Sync with Zotero after a collection is deleted there', () => {
  const link = { library: 'users/1', key: 'k', version: 0 };
  it('takes the references Zotero sends nothing of out of it', () => {
    const item = { key: 'I1', version: 1, data: { itemType: 'journalArticle', title: 'T', collections: ['AAA', 'BBB'] } };
    const only = { key: 'I2', version: 1, data: { itemType: 'journalArticle', title: 'U', collections: ['AAA'] } };
    const cols = [{ key: 'AAA', data: { name: 'Reading' } }, { key: 'BBB', data: { name: 'Group papers' } }];
    const first = applyZotero(emptyLibrary(), { collections: cols, items: [item, only] }, link).lib;
    expect(first.references.map((r) => r.collections)).toEqual([['z-AAA', 'z-BBB'], ['z-AAA']]);
    const then = applyZotero(first, { collections: [cols[1]], items: [] }, { ...link, version: 1 }).lib;
    expect(then.references.map((r) => r.collections)).toEqual([['z-BBB'], undefined]);
    // (and one an earlier sync left in a collection long gone)
    const left = { ...first, references: first.references.map((r) => ({ ...r, collections: ['z-OLD', 'c-mine'] })) };
    expect(applyZotero(left, { collections: cols, items: [] }, { ...link, version: 1 }).lib.references[0].collections).toEqual(['c-mine']);
    // (newer than the ones on disk, so the save keeps it)
    then.references.forEach((r, i) => expect(r.modified).toBeGreaterThan(first.references[i].modified));
  });
});

describe('a Zotero library of more than 100,000 items', () => {
  it('is read to its end', async () => {
    const full = JSON.stringify(Array.from({ length: 100 }, () => ({})));
    const got = await fetchZotero(
      { library: 'users/1', key: 'k', version: 0 },
      async (url) => { const at = Number(/start=(\d+)/.exec(url)![1]); return url.includes('/collections') ? '[]' : at < 100_100 ? full : '[{}]'; },
    );
    expect(got.items).toHaveLength(100_101);
  });
  it('is not taken as read when Zotero sends something else in the middle', async () => {
    const full = JSON.stringify(Array.from({ length: 100 }, () => ({})));
    const get = async (url: string) => (url.includes('/collections') ? '[]' : /start=0/.test(url) ? full : '{"error":"busy"}');
    await expect(fetchZotero({ library: 'users/1', key: 'k', version: 0 }, get)).rejects.toThrow('other than a list');
  });
  it('is brought in without every item looking at every reference', () => {
    const items = Array.from({ length: 30_000 }, (_, i) => ({ key: `K${i}`, version: 1, data: { itemType: 'journalArticle', title: `T${i}`, DOI: `10.1000/${i}` } }));
    // (two of one DOI here: the first is the item's, and a second item with that DOI gets the second)
    const mine = [...Array.from({ length: 20_000 }, (_, i) => ({ ...blankRef('article', `r${i}`), doi: `10.1000/${i}` })), { ...blankRef('article', 'twin'), doi: '10.1000/7' }];
    items.push({ key: 'AGAIN', version: 1, data: { itemType: 'journalArticle', title: 'again', DOI: '10.1000/7' } });
    const t = performance.now();
    const got = applyZotero({ ...emptyLibrary(), references: mine }, { collections: [], items }, { library: 'users/1', key: 'k', version: 0 });
    expect(performance.now() - t).toBeLessThan(4000);
    expect(got.lib.references).toHaveLength(30_001);
    expect(got.lib.references[7].zotero!.key).toBe('K7');
    expect(got.lib.references.find((x) => x.id === 'twin')!.zotero!.key).toBe('AGAIN');
  });
});

describe('a picture’s atom read with no place in it', () => {
  // ethanol, its O with no coordinates (no source needed: what the reader gave is made up here)
  const read = (symbols: string[], count: number) => checkRead({
    kind: 'graph', w: 100, h: 100, ms: 0,
    graph: { smiles: 'CCO', symbols, coords: symbols.map((_, i) => [0.2 + 0.3 * i, 0.5]), edges: symbols.map((_, i) => symbols.map((__, j) => (Math.abs(i - j) === 1 ? 1 : 0))), atomScores: symbols.map(() => 1), confidence: 1, smilesAtoms: symbols.map((_, i) => i), smilesAtomCount: count },
  } as never, new Doc().style, { smilesToMol: async () => null, molToSmiles: async () => 'CC' });
  it('is said', async () => {
    expect((await read(['C', 'C'], 3)).problems.join(' ')).toMatch(/^An atom was read without a place/);
    expect((await read(['C', 'C', 'O'], 3)).problems).toEqual([]);
    expect((await read([], 3)).problems.join(' ')).toMatch(/^3 atoms were read without a place(?!.*No structure)/);
  });
});

describe('a shift searched for in a table of your own', () => {
  const table = { id: 't', title: 'T', columns: [{ key: 'name', label: 'Name' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Ethyl acetate', h: '4.12 (q, J = 7.1 Hz, 2H), 2.04 (s, 3 H)' }] } as unknown as KbTable;
  it('isn’t found in a coupling constant or a count of hydrogens', () => {
    expect(findRows(table, '4.12')).toHaveLength(1);
    expect(findRows(table, '2.04')).toHaveLength(1);
    for (const q of ['7.1', '2.0', '3.0']) expect(findRows(table, q).filter((r) => r.off! < 0.03), q).toEqual([]);
  });
  // no source needed: only which of the numbers written are shifts
  it.each<[string, number[]]>([
    ['7.26 (dd, J = 8.0, 1.5 Hz, 1H), 2.17 (s)', [7.26, 2.17]], ['1.25 (t, J = 7.1), 4.12 (q)', [1.25, 4.12]], ['77.16 (t, 3JCF = 32 Hz)', [77.16]],
    ['7.16 (C6D6), 2.50 in DMSO-d6, 400 MHz', [7.16, 2.5]], ['128.5 (2C), 130.1', [128.5, 130.1]], ['7.26 H, δH7.10', [7.26, 7.1]], ['-0.05', [-0.05]],
    ['4.12 (2H, q, J 7.1, OCH2), 1.26 (3H, t, J 7.1 Hz)', [4.12, 1.26]], ['7.26 (dd, J1 = 8.2, J2 = 1.5)', [7.26]], ['7.26 (dd, J = 8.0, 1.5, 1H)', [7.26]],
    ['1.85 (m, 2H-3), 2.17 (s, 2×CH3), 2.31 (s, 6H, 2 CH3)', [1.85, 2.17, 2.31]], ['172C, δC170, δH7', [172, 170, 7]],
    ['7.30 (d, J 8 Hz), δ = 6.85 (s)', [7.3, 6.85]], ['7.26(d,J 7),4.12(q,J=7)', [7.26, 4.12]], ['7.26 (d, J = 7.1-7.4, 2H), 4.12 (m, 6–8 Hz)', [7.26, 4.12]],
    ['2.50 in (CD3)2SO, 128.5 (2 C), 7.10 (H-2,6), 1.20 (CH3-1)', [2.5, 128.5, 7.1, 1.2]], ['7.26 (dd, J12 = 8.2, JC,H = 1.5, Jab = 2)', [7.26]], ['1.25 (d, 3J(H,H) = 7, 3J (H,F) = 4)', [1.25]],
  ])('reads %s', (cell, shifts) => {
    expect(cellShiftRanges(cell)).toEqual(shifts.map((x) => [x, x]));
  });
  it('is found in a cell with a very long number without a wait', () => {
    const t = performance.now();
    cellShiftRanges('1'.repeat(200_000));
    cellShiftRanges('J'.repeat(60_000));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('Make Editable on a picture full of faint specks', () => {
  it('is quick, and still takes a letter written on from a label', () => {
    const W = 1200, H = 1200, data = new Uint8ClampedArray(W * H * 4).fill(255);
    const dot = (x: number, y: number, v: number) => data.set([v, v, v, 255], (y * W + x) * 4);
    for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) if (y < 540 || y > 660 || x > 800) dot(x, y, 235);
    for (let x = 500; x <= 550; x++) for (let y = 599; y <= 601; y++) dot(x, y, 0);
    const letter = (x1: number, y1 = 592) => { for (let x = x1; x < x1 + 12; x++) for (let y = y1; y < y1 + 16; y++) dot(x, y, 0); };
    // O by the atom, then Et; and one far below, which stays
    letter(556); letter(572); letter(588); letter(588, 640);
    const t = performance.now();
    const rest = leftover({ width: W, height: H, data }, [{ atoms: [[500, 600], [550, 600]], bonds: [{ a: 0, b: 1, order: 1, display: 'plain' }], labelled: [false, true], bondPx: 50, lineWidthPx: 3 }])!;
    expect(performance.now() - t).toBeLessThan(3000);
    const at = (x: number, y: number) => rest.data[(y * W + x) * 4];
    expect([at(520, 600), at(560, 600), at(576, 600), at(592, 600)]).toEqual([255, 255, 255, 255]);
    expect(at(592, 645)).toBe(0);
  });
  it('ends when the bonds it read are next to nothing long', () => {
    const data = new Uint8ClampedArray(40 * 40 * 4).fill(255);
    data.set([0, 0, 0, 255], (20 * 40 + 20) * 4);
    for (const bondPx of [1e-20, 1e-300]) leftover({ width: 40, height: 40, data }, [{ atoms: [[20, 20], [20, 20]], bonds: [], labelled: [true, true], bondPx, lineWidthPx: 1 }]);
    expect(data[(20 * 40 + 20) * 4]).toBe(0);
  });
});

describe('an SD file whose records each have their own data items', () => {
  const sdf = (n: number) => Array.from({ length: n }, (_, i) => `r${i}\n\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n> <F${i}>\n${i}\n\n> <F${i}>\nagain\n\n$$$$\n`).join('');
  it('is opened without every record looking at every item', () => {
    const set = vi.spyOn(Map.prototype, 'set');
    let calls = 0;
    try { readSdf(sdf(400), 'S'); calls = set.mock.calls.length; } finally { set.mockRestore(); }
    // (400 records of 800 columns are 320,000 looks)
    expect(calls).toBeLessThan(100_000);
    const s = readSdf(sdf(3), 'S').book.sheets[0];
    expect([1, 2, 3].map((r) => [2, 3, 4, 5, 6, 7].map((c) => String(s.cell(r, c)?.input ?? '')).join('|'))).toEqual(['0|again||||', '||1|again||', '||||2|again']);
  });
});

/** The quick controls beside one figure, its changes made as the app makes them. */
function mount(put: (doc: Doc) => number) {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  let id = 0;
  doc.edit('Put', () => { id = put(doc); });
  const step = (label: string, fn: () => void, onto?: object) => (onto ? doc.amend(label, fn, onto) : doc.edit(label, fn));
  const pane = new DiagramPane({
    doc: () => doc, shown: () => true, selected: () => id, screenRect: (r) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
    edit: () => {}, editDiagramStructure: () => {}, restyleNewman: () => {}, restyleDiagram: () => {},
    restyleEnergy: (t, patch, onto) => step('Energy', () => { putEnergy(doc, plainMeasure(doc), { ...doc.shapes.get(t)!.energy!, ...patch }, { x: 100, y: 100 }, t); }, onto),
    restylePlate: (t, patch, onto) => step('Plate', () => { putPlate(doc, POINTS, { ...doc.shapes.get(t)!.plate!, ...patch }, { x: 100, y: 100 }, t); }, onto),
  });
  pane.refresh();
  const field = (name: string) => document.querySelector<HTMLInputElement>(`[data-dp-field="${name}"]`);
  const pick = (name: string, value: string) => { const el = field(name)!; el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); pane.refresh(); };
  return { doc, id, pane, pick, field };
}
const energy = (...gs: (number | null)[]): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 280, h: 180, paths: [{ name: '', color: '#000000', points: gs.map((g, i) => ({ label: 'ABC'[i], g })) }] });
const levels = (...gs: (number | null)[]) => { const m = mount((d) => putEnergy(d, plainMeasure(d), energy(...gs), { x: 100, y: 100 })); return { ...m, now: () => m.doc.shapes.get(m.id)!.energy!.paths[0].points.map((p) => p.g) }; };

describe('the only species with an energy', () => {
  it('can’t be removed, which would leave nothing drawn, and the others can', () => {
    const { pane, now, pick } = levels(5, null, null);
    const remove = () => [...pane.el.querySelectorAll<HTMLButtonElement>('[data-dp-act="remove-species"]')];
    expect(remove().map((b) => b.disabled)).toEqual([true, false, false]);
    expect(remove()[0].title).toBe('A diagram needs at least one energy');
    remove()[0].disabled = false;
    remove()[0].click();
    expect(now()).toEqual([5, null, null]);
    pick('en-val-1', '7');
    expect(remove().map((b) => b.disabled)).toEqual([false, false, false]);
    remove()[0].click();
    expect(now()).toEqual([7, null]);
  });
});

describe('typed energies in another unit and back', () => {
  it('are as they were typed', () => {
    const typed = [0.01, 12.3456, -7.25];
    const { pane, pick, now } = levels(...typed);
    pane.el.querySelector<HTMLButtonElement>('.dp-gear')!.click();
    pick('unit', 'eV');
    // 1 eV = 23.0605 kcal/mol (CODATA 2018: 96.485 kJ/mol, 4.184 kJ a kcal)
    now().forEach((g, i) => expect(g! * 23.0605).toBeCloseTo(typed[i], 2));
    expect(now()[0]).toBeGreaterThan(0);
    pick('unit', 'kcal/mol');
    expect(now()).toEqual(typed);
    pick('en-val-1', '12.346');
    for (const u of ['kJ/mol', 'eV', 'kJ/mol', 'kcal/mol']) pick('unit', u);
    expect(now()).toEqual([0.01, 12.346, -7.25]);
    for (const unit of ['eV', 'kJ/mol', 'kcal/mol']) for (const g of ['12.3', '-99.9', '100', '0.34399', '-18.0179', '-19.2131', '-0.02']) {
      pick('unit', unit);
      pick('en-val-1', g);
      for (const u of ['eV', 'kJ/mol', 'kcal/mol', 'eV', unit]) pick('unit', u);
      expect(now()[1], `${g} ${unit}`).toBeCloseTo(Number(g), 6);
    }
  });
});

describe('an energy typed with a point at its end', () => {
  it('is taken when the box is left', () => {
    const { field, now } = levels(0, 5, 1);
    const box = field('en-val-1')!;
    box.value = '12.';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(now()[1]).toBe(5);
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(now()[1]).toBe(12);
    box.value = '1.2.';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(now()[1]).toBe(12);
  });
});

describe('π Below σ for two atoms whose orbitals don’t mix', () => {
  const plate = (left: string, right: string) => { const p = newPlate('mo', ACS_1996.bondLength); p.mo = fromAtoms(left, right)!; return p; };
  it('isn’t offered or shown as on, for LiF, and is for CO', async () => {
    const box = async (left: string, right: string) => {
      document.body.replaceChildren();
      void askMo(plate(left, right), ACS_1996.bondLength);
      await settle();
      const b = document.querySelector<HTMLInputElement>('dialog input[name=mixing]')!;
      return [b.disabled, b.checked];
    };
    expect(await box('Li', 'F')).toEqual([true, false]);
    expect(await box('C', 'O')).toEqual([false, true]);
    document.body.replaceChildren();
    const pane = (left: string, right: string) => { const { field } = mount((d) => putPlate(d, POINTS, plate(left, right), { x: 100, y: 100 })); document.querySelector<HTMLButtonElement>('.dp-gear')?.click(); return !!field('mixing'); };
    expect(pane('Li', 'F')).toBe(false);
    document.body.replaceChildren();
    expect(pane('C', 'O')).toBe(true);
    // (and in the Style panel)
    const inPanel = (left: string, right: string) => {
      document.body.replaceChildren();
      const doc = new Doc(ACS_1996), section = document.createElement('section'), body = document.createElement('div');
      section.append(body);
      document.body.append(section);
      let id = 0;
      doc.edit('Add', () => { id = putPlate(doc, POINTS, plate(left, right), { x: 100, y: 100 }); });
      const p = new StylePanel(section, body, doc, () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) }) as never, () => {});
      p.refresh();
      expect(section.textContent).toContain('Two Atoms');
      return section.textContent!.includes('π Below σ');
    };
    expect(inPanel('Li', 'F')).toBe(false);
    expect(inPanel('C', 'O')).toBe(true);
  });
});

describe('an angle cleared in 3-D Rotation', () => {
  it('turns nothing', async () => {
    const set = vi.fn(() => 0);
    const got = openTurn3d({ prepare: async () => ({ notes: [], set, keep: () => {}, cancel: () => {} }), side: () => 'right' } as never, 'flat');
    await settle();
    const box = document.querySelector<HTMLInputElement>('#turn3d-y')!;
    for (const v of ['60', '']) { box.value = v; box.dispatchEvent(new Event('input')); }
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).toMatchObject({ x: 0, y: 0, z: 0 });
    expect(set).toHaveBeenLastCalledWith(0, 0, 0);
  });
});

describe('two tab stops less than 0.01 in apart', () => {
  it('are two stops', async () => {
    const got = editTabStops([{ pos: 72, kind: 'left' }]);
    const box = document.querySelector<HTMLInputElement>('.tabs-pos input')!;
    box.value = '72.25 pt';
    document.querySelector<HTMLInputElement>('input[name=kind][value=right]')!.checked = true;
    document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).toEqual([{ pos: 72, kind: 'left' }, { pos: 72.25, kind: 'right' }]);
    document.body.replaceChildren();
    const other = editTabStops([{ pos: 72.25, kind: 'left' }]);
    document.querySelector<HTMLInputElement>('.tabs-pos input')!.value = '72 pt';
    document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await other)?.map((s) => s.pos)).toEqual([72, 72.25]);
  });
});

describe('a rotated picture cropped by a number', () => {
  it('keeps what still shows where it was', () => {
    const s = { id: 1, kind: 'picture', x1: 0, y1: 0, x2: 200, y2: 100, rot: 30 } as unknown as Shape;
    /** Where a place of the whole picture (fractions across and down) is on the page. */
    const at = (p: Shape, u: number, v: number) => {
      const c = p.crop ?? { l: 0, t: 0, r: 0, b: 0 }, w = (p.x2 - p.x1) / (1 - c.l - c.r), h = (p.y2 - p.y1) / (1 - c.t - c.b);
      return turnAbout({ x: p.x1 + (u - c.l) * w, y: p.y1 + (v - c.t) * h }, { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 }, 30);
    };
    const cut = { ...s, ...cropTo(s, { l: 0.4, t: 0.2, r: 0, b: 0 }) } as Shape, back = { ...cut, ...cropTo(cut, { l: 0, t: 0, r: 0, b: 0 }) } as Shape;
    for (const p of [cut, back]) {
      const was = at(s, 0.7, 0.5), is = at(p, 0.7, 0.5);
      expect(is.x).toBeCloseTo(was.x, 6);
      expect(is.y).toBeCloseTo(was.y, 6);
    }
  });
});

describe('a vector picture in the journal check', () => {
  it('isn’t said to have too few dots', () => {
    const im = { kind: 'image', src: 'data:image/svg+xml;base64,PHN2Zy8+', x: 0, y: 0, w: 144, h: 72, px: { w: 144, h: 72 } } as Extract<Item, { kind: 'image' }>;
    expect(pictureDpi(im, 1)).toBeNull();
    expect(pictureDpi({ ...im, src: 'data:image/png;base64,' }, 1)).toBeCloseTo(72, 5);
    // (one that is only a wrapping for a photo is)
    expect(pictureDpi({ ...im, src: `data:image/svg+xml;base64,${btoa('<svg><image href="data:image/png;base64,AA"/></svg>')}` }, 1)).toBeCloseTo(72, 5);
  });
});

describe('what is sorted by place, as it was', () => {
  it('a row grows for the cells merged down that end in it', () => {
    const t = emptyTable(3, 2, 10);
    t.rows[0][0] = { runs: [{ text: 'one two three four five six seven eight nine ten eleven twelve' }], rowSpan: 2 } as never;
    const lay = layoutTable(t, 10, (s) => s.length * 5);
    const plain = layoutTable(emptyTable(3, 2, 10), 10, (s) => s.length * 5);
    expect(lay.ys[1]).toBe(plain.ys[1]);
    expect(lay.ys[2]).toBeGreaterThan(plain.ys[2]);
    expect(lay.ys[3] - lay.ys[2]).toBeCloseTo(plain.ys[3] - plain.ys[2], 6);
  });
  it('words find the fill they are on, wherever on the page', () => {
    const fills: InkFill[] = [], texts: InkText[] = [];
    for (let i = 0; i < 500; i++) { fills.push({ order: 2 * i, ink: 'black', x1: 0, y1: 20 * i, x2: 50, y2: 20 * i + 20 }); texts.push({ order: 2 * i + 1, white: i % 2 === 0, x1: 5, y1: 20 * i + 4, x2: 40, y2: 20 * i + 16 }); }
    const got = inkFixes(fills, texts);
    expect([...got.whiten].sort((a, b) => a - b)).toEqual(texts.flatMap((t, i) => (t.white ? [] : [i])));
    expect(got.blacken.size).toBe(0);
  });
});
