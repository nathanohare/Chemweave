// Ways two or three ordinary edits lost or misplaced something, each found from the outside of the
// merge engine, with the program's own commands: what anyone typed is in the shared project, or
// waits in a change that is open.

import { describe, expect, it, vi } from 'vitest';
import { ALL_FIELDS } from '../src/si/fields';
import { MemoryFolder } from '../src/si/folder';
import { lostIn } from '../src/si/merge/check';
import type { Conflict } from '../src/si/merge/engine';
import { addEntry, HistoryError, historyFiles, mergeChecked, openHistory, restore, stateAt, withoutHistory } from '../src/si/merge/history';
import { undoing } from '../src/si/merge/record';
import { filesOf, HISTORY_FILE, type Files } from '../src/si/merge/items';
import { SiProject } from '../src/si/project';
import { fixture } from './si-merge-fixture';
import { C, C2, clone, dec, enc, inApp, Person, S, shared, trash } from './si-merge-helpers';

// (each puts copies together dozens of times: 2 to 5 seconds, more on a busy machine)
vi.setConfig({ testTimeout: 30_000 });

const TEXT = 's-c1aa3466', T = 't-1ece4eb2', TABLE = `tables/${T}.json`;
const opened = async (files: Files): Promise<{ s: SiProject; folder: MemoryFolder }> => { const folder = new MemoryFolder(); folder.files = new Map(withoutHistory(files)); return { s: await SiProject.open(folder), folder }; };
/** Do something in the program, and save. */
async function app(p: Person, f: (s: SiProject) => Promise<unknown>): Promise<void> { const { s, folder } = await opened(p.files); await f(s); p.files = new Map(folder.files); p.save(); }
const team = (base: Files, ...who: string[]): Person[] => who.map((w) => new Person(w, base));
/** In the shared project, or in a change that is open. */
function isKept(s: Person, word: string): boolean {
  const said = (c: Conflict): boolean => JSON.stringify(c).includes(word) || [...c.accept, ...c.reject].some(([k, e]) => !!e && !!s.h.state.version(k, e)?.value?.includes(word));
  return [...shared(s)].some(([, b]) => dec(b).includes(word)) || s.open.some(said);
}
const kept = (s: Person, ...words: string[]): void => expect(words.filter((w) => !isKept(s, w))).toEqual([]);
/** Everyone's work put together in some order, and given back to all. */
function sync(s: Person, order: Person[]): void { s.get(...order); for (const p of order) p.get(s); }
const both = <X>(a: X, b: X): X[][] => [[a, b], [b, a]];

const cells = (...rows: string[][]) => rows.map((r) => r.map((text) => ({ text })));
const tableOf = (files: Files): string[][] => JSON.parse(dec([...files].find(([k]) => k.endsWith(`/${TABLE}`))![1])).rows.map((r: any[]) => r.map((c) => c?.text ?? ''));
/** Changed by a program that knows nothing of what its rows and columns are called; `typed`: in cells of the table, in Chemweave. */
const table = (p: Person, f: (o: any) => void): Person => p.json(p.path(TEXT, TABLE), f);
const typed = (p: Person, f: (o: any) => void): Person => p.json(p.path(TEXT, TABLE), inApp(f));
const withTable = (columns: string[], ...rows: string[][]): Files => table(new Person('x', fixture()), (o) => { o.columns = columns; o.header_rows = 1; o.rows = cells(...rows); }).files;

