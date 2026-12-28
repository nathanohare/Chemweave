// @vitest-environment jsdom
//
// Chemistry reading, drawing and editing (coordinators #2581): boiling points and vapor pressures as sources write them,
// counterions sent to an assistant, isomers of a metal, drawn R groups, resonance practice, bubble charts, EMF pictures,
// atom numbers and depth shading on the Canvas, grayscale printing, and storage held up by another tab.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { ACS_1996 } from '../src/style';
import { assistantIonsEach, assistantSmilesEach } from '../src/chem/assistant-smiles';
import { readPressureAt } from '../src/chem/bench';
import { analysisPrefs } from '../src/chem/analysis-prefs';
import { normalBoilingText, readBoilingPoint } from '../src/chem/boiling-point';
import { differentIsomers, leftOutStereo } from '../src/chem/left-out-stereo';
import { toMolfile } from '../src/chem/molfile';
import { smilesOfPolymer } from '../src/chem/polymer-smiles';
import { saltFragment } from '../src/chem/species';
import { buildVariant, genericSites } from '../src/chem/markush';
import { tempCell } from '../src/kb/compounds';
import { keepStore } from '../src/keep/store';
import { withGroups } from '../src/chem/rgroup';
import { attachmentStart, groupOnly } from '../src/chem/rgroup-draw';
import { resonanceOf } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { idbOpener } from '../src/idb-open';
import { sceneOf } from '../src/morph/scene';
import { bracketsAround } from '../src/objects';
import { recolorMarkup } from '../src/print-color';
import { drawChart } from '../src/render/chart-draw';
import { paintChartBox } from '../src/render/chart-box-paint';
import { depthShadePrefs } from '../src/render/depth-shade';
import { itemsToEmf } from '../src/render/emf';
import { emfToSvg } from '../src/render/emf-read';
import { recordPicture } from '../src/render/picture';
import { Renderer } from '../src/render/renderer';
import { VectorContext, type Item, type Seg } from '../src/render/vector';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { newChartBox } from '../src/sheet/chart-box';
import { structureDoc } from '../src/sheet/structure-doc';
import { Workbook } from '../src/sheet/workbook';
import { benchValues, ribbonRow } from '../src/ui/analysis-panel';
import { graySvgUrl } from '../src/ui/print-pictures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const engine = async (mb: string): Promise<string | null> => { const m = RDKit.get_mol(mb); try { return m ? m.get_smiles() : null; } finally { m?.delete(); } };
const plain = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_smiles(); } finally { m.delete(); } };

const L = ACS_1996.bondLength, C30 = Math.sqrt(3) / 2;
type A = [x: number, y: number, z?: number, more?: Partial<Atom>];
/** Atoms at places counted in bond lengths, y up, and the bonds between them by index. */
function build(atoms: A[], bonds: [number, number, number?][]): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('build', () => {
    ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(ids[a], ids[b], order);
  });
  return { doc, ids };
}

