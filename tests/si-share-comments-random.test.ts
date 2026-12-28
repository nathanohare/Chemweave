// Random histories of comments on one field of a shared SI project: two people write, answer, resolve,
// change and delete them, and reject and reopen each other's saves (src/si/merge/record.ts, `wholeComments`).
// SI_COMMENTS_RUNS and SI_COMMENTS_FROM run others.
import { afterEach, expect, it, vi } from 'vitest';
import { compoundAnchor } from '../src/si/flag-threads';
import { stateAt } from '../src/si/merge/history';
import { type DoneCard, Reviewer, seenAll, type UpdateCard } from '../src/si/share/review';
import { C } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { type Program, two } from './si-share-program';

const FROM = Number(process.env.SI_COMMENTS_FROM ?? 1), RUNS = Number(process.env.SI_COMMENTS_RUNS ?? 20), at = compoundAnchor(C, 'yield');
const random = (seed: number) => (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const reviewer = (p: Program): Reviewer => new Reviewer(p.live.session.state, p.live.session.who, { compound: () => null, isMine: (e) => e.who === p.live.session.who });
/** Two answers of one person within a second count as one: a second goes by. */
const later = (): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 2000); };
afterEach(() => { vi.useRealTimers(); });
/** Every comment and answer that the program shows. */
const said = (p: Program): string[] => p.project.allFlags().flatMap((f) => [f.flag.comment ?? '', ...f.thread.replies.map((r) => r.text)]).filter(Boolean);
/** What is shown twice, but for an answer that is with two comments of the field because both were there when it was written (flag-threads.ts, `setOlderApart`). */
const twice = (p: Program): string[] => { const l = said(p), all = p.project.allFlags(); return l.filter((x, i) => l.indexOf(x) !== i && all.filter((f) => f.thread.replies.filter((r) => r.text === x && r.at >= f.flag.at).length === 1).length !== 2); };
/** One thing that someone does with the comments of the field. */
async function change({ project }: Program, next: () => number, pick: <T>(l: readonly T[]) => T, names: { n: number }): Promise<void> {
  later();
  const l = project.allFlags(), x = l.length ? pick(l) : null, w = next(), text = `N${++names.n}`;
  if (!x || w < 0.25) { if (l.some((f) => f.anchor === at && !f.thread.resolved)) await project.addFlagNote({ compound: C, field: 'yield' }, text, next() < 0.5); else await project.setFlag(project.compound(C), 'yield', true, text); }
  else if (w < 0.5) await project.replyToFlag(x.anchor, text);
  else if (w < 0.78) await project.resolveFlag(x.anchor, !x.thread.resolved);
  else if (w < 0.9) await project.editFlagNote(x.anchor, null, text);
  else await project.deleteFlag(x.anchor);
}
/** What is in the files that no comment should be: open and resolved at once, or answers without their comment. */
async function broken(p: Program): Promise<string[]> {
  const o = JSON.parse((await p.folder.readText('chemweave-flags.json')) ?? '{}') as { threads?: Record<string, { resolved?: { flag: { by?: string; at?: string } }; replies?: unknown[] }>; notes?: Record<string, unknown> };
  const c = JSON.parse((await p.folder.readText(`${p.project.compound(C).folder}/compound.json`))!) as { flags?: Record<string, { by?: string; at?: string }> };
  /** (another one that is open in the same thread is listed beside it) */
  const isOther = (k: string, r: { by?: string; at?: string }): boolean => k === at && !!c.flags?.yield && (r.by !== c.flags.yield.by || r.at !== c.flags.yield.at);
  return Object.entries(o.threads ?? {}).flatMap(([k, t]) => { const isOpen = k === at ? !!c.flags?.yield : !!o.notes?.[k]; return isOpen === !!t.resolved && !(t.resolved && isOther(k, t.resolved.flag)) && (isOpen || t.replies?.length) ? [k] : []; });
}

