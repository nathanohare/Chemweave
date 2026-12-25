// Three people change one file of a shared SI project at once, each by replacing, editing or deleting it, and
// the questions about it are decided, reopened and decided again in any order (src/si/merge/record.ts, `decisionOn`).
// SI_FILES_RUNS and SI_FILES_FROM run others.
import { expect, it } from 'vitest';
import type { Conflict } from '../src/si/merge/engine';
import { type DoneCard, Reviewer, seenAll } from '../src/si/share/review';
import { fixture } from './si-merge-fixture';
import { C, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program } from './si-share-program';

const FROM = Number(process.env.SI_FILES_FROM ?? 1), RUNS = Number(process.env.SI_FILES_RUNS ?? 20);
const random = (seed: number) => (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const DOES = ['binary', 'text', 'edit', 'delete'] as const;

for (let seed = FROM; seed < FROM + RUNS; seed++) it(`a file that three people changed at once, decided and reopened: ${seed}`, async () => {
  const next = random(seed * 7919), pick = <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)], does = [pick(DOES), pick(DOES), pick(DOES)];
  const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2', 'OFFICE'].map((n) => new Computer(cloud, n)); pcs[0].put('P.chemsi', fixture()); settle(cloud);
  const all = await Promise.all(pcs.map((p, i) => new Program(p, 'ABC'[i]).open())), [a] = all, { state } = a.live.session, log: string[] = [does.join()];
  const sync = async (): Promise<void> => { for (let i = 0; i < 3; i++) for (const p of all) { const { problems } = await p.live.save(); if (i === 2) expect([log, problems]).toEqual([log, []]); settle(cloud); } };
  const at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, read = async (p: Program): Promise<string> => ((await p.folder.exists(at(p))) ? [...(await p.folder.readBytes(at(p)))!].join() : 'none');
  await a.folder.writeBytes(at(a), enc('One.\nTwo.\nThree.\n')); await sync(); const was = seenAll(state);
  for (const [i, p] of all.entries()) {
    if (does[i] === 'delete') await p.folder.remove(at(p));
    else await p.folder.writeBytes(at(p), does[i] === 'binary' ? Uint8Array.of(0xff, 0xfe, 0, 0x81 + i) : enc(does[i] === 'text' ? `${'XYZ'[i]} other words ${i}.\n` : ['One A.\nTwo.\nThree.\n', 'One.\nTwo B.\nThree.\n', 'One.\nTwo.\nThree C.\n'][i]));
  }
  await sync();
  const open = (): Conflict[] => a.live.session.state.conflicts.filter((c) => c.state === 'open'), what = (c: Conflict): string => c.id.replace(/_[0-9a-z]{20,}/g, '');
  /** What was put there by the others in a file of its own, whose question isn't about what was decided. */
  const waits = (but: Conflict | null): string[] => open().filter((c) => c.id !== but?.id && c.accept[0][0].endsWith('@file') && a.live.session.state.version(c.accept[0][0], c.accept[0][1]!)?.value).map((c) => `${c.accept[0][1]}`);
  const decide = async (c: Conflict): Promise<void> => {
    const choice = pick(['accept', 'reject'] as const), others = waits(c); log.push(`${choice} ${what(c)}`);
    expect([log, await a.live.review([{ decide: c.id, choice }])]).toMatchObject([log, { isIn: true }]); await sync();
    const now = open(), there = new Set(now.flatMap((x) => [...x.accept, ...x.reject].map(([, e]) => `${e}`)));
    expect([log, now.some((x) => x.id === c.id), others.filter((e) => !there.has(e))]).toEqual([log, false, []]);
  };
  for (let k = 0; k < 7; k++) {
    const l = open(), done = new Reviewer(a.live.session.state, a.live.session.who, { compound: () => null, isMine: (e) => e.who === a.live.session.who }).done(was).filter((x): x is DoneCard => x.of === 'conflict' && !!x.reopen);
    if (l.length && (next() < 0.6 || !done.length)) await decide(pick(l));
    else if (done.length) { const x = pick(done); log.push(`reopen ${x.id.replace(/_[0-9a-z]{20,}/g, '')}`); await a.live.review(x.reopen!); await sync(); }
  }
  // bounded: each round decides one question
  for (let n = 0; open().length; n++) { expect([log, n]).toEqual([log, Math.min(n, 12)]); await decide(open()[0]); }
  expect([log, new Set(await Promise.all(all.map(read))).size]).toEqual([log, 1]);
}, 30_000);
