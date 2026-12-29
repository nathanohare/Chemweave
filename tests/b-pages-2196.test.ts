// Windows of the Canvas that stay open while another drawing, slide or tab comes up: what they were asked for is not
// done there. The code of main.ts is made runnable with what it uses passed in. No chemistry values.
import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const main = readFileSync('src/main.ts', 'utf8');
/** A function of main.ts, from its first words to its closing brace. */
const body = (start: string): string => { const i = main.indexOf(start); expect(i, start).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}', i) + 2); };
const run = <T>(src: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `return (${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace(/^"use strict";\n/, '').trim().replace(/;$/, '')});`)(...Object.values(deps)) as T;

/** The app's drawing: one object whose contents are swapped when another drawing shows. */
function app() {
  let on = {};
  const doc = { get contentsKey() { return on; } }, flash = vi.fn();
  return { doc, flash, leave: () => { on = {}; }, sameDrawing: run<(what?: string, done?: string) => { left: () => boolean }>(body('function sameDrawing('), { doc, flash }) };
}

describe('a window answered after another drawing came up', () => {
  it.each([[true], [false]])('Chain: atoms are added only to the drawing it was asked for (left: %s)', async (left) => {
    const { flash, leave, sameDrawing } = app();
    const f = run<(last: number) => Promise<number | null>>(body('editor.askChainLength = async').replace('editor.askChainLength = ', ''), { sameDrawing, ask: async () => { if (left) leave(); return { n: '6' }; } });
    expect(await f(4)).toBe(left ? null : 6);
    expect(flash).toHaveBeenCalledTimes(left ? 1 : 0);
  });

  it.each([[true], [false]])('Save as Template: the structure is not taken from another drawing (left: %s)', async (left) => {
    const { doc, flash, leave, sameDrawing } = app(), take = vi.fn(() => ({ id: 'own-1' }));
    await run<() => Promise<void>>(body('async function saveTemplate('), {
      doc, flash, sameDrawing, ask: async () => { if (left) leave(); return { name: 'Ring' }; }, templateFromAtoms: take, chosenStructures: () => [], useOwnTemplates: () => {}, ownTemplates: () => [], storeSettings: () => {},
      editor: { sel: { atoms: new Set([1, 2]), bonds: new Set([1]) }, setTool: () => {} },
    })();
    expect(take).toHaveBeenCalledTimes(left ? 0 : 1);
    if (left) expect(flash).toHaveBeenCalledTimes(1);
  });

  it.each([[true], [false]])('Highlight Style: what is selected in another drawing is not highlighted (left: %s)', async (left) => {
    const { flash, leave, sameDrawing } = app(), apply = vi.fn();
    await run<() => Promise<void>>(body('async function chooseHighlightLook('), { editor: { sel: { atoms: new Set([1]), bonds: new Set([1]) } }, flash, sameDrawing, ask: async () => { if (left) leave(); return { look: '0' }; }, allLooks: () => [{ name: 'Fill', style: {} }], applyHighlightLook: apply, highlightSample: () => null, highlightColour: '', BUILT_IN_LOOKS: [], anyHighlight: () => false, ownLooks: [] })();
    expect(apply).toHaveBeenCalledTimes(left ? 0 : 1);
    expect(flash).toHaveBeenCalledTimes(left ? 1 : 0);
  });

  it.each([[true], [false]])('a TLC plate being edited is not put in place of a shape of another drawing (left: %s)', async (left) => {
    const { doc, flash, leave, sameDrawing } = app(), put = vi.fn(), plate = { kind: 'tlc' };
    const all = Object.assign(doc, { style: { bondLength: 14.4 }, shapes: new Map([[7, { plate }]]) }), window = async () => { if (left) leave(); return plate; };
    const shared = { doc: all, flash, sameDrawing, finishTyping: () => {}, editor: { putPlateAt: put }, pasteCentre: () => ({ x: 0, y: 0 }), deckNow: () => null, paintPlatePreview: null, askDSplit: window };
    await run<(k: null, id: number) => Promise<void>>(body('async function plateFigure('), { ...shared, askPlate: window })(null, 7);
    await run<(id: number) => Promise<void>>(body('async function dSplitDiagram('), shared)(7);
    expect(put).toHaveBeenCalledTimes(left ? 0 : 2);
    expect(flash).toHaveBeenCalledTimes(left ? 2 : 0);
  });

  it.each([[true], [false]])('Rename Layout renames the layout it was asked for, also after typing in it (another layout: %s)', async (left) => {
    const set = vi.fn();
    let id = 'own-1', def = { id, name: 'Before' };
    const d = { pageLayout: () => def, setLayoutMeta: set };
    // (putting in what was typed makes the layout anew)
    await run<() => Promise<void>>(body('async function renameLayout('), { masterViewNow: () => d, finishTyping: () => { def = { ...def }; }, ask: async () => { if (left) id = 'own-2'; def = { ...def, id }; return { name: 'After' }; } })();
    expect(set).toHaveBeenCalledTimes(left ? 0 : 1);
  });

  it.each([[true], [false]])('Map Number Format and Insert Picture work on the drawing they were chosen for (left: %s)', async (left) => {
    const { doc, flash, leave, sameDrawing } = app(), done = vi.fn();
    const wait = <T>(v: T) => async () => { if (left) leave(); return v; };
    const src = body('async function mapFormatCommand(').replace("await import('./ui/map-format')", 'await formats()');
    await run<() => Promise<void>>(src, { doc, flash, sameDrawing, finishTyping: () => {}, formats: async () => ({ askMapFormat: wait({}) }), docMapLook: () => ({ look: 'plain' }), setMapLook: done })();
    await run<() => Promise<void>>(body('async function insertPicture('), { flash, sameDrawing, pickPicture: wait({ bytes: null, mime: '' }), placeDrawingInside: async () => false, placePicture: done })();
    expect(done).toHaveBeenCalledTimes(left ? 0 : 2);
  });
});
