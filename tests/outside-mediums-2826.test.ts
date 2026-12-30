// @vitest-environment jsdom
//
// What the outside reviews found in earlier fixes (coordinators #2826 and #2827). The SMILES and labels are the same structures written two ways,
// so no source is needed for them; other values are made up and only read back, or have their source beside them.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { smilesMolfile } from '../src/chem/molfile';
import { piSystems } from '../src/chem/pi-system';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { anotherDensity, readVaporPressure } from '../src/chem/source-values';
import { Doc, type Arrow, type Atom } from '../src/model';
import { isotopeTable } from '../src/sheet/isotope-table';
import { Workbook } from '../src/sheet/workbook';
import { annotateText } from '../src/si/ms-parse';
import { build } from './orbital-kit';

type Mol = { get_smiles(): string; delete(): void } | null;
let R: { get_mol(s: string): Mol };
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30_000);
const canon = (s: string): string => { const m = R.get_mol(s), out = m?.get_smiles() ?? `refused: ${s.slice(0, 40)}`; m?.delete(); return out; };
/** A label alone, with a charge set beside it, or on a CH2Cl. */
function typed(label: string, charge = 0, on = false): string {
  const d = new Doc();
  d.edit('x', () => {
    const a = d.addAtom(0, 0, 6, { label, charge });
    if (!on) return;
    const b = d.addAtom(24, 0, 6), c = d.addAtom(36, 20, 17);
    d.addBond(a.id, b.id);
    d.addBond(b.id, c.id);
  });
  return canon(smilesMolfile(d, d.atoms.keys()).molblock);
}

describe('the π system of an ylide', () => {
  /** Each system's electrons, atom by atom, or why there is none. */
  const systems = (...a: Parameters<typeof build>) => { const { doc, atoms } = build(...a), got = piSystems(doc, atoms); return typeof got === 'string' ? got : got.map((s) => s.atoms.map((x) => x.electrons)); };
  it('with an O on its carbon is the same drawn P=C as P⁺–C⁻', () => {
    // (Ph3P=CH–OMe, here with methyls: the pairs of C and O have no room beside them)
    const plus = systems([{ z: 15, charge: 1 }, { charge: -1 }, { z: 8 }, {}, {}, {}, {}], [[0, 1, 1], [1, 2, 1], [2, 3, 1], [0, 4, 1], [0, 5, 1], [0, 6, 1]]);
    expect(plus).toBe('none');
    expect(systems([{ z: 15 }, {}, { z: 8 }, {}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 1], [0, 4, 1], [0, 5, 1], [0, 6, 1]])).toEqual(plus);
  });
  it('leaves out the I of an iodosyl group drawn I⁺–O⁻', () => {
    // (iodosylbenzene: the ring's six)
    expect(systems([{}, {}, {}, {}, {}, {}, { z: 53, charge: 1 }, { z: 8, charge: -1 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1], [6, 7, 1]])).toEqual([[1, 1, 1, 1, 1, 1]]);
  });
  it('of sulfur leaves the S out drawn S=C, S⁺–C⁻ or S⁺–C=C–O⁻', () => {
    const rest: Parameters<typeof build>[1] = [[0, 4, 1], [0, 5, 1]], total = (got: ReturnType<typeof systems>) => (typeof got === 'string' ? got : got.map((x) => [x.length, x.reduce((t, n) => t + n, 0)]));
    // (Me(vinyl)S=CH–CH=O: three atoms with four electrons, and the vinyl's two)
    const vinyl: Parameters<typeof build>[1] = [...rest, [5, 6, 2]], sorted = (x: ReturnType<typeof total>) => (typeof x === 'string' ? x : [...x].sort((a, b) => a[0] - b[0]));
    const drawn = [
      systems([{ z: 16 }, {}, {}, { z: 8 }, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2], ...vinyl]),
      systems([{ z: 16, charge: 1 }, { charge: -1 }, {}, { z: 8 }, {}, {}, {}], [[0, 1, 1], [1, 2, 1], [2, 3, 2], ...vinyl]),
      systems([{ z: 16, charge: 1 }, {}, {}, { z: 8, charge: -1 }, {}, {}, {}], [[0, 1, 1], [1, 2, 2], [2, 3, 1], ...vinyl]),
    ].map((x) => sorted(total(x)));
    expect(drawn).toEqual([[[2, 2], [3, 4]], [[2, 2], [3, 4]], [[2, 2], [3, 4]]]);
  });
});

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
describe('Draw Next Intermediate', () => {
  it('lets go of the bond to an alkene’s middle where the metal takes its π bond', () => {
    const doc = new Doc();
    const [o, a, b, m, cc] = doc.edit('Draw', () => {
      const ids = [doc.addAtom(80, 100, 8, { charge: -1 } as Partial<Atom>).id, doc.addAtom(100, 100, 6).id, doc.addAtom(100, 114, 6).id, doc.addAtom(130, 107, 46).id];
      const bond = doc.addBond(ids[1], ids[2], 2).id;
      bondHapto(doc, ids[3], [ids[1], ids[2]]);
      return [...ids, bond];
    });
    doc.edit('Arrows', () => {
      for (const [from, to] of [[{ kind: 'atom', id: o }, { kind: 'atom', id: a }], [{ kind: 'bond', id: cc }, { kind: 'atom', id: m }]] as [PushEnd, PushEnd][]) {
        const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true })!;
        doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
      }
    });
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(reading.issues.filter((x) => x.level === 'error').map((x) => x.text)).toEqual([]);
    const out = productDrawing(doc, reading)!;
    expect([...out.atoms.values()].filter((x) => x.multi)).toEqual([]);
    expect([out.bondBetween(b, m)?.order, out.bondBetween(a, m), out.bondBetween(a, b)?.order, out.bondBetween(o, a)?.order]).toEqual([1, undefined, 1, 1]);
  });
});

