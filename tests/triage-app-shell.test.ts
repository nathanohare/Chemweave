// @vitest-environment jsdom
// The app shell's single-model triage list (one model flagged each line, none was run): each line
// was checked against the code first, and these cover the ones that held. main.ts runs the whole
// app when imported, so most checks read its source (the pattern of review-batch01-shell.test.ts):
// each fails on the code the review found. Pure pieces are tested for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { builtInNicknames } from '../src/chem/labels';
import { atomSignature } from '../src/group-signature';
import { atomCharge, labelCharge } from '../src/label-charge';
import { jumpOutsideShow } from '../src/links';
import { atFirstPage, pageExtent } from '../src/page-grid';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

/** The text of a top-level function (or of what starts with `start`), to its closing brace. */
function body(name: string, start = `function ${name}(`): string {
  const at = main.indexOf(start);
  expect(at, name).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
/** The text from `start` to the first line that is `end`. */
function block(start: string, end = '\n});\n'): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf(end, at) + end.length);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

describe('undo from the 3-D model and Arrange goes through the deck history', () => {
  it('the 3-D model takes the rotation back with undo(), not the drawing\'s own history', () => {
    const b = body('show3dModel', 'async function show3dModel(');
    expect(b).not.toContain('editor.undo()');
    expect(b).toContain('undo();');
  });
  it('Arrange\'s live preview is undone with undo() too', () => {
    expect(main).toMatch(/new ArrangeDialog\(\{\s*apply: \(o\) => editor\.arrangeScheme\(o\), undo: \(\) => undo\(\),/);
  });
});

describe('Place on Page (3-D model) never takes back a step that is not its own', () => {
  const b = body('show3dModel', 'async function show3dModel(');
  it('the compound is read just before the rotation, so a stereo edit made meanwhile is not taken for its change', () => {
    expect(b.indexOf("const was = toMolfile(doc, doc.fragmentOf(root), '').molblock")).toBeGreaterThan(-1);
    expect(b.indexOf('const was =')).toBeLessThan(b.indexOf("doc.edit('3-D Rotation'"));
    expect(b).not.toContain('const before = await chem.molToSmiles(ex.molblock)');
  });
  it('a rotation that made no step is not undone (that would be the person\'s earlier edit)', () => {
    expect(b).toContain('placed !== stepBefore');
  });
});

describe('Contract Label compares only the nicknames with the same heavy atoms', () => {
  it('a fingerprint of the heavy atoms, whatever the SMILES spelling', () => {
    // phenyl, written aromatic and Kekulé: six carbons
    expect(atomSignature('c1ccccc1')).toBe('C6');
    expect(atomSignature('C1=CC=CC=C1')).toBe('C6');
    // tert-butyl: four carbons; Boc (tert-butoxycarbonyl): five carbons and two oxygens
    expect(atomSignature('C(C)(C)C')).toBe('C4');
    expect(atomSignature('C(=O)OC(C)(C)C')).toBe('C5O2');
    // two-letter elements are read whole (Cl, Br, Si); hydrogens, charges and the order don't count
    expect(atomSignature('C(Cl)(Cl)Cl')).toBe('C1Cl3');
    expect(atomSignature('[Si](C)(C)C(C)(C)C')).toBe('C6Si1');
    expect(atomSignature('[nH]1cccc1')).toBe('C4N1');
    expect(atomSignature('[N+](=O)[O-]')).toBe('N1O2');
    expect(atomSignature('[H]C([H])Br')).toBe('Br1C1');
  });
  it('only a few of the built-in nicknames share one, and the group itself is among them', () => {
    const plain = builtInNicknames().filter(([, smi]) => !smi.includes('*'));
    expect(plain.length).toBeGreaterThan(300);
    const phenyl = plain.filter(([, smi]) => atomSignature(smi) === atomSignature('c1ccccc1')).map(([n]) => n);
    expect(phenyl).toContain('Ph');
    expect(phenyl.length).toBeLessThan(20);
    const boc = plain.filter(([, smi]) => atomSignature(smi) === atomSignature('C(=O)OC(C)(C)C')).map(([n]) => n);
    expect(boc).toContain('Boc');
  });
  it('the finder of names lays out only those', async () => {
    // (the logic moved from main.ts into nicknameFinder, which is tested through its engine calls)
    const { nicknameFinder } = await import('../src/chem/nickname-names');
    const asked: string[] = [];
    const find = nicknameFinder({
      ready: () => true,
      signature: atomSignature,
      nicknames: () => [['Ph', 'c1ccccc1'], ['Me', 'C'], ['Et', 'CC'], ['Boc', 'C(=O)OC(C)(C)C']],
      key: async (smiles) => { asked.push(smiles); return smiles; },
    });
    expect(await find('c1ccccc1')).toEqual(['Ph']);
    // only the nickname with the same heavy atoms was laid out, besides the group itself
    expect(asked).toEqual(['c1ccccc1', 'c1ccccc1']);
  });
});

describe('a label that writes a charge counts as that charge when grouping a counterion', () => {
  it('reads the charge a label ends with', () => {
    // acetate's CO2-, ammonium-like NH3+, iron(III) as Fe3+, sulfide S2-
    expect(labelCharge('CO2-')).toBe(-1);
    expect(labelCharge('NH3+')).toBe(1);
    expect(labelCharge('Fe3+')).toBe(3);
    expect(labelCharge('S2-')).toBe(-2);
    expect(labelCharge('O-')).toBe(-1);
    // no charge written: none
    for (const l of ['OAc', 'Ph', 'CO2Me', 'Boc', '', null, undefined]) expect(labelCharge(l), String(l)).toBe(0);
  });
  it('the atom\'s own charge wins; a label\'s is used when the atom has none', () => {
    expect(atomCharge({ charge: 0, label: 'CO2-' })).toBe(-1);
    expect(atomCharge({ charge: 1, label: 'N' })).toBe(1);
    expect(atomCharge({ charge: 0, label: null })).toBe(0);
  });
  it('groupCounterion adds the atoms\' charges that way', async () => {
    // (through ionCharge, which is atomCharge for an atom without a contracted group, and adds the charges a group holds)
    // (the choice of partner moved from main.ts to src/chem/counterion.ts, so it can be tried without the window)
    expect(body('groupCounterion')).toContain('counterionPartner(');
    const { counterionPartner } = await import('../src/chem/counterion'), { Doc } = await import('../src/model');
    const partner = (label: string) => {
      const d = new Doc();
      let ion = 0;
      d.edit('Draw', () => { d.addAtom(0, 0, 6, { label }); ion = d.addCaption({ x: 20, y: 4, runs: [{ t: 'Na⁺' }] } as Parameters<typeof d.addCaption>[0]).id; });
      return counterionPartner(d, ion, 1, () => ({ x1: 18, y1: -4, x2: 34, y2: 6 }), () => 1)?.atoms.length ?? 0;
    };
    expect([partner('CO2-'), partner('CO2H'), partner('NH3+')]).toEqual([1, 0, 0]);
  });
  it('ionCharge is atomCharge for an atom without a contracted group', async () => {
    const { ionCharge } = await import('../src/chem/species');
    expect(ionCharge({ charge: 0, label: 'CO2-' } as never)).toBe(-1);
    expect(ionCharge({ charge: 1, label: 'N' } as never)).toBe(1);
    expect(ionCharge({ charge: 0, label: 'BF4', group: '[B-](F)(F)(F)F' } as never)).toBe(-1);
  });
});

describe('the label-clash check waits for the chemistry engine', () => {
  it('is not marked as checked before the engine is ready, and is run again when it is', () => {
    const b = body('checkLabels', 'async function checkLabels(');
    expect(b.indexOf('if (!chem.ready) return;')).toBeGreaterThan(-1);
    expect(b.indexOf('if (!chem.ready) return;')).toBeLessThan(b.indexOf('structureKeys('));
    expect(b.indexOf('if (!chem.ready) return;')).toBeLessThan(b.indexOf('labelCheckedAt = version'));
    expect(block('chem.onReady = () => {', '\n};\n')).toContain('scheduleLabelCheck();');
  });
});

describe('#end and #return links outside the slide show', () => {
  it('go nowhere (they are not "the previous slide"); the other jumps go to their slide', () => {
    expect(jumpOutsideShow('#end', 3, 6)).toBeNull();
    expect(jumpOutsideShow('#return', 3, 6)).toBeNull();
    expect(jumpOutsideShow('#first', 3, 6)).toBe(0);
    expect(jumpOutsideShow('#last', 3, 6)).toBe(5);
    expect(jumpOutsideShow('#next', 3, 6)).toBe(4);
    expect(jumpOutsideShow('#prev', 3, 6)).toBe(2);
    // kept on the slides there are
    expect(jumpOutsideShow('#next', 5, 6)).toBe(5);
    expect(jumpOutsideShow('#prev', 0, 6)).toBe(0);
    expect(jumpOutsideShow('#slide=7', 0, 6)).toBeNull();
  });
  it('the link host asks it, and says why nothing moved', () => {
    const b = block('setLinkHost({', '\n  placeName(place)');
    expect(b).toContain('jumpOutsideShow(place, d.index, d.slides.length)');
    expect(b).not.toContain("place === '#next' ? d.index + 1 : d.index - 1");
    expect(b).toContain('works only in the slide show');
  });
});

describe('closing the "Canvas Slides Changed in PowerPoint" window keeps PowerPoint\'s changes', () => {
  const b = block('  canvasEdited: async (name, n) => {', '\n  },\n');
  it('is a choice with no Cancel that falls back to PowerPoint\'s slides', () => {
    expect(b).toContain('askChoice(');
    expect(b).toContain("'slides');");
    expect(b).not.toContain('got?.keep');
    expect(b).not.toContain('await ask(');
  });
});

describe('a guide drag the system takes away is cleaned up', () => {
  it('startGuideDrag listens for pointercancel and removes its listeners', () => {
    const b = body('startGuideDrag', 'function startGuideDrag(');
    expect(b).toContain("addEventListener('pointercancel', cancel, true)");
    // (in the one function that ends it, however it ends)
    expect(b.split("removeEventListener('pointercancel', cancel, true)").length - 1).toBe(1);
    expect(b.slice(b.indexOf('const end ='))).toContain("removeEventListener('pointercancel', cancel, true)");
    expect(b).toContain('guideDrag = null');
  });
});

describe('Name to Structure leaves a text box whose text changed during the lookup', () => {
  it('compares the text now with the name that was read before replacing it', () => {
    const b = body('nameToStructure', 'async function nameToStructure(');
    expect(b).toContain('captionName(cap.runs.map((r) => r.text).join(\'\')) !== f.name');
    expect(b.indexOf('!== f.name')).toBeLessThan(b.indexOf('doc.removeCaption(cap.id)'));
  });
});

describe('a library entry takes its drawing together with its molfile', () => {
  const src = body('structuresFor', 'async function structuresFor(');
  it('takes the drawings before waiting for the weights', () => {
    expect(src.indexOf('copiedDrawing(')).toBeGreaterThan(-1);
    expect(src.indexOf('copiedDrawing(')).toBeLessThan(src.indexOf('await weighMolfiles'));
  });
  it('keeps each structure\'s own drawing even when the document changes while the weights are worked out', async () => {
    // a drawing of two structures; while the weights come back another drawing takes the place of the first
    const bonds = new Map<number, { id: number; a1: number; a2: number }>([[1, { id: 1, a1: 1, a2: 2 }], [2, { id: 2, a1: 3, a2: 4 }]]);
    const d = { bonds };
    const structuresFor = runnable<(d: unknown, parts: { atoms: number[] }[]) => Promise<{ drawing: unknown; smiles: string }[]>>(src, 'structuresFor', {
      weighMolfiles: async (mbs: string[]) => { bonds.clear(); bonds.set(9, { id: 9, a1: 7, a2: 8 }); return mbs.map((m) => ({ smiles: m, formula: 'X', mw: 1 })); },
      copiedDrawing: (_d: unknown, sel: { atoms: Set<number>; bonds: Set<number> }) => ({ contents: () => ({ atoms: [...sel.atoms], bonds: [...sel.bonds] }) }),
      // (the structure's atoms and the bonds between them, as libraryPart picks them)
      libraryPart: (dd: typeof d, p: { atoms: number[] }) => ({ atoms: new Set(p.atoms), bonds: new Set([...dd.bonds.values()].filter((b) => p.atoms.includes(b.a1) && p.atoms.includes(b.a2)).map((b) => b.id)) }),
      // (no ions grouped with these structures)
      withSalts: (_d: unknown, parts: { atoms: number[] }[]) => parts.map((p) => ({ ...p, ions: [] })),
      saltMolfile: (_d: unknown, p: { atoms: number[] }) => `mb${p.atoms.join('-')}`,
      // (no chiral flags in this drawing)
      flagOwners: () => new Map(),
      // (no R groups or element lists in it)
      genericNamesOf: () => [],
      // (no numbered repeat groups in it)
      repeatsDrawnOut: (_d: unknown, parts: unknown[]) => parts.map(() => ({ x: null, left: false })),
      repeatGroups: () => [], everyRepeatGroup: () => [],
      // (nor a polymer's)
      polymerForm: () => null, placeSpecies: () => [], polymerFrom: async () => null,
    });
    const got = await structuresFor(d, [{ atoms: [1, 2] }, { atoms: [3, 4] }]);
    expect(got.map((g) => g.smiles)).toEqual(['mb1-2', 'mb3-4']);
    expect(got.map((g) => g.drawing)).toEqual([{ atoms: [1, 2], bonds: [1] }, { atoms: [3, 4], bonds: [2] }]);
  });
});

describe('what a show keeps goes into the presentation it played', () => {
  it('present() notes the deck, and the show\'s keepers use it, not whichever tab shows now', () => {
    // (the show itself names the presentation it played, with its slides: see present-mediums-b2-show.test.ts)
    const w = body('wireShows', 'function wireShows(');
    // (rehearsal timings and narration are kept by keepRehearsal, src/ui/keep-rehearsal.ts, from the show's deck)
    expect(w).toContain('return keepRehearsal(rec, shown, {');
    expect(readFileSync(join(__dirname, '..', 'src/ui/keep-rehearsal.ts'), 'utf8')).toContain('const d = shown.deck;');
    expect(w).toContain('const d = shown?.deck;');
    expect(w.split('const d = deckNow();').length - 1).toBe(0);
    // the show's end only moves the slide of the presentation that is showing
    expect(w).toContain('deckNow() === d');
  });
});

describe('a file saved with pages before the first stays saved', () => {
  it('writing it leaves the document\'s change counter as it was', () => {
    const doc = new Doc();
    doc.edit('build', () => { doc.addAtom(-300, 100); doc.addAtom(-260, 100); });
    doc.page = { w: 540, h: 720, name: 'Letter', grow: true, walls: { t: 0 } };
    const before = doc.bounds()!;
    // the grid has a page to the left of the first one, so saving moves everything for the file
    expect(pageExtent(doc.page, before).c0).toBeLessThan(0);
    const version = doc.version;
    const xml = atFirstPage(doc, () => writeCdxml(doc));
    expect(xml).toMatch(/WidthPages="2"/);
    expect(doc.bounds()).toEqual(before);
    expect(doc.version).toBe(version);
  });
});

describe('AutoSave leaves a drawing alone while a structure is drawn in its place', () => {
  it('the workspace hook stops an automatic write while the drawing area holds a lent structure', () => {
    // (and a manual save stops too, with a note: app shell batch fix)
    expect(main).toContain("if (!drawingLent(tab)) return keeper.beforeWrite(tab, ref, name, how);");
    expect(main).toMatch(/if \(how !== 'autosaved'\) flash\([^;]*finish the structure being drawn first[^;]*\);\s*return 'stop';/);
    const b = body('drawingLent', 'function drawingLent(');
    expect(b).toContain('!!cellEdit');
    expect(b).toContain('ws.docOf(tab) === doc');
    // (a spreadsheet, document or SI project saves its own data, not the drawing area)
    expect(b).toContain('!tab.book && !tab.document');
  });
});

describe('a project answered "Don\'t Save" for stays as it was when closing is cancelled', () => {
  it('a cancelled close of the window clears the discarded mark of every open project', () => {
    const b = block('!(await ws.closeAll())) {', "void invoke('quit_cancelled')");
    expect(b).toContain('st.discarded = false');
    expect(b).toContain('siFileStates.get(t.si) ?? siWebStates.get(t.si)');
  });
});

describe('Expand Generic Structure treats Ar, Het, OAr and OR as generic', () => {
  it('asks the molfile which labels it wrote as generic atoms', () => {
    expect(main).toContain('if (mols[i].generic.length || generic(variants[i])) return true;');
  });
});

describe('Picture Format, Remove White and Alt Text mark the drawing as changed', () => {
  it('each calls editor.changed() after its edit', () => {
    for (const [name, start, edit] of [['formatPicture', 'async function formatPicture(', "doc.edit('Picture Format'"], ['removeWhite', 'async function removeWhite(', "doc.edit('Remove White Background'"]] as const) {
      const b = body(name, start);
      expect(b.indexOf('editor.changed();'), name).toBeGreaterThan(b.indexOf(edit));
    }
    const alt = body('drawingAltText', 'async function drawingAltText(');
    expect(alt.split('editor.changed();').length - 1).toBe(2);
  });
});

describe('a comment being typed is kept when the tab is saved or left', () => {
  it('finishTab takes the focus out of the comments pane first', () => {
    const b = body('finishTab');
    expect(b).toContain("typing.closest('#cmt-section')");
    expect(b.indexOf('typing.blur()')).toBeLessThan(b.indexOf('flushChartPaneNow()'));
  });
});

describe('the key view of an animated structure stays with its own drawing', () => {
  it('compares drawings by what they hold (doc is one document for every drawing), and gives up when it left', () => {
    const b = block('  keyViews: async (atom, views, dur) => {', '\n  },\n});');
    expect(b).not.toContain('doc === here');
    expect(b).toContain("sameDrawing('The key view', 'set')");
    expect(b).toContain('if (same.left()) return null;');
  });
});

describe('a library entry is called generic by the drawing as it was taken (outside review of PR #1080)', () => {
  it('reads R groups before waiting for the weights, not from whatever the document shows after', async () => {
    const src = body('structuresFor', 'async function structuresFor(');
    const bonds = new Map<number, { id: number; a1: number; a2: number }>([[1, { id: 1, a1: 1, a2: 2 }]]);
    // the drawing has an R group when taken; while the weights come back it is changed to have none
    const d = { bonds, hasR: true };
    const structuresFor = runnable<(d: unknown, parts: { atoms: number[] }[]) => Promise<{ formula: string; mw: number }[]>>(src, 'structuresFor', {
      weighMolfiles: async (mbs: string[]) => { d.hasR = false; return mbs.map((m) => ({ smiles: m, formula: 'X', mw: 1 })); },
      copiedDrawing: () => ({ contents: () => ({}) }),
      libraryPart: () => ({}),
      withSalts: (_d: unknown, parts: { atoms: number[] }[]) => parts.map((p) => ({ ...p, ions: [] })),
      saltMolfile: (_d: unknown, p: { atoms: number[] }) => `mb${p.atoms.join('-')}`,
      flagOwners: () => new Map(),
      genericNamesOf: (doc: { hasR: boolean }) => (doc.hasR ? ['R'] : []),
      repeatsDrawnOut: (_d: unknown, parts: unknown[]) => parts.map(() => ({ x: null, left: false })),
      repeatGroups: () => [], everyRepeatGroup: () => [],
      // (nor a polymer's)
      polymerForm: () => null, placeSpecies: () => [], polymerFrom: async () => null,
    });
    const [got] = await structuresFor(d, [{ atoms: [1, 2] }]);
    expect(got.formula).toBe('');
    expect(got.mw).toBe(0);
  });
});
