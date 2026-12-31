// App shell fixes, the small ones: pure helpers run for real, and what main.ts must do checked by
// reading its source (main.ts runs the whole app when imported).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lineStart } from '../src/text/line-start';
import { gridColumns, splitRoomOf } from '../src/ui/split-room';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

describe('speaker notes: Enter at the very start', () => {
  it('finds the first line, not the second, when the notes begin with a newline', () => {
    expect(lineStart('\n• one', 0)).toBe(0);
    expect(lineStart('• one\n• two', 0)).toBe(0);
    expect(lineStart('• one\n• two', 8)).toBe(6);
    expect(lineStart('a\n\nb', 2)).toBe(2);
    expect(lineStart('abc', 3)).toBe(0);
  });
});

describe('the room a split screen shares', () => {
  it('takes the slide list, the chart data and the Slide Master panel off the five columns of the working area', () => {
    const cols = gridColumns('180px 700px 0px 220px 160px');
    expect(cols).toEqual([180, 700, 0, 220, 160]);
    expect(splitRoomOf(cols, 1260, false)).toBe(1260 - 180 - 220 - 160);
    // the other side on the left: split, list, host, chart data, panel
    expect(splitRoomOf(gridColumns('0px 180px 700px 220px 160px'), 1260, true)).toBe(1260 - 180 - 220 - 160);
  });
  it('takes nothing off in a narrow window, where the grid is one column', () => {
    expect(splitRoomOf([480], 480, false)).toBe(480);
  });
});

describe('Reuse Slides, Drawing Style, the Lab Calculator and the Problems box', () => {
  it('Reuse Slides reads the presentation with its settings, so the references its slides cite come along', () => {
    expect(fn('async function reuseSlides(')).toContain('got.sections, got.settings)');
  });
  it('Drawing Style on an SI Project tab says where its style is set, instead of failing', () => {
    const b = fn('async function drawingStyleDialog(');
    expect(b.indexOf("tab.mode === 'si'")).toBeGreaterThan(-1);
    expect(b.indexOf("tab.mode === 'si'")).toBeLessThan(b.indexOf('STYLE_KINDS[mode]'));
  });
  it('the Lab Calculator takes only an analysis of what is selected in the drawing showing', () => {
    const b = fn('function labCalculator(');
    expect(b).toContain('last.shown === doc.contentsKey');
    expect(b).toContain('last.frags[i].has(id)');
  });
  it('Check Structure joins the problems of one object through a map, not a search of the list for each', () => {
    const b = fn('function checkStructure(');
    expect(b).not.toContain('list.find(');
    expect(b).toContain('at.get(');
  });
  it('Skip blank pages counts what curved arrows and tall text boxes reach', () => {
    const b = fn('function pagesInUse(');
    // (each object's painted box: tests/painted-things.test.ts)
    expect(b).toContain('paintedObjects(doc, true)');
  });
});

describe('Slide Master view: the ChemDraw check and the Office note look at the slides', () => {
  it('the check for ChemDraw objects and their conversion work on the slides, not the layout pages', () => {
    expect(fn('function deckChemdrawObjects(')).toContain('deck.outOfView(');
    expect(fn('function convertDeckChemdraw(')).toContain('deck.outOfView(');
    const ws = readFileSync(join(__dirname, '..', 'src/workspace.ts'), 'utf8');
    expect(ws).toContain('tab.deck.outOfView(() => tab.deck!.slides.some(');
  });
});

