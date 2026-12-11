// @vitest-environment jsdom
// Medium finding from coordination batch #811: the desktop Save window and an extension added after it.
import { describe, it, expect, vi } from 'vitest';

const sys = vi.hoisted(() => ({ answers: [] as (string | null)[], asked: [] as string[], files: new Set<string>(), replace: false, questions: [] as string[] }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: { path: string }) => {
    if (cmd === 'file_stamp') return sys.files.has(args.path) ? { modified: 1, size: 1 } : null;
    throw new Error(cmd);
  },
}));
// (the system's own Yes/No question: window.confirm does not wait in the desktop app)
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: async (o: { defaultPath: string }) => { sys.asked.push(o.defaultPath); return sys.answers.shift() ?? null; },
  ask: async (q: string) => { sys.questions.push(q); return sys.replace; },
}));

import { saveFileDialog } from '../src/io/files';

const MOL = { extension: 'mol', description: 'MDL Molfile', mime: 'chemical/x-mdl-molfile' } as never;

describe('Save window on a system that leaves the extension off', () => {
  it('asks before replacing a file whose name only the added extension makes, and asks for a name again on No', async () => {
    sys.files = new Set(['/w/Compound 1.5.mol']);
    sys.answers = ['/w/Compound 1.5', '/w/Compound 1.6'];
    sys.asked = [];
    sys.questions = [];
    sys.replace = false;
    const confirm = vi.spyOn(window, 'confirm');
    const got = await saveFileDialog('Compound.mol', MOL);
    expect(sys.questions).toEqual([expect.stringContaining('Compound 1.5.mol already exists')]);
    expect(confirm).not.toHaveBeenCalled();
    expect(sys.asked).toEqual(['Compound.mol', '/w/Compound 1.5.mol']);
    expect(got?.ref).toEqual({ kind: 'path', path: '/w/Compound 1.6.mol' });
    confirm.mockRestore();
  });

  it('replaces it on Yes, and does not ask when the window already had the whole name', async () => {
    sys.files = new Set(['/w/Compound 1.5.mol']);
    sys.answers = ['/w/Compound 1.5'];
    sys.replace = true;
    sys.questions = [];
    expect((await saveFileDialog('Compound.mol', MOL))?.ref).toEqual({ kind: 'path', path: '/w/Compound 1.5.mol' });
    expect(sys.questions).toHaveLength(1);
    sys.answers = ['/w/Compound 1.5.mol'];
    expect((await saveFileDialog('Compound.mol', MOL))?.ref).toEqual({ kind: 'path', path: '/w/Compound 1.5.mol' });
    expect(sys.questions).toHaveLength(1);
  });
});
