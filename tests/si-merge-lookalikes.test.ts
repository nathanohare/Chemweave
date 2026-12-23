// A value typed for one compound is never given to another one, whatever a program that knows
// nothing of the rows' IDs did to the table meanwhile (src/si/merge/tables.ts): it is in the row it
// was typed in, or it waits. The test knows what was done to each row; the program sees only what the table says.

import { describe, expect, it, vi } from 'vitest';
import type { Files } from '../src/si/merge/items';
import { fixture } from './si-merge-fixture';
import { dec, dice, inApp, Person, shared } from './si-merge-helpers';

vi.setConfig({ testTimeout: 60_000 });

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
const RUNS = Number(process.env.SI_ROWS_RUNS ?? 150), FROM = Number(process.env.SI_ROWS_FROM ?? 1);
const cell = (t: string): any => (t[0] === '@' ? { text: '', image: `images/${t.slice(1)}` } : { text: t });
const says = (c: any): string => (c?.image ? `@${c.image.slice(7)}` : c?.text ?? '');
const grid = (rows: string[][]) => rows.map((r) => r.map(cell));
const start = (head: number, rows: string[][]): Files => { const p = new Person('x', fixture()); return p.json(p.path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.header_rows = head; o.rows = grid(rows); delete o.chemweave_ids; }).files; };
const tableOf = (files: Files): string[][] => JSON.parse(dec([...files].find(([k]) => k.endsWith(`/${TABLE}`))![1])).rows.map((r: any[]) => r.map(says));
/** `a` has `rows` instead (`columns` of them), `b` types in Chemweave: the shared table, and what is open. */
function put(files: Files, rows: string[][], at: [number, number], first: number): { table: string[][]; open: string[] } {
  const [a, b, s] = ['a', 'b', 's'].map((w) => new Person(w, files));
  a.json(a.path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.rows = grid(rows); }).save();
  b.json(b.path(TEXT, TABLE), inApp((o) => { o.rows[at[0]][at[1]] = { text: 'TYPED' }; })).save();
  s.get(...(first ? [b, a] : [a, b]));
  return { table: tableOf(shared(s)), open: s.open.map((c) => `${c.base} ${c.other}`) };
}

describe('a compound replaced by one that looks like it', () => {
  const PAIRS = [['Ethanol', 'Methanol'], ['Ethanol', 'Ethanolamine'], ['Pyridine', 'Pyridine N-oxide'], ['(R)-2-Butanol', '(S)-2-Butanol'], ['Co', 'CO'], ['1a', '1A'], ['5', '6'], ['@a.png', '@b.png'], ['Tolune', 'Toluene']];
  for (const [is, other] of PAIRS) it(`${is} and ${other}`, () => {
    for (const before of [[], ['1'], ['white solid'], ['1', 'THF']]) for (const now of ['51', '40']) for (const first of [0, 1]) {
      const n = before.length, head = [...before.map((_, i) => `H${i}`), 'Compound', 'Yield', 'Note'];
      const rows = (name: string, y: string): string[][] => [head, [...before.map(() => 'x'), 'Furan', '9', ''], [...before, name, y, ''], [...before.map(() => 'y'), 'Pyrrole', '8', '']];
      const { table, open } = put(start(1, rows(is, '51')), rows(other, now), [2, n + 2], first), row = table.find((r) => r.includes('TYPED'));
      expect([row ? row[n] : is, open.some((x) => x.includes('TYPED'))]).toEqual([is, true]);
    }
  });
});

