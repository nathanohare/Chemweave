// @vitest-environment jsdom
//
// Outside review findings on the merged Canvas locks pull request (Lock Structures, locked figures, Clean Up, scheme
// layout, the Smart pane, mechanism arrow ends, chiral flags, counterion charges). One top-level describe per "Fixed"
// line of changes/b-of4-locks.md, in that order. Every drawing is built here from textbook pieces (short carbon
// chains, hexagons, sodium ions and a succinate); the tests assert geometry in bond lengths of the document's own
// style, counts and messages, not chemistry values, so no source is needed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { addChiralFlag, flagOwners, isChiralFlag } from '../src/chem/chiral-flag';
import { counterionPartner } from '../src/chem/counterion';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { makeSmart } from '../src/chem/smart-scheme';
import { writeCdxml } from '../src/io/cdxml-write';
import { pushEndAt } from '../src/chem/mechanism';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const mainBody = (start: string): string => {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
};
const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};
const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const arrow = (doc: Doc, x1: number, x2: number, y: number) => doc.addArrow({ tail: { x: x1, y }, head: { x: x2, y }, ...ARROW }).id;
/** A short bonded chain of `n` carbons from (x, y), a structure a few bonds wide. */
function chain(doc: Doc, x: number, y: number, n = 2): number[] {
  const L = doc.style.bondLength;
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x + i * L * 0.87, y, 6).id);
  for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
  return ids;
}

// ---------------------------------------------------------------- 1. a new chiral flag replaces a hidden one

describe('Chiral Flag ▸ setting a flag takes away the structure\'s hidden flag too', () => {
  it('leaves no old flag behind to come back when shown', async () => {
    const at = '../src/chem/chiral-flag';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/chiral-flag');
    const doc = new Doc();
    let atoms: number[] = [];
    doc.edit('Draw', () => {
      atoms = chain(doc, 100, 100, 3);
      const old = addChiralFlag(doc, atoms, 'Absolute')!;
      doc.updateShape(old, { hidden: true });
    });
    // (what Chemistry ▸ Chiral Flag does: the structure's flags go, then the chosen one is drawn)
    doc.edit('Chiral Flag', () => {
      m.removeStructureFlags(doc, atoms);
      addChiralFlag(doc, atoms, 'Racemic');
    });
    const flags = [...doc.shapes.values()].filter(isChiralFlag);
    expect(flags.map((s) => s.symbol)).toEqual(['Racemic']);
    expect([...flagOwners(doc).values()].map((s) => s.symbol)).toEqual(['Racemic']);
    expect(mainBody('async function setChiralFlag(')).toContain('removeStructureFlags(doc');
  });
  it('takes away a hidden flag that is stuck to nothing, as one read from a file is', async () => {
    const at = '../src/chem/chiral-flag';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/chem/chiral-flag');
    const doc = new Doc();
    let atoms: number[] = [];
    doc.edit('Draw', () => {
      atoms = chain(doc, 100, 100, 3);
      const old = addChiralFlag(doc, atoms, 'Absolute')!;
      doc.updateShape(old, { hidden: true, pin: undefined });
    });
    doc.edit('Chiral Flag', () => {
      m.removeStructureFlags(doc, atoms);
      addChiralFlag(doc, atoms, 'Racemic');
    });
    // showing every flag again leaves the one just set
    doc.edit('Show', () => { for (const s of doc.shapes.values()) if (isChiralFlag(s)) doc.updateShape(s.id, { hidden: false }); });
    expect([...doc.shapes.values()].filter(isChiralFlag).map((s) => s.symbol)).toEqual(['Racemic']);
    expect([...flagOwners(doc).values()].map((s) => s.symbol)).toEqual(['Racemic']);
  });
});

// ---------------------------------------------------------------- 2. a hidden flag is not written in the fragment

describe('CDXML ▸ a hidden chiral flag stuck to an atom is written on the page, not in its structure\'s fragment', () => {
  it('writes a shown flag in the fragment and a hidden one beside it', () => {
    const where = (hidden: boolean) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const atoms = chain(doc, 100, 100, 3);
        const f = addChiralFlag(doc, atoms, 'Absolute')!;
        if (hidden) doc.updateShape(f, { hidden: true });
      });
      const x = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
      const g = [...x.getElementsByTagName('graphic')].find((e) => e.getAttribute('SymbolType') === 'Absolute');
      return g?.parentElement?.tagName;
    };
    expect(where(false)).toBe('fragment');
    expect(where(true)).toBe('page');
  });
});

