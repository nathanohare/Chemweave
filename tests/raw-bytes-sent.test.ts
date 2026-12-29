// Every command that takes bytes reads them in the one way that works in both of Tauri's kinds of
// message, and is sent them that way (src/io/raw-bytes.ts, src-tauri/src/payload.rs).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(end)).map((f) => join(dir, f));

describe('bytes for the desktop side', () => {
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
