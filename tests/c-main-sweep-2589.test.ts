// @vitest-environment jsdom
//
// What the sweep of the main program and the desktop found (coordinators #2589). src/main.ts is too large to
// run in a test, so what it does is read from the file itself, as the other guards on it are; what the fixes
// put in modules of their own is run. No chemistry from the code under test: the structures are written here.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { descriptorSig, descriptorSigNow } from '../src/editor/attached';
import { plainMeasure } from '../src/chem/reaction';
import { is3D, flattenPart } from '../src/io/molfile-3d';
import { isRxn, parseRxn, reactionFileGroups, splitReactionSmiles } from '../src/chem/reaction-io';
import { addMolfile, countQueries, queryNotes, readMolfile } from '../src/io/chem-formats';
import { atomsBox } from '../src/editor/arrange';
import { pastedReactionNote } from '../src/editor/can-run';
import { newArrowSizes } from '../src/style';
import { moveStructure } from '../src/chem/move-structure';
import { structureRemover } from '../src/chem/move-structure';
import { repeatGroupOf } from '../src/chem/polymer';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };
/** The same, with the closing brace, so it can be run. */
const fnWhole = (head: string): string => `${fn(head)}\n}\n`;
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

describe('what the Assistant is told about the drawing', () => {
  it('leaves out what the person hid, as the live link does', () => {
    const b = fn('async function assistantItems(');
    const at = b.indexOf("items.push({ id: 'drawing'");
    expect(at).toBeGreaterThan(-1);
    const whole = b.slice(b.indexOf('if (!picked.length && !steps.length && doc.atoms.size)'), at);
    expect(whole).toContain('shownFragments(doc)');
    // (not every atom of the drawing: a hidden one is in none of the fragments sent)
    expect(whole).not.toContain('doc.atoms.keys()');
    expect(whole).not.toContain('doc.fragmentOf(');
  });

  it('keeps what says rac- or rel- when one species of a step could not be read', () => {
    const b = fn('async function assistantItems(');
    // (the species are written one by one then, each with its own groups, instead of being joined into one SMILES)
    expect(b).not.toContain('cxSmiles(x)?.smiles ?? x');
    expect(b).toContain("ofPolymer.size || !species.every((r) => r.smiles)\n        ? `reactants: ${alone('Starting material')}; reagents: ${alone('Reagent')}; products: ${alone('Product')}`");
    // (and every species read: one reaction SMILES, which counts its atoms across the whole reaction)
    expect(b).toContain(': reactionSmiles({ reactants: ofRole(\'Starting material\'), agents: ofRole(\'Reagent\'), products: ofRole(\'Product\') }, true);');
  });
});

describe('a structure put in place of one in repeat brackets', () => {
  /** Ethane inside a repeat bracket pair, as Chemweave draws a polymer's unit. */
  const drawn = () => {
    const doc = new Doc();
    const held: number[] = [];
    let marked = 0;
    doc.edit('polymer', () => {
      const a = doc.addAtom(130, 0, 6), b = doc.addAtom(144.4, 0, 6);
      doc.addBond(a.id, b.id, 1);
      held.push(a.id, b.id);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 125, y1: 10, x2: 125, y2: -10 });
      // (the bracket that carries the repeat count is the one that names the group)
      marked = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 150, y1: -10, x2: 150, y2: 10, repeat: 'n' }).id;
    });
    return { doc, held, marked };
  };

  it('is not caught by the brackets of the one it replaced', () => {
    const { doc, held, marked } = drawn();
    expect(repeatGroupOf(doc, doc.shapes.get(marked)!)?.inner.length).toBe(2);
    doc.edit('replace', () => {
      structureRemover(doc)(held);
      const c = doc.addAtom(135, 0, 8);
      doc.addAtom(145, 0, 6);
      expect(doc.atoms.has(c.id)).toBe(true);
    });
    // (the brackets went with what they held, so nothing of the drawing is a repeat group now)
    expect([...doc.shapes.values()].some((x) => repeatGroupOf(doc, x))).toBe(false);
  });

  it('is what the Assistant takes out, brackets and all', () => {
    const b = fn('async function applyAssistantAction(');
    expect(b).toContain('structureRemover(doc)(atoms)');
    expect(b).not.toMatch(/for \(const id of atoms\) doc\.removeAtom\(id\);/);
  });

  it('is what the live link takes out, brackets and all', () => {
    const b = fn('  insert: async (cdxml, replace, who, notes = []) => {');
    expect(b).toContain('structureRemover(doc)(old)');
    expect(b).not.toMatch(/for \(const id of old\) doc\.removeAtom\(id\);/);
  });
});

