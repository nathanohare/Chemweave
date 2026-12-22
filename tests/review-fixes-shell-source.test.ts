// @vitest-environment jsdom
//
// Shell fixes found in review. main.ts runs the whole app when imported, so what its functions
// must do is checked by reading their source; the helpers they use are tested for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { unclearStereoMessage } from '../src/chem/place3d';
import { menuCommandModes, forgetMenuCommandModes, onlyForOtherModes } from '../src/ui/command-modes';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

describe('Print finishes what was being edited as Save does', () => {
  it('printNow uses finishTab, not just finishTyping', () => {
    const b = fn('async function printNow(');
    expect(b.slice(0, 120)).toContain('finishTab();');
    expect(b).not.toContain('finishTyping()');
  });
});

describe('Find Structure in Files, going to a slide while Slide Master view is open', () => {
  it('leaves Slide Master view first, so the slide numbers are the deck\'s own', () => {
    const b = fn('async function openAt(');
    expect(b).toContain("if (spot.kind === 'slide') closeMasterView();");
    expect(b.indexOf("closeMasterView()")).toBeLessThan(b.indexOf('deckNow()'));
  });
});

describe('the update that could not keep the tabs', () => {
  it('lets the window close ask about unsaved work again', () => {
    const at = main.indexOf('  keepFailed: () => {');
    expect(at).toBeGreaterThan(-1);
    const b = main.slice(at, main.indexOf('\n  },', at));
    expect(b).toContain('closingForUpdate = false;');
  });
});

describe('the menus\' commands by kind of tab, worked out once', () => {
  beforeEach(() => { forgetMenuCommandModes(); document.body.innerHTML = ''; });

  it('is not worked out again for every command run', () => {
    document.body.innerHTML = '<header><div data-modes="drawing"><button data-cmd="import-pdf"></button></div></header>';
    const first = menuCommandModes(document);
    expect(onlyForOtherModes(first, 'import-pdf', 'si')).toBe(true);
    // the page changed, but the same answer comes back (the menus don't change while the app runs)
    document.body.innerHTML = '<header><button data-cmd="import-pdf"></button></header>';
    expect(menuCommandModes(document)).toBe(first);
  });

  it('is not remembered while there are no menu items yet', () => {
    expect(menuCommandModes(document).size).toBe(0);
    document.body.innerHTML = '<header><div data-modes="sheet"><button data-cmd="sort"></button></div></header>';
    expect(onlyForOtherModes(menuCommandModes(document), 'sort', 'si')).toBe(true);
  });

  it('runCommand asks the remembered answer', () => {
    expect(fn('function runCommand(')).toContain("onlyForOtherModes(menuCommandModes(document), name, 'si')");
  });
});

describe('Flip, Preserve Stereochemistry', () => {
  it('says that a chiral axis was lost after a Haworth ring is flipped again as an ordinary ring too', () => {
    expect(fn('function flipSelection(')).toMatch(/editor\.flip\(axis, true, false\);\s*if \(axisLost\(\)\) return;/);
  });
});

describe('3-D Model, a view a stereocenter can\u2019t be drawn from', () => {
  it('tells the person to undo the rotation only when there is a rotation step to undo', () => {
    expect(unclearStereoMessage(false, true)).toContain('Undo the 3-D Rotation');
    // taken back already, or the rotation made no step of its own: nothing to undo
    expect(unclearStereoMessage(true, true)).not.toContain('Undo');
    expect(unclearStereoMessage(false, false)).not.toContain('Undo');
    expect(unclearStereoMessage(false, false)).toContain('Rotate the model slightly and place it again.');
  });

  it('show3dModel passes whether the rotation made a step', () => {
    const b = fn('async function show3dModel(');
    expect(b).toContain('unclearStereoMessage(false, placed !== stepBefore, otherAxis)');
    expect(b).not.toContain('Undo the 3-D Rotation');
  });
});

describe('the right-click menu on an atom or bond', () => {
  it('its items still see the atom or bond it opened on after a key press ran another command', () => {
    const at = main.indexOf('editor.onContextMenu = (e) => {');
    expect(at).toBeGreaterThan(-1);
    const b = main.slice(at, main.indexOf('\n};\n', at));
    // what the menu opened on is kept, and put back when one of its items runs
    expect(b).toContain('const menuBond = contextBond, menuAtom = contextAtom;');
    expect(b.indexOf('const menuBond')).toBeGreaterThan(b.indexOf('contextAtom = h?.kind'));
    expect(b).toMatch(/run: \(cmd\) => \{ contextBond = menuBond; contextAtom = menuAtom; fromContextMenu = true;/);
    // and a command that is not from the menu still clears them
    expect(fn('function runCommand(')).toContain('if (!fromContextMenu) { contextBond = null; contextAtom = null; }');
  });
});
