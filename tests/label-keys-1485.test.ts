// @vitest-environment jsdom
//
// The atom label box on keyboards with a + key of its own (coordinators #1485): Ctrl++ raises the
// selected characters there, as it does in a text box. It lowered them, as Ctrl+= does.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

window.requestAnimationFrame = () => 0;
// (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

function editorWith(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

/** A chain of four carbons. */
function butane(doc: Doc): number[] {
  let ids: number[] = [];
  doc.edit('Chain', () => {
    ids = [0, 1, 2, 3].map((i) => doc.addAtom(100 + 13 * i, 100 + (i % 2) * 7.5).id);
    for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1], 1);
  });
  return ids;
}

/** Type "Ax", select it and press a key with Ctrl; the class the characters then have. */
function after(key: string, code: string, shiftKey = false): string {
  const doc = new Doc();
  const ed = editorWith(doc);
  ed.editLabel(butane(doc)[0]);
  const box = document.querySelector<HTMLElement>('.label-input')!;
  box.textContent = 'Ax';
  box.dispatchEvent(new Event('input'));
  const r = document.createRange();
  r.selectNodeContents(box);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(r);
  box.dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, ctrlKey: true, bubbles: true, cancelable: true }));
  // (the box has a span for each character)
  const got = [...new Set([...box.querySelectorAll('span')].map((s) => s.className))].join(' ');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return got;
}

describe('raising and lowering characters in the atom label box', () => {
  it('Ctrl and a + key raises (German, Swedish, the number pad)', () => {
    expect(after('+', 'BracketRight')).toBe('sup');
    expect(after('+', 'Minus')).toBe('sup');
    expect(after('+', 'NumpadAdd')).toBe('sup');
  });

  it('Ctrl+= still lowers and Ctrl+Shift+= still raises', () => {
    expect(after('=', 'Equal')).toBe('sub');
    expect(after('+', 'Equal', true)).toBe('sup');
  });
});
