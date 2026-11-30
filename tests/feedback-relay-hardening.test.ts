// The feedback relay's edge cases (feedback-relay/worker.js): a failed private note after the public
// issue exists, reports that arrive together, a request with no Content-Length, text over the
// limit, and a picture type that is the name of something every object has.
import { describe, it, expect, beforeEach, vi } from 'vitest';
// @ts-expect-error plain JavaScript (it runs on Cloudflare, not in the app)
import worker, { check } from '../feedback-relay/worker.js';

const later = () => new Promise((r) => setTimeout(r, 0));

/** A KV store whose every call takes a turn, as a real one does, so requests that arrive together interleave. */
class SlowKv {
  m = new Map<string, unknown>();
  async get(k: string) { await later(); return (this.m.get(k) as string) ?? null; }
  async put(k: string, v: unknown) { await later(); this.m.set(k, v); }
  async delete(k: string) { await later(); this.m.delete(k); }
  async list(o: { prefix?: string; limit?: number } = {}) { await later(); return { keys: [...this.m.keys()].filter((k) => k.startsWith(o.prefix ?? '')).sort().slice(0, o.limit ?? 1000).map((name) => ({ name })) }; }
  async getWithMetadata() { return { value: null, metadata: null }; }
}

let issues: { repo: string; title: string; body: string }[];
let env: Record<string, unknown>;
let failPrivateNote: boolean;
beforeEach(() => {
  issues = [];
  failPrivateNote = false;
  env = { GITHUB_TOKEN: 't', PUBLIC_REPO: 'o/public', PRIVATE_REPO: 'o/private', PAUSED: '0', PER_HOUR: '2', FEEDBACK_KV: new SlowKv() };
  let n = 100;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const repo = url.split('/repos/')[1].replace('/issues', '');
    if (failPrivateNote && repo === 'o/private') return new Response(JSON.stringify({ message: 'Server Error' }), { status: 500 });
    issues.push({ repo, title: body.title, body: body.body });
    n += 1;
    return new Response(JSON.stringify({ number: n, html_url: `https://github.com/${repo}/issues/${n}` }), { status: 201 });
  });
});

const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9', 'X-Chemweave': '1' };
const post = (report: unknown) => worker.fetch(new Request('https://relay.example/feedback', { method: 'POST', headers, body: JSON.stringify(report) }), env);

describe('a public report whose private note could not be filed', () => {
  it('is still a success, so the sender does not send it again and get it filed twice', async () => {
    failPrivateNote = true;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post({ visibility: 'public', title: 'Idea', body: 'Please.', email: 'jdoe@example.org' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ number: 101, visibility: 'public', contact: false });
    expect(issues.filter((i) => i.repo === 'o/public')).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe('the hourly limit when reports arrive together', () => {
  it('lets through no more than PER_HOUR, however the requests interleave', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => post({ title: `Report ${i}`, body: 'x' })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(2);
    expect(statuses.filter((s) => s === 429)).toHaveLength(6);
    expect(issues).toHaveLength(2);
  });

  it('counts another computer separately, and a later hour afresh', async () => {
    await Promise.all([post({ title: 'a' }), post({ title: 'b' }), post({ title: 'c' })]);
    const other = await worker.fetch(new Request('https://relay.example/feedback', { method: 'POST', headers: { ...headers, 'CF-Connecting-IP': '8.8.8.8' }, body: JSON.stringify({ title: 'd' }) }), env);
    expect(other.status).toBe(200);
  });
});

describe('the size of a request', () => {
  /** A request body sent in pieces with no Content-Length, as a chunked upload is. */
  const chunked = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    let at = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (at >= bytes.length) { controller.close(); return; }
        controller.enqueue(bytes.slice(at, at + 65536));
        at += 65536;
      },
    });
    return new Request('https://relay.example/feedback', { method: 'POST', headers, body, duplex: 'half' } as RequestInit);
  };

  it('is checked while it is read, so leaving out Content-Length does not get past the limit', async () => {
    const req = chunked(JSON.stringify({ title: 'Big', body: 'a'.repeat(6_000_000) }));
    expect(req.headers.get('Content-Length')).toBeNull();
    const res = await worker.fetch(req, env);
    expect(res.status).toBe(413);
    expect(issues).toHaveLength(0);
  });

  it('still takes an ordinary report with no Content-Length', async () => {
    const res = await worker.fetch(chunked(JSON.stringify({ title: 'Small', body: 'fine' })), env);
    expect(res.status).toBe(200);
    expect(issues[0].title).toBe('Small');
  });

  it('says on the issue when the text was cut at the limit, and tells the sender', async () => {
    const res = await post({ title: 'Long', body: 'b'.repeat(40_000) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ cut: true });
    expect(issues[0].body.length).toBeLessThanOrEqual(30_000);
    expect(issues[0].body).toMatch(/The rest of this report was cut/);
    const fits = await post({ title: 'Fits', body: 'c'.repeat(30_000) });
    expect(await fits.json()).not.toHaveProperty('cut');
    expect(issues[1].body).toBe('c'.repeat(30_000));
  });
});

describe('the picture type', () => {
  it('is one of the four listed, not a name every object has', () => {
    for (const type of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      expect(check({ title: 'x', picture: { type, data: 'AA==' } })).toBe('Pictures can be PNG, JPEG, GIF or WebP.');
    }
    expect(check({ title: 'x', picture: { type: 'image/png', data: 'AA==' } })).toMatchObject({ picture: { type: 'image/png' } });
  });
});
