// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { buildVariant } from '../src/chem/markush';
import { bracketsAround } from '../src/objects';
import { textRuns } from '../src/chem/arrow-text';
import { expandWithMolblock, inPlaceSmiles, labelSmiles, oneBondSmiles } from '../src/chem/expand';
import { labelTip } from '../src/chem/label-tip';
import { drawnOutMolfile, smilesMolfile, speciesMolfiles, v3000Molfile } from '../src/chem/molfile';
import { expandNumbered, finiteStructure, leftUnitsProblem, repeatCount, repeatGroups } from '../src/chem/polymer';
import { isReactionSmiles, splitReactionSmiles } from '../src/chem/reaction-io';
import { allSpecies, readSpecies } from '../src/chem/species';
import { drawingMolfileToKeep, readMolfile } from '../src/io/chem-formats';
import { drawingSmilesWith } from '../src/io/office-options';
import { foundIn, withSalts } from '../src/library/structures';
import { structureMolfile } from '../src/sheet/structure-doc';

describe('Metal labels and text boxes', () => {
  it('keeps the donor direction and the charge on the metal', () => {
    // BIOVIA CTfile Formats (2020), V3000 bond type 9, donor first.
    // Inorganic Chemistry, 5th ed., ch. 9, ammonia as a neutral donor.
    const d = new Doc();
    let id = 0;
    d.edit('Draw', () => { id = d.addAtom(0, 0, 6, { label: 'ZnCl2(NH3)', charge: -1 }).id; });
    const atoms = ['Zn', 'Cl', 'Cl', 'N'].map((sym, i) => ({ sym, x: i, y: i % 2, charge: 0, iso: 0 }));
    const mb = v3000Molfile(['', '', ''], atoms, [
      { a: 0, b: 1, order: 1, stereo: 0 }, { a: 0, b: 2, order: 1, stereo: 0 },
      { a: 3, b: 0, order: 9, stereo: 0 },
    ]);
    d.edit('Expand Label', () => { expandWithMolblock(d, id, mb); });
    const arrow = [...d.bonds.values()].find((b) => b.display === 'dative')!;
    // IUPAC Periodic Table, N and Zn. The charge is part of the test input.
    expect(arrow.order).toBe(1);
    expect(d.atoms.get(arrow.a1)).toMatchObject({ z: 7, charge: 0 });
    expect(d.atoms.get(arrow.a2)).toMatchObject({ z: 30, charge: -1 });
    d.undo();
    expect(d.atoms.get(id)?.label).toBe('ZnCl2(NH3)');
  });

  it('reads metal heads and preserves the donor when a later atom joins the drawing', () => {
    // The Organometallic Chemistry of the Transition Metals, 6th ed., §4.2, phosphines.
    const d = new Doc();
    d.edit('Draw', () => {
      const m = d.addAtom(0, 0, 6, { label: 'PdCl2' });
      d.addBond(m.id, d.addAtom(-20, 0).id);
      d.addBond(m.id, d.addAtom(20, 0).id);
      expect(inPlaceSmiles(d, m)).toContain('[Pd]');
      const label = '(PPh3)AuCH2';
      const a = d.addAtom(60, 0, 6, { label });
      d.addBond(a.id, d.addAtom(80, 0).id, 1, 'solid', { beginAttach: label.indexOf('C') });
      expect(oneBondSmiles(d, a)).toMatch(/->|<-/);
    });
  });

  it('uses the unbridged dicobalt octacarbonyl representation', () => {
    // Chemistry of the Elements, 2nd ed., cobalt carbonyls,
    // unbridged Co2(CO)8 with four terminal carbonyls on each cobalt.
    const g = readSpecies('Co2(CO)8')!.drawn!;
    const metals = g.atoms.flatMap((a, i) => a.z === 27 ? [i] : []);
    expect(metals).toHaveLength(2);
    expect(metals.map((i) => g.bonds.filter((b) => b.order === 9 && b.b === i).length)).toEqual([4, 4]);
    expect(g.bonds.some((b) => metals.includes(b.a) && metals.includes(b.b))).toBe(true);
  });

  it('keeps typed ligands in SMILES, reaction SMILES and Office alt text', async () => {
    // Inorganic Chemistry, 5th ed., ch. 9, neutral nitrogen donors.
    const d = new Doc();
    d.edit('Draw', () => { d.addCaption({ x: 0, y: 0, runs: textRuns('PdCl2(MeCN)2'), justify: 'left', chem: true }); });
    const species = allSpecies(d);
    const copy = smilesMolfile(d, [], species);
    const step = speciesMolfiles(d, new Set(), '', { species, smiles: true });
    const office = await drawingSmilesWith(d, async (mb) => mb);
    // BIOVIA CTfile Formats (2020), coordination bonds. Two MeCN donors in the input.
    for (const mb of [copy.molblock, step.engine.molblock, office!]) {
      expect(readMolfile(mb)?.bonds.filter((b) => b.dative)).toHaveLength(2);
    }
    // RDKit Book, SMILES extensions, dative bonds. The reaction is a parser input.
    const reaction = 'N->[Pd]>>[Pd]<-N';
    expect(isReactionSmiles(reaction)).toBe(true);
    expect(splitReactionSmiles(reaction)).toEqual({ reactants: ['N->[Pd]'], agents: [], products: ['[Pd]<-N'] });
  });

  it('uses the same side-on ligand convention for a preview and Expand Label', () => {
    // The Organometallic Chemistry of the Transition Metals, 6th ed., alkene complexes.
    const d = new Doc();
    d.edit('Draw', () => {
      const a = d.addAtom(0, 0, 6, { label: 'Ni(cod)2' });
      const preview = labelTip(a.label!, [0]);
      expect(preview).not.toBeNull();
      expect(preview!.smiles).not.toMatch(/->|<-/);
      expect(labelSmiles(a, 0)).toContain('.');
    });
  });
});

