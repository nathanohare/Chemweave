// @vitest-environment jsdom
//
// Coordinators #1556: a web address is shown without its user name and password wherever the app
// names one (the desktop app's own messages have the same cases in src-tauri/src/address.rs).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiAsk, DEFAULT_AI, localOnlyBlock } from '../src/ai/link';
import { redact } from '../src/diagnostics';
import { sourceText } from '../src/sheet/query';
import { Workbook } from '../src/sheet/workbook';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import { SheetQueries } from '../src/ui/sheet-query-ui';
import type { SheetView } from '../src/ui/sheet-view';
import * as web from '../src/web-error';

const answer = vi.hoisted(() => ({ url: '' }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => ({ url: answer.url }) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: async (u: string) => { throw new Error(`Not allowed to open url ${u}`); }, openPath: async () => {} }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('An address shown without its user name and password', () => {
  // the cases the desktop app's own messages are tested with too (src-tauri/src/address.rs)
  const cases = readFileSync(join(__dirname, 'web-address-cases.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split(' => ') as [string, string]);
  it.each(cases)('%s', (url, shown) => { expect(web.shownUrl(url)).toBe(shown); });

  it('nor does a list, the name of the site being read or the error log show them, for any of these', () => {
    expect(cases.length).toBeGreaterThan(50);
    const secret = /SEC|RET|PART|jdoe(?!@example\.org$)|user\.name|12/;
    for (const [url] of cases.filter(([u, s]) => u.includes('@') && !u.startsWith('mailto:') && s !== u)) {
      // (a query is kept in a list, as it tells two sources apart)
      if (!url.includes('?')) expect(web.withoutPassword(url), url).not.toMatch(secret);
      expect(web.webHost(url), url).not.toMatch(secret);
      // (a log keeps queries, and what isn't an address)
      if (!/:[/\\]/.test(url.slice(0, 7)) && !/^(?:https?|blob):/i.test(url)) continue;
      for (const line of [`Failed: ${url}`, `at "${url}", twice`, `x_${url}`, `https://a.example.org,${url}`, `https://a.example.org/b and ${url}`]) expect(redact(line), line).not.toMatch(secret);
    }
  });

  it('keeps the query in a list, where it tells two sources apart', () => {
    expect(web.withoutPassword('https://jdoe:SECRET@example.org/x?page=2')).toBe('https://example.org/x?page=2');
    expect(web.withoutPassword('https://example.org:8080/x?mail=a@b')).toBe('https://…');
    expect(web.withoutPassword('https://example.org/x?mail=a@b')).toBe('https://example.org/x?mail=a@b');
    expect(web.withoutPassword('https://jdoe:p@ss?word@example.org/x')).toBe('https://…');
  });
});

describe('Get Data ▸ From Web with a user name and password in the address', () => {
  it('the list of queries names the source without them', () => {
    const url = 'https://jdoe@example.com:SECRET@example.org/x.csv?page=2';
    expect(sourceText({ kind: 'web', url, table: 0 })).toBe('Web: https://example.org/x.csv?… (table 1)');
    expect(sourceText({ kind: 'json', url, path: 'rows' })).toBe('JSON: https://example.org/x.csv?… (rows)');
    expect(sourceText({ kind: 'text', file: 'https://jdoe:SECRET@example.org', delimiter: 'auto' })).toBe('Text/CSV: https://example.org');
    expect(sourceText({ kind: 'web', url: 'https://jdoe:12/SECRET@example.org/x', table: 0 })).toBe('Web: https://… (table 1)');
    expect(sourceText({ kind: 'web', url: 'jdoe:12/SECRET@example.org/x', table: 0 })).toBe('Web: … (table 1)');
  });

  it('neither the message while it is read nor the query\'s name holds them', async () => {
    answer.url = 'https://jdoe:SECRET@example.org';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('a,b\n1,2\n')));
    const said: string[] = [];
    const q = new SheetQueries({ view: { wb: new Workbook() } as unknown as SheetView, flash: (m) => { said.push(m); } });
    const start = vi.spyOn(q as unknown as { start: (...a: unknown[]) => void }, 'start').mockImplementation(() => {});
    await q.fromWeb();
    expect(said[0]).toBe('Reading example.org…');
    // (the source keeps the address as typed, to read it again)
    expect(start.mock.calls[0][0]).toMatchObject({ kind: 'text', file: answer.url });
    expect(start.mock.calls[0][2]).toBe('example.org');
  });
});

describe('Other messages that name an address', () => {
  it('an AI service that can\'t be reached is named without them', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    const said = await aiAsk({ provider: 'compatible', model: 'm', base: 'https://jdoe:SECRET@ai.example.org/v1' }, { text: 'hi' }).then(() => '', (e: Error) => e.message);
    expect(said).toMatch(/^Could not reach the AI service at https:\/\/ai\.example\.org\/v1\. /);
  });

  it('Local only names no host where the address may hold a password there', () => {
    const block = (base: string) => localOnlyBlock({ ...DEFAULT_AI, provider: 'compatible', model: 'm', base, localOnly: true });
    expect(block('https://jdoe:SECRET@ai.example.org/v1')).toContain('nothing is sent to ai.example.org.');
    expect(block('https://jdoe:12/SECRET@ai.example.org/v1')).toContain('nothing is sent to that service.');
  });

  it('a link that can\'t be opened is named without them, in the reason too', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {}); // as in the desktop app
    const said: string[] = [];
    setLinkHost({ goTo: () => false, flash: (m) => { said.push(m); } });
    await followLink('https://jdoe:SECRET@example.org/x');
    expect(said).toEqual(['Couldn\'t open https://example.org/x: Error: Not allowed to open url https://example.org/x']);
  });

  it('a link that isn\'t followed is named without them', async () => {
    const said: string[] = [];
    setLinkHost({ goTo: () => false, flash: (m) => { said.push(m); } });
    await followLink('sftp://jdoe:SECRET@example.org/x');
    expect(said.join()).toContain('sftp://example.org/x');
    expect(said.join()).not.toContain('SECRET');
  });

  it('the error log keeps an address without them, and a script\'s place as it is', () => {
    expect(redact('Could not read https://jdoe:SECRET@example.org/x, twice')).toBe('Could not read https://example.org/x, twice');
    expect(redact('at "https://jdoe:pa/ss@example.org/x"')).toBe('at "https://…@example.org/x"');
    // a password with a space in it, or that starts like a port
    for (const pw of ['SEC RET', '12 SECRET', '12/SECRET', '1/https://SECRET', 'a@b SECRET']) expect(redact(`Failed: https://jdoe:${pw}@example.org/x, twice`), pw).toBe('Failed: https://…@example.org/x, twice');
    expect(redact('https://jdoe:SECRET')).toBe('https://…');
    // words and other addresses beside an @ stay
    for (const line of ['rows:3 of a@b', '{"url":"https://example.org","n":1}', 'https://example.org/a then a@b', 'see file:///data/a@b.csv']) expect(redact(line), line).toBe(line);
    // a password with a quote, digits or a question mark first, and two addresses with no space between
    for (const pw of ["'SECRET", "12'SECRET", 'a"SECRET', '12/SECRET', '?SECRET', '2024#SECRET', '/SECRET#']) expect(redact(`Failed: https://jdoe:${pw}@example.org/x`), pw).not.toContain('SECRET');
    expect(redact('https://a.example.org,https://jdoe:SECRET@example.org/x')).toBe('https://a.example.org,https://example.org/x');
    expect(redact('wss://jdoe:SECRET@example.org/x')).toBe('wss://example.org/x');
    // punctuation after an address, and its port, stay
    for (const line of ['Nothing answers at http://localhost:11434. Check that it runs', '(see http://localhost:8080), then', 'https://example.org:8443/a: Network error']) expect(redact(line)).toBe(line);
    const frame = 'at f (http://localhost:1420/node_modules/@tauri-apps/api/core.js:12:5)';
    expect(redact(frame)).toBe(frame);
    // a long line of addresses is read in one pass
    for (const piece of ['https://example.org/a ', 'ab://example.org/', 'http://localhost:80,']) { const long = piece.repeat(20_000); expect(redact(long)).toBe(long); }
  });
});
