// A field of a shared SI project with a comment that is open and an older one that is resolved in the
// same thread: how two people's changes can come together (src/si/flag-threads.ts, `setOlderApart`).
import { afterEach, expect, it, vi } from 'vitest';
import { compoundAnchor, emptyFlagFile, setOlderApart } from '../src/si/flag-threads';
import { type DoneCard, Reviewer, seenAll } from '../src/si/share/review';
import { C } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { type Program, two } from './si-share-program';

const at = compoundAnchor(C, 'yield');
const later = (): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 2000); };
afterEach(() => { vi.useRealTimers(); });
const flag = async ({ project }: Program, text: string): Promise<void> => { later(); await project.setFlag(project.compound(C), 'yield', true, text); };
const answer = async ({ project }: Program, text: string): Promise<void> => { later(); await project.replyToFlag(at, text); };
const list = ({ project }: Program): string[] => project.allFlags().map((f) => [f.resolved ? 'resolved' : 'open', f.flag.comment, ...f.thread.replies.map((r) => r.text)].join(' ')).sort();
async function pair(): Promise<{ a: Program; b: Program; sync: () => Promise<void>; open: () => number }> {
  const t = await two(), { a, b } = t;
  return { a, b, open: () => a.live.session.state.conflicts.filter((c) => c.state === 'open').length, sync: async () => { for (let i = 0; i < 3; i++) for (const p of [a, b]) { expect((await p.live.save()).problems).toEqual([]); settle(t.cloud); } } };
}
const undoLast = async (p: Program, i = 1): Promise<void> => { await p.live.review([{ undo: p.live.session.state.entries.at(-i)!.id }]); };