describe('losing nothing across an await', () => {
  it('Orient Like First stops when the drawing was edited while the structures were compared', () => {
    const b = fn('async function orientLikeFirst(');
    expect(b).toContain('doc.version !== version');
    expect(b.indexOf('doc.version !== version')).toBeLessThan(b.indexOf('doc.atoms.get(refEx.map'));
  });
  it('the R-group table, the descriptors names, the analysis repeat loop and the fragment tool look again after waiting', () => {
    const r = fn('async function rGroupTable(');
    expect(r.indexOf('if (!got || here.left()) return;')).toBeGreaterThan(r.indexOf("await ask('R-Group Table'"));
    expect(r.indexOf('if (gone())')).toBeGreaterThan(r.indexOf("await ask('R-Group Table'"));
    expect(r.indexOf('if (gone())')).toBeLessThan(r.indexOf('massesOf(rows'));
    const d = fn('async function attachDescriptors(');
    expect(d.indexOf('here.left()')).toBeLessThan(d.indexOf('descriptorName('));
    const a = fn('async function runAnalysis(');
    expect(a).toContain('const stale = () =>');
    // (the repeat loop now lives in withUnits, which runAnalysis gives its stale test)
    expect(a).toContain('await withUnits(exports[i], res.results[i], stale)');
    // (withUnits counts with withLeftUnits, which weighs the units with weighLeftUnits, shared with
    // the command line, giving it the stale test, and stops when it says the run went stale)
    const u = fn('async function withUnits(');
    expect(u).toMatch(/return withLeftUnits\(doc, .*, stale\);/);
    const panel = readFileSync(join(__dirname, '..', 'src/ui/analysis-panel.ts'), 'utf8').replace(/\r\n/g, '\n');
    const lAt = panel.indexOf('export async function withLeftUnits(');
    expect(lAt).toBeGreaterThan(-1);
    const l = panel.slice(lAt, panel.indexOf('\n}\n', lAt) + 2);
    expect(l).toMatch(/await weighLeftUnits\(doc, ex, ex\.left, fragments, stale, misses\);/);
    expect(l).toContain('if (!weighed) return null;');
    const polymer = readFileSync(join(__dirname, '..', 'src/chem/polymer.ts'), 'utf8').replace(/\r\n/g, '\n');
    const wAt = polymer.indexOf('export async function weighLeftUnits(');
    expect(wAt).toBeGreaterThan(-1);
    const w = polymer.slice(wAt, polymer.indexOf('\n}\n', wAt) + 2);
    expect(w.indexOf('if (stale()) return null;')).toBeGreaterThan(w.indexOf('await fragments('));
    expect(w.indexOf('if (stale()) return null;')).toBeLessThan(w.indexOf('const at = index.get(g.inner[0])'));
    expect(w).not.toContain('doc.bonds.get(c.bond)!');
    const f = fn('async function fragmentAt(');
    expect(f.indexOf('!doc.atoms.has(id)')).toBeGreaterThan(f.indexOf('await chem.fragments'));
    expect(f.indexOf('!doc.atoms.has(id)')).toBeLessThan(f.indexOf('const all = [...frag]'));
  });
  it('Change Existing Alkyl Groups marks the tab unsaved at once and works only on the drawing it was asked in', () => {
    const b = fn('async function offerAlkylRestyle(');
    expect(b).toContain('here.left()');
    expect(b.indexOf('editor.changed()')).toBeGreaterThan(b.indexOf('restyleAlkyl(doc, look, true)'));
  });
});

describe('saving and opening', () => {
  it('an SI save queued behind another waits first, then reads the file to write', () => {
    const b = fn('async function saveSiFile(');
    // (keep/saves.ts asks `ref` once the saves before it are over: tests/saves-si.test.ts)
    expect(b.indexOf('ref: () => {')).toBeGreaterThan(0);
    expect(b.indexOf('ref: () => {')).toBeLessThan(b.indexOf('file = to ?? p.file!'));
  });
  it('Save Workspace, Open Workspace and leaving the page put a structure being drawn in a cell or figure in place', () => {
    expect(fn('async function saveWorkspace(')).toContain('finishTab();');
    expect(fn('async function openWorkspace(')).toContain('finishTab();');
    const at = main.indexOf("window.addEventListener('beforeunload', (e) => {\n");
    expect(main.slice(at, at + 400)).toContain('finishTab();');
  });
  it('a file dropped after another that opened a tab is placed by the tab then showing', () => {
    const b = fn('async function dropFiles(');
    expect(b.indexOf('const where: DropPlace')).toBeGreaterThan(b.indexOf('for (const f of files)'));
    expect(b).toContain('await loadDocMode()');
  });
  it('a linked manuscript notices a changed structure.mol', () => {
    const b = fn('function siSignature(');
    expect(b).toContain('p.readStructure(c)');
  });
});

describe('the right-click menu\'s atom and bond', () => {
  it('are forgotten by any command that does not come from the menu', () => {
    const b = fn('function runCommand(');
    expect(b.slice(0, 400)).toContain('if (!fromContextMenu) { contextBond = null; contextAtom = null; }');
    expect(main).toContain('fromContextMenu = true; try { void command(cmd); } finally { fromContextMenu = false; }');
  });
});