// ---------------------------------------------------------------- 3. Clean Up Reaction on the second row only

describe('Clean Up Reaction ▸ on the second row of a wrapped scheme alone, the row stays under the first', () => {
  it('keeps the second arrow on its own row, not pulled up beside the first row\'s product', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let r1 = 0, r2 = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100, 2);
      r1 = arrow(doc, 100 + 1.6 * L, 100 + 4 * L, 103);
      chain(doc, 100 + 4.6 * L, 96, 2);
      r2 = arrow(doc, 100, 100 + 2.5 * L, 100 + 4 * L);
      chain(doc, 100 + 3.1 * L, 100 + 4 * L + 5, 2);
    });
    const m = plainMeasure(doc);
    const plan = planCleanUp(doc, m, [r2]);
    if (plan) applySchemePlan(doc, m, plan);
    const a1 = doc.arrows.get(r1)!, a2 = doc.arrows.get(r2)!;
    expect(a2.tail.y - a1.tail.y).toBeGreaterThan(3 * L);
    expect(Math.abs(a2.tail.y - a2.head.y)).toBeLessThan(1e-6);
  });
  it('with the second and third rows chosen, starts the third row at the left, not under the first row\'s product', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let r2 = 0, r3 = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100, 2);
      arrow(doc, 100 + 1.6 * L, 100 + 4 * L, 103);
      chain(doc, 100 + 4.6 * L, 96, 2);
      r2 = arrow(doc, 100, 100 + 2.5 * L, 100 + 4 * L);
      chain(doc, 100 + 3.1 * L, 100 + 4 * L + 5, 2);
      r3 = arrow(doc, 100, 100 + 2.5 * L, 100 + 8 * L);
      chain(doc, 100 + 3.1 * L, 100 + 8 * L + 5, 2);
    });
    const m = plainMeasure(doc);
    const plan = planCleanUp(doc, m, [r2, r3]);
    if (plan) applySchemePlan(doc, m, plan);
    expect(doc.arrows.get(r3)!.tail.x).toBeLessThan(100 + 2 * L);
  });
});

// ---------------------------------------------------------------- 4. Clean Up Cycle on a page with no structures

