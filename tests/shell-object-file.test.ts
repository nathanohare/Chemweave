// Opened embedded object files: the watch for their saves ends with the document's tab, and an
// SVG file (which can hold scripts) is asked about like a program.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOK_LIMIT_MS, SAFE_OBJECT_FILE, TEXT_OBJECT_FILE, WATCH_EVERY_MS, downloadObjectFile, watchObjectFile } from '../src/ui/watch-object-file';

describe('an embedded file downloaded in a browser', () => {
  it('is saved, and named in the message, without characters that show nothing or turn the name around', async () => {
    const write = vi.fn(async () => {});
    expect(await downloadObjectFile('report\u202Egpj\u200B.exe', write)).toMatch(/^reportgpj\.exe was downloaded: /);
    expect(write).toHaveBeenCalledWith('reportgpj.exe', 'exe');
    // (an ordinary name stays, spaces and other scripts included)
    await downloadObjectFile('Größe 1 表.xlsx', write);
    expect(write).toHaveBeenLastCalledWith('Größe 1 表.xlsx', 'xlsx');
    await downloadObjectFile('notes.txt.', write);
    expect(write).toHaveBeenLastCalledWith('notes.txt', 'txt');
  });
});

describe('which embedded files open without asking', () => {
  it('documents, spreadsheets and pictures that cannot run anything do', () => {
    for (const n of ['a.docx', 'Table.XLSX', 'p.png', 'x.jpeg', 'x.cdxml', 'x.pdf']) expect(SAFE_OBJECT_FILE.test(n), n).toBe(true);
  });
  it('an SVG picture does not: it can hold scripts', () => {
    expect(SAFE_OBJECT_FILE.test('scheme.svg')).toBe(false);
    expect(SAFE_OBJECT_FILE.test('SCHEME.SVG')).toBe(false);
  });
});

describe('the watch for saves of an opened object file', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A file whose stamp can be moved on, and what each look and read did. */
  function setup() {
    const st = { stamp: 's1', alive: true, looks: 0, changed: [] as Uint8Array[] };
    const stop = watchObjectFile({
      stamp: async () => { st.looks++; return st.stamp; },
      read: async () => new Uint8Array([1, 2, 3]),
      changed: (b) => st.changed.push(b),
      alive: () => st.alive,
    }, 's1');
    return { st, stop };
  }
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS); };

  it('hands over a save once the file has stopped changing', async () => {
    const { st } = setup();
    await tick(2);
    expect(st.changed).toHaveLength(0);
    st.stamp = 's2';
    await tick(1); // seen once: the program may still be writing
    expect(st.changed).toHaveLength(0);
    await tick(1);
    expect(st.changed).toHaveLength(1);
  });

  it('a look that never ends is given up after a while, and saves are seen again', async () => {
    let looks = 0;
    let late = (_: string) => {};
    const changed: number[] = [];
    const stop = watchObjectFile({
      // (the first look: the share has stopped answering)
      stamp: () => (++looks === 1 ? new Promise((r) => { late = r; }) : Promise.resolve('s2')),
      read: async () => new Uint8Array([1]), changed: (b) => changed.push(b.length), alive: () => true,
    }, 's1');
    await tick(3);
    expect(looks).toBe(1);
    await vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS + 3 * WATCH_EVERY_MS);
    expect(changed).toEqual([1]);
    // (its answer, come after all, changes nothing)
    late('s0');
    await tick(3);
    expect(changed).toEqual([1]);
    stop();
  });

  it('stops looking once the tab is closed', async () => {
    const { st } = setup();
    await tick(2);
    const looks = st.looks;
    expect(looks).toBeGreaterThan(0);
    st.alive = false;
    await tick(1);
    st.stamp = 's3';
    await tick(5);
    expect(st.looks).toBe(looks);
    expect(st.changed).toHaveLength(0);
    // and no timer is left running
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not hand over a save that finished after the tab was closed', async () => {
    const st = { alive: true, changed: 0 };
    let release!: () => void;
    watchObjectFile({
      stamp: async () => 's2',
      read: () => new Promise<Uint8Array>((r) => { release = () => r(new Uint8Array([9])); }),
      changed: () => { st.changed++; },
      alive: () => st.alive,
    }, 's1');
    await tick(2);
    st.alive = false;
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(st.changed).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends by itself after a working day', async () => {
    const { st } = setup();
    await vi.advanceTimersByTimeAsync(10 * 3600e3 + 5000);
    expect(vi.getTimerCount()).toBe(0);
    expect(st.looks).toBeGreaterThan(100);
  });

  it('hands over a text file emptied in its editor, but not an empty file of another kind', async () => {
    expect(TEXT_OBJECT_FILE.test('Notes.txt') && TEXT_OBJECT_FILE.test('data.CSV')).toBe(true);
    expect(TEXT_OBJECT_FILE.test('Report.docx') || TEXT_OBJECT_FILE.test('p.png')).toBe(false);
    const got: Record<string, number[]> = {};
    for (const name of ['Notes.txt', 'Report.docx']) {
      got[name] = [];
      watchObjectFile({
        stamp: async () => 's2',
        read: async () => new Uint8Array(0),
        changed: (b) => got[name].push(b.length),
        alive: () => true,
        emptyOk: TEXT_OBJECT_FILE.test(name),
      }, 's1');
    }
    await tick(3);
    expect(got['Notes.txt']).toEqual([0]);
    expect(got['Report.docx']).toEqual([]);
  });
});