describe('a value stays under its heading', () => {
  const start = withTable(['left', 'right', 'right'], ['Substrate', 'Yield', 'Temp'], ['Benz', '', '']);
  const COLS = ['left', 'right', 'right', 'right'];
  /** `typed` is under `head`, or waits. */
  const under = (files: Files, change: (o: any) => void, at: number, head: string): void => {
    for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      table(a, change).save(); table(b, (o) => { o.rows[1][at].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      const t = tableOf(shared(s)), r = t.findIndex((x) => x.includes('TYPED')), i = r < 0 ? -1 : t[r].indexOf('TYPED');
      if (i < 0) expect([s.open.length > 0, isKept(s, 'TYPED')]).toEqual([true, true]); else expect(t.map((x) => x[i].toLowerCase()).some((x) => x.includes(head.toLowerCase()))).toBe(true);
    }
  };
  it('when the columns were pasted in another order, with a new one', () => {
    for (const row of [['Benz', '', '', ''], ['Benz', '65', '80', '2']]) for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) under(start, (o) => { o.columns = COLS; o.rows = cells(['Substrate', 'Temp', 'Yield', 'Time'], row); }, at, head);
  });
  it('when two columns changed places', () => {
    for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) under(start, (o) => { o.rows = cells(['Substrate', 'Temp', 'Yield'], ['Benz', '', '']); }, at, head);
  });
  it('when one was taken out and another put in', () => {
    under(start, (o) => { o.rows = cells(['Substrate', 'Temp', 'Time'], ['Benz', '', '']); }, 2, 'Temp');
  });
  it('when an empty column was put in', () => {
    const two = withTable(['left', 'left'], ['H1', 'H2'], ['r', '']);
    for (const head of ['', 'New']) under(two, (o) => { o.columns.splice(1, 0, 'center'); o.rows = cells(['H1', head, 'H2'], ['r', '', '']); }, 1, 'H2');
  });
  it('when two empty columns changed places and both headings were written anew', () => {
    const two = withTable(['left', 'right', 'right'], ['Substrate', 'Yield', 'Temp'], ['Benz', '', '']);
    for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) under(two, (o) => { o.rows = cells(['Substrate', 'T (C)', 'Yield (%)'], ['Benz', '', '']); }, at, head);
  });
  it('when an empty column was replaced by another', () => {
    for (const x of ['', '2 h']) under(start, (o) => { o.rows = cells(['Substrate', 'Yield', 'Time'], ['Benz', '', x]); }, 2, 'Temp');
  });
  it('under the same headings in capitals, reworded, or below a title', () => {
    const now = (o: any, title: boolean, ...head: string[]): void => { o.rows = cells(...(title ? [['Table 1', '', '']] : []), head, ['Benz', '', '']); };
    for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) for (const row of [['SUBSTRATE', 'TEMP', 'YIELD'], ['Substrate', 'Temp (°C)', 'Yield (%)'], ['Substrate', 'Temperature', 'Isolated yield']]) for (const title of [false, true]) under(start, (o) => now(o, title, ...row), at, head);
  });
  // (two heading rows: two yields, one of each method)
  const methods = (() => { const p = new Person('x', withTable(['left', 'right', 'right', 'right', 'right'], ['Substrate', 'Method A', '', 'Method B', ''], ['', 'Yield', 'ee', 'Yield', 'ee'], ['Benz', '', '', '', ''])); return table(p, (o) => { o.header_rows = 2; for (const c of [1, 3]) { o.rows[0][c].colspan = 2; o.rows[0][c + 1] = null; } }).files; })();
  it('with two heading rows, when the methods changed places', () => {
    for (const [at, from] of [[1, 'Method A'], [2, 'Method A'], [3, 'Method B'], [4, 'Method B']] as const) for (const first of [0, 1]) {
      const [a, b, s] = team(methods, 'a', 'b', 's');
      table(a, (o) => { o.rows[0][1].text = 'Method B'; o.rows[0][3].text = 'Method A'; }).save(); table(b, (o) => { o.rows[2][at].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      const t = tableOf(shared(s)), i = t[2].indexOf('TYPED');
      if (i < 0) { expect([s.open.length > 0, isKept(s, 'TYPED')]).toEqual([true, true]); continue; }
      expect([t[0][i] || t[0][i - 1], t[1][i]]).toEqual([from, at % 2 ? 'Yield' : 'ee']);
    }
  });
  it('and headings said twice, joined or not there stay the columns they were', () => {
    const twice = withTable(['left', 'right', 'right'], ['Substrate', 'Yield', 'Yield'], ['Benz', '', '']), none = withTable(['left', 'right', 'right'], ['', '', ''], ['Benz', '', '']);
    for (const [files, row] of [[twice, 1], [none, 1], [methods, 2]] as const) for (const [k, f] of [(o: any) => { o.rows[row][1].text = '80'; }, (o: any) => { o.rows[row][0].text = 'Benzene'; }, (o: any) => { o.rows.push(cells(o.rows[0].map(() => 'x'))[0]); }].entries()) for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's'), n = tableOf(files)[0].length;
      table(a, f).save(); table(b, (o) => { o.rows[row][2].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      // (another name in the row: that is another row, and what was typed waits with the one there was)
      if (k === 1) expect(s.open.length).toBeGreaterThan(0); else expect([s.open, tableOf(shared(s))[0].length, tableOf(shared(s))[row][2]]).toEqual([[], n, 'TYPED']);
      kept(s, 'TYPED');
    }
  });
  it('an empty column that gets its heading stays the same column', () => {
    const none = withTable(['left', 'right'], ['Substrate', ''], ['Benz', '']);
    const [a, b, s] = team(none, 'a', 'b', 's');
    table(a, (o) => { o.rows[0][1].text = 'Yield'; }).save(); table(b, (o) => { o.rows[1][1].text = 'TYPED'; }).save();
    sync(s, [a, b]);
    expect([tableOf(shared(s)), s.open.length]).toEqual([[['Substrate', 'Yield'], ['Benz', 'TYPED']], 0]);
  });
  it('one whose heading alone was changed is the one it was; with anything else changed too it is another, and what was typed in it waits', () => {
    const full = withTable(['left', 'right', 'right'], ['Substrate', 'Yield', 'Temp'], ['Benz', '', ''], ['Tolu', '65', '']);
    for (const is of ['Yield (%)', 'yield', 'Conversion']) for (const more of [false, true]) for (const first of [0, 1]) {
      const [a, b, s] = team(full, 'a', 'b', 's');
      table(a, (o) => { o.rows[0][1].text = is; if (more) o.rows[2][2].text = '80'; }).save(); table(b, (o) => { o.rows[1][1].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      kept(s, 'TYPED');
      // (under a heading that says another thing: whether it belongs there is asked)
      if (!more) { expect([tableOf(shared(s))[1], s.open.map((c) => c.kind)]).toEqual([['Benz', 'TYPED', ''], is === 'Conversion' ? ['check'] : []]); continue; }
      expect(s.open.length).toBeGreaterThan(0);
      expect(tableOf(shared(s)).slice(1).some((r) => r[tableOf(shared(s))[0].indexOf(is)] === 'TYPED')).toBe(false);
    }
  });
});

describe('a value stays with its row', () => {
  const HEAD = ['Substrate', 'Time', 'Yield'], NUMBERED = ['Entry', 'Substrate', 'Yield'];
  const start = (head: string[], ...rows: string[][]): Files => withTable(head.map(() => 'left'), head, ...rows);
  /** Someone puts in `rows` while a colleague types in the last column of one: it is still in the row that says `who`, or waits, which says whose it is. */
  const stays = (files: Files, head: string[], rows: string[][], at: number, who: string, columns = head.length): void => {
    for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      table(a, (o) => { o.columns = Array.from({ length: columns }, () => 'left'); o.rows = cells(head, ...rows); }).save();
      table(b, (o) => { o.rows[at].at(-1).text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      const row = tableOf(shared(s)).find((r) => r.includes('TYPED')), asked = s.open.map((c) => `${c.base} ${c.other}`).filter((x) => x.includes('TYPED'));
      if (row?.includes(who)) continue;
      expect(asked.length > 0 && asked.every((x) => x.includes(`"${who}"`))).toBe(true);
      // (never in a row that says another one)
      if (row) expect([rows.flat().filter((t) => t && row.includes(t))]).toEqual([[]]);
    }
  };
  const three = start(HEAD, ['Toluene', '', ''], ['Benzene', '', ''], ['Xylene', '', '']);
  const NAMES = ['Toluene', 'Benzene', 'Xylene'];
  it('when the table was pasted sorted, with a new column', () => {
    NAMES.forEach((who, i) => stays(three, ['Substrate', 'Time', 'Temp', 'Yield'], [['Benzene', '1', '20', ''], ['Toluene', '2', '30', ''], ['Xylene', '3', '40', '']], i + 1, who, 4));
  });
  it('when the rows were turned round and the others’ cells filled in', () => {
    NAMES.forEach((who, i) => stays(three, HEAD, [['Xylene', '1', ''], ['Toluene', '2', ''], ['Benzene', '3', '']], i + 1, who));
  });
  it('when other compounds were put in their place', () => {
    NAMES.forEach((who, i) => stays(three, HEAD, [['Furan', '1', ''], ['Pyrrole', '2', ''], ['Thiophene', '3', '']], i + 1, who));
  });
  it('when the rows are numbered, and only what is in them was sorted', () => {
    const files = start(NUMBERED, ['1', 'Toluene', ''], ['2', 'Benzene', ''], ['3', 'Xylene', '']);
    NAMES.forEach((who, i) => stays(files, NUMBERED, [['1', 'Benzene', ''], ['2', 'Toluene', ''], ['3', 'Xylene', '']], i + 1, who));
    NAMES.forEach((who, i) => stays(files, NUMBERED, [['1', 'Furan', ''], ['2', 'Pyrrole', ''], ['3', 'Thiophene', '']], i + 1, who));
  });
  it('and a row filled in, put in between or put elsewhere asks nothing; one with a cell typed over is another row', () => {
    const files = start(HEAD, ['Tolune', '1', ''], ['Benzene', '1', ''], ['', '', '']);
    for (const [k, f] of [(o: any) => { o.rows[1][0].text = 'Toluene'; }, (o: any) => { o.rows[1][1].text = '2'; }, (o: any) => { o.rows[3] = cells(['Xylene', '3', ''])[0]; }, (o: any) => { o.rows.splice(2, 0, cells(['Xylene', '3', ''])[0]); }, (o: any) => { o.rows.splice(1, 2, o.rows[2], o.rows[1]); }].entries()) for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      table(a, f).save(); table(b, (o) => { o.rows[1][2].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      expect(s.open.map((c) => c.kind)).toEqual(k > 1 ? [] : ['part']);
      const at = tableOf(shared(s)).find((r) => r.includes('TYPED'));
      if (k > 1 || first) expect(at).toEqual(['Tolune', '1', 'TYPED']); else expect([at, isKept(s, 'TYPED')]).toEqual([undefined, true]);
    }
  });
  it('when it is known by numbers, which are no numbering', () => {
    const time = ['Time (h)', 'Solvent', 'Yield'], files = start(time, ['1', 'THF', ''], ['2', 'THF', ''], ['3', 'THF', '']);
    ['1', '2', '3'].forEach((who, i) => { for (const now of [['0.5', '1', '2', '3'], ['1', '1.5', '2', '3'], ['3', '2', '1'], ['2', '3']]) stays(files, time, now.map((x) => [x, 'THF', '']), i + 1, who); });
    const names = ['Compound', 'Yield'], few = start(names, ['1', ''], ['2', ''], ['3', '']);
    ['1', '2', '3'].forEach((who, i) => { for (const now of [['3', '2', '1'], ['2', '1', '3'], ['4', '5', '6']]) stays(few, names, now.map((x) => [x, '']), i + 1, who); });
  }, 30_000);
  it('when another compound has a value of its own, by chance', () => {
    const files = start(HEAD, ['Toluene', '20', ''], ['Benzene', '30', '']);
    ['Toluene', 'Benzene'].forEach((who, i) => { for (const now of [[['Furan', '20', ''], ['Pyrrole', '45', '']], [['Furan', '30', ''], ['Pyrrole', '20', '']], [['Furan', '45', ''], ['Pyrrole', '30', ''], ['Benzene', '20', '']]]) stays(files, HEAD, now, i + 1, who); });
  });
  it('when other compounds were put there, all in the same solvent', () => {
    const head = ['Substrate', 'Solvent', 'Temp', 'Yield'], files = start(head, ...NAMES.map((x) => [x, 'THF', '25', '']));
    NAMES.forEach((who, i) => { for (const now of [['Furan', 'Pyrrole', 'Thiophene'], ['Furan', 'Benzene', 'Thiophene'], ['Benzene', 'Furan', 'Toluene']]) stays(files, head, now.map((x) => [x, 'THF', '25', '']), i + 1, who); });
  });
  it('when other compounds have a word of its name', () => {
    const files = start(HEAD, ['Ethyl acetate', '', ''], ['Benzoic acid', '', ''], ['Methyl benzoate', '', '']);
    ['Ethyl acetate', 'Benzoic acid', 'Methyl benzoate'].forEach((who, i) => stays(files, HEAD, [['Butyl acetate', '', ''], ['Acetic acid', '', ''], ['Ethyl benzoate', '', '']], i + 1, who));
  });
  it('when two names were exchanged and all else was left', () => {
    const head = ['Substrate', 'Time', 'Temp', 'Yield'], files = start(head, ['Toluene', '1', '20', ''], ['Benzene', '2', '30', '']);
    ['Toluene', 'Benzene'].forEach((who, i) => stays(files, head, [['Benzene', '1', '20', ''], ['Toluene', '2', '30', '']], i + 1, who));
  });
  it('when the table was sorted and the names’ heading reworded in one', () => {
    NAMES.forEach((who, i) => { for (const word of ['Compound', 'Substrate (1)', 'SUBSTRATE']) stays(three, [word, 'Time', 'Yield'], [['Xylene', '', ''], ['Toluene', '', ''], ['Benzene', '', '']], i + 1, who); });
  });
  it('when what only the first column says was put in the second', () => {
    ['Toluene', 'Benzene'].forEach((who, i) => stays(start(HEAD, ['Toluene', '', ''], ['Benzene', '', '']), HEAD, [['', 'Toluene', ''], ['', 'Benzene', '']], i + 1, who));
  });
  it('of two who put other compounds there all are kept, each in a row of its own, and two who sort it alike have it once', () => {
    const files = start(NUMBERED, ['1', 'Toluene', ''], ['2', 'Benzene', '']);
    for (const alike of [true, false]) for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's'), sorted = [['1', 'Benzene', '5'], ['2', 'Toluene', '6']];
      table(a, (o) => { o.rows = cells(NUMBERED, ...(alike ? sorted : [['1', 'Furan', ''], ['2', 'Pyrrole', '']])); }).save();
      table(b, (o) => { o.rows = cells(NUMBERED, ...(alike ? sorted : [['1', 'Indole', ''], ['2', 'Quinoline', '']])); }).save();
      sync(s, both(a, b)[first]);
      expect([tableOf(shared(s)).length, s.open.length]).toEqual([alike ? 3 : 5, 0]);
      if (!alike) kept(s, 'Furan', 'Pyrrole', 'Indole', 'Quinoline');
    }
  });
  it('when two columns’ values were exchanged under their headings, it stays under its heading', () => {
    // (each cell of the last row is read by itself: one that is blank under others could be read as they are)
    const files = start(['Run', 'Yield', 'Conversion'], ['1', '50', '90'], ['2', '55', '95'], ['3', '60', '99'], ['4', '70', '80'], ['5', '', '']);
    for (const at of [4, 5]) for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      table(a, (o) => { for (const r of o.rows.slice(1, 4)) [r[1], r[2]] = [r[2], r[1]]; }).save(); typed(b, (o) => { o.rows[at][1].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      expect([tableOf(shared(s))[at], tableOf(shared(s))[1], s.open]).toEqual([[String(at), 'TYPED', at === 4 ? '80' : ''], ['1', '90', '50'], []]);
    }
  });
  it('when a name written once, above the rows it is of, is another now', () => {
    const files = start(HEAD, ['Toluene', '1', ''], ['', '2', ''], ['Benzene', '3', '']);
    for (const first of [0, 1]) for (const joined of [false, true]) {
      const base = joined ? table(new Person('x', files), (o) => { o.rows[1][0].rowspan = 2; o.rows[2][0] = null; }).files : files;
      const [a, b, s] = team(base, 'a', 'b', 's');
      table(a, (o) => { o.rows[1][0].text = 'Xylene'; }).save(); typed(b, (o) => { o.rows[2][2].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      kept(s, 'TYPED');
      const t = tableOf(shared(s)), at = t.findIndex((r) => r.includes('TYPED'));
      expect([s.open.some((c) => /Toluene.*TYPED/.test(`${c.base} ${c.other}`)), at < 0 ? '' : t.slice(0, at + 1).findLast((r) => r[0])![0]]).toEqual([true, at < 0 ? '' : 'Toluene']);
    }
  });
});

it('a row or column whose deletion was taken back can be kept, with what was typed in it since', () => {
  const files = withTable(['left', 'left'], ['Substrate', 'Yield'], ['Toluene', '50'], ['Benzene', '60']);
  for (const what of ['row', 'column']) for (const first of [0, 1]) for (const choice of ['accept', 'reject'] as const) {
    const [a, b, s] = team(files, 'a', 'b', 's');
    const drop = (o: any): void => { if (what === 'row') o.rows.splice(1, 1); else { o.columns.pop(); for (const r of o.rows) r.pop(); } };
    table(a, drop).save();
    const { stuck: _, ...u } = undoing(a.h.state, 'a', a.h.state.entries.at(-1)!); addEntry(a.h.state, a.me, u); a.show();
    typed(a, (o) => { o.rows[1][1].text = 'TYPED'; }).save();
    table(b, drop).save();
    sync(s, both(a, b)[first]);
    expect(s.open.length).toBeGreaterThan(0);
    for (const c of s.open) if (c.id.endsWith('|deleted') && c.other !== 'x') { const keep = JSON.stringify(c.other ?? '').includes('TYPED') ? 'accept' : 'reject'; s.decide(c, choice === 'reject' ? keep : keep === 'accept' ? 'reject' : 'accept'); }
    expect(s.open).toEqual([]);
    expect(JSON.stringify(tableOf(shared(s))).includes('TYPED')).toBe(choice === 'reject');
    expect(lostIn(s.h.state)).toEqual([]);
  }
});

describe('comments', () => {
  type On = 'flag' | 'note' | 'section' | 'resolved';
  const start = async (on: On): Promise<{ files: Files; anchor: string }> => {
    const p = new Person('x', fixture());
    let anchor = '';
    await app(p, async (s) => {
      if (on === 'note') anchor = await s.addFlagNote({ compound: C, field: 'yield' }, 'BEFORE', false);
      else if (on === 'section') anchor = await s.addFlagNote({ section: TEXT }, 'BEFORE', false);
      else { await s.setFlag(s.compound(C), 'yield', true, 'BEFORE'); anchor = s.allFlags()[0].anchor; if (on === 'resolved') await s.resolveFlag(anchor, true); }
    });
    return { files: p.files, anchor };
  };
  for (const on of ['flag', 'note', 'section', 'resolved'] as const) it(`the first answer to one that someone deletes waits (${on})`, async () => {
    const { files, anchor } = await start(on);
    for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.replyToFlag(anchor, 'ANSWER'));
      sync(s, both(a, b)[first]);
      const seen = (await opened(shared(s))).s.allFlags().some((f) => f.thread.replies.some((r) => r.text === 'ANSWER'));
      expect([seen, s.open.length]).toEqual([true, 1]);
    }
  });
  it('one deleted with no answer from anyone is gone', async () => {
    const { files, anchor } = await start('flag');
    const [a, b, s] = team(files, 'a', 'b', 's');
    await app(a, (p) => p.deleteFlag(anchor)); b.compound(C, (o) => { o.values.yield = { percent: '12' }; }).save();
    sync(s, [a, b]);
    expect([(await opened(shared(s))).s.allFlags().length, s.open.length]).toEqual([0, 0]);
  });
  it('opened again by one, with the other’s text of it waiting', async () => {
    const { files, anchor } = await start('flag');
    for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      for (const [p, w] of [[a, 'AAA'], [b, 'BBB']] as const) await app(p, async (x) => { await x.editFlagNote(anchor, null, w); await x.resolveFlag(anchor, true); });
      sync(s, both(a, b)[first]);
      await app([a, b][who], (x) => x.resolveFlag(anchor, false));
      sync(s, [[a, b][who], [b, a][who]]);
      kept(s, 'AAA', 'BBB');
    }
  });
  for (const on of ['compound', 'section'] as const) it(`on a ${on} that someone deletes`, async () => {
    for (const flag of [false, true]) for (const first of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, (p) => (on === 'compound' ? p.deleteCompound(C) : p.deleteSection('s-c1aa3466')));
      await app(b, (p) => p.addFlagNote(on === 'compound' ? { compound: C, field: 'yield' } : { section: 's-c1aa3466' }, 'COMMENT', flag));
      sync(s, both(a, b)[first]);
      kept(s, 'COMMENT');
      expect(s.open.length).toBe(1);
    }
  });
  it('an answer that two people change apart', async () => {
    const { files, anchor } = await start('flag');
    const p = new Person('x', files);
    await app(p, (x) => x.replyToFlag(anchor, 'ANSWER'));
    const [a, b, s] = team(p.files, 'a', 'b', 's');
    await app(a, (x) => x.editFlagNote(anchor, 0, 'AAA')); await app(b, (x) => x.editFlagNote(anchor, 0, 'BBB'));
    sync(s, [a, b]);
    kept(s, 'AAA', 'BBB');
    expect([(await opened(shared(s))).s.allFlags()[0].thread.replies.map((r) => r.text), s.open.length]).toEqual([['AAA'], 1]);
  });
});

it('one paragraph that two people each wrote anew as several is not both one after the other', async () => {
  const p = new Person('x', fixture());
  await app(p, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'The first way to do it.'));
  for (const first of [0, 1]) {
    const [a, b, s] = team(p.files, 'a', 'b', 's');
    await app(a, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'AAA Heat overnight.\nFilter the solid.'));
    await app(b, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'BBB Cool to zero.\nExtract the oil.'));
    sync(s, both(a, b)[first]);
    kept(s, 'AAA', 'BBB', 'Filter', 'Extract');
    expect(s.open.length).toBeGreaterThan(0);
  }
});

