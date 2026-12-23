// @vitest-environment jsdom
//
// Decision (#1754, 2026-12-23): Number Compounds "should definitely not replace anything silently. In this case,
// display a dialog with a list of the potential conflicts, with options to accept/reject the replacement numbering
// suggested by the number compounds command".
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NumberConflict } from '../../src/chem/compound-numbers';
import { attachWhereItIs } from '../../src/editor/attached';
import { Editor } from '../../src/editor/editor';
import { plainMeasure } from '../../src/chem/reaction';
import { Renderer } from '../../src/render/renderer';
import { plainText } from '../../src/richtext';
import { Doc } from '../../src/model';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
afterEach(() => { document.body.replaceChildren(); });

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  // (jsdom has no canvas to measure text on)
  const ed = new Editor(doc, Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox }), host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}

/** Bonds side by side, each with a text under it, tied to it as its ID label or only typed there. */
function numbered(texts: { text: string; bold?: boolean; tied?: boolean }[]) {
  const doc = new Doc(), ed = editorOf(doc), ids: number[] = [];
  texts.forEach(({ text, bold, tied }, i) => doc.edit('d', () => {
    const a = doc.addAtom(i * 100 - 12, 0), b = doc.addAtom(i * 100 + 12, 0);
    doc.addBond(a.id, b.id);
    const c = doc.addCaption({ x: i * 100, y: 14, runs: [{ text, ...(bold ? { bold } : {}) }], justify: 'center' });
    if (tied) doc.updateCaption(c.id, { attach: attachWhereItIs(doc, c, new Set([a.id, b.id]), plainMeasure(doc), 'label')! });
    ids.push(c.id);
  }));
  const text = (id: number) => { const c = doc.captions.get(id); return c ? plainText(c.runs) : undefined; };
  return { doc, ed, ids, text };
}

describe('decision: Number Compounds and a text that may not be a number', () => {
  it('lists each one with its suggested number, and leaves the ones kept', () => {
    const { doc, ed, ids, text } = numbered([{ text: '95' }, { text: '94' }, { text: '7', bold: true, tied: true }]);
    expect(ed.numberConflicts({ start: 1 }).map((c) => [c.caption, c.from, c.to, c.maybeYield])).toEqual([[ids[0], '95', '1', true], [ids[1], '94', '2', true]]);
    // (asking changes nothing)
    expect(ids.map(text)).toEqual(['95', '94', '7']);
    expect(ed.numberCompounds({ start: 1, notNumbers: new Set([ids[0]]) })).toBe(3);
    // the text kept stays, its structure has a number of its own, and the others are replaced
    expect(ids.map(text)).toEqual(['95', '2', '3']);
    expect(doc.captions.size).toBe(4);
    expect([...doc.captions.values()].some((c) => plainText(c.runs) === '1')).toBe(true);
    doc.undo();
    expect(ids.map(text)).toEqual(['95', '94', '7']);
    expect(doc.captions.size).toBe(3);
  });

  it('a number only typed there is asked about, and one linked as an ID label is not', () => {
    const plain = numbered([{ text: '12a', bold: true }, { text: '3' }]);
    expect(plain.ed.numberConflicts({ start: 1 }).map((c) => [c.from, c.maybeYield])).toEqual([['12a', false], ['3', false]]);
    const linked = numbered([{ text: '45', bold: true, tied: true }, { text: '3', tied: true }]);
    expect(linked.ed.numberConflicts({ start: 1 })).toEqual([]);
    // (nothing to ask when it would get the number it has, or existing IDs are kept)
    expect(numbered([{ text: '1' }]).ed.numberConflicts({ start: 1 })).toEqual([]);
    expect(numbered([{ text: '95' }]).ed.numberConflicts({ start: 1, keep: true })).toEqual([]);
  });

  it('a linked label that says more than an ID is asked about, and starts as kept with a yield in it', () => {
    const { ed } = numbered([{ text: '3a, 85%', tied: true }, { text: 'catalyst', tied: true }, { text: '12', tied: true }]);
    expect(ed.numberConflicts({ start: 1 }).map((c) => [c.from, c.maybeYield])).toEqual([['3a, 85%', true], ['catalyst', false]]);
  });

  it('a text kept is not given out again as a new number', () => {
    const { doc, ed, ids } = numbered([{ text: '2' }, { text: '1a' }]);
    expect(ed.numberCompounds({ start: 1, notNumbers: new Set([ids[0]]) })).toBe(2);
    expect([...doc.captions.values()].map((c) => plainText(c.runs)).sort()).toEqual(['1', '2', '3']);
  });

  it('the window gives the texts to leave, and nothing when it is closed', async () => {
    const list: NumberConflict[] = [
      { caption: 1, atoms: [], from: '95', to: '1', maybeYield: true }, { caption: 2, atoms: [], from: '12a', to: '2', maybeYield: false }];
    const { askNumberConflicts } = await import('../../src/ui/number-conflicts');
    const open = () => { const p = askNumberConflicts(list, () => null), d = document.querySelector('dialog')!; return { p, d, button: (t: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === t)! }; };
    let w = open();
    expect([...w.d.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(2).map((c) => c.textContent))).toEqual([['95', '1'], ['12a', '2']]);
    // (one that may be a yield starts as kept)
    expect([...w.d.querySelectorAll<HTMLInputElement>('tbody input')].map((b) => b.checked)).toEqual([false, true]);
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1]));
    w = open();
    w.button('Replace All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set());
    w = open();
    w.button('Keep All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1, 2]));
    w = open();
    w.button('Cancel').click();
    expect(await w.p).toBeNull();
  });
});
