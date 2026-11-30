// The live link's queue (LiveLink in src/live/link.ts): whether a request may be carried out is
// decided when it arrives, not when its turn comes, so one sent before the person allowed its
// assistant is never carried out, even if they allow it while the request waits behind others.
// Tauri is a stand-in here: requests are handed to the link as the app's events would be.

import { describe, it, expect, vi } from 'vitest';
import type { LiveHost, LivePrefs } from '../src/live/link';

const tauri = vi.hoisted(() => ({
  handler: null as null | ((e: { payload: { id: number; call: unknown; at?: number } }) => void),
  replies: new Map<number, Record<string, unknown>>(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: { id?: number; answer?: string }) => {
    if (cmd === 'live_reply') tauri.replies.set(args.id!, JSON.parse(args.answer!) as Record<string, unknown>);
    return cmd === 'live_set' ? 1234 : undefined;
  },
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_name: string, h: typeof tauri.handler) => { tauri.handler = h; return () => {}; },
}));

const { LiveLink, REQUEST_LIFE_MS } = await import('../src/live/link');

const settle = () => new Promise((r) => setTimeout(r, 0));

let nextId = 1;
/** Send a request as the app would; its id, to find the answer by. */
function send(call: Record<string, unknown>, at?: number): number {
  const id = nextId++;
  tauri.handler!({ payload: { id, call, ...(at !== undefined ? { at } : {}) } });
  return id;
}

function setUp(prefs: LivePrefs) {
  let answerNow: (a: 'once') => void = () => {};
  let finishRead: () => void = () => {};
  const made: string[] = [];
  const asked: string[] = [];
  const host: LiveHost = {
    prefs: () => prefs,
    savePrefs: () => {},
    tabs: () => [],
    // (a slow read, finished by hand)
    read: () => new Promise((r) => { finishRead = () => r({ name: 'Canvas 1', kind: 'Canvas', front: true, cdxml: '<CDXML/>', selected: [] }); }),
    insert: async (_c, _r, who) => { made.push(who); return 'Added the drawing.'; },
    text: async () => 'Added the text.',
    siRead: async () => ({ title: 'Example SI' }),
    siChange: async () => 'Set the field.',
    ask: (who) => { asked.push(who); return new Promise((r) => { answerNow = r; }); },
  };
  return { host, made, asked, answer: (a: 'once') => answerNow(a), finishRead: () => finishRead() };
}

describe('live link: the queue', () => {
  it('never carries out a request sent before its assistant was allowed, even one waiting behind a slow call', async () => {
    const t = setUp({ on: true, allowed: ['B'] });
    const link = new LiveLink(t.host);
    expect(await link.apply(true)).toBeNull();
    // (B, allowed, reads slowly; A's first change arrives while B's read is under way)
    const slow = send({ client: 'B', op: 'read' });
    await settle();
    const first = send({ client: 'A', op: 'insert', cdxml: '<CDXML/>' });
    await settle();
    // (answered at once, though B's read is still going)
    expect(tauri.replies.get(first)?.waiting).toBe(true);
    expect(tauri.replies.has(slow)).toBe(false);
    expect(t.asked).toEqual(['A']);
    // (allowed while A's request would still have been waiting behind B's)
    t.answer('once');
    await settle();
    t.finishRead();
    await settle();
    expect(tauri.replies.get(slow)?.name).toBe('Canvas 1');
    expect(t.made).toEqual([]);
    // (sent again, after the person allowed it, it is done)
    const again = send({ client: 'A', op: 'insert', cdxml: '<CDXML/>' });
    await settle();
    expect(tauri.replies.get(again)).toEqual({ done: 'Added the drawing.' });
    expect(t.made).toEqual(['A']);
  });

  it('carries out nothing let through before the link was turned off, nor a request that came too long ago', async () => {
    const t = setUp({ on: true, allowed: ['B'] });
    const link = new LiveLink(t.host);
    await link.apply(true);
    const slow = send({ client: 'B', op: 'read' });
    await settle();
    const queued = send({ client: 'B', op: 'insert', cdxml: '<CDXML/>' });
    await settle();
    // (turned off and on again while the insert waits its turn)
    await link.apply(false);
    await link.apply(true);
    t.finishRead();
    await settle();
    expect(tauri.replies.has(slow)).toBe(true);
    expect(tauri.replies.get(queued)?.error).toMatch(/off/);
    expect(t.made).toEqual([]);
    // (the app took it more than REQUEST_LIFE_MS ago: the time the app gives is used, not when the page got it)
    const old = send({ client: 'B', op: 'insert', cdxml: '<CDXML/>' }, Date.now() - REQUEST_LIFE_MS - 5_000);
    await settle();
    expect(tauri.replies.get(old)?.error).toMatch(/waited too long/);
    expect(t.made).toEqual([]);
  });
});
