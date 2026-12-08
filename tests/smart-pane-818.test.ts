// @vitest-environment jsdom
//
// The Smart Scheme pane and gallery (batch 818):
//  - a route that converges (0 → 1 → 3 and 0 → 2 → 3) has a row for its extra step, so its text can be typed.
import { describe, it, expect, beforeAll } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart, readSmart } from '../src/chem/smart-scheme';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import type { Selection } from '../src/editor/arrange';

beforeAll(() => {
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
  }
});

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

function pane(doc: Doc, id: number): SmartPane {
  const m = plainMeasure(doc);
  const noop = () => undefined;
  const hooks = {
    doc: () => doc, measure: () => m, selected: () => id,
    screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 1000, y2: 800 }), work: () => new DOMRect(0, 0, 1000, 800),
    add: noop, dock: noop, slotRuns: noop, remove: noop, move: noop, picked: () => undefined, hot: noop,
    stepRuns: noop, toStructure: noop, toText: noop, stepToStructure: noop, stepToText: noop, selectHolder: noop, arrange: noop, format: noop, ungroup: noop,
    addLoop: noop, removeLoop: noop, addBranch: noop, removeBranch: noop, reverseStep: noop, loopMiddle: noop, stepNames: noop, cleanUpCycle: noop,
  } as unknown as SmartPaneHooks;
  const p = new SmartPane(hooks);
  p.setOutlineOpen(true);
  p.refresh();
  return p;
}

describe('Smart pane: a converging route', () => {
  it('shows a row for the step that joins two species already on a route', () => {
    document.body.replaceChildren();
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('make', () => {
      const s = sel();
      // A at the left, B above and C below in the middle, D at the right: A → B → D and A → C → D
      const at = [{ x: 100, y: 200 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 500, y: 200 }];
      const caps = ['A', 'B', 'C', 'D'].map((t, i) => doc.addCaption({ ...at[i], runs: [{ text: t }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      for (const [a, b] of [[0, 1], [1, 3], [0, 2], [2, 3]]) {
        const p = at[a], q = at[b];
        s.arrows.add(doc.addArrow({
          headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
          tail: { x: p.x + (q.x - p.x) * 0.25, y: p.y + (q.y - p.y) * 0.25 }, head: { x: p.x + (q.x - p.x) * 0.75, y: p.y + (q.y - p.y) * 0.75 },
          step: { reactants: ['c' + caps[a].id], products: ['c' + caps[b].id], above: [], below: [], manual: true },
        }).id);
      }
      id = makeSmart(doc, m, s)!;
    });
    const read = readSmart(doc, m, id)!;
    expect(read.tree?.extra).toHaveLength(1);
    const k = read.tree!.extra[0];
    pane(doc, id);
    // every step has its Above field, the converging one too
    for (let i = 0; i < read.links.length; i++) expect(document.querySelector(`.sp-rich[data-key="p${i}above"]`), `step ${i + 1}`).not.toBeNull();
    const l = read.links[k];
    const rows = [...document.querySelectorAll('.sp-loop')].map((r) => r.textContent);
    expect(rows).toContain(`Converging Step${l.from + 1} → ${l.to + 1}`);
  });
});
