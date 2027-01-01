// The feedback relay (feedback-relay/worker.js): files a report from Send Feedback as an issue in
// the private or public repo, keeps the email off public issues, and turns away spam.
import { describe, it, expect, beforeEach, vi } from 'vitest';
// @ts-expect-error plain JavaScript (it runs on Cloudflare, not in the app)
import worker, { check, pixelsOnly } from '../feedback-relay/worker.js';

class Kv {
  m = new Map<string, { v: unknown; meta?: unknown }>();
  async get(k: string) { return (this.m.get(k)?.v as string) ?? null; }
  async put(k: string, v: unknown, o?: { metadata?: unknown }) { this.m.set(k, { v, meta: o?.metadata }); }
  async getWithMetadata(k: string) { const e = this.m.get(k); return { value: e?.v ?? null, metadata: e?.meta ?? null }; }
  async delete(k: string) { this.m.delete(k); }
  async list(o: { prefix?: string; limit?: number } = {}) { return { keys: [...this.m.keys()].filter((k) => k.startsWith(o.prefix ?? '')).sort().slice(0, o.limit ?? 1000).map((name) => ({ name })) }; }
}

let calls: { url: string; body: Record<string, unknown> }[];
let env: Record<string, unknown>;
beforeEach(() => {
  calls = [];
  env = { GITHUB_TOKEN: 't', PUBLIC_REPO: 'o/public', PRIVATE_REPO: 'o/private', PAUSED: '0', PER_HOUR: '2', FEEDBACK_KV: new Kv() };
  let n = 100;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    calls.push({ url, body });
    if (url.includes('/contents/')) return new Response(JSON.stringify({ content: { html_url: `https://github.com/o/private/blob/main/${url.split('/contents/')[1]}` } }), { status: 201 });
    n += 1;
    return new Response(JSON.stringify({ number: n, html_url: `https://github.com/${url.split('/repos/')[1].replace('/issues', '')}/issues/${n}` }), { status: 201 });
  });
});

const post = (report: unknown, headers: Record<string, string> = { 'X-Chemweave': '1' }) =>
  worker.fetch(new Request('https://relay.example/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', ...headers }, body: JSON.stringify(report) }), env);

const png = { name: 'page.png', type: 'image/png', data: 'iVBORw0KGgo=' };

