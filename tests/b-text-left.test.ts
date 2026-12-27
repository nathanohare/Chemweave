// @vitest-environment jsdom
// Small things left from coordinators #2132, #2265 and #2266: the spacing boxes for unlike paragraphs, and a stereo label on a small bond.

import { beforeEach, describe, expect, it } from 'vitest';
import { ownStereoLabel, stereoSize } from '../src/chem/stereo';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { buildTextBar, type TextBarState } from '../src/ui/text-bar';
import { changeCase } from '../src/richtext';
import { TextEditing } from '../src/text/editing';
import { paraShared } from '../src/text/paragraphs';

describe('Space before and after in the text bar', () => {
  beforeEach(() => { document.body.replaceChildren(); });
  const bar = (state: Partial<TextBarState>) => {
    const el = document.createElement('div'), done: unknown[] = [];
    document.body.append(el);
    const look: TextBarState = { style: {}, line: 1, before: 0, after: 0, link: false, ...state };
    buildTextBar(el, { format: (f) => { done.push(f); return true; }, type: () => true, link: () => {}, state: () => look, back: () => {} }).refresh();
    const box = (t: string) => el.querySelector<HTMLInputElement>(`input[title^="${t}"]`)!;
    return { before: box('Space before'), after: box('Space after'), done };
  };
  it('are empty where the paragraphs differ, and set nothing until a number is typed', () => {
    const { before, after, done } = bar({ before: null, after: 6 });
    expect([before.value, after.value]).toEqual(['', '6']);
    before.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(done).toEqual([]);
    before.value = '4';
    before.dispatchEvent(new Event('change'));
    expect(done).toEqual([{ kind: 'para', patch: { spaceBefore: 4 } }]);
  });
  it('read the paragraphs selected', () => {
    expect([paraShared([{ spaceBefore: 6 }, { spaceBefore: 6 }], 'spaceBefore'), paraShared([{ spaceBefore: 6 }, {}], 'spaceBefore'), paraShared([{}, {}], 'spaceAfter')]).toEqual([6, null, 0]);
    const ed = new TextEditing({ runs: [{ text: 'one\ntwo' }], paras: [{ spaceBefore: 6 }, {}] }, {}, (t, size) => t.length * size * 0.5, 10);
    ed.setCaret(1);
    expect(ed.spacingLook()).toEqual({ before: 6, after: 0 });
    ed.selectAll();
    expect(ed.spacingLook()).toEqual({ before: null, after: 0 });
  });
});

describe('Change Case, Capitalize Each Word', () => {
  it('starts a word after a zero-width space, and not after a joiner, a soft hyphen or a mark for the writing direction', () => {
    // (Unicode Standard Annex #29, Word Boundaries: U+200B is no Format character there)
    const title = (t: string) => changeCase([{ text: t }], 0, t.length, 'title').map((r) => r.text).join('');
    expect(title('one\u200btwo')).toBe('One\u200bTwo');
    for (const c of ['\u200d', '\u00ad', '\u200e', '\u2060']) expect(title(`one${c}two`)).toBe(`One${c}two`);
  });
});

describe('a stereo label Chemweave placed on a small scaled bond', () => {
  it('keeps its place when the file is opened again, whatever the drawing’s line width', () => {
    const lost: string[] = [];
    for (const lineWidth of [0.25, 0.42, 0.4535, 0.6, 1]) for (let s = 0.2; s < 1.6; s += 0.037) {
      const doc = new Doc();
      doc.style = { ...doc.style, lineWidth };
      doc.edit('Draw', () => {
        // (but-2-ene; no source needed: only its label's size is looked at)
        const at = [[0, 0], [10, 6], [20, 0], [30, 6]].map(([x, y]) => doc.addAtom(100 + x, 100 + y).id);
        doc.addBond(at[0], at[1], 1); doc.addBond(at[2], at[3], 1);
        const b = doc.addBond(at[1], at[2], 2)!;
        doc.updateBond(b.id, { s, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: stereoSize(doc.style.labelSize) * s, auto: true } });
      });
      const back = readCdxml(writeCdxml(doc)).doc, b = [...back.bonds.values()].find((x) => x.order === 2)!;
      if (Math.abs((b.s ?? 1) - s) > 0.001 || !ownStereoLabel(b, back.style.labelSize)) lost.push(`${lineWidth} ${s.toFixed(3)}`);
    }
    expect(lost).toEqual([]);
  });
});
