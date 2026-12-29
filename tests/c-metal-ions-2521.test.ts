// @vitest-environment jsdom

// Superoxide, peroxide, disulfide and the like on a metal, coordinators #2521 (what #1918 left). One describe for each line of
// changes/c-metal-ions-2521.md, in its order. The ions and their charges: IUPAC Red Book 2005, table IX (superoxide O2−, peroxide
// O2 2−, disulfide S2 2−, diselenide Se2 2−).

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { expandSmiles, expandWithMolblock, inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import * as tips from '../src/chem/label-tip';
import { selectedGroup } from '../src/chem/group-smiles';
import { NICKNAMES, labelPieces } from '../src/chem/labels';
import { savedMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { LabelTooltip } from '../src/ui/label-tooltip';

const IRON = 26, ALUMINUM = 13;
/** Each ion as people type it, and with its charge beside its atoms. */
const SUPEROXIDE = [['O2⁻', 0], ['[O2]−', 0], ['[O2]⁻', 0], ['O2', -1], ['[O2]', -1], ['O₂−', 0], ['O₂-', 0], ['O₂⁻', 0], ['O2^−', 0], ['O2 −', 0]] as const;
const PEROXIDE = [['O2²⁻', 0], ['O22−', 0], ['[O2]2−', 0], ['[O2]²⁻', 0], ['O2⁻⁻', 0], ['O2', -2], ['O₂²⁻', 0], ['O₂²−', -2], ['O2⁻²', 0], ['O2^2−', 0], ['O2 2−', 0]] as const;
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
    for (const [forms, formula] of [[SUPEROXIDE, 'FeO2−'], [PEROXIDE, 'FeO2 2−'], [DISULFIDE, 'FeS2 2−'], [[['S2⁻', 0], ['S2', -1], ['S₂−', 0]], 'FeS2−'], [[['Se2²⁻', 0], ['Se2', -2]], 'FeSe2 2−'], [[['Se₂−', 0], ['Se2', -1]], 'FeSe2−']] as [readonly (readonly [string, number])[], string][]) {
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
  it('are read so with a hydrogen bond or an ionic contact beside them', async () => {
    for (const display of ['hydrogen', 'ionic'] as const) for (const forms of [SUPEROXIDE, PEROXIDE, DISULFIDE]) {
      const results = await Promise.all(forms.map(async ([label, charge]) => {
        const { doc, id } = onMetal(label, charge);
        doc.edit('Draw', () => { const k = display === 'ionic' ? doc.addAtom(14, 0, 19, { charge: 1 }) : doc.addAtom(14, 0, 8); doc.updateBond(doc.addBond(id, k.id)!.id, { display }); });
        return { ...await read(doc), expands: oneBondSmiles(doc, doc.atoms.get(id)!), inPlace: inPlaceSmiles(doc, doc.atoms.get(id)!) };
      }));
      // no source needed: each as the ion's first spelling, with nothing added
      expect(results[0].smiles, display).toMatch(/\[[OS]-\]\[?[OS]/);
      for (const r of results) expect(r, display).toEqual({ ...results[0], inPlace: null });
    }
  });
  it('keep their pair along a wedged, hashed or wavy line, and at a character the line is set to meet', async () => {
    for (const forms of [SUPEROXIDE, PEROXIDE, DISULFIDE]) for (const [label, charge] of forms) {
      const plain = await read(onMetal(label, charge).doc);
      for (const how of [{ display: 'wedge' }, { display: 'hashWedge' }, { display: 'wavy' }, { beginAttach: 1 }] as const) {
        const { doc } = onMetal(label, charge), name = `${label} ${charge} ${JSON.stringify(how)}`;
        doc.edit('Draw', () => doc.updateBond([...doc.bonds.values()][0].id, how));
        expect(await read(doc), name).toEqual(plain);
        expect(await read(again(doc)), name).toEqual(plain);
      }
    }
  });
  it('stay what they are beside a name of the person\'s own, and S₂₂⁻ is not one', async () => {
    const names = NICKNAMES as Record<string, string>;
    names['O22−'] = 'c1ccccc1';
    // no source needed: the peroxide is no phenyl
    try { expect((await read(onMetal('O2²⁻').doc)).formula).toBe('FeO2 2−'); expect((await read(onMetal('[O2]−').doc)).formula).toBe('FeO2−'); } finally { delete names['O22−']; }
    // no source needed: two lowered numbers, no charge of 2
    expect((await read(onMetal('S₂₂⁻').doc)).formula).not.toBe('FeS2 2−');
  });
  it('are named as typed in a molfile\'s group', () => {
    for (const label of ['O2⁻', '[O2]−', 'S2⁻']) { const { doc } = onMetal(label); expect(savedMolfile(doc, [...doc.atoms.keys()], '').molblock, label).toContain(label); }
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
    for (const [label, charge] of [...SUPEROXIDE, ...PEROXIDE, ...DISULFIDE]) {
      const { doc, id } = onMetal(label, charge), before = await read(doc), smiles = oneBondSmiles(doc, doc.atoms.get(id)!);
      expect(smiles, label).toBeTruthy();
      const block = RDKit.get_mol(expandSmiles(doc, id, smiles!))!.get_molblock();
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, block));
      expect([...doc.atoms.values()].some((a) => a.label && a.label !== 'O' && a.label !== 'S'), label).toBe(false);
      expect((await read(doc)).formula, `${label} ${charge}`).toBe(before.formula);
    }
  });
  it('draws the pair a peroxide or disulfide gives as an arrow, whatever character the line meets', () => {
    for (const [label, charge] of [...PEROXIDE, ...DISULFIDE]) for (const beginAttach of [undefined, 1]) {
      const { doc, id, metal } = onMetal(label, charge);
      doc.edit('Draw', () => doc.updateBond([...doc.bonds.values()][0].id, { beginAttach }));
      const block = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!))!.get_molblock();
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, block));
      expect(doc.adj.get(metal)!.map((b) => doc.bonds.get(b)!.display), `${label} ${charge} ${beginAttach}`).toEqual(['dative']);
    }
  });
});

