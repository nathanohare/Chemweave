// @vitest-environment jsdom

// Electron Count of half-sandwich labels and nitrosyls (coordinators #2291, #2309). One describe for each line of
// changes/c-electrons-2291.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
const count = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).map((c) => [c.oxidation, c.electrons]); };
/** Metals `z` in a row, all on the N of one nitrosyl drawn N=O or typed `label`. */
function nitrosyl(z: number, metals: number, label?: string) {
  const doc = new Doc(), ids: number[] = [];
  doc.edit('Draw', () => {
    const n = doc.addAtom(0, 40, 7, label ? { label } : {}).id;
    if (!label) doc.addBond(n, doc.addAtom(0, 60, 8).id, 2);
    for (let i = 0; i < metals; i++) { ids.push(doc.addAtom(i * 30, 0, z).id); doc.addBond(ids[i], n, 1); }
  });
  return { doc, ids, counts: countElectrons(doc, ids[0]) };
}

describe('a complex typed with its ring or chelate first', () => {
  it('is counted', () => {
    // The 18-electron CpMn(CO)3, CpFe(CO)2I, CpNi(NO), CpCo(C2H4)2 and Cp*Ir(CO)2, the 12-electron CpTiCl3 and the 16-electron
    // square planar (cod)PdCl2 and (dppe)PdCl2: Hartwig, Organotransition Metal Chemistry, 2010, chapters 1 to 3. NO is LX here,
    // so the nickel of CpNi(NO) is shown as 2+
    for (const [label, ox, electrons] of [['CpMn(CO)3', 1, 18], ['CpFe(CO)2I', 2, 18], ['CpNi(NO)', 2, 18], ['CpCo(C2H4)2', 1, 18], ['Cp*Ir(CO)2', 1, 18], ['CpTiCl3', 4, 12], ['(cod)PdCl2', 2, 16], ['(dppe)PdCl2', 2, 16], ['[CpRu(MeCN)3]PF6', 2, 18]] as const) expect(count(label), label).toEqual([[ox, electrons]]);
  });
  it('is joined to a structure by its metal, and keeps its ethylenes', async () => {
    // no source needed: a methyl on CpFe(CO)2 is on the iron, as on Fe(Cp)(CO)2, and CpCo(C2H4)2 is Co, C5H5 and two C2H4
    const methyl = async (label: string) => { const { doc, id } = typed(label); doc.edit('Draw', () => doc.addBond(id, doc.addAtom(20, 0, 6).id, 1)); return ((await structures(doc) as unknown as { smiles: string }[])[0]).smiles; };
    expect(await methyl('CpFe(CO)2')).toBe(await methyl('Fe(Cp)(CO)2'));
    expect(await methyl('CpFe(CO)2')).toContain('[CH3][Fe]');
    const [cobalt] = await structures(typed('CpCo(C2H4)2').doc) as unknown as { formula: string }[];
    expect(cobalt.formula).toBe('C9H13Co');
  });
  it('but not where that would be read wrongly', () => {
    // (a phosphine's PtBu2, a ferrocenyl)
    // Counted by hand: 8 for iron, 5 for Cp, 4 for two CO and 1 for the stannyl, iron(II)
    expect(count('CpFe(CO)2SnPh3')).toEqual([[2, 18]]);
    for (const label of ['CpPtBu2', 'CpNiPr2', 'CpFeC5H4']) expect(count(label).filter(([ox]) => ox !== 0), label).toEqual([]);
    // (a salt with no brackets is counted as one: iron(III), 5 d electrons and 12 from two C5H5−; #2509)
    expect(count('Cp2FePF6')).toEqual([[3, 17]]);
  });
  it('but a ring on anything else is not', () => {
    for (const label of ['CpCOMe', 'CpNMe2', 'IndOMe', 'CpPPh2']) expect(count(label), label).toEqual([]);
  });
});

describe('a nitrosyl drawn N=O on a single bond', () => {
  it('is X, and the count says how to make it linear', () => {
    for (const label of [undefined, 'N=O']) {
      const { doc, ids, counts: [c] } = nitrosyl(27, 1, label), row = c.ligands[0];
      expect([row.type, c.notes.join()], label).toEqual(['X', expect.stringContaining('counted as bent')]);
      doc.edit('Linear', () => doc.updateAtom(ids[0], { ecount: { types: { [`${row.name}|${row.auto}`]: 'LX' } } }));
      const [after] = countElectrons(doc, ids[0]);
      expect(after.electrons - c.electrons).toBe(2);
      expect(after.notes.join()).not.toContain('bent');
    }
  });
});

describe('an N whose O has a group of its own', () => {
  it('is no nitrosyl, and NO still is', () => {
    const note = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id)[0].notes.join(); };
    for (const label of ['PdNOMe', 'PdNOH', 'PdNOCH3', 'PdNOTMS']) expect(note(label), label).toContain("isn't read for its ligands");
    for (const label of ['Co(CO)3NO', 'FeNO(CO)3', 'NiNOCl', 'RuNOH(PPh3)3', 'IrNOPh3P']) expect(note(label), label).toContain('counted as linear');
  });
});

describe('a nitrosyl over four metals', () => {
  it('says which metals it gives no electron', () => {
    for (const label of [undefined, 'NO']) expect(nitrosyl(26, 4, label).counts.map((c) => c.notes.join().includes('and none here')), label).toEqual([false, false, false, true]);
  });
});
