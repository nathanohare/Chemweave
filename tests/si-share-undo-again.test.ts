// Rejecting others' changes in a shared SI project, and taking that back, over and over (src/si/merge/record.ts).
import { describe, expect, it } from 'vitest';
import { compoundAnchor } from '../src/si/flag-threads';
import { type ConflictCard, type DoneCard, Reviewer, seenAll, type Seen, type UpdateCard } from '../src/si/share/review';
import { C, C2, enc } from './si-merge-helpers';
import { addEntry, stateAt } from '../src/si/merge/history';
import { undoing } from '../src/si/merge/record';
import { settle } from './si-share-cloud';
import { type Program, two } from './si-share-program';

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