describe('the relay', () => {
  it('rejects a browser origin outside the Chemweave sites', async () => {
    const res = await post({ title: 'x' }, { 'X-Chemweave': '1', Origin: 'https://malicious.example' });
    expect(res.status).toBe(403);
    expect(calls).toEqual([]);
  });
  it('accepts the desktop and browser app origins', async () => {
    const res = await post({ title: 'x' }, { 'X-Chemweave': '1', Origin: 'tauri://localhost' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('tauri://localhost');
  });
  it('answers the question a browser asks first, for its own addresses and those in APP_ORIGINS only', async () => {
    env.APP_ORIGINS = 'https://Chemweave.example.org/, https://other.example.org';
    const ask = async (origin: string) => (await worker.fetch(new Request('https://relay.example/feedback', { method: 'OPTIONS', headers: { Origin: origin } }), env)).headers.get('Access-Control-Allow-Origin');
    for (const o of ['http://tauri.localhost', 'tauri://localhost', 'https://nathanohare.github.io', 'http://localhost:5173', 'https://chemweave.example.org', 'https://other.example.org']) expect(await ask(o)).toBe(o);
    for (const o of ['https://malicious.example', 'null', 'https://nathanohare.github.io.malicious.example']) expect(await ask(o)).toBeNull();
  });
  it('files a private report in the private repo, with the email and the picture committed there', async () => {
    const res = await post({ kind: 'problem', visibility: 'private', title: '[Bug] Wedge', body: 'Flips.', email: 'me@lab.edu', picture: png });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ number: 101, visibility: 'private' });
    expect(calls[0].url).toContain('/repos/o/private/contents/pictures/');
    expect(calls[1].url).toBe('https://api.github.com/repos/o/private/issues');
    expect(calls[1].body.body).toContain('**Reply to:** me@lab.edu');
    expect(calls[1].body.body).toContain('?raw=true)');
    expect(calls[1].body.labels).toEqual(['from-app', 'bug']);
  });
  it('files a public report publicly, keeping the email in a private note and the picture in the relay', async () => {
    const res = await post({ kind: 'idea', visibility: 'public', title: '[Feature] Tables', body: 'Please.', email: 'me@lab.edu', picture: png });
    const out = await res.json();
    expect(out).toMatchObject({ number: 101, visibility: 'public', url: 'https://github.com/o/public/issues/101' });
    const pub = calls.find((c) => c.url.includes('/repos/o/public/issues'))!;
    expect(pub.body.body).not.toContain('me@lab.edu');
    expect(pub.body.body).toMatch(/!\[Picture\]\(https:\/\/relay\.example\/img\/[0-9a-f-]{36}\)/);
    const note = calls.find((c) => c.url.includes('/repos/o/private/issues'))!;
    expect(note.body.body).toContain('me@lab.edu');
    expect(note.body.title).toBe('Contact for o/public#101');
    // the picture is served back
    const id = /img\/([0-9a-f-]{36})/.exec(String(pub.body.body))![1];
    const img = await worker.fetch(new Request(`https://relay.example/img/${id}`), env);
    expect(img.headers.get('Content-Type')).toBe('image/png');
  });
  it('turns away reports not from the app, too many from one computer, and when paused', async () => {
    expect((await post({ title: 'x' }, {})).status).toBe(400);
    expect((await post({ title: 'a' })).status).toBe(200);
    expect((await post({ title: 'b' })).status).toBe(200);
    expect((await post({ title: 'c' })).status).toBe(429);
    env.PAUSED = '1';
    expect((await post({ title: 'd' })).status).toBe(503);
  });
  it('quietly drops a report whose hidden field was filled in (a spam robot)', async () => {
    const res = await post({ title: 'Buy now', body: 'spam', website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(0);
  });
  it('files the report without labels when GitHub refuses them', async () => {
    let first = true;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      if (first) { first = false; return new Response('{}', { status: 422 }); }
      return new Response(JSON.stringify({ number: 5, html_url: 'u' }), { status: 201 });
    });
    const res = await post({ title: 'x', body: 'y' });
    expect(res.status).toBe(200);
    expect(calls[1].body.labels).toBeUndefined();
  });
  it('checks the report', () => {
    expect(check({ title: '', body: ' ' })).toBe('Write a title or a few words first.');
    expect(check({ title: 'x', email: 'not an email' })).toBe('That email address doesn’t look right.');
    expect(check({ title: 'x', picture: { type: 'image/svg+xml', data: 'AA==' } })).toBe('Pictures can be PNG, JPEG, GIF or WebP.');
    expect(check({ title: 'x', visibility: 'anything' })).toMatchObject({ visibility: 'private', kind: 'comment' });
  });
  it('turns away a picture that is not whole base64 with a 400, before it counts against the hour', async () => {
    // (base64 is groups of four characters, the last one padded with = : RFC 4648, section 4)
    for (const data of ['A', 'abc', 'iVBORw0KGgo', 'iVBO=Rw0', '', 'iVBORw0KGgo=\n']) {
      expect(check({ title: 'x', picture: { type: 'image/png', data } }), JSON.stringify(data)).toBe('The picture couldn’t be read.');
    }
    for (const data of ['AA==', 'AAA=', 'AAAA', png.data]) expect(check({ title: 'x', picture: { type: 'image/png', data } })).toMatchObject({ picture: { data } });
    const res = await post({ title: 'x', visibility: 'public', picture: { type: 'image/png', data: 'abc' } });
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
    // (two reports an hour are allowed here, and both still go through: the bad one was not counted)
    expect((await post({ title: 'x' })).status).toBe(200);
    expect((await post({ title: 'x' })).status).toBe(200);
  });
  it('turns away a long malformed picture with a 400 at once (no slow pattern, no stack overflow), and an over-long one by its size first', async () => {
    // (4,000,000 characters is 3,000,000 bytes: within the limit, so it is the shape that is refused; the "=" in the middle must not match)
    const long = 'A'.repeat(1_999_999) + '=' + 'A'.repeat(2_000_000);
    const started = Date.now();
    const res = await post({ title: 'x', visibility: 'public', picture: { type: 'image/png', data: long } });
    expect(res.status).toBe(400);
    expect(check({ title: 'x', picture: { type: 'image/png', data: 'A'.repeat(4_000_000 - 1) + '!' } })).toBe('The picture couldn’t be read.');
    // (over the limit: the size is said, whatever the text is)
    expect(check({ title: 'x', picture: { type: 'image/png', data: '!'.repeat(4_100_000) } })).toBe('The picture is too large (3 MB at most).');
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls).toEqual([]);
  });
});