it('two ways to write one paragraph anew, in as many paragraphs, are never a mix of both without a question', () => {
  const x = new Person('x', fixture()), content = x.path(TEXT, 'content.txt');
  const marked = `!table{${T}} Caption`;
  for (const [was, one, two] of [['The old method.', 'Under nitrogen:\nAAA heat.', 'Under nitrogen:\nBBB cool.'], ['The old method.', '\nAAA heat.\nAAA filter.', '\nBBB cool.\nBBB wash.'], [marked, 'AAA whole new.', 'BBB something else.']]) for (const first of [0, 1]) {
    x.text(content, () => `Before\n${was}\nAfter`);
    const [a, b, s] = team(x.files, 'a', 'b', 's');
    a.text(content, (t) => t.replace(was, one)).save(); b.text(content, (t) => t.replace(was, two)).save();
    sync(s, both(a, b)[first]);
    expect(dec(shared(s).get(content))).toBe(`Before\n${first ? two : one}\nAfter`);
    const n = s.open.length;
    expect(n).toBeGreaterThan(0);
    // (the other's, once they are all accepted)
    while (s.open.length) s.decide(s.open[0], 'accept');
    expect(dec(shared(s).get(content))).toBe(`Before\n${first ? one : two}\nAfter`);
  }
});

describe('a reference two people added', () => {
  const DOI = '10.1000/dup';
  const add = (id: string, title: string) => (p: SiProject) => p.updateReference({ id, title, doi: DOI, type: 'article' } as never);
  const edit = (what: object) => (p: SiProject) => p.updateReference({ ...p.references.find((r) => r.doi === DOI)!, ...what });
  it('changed by one, with what the other said still waiting', async () => {
    for (const first of [0, 1]) for (const who of [0, 1]) for (const what of [{ note: 'NOTE' }, { title: 'NOTE' }]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, add('r-bbbb0002', 'BBB'));
      sync(s, both(a, b)[first]);
      expect(s.open.length).toBe(1);
      await app([a, b][who], edit(what)); sync(s, [[a, b][who], [b, a][who]]);
      kept(s, 'NOTE', who ? 'AAA' : 'BBB');
    }
  });
  it('deleted by one goes, but not what the other said of it that waits', async () => {
    const said = [{ field: 'BBB' }, { title: 'BBB' }].map((x) => ({ id: 'r-bbbb0002', title: 'AAA', doi: DOI, type: 'article', ...x }));
    for (const [i, ref] of said.entries()) for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, (p) => p.updateReference(ref as never));
      sync(s, both(a, b)[first]);
      const p = [a, b][who];
      await app(p, async (x) => { await x.deleteReference(x.references.find((r) => r.doi === DOI)!.id as string); });
      expect(p.h.state.entries.at(-1)!.exact).toBeUndefined();
      sync(s, [p, [b, a][who]]);
      expect([s.open.length, lostIn(s.h.state)]).toEqual([i, []]);
      if (i) kept(s, who ? 'AAA' : 'BBB'); else expect(dec(shared(s).get('references.json'))).not.toContain(DOI);
    }
  });
  it('decided, with a third one’s change to it still waiting', async () => {
    for (const choice of ['accept', 'reject'] as const) for (const first of [0, 1]) {
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, add('r-bbbb0002', 'BBB'));
      c.get(a); await app(c, edit({ title: 'CCC' })); await app(a, edit({ title: 'AA2' }));
      s.get(...(first ? [b, c, a] : [a, c, b]));
      const one = s.open.find((x) => x.accept.some((p) => p[2] !== undefined))!, others = s.open.filter((x) => x !== one), now = dec(shared(s).get('references.json'));
      // (what is shown, and what it says itself, is what this one is about)
      const words = ['CCC', 'AA2'].filter((w) => !now.includes(w) && !one.other!.includes(w) && others.some((x) => [...x.accept, ...x.reject].some(([k, e]) => !!e && !!s.h.state.version(k, e)?.value?.includes(w))));
      expect(words.length).toBe(1);
      s.decide(one, choice);
      kept(s, ...words);
    }
  });
});