describe('split screen: a canvas dragged beside a document', () => {
  it('is fitted when it was not beside one before, a thing worked out before the document comes to the front', () => {
    const b = fn('async function splitDropNow(');
    expect(b.indexOf('const fit = ws.pane !== drawing')).toBeLessThan(b.indexOf('ws.activate(words)'));
    expect(b).toContain('paneEntered(fit)');
  });
});

describe('a structure in a huge merged cell, saved in an Excel file', () => {
  it('is drawn at twice the size when that is a canvas a browser can make, and smaller when it is not', async () => {
    const { cappedScale, PICTURE_MAX_SIDE, PICTURE_MAX_PIXELS } = await import('../src/ui/picture-scale');
    expect(cappedScale(64, 20, 2)).toBe(2);
    const huge = cappedScale(40000, 30000, 2);
    expect(huge).toBeLessThan(2);
    expect(40000 * huge).toBeLessThanOrEqual(PICTURE_MAX_SIDE + 1e-6);
    expect(40000 * huge * 30000 * huge).toBeLessThanOrEqual(PICTURE_MAX_PIXELS * 1.0001);
    expect(cappedScale(9000, 100, 2) * 9000).toBeLessThanOrEqual(PICTURE_MAX_SIDE + 1e-6);
  });
  it('the cell picture uses the capped scale', () => {
    expect(main).toContain('const S = cappedScale(cell.w, cell.h, FILE_PICTURE_SCALE);');
  });
});

describe('Record Slide Show Timings with a microphone that gave no sound', () => {
  it('says so once, with the timings kept, and not that narration is on the slides', () => {
    // (the show's main.ts hook hands it to keepRehearsal, src/ui/keep-rehearsal.ts)
    const at = main.indexOf('presenter.onRehearsed = (rec, shown) => {');
    expect(main.slice(at, main.indexOf('/** Ink drawn in the slide show', at))).toContain('return keepRehearsal(rec, shown, {');
    const b = readFileSync(join(__dirname, '..', 'src/ui/keep-rehearsal.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(b).toContain('let narrated = 0;');
    expect(b).toContain("${narrated ? ', with narration on the slides' : ''}");
    expect(b).not.toContain("recordings.size ? ', with narration on the slides'");
    expect(b).not.toContain("flash('Nothing was recorded (the microphone gave no sound).')");
  });
});

describe('Batch Convert into a folder', () => {
  it('writes each file as it is made, not all of them at the end', () => {
    const b = fn('async function batchConvert(');
    const loop = b.indexOf('for (const f of files)');
    const write = b.indexOf('writeFile({ kind: \'path\', path: inFolder(name) }, name, bytes, ZIP_TYPE, { own: true, createNew: true })');
    expect(write).toBeGreaterThan(loop);
    // (the loop at the end that wrote every collected file is gone)
    expect(b).not.toContain('for (const o of out) { const name = await freeBatchName');
  });
});

describe('Round-Trip Check on custom slide shows', () => {
  it('turns the file\'s places into the ids the deck has before comparing', () => {
    const b = fn('async function roundTrip(');
    expect(b).toContain('deck.slides[k]?.id');
    expect(b.indexOf('const backSettings')).toBeLessThan(b.indexOf('settings: backSettings'));
  });
});

describe('the label-clash check', () => {
  it('sends the engine only the structures that have a label', () => {
    expect(fn('async function checkLabels(')).toContain('await structureKeys([...labels]');
    expect(fn('async function structureKeys(')).toContain('hit.has(f)');
  });
});

describe('the 3-D Model window and the Newman projection of a molecule that has no SMILES', () => {
  it('shows the model when the SMILES cannot be made, and only the newest request fills the shared window', () => {
    const b = fn('async function show3dModel(');
    // (no SMILES is needed before the window shows; the ones worked out on Place on Page fall back to null)
    expect(b.slice(0, b.indexOf('viewer3d.show('))).not.toContain('molToSmiles');
    for (const line of b.split('\n').filter((l) => l.includes('chem.molToSmiles('))) expect(line).toContain('.catch(() => null)');
    expect(b).toContain('const request = ++model3dRequest;');
    expect(b.indexOf('if (request !== model3dRequest || !viewer3d.waiting(building)) return;')).toBeLessThan(b.indexOf('viewer3d.show('));
    expect(b.slice(b.indexOf('} catch (e) {'))).toContain('if (request !== model3dRequest');
  });
});
