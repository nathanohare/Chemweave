// Bytes sent to the desktop side after Tauri has fallen back to JSON messages (src/io/raw-bytes.ts,
// src-tauri/src/payload.rs): one message that failed on its way used to stop every binary save and
// every recovery copy until the app was started again.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { base64Of, MOST_AS_JSON, rawBytes } from '../src/io/raw-bytes';

const files = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(end)).map((f) => join(dir, f));

describe('bytes for the desktop side', () => {
  it('are written as base64 when a message has to be JSON, whatever their length', () => {
    for (const n of [0, 1, 2, 3, 0x6000 - 1, 0x6000, 0x6000 + 1, 100_000]) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 31) & 255);
      expect(base64Of(b)).toBe(Buffer.from(b).toString('base64'));
      // (Tauri's own replacer makes a list of numbers of any Uint8Array it is given: it must never see one)
      const sent = JSON.parse(JSON.stringify({ payload: rawBytes(b) }, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))) as { payload: unknown };
      expect(sent.payload).toEqual({ base64: Buffer.from(b).toString('base64') });
    }
  });
  it('are the same bytes, a part of a larger buffer too, and the array given is left as it was', () => {
    const b = Uint8Array.of(9, 1, 2, 9).subarray(1, 3), r = rawBytes(b);
    expect([...r]).toEqual([1, 2]);
    expect(r.buffer).toBe(b.buffer);
    expect('toJSON' in b).toBe(false);
  });
  it('say they are too large, rather than make a string no browser holds', () => {
    // (a length alone: the bytes themselves are not needed)
    const r = rawBytes(new Uint8Array(1)); Object.defineProperty(r, 'length', { value: MOST_AS_JSON + 1 });
    expect(JSON.stringify(r)).toBe('{"tooLarge":true}');
    expect(Math.ceil(MOST_AS_JSON / 3) * 4).toBeLessThan(2 ** 29 - 24);
  });
  it('are read by every command in the one way that takes both, and sent that way to each', () => {
    const rust = files(join(__dirname, '../src-tauri/src'), '.rs').map((f) => ({ f, text: readFileSync(f, 'utf8') }));
    for (const { f, text } of rust) if (!f.endsWith('payload.rs')) expect(text, f).not.toContain('InvokeBody');
    const ts = files(join(__dirname, '../src'), '.ts').map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const cmd of ['keep_put', 'write_binary_file', 'clipboard_write', 'ole_save', 'recognise_decode']) {
      const calls = ts.split(`'${cmd}',`).slice(1);
      expect(calls.length, cmd).toBeGreaterThan(0);
      for (const c of calls) expect(c.trimStart().slice(0, 40), cmd).toMatch(/^rawBytes\(/);
    }
    // (the shared folder's commands go through one function)
    expect(readFileSync(join(__dirname, '../src/si/share/disk.ts'), 'utf8')).toMatch(/invoke[^;]*\(command, rawBytes\(|invoke[^;]*rawBytes\(/);
  });
});