// no source needed: the temperatures and pressures are made up, to be read back as they are written
describe('a boiling point as a source writes it', () => {
  it('is a limit where the source gives one', () => {
    expect(readBoilingPoint(['>200 °C'])).toEqual({ c: 200, estimate: false, q: '>' });
    expect(readBoilingPoint(['Boiling point: above 300 °C at 760 mm Hg'])).toMatchObject({ c: 300, q: '>' });
    expect(readBoilingPoint(['less than 50 °C'])).toMatchObject({ c: 50, q: '<' });
    // (a value another source gives is taken before it, and a limit under vacuum is not carried to 1 atm)
    expect(readBoilingPoint(['>200 °C', '212 °C'])).toEqual({ c: 212, estimate: false });
    expect(readBoilingPoint(['>200 °C at 10 mm Hg'])).toBeNull();
    // (with what happens there after it; "decomposes above" says where that starts, no limit)
    expect(readBoilingPoint(['>200 °C (dec.)'])).toEqual({ c: 200, estimate: false, how: 'decomposes', q: '>' });
    expect(readBoilingPoint(['Decomposes above 200 °C'])).toEqual({ c: 200, estimate: false, how: 'decomposes' });
    expect(normalBoilingText(['>200 °C', '>210 °C', '>220 °C at 760 mm Hg', '212 °C'])).toBe('212 °C');
    const bench = (boilingPoint: string[]) => benchValues({ smiles: 'C' } as Parameters<typeof benchValues>[0], { boilingPoint, meltingPoint: [], density: [], title: '' } as unknown as Parameters<typeof benchValues>[1]);
    expect(bench(['>200 °C']).bp).toEqual({ v: 200, measured: true, q: '>' });
    // (as text in the ribbon's box, not HTML)
    expect(ribbonRow('bp', { mw: 100, exact: 100 } as Parameters<typeof ribbonRow>[1], '', analysisPrefs(), bench(['>200 °C']))?.value).toBe('>200 °C');
  });
  it('at 5 bars, 0.5 millibar or 5 kilopascals is not one at normal pressure', () => {
    for (const p of ['at 5 bars', '(5 bars)', 'at 5 kilopascals', 'at 0.5 millibars']) expect(readBoilingPoint([`150 °C ${p}`]), p).toEqual(readBoilingPoint([`150 °C ${p.replace('kilopascals', 'kPa').replace('millibars', 'mbar').replace('bars', 'bar')}`]));
    for (const p of ['5 bars', '5 bars (NTP, 1992)', '5 microbars', '5 millipascals']) expect(readBoilingPoint([`150 °C at ${p}`]), p).toBeNull();
    expect(readPressureAt(['at 20 °C: 5 millibars'])).toMatchObject({ at: 20, kPa: expect.closeTo(0.5, 6) });
    expect(readBoilingPoint(['150 °C at 5 kilopascals'])).toMatchObject({ estimate: true });
    expect(readBoilingPoint(['100 °C at 1.013 bars'])).toEqual({ c: 100, estimate: false });
    // (0.1 Pa is a microbar; megabars are no millibars)
    expect(readPressureAt(['5 microbars at 25 °C'])).toMatchObject({ at: 25, kPa: expect.closeTo(0.0005, 9) });
    expect(readPressureAt(['5 Mbars at 25 °C'])).toBeNull();
    // (in Physical Constants as well)
    for (const [long, short] of [['5 bars', '5 bar'], ['5 kilopascals', '5 kPa'], ['20 millibars', '20 mbar']]) expect({ ...tempCell(`150 °C at ${long}`, 'bp'), note: '' }, long).toEqual({ ...tempCell(`150 °C at ${short}`, 'bp'), note: '' });
  });
});

describe('a vapor pressure range', () => {
  it('keeps the temperature written before it', () => {
    // no source needed: made-up numbers, read back as they are written
    for (const range of ['5 to 6 mmHg', '5-6 mmHg', '5–6 mmHg']) expect(readPressureAt([`at 20 °C: ${range}`]), range).toMatchObject({ at: 20, kPa: expect.closeTo(5 * 0.133322, 6) });
    expect(readPressureAt(['at 20 °C: <5 to 6 mmHg'])).toMatchObject({ at: 20, q: '<' });
  });
});

