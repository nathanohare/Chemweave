// @vitest-environment jsdom
//
// Labels, charges and reaction files read as written, and commands that wait for the chemistry
// engine working on what was picked for them.

import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { splitCharge } from '../src/chem/species';
import { parseRxn, rxnBlock } from '../src/chem/reaction-io';
import { toMolfile } from '../src/chem/molfile';
import { readRxnFile } from '../src/io/chem-formats';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange, readScheme, type Scope } from '../src/chem/scheme-arrange';
import { selectedGroup } from '../src/chem/group-smiles';
import { plainText } from '../src/richtext';
import { freshGroups } from '../src/editor/groups';
import { putOrbital } from '../src/chem/orbitals';
import { atomNumbers, readMapping } from '../src/morph/numbers';
import { ENERGY_DEFAULTS, ENERGY_PRESETS, energyPreviewTransform, type EnergyData } from '../src/design/energy';
import { splitPasteLine } from '../src/ui/energy-dialog';
import { RichInput } from '../src/ui/rich-input';
import { rGroupGrid } from '../src/ui/rgroup-grid';

beforeAll(() => {
  // (a canvas that draws nothing)
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
/** A function of the app's main file, from its first line to its closing brace ('' when it has none by that name). */
const mainBody = (start: string, end = '\n}\n'): string => { const at = main.indexOf(start); return at < 0 ? '' : main.slice(at, main.indexOf(end, at) + end.length); };
const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};
const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const sameDrawing = () => ({ left: () => false });
const SAME_SELECTION = mainBody('function sameSelection(');

describe('a metal label with its methylidene in brackets', () => {
  it('counts CH2 as two bonds to the metal, with the brackets and without', () => {
    // A methylidene is an X2 ligand (Green, J. Organomet. Chem. 1995, 500, 127): Pd(II)
    const lone = (label: string) => { const doc = new Doc(); return countElectrons(doc, doc.edit('p', () => doc.addAtom(0, 0, 46, { label }).id))[0]; };
    expect(['PdCH2', 'Pd(CH2)'].map((l) => [lone(l).x, lone(l).oxidation])).toEqual([[2, 2], [2, 2]]);
    // a methyl in brackets is one X, and so is each CH2 of a ring closed on the metal's two ends
    expect(lone('Pd(CH3)').oxidation).toBe(1);
  });
});

describe('an ion typed with its count as a subscript', () => {
  it('reads the subscript as a count of atoms and only what follows as the charge', () => {
    // H3+ is trihydrogen(1+), O2− dioxide(1−) (superoxide), Hg2(2+) dimercury(2+): IUPAC,
    // Nomenclature of Inorganic Chemistry (2005), IR-5.3.2.2 and IR-5.3.3.2
    expect(splitCharge('H₃+')).toEqual({ body: 'H3', charge: 1 });
    expect(splitCharge('O₂−')).toEqual({ body: 'O2', charge: -1 });
    expect(splitCharge('Hg₂2+')).toEqual({ body: 'Hg2', charge: 2 });
    // typed plain, one element's digits are its charge, as before
    expect(splitCharge('Fe3+')).toEqual({ body: 'Fe', charge: 3 });
  });
});

describe('an RXN file with more molecules than its counts line names', () => {
  const mol = (z: number) => { const d = new Doc(); d.edit('a', () => d.addAtom(0, 0, z)); return toMolfile(d, d.atoms.keys()).molblock; };
  const file = (counts: string) => rxnBlock({ reactants: [mol(6)], products: [mol(8)], agents: [mol(7)] }).replace('  1  1  1', counts);
  it('takes them as agents when the agent count is missing, and is not read when it says there are fewer', () => {
    expect(parseRxn(file('  1  1'))!.agents.length).toBe(1);
    expect(readRxnFile(file('  1  1'))!.mols.map((m) => m.role)).toEqual(['reactant', 'product', 'agent']);
    expect([parseRxn(file('  1  1  0')), readRxnFile(file('  1  1  0'))]).toEqual([null, null]);
    // the next reaction of an RD file is not part of this one
    const two = file('  1  1  1') + '$RFMT\n' + file('  1  1  1');
    expect(parseRxn(two)!.agents.length).toBe(1);
    expect(readRxnFile(two)!.mols.length).toBe(3);
  });
});

describe('Arrange Scheme with a hidden reaction arrow', () => {
  it('leaves the hidden arrow where it is and out of the scheme', () => {
    const doc = new Doc();
    const arrow = (x: number, hidden?: boolean) => doc.addArrow({ tail: { x, y: 0 }, head: { x: x + 56, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, ...(hidden ? { hidden } : {}) }).id;
    const hid = doc.edit('build', () => {
      for (let i = 0; i < 3; i++) { const a = doc.addAtom(i * 80 - 6, 0), b = doc.addAtom(i * 80 + 6, 0); doc.addBond(a.id, b.id); }
      arrow(12);
      return arrow(92, true);
    });
    const was = JSON.stringify(doc.arrows.get(hid));
    const all: Scope = noSel(), m = plainMeasure(doc);
    expect(readScheme(doc, m, all).links.map((l) => l.arrow?.id)).not.toContain(hid);
    const plan = planArrange(doc, m, all, { kind: 'down' });
    if (plan) applyArrange(doc, m, plan);
    expect(JSON.stringify(doc.arrows.get(hid))).toBe(was);
  });
});

describe('commands that wait for the chemistry engine', () => {
  /** An ethyl on a longer chain, its two end carbons picked. */
  const chain = () => {
    const doc = new Doc();
    const ids = doc.edit('chain', () => { const a = [0, 12, 24, 36].map((x) => doc.addAtom(x, 0).id); for (let i = 1; i < 4; i++) doc.addBond(a[i - 1], a[i]); return a; });
    return { doc, ids };
  };

  it('Contract Label does not name a group picked while the names were looked up', async () => {
    const { doc, ids } = chain();
    const said: string[] = [], editor = { sel: { ...noSel(), atoms: new Set(ids.slice(2)) }, contractLabel: vi.fn(() => null) };
    const contract = runnable<() => Promise<void>>(SAME_SELECTION + mainBody('async function contractLabel('), 'contractLabel', {
      doc, editor, selectedGroup, groupStereoLoss: () => null, repeatLoss: () => null, sameDrawing, flash: (m: string) => said.push(m), ask: async () => ({ name: 'Et' }),
      builtInNamesFor: async () => { editor.sel.atoms = new Set(ids.slice(1)); return ['Et']; },
    });
    await contract();
    expect(editor.contractLabel).not.toHaveBeenCalled();
    expect(said.join()).toMatch(/selection changed/);
  });

  it('Expand Label leaves a label retyped while its structure was made', async () => {
    const doc = new Doc();
    const id = doc.edit('a', () => doc.addAtom(0, 0, 6, { label: 'Ph' }).id);
    const said: string[] = [], editor = { sel: noSel(), expandableLabels: () => [{ id, template: false, smiles: 'c1ccccc1' }], expandLabels: vi.fn(() => 1), selectThese: () => {} };
    const expand = runnable<() => Promise<void>>(`${mainBody('const CHANGED_MEANWHILE', ';\n')}${mainBody('async function expandLabel(')}`, 'expandLabel', {
      doc, editor, sameDrawing, selectedSpecies: () => [], flash: (m: string) => said.push(m), WHY: {}, expandSmiles: () => '', engineDownText: () => '', notExpanded: () => '',
      chem: { ready: true, smilesToMol: async () => { doc.edit('Type', () => doc.updateAtom(id, { label: 'Me' })); return 'mol'; } },
    });
    await expand();
    expect(editor.expandLabels).not.toHaveBeenCalled();
    expect(said.join()).toMatch(/changed in the meantime/);
  });

  it('Expand Label leaves text retyped while its structure was made', async () => {
    const doc = new Doc();
    const id = doc.edit('t', () => doc.addCaption({ x: 0, y: 0, justify: 'left', runs: [{ text: 'DMAP' }] }).id);
    const addMolfile = vi.fn(() => [] as number[]);
    const expand = runnable<(c: unknown[]) => Promise<number[]>>(`${mainBody('const CHANGED_MEANWHILE', ';\n')}${mainBody('async function expandText(')}`, 'expandText', {
      doc, editor: { measure: () => ({ captionBox: () => ({ x1: 0, y1: 0, x2: 1, y2: 1 }) }), selectThese: () => {}, changed: () => {} }, sameDrawing, plainText, freeLigandFor: () => null, captionSpecies: () => ({}), speciesSmiles: () => '', addMolfile, placeFreeLigand: () => [], flash: () => {}, engineDownText: () => '',
      chem: { ready: true, smilesToMol: async () => { doc.edit('Type', () => doc.updateCaption(id, { runs: [{ text: 'DMAP, then water' }] })); return 'mol'; } },
    });
    expect(await expand([doc.captions.get(id)])).toEqual([]);
    expect(addMolfile).not.toHaveBeenCalled();
    expect(plainText(doc.captions.get(id)!.runs)).toBe('DMAP, then water');
  });

  it('Clean Up Structure, Smart Clean and Clean Up Options leave every structure when the picked one is let go meanwhile', async () => {
    for (const [name, does] of [['cleanUpStructures', 'cleanUp'], ['smartClean', 'smartCleanScheme'], ['cleanUpChoices', 'cleanUpChoices']]) {
      const said: string[] = [], work = vi.fn(() => (does === 'cleanUpChoices' ? { frags: [], options: [] } : false));
      const editor = { sel: { ...noSel(), atoms: new Set([1]) }, structuresLocked: false, schemeInContext: () => true, [does]: work };
      const run = runnable<() => Promise<void>>(SAME_SELECTION + mainBody(`async function ${name}(`), name, {
        doc: new Doc(), editor, sameDrawing, finishTyping: () => {}, smartIsCycle: () => false, flash: (m: string) => said.push(m),
        engineLayouts: async () => { editor.sel = noSel(); return []; },
      });
      await run();
      expect(work, name).not.toHaveBeenCalled();
      expect(said.join(), name).toMatch(/selection changed/);
    }
  });
});

describe('a paste into a text box after a drawing the browser would not put on the clipboard', () => {
  const g = globalThis as unknown as { ClipboardItem?: unknown };
  const realClip = (navigator as unknown as { clipboard?: unknown }).clipboard, realItem = g.ClipboardItem;
  afterEach(async () => {
    (await import('../src/io/clipboard')).forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
    document.body.replaceChildren();
  });
  it('leaves the older text on the clipboard out of plain boxes, rich boxes and grids, and says why', async () => {
    const clip = await import('../src/io/clipboard');
    g.ClipboardItem = class { static supports() { return false; } };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { throw new Error('NotAllowedError'); } } });
    const d = new Doc();
    d.edit('Draw', () => { d.addBond(d.addAtom(0, 0).id, d.addAtom(12, 0).id); });
    await clip.copyDrawing(d, null);
    const said: string[] = [];
    // the window's own handler, as the app sets it up
    let onPaste: (e: Event) => void = () => {};
    runnable(mainBody("window.addEventListener('paste', (e) => {", '\n});\n'), '0', {
      window: { addEventListener: (_: string, f: (e: Event) => void) => { onPaste = f; } }, pasteTarget: () => 'none', isTyping: () => true, siActive: () => false, sheetActive: () => false, docActive: () => false,
      fieldPasteNeedsText: () => false, nativeClipboard: false, copyWasRefused: clip.copyWasRefused, modalWindowOpen: () => false, fileViewOpen: () => false, keyNotForPage: () => false, floatingWindowInUse: () => null, pasteStaysInWindow: () => false, flash: (m: string) => said.push(m), NO_TEXT_IN_DRAWING: (clip as { NO_TEXT_IN_DRAWING?: string }).NO_TEXT_IN_DRAWING,
    });
    document.body.addEventListener('paste', onPaste);
    const paste = (el: Element, text: string) => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { types: ['text/plain'], getData: (t: string) => (t === 'text/plain' ? text : '') } });
      el.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    };
    const plain = document.createElement('input'), rich = new RichInput(), grid = rGroupGrid(['R'], [{ values: ['Me'] }]);
    document.body.append(plain, rich.el, grid.el);
    paste(plain, 'older');
    paste(rich.el, 'older');
    paste(grid.el.querySelector('td.rg-val input')!, 'Et\nPr');
    expect(rich.el.textContent).toBe('');
    expect(grid.read()).toEqual([{ values: ['Me'] }]);
    // comment boxes and sheet notes, which keep their own keys and pastes from the page
    const { threadCard } = await import('../src/ui/comment-cards');
    const none = () => {};
    for (const isRich of [true, false]) {
      const card = threadCard({ id: 1, author: 'Researcher', date: '', text: '' }, { active: true, editing: true, rich: isRich, actions: { focus: none, edit: none, remove: none, reply: none, removeReply: none, resolve: none } as unknown as Parameters<typeof threadCard>[1]['actions'] });
      document.body.append(card);
      const box = card.querySelector('.cmt-input')!;
      paste(box, 'older');
      expect(box.textContent).toBe('');
    }
    expect(said).toEqual(Array(5).fill('There is no text to paste: the drawing copied last has none.'));
    document.body.removeEventListener('paste', onPaste);
  });
});