describe('a vapor pressure’s range', () => {
  it.each([
    ['10^-7–10^-6 mm Hg at 25 °C', 1e-7, 1e-6], ['10-7 to 10-6 mm Hg', 1e-7, 1e-6], ['5 x 10^-7 - 10^-6 mm Hg', 5e-7, 1e-6], ['10^-6 mm Hg', 1e-6, 1e-6],
    ['at 25 °C,1.0x10^2–3.0x10^2 Pa', 100, 300], ['VP,1e2-3e2 Pa', 100, 300], ['VP: 1,5x10^2 - 3x10^2 Pa', 300, 300], ['10^2 - 3x10^2 Pa', 100, 300], ['1e-7 to 10^-6 mm Hg', 1e-7, 1e-6],
  ])('%s', (text, low, v) => { const r = readVaporPressure(text)!; expect([r.low, r.v]).toEqual([low, v]); });
});

describe('a diol or oxalate on boron, silicon or phosphorus', () => {
  it('closes its rings where the charge is set beside the label', () => {
    for (const [label, charge, text] of [['B(cat)2', -1, 'B(cat)2-'], ['PF2(ox)2', -1, 'PF2(ox)2-'], ['P(cat)3', -1, 'P(cat)3-'], ['B(C2O4)2', -1, 'B(C2O4)2-'], ['BF2(ox)', -1, 'BF2(ox)-'], ['PhSi(cat)2', -1, 'PhSi(cat)2-'], ['Si(cat)2Ph', -1, 'PhSi(cat)2-'], ['MeSi(cat)2', -1, 'MeSi(cat)2-']] as const) expect([label, typed(label, charge)]).toEqual([label, typed(text)]);
    // (no source needed: the label's own formula drawn out, three catecholates each on silicon by both O atoms)
    expect(typed('Si(cat)3', -2)).toBe(canon('[Si-2]123(Oc4ccccc4O1)(Oc1ccccc1O2)Oc1ccccc1O3'));
  });
});