describe('a salt sent to an assistant', () => {
  it('has the counterion of a charge that is in a numbered repeat group', async () => {
    // a chain N⁺–CH2–CH2–[CH(CO2⁻)]2–CH3: 0 as drawn, 1− with both units, so Na⁺ goes with it (no source needed: counted by hand)
    const { doc, ids } = build([[0, 0, 7, { charge: 1 }], [1, 0], [2, 0], [3, 0], [3, 1], [2.3, 1.7, 8], [3.7, 1.7, 8, { charge: -1 }], [4, 0]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5, 2], [4, 6], [3, 7]]);
    doc.edit('repeat', () => {
      const [l, r] = bracketsAround({ x1: 200 + 2.15 * L, y1: 200 - 2 * L, x2: 200 + 3.9 * L, y2: 200 + 0.6 * L }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '2' });
      const na = doc.addCaption({ x: 200 + 7 * L, y: 200, runs: [{ text: 'Na+' }], justify: 'left' });
      for (const id of ids) doc.updateAtom(id, { grp: 5 });
      doc.updateCaption(na.id, { grp: 5 });
    });
    // no source needed: the chain above written out by hand with its two units
    expect(await assistantSmilesEach(doc, [new Set(ids)], engine)).toEqual([plain('[NH3+]CCC(C(=O)[O-])C(C(=O)[O-])C.[Na+]')]);
  });
  it('has a counterion drawn as an atom, too, and it is one salt whichever of the two is asked about', () => {
    // the same chain, 0 as drawn and 1− with both units (no source needed: counted by hand)
    const { doc, ids } = build([[0, 0, 7, { charge: 1 }], [1, 0], [2, 0], [3, 0], [3, 1], [2.3, 1.7, 8], [3.7, 1.7, 8, { charge: -1 }], [4, 0]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5, 2], [4, 6], [3, 7]]);
    doc.edit('repeat', () => {
      const [l, r] = bracketsAround({ x1: 200 + 2.15 * L, y1: 200 - 2 * L, x2: 200 + 3.9 * L, y2: 200 + 0.6 * L }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '2' });
      for (const id of ids) doc.updateAtom(id, { grp: 5 });
    });
    let na = 0;
    doc.edit('draw', () => { na = doc.addAtom(200 + 9 * L, 200, 11, { charge: 1, grp: 5 }).id; });
    expect(saltFragment(doc, ids[0]).has(na)).toBe(true);
    expect(saltFragment(doc, na).has(ids[0])).toBe(true);
  });
  it('has one typed in the repeat group once for each unit', () => {
    // CH3–[CH(NH3⁺)]2–CH3 with Cl⁻ in its brackets, and CH3–NH3⁺ with a Cl⁻ beside it, all one group (no source needed: 2+ and two Cl⁻, 1+ and one)
    const { doc, ids } = build([[0, 0], [1, 0], [1, 1, 7, { charge: 1 }], [2, 0], [8, 0], [9, 0, 7, { charge: 1 }]], [[0, 1], [1, 2], [1, 3], [4, 5]]);
    let inside = 0, beside = 0;
    doc.edit('repeat', () => {
      const [l, r] = bracketsAround({ x1: 200 + 0.4 * L, y1: 200 - 3 * L, x2: 200 + 1.6 * L, y2: 200 + 0.6 * L }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '2' });
      const cl = (x: number, y: number) => { const c = doc.addCaption({ x: 200 + x * L, y: 200 - y * L, runs: [{ text: 'Cl−' }], justify: 'center' }); doc.updateCaption(c.id, { grp: 5 }); return c.id; };
      inside = cl(1, 2); beside = cl(11, 0);
      for (const id of ids) doc.updateAtom(id, { grp: 5 });
    });
    expect(assistantIonsEach(doc, [new Set(ids.slice(0, 4)), new Set(ids.slice(4))]).map((l) => l.map((c) => c.id))).toEqual([[inside], [beside]]);
  });
  it('is not taken by a structure whose repeat units balance it', () => {
    // H3N⁺–CH2–CH(NH3⁺)–[CH(CO2⁻)]2–CH3: 1+ as drawn, 0 with both units (no source needed: counted by hand)
    const { doc, ids } = build([[0, 0, 7, { charge: 1 }], [1, 0], [2, 0], [2, 1, 7, { charge: 1 }], [3, 0], [3, 1], [2.6, 1.8, 8], [3.6, 1.8, 8, { charge: -1 }], [4, 0]], [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6, 2], [5, 7], [4, 8]]);
    doc.edit('repeat', () => {
      const [l, r] = bracketsAround({ x1: 200 + 2.4 * L, y1: 200 - 2 * L, x2: 200 + 3.8 * L, y2: 200 + 0.6 * L }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '2' });
      const cl = doc.addCaption({ x: 200 + 8 * L, y: 200, runs: [{ text: 'Cl−' }], justify: 'left' });
      doc.updateCaption(cl.id, { grp: 5 });
      for (const id of ids) doc.updateAtom(id, { grp: 5 });
    });
    expect(assistantIonsEach(doc, [new Set(ids)])).toEqual([[]]);
  });
});

