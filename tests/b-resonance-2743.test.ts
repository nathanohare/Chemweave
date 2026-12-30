// Small faults in Practice Resonance Structures, Show Hint, repeat brackets, Electron Count and the index of Find Structure in Files (coordinators #2736,
// #2738, #2740 and #2743). Each failed before its fix.
import { describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { unpairedRepeats, unpairedRepeatText, visibleRepeatGroups } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Flow, type Resonance } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { drawHint } from '../src/editor/resonance-place';
import { INDEX_VERSION, parseIndex } from '../src/library/file-index';
import { Doc, type Bond, type Shape } from '../src/model';

const L = new Doc().style.bondLength, minus = { charge: -1 };
type At = [x: number, y: number, z?: number, more?: object];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: At[], bonds: [number, number, number?, Bond['display']?][], doc = new Doc()): Doc {
  doc.edit('Draw', () => {
    const ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(ids[a], ids[b], order, display);
  });
  return doc;
}
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const check = (from: Doc, to: Doc) => checkAttempt(res(from), to, new Map([...from.atoms.keys()].map((id, k) => [id, [...to.atoms.keys()][k]])));

describe('Resonance Structures', () => {
  it('counts the structures of a molecule with two separate parts together', () => {
    // (1,3-dinitropropane: two for each nitro group, independent of each other, 2 × 2 = 4: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed.,
    // Oxford 2012, chapter 7)
    const nitro = (x: number, turn: number): At[] => [[x, 0, 7, { charge: 1 }], [x + turn, 0.6, 8], [x + turn, -0.6, 8, minus]];
    const doc = build([[0, 0], [1, 0.5], [2, 0], ...nitro(-1, -1), ...nitro(3, 1)], [[0, 1], [1, 2], [0, 3], [3, 4, 2], [3, 5], [2, 6], [6, 7, 2], [6, 8]]);
    const list = res(doc).list;
    expect(list.every((c) => c.why.startsWith('It is one of 4 equivalent')), list.map((c) => c.why).join('\n')).toBe(true);
    // (and with a ketone between them, whose C=O has one best structure)
    const ketone = build([[0, 0], [1, 0.5], [2, 0], ...nitro(-1, -1), ...nitro(3, 1), [1, 1.5, 8]], [[0, 1], [1, 2], [0, 3], [3, 4, 2], [3, 5], [2, 6], [6, 7, 2], [6, 8], [1, 9, 2]]);
    expect(res(ketone).list[0].why).toContain('one of 4 equivalent');
  });
});

