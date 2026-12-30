// @vitest-environment jsdom
//
// The cards of a row or column that one person of a shared SI project deleted while others typed in it: whose words they are said to be, and
// what the buttons say they do (coordinators #2886). The texts are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Table } from '../src/model';
import { Reviewer } from '../src/si/share/review';
import type { Reviewed } from '../src/si/share/session';
import { markIds } from '../src/si/table-ids';
import { deleteColumn, deleteRow, insertColumn, insertRow, tableIds } from '../src/si/tables';
import { SiMode } from '../src/ui/si-mode';
import { fixture } from './si-merge-fixture';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program } from './si-share-program';

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });
const T = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json', FILE = (p: Program): string => `${p.project.section(T).folder}/${TABLE}`;
type Cells = { rows: { text: string }[][] };

/** A, B and C share a project; `adder` adds a row or column, A deletes it, and `typists` type in it meanwhile. `order`: who saves first. `before`: who typed in it where everyone saw it, before that. */
async function deleted(kind: 'row' | 'column', adder: number, typists: readonly number[], order: readonly number[], before: readonly number[] = []): Promise<Program[]> {
  const cloud = new Cloud(), pcs = ['ONE', 'TWO', 'THREE'].map((n) => new Computer(cloud, n)), all: Program[] = [];
  pcs[0].put('P.chemsi', fixture()); settle(cloud);
  for (const [i, pc] of pcs.entries()) all.push(await new Program(pc, 'ABC'[i]).open());
  const edit = async (p: Program, f: (t: Table & Cells) => void): Promise<void> => { const o = JSON.parse((await p.folder.readText(FILE(p)))!); tableIds(o); f(o); markIds(o); await p.folder.writeText(FILE(p), JSON.stringify(o, null, 2) + '\n'); };
  const save = async (l: readonly Program[]): Promise<void> => { for (let i = 0; i < 3; i++) for (const p of l) { await p.live.save(); settle(cloud); } };
  await edit(all[adder], (t) => { if (kind === 'row') insertRow(t, 2); else insertColumn(t, 1); });
  await save(all);
  for (const n of before) { await edit(all[n], (t) => { t.rows[2][0].text = `old by ${'ABC'[n]}`; }); await save(all); }
  await edit(all[0], (t) => { if (kind === 'row') deleteRow(t, 2); else deleteColumn(t, 1); });
  for (const n of typists) await edit(all[n], (t) => { t.rows[2][1].text = `typed by ${'ABC'[n]}`; });
  await save(order.map((n) => all[n]));
  return all;
}
const cardsOf = (p: Program) => { const s = p.live.session; return new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who }).conflicts(); };

describe('a row or column deleted while others typed in it', () => {
  it('says who typed what is in it, not who added it', async () => {
    for (const kind of ['row', 'column'] as const) for (const adder of [0, 1]) for (const typists of [[1], [1, 2]]) for (const order of [[0, 1, 2], [2, 1, 0]]) {
      for (const [i, p] of (await deleted(kind, adder, typists, order)).entries()) {
        const me = 'ABC'[i], cards = cardsOf(p).filter((c) => [c.here, c.other].some((x) => x.text === 'Deleted'));
        expect(cards.length).toBeGreaterThan(0);
        for (const c of cards) {
          const [typed, by] = c.here.text === 'Deleted' ? [c.other, c.otherBy] : [c.here, c.hereBy];
          expect(typed.text, `${kind} added by ${'ABC'[adder]}, typed in by ${typists}, saved in order ${order}, seen by ${me}`).toContain(`typed by ${by || me}`);
        }
      }
    }
  }, 120_000);

  it('does not say it of someone whose text was there for everyone before', async () => {
    for (const [typed, was] of [[2, 1], [1, 2]]) for (const order of [[0, 1, 2], [2, 1, 0]]) for (const [i, p] of (await deleted('row', 0, [typed], order, [was])).entries()) {
      const c = cardsOf(p).find((x) => [x.here, x.other].some((y) => y.text === 'Deleted'))!;
      expect((c.here.text === 'Deleted' ? c.otherBy : c.hereBy) || 'ABC'[i], `typed in by ${typed}, saved in order ${order}, seen by ${i}`).toBe('ABC'[typed]);
    }
  }, 120_000);

  it('has buttons that say what happens to the row, and none that says whose version of it stays', async () => {
    const [a, b] = await deleted('row', 1, [1, 2], [0, 1, 2]), [, alone] = await deleted('row', 1, [1], [0, 1, 2]), titles: string[][] = [];
    for (const p of [a, b, alone]) {
      document.body.innerHTML = '<div id="work"></div>';
      const host: Record<string, unknown> = { contentsOf: () => null, pictureOf: () => '', smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null };
      const m = new SiMode(new Proxy(host, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
      m.show({ id: 1, mode: 'si', name: 'x', si: p.project, sheetState: { pick: { kind: 'project' } } } as never);
      p.live.show(m.screenOf(p.project, () => false));
      await m.showShared(p.project, p.live, async (f: () => Promise<Reviewed>) => f());
      await new Promise((r) => { setTimeout(r, 200); });
      titles.push([...new Set([...document.querySelectorAll<HTMLButtonElement>('.si-review-card button')].filter((x) => /^(Accept|Reject)/.test(x.textContent ?? '')).map((x) => x.title))].sort());
    }
    expect(titles).toEqual([
      ['Leave the row deleted', 'Put the row back, with what everyone typed in it'],
      // (it stays while someone else's card about it is open)
      ['Keep the row, with what everyone typed in it', 'Let C’s text in it go: the row is deleted when no one keeps it', 'Let your text in it go: the row is deleted when no one keeps it'],
      ['Delete the row', 'Keep the row, with what everyone typed in it'],
    ]);
  }, 60_000);
});