it('what someone puts back by taking back their change, inside what a colleague deleted meanwhile, is asked about', () => {
  const files = withTable(['left', 'left', 'left'], ['H1', 'H2', 'H3'], ['Benzene', 'MINE', 'x'], ['Toluene', 'y', 'z']);
  const cut = { row: (o: any) => { o.rows.splice(1, 1); }, column: (o: any) => { o.columns.splice(1, 1); for (const r of o.rows) r.splice(1, 1); } };
  for (const kind of ['row', 'column'] as const) for (const knew of [true, false]) for (const first of [0, 1]) {
    const [a, b, s] = team(files, 'a', 'b', 's');
    typed(a, (o) => { o.rows[1][1].text = 'OTHER'; }).save();
    if (knew) sync(s, [a, b]);
    table(b, cut[kind]).save();
    const { stuck: _, ...u } = undoing(a.h.state, 'a', a.h.state.entries[0]); addEntry(a.h.state, a.me, u); a.show();
    sync(s, both(a, b)[first]);
    // (who had it before them as it is again took it out knowing it)
    expect([s.open.length, isKept(s, 'MINE')]).toEqual(knew ? [1, true] : [0, false]);
  }
});

it('a comment comes back with its flag, or not at all, when its compound was deleted since', () => {
  const FLAGS = 'chemweave-flags.json', ON = `c:${C}/yield`, uncomment = (p: Person): void => { p.compound(C, (o) => { delete o.flags.yield; }).json(FLAGS, (o) => { delete o.threads[ON]; }).save(); };
  for (const first of [0, 1]) {
    const x = new Person('x', fixture()).compound(C, (o) => { o.flags.yield = { comment: 'CHECK' }; });
    x.files.set(FLAGS, enc(`{"version": 1, "threads": {"${ON}": {"replies": [{"text": "ANSWER", "by": "x", "at": "1"}]}}, "notes": {}}\n`));
    const [a, c, s] = team(x.files, 'a', 'c', 's');
    uncomment(c); uncomment(a);
    const dir = c.path(C, 'compound.json').slice(0, -'compound.json'.length);
    for (const k of [...c.files.keys()]) if (k.startsWith(dir)) c.files.delete(k);
    c.save();
    const { stuck, ...u } = undoing(c.h.state, 'c', c.h.state.entries[0]); if (u.changes.length) addEntry(c.h.state, c.me, u); c.show();
    expect(stuck.length).toBeGreaterThan(0);
    sync(s, both(a, c)[first]);
    for (const p of [a, c, s]) {
      const f = shared(p), k = [...f.keys()].find((x) => x.startsWith('sections/') && x.includes(`/${C}_`) && x.endsWith('/compound.json'));
      expect([!!JSON.parse(dec(f.get(FLAGS))).threads[ON], !!(k && JSON.parse(dec(f.get(k))).flags?.yield)]).toEqual([false, false]);
    }
  }
});

it('who deletes the comments and then flags the field again has their flag, whatever others did', () => {
  const FLAGS = 'chemweave-flags.json', ON = `c:${C}/yield`;
  const x = new Person('x', fixture()).compound(C, (o) => { o.flags.yield = { comment: 'CHECK', by: 'x', at: '1' }; });
  x.files.set(FLAGS, enc(`{"version": 1, "threads": {"${ON}": {"replies": [{"text": "ANSWER", "by": "x", "at": "1"}]}}, "notes": {}}\n`));
  const uncomment = (p: Person): void => { p.compound(C, (o) => { delete o.flags.yield; }).json(FLAGS, (o) => { delete o.threads[ON]; }).save(); };
  const flag = (p: Person, comment: string): void => { p.compound(C, (o) => { o.flags.yield = { comment, by: p.who, at: comment }; }).save(); };
  const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's');
  uncomment(b); flag(a, 'A1'); flag(b, 'B1'); sync(s, [b]);
  uncomment(c); s.get(c); c.get(s);
  a.json(FLAGS, (o) => { o.threads[ON].resolved = { by: 'a', at: '2', flag: { comment: 'A1', by: 'a', at: 'A1' } }; }).compound(C, (o) => { delete o.flags.yield; }).save();
  s.get(a); flag(c, 'MINE');
  s.get(c); c.get(s);
  expect(JSON.parse(dec(c.files.get(c.path(C, 'compound.json')))).flags.yield.comment).toBe('MINE');
  kept(s, 'MINE', 'A1', 'ANSWER');
});

it('a deleted thread that waits for an answer nobody had seen shows its flag, also when two flagged the field', async () => {
  const FLAGS = 'chemweave-flags.json', ON = `c:${C}/yield`;
  const x = new Person('x', fixture()).compound(C, (o) => { o.flags.yield = { comment: 'CHECK', by: 'x', at: '1' }; });
  x.files.set(FLAGS, enc(`{"version": 1, "threads": {"${ON}": {"replies": [{"text": "ANSWER", "by": "x", "at": "1"}]}}, "notes": {}}\n`));
  for (const first of [0, 1]) {
    const [a, c, s] = team(x.files, 'a', 'c', 's');
    a.compound(C, (o) => { o.flags.yield.comment = 'THEIRS'; }).save(); c.compound(C, (o) => { o.flags.yield.comment = 'MINE'; }).save();
    s.get(...both(a, c)[first]); c.get(s);
    c.compound(C, (o) => { delete o.flags.yield; }).json(FLAGS, (o) => { delete o.threads[ON]; }).save();
    a.json(FLAGS, (o) => { o.threads[ON].replies.push({ text: 'LATER', by: 'a', at: '2' }); }).save();
    for (const l of both(a, c)) { const t = new Person('t', x.files); t.get(...l); expect((await opened(shared(t))).s.allFlags().flatMap((f) => f.thread.replies.map((r) => r.text))).toEqual(['ANSWER', 'LATER']); expect(JSON.parse(dec([...shared(t)].find(([k]) => k.includes(`/${C}_`) && k.endsWith('/compound.json'))![1])).flags.yield?.comment).toMatch(/THEIRS|MINE/); expect(t.open.length).toBeGreaterThan(0); }
  }
});

describe('references with one DOI', () => {
  const add = (id: string, title: string, doi: string) => (p: Person): Person => p.json('references.json', (o) => { o.push({ id, title, doi }); });
  const refs = (p: Person): any[] => JSON.parse(dec(shared(p).get('references.json')));
  const X = '10.1000/x', Y = '10.1000/y';
  it('one whose DOI was put right before anyone else had it is not one with another’s', () => {
    for (const first of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      add('r-aaaa0001', 'PAPERY', X)(a).save();
      a.json('references.json', (o) => { o.at(-1).doi = Y; }).save();
      add('r-aaaa0002', 'PAPERX', X)(a).save();
      add('r-bbbb0001', 'PAPERX', X)(b).save();
      sync(s, both(a, b)[first]);
      const has = (): string[] => refs(s).map((r) => `${r.title} ${r.doi}`).filter((t) => t.startsWith('PAPER')).sort();
      expect(has()).toEqual([`PAPERX ${X}`, `PAPERY ${Y}`]);
      restore(s.h, s.me, s.h.state.entries.findIndex((e) => e.id === 'a.3') + 1, s.blobs);
      expect(has()).toEqual([`PAPERX ${X}`, `PAPERY ${Y}`]);
      expect(lostIn(s.h.state)).toEqual([]);
    }
  });
  it('one whose DOI was put right stays apart from one that two others added and someone made one', () => {
    const doi = (id: string, to: object) => (p: Person): Person => p.json('references.json', (o) => { Object.assign(o.find((r: any) => r.id === id), to); });
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      add('r-aaaa0001', 'PAPERY', X)(a).save(); doi('r-aaaa0001', { doi: Y })(a).save();
      add('r-bbbb0002', 'PAPERX', X)(b).save(); add('r-cccc0003', 'PAPERX', X)(c).save();
      b.get(c); doi(JSON.parse(dec(b.files.get('references.json'))).at(-1).id, { year: '2001' })(b).save();
      sync(s, order.map((i) => [a, b, c][i]));
      expect(refs(s).filter((r) => r.title.startsWith('PAPER')).map((r) => `${r.title} ${r.doi} ${r.year ?? ''}`).sort()).toEqual([`PAPERX ${X} 2001`, `PAPERY ${Y} `]);
      expect([s.open, lostIn(s.h.state)]).toEqual([[], []]);
    }
  });
  it('two that are other papers stay two, whatever was decided about a third, or put right later', () => {
    const doi = (id: string, to: string) => (p: Person): Person => p.json('references.json', (o) => { o.find((r: any) => r.id === id).doi = to; });
    const has = (p: Person): string[] => refs(p).map((r) => `${r.title} ${r.doi}`).filter((t) => t.startsWith('PAPER')).sort();
    for (const first of [0, 1]) {
      // a's own second paper was written with the first one's DOI, put right, and later someone else adds that one; b and c had made two others one
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      add('r-aaaa0001', 'PAPERX', X)(a).save(); add('r-cccc0001', 'PAPERX', X)(c).save();
      sync(s, [a, c, b]);
      add('r-aaaa0002', 'PAPERY', X)(a).save(); doi('r-aaaa0002', Y)(a).save();
      add('r-bbbb0002', 'PAPERZ', '10.1000/z')(b).save();
      sync(s, both(a, b)[first]);
      expect(has(s)).toEqual([`PAPERX ${X}`, `PAPERY ${Y}`, 'PAPERZ 10.1000/z']);
      expect(lostIn(s.h.state)).toEqual([]);
    }
    for (const first of [0, 1]) {
      // two had it, and everyone saw them as one; someone who has only one of the two puts the DOI right
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      add('r-aaaa0001', 'PAPERX', X)(a).save(); add('r-bbbb0001', 'PAPERX', X)(b).save();
      c.get(a); s.get(...both(a, b)[first]);
      expect(has(s)).toEqual([`PAPERX ${X}`]);
      table(s, (o) => { o.rows[0][0].text = 'SEEN'; }).save();
      doi('r-aaaa0001', Y)(c).save();
      s.get(c);
      expect(has(s).length).toBe(1);
      expect(lostIn(s.h.state)).toEqual([]);
    }
  });
  it('added by three, changed by the third, who then takes another’s title, can still be put together', () => {
    for (const order of [0, 1]) for (const nth of [0, 1, 2]) for (const choice of ['accept', 'reject'] as const) for (const late of [true, false]) {
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      add('r-aaaa0001', 'TITLEA', X)(a).save(); add('r-bbbb0001', 'TITLEB', X)(b).save(); add('r-cccc0001', 'TITLEC', X)(c).save();
      c.get(...both(a, b)[order]);
      c.json('references.json', (o) => { o.find((r: any) => String(r.title).startsWith('TITLE')).title = 'EDITED'; }).save();
      if (late) c.json('references.json', (o) => { o.find((r: any) => r.title === 'EDITED').year = '1999'; }).save();
      if (c.open[nth]) c.decide(c.open[nth], choice);
      s.get(a, b, c);
      expect(lostIn(s.h.state)).toEqual([]);
      // (what they decided about may be gone, and nothing else)
      const about = JSON.stringify(c.h.state.entries.flatMap((e) => (e.decisions ?? []).flatMap((d) => [...d.was.accept, ...d.was.reject].map(([k, i, t]) => t ?? c.h.state.version(k, i ?? '')?.value))));
      kept(s, ...['TITLEA', 'TITLEB', 'EDITED'].filter((w) => !about.includes(w)));
    }
  }, 30_000);
});

