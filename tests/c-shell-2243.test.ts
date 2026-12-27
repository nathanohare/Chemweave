// @vitest-environment jsdom
//
// The lock file of an open SI project, printing a file with very many large shapes, and NMR reports written in less common
// ways. (no source needed: every report is made here, and the shifts expected are the numbers written in it)

import { describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'read_binary_file') { const b = disk.get(args.path); if (!b) throw new Error('not found'); return b.slice().buffer; }
    if (cmd === 'write_lock_file') { if (disk.has(args.path)) throw new Error('there already'); disk.set(args.path, new TextEncoder().encode(args.contents)); return undefined; }
    if (cmd === 'remove_lock_file') { disk.delete(args.path); return undefined; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(args.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    throw new Error('unexpected ' + cmd);
  },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { lockPath, lockText } from '../src/keep/shared';
import { pagesToPrint, printLimitNote, usedPages } from '../src/page-grid';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peaks, solventOf } from '../src/si/nmr';
import type { Tab, Workspace } from '../src/workspace';

describe('The lock file of an open SI project', () => {
  const PATH = '/w/a.chemsi', LOCK = lockPath(PATH);
  const open = async (readOnly = false, isShared = false) => {
    disk.clear();
    document.body.replaceChildren();
    const tab = { id: 1, name: 'a.chemsi', mode: 'si', si: { readOnly, isShared }, ref: { kind: 'path', path: PATH } } as unknown as Tab;
    const tabs = [tab], prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
    const keeper = new Keeper({ ws: { tabs, fileTabs: [] } as unknown as Workspace, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    // (a look at the locks now, not after the half minute between two)
    const look = async () => { const k = keeper as unknown as { lastLocks: number; tick(): Promise<void> }; k.lastLocks = 0; await k.tick(); };
    return { keeper, tab, look };
  };
  const theirs = () => new TextEncoder().encode(lockText({ user: 'jdoe', host: 'LAB-PC' }, 'another-session'));
  const text = () => new TextDecoder().decode(disk.get(LOCK));
  it('is written again after another person\'s took its place and went', async () => {
    const { keeper, tab, look } = await open();
    await keeper.lockFor(tab, PATH);
    disk.set(LOCK, theirs());
    await look();
    expect(text()).toContain('jdoe');
    expect(document.body.textContent).toContain('a.chemsi is open elsewhere');
    disk.delete(LOCK);
    await look();
    expect(disk.has(LOCK)).toBe(true);
    expect(text()).not.toContain('jdoe');
    expect(document.body.textContent).not.toContain('is open elsewhere');
  });
  it('of the old name goes when the project is saved under another while it is written', async () => {
    const { keeper, tab } = await open();
    const writing = keeper.lockFor(tab, PATH);
    tab.ref = { kind: 'path', path: '/w/b.chemsi' };
    await Promise.all([writing, keeper.lockFor(tab, '/w/b.chemsi')]);
    expect([...disk.keys()]).toEqual([lockPath('/w/b.chemsi')]);
    keeper.dropped(tab);
    await vi.waitFor(() => expect(disk.size).toBe(0));
  });
  it('is not written for a project several people work on at once', async () => {
    const { keeper, tab, look } = await open(false, true);
    await look();
    expect(disk.size).toBe(0);
    disk.set(LOCK, theirs());
    await look();
    expect(document.body.textContent).not.toContain('is open elsewhere');
    // (shared while its lock is being written: it goes again)
    disk.clear();
    tab.si!.isShared = false;
    await look();
    expect(disk.has(LOCK)).toBe(true);
    keeper.dropped(tab);
    await vi.waitFor(() => expect(disk.size).toBe(0));
  });
  it('is not written for a project open read-only', async () => {
    const { look } = await open(true);
    await look();
    expect(disk.size).toBe(0);
  });
});

describe('Printing without blank pages', () => {
  const setup = { w: 1, h: 1 } as never;
  it('takes a moment with very many large shapes over each other', () => {
    const n = 60000, side = 2e5;
    const used = usedPages(setup, Array.from({ length: n }, (_, i) => ({ x1: i + 0.1, y1: i + 0.1, x2: i + side - 0.1, y2: i + side - 0.1 })));
    const grid = { c0: 0, c1: 1e6, r0: 0, r1: 1e6 }, from = performance.now();
    expect(pagesToPrint(grid, used, true)).toHaveLength(10000);
    // (n squares, each one page further right and down than the last, cover the first and 2 × side − 1 pages more for each other one)
    expect(printLimitNote(grid, used, true)).toContain((side * side + (n - 1) * (2 * side - 1)).toLocaleString('en-US'));
    // (every shape gone through for each other one took minutes)
    expect(performance.now() - from).toBeLessThan(6000);
  }, 60000);
  it('lists each page in use once, in reading order', () => {
    const boxes = [[0, 0, 120, 100], [60, 50, 130, 110], [300, 10, 3, 2], [100, 60, 2, 2]].map(([x, y, w, h]) => ({ x1: x + 0.1, y1: y + 0.1, x2: x + w - 0.1, y2: y + h - 0.1 }));
    const want: { c: number; r: number }[] = [];
    for (let r = 0; r < 200; r++) for (let c = 0; c < 400; c++) if (boxes.some((b) => c + 1 > b.x1 && c < b.x2 && r + 1 > b.y1 && r < b.y2)) want.push({ c, r });
    const used = usedPages(setup, boxes), grid = { c0: 0, c1: 399, r0: 0, r1: 199 };
    expect(pagesToPrint(grid, used, true)).toEqual(want.slice(0, 10000));
    expect(printLimitNote(grid, used, true)).toContain(want.length.toLocaleString('en-US'));
  });
});

const checked = (t: string) => parsePeakLists(t).flatMap((l) => l.peaks.map((p) => p.value));
const inSi = (t: string) => peaks(t).map((p) => p.shift);

describe('An NMR report', () => {
  it('with its shifts in a bracket before the frequency\'s is read by Check NMR Data', () => {
    expect(checked('13C NMR (δ 25.6) (101 MHz, CDCl3)')).toEqual([25.6]);
    expect(checked('13C NMR (δ 171.4, 60.5) (101 MHz, CDCl3)')).toEqual([171.4, 60.5]);
    expect(checked('1H NMR (δ 7.26 (s, 1H)) (400 MHz, CDCl3)')).toEqual([7.26]);
    // (conditions after it are no list)
    for (const end of [', 25 °C', '; 16 scans', ', see Figure S3']) expect(checked(`13C NMR (δ 25.6) (101 MHz, CDCl3)${end}`), end).toEqual([25.6]);
    // (nor is another's shift, or a formula's number)
    for (const other of ['lit. δ 14.0', 'referenced to CDCl3, δ 77.16', 'δ, CDCl3 77.0']) expect(checked(`13C NMR (${other}) (101 MHz, CDCl3)`), other).toEqual([]);
    // (a list after the header is the one read, as before)
    expect(checked('13C NMR (δ, ppm) (101 MHz, CDCl3) 171.4, 60.5')).toEqual([171.4, 60.5]);
  });
  it('with a lock beside a mixture and no frequency has the mixture\'s solvent in Check NMR Data', () => {
    for (const h of ['C₆D₆ lock, 90% H₂O / 10% D₂O', 'C6D6 lock, 90% H2O / 10% D2O', 'C6D6 lock, H2O/D2O 9:1', '90% H2O / 10% D2O, C6D6 lock']) {
      expect(parsePeakLists(`13C NMR (${h}) δ 171.4, 60.5`)[0].solvent, h).toBe('D2O');
      expect(solventOf(`13C NMR (${h}) δ 171.4, 60.5`), h).toBe('D2O');
    }
  });
  it('with the pH after its shifts has no shift from it', () => {
    for (const end of [', pH 7.4', '. pH 7.4', '; pD = 7.4', ', pH 7', ', pH 7.4 (phosphate buffer)', ', pH of ca. 7.4', ', pH 7.4 ± 0.1', ', pH 7,4']) {
      expect(inSi(`31P NMR (162 MHz, D2O) δ 2.1${end}`), end).toEqual([2.1]);
      expect(inSi(`13C NMR (101 MHz, D2O) δ 171.4, 60.5${end}`), end).toEqual([171.4, 60.5]);
      expect(checked(`13C NMR (101 MHz, D2O) δ 171.4, 60.5${end}`), end).toEqual([171.4, 60.5]);
    }
  });
  it('with a proton\'s label pH beside oH and mH keeps its shift', () => {
    for (const end of [', pH 7.4 (phosphate buffer)', ', pKa 4.8 (lit.)', ', pD 7.4 (buffer)']) expect(checked(`1H NMR (400 MHz, D2O) δ 3.60 (s, 3H), 2.10 (s, 3H)${end}`), end).toEqual([3.6, 2.1]);
    expect(inSi('1H NMR (400 MHz, CDCl3) δ oH 7.45, mH 7.20, pH 7.05')).toEqual([7.45, 7.2, 7.05]);
    expect(inSi('1H NMR (400 MHz, CDCl3) δ pH 7.05, mH 7.20, oH 7.45')).toEqual([7.05, 7.2, 7.45]);
    // (labels in another sentence say nothing of it)
    expect(inSi('1H NMR (400 MHz, D2O) δ oH 7.45, mH 7.20. pH 7.4')).toEqual([7.45, 7.2]);
    // (alone, with its own peak)
    expect(inSi('1H NMR (400 MHz, CDCl3) δ pH 7.20 (t, J = 7.4 Hz, 1H), 2.10 (s, 3H)')).toEqual([7.2, 2.1]);
    // (an acidity after them is still none)
    for (const end of [', pKa 4.8', ', pD 7.4', ', pH 7.4 (phosphate buffer)', ', pH of 7.4']) expect(inSi(`1H NMR (400 MHz, D2O) δ oH 7.45, mH 7.20${end}`), end).toEqual([7.45, 7.2]);
  });
  it('that goes on with a compound\'s name and whole numbers keeps the first of them', () => {
    expect(inSi('13C NMR (101 MHz, CDCl3) δ 171.4, 60.5. Product 28, 21, 14')).toEqual([171.4, 60.5, 28, 21, 14]);
    expect(inSi('13C NMR (101 MHz, CDCl3) δ 171.4, 60.5. Product 28, 21, 14.')).toEqual([171.4, 60.5, 28, 21, 14]);
    // (a compound's number is still none)
    expect(inSi('13C NMR (101 MHz, CDCl3) δ 171.4, 60.5. Product 28')).toEqual([171.4, 60.5]);
    expect(inSi('13C NMR (101 MHz, CDCl3) δ 171.4, 60.5. Entry 12, 5, 3')).not.toContain(12);
    expect(inSi('13C NMR (101 MHz, CDCl3) δ 171.4, 60.5. See compounds 28, 21')).toEqual([171.4, 60.5]);
  });
});
