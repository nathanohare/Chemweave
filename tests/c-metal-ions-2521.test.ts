// @vitest-environment jsdom

// Superoxide, peroxide, disulfide and the like on a metal, coordinators #2521 (what #1918 left). One describe for each line of
// changes/c-metal-ions-2521.md, in its order. The ions and their charges: IUPAC Red Book 2005, table IX (superoxide O2−, peroxide
// O2 2−, ozonide O3−, disulfide S2 2−, diselenide Se2 2−, acetylide C2 2−).

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import * as tips from '../src/chem/label-tip';
import { labelPieces } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { labelCharge } from '../src/label-charge';
import { Doc } from '../src/model';

const IRON = 26, ALUMINUM = 13;
/** Each ion as people type it, and with its charge beside its atoms. */
const SUPEROXIDE = [['O2⁻', 0], ['[O2]−', 0], ['[O2]⁻', 0], ['O2', -1], ['[O2]', -1]] as const;
const PEROXIDE = [['O2²⁻', 0], ['O22−', 0], ['[O2]2−', 0], ['[O2]²⁻', 0], ['O2⁻⁻', 0], ['O2', -2]] as const;
const OZONIDE = [['O3⁻', 0], ['O3−', 0], ['[O3]−', 0], ['O3', -1]] as const;
const DISULFIDE = [['S2²⁻', 0], ['S22−', 0], ['[S2]2−', 0], ['S2', -2]] as const;

/** A label on a metal, by a plain line or an arrow from it. */
function onMetal(label: string, charge = 0, metal = IRON, arrow = false) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, charge }), b = doc.addBond(a.id, doc.addAtom(-14, 0, metal).id)!;
    if (arrow) doc.updateBond(b.id, { display: 'dative' });
    return a.id;
  });
  return { doc, id, metal: [...doc.atoms.values()].find((a) => a.id !== id)!.id };
}
const read = async (doc: Doc) => { const [s] = await structures(doc) as unknown as { formula: string; smiles: string | null }[]; return { smiles: s.smiles, formula: s.formula }; };
const again = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;

interface Mol { get_molblock(): string }
let RDKit: { get_mol(text: string): Mol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

describe('ions of two or more atoms of one element on a metal', () => {
  it('have all their atoms, their charge and no hydrogens, also after a ChemDraw file', async () => {
    for (const [forms, formula] of [[SUPEROXIDE, 'FeO2−'], [PEROXIDE, 'FeO2 2−'], [OZONIDE, 'FeO3−'], [DISULFIDE, 'FeS2 2−'], [[['S2⁻', 0], ['S2', -1]], 'FeS2−'], [[['Se2²⁻', 0], ['Se2', -2]], 'FeSe2 2−'], [[['S5²⁻', 0], ['S5', -2]], 'FeS5 2−'], [[['C2²⁻', 0], ['C2', -2]], 'C2Fe 2−'], [[['N2²⁻', 0], ['N2', -2]], 'FeN2 2−']] as [readonly (readonly [string, number])[], string][]) {
      const same = (await read(onMetal(forms[0][0], forms[0][1]).doc)).smiles;
      expect(same, forms[0][0]).toBeTruthy();
      for (const [label, charge] of forms) {
        const { doc, id } = onMetal(label, charge), name = `${label} ${charge}`;
        expect(await read(doc), name).toEqual({ smiles: same, formula });
        expect(await read(again(doc)), name).toEqual({ smiles: same, formula });
        expect(atomWarnings(doc, doc.atoms.get(id)!), name).toEqual([]);
      }
    }
  });
  it('are read along an arrow, and on aluminum', async () => {
    for (const forms of [SUPEROXIDE, PEROXIDE, DISULFIDE]) for (const [metal, arrow] of [[IRON, true], [ALUMINUM, false], [ALUMINUM, true]] as const) {
      const same = await read(onMetal(forms[0][0], 0, metal, arrow).doc);
      expect(same.smiles, forms[0][0]).toMatch(/[OS]\]?(?:\[[OS]-?\])|\[[OS]-\]\[[OS]/);
      for (const [label, charge] of forms) {
        const { doc } = onMetal(label, charge, metal, arrow);
        expect(await read(doc), `${label} ${charge}`).toEqual(same);
        expect(await read(again(doc)), `${label} ${charge}`).toEqual(same);
      }
    }
  });
  it('leave the oxide, the sulfide and the azide as they were', async () => {
    // no source needed: O2− and S2− on the line are the ions of one atom, here as everywhere
    expect((await read(onMetal('O2−').doc)).formula).toBe('FeO 2−');
    expect((await read(onMetal('S2−').doc)).formula).toBe('FeS 2−');
    expect((await read(onMetal('N3−').doc)).formula).toBe('FeN3−');
    // (and an O2 with no charge)
    expect((await read(onMetal('O2').doc)).formula).toBe('FeO2');
  });
});

describe('Expand Label for such an ion', () => {
  it('draws the same structure', async () => {
    for (const [label, charge] of [...SUPEROXIDE, ...PEROXIDE, ...OZONIDE, ...DISULFIDE]) {
      const { doc, id } = onMetal(label, charge), before = await read(doc), smiles = oneBondSmiles(doc, doc.atoms.get(id)!);
      expect(smiles, label).toBeTruthy();
      const block = RDKit.get_mol(expandSmiles(doc, id, smiles!))!.get_molblock();
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, block));
      expect([...doc.atoms.values()].some((a) => a.label && a.label !== 'O' && a.label !== 'S'), label).toBe(false);
      expect((await read(doc)).formula, `${label} ${charge}`).toBe(before.formula);
    }
  });
});

