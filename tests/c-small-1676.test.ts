// @vitest-environment jsdom
//
// Two small leftovers: the reason Make Editable gives when an AI model's answer has more after its
// SMILES, and bold set on, or text typed in, part of a citation in Outline View.

import { describe, expect, it, vi } from 'vitest';
import type { TextRun } from '../src/model';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { OutlineView } from '../src/ui/outline-view';
import { ACS_1996 } from '../src/style';

vi.mock('../src/ui/import-structures', async (real) => ({
  ...(await real<typeof import('../src/ui/import-structures')>()),
  decodePicture: async () => ({ width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4).fill(255) }),
}));

describe('Make Editable with an AI model\'s answer that has more after its SMILES', () => {
  const said = async (smiles: string): Promise<string> => {
    const { readPicture } = await import('../src/ui/doc-make-editable');
    const flashes: string[] = [];
    const host = { read: async () => ({ result: { kind: 'smiles' as const, smiles, note: '', ms: 0 }, molblock: null }), check: async () => [], flash: (m: string) => { flashes.push(m); } };
    const pic = { kind: 'picture' as const, src: 'data:image/png;base64,QUJD', w: 100, h: 100 };
    expect(await readPicture(host, pic as never, ACS_1996)).toBeNull();
    return flashes.join('\n');
  };

  it('names the text after the space as the reason', async () => {
    // no source needed: the messages repeat the answers given to them
    expect(await said('CCO ethanol')).toBe('The AI model\'s SMILES (CCO ethanol) has a space in it, and what comes after it (ethanol) can\'t be read, so nothing was drawn.');
    // no source needed: as above
    expect(await said('CCO >> CC=O')).toContain('what comes after it (>> CC=O) can\'t be read');
    // no source needed: an answer with no space is still the engine's to refuse
    expect(await said('C1CC')).toBe('The AI model\'s answer (C1CC) isn\'t a structure the chemistry engine can read.');
  });
});

describe('a citation in Outline View', () => {
  const cited: TextRun[] = [{ text: 'Known ' }, { text: '[12]', cite: '12', sup: true }, { text: ' result' }];
  function open(ph: 'title' | 'body') {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('title-content');
    const cap = () => [...d.docOf(0).captions.values()].find((c) => c.ph === ph)!;
    d.docOf(0).edit('fill', () => d.docOf(0).updateCaption(cap().id, { runs: cited }));
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    view.show(true);
    const box = parent.querySelector<HTMLElement>(`.ol-${ph}`)!;
    box.tabIndex = 0;
    box.focus();
    /** The text node and offset of a place in the box's text. */
    const place = (at: number): [Node, number] => {
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const l = n.textContent!.length; if (at <= l) return [n, at]; at -= l; }
      throw new Error('past the end');
    };
    const select = (from: number, to: number) => { const [a, i] = place(from), [b, j] = place(to); getSelection()!.setBaseAndExtent(a, i, b, j); };
    const bold = () => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true }));
    const type = (at: number, text: string) => {
      const [n, i] = place(at);
      (n as Text).insertData(i, text);
      getSelection()!.setBaseAndExtent(n, i + text.length, n, i + text.length);
      box.dispatchEvent(new Event('input'));
    };
    const close = () => { view.show(false); parent.remove(); };
    return { runs: () => cap().runs, box, select, bold, type, close };
  }

  it('is bold as a whole when part of it is made bold, its number once', () => {
    for (const ph of ['title', 'body'] as const) {
      const o = open(ph);
      o.select(7, 9);
      o.bold();
      expect(o.runs()).toEqual([{ text: 'Known ' }, { text: '[12]', cite: '12', sup: true, bold: true }, { text: ' result' }]);
      // the box shows it so too, and the same keys take it off again
      expect([...o.box.querySelectorAll('span')].find((s) => s.textContent === '[12]')!.style.fontWeight).toBe('bold');
      o.select(7, 9);
      o.bold();
      expect(o.runs()).toEqual(cited);
      o.close();
    }
  });

  it('keeps bold on the words typed inside it, which go after it', () => {
    for (const ph of ['title', 'body'] as const) {
      const o = open(ph);
      o.type(8, 'new');
      o.select(8, 11);
      o.bold();
      expect(o.runs()).toEqual([{ text: 'Known ' }, { text: '[12]', cite: '12', sup: true }, { text: 'new', bold: true }, { text: ' result' }]);
      expect(o.box.textContent).toBe('Known [12]new result');
      o.close();
    }
  });
});
