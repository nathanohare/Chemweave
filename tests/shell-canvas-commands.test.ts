// @vitest-environment jsdom
//
// Commands of the main window on a drawing: the Newman projection's banner, Expand Label with the
// chemistry engine down, and going to an accessibility issue about a picture. (main.ts runs the app
// when imported, so its functions are run from their source with the app stubbed.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { engineDownText } from '../src/chem/engine-down';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';
import { emptyTable } from '../src/table';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const cut = (head: string, end: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf(end, at) + end.length); };
/** Source of main.ts run with what it uses passed in. */
function run<T>(src: string, value: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${value};`)(...Object.values(deps)) as T;
}

/** What main.ts takes from src/live/painted.ts (nothing in a version without it). */
const painted = async (): Promise<Record<string, unknown>> => { const at = '../src/live/painted'; return import(/* @vite-ignore */ at).catch(() => ({})); };

describe('Expand Generic Structure', () => {
  it('starts its copies right of a wide table under the structure', async () => {
    const doc = new Doc();
    doc.edit('make', () => {
      doc.addAtom(0, 0);
      doc.addShape({ kind: 'table', x1: -20, y1: 50, x2: 300, y2: 120, table: emptyTable(3, 3, 10) });
    });
    // (the lines that work out where they start, as the command has them)
    const at = main.indexOf('  // to the right of everything on the page'), src = main.slice(at, main.indexOf("  const numbers = rowNumbers(", at));
    const start = run<number | ((rows: { y1: number; y2: number }) => number)>(src, 'right', { ...(await painted()), doc, coreBox: { x2: 0 }, editor: { measure: () => plainMeasure(doc) } });
    const right = typeof start === 'function' ? start({ y1: 0, y2: 100 }) : start;
    expect(right).toBeGreaterThanOrEqual(300);
  });
});

describe('the arrows at the window\'s edge', () => {
  it('point to what is shown, not to hidden text and shapes', async () => {
    const doc = new Doc();
    doc.edit('make', () => {
      doc.addAtom(0, 0);
      doc.addCaption({ x: 600, y: 0, runs: [{ text: 'hidden' }], justify: 'left', hidden: true });
      doc.addShape({ kind: 'rect', x1: 700, y1: 0, x2: 720, y2: 20, hidden: true });
      doc.addShape({ kind: 'rect', x1: 800, y1: 0, x2: 820, y2: 20 });
    });
    const targets = run<() => { what: string }[]>(cut('function arrowTargets(', '\n}\n'), 'arrowTargets', { ...(await painted()), doc, targetsCache: null, orientPrefs: { arrowsTo: 'everything' }, editor: { dragging: false } })();
    expect(targets.map((t) => t.what)).toEqual(['structure', 'shape']);
  });
});

describe('the Insert ▸ Diagrams cards', () => {
  it('keep an outline when focused, which high contrast shows', () => {
    // (every other focus style: tests/focus-outline.test.ts)
    const css = readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8');
    const at = css.indexOf('.ribbon .cr-tpl-pane button.cr-tpl:focus-visible {');
    expect(at).toBeGreaterThan(-1);
    const rule = css.slice(at, css.indexOf('}', at));
    expect(rule).toContain('outline: 2px solid transparent');
    expect(rule).not.toContain('outline: none');
  });
});

describe('the Newman projection\'s “Click a single bond” banner', () => {
  it('goes when another tool is taken, by a key too, and stays with the Newman tool', () => {
    const closed: boolean[] = [];
    const editor = { onToolChange: (_n: string) => {} };
    run(cut('editor.onToolChange = (name) => {', '\n};\n'), 'null', {
      editor, bondPick: { close: (select: boolean) => closed.push(select) }, toolbar: { setActive: () => {} }, markSketch: () => {}, designLib: null,
      toolStep: 0, showToolStatus: () => {}, showRibbonContext: () => {}, showInk: () => {}, pageModeUp: false,
    });
    editor.onToolChange('newman');
    expect(closed).toEqual([]);
    editor.onToolChange('bond');
    // (false: it doesn't put the Select tool in place of the one just taken)
    expect(closed).toEqual([false]);
  });
  it('goes when another tab is shown', () => {
    const body = cut('function enterTab(', '\n}\n');
    expect(body).toContain('bondPick?.close(false);');
    expect(body.indexOf('bondPick?.close(false);')).toBeLessThan(body.indexOf('enteredMode = tab.mode'));
    // (set up before the first tool is picked, which asks for it)
    expect(main.indexOf('let bondPick:')).toBeLessThan(main.indexOf('editor.onToolChange ='));
  });
});

describe('Expand Label with the chemistry engine down', () => {
  it('still expands the labels that need no engine, and says why the others were left', async () => {
    const chem = { ready: false, error: 'The chemistry engine could not start.', smilesToMol: async () => { throw new Error('no worker'); } };
    const said: string[] = [], expanded: { id: number }[][] = [];
    const deps = {
      sameDrawing: () => ({ left: () => false }), loadFullLigands: async () => {}, selectedSpecies: () => [], expandText: async () => [], WHY: { expand: '' }, flash: (m: string) => said.push(m),
      chem, expandSmiles: (_d: unknown, _i: number, s: string) => s, engineDownText: (retry?: string) => engineDownText(chem, retry),
      doc: { atoms: new Map([[1, { label: 'PPh3' }], [2, { label: 'OTBS' }]]), bonds: new Map(), adj: new Map(), degree: () => 1 },
      editor: {
        sel: { atoms: new Set([1]) }, selectThese: () => {},
        expandableLabels: () => [{ id: 1, template: true }, { id: 2, template: false, smiles: '*O[Si](C)(C)C(C)(C)C' }],
        expandLabels: (list: { id: number; template: boolean }[], mbs: Map<number, string>) => { const did = list.filter((x) => x.template || mbs.has(x.id)); expanded.push(did); return did.length; },
      },
    };
    const src = `${cut('async function expandLabel(', '\n}\n')}\n${main.includes('const notExpanded =') ? cut('const notExpanded =', '\n};\n') : ''}`;
    await run<() => Promise<void>>(src, 'expandLabel', deps)();
    expect(expanded).toEqual([[{ id: 1, template: true }]]);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('“OTBS”');
    expect(said[0]).toContain('The chemistry engine could not start.');
  });
});

describe('going to an accessibility issue about a picture', () => {
  /** goToIssue for a picture whose box is `box`, in a window 800 by 600: how many times the view was moved to it. */
  function moves(box: { x1: number; y1: number; x2: number; y2: number }, place: Record<string, unknown> = { shapes: [7] }): number {
    let n = 0;
    const src = `${cut('function goToIssue(', '\n}\n')}\n${main.includes('function selectionInView(') ? cut('function selectionInView(', '\n}\n') : ''}`;
    run<(p: unknown) => void>(src, 'goToIssue', {
      sheetActive: () => false, docActive: () => false, deckNow: () => null, finishTyping: () => {}, closeMasterView: () => {},
      editor: { selectThese: () => {}, reveal: () => {}, selBox: () => box, goToSelection: () => { n++; return true; } },
      renderer: { width: 800, height: 600, toScreen: (p: { x: number; y: number }) => p },
    })({ kind: 'drawing', ...place });
    return n;
  }
  it('brings a picture out of sight, or partly so, into view', () => {
    expect(moves({ x1: 3000, y1: 100, x2: 3100, y2: 200 })).toBe(1);
    expect(moves({ x1: 750, y1: 100, x2: 850, y2: 200 })).toBe(1);
  });
  it('leaves the view alone when the picture is in it, or the issue is about a structure (revealed already)', () => {
    expect(moves({ x1: 100, y1: 100, x2: 200, y2: 200 })).toBe(0);
    expect(moves({ x1: 3000, y1: 100, x2: 3100, y2: 200 }, { atoms: [1] })).toBe(0);
  });
});
