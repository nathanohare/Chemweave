// Structure chemistry, electron counts and the Knowledge Base: one test for each fix (coordinators #1729).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { placedOrders, type Template } from '../src/chem/templates';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { bracketsAround } from '../src/objects';
import { fragmentKey, refitNewman, structureKey } from '../src/design/newman';
import { readFlashPoint, readTemperature } from '../src/chem/bench';
import { ownFlash } from '../src/chem/source-values';
import { constantsRow, tempCell, PHYSICAL_CONSTANTS, type CompoundRecord } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { findRows } from '../src/kb/tables';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const canon = (text: string): string => { const m = RDKit.get_mol(text); const s = m.get_smiles(); m.delete(); return s; };
const saved = (d: Doc) => molfileToSave(d, [...d.atoms.keys()]).molblock;
const reopened = (mol: string) => { const d = new Doc(); d.edit('Open', () => { addMolfile(d, mol, 0, 0); }); return d; };
const count = (d: Doc, m: number) => { const c = countElectrons(d, m)[0]; return [c.oxidation, c.charge, c.electrons]; };

/** A cyclopentadienyl ring held by its middle on Fe²⁺, its first carbon as given. */
function cp(first: { label?: string; charge?: number }): { d: Doc; fe: number } {
  const d = new Doc();
  let fe = 0;
  d.edit('Cp', () => {
    const ids = [0, 1, 2, 3, 4].map((k) => d.addAtom(14 * Math.cos(1.2566 * k), 14 * Math.sin(1.2566 * k), 6, k ? {} : first).id);
    ids.forEach((id, k) => d.addBond(id, ids[(k + 1) % 5], k === 1 || k === 3 ? 2 : 1));
    fe = d.addAtom(0, 40, 26, { charge: 2 }).id;
    bondHapto(d, fe, ids);
  });
  return { d, fe };
}

describe('the electron count', () => {
  // (Fe²⁺ with one Cp⁻: Fe(II), the six electrons of Cp⁻ on d⁶, 12 in all, charge 1+; Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([[{ charge: -1 }], [{ label: 'CH-' }], [{ label: 'CMe−' }]])('reads a minus on a ring carbon of a Cp, drawn or typed: %j', (first) => {
    const { d, fe } = cp(first);
    expect(count(d, fe)).toEqual([2, 1, 12]);
  });

  /** PdCl with O–C(=O)–O held by its middle: its end oxygens as given, and what is bonded to the first. */
  const carbonate = (end: { charge?: number } = {}, group?: number) => {
    const d = new Doc();
    let pd = 0;
    d.edit('Carbonate', () => {
      const a = d.addAtom(-12, 0, 8, end).id, c = d.addAtom(0, 7, 6).id, b = d.addAtom(12, 0, 8, end).id;
      if (group) d.addBond(a, d.addAtom(-24, 7, group).id);
      d.addBond(a, c); d.addBond(c, b); d.addBond(c, d.addAtom(0, 21, 8).id, 2);
      pd = d.addAtom(0, -25, 46).id;
      d.addBond(pd, d.addAtom(0, -40, 17).id);
      bondHapto(d, pd, [a, c, b]);
    });
    return { d, pd };
  };
  const metalOf = (d: Doc) => [...d.atoms.values()].find((a) => a.z === 46)!.id;

  it('gives an η³ carbonate two X', () => {
    // (carbonate is a dianion, CO3²⁻, so X₂; with Cl⁻ X₃: IUPAC Nomenclature of Inorganic Chemistry, 2005, Table IX, and
    // the oxidation state as charge plus X, Green, J. Organomet. Chem. 1995, 500, 127)
    const { d, pd } = carbonate();
    expect(countElectrons(d, pd)[0]).toMatchObject({ oxidation: 3, l: 0, x: 3 });
    const back = reopened(saved(d));
    expect(countElectrons(back, metalOf(back))[0]).toMatchObject({ oxidation: 3, l: 0, x: 3 });
    // (drawn as O⁻ on a neutral Pd, the drawing is a dianion: Pd(I))
    const ions = carbonate({ charge: -1 });
    expect(countElectrons(ions.d, ions.pd)[0]).toMatchObject({ oxidation: 1, charge: -2, l: 0, x: 3 });
    // (a methyl carbonate's or a hydrogencarbonate's is one anion: not read as a carbonate)
    for (const z of [6, 1]) { const { d: e, pd: m } = carbonate({}, z); expect(countElectrons(e, m)[0].ligands.map((r) => r.name), String(z)).not.toContain('η³-carbonate'); }
  });

  it('reads the charge of a label with its metal last', () => {
    for (const [last, first] of [['Cl2Pd-', 'PdCl2-'], ['(Ph3P)2Pd+', 'Pd(PPh3)2+'], ['Br2Ni−', 'NiBr2−']]) {
      const [a, b] = [last, first].map((label) => {
        const d = new Doc();
        let m = 0;
        d.edit('Label', () => { m = d.addAtom(0, 0, 46, { label }).id; d.addBond(m, d.addAtom(14, 0, 6).id); });
        expect(countElectrons(d, m)[0].notes ?? [], label).toEqual([]);
        return count(d, m);
      });
      expect(a, last).toEqual(b);
    }
  });
});

