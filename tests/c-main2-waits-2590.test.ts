// @vitest-environment jsdom
//
// The lows of the main program and desktop sweep, group 2 of 3 (coordinators #2590), about what a
// command does when the drawing, the slide, the selection or the cell changes while it waits: for
// the clipboard, for the chemistry engine, or for an answer. src/main.ts is too large to run whole,
// so its own parts are read or run from its source, as the other guards on it are.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { AccessibilityPane } from '../src/ui/accessibility-pane';

HTMLCanvasElement.prototype.getContext = (() => null) as never;

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The body of a function or object of main.ts, up to the line that closes it. */
const body = (head: string, end = '\n}\n'): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf(end, i)); };
/** A function of main.ts, run with `deps` as what it finds round it. */
function run<T>(name: string, code: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return new Function(...Object.keys(deps), `${js}\nreturn ${name};`)(...Object.values(deps)) as T;
}

describe('a structure the Assistant proposes in place of one being edited', () => {
  it('is not written over an edit made while the engine read the proposal', () => {
    const key = run<() => string>('replaceTargetNow', body('function replaceTargetNow('), {
      replaceTargetKey: (sel: Iterable<number>) => [...sel].join(','),
      editor: { sel: { atoms: [1] } },
      chosenLeft: () => [[1, 2]],
      doc: (() => {
        const d = new Doc();
        d.edit('build', () => { const a = d.addAtom(0, 0), b = d.addAtom(12, 0); d.addBond(a.id, b.id); });
        return d;
      })(),
    });
    const was = key();
    expect(was).toContain('a1:6');
    // (the element, the charge, the bond order and how the bond is drawn are all part of it)
    expect(was).toMatch(/b1-2:1:/);
    // (and the command compares it before and after the wait)
    const did = body('async function applyAssistantAction(');
    expect(did).toContain('const picked = replaceTargetNow();');
    expect(did).toContain("if (a.replace && picked !== replaceTargetNow()) return 'The selection or the structure changed while the structure was read, so nothing was replaced.");
    expect(did.indexOf('const picked = replaceTargetNow();')).toBeLessThan(did.indexOf('await chem.smilesToMol(a.smiles)'));
  });
});

describe('a command that reads the clipboard first', () => {
  it('puts Keep Text Only’s text in the drawing it was asked in', () => {
    const textOnly = body('async function pasteTextOnly(');
    expect(textOnly).toContain("const here = sameDrawing('The text', 'pasted');");
    expect(textOnly.indexOf('await readClipboardText()')).toBeLessThan(textOnly.indexOf('if (here.left()) return;'));
    expect(textOnly.indexOf('if (here.left()) return;')).toBeLessThan(textOnly.indexOf('await pasteText('));
  });

  it('pastes a SMILES into the drawing or the cell it was asked in', () => {
    const smiles = body('async function pasteSmiles(');
    expect(smiles).toContain("const here = sameDrawing('The structure', 'pasted');");
    expect(smiles.indexOf('if (here.left()) return;')).toBeLessThan(smiles.indexOf('await pasteChemistry(text)'));
    // (and the spreadsheet holds the cell it was asked in)
    const sheet = main.slice(main.indexOf("  'paste-smiles': async () => {"));
    const one = sheet.slice(0, sheet.indexOf('\n  },\n'));
    expect(one).toContain('const spot = sheetMode.pasteSpot();');
    expect(one).toContain("if (!sheetMode.atPasteSpot(spot)) { flash('The structure was not pasted: another cell is chosen now. Choose the cell and try again.', 6000); return; }");
    expect(one.indexOf('const spot = sheetMode.pasteSpot();')).toBeLessThan(one.indexOf('await readClipboardText()'));
  });

  it('drops a picture on the slide it was dropped on', () => {
    const drop = body('async function dropFiles(');
    expect(drop).toContain('let onCanvas = doc.contentsKey;');
    expect(drop).toContain("if (doc.contentsKey !== onCanvas) { failed.push({ name: f.name, why: DROP_TAB_LEFT }); continue; }");
    // (and a file of the drop that opens a tab makes that the drawing the rest are dropped on)
    expect(drop.split('onCanvas = doc.contentsKey;').length).toBe(4);
  });
});

describe('Number Compounds while its window is open', () => {
  it('numbers the structures that were selected when it was asked for', () => {
    const number = body('async function numberCompounds(');
    expect(number).toContain("const picked = sameSelection('Numbering the compounds');");
    expect(number).toContain('if (here.left() || picked.changed()) return; // (review F313)');
    expect(number).toContain('if (!notNumbers || here.left() || picked.changed()) return;');
    expect(number.indexOf("const picked = sameSelection('Numbering the compounds');")).toBeLessThan(number.indexOf("await ask('Number Compounds'"));
  });
});

describe('a 3-D model and the structure it was built from', () => {
  it('is not placed on the page once a repeat bracket is drawn over its atoms', () => {
    const key = run<(ids: Iterable<number>) => string>('compoundKey', body('function compoundKey('), {
      doc: (() => {
        const d = new Doc();
        d.edit('build', () => { const a = d.addAtom(0, 0), b = d.addAtom(12, 0); d.addBond(a.id, b.id); });
        return d;
      })(),
      repeatGroups: vi.fn()
        .mockReturnValueOnce([])
        .mockReturnValue([{ inner: [1, 2], count: 4 }]),
    });
    const before = key([1, 2]);
    // (the same atoms, with a numbered repeat bracket over them: another compound, so another key)
    expect(key([1, 2])).not.toBe(before);
    // (and Place on Page asks again whether the structure has a numbered repeat group now)
    const model = body('async function show3dModel(');
    expect(model).toContain('if (oneUnit || hasNumbered(doc, doc.fragmentOf(root)))');
  });
});

describe('the Accessibility pane left open while another file comes up', () => {
  it('checks the file showing instead of changing it from another file’s list', async () => {
    let where = 'one', said = '', went = 0, fixed = 0;
    const pane = new AccessibilityPane({
      check: () => [{ rule: 'alt-missing', level: 'error', where: 'Picture 1', place: { kind: 'doc-object', id: 1 } } as never],
      goTo: () => { went += 1; },
      fixAlt: async () => { fixed += 1; return false; },
      where: () => where,
      say: (m) => { said = m; },
    });
    pane.show();
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.a11y-item button')];
    expect(buttons().map((b) => b.className)).toEqual(['a11y-go', 'a11y-fix']);
    // (the file it was checked for: the item goes to it)
    buttons()[0].click();
    expect([went, said]).toEqual([1, '']);
    // (another file showing: nothing of it is gone to or changed, and the list is checked again)
    where = 'two';
    buttons()[0].click();
    expect(went).toBe(1);
    expect(said).toContain('Another file is showing now');
    where = 'three';
    buttons()[1].click();
    await Promise.resolve();
    expect([went, fixed]).toEqual([1, 0]);
    // (and once it has been checked again, its own items work)
    buttons()[0].click();
    expect(went).toBe(2);
  });
});