describe('a structure whose repeat group has no count', () => {
  /** A stand-in for the chemistry engine: one "formula" for each structure asked about. */
  const analyze: StoichAnalyze = async (mols) => ({ results: mols.map(() => ({ formula: 'C2H6', mw: 30.07 })) });

  it('is weighed as no compound in the Stoichiometry Table, as the unit drawn is not the whole of it', async () => {
    const doc = new Doc();
    const held: number[] = [];
    doc.edit('polymer', () => {
      const a = doc.addAtom(130, 0, 6), b = doc.addAtom(144.4, 0, 6);
      doc.addBond(a.id, b.id, 1);
      held.push(a.id, b.id);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 125, y1: 10, x2: 125, y2: -10 });
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 150, y1: -10, x2: 150, y2: 10, repeat: 'n' });
    });
    const [row] = await stoichRows(doc, [{ role: 'Starting material', atoms: held, species: [] } as never], analyze);
    expect([row.formula, row.mw]).toEqual([undefined, undefined]);
    expect([row.generic, row.name]).toEqual([true, 'Structure with a repeat group that has no count']);
  });

  it('is not counted or balanced as one unit by Check Balance', () => {
    const b = fn('async function checkStepBalance(');
    // (the species are read with the ones that have no count told apart, and said to be unread)
    // (and no unit is drawn out and written for it: the drawing alone says it has such a group)
    expect(b).toContain('await stepSpecies(got, false, false, false, false)');
    expect(b).toContain("r.noCount ? `${called(r)} (it has a repeat group with no count)`");
    expect(b).toContain('const counts = (r: StepSpecies) => !!r.formula && !r.noCount;');
  });
});

describe('the automatic name of a racemate', () => {
  it('is worked out from what the structure is looked up by, which says its stereo groups', () => {
    const b = fn('async function descriptorName(');
    expect(b).toContain('const key = nameKey(r);');
    expect(b).toContain('await nameOf(key, ex.molblock)');
    // (and a structure whose key could not be written is not named at all, as it is not looked up)
    expect(b).toContain('if (!key) return null;');
    // (and the name is kept and looked for under that same key, in the panel as in the descriptors)
    expect(main).toContain('const nameKey = (r: LookedUp): string => lookupOf(r);');
    expect(main).toContain('nameStates.get(nameKey(r))');
    expect(main).toContain('void nameForPanel(k, exports[i].molblock);');
  });

  it('has those groups worked out before it is named, where the descriptors are attached or kept up', () => {
    for (const head of ['async function attachDescriptors(', 'async function refreshDescriptors(']) {
      const b = fn(head);
      expect(b, head).toContain('await addLookups(doc,');
      expect(b.indexOf('await addLookups(doc,'), head).toBeLessThan(b.indexOf('descriptorName('));
    }
  });
});

describe('an RXN file whose stereochemistry is only in its 3-D coordinates', () => {
  it('is laid out flat before it is drawn, as a pasted molfile is', () => {
    const b = fn('async function pasteReaction(');
    expect(b).toContain('await flatten3D(x, chem)');
    // (every species of it, on all three sides of the arrow, and before any of them is read)
    expect(b).toContain('await flat(mols!.reactants), await flat(mols!.agents), await flat(mols!.products)');
    expect(b.indexOf('await flat(mols!.reactants)')).toBeLessThan(b.indexOf('const readable = (mb: string)'));
    // (and what could not be laid out flat is said with the rest of what the paste changed)
    expect(b).toContain('...flatNote,');
  });
});

/** Ethanol with its three heavy atoms off the plane, as a V2000 molfile: its stereochemistry is in its geometry. */
const IN_3D = [
  '', '  Example', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.2000    0.3000    0.7000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.4000   -0.3000   -0.7000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  2  3  1  0', 'M  END', '',
].join('\n');
/** Methane, flat, as a V2000 molfile. */
const FLAT = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';

