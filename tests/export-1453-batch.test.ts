// @vitest-environment jsdom
// Batch Convert into a folder (batch 1453): a folder reached by two paths (a mapped drive letter
// and its network path, or a symbolic link) is two folders to the name hold, so two conversions
// into it at once could both pick ethanol.png. Each file is now written only as a new file (the
// desktop app's create-new save, the file system's own test), and the next name is tried when the
// file system says one of that name is there already.

import { describe, expect, it, vi } from 'vitest';

// one folder on disk, reached as Z:\Out and as \\server\share\Out
const disk = new Map<string, Uint8Array>();
const real = (path: string) => path.replace(/^Z:\\Out\\/, '\\\\server\\share\\Out\\');
const sent: { cmd: string; createNew: boolean }[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    if (cmd !== 'write_binary_file' && cmd !== 'write_text_file') throw new Error('unexpected ' + cmd);
    const path = cmd === 'write_text_file' ? (args as { path: string }).path : decodeURIComponent(opts!.headers.path);
    const createNew = cmd === 'write_text_file' ? (args as { createNew?: boolean }).createNew === true : opts!.headers['create-new'] === '1';
    sent.push({ cmd, createNew });
    if (createNew && disk.has(real(path))) throw `A file of that name is there already: ${path}`;
    disk.set(real(path), cmd === 'write_text_file' ? new TextEncoder().encode((args as { contents: string }).contents) : (args as Uint8Array));
  },
}));

const { writeNewBatchFile } = await import('../src/io/batch-convert');
const { writeFile, fileThereAlready } = await import('../src/io/files');

describe('Batch Convert into one folder by two paths', () => {
  it('never writes over the other conversion\'s file: the second takes the next name', async () => {
    const type = { description: 'PNG', extension: 'png', mime: 'image/png' };
    const into = (folder: string, bytes: Uint8Array) => writeNewBatchFile('ethanol', 'png', new Set(), async (name) => {
      // (both look before either has written: the folder doesn't show the other's file yet)
      await new Promise((r) => setTimeout(r, 0));
      return disk.has(real(`${folder}\\${name}`));
    }, folder, (name) => writeFile({ kind: 'path', path: `${folder}\\${name}` }, name, bytes, type, { createNew: true }), fileThereAlready);
    const names = await Promise.all([into('Z:\\Out', new Uint8Array([1])), into('\\\\server\\share\\Out', new Uint8Array([2]))]);
    expect(new Set(names)).toEqual(new Set(['ethanol.png', 'ethanol (2).png']));
    expect([...disk.keys()].sort()).toEqual(['\\\\server\\share\\Out\\ethanol (2).png', '\\\\server\\share\\Out\\ethanol.png']);
    expect(new Set([...disk.values()].map((b) => b[0]))).toEqual(new Set([1, 2]));
    expect(sent.every((s) => s.createNew)).toBe(true);
  });

  it('asks for a create-new save of text too, and a plain save otherwise', async () => {
    sent.length = 0;
    const type = { description: 'SMILES list', extension: 'smi', mime: 'text/plain' };
    await writeFile({ kind: 'path', path: 'Z:\\Out\\converted.smi' }, 'converted.smi', 'CCO\n', type, { createNew: true });
    await expect(writeFile({ kind: 'path', path: 'Z:\\Out\\converted.smi' }, 'converted.smi', 'CCO\n', type, { createNew: true })).rejects.toSatisfy(fileThereAlready);
    await writeFile({ kind: 'path', path: 'Z:\\Out\\converted.smi' }, 'converted.smi', 'CCO\n', type);
    expect(sent.map((s) => s.createNew)).toEqual([true, true, false]);
  });
});
