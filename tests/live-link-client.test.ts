// The live link's MCP server side (src/cli/live.ts): the link file is read again once after the app
// was restarted, and only an object is taken as the app's answer. (Not in jsdom: the file reads are
// watched, which that environment does not allow.)
//
// The apps here are small servers made in the test.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fsp from 'node:fs/promises';
import { callApp, NOT_ON } from '../src/cli/live';

// (the real readFile, except where a test says what the first read finds)
vi.mock('node:fs/promises', async (orig) => {
  const m = await orig<typeof import('node:fs/promises')>();
  return { ...m, readFile: vi.fn(m.readFile) };
});

describe('live link: the MCP server reads the link file again after a restart, and only takes an object as an answer', () => {
  const servers: Server[] = [];
  const dirs: string[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    vi.mocked(fsp.readFile).mockClear();
  });

  async function appAnswering(status: number, text: string): Promise<{ file: string; port: number; hits: () => number }> {
    let n = 0;
    const s = createServer((_q, res) => { n++; res.writeHead(status, { 'Content-Type': 'application/json' }).end(text); });
    servers.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as { port: number }).port;
    const dir = mkdtempSync(join(tmpdir(), 'cw-live-'));
    dirs.push(dir);
    const file = join(dir, 'live-link.json');
    writeFileSync(file, JSON.stringify({ port, key: 'k'.repeat(64), pid: process.pid }));
    return { file, port, hits: () => n };
  }

  /** A port nothing listens on. */
  async function deadPort(): Promise<number> {
    const s = createServer();
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as { port: number }).port;
    await new Promise((r) => s.close(r));
    return port;
  }

  it('tries the link file once more when the port in it is refused (the link was restarted since it was read)', async () => {
    const app = await appAnswering(200, JSON.stringify({ tabs: [] }));
    const stale = await deadPort();
    // (the first read finds the old port; the second, the file as the restarted app wrote it)
    vi.mocked(fsp.readFile).mockImplementationOnce((async () => JSON.stringify({ port: stale, key: 'k'.repeat(64), pid: process.pid })) as never);
    expect(await callApp({ op: 'tabs' }, app.file)).toEqual({ tabs: [] });
    expect(app.hits()).toBe(1);
  });

  it('says the link is off when the port is refused again after the file was read again', async () => {
    const stale = await deadPort();
    const dir = mkdtempSync(join(tmpdir(), 'cw-live-'));
    dirs.push(dir);
    const file = join(dir, 'live-link.json');
    writeFileSync(file, JSON.stringify({ port: stale, key: 'k'.repeat(64), pid: process.pid }));
    await expect(callApp({ op: 'tabs' }, file)).rejects.toThrow(NOT_ON);
    expect(vi.mocked(fsp.readFile)).toHaveBeenCalledTimes(2);
  });

  it('refuses an answer that is empty, null, a list or text, not read as nothing or a crash', async () => {
    for (const body of ['', 'null', '[]', '"done"', '7', 'not json']) {
      const app = await appAnswering(200, body);
      await expect(callApp({ op: 'tabs' }, app.file), body).rejects.toThrow(/answer was not understood/);
    }
  });

  it('still returns an answer that is an object, and the app\'s own words for an error', async () => {
    expect(await callApp({ op: 'tabs' }, (await appAnswering(200, '{}')).file)).toEqual({});
    await expect(callApp({ op: 'tabs' }, (await appAnswering(200, '{"error":"The tab in front is a Spreadsheet."}')).file)).rejects.toThrow('The tab in front is a Spreadsheet.');
  });
});