describe('Electron Count with such an ion', () => {
  it('is the same however its charge is given', () => {
    const count = (label: string, charge: number) => { const { doc, metal } = onMetal(label, charge); return countElectrons(doc, metal).map((c) => ({ l: c.l, x: c.x, charge: c.charge, state: c.oxidation })); };
    // a peroxide or disulfide gives a pair, L; superoxide shares an electron, X (Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [label, charge] of [...PEROXIDE, ...DISULFIDE]) expect(count(label, charge), `${label} ${charge}`).toEqual([{ l: 1, x: 0, charge: -2, state: 0 }]);
    for (const [label, charge] of [...SUPEROXIDE]) expect(count(label, charge), `${label} ${charge}`).toEqual([{ l: 0, x: 1, charge: -1, state: 0 }]);
  });
  it('is the same once Expand Label has drawn it out', () => {
    const state = (doc: Doc, metal: number) => countElectrons(doc, metal).map((c) => ({ charge: c.charge, state: c.oxidation, electrons: c.electrons }));
    // no source needed: the same ion before and after
    for (const [label, charge] of [...SUPEROXIDE, ...PEROXIDE, ...DISULFIDE, ['S2⁻', 0], ['Se₂⁻', 0]] as const) {
      const { doc, id, metal } = onMetal(label, charge), before = state(doc, metal);
      const block = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!))!.get_molblock();
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, block));
      expect(state(doc, metal), `${label} ${charge}`).toEqual(before);
      // no source needed: superoxide has an unpaired electron, and a peroxide none
      expect([...doc.atoms.values()].map((a) => a.radical ?? '').join(''), `${label} ${charge}`).toBe(before[0].charge === -1 ? 'doublet' : '');
    }
  });
  it('is left as typed on a metal whose label says its own charge', () => {
    // no source needed: nothing is drawn, so nothing changes
    const metals = ['Fe2+', 'K3[Fe(CN)5]', '[Co(NH3)5]Cl2', '[Co(NH3)5]2+', 'Cu(MeCN)3PF6', 'K2PtCl3', 'Na[Fe(CO)4]'];
    for (const [label, charge, own] of [...SUPEROXIDE.map(([l, q]) => [l, q, metals[0]] as const), ...metals.map((m) => ['O2⁻', 0, m] as const)]) {
      const { doc, id, metal } = onMetal(label, charge);
      doc.edit('Type', () => doc.updateAtom(metal, { label: own }));
      const asked = expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!), block = RDKit.get_mol(asked)!.get_molblock();
      doc.edit('Expand Label', () => expect(expandWithMolblock(doc, id, block), own).toEqual([]));
      expect([doc.atoms.size, doc.atoms.get(id)?.label], `${label} ${own}`).toEqual([2, label]);
    }
  });
  it('is one lower than with M–O–O⁻ drawn by hand, a peroxide', () => {
    // no source needed: M–O–O–H less its H+ has the metal as it was
    const doc = new Doc();
    const metal = doc.edit('Draw', () => { const m = doc.addAtom(0, 0, IRON), o = doc.addAtom(14, 0, 8); doc.addBond(m.id, o.id); doc.addBond(o.id, doc.addAtom(28, 0, 8, { charge: -1 }).id); return m.id; });
    expect(countElectrons(doc, metal)[0].oxidation).toBe(1);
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
  it('has the label as typed in its heading', async () => {
    vi.useFakeTimers();
    try {
      const tip = new LabelTooltip(async () => null);
      tip.over({ label: 'O2', typed: 'O2⁻', ext: [1], charge: -1, x: 10, y: 10 } as Parameters<LabelTooltip['over']>[0]);
      await vi.advanceTimersByTimeAsync(600);
      expect([...document.querySelectorAll('.label-tip-head b')].map((b) => b.textContent)).toEqual(['O2⁻']);
    } finally { vi.useRealTimers(); }
  });
});

