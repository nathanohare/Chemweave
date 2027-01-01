// Draw Next Intermediate: the product's label meets the new bond at the atom that made it.
//
// The reactions are the textbook SN2 of an anionic nucleophile on bromomethane (Clayden, Greeves and
// Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 15: methoxide and bromomethane give
// methoxymethane; cyanide gives acetonitrile; thiophenoxide gives thioanisole; acetate gives methyl
// acetate). Everything else here is about the picture: which letter of the label the bond meets.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { pushArrow, pushPins } from '../src/chem/mechanism';
import { labelBonds, labelSpec, layoutLabel } from '../src/chem/labels';
import { arialWidth } from '../src/text-metrics';
import { structures } from '../src/cli/ops';

const L = 14.4;

/** Bromomethane and a nucleophile drawn as one label, with the two arrows of the SN2 on them. */
function sn2(text: string, z: number, at: 'left' | 'right') {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const nu = doc.addAtom(200 + (at === 'left' ? 0 : 5) * L, 200, z, { charge: -1, label: text }).id;
    const c = doc.addAtom(200 + 2 * L, 200, 6).id;
    const br = doc.addAtom(200 + 3 * L, 200, 35).id;
    return { nu, c, br, cb: doc.addBond(c, br, 1).id };
  });
  const push = (from: { kind: 'atom' | 'bond'; id: number }, to: { kind: 'atom'; id: number }) => {
    const p = pushArrow(doc, plainMeasure(doc), from as never, to as never)!;
    doc.edit('arrow', () => doc.addArrow({
      tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
    }));
  };
  push({ kind: 'atom', id: ids.nu }, { kind: 'atom', id: ids.c });
  push({ kind: 'bond', id: ids.cb }, { kind: 'atom', id: ids.br });
  const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
  return { out, nu: ids.nu };
}

/** The label's text nearest the atom's bond, as it is drawn: the letters the bond meets. */
function atTheBond(doc: Doc, id: number): string {
  const a = doc.atoms.get(id)!;
  const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id), true, false)!;
  const lay = layoutLabel(spec, labelBonds(doc, a), doc.style.labelSize, (t, s) => arialWidth(t, s));
  const to = doc.neighbors(id)[0];
  const runs = [...lay.runs].sort((p, q) => p.dx - q.dx);
  return (to.x > a.x ? runs[runs.length - 1] : runs[0]).text;
}

describe('the label of a nucleophile bonded by Draw Next Intermediate', () => {
  for (const [text, z, joins, smiles] of [
    ['MeO', 8, 'O', 'COC'], ['AcO', 8, 'O', 'COC(C)=O'], ['PhS', 16, 'S', 'CSc1ccccc1'],
    ['NC', 6, 'C', 'CC#N'], ['HO', 8, 'O', 'CO'], ['Me3SiO', 8, 'O', 'CO[Si](C)(C)C'],
  ] as const) {
    it(`is written from the atom that made the bond: ${text}`, async () => {
      for (const at of ['left', 'right'] as const) {
        const { out, nu } = sn2(text, z, at);
        expect((await structures(out)).map((x) => x.smiles).sort(), `${text} ${at}`).toEqual([smiles, '[Br-]'].sort());
        expect(out.atoms.get(nu)!.label!.startsWith(joins), `${text} ${at}`).toBe(true);
        expect(atTheBond(out, nu), `${text} ${at}`).toBe(joins);
      }
    });
  }

  it('is left as it was where it already starts at that atom', () => {
    for (const [text, z] of [['OMe', 8], ['SPh', 16], ['CN', 6], ['OH', 8]] as const) {
      const { out, nu } = sn2(text, z, 'left');
      expect(out.atoms.get(nu)!.label, text).toBe(text);
    }
  });
});

describe('labelFromJoiningAtom', () => {
  it('writes a label from its joining atom, hydrogens with the atom they are written on', async () => {
    const { labelFromJoiningAtom } = await import('../src/chem/labels');
    expect(labelFromJoiningAtom('MeO', 8)).toBe('OMe');
    expect(labelFromJoiningAtom('H3CO', 8)).toBe('OCH3');
    expect(labelFromJoiningAtom('BocHN', 7)).toBe('NHBoc');
    expect(labelFromJoiningAtom('MeO2C', 6)).toBe('CO2Me');
    expect(labelFromJoiningAtom('HO', 8)).toBe('OH');
  });

  it('gives nothing where the label starts at that atom, or cannot be reordered with certainty', async () => {
    const { labelFromJoiningAtom } = await import('../src/chem/labels');
    // (already written from it)
    expect(labelFromJoiningAtom('OMe', 8)).toBe(null);
    expect(labelFromJoiningAtom('Ph', 6)).toBe(null);
    expect(labelFromJoiningAtom('NH2', 7)).toBe(null);
    // (text that is not a formula, brackets, hyphens, or a charge written in)
    expect(labelFromJoiningAtom('(MeO)2P', 15)).toBe(null);
    expect(labelFromJoiningAtom('t-BuO', 8)).toBe(null);
    expect(labelFromJoiningAtom('Aryl', 6)).toBe(null);
    expect(labelFromJoiningAtom('MeO−', 8)).toBe(null);
  });
});