describe('deciding one thing leaves the others open', () => {
  const toTrash = (p: Person, from: string): void => { p.files.set(`trash/t1/${T}.json`, p.files.get(from)!); p.files.delete(from); p.files.set('trash/t1/entry.json', enc('{}')); };
  it('a deleted table kept, whose caption two others changed', () => {
    const x = new Person('x', fixture()), content = x.path(TEXT, 'content.txt');
    x.text(content, () => `First line\n!table{${T}} Caption\nLast line`);
    for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) {
      const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      toTrash(a, a.path(TEXT, TABLE)); a.text(content, (t) => t.replace(`!table{${T}} Caption\n`, '')).save();
      b.text(content, (t) => t.replace('Caption', 'BBB')).save(); c.text(content, (t) => t.replace('Caption', 'CCC')).save();
      s.get(...order.map((w) => all[w]));
      s.decide(s.open.find((o) => o.id.endsWith('|deleted'))!, 'reject');
      kept(s, 'BBB', 'CCC');
    }
  });
  it('a deleted comment kept, whose text two others changed', async () => {
    const x = new Person('x', fixture());
    let anchor = '';
    await app(x, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; await p.replyToFlag(anchor, 'ANSWER'); });
    for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) {
      const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.editFlagNote(anchor, null, 'BBB')); await app(c, (p) => p.editFlagNote(anchor, null, 'CCC'));
      s.get(...order.map((w) => all[w]));
      s.decide(s.open.find((o) => o.id.endsWith('|deleted'))!, 'reject');
      kept(s, 'BBB', 'CCC');
    }
  });
  it('a row or column that one lets go, while a third one typed in it', () => {
    const files = withTable(['left', 'left', 'left'], ['H1', 'H2', 'H3'], ['1a', '1b', '1c'], ['2a', '2b', '2c']);
    const cut = { row: (o: any) => { o.rows.splice(1, 1); }, column: (o: any) => { o.columns.splice(1, 1); for (const r of o.rows) r.splice(1, 1); } };
    for (const kind of ['row', 'column'] as const) for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) for (const who of ['b', 'c']) {
      const [a, b, c, s] = team(files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      table(a, cut[kind]).save();
      typed(b, (o) => { o.rows[1][kind === 'row' ? 0 : 1].text = 'BBB'; }).save(); typed(c, (o) => { o.rows[kind === 'row' ? 1 : 2][1].text = 'CCC'; }).save();
      s.get(...order.map((w) => all[w]));
      const p = all[who].get(s), mine = p.open.find((x) => x.id.includes(`+${who}|`));
      if (!mine) continue;
      p.decide(mine, 'reject'); s.get(p); for (const x of [a, b, c]) x.get(s);
      kept(s, who === 'b' ? 'CCC' : 'BBB');
    }
  });
});

it('a file attached again under the name of one that was removed, which someone changed meanwhile', async () => {
  const x = new Person('x', fixture());
  const attach = (text: string) => async (p: SiProject) => { const c = p.compound(C), n = await p.addAttachment(c, 'files', 'results.csv', enc(text)); ((c.data as any).values.files ??= []).push({ file: n }); await p.saveCompound(c); };
  await app(x, attach('BEFORE,1\n'));
  const path = [...x.files.keys()].find((k) => k.endsWith('files/results.csv'))!;
  for (const first of [0, 1]) {
    const [a, b, s] = team(x.files, 'a', 'b', 's');
    await app(a, (p) => p.removeAttachment(p.compound(C), ALL_FIELDS.get('files')!, 'results.csv'));
    b.files.set(path, enc('BBB,88\n')); b.save();
    sync(s, both(a, b)[first]);
    await app(a, attach('AAA,72\n'));
    sync(s, [a, b]);
    const texts = [...shared(s).values()].map(dec), waiting = s.open.flatMap((c) => [...c.accept, ...c.reject]).flatMap(([k, e]) => (e === null ? [] : [s.h.state.version(k, e)?.value ?? ''])).flatMap((v) => (v.startsWith('[[') ? (JSON.parse(v) as [string, string][]).map(([, h]) => dec(s.blobs.get(h))) : []));
    expect(['AAA', 'BBB'].filter((w) => ![...texts, ...waiting].some((t) => t.includes(w)))).toEqual([]);
  }
});

describe('an attached file with two versions', () => {
  const FILE = 'files/results.csv';
  const start = (): { files: Files; path: string } => { const x = new Person('x', fixture()), path = x.path(C, 'compound.json').replace('compound.json', FILE); x.files.set(path, enc('BEFORE,1\n')); return { files: x.files, path }; };
  /** What the shared project has, and what waits, of that file. */
  const texts = (s: Person): string => [...[...shared(s).values()].map(dec), ...s.open.flatMap((c) => [...c.accept, ...c.reject]).flatMap(([k, e]) => { const v = e === null ? null : s.h.state.version(k, e)?.value; return v?.startsWith('[[') ? (JSON.parse(v) as [string, string][]).map(([, h]) => dec(s.blobs.get(h))) : []; })].join();
  const has = (s: Person, ...words: string[]): void => expect(words.filter((w) => !texts(s).includes(w))).toEqual([]);
  const put = (p: Person, path: string, text: string | null): void => { if (text === null) p.files.delete(path); else p.files.set(path, enc(text)); p.save(); };
  for (const choice of ['accept', 'reject'] as const) it(`that one removes, and that is ${choice}ed`, () => {
    for (const first of [0, 1]) for (const who of [0, 1, 2]) {
      const { files, path } = start(), [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
      put(a, path, 'AAA'); put(b, path, 'BBB'); sync(s, both(a, b)[first]); c.get(s);
      put([a, b, c][who], path, null); sync(s, [a, b, c]);
      has(s, 'AAA', 'BBB');
      const del = s.open.find((x) => x.id.endsWith('|deleted'))!;
      s.decide(del, choice);
      expect(lostIn(s.h.state)).toEqual([]);
      if (choice === 'reject') has(s, 'AAA', 'BBB'); else expect(shared(s).has(path)).toBe(false);
      sync(s, [a, b, c]); put(a, a.path(C, 'structure.mol'), 'later'); sync(s, [a, b, c]);
    }
  });
  it('that one removed while two others changed it, and that is rejected', () => {
    for (const first of [0, 1]) {
      const { files, path } = start(), [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
      put(a, path, null); put(b, path, 'BBB'); put(c, path, 'CCC');
      s.get(...(first ? [c, b, a] : [a, b, c]));
      s.decide(s.open.find((x) => x.id.endsWith('|deleted'))!, 'reject');
      has(s, 'BBB', 'CCC');
    }
  });
  it('removed and attached again, twice', () => {
    for (const first of [0, 1]) {
      const { files, path } = start(), [a, b, s] = team(files, 'a', 'b', 's');
      put(a, path, null); put(b, path, 'BBB'); sync(s, both(a, b)[first]);
      for (const t of ['AAA', null, 'AA2', null, 'AA3']) { put(a, path, t); sync(s, [a, b]); has(s, 'BBB', ...(t ? [t] : [])); }
    }
  });
});

it('two who let go of a deleted row or column apart', () => {
  const files = withTable(['left', 'left', 'left'], ['H1', 'H2', 'H3'], ['1a', '1b', '1c'], ['2a', '2b', '2c']);
  const cut = { row: (o: any) => { o.rows.splice(1, 1); }, column: (o: any) => { o.columns.splice(1, 1); for (const r of o.rows) r.splice(1, 1); } };
  for (const kind of ['row', 'column'] as const) {
    const [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
    table(a, cut[kind]).save();
    typed(b, (o) => { o.rows[1][kind === 'row' ? 0 : 1].text = 'BBB'; }).save(); typed(c, (o) => { o.rows[kind === 'row' ? 1 : 2][1].text = 'CCC'; }).save();
    sync(s, [a, b, c]); sync(s, [a, b, c]);
    for (const p of [b, c]) p.decide(p.open.find((x) => x.id.includes(`+${p.who}|`))!, 'reject');
    sync(s, [b, c, a]); c.compound(C, (o) => { o.values.notes = { text: 'later' }; }).save(); sync(s, [c, b, a]);
    expect([s.open.length, isKept(s, 'BBB'), isKept(s, 'CCC')]).toEqual([0, false, false]);
  }
});

it('a decision that is changed, when others went on with what waited', () => {
  const x = new Person('x', fixture()), content = x.path(TEXT, 'content.txt');
  x.text(content, () => `First line\n!table{${T}} Caption\nLast line`);
  const out = (p: Person): void => { const t = p.path(TEXT, TABLE); p.files.set(`trash/t1/${T}.json`, p.files.get(t)!); p.files.delete(t); p.files.set('trash/t1/entry.json', enc('{}')); p.text(content, (l) => l.replace(/!table.*\n/, '')).save(); };
  const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's');
  out(a); b.text(content, (t) => t.replace('Caption', 'BBB')).save(); c.text(content, (t) => t.replace('Caption', 'CCC')).save();
  sync(s, [a, b, c]);
  const id = s.open.find((o) => o.id.endsWith('|deleted'))!.id, decide = (p: Person, choice: 'accept' | 'reject'): void => { p.decide(p.h.state.conflicts.find((o) => o.id === id)!, choice); };
  decide(a, 'reject'); b.text(content, (t) => t.replace('BBB', 'BB2')).save(); s.get(b).get(a); a.get(s); c.get(s);
  kept(s, 'BB2', 'CCC');
  decide(a, 'accept'); sync(s, [a, b, c]);
  c.compound(C, (o) => { o.values.notes = { text: 'later' }; }).save(); sync(s, [c, b, a]);
  decide(a, 'reject'); sync(s, [a, b, c]);
});

it('a comment that is taken back while someone writes the first answer', async () => {
  for (const how of ['undo', 'restore']) for (const first of [0, 1]) {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    let anchor = '';
    await app(a, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; });
    sync(s, [a, b]);
    if (how === 'undo') { const { stuck: _, ...u } = undoing(a.h.state, 'a', a.h.state.entries[0]); addEntry(a.h.state, a.me, u); } else restore(a.h, a.me, 0, a.blobs);
    a.show();
    await app(b, (p) => p.replyToFlag(anchor, 'ANSWER'));
    sync(s, both(a, b)[first]);
    const seen = (await opened(shared(s))).s.allFlags().some((f) => f.thread.replies.some((r) => r.text === 'ANSWER'));
    expect([how, first, seen, s.open.length]).toEqual([how, first, true, 1]);
  }
});

it('putting the project back closes everything that waits, whatever it is', async () => {
  const x = new Person('x', fixture());
  let anchor = '';
  await app(x, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; });
  for (const id of ['c-10000000', 'c-10000001', 'c-10000002']) clone(id)(x);
  const all: [string, (p: Person) => unknown, (p: Person) => unknown][] = [
    ['deleted', (p) => trash(C)(p), (p) => p.compound(C, (o) => { o.values.yield = { percent: '82' }; })],
    ['order', ...(['a', 'b'].map((w) => (p: Person) => p.json(p.path(S, 'section.json'), (o) => { const l = o.compound_order; l.splice(w === 'a' ? 1 : 3, 0, l.pop()); })) as [(p: Person) => unknown, (p: Person) => unknown])],
    ['resolved', (p) => app(p, async (q) => { await q.editFlagNote(anchor, null, 'AAA'); await q.resolveFlag(anchor, true); }), (p) => app(p, async (q) => { await q.editFlagNote(anchor, null, 'BBB'); await q.resolveFlag(anchor, true); })],
  ];
  for (const [name, one, two] of all) for (const first of [0, 1]) for (const to of [0, 1]) {
    const [a, b, s] = team(x.files, 'a', 'b', 's');
    await one(a); a.save(); await two(b); b.save();
    s.get(...both(a, b)[first]);
    expect([name, s.open.length > 0]).toEqual([name, true]);
    const was = shared(new Person('w', x.files)), then = filesOf(stateAt(s.h.state, to).items, s.blobs, was).files;
    restore(s.h, s.me, to, s.blobs);
    expect([name, to, s.open.map((c) => c.id)]).toEqual([name, to, []]);
    if (to) for (const [k, v] of then) if (!k.endsWith('entry.json')) expect([k, dec(shared(s).get(k))]).toEqual([k, dec(v)]);
    expect(lostIn(s.h.state)).toEqual([]);
  }
});

