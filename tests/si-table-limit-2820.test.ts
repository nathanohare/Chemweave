// A shared SI project's tables that only their rows and columns name: put together, they can be far larger than the files (coordinators #2820).
import { describe, expect, it } from 'vitest';
import { allowTables, type Change } from '../src/si/merge/engine';
import { addEntry, HistoryError, mergeChecked, openHistory } from '../src/si/merge/history';
import { HISTORY_FILE } from '../src/si/merge/items';
import { readChangeFile, writeChangeFile } from '../src/si/share/change-file';
import { fixture } from './si-merge-fixture';
import { dec, enc, Person, reopen } from './si-merge-helpers';

const TABLE = 's-c1aa3466:tables/t-1ece4eb2.json#/rows';
const keys = (kind: 'r' | 'c', n: number, after: string | null = kind === 'r' ? '1' : '[\n  "center"\n]\n'): Change[] => Array.from({ length: n }, (_, i) => ({ key: `${TABLE}@${kind}/new${i}`, after, over: [] }));
const add = (p: Person, changes: Change[]) => addEntry(p.h.state, p.me, { changes });
const team = () => ['a', 'b', 's'].map((who) => new Person(who, fixture()));

describe('tables far larger than what is said of them', () => {
  it('are not put together from one person\'s rows and another\'s columns', () => {
    const [a, b, s] = team();
    add(a, keys('r', 2000)); add(b, keys('c', 2000));
    s.h = mergeChecked(s.h, a.h, s.blobs);
    const before = s.h.state.entries.length;
    expect(() => mergeChecked(s.h, b.h, s.blobs)).toThrow(/too large/);
    // (nothing of it is taken: the project stays as it was)
    expect(s.h.state.entries).toHaveLength(before);
    expect(s.h.state.items.size).toBeGreaterThan(0);
  });
  it('nor opened from a project\'s own history', () => {
    const [a] = team();
    add(a, keys('r', 2000));
    const files = reopen(a), history = JSON.parse(dec(files.get(HISTORY_FILE)));
    expect(openHistory(files).history.state.entries).toHaveLength(1);
    history.entries[0].changes.push(...keys('c', 2000));
    expect(() => openHistory(new Map(files).set(HISTORY_FILE, enc(JSON.stringify(history))))).toThrow(HistoryError);
  });
  it('but a table that the project\'s own files spell out is saved and opened, however many blank cells it has', () => {
    const [a] = team(), it0 = a.h.state.items.get(TABLE)!;
    add(a, [...keys('r', 1100), ...keys('c', 1000)]);
    expect(() => a.h.state.view('a').grid(TABLE)).toThrow(/too large/);
    // (a long text is no table's cells)
    allowTables(a.h.state, new Map([[TABLE, { ...it0, value: JSON.stringify({ rows: [['x'.repeat(4_000_000)]] }) }]]));
    expect(() => a.h.state.view('a').grid(TABLE)).toThrow(/too large/);
    allowTables(a.h.state, new Map([[TABLE, { ...it0, value: JSON.stringify({ rows: Array.from({ length: 1100 }, () => Array(1000).fill('')) }) }]]));
    expect(a.h.state.view('a').grid(TABLE).rows.length).toBeGreaterThanOrEqual(1100);
  }, 20_000);
  it('and cells that were deleted again do not hide it', () => {
    const [a] = team(), cells = (after: string | null): Change[] => Array.from({ length: 200_000 }, (_, i) => ({ key: `${TABLE}@x/new${Math.floor(i / 1000)}/new${i % 1000}`, after, over: [] }));
    add(a, [...keys('r', 1100), ...keys('c', 1000), ...cells('[\n  {\n    "text": "1"\n  }\n]\n')]);
    expect(() => a.h.state.view('a').grid(TABLE)).not.toThrow();
    add(a, cells(null));
    expect(() => a.h.state.view('a').grid(TABLE)).toThrow(/too large/);
  }, 30_000);
  it('a change file whose rows were taken out again is read', () => {
    const entry = (n: number, changes: Change[]) => ({ id: `a.${n}`, who: 'a', n, saw: {}, by: '', at: '', changes });
    const file = (...entries: unknown[]) => readChangeFile(writeChangeFile({ history: 'h', by: '', computer: '', start: '', done: new Map(), entries } as never));
    const made = entry(1, [...keys('r', 12_000), ...keys('c', 100)]);
    expect(file(made)).toBe('damaged');
    expect(file(made, entry(2, keys('r', 6000, null)))).toMatchObject({ history: 'h' });
  });
});