describe('Clean Up Cycle ▸ a cycle of text alone is cleaned up under Lock Structures, which has no structure to hold', () => {
  /** A catalytic cycle as a Smart Scheme of text boxes. */
  function cycle() {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: false }, { x: 300, y: 300 });
      const s = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set(made.captions), arrows: new Set(made.arrows), shapes: new Set<number>() };
      id = makeSmart(doc, m, s, { layout: 'cycle' })!;
    });
    return { doc, id };
  }
  it('lays the text out again when no structure is in the scheme', () => {
    const { doc, id } = cycle();
    const ed = editor(doc);
    ed.structuresLocked = true;
    const before = JSON.stringify([...doc.captions.values()].map((c) => [c.x, c.y]));
    expect(ed.smartArrange(id, { layout: 'line' })).toBe(true);
    expect(JSON.stringify([...doc.captions.values()].map((c) => [c.x, c.y]))).not.toBe(before);
  });
  it('is not a locked command for a cycle of text alone, though structures are drawn elsewhere on the page', () => {
    const lockedCommand = (holds: boolean, selected: number | null = 7) => runnable<(n: string) => boolean>(mainBody('function lockedCommand('), 'lockedCommand', {
      editor: { structuresLocked: true, sel: { atoms: { size: 0 } }, hasSelection: () => false, selectedSmart: () => selected, smartHoldsStructures: () => holds, reactionHoldsStructures: () => holds, arrangeHoldsStructures: () => holds, wholeDrawingFragments: () => [], schemeInContext: () => !holds },
      doc: { atoms: { size: 6 } },
    });
    expect(lockedCommand(false)('clean-up-cycle')).toBe(false);
    expect(lockedCommand(true)('clean-up-cycle')).toBe(true);
    // (no Smart Scheme selected: the command's own message says what it needs, not the lock's)
    expect(lockedCommand(true, null)('clean-up-cycle')).toBe(false);
    // (a reaction of text alone has no structure to hold)
    expect(lockedCommand(false)('clean-up-reaction')).toBe(false);
    expect(lockedCommand(true)('clean-up-reaction')).toBe(true);
    expect(lockedCommand(false)('clean-up-reaction-orient')).toBe(false);
    expect(lockedCommand(true)('clean-up-reaction-orient')).toBe(true);
    // (Arrange Scheme too: held where the scheme has a structure, with the reason, before its window opens)
    expect(lockedCommand(false)('arrange-scheme')).toBe(false);
    expect(lockedCommand(true)('arrange-scheme')).toBe(true);
  });
  it('copies and pastes nothing when Lock Structures holds the species cut or the box pasted into', async () => {
    const said: string[] = [];
    const cut = runnable<() => Promise<void>>(mainBody('async function cut('), 'cut', {
      WHY: {}, flash: (m: string) => said.push(m), doc: {},
      editor: { hasSelection: () => true, sel: {}, speciesHeld: () => true, onSmartLocked: () => said.push('locked'), cutTargets: () => { throw new Error('copied'); } },
    });
    await cut().catch(() => said.push('copied'));
    expect(said).toEqual(['locked']);
    const pasteInto = runnable<(id: number, got: unknown) => Promise<string>>(mainBody('async function pasteIntoSpeciesBox('), 'pasteIntoSpeciesBox', {
      flash: (m: string) => said.push(m), isEmpty: () => true,
      editor: { boxHeld: () => true, onSmartLocked: () => said.push('locked') },
    });
    // ('cancelled', so a picture's caller does not place the picture on the page instead)
    expect(await pasteInto(3, { kind: 'none' })).toBe('cancelled');
    expect(said).toEqual(['locked', 'locked']);
  });
  it('cleans up the conditions of an arrow with no structure beside it under the lock, and leaves a step with structures as it is', () => {
    const build = () => {
      const doc = new Doc();
      const L = doc.style.bondLength;
      let cond = 0;
      doc.edit('Draw', () => {
        // (an arrow with its conditions typed well off its middle, and no structure at either end)
        arrow(doc, 100, 100 + 4 * L, 100);
        cond = doc.addCaption({ x: 100 + 3 * L, y: 100 - 0.9 * L, runs: [{ text: 'cat.' }], justify: 'left' }).id;
        // (a structure elsewhere on the page, in no step)
        chain(doc, 100 + 8 * L, 400, 2);
      });
      return { doc, cond };
    };
    const text = build();
    const ed = editor(text.doc);
    ed.structuresLocked = true;
    expect(ed.reactionHoldsStructures()).toBe(false);
    const at = () => JSON.stringify([...text.doc.captions.values()].map((c) => [c.x, c.y]));
    const was = at();
    expect(arial(() => ed.cleanUpReaction())).not.toBe(false);
    expect(at()).not.toBe(was);

    // a step with a structure at each end holds
    const held = new Doc();
    const L = held.style.bondLength;
    held.edit('Draw', () => {
      chain(held, 100, 100, 2);
      arrow(held, 100 + 2 * L, 100 + 5 * L, 100);
      chain(held, 100 + 6 * L, 100 + 0.9 * L, 2);
    });
    const ed2 = editor(held);
    ed2.structuresLocked = true;
    expect(ed2.reactionHoldsStructures()).toBe(true);
    const before = JSON.stringify([...held.atoms.values()].map((a) => [a.x, a.y]));
    expect(arial(() => ed2.cleanUpReaction())).toBe(false);
    expect(JSON.stringify([...held.atoms.values()].map((a) => [a.x, a.y]))).toBe(before);
  });
});

// ---------------------------------------------------------------- 5. Smart pane edits under Lock Structures

