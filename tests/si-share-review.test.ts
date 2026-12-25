// Deciding about others' changes in a shared SI project (Session.review): conflicts, updates put
// back, Reopen and Undo, with several people's programs on one synchronized folder.
import { describe, expect, it } from 'vitest';
import { Reviewer, undoSteps } from '../src/si/share/review';
import { C, C2, S } from './si-merge-helpers';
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

  it('shows what was on this person’s page as the old version of someone else’s decision', async () => {
    const t = await clash(), { cloud, a, b } = t;
    const [c] = open(b);
    await b.live.review([{ decide: c.id, choice: 'accept' }]);
    await b.live.save(); settle(cloud); await a.live.sync();
    const s = a.live.session, r = new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who });
    // (A had 94 on the page and B's decision put 91 there: the card says 94 was there, not what both were made from)
    expect(r.updates(() => true).flatMap((u) => u.parts.map((p) => [p.old?.text, p.now?.text]))).toEqual([['94%', '91%']]);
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

  const cards = (p: Program) => new Reviewer(p.live.session.state, p.live.session.who, { compound: () => null, isMine: (e) => e.who === p.live.session.who });
  const NEW = { base: {}, cards: {} };

  it('puts back what came in several saves, with Undo, Redo and Reopen', async () => {
    const { cloud, a, b } = await two(), was = a.get(C2);
    for (const v of ['50', '51', '52']) { await b.set(C2, v); await b.live.save(); }
    settle(cloud); await a.live.sync();
    const got = await a.live.review(cards(a).updates(() => true)[0].reject);
    expect([got.isIn, a.get(C2)]).toEqual([true, was]);
    const undo = await a.live.review(undoSteps(got.made), true);
    expect([undo.isIn, a.get(C2)]).toEqual([true, '52']);
    const redo = await a.live.review(undoSteps(undo.made), true);
    expect([redo.isIn, a.get(C2)]).toEqual([true, was]);
    const [done] = cards(a).done(NEW).filter((c) => c.choice === 'rejected');
    expect((await a.live.review(done.reopen!, true)).isIn).toBe(true);
    expect([a.get(C2), cards(a).done(NEW)]).toEqual(['52', []]);
  });

  it('leaves what someone else decided meanwhile as it is, and says so', async () => {
    const t = await clash(), [c] = open(t.a), [d] = open(t.b);
    await t.b.live.review([{ decide: d.id, choice: 'reject' }]); await round(t);
    const now = yields(t.a, t.b), n = t.a.live.session.state.entries.length;
    expect(await t.a.live.review([{ decide: c.id, choice: 'accept' }])).toMatchObject({ isIn: false, left: [{ decide: c.id }] });
    expect([yields(t.a, t.b), t.a.live.session.state.entries.length]).toEqual([now, n]);
  });

  it('has one card again for a compound that was added, taken out and put back, which takes it out again', async () => {
    const { cloud, a, b } = await two(), c = await b.project.addCompound(S, undefined, 'Benzamide');
    await b.live.save(); settle(cloud); await a.live.sync();
    const has = () => a.project.compounds.some((x) => x.id === c.id), list = () => cards(a).updates(() => true).filter((x) => x.owner === c.id).map((x) => x.did);
    expect([has(), list()]).toEqual([true, ['added']]);
    const take = () => a.live.review(cards(a).updates(() => true).find((x) => x.did === 'added')!.reject);
    const got = await take();
    expect([got.isIn, has()]).toEqual([true, false]);
    await a.live.review(undoSteps(got.made), true);
    expect([has(), list()]).toEqual([true, ['added']]);
    expect([(await take()).isIn, has()]).toEqual([true, false]);
  });
});