describe('a ring written with (CH2CH2)2', () => {
  it('is closed alone', () => {
    for (const [label, smiles] of [['O(CH2CH2)2N(CH2)2OH', 'OCCN1CCOCC1'], ['CH2(CH2CH2)2NCH3', 'CN1CCCCC1'], ['CH2(CH2CH2)2NH', 'C1CCNCC1'], ['H2C(CH2CH2)2NH', 'C1CCNCC1'], ['HOCH(CH2CH2)2NH', 'OC1CCNCC1'], ['CH3CH(CH2CH2)2NH', 'CC1CCNCC1']]) expect([label, typed(label)]).toEqual([label, canon(smiles)]);
  });
  it('is closed where the label is written towards its bond', () => {
    for (const [label, smiles] of [
      ['CH3N(CH2CH2)2N', 'CN1CCN(CCl)CC1'], ['CH2(CH2CH2)2N', 'C1CCN(CCl)CC1'], ['H2C(CH2CH2)2N', 'C1CCN(CCl)CC1'], ['HOCH(CH2CH2)2N', 'OC1CCN(CCl)CC1'], ['(HOCH2CH2)N(CH2CH2)2N', 'OCCN1CCN(CCl)CC1'], ['HOCH2CH2N(CH2CH2)2N', 'OCCN1CCN(CCl)CC1'],
      ['PhCH2N(CH2CH2)2N', 'c1ccccc1CN1CCN(CCl)CC1'], ['O(CH2CH2)2NCH2CH2O', 'ClCOCCN1CCOCC1'], ['O(CH2CH2)2NCH2CO', 'ClCC(=O)CN1CCOCC1'], ['O(CH2CH2)2NCO', 'ClCC(=O)N1CCOCC1'], ['O(CH2CH2)2N', 'ClCN1CCOCC1'], ['MeN(CH2CH2)2N', 'CN1CCN(CCl)CC1'],
    ]) expect([label, typed(label, 0, true)]).toEqual([label, canon(smiles)]);
  });
  it('is none on a chain or a dialkylamine', () => {
    // (no source needed: the label's own letters drawn out as the chain they spell)
    expect(typed('H2N(CH2CH2)2N', 0, true)).toBe(canon('NCCCCNCCl'));
    for (const label of ['H2N(CH2CH2)2N', 'CH3(CH2CH2)2N', 'HO(CH2CH2)2N']) expect([label, /\d/.test(typed(label, 0, true))]).toEqual([label, false]);
    // (an isocyanate at the end of a chain stays one: only a ring's NCO is its N and a carbonyl)
    for (const [label, smiles] of [['CH3O(CH2CH2)2NCO', 'O=C=NCCCCOCCCl'], ['NH(CH2CH2)2NCO', 'O=C=NCCCCNCCl']]) expect([label, typed(label, 0, true)]).toEqual([label, canon(smiles)]);
  });
});

describe('the electron count of a Fischer carbene', () => {
  // (Cr(CO)5[C(OCH3)C6H5] is Cr(0) with 18 electrons, and an O, N or S on the carbon makes a carbene a Fischer one: Miessler, Fischer and Tarr,
  // Inorganic Chemistry, 5th ed., ch. 13.6.2, table 13.7; an alkylidene is X2, Green, J. Organomet. Chem. 1995, 500, 127)
  const label = (text: string) => { const d = new Doc(); d.edit('x', () => { d.addAtom(0, 0, 6, { label: text }); }); const c = countElectrons(d, [...d.atoms.keys()][0])[0]; return [c.oxidation, c.electrons]; };
  it('written as a label', () => {
    for (const l of ['W(=C(NMe2)Ph)(CO)5', 'W(=C(Ph)NMe2)(CO)5', 'W(=C(OMe)(Ph))(CO)5', 'W(=CPh(OMe))(CO)5', 'Cr(=C(OMe)nBu)(CO)5', 'Cr(=C(OMe)tBu)(CO)5', 'Cr(=C(NMe2)2)(CO)5', 'Cr(=C(SMe)Ph)(CO)5']) expect([l, label(l)]).toEqual([l, [0, 18]]);
    // (nor one whose N or S has no pair to give: a nitro's, a sulfonyl's)
    for (const l of ['W(=C(NO2)Ph)(CO)5', 'W(=CHNO2)(CO)5', 'W(=C(SO2Ph)H)(CO)5']) expect([l, label(l)]).toEqual([l, [2, 18]]);
    expect([label('Ru(=CHPh)Cl2(PCy3)2'), label('Ta(=CHtBu)Cl3')]).toEqual([[4, 16], [5, 10]]);
  });
  it('drawn out', () => {
    const drawn = (order: number, hetero: Partial<Atom>) => {
      const d = new Doc();
      const cr = d.edit('x', () => {
        const at = (x: number, y: number, z: number, more: Partial<Atom> = {}) => d.addAtom(x, y, z, more).id, m = at(0, 0, 24);
        for (let i = 0; i < 5; i++) d.addBond(m, at(-20, i * 10, 6, { label: 'CO' }), 1);
        const c = at(20, 0, 6);
        d.addBond(m, c, order as 1 | 2); d.addBond(c, at(30, 15, hetero.z ?? 6, hetero), 1); d.addBond(c, at(30, -15, 6), 1);
        return m;
      });
      const c = countElectrons(d, cr)[0];
      return [c.oxidation, c.electrons];
    };
    for (const x of [{ z: 8 }, { z: 7 }, { z: 8, label: 'OMe' }, { z: 7, label: 'NMe2' }]) expect(drawn(2, x)).toEqual([0, 18]);
    expect(drawn(2, {})).toEqual([2, 18]);
  });
});