describe('a C=O template placed on a label', () => {
  it('stays a double bond where the label’s other bonds are its later atom’s', () => {
    const d = new Doc();
    let lab = 0;
    d.edit('Label', () => {
      lab = d.addAtom(0, 0, 6, { label: 'CCH2' }).id;
      // (two chlorines on its CH2's carbon: CCl2 with the C=O's carbon beside it)
      for (const y of [10, -10]) d.addBond(lab, d.addAtom(20, y, 17).id, 1, 'solid', { beginAttach: 1 });
    });
    const t = { name: 'C=O', atoms: [[0, 0, 'C'], [0, -1, 'O']], bonds: [[0, 1, 2]], attach: 0 } as unknown as Template;
    expect(placedOrders(d, t, [lab, null])).toEqual([2]);
  });
});

describe('a whole-molecule label on a metal, saved as a MOL file twice', () => {
  // (benzyl alcohol, benzylamine and benzyl mercaptan bind by the lone pair of their O, N or S: Crabtree,
  // The Organometallic Chemistry of the Transition Metals, section 2.2)
  it.each([['PhCH2OH', '[Pt]<-[OH]Cc1ccccc1'], ['PhCH2NH2', '[Pt]<-[NH2]Cc1ccccc1'], ['PhCH2SH', '[Pt]<-[SH]Cc1ccccc1']])('keeps %s on its donor atom', (label, want) => {
    const d = new Doc();
    d.edit('Label', () => { d.addBond(d.addAtom(0, 0, 78).id, d.addAtom(20, 0, 6, { label }).id); });
    const once = saved(d), again = reopened(once);
    expect([...again.atoms.values()].map((a) => a.label)).toContain(label);
    expect(canon(once)).toBe(canon(want));
    expect(canon(saved(again))).toBe(canon(want));
  });
});

describe('a whole-molecule label on aluminum by a drawn dative bond', () => {
  it('gains no hydrogen in the structure that is analyzed', () => {
    const d = new Doc();
    d.edit('Adduct', () => {
      const al = d.addAtom(0, 0, 13).id;
      for (const [x, y] of [[0, 20], [0, -20], [20, 0]]) d.addBond(al, d.addAtom(x, y, 17).id);
      d.addBond(d.addAtom(-20, 0, 6, { label: 'Me2CO' }).id, al, 1, 'dative');
    });
    // no source needed: acetone (Me2CO) and aluminum chloride, as drawn
    expect(canon(toMolfile(d, [...d.atoms.keys()]).molblock)).toBe(canon('CC(C)=O.Cl[Al](Cl)Cl'));
  });
});