describe('Smart pane ▸ resizing, step names and species edits leave the structures of a Smart Scheme as they are under Lock Structures', () => {
  function scheme() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a: number[] = [], b: number[] = [], r = 0, id: number | null = null;
    doc.edit('Draw', () => {
      a = chain(doc, 100, 100, 2);
      r = arrow(doc, 100 + 2 * L, 100 + 5 * L, 100);
      b = chain(doc, 100 + 6 * L, 100, 2);
      const sel = { atoms: new Set([...a, ...b]), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set([r]), shapes: new Set<number>() };
      id = makeSmart(doc, plainMeasure(doc), sel, { layout: 'line' });
    });
    const where = () => JSON.stringify([...a, ...b].map((k) => { const p = doc.atoms.get(k)!; return [p.x, p.y, p.s ?? 1]; }));
    return { doc, id: id!, where };
  }
  it('says so and changes nothing when a scheme with structures is resized or its step names are set', () => {
    const { doc, id, where } = scheme();
    expect(id).not.toBeNull();
    const ed = editor(doc);
    const said: number[] = [];
    ed.onSmartLocked = () => said.push(1);
    ed.structuresLocked = true;
    const before = where();
    expect(arial(() => ed.smartResize(id, 600, 300))).toBe(false);
    expect(arial(() => ed.smartStepNames(id, 'full'))).toBe(false);
    expect(where()).toBe(before);
    expect(said.length).toBe(2);
    // unlocked, the same resize scales the structures
    ed.structuresLocked = false;
    expect(arial(() => ed.smartResize(id, 600, 300))).toBe(true);
    expect(where()).not.toBe(before);
  });
  it('takes conditions typed under the lock, adding and taking away their text, with the structures where they are', () => {
    const { doc, id, where } = scheme();
    const ed = editor(doc);
    const said: number[] = [];
    ed.onSmartLocked = () => said.push(1);
    // (drawn slightly off the line a layout would give, so laying out again would move the structures)
    doc.edit('Nudge', () => { const [a1] = [...doc.atoms.keys()]; doc.moveAtoms([a1], 0, 9); });
    ed.structuresLocked = true;
    const before = where();
    const caps = doc.captions.size;
    expect(arial(() => ed.smartStepRuns(id, 0, 'above', [{ text: 'cat.' }]))).toBe(true);
    expect(doc.captions.size).toBe(caps + 1);
    expect(where()).toBe(before);
    expect(arial(() => ed.smartStepRuns(id, 0, 'above', [{ text: '' }]))).toBe(true);
    expect(doc.captions.size).toBe(caps);
    expect(where()).toBe(before);
    expect(said.length).toBe(0);
  });
  it('says the lock first, and only once, when a step is reversed or a structure drawn in a scheme that has structures', () => {
    const lockedFirst = (src: string) => {
      const at = mainText.indexOf(src);
      expect(at, src).toBeGreaterThan(-1);
      const end = mainText.indexOf('\n  },\n', at);
      const body = mainText.slice(at, end);
      const lock = body.indexOf('smartLocked(id)');
      expect(lock, src).toBeGreaterThan(-1);
      // (before the editor is opened or the step tried, whose own message would replace the lock's)
      for (const later of ['editCellStructure(', 'smartReverseStep(']) if (body.includes(later)) expect(lock).toBeLessThan(body.indexOf(later));
    };
    lockedFirst("'smart-reverse-step': () => {");
    lockedFirst('  drawStructure: (id, k) => {');
    lockedFirst('  drawStepStructure: (id, k, part) => {');
  });
});

// ---------------------------------------------------------------- 6. + signs between structures that stay

describe('Clean Up Structure ▸ with several structures that stay, a + sign goes midway between them', () => {
  it('puts the + between two fixed starting materials, not against one of them', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let plus = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100, 2);
      // (drawn close to the first, off the middle)
      plus = doc.addCaption({ x: 117, y: 104, runs: [{ text: '+' }], justify: 'left' }).id;
      chain(doc, 100 + 3 * L, 100, 2);
      arrow(doc, 100 + 4.4 * L, 100 + 9 * L, 100);
      chain(doc, 100 + 10 * L, 100, 2);
    });
    const m = plainMeasure(doc);
    const structures = schemeItems(doc, m).filter((it) => it.atoms.length).sort((p, q) => p.box.x1 - q.box.x1);
    const mid = (structures[0].box.x2 + structures[1].box.x1) / 2;
    const plan = planCleanUp(doc, m, undefined, undefined, { fixStructures: true });
    expect(plan).not.toBeNull();
    applySchemePlan(doc, m, plan!);
    const box = schemeItems(doc, m).find((it) => it.caption === plus)!.box;
    expect(Math.abs((box.x1 + box.x2) / 2 - mid)).toBeLessThan(1);
    // and the structures did not move
    const after = schemeItems(doc, m).filter((it) => it.atoms.length).sort((p, q) => p.box.x1 - q.box.x1);
    expect(after[0].box.x1).toBeCloseTo(structures[0].box.x1, 6);
    expect(after[1].box.x1).toBeCloseTo(structures[1].box.x1, 6);
  });
});

// ---------------------------------------------------------------- 7. fixed product off the arrow's line