for (let seed = FROM; seed < FROM + RUNS; seed++) it(`comments, answers and rejections, one after another: ${seed}`, async () => {
  const next = random(seed * 7919), t = await two(), { a, b } = t, pick = <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)];
  const sync = async (): Promise<void> => { for (let i = 0; i < 2; i++) for (const p of [b, a]) { await p.live.save(); settle(t.cloud); } };
  const names = { n: 0 };
  for (let round = 0; round < 6; round++) {
    const p = pick([a, b]), seen = seenAll(a.live.session.state);
    for (let k = 1 + Math.floor(next() * 3); k > 0; k--) await change(p, next, pick, names);
    await sync();
    for (let k = Math.floor(next() * 3); k > 0; k--) {
      const q = pick([a, b]), { state } = q.live.session, es = [...state.entries], before = said(q), way = next();
      if (!es.length) break;
      const cards = reviewer(q).open(seen).filter((c): c is UpdateCard => c.type === 'update' && c.reject.length > 0), done = reviewer(q).done(seen).filter((c): c is DoneCard => !!c.reopen);
      const steps = way < 0.4 && cards.length ? pick(cards).reject : way < 0.6 && done.length ? pick(done).reopen! : [{ undo: es[Math.max(0, es.length - 1 - Math.floor(next() * 3))].id }];
      await q.live.review(steps);
      const now = said(q), isTwice = twice(q); await sync();
      // everything is there once, and only what one of these saves made go or come did the opposite
      const around = steps.map((x) => { const i = es.findIndex((e) => 'undo' in x && e.id === x.undo); return [i, i + 1].map((count) => [...stateAt(state, count).view(es[i].who).items.values()].map((it) => String(it.value)).join(' ')); });
      const did = (text: string, isGone: boolean): boolean => around.some((l) => { const [was, then] = l.map((x) => x.includes(`"${text}"`)); return isGone ? !was && then : was && !then; });
      expect({ twice: isTwice, lost: before.filter((x) => !now.includes(x) && !did(x, true)), back: now.filter((x) => !before.includes(x) && !did(x, false)), other: said(a).sort().join() === said(b).sort().join() }).toEqual({ twice: [], lost: [], back: [], other: true });
    }
    for (const q of [a, b]) expect([await broken(q), (await q.live.save()).problems]).toEqual([[], []]);
    // (nobody did anything at the same time)
    expect(a.live.session.state.conflicts.filter((c) => c.state === 'open')).toEqual([]);
  }
}, 30_000);

// (and seed 9021: a comment typed again after it was taken off, then decided by the other one, refused to save)
for (const seed of new Set([...Array.from({ length: Math.ceil(RUNS / 2) }, (_, i) => FROM + i), 9021])) it(`comments, answers and rejections at the same time: ${seed}`, async () => {
  const next = random(seed * 104729), t = await two(), { a, b } = t, pick = <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)];
  const open = (): string[] => a.live.session.state.conflicts.filter((c) => c.state === 'open').map((c) => c.id);
  const sync = async (): Promise<void> => { const l = pick([[a, b], [b, a]]); for (let i = 0; i < 3; i++) for (const p of l) { expect((await p.live.save()).problems).toEqual([]); settle(t.cloud); } };
  /** (one that somebody reopened while the other set it apart is kept as both: rejecting a later change to one of them brings that text back) */
  const both = new Set<string>(), names = { n: 0 }, note = (): void => { for (const p of [a, b]) for (const x of twice(p)) both.add(x); };
  for (let round = 0; round < 4; round++) {
    const seen = seenAll(a.live.session.state);
    for (const p of pick([[a, b], [b, a]])) for (let k = 1 + Math.floor(next() * 2); k > 0; k--) await change(p, next, pick, names);
    await sync(); note();
    for (const q of pick([[a], [b], [a, b]])) {
      const cards = reviewer(q).open(seen).filter((c): c is UpdateCard => c.type === 'update' && c.reject.length > 0);
      if (cards.length) await q.live.review(pick(cards).reject);
      expect(twice(q).filter((x) => !both.has(x))).toEqual([]);
    }
    await sync();
    // (every question can be decided, and then both have the same)
    for (let l = open(), k = 0; l.length; l = open(), k++) { expect(k).toBeLessThan(20); expect(await pick([a, b]).live.review([{ decide: pick(l), choice: pick(['accept', 'reject'] as const) }])).toMatchObject({ isIn: true }); await sync(); note(); }
    expect(said(a).sort()).toEqual(said(b).sort());
  }
}, 30_000);