describe('a file’s abbreviation whose double bond is E or Z', () => {
  const nick = 'Xkd';
  afterEach(() => { removeNickname(nick); });
  const open = (theirs: string, mine: string) => {
    const d = new Doc();
    addNicknames({ [nick]: theirs });
    d.edit('Label', () => { d.addBond(d.addAtom(0, 0, 17).id, d.addAtom(20, 0, 6, { label: nick }).id); });
    const mol = saved(d);
    addNicknames({ [nick]: mine });
    return { mol, back: reopened(mol) };
  };

  it('is drawn out where the abbreviation here says neither', () => {
    // (with a stereocenter in the abbreviation as well, and without)
    for (const [theirs, mine] of [['[C@@H](F)/C=C/C', '[C@@H](F)C=CC'], ['C/C=C/C', 'CC=CC'], ['C/C=C\\C', 'CC=CC']]) {
      const { mol, back } = open(theirs, mine);
      expect([...back.atoms.values()].some((a) => a.label === nick), theirs).toBe(false);
      expect(canon(saved(back)), theirs).toBe(canon(mol));
    }
  });

  it('stays the label where the two are the same, E or Z said or not', () => {
    for (const s of ['[C@@H](F)/C=C/C', '[C@@H](F)C=CC', 'C/C=C/C', 'CC=CC']) expect([...open(s, s).back.atoms.values()].some((a) => a.label === nick), s).toBe(true);
  });
});

describe('a Newman projection saved by an earlier version', () => {
  it('is calculated again when its repeat group’s number changes', () => {
    const d = new Doc();
    let ids: number[] = [], label = 0, frame = 0;
    d.edit('Chain', () => {
      ids = [0, 1, 2, 3].map((k) => d.addAtom(100 + 20 * k, 100, 6).id);
      ids.slice(1).forEach((id, k) => d.addBond(ids[k], id));
      const [l, r] = bracketsAround({ x1: 110, y1: 80, x2: 130, y2: 120 }, 'square');
      d.addShape(l);
      label = d.addShape({ ...r, repeat: '2' }).id;
    });
    // (the old key: no stereocenters, radicals or repeat groups)
    const old = structureKey(d, ids, '');
    d.edit('Projection', () => { frame = d.addShape({ kind: 'rect', x1: 300, y1: 100, x2: 340, y2: 140, newman: { kind: 'newman', front: [], back: [], turn: 0, link: { atoms: ids, front: ids[2], back: ids[3], key: old } } } as never).id; });
    const edit = (f: () => void) => {
      let stale: number[] = [];
      d.beforeCommit = (before) => { stale = refitNewman(d, before); };
      d.edit('Edit', f);
      d.beforeCommit = null;
      return stale;
    };
    const key = () => d.shapes.get(frame)!.newman!.link!.key;
    // (a bracket moved a little, or one elsewhere: the structure is the same)
    expect(edit(() => d.updateShape(label, { y1: d.shapes.get(label)!.y1 - 2 }))).toEqual([]);
    expect(edit(() => { const [l, r] = bracketsAround({ x1: 610, y1: 380, x2: 630, y2: 420 }, 'square'); d.addShape(l); d.addShape({ ...r, repeat: '7' }); })).toEqual([]);
    expect(key()).toBe(old);
    for (const repeat of ['5', '1']) {
      expect(edit(() => d.updateShape(label, { repeat })), repeat).toEqual([frame]);
      // (what the recalculation compares first: the same, and it stops)
      expect(fragmentKey(d, ids[2], key()), repeat).not.toBe(key());
      if (repeat === '5') d.undo();
    }
    d.undo();
    expect(fragmentKey(d, ids[2], key())).toBe(key());
  });
});

