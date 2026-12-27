// Rejecting others' changes in a shared SI project, and taking that back, over and over (src/si/merge/record.ts).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { compoundAnchor } from '../src/si/flag-threads';
import { type ConflictCard, type DoneCard, Reviewer, seenAll, type Seen, type UpdateCard } from '../src/si/share/review';
import { C, C2, enc, S } from './si-merge-helpers';
import { addEntry, stateAt } from '../src/si/merge/history';
import { undoing } from '../src/si/merge/record';
import { fixture } from './si-merge-fixture';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program, two } from './si-share-program';

type Both = Awaited<ReturnType<typeof two>>;
const reviewer = (p: Program): Reviewer => new Reviewer(p.live.session.state, p.live.session.who, { compound: () => null, isMine: (e) => e.who === p.live.session.who });
const sync = async (t: Both): Promise<void> => { for (let i = 0; i < 2; i++) for (const p of [t.b, t.a]) { await p.live.save(); settle(t.cloud); } };
const updates = (t: Both, was: Seen): UpdateCard[] => reviewer(t.a).open(was).filter((c): c is UpdateCard => c.type === 'update');
const rejected = (t: Both, was: Seen): DoneCard[] => reviewer(t.a).done(was).filter((c) => c.choice === 'rejected');
const at = compoundAnchor(C, 'yield');
const resolved = async (p: Program): Promise<boolean> => { const t = JSON.parse((await p.folder.readText('chemweave-flags.json')) ?? '{}') as { threads?: Record<string, { resolved?: unknown }> }; return !!t.threads?.[at]?.resolved; };
const flagged = async (p: Program): Promise<boolean> => { const o = JSON.parse((await p.folder.readText(`${p.project.compound(C).folder}/compound.json`))!) as { flags?: Record<string, unknown> }; return !!o.flags?.yield; };

