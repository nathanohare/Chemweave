// @vitest-environment jsdom
// Structure chemistry lows: ligand charges, hapto ligands, N2 and O2 labels, salts under one label.
//
// Sources. Oxalate C2O4 2− is PubChem CID 71081 and catecholate C6H4O2 2− CID 5460998, each with a − on
// two oxygens; BINOL is C20H14O2 (CID 11762) and 2,2′-bipyridine C10H8N2 (CID 1474). salen's dianion is
// its two phenols less a proton each. Diazomethane is CH2N2, written CH2=N⁺=N⁻ (IUPAC Blue Book
// 2013, P-61.4: diazo compounds, R2C=N2), with no hydrogen on nitrogen.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { structures } from '../src/cli/ops';
import { compoundLabels } from '../src/chem/scheme-layout';
import { countElectrons } from '../src/chem/electrons';
import { labelClashes, partsKey, pastedLabelClashes, saltParts, structureKeys } from '../src/chem/compound-numbers';
import { expandLigand } from '../src/chem/expand';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { selectedGroup } from '../src/chem/group-smiles';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { atomWarnings } from '../src/chem/warnings';
import { looksLikeId } from '../src/editor/tied-look';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';
import { captionIgnores } from '../src/warnings/drawing';
import { Doc, type BondDisplay } from '../src/model';
import { plainText } from '../src/richtext';
import { ACS_1996 } from '../src/style';

const formula = async (d: Doc) => (await structures(d)).map((s) => s.error ?? s.formula).join(' ');
const charges = (d: Doc) => [...d.atoms.values()].filter((a) => a.charge).map((a) => [a.z, a.charge]);

/** A ligand's label with this charge, drawn out, on iron or on its own. */
function drawnOut(label: string, charge: number, metal: boolean): Doc {
  const d = new Doc();
  d.edit('x', () => {
    const l = d.addAtom(100, 100, 6, { label, charge });
    if (metal) d.addBond(d.addAtom(80, 100, 26).id, l.id);
    expandLigand(d, l.id);
  });
  return d;
}

describe('Expand Label on a ligand with a charge of two or more', () => {
  it('puts one negative charge on each donor that can take it, on a metal and on its own', async () => {
    const two = [[8, -1], [8, -1]];
    // (formulas: oxalate CID 71081, catecholate CID 5460998; BINOL CID 11762 and salen's two phenols, less a proton from each)
    for (const [label, free, onFe] of [
      ['salen', 'C16H14N2O2 2−', 'C16H14FeN2O2 2−'],
      ['BINOL', 'C20H12O2 2−', 'C20H12FeO2 2−'],
      ['cat', 'C6H4O2 2−', 'C6H4FeO2 2−'],
      ['ox', 'C2O4 2−', 'C2FeO4 2−'],
    ]) {
      for (const metal of [false, true]) {
        const d = drawnOut(label, -2, metal);
        expect(charges(d), label).toEqual(two);
        expect(await formula(d), label).toBe(metal ? onFe : free);
      }
    }
  });
  it('puts one positive charge on each donor on a metal, and leaves one charge as it was', async () => {
    // (2,2′-bipyridine, C10H8N2: PubChem CID 1474)
    const d = drawnOut('bpy', 2, true);
    expect(charges(d)).toEqual([[7, 1], [7, 1]]);
    expect(await formula(d)).toBe('C10H8FeN2 2+');
    expect(charges(drawnOut('salen', -1, true))).toEqual([[8, -1]]);
    expect(charges(drawnOut('bpy', 1, true))).toEqual([[7, 1]]);
    // (more than its donors can take: all on one atom, as before)
    expect(charges(drawnOut('acac', -2, true))).toEqual([[8, -2]]);
    // (a ligand whose donors aren't all neutral keeps its hydrogens, so its charge stays on one atom)
    expect(charges(drawnOut('salen', 2, true))).toHaveLength(1);
  });
});

