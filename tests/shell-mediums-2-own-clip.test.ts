// @vitest-environment jsdom
//
// A document's own clipboard type, pasted in another window: a real copy, made by Document mode's
// own Copy, comes through the check unchanged, with every kind of figure and field and their
// settings; hostile shapes are left out without stopping the paste. (The module checked is new in
// this branch, so it is imported inside each test.) The structure is ethanol, CH3-CH2-OH, as a
// textbook skeletal formula; no chemistry value is checked.
import { describe, expect, it } from 'vitest';
import { docMode, press } from './doc-mode-harness';
import { Doc } from '../src/model';
import { newChartBox } from '../src/sheet/chart-box';
import { emptyTable } from '../src/table';
import { blankRef } from '../src/document/references';
import type { DocObject } from '../src/document/document';

// (modules new in this branch, loaded inside the tests that use them, so this file loads where they don't exist yet)
const OWN_COPY = '../src/text/own-copy', OWN_CLIP = '../src/document/own-clip';
const ownCopyModule = (): Promise<typeof import('../src/text/own-copy')> => import(/* @vite-ignore */ OWN_COPY);
const ownClipModule = (): Promise<typeof import('../src/document/own-clip')> => import(/* @vite-ignore */ OWN_CLIP);


const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function ethanol() {
  const d = new Doc();
  d.bulk(() => {
    const a = d.addAtom(0, 0, 6).id, b = d.addAtom(12.5, -7.2, 6).id, o = d.addAtom(25, 0, 8).id;
    d.addBond(a, b); d.addBond(b, o);
  });
  return d.contents();
}

/** One of each kind of figure and field, with the settings Document mode gives them. */
function objects(): Record<number, DocObject> {
  const float = { wrap: 'square' as const, x: 10, y: 20, side: 'left' as const, xFrom: 'margin' as const, yFrom: 'para' as const, gap: 9, z: 2, group: 1, name: 'Figure 1', hidden: false, inline: false, effect: { l: 1, t: 1, r: 1, b: 1 } };
  const look = { frame: 1, frameColor: '#000000', shadow: 'soft' as const };
  const table = emptyTable(2, 2, 10);
  const line = { style: 'single' as const, w: 0.5, color: '#000000' };
  table.rows[0][0] = { ...table.rows[0][0], runs: [{ text: 'Example', bold: true }], borders: { top: line, bottom: line }, pad: { left: 2 }, fig: { w: 20, h: 10 }, align: 'center', fill: '#eeeeee' };
  return {
    1: { kind: 'drawing', contents: ethanol(), scale: 1.2, look, float, alt: 'Ethanol', frame: { x: 0, y: 0, w: 100, h: 80 }, rot: 90, flipH: true,
      fromPicture: { picture: { kind: 'picture', src: PNG, w: 50, h: 40 }, at: { x: 0, y: 0, w: 50, h: 40 }, style: 'match', look: { bondLength: 14.4, lineWidth: null, labelSize: null }, parts: [{ molblock: 'Example' }], trace: { on: true, opacity: 0.35, tint: 'gray' } } },
    2: { kind: 'picture', src: PNG, w: 120, h: 80, px: { w: 240, h: 160 }, look, float, chart: newChartBox('bar'), crop: { l: 0.1, t: 0, r: 0, b: 0.2 },
      fx: { bright: 0.2, contrast: -0.1, recolor: { kind: 'tint', dark: '#000000', light: '#ffffff' }, bg: { tol: 20, keep: [[1, 2]] } },
      embed: { prog: 'Excel.Sheet.12', part: 'package', ext: 'xlsx', data: 'data:application/octet-stream;base64,AA==', name: 'Example.xlsx', icon: true }, alt: 'A chart' },
    3: { kind: 'textbox', runs: [{ text: 'A note' }], paras: [{ align: 'center' }], w: 100, h: 50, fill: '#ffff00', look, wfill: '<a:gradFill/>', geo: 'rect', float },
    4: { kind: 'table', table: { ...table, look: { header: true, bandRows: true }, rowH: [{ h: 20, exact: true }, null], pad: { top: 1, bottom: 1, left: 5, right: 5 }, width: { pct: 50 }, indent: 5, autofit: true, edges: [[{ left: 0, top: 0, bottom: 1, right: 1 }]], edgesKey: 'k', title: [{ text: 'Table 1' }], style: 'Table Grid' } },
    5: { kind: 'toc', levels: 3, look: [{ font: 'Arial', size: 12, bold: true }, null, { italic: true }], noLinks: true },
    6: { kind: 'field', code: 'pageref', target: 'Intro', instr: 'PAGEREF Intro', text: '3' },
    7: { kind: 'note', runs: [{ text: 'See the SI.' }], end: true },
    8: { kind: 'seq', name: 'Compound', si: { '': 'cmpd-1' } },
    9: { kind: 'cite', refs: ['r1'] },
    10: { kind: 'math', tex: 'x^2' },
    11: { kind: 'form', type: 'drop', name: 'Choice', items: ['A', 'B'], value: 'A' },
    12: { kind: 'si', what: 'label', key: 'cmpd-1', text: '1' },
    13: { kind: 'index', cols: 2, letters: true },
    14: { kind: 'toa', cat: 1, passim: true },
    15: { kind: 'tof', name: 'Figure' },
    16: { kind: 'bib' },
    17: { kind: 'ref', target: 8 },
    18: { kind: 'field', code: 'page' },
  } as Record<number, DocObject>;
}

