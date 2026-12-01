// @vitest-environment jsdom
//
// Three high-severity bugs found by outside reviewers:
//   #915  a timed last slide in Presenter View recursed until the stack overflowed (hold(false)
//         went idle, the idle went past the end, the end set the blank screen, which let go of the hold);
//   #914  a Get Data query refresh still reading its source wrote into whichever workbook was
//         showing when the read came back (query ids repeat from file to file);
//   #917  ClPPh2, ClNH2 and ClOH were read with the later groups bonded to the Cl, not to the P, N or O.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------- the slide show (playback.ts)

const noopCtx = new Proxy({}, { get: () => () => undefined, set: () => true });
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h);
    return { x: (w - p.size.w * k) / 2, y: (h - p.size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
  drawKeyTitle: () => undefined,
}));

// ---------------------------------------------------------------- Get Data (sheet-query-ui.ts)

const files = vi.hoisted(() => ({ next: [] as { name: string; bytes: Uint8Array }[] }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  openBytesDialog: async () => {
    const f = files.next.shift();
    return f ? { name: f.name, bytes: f.bytes, ref: { kind: 'none' } } : null;
  },
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Workbook } from '../src/sheet/workbook';
import { SheetQueries } from '../src/ui/sheet-query-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { queryTable } from '../src/sheet/query-sheet';
import { labelGraph, type MiniGraph } from '../src/chem/labels';
import { readSpecies } from '../src/chem/species';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

beforeEach(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => noopCtx;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  ToolWindow.open?.close();
  document.body.replaceChildren();
  files.next = [];
});

describe('#915: a timed last slide in Presenter View', () => {
  it('going past the end when its time is up lets go of the hold once, and does not recurse', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.go(0);
    d.slides[0].transition = { kind: 'none', dur: 0, advanceAfter: 1 };
    const p = new Player(document.createElement('canvas'), d);
    p.resize(960, 540, 1);
    let past = 0;
    // what Presenter View does at the end of the show: the End of Show screen, which lets go of the hold
    p.onPastEnd = () => {
      if (++past > 20) throw new Error('onPastEnd called again and again');
      p.hold(false);
    };
    p.show(0);
    vi.advanceTimersByTime(1500);
    expect(past).toBe(1);
  });

  it('a click past the end of a timed last slide, after its time is up, does the same', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.go(0);
    d.slides[0].transition = { kind: 'none', dur: 0, advanceAfter: 1 };
    const p = new Player(document.createElement('canvas'), d);
    p.resize(960, 540, 1);
    let past = 0;
    p.onPastEnd = () => {
      if (++past > 20) throw new Error('onPastEnd called again and again');
      p.hold(false);
    };
    // the time runs out under a Black Screen (held): nothing goes on by itself
    p.show(0);
    p.hold(true);
    vi.advanceTimersByTime(1500);
    expect(past).toBe(0);
    // the screen is let go of: the show goes past the end, once
    p.hold(false);
    expect(past).toBe(1);
  });
});

// ---------------------------------------------------------------- #914

const wait = (ms = 0) => new Promise<void>((r) => { vi.useRealTimers(); setTimeout(r, ms); });
const bytesOf = (text: string) => new TextEncoder().encode(text);
const lastDialog = () => [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;
const submit = async (d: HTMLElement) => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await wait(10); };

const CSV_A = 'Entry,Yield\n1,10\n2,20\n';
const CSV_A_GROWN = 'Entry,Yield\n1,11\n2,21\n3,31\n';
const CSV_B = 'Run,Mass\n1,5\n2,6\n';

/** A view that shows whichever workbook `view.wb` is set to (as switching tabs does). */
function twoBooks() {
  const a = new Workbook(['Sheet1']);
  const b = new Workbook(['Sheet1']);
  a.build(() => {});
  b.build(() => {});
  const view = {
    wb: a,
    get sheet() { return view.wb.sheets[0]; },
    get sel() { const active = { r: 0, c: 0 }; return { range: { r1: 0, c1: 0, r2: 0, c2: 0 }, active }; },
    editing: null, commitEdit() {}, goSheet() {}, select() {}, selectCell() {}, refresh() {}, focus() {},
    place: () => undefined,
  };
  const flash = vi.fn();
  const ui = new SheetQueries({ view: view as never, flash });
  return { a, b, view, ui };
}

async function loadCsv(ui: SheetQueries, name: string, text: string): Promise<void> {
  files.next.push({ name, bytes: bytesOf(text) });
  await ui.fromText();
  await submit(ToolWindow.open!.d);
}

/** The values of a query's table in a workbook, with a few rows below it. */
function tableValues(wb: Workbook): unknown[][] {
  const q = wb.queries[0];
  const place = queryTable(wb, q)!;
  const r = place.table.range;
  const out: unknown[][] = [];
  for (let row = r.r1; row <= r.r2 + 2; row++) {
    const line: unknown[] = [];
    for (let col = r.c1; col <= r.c2; col++) line.push(place.sheet.value(row, col));
    out.push(line);
  }
  return out;
}