describe('relay set-up problems', () => {
  it('says what is missing, and logs (not returns) which GitHub step failed', async () => {
    delete env.FEEDBACK_KV;
    const a = await (await post({ title: 'x' })).json();
    expect(a.setup).toBe('missing: FEEDBACK_KV');
    env.FEEDBACK_KV = new Kv();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 }));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post({ title: 'x' });
    expect(res.status).toBe(502);
    // the failing step goes to the Worker's log, not back to the sender (code scanning alert #38)
    const body = await res.json();
    expect(body.detail).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/Bad credentials|o\/private/);
    expect(String(logged.mock.calls[0]?.[0]?.message ?? logged.mock.calls[0]?.[0])).toBe('GitHub 401 filing an issue in o/private: Bad credentials');
    logged.mockRestore();
  });
});

describe('a public picture', () => {
  const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const part = (m: number, data: number[]) => [0xff, m, 0, data.length + 2, ...data];
  const chunk = (name: string, data: number[]) => [0, 0, 0, data.length, ...text(name), ...data, 0, 0, 0, 0];
  const scan = [...part(0xda, [1, 2]), 5, 0xff, 0, 6, 0xff, 0xff, 0xd0, 7];
  const end = [0xff, 0xd9], jfif = [...text('JFIF'), 0, 1, 1, 0, 0, 72, 0, 72];
  const jpeg = (extra: number[] = [], after: number[] = end, small: number[] = [0, 0]) => new Uint8Array([0xff, 0xd8, ...part(0xe0, [...jfif, ...small]), ...extra, ...part(0xdb, [9]), ...scan, ...part(0xc4, [3]), ...scan, ...after]);
  /** Exif that says how a photo was held (JEITA CP-3451, tag 0x0112) after another tag. */
  const held = (n: number, before: number[] = []) => part(0xe1, [...text('Exif'), 0, 0, ...text('MM'), 0, 42, 0, 0, 0, 8, 0, before.length / 12 + 1, ...before, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, n, 0, 0, 0, 0, 0, 0]);
  const png = (extra: number[] = [], after: number[] = []) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', [1]), ...extra, ...chunk('IDAT', [2, 3]), 0, 0, 0, 0, ...text('IEND'), 0xae, 0x42, 0x60, 0x82, ...after]);

  it('keeps only what it shows: no text, comment, small copy or anything after its end', () => {
    expect(pixelsOnly(jpeg([...part(0xe1, text('Exif Example Lab')), ...part(0xe0, text('J Doe')), ...part(0xfe, text('J Doe'))], [...end, ...jpeg(part(0xe1, text('Exif')))], [1, 1, 7, 7, 7]))).toEqual(jpeg());
    expect(pixelsOnly(png([...chunk('tEXt', text('Author J Doe')), ...chunk('eXIf', [1]), ...chunk('iTXt', [1])], text('J Doe')))).toEqual(png());
    expect(pixelsOnly(new Uint8Array(text('<html>')))).toBeNull();
  });
  it('still shows when its end is missing or there are stray bytes in it, and a photo stays turned as it was held', () => {
    expect(pixelsOnly(jpeg([], []))).toEqual(jpeg());
    expect(pixelsOnly(jpeg([1, 2, 3]))).toEqual(jpeg());
    expect(pixelsOnly(jpeg(held(6, [0x01, 0x3b, 0, 2, 0, 0, 0, 4, ...text('Doe'), 0])))).toEqual(jpeg(held(6)));
    expect(pixelsOnly(jpeg(held(1)))).toEqual(jpeg());
  });
  it('made of very many tiny pieces is refused', () => {
    const b = new Uint8Array(400_000);
    b.set([0xff, 0xd8]);
    for (let i = 2; i + 4 <= b.length; i += 4) b.set([0xff, 0xdb, 0, 2], i);
    expect(pixelsOnly(b)).toBeNull();
  });
  it('is stored and served that way, one kept before too, and its name is never posted', async () => {
    const bytes = jpeg(part(0xe1, text('Exif Example Lab')));
    const res = await post({ title: 'x', visibility: 'public', picture: { name: 'J Doe.jpg', type: 'image/jpeg', data: btoa(String.fromCharCode(...bytes)) } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(calls)).not.toContain('Doe');
    const kv = env.FEEDBACK_KV as Kv, [key, kept] = [...kv.m].find(([k]) => k.startsWith('img:'))!;
    expect(kept.v).toEqual(jpeg());
    await kv.put(key, bytes.buffer, { metadata: { type: 'image/jpeg' } });
    const img = await worker.fetch(new Request(`https://relay.example/img/${key.slice(4)}`), env);
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(jpeg());
  });
});