describe('the Energy Diagram window', () => {
  it('splits pasted rows at semicolons, as a CSV file with decimal commas has them', () => {
    expect(splitPasteLine('TS;0,1')).toEqual(['TS', '0,1']);
    expect(splitPasteLine('1,2-diol;-12,5;TS2;8')).toEqual(['1,2-diol', '-12,5', 'TS2', '8']);
    // a name with a semicolon and no energy beside it stays whole
    expect(splitPasteLine('A; then B')).toEqual(['A; then B']);
  });

  it('fits its preview to the structure drawn, not to another with as many atoms', () => {
    const withBond = (dx: number, dy: number): EnergyData => {
      const t = new Doc();
      t.edit('d', () => { t.addBond(t.addAtom(0, 0).id, t.addAtom(dx, dy).id); });
      const e: EnergyData = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS.find((p) => p.id === 'one-step')!.data, w: 200, h: 120 };
      return { ...e, paths: [{ ...e.paths[0], points: e.paths[0].points.map((q, i) => (i === 1 ? { ...q, drawn: t.contents() } : q)) }] };
    };
    const flat = energyPreviewTransform(withBond(14, 0), 400, 300).box;
    expect(energyPreviewTransform(withBond(0, 140), 400, 300).box).not.toEqual(flat);
  });
});