describe('two densities of a source', () => {
  it('are a solution’s where each has a temperature of its own', () => {
    for (const t of [' at 20 °C, and 1.16 g/mL at 40 °C for 37% HCl', ' at 20 deg C and 1.16 g/mL at 40 deg C for 37% HCl', ' at 20 °C/4 °C and 1.16 g/mL at 40 °C/4 °C for 37% HCl', ' at 20 °C, 1.17 at 30 °C and 1.16 g/mL at 40 °C for 37% HCl', ' g/mL at 20 °C, 1.16 g/mL at 40 °C for 37% HCl']) expect([t, anotherDensity(t)]).toEqual([t, true]);
  });
  it('are the pure compound’s and a solution’s at one temperature', () => {
    for (const t of [' at 20 °C and 1.18 g/mL at 20 °C for 37% HCl', ' g/mL at 20 °C and 1.18 g/mL at 20.0 °C for 70%', ' at 20 °C and 1.18 g/mL at 68 °F for 37% HCl', ' at 20 °C (pure) and 1.16 g/mL at 40 °C for 37% HCl']) expect([t, anotherDensity(t)]).toEqual([t, false]);
  });
});

describe('Manuscript Check', () => {
  it('takes the product’s ee, whatever the yield after it is called', () => {
    for (const y of ['90% (NMR yield)', '90% 1H NMR yield', '90% ¹H NMR yield', '90% Yield', '90% (isolated yield)', '90% isolated', '90% crude yield', '90% combined yield', '90% GC-yield', '90% yield over two steps', '90% two-step yield', '90% (1H NMR) yield', '90% ³¹P{¹H} NMR yield', '90% (brsm)', '90% (by NMR)']) { const t = `3a, ee (starting material 95% ee) = 99% ee, ${y}`; expect([t, annotateText(t).ee]).toEqual([t, '99']); }
  });
});

describe('the ion of an Isotope Pattern table', () => {
  it('follows the compound, and can be typed over', () => {
    const wb = new Workbook(), s = wb.sheet;
    const t = isotopeTable({ sheet: s.name, at: { row: 0, col: 3 }, source: '$A$1', compound: '=A1', ion: '[M+H]+', peaks: [0, 1], found: false, chart: 'none' });
    wb.edit('table', () => { s.setInput(0, 0, 'SO4 2-'); for (const x of t.cells) if (x.input) s.setInput(x.row, x.col, x.input); });
    expect([s.value(1, 4), Math.round(s.value(4, 4) as number)]).toEqual(['[M]2-', 48]);
    wb.edit('neutral', () => s.setInput(0, 0, 'C4H9NO'));
    // (m/z 88: 87 and a proton)
    expect([s.value(1, 4), Math.round(s.value(4, 4) as number)]).toEqual(['[M+H]+', 88]);
    wb.edit('direct', () => { s.setInput(10, 0, '=ISOION("C4H9NO","[M+Na]+")'); s.setInput(11, 0, '=ISOION("C4H9NO","nonsense")'); });
    expect([s.value(10, 0), typeof s.value(11, 0)]).toEqual(['[M+Na]+', 'object']);
    wb.edit('ion', () => s.setInput(1, 4, '[M+Na]+'));
    expect([s.value(1, 4), Math.round(s.value(4, 4) as number)]).toEqual(['[M+Na]+', 110]);
  });
});
