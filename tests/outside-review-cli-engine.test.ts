// The command line's engine and pictures when something goes wrong or is done twice (issues #286,
// #287, #304): a broken RDKit is loaded again, a PDF is recorded once, and a picture that fails
// fails view_drawing instead of passing for a result.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/worker/chem-respond', async (orig) => {
  const real = await orig<typeof import('../src/worker/chem-respond')>();
  return { ...real, respond: vi.fn(real.respond), engineWorks: vi.fn(real.engineWorks) };
});
vi.mock('../src/render/picture', async (orig) => {
  const real = await orig<typeof import('../src/render/picture')>();
  return { ...real, recordPicture: vi.fn(real.recordPicture) };
});
vi.mock('../src/cli/png', async (orig) => {
  const real = await orig<typeof import('../src/cli/png')>();
  return { ...real, picturePng: vi.fn(real.picturePng) };
});

import { respond, engineWorks } from '../src/worker/chem-respond';
import { recordPicture } from '../src/render/picture';
import { picturePng } from '../src/cli/png';
import { loadRDKit, smilesToMol } from '../src/cli/engine';
import { drawingOfMany, writeDrawing } from '../src/cli/ops';
import { answer } from '../src/cli/mcp';
import { writeCdxml } from '../src/io/cdxml-write';

vi.setConfig({ testTimeout: 30000 });

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-review-engine-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const call = (id: number, name: string, args: Record<string, unknown>) =>
  answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test') as Promise<any>;

describe('a broken engine (#304)', () => {
  it('loads RDKit again after a trap in its WebAssembly, so the session goes on working', async () => {
    const before = await loadRDKit();
    vi.mocked(respond).mockImplementationOnce(() => { throw new WebAssembly.RuntimeError('memory access out of bounds'); });
    await expect(smilesToMol('CCO')).rejects.toThrow(/memory access out of bounds/);
    const after = await loadRDKit();
    expect(after).not.toBe(before);
    expect(await smilesToMol('CCO')).toContain('V2000');
  });

  it('loads it again when it no longer answers, even though the error was caught', async () => {
    const before = await loadRDKit();
    vi.mocked(engineWorks).mockReturnValueOnce(false);
    await expect(smilesToMol('CCO')).rejects.toThrow(/engine broke/);
    expect(await loadRDKit()).not.toBe(before);
    expect(await smilesToMol('CCO')).toContain('V2000');
  });
});

describe('a PDF (#286)', () => {
  it('records the drawing once', async () => {
    const d = await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]);
    vi.mocked(recordPicture).mockClear();
    await writeDrawing(d, 'pdf');
    expect(recordPicture).toHaveBeenCalledTimes(1);
  });
});

describe('a picture that fails (#287)', () => {
  it('fails view_drawing, and is a note beside a drawing that was written', async () => {
    const d = await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]);
    const file = join(dir, 'eth.cdxml');
    writeFileSync(file, writeCdxml(d.doc));
    vi.mocked(picturePng).mockRejectedValueOnce(new Error('the picture broke'));
    const seen = await call(1, 'view_drawing', { path: file });
    expect(seen.result.isError).toBe(true);
    expect(seen.result.content[0].text).toBe('No picture could be made: the picture broke');
    vi.mocked(picturePng).mockRejectedValueOnce(new Error('the picture broke'));
    const drawn = await call(2, 'draw_structures', { structures: ['CCO'], output: join(dir, 'eth2.cdxml'), kind: 'smiles' });
    expect(drawn.result.isError).toBeUndefined();
    expect(drawn.result.content.map((c: { text?: string }) => c.text).join('\n')).toMatch(/Wrote .*\nNo picture: the picture broke/);
  });
});