describe('Clean Up Structure ▸ an arrow is left as drawn when a structure that stays lies off the line it would take', () => {
  it('does not put the arrow on the reactant\'s line when the product is out of its reach', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let r = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100 - 0.9 * L, 2);
      r = arrow(doc, 100 + 2 * L, 100 + 5 * L, 100);
      chain(doc, 100 + 6 * L, 100 + 0.9 * L, 2);
    });
    const m = plainMeasure(doc);
    const plan = planCleanUp(doc, m, undefined, undefined, { fixStructures: true });
    if (plan) applySchemePlan(doc, m, plan);
    const a = doc.arrows.get(r)!;
    expect(a.tail.y).toBeCloseTo(100, 5);
    expect(a.head.y).toBeCloseTo(100, 5);
  });
  it('does not put the arrow on the nearer reactant\'s line when another reactant that stays is out of its reach', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let r = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100 + 0.8 * L, 2);
      doc.addCaption({ x: 100 + 2 * L, y: 100 + 0.3 * L, runs: [{ text: '+' }], justify: 'left' });
      chain(doc, 100 + 3 * L, 100 - 0.9 * L, 2);
      r = arrow(doc, 100 + 5 * L, 100 + 8 * L, 100);
      chain(doc, 100 + 9 * L, 100, 2);
    });
    const m = plainMeasure(doc);
    const plan = planCleanUp(doc, m, undefined, undefined, { fixStructures: true });
    if (plan) applySchemePlan(doc, m, plan);
    const a = doc.arrows.get(r)!;
    expect(a.tail.y).toBeCloseTo(100, 5);
    expect(a.head.y).toBeCloseTo(100, 5);
  });
});

// ---------------------------------------------------------------- 8. salt charge across groups

describe('Salt grouping ▸ a structure that joins two salts is counted once, so a balanced salt takes no more ions', () => {
  it('refuses a third sodium for a succinate that holds two', () => {
    const doc = new Doc();
    let third = 0;
    const typed = (text: string, x: number, y: number, extra: object = {}) => doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...extra } as never).id;
    doc.edit('Draw', () => {
      // a chain with an oxide at each end (two carboxylates' worth of charge), each end grouped with its own sodium
      const a = doc.addAtom(100, 100, 8, { charge: -1, grp: 1 } as never).id;
      const b = doc.addAtom(114, 100, 6, { grp: 1 } as never).id;
      const c = doc.addAtom(128, 100, 6, { grp: 2 } as never).id;
      const d = doc.addAtom(142, 100, 8, { charge: -1, grp: 2 } as never).id;
      doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1);
      typed('Na+', 400, 400, { grp: 1 });
      typed('Na+', 400, 440, { grp: 2 });
      third = typed('Na+', 100, 140);
    });
    const boxes = (n: number) => { const c = doc.captions.get(n)!; return { x1: c.x, y1: c.y - 5, x2: c.x + 20, y2: c.y + 5 }; };
    const chargeOf = (n: number) => ((doc.captions.get(n)?.runs.map((r) => r.text).join('') ?? '').startsWith('Na') ? 1 : null);
    expect(counterionPartner(doc, third, 1, boxes, chargeOf)).toBeNull();
  });
  /** A succinate-like chain whose two ends are in groups 1 and 2 (two oxides, charge -2 in all), with typed ions as given; returns the incoming ion's partner. */
  function partnerOf(ions: { text: string; grp?: number; x: number; y: number }[], incoming: { text: string; x: number; y: number; grp?: number }) {
    const doc = new Doc();
    const ids: number[] = [];
    let inc = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100, 8, { charge: -1, grp: 1 } as never).id;
      const b = doc.addAtom(114, 100, 6, { grp: 1 } as never).id;
      const c = doc.addAtom(128, 100, 6, { grp: 2 } as never).id;
      const d = doc.addAtom(142, 100, 8, { charge: -1, grp: 2 } as never).id;
      doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1);
      for (const o of ions) ids.push(doc.addCaption({ x: o.x, y: o.y, runs: [{ text: o.text }], justify: 'left', ...(o.grp !== undefined ? { grp: o.grp } : {}) } as never).id);
      inc = doc.addCaption({ x: incoming.x, y: incoming.y, runs: [{ text: incoming.text }], justify: 'left', ...(incoming.grp !== undefined ? { grp: incoming.grp } : {}) } as never).id;
    });
    const boxes = (n: number) => { const c = doc.captions.get(n)!; return { x1: c.x, y1: c.y - 5, x2: c.x + 20, y2: c.y + 5 }; };
    const chargeOf = (n: number) => { const t = doc.captions.get(n)?.runs.map((r) => r.text).join('') ?? ''; return t.startsWith('Na') ? 1 : t.startsWith('Cl') ? -1 : null; };
    return counterionPartner(doc, inc, incoming.text.startsWith('Na') ? 1 : -1, boxes, chargeOf);
  }
  it('counts the group an ion is in with the group its structure joins it to, so a salt balanced between them takes no ion', () => {
    // (the ion's own group alone holds one cation too many; with the chloride of the group the succinate joins it to, all balance)
    const got = partnerOf([
      { text: 'Na+', grp: 1, x: 400, y: 440 }, { text: 'Na+', grp: 1, x: 400, y: 480 },
      { text: 'Cl-', grp: 2, x: 400, y: 520 },
      // (a chloride with no group, near the ion: the partner it would be given)
      { text: 'Cl-', x: 400, y: 400 },
    ], { text: 'Na+', grp: 1, x: 400, y: 380 });
    expect(got).toBeNull();
  });
  it('counts a text box partner\'s group with the group its structure joins it to', () => {
    const got = partnerOf([
      { text: 'Na+', grp: 1, x: 400, y: 440 }, { text: 'Na+', grp: 1, x: 400, y: 480 }, { text: 'Na+', grp: 1, x: 400, y: 520 },
      { text: 'Cl-', grp: 2, x: 400, y: 400 },
    ], { text: 'Na+', x: 400, y: 380 });
    expect(got).toBeNull();
  });
});

