// @vitest-environment jsdom
//
// Coordinators #1556: a web address is shown without its user name and password wherever the app
// names one (the desktop app's own messages have the same cases in src-tauri/src/address.rs).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiAsk } from '../src/ai/link';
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
  // [address, as a message shows it]: the cases of address.rs
  const cases: [string, string][] = [
    ['https://api.example.org/users/1/items?format=json&key=SECRET', 'https://api.example.org/users/1/items'],
    ['https://example.org/a#key=SECRET', 'https://example.org/a'],
    ['https://jdoe:SECRET@example.org/data.csv', 'https://example.org/data.csv'],
    ['https://example.org/a@b', 'https://example.org/a@b'],
    ['https://jdoe:pa?ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe:pa/ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe:pa#ss@example.org/x', 'https://example.org/x'],
    ['http://localhost:8080/a?key=SECRET', 'http://localhost:8080/a'],
    ['http://[::1]:8080/a', 'http://[::1]:8080/a'],
    ['https://jdoe@example.com:pa/ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe@example.com:pa?ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe@example.com:pa\\ss@example.org:8080/x', 'https://example.org:8080/x'],
    ['https://jdoe@example.com:SECRET@example.org/x', 'https://example.org/x'],
    ['https://jdoe:SECRET@/pa@example.org/x', 'https://example.org/x'],
    ['https://jdoe@example.com:pa/ss', 'https://example.com'],
    ['https://jdoe@example.com:pa/ss@', 'https://'],
    ['https://[::1]:pa/ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe@example.com:12/ss@example.org/x', 'https://example.com:12'],
    ['https://jdoe:12/ss@example.org/x', 'https://jdoe:12'],
    ['https://jdoe:12/s?s@example.org/x', 'https://jdoe:12'],
    ['https://jdoe:/ss#@example.org/x', 'https://example.org/x'],
    ['https://jdoe:?ss@example.org/x', 'https://example.org/x'],
    ['https://jdoe:12#ss@example.org/x', 'https://jdoe:12'],
    ['https://jdoe:SECRET@example.org/x?mail=a@b', 'https://example.org/x'],
    ['http://localhost:8000/data/@a.csv', 'http://localhost:8000/data/@a.csv'],
    ['https:///jdoe:SECRET@example.org/x', 'https://example.org/x'],
    ['https://', 'https://'],
    ['C:\\data\\a.csv', 'C:\\data\\a.csv'],
  ];
  it.each(cases)('%s', (url, shown) => { expect(web.shownUrl(url)).toBe(shown); });

  it('keeps the query in a list, where it tells two sources apart', () => {
    expect(web.withoutPassword('https://jdoe:SECRET@example.org/x?page=2')).toBe('https://example.org/x?page=2');
    expect(web.withoutPassword('https://example.org:8080/x?mail=a@b')).toBe('https://example.org:8080/x?mail=a@b');
    expect(web.withoutPassword('https://jdoe:p@ss?word@example.org/x')).toBe('https://ss');
  });
});

describe('Get Data ▸ From Web with a user name and password in the address', () => {
  it('the list of queries names the source without them', () => {
    const url = 'https://jdoe@example.com:pa/ss@example.org/x.csv?page=2';
    expect(sourceText({ kind: 'web', url, table: 0 })).toBe('Web: https://example.org/x.csv?page=2 (table 1)');
    expect(sourceText({ kind: 'json', url, path: 'rows' })).toBe('JSON: https://example.org/x.csv?page=2 (rows)');
    expect(sourceText({ kind: 'text', file: 'https://jdoe:SECRET@example.org', delimiter: 'auto' })).toBe('Text/CSV: example.org');
  });

  it('neither the message while it is read nor the query\'s name holds them', async () => {
    answer.url = 'https://jdoe:SECRET@example.org';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('a,b\n1,2\n')));
    const said: string[] = [];
    const q = new SheetQueries({ view: { wb: new Workbook() } as unknown as SheetView, flash: (m) => { said.push(m); } });
    const start = vi.spyOn(q as unknown as { start: (...a: unknown[]) => void }, 'start').mockImplementation(() => {});
    await q.fromWeb();
    expect(said[0]).toBe('Reading https://example.org…');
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
    expect(redact('at "https://jdoe:pa/ss@example.org/x"')).toBe('at "https://example.org/x"');
    // a password with a quote, digits or a question mark first, and two addresses with no space between
    for (const pw of ["'SECRET", "12'SECRET", 'a"SECRET', '12/SECRET', '?SECRET', '2024#SECRET', '/SECRET#']) expect(redact(`Failed: https://jdoe:${pw}@example.org/x`), pw).not.toContain('SECRET');
    expect(redact('https://a.example.org,https://jdoe:SECRET@example.org/x')).toBe('https://a.example.org,https://example.org/x');
    expect(redact('wss://jdoe:SECRET@example.org/x')).toBe('wss://example.org/x');
    // punctuation after an address, and its port, stay
    for (const line of ['Nothing answers at http://localhost:11434. Check that it runs', '(see http://localhost:8080), then', 'https://example.org:8443/a: Network error']) expect(redact(line)).toBe(line);
    const frame = 'at f (http://localhost:1420/node_modules/@tauri-apps/api/core.js:12:5)';
    expect(redact(frame)).toBe(frame);
    // a long line of addresses is read in one pass
    const long = 'https://example.org/a '.repeat(20_000);
    expect(redact(long)).toBe(long);
  });
});