describe('square planar isomers in the Compound Library', () => {
  /** Pt(II) with four amines in order round it, each a chain of three carbons, `true` with a C=C at its end (allylamine). */
  const complex = (allyl: boolean[]): string => {
    const atoms: A[] = [[0, 0, 78, { charge: 2 }]], bonds: [number, number, number?][] = [];
    allyl.forEach((double, k) => {
      const [x, y] = [[1, 0], [0, 1], [-1, 0], [0, -1]][k], n = atoms.length;
      for (let i = 1; i <= 4; i++) atoms.push([x * i, y * i, i === 1 ? 7 : 6]);
      bonds.push([0, n], [n, n + 1], [n + 1, n + 2], [n + 2, n + 3, double ? 2 : 1]);
    });
    const { doc, ids } = build(atoms, bonds);
    return toMolfile(doc, ids).molblock;
  };
  it('with propylamine and allylamine on platinum are told apart', () => {
    // no source needed: which amines are opposite each other is read off the drawing
    const trans = complex([false, true, false, true]), cis = complex([false, false, true, true]);
    expect(differentIsomers(leftOutStereo(cis), leftOutStereo(trans))).toBe(true);
    expect(differentIsomers(leftOutStereo(cis), leftOutStereo(complex([true, false, false, true])))).toBe(false);
  });
});