describe('Expand Label on a ligand bonded by its middle', () => {
  const onIron = (label: string, display: BondDisplay, fromMetal: boolean) => {
    const d = new Doc();
    const m = d.edit('x', () => {
      const m = d.addAtom(80, 100, 26, { grp: 5 }), l = d.addAtom(94.4, 100, 6, { label, color: '#ff0000', grp: 5 });
      d.addBond(fromMetal ? m.id : l.id, fromMetal ? l.id : m.id, 1, display, { color: '#0000ff' });
      expandLigand(d, l.id);
      return m.id;
    });
    return { d, m, lines: (d.adj.get(m) ?? []).map((id) => d.bonds.get(id)!) };
  };
  it('keeps the group, the color and the wedge of its bond', () => {
    for (const label of ['Cp', 'Cp*', 'C6H6']) for (const [display, fromMetal] of [['wedge', true], ['hashWedge', false], ['solid', true]] as const) {
      const { d, m, lines } = onIron(label, display, fromMetal);
      expect([...d.atoms.values()].every((a) => a.grp === 5), label).toBe(true);
      expect([...d.atoms.values()].every((a) => a.id === m || a.color === '#ff0000'), label).toBe(true);
      expect(lines.map((b) => [b.color, b.display, b.a1 === m]), label).toEqual([['#0000ff', display, fromMetal]]);
      expect(d.atoms.get(lines[0].a1 === m ? lines[0].a2 : lines[0].a1)!.multi, label).toBeDefined();
    }
  });
  it('gives COD\'s two bonds the color and no wedge, which can\'t say which way each goes', () => {
    const { d, lines } = onIron('cod', 'wedge', true);
    expect(lines.map((b) => [b.color, b.display])).toEqual([['#0000ff', 'solid'], ['#0000ff', 'solid']]);
    expect([...d.atoms.values()].every((a) => a.grp === 5)).toBe(true);
  });
});

/** x–label (–, =) carbon, the label with this charge. */
function between(x: number, label: string, order: number, charge = 0, display: BondDisplay = 'solid'): { d: Doc; l: number } {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  const l = d.edit('d', () => {
    const m = d.addAtom(100, 100, x), n = d.addAtom(114.4, 100, 7, { label, charge });
    d.addBond(n.id, m.id, 1, display);
    d.addBond(n.id, d.addAtom(128.8, 100).id, order);
    return n.id;
  });
  return { d, l };
}