it('what someone deleted that waits stays readable when they put the project back to where it was deleted', async () => {
  const [a, b] = team(fixture(), 'a', 'b');
  await trash(C)(a); a.save();
  b.compound(C, (o) => { o.values.yield = { percent: '82' }; }).save();
  a.get(b);
  restore(a.h, a.me, 1, a.blobs); a.show();
  const files = new Map([...a.files, ...historyFiles(a.h, a.blobs)]);
  expect(openHistory(files, 'a').history.state.entries.length).toBe(a.h.state.entries.length);
});

it('putting back a comment that was answered while someone resolved it leaves nothing to check', async () => {
  const x = new Person('x', fixture());
  let anchor = '';
  await app(x, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; });
  const [a, b, s] = team(x.files, 'a', 'b', 's');
  await app(a, (p) => p.replyToFlag(anchor, 'ANSWER')); await app(b, (p) => p.resolveFlag(anchor, true));
  sync(s, [a, b]);
  expect(s.open.map((c) => c.kind)).toEqual(['check']);
  const at = s.h.state.entries.length;
  await app(b, (p) => p.deleteFlag(anchor)); sync(s, [b]);
  restore(b.h, b.me, at, b.blobs);
  expect([b.open.map((c) => c.id), lostIn(b.h.state)]).toEqual([[], []]);
});

it('a comment both deleted, that one of them made again, can be deleted again', async () => {
  const x = new Person('x', fixture());
  let anchor = '';
  await app(x, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; await p.replyToFlag(anchor, 'ANSWER'); });
  const [a, b, s] = team(x.files, 'a', 'b', 's');
  await app(b, (p) => p.deleteFlag(anchor)); sync(s, [b]); sync(a, [s]);
  await app(a, (p) => p.setFlag(p.compound(C), 'yield', true, 'AGAIN'));
  await app(s, (p) => p.addFlagNote({ compound: C, field: 'hrms' }, 'OTHER', false));
  const c = new Person('c', x.files);
  await app(c, (p) => p.deleteFlag(anchor)); sync(c, [s, a]);
  expect((await opened(shared(c))).s.allFlags().map((f) => f.anchor)).toContain(anchor);
  await app(c, (p) => p.deleteFlag(anchor));
  expect([(await opened(shared(c))).s.allFlags().some((f) => f.anchor === anchor), lostIn(c.h.state, 'c')]).toEqual([false, []]);
});

it('putting the project back to the version that is shown closes what waits', () => {
  const [a, b, s] = team(fixture(), 'a', 'b', 's');
  a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save(); b.compound(C, (o) => { o.values.yield = { percent: '82' }; }).save();
  s.get(a).get(b);
  expect(s.open.length).toBe(1);
  restore(s.h, s.me, 1, s.blobs);
  expect(s.open.length).toBe(0);
});

describe('damaged and hostile files', () => {
  const saved = (): { files: Files; s: Person } => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save(); b.compound(C, (o) => { o.values.yield = { percent: '82' }; }).save();
    s.get(b).get(a);
    return { files: new Map([...shared(s), ...historyFiles(s.h, s.blobs)]), s };
  };
  const changed = (files: Files, f: (o: any) => void): Files => { const o = JSON.parse(dec(files.get(HISTORY_FILE))); f(o); return new Map([...files, [HISTORY_FILE, enc(JSON.stringify(o))]]); };
  const damaged = (files: Files): void => expect(() => openHistory(files)).toThrow(HistoryError);
  it('a table with one very long row and very many empty ones is not filled up', () => {
    for (const columns of [['center'], Array(1600).fill('center')]) {
      const files = table(new Person('x', fixture()), (o) => { o.columns = columns; o.rows = [Array(1600).fill(null), ...Array.from({ length: 1599 }, () => [])]; }).files;
      const { history } = openHistory(files);
      expect([...history.state.regs()].length).toBeLessThan(50_000);
      const p = new Person('a', files);
      p.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save();
    }
  });
  it('many small tables with one long row each are not filled up either', () => {
    const p = new Person('x', fixture()), one = p.path(TEXT, TABLE);
    for (let i = 0; i < 40; i++) p.files.set(one.replace(T, `t-${String(i).padStart(8, '0')}`), enc(JSON.stringify({ id: `t-${String(i).padStart(8, '0')}`, columns: [], rows: [Array(141).fill(null), ...Array.from({ length: 140 }, () => [])] })));
    expect([...openHistory(p.files).history.state.regs()].length).toBeLessThan(20_000);
  });
  it('a history that names one thing many times in what it deleted', () => {
    const p = new Person('a', fixture());
    p.files.delete('front/cover_text.txt'); p.save();
    const files = new Map([...p.files, ...historyFiles(p.h, p.blobs)]);
    damaged(changed(files, (o) => { const [d] = o.entries[0].deletions, k = d.of[0]; o.entries[0].deletions = Array.from({ length: 40 }, () => ({ of: Array(40).fill(k), with: Array(40).fill(k), ids: [] })); }));
  });
  it('a history whose order was taken out or changed', () => {
    const { files } = saved();
    for (const ranks of [[], [null], [1], [2, 1]]) damaged(changed(files, (o) => { o.ranks = ranks; }));
  });
  it('a history that says someone replaced what they had not seen', () => {
    damaged(changed(saved().files, (o) => { const e = o.entries.find((x: any) => x.who === 'a'); e.changes[0].over.push('b.1'); }));
  });
  it('a history with a text where a value belongs', () => {
    damaged(changed(saved().files, (o) => { o.entries[0].exact = [[o.entries[0].changes[0].key.replace(/#.*/, '#/bad'), null, 'text', 'NOT JSON']]; }));
  });
  it('a waiting file whose contents are missing stops the merge', () => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's'), mol = a.path(C, 'structure.mol');
    a.files.set(mol, enc('AAA')); a.save(); b.files.set(mol, enc('BBB')); b.save(); s.get(a).get(b);
    const files = new Map([...shared(s), ...[...historyFiles(s.h, s.blobs)].filter(([k]) => k === HISTORY_FILE)]);
    const { history, blobs } = openHistory(files);
    expect(() => mergeChecked(history, history, blobs)).toThrow('lose');
  });
  it('names that mean something to JavaScript are names like any other', () => {
    const own = JSON.parse('{"id":"r-bbbb0002","doi":"10.1000/dup","title":"B","type":"article","__proto__":"KEEP"}');
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    const add = (p: Person, r: unknown): void => { const l = p.files.get('references.json'); p.files.set('references.json', enc(JSON.stringify([...(l ? JSON.parse(dec(l)) : []), r]))); p.save(); };
    add(a, { id: 'r-aaaa0001', doi: '10.1000/dup', title: 'A', type: 'article' }); add(b, own);
    s.get(a).get(b);
    expect(isKept(s, 'KEEP')).toBe(true);
    expect(lostIn(s.h.state)).toEqual([]);
  });
});

describe('the checks find what an entry replaced without its author having had it', () => {
  const says = (v: string) => (o: any) => { o.values.notes = { text: v }; };
  const forged = (word: string): { a: Person; b: Person; s: Person } => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    a.compound(C, says('AAA')).save(); b.compound(C, says(word)).save(); sync(s, [a, b]);
    return { a, b, s };
  };
  it('one version alone, while their own stayed', () => {
    const { a, b, s } = forged('BBB'), key = s.open[0].accept[0][0];
    addEntry(a.h.state, a.me, { changes: [{ key, after: b.h.state.version(key, 'b.1')!.value!.replace('BBB', 'CCC'), over: ['b.1'] }] });
    expect(lostIn(a.h.state)).not.toEqual([]);
  });
  it('although the same words wait somewhere else', () => {
    const { a, b, s } = forged('82'), key = s.open[0].accept[0][0];
    for (const [p, w] of [[a, '61'], [b, '82']] as const) p.compound(C2, says(w)).save();
    sync(s, [a, b]);
    const v = s.h.state.version(key, 'b.1')!.value!;
    addEntry(a.h.state, a.me, { changes: [{ key, after: v.replace('82', '99'), over: ['b.1'] }] });
    expect(lostIn(a.h.state)).not.toEqual([]);
  });
});

it('a merge after many were deleted for good takes no longer than others', () => {
  const x = new Person('x', fixture()), ids = Array.from({ length: 60 }, (_, i) => `c-1${String(i).padStart(7, '0')}`);
  for (const id of ids) clone(id)(x);
  const [a, b, s] = team(x.files, 'a', 'b', 's'), time = (f: () => void): number => { const t = performance.now(); f(); return performance.now() - t; };
  a.compound(ids[0], (o) => { o.values.notes = { text: 'AAA' }; }).save();
  s.get(a); const one = time(() => s.get(a));
  b.files = new Map([...b.files].filter(([k]) => !ids.slice(30).some((id) => k.includes(id)))); b.json(b.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((i: string) => !ids.slice(30).includes(i)); }).save();
  expect(time(() => s.get(b))).toBeLessThan(10 * one + 500);
});

describe('what waits in something is not gone with it', () => {
  const two = (a: Person, b: Person): void => { for (const [p, w] of [[a, 'AAA'], [b, 'BBB']] as const) p.compound(C, (o) => { o.values.notes = { text: w }; }).save(); };
  it('when someone who has the other version deletes it', () => {
    for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's'), p = [a, b][who];
      two(a, b); sync(s, both(a, b)[first]);
      expect(s.open.length).toBe(1);
      trash(C)(p); p.save(); sync(s, [p, [b, a][who]]);
      kept(s, 'AAA', 'BBB');
      const del = s.open.find((c) => c.id.endsWith('|deleted'))!;
      s.decide(del, 'accept');
      // (in the Trash, with both)
      kept(s, 'AAA', 'BBB');
      expect([...shared(s).keys()].some((k) => k.startsWith('sections/') && k.includes(`/${C}_`))).toBe(false);
    }
  });
});

