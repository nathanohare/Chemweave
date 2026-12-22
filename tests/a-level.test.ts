// @vitest-environment jsdom
// Document mode: heading levels and styles chosen while a table cell is typed into.
import { describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60000 });

import { docMode, type } from './doc-mode-harness';
import { objectRun, type DocObject } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import * as rt from '../src/richtext';

/* eslint-disable @typescript-eslint/no-explicit-any */
const table = { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }]], head: 0, lines: 'grid' } } as unknown as DocObject;
const cell = (f: DocFile) => rt.plainText((f.t.objects[1] as any).table.rows[0][0].runs);

async function inCell(): Promise<{ p: any; f: DocFile; ta: HTMLTextAreaElement; said: string[] }> {
  const said: string[] = [];
  const { dm, f, ta } = await docMode({ runs: [{ text: 'Introduction\nAspirin was made.\n' }, objectRun(1), { text: '\nEnd' }], paras: [{}, {}, {}, {}], objects: { 1: table } }, { flash: (m: string) => { said.push(m); } });
  const p = dm as any;
  p.run('view-outline');
  f.ed.setCaret(0);
  p.startCell(1, 0, 0);
  return { p, f, ta, said };
}
const levelBox = (v: string) => {
  const s = document.querySelector<HTMLSelectElement>('#doc-outline-level')!;
  s.value = v;
  s.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('the Outlining tab\'s Level box', () => {
  it('leaves a table cell\'s text, and every other paragraph, as they were', async () => {
    const { f, ta, said } = await inCell();
    type(ta, ' 1');
    levelBox('1');
    expect(cell(f)).toBe('Entry 1');
    expect(f.ed.text.startsWith('Introduction\nAspirin was made.\n')).toBe(true);
    expect(f.t.paras.every((x) => !x.style || x.style === 'Normal')).toBe(true);
    expect(said.join(' ')).toContain('click it first');
    // typing goes on in the cell, and the box shows a real level again
    type(ta, 'a');
    expect(cell(f)).toBe('Entry 1a');
  });

  it('still sets the level of the paragraph the caret is in, as one Undo step', async () => {
    const { p, f } = await inCell();
    p.stopBox();
    f.ed.setCaret(0);
    levelBox('2');
    expect(f.t.paras[0].style).toBe('Heading2');
    p.run('undo');
    expect(f.t.paras[0].style ?? 'Normal').toBe('Normal');
    expect(cell(f)).toBe('Entry');
  });
});

describe('styles and Promote chosen in a table cell', () => {
  it('are gray there with the reason in the tooltip, and again as they were in the text', async () => {
    const { p } = await inCell();
    const promote = document.querySelector<HTMLButtonElement>('button[data-doc="outline-promote"]')!;
    const box = document.querySelector<HTMLSelectElement>('#doc-outline-level')!;
    const tip = 'The outline level of the paragraph';
    expect([promote.getAttribute('aria-disabled'), box.disabled]).toEqual(['true', true]);
    expect(promote.title).toContain('click it first');
    expect(box.title).toContain('click it first');
    p.stopBox();
    expect([promote.getAttribute('aria-disabled'), box.disabled, box.title]).toEqual([null, false, tip]);
    expect(promote.title).not.toContain('click it first');
  });
  it('Collapse from a cell leaves the headings as they were', async () => {
    const { p, f, said } = await inCell();
    p.stopBox();
    f.ed.setCaret(0);
    levelBox('1');
    p.startCell(1, 0, 0);
    p.run('outline-collapse');
    expect(p.outline().collapsed).toEqual([]);
    expect(said.join(' ')).toContain('click it first');
  });
  it('don\'t change the paragraph the document\'s caret was left in', async () => {
    for (const cmd of ['style-h1', 'style-id:Title', 'outline-promote', 'outline-heading1', 'outline-down']) {
      const { p, f, said } = await inCell();
      const before = JSON.stringify([f.t.runs, f.t.paras]);
      p.run(cmd);
      expect(JSON.stringify([f.t.runs, f.t.paras]), cmd).toBe(before);
      expect(said.length, cmd).toBe(1);
    }
  });
});