describe('orbitals pasted from two groups that used the same number', () => {
  it('get a number each, so they are not read as one orbital when they are grouped', () => {
    const doc = new Doc();
    const at = (x: number, grp: number) => putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 30 }, { x, y: 0 }, undefined, grp);
    let a: number[] = [], b: number[] = [];
    doc.edit('Orbitals', () => {
      a = at(0, 7); b = at(80, 8);
      for (const id of [...a, ...b]) doc.updateShape(id, { orb: { ...doc.shapes.get(id)!.orb!, id: 1 } });
    });
    doc.edit('Paste', () => freshGroups(doc, { ...noSel(), shapes: new Set([...a, ...b]) }));
    const ids = (list: number[]) => new Set(list.map((id) => doc.shapes.get(id)!.orb!.id));
    expect(ids(a).size).toBe(1);
    expect([...ids(b)]).not.toEqual([...ids(a)]);
  });
});

describe('a mapping file that slides a bond onto itself', () => {
  it('is refused, naming the bond, whichever way round its atoms are written', () => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => { const p = doc.addAtom(0, 0).id, q = doc.addAtom(14, 0).id; doc.addBond(p, q); return [p, q]; });
    const [p, q] = ids.map((id) => atomNumbers(doc).get(id)!);
    expect(() => readMapping(doc, JSON.stringify({ slides: [[`${p}-${q}`, `${q}-${p}`]] }), 1)).toThrow(`slides bond ${p}-${q} onto itself`);
  });
});
