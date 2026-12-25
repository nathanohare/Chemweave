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
for (const first of ['change', 'resolve'] as const) for (const choice of ['accept', 'reject'] as const) it(`a comment that one changed and one resolved: ${choice}, Reopen and decide again (${first} first)`, async () => {
  const { a, b, sync, open } = await pair(), [p, q] = first === 'change' ? [a, b] : [b, a], { session } = a.live;
  await flag(a, 'OLD'); await sync(); const was = seenAll(session.state);
  later(); await p.project.editFlagNote(at, null, 'NEW'); later(); await q.project.resolveFlag(at, true); await sync(); expect(open()).toBe(1);
  const id = session.state.conflicts.find((c) => c.state === 'open')!.id, asked = list(a);
  await a.live.review([{ decide: id, choice }]); await sync(); const decided = list(a); expect(open()).toBe(0);
  const card = new Reviewer(session.state, session.who, { compound: () => null, isMine: (e) => e.who === session.who }).done(was).find((x): x is DoneCard => x.of === 'conflict')!;
  expect(await a.live.review(card.reopen!)).toMatchObject({ isIn: true, stuck: [] }); await sync(); expect([open(), list(a)]).toEqual([1, asked]);
  await a.live.review([{ decide: id, choice }]); await sync();
  for (const x of [a, b]) expect([open(), list(x)]).toEqual([0, decided]);
});
it('the same comment, changed by one and resolved by the other, is still one', () => {
  const f = emptyFlagFile(), was = { comment: 'Old', by: 'A', at: '2026-01-01T10:00:00' };
  f.threads[at] = { replies: [], resolved: { by: 'B', at: '2026-01-01T11:00:00', flag: was } };
  expect([setOlderApart(f, C, 'yield', { ...was, comment: 'New' }), Object.keys(f.threads)]).toEqual([false, [at]]);
});
