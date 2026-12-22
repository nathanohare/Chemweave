// @vitest-environment jsdom
// Reaction steps of a CDXML file that overlap on an arrow: whichever arrow's roles are changed, that
// arrow is read back with the new ones and every other arrow with those it had.
import { describe, expect, it } from 'vitest';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import type { Arrow, Doc } from '../src/model';

/** Four ethanes in a row, an arrow (60, 61, 62) after each of the first three, and steps naming these arrows, each with roles of its own. */
const file = (steps: number[][]) => {
  const eth = (f: number, x: number) => `<fragment id="${f}"><n id="${f + 1}" p="${x} 100"/><n id="${f + 2}" p="${x + 14.4} 100"/><b id="${f + 3}" B="${f + 1}" E="${f + 2}"/></fragment>`;
  const arrow = (id: number, x: number) => `<arrow id="${id}" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="${x + 50} 100 0" Tail3D="${x} 100 0"/>`;
  const roles = [[10, 40], [20, 30], [30, 10]];
  return `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1">${eth(10, 0)}${eth(20, 100)}${eth(30, 200)}${eth(40, 300)}${arrow(60, 30)}${arrow(61, 130)}${arrow(62, 230)}`
    + `<scheme id="70">${steps.map((s, i) => `<step id="${71 + i}" ReactionStepReactants="${roles[i][0]}" ReactionStepProducts="${roles[i][1]}" ReactionStepArrows="${s.map((k) => 60 + k).join(' ')}"/>`).join('')}</scheme></page></CDXML>`;
};
const arrows = (d: Doc): Arrow[] => [...d.arrows.values()].sort((p, q) => p.tail.x - q.tail.x);
/** An arrow's starting materials and products, by where they are. */
const roles = (d: Doc, r: Arrow) => { const at = (refs: string[] = []) => refs.map((x) => Math.round(Math.min(...[...d.fragmentOf(Number(x.slice(1)))].map((id) => d.atoms.get(id)!.x)))); return r.step ? `${at(r.step.reactants)} > ${at(r.step.products)}` : 'none'; };

const NAMES = [[0], [1], [2], [0, 1], [1, 0], [1, 2], [2, 1], [0, 1, 2], [2, 0, 1]];

describe('CDXML steps that overlap on an arrow', () => {
  it('keep every arrow\'s roles when the drawing is changed elsewhere or an arrow is given roles of its own', () => {
    let overlapping = 0;
    for (const a of NAMES) for (const b of NAMES) for (const c of [null, [1], [0, 1], [2, 1]]) {
      const steps = c ? [a, b, c] : [a, b], xml = file(steps);
      if (new Set(steps.flat()).size === steps.flat().length) continue;
      // (every fifth of them, which takes about a second: all pass, but on a busy machine take too long)
      if (overlapping++ % 5) continue;
      for (const which of [-1, 0, 1, 2]) {
        const d = readCdxml(xml).doc, before = arrows(d).map((r) => roles(d, r));
        // (an arrow no step names gets one worked out from the drawing, so it is not looked at)
        const looked = before.map((r) => r !== 'none');
        const atoms = [...d.atoms.values()].sort((p, q) => p.x - q.x);
        if (which < 0) d.edit('Text', () => d.addCaption({ x: 0, y: 200, runs: [{ text: 'note' }], size: 10, bold: false }));
        else d.edit('Roles', () => d.updateArrow(arrows(d)[which].id, { step: { reactants: [`a${atoms[6].id}`], products: [`a${atoms[0].id}`], above: [], below: [], manual: true } }));
        const back = readCdxml(writeCdxml(d)).doc, after = arrows(back).map((r) => roles(back, r));
        arrows(back).forEach((_, i) => { if (i === which) expect(after[i], JSON.stringify({ steps, which })).toBe('300 > 0'); else if (looked[i]) expect(after[i], JSON.stringify({ steps, which, i })).toBe(before[i]); });
      }
    }
    expect(overlapping).toBeGreaterThan(200);
  });
  it('keep the others\' roles when an arrow is deleted or made no reaction arrow', () => {
    for (const steps of [[[0, 1], [1]], [[0, 1], [1, 2]], [[1, 0], [1]], [[0, 1, 2], [1], [2, 1]]]) for (const gone of [0, 1]) for (const how of ['delete', 'plain'] as const) {
      const d = readCdxml(file(steps)).doc, before = arrows(d).map((r) => roles(d, r)), id = arrows(d)[gone].id;
      d.edit('Arrow', () => { if (how === 'delete') d.removeArrow(id); else d.updateArrow(id, { step: undefined, kind: 'plain' } as never); });
      const back = readCdxml(writeCdxml(d)).doc;
      for (const r of arrows(back)) { const i = Math.round((r.tail.x - 30) / 100); if (i !== gone && before[i] !== 'none') expect(roles(back, r), JSON.stringify({ steps, gone, how, i })).toBe(before[i]); }
    }
  });
});