/** Two workbooks whose queries share an id (as two saved files can), a.csv in the first and b.csv in the second. */
async function sameIdBooks() {
  const t = twoBooks();
  t.view.wb = t.a;
  await loadCsv(t.ui, 'a.csv', CSV_A);
  t.view.wb = t.b;
  await loadCsv(t.ui, 'b.csv', CSV_B);
  const id = t.a.queries[0].id;
  t.b.edit('same id', () => t.b.setQueries(t.b.queries.map((q) => ({ ...q, id }))));
  // a newer copy of a.csv is what a refresh of the first one reads
  files.next.push({ name: 'a.csv', bytes: bytesOf(CSV_A_GROWN) });
  t.view.wb = t.a;
  await t.ui.fromText();
  ToolWindow.open?.close();
  return t;
}

describe('#914: a refresh still reading when another workbook is shown', () => {
  it('Refresh writes nothing into the other workbook, and says it did not refresh', async () => {
    const { a, b, view, ui } = await sameIdBooks();
    expect(b.queries[0].id).toBe(a.queries[0].id);
    const before = JSON.stringify(tableValues(b));
    const edits = b.edits;
    const queries = JSON.stringify(b.queries);
    view.wb = a;
    const done = ui.refresh(a.queries[0]);
    // the person goes to the other workbook while the source is being read
    view.wb = b;
    const said = await done;
    expect(JSON.stringify(tableValues(b))).toBe(before);
    expect(b.edits).toBe(edits);
    expect(JSON.stringify(b.queries)).toBe(queries);
    expect(said).toContain('not refreshed');
  });

  it('Refresh All reads for the workbook it started in, and writes only there', async () => {
    const { a, b, view, ui } = await sameIdBooks();
    const before = JSON.stringify(tableValues(b));
    view.wb = a;
    const read = ui.readQueries();
    view.wb = b;
    const got = await read;
    a.edit('Refresh All', () => { got.write(); });
    expect(JSON.stringify(tableValues(b))).toBe(before);
    // (the first workbook's table grew to the three rows of the newer file)
    expect(tableValues(a).slice(0, 4)).toEqual([['Entry', 'Yield'], [1, 11], [2, 21], [3, 31]]);
  });
});

describe('#914: the other questions Get Data asks, with another workbook shown meanwhile', () => {
  it('Delete in Queries & Connections deletes nothing from the workbook showing after the question', async () => {
    const { a, b, view, ui } = await sameIdBooks();
    view.wb = a;
    ui.queriesPane();
    const del = [...ToolWindow.open!.d.querySelectorAll('button')].find((x) => x.textContent === 'Delete')!;
    del.click();
    await wait(5);
    // the person goes to the other workbook while "Delete query?" is open, then says Delete
    view.wb = b;
    await submit(lastDialog());
    expect(b.queries.length).toBe(1);
    expect(a.queries.length).toBe(1);
  });

  it('a file read for the first workbook starts no query in the one showing when it is read', async () => {
    const { a, b, view, ui } = await sameIdBooks();
    view.wb = a;
    files.next.push({ name: 'c.csv', bytes: bytesOf(CSV_B) });
    const start = ui.fromText();
    view.wb = b;
    await start;
    expect(ToolWindow.open).toBeNull();
  });
});

// ---------------------------------------------------------------- #917

/** What an atom is bonded to: element numbers, with its hydrogens counted in (written or as atoms). */
function around(g: MiniGraph, i: number): number[] {
  const out: number[] = [];
  for (const b of g.bonds) {
    if (b.a === i) out.push(g.atoms[b.b].z);
    else if (b.b === i) out.push(g.atoms[b.a].z);
  }
  for (let h = 0; h < (g.atoms[i].hCount ?? 0); h++) out.push(1);
  return out.sort((x, y) => x - y);
}
const find = (g: MiniGraph, z: number): number[] => g.atoms.map((a, i) => (a.z === z ? i : -1)).filter((i) => i >= 0);