describe('Electron Count with such an ion', () => {
  it('is the same however its charge is given', () => {
    const count = (label: string, charge: number) => { const { doc, metal } = onMetal(label, charge); return countElectrons(doc, metal).map((c) => ({ l: c.l, x: c.x, charge: c.charge, state: c.oxidation })); };
    // a peroxide or disulfide gives a pair, L; superoxide shares an electron, X (Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [label, charge] of [...PEROXIDE, ...DISULFIDE]) expect(count(label, charge), `${label} ${charge}`).toEqual([{ l: 1, x: 0, charge: -2, state: 0 }]);
    for (const [label, charge] of [...SUPEROXIDE, ...OZONIDE]) expect(count(label, charge), `${label} ${charge}`).toEqual([{ l: 0, x: 1, charge: -1, state: 0 }]);
  });
});

describe('the tooltip of such an ion', () => {
  it('shows it without added hydrogens', () => {
    const text = (tips as unknown as { labelTipText?: (doc: Doc, a: unknown) => { label: string; charge: number } }).labelTipText;
    for (const [forms, formula] of [[SUPEROXIDE, 'O2−'], [PEROXIDE, 'O2 2−'], [DISULFIDE, 'S2 2−']] as const) for (const [label, charge] of forms) {
      const { doc, id } = onMetal(label, charge), a = doc.atoms.get(id)!, t = text?.(doc, a) ?? { label, charge };
      expect(tips.labelTip(t.label, tips.labelTipBonds(doc, a), undefined, tips.labelTipJoins(doc, a), t.charge)?.formula, `${label} ${charge}`).toBe(formula);
    }
  });
});

describe('an oxide or sulfide ion on a metal', () => {
  it('is the same after a ChemDraw file, and with its charge beside it', async () => {
    for (const [label, el] of [['O2−', 'O'], ['S2−', 'S'], ['Se2−', 'Se']]) {
      const { doc } = onMetal(label), want = await read(doc);
      expect(want.smiles, label).toBeTruthy();
      expect(await read(again(doc)), label).toEqual(want);
      expect(await read(onMetal(el, -2).doc), label).toEqual(want);
    }
  });
});

describe('O3−', () => {
  it('is ozonide with one charge', () => {
    expect(labelCharge('O3−')).toBe(-1);
    expect(labelCharge('O3-')).toBe(-1);
    expect(labelPieces('O3−', undefined).map((p) => [p.text, !!p.sub, !!p.sup])).toEqual([['O', false, false], ['3', true, false], ['−', false, true]]);
  });
});

describe('a count before a raised minus', () => {
  it('is drawn lowered where it counts atoms', () => {
    const drawn = (label: string) => labelPieces(label, undefined).map((p) => (p.sub ? '_' : p.sup ? '^' : '') + p.text).join('');
    // no source needed: the digit is drawn as it is read
    expect(['O2⁻', 'S2⁻', 'N2⁻', 'Fe3⁺', 'O2−', 'S2²⁻'].map(drawn)).toEqual(['O_2^−', 'S_2^−', 'N_2^−', 'Fe^3+', 'O^2−', 'S_2^2−']);
  });
});