describe('a pasted RXN file whose species are 3-D', () => {
  const run = async (flatten: (m: string) => Promise<{ molblock: string; flattened: boolean; failed: boolean }>) => {
    const doc = new Doc();
    const flashes: string[] = [];
    const given: string[] = [];
    const paste = runnable<(t: string, c: { x: number; y: number }) => Promise<boolean>>(fnWhole('async function pasteReaction('), 'pasteReaction', {
      is3D, flatten3D: flatten, flattenPart, pastedReactionNote,
      askStereoGroups: async () => 'renumber', reactionFileGroups,
      isRxn, parseRxn, splitReactionSmiles, countQueries, queryNotes, addMolfile, atomsBox, newArrowSizes, doc, chem: {},
      readMolfile: (mb: string) => { given.push(mb); return readMolfile(mb); },
      sameDrawing: () => ({ left: () => false }),
      flash: (m: string) => flashes.push(m), finishTyping: () => {}, renderer: { useStyle: () => {} },
      editor: { measure: () => plainMeasure(doc), cleanUpReaction: () => {}, placeClear: () => {}, changed: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {},
      moveStructure, keepPasteInsideTold: () => {},
    });
    await paste(`$RXN\n\n      Example\n\n  1  1\n$MOL\n${IN_3D}$MOL\n${FLAT}`, { x: 0, y: 0 });
    return { doc, flashes, given };
  };

  it('is laid out flat by the engine before any of it is read or drawn', async () => {
    // (the fixture is 3-D as the app reads it, and the flat one is not: the test's own reading, not the code's)
    expect(is3D(IN_3D)).toBe(true);
    expect(is3D(FLAT)).toBe(false);
    const flat = IN_3D.replace('  1  2  1  0', '  1  2  1  1');
    const { given, doc } = await run(async (m) => (is3D(m) ? { molblock: flat, flattened: true, failed: false } : { molblock: m, flattened: false, failed: false }));
    // (what was read is the flat structure, with the wedge the engine put on it, and the flat species as it came)
    expect(given).toContain(flat);
    expect(given).not.toContain(IN_3D);
    expect(given).toContain(FLAT);
    expect(doc.atoms.size).toBe(4);
  });

  it('says so when the engine could not lay one out flat, with the rest of what the paste changed', async () => {
    const { flashes } = await run(async (m) => ({ molblock: m, flattened: false, failed: is3D(m) }));
    expect(flashes.join(' ')).toContain(flattenPart(1));
    // (one message, not one of its own: it is said with everything else the paste did)
    expect(flashes.length).toBe(1);
    expect(flashes[0]).toMatch(/^Pasted the reaction; /);
  });
});

describe("a descriptor's name and the structure's stereo groups", () => {
  const ethanol = (): { doc: Doc; atoms: Set<number> } => {
    const doc = new Doc();
    let a = 0, b = 0, c = 0, d = 0;
    doc.edit('Draw', () => {
      a = doc.addAtom(0, 0, 6).id;
      b = doc.addAtom(14.4, 0, 6).id;
      c = doc.addAtom(28.8, 0, 8).id;
      d = doc.addAtom(14.4, 14.4, 7).id;
      doc.addBond(a, b, 1);
      doc.addBond(b, c, 1, 'wedge');
      doc.addBond(b, d, 1);
    });
    return { doc, atoms: new Set([a, b, c, d]) };
  };

  it('is worked out again when the structure is made racemic, so the name no longer says one enantiomer', () => {
    const { doc, atoms } = ethanol();
    const m = plainMeasure(doc);
    const before = descriptorSig(doc, atoms, m, [], true);
    doc.edit('And1', () => doc.updateAtom([...atoms][1], { enhStereo: { type: 'and', group: 1 } }));
    expect(doc.atoms.get([...atoms][1])?.enhStereo?.type).toBe('and');
    expect(descriptorSig(doc, atoms, plainMeasure(doc), [], true)).not.toBe(before);
    // (and the masses alone, which say nothing of it, are not worked out again for it)
    expect(descriptorSig(doc, atoms, plainMeasure(doc), [], false)).toBe(descriptorSig(doc, atoms, m, [], false));
  });

  it('leaves a name saved before the groups were part of the signature as it is', () => {
    const { doc, atoms } = ethanol();
    const m = plainMeasure(doc);
    const older = descriptorSig(doc, atoms, m, [], true, false, false, true, true);
    const now = descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['name'], sig: older } as never, atoms, m, []);
    expect(now.current).toBe(true);
    // (and it carries the signature as it is now, so it is not asked about again)
    expect(now.sig).toBe(descriptorSig(doc, atoms, m, [], true));
  });
});

describe('Check Balance with nothing readable on one side', () => {
  it('says why, and calls a polymer a structure rather than one unit of it', () => {
    const b = fn('async function checkStepBalance(');
    expect(b).toContain("const called = (r: StepSpecies) => (r.name && !(r.noCount && r.name === r.formula) ? r.name : 'a structure');");
    // (the reason beside each message, and only the species of the side it is about)
    expect(b).toContain("flash(`None of the ${what} could be read as a compound.${why(unreadAs((role) => role === 'Starting material' || role === 'Reagent'))}`");
    expect(b).toContain("flash(`None of the products could be read as a compound.${why(unreadAs((role) => role === 'Product'))}`");
    expect(b).not.toContain("flash('None of the products could be read as a compound.'");
  });
});