describe('unusual tables', () => {
  const long = (n: number, w = 'R') => Array.from({ length: n }, (_, i) => ({ text: `${w}${i}` }));
  const reopened = (p: Person, files = p.files, who = ''): Files => { const o = openHistory(new Map([...files, ...historyFiles(p.h, p.blobs)]), who); return new Map([...filesOf(o.history.state.view(who || null).items, o.blobs, files).files, ...historyFiles(o.history, o.blobs)]); };
  it('a table with one very long row opens, saves and merges, also one changed outside the program', () => {
    for (const columns of [true, false]) {
      const base = columns ? fixture() : table(new Person('x', fixture()), (o) => { delete o.columns; o.rows = o.rows.map((r: unknown[]) => r.slice(0, 2)); }).files;
      const [a, b, s] = team(base, 'a', 'b', 's');
      a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save();
      const was = a.files;
      table(a, (o) => { o.rows[0] = long(300); });
      for (const who of ['', 'a']) { const files = reopened(new Person('q', base).get(a), a.files, who); expect(dec(files.get(a.path(TEXT, TABLE)))).toContain('R299'); openHistory(files, who); }
      a.save(); sync(s, [a]); sync(b, [s]);
      expect(tableOf(shared(s))[0].length).toBe(300);
      // and back
      table(b, (o) => { o.rows[0] = long(2, 'BACK'); }).save(); sync(s, [b]); sync(a, [s]);
      expect(tableOf(shared(s))[0]).toEqual(['BACK0', 'BACK1']);
      expect([s.open.length, was.size > 0]).toEqual([0, true]);
    }
  });
  it('what someone typed in a table that another made very uneven waits', () => {
    for (const first of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      table(a, (o) => { o.rows[0] = long(300); }).save(); table(b, (o) => { o.rows[1][1] = { text: 'TYPED' }; }).save();
      sync(s, both(a, b)[first]);
      kept(s, 'TYPED', 'R299');
    }
  });
  it('one whose rows are not rows, by hand, still merges', () => {
    for (const rows of [[1, 2], {}, null, [[{ text: 'A' }], 'odd']]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      table(a, (o) => { o.rows = rows; }).save(); b.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save();
      sync(s, [a, b]);
      expect(JSON.parse(dec(shared(s).get(s.path(TEXT, TABLE)))).rows).toEqual(rows);
    }
  });
  for (const how of ['long', 'table'] as const) it(`what waits in a column someone deleted is asked about before all it is in goes (${how})`, () => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    table(b, (o) => { o.columns.splice(1, 1); for (const r of o.rows) r.splice(1, 1); }).save(); table(a, (o) => { o.rows[1][1] = { text: 'TYPED' }; }).save();
    s.get(a); b.get(s);
    if (how === 'long') table(b, (o) => { o.rows[0].push(...long(300)); }).save();
    else { b.files.delete(b.path(TEXT, TABLE)); b.text(b.path(TEXT, 'content.txt'), (t) => t.split('\n').filter((l) => !l.startsWith('!table{')).join('\n')).save(); }
    s.get(b); a.get(s);
    kept(s, 'TYPED');
    expect(s.open.length).toBeGreaterThan(0);
  });
  it('a column that only a row someone deleted has something in stays, with what waits there', () => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    table(b, (o) => { o.rows.splice(2, 1); }).save(); table(a, (o) => { o.rows[2].push({ text: '' }, { text: 'FAR' }); }).save();
    s.get(b, a); b.get(s);
    table(b, (o) => { o.rows[1][1] = { text: 'TYPED' }; }).save();
    s.get(b);
    s.decide(s.open.find((c) => /@r\/2\|deleted$/.test(c.id))!, s.open.find((c) => /@r\/2\|deleted$/.test(c.id))!.other === null ? 'reject' : 'accept');
    expect(tableOf(shared(s)).flat()).toEqual(expect.arrayContaining(['FAR', 'TYPED']));
  });
  it('someone who deleted a table can still decide what waits in it', () => {
    for (const choice of ['accept', 'reject'] as const) {
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      typed(b, (o) => { o.rows[1][1] = { text: 'BBB' }; }).save(); typed(c, (o) => { o.rows[1][1] = { text: 'CCC' }; }).save();
      a.files.delete(a.path(TEXT, TABLE)); a.text(a.path(TEXT, 'content.txt'), (t) => t.split('\n').filter((l) => !l.startsWith('!table{')).join('\n')).save();
      sync(s, [b, c, a]);
      a.decide(a.open.find((x) => x.id.endsWith('@x/1/1'))!, choice);
      s.get(a); a.get(s); b.get(s);
      expect(tableOf(shared(s))[1][1]).toBe(choice === 'accept' ? 'CCC' : 'BBB');
    }
  });
  it('without a heading row, a column stays the same one whatever its first cells become', () => {
    const base = table(new Person('x', fixture()), (o) => { o.columns = ['left', 'right', 'right']; o.header_rows = 0; o.rows = cells(['Benz', '65', '80'], ['Tolu', '70', '85'], ['Xyl', '75', '90']); }).files;
    for (const first of [0, 1]) {
      const [a, b, s] = team(base, 'a', 'b', 's');
      table(a, (o) => { o.rows[0][1].text = '66'; o.rows[1][1].text = '71'; }).save(); table(b, (o) => { o.rows[2][1].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      expect([tableOf(shared(s)), s.open.length]).toEqual([[['Benz', '66', '80'], ['Tolu', '71', '85'], ['Xyl', 'TYPED', '90']], 0]);
    }
  });
});

