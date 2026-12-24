// Deciding about others' changes in a shared SI project (Session.review): conflicts, updates put
// back, Reopen and Undo, with several people's programs on one synchronized folder.
import { describe, expect, it } from 'vitest';
import { undoSteps } from '../src/si/share/review';
import { C, C2 } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { type Program, two } from './si-share-program';

/** Both typed a yield apart; B's went into the project first when `first` is 'b'. */
async function clash(first: 'a' | 'b' = 'a') {
  const t = await two(), { cloud, a, b } = t, [x, y] = first === 'a' ? [a, b] : [b, a];
  await a.set(C, '94'); await b.set(C, '91');
  await x.live.save(); settle(cloud); await y.live.save(); settle(cloud); await x.live.save(); settle(cloud);
  return t;
}
const open = (p: Program) => p.live.session.state.conflicts.filter((c) => c.state === 'open');
const yields = (...l: Program[]) => l.map((p) => p.get(C));
async function round(t: { cloud: Parameters<typeof settle>[0]; a: Program; b: Program }) { for (let i = 0; i < 2; i++) for (const p of [t.a, t.b]) { await p.live.save(); settle(t.cloud); } }

describe('review of others’ changes', () => {
  for (const first of ['a', 'b'] as const) for (const by of ['a', 'b'] as const) for (const choice of ['accept', 'reject'] as const) it(`settles a conflict for everyone (${first}’s went in first, ${by}: ${choice}), and Undo opens it again`, async () => {
    const t = await clash(first), me = t[by];
    expect(yields(t.a, t.b)).toEqual(['94', '91']);
    const [c] = open(me), waiting = c.who === t.a.live.session.who ? '94' : '91', want = choice === 'accept' ? waiting : waiting === '94' ? '91' : '94';
    const got = await me.live.review([{ decide: c.id, choice, note: 'Weighed again' }]);
    expect(got).toMatchObject({ isIn: true, left: [], stuck: [], missing: [], problems: [] });
    expect([me.get(C), open(me)]).toEqual([want, []]);
    // (not with the others before a save)
    expect(me.live.isWhole).toBe(false);
    await round(t);
    expect([...yields(t.a, t.b), open(t.a).length, open(t.b).length]).toEqual([want, want, 0, 0]);
    const other = t[by === 'a' ? 'b' : 'a'];
    expect(other.live.session.state.conflicts.map((x) => x.decisions.map((d) => [d.by, d.note]))).toEqual([[[by.toUpperCase(), 'Weighed again']]]);
    expect((await me.live.review(undoSteps(got.made), true)).isIn).toBe(true);
    expect([me.get(C), open(me).length]).toEqual([by === 'a' ? '94' : '91', 1]);
    await round(t);
    expect([...yields(t.a, t.b), open(t.a).length, open(t.b).length]).toEqual(['94', '91', 1, 1]);
  });

  it('puts back what someone changed, and Undo has it again', async () => {
    const t = await two(), { cloud, a, b } = t, was = a.get(C);
    await b.set(C, '82'); await b.set(C2, '83'); await b.live.save(); settle(cloud); await a.live.sync();
    const [e] = a.live.session.state.entries, keys = e.changes.map((c) => c.key).filter((k) => k.startsWith(C + ':'));
    const got = await a.live.review([{ undo: e.id, keys, note: { text: 'The first was right', about: keys } }]);
    expect([got.isIn, a.get(C), a.get(C2)]).toEqual([true, was, '83']);
    await round(t);
    expect([b.get(C), b.get(C2), b.live.session.state.entries.at(-1)!.note?.text]).toEqual([was, '83', 'The first was right']);
    await a.live.review(undoSteps(got.made), true); await round(t);
    expect([a.get(C), b.get(C)]).toEqual(['82', '82']);
  });

  it('leaves what was changed again since, and does nothing at all when asked for the whole', async () => {
    const { cloud, a, b } = await two();
    await b.set(C, '82'); await b.live.save(); settle(cloud); await a.live.sync();
    const [e] = a.live.session.state.entries;
    await a.set(C, '85');
    expect(await a.live.review([{ undo: e.id }], true)).toMatchObject({ isIn: false, made: [] });
    expect([a.get(C), a.live.session.state.entries.length]).toEqual(['85', 2]);
    expect((await a.live.review([{ undo: e.id }])).left).toHaveLength(1);
    expect(a.get(C)).toBe('85');
  });

  it('does nothing while something is typed, and says so', async () => {
    const { a, b, ...t } = await clash(), [c] = open(a);
    a.isBusy = true;
    const got = await a.live.review([{ decide: c.id, choice: 'accept' }]);
    expect(got).toMatchObject({ isIn: false, made: [], problems: [{ what: 'later' }] });
    expect([a.get(C), open(a).length]).toEqual(['94', 1]);
    a.isBusy = false;
    expect((await a.live.review([{ decide: c.id, choice: 'accept' }])).isIn).toBe(true);
    await round({ a, b, ...t });
    expect(yields(a, b)).toEqual(['91', '91']);
  });

  it('keeps a decision through a crash', async () => {
    const t = await clash(), [c] = open(t.a);
    await t.a.live.review([{ decide: c.id, choice: 'accept' }]);
    await t.a.again();
    expect([t.a.get(C), open(t.a).length]).toEqual(['91', 0]);
    await round(t);
    expect([...yields(t.a, t.b), open(t.b).length]).toEqual(['91', '91', 0]);
  });
});