/** Copy the whole document with Document mode's own Copy; the own clipboard type it wrote. */
async function copied(): Promise<unknown> {
  const objs = objects();
  const ids = Object.keys(objs).map(Number);
  const ref = { ...blankRef('article', 'r1'), title: 'An example', authors: ['Researcher, A.'], year: '2020' };
  const { ta } = await docMode({ runs: [{ text: 'Start ' }, ...ids.map((id) => ({ text: '￼', obj: id })), { text: ' end' }], paras: [{}], objects: objs, references: [ref] });
  press(ta, 'a', { ctrlKey: true });
  const data = new Map<string, string>();
  const e = new Event('copy', { cancelable: true, bubbles: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '' } });
  ta.dispatchEvent(e);
  const j = data.get('application/x-chem-illustrator-document');
  expect(j).toBeTruthy();
  return JSON.parse(j!);
}

describe('a document\'s own clipboard type, pasted in another window', () => {
  it('comes through the check unchanged, every figure and field with its settings', async () => {
    const { checkedOwn } = await ownClipModule();
    const copy = await copied() as { objects: Record<string, unknown> };
    // (the copy holds every one of them)
    expect(Object.keys(copy.objects).map(Number).sort((a, b) => a - b)).toEqual(Object.keys(objects()).map(Number));
    expect(checkedOwn(copy)).toEqual(copy);
  }, 60000);

  it('keeps Word fields, page numbers and bookmark references', async () => {
    const { ownObject } = await ownClipModule();
    for (const f of [{ kind: 'field', code: 'page' }, { kind: 'field', code: 'date', format: 'MMMM d, yyyy' }, { kind: 'field', code: 'word', instr: 'DOCPROPERTY Example', text: 'x' }]) expect(ownObject(f)).toEqual(f);
    expect(ownObject({ kind: 'field', code: 'nonsense' })).toBeNull();
  });

  it('survives hostile shapes: wrong kinds are left out or brought into range, never thrown on', async () => {
    const { checkedOwn, ownObject } = await ownClipModule();
    const hostile: unknown[] = [
      { kind: 'drawing', contents: { atoms: 'x' } },
      { kind: 'picture', src: 'javascript:alert(1)', w: 1, h: 1 },
      { kind: 'picture', src: PNG, w: 1, h: 1, embed: { prog: 'x', part: 'ole', ext: '../../evil', data: 'AA' } },
      { kind: 'picture', src: PNG, w: 1, h: 1, chart: { chart: 5, cells: 'x' } },
      { kind: 'table', table: { cols: [1], rows: [[{ runs: [{ text: 'a' }], borders: { top: { style: 'wavy', w: 1, color: '#000000' } } }]], head: 0, lines: 'grid', rowH: 'tall', look: { header: 'yes' } } },
      { kind: 'textbox', runs: [{ text: 'a' }], w: 1e12, float: { wrap: 'square', x: 0, y: 0, effect: 'big', z: 'top' } },
      { kind: 'toc', levels: 99, look: [{ size: 'big' }] },
    ];
    expect(() => checkedOwn({ runs: [{ text: 'a' }], paras: [], objects: Object.fromEntries(hostile.map((o, i) => [i, o])) })).not.toThrow();
    expect(ownObject(hostile[0])).toBeNull();
    expect(ownObject(hostile[1])).toBeNull();
    expect(ownObject(hostile[2])).not.toHaveProperty('embed');
    expect(ownObject(hostile[3])).not.toHaveProperty('chart');
    const t = ownObject(hostile[4]) as Extract<DocObject, { kind: 'table' }>;
    expect(t.table.rows[0][0]).toEqual({ runs: [{ text: 'a' }], borders: {} });
    expect(t.table).not.toHaveProperty('rowH');
    expect(t.table.look).toEqual({});
    const box = ownObject(hostile[5]) as Extract<DocObject, { kind: 'textbox' }>;
    expect(box.w).toBe(1e6);
    expect(box.float).toEqual({ wrap: 'square', x: 0, y: 0 });
    expect(ownObject(hostile[6])).toEqual({ kind: 'toc', levels: 9, look: [{}] });
  });
});