describe('a drawn R group', () => {
  const group = (draw: (d: Doc, first: Atom) => void) => {
    const d = structureDoc(attachmentStart(ACS_1996), ACS_1996), first = [...d.atoms.values()].find((a) => !a.attach)!;
    d.edit('draw', () => draw(d, first));
    return { drawing: groupOnly(d.contents()) };
  };
  it('keeps the charge that a symbol beside its atom showed', () => {
    const { doc, ids } = build([[0, 0], [1, 0, 6, { label: 'R1' }]], [[0, 1]]);
    const value = group((d, first) => {
      const o = d.addAtom(first.x + L, first.y, 8, { charge: -1, hideCharge: true });
      d.addBond(first.id, o.id);
      d.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: o.x + 6, y1: o.y - 8, x2: o.x + 12, y2: o.y - 2 } as Parameters<Doc['addShape']>[0]);
    });
    const oxygen = [...withGroups(doc, ids, { R1: value }).atoms.values()].find((a) => a.z === 8)!;
    expect(oxygen.charge).toBe(-1);
    expect(oxygen.hideCharge).toBeFalsy();
    // (a group drawn before this, with the charge still left to a symbol it has lost)
    const older = { drawing: { ...value.drawing, atoms: value.drawing.atoms.map((a) => (a.z === 8 ? { ...a, hideCharge: true } : a)) } };
    expect([...withGroups(doc, ids, { R1: older }).atoms.values()].find((a) => a.z === 8)!.hideCharge).toBeFalsy();
    // (a label with the sign typed in it shows it already)
    const typed = group((d, first) => { d.addBond(first.id, d.addAtom(first.x + L, first.y, 7, { label: 'N+H3', charge: 1, hideCharge: true }).id); });
    expect([...withGroups(doc, ids, { R1: typed }).atoms.values()].find((a) => a.label === 'N+H3')!.hideCharge).toBe(true);
  });
  it('is not put on a double bond when its first atom has no hydrogen to give up', () => {
    const { doc, ids } = build([[-C30, 0.5], [0, 0], [-C30, -0.5], [1, 0, 6, { label: 'R1' }]], [[0, 1], [1, 2], [1, 3, 2]]);
    const cf3 = group((d, c) => { for (const [x, y] of [[1, 0], [0, 1], [0, -1]]) d.addBond(c.id, d.addAtom(c.x + x * L, c.y + y * L, 9).id); });
    const failed = new Set<string>();
    withGroups(doc, ids, { R1: cf3 }, failed);
    expect([...failed]).toEqual(['R1']);
    // (a methyl becomes a CH2: isobutylene)
    failed.clear();
    const made = withGroups(doc, ids, { R1: group(() => {}) }, failed);
    expect(failed.size).toBe(0);
    expect(made.atoms.size).toBe(4);
    // (nor is the CF3 written as a label)
    const label = group((d, c) => d.updateAtom(c.id, { label: 'CF3' }));
    withGroups(doc, ids, { R1: label }, failed);
    expect([...failed]).toEqual(['R1']);
  });
  it('that can’t be put on is said when a generic structure is expanded', () => {
    const { doc, ids } = build([[-C30, 0.5], [0, 0], [-C30, -0.5], [1, 0, 6, { label: 'R1' }]], [[0, 1], [1, 2], [1, 3, 2]]);
    const failed = new Set<string>(), sites = genericSites(doc, ids, true);
    buildVariant(doc, ids, sites, [group((d, c) => d.updateAtom(c.id, { label: 'CF3' }))], failed);
    expect([...failed]).toEqual(['R1']);
    failed.clear();
    buildVariant(doc, ids, sites, [group(() => {})], failed);
    expect([...failed]).toEqual([]);
  });
  it('goes on an R label that is also on a metal by a coordination bond', () => {
    // no source needed: a dimethylamino group keeps its three bonds beside the metal's
    const { doc, ids } = build([[0, 0], [1, 0, 6, { label: 'R1' }], [2, 0, 46]], [[0, 1]]);
    doc.edit('bond', () => { doc.addBond(ids[1], ids[2], 1, 'dative'); });
    const failed = new Set<string>();
    const amine = group((d, n) => { d.updateAtom(n.id, { z: 7 }); for (const y of [1, -1]) d.addBond(n.id, d.addAtom(n.x + L / 2, n.y + y * L).id); });
    const made = withGroups(doc, ids, { R1: amine }, failed);
    expect([...failed]).toEqual([]);
    expect([...made.atoms.values()].filter((a) => a.z === 7)).toHaveLength(1);
  });
});

describe('Resonance Structures practice', () => {
  it('takes no answer with R1 changed to another group', () => {
    const { doc, ids } = build([[0, 0, 6, { label: 'R1' }], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
    const r = resonanceOf(doc, doc.atoms.keys());
    if (typeof r === 'string') throw new Error(r);
    const answer = (change: Partial<Atom>) => {
      const got = build([[0, 0, 6, { label: 'R1', ...change }], [C30, 0.5], [C30, 1.5, 8, { charge: -1 }], [2 * C30, 0, 8]], [[0, 1], [1, 2], [1, 3, 2]]);
      return checkAttempt(r, got.doc, new Map(ids.map((id, i) => [id, got.ids[i]])));
    };
    expect(answer({}).ok).toBe(true);
    for (const change of [{ label: 'Cl' }, { label: 'R2' }, { label: null }, { label: null, z: 17 }]) expect(answer(change), JSON.stringify(change)).toMatchObject({ ok: false, text: expect.stringMatching(/label now stands for other atoms/) });
  });
});

describe('a bubble chart', () => {
  it('has no label for a point with no size, and its axes don’t reach for it', () => {
    const labels = (rows: (number | string)[][], fit = false) => {
      const wb = new Workbook();
      wb.edit('fill', () => rows.forEach((r, i) => r.forEach((v, c) => wb.sheet.setInput(i, c, String(v)))));
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: rows.length - 1, c2: 2 }, 'bubble');
      c.legend = 'none';
      c.series[0].labels = !fit;
      if (fit) c.series[0].fit = { kind: 'linear' } as typeof c.series[0]['fit'];
      const v = new VectorContext();
      drawChart(v, c, chartData(wb, wb.sheet, c), 400, 300);
      return v.items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    };
    const few = [['x', 'y', 'size'], [1, 2, 1], [2, 3, 2], [3, 5, 3]];
    expect(labels([...few, [1000, 1000, 0]])).toEqual(labels(few));
    expect(labels([...few, [1000, 1000, '']])).toEqual(labels(few));
    // (nor does a fitted line run on to where it would be: nothing at 200 or more on either axis)
    expect(labels([...few, [1000, 1000, 0]], true).filter((t) => Number(t) >= 200)).toEqual([]);
  });
});