describe('rejecting and reopening, again and again', () => {
  it('a deleted compound goes and comes back each time', async () => {
    const t = await two(), was = seenAll(t.a.live.session.state), isThere = (p: Program): boolean => { try { return !!p.project.compound(C2); } catch { return false; } };
    await t.b.project.deleteCompound(C2); await sync(t);
    for (let n = 0; n < 4; n++) {
      expect([n, updates(t, was).map((c) => c.did), rejected(t, was).length, isThere(t.a), isThere(t.b)]).toEqual([n, ['deleted'], 0, false, false]);
      expect((await t.a.live.review(updates(t, was)[0].reject)).isIn).toBe(true); await sync(t);
      expect([n, updates(t, was), rejected(t, was).length, isThere(t.a), isThere(t.b)]).toEqual([n, [], 1, true, true]);
      expect((await t.a.live.review(rejected(t, was)[0].reopen!)).isIn).toBe(true); await sync(t);
    }
  });
  for (const isResolve of [true, false]) it(`a comment with a reply is either open or resolved: ${isResolve ? 'resolved' : 'reopened'} by the other one`, async () => {
    const t = await two(), { b } = t;
    await b.project.setFlag(b.project.compound(C), 'yield', true, 'Weigh again'); await b.project.replyToFlag(at, 'Did it');
    if (!isResolve) await b.project.resolveFlag(at, true);
    await sync(t);
    const was = seenAll(t.a.live.session.state);
    await b.project.resolveFlag(at, isResolve); await sync(t);
    for (let n = 0; n < 3; n++) {
      for (const p of [t.a, t.b]) expect([n, await resolved(p), await flagged(p)]).toEqual([n, isResolve, !isResolve]);
      const got = await t.a.live.review(updates(t, was)[0].reject);
      expect([n, got.isIn, got.stuck]).toEqual([n, true, []]); await sync(t);
      for (const p of [t.a, t.b]) expect([n, await resolved(p), await flagged(p)]).toEqual([n, !isResolve, isResolve]);
      expect((await t.a.live.review(rejected(t, was)[0].reopen!)).stuck).toEqual([]); await sync(t);
    }
  });
  it('a comment that was deleted since doesn’t come back when a rejection is taken back', async () => {
    const t = await two(), { b } = t;
    await b.project.setFlag(b.project.compound(C), 'yield', true, 'Weigh again'); await b.project.replyToFlag(at, 'Did it'); await b.project.resolveFlag(at, true); await sync(t);
    const was = seenAll(t.a.live.session.state);
    await b.project.resolveFlag(at, false); await sync(t);
    await t.a.live.review(updates(t, was)[0].reject); await sync(t);
    const [card] = rejected(t, was);
    await b.project.deleteFlag(at); await sync(t);
    await t.a.live.review(card.reopen!); await sync(t);
    for (const p of [t.a, t.b]) expect([await flagged(p), await resolved(p)]).toEqual([false, false]);
  });
  it('what one person rejected and reopened, a third can reject', async () => {
    const t = await two(), was = seenAll(t.a.live.session.state);
    await t.b.project.deleteCompound(C2); await sync(t);
    await t.a.live.review(updates(t, was)[0].reject); await sync(t);
    await t.a.live.review(rejected(t, was)[0].reopen!); await sync(t);
    const { state } = t.a.live.session, s = stateAt(state, state.entries.length), e = state.entries.find((x) => !x.undid && x.changes.some((c) => c.key === `${C2}@in`))!;
    const { stuck, ...draft } = undoing(s, 'third', e, e.changes.filter((c) => c.key === `${C2}@in`));
    addEntry(s, { who: 'third', by: 'C', at: '2031-01-01T00:00:00Z' }, { ...draft, undid: e.id });
    expect([stuck, s.view(null).where(C2), s.view('third').where(C2)]).toEqual([[], 'live', 'live']);
  });
  it('a file that one person edited and another replaced can be decided again after Reopen', async () => {
    const t = await two(), notes = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`;
    await t.b.folder.writeBytes(notes(t.b), enc('One.')); await sync(t);
    const was = seenAll(t.a.live.session.state), open = (): ConflictCard[] => reviewer(t.a).open(was).filter((c): c is ConflictCard => c.type === 'conflict');
    await t.a.folder.writeBytes(notes(t.a), enc('One, and more.')); await t.b.folder.writeBytes(notes(t.b), Uint8Array.of(0xff, 0xfe, 0, 0x80)); await sync(t);
    for (const choice of ['accept', 'reject', 'accept', 'reject'] as const) {
      expect([choice, open().length]).toEqual([choice, 1]);
      expect((await t.a.live.review([{ decide: open()[0].id, choice }])).isIn).toBe(true); await sync(t);
      const cards = reviewer(t.a).done(was).filter((c) => c.of === 'conflict');
      expect([choice, open().length, cards.map((c) => c.choice)]).toEqual([choice, 0, [`${choice}ed`]]);
      const [mine, theirs] = await Promise.all([t.a, t.b].map((p) => p.folder.readBytes(notes(p))));
      expect([...mine!]).toEqual([...theirs!]);
      await t.a.live.review(cards[0].reopen!); await sync(t);
    }
  });
  for (const [name, start, mine, theirs] of [
    ['deleted and replaced', enc('One.'), null, Uint8Array.of(0xff, 0xfe, 0, 0x80)], ['replaced and deleted', enc('One.'), Uint8Array.of(0xff, 0xfe, 0, 0x80), null],
    ['made text and replaced', Uint8Array.of(0xff, 0xfe, 0, 0x81), enc('One.'), Uint8Array.of(0xff, 0xfe, 0, 0x80)],
  ] as const) it(`a file that was ${name} waits again after Reopen`, async () => {
    const t = await two(), at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, bytes = async (p: Program): Promise<string> => String(await p.folder.readBytes(at(p)));
    const put = async (p: Program, b: Uint8Array | null): Promise<void> => { if (b) await p.folder.writeBytes(at(p), b); else await p.folder.remove(at(p)); };
    await put(t.b, start); await sync(t);
    const was = seenAll(t.a.live.session.state), open = (): ConflictCard[] => reviewer(t.a).open(was).filter((c): c is ConflictCard => c.type === 'conflict'), got: Record<string, string[]> = { accept: [], reject: [] };
    await put(t.a, mine); await put(t.b, theirs); await sync(t);
    for (const choice of ['accept', 'reject', 'accept', 'reject'] as const) {
      expect([choice, open().length]).toEqual([choice, 1]);
      await t.a.live.review([{ decide: open()[0].id, choice }]); await sync(t);
      expect([choice, open().length, await bytes(t.a)]).toEqual([choice, 0, await bytes(t.b)]);
      got[choice].push(await bytes(t.a));
      await t.a.live.review(reviewer(t.a).done(was).filter((c) => c.of === 'conflict')[0].reopen!); await sync(t);
    }
    expect([new Set(got.accept).size, new Set(got.reject).size, got.accept[0] !== got.reject[0]]).toEqual([1, 1, true]);
  });
  it('a reply that went with a rejection returns with it, whatever was answered since', async () => {
    const t = await two(), { a, b } = t, replies = async (p: Program): Promise<string[]> => ((JSON.parse((await p.folder.readText('chemweave-flags.json')) ?? '{}') as { threads?: Record<string, { replies?: { text: string }[] }> }).threads?.[at]?.replies ?? []).map((r) => r.text);
    await b.project.setFlag(b.project.compound(C), 'yield', true, 'Weigh again'); await b.project.replyToFlag(at, 'Did it'); await sync(t);
    const was = seenAll(a.live.session.state);
    await b.project.resolveFlag(at, true); await sync(t);
    const reject = async (): Promise<void> => { await a.live.review(updates(t, was)[0].reject); await sync(t); }, reopen = async (): Promise<void> => { await a.live.review(rejected(t, was)[0].reopen!); await sync(t); };
    await reject();
    await b.project.replyToFlag(at, 'First'); await sync(t);
    await reopen(); await reject();
    expect(await replies(a)).toEqual(['Did it']);
    await new Promise((r) => { setTimeout(r, 1100); }); await b.project.replyToFlag(at, 'Second'); await sync(t);
    await reopen();
    for (const p of [a, b]) expect([...await replies(p)].sort()).toEqual(['Did it', 'First', 'Second']);
  });
});

interface Doing { a: Program; b: Program; undo(id: string): Promise<void>; all(): Promise<void>; flag(text: string): Promise<void> }
const last = (p: Program): string => p.live.session.state.entries.at(-1)!.id;
/** The comment in the field, and what each thread has: its resolved comment, and the replies. */
const comments = async (p: Program): Promise<[string | null, Record<string, (string | null)[]>]> => {
  const f = JSON.parse((await p.folder.readText('chemweave-flags.json')) ?? '{}') as { threads?: Record<string, { resolved?: { flag: { comment: string } }; replies?: { text: string }[] }> }, o = JSON.parse((await p.folder.readText(`${p.project.compound(C).folder}/compound.json`))!) as { flags?: Record<string, { comment: string }> };
  return [o.flags?.yield?.comment ?? null, Object.fromEntries(Object.entries(f.threads ?? {}).map(([k, x]) => [k.startsWith('n:') ? 'note' : 'main', [x.resolved?.flag.comment ?? null, ...(x.replies ?? []).map((r) => r.text)]]))];
};
/** Two answers of one person within a second count as one: a second goes by. */
const later = (): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 2000); };
afterEach(() => { vi.useRealTimers(); });
/** The older comment of the field, which has a thread of its own since a new one was written. */
const old = (p: Program): string => p.project.allFlags().find((f) => f.anchor.startsWith('n:'))!.anchor;
describe('a comment is in its field or resolved, and has its answers, whatever is rejected', () => {
  const cases: [string, (x: Doing) => Promise<void>, string | null, Record<string, (string | null)[]>][] = [
    ['a new one with a reply over a resolved one, answered since', async ({ a, b, undo, all, flag }) => { await flag('OLD'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.project.replyToFlag(at, 'r1'); await b.live.save(); const id = last(b); await all(); await a.project.replyToFlag(at, 'ANSWER'); await all(); await undo(id); }, 'NEW', {'main': [null, 'r1', 'ANSWER'], 'note': ['OLD']}],
    ['a new one over a resolved one with an answer, answered since', async ({ a, b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await all(); await b.project.replyToFlag(at, 'r1'); await all(); await undo(id); }, 'NEW', {'note': ['OLD', 'OLD-A'], 'main': [null, 'r1']}],
    ['a new one over a resolved one with an answer', async ({ a, b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await all(); await undo(id); }, null, {'main': ['OLD', 'OLD-A']}],
    ['put back, answered, and rejected again', async ({ a, b, undo, all, flag }) => { await flag('MINE'); await b.live.save(); const id = last(b); await all(); await undo(id); await undo(last(a)); await b.project.replyToFlag(at, 'ANSWER'); const x = last(a); await all(); await undo(x); }, 'MINE', {'main': [null, 'ANSWER']}],
    ['opened again, and its text changed since', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await b.project.resolveFlag(at, true); await all(); await b.project.resolveFlag(at, false); await b.live.save(); const id = last(b); await b.project.editFlagNote(at, null, 'M2'); await all(); await undo(id); }, 'M2', {'main': [null, 'r']}],
    ['resolved, and its text changed since', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const id = last(b); await b.project.editFlagNote(at, null, 'M2'); await all(); await undo(id); }, null, {'main': ['M2', 'r']}],
    ['opened again and deleted, and both rejected', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await b.project.resolveFlag(at, true); await all(); await b.project.resolveFlag(at, false); await b.live.save(); const id = last(b); await all(); await b.project.deleteFlag(at); await b.live.save(); const d = last(b); await all(); await undo(id); await undo(d); }, 'M', {'main': [null, 'r']}],
    ['without replies: a rejection taken back after it was answered, and the answer too', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.resolveFlag(at, true); await all(); await b.project.resolveFlag(at, false); await b.live.save(); const id = last(b); await all(); await undo(id); const r = last(a); await b.project.replyToFlag(at, 'ANSWER'); await all(); await undo(r); await undo(last(a)); }, null, {'main': ['M']}],
    ['without replies: opened again, and answered since', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.resolveFlag(at, true); await all(); await b.project.resolveFlag(at, false); await b.live.save(); const id = last(b); await all(); await b.project.replyToFlag(at, 'ANSWER'); await all(); await undo(id); }, 'M', {'main': [null, 'ANSWER']}],
    ['resolved and opened again, and both rejected', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const x = last(b); await b.project.resolveFlag(at, false); await b.live.save(); const y = last(b); await all(); await undo(y); await undo(x); }, 'M', {'main': [null, 'r']}],
    ['deleted while it was opened again by a rejection', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const x = last(b); await all(); await b.project.deleteFlag(at); await undo(x); }, 'M', {'main': [null, 'r']}],
    ['written, and answered since', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.live.save(); const x = last(b); await all(); await b.project.replyToFlag(at, 'ANSWER'); await all(); await undo(x); }, 'M', {'main': [null, 'ANSWER']}],
    ['deleted', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await all(); await b.project.deleteFlag(at); await b.live.save(); const x = last(b); await all(); await undo(x); }, 'M', {'main': [null, 'r']}],
    ['resolved while its text was changed', async ({ a, b, undo, all, flag }) => { await flag('M'); await b.project.replyToFlag(at, 'r'); await all(); await a.project.editFlagNote(at, null, 'M2'); await b.project.resolveFlag(at, true); await b.live.save(); const x = last(b); await all(); await undo(x); }, 'M2', {'main': [null, 'r']}],
    ['resolved, in a project that had no comments', async ({ b, undo, all, flag }) => { await flag('M'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const id = last(b); await all(); await undo(id); }, 'M', {}],
    ['resolved, in a project that had no comments, and its text changed since', async ({ b, undo, all, flag }) => { await flag('M'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const id = last(b); await b.project.editFlagNote(at, null, 'M2'); await all(); await undo(id); }, null, { 'main': ['M2'] }],
    ['a new one over a resolved one with an answer, deleted since', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await b.project.deleteFlag(at); await all(); await undo(id); }, null, { 'note': ['OLD', 'OLD-A'] }],
    ['a new one with a reply, in one save, over a resolved one with an answer', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); later(); await flag('NEW'); await b.project.replyToFlag(at, 'r1'); await b.live.save(); const id = last(b); await all(); await undo(id); }, null, { 'main': ['OLD', 'OLD-A'] }],
    ['a new one with a reply, in one save, over a resolved one', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.resolveFlag(at, true); await all(); later(); await flag('NEW'); await b.project.replyToFlag(at, 'r1'); await b.live.save(); const id = last(b); await all(); await undo(id); }, null, { 'main': ['OLD'] }],
    ['a new one over a resolved one that was answered since', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await all(); await b.project.resolveFlag(old(b), false); await b.project.replyToFlag(old(b), 'MORE'); await b.project.resolveFlag(old(b), true); await all(); await undo(id); }, 'NEW', { 'note': ['OLD', 'OLD-A', 'MORE'] }],
    ['a new one over a resolved one whose text was changed since', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await all(); await b.project.editFlagNote(old(b), null, 'OLD2'); await all(); await undo(id); }, 'NEW', { 'note': ['OLD2', 'OLD-A'] }],
    ['a new one over a resolved one that was deleted since', async ({ b, undo, all, flag }) => { await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await all(); await flag('NEW'); await b.live.save(); const id = last(b); await all(); await b.project.deleteFlag(old(b)); await all(); await undo(id); }, 'NEW', {}],
    ['resolved without replies, and rejected by both at once', async ({ a, b, undo, all, flag }) => { await flag('M'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const id = last(b); await all(); await b.live.review([{ undo: id }]); await undo(id); }, 'M', {}],
    ['resolved without replies, opened again by one and rejected by the other', async ({ b, undo, all, flag }) => { await flag('M'); await all(); await b.project.resolveFlag(at, true); await b.live.save(); const id = last(b); await all(); await b.project.resolveFlag(at, false); await undo(id); }, 'M', {}],
  ];
  for (const [name, act, open, threads] of cases) it(name, async () => {
    const t = await two(), { a, b } = t, all = (): Promise<void> => sync(t);
    await act({ a, b, all, flag: (text) => b.project.setFlag(b.project.compound(C), 'yield', true, text), undo: async (id) => { const before = await comments(a), got = await a.live.review([{ undo: id }]); if (!got.isIn) expect([got.stuck.length > 0, await comments(a)]).toEqual([true, before]); await all(); } });
    expect(await comments(a)).toEqual([open, threads]);
    // (deleted by who doesn't have it any more: it waits for their answer)
    expect([await comments(b), t.a.live.session.state.conflicts.filter((c) => c.state === 'open').length]).toEqual(name.startsWith('deleted while') ? [[open, {}], 1] : [[open, threads], 0]);
  });
});

it('a new comment over a resolved one is rejected by its own card, and the older one comes back to its place', async () => {
  const t = await two(), { a, b } = t, flag = (text: string): Promise<void> => b.project.setFlag(b.project.compound(C), 'yield', true, text);
  await flag('OLD'); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await sync(t);
  const was = seenAll(a.live.session.state); later(); await flag('NEW'); await b.project.replyToFlag(at, 'r1'); await sync(t);
  const card = updates(t, was).find((c) => JSON.stringify(c.parts).includes('NEW'))!;
  expect(await a.live.review(card.reject)).toMatchObject({ isIn: true, stuck: [] }); await sync(t);
  for (const p of [a, b]) expect(await comments(p)).toEqual([null, { main: ['OLD', 'OLD-A'] }]);
  expect(updates(t, was)).toEqual([]);
});

it('rejecting a comment by its own card leaves what the same save did to the older one of that field', async () => {
  for (const what of ['answered', 'opened', 'another resolved', 'deleted', 'both deleted'] as const) {
    const t = await two(), { a, b } = t, flag = (text: string): Promise<void> => b.project.setFlag(b.project.compound(C), 'yield', true, text);
    await flag('OLD'); await b.project.resolveFlag(at, true); if (what.endsWith('deleted')) await sync(t); await flag('NEW'); if (what === 'both deleted') await b.project.replyToFlag(at, 'on new'); const it2 = what === 'another resolved' ? await b.project.addFlagNote({ compound: C, field: 'yield' }, 'SECOND', true) : old(b); await sync(t);
    const was = seenAll(a.live.session.state);
    if (what === 'both deleted') await b.project.deleteFlag(at); else await b.project.replyToFlag(at, 'on new'); if (what === 'answered') { await b.project.resolveFlag(it2, false); await b.project.replyToFlag(it2, 'on older'); await b.project.resolveFlag(it2, true); } else if (what.endsWith('deleted')) await b.project.deleteFlag(it2); else await b.project.resolveFlag(it2, what === 'another resolved');
    await sync(t);
    const text = async (): Promise<string> => `${await a.folder.readText('chemweave-flags.json')}`, card = updates(t, was).find((c) => (what === 'both deleted' ? !JSON.stringify(c.reject).includes('threads/n:') : JSON.stringify(c.parts).includes('on new')))!, before = JSON.parse(await text()).threads[it2] as unknown;
    expect([what, await a.live.review(card.reject)]).toMatchObject([what, { isIn: true, stuck: [] }]); await sync(t);
    expect([(await text()).includes('on new'), JSON.parse(await text()).threads[it2]]).toEqual([what === 'both deleted', before]);
  }
});

describe('a new comment over a resolved one, and what the same save or a later one does to the older', () => {
  const fieldText = async (p: Program): Promise<string> => JSON.stringify(await comments(p));
  const start = async () => {
    const t = await two(), { b } = t, flag = (text: string): Promise<void> => b.project.setFlag(b.project.compound(C), 'yield', true, text);
    later(); await flag('OLD'); later(); await b.project.replyToFlag(at, 'OLD-A'); await b.project.resolveFlag(at, true); await sync(t); later();
    return { t, flag };
  };
  const count = (text: string, x: string): number => text.split(`"${x}"`).length - 1;
  for (const by of ['the whole save', 'its cards'] as const) for (const hasReply of [true, false]) it(`rejected, and that rejected, and again: ${by}${hasReply ? ', with an answer' : ''}`, async () => {
    const { t, flag } = await start(), { a, b } = t; let was = seenAll(a.live.session.state);
    await flag('NEW'); if (hasReply) await b.project.replyToFlag(at, 'r1'); await sync(t);
    const [withNew, answers] = [await comments(a), hasReply ? 1 : 0];
    for (const p of [a, b, a, b]) {
      const before = await fieldText(p);
      const e = p.live.session.state.entries.at(-1)!, steps = by === 'the whole save' ? [{ undo: e.id }] : reviewer(p).open(was).filter((c): c is UpdateCard => c.type === 'update').find((c) => c.what.startsWith('Comment') && c.reject.length)!.reject;
      was = seenAll(p.live.session.state); const got = await p.live.review(steps); await sync(t);
      const text = await fieldText(p); expect(await fieldText(p === a ? b : a)).toBe(text);
      expect([count(text, 'OLD'), count(text, 'OLD-A')]).toEqual([1, 1]);
      if (got.isIn) { expect([count(text, 'NEW'), count(text, 'r1')]).toEqual(count(before, 'NEW') || before.startsWith('["NEW"') ? [0, 0] : [1, answers]); if (text.startsWith('["NEW"')) expect(await comments(p)).toEqual(withNew); } else { expect(got.stuck.length).toBeGreaterThan(0); expect(text).toBe(before); }
      if (by === 'the whole save') expect(got.isIn).toBe(true);
    }
  });
  for (const what of ['edited', 'opened', 'answered', 'deleted'] as const) it(`the older one ${what} in the same save: nothing is lost or there twice`, async () => {
    const { t, flag } = await start(), { a, b } = t, was = seenAll(a.live.session.state);
    await flag('NEW'); const it2 = old(b);
    if (what === 'edited') await b.project.editFlagNote(it2, null, 'OLD2'); else if (what === 'deleted') await b.project.deleteFlag(it2); else await b.project.resolveFlag(it2, false);
    if (what === 'answered') { await b.project.replyToFlag(it2, 'MORE'); await b.project.resolveFlag(it2, true); }
    await sync(t);
    for (const card of updates(t, was).filter((c) => c.what.startsWith('Comment'))) {
      const before = await fieldText(a), got = await a.live.review(card.reject); await sync(t);
      const text = await fieldText(a); expect(await fieldText(b)).toBe(text); expect(count(text, 'OLD') + count(text, 'OLD2')).toBeLessThanOrEqual(1); expect(count(text, 'OLD-A')).toBeLessThanOrEqual(1);
      if (what !== 'deleted') expect(count(await a.folder.readText('chemweave-flags.json') ?? '', 'OLD-A')).toBe(1);
      if (!got.isIn) { expect(got.stuck.length).toBeGreaterThan(0); expect(text).toBe(before); }
    }
  });
});

describe('a comment that two people wrote on one field at once', () => {
  const start = async () => {
    const t = await two(), { a, b } = t, was = seenAll(a.live.session.state);
    await a.project.setFlag(a.project.compound(C), 'yield', true, 'MA'); later(); await b.project.setFlag(b.project.compound(C), 'yield', true, 'MB'); await a.live.save(); await b.live.save(); const mine = last(a); await sync(t);
    return { ...t, t, was, mine, open: () => a.live.session.state.conflicts.filter((c) => c.state === 'open'), said: async (): Promise<(string | null)[]> => [(await comments(a))[0], (await comments(b))[0]] };
  };
  it('one of them is there still when a rejection of the other is rejected', async () => {
    const { t, a, b, was, mine, said } = await start();
    expect((await b.live.review([{ undo: mine }])).isIn).toBe(true); await sync(t);
    const card = updates(t, was).find((c) => c.what.startsWith('Comment'))!;
    await a.live.review(card.reject); await sync(t);
    const now = await said(); expect(now).not.toContain(null); expect((await a.live.save()).problems.concat((await b.live.save()).problems)).toEqual([]);
  });
  it('the decision of one can be rejected by the other', async () => {
    let cards = 0;
    for (const choice of ['accept', 'reject'] as const) for (const n of [0, 1]) {
      const { t, a, b, open, said } = await start(), was = seenAll(a.live.session.state), [by, other] = n ? [b, a] : [a, b], before = await said();
      expect(open()).toHaveLength(1);
      await by.live.review([{ decide: open()[0].id, choice }]); await sync(t); expect(open()).toEqual([]);
      // (none when it is as the other one has it)
      const card = reviewer(other).open(was).filter((c): c is UpdateCard => c.type === 'update').find((c) => c.what.startsWith('Comment')); if (!card) continue;
      expect([choice, n, await other.live.review(card.reject)]).toMatchObject([choice, n, { isIn: true, stuck: [] }]); await sync(t);
      expect([choice, n, open().length, await said()]).toEqual([choice, n, 1, before]); cards++;
    }
    expect(cards).toBeGreaterThan(1);
  });
});

describe('three people', () => {
  const three = async () => {
    const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2', 'OFFICE'].map((n) => new Computer(cloud, n)); pcs[0].put('P.chemsi', fixture()); settle(cloud);
    const all = await Promise.all(pcs.map((p, i) => new Program(p, 'ABC'[i]).open()));
    return { all, sync: async () => { for (let i = 0; i < 3; i++) for (const p of all) { await p.live.save(); settle(cloud); } } };
  };
  for (const what of ['added', 'deleted', 'changed'] as const) describe(`each can reject and reopen the same change: ${what}`, () => {
    let round: (n: number) => Promise<void>;
    beforeAll(async () => {
      const { all, sync } = await three(), [a, b, c] = all; await a.set(C, '11'); await sync();
      const was = seenAll(a.live.session.state), before = b.get(C2);
      const id = what === 'added' ? (await b.project.addCompound(S)).id : C2; if (what === 'deleted') await b.project.deleteCompound(C2); else if (what === 'changed') await b.set(C2, '99');
      await sync();
      const now = (p: Program): unknown => { try { return what === 'changed' ? p.get(id) : !!p.project.compound(id); } catch { return false; } }, is = what === 'changed' ? '99' : what === 'added', not = what === 'changed' ? before : what !== 'added';
      round = async (n) => {
        const p = [a, c, a, c, c][n];
        const [card, ...more] = reviewer(p).open(was).filter((x): x is UpdateCard => x.type === 'update');
        expect([all.map(now), more.length, reviewer(p).done(was).filter((x) => x.choice === 'rejected').length]).toEqual([[is, is, is], 0, 0]);
        expect(await p.live.review(card.reject)).toMatchObject({ isIn: true, stuck: [], left: [] }); await sync();
        const [back, ...others] = reviewer(p).done(was).filter((x) => x.choice === 'rejected');
        expect([all.map(now), others.length]).toEqual([[not, not, not], 0]);
        expect(await p.live.review(back.reopen!)).toMatchObject({ isIn: true, stuck: [], left: [] }); await sync();
      };
    });
    // (a test each, going on from the one before: all five in one came close to the time limit)
    for (const [n, who] of ['the first person', 'the third', 'the first again', 'the third again', 'the third once more'].entries()) it(who, () => round(n));
  });
  for (const nth of [0, 1]) for (const first of ['accept', 'reject'] as const) it(`a file that one edited and two replaced: the other one waits still (${first} ${nth + 1})`, async () => {
    const { all, sync } = await three(), [a] = all, at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, bytes = [enc('One, more.'), Uint8Array.of(0xff, 0xfe, 0, 0x81), Uint8Array.of(0xff, 0xfe, 0, 0x82)];
    await a.folder.writeBytes(at(a), enc('One.')); await sync();
    const was = seenAll(a.live.session.state), open = (): ConflictCard[] => reviewer(a).open(was).filter((x): x is ConflictCard => x.type === 'conflict');
    for (const [i, p] of all.entries()) await p.folder.writeBytes(at(p), bytes[i]);
    await sync();
    const { id } = open()[nth], other = open()[1 - nth].id, second = first === 'accept' ? 'reject' : 'accept';
    const decide = async (choice: 'accept' | 'reject'): Promise<void> => { await a.live.review([{ decide: id, choice }]); await sync(); expect(open().map((c) => c.id)).toEqual([other]); /* (theirs stays on the others' pages while it waits) */ expect([choice, ...(await a.folder.readBytes(at(a)))!]).toEqual([choice, ...bytes[choice === 'accept' ? nth + 1 : 0]]); };
    await decide(first);
    await a.live.review(reviewer(a).done(was).filter((x) => x.of === 'conflict')[0].reopen!); await sync();
    expect(open().map((c) => c.id).sort()).toEqual([id, other].sort());
    await decide(second);
    await a.live.review([{ decide: other, choice: 'accept' }]); await sync();
    expect(open()).toEqual([]);
    for (const p of all) expect([...(await p.folder.readBytes(at(p)))!]).toEqual([...bytes[2 - nth]]);
  });
  for (const order of ['01', '10', '01 the other way', '10 the other way']) for (const last of ['accept', 'reject'] as const) it(`a file that one edited and two replaced: both decided, both reopened and decided again (${order}, ${last})`, async () => {
    const { all, sync } = await three(), [a] = all, at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, bytes = [enc('One, more.'), Uint8Array.of(0xff, 0xfe, 0, 0x81), Uint8Array.of(0xff, 0xfe, 0, 0x82)];
    await a.folder.writeBytes(at(a), enc('One.')); await sync();
    for (const [i, p] of all.entries()) await p.folder.writeBytes(at(p), bytes[i]);
    await sync();
    const open = (): string[] => a.live.session.state.conflicts.filter((c) => c.state === 'open').map((c) => c.id), ids = open(), made: string[] = [], [x, y] = [...order.slice(0, 2)].map((n) => ids[+n]), [then, last2] = order.length > 2 ? [y, x] : [x, y];
    for (const id of [x, y]) { const { made: m } = await a.live.review([{ decide: id, choice: 'accept' }]); made.push(...m); await sync(); }
    expect(open()).toEqual([]);
    for (const id of made.reverse()) { expect(await a.live.review([{ undo: id }])).toMatchObject({ isIn: true, stuck: [] }); await sync(); }
    expect(open().sort()).toEqual([...ids].sort());
    await a.live.review([{ decide: then, choice: last }]); await sync(); expect(open()).toEqual([last2]);
    await a.live.review([{ decide: last2, choice: last }]); await sync(); expect(open()).toEqual([]);
    for (const p of all) expect([...(await p.folder.readBytes(at(p)))!]).toEqual([...bytes[last === 'accept' ? 1 + ids.indexOf(last2) : 0]]);
  });
  // (the contents of a file that a person put there, by the first letter: one that can't be read as text, a text, or none)
  for (const by of ['bbd', 'btd', 'tbd', 'dbb', 'dbt']) for (const first of ['accept', 'reject'] as const) it(`a file that two replaced and one deleted: what was put there waits when the deletion is decided first (${by}, ${first})`, async () => {
    const { all, sync } = await three(), [a] = all, at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, bin = (i: number): Uint8Array => Uint8Array.of(0xff, 0xfe, 0, 0x81 + i);
    await a.folder.writeBytes(at(a), enc('One.')); await sync();
    const was = seenAll(a.live.session.state), open = () => a.live.session.state.conflicts.filter((c) => c.state === 'open');
    for (const [i, p] of all.entries()) if (by[i] === 'd') await p.folder.remove(at(p)); else await p.folder.writeBytes(at(p), by[i] === 'b' ? bin(i) : enc(`Other ${i}.`));
    await sync();
    const who = all[by.indexOf('d')].live.session.who, { id } = open().find((c) => c.who === who)!, waits = (): string[] => open().flatMap((c) => [...c.accept, ...c.reject].map(([, e]) => `${e}`));
    // (what those who can't have it as text put there)
    const theirs = all.flatMap((p, i) => (by[i] === 'b' ? [p.live.session.state.entries.filter((e) => e.who === p.live.session.who).pop()!.id] : []));
    const decide = async (choice: 'accept' | 'reject'): Promise<void> => {
      expect(await a.live.review([{ decide: id, choice }])).toMatchObject({ isIn: true }); await sync();
      expect([open().some((c) => c.id === id), theirs.filter((e) => !waits().includes(e))]).toEqual([false, []]);
    };
    await decide(first);
    await a.live.review(reviewer(a).done(was).filter((x) => x.of === 'conflict')[0].reopen!); await sync();
    expect(open().map((c) => c.id)).toContain(id);
    await decide(first === 'accept' ? 'reject' : 'accept');
    // (the last of those that wait is taken)
    // bounded: each round decides one of at most three
    for (let l = open(); l.length; l = open()) { await a.live.review([{ decide: l[l.length - 1].id, choice: 'accept' }]); await sync(); }
    const ends = await Promise.all(all.map(async (p) => [...((await p.folder.exists(at(p))) ? (await p.folder.readBytes(at(p)))! : [])].join()));
    expect(new Set(ends).size).toBe(1); expect(all.flatMap((_, i) => (by[i] === 'b' ? [bin(i).join()] : []))).toContain(ends[0]);
    for (const p of all) expect((await p.live.save()).problems).toEqual([]);
  });
  for (const isNote of [true, false]) it(`rejecting the first comment of a project takes nobody else's with it: ${isNote ? 'a note on a section' : 'a flag with an answer'}`, async () => {
    const { all, sync } = await three(), [a, b, c] = all; await a.set(C, '11'); await sync();
    if (isNote) await b.project.addFlagNote({ section: S }, 'Buy more', true); else { await b.project.setFlag(b.project.compound(C), 'yield', true, 'Weigh'); await b.project.replyToFlag(at, 'Did it'); }
    await b.live.save(); const { id } = b.live.session.state.entries.at(-1)!; await sync();
    // (a third person wrote about something else meanwhile)
    await c.project.setFlag(c.project.compound(C2), 'yield', true, 'Odd'); await c.project.replyToFlag(compoundAnchor(C2, 'yield'), 'Again'); await c.live.save();
    expect(await a.live.review([{ undo: id }])).toMatchObject({ isIn: true, stuck: [] }); await sync();
    for (const p of all) {
      const text = `${await p.folder.readText('chemweave-flags.json')}`;
      expect([['Again', 'Buy more', 'Did it'].filter((x) => text.includes(x)), p.live.session.state.conflicts.filter((x) => x.state === 'open').length, (await p.live.save()).problems]).toEqual([['Again'], 0, []]);
    }
  });
});