describe('N2 between a metal and a double-bonded carbon', () => {
  it('is a diazoalkane giving its lone pair, in the drawing and in every file', async () => {
    // (diazomethane, CH2N2, on nickel: PubChem CID 9550; IUPAC Blue Book 2013, P-61.4)
    for (const display of ['solid', 'dative', 'wedge'] as const) {
      const { d, l } = between(28, 'N2', 2, 0, display);
      expect(await formula(d), display).toBe('CH2N2Ni');
      expect(atomWarnings(d, d.atoms.get(l)!).join()).toContain('diazoalkane');
      const back = readCdxml(writeCdxml(d)).doc;
      expect([await formula(back), [...back.atoms.values()].filter((a) => a.label).map((a) => a.label)]).toEqual(['CH2N2Ni', ['N2']]);
      for (const [f, text] of Object.entries({ ket: writeKetFile(d).text, mrv: writeMrvFile(d).text, cml: writeCmlFile(d).text, sdf: writeSdfFile(d).text })) {
        expect(await formula(sceneToDoc(readScene(f as 'ket', text)!, ACS_1996, null, { fromFile: true }).doc), f).toBe('CH2N2Ni');
      }
      const a = d.atoms.get(l)!;
      expect(labelTip('N2', labelTipBonds(d, a), undefined, labelTipJoins(d, a))!.formula, display).toBe('N2');
    }
  }, 60000);
  it('counts as two electrons to the metal, on a single bond as on a dative one', () => {
    // (a lone pair is an L ligand of two electrons, and a metal(0) counts its group's electrons: the covalent bond
    // classification, J. Organomet. Chem. 1995, 500, 127. Ni 10, Fe 8 and W 6, and 2)
    for (const [z, count] of [[28, 12], [26, 10], [74, 8]] as const) for (const display of ['solid', 'dative', 'wedge'] as const) {
      const { d } = between(z, 'N2', 2, 0, display);
      const m = [...d.atoms.values()].find((a) => a.z === z)!;
      const [c] = countElectrons(d, m.id);
      expect([c.electrons, c.ligands.map((l) => l.type)], `${z} ${display}`).toEqual([count, ['L']]);
    }
  });
  it('takes no hydrogen on aluminum, gallium or indium either', async () => {
    // (diazomethane, CH2N2, PubChem CID 9550, and the metal with its three methyls, C3H9M: their sum)
    for (const [z, sum] of [[13, 'C4H11AlN2'], [31, 'C4H11GaN2'], [49, 'C4H11InN2']] as const) for (const display of ['solid', 'dative', 'wedge'] as const) {
      const { d, l } = between(z, 'N2', 2, 0, display);
      const m = [...d.atoms.values()].find((a) => a.z === z)!;
      d.edit('me', () => { for (const [x, y] of [[85.6, 100], [100, 85.6], [100, 114.4]]) d.addBond(m.id, d.addAtom(x, y).id); });
      expect(await formula(d), `${z} ${display}`).toBe(sum);
      expect(atomWarnings(d, d.atoms.get(l)!).join()).toContain('diazoalkane');
      expect(await formula(readCdxml(writeCdxml(d)).doc), `${z} ${display}`).toBe(sum);
      for (const [f, text] of Object.entries({ ket: writeKetFile(d).text, mrv: writeMrvFile(d).text, cml: writeCmlFile(d).text, sdf: writeSdfFile(d).text })) {
        expect(await formula(sceneToDoc(readScene(f as 'ket', text)!, ACS_1996, null, { fromFile: true }).doc), `${z} ${display} ${f}`).toBe(sum);
      }
    }
  }, 60000);
  it('is one only with a carbon, whatever element a file keeps with the label', async () => {
    const { d, l } = between(28, 'N2', 2);
    const c = [...d.atoms.values()].find((a) => a.id !== l && a.z === 6)!;
    for (const z of [15, 6]) {
      d.edit('l', () => d.updateAtom(c.id, { label: 'PPh3', z }));
      expect(atomWarnings(d, d.atoms.get(l)!).join()).not.toContain('diazoalkane');
    }
  });
  it('is not contracted with its metal into a group, whose SMILES can\'t keep the lone pair', () => {
    const { d, l } = between(28, 'N2', 2);
    d.edit('m', () => d.addBond(d.addAtom(85.6, 100).id, [...d.atoms.values()].find((a) => a.z === 28)!.id));
    const [ni, c] = [28, 6].map((z) => [...d.atoms.values()].find((a) => a.z === z && a.id !== l && a.x >= 100)!.id);
    expect(selectedGroup(d, [ni, l, c])).toHaveProperty('error');
    // (diazomethane, C=[N+]=[N-], from its end N: PubChem CID 9550)
    expect(selectedGroup(d, [l, c])).toMatchObject({ smiles: '[N-]=[N+]=C' });
  });
  it('leaves a diazenido, an azine and N2 on a metal alone as they were', async () => {
    // (the atoms of Ni–N=N–CH3 and Ni–N≡N: IUPAC Blue Book 2013, P-68.3.1.3.2 for the azo group)
    expect(await formula(between(28, 'N2', 1).d)).toBe('CH3N2Ni');
    const { d, l } = between(28, 'N2', 1);
    expect(atomWarnings(d, d.atoms.get(l)!)).toEqual([]);
    const alone = new Doc();
    alone.edit('d', () => { alone.addBond(alone.addAtom(0, 0, 28).id, alone.addAtom(14.4, 0, 7, { label: 'N2' }).id); });
    expect(await formula(alone)).toBe('N2Ni');
  });
});

describe('a charged N2 or O2 label between two atoms', () => {
  it('has a warning that the charge can\'t be placed', () => {
    const says = (x: number, label: string, order: number, charge = 0) => { const { d, l } = between(x, label, order, charge); return atomWarnings(d, d.atoms.get(l)!).join(' '); };
    for (const t of [says(28, 'N2', 1, 1), says(28, 'O2', 1, -1), says(6, 'N2', 1, 1), says(28, 'N2', 2, 1), says(28, 'N2+', 1), says(28, 'O22-', 1)]) expect(t).toContain('can\'t be placed');
    expect(says(28, 'O2', 1)).toBe('');
  });
  it('has it with a dative bond to the metal too', () => {
    const { d, l } = between(28, 'N2', 2, 1, 'dative');
    expect(atomWarnings(d, d.atoms.get(l)!).join()).toContain('can\'t be placed');
    const plain = between(28, 'N2', 2, 0, 'dative');
    expect(atomWarnings(plain.d, plain.d.atoms.get(plain.l)!).join()).not.toContain('can\'t be placed');
  });
});

