// @vitest-environment jsdom
//
// Captions and table cells on the screen, from a review of the shared text code: opening one and
// leaving it changes nothing, and Tab, Bullets and Numbering on lines selected whole.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { CaptionEditor, type CaptionResult, type EditorHost } from '../src/ui/caption-editor';
import { objectRun, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { listMarkers } from '../src/text/paragraphs';
import type { ParaStyle } from '../src/model';

type Private = { startCell(id: number, r: number, c: number): boolean; stopBox(): void; tabKey(shift: boolean): void };

function caption(text: string) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
  let result: CaptionResult | null = null;
  const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text }] }, {}, (r) => { result = r; });
  return { ed, finish: () => { ed.finish(); return rt.plainText(result!.runs) + (result!.runs.some((r) => r.sub) ? ' (sub)' : ''); } };
}
const cells = (): Partial<DocText> => ({
  runs: [objectRun(1)], paras: [{}],
  objects: { 1: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'at 80 oC' }] }, { runs: [{ text: 'CH2Cl2' }] }]], lines: 'grid' } } } as unknown as DocText['objects'],
});

describe('opening a caption or cell and leaving it', () => {
  it('changes nothing in a caption', () => {
    expect(caption('at 80 oC').finish()).toBe('at 80 oC');
    expect(caption('CH2Cl2').finish()).toBe('CH2Cl2');
  });
  it('still finishes a word typed there, corrected with Backspace too', () => {
    const a = caption('');
    for (const ch of 'CH2Cl2x') a.ed.ed.type(ch);
    a.ed.ed.backspace();
    expect(a.finish()).toBe('CH2Cl2 (sub)');
    // (typed in another place: the last word was not)
    const b = caption('in CH2Cl2');
    b.ed.ed.setCaret(0);
    b.ed.ed.type('x');
    b.ed.ed.setCaret(10);
    expect(b.finish()).toBe('xin CH2Cl2');
  });
  it('changes nothing in a table cell of a document, and makes no step of Undo', async () => {
    const { dm, f } = await docMode(cells());
    const p = dm as never as Private;
    const was = f.t;
    p.startCell(1, 0, 0);
    p.startCell(1, 0, 1);
    p.stopBox();
    expect(f.t).toBe(was);
    expect(f.ed.canUndo).toBe(false);
  }, 60000);
});

describe('lines selected whole in a document', () => {
  it('Tab indents a line selected with its line break, and does not replace it', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{}, {}] });
    f.ed.select(0, 4);
    (dm as never as Private).tabKey(false);
    expect(f.ed.text).toBe('One\nTwo');
    expect(f.t.paras[0].indent).toBeGreaterThan(0);
    expect(f.t.paras[1]).toEqual({});
  }, 60000);
  it('a bullet from the library keeps a Shift+Enter line in its item', async () => {
    const paras: ParaStyle[] = [{ list: 'bullet' }, { list: 'bullet', cont: true, soft: true }, { list: 'bullet' }];
    const { dm, f } = await docMode({ runs: [{ text: 'a\nb\nc' }], paras });
    f.ed.selectAll();
    dm.run('bulletlib-2');
    expect(f.t.paras.map((p) => [p.bullet, !!p.cont])).toEqual([['■', false], ['■', true], ['■', false]]);
  }, 60000);
  it('Multilevel List makes one item of a paragraph with a line break', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'a\nb\nc' }], paras: [{}, { soft: true }, {}] });
    f.ed.selectAll();
    dm.run('multilevel-legal');
    expect(listMarkers(f.t.paras)).toEqual(['1', null, '2']);
  }, 60000);
});
