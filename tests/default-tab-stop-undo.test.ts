// @vitest-environment jsdom
// Paragraph ▸ Tabs with Default tab stops changed, run as the command: in the document's text, in
// a text box and in a table cell, one Ctrl+Z puts back both the document's default tab stops and
// the paragraph's own stops, whether the stops were changed too or only the default.
import { afterEach, describe, it, expect } from 'vitest';
import { docMode, type } from './doc-mode-harness';
import { objectRun, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TabStop } from '../src/model';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

type Private = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; stopBox(): void };

/** Answer the Tabs window: a stop typed and set (when given), the default tab stops typed, then OK. */
async function answerTabs(defaultTab: string, stop?: string): Promise<void> {
  for (let i = 0; i < 20 && !document.querySelector('dialog.tabs-dialog'); i++) await Promise.resolve();
  const d = document.querySelector<HTMLDialogElement>('dialog.tabs-dialog')!;
  if (stop) {
    d.querySelector<HTMLInputElement>('.tabs-pos input')!.value = stop;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Set')!.click();
  }
  d.querySelector<HTMLInputElement>('.tabs-default input')!.value = defaultTab;
  d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const cases: [string, boolean][] = [['only the default changed', false], ['the stops and the default changed', true]];

describe('Default tab stops, one step of Undo', () => {
  for (const [what, withStop] of cases) {
    it(`in the document's text: ${what}`, async () => {
      const { dm, f, ta } = await docMode({ runs: [{ text: 'a\tb' }], paras: [{}] });
      type(ta, 'x');
      const before = f.t;
      dm.run('para-tabs');
      await answerTabs('1 in', withStop ? '2 in' : undefined);
      expect(f.t.defaultTab).toBe(72);
      expect(f.t.paras[0].tabs?.map((s) => s.pos)).toEqual(withStop ? [144] : undefined);
      dm.run('undo');
      expect(f.t.defaultTab).toBeUndefined();
      expect(f.t.paras[0].tabs).toEqual(before.paras[0].tabs);
      // the typing before is still there: it is the step before
      expect(rt.plainText(f.t.runs)).toBe(rt.plainText(before.runs));
      dm.run('redo');
      expect(f.t.defaultTab).toBe(72);
    }, 60000);

    it(`in a text box: ${what}`, async () => {
      const { dm, f, ta } = await docMode({ runs: [{ text: 'See this. ' }], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 } } as never });
      f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(1, {})] }, 'Insert');
      const box = () => f.t.objects[1] as { runs: never; paras?: { tabs?: TabStop[] }[] };
      const p = dm as never as Private;
      p.startBox(1);
      type(ta, ' more');
      dm.run('para-tabs');
      await answerTabs('1 in', withStop ? '2 in' : undefined);
      expect(f.t.defaultTab).toBe(72);
      expect(box().paras?.[0]?.tabs?.map((s) => s.pos)).toEqual(withStop ? [144] : undefined);
      // still typing in the box
      expect(f.box?.id).toBe(1);
      dm.run('undo');
      expect(f.t.defaultTab).toBeUndefined();
      expect(box().paras?.[0]?.tabs).toBeUndefined();
      // the typing in the box is the step before, and stays
      expect(rt.plainText(box().runs)).toBe('Box more');
      dm.run('undo');
      expect(rt.plainText(box().runs)).toBe('Box');
      expect((f.t as DocText).defaultTab).toBeUndefined();
    }, 60000);

    it(`in a table cell: ${what}`, async () => {
      const { dm, f, ta } = await docMode({ runs: [{ text: 'Table 1. ' }], paras: [{}], objects: { 2: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }]], head: 1 } } } as never });
      f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(2, {})] }, 'Insert table');
      const cell = () => (f.t.objects[2] as { table: { rows: { runs: never; paras?: { tabs?: TabStop[] }[] }[][] } }).table.rows[0][1];
      (dm as never as Private).startCell(2, 0, 1);
      type(ta, ' (%)');
      dm.run('para-tabs');
      await answerTabs('1 in', withStop ? '2 in' : undefined);
      expect(f.t.defaultTab).toBe(72);
      expect(cell().paras?.[0]?.tabs?.map((s) => s.pos)).toEqual(withStop ? [144] : undefined);
      dm.run('undo');
      expect(f.t.defaultTab).toBeUndefined();
      expect(cell().paras?.[0]?.tabs).toBeUndefined();
      expect(rt.plainText(cell().runs)).toBe('Yield (%)');
    }, 60000);
  }
});