describe('comments of two people in one place', () => {
  const start = async (): Promise<[Person, Person, Person, string]> => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    await app(a, (p) => p.setFlag(p.compound(C), 'hrms', true, 'THEIRS')); s.get(a);
    await app(b, (p) => p.setFlag(p.compound(C), 'hrms', true, 'MINE')); b.get(s); s.get(b);
    expect(s.open.length).toBe(1);
    return [a, b, s, (await opened(b.files)).s.allFlags()[0].anchor];
  };
  const says = async (p: Person): Promise<string[]> => (await opened(shared(p))).s.allFlags().map((f) => JSON.stringify(f)).map((t) => /THEIRS|MINE/.exec(t)?.[0] ?? '?');
  it('taking back your own that waits shows theirs', async () => {
    const [a, b, s] = await start();
    const { stuck: _, ...u } = undoing(b.h.state, 'b', b.h.state.entries.find((e) => e.id === 'b.1')!); addEntry(b.h.state, b.me, u); b.show();
    expect((await opened(b.files)).s.allFlags().map((f) => JSON.stringify(f).includes('THEIRS'))).toEqual([true]);
    sync(s, [b]); sync(a, [s]);
    expect([await says(s), s.open.length]).toEqual([['THEIRS'], 0]);
  });
  it('after deleting your own that waits, either can still be picked', async () => {
    for (const choice of ['accept', 'reject'] as const) {
      const [a, b, s, anchor] = await start();
      const c = s.open[0];
      await app(b, (p) => p.deleteFlag(anchor));
      s.decide(c, choice); s.get(b); b.get(s); a.get(s);
      expect(lostIn(s.h.state)).toEqual([]);
      expect(await says(s)).toEqual([choice === 'accept' ? 'MINE' : 'THEIRS']);
    }
  });
  it('an answer that waits in a comment someone deleted still waits after they make it again and take that back', async () => {
    const x = new Person('x', fixture());
    await app(x, async (p) => { await p.setFlag(p.compound(C), 'hrms', true, 'BEFORE'); await p.replyToFlag(p.allFlags()[0].anchor, 'FIRST'); });
    const [a, b, s] = team(x.files, 'a', 'b', 's'), { anchor } = (await opened(a.files)).s.allFlags()[0];
    await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.replyToFlag(anchor, 'ANSWER'));
    sync(s, [b, a]);
    await app(a, (p) => p.setFlag(p.compound(C), 'hrms', true, 'AGAIN'));
    const { stuck: _, ...u } = undoing(a.h.state, 'a', a.h.state.entries.at(-1)!); addEntry(a.h.state, a.me, u); a.show();
    sync(s, [a]);
    expect((await opened(shared(s))).s.allFlags().flatMap((f) => f.thread.replies.map((r) => r.text))).toContain('ANSWER');
    expect(s.open.length).toBe(1);
  });
  it('two who both put back a comment that a third resolved can be put together', async () => {
    const x = new Person('x', fixture());
    await app(x, (p) => p.setFlag(p.compound(C), 'hrms', true, 'BEFORE'));
    const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's'), { anchor } = (await opened(a.files)).s.allFlags()[0];
    await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.replyToFlag(anchor, 'ANSWER'));
    s.get(a, b); b.get(s); c.get(s);
    await app(c, (p) => p.resolveFlag(anchor, true));
    b.decide(b.open[0], 'reject'); restore(a.h, a.me, 0, a.blobs); a.show();
    s.get(c, b, a);
    expect(lostIn(s.h.state)).toEqual([]);
  });
  it('taking back that a comment was taken away again leaves the comment when it was answered since', async () => {
    const [a] = team(fixture(), 'a');
    await app(a, (p) => p.setFlag(p.compound(C), 'hrms', true, 'MINE'));
    const { anchor } = (await opened(a.files)).s.allFlags()[0];
    const back = (): string[] => { const { stuck, ...u } = undoing(a.h.state, 'a', a.h.state.entries.at(-1)!); if (u.changes.length) addEntry(a.h.state, a.me, u); a.show(); return stuck; };
    await app(a, (p) => p.deleteFlag(anchor));
    expect(back()).toEqual([]);
    const undid = a.h.state.entries.at(-1)!;
    await app(a, (p) => p.replyToFlag(anchor, 'ANSWER'));
    const { stuck, ...u } = undoing(a.h.state, 'a', undid);
    expect(stuck.length).toBeGreaterThan(0);
    if (u.changes.length) { addEntry(a.h.state, a.me, u); a.show(); }
    expect((await opened(a.files)).s.allFlags().flatMap((f) => [f.flag.comment, ...f.thread.replies.map((r) => r.text)])).toEqual(['MINE', 'ANSWER']);
  });
  it('an answer to a comment that their own waiting deletion was about keeps the comment', async () => {
    const x = new Person('x', fixture());
    await app(x, (p) => p.setFlag(p.compound(C), 'hrms', true, 'BEFORE'));
    const [b, c, s] = team(x.files, 'b', 'c', 's');
    const { anchor } = (await opened(c.files)).s.allFlags()[0];
    await app(b, (p) => p.setFlag(p.compound(C), 'hrms', true, 'EDITED')); await app(c, (p) => p.deleteFlag(anchor));
    s.get(b); c.get(s);
    expect((await opened(c.files)).s.allFlags().map((f) => f.flag.comment)).toEqual(['EDITED']);
    // (and put back as it was at the start, and that taken back)
    restore(c.h, c.me, 0, c.blobs); c.show();
    const { stuck: _, ...u } = undoing(c.h.state, 'c', c.h.state.entries.at(-1)!); addEntry(c.h.state, c.me, u); c.show();
    await app(c, (p) => p.replyToFlag(anchor, 'ANSWER'));
    expect((await opened(c.files)).s.allFlags().flatMap((f) => [f.flag.comment, ...f.thread.replies.map((r) => r.text)])).toEqual(['EDITED', 'ANSWER']);
    expect(c.h.state.entries.at(-1)!.exact ?? []).toEqual([]);
  });
  it('taking back that a comment with answers was opened again resolves it, and back', async () => {
    for (const anchorOf of [{ compound: C, field: 'hrms' }, { compound: C }]) for (const isLate of [false, true]) {
      const [a] = team(fixture(), 'a');
      await app(a, (p) => p.addFlagNote(anchorOf, 'MINE', false));
      const { anchor } = (await opened(a.files)).s.allFlags()[0];
      const back = (): string[] => { const { stuck, ...u } = undoing(a.h.state, 'a', a.h.state.entries.at(-1)!); if (u.changes.length) addEntry(a.h.state, a.me, u); a.show(); return stuck; };
      const now = async () => (await opened(a.files)).s.allFlags().map((f) => [!!f.thread.resolved, f.flag.comment, ...f.thread.replies.map((r) => r.text)]);
      await app(a, (p) => p.replyToFlag(anchor, 'ANSWER'));
      await app(a, (p) => p.resolveFlag(anchor, true)); await app(a, (p) => p.resolveFlag(anchor, false));
      const reopened = a.h.state.entries.at(-1)!;
      // (answered once more since: resolved with that answer too)
      if (isLate) await app(a, (p) => p.replyToFlag(anchor, 'LATER'));
      const { stuck, ...u } = undoing(a.h.state, 'a', reopened); addEntry(a.h.state, a.me, u); a.show();
      const said = ['MINE', 'ANSWER', ...(isLate ? ['LATER'] : [])];
      expect([stuck, await now()]).toEqual([[], [[true, ...said]]]);
      expect([back(), await now()]).toEqual([[], [[false, ...said]]]);
      // (a resolve that was put back, and that taken back: resolved)
      await app(a, (p) => p.resolveFlag(anchor, true));
      expect([back(), await now()]).toEqual([[], [[false, ...said]]]);
      expect([back(), await now()]).toEqual([[], [[true, ...said]]]);
      expect(lostIn(a.h.state)).toEqual([]);
    }
  });
  it('taking back a comment that has answers leaves it, and says so', async () => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    await app(a, (p) => p.setFlag(p.compound(C), 'hrms', true, 'MINE'));
    const e = a.h.state.entries[0], { anchor } = (await opened(a.files)).s.allFlags()[0];
    sync(s, [a]); sync(b, [s]);
    await app(b, (p) => p.replyToFlag(anchor, 'ANSWER')); sync(s, [b]); sync(a, [s]);
    const { stuck, ...u } = undoing(a.h.state, 'a', e);
    expect(stuck.length).toBeGreaterThan(0);
    if (u.changes.length) { addEntry(a.h.state, a.me, u); a.show(); }
    sync(s, [a]);
    expect((await opened(shared(s))).s.allFlags().flatMap((f) => f.thread.replies.map((r) => r.text))).toEqual(['ANSWER']);
  });
  it('an answer typed while someone put the project back to before the comment is shown', async () => {
    for (const first of [0, 1]) for (const has of [true, false]) {
      const [a, c, s] = team(fixture(), 'a', 'c', 's');
      let anchor = '';
      await app(c, async (p) => { await p.setFlag(p.compound(C), 'hrms', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; if (has) await p.replyToFlag(anchor, 'ONE'); });
      sync(s, [c]); sync(a, [s]);
      restore(a.h, a.me, 0, a.blobs); a.show();
      await app(c, (p) => p.replyToFlag(anchor, 'TWO'));
      sync(s, both(a, c)[first]);
      const got = async () => (await opened(shared(s))).s.allFlags().flatMap((f) => f.thread.replies.map((r) => r.text));
      expect(await got()).toContain('TWO');
      expect(s.open.length).toBeGreaterThan(0);
      for (const o of s.open) if (s.open.some((x) => x.id === o.id)) s.decide(o, 'reject');
      expect(await got()).toContain('TWO');
    }
  });
});

it('putting the project back closes however much waits, in a few entries', () => {
  const x = new Person('x', fixture());
  for (let i = 0; i < 110; i++) clone(`c-${(0x20000000 + i).toString(16)}`)(x);
  const ids = [...x.files.keys()].flatMap((k) => /(c-2[0-9a-f]{7})_[^/]*\/compound\.json$/.exec(k)?.[1] ?? []);
  expect(ids.length).toBeGreaterThan(105);
  const [a, b, s] = team(x.files, 'a', 'b', 's');
  for (const id of ids) { a.files.set(a.path(id, 'compound.json').replace(/[^/]*$/, 'structure.cdxml'), enc(`<CDXML>${id}</CDXML>`)); b.compound(id, (o) => { o.values.hrms = { ...(o.values.hrms ?? {}), found: `1${id}` }; }); }
  a.save(); b.save(); s.get(a, b);
  expect(s.open.length).toBeGreaterThan(100);
  const n = s.h.state.entries.length;
  restore(s.h, s.me, n, s.blobs);
  expect([s.open.length, s.h.state.entries.length < n + 10]).toEqual([0, true]);
  for (const to of [-1, 1.5, 999]) expect(() => restore(s.h, s.me, to, s.blobs)).toThrow(RangeError);
});

it('a project that has odd things in it from the start opens again, or says at once that it can’t have a history', () => {
  for (const replies of [['a'], [null], 'a', { x: 1 }]) {
    const base = fixture(); base.set('chemweave-flags.json', enc(JSON.stringify({ threads: { [`c:${C}/yield`]: { replies } } })));
    const [a, b, s] = team(base, 'a', 'b', 's');
    a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save(); sync(s, [a, b]);
    expect(openHistory(new Map([...shared(s), ...historyFiles(s.h, s.blobs)])).history.state.entries.length).toBe(1);
  }
  const p = new Person('x', fixture()), odd = new Map(p.files).set(p.path(C, 'compound.json').replace(/[^/]*$/, 'files/a\\..\\b.csv'), enc('x'));
  expect(() => openHistory(odd)).toThrow(HistoryError);
  expect(() => openHistory(new Map([...odd, ...historyFiles(p.h, p.blobs)]))).toThrow(HistoryError);
});