const byCid = (cid: number): CompoundRecord => EXTRA_RECORDS.find((r) => r.cid === cid)!;
describe('a flash point in a source’s text', () => {
  it('is read beside a remark on impurities or an ignition temperature, and not for a commercial grade', () => {
    // (no source needed: made-up texts, each value the one written in it)
    for (const [t, c] of [
      ['Flash point 55 °C (closed cup), may contain trace impurities', 55], ['Ignition temperature 300 °C and flash point 45 °C', 45],
      ['Commercial grade, flash point 8 °C', null], ['Ignition temperature 300 °C, flash point 45 °C', 45], ['Flash point 66 °C; commercial grade is 8 °C', 66],
      ['40 °C (95% purity)', 40], ['40 °C (85% purity)', 40], ['110 °C (2% max water)', 110], ['75 °C (less than 20% water)', 75], ['60 °C. Combustible solution', 60],
      ['Commercial product, may contain flammable solvent with flash point 27 °C', null],
    ] as const) expect([readFlashPoint([ownFlash(t)]), tempCell(t, 'flash')?.value ?? null], t).toEqual([c, c]);
  });

  it('is not a mixture’s with a share of the compound', () => {
    // toxaphene (chlorinated camphene 60%), methyl ethyl ketone peroxide (60%), cyclohexanone peroxide in dibutyl phthalate
    for (const cid of [5284469, 3672772, 6521]) {
      const row = constantsRow(byCid(cid));
      expect(row.flash, row.name as string).toBeNull();
      expect(row.flashNote).toBe(byCid(cid).flash!.text);
    }
  });

  it('is not in kelvin for a product’s name that ends in a k', () => {
    for (const t of ['Grade 22k: 46 °C', 'Grade 22K: 46 °C']) expect([readFlashPoint([ownFlash(t)]), tempCell(t, 'flash')!.value], t).toEqual([46, 46]);
    expect(readTemperature(['300 k'])).toBeCloseTo(26.85, 9);
    expect(readTemperature(['300 K'])).toBeCloseTo(26.85, 9);
  });
});

describe('the compound tables', () => {
  const links = (cid: number) => PHYSICAL_CONSTANTS.links!({ cid }).find((l) => l.label === 'EROS')!.url;
  it('search EROS for each oxide of a metal by its own formula', () => {
    const [cu2o, cuo, v2o3, v2o5] = [18346908, 164827, 518710, 14814].map(links);
    expect(new Set([cu2o, cuo, v2o3, v2o5]).size).toBe(4);
    expect(cu2o).toContain('Cu2O');
    // (a trade name in brackets is still left out)
    expect(links(38078)).not.toContain('Roundup');
  });

  it('find phosphorus pentasulfide by P2S5 as well', () => {
    const table = { ...PHYSICAL_CONSTANTS, rows: EXTRA_RECORDS.map(constantsRow) };
    for (const q of ['P2S5', 'P₂S₅', 'P4S10']) expect(findRows(table, q).map((m) => m.row.cid), q).toEqual([14817]);
  });

  it('say which component emamectin’s and abamectin’s formula and mass are of', () => {
    expect([9920327, 46893156].map((c) => byCid(c).name)).toEqual(['Abamectin (component B1a)', 'Emamectin (component B1a)']);
  });

  it('have glyphosate isopropylammonium as its ions', () => {
    // PubChem CID 38078 is this salt; isopropylammonium N-(phosphonomethyl)glycinate, its name in the Compendium of
    // Pesticide Common Names, says which acid group is the anion: the carboxylate of the glycinate
    const smiles = byCid(38078).smiles!;
    expect(smiles).toBe(canon('CC(C)[NH3+].[O-]C(=O)CNCP(O)(O)=O'));
  });

  it('give expanded perlite its own density', () => {
    // (NIOSH Pocket Guide, Perlite: 2.2-2.4 crude, 0.05-0.3 expanded)
    expect(constantsRow(byCid(121596494)).density).toBe('0.05–0.3');
  });
});