describe('EMF pictures', () => {
  it('hold a curve of 60,000 pieces', () => {
    const segs: Seg[] = [{ k: 'M', x: 0, y: 0 }];
    for (let i = 1; i <= 60000; i++) segs.push({ k: 'C', x1: i / 100, y1: 1, x2: i / 100, y2: 2, x: i / 100, y: i % 3 });
    const item = { kind: 'path', segs, stroke: { color: '#000000', width: 1, cap: 'butt', join: 'miter' } } as Item;
    expect(itemsToEmf([item], { x1: 0, y1: 0, x2: 600, y2: 3 }).length).toBeGreaterThan(60000 * 24);
  });

  /** An EMF of these records' words (their type first), 1000 × 500 device units. */
  const emf = (...recs: number[][]): Uint8Array => {
    const head = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    const words = [...head, ...[...recs, [14, 0, 16, 20]].flatMap(([type, ...rest]) => [type, 8 + 4 * rest.length, ...rest])];
    return new Uint8Array(new Int32Array(words).buffer);
  };
  it('draw nothing for a part that lies outside their bitmap', () => {
    // EMR_STRETCHDIBITS ([MS-EMF] 2.3.1.7): a 2 × 2 bitmap of 32 bits a pixel, the part from (sx, sy), 1 × 1
    const part = (sx: number, sy: number) => emfToSvg(emf([81, 0, 0, 100, 100, 0, 0, sx, sy, 1, 1, 80, 40, 120, 16, 0, 0xcc0020, 100, 100, 40, 2, 2, 1 | (32 << 16), 0, 0, 0, 0, 0, 0, 0xff0000, 0x00ff00, 0x0000ff, 0xffffff]))?.svg ?? '';
    expect(part(1, 1)).toContain('<image');
    for (const [x, y] of [[-30, 0], [30, 0], [0, -30], [0, 30]]) expect(part(x, y), `${x}, ${y}`).not.toContain('<image');
    // (the same for a picture kept as its PNG file, biCompression 5: a signature and header saying 2 × 2)
    const png = (sx: number) => emfToSvg(emf([81, 0, 0, 100, 100, 0, 0, sx, 0, 1, 1, 80, 40, 120, 36, 0, 0xcc0020, 100, 100, 40, 2, 2, 1, 5, 36, 0, 0, 0, 0, 0x474e5089, 0x0a1a0a0d, 0x0d000000, 0x52444849, 0x02000000, 0x02000000, 0x00000608, 0, 0]))?.svg ?? '';
    expect(png(1)).toContain('<image');
    for (const x of [-30, 30]) expect(png(x), String(x)).not.toContain('<image');
  });
  it('move each character up and down by its own step', () => {
    // EMR_EXTTEXTOUTW with ETO_PDY ([MS-EMF] 2.2.5: a horizontal and a vertical advance for each character), "abc"
    const svg = emfToSvg(emf([84, 0, 0, 999, 499, 1, 0, 0, 500, 400, 3, 76, 0x2000, 0, 0, 0, 0, 84, 0x620061, 0x63, 20, 5, 20, -8, 20, 0]))!.svg;
    const ys = / y="([^"]*)"[^>]*>abc</.exec(svg)![1].split(' ').map(Number);
    // (up is a smaller y)
    expect(ys.map((y) => Math.round(y - ys[0]))).toEqual([0, -5, 3]);
  });
});

