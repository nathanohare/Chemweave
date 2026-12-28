// Shared SI projects: what one person wrote on a resolved comment stays with that comment when another opens it, or
// another comment of the field, at the same time.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseFlagFile, setOlderApart } from '../src/si/flag-threads';
import { C } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { two } from './si-share-program';

const later = (): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 2000); };
afterEach(() => { vi.useRealTimers(); });

describe('a resolved comment opened by one person while another changes it', () => {
  it('keeps the change', async () => {
    const t = await two(), { a, b } = t;
    const sync = async (): Promise<void> => { for (let i = 0; i < 3; i++) for (const p of [a, b]) { await p.live.save(); settle(t.cloud); } };
    await a.project.setFlag(a.project.compound(C), 'yield', true, 'first'); later();
    await b.project.setFlag(b.project.compound(C), 'yield', true, 'second');
    await b.project.resolveFlag(`c:${C}/yield`, true);
    await sync(); later();
    const of = (p: typeof a) => p.project.allFlags().find((f) => f.flag.comment.startsWith('second'))!;
    await a.project.resolveFlag(of(a).anchor, false); later();
    await b.project.editFlagNote(of(b).anchor, null, 'second, changed');
    await sync();
    for (const p of [a, b]) expect(p.project.allFlags().flatMap((f) => [f.flag.comment, ...f.thread.replies.map((r) => r.text)]).sort()).toEqual(['first', 'second', 'second, changed']);
    // (who changed it is not recorded: the kept text is signed as the comment is, not as whoever resolved it)
    const got = of(a), kept = got.thread.replies.find((r) => r.text === 'second, changed')!;
    expect([kept.by, kept.at]).toEqual([got.flag.by, got.flag.at]);
  });
});

describe('an answer to a resolved comment', () => {
  const open = { comment: 'new', by: 'B', at: '2026-01-02T00:00:00' };
  const file = (reply: object) => parseFlagFile(JSON.stringify({ version: 1, threads: { 'c:x/yield': { replies: [reply], resolved: { by: 'B', at: '2026-01-03T00:00:00', flag: { comment: 'old', by: 'A', at: '2026-01-01T00:00:00' } } } } }))!;
  it('stays with it when a newer comment of the field turns out to be open', () => {
    const f = file({ text: 'thanks', by: 'B', at: '2026-01-04T00:00:00', to: '2026-01-01T00:00:00' });
    setOlderApart(f, () => open);
    expect(f.threads['c:x/yield']).toBeUndefined();
    expect(Object.values(f.threads).flatMap((t) => t.replies.map((r) => r.text))).toEqual(['thanks']);
  });

  it('goes by its time where the comment it names is gone', () => {
    const f = file({ text: 'thanks', by: 'B', at: '2026-01-01T12:00:00', to: 'gone' });
    setOlderApart(f, () => open);
    expect(f.threads['c:x/yield']).toBeUndefined();
    expect(Object.values(f.threads).flatMap((t) => t.replies.map((r) => r.text))).toEqual(['thanks']);
  });

  it('says which comment it answers', async () => {
    const t = await two(), { a } = t;
    await a.project.setFlag(a.project.compound(C), 'yield', true, 'check');
    await a.project.resolveFlag(`c:${C}/yield`, true);
    await a.project.replyToFlag(`c:${C}/yield`, 'done');
    const got = a.project.allFlags()[0];
    expect(got.thread.replies[0].to).toBe(got.thread.resolved!.flag.at);
  });
});
