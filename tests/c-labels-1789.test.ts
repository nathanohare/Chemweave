// @vitest-environment jsdom
//
// Coordinators #1789: labels with charges, their tooltips, wavy arrows and the electron count of a salt.
// Every structure is compared by the chemistry engine (RDKit) with a SMILES written out by hand from the ion's formula.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { formulaHtml } from '../src/ui/label-tooltip';
import { atomWarnings } from '../src/chem/warnings';
import { countSaltElectrons } from '../src/chem/electrons';
import { readSpecies } from '../src/chem/species';
import { arrowBox, arrowHit } from '../src/objects';
import { writeCdxml } from '../src/io/cdxml-write';
import { Renderer } from '../src/render/renderer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label with its charge beside it, joined to a methyl (`joined`) or on its own. */
function label(text: string, charge = 0, joined = true) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (joined) doc.addBond(doc.addAtom(-20, 0, 6).id, id, 1);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const read = (text: string, charge = 0, joined = true) => { const d = label(text, charge, joined); return { smiles: engine(d.doc), warnings: atomWarnings(d.doc, d.atom) }; };
const good = (s: string) => ({ smiles: canon(s), warnings: [] });
/** Expand Label, as the editor does it. */
function expanded(text: string, charge: number, joined: boolean): string | null {
  const d = label(text, charge, joined), s = oneBondSmiles(d.doc, d.atom);
  if (!s) return null;
  const mb = RDKit.get_mol(expandSmiles(d.doc, d.id, s)).get_molblock();
  d.doc.edit('Expand Label', () => { expandWithMolblock(d.doc, d.id, mb); });
  return engine(d.doc);
}
const tip = (text: string, charge: number, joined: boolean) => { const { doc, atom } = label(text, charge, joined); return labelTip(text, labelTipBonds(doc, atom), undefined, undefined, charge)?.formula ?? null; };

describe('a − typed after a halogen of a boron with hydrogens', () => {
  // (textbook: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 6: a borate's boron has four bonds and the charge)
  it.each([['BH2F-', 'C[BH2-]F'], ['BHF2-', 'C[BH-](F)F'], ['CH2BH2F-', 'CC[BH2-]F']])('%s is on the boron', (text, s) => {
    expect(read(text)).toEqual(good(s));
  });
});

