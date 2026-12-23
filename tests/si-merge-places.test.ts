// Whatever two or three people do to one table, in Chemweave, in another program that knows nothing
// of its IDs, or in both, a value is never found in another compound's row or under another
// heading than the one it was typed for: it is where it was typed, or it waits. Every row and
// column has a name of its own here and none is ever renamed, so any value elsewhere is a mistake.
//
// More runs, by hand: SI_MERGE_RUNS=500 SI_MERGE_FROM=1000 npx vitest run tests/si-merge-places

import { expect, it, vi } from 'vitest';
import { deleteColumn, deleteRow, insertColumn, insertRow, pasteCells } from '../src/si/tables';
import { fixture } from './si-merge-fixture';
import { dice, inApp, Person, read, shared } from './si-merge-helpers';

vi.setConfig({ testTimeout: 60_000 });
const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
const RUNS = Number(process.env.SI_MERGE_RUNS ?? 25), FROM = Number(process.env.SI_MERGE_FROM ?? 0);
type Table = any;
const cell = (text: string) => ({ text });

function run(seed: number): string[] {
  const r = dice(seed), pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)], steps: string[] = [];
  let n = 0;
  const word = (x: string): string => `${x}${++n}`, letters = (x: string): string => `${x}${String.fromCharCode(97 + (++n % 26))}${String.fromCharCode(97 + (Math.floor(n / 26) % 26))}`;
  const base = new Person('x', fixture());
  base.json(base.path(TEXT, TABLE), (o) => { o.header_rows = 1; o.columns = ['left', 'left', 'left']; o.rows = [['Substrate', 'Yield', 'Conversion'], ['Toluene', '', ''], ['Benzene', '', ''], ['Xylene', '', ''], ['Furan', '', '']].map((l) => l.map(cell)); });
  const people = ['a', 'b', 'c'].map((w) => new Person(w, base.files)), s = new Person('s', base.files);
  /** Where each value was typed. */
  const typed = new Map<string, [string, string]>();
  const at = (t: Table, i: number, j: number): string => t.rows[i][j]?.text ?? '';
  const OPS: [string, (t: Table, app: boolean) => void][] = [
    ...Array.from({ length: 4 }, (): [string, (t: Table) => void] => ['types', (t) => {
      const i = 1 + Math.floor(r() * (t.rows.length - 1)), j = 1 + Math.floor(r() * (t.rows[0].length - 1));
      if (!t.rows[i] || !at(t, i, 0) || j >= t.rows[0].length || !at(t, 0, j)) return;
      const v = word(''); typed.set(v, [at(t, i, 0), at(t, 0, j)]); t.rows[i][j] = cell(v);
    }]),
    ['puts in a row', (t, app) => { const i = 1 + Math.floor(r() * t.rows.length), name = r() < 0.8 ? letters('Compound ') : ''; if (app) insertRow(t, i); else t.rows.splice(i, 0, t.rows[0].map(() => cell(''))); if (name) t.rows[i][0] = cell(name); }],
    ['takes out a row', (t, app) => { if (t.rows.length < 4) return; const i = 1 + Math.floor(r() * (t.rows.length - 1)); if (app) deleteRow(t, i); else t.rows.splice(i, 1); }],
    ['sorts', (t, app) => { const [head, ...l] = t.rows as any[][], to = [...l].sort(() => r() - 0.5); if (app) pasteCells(t, 1, 0, to.map((x) => x.map((c) => ({ ...c })))); else t.rows = [head, ...to]; }],
    ['puts in a column', (t, app) => { const j = 1 + Math.floor(r() * t.rows[0].length), name = letters('Heading '); if (app) insertColumn(t, j); else { t.rows.forEach((x: any[]) => x.splice(j, 0, cell(''))); t.columns.splice(j, 0, 'left'); } t.rows[0][j] = cell(name); }],
    ['takes out a column', (t, app) => { if (t.rows[0].length < 3) return; const j = 1 + Math.floor(r() * (t.rows[0].length - 1)); if (app) deleteColumn(t, j); else { t.rows.forEach((x: any[]) => x.splice(j, 1)); t.columns.splice(j, 1); } }],
  ];
  const IDS: ((t: Table) => void)[] = [() => {}, (t) => { delete t.chemweave_ids; }, (t) => { t.chemweave_ids = { rows: t.rows.map((_: unknown, i: number) => String(i)), cols: t.rows[0].map((_: unknown, i: number) => String(i)) }; }];
  const how = seed % 3;
  for (let k = 0; k < 14; k++) {
    const p = pick(people), app = how === 0 || (how === 2 && r() < 0.5), [name, f] = pick(OPS);
    if (r() < 0.25) { const o = pick([...people, s].filter((x) => x !== p)); steps.push(`${p.who} gets ${o.who}`); p.get(o); continue; }
    if (r() < 0.2) { steps.push(`s gets ${p.who}`); s.get(p); continue; }
    steps.push(`${p.who} ${name}${app ? '' : ' elsewhere'}`);
    p.json(p.path(TEXT, TABLE), app ? inApp((t) => f(t, true)) : (t) => { f(t, false); pick(IDS)(t); });
    // (several things done before one save, in one program and then in another)
    if (r() < 0.6) p.save(); else steps.push('…');
  }
  for (const p of people) p.save();
  const wrong: string[] = [];
  const look = (t: Table, who: string): void => t.rows.forEach((l: any[], i: number) => l.forEach((_, j) => { const was = typed.get(at(t, i, j)); if (was && (at(t, i, 0) !== was[0] || at(t, 0, j) !== was[1])) wrong.push(`${who}: ${at(t, i, j)} typed for ${was.join(', ')} is at ${at(t, i, 0)}, ${at(t, 0, j)}`); }));
  for (const p of [...people].sort(() => r() - 0.5)) s.get(p);
  for (const p of people) { p.get(s); look(read(p.files, TEXT, TABLE), p.who); }
  look(read(shared(s), TEXT, TABLE), 'shared');
  return wrong.length ? [...wrong, ...steps] : [];
}
it.each(Array.from({ length: RUNS }, (_, i) => i + 1 + FROM))('run %i: every value is in its own row and column, or waits', (seed) => { expect(run(seed)).toEqual([]); });
