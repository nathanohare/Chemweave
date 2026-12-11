// @vitest-environment jsdom
//
// Pasting into the SI (bug sweep, batch 4).
import { describe, expect, it } from 'vitest';

import { pastedLooks } from '../src/ui/si-paste-html';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';

describe('Keep Source Formatting: a pasted table', () => {
  it('keeps a first cell left empty, so the cells after it stay in their columns', () => {
    const got = pastedLooks('<table><tr><td></td><td>b</td><td>c</td></tr><tr><td>d</td><td>e</td><td>f</td></tr></table>');
    expect(got.text).toBe('\tb\tc\nd\te\tf');
  });
  it('a Word paragraph that starts with a tab does not start the pasted text with one', () => {
    const got = pastedLooks('<p class=MsoNormal><span style="mso-tab-count:1">&nbsp;&nbsp;&nbsp;&nbsp;</span>Indented text</p>');
    expect(got.text).toBe('Indented text');
  });
});

import { SiPictures, type SiPictureHost } from '../src/ui/si-picture';

describe('a picture drawn for a figure or table', () => {
  it('a drawing that can’t be written is said, and the command finishes', async () => {
    const said: string[] = [];
    const host = {
      project: { readSectionFile: async () => null, addSectionPicture: async () => { throw new Error('Disk full'); } },
      section: {},
      flash: (m: string) => { said.push(m); },
      editStructure: (_c: unknown, _t: string, done: (c: unknown) => void) => done({ atoms: [{ id: 1 }], arrows: [], captions: [], shapes: [] }),
      drawingFiles: () => ({ svg: '<svg/>', cdxml: '<CDXML/>' }),
      contentsOfCdxml: () => null,
    } as unknown as SiPictureHost;
    const got = await Promise.race([new SiPictures(host).draw('', 'Drawing'), new Promise<string>((r) => setTimeout(() => r('still waiting'), 500))]);
    expect(got).toBeNull();
    expect(said.some((m) => /Disk full/.test(m))).toBe(true);
  });
});

import { SiFigureEditor, type SiFigureHost } from '../src/ui/si-figure';

describe('a figure’s Custom width', () => {
  it('clearing it also clears an older project’s width_cm, so the figure goes back to its own size', async () => {
    const project = await SiProject.create(new MemoryFolder(), 'Example project');
    const section = await project.addSection('text', 'Example section');
    await project.setFigureEntry(section, 'f-1', { file: '', width_cm: 8 });
    const host = { project, section, flash: () => {}, chosen: () => {} } as unknown as SiFigureHost;
    const f = new SiFigureEditor(host, 'f-1', 'Figure');
    expect(f.state.width).toBe(8);
    await f.setWidth(0);
    expect(f.state.width).toBe(0);
    await f.setWidth(6.5);
    expect(f.state.width).toBe(6.5);
    await f.setWidth(0);
    expect(f.state.width).toBe(0);
  });
});