describe('Practice Resonance Structures', () => {
  /** A central atom with an R group (or none) and oxygens, `doubles` of them on double bonds. */
  const oxo = (z: number, oxygens: number, doubles: number, group: boolean) => build([[0, 0, z, { charge: oxygens - 1 - doubles }],
    ...([[1, 0], [0, 1], [0, -1], [-1, 0]] as const).slice(0, oxygens).map(([x, y], k): At => [x, y, 8, k < doubles ? {} : minus]), ...(group ? [[-1, 0] as At] : [])],
  [...Array.from({ length: oxygens }, (_, k): [number, number, number] => [0, k + 1, k < doubles ? 2 : 1]), ...(group ? [[0, oxygens + 1] as [number, number]] : [])]);
  it('takes a selenonate with Se²⁺ and a perchlorate with Cl³⁺', () => {
    // (Se=O and Se⁺–O⁻, Cl=O and Cl⁺–O⁻ are two drawings of one bond, as S=O is: IUPAC, Graphical Representation Standards for Chemical Structure
    // Diagrams, Pure Appl. Chem. 2008, 80, 277, GR-8)
    expect(check(oxo(34, 3, 2, true), oxo(34, 3, 0, true))).toMatchObject({ ok: true });
    expect(check(oxo(17, 4, 3, false), oxo(17, 4, 0, false))).toMatchObject({ ok: true });
    for (const left of [2, 1]) expect(check(oxo(17, 4, 3, false), oxo(17, 4, left, false)), `${left} Cl=O`).toMatchObject({ ok: true });
    expect(check(oxo(34, 3, 2, true), oxo(34, 3, 0, true)).text).toContain('It has Se⁺–O⁻ where');
    expect(check(oxo(16, 3, 2, true), oxo(16, 3, 0, true)).text).toContain('It has S⁺–O⁻ or P⁺–O⁻ where');
    // (an acyl chloride's Cl⁺=C–O⁻ and a thioester's S⁺=C–O⁻ are no such drawing: minor structures, the chloride's lone pair giving little and the C=O lost: Clayden,
    // Greeves and Warren, 2nd ed., chapter 10)
    for (const z of [17, 16]) {
      const acyl = (moved: boolean) => build([[0, 0], [1, 0], [1.5, 0.87, 8, moved ? minus : {}], [1.5, -0.87, z, moved ? { charge: 1 } : {}], ...(z === 16 ? [[2.5, -0.87] as At] : [])],
        [[0, 1], [1, 2, moved ? 1 : 2], [1, 3, moved ? 2 : 1], ...(z === 16 ? [[3, 4] as [number, number]] : [])]);
      expect(check(acyl(false), acyl(true)).text, `${z}`).toContain('minor structure');
    }
  });
  it('takes a wedge turned round at an atom that is no stereocenter', () => {
    // isobutyrate: its CH has two methyls, so a wedge to one of them says nothing (IUPAC, Graphical Representation of Stereochemical Configuration, Pure Appl. Chem. 2006, 78, 1897, ST-1.1)
    const acid = (first: boolean, way: 'wedge' | 'hashWedge', far?: number) => build([[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [-0.87, 1.5, 8, first ? {} : minus], [0.87, 1.5, 8, first ? minus : {}], ...(far ? [[-1.74, 0, far] as At] : [])],
      [[0, 1], [0, 2, 1, way], [0, 3], [1, 4, first ? 2 : 1], [1, 5, first ? 1 : 2], ...(far ? [[2, 6] as [number, number]] : [])]);
    expect(check(acid(true, 'wedge'), acid(false, 'hashWedge'))).toMatchObject({ ok: true });
    // (with a chlorine on one of the methyls it is one)
    expect(check(acid(true, 'wedge', 17), acid(false, 'hashWedge', 17)).text).toContain('points the other way');
    expect(check(acid(true, 'wedge', 17), acid(false, 'wedge', 17))).toMatchObject({ ok: true });
    // (nor where the two chains have other numbers on their repeat brackets, (CH2)3CH3 and (CH2)5CH3)
    const chains = (first: boolean, way: 'wedge' | 'hashWedge', counts: string[]) => {
      const doc = build([[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [-0.87, 1.5, 8, first ? {} : minus], [0.87, 1.5, 8, first ? minus : {}], [-1.74, 0], [1.74, 0]],
        [[0, 1, 1, way], [0, 2], [0, 3], [1, 4, first ? 2 : 1], [1, 5, first ? 1 : 2], [2, 6], [3, 7]]);
      doc.edit('Brackets', () => counts.forEach((repeat, k) => {
        const at = (x: number) => 200 + (k ? 0.87 + x : -0.87 + x) * L, up = 200 - 1.1 * L, down = 200 + 0.1 * L;
        doc.addShape({ kind: 'bracket', x1: at(-0.4), y1: down, x2: at(-0.4), y2: up, bracketPair: k + 1 });
        doc.addShape({ kind: 'bracket', x1: at(0.4), y1: up, x2: at(0.4), y2: down, bracketPair: k + 1, repeat });
      }));
      expect(visibleRepeatGroups(doc).map((g) => g.inner.length)).toEqual(counts.map(() => 1));
      return doc;
    };
    expect(check(chains(true, 'wedge', ['3', '5']), chains(false, 'hashWedge', ['3', '5'])).text).toContain('points the other way');
    expect(check(chains(true, 'wedge', []), chains(false, 'hashWedge', []))).toMatchObject({ ok: true });
    // (nor where the two groups are alike but for a wedge on either of them, or are an (E)- and a (Z)-propenyl group)
    const two = (first: boolean, way: 'wedge' | 'hashWedge', on: number) => build([[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [-0.87, 1.5, 8, first ? {} : minus], [0.87, 1.5, 8, first ? minus : {}], [-1.74, 0, 17], [-0.87, -1.5], [1.74, 0, 17], [0.87, -1.5]],
      [[0, 1, 1, way], [0, 2], [0, 3], [1, 4, first ? 2 : 1], [1, 5, first ? 1 : 2], [2, 6, 1, on === 0 ? 'wedge' : 'solid'], [2, 7], [3, 8, 1, on === 1 ? 'wedge' : 'solid'], [3, 9]]);
    for (const on of [0, 1]) expect(check(two(true, 'wedge', on), two(false, 'hashWedge', on)).text, `${on}`).toContain('points the other way');
    const ez = (first: boolean, way: 'wedge' | 'hashWedge') => build([[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [-0.87, 1.5, 8, first ? {} : minus], [0.87, 1.5, 8, first ? minus : {}], [-0.87, -1.5], [-1.74, -2], [0.87, -1.5], [0, -2]],
      [[0, 1, 1, way], [0, 2], [0, 3], [1, 4, first ? 2 : 1], [1, 5, first ? 1 : 2], [2, 6, 2], [6, 7], [3, 8, 2], [8, 9]]);
    expect(check(ez(true, 'wedge'), ez(false, 'hashWedge')).text).toContain('points the other way');
  });
  it('Show Hint keeps an arrow nudged by a tenth of a point', () => {
    // no source needed: where an arrow is
    const { doc, flows } = hinted(), first = drawHint(doc, flows, plainMeasure), a = first.arrows[0];
    const nudged = (by: number) => {
      const now = doc.arrows.get(a.id)!, pin = structuredClone(now.pin!);
      pin.tail!.at.x += by / (pin.tail!.len ?? L);
      doc.edit('Nudge', () => doc.updateArrow(a.id, { tail: { x: now.tail.x + by, y: now.tail.y }, head: { x: now.head.x + by, y: now.head.y }, pin }));
    };
    nudged(0.1);
    drawHint(doc, flows, plainMeasure, [first]);
    expect(doc.arrows.has(a.id)).toBe(true);
    // (one left as it was goes)
    const again = hinted(), one = drawHint(again.doc, again.flows, plainMeasure);
    drawHint(again.doc, again.flows, plainMeasure, [one]);
    expect(again.doc.arrows.has(one.arrows[0].id)).toBe(false);
  });
});

/** Acetate, and the arrow that moves one of its lone pairs into a π bond. */
function hinted(): { doc: Doc; flows: Flow[] } {
  const doc = build([[0, 0], [1, 0], [1.5, 0.87, 8], [1.5, -0.87, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]]), ids = [...doc.atoms.keys()];
  return { doc, flows: [{ from: { kind: 'atom', id: ids[3] }, to: { kind: 'bond', id: doc.bondBetween(ids[1], ids[3])!.id } }] };
}

describe('repeat brackets', () => {
  // no source needed: which brackets are drawn as a pair
  /** A square bracket from (x, y1) to (x, y2) in bond lengths, its lips to the right or the left. */
  const bracket = (doc: Doc, x: number, right: boolean, more: Partial<Shape> = {}): Shape => {
    const y = [200 - L, 200 + L], [y1, y2] = right ? [y[1], y[0]] : y;
    return doc.edit('Bracket', () => doc.addShape({ kind: 'bracket', style: 'square', x1: 200 + x * L, y1, x2: 200 + x * L, y2, ...more } as never))!;
  };
  it('pair although a hidden structure’s bond runs through one', () => {
    // (a chain that ends inside the left bracket, and another structure's bond across that bracket)
    const paired = (hidden: boolean) => {
      const doc = build([[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 1], [1, 2], [2, 3]]);
      build([[-1, 0.5, 6, { hidden }], [-0.2, 0.5, 6, { hidden }]], [[0, 1]], doc);
      bracket(doc, -0.5, true); bracket(doc, 2.5, false, { repeat: 'n' });
      return unpairedRepeats(doc).length === 0;
    };
    expect(paired(true)).toBe(true);
    expect(paired(false)).toBe(false);
  });
  it('marked ‡ or 2+ and on their own are not said to miss a repeat count', () => {
    const said = (repeat: string) => {
      const doc = build([[0, 0], [1, 0]], [[0, 1]]);
      bracket(doc, 0.5, true, { repeat });
      return unpairedRepeats(doc).map(unpairedRepeatText);
    };
    expect(said('‡')).toEqual(['The bracket labeled ‡ has no partner facing it.']);
    expect(said('2+')).toEqual(['The bracket labeled 2+ has no partner facing it, so its charge isn\'t counted.']);
    expect(said('n')).toEqual(['The repeat bracket labeled n has no partner facing it, so it isn\'t counted.']);
  });
});

describe('Electron Count', () => {
  it('reads the I3 of a zincate’s potassium salt as a triiodide', () => {
    // (zinc is 2+ in its compounds: Housecroft and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2018, chapter 21)
    const count = (label: string) => { const doc = build([[0, 0, 6, { label }]], []); return countElectrons(doc, [...doc.atoms.keys()][0])[0]?.oxidation; };
    expect(count('K3[ZnCl4]I3')).toBe(2);
    expect(count('K[Ni(NH3)6]I3')).toBe(2);
    // (three iodides beside an ammine of cobalt(III), as in [Co(NH3)5Cl]Cl2)
    expect(count('K[Co(NH3)5Cl]I3')).toBe(3);
  });
});

describe('the index of Find Structure in Files', () => {
  it('leaves out a file whose structures are damaged, so that it is read again', () => {
    // no source needed: which entries are kept
    const file = (structure: unknown) => ({ size: 1, modified: 1, read: 1, structures: [structure] });
    const good = { spot: { kind: 'drawing' }, atoms: [1], smiles: 'C' };
    const files = { '/good': file(good), '/isomer': file({ ...good, isomer: 5 }), '/null': file(null), '/smiles': file({ ...good, smiles: {} }) };
    expect(Object.keys(parseIndex(JSON.stringify({ version: INDEX_VERSION, files })).files)).toEqual(['/good']);
  });
});
