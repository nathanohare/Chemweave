// Structure from Name or SMILES (ui/structure-from-name.ts): the one window Document mode,
// Spreadsheet mode and SI projects ask it in, and what is done with the name reader's answer.

import { describe, expect, it, vi } from 'vitest';

const answers: ({ text: string } | null)[] = [];
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async () => answers.shift() ?? null) }));

const { askStructureFromName, STRUCTURE_FROM_NAME } = await import('../src/ui/structure-from-name');
const { ask } = await import('../src/ui/ask');

const contents = { atoms: [], bonds: [], arrows: [], captions: [], shapes: [] } as never;
const style = {} as never;

describe('askStructureFromName', () => {
  it('keeps an empty molfile title and its following lines, #1425', async () => {
    // BIOVIA CTfile Formats, V2000 header and empty connection table.
    const mb = '\nExample\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END';
    answers.push({ text: mb + '\n' });
    const toStructure = vi.fn(async () => ({ contents, notes: [] }));
    await askStructureFromName({ toStructure, style, flash: vi.fn(), ok: 'Insert', where: '' });
    expect(toStructure).toHaveBeenCalledWith(mb, style);
    expect(vi.mocked(ask).mock.calls[0][1][0]).toMatchObject({ type: 'textarea' });
  });

  it('reads a SMILES that wrapped where it was copied as one line, and sends on Enter, #1425 review', async () => {
    // (benzene, Kekulé SMILES C1=CC=CC=C1, PubChem CID 241, broken in two by a line break as a
    // narrow column wraps it)
    answers.push({ text: 'C1=CC=C\nC=C1\n' });
    const toStructure = vi.fn(async () => ({ contents, notes: [] }));
    await askStructureFromName({ toStructure, style, flash: vi.fn(), ok: 'Insert', where: '' });
    expect(toStructure).toHaveBeenCalledWith('C1=CC=CC=C1', style);
    expect(vi.mocked(ask).mock.lastCall![1][0]).toMatchObject({ type: 'textarea', enterSubmits: true });
  });

  it('asks in the one window, and gives the structure the reader made', async () => {
    answers.push({ text: '  caffeine ' });
    const toStructure = vi.fn(async () => ({ contents, notes: [] }));
    const flash = vi.fn();
    expect(await askStructureFromName({ toStructure, style, flash, ok: 'Insert', where: 'It goes here.' })).toEqual({ contents, notes: [] });
    expect(toStructure).toHaveBeenCalledWith('caffeine', style);
    expect(vi.mocked(ask).mock.calls[0][0]).toBe(STRUCTURE_FROM_NAME);
    expect(flash).not.toHaveBeenCalled();
  });

  it('says why a name could not be read, for as long as asked, and hands the reader’s notes back unsaid', async () => {
    answers.push({ text: 'not a name' }, { text: 'not a name' }, { text: 'benzene' });
    const flash = vi.fn();
    expect(await askStructureFromName({ toStructure: async () => ({ error: 'Not read.' }), style, flash, ok: 'Insert', where: '' })).toBeNull();
    expect(flash).toHaveBeenCalledWith('Not read.', 8000);
    expect(await askStructureFromName({ toStructure: async () => ({ error: 'Not read.' }), style, flash, ok: 'Draw', where: '', ms: 9000 })).toBeNull();
    expect(flash).toHaveBeenLastCalledWith('Not read.', 9000);
    flash.mockClear();
    // (the caller says the notes once the structure is in, never when putting it in failed)
    expect(await askStructureFromName({ toStructure: async () => ({ contents, notes: ['Read as a SMILES.'] }), style, flash, ok: 'Insert', where: '' }))
      .toEqual({ contents, notes: ['Read as a SMILES.'] });
    expect(flash).not.toHaveBeenCalled();
  });

  it('does nothing when cancelled, or when the file shown changed', async () => {
    const toStructure = vi.fn(async () => ({ contents, notes: [] }));
    answers.push(null);
    expect(await askStructureFromName({ toStructure, style, flash: () => {}, ok: 'Insert', where: '' })).toBeNull();
    answers.push({ text: 'benzene' });
    expect(await askStructureFromName({ toStructure, style, flash: () => {}, ok: 'Insert', where: '', closed: () => false })).toBeNull();
    expect(toStructure).not.toHaveBeenCalled();
  });
});
