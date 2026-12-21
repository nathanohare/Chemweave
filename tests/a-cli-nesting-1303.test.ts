// The command line refuses a file nested deeper than its own limit (2,000 levels unless
// --max-nesting gives another, up to the app's 5,000): its XML parser takes time growing with the
// square of the depth, so a file just under the app's limit took seconds to open there.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/cli/main';
import { MAX_PART_NESTING, partNestingLimit, setPartNesting } from '../src/io/xml';
import { wordOf } from './hostile-office-files';

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-nesting-')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => { setPartNesting(MAX_PART_NESTING); vi.restoreAllMocks(); });

/** A Word file whose body nests content controls `levels` elements deep. */
const deepWord = (levels: number) => wordOf('<w:sdt><w:sdtContent>'.repeat(levels / 2) + '<w:p><w:r><w:t>x</w:t></w:r></w:p>' + '</w:sdtContent></w:sdt>'.repeat(levels / 2));

async function said(argv: string[]): Promise<[number, string]> {
  let err = '';
  vi.spyOn(process.stderr, 'write').mockImplementation((s: string | Uint8Array) => { err += String(s); return true; });
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const code = await run(argv);
  return [code, err];
}

describe('the command line limit on nesting', () => {
  it('refuses a file 3,000 levels deep, which the app reads, unless --max-nesting allows it', async () => {
    const file = join(dir, 'deep.docx');
    writeFileSync(file, deepWord(3000));
    const [code, err] = await said(['info', file]);
    expect(code).toBe(1);
    expect(err).toMatch(/parts nested more than 2,000 levels deep/);
    const [, err2] = await said(['info', file, '--max-nesting', '5000']);
    expect(err2).not.toMatch(/parts nested more than/);
  }, 60_000);

  it('names --max-nesting when it refuses a file', async () => {
    const file = join(dir, 'deep-word.docx');
    writeFileSync(file, deepWord(3000));
    expect((await said(['info', file]))[1]).toMatch(/--max-nesting sets a deeper limit, up to 5,000/);
  }, 60_000);

  // (CML and Marvin files are XML too: 3,000 levels took the command line 5 s and 10 s to read)
  for (const [ext, open, close] of [['cml', '<molecule>', '</molecule>'], ['mrv', '<MDocument>', '</MDocument>']]) {
    it(`refuses a .${ext} file 3,000 levels deep at once, saying why`, async () => {
      const file = join(dir, `deep.${ext}`);
      writeFileSync(file, `<cml xmlns="http://www.xml-cml.org/schema">${open.repeat(3000)}${close.repeat(3000)}</cml>`);
      const t = performance.now();
      const [code, err] = await said(['info', file]);
      expect(performance.now() - t).toBeLessThan(2000);
      expect(code).toBe(1);
      expect(err).toMatch(/objects nested more than 2,000 levels deep/);
      // (the command puts the file's name before the message once)
      expect(err.split(file).length - 1).toBe(1);
    }, 60_000);
  }

  it('says the limit when it refuses a ChemDraw file: 1,000 levels, as in the app, or less with --max-nesting', async () => {
    const deep = (levels: number) => `<?xml version="1.0"?><CDXML><page>${'<group>'.repeat(levels)}${'</group>'.repeat(levels)}</page></CDXML>`;
    const file = join(dir, 'deep.cdxml');
    writeFileSync(file, deep(1500));
    const [code, err] = await said(['info', file]);
    expect(code).toBe(1);
    expect(err).toMatch(/more than 1,000 levels/);
    writeFileSync(file, deep(700));
    expect((await said(['info', file, '--max-nesting', '500']))[1]).toMatch(/more than 500 levels/);
    expect((await said(['info', file]))[0]).toBe(0);
  }, 60_000);

  it('takes a whole number from 1 to 5,000', async () => {
    for (const bad of ['0', '5001', 'x', '2.5']) expect((await said(['info', 'a.mol', '--max-nesting', bad]))[0]).toBe(2);
  });

  it('leaves the app at 5,000 levels', () => {
    expect(partNestingLimit()).toBe(5000);
  });
});