describe('#917: a single halogen before a donor atom (Cl then P, N or O)', () => {
  // Textbook structures: chlorodiphenylphosphine Ph2PCl, chloramine NH2Cl, hypochlorous acid HOCl,
  // dichlorine monoxide Cl2O and chlorodimethylphosphine Me2PCl have the halogen and the groups all
  // on the one P, N or O (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.: chapter 11, Nitrogen; chapter 12, Phosphorus; chapter 17, The Halogens, on their oxides and oxoacids).
  const readers: [string, (label: string) => MiniGraph | null][] = [
    ['labelGraph (no bond to the structure)', (l) => labelGraph(l, 0)],
    ['readSpecies', (l) => readSpecies(l, { fragments: true })?.graph ?? null],
  ];
  for (const [how, read] of readers) {
    describe(how, () => {
      it('ClPPh2: P bonded to Cl and two phenyl carbons; Cl bonded only to P', () => {
        const g = read('ClPPh2')!;
        const [p] = find(g, 15), [cl] = find(g, 17);
        expect(around(g, p)).toEqual([6, 6, 17]);
        expect(around(g, cl)).toEqual([15]);
        expect(g.atoms.length).toBe(14);
      });
      it('ClNH2: N bonded to Cl and two H; Cl bonded only to N', () => {
        const g = read('ClNH2')!;
        const [n] = find(g, 7), [cl] = find(g, 17);
        expect(around(g, n)).toEqual([1, 1, 17]);
        expect(around(g, cl)).toEqual([7]);
      });
      it('ClOH: O bonded to Cl and one H; Cl bonded only to O', () => {
        const g = read('ClOH')!;
        const [o] = find(g, 8), [cl] = find(g, 17);
        expect(around(g, o)).toEqual([1, 17]);
        expect(around(g, cl)).toEqual([8]);
      });
      it('ClPMe2: P bonded to Cl and two methyl carbons', () => {
        const g = read('ClPMe2')!;
        const [p] = find(g, 15), [cl] = find(g, 17);
        expect(around(g, p)).toEqual([6, 6, 17]);
        expect(around(g, cl)).toEqual([15]);
      });
      it('ClOCl: O bonded to both Cl, and the Cl not to each other', () => {
        const g = read('ClOCl')!;
        const [o] = find(g, 8);
        expect(around(g, o)).toEqual([17, 17]);
        for (const cl of find(g, 17)) expect(around(g, cl)).toEqual([8]);
      });
    });
  }

  it('the way round the label is written does not change it (Ph2PCl, NH2Cl, HOCl)', () => {
    const p = labelGraph('Ph2PCl', 0)!;
    expect(around(p, find(p, 15)[0])).toEqual([6, 6, 17]);
    const n = labelGraph('NH2Cl', 0)!;
    expect(around(n, find(n, 7)[0])).toEqual([1, 1, 17]);
    const o = labelGraph('HOCl', 0)!;
    expect(around(o, find(o, 8)[0])).toEqual([1, 17]);
  });

  it('a halogen that is a link in the chain stays one (FClO3, perchloryl fluoride: O3 on the Cl)', () => {
    // Greenwood and Earnshaw, 2nd ed., chapter 17 (The Halogens), on the oxides, oxoacids and oxide fluorides of chlorine: FClO3 has Cl bonded to F and three O
    const g = labelGraph('FClO3', 0)!;
    const [cl] = find(g, 17);
    expect(around(g, cl)).toEqual([8, 8, 8, 9]);
  });
});

describe('#917: the same halogen in the middle of a label written for a structure (one bond out)', () => {
  // N-chloro-N-methyl, bromochloromethyl and chlorophenyl-P groups: the halogen has one bond, so the
  // next group is on the N, C or P (a halogen in a compound is bonded to one atom: Greenwood and Earnshaw, 2nd ed., chapter 17, The Halogens, on the halides).
  it('NClMe: the methyl is on the N, not the Cl', () => {
    const g = labelGraph('NClMe', 1)!;
    const [cl] = find(g, 17);
    expect(around(g, cl)).toEqual([7]);
    expect(around(g, find(g, 7)[0])).toEqual([6, 17]);
  });
  it('CHClBr: the Cl and the Br both on the C', () => {
    const g = labelGraph('CHClBr', 1)!;
    expect(around(g, find(g, 17)[0])).toEqual([6]);
    expect(around(g, find(g, 35)[0])).toEqual([6]);
  });
  it('OClO3 still has its three oxygens on the Cl (perchlorate)', () => {
    const g = labelGraph('OClO3', 1)!;
    expect(around(g, find(g, 17)[0])).toEqual([8, 8, 8, 8]);
  });
  // A Cl before an O hangs off the atom before it, unless that atom is an O (OClO3): the O after
  // it is then on that atom too, not on the Cl (no Cl=O).
  it('CH2ClOH is chloromethanol: C bonded to Cl and O; the Cl bonded to the C only', () => {
    // IUPAC Blue Book 2013, P-63 (hydroxy compounds): ClCH2-OH is chloromethanol
    const g = labelGraph('CH2ClOH', 0)!;
    const [c] = find(g, 6);
    expect(around(g, c)).toEqual([1, 1, 8, 17]);
    expect(around(g, find(g, 17)[0])).toEqual([6]);
    expect(around(g, find(g, 8)[0])).toEqual([1, 6]);
  });
  it('CH2ClOMe is chloromethyl methyl ether: the CH2 bonded to Cl and O, the O to two C', () => {
    // IUPAC Blue Book 2013, P-63 (ethers): ClCH2-O-CH3
    const g = labelGraph('CH2ClOMe', 0)!;
    // (the methyl's hydrogens are implicit: it shows only its bond to the O)
    expect(find(g, 6).map((i) => around(g, i)).sort()).toEqual([[1, 1, 8, 17], [8]]);
    expect(around(g, find(g, 17)[0])).toEqual([6]);
    expect(around(g, find(g, 8)[0])).toEqual([6, 6]);
  });
});
