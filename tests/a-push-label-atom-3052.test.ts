// @vitest-environment jsdom
//
// A nucleophile typed as a label is joined by the atom with its charge in Draw Next Intermediate, wherever the charge is: typed in the label (CH3O−) or put on
// its atom with Increase or Decrease Charge. And its label is never written as one of other elements (SiPr for iPrS).

import { expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { elementNumber } from '../src/chem/elements';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes, type PushReading } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';

/** An SN2 on bromomethane: what the label's side becomes, and what the arrows' reading says. */
async function sn2(label: string, charge = 0): Promise<{ smiles?: string; label?: string | null; reading: PushReading }> {
  const doc = new Doc(), L = doc.style.bondLength, z = elementNumber(/^(?:Cl|[COSN])/.exec(label)?.[0] ?? 'C')!;
  const [nu, c, br] = doc.edit('build', () => {
    const ids = [doc.addAtom(100, 100, z, { label, charge }).id, doc.addAtom(100 + 2 * L, 100, 6).id, doc.addAtom(100 + 3 * L, 100, 35).id];
    doc.addBond(ids[1], ids[2], 1);
    return ids;
  });
  const m = plainMeasure(doc);
  for (const [from, to] of [[{ kind: 'atom', id: nu }, { kind: 'atom', id: c }], [{ kind: 'bond', id: doc.bondBetween(c, br)!.id }, { kind: 'atom', id: br }]] as [PushEnd, PushEnd][]) {
    const p = pushArrow(doc, m, from, to)!;
    doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
  }
  const reading = readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, reading);
  const smiles = out ? (await structures(out)).map((x) => x.smiles).filter((x) => x !== '[Br-]').join('.') : undefined;
  return { smiles, label: out?.atoms.get(nu)!.label, reading };
}

// (alkoxides and thiolates give ethers and sulfides with an alkyl halide, and an amide ion an amine: Clayden, Organic Chemistry, 2nd ed., chapters 15 and 17)
const ETHERS: [label: string, product: string][] = [
  ['CH3O', 'COC'], ['CH3CH2O', 'CCOC'], ['CH3S', 'CSC'], ['CH3CH2S', 'CCSC'], ['C2H5O', 'CCOC'], ['CH3NH', 'CNC'], ['MeO', 'COC'], ['H3CO', 'COC'],
  ['iPrS', 'CSC(C)C'], ['nPrS', 'CCCSC'], ['nBuS', 'CCCCSC'], ['tBuS', 'CSC(C)(C)C'], ['PhS', 'CSc1ccccc1'], ['iPrO', 'COC(C)C'],
];

it('joins an anion by the same atom with its charge on the atom as with it typed in the label', async () => {
  for (const [label, product] of ETHERS) for (const typed of [false, true]) {
    const { smiles, reading } = await sn2(typed ? `${label}−` : label, typed ? 0 : -1);
    expect(smiles, `${label} ${typed}`).toBe(product);
    expect(reading.issues.map((i) => i.text), `${label} ${typed}`).toEqual([]);
  }
});

it('writes the label from the atom with the new bond, and never as another element', async () => {
  for (const [label, after] of [['CH3O', 'OCH3'], ['CH3S', 'SCH3'], ['MeO', 'OMe'], ['tBuS', 'StBu'], ['iPrS', 'iPrS'], ['nPrS', 'nPrS'], ['nBuS', 'nBuS']]) {
    expect((await sn2(label, -1)).label, label).toBe(after);
    expect((await sn2(`${label}−`)).label, label).toBe(after);
  }
});

it('draws nothing, and says why, for a name that is read letter by letter', async () => {
  const { smiles, reading } = await sn2('DBU');
  expect(smiles).toBeUndefined();
  expect(reading.issues.map((i) => i.text).join()).toContain('“DBU”');
});
