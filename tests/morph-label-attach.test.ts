// @vitest-environment jsdom
//
// Reaction animation: a label whose bonds meet the same element at the start and the end (an
// O-benzyl ether's oxygen becoming an alcohol's OH, as in a hydrogenolysis of a benzyl ether:
// Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 23). Drawn facing left, the
// labels read "BnO" and "HO". The glyph kept solid while the rest of the label changes must be the
// same text at both ends: kept when the two glyphs differ, the end of the animation read "HBn".

import { describe, expect, it } from 'vitest';
import { MScene, type Glyph, type MLabel, type MNode, type MStyle } from '../src/morph/scene';
import { frame } from '../src/morph/frame';

const STYLE: MStyle = { lineWidth: 0.6, boldWidth: 2, marginWidth: 1.6, hashSpacing: 2.5, bondLength: 14.4, gap: 2.6, wedge: 4.5, labelSize: 10, font: 'Arial' };
const g = (text: string, dx: number, attach: boolean): Glyph => ({ text, dx, dy: 3.5, size: 10, attach } as Glyph);
const label = (shown: string, canon: string, glyphs: Glyph[]): MLabel => ({ shown, canon, attach: 'O', glyphs, boxes: glyphs.map((x) => ({ x1: x.dx, y1: -4, x2: x.dx + 6 * x.text.length, y2: 4 })), color: [0, 0, 0] });
const scene = (key: string, L: MLabel): MScene => {
  const sc = new MScene(STYLE);
  sc.nodes.set(key, { key, atom: Number(key), p: { x: 0, y: 0 }, label: L, charge: null, color: [0, 0, 0], frag: key, el: '8' } as MNode);
  return sc;
};
/** The text drawn at time t, read left to right (pieces at least half shown). */
const shownAt = (A: MScene, B: MScene, t: number) => frame(A, B, { nmap: new Map([['1', '2']]), bmap: new Map(), shifts: new Map(), slides: [] }, t)
  .texts.filter((p) => p.alpha >= 0.5).sort((p, q) => p.x - q.x).map((p) => p.text).join('');

describe('a label that keeps its attaching element', () => {
  it('ends with the end label when the glyph on the atom changes', () => {
    // as laid out facing left: the hyphenated "Bn" piece is the one across the atom in one, the O in the other
    const A = scene('1', label('BnO', 'OBn', [g('Bn', -3, true), g('O', 9, false)]));
    const B = scene('2', label('HO', 'OH', [g('H', -9, false), g('O', -3, true)]));
    expect(shownAt(A, B, 0)).toBe('BnO');
    expect(shownAt(A, B, 1)).toBe('HO');
  });

  it('keeps the shared glyph solid while the rest changes (OMe to OH)', () => {
    const A = scene('1', label('OMe', 'OMe', [g('O', -3, true), g('Me', 4, false)]));
    const B = scene('2', label('OH', 'OH', [g('O', -3, true), g('H', 4, false)]));
    const mid = frame(A, B, { nmap: new Map([['1', '2']]), bmap: new Map(), shifts: new Map(), slides: [] }, 0.5).texts;
    expect(mid.filter((p) => p.text === 'O').map((p) => p.alpha)).toEqual([1]);
    expect(shownAt(A, B, 1)).toBe('OH');
  });
});
