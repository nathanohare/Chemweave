// Shared SI projects: an answer to a resolved comment stays with that comment.
import { describe, expect, it } from 'vitest';
import { parseFlagFile, setOlderApart } from '../src/si/flag-threads';
import { C } from './si-merge-helpers';
import { two } from './si-share-program';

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