// ---------------------------------------------------------------- 9. paste note before the wait

describe('Paste Reaction ▸ the pasted-reaction note is said before the page-edge check, and joined to its notice, so neither covers the other', () => {
  it('flashes the note before it waits for the page-edge check', () => {
    const body = mainBody('async function pasteReaction(');
    const note = body.indexOf('if (note) flash(note');
    const wait = body.indexOf('await keepPasteInsideTold()');
    expect(note).toBeGreaterThan(-1);
    expect(wait).toBeGreaterThan(-1);
    expect(note).toBeLessThan(wait);
  });
  it('says the page-edge notice in one message with the note, not in a flash of its own that replaces it', () => {
    const body = mainBody('async function pasteReaction(');
    expect(body).toContain('flash(note ? `${note} ${room}` : room');
    expect(body).not.toContain('await keepPasteInside()');
    // (the check hands its message back; the other callers' wrapper flashes it as before)
    const told = mainBody('async function keepPasteInsideTold(');
    expect(told).not.toContain('flash(');
    expect(told).toContain('larger than the room');
    expect(mainBody('async function keepPasteInside(')).toContain('note ? `${note} ${told}` : told');
  });
});

// ---------------------------------------------------------------- 10. dragging one arrow end

describe('Curved arrows ▸ dragging one end leaves the other, drawn at a gap, at that gap', () => {
  it('keeps a head at the middle of a forming bond on the gap, not on a radical dot near it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a1 = 0, a2 = 0, target = 0, r = 0;
    doc.edit('Draw', () => {
      // two bare carbons two bond lengths apart (each with a neighbour, so neither is drawn as CH4), a bond about to form between them
      a1 = doc.addAtom(100, 100, 6).id;
      a2 = doc.addAtom(100 + 2 * L, 100, 6).id;
      doc.addBond(a1, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      doc.addBond(a2, doc.addAtom(100 + 2 * L + 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      // a radical dot of the first carbon, within 0.3 bond lengths of the gap's middle
      doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 100 + 1.25 * L, y1: 100, x2: 100 + 1.25 * L, y2: 100 });
      // another atom, with lone pairs, to drag the tail to
      target = doc.addAtom(100 + L, 100 - 3 * L, 8).id;
      doc.addBond(target, doc.addAtom(100 + 1.87 * L, 100 - 3.5 * L, 6).id, 1);
      r = doc.addArrow({ ...ARROW, tail: { x: 100 + L, y: 100 + 3 * L }, head: { x: 100 + L, y: 100 }, sweep: 1 }).id;
    });
    const m = plainMeasure(doc);
    // (what a head drawn there reads as, with the arrow's own end given as drawn)
    expect(pushEndAt(doc, m, { x: 100 + L, y: 100 }, 'head')).toEqual({ kind: 'gap', a1, a2 });
    const ed = editor(doc);
    const t = doc.atoms.get(target)!;
    const patch = (ed as unknown as { snapPushEnd: (r: unknown, w: string, p: unknown) => { patch: { pin?: { head?: { on: string } } } } | null }).snapPushEnd(doc.arrows.get(r)!, 'tail', { x: t.x, y: t.y });
    expect(patch).not.toBeNull();
    // the head stays pinned to the gap (the bond forming there), not to the atom the dot belongs to
    expect(patch!.patch.pin?.head?.on).toBe('gap');
  });
});