it('one person flags a field while another flags it and resolves that: both are listed', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await b.project.resolveFlag(at, true); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, ['open A1', 'resolved B1']]);
  // whatever is done with the open one, the other stays
  await answer(a, 'more'); later(); await a.project.resolveFlag(at, true); await sync();
  for (const p of [a, b]) expect(list(p)).toEqual(['resolved A1 more', 'resolved B1']);
});
for (const how of ['delete', 'unflag', 'resolve'] as const) it(`an older comment is not lost when the open one goes: ${how}`, async () => {
  const { a, b, sync } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await b.project.resolveFlag(at, true); await sync(); later();
  if (how === 'delete') await b.project.deleteFlag(at); else if (how === 'unflag') await b.project.setFlag(b.project.compound(C), 'yield', false); else await b.project.resolveFlag(at, true);
  await sync();
  for (const p of [a, b]) expect(list(p)).toEqual(how === 'resolve' ? ['resolved A1', 'resolved B1'] : ['resolved B1']);
});
it('a new comment is changed while the save that wrote it is rejected: the older one is listed too, on both computers', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'OLD'); await answer(a, 'to old'); later(); await a.project.resolveFlag(at, true); await sync();
  await flag(b, 'NEW'); await sync();
  later(); await a.project.editFlagNote(at, null, 'NEW2'); await undoLast(b); await sync();
  expect(open()).toBe(0);
  for (const p of [a, b]) expect(list(p)).toEqual(['open NEW2', 'resolved OLD to old']);
  later(); await b.project.resolveFlag(at, true); await sync();
  for (const p of [a, b]) expect(list(p)).toEqual(['resolved NEW2', 'resolved OLD to old']);
});
it('both set the same older comment apart at once: it is there once', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await b.project.resolveFlag(at, true); await sync();
  await answer(a, 'from A'); await answer(b, 'from B'); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, ['open A1 from A from B', 'resolved B1']]);
});
for (const how of ['text', 'assistant'] as const) for (const first of ['change', 'resolve'] as const) for (const choice of ['accept', 'reject'] as const) for (const answered of ['', ', answered before', ', answered when changed', ', answered when resolved'] as const) it(`a comment that one changed and one resolved: ${choice}, Reopen and decide again (${first} first, ${how}${answered})`, async () => {
  const { a, b, sync, open } = await pair(), [p, q] = first === 'change' ? [a, b] : [b, a], { session } = a.live;
  await flag(a, 'OLD'); if (answered.endsWith('before')) await answer(b, 'more'); await sync(); const was = seenAll(session.state);
  if (answered.endsWith('changed')) await answer(p, 'more'); if (answered.endsWith('resolved')) await answer(q, 'more');
  later(); await (how === 'text' ? p.project.editFlagNote(at, null, 'NEW') : p.project.setFlag(p.project.compound(C), 'yield', true, 'NEW', { by: 'Assistant', at: '2027-01-01T00:00:00' })); later(); await q.project.resolveFlag(at, true); await sync();
  // (an answer that the one who resolved it hadn't seen is a question of its own, which stays)
  const more = answered.endsWith('changed') ? 1 : 0; expect(open()).toBe(1 + more);
  const id = session.state.conflicts.find((c) => c.state === 'open' && c.kind === 'value')!.id, asked = list(a);
  await a.live.review([{ decide: id, choice }]); await sync(); const decided = list(a); expect(open()).toBe(more);
  const card = new Reviewer(session.state, session.who, { compound: () => null, isMine: (e) => e.who === session.who }).done(was).find((x): x is DoneCard => x.of === 'conflict')!;
  expect(await a.live.review(card.reopen!)).toMatchObject({ isIn: true, stuck: [] }); await sync(); expect([open(), list(a)]).toEqual([1 + more, asked]);
  await a.live.review([{ decide: id, choice }]); await sync();
  for (const x of [a, b]) expect([open(), list(x)]).toEqual([more, decided]);
});
it('the same comment, changed by one and resolved by the other, is still one', () => {
  const f = emptyFlagFile(), was = { comment: 'Old', by: 'A', at: '2026-01-01T10:00:00' };
  f.threads[at] = { replies: [], resolved: { by: 'B', at: '2026-01-01T11:00:00', flag: was } };
  expect([setOlderApart(f, () => ({ ...was, comment: 'New' })), Object.keys(f.threads)]).toEqual([false, [at]]);
});
it('an answer is with the comment it was written for, or with both when that can’t be told', () => {
  const run = (open: string, resolved: string, written = '2026-01-01T09:00:00'): string[] => {
    const f = emptyFlagFile(), r = (text: string, h: string) => ({ text, by: 'A', at: `2026-01-01T${h}:00` });
    f.threads[at] = { replies: [r('early', '09:30'), r('between', '10:30'), r('late', '12:00')], resolved: { by: 'B', at: resolved, flag: { comment: 'Old', by: 'B', at: written } } };
    setOlderApart(f, () => ({ comment: 'New', by: 'A', at: open }));
    return Object.entries(f.threads).map(([a, t]) => `${a === at ? 'open' : 'older'} ${t.replies.map((x) => x.text).join()}`).sort();
  };
  expect(run('2026-01-01T10:00:00', '2026-01-01T11:00:00')).toEqual(['older early,between', 'open between,late']);
  expect(run('2026-01-01T11:30:00', '2026-01-01T11:00:00')).toEqual(['older early,between', 'open late']);
  // (the resolved one can be the newer of the two)
  expect(run('2026-01-01T09:00:00', '2026-01-01T11:00:00', '2026-01-01T10:00:00')).toEqual(['older between', 'open early,between,late']);
  // (by a clock that is wrong: before either was written)
  expect(run('2026-01-01T10:00:00', '2026-01-01T11:00:00', '2026-01-01T10:00:00')).toEqual(['older early,between', 'open early,between,late']);
  // (an answer to one that was resolved already, before the new one was written)
  expect(run('2026-01-01T13:00:00', '2026-01-01T10:00:00')).toEqual(['older early,between,late']);
  expect(run('', '')).toEqual(['older early,between,late', 'open early,between,late']);
});
it('two older comments with the same name and no time are both kept', () => {
  const f = emptyFlagFile(), old = (comment: string) => ({ replies: [], resolved: { by: 'B', at: '', flag: { comment, by: 'A', at: '' } } });
  f.threads[at] = old('Y'); f.threads[at.replace('c:', 'n:') + '/f-1'] = old('X');
  setOlderApart(f, () => ({ comment: 'Z', by: 'A', at: '' }));
  expect(Object.values(f.threads).map((t) => t.resolved?.flag.comment).sort()).toEqual(['X', 'Y']);
});
it('answers written while two comments were open are not lost with either of them', async () => {
  const { a, b, sync } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await answer(b, 'to B1'); later(); await b.project.resolveFlag(at, true); await sync();
  later(); await a.project.deleteFlag(at); await sync();
  for (const p of [a, b]) expect(list(p)).toEqual(['resolved B1 to B1']);
});
it('an open comment that the assistant replaces keeps its answers', async () => {
  const { a, b, sync } = await pair();
  await flag(a, 'A1'); await answer(a, 'to A1'); await flag(b, 'B1'); later(); await b.project.resolveFlag(at, true); await sync(); later();
  await a.project.setFlag(a.project.compound(C), 'yield', true, 'A2', { by: 'Assistant', at: '2027-01-01T00:00:00' }); await sync();
  for (const p of [a, b]) expect(list(p)).toContain('open A2 to A1');
});
it('reopening by the field’s own thread never writes over the comment that is open there', async () => {
  const { a, b, sync } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await b.project.resolveFlag(at, true); await sync();
  await a.project.resolveFlag(at, false); await sync();
  for (const p of [a, b]) expect(list(p)).toEqual(['open A1', 'resolved B1']);
});
for (const what of ['answer', 'delete', 'resolve'] as const) it(`a save that also set an older comment apart can be rejected: ${what}`, async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'A1'); await flag(b, 'B1'); await b.project.resolveFlag(at, true); await sync(); const was = list(a);
  if (what === 'answer') await answer(b, 'more'); else { later(); if (what === 'delete') await b.project.deleteFlag(at); else await b.project.resolveFlag(at, true); }
  await sync(); expect(list(a)).not.toEqual(was); await undoLast(a); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, was]);
});
it('thousands of comments are listed fast', () => {
  const f = emptyFlagFile(), t = performance.now();
  for (let i = 0; i < 4000; i++) f.threads[compoundAnchor(`c${i}`, 'yield')] = { replies: [], resolved: { by: 'B', at: '2026-01-01T11:00:00', flag: { comment: 'Old', by: 'B', at: '2026-01-01T09:00:00' } } };
  expect(setOlderApart(f, () => ({ comment: 'New', by: 'A', at: '2026-01-01T10:00:00' }))).toBe(true);
  expect(performance.now() - t).toBeLessThan(1500);
});