describe('the Canvas', () => {
  it('counts an atom number moved far from its atom among what reaches into a tile', () => {
    const { doc, ids } = build([[0, 0], [1, 0]], [[0, 1]]);
    const pad = () => (new Renderer(document.createElement('canvas'), document.createElement('canvas')) as unknown as { pad(d: Doc): number }).pad(doc);
    const before = pad();
    doc.edit('number', () => doc.updateAtom(ids[0], { atomNumber: '1', showNumber: true, numberLabel: { dx: 300, dy: 400, size: 8 } } as Partial<Atom>));
    expect(before).toBeLessThan(500);
    expect(pad()).toBeGreaterThan(500);
    // (one that is hidden keeps its place and reaches nowhere)
    doc.edit('hide', () => doc.updateAtom(ids[0], { showNumber: false }));
    expect(pad()).toBeLessThan(500);
  });
  it('fades a bond of its own bold width with its depth, as the others', () => {
    const was = { ...depthShadePrefs };
    try {
      Object.assign(depthShadePrefs, { on: true, near: '#000000', far: '#999999', curve: 'linear', thin: false });
      const { doc } = build([[0, 0, 6, { depth: 0 }], [1, 0, 6, { depth: -L }], [2, 0, 6, { depth: -2 * L }]], [[0, 1], [1, 2]]);
      const colors = () => new Set(recordPicture(doc)!.items.flatMap((i) => (i.kind === 'path' ? [i.stroke?.color ?? i.fill] : [])));
      const usual = colors();
      expect(usual.size).toBe(2);
      doc.edit('width', () => { for (const b of doc.bonds.values()) doc.updateBond(b.id, { boldWidth: 5 }); });
      expect(colors()).toEqual(usual);
      const scene = sceneOf(doc, doc.atoms.keys(), new Renderer(document.createElement('canvas'), document.createElement('canvas')));
      expect(new Set([...scene.bonds.values()].map((b) => b.color.join())).size).toBe(2);
    } finally { Object.assign(depthShadePrefs, was); }
  });

  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('keeps the picture of a chart with a great deal of data for its tiles too', () => {
    let strokes = 0;
    class Ctx {
      images = 0;
      font = ''; fillStyle = ''; strokeStyle = ''; lineWidth = 1; lineCap = ''; lineJoin = ''; textAlign = ''; globalAlpha = 1;
      getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
      save() {} restore() {} setTransform() {} translate() {} scale() {} rotate() {} setLineDash() {} beginPath() {} closePath() {} moveTo() {} lineTo() {} arc() {} rect() {} fill() {} fillRect() {} strokeRect() {} fillText() {} strokeText() {} clip() {}
      stroke() { strokes++; }
      measureText(t: string) { return { width: t.length * 6 }; }
      drawImage() { this.images++; }
    }
    class Tile extends Ctx {}
    vi.stubGlobal('OffscreenCanvasRenderingContext2D', Tile);
    const make = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => new Ctx() } : make(tag))) as typeof document.createElement);
    const chart = newChartBox('line', 360, 216, [['Time', 'Signal'], ...Array.from({ length: 6000 }, (_, i) => [`t${i}`, String(i % 50)])]), tile = new Tile();
    const paint = () => paintChartBox(tile as unknown as CanvasRenderingContext2D, chart, 0, 0, 360, 216);
    paint();
    const once = strokes;
    paint();
    expect(once).toBeGreaterThan(0);
    expect(strokes).toBe(once);
    expect(tile.images).toBe(2);
  });
});

