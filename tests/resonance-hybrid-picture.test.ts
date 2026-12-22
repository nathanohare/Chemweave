// @vitest-environment jsdom
//
// The resonance hybrid is a picture on the card for now: nothing puts it on the page.
import { describe, expect, it, vi } from 'vitest';
import { Doc, type Atom, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { hybridDrawing } from '../src/chem/resonance-draw';
import { drawResonance } from '../src/editor/resonance-place';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { soundContents } from '../src/io/clip-check';
import { showResonanceCard } from '../src/ui/resonance-card';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const L = new Doc().style.bondLength, C30 = Math.sqrt(3) / 2;
function build(atoms: [number, number, number?, Partial<Atom>?][], bonds: [number, number, number?][]): Doc {
  const doc = new Doc();
  doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(at[a], at[b], order);
  });
  return doc;
}
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const acetate = () => build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
const looks = (d: { atoms: Iterable<Atom>; bonds: Iterable<{ hybrid?: unknown }> }) => [...d.atoms, ...d.bonds].filter((x) => x.hybrid).length;

describe('the resonance hybrid is only a picture', () => {
  it('Draw places the structures and leaves the hybrid out, though asked for it', () => {
    const doc = acetate(), r = res(doc);
    drawResonance(doc, r, r.list, { hybrid: true, labels: true }, plainMeasure);
    expect(doc.atoms.size).toBe(8);
    expect(looks({ atoms: doc.atoms.values(), bonds: doc.bonds.values() })).toBe(0);
    expect([...doc.captions.values()].some((c) => c.runs.some((x) => x.text === 'Hybrid'))).toBe(false);
  });
  it('a file or the clipboard brings none in, and the charge is shown', () => {
    const r = res(acetate()), d = hybridDrawing(r, r.list);
    expect(looks({ atoms: d.atoms.values(), bonds: d.bonds.values() })).toBeGreaterThan(0);
    const back = readCdxml(writeCdxml(d)).doc;
    expect(looks({ atoms: back.atoms.values(), bonds: back.bonds.values() })).toBe(0);
    // (a Word or Excel file keeps a drawing's own data whole)
    const kept = new Doc(); kept.restoreContents(d.contents());
    expect(looks({ atoms: kept.atoms.values(), bonds: kept.bonds.values() })).toBe(0);
    expect([...kept.atoms.values()].filter((a) => a.charge && !a.hideCharge)).toHaveLength(1);
    // (our own clipboard data is refused, so the paste is of the CDXML beside it)
    expect(soundContents(JSON.parse(JSON.stringify(d.contents())))).toBeNull();
    expect(soundContents(JSON.parse(JSON.stringify(acetate().contents())))).not.toBeNull();
  });
  it('the card shows it with no check box', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const r = res(acetate());
    showResonanceCard(r, { measure: plainMeasure, paint: () => {}, beside: { x1: 0, y1: 0, x2: 10, y2: 10 }, room: { x1: 0, y1: 0, x2: 900, y2: 700 } }, { draw: () => {}, practice: () => {}, closed: () => {} } as never);
    const tiles = [...document.querySelectorAll('.reso-tile')];
    expect(tiles.map((t) => t.querySelectorAll('input').length)).toEqual([1, 1, 0]);
  });
  // no source needed: the charge of one repeat unit is that of its carboxylate
  it('in a numbered repeat, the charge outside is that of them all; repeated n times, it is inside the repeat’s brackets', () => {
    const say = (repeat: string) => {
      const doc = build([[0, 0], [C30, 0.5], [2 * C30, 0], [C30, 1.5], [0, 2, 8], [2 * C30, 2, 8, { charge: -1 }], [-C30, 0.5], [3 * C30, 0.5]], [[0, 1], [1, 2], [1, 3], [3, 4, 2], [3, 5], [6, 0], [2, 7]]);
      const x = (n: number) => 200 + n * C30 * L, y1 = 200 - 2.8 * L, y2 = 200 + 0.6 * L;
      doc.edit('brackets', () => {
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: x(-0.9), y1: y2, x2: x(-0.9), y2: y1 });
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: x(2.9), y1, x2: x(2.9), y2, repeat });
      });
      const r = res(doc), d = hybridDrawing(r, r.list), near = (s: Shape, n: number) => Math.abs(s.x1 - x(n)) < 0.01;
      const added = [...d.shapes.values()].filter((s) => s.kind === 'bracket' && !near(s, -0.9) && !near(s, 2.9)).map((s) => s.x1).sort((a, b) => a - b);
      return [[...d.captions.values()].map((c) => c.runs.map((t) => t.text).join('')).join(), added.length, added[0] < x(-0.9)];
    };
    expect(say('2')).toEqual(['2−', 2, true]);
    expect(say('n')).toEqual(['−', 2, false]);
  });
});