describe('Contract Label for a group with such an ion', () => {
  it('keeps its atoms and charge, or says it can not', () => {
    // no source needed: the group is the ion as typed
    for (const [label, charge, want] of [['O2⁻', 0, '[Fe]O[O-]'], ['[O2]−', 0, '[Fe]O[O-]'], ['O2', -1, '[Fe]O[O-]'], ['S2⁻', 0, '[Fe]S[S-]'], ['O2²⁻', 0, null], ['S2', -2, null]] as const) {
      const { doc, id, metal } = onMetal(label, charge);
      doc.edit('Draw', () => doc.addBond(metal, doc.addAtom(-28, 0, 6).id));
      const got = selectedGroup(doc, [id, metal]);
      if (want) expect(got, `${label} ${charge}`).toMatchObject({ smiles: want });
      else expect((got as { error?: string }).error, `${label} ${charge}`).toMatch(/lone pair/);
    }
  });
});

describe('a count before a raised minus', () => {
  it('is drawn lowered where it counts atoms', () => {
    const drawn = (label: string) => labelPieces(label, undefined).map((p) => (p.sub ? '_' : p.sup ? '^' : '') + p.text).join('');
    // no source needed: the digit is drawn as it is read
    expect(['O2⁻', 'S2⁻', 'N2⁻', 'S3⁻', 'Fe3⁺', 'O2−', 'S2²⁻', 'P3⁻', 'Se2⁻'].map(drawn)).toEqual(['O_2^−', 'S_2^−', 'N_2^−', 'S_3^−', 'Fe^3+', 'O^2−', 'S_2^2−', 'P^3−', 'Se^2−']);
  });
});