function chain(label: string, reverse = false) {
  const d = new Doc();
  d.edit('Draw', () => {
    // PubChem CID 7843, butane backbone. Bracket positions and counts are test inputs.
    const a = [0, 20, 40, 60].map((x) => d.addAtom(x, 0));
    for (let i = 1; i < a.length; i++) d.addBond(a[i - 1].id, a[i].id);
    for (const x of reverse ? [40, 20] : [20, 40]) {
      const [l, r] = bracketsAround({ x1: x - 8, y1: -10, x2: x + 8, y2: 10 }, 'square');
      d.addShape(l);
      d.addShape({ ...r, repeat: label });
    }
  });
  return d;
}

describe('Whole molecules and repeat groups', () => {
  it.each([false, true])('expands adjacent groups in either order (%s)', (reverse) => {
    const d = chain('3', reverse);
    const x = expandNumbered(d, d.atoms.keys(), repeatGroups(d))!;
    // CH3–(CH2)3–(CH2)3–CH3 is octane, PubChem CID 356.
    expect(x.left).toEqual([]);
    expect(x.ids).toHaveLength(8);
    expect(x.doc.bonds.size).toBe(7);
    expect(x.doc.fragmentOf(x.ids[0]).size).toBe(8);
    expect(x.ids.filter((id) => x.doc.degree(id) === 1)).toHaveLength(2);
    expect(d.atoms.size).toBe(4);
    expect(drawnOutMolfile(d, d.atoms.keys()).map.filter((id) => id < 0)).toHaveLength(4);
    const variant = buildVariant(d, d.atoms.keys(), [], []);
    // PubChem CID 356, octane. Each path should include both runs of three carbons.
    expect(drawnOutMolfile(variant, variant.atoms.keys()).map).toHaveLength(8);
    expect(readMolfile(drawingMolfileToKeep(d))?.atoms).toHaveLength(8);
  });

  it.each(['0', '2,3', '10-20'])('refuses an invalid multiplier %s', (text) => {
    const d = chain(text);
    const groups = repeatGroups(d);
    expect(repeatCount(text)).toBe(0);
    expect(expandNumbered(d, d.atoms.keys(), groups)).toBeNull();
    expect(leftUnitsProblem(groups, groups, new Set(d.atoms.keys()), true)).toMatch(/positive whole number/);
    expect(finiteStructure(d, d.atoms.keys(), groups)).toBeNull();
    expect(smilesMolfile(d, d.atoms.keys()).repeatProblem).toBeTruthy();
  });

  it('does not identify a polymer by the mass or SMILES of one unit', () => {
    const d = chain('n');
    expect(repeatCount('n')).toBeNull();
    expect(withSalts(d, [{ atoms: [...d.atoms.keys()] }])).toEqual([]);
    expect(foundIn(d, { kind: 'drawing' })).toEqual([]);
    expect(() => drawingMolfileToKeep(d)).toThrow(/repeat group/);
    expect(structureMolfile(d.contents(), d.style).problem).toBeTruthy();
  });
});
