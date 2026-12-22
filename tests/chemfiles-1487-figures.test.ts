// The command line's figures and object list: what they left unsaid. (The force field runs in a worker thread,
// which needs Node's own environment, so these are apart from chemfiles-1487-cli.test.ts.)
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/cli/compare', async (real) => {
  const m = await real<typeof import('../src/cli/compare')>();
  // (as when the chemistry engine stops: the drawing's formulas can't be worked out)
  return { ...m, drawingObjects: async (d: Parameters<typeof m.drawingObjects>[0], notes: string[] = []) => { notes.push('the formulas could not be calculated'); return m.drawnObjects(d.doc, false, notes); } };
});

import { Doc } from '../src/model';
import { addFigure } from '../src/cli/figures';
import { answer } from '../src/cli/mcp';
import { run } from '../src/cli/main';

describe('the command line', () => {
  it('says that a Newman projection takes no width', async () => {
    const r = await addFigure(new Doc(), 'newman', { smiles: 'CCCC', width: 300 });
    expect(r.notes.join(' ')).toMatch(/"width" and "height" were not used/);
  }, 60_000);

  it('says when the formulas of the objects it lists could not be calculated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'chemweave-objects-'));
    const err: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((s: string | Uint8Array) => { err.push(String(s)); return true; });
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const path = join(dir, 'a.cdxml');
      writeFileSync(path, '<CDXML><page id="1"><fragment id="2"><n id="10" p="100 100"/><n id="11" p="114 100"/><b id="12" B="10" E="11"/></fragment></page></CDXML>');
      expect(await run(['objects', path])).toBe(0);
      expect(err.join('')).toContain('could not be calculated');
      const r = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'describe_objects', arguments: { path } } }, 'test') as { result: { content: { text: string }[] } };
      expect(r.result.content[0].text).toContain('could not be calculated');
    } finally { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