/** A grouped salt of these two elements, cation first or anion first, with label `text` under both. */
function salts(list: { cation: number; anion: number; anionFirst?: boolean; text: string; alone?: boolean; anionOnly?: boolean }[], oneGroup = false): Doc {
  const d = new Doc();
  d.edit('salts', () => list.forEach(({ cation, anion, anionFirst, text, alone, anionOnly }, i) => {
    const x = i * 200, at = (z: number, dx: number, charge: number) => d.addAtom(x + dx, 0, z, { charge, ...(alone ? {} : { grp: oneGroup ? 1 : i + 1 }) });
    if (alone) at(anionOnly ? anion : cation, 0, anionOnly ? -1 : 1);
    else if (anionFirst) { at(anion, 0, -1); at(cation, 20, 1); } else { at(cation, 0, 1); at(anion, 20, -1); }
    d.addCaption({ x: x - 3, y: 18, runs: [{ text }], justify: 'left' });
  }));
  return d;
}

describe('one label under salts', () => {
  // (a stand-in for the engine: a structure's key is its molfile below the header, with no coordinates)
  const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(4).join('\n').replace(/-?\d+\.\d+/g, '').replace(/ +/g, ' ') })) });
  /** The label check of the app (main.ts), run on a drawing: the number of labels it warns about. */
  async function warned(doc: Doc, unread?: string): Promise<number> {
    const engine: typeof analyze = async (mols) => { const { results } = await analyze(mols); return { results: results.map((r, i) => (unread && mols[i].molblock.includes(` ${unread} `) ? { smiles: '' } : r)) }; };
    const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function checkLabels(');
    const body = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const deps = { doc, captionIgnores, editor: { measure: () => plainMeasure(doc) }, refreshChemMarks: () => {}, schemeItems, compoundLabels, chem: { ready: true }, plainText, labelClashes, partsKey, saltParts, updateWarnings: () => {}, scheduleLabelCheck: () => {},
      structureKeys: (ids: Iterable<number>) => structureKeys(doc, [...new Set([...ids].map((id) => [...doc.fragmentOf(id)].sort().join()))].map((k) => new Set(k.split(',').map(Number))), engine) };
    return new Function(...Object.keys(deps), `let labelCheckedAt = -1, labelWarnVersion = 0, labelWarnings = new Map(); ${body}; return checkLabels().then(() => labelWarnings.size);`)(...Object.values(deps)) as Promise<number>;
  }
  it('is no clash for one salt with its ions the other way round, and is one for two salts of one cation', async () => {
    expect(await warned(salts([{ cation: 11, anion: 17, text: '1' }, { cation: 11, anion: 17, anionFirst: true, text: '1' }]))).toBe(0);
    expect(await warned(salts([{ cation: 11, anion: 17, text: '1' }, { cation: 11, anion: 35, text: '1' }]))).toBe(2);
    // (the cation drawn alone under the salt's label)
    expect(await warned(salts([{ cation: 11, anion: 17, text: '1' }, { cation: 11, anion: 17, text: '1', alone: true }]))).toBe(0);
    // (but its cation alone and its anion alone are two structures)
    expect(await warned(salts([{ cation: 11, anion: 17, text: '1' }, { cation: 11, anion: 17, text: '1', alone: true }, { cation: 11, anion: 17, text: '1', alone: true, anionOnly: true }]))).toBe(3);
  });
  it('tells apart the salts of a scheme grouped as one figure', async () => {
    const scheme = (a: string, b: string) => salts([{ cation: 11, anion: 17, text: a }, { cation: 19, anion: 35, text: b }], true);
    expect(await warned(scheme('1', '1'))).toBe(2);
    expect(await warned(scheme('1', '2'))).toBe(0);
    const here = salts([{ cation: 11, anion: 17, text: '1' }]), figure = scheme('1', '2');
    expect(await pastedLabelClashes(here, figure, plainMeasure(here), plainMeasure(figure), analyze)).toEqual([]);
  });
  it('compares the ions that can be read when one can\'t', async () => {
    expect(await warned(salts([{ cation: 11, anion: 17, text: '1' }, { cation: 19, anion: 35, text: '1' }]), 'Br')).toBe(2);
  });
  it('is compared by whole salts in a pasted drawing too', async () => {
    const here = salts([{ cation: 11, anion: 17, text: '1' }]);
    const paste = (d: Doc) => pastedLabelClashes(here, d, plainMeasure(here), plainMeasure(d), analyze);
    expect(await paste(salts([{ cation: 11, anion: 17, anionFirst: true, text: '1' }]))).toEqual([]);
    expect(await paste(salts([{ cation: 11, anion: 35, text: '1' }]))).toEqual(['1']);
  });
});

