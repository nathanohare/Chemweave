// @vitest-environment jsdom
//
// What the sweep of the main program and the desktop found (coordinators #2589). src/main.ts is too large to
// run in a test, so what it does is read from the file itself, as the other guards on it are; what the fixes
// put in modules of their own is run. No chemistry from the code under test: the structures are written here.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { structureRemover } from '../src/chem/move-structure';
import { repeatGroupOf } from '../src/chem/polymer';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };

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
    expect(b).toContain(': reactionSmiles({ reactants: part(\'Starting material\'), agents: part(\'Reagent\'), products: part(\'Product\') }, shared);');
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

  it('is what the Assistant and the live link take out, brackets and all', () => {
    for (const head of ['async function applyAssistantAction(', '  insert: async (cdxml, replace, who, notes = []) => {']) {
      const b = fn(head);
      expect(b, head).toContain('structureRemover(doc)(');
      expect(b, head).not.toMatch(/for \(const id of (atoms|old)\) doc\.removeAtom\(id\);/);
    }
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
    // (the species are read with the polymers told apart, and such a species is said to be unread)
    expect(b).toContain('await stepSpecies(got, false, false, false, true)');
    expect(b).toContain("r.polymer ? `${r.name || 'a structure'} (it has a repeat group with no count)`");
    expect(b).toContain('const counts = (r: StepSpecies) => !!r.formula && !r.polymer;');
  });
});

describe('the automatic name of a racemate', () => {
  it('is worked out from what the structure is looked up by, which says its stereo groups', () => {
    const b = fn('async function descriptorName(');
    expect(b).toContain('await nameOf(nameKey(r), ex.molblock)');
    // (and the name is kept and looked for under that same key, in the panel as in the descriptors)
    expect(main).toContain('const nameKey = (r: LookedUp): string => lookupOf(r) || r.smiles;');
    expect(main).toContain('nameStates.get(nameKey(r))');
    expect(main).toContain('void nameForPanel(nameKey(r), exports[i].molblock);');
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
