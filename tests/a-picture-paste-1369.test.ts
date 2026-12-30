// Coordinators batch 1369: a picture with its drawing inside (exported from here), dropped, pasted or
// inserted, when the drawing's paste is cancelled; Insert as Picture after a paste into an empty
// history; and Copy As Molfile and Copy As SMILES of a sheet cell's or a document's structure.
// (main.ts runs the app when imported, so its functions are run from their source with the app
// stubbed, or checked from their source.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The source of one top-level function of main.ts. */
const fnSource = (head: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };
const js = (src: string) => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

describe('a picture holding a drawing, whose paste is cancelled', () => {
  /** placeDrawingInside run with the paste stubbed: what it returns (true: the caller places no picture). */
  async function run(paste: 'cancelled' | 'handled' | undefined, steps: number): Promise<boolean> {
    const deps = {
      drawingInPicture: () => '<CDXML/>',
      readCdxml: () => ({ doc: {} }),
      isEmpty: () => false,
      historyMark: () => ({}),
      pasteFrom: async () => paste,
      stepsSinceMark: () => steps,
    };
    const f = new Function(...Object.keys(deps), `${js(fnSource('async function placeDrawingInside('))}; return placeDrawingInside;`)(...Object.values(deps)) as (b: Uint8Array, m: string, at: null) => Promise<boolean>;
    return f(new Uint8Array([1]), 'image/png', null);
  }
  it('places no picture when the person cancelled the paste (a stereo group or compound label question)', async () => {
    expect(await run('cancelled', 0)).toBe(true);
  });
  it('places no picture when a Smart Scheme species box took the drawing', async () => {
    expect(await run('handled', 0)).toBe(true);
  });
  it('still places the picture when the paste failed and made no step, and not after a paste that made one', async () => {
    expect(await run(undefined, 0)).toBe(false);
    expect(await run(undefined, 2)).toBe(true);
  });
  it('says a species box took the drawing only when the box was filled, so a refused one still gets the picture', async () => {
    const paste = async (box: 'filled' | 'cancelled' | 'refused') => {
      const deps = {
        sameDrawing: () => ({ left: () => false }),
        flash: () => {},
        editor: { selectedHolder: () => 3 },
        pasteIntoSpeciesBox: async () => box,
      };
      const f = new Function(...Object.keys(deps), `${js(fnSource('async function pasteFrom('))}; return pasteFrom;`)(...Object.values(deps)) as (read: () => unknown) => Promise<unknown>;
      return f(() => ({ kind: 'drawing', doc: {} }));
    };
    expect(await paste('filled')).toBe('handled');
    expect(await paste('cancelled')).toBe('cancelled');
    // (a drawing with no atoms, which a species box can't take: the picture is placed instead)
    expect(await paste('refused')).toBeUndefined();
  });
  it('says the drawing was pasted once it is in, also when another tab came to the front while it was kept inside the page', async () => {
    let left = false, offered = 0;
    const deps = {
      sameDrawing: () => ({ left: () => left }),
      flash: () => {},
      editor: { selectedHolder: () => null, changed: () => {}, placeClear: () => {}, sel: null },
      doc: { style: {} },
      isEmpty: () => false, deckNow: () => null, fitPasted: () => {}, slideContentArea: () => null,
      typicalBondLength: () => 0, pastePoint: () => ({ x: 0, y: 0 }), labelsAllowPaste: async () => true,
      askStereoGroups: async () => 'renumber', historyMark: () => ({}), pastedElementListNote: () => '', labelsNotPasted: () => {},
      pasteDrawing: async () => ({ sel: {}, note: '' }), placingPage: () => null,
      // (the fixed-edge question while the drawing is kept inside the page: another tab comes to the front)
      keepPasteInside: async () => { left = true; },
      offerInsertAsPicture: () => { offered++; },
    };
    const f = new Function(...Object.keys(deps), `${js(fnSource('async function pasteFrom('))}; return pasteFrom;`)(...Object.values(deps)) as (read: () => unknown) => Promise<unknown>;
    expect(await f(() => ({ kind: 'drawing', doc: { bounds: () => null }, picture: { mime: 'image/png', bytes: new Uint8Array([1]) } }))).toBe('handled');
    expect(offered).toBe(0);
  });
  it('pasteFrom says when it was cancelled', () => {
    const src = fnSource('async function pasteFrom(');
    expect(src).toContain("if (pick === 'cancel' || here.left()) return 'cancelled';");
    expect(src).toContain("if (!(await labelsAllowPaste(got.doc)) || here.left()) return 'cancelled';");
  });
});