/** Someone's cards of what others did since `was`, and what they decided. */
const cardsOf = (p: Program, was: ReturnType<typeof seenAll>) => { const r = new Reviewer(p.live.session.state, p.live.session.who, { compound: () => null, isMine: (e) => e.who === p.live.session.who }); return { open: r.open(was).filter((c) => c.type === 'update'), done: r.done(was).filter((c) => !!c.reopen) }; };
it('a comment resolved and a new one written in one save: the new one can be rejected by its card', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'OLD'); await sync(); const was = seenAll(a.live.session.state);
  later(); await b.project.resolveFlag(at, true); await flag(b, 'NEW'); await sync();
  expect(list(a)).toEqual(['open NEW', 'resolved OLD']);
  const card = cardsOf(a, was).open.find((c) => JSON.stringify(c.parts).includes('NEW'))!;
  expect(await a.live.review(card.reject)).toMatchObject({ isIn: true, stuck: [] }); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, ['open OLD']]);
});
it('a new comment written and an older one deleted in one save: rejected and reopened again and again', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'OLD0'); later(); await a.project.resolveFlag(at, true); await flag(a, 'OLD1'); later(); await a.project.resolveFlag(at, true); await sync(); const was = seenAll(a.live.session.state);
  later(); await b.project.deleteFlag(b.project.allFlags().find((f) => f.flag.comment === 'OLD0')!.anchor); await flag(b, 'NEW'); await sync(); const now = list(a);
  for (let k = 0; k < 4; k++) {
    later(); const card = cardsOf(a, was).open.find((c) => JSON.stringify(c.parts).includes('NEW'))!;
    expect([k, await a.live.review(card.reject)]).toMatchObject([k, { isIn: true, stuck: [] }]); await sync(); expect([k, list(a), list(b)]).toEqual([k, ['resolved OLD1'], ['resolved OLD1']]);
    later(); expect([k, await a.live.review(cardsOf(a, was).done.at(-1)!.reopen!)]).toMatchObject([k, { isIn: true, stuck: [] }]); await sync(); expect([k, open(), list(a), list(b)]).toEqual([k, 0, now, now]);
  }
});
for (const choice of [null, 'accept'] as const) it(`an older comment deleted and put back by one while the other moved it, who deletes it later with an answer to the new one: rejecting the answer leaves it deleted once the question is answered (the question: ${choice ?? 'open'})`, async () => {
  const { a, b, sync, open } = await pair(), settleOnly = async (p: Program): Promise<void> => { expect((await p.live.save()).problems).toEqual([]); };
  await flag(a, 'OLD'); later(); await a.project.resolveFlag(at, true); await sync();
  // (neither has the other's yet)
  later(); await a.project.deleteFlag(at); await settleOnly(a); later(); await undoLast(a); await flag(b, 'NEW'); await sync();
  // (whether the move is right is asked: the other one had to do with it too)
  expect([open(), list(b)]).toEqual([1, ['open NEW', 'resolved OLD']]);
  if (choice) { await a.live.review([{ decide: a.live.session.state.conflicts.find((c) => c.state === 'open')!.id, choice }]); await sync(); expect([open(), list(b)]).toEqual([0, ['open NEW', 'resolved OLD']]); }
  const was = seenAll(a.live.session.state);
  await answer(b, 'answer'); later(); await b.project.deleteFlag(b.project.allFlags().find((f) => f.flag.comment === 'OLD')!.anchor); await sync(); expect(list(a)).toEqual(['open NEW answer']);
  const card = cardsOf(a, was).open.find((c) => JSON.stringify(c.parts).includes('answer'))!;
  expect(await a.live.review(card.reject)).toMatchObject({ isIn: true, stuck: [] }); await sync();
  // (while the question is open, each computer shows its own person's side; the answer settles it)
  if (!choice) {
    expect([open(), list(a), list(b)]).toEqual([1, ['open NEW', 'resolved OLD'], ['open NEW']]);
    await a.live.review([{ decide: a.live.session.state.conflicts.find((c) => c.state === 'open')!.id, choice: 'accept' }]); await sync();
  }
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, ['open NEW']]);
});
it('both reject a new comment at once: it stays rejected until both reopen it', async () => {
  const { a, b, sync, open } = await pair();
  await flag(a, 'OLD'); later(); await a.project.resolveFlag(at, true); await sync(); const was = seenAll(a.live.session.state);
  await flag(a, 'NEW'); await sync(); const id = a.live.session.state.entries.at(-1)!.id, now = list(a);
  later(); await a.live.review([{ undo: id }]); await b.live.review([{ undo: id }]); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, ['resolved OLD']]);
  const own = a.live.session.state.entries.filter((e) => e.changes.some((c) => c.undo === id) && e.who === a.live.session.who).at(-1)!.id;
  later(); await b.live.review(cardsOf(b, was).done.at(-1)!.reopen!); await sync(); expect(list(b)).toEqual(['resolved OLD']);
  later(); expect(await a.live.review([{ undo: own }])).toMatchObject({ isIn: true, stuck: [] }); await sync();
  for (const p of [a, b]) expect([open(), list(p)]).toEqual([0, now]);
});
it('an older comment that is open again in a thread of its own stays open there, with its answers', () => {
  const flag = { comment: 'Old', by: 'B', at: '2026-01-01T09:00:00' }, r = (text: string, h: string) => ({ text, by: 'A', at: `2026-01-01T${h}:00` });
  const file = () => { const f = emptyFlagFile(); f.threads[at] = { replies: [r('to old', '09:30')], resolved: { by: 'B', at: '2026-01-01T09:40:00', flag } }; return f; };
  const open = () => ({ comment: 'New', by: 'A', at: '2026-01-01T10:00:00' });
  // where it is put, on any computer
  const first = file(); setOlderApart(first, open); const own = Object.keys(first.threads)[0];
  expect(own).not.toBe(at);
  // (another comment of the same second is not it)
  const other = file(); other.notes[`${own}x`] = { ...flag, comment: 'Another' }; setOlderApart(other, open);
  expect([other.notes[`${own}x`].comment, other.threads[own].resolved?.flag.comment]).toEqual(['Another', 'Old']);
  for (const anchor of [own, `${own}x`]) {
    const f = file(); f.notes[anchor] = { ...flag }; f.threads[anchor] = { replies: [r('since', '11:00')] };
    expect(setOlderApart(f, open)).toBe(true);
    expect([Object.keys(f.notes), Object.keys(f.threads)]).toEqual([[anchor], [anchor]]);
    expect(f.threads[anchor].resolved).toBeUndefined();
    expect(f.threads[anchor].replies.map((x) => x.text).sort()).toEqual(['since', 'to old']);
  }
  // with no answers yet, and one changed since it was opened again
  const g = file(); g.notes[own] = { ...flag, comment: 'Old, changed' };
  setOlderApart(g, open);
  expect([g.notes[own].comment, g.threads[own].replies.map((x) => x.text), g.threads[own].resolved]).toEqual(['Old, changed', ['to old'], undefined]);
});
it('an older comment that was changed in the thread of its own keeps its new text and its answers', () => {
  const flag = { comment: 'Old', by: 'B', at: '2026-01-01T09:00:00' }, r = (text: string, h: string) => ({ text, by: 'A', at: `2026-01-01T${h}:00` });
  const f = emptyFlagFile(), again = () => { f.threads[at] = { replies: [r('to old', '09:30')], resolved: { by: 'B', at: '2026-01-01T09:40:00', flag } }; setOlderApart(f, () => ({ comment: 'New', by: 'A', at: '2026-01-01T10:00:00' })); };
  again(); const own = Object.keys(f.threads)[0];
  f.threads[own].resolved!.flag = { ...flag, comment: 'Old, changed' }; f.threads[own].replies.push(r('since', '11:00'));
  again();
  expect([Object.keys(f.threads), f.threads[own].resolved!.flag.comment, f.threads[own].replies.map((x) => x.text)]).toEqual([[own], 'Old, changed', ['to old', 'since']]);
});