describe('the structures under one label', () => {
  const says = (...keys: string[]) => [...labelClashes(keys.map((key, i) => ({ caption: i + 1, text: '1', key }))).values()][0];
  it('are counted with an ion drawn alone as one with its salt', () => {
    const [na, k, cl, nacl] = [['[Na+]'], ['[K+]'], ['[Cl-]'], ['[Na+]', '[Cl-]']].map((ions) => partsKey(new Map(ions.map((x, i) => [i, x])), ions.map((_, i) => [i]))!);
    expect(says(na, k, nacl)).toContain('2 different');
    expect(says(na, cl, nacl)).toContain('2 different');
    expect(says(na, k, cl)).toContain('3 different');
    expect(says(na, nacl)).toBeUndefined();
  });
  it('are one salt with its ions grouped or joined by an ionic bond', () => {
    const joined = partsKey(new Map([[1, '[Cl-].[Na+]']]), [[1]])!, grouped = partsKey(new Map([[1, '[Na+]'], [2, '[Cl-]']]), [[1], [2]])!;
    expect(joined).toBe(grouped);
    expect(says('[Na+]', joined)).toBeUndefined();
  });
  it('are a metal complex and its free ligand, though its SMILES gives the ligand as a piece', () => {
    // (no source needed: SMILES of made-up drawings, to tell pieces with a charge from those without, not values)
    const alone = (s: string) => partsKey(new Map([[1, s]]), [[1]])!;
    for (const [ligand, complex] of [['C=C', 'C=C.[Fe]'], ['C=C', 'C=C.[Cl-].[Cl-].[Pt+2]'], ['c1ccccc1', '[Cr].c1ccccc1'], ['C1CCOC1', '[Mg+2].[Cl-].[Cl-].C1CCOC1'], ['c1cc[cH-]c1', '[Fe+2].c1cc[cH-]c1.c1cc[cH-]c1']])
      expect(says(alone(ligand), alone(complex)), complex).toContain('2 different');
    expect(says(alone('[K+]'), alone('[C-]#N.[K+]'))).toBeUndefined();
    for (const salt of ['[Na+].c1cc[cH-]c1', '[CH2-]CCC.[Li+]']) expect(partsKey(new Map(salt.split('.').map((s, i) => [i, s])), salt.split('.').map((_, i) => [i])), salt).toBe(alone(salt));
    expect(says(alone('[Mg+2]'), alone('[Cl-].[Cl-].[Mg+2]'))).toBeUndefined();
  });
});

describe('Split Hapto Bond', () => {
  it('draws each wedge from the end the hapto bond\'s was narrow at', () => {
    for (const reversed of [false, true]) {
      const d = new Doc();
      const m = d.edit('x', () => {
        const ring = Array.from({ length: 5 }, (_, i) => d.addAtom(100 + 12 * Math.cos(i * 1.2566), 100 + 12 * Math.sin(i * 1.2566)).id);
        ring.forEach((id, i) => d.addBond(id, ring[(i + 1) % 5], i % 2 ? 2 : 1));
        const metal = d.addAtom(100, 140, 26).id;
        bondHapto(d, metal, ring);
        const b = [...d.bonds.values()].find((x) => haptoEnd(d, x))!, c = haptoEnd(d, b)!.id;
        d.updateBond(b.id, { display: 'wedge', a1: reversed ? c : metal, a2: reversed ? metal : c });
        splitHapto(d, b.id);
        return metal;
      });
      const lines = [...d.bonds.values()].filter((b) => b.a1 === m || b.a2 === m);
      expect(lines.map((b) => [b.display, b.a1 === m])).toEqual(Array(5).fill(['wedge', !reversed]));
    }
  });
});

describe('text beside a structure', () => {
  it('is no compound ID when it is a small formula', () => {
    for (const t of ['NF3', 'CF4', 'CD4', 'CI4', 'UF6']) expect(looksLikeId(t), t).toBe(false);
    for (const t of ['F2', 'SF2', 'S4', 'TS2', 'PI3', '12a']) expect(looksLikeId(t), t).toBe(true);
  });
});
