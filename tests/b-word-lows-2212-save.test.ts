// @vitest-environment jsdom
//
// Saving a Word file that was opened under an RTF or OpenDocument name: Save asks for a file, a .docx
// first, so the original is never turned into a format that keeps less.

import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';

const asked: { name: string; first: string }[] = [];
const written: string[] = [];
let answer: { ref: { kind: 'path'; path: string }; name: string } | null = null;
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async (name: string, types: { extension: string }[]) => { asked.push({ name, first: types[0].extension }); return answer; },
  writeFile: async (_ref: unknown, name: string) => { written.push(name); },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

function workspace() {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
  };
  return new Workspace(new Doc(), hooks);
}
const word = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8('<w/>') });
const rtf = strToU8('{\\rtf1 Text\\par}');
const at = (name: string) => ({ kind: 'path' as const, path: `/home/jdoe/${name}` });

describe('Save on a Word file named .rtf or .odt', () => {
  for (const ext of ['rtf', 'odt']) {
    it(`asks where to save a Word file named .${ext}, as .docx, and saves there from then on`, async () => {
      asked.length = written.length = 0;
      const ws = workspace();
      expect(await ws.openBytes(word, `Report.${ext}`, at(`Report.${ext}`))).toBe(true);
      expect(ws.active.mode).toBe('document');
      expect(await ws.save(ws.active, 'autosaved')).toBe(false);
      answer = null;
      expect(await ws.save()).toBe(false);
      expect(asked).toEqual([{ name: 'Report.docx', first: 'docx' }]);
      expect(written).toEqual([]);
      answer = { ref: at('Report.docx'), name: 'Report.docx' };
      expect(await ws.save()).toBe(true);
      expect(await ws.save()).toBe(true);
      expect(asked).toHaveLength(2);
      expect(written).toEqual(['Report.docx', 'Report.docx']);
    });
  }

  it('a real RTF file is still saved in place', async () => {
    asked.length = written.length = 0;
    const ws = workspace();
    await ws.openBytes(rtf, 'Report.rtf', at('Report.rtf'));
    expect(await ws.save()).toBe(true);
    expect(asked).toEqual([]);
    expect(written).toEqual(['Report.rtf']);
  });
});