describe('Insert as Picture after a paste into an empty history', () => {
  it('does not undo an edit made after the paste was undone', () => {
    // (as Doc.stepsSince: with the history empty when marked, the steps since are all of them)
    const steps: object[] = [];
    const doc = {
      get topStep() { return steps[steps.length - 1]; }, get contentsKey() { return 'k'; },
      stepsSince: (t: object | undefined) => { if (steps[steps.length - 1] === t) return 0; const i = steps.lastIndexOf(t as object); return i >= 0 ? steps.length - 1 - i : t === undefined ? steps.length : -1; },
    };
    const state = { undone: 0, placed: 0, message: '', toast: null as null | (() => void) };
    const deps = {
      doc,
      flash: (m: string, _ms?: number, action?: { run: () => void }) => { state.message = m; if (action) state.toast = action.run; },
      undo: () => { state.undone++; steps.pop(); },
      placePicture: () => { state.placed++; },
      deckNow: () => null, siActive: () => false, sheetActive: () => false, docActive: () => false,
    };
    const src = ['function historyMark(', 'function stepsSinceMark(', 'function offerInsertAsPicture('].map(fnSource).join('\n');
    const f = new Function(...Object.keys(deps), `${js(src)}; return { historyMark, offerInsertAsPicture };`)(...Object.values(deps)) as { historyMark: () => unknown; offerInsertAsPicture: (p: unknown, at: unknown, mark: unknown) => void };
    const mark = f.historyMark();
    steps.push({}); // the paste
    f.offerInsertAsPicture({ mime: 'image/png', bytes: new Uint8Array([1]) }, null, mark);
    expect(state.toast).not.toBeNull();
    // Undo, then another one-step edit: as many steps as the paste made, but not the paste's
    steps.pop();
    steps.push({});
    state.toast!();
    expect(state.undone).toBe(0);
    expect(state.placed).toBe(0);
    expect(state.message).toMatch(/^Not changed/);
  });
});

describe('Copy As Molfile and Copy As SMILES of a cell\'s or a document\'s structure', () => {
  it('copy only what is shown, as Copy As CDXML does', () => {
    const entries = (name: string) => {
      const out: string[] = [];
      for (let at = main.indexOf(`  '${name}': `); at >= 0; at = main.indexOf(`  '${name}': `, at + 1)) out.push(main.slice(at, main.indexOf('\n  },\n', at)));
      return out;
    };
    // the Spreadsheet's and the Document's command tables (the Canvas's goes through copyMolfile and copySmiles)
    const mol = entries('copy-mol').filter((e) => e.includes('molfileToSave('));
    expect(mol).toHaveLength(2);
    for (const e of mol) expect(e.indexOf('withoutHidden(')).toBeGreaterThan(-1), expect(e.indexOf('withoutHidden(')).toBeLessThan(e.indexOf('molfileToSave('));
    const smiles = entries('copy-smiles').filter((e) => e.includes('smilesMolfile('));
    expect(smiles).toHaveLength(1);
    expect(smiles[0].indexOf('withoutHidden(')).toBeGreaterThan(-1);
    expect(smiles[0].indexOf('withoutHidden(')).toBeLessThan(smiles[0].indexOf('smilesMolfile('));
  });
});