describe('a nonmetal\'s oxoanion with its charge beside it', () => {
  // (textbook: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 6, 9, 12, 13 and 16: each ion's formula)
  it.each([
    ['SiO4', -4, '[O-][Si]([O-])([O-])[O-]'], ['BO3', -3, '[O-]B([O-])[O-]'], ['AsO4', -3, 'O=[As]([O-])([O-])[O-]'], ['AsO3', -3, '[O-][As]([O-])[O-]'],
    ['SbO4', -3, 'O=[Sb]([O-])([O-])[O-]'], ['SeO4', -2, 'O=[Se](=O)([O-])[O-]'], ['SeO3', -2, 'O=[Se]([O-])[O-]'], ['PO3', -3, '[O-]P([O-])[O-]'],
    ['HAsO4', -2, 'O=[As]([O-])([O-])O'], ['HSeO3', -1, 'O=[Se]([O-])O'],
  ])('%s with %i is that ion, as a structure and expanded', (text, charge, s) => {
    expect(read(text, charge, false)).toEqual(good(s));
    expect(expanded(text, charge, false)).toBe(canon(s));
  });
  it('one of three oxygens with a charge it can\'t have is marked as not read too', () => {
    // (boron and silicon have only +3 and +4 in their oxoanions, P and As +3 and +5, chlorine odd states: the same textbook)
    for (const [text, q] of [['BO3', -1], ['BO3', -2], ['PO3', -2], ['AsO3', -2], ['SiO3', -3], ['ClO3', -2]] as const) expect(read(text, q, false).warnings.join(), `${text} ${q}`).toMatch(/can't be read as chemistry/);
    for (const [text, q] of [['BO3', -3], ['PO3', -1], ['SiO3', -2], ['ClO3', -1], ['ClO2', -1]] as const) expect(read(text, q, false).warnings, `${text} ${q}`).toEqual([]);
  });
  it('one with a charge it can\'t have is marked as not read, and has nothing to expand to', () => {
    // (chlorine has no state higher than +7 nor phosphorus than +5: ClO4 2− and PO4 2− would be radicals; the same textbook, ch. 12 and 17)
    for (const text of ['ClO4', 'PO4']) {
      expect(read(text, -2, false).warnings.join(), text).toMatch(/can't be read as chemistry/);
      expect(expanded(text, -2, false), text).toBeNull();
    }
  });
  it('has no warning on an ionic bond either', () => {
    // (no source needed: the ion above, beside its sodium)
    const { doc, id, atom } = label('SeO4', -2, false);
    doc.edit('b', () => { doc.addBond(doc.addAtom(-40, 0, 11, { charge: 1 }).id, id, 1, 'ionic'); });
    expect(atomWarnings(doc, atom)).toEqual([]);
  });
  it('a text box with phosphate\'s wrong charge is still told which it has', () => {
    // (the same textbook, ch. 12: phosphate is PO4 3−)
    expect(readSpecies('PO4 2-')?.expected).toBe(-3);
  });
  it('phosphite with its own hydrogen, perchlorate and phosphate keep their reading', () => {
    // (the same textbook, ch. 12: HPO3 2− has a P–H bond)
    expect(read('HPO3', -2, false).smiles).toBe(canon('O=[PH]([O-])[O-]'));
    expect(read('ClO4', -1, false).smiles).toBe(canon('[O-][Cl+3]([O-])([O-])[O-]'));
    expect(read('PO4', -3, false).smiles).toBe(canon('O=P([O-])([O-])[O-]'));
  });
});

describe('OVO3 with 2− beside it', () => {
  // (textbook: Greenwood and Earnshaw, 2nd ed., ch. 22: vanadium(V) in VO4 3−, one of its oxygens here the structure's)
  it('is a vanadate', () => { expect(read('OVO3', -2)).toEqual(good('CO[V](=O)([O-])[O-]')); });
});

describe('HSO4 joined to a structure', () => {
  // (no source needed: methyl hydrogen sulfate, CH3–O–SO2–OH, as its name says)
  it('is a hydrogen sulfate', () => {
    expect(read('HSO4')).toEqual(good('COS(=O)(=O)O'));
    expect(expanded('HSO4', 0, true)).toBe(canon('COS(=O)(=O)O'));
  });
});

describe('a − beside a label whose hydrogen it replaces', () => {
  // (no source needed: methylamide, dimethylamide, and methoxide, by their names)
  it('nor when the − is typed, and a ChemDraw XML file and the tooltip count the hydrogens that are left', () => {
    // (no source needed: methylamide CH3NH−, methoxide CH3O−, and N-methylmethanamide's N with no hydrogen)
    expect(read('NH2-').warnings).toEqual([]);
    expect(read('OH-').warnings).toEqual([]);
    for (const [text, q, h] of [['NH2', -1, 1], ['OH', -1, 0], ['OH-', 0, 0], ['NH2', 0, 2]] as const) {
      const node = writeCdxml(label(text, q).doc).match(/<n [^>]*NumHydrogens="(\d)"/g)!.map((m) => Number(/(\d)"$/.exec(m)![1]));
      expect(node, `${text} ${q}`).toContain(h);
      expect(node.filter((x) => x !== 3), `${text} ${q}`).toEqual([h]);
    }
    expect(tip('NHMe', -1, true)).toBe('CH3N−');
  });
  it.each([['NH2', 'C[NH-]'], ['NHMe', 'C[N-]C'], ['OH', 'C[O-]']])('%s has no warning', (text, s) => {
    expect(read(text, -1)).toEqual(good(s));
  });
  it('a whole molecule with a − is still marked, joined or not', () => {
    for (const [text, joined] of [['NH3', true], ['NH3', false], ['OH2', false]] as const) expect(read(text, -1, joined).warnings, text).toHaveLength(1);
  });
});

describe('the tooltip of a whole ion', () => {
  it('has the ion\'s own formula', () => {
    // (no source needed: each formula is its label's)
    expect([tip('PO4', -3, false), tip('SO4', -2, false), tip('HSO4', -1, false), tip('SiO4', -4, false)]).toEqual(['O4P 3−', 'O4S 2−', 'HO4S−', 'O4Si 4−']);
    expect(tip('OPO3', -2, true)).toBe('O4P 2−');
  });
});

describe('the tooltip of Te2 with a −', () => {
  it('has the 2 low and the − high', () => {
    // (no source needed: the count and charge of the label)
    expect(formulaHtml(tip('Te2', -1, false)!)).toBe('Te<sub>2</sub><sup>−</sup>');
    expect(formulaHtml('Ca2+')).toBe('Ca<sup>2+</sup>');
  });
});

const arrow = (p: Partial<Arrow> = {}): Arrow => ({
  id: 1, tail: { x: 0, y: 0 }, head: { x: 80, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid',
  line: 'wavy', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.6, ...p,
});
/** The renderer's canvas calls for an arrow, and the points of its waves (each curve's middle and ends), one list for each shaft. */
function waves(r: Arrow, lineWidth: number): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let at = { x: 0, y: 0 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k === 'moveTo' ? (x: number, y: number) => { at = { x, y }; out.push([]); }
      : k === 'quadraticCurveTo' ? (cx: number, cy: number, x: number, y: number) => {
        for (const u of [0.25, 0.5, 0.75, 1]) out[out.length - 1].push({ x: (1 - u) ** 2 * at.x + 2 * u * (1 - u) * cx + u * u * x, y: (1 - u) ** 2 * at.y + 2 * u * (1 - u) * cy + u * u * y });
        at = { x, y };
      } : t[k] ?? (() => undefined)),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  new Renderer(canvas, canvas).drawArrow(ctx as unknown as CanvasRenderingContext2D, r, lineWidth);
  return out.filter((w) => w.length > 8);
}

describe('a click on a wavy arrow', () => {
  it('selects it at a crest too', () => {
    // (no source needed: the crests are where the renderer draws them)
    const crests = waves(arrow(), 0.6).flat().filter((p) => Math.abs(p.y) > 1);
    expect(crests.length).toBeGreaterThan(10);
    for (const p of crests) expect(arrowHit(arrow(), p, 0.2, undefined, 0.6)).toBe(true);
    expect(arrowHit(arrow(), { x: 40, y: 2 }, 0.2, undefined, 0.6)).toBe(false);
    expect(arrowHit(arrow({ line: 'solid' }), { x: 40, y: 1.2 }, 0.2, undefined, 0.6)).toBe(false);
  });
});

describe('the box of a wavy arrow in a drawing with a thick line', () => {
  it('holds its crests', () => {
    const r = arrow({ headWidth: 1 }), box = arrowBox(r, undefined, 4), top = Math.min(...waves(r, 4).flat().map((p) => p.y));
    expect(top).toBeLessThan(-7);
    expect(box.y1).toBeLessThan(top - 2);
  });
});

describe('a wavy equilibrium arrow', () => {
  it.each([[0.6, 1.2], [1, 1.9], [1.5, 2.2], [2, 2.4]])('keeps its two lines apart at a width of %s', (w, apart) => {
    const shafts = waves(arrow({ equilibrium: true }), w).map((s) => s.map((p) => p.y)).sort((a, b) => a[0] - b[0]);
    expect(shafts).toHaveLength(2);
    expect(Math.min(...shafts[1]) - Math.max(...shafts[0])).toBeGreaterThan(apart - 1e-6);
  });
});

describe('the electron count of a bare metal ion with its counterions', () => {
  // (no source needed: iron(II) has six d electrons, group 8 less two)
  const fe = (doc: Doc) => doc.addAtom(0, 0, 26, { charge: 2 }).id;
  it('is there when they are joined to it by ionic bonds', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = fe(doc); for (const x of [-60, 60]) doc.addBond(id, doc.addAtom(x, 0, 17, { charge: -1 }).id, 1, 'ionic'); });
    expect(countSaltElectrons(doc, doc.atoms.keys()).map((c) => [c.symbol, c.dn])).toEqual([['Fe', 6]]);
  });
  it('is there when they are text boxes, and not for the ion alone', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = fe(doc); });
    expect(countSaltElectrons(doc, [id], 1).map((c) => [c.symbol, c.dn])).toEqual([['Fe', 6]]);
    expect(countSaltElectrons(doc, [id])).toEqual([]);
    doc.edit('c', () => { doc.updateAtom(id, { charge: 0 }); });
    expect(countSaltElectrons(doc, [id], 1)).toEqual([]);
  });
});