describe('a polymer with a map number on very many atoms', () => {
  it('keeps every map number in its SMILES', async () => {
    // eight repeat groups in one chain of carbons, 130 of them with a map number (no source needed: the numbers are the drawing's own)
    const n = 130, { doc, ids } = build(Array.from({ length: n }, (_, i): A => [i * C30, i % 2 ? 0.5 : 0]), Array.from({ length: n - 1 }, (_, i) => [i, i + 1]));
    doc.edit('repeat', () => {
      ids.forEach((id, i) => doc.updateAtom(id, { mapNo: i + 1 }));
      for (let g = 0; g < 8; g++) {
        const from = 2 + g * 10, [l, r] = bracketsAround({ x1: 200 + (from - 0.5) * C30 * L, y1: 200 - 1.4 * L, x2: 200 + (from + 1.5) * C30 * L, y2: 200 + 0.8 * L }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: 'n' });
      }
    });
    const smiles = (await smilesOfPolymer(doc, ids, undefined, engine, true))!;
    expect(smiles.match(/Sg:n:/g)).toHaveLength(8);
    expect([...smiles.matchAll(/:(\d+)\]/g)].map((m) => Number(m[1])).sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
  });
});

describe('grayscale printing', () => {
  const inGray = async (svg: string) => decodeURIComponent(await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(svg)}`));
  it('keeps the shapes of a picture that has an attribute this app uses as a mark', async () => {
    expect(await inGray('<svg xmlns="http://www.w3.org/2000/svg"><path data-edge="left" d="M0 0L9 9" stroke="#ff0000"/></svg>')).toContain('d="M0 0L9 9"');
    const marked = await inGray('<svg xmlns="http://www.w3.org/2000/svg"><path data-edge="1" fill="#ffeeaa" stroke="#ff0000"/></svg>');
    expect(marked.match(/ stroke=/g)).toHaveLength(1);
    // (its own marks still go)
    expect(recolorMarkup('<path d="M0 0" fill="none" data-edge="#fff;#000"/>', 'gray')).toBe('');
  });
  it('changes colors written in capitals', async () => {
    const got = await inGray('<svg xmlns="http://www.w3.org/2000/svg"><rect fill="RGB(255,0,0)"/><rect style="FILL:red; STROKE: HSL(0,100%,50%)"/><rect fill="URL(#Red)"/></svg>');
    // (Rec. 709: red is 0.2126 of white, 54 of 255)
    expect(got).toContain('fill="#363636"');
    expect(got).toMatch(/style="FILL:#363636; STROKE: #363636"/);
    expect(got).toContain('URL(#Red)');
  });
});

describe('storage that another tab holds up', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('fails at once, and is used as soon as the other tab lets go', async () => {
    const asked: { result?: unknown; onsuccess?: () => void; onblocked?: () => void }[] = [];
    vi.stubGlobal('indexedDB', { open: () => { const r = {}; asked.push(r); return r; } });
    const open = idbOpener('x', 2, 'The store', () => {});
    const first = open();
    asked[0].onblocked!();
    await expect(first).rejects.toThrow('The store is in use by another tab.');
    // (a second request would wait behind the first with no answer)
    const soon = (p: Promise<unknown>) => Promise.race([p.then(() => 'opened', () => 'refused'), new Promise((r) => { setTimeout(() => r('waiting'), 20); })]);
    expect(await soon(open())).toBe('refused');
    const db = { close: vi.fn() };
    asked[0].result = db;
    asked[0].onsuccess!();
    expect(await open()).toBe(db);
    expect(db.close).not.toHaveBeenCalled();
    expect(asked).toHaveLength(1);
  });
  it('is asked for once by all that keep something in it', async () => {
    const open = vi.fn(() => ({}) as { onblocked?: () => void });
    vi.stubGlobal('indexedDB', { open });
    const first = keepStore().get('a');
    await Promise.resolve();
    open.mock.results[0].value.onblocked!();
    await expect(first).rejects.toThrow('in use by another tab');
    await expect(keepStore().get('b')).rejects.toThrow('in use by another tab');
    expect(open).toHaveBeenCalledTimes(1);
  });
});
