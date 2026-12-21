// @vitest-environment jsdom
// Batch #1425, review round: findings of the PR's reviewers and the outside cross-check, each
// shown failing on the PR's code before its fix.
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { tokenize } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { selectedGroup } from '../src/chem/group-smiles';
import { toMolfile } from '../src/chem/molfile';
import { checkRead } from '../src/recognise/check';
import { addReadAt, readPlaced } from '../src/recognise/to-drawing';
import type { ReadGraph } from '../src/recognise/molscribe';
import { ask } from '../src/ui/ask';
import { NameDialog } from '../src/ui/name-dialog';

// jsdom has no showModal
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
const tick = () => new Promise((r) => setTimeout(r, 0));
const enter = (el: HTMLElement, shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('de49b1-1425 review: COD after an organic group in a metal label', () => {
  it('reads COD as cyclooctadiene on the metal, and NBD after Me as norbornadiene', () => {
    // PubChem, (1,5-cyclooctadiene)dimethylplatinum(II): C10H18Pt (Pt, two CH3 and C8H12).
    expect(labelTip('PtMe2COD', [0])?.formula).toBe('C10H18Pt');
    for (const label of ['RhMeCOD', 'IrPhCOD']) expect(tokenize(label).map((t) => t.text), label).toContain('COD');
    // (norbornadiene, NBD, is bicyclo[2.2.1]hepta-2,5-diene, a hydrocarbon: no N, B or D in it)
    expect(tokenize('MeNBD').map((t) => t.text)).toEqual(['Me', 'NBD']);
    // (with no metal in the label, PhCOD stays the formula the batch asked for)
    expect(tokenize('PhCOD').map((t) => t.text)).toEqual(['Ph', 'C', 'O', 'D']);
  });
});

describe('de49b1-1425 review: a charge written after a metal with its phosphines first', () => {
  it('keeps the count and charge on the metal, not in the ligands\' count', () => {
    // PubChem, triphenylphosphine C18H15P: two of them on Pd, C36H30P2Pd, with the charge written.
    expect(labelTip('(PPh3)2Pd+', [0])?.formula).toBe('C36H30P2Pd+');
    // (the 2 after Pd is read as it is on the metal-first spelling, never as 22 ligands)
    const lead = labelTip('(PPh3)2Pd2+', [0])?.formula;
    expect(lead).toBe(labelTip('Pd2(PPh3)2+', [0])?.formula);
    expect(lead).toMatch(/^C36H30P2/);
  });
});

describe('de49b1-1425 review: the label tooltip\'s picture of a Lewis acid', () => {
  it('draws a line to an atom with no lone pair to give as an ordinary bond', () => {
    // BF3 and AlCl3 accept a lone pair (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
    // section 6.7.2, boron trihalides as Lewis acids): B and Al give none.
    expect(labelTip('BF3', [0])?.smiles).not.toContain('<-');
    expect(labelTip('AlCl3', [0])?.smiles).not.toContain('<-');
    expect(labelTip('PPh3', [0])?.smiles).toContain('*<-');
  });
});

describe('de49b1-1425 review: Contract with a ligand label on a metal', () => {
  const metalWith = (z: number, label: string) => {
    const d = new Doc();
    let m = 0, l = 0;
    d.edit('Draw', () => { m = d.addAtom(0, 0, z).id; l = d.addAtom(20, 0, 6, { label }).id; d.addBond(m, l); });
    return { d, ids: [m, l] };
  };
  it('contracts a group whose label sets its own hydrogens, and refuses one whose hydrogens would change', () => {
    // Ammine and diethyl ether are neutral L ligands that keep all their hydrogens (Inorganic
    // Chemistry, 5th ed., section 13.3.1, Table 13.1): NH3 written in brackets keeps its three.
    const nh3 = metalWith(78, 'NH3');
    const got = selectedGroup(nh3.d, nh3.ids);
    expect(got).not.toHaveProperty('error');
    expect((got as { smiles: string }).smiles).toContain('[NH3]');
    const ether = metalWith(78, 'OEt2');
    expect(selectedGroup(ether.d, ether.ids)).not.toHaveProperty('error');
    // (ethylenediamine's N keeps two H: a plain line would leave it one, so the group is refused)
    const en = metalWith(78, 'en');
    expect(selectedGroup(en.d, en.ids)).toHaveProperty('error');
  });
});

// OpenSMILES specification 3.9.1, tetrahedral chirality: looking from the first neighbor, the
// others run counterclockwise for @. The fixture's depth: a wedge toward the viewer, a hash away.
function reading(smiles: string, symbols: string[], coords: [number, number][], stereo: [number, number, number][]): ReadGraph {
  const n = symbols.length;
  const edges = symbols.map(() => new Array(n).fill(0));
  for (let i = 1; i < n; i++) { edges[0][i] = 1; edges[i][0] = 1; }
  for (const [from, to, t] of stereo) { edges[from][to] = t; edges[to][from] = t === 5 ? 6 : 5; }
  return { smiles, symbols, coords, edges, atomScores: symbols.map(() => 1), confidence: 1 };
}

describe('de49b1-1425 review: wedge sense at a centre with two stereo bonds', () => {
  it('leaves a centre with a wedge and a hash unchecked rather than calling it reversed', () => {
    // Centre at the origin; F, Cl, Br and I at 0, 45, 90 and 135 degrees on the page (y down). F
    // wedged toward the viewer and Br hashed away: looking from F, Cl, Br and I run clockwise in
    // 3-D, @@ (worked by hand from the vectors).
    const c45 = Math.SQRT1_2;
    const g = reading('F[C@@](Cl)(Br)I', ['[C@@]', 'F', 'Cl', 'Br', 'I'], [[0, 0], [1, 0], [c45, c45], [0, 1], [-c45, c45]], [[0, 1, 5], [0, 3, 6]]);
    g.smiles = '[C@@](F)(Cl)(Br)I';
    expect(readPlaced(g).problems.join(' ')).not.toMatch(/opposite way/);
  });
});

describe('de49b1-1425 review: the lost-stereocenter line in Structure from Picture', () => {
  const g: ReadGraph = {
    smiles: 'F[C@H](Cl)Br', symbols: ['F', '[C@H]', 'Cl', 'Br'], coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
    edges: [[0, 1, 0, 0], [1, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]], atomScores: [1, 1, 1, 1], confidence: 1,
  };
  it('is not added when the engine could not read the drawing, or when the reader already said so', async () => {
    const d = new Doc();
    d.edit('Read', () => { addReadAt(d, g, g.coords); });
    const block = toMolfile(d, d.atoms.keys()).molblock;
    const ai = await checkRead({ kind: 'smiles', smiles: 'F[C@@H](Cl)Br', note: '', ms: 0 }, d.style, { smilesToMol: async () => block, molToSmiles: async () => '' });
    expect(ai.problems.join(' ')).toMatch(/can't read it as drawn/);
    expect(ai.problems.join(' ')).not.toMatch(/could not be confirmed/);
    const pic = await checkRead({ kind: 'graph', graph: g, w: 100, h: 100, ms: 0 } as never, d.style, { smilesToMol: async () => null, molToSmiles: async () => 'FC(Cl)Br' });
    expect(pic.problems.join(' ')).toMatch(/without a wedge/);
    expect(pic.problems.join(' ')).not.toMatch(/could not be confirmed/);
  });
});

describe('de49b1-1425 review: Enter in the Name or SMILES boxes', () => {
  it('sends a one-line box, a pasted line break at its end included, and starts a line with Shift+Enter', async () => {
    // (ethanol, CCO: PubChem CID 702)
    const got = ask('From Name or SMILES', [{ name: 'text', label: 'Name, SMILES, CAS RN, or molfile', value: '', type: 'textarea', growRows: true, enterSubmits: true }]);
    const ta = document.querySelector<HTMLTextAreaElement>('dialog.ask textarea')!;
    ta.value = 'CCO\n';
    expect(enter(ta, true)).toBe(false);
    ta.value = 'C\nC';
    expect(enter(ta)).toBe(false);
    ta.value = 'CCO\n';
    expect(enter(ta)).toBe(true);
    expect(await got).toEqual({ text: 'CCO\n' }); // (ethanol, PubChem CID 702, as typed)
  });

  it('sends Structure from Name or SMILES after a pasted line break at the end', async () => {
    const convert = vi.fn(async (_text: string, _closed: () => boolean) => null);
    new NameDialog(convert, () => false).open();
    const input = document.querySelector<HTMLTextAreaElement>('dialog.name-dialog textarea')!;
    input.value = 'caffeine\n';
    expect(enter(input)).toBe(true);
    await tick();
    expect(convert).toHaveBeenCalledWith('caffeine', expect.any(Function));
  });
});