it(`whatever was done to the table (${RUNS} random ones)`, () => {
  const NAMES = ['Ethanol', 'Methanol', 'Co', 'CO', '5', '6', '7', '(R)-2-Butanol', '(S)-2-Butanol', '@a.png', '@b.png', 'Toluene', 'Tolune'], SAID = ['', '', '51', '40', 'THF', 'DMF', '5'];
  for (let run = FROM; run < FROM + RUNS; run++) {
    const roll = dice(run), of = (n: number): number => Math.floor(roll() * n), pick = <X>(l: readonly X[]): X => l[of(l.length)];
    /** A row: what it is about, and what each column says. */
    type Row = { name: string; said: Record<string, string> };
    const once = of(3) === 0, heads = of(5) ? 1 : 0, cols = ['name', ...['a', 'b', 'note'].slice(of(2))].sort(() => roll() - 0.5), title: Record<string, string> = { name: 'Compound', a: 'Yield', b: pick(['Solvent', 'Yield', '']), note: 'Note' };
    const make = (name: string): Row => ({ name, said: Object.fromEntries(['a', 'b', 'note'].map((c) => [c, pick(SAID)])) });
    let rows: Row[] = [];
    for (const name of NAMES.slice(of(8)).slice(0, 2 + of(3))) for (let k = once ? 1 + of(3) : 1; k > 0; k--) rows.push(make(name));
    const written = (l: Row[], cs: string[]): string[][] => [...(heads ? [cs.map((c) => title[c])] : []), ...l.map((r, i) => cs.map((c) => (c !== 'name' ? r.said[c] : once && i && l[i - 1].name === r.name ? '' : r.name)))];
    const base = written(rows, cols), row = of(rows.length), col = pick(cols.filter((c) => c !== 'name')), about = rows[row], heading = title[col];
    const at: [number, number] = [row + heads, cols.indexOf(col)];
    let now = [...cols];
    const done: string[] = [];
    for (let n = 1 + of(3); n > 0; n--) {
      const what = pick(['replace', 'replace', 'swap', 'sort', 'out', 'in', 'cell', 'column out', 'column moved', 'heading', 'names swapped']), i = of(rows.length), j = of(rows.length);
      done.push(what);
      if (what === 'replace') { const name = rows[i].name, to = pick(NAMES); rows = rows.map((r) => (r.name === name && to !== name ? { ...r, name: to } : r)); }
      else if (what === 'names swapped') { const [x, y] = [rows[i].name, rows[j].name]; if (x !== y) rows = rows.map((r) => (r.name === x || r.name === y ? { ...r, name: r.name === x ? y : x } : r)); }
      else if (what === 'swap' && !once) [rows[i], rows[j]] = [rows[j], rows[i]];
      else if (what === 'sort') rows = [...rows].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
      else if (what === 'out' && rows.length > 1) rows = rows.filter((_, k) => k !== i);
      else if (what === 'in') rows = [...rows.slice(0, i), make(once ? rows[i].name : pick(NAMES)), ...rows.slice(i)];
      else if (what === 'cell') { const c = pick(['a', 'b', 'note']); rows = rows.map((r, k) => (k === i ? { ...r, said: { ...r.said, [c]: pick(SAID) } } : r)); }
      else if (what === 'column out' && now.length > 2) now = now.filter((c) => c !== pick(['a', 'b']));
      else if (what === 'column moved') now = [...now.slice(1), now[0]];
      else if (what === 'heading') title[pick(['a', 'b', 'name'])] = pick(['Yield', 'Time', 'Product']);
    }
    const files = start(heads, base), to = written(rows, now);
    for (const first of [0, 1]) {
      const { table, open } = put(files, to, at, first), r = table.findIndex((x) => x.includes('TYPED'));
      const tell = JSON.stringify({ run, first, done, base, to, at, table, open }, null, 1);
      if (r < 0) { expect(open.some((x) => x.includes('TYPED')), tell).toBe(true); continue; }
      if (open.some((x) => x.includes('TYPED'))) continue;
      // it went in by itself: the name it is read under is the one of the row it was typed in
      const c = table[r].indexOf('TYPED'), nameAt = table[0].findIndex((_, k) => now[k] === 'name');
      let name = '';
      for (let k = r; k >= heads && !name; k--) { name = table[k][nameAt]; if (!once) break; }
      expect(name, tell).toBe(about.name);
      // and that row still says everything it did, in the columns that are left
      for (const x of now) if (x !== 'name' && x !== col && about.said[x]) expect(table[r], tell).toContain(about.said[x]);
      // (a column without a heading can have got one, and one whose heading alone was changed is the one it was)
      if (heads && heading && done.some((x) => x !== 'heading')) expect(table[0][c], tell).toBe(heading);
    }
  }
}, 60_000 + 300 * RUNS);
