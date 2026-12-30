// @vitest-environment jsdom
//
// Resonance structures of perhalates and of rings, Show Hint after a change of size, hidden bonds at repeat brackets, racemate IDs in Import SI, the
// colors of a table in a CDXML file, commas in a scheme read from a picture, a retrosynthetic arrow's head and the index of Find Structure in Files.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { visibleRepeatGroups } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Flow, type Resonance } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { Editor } from '../src/editor/editor';
import { drawHint } from '../src/editor/resonance-place';
import { readCdxml } from '../src/io/cdxml';
import { INDEX_VERSION, parseIndex } from '../src/library/file-index';
import { Doc, type Arrow, type Bond } from '../src/model';
import { arrowBox, bracketsAround } from '../src/objects';
import { Renderer } from '../src/render/renderer';
import { chemWord } from '../src/recognise/scheme-extras';
import { compoundHeading } from '../src/si/si-import';
import { findId } from '../src/si/si-import-spectra';

const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : () => undefined), set: () => true });
beforeAll(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never); window.requestAnimationFrame = () => 0; });
afterAll(() => { vi.restoreAllMocks(); });

const L = new Doc().style.bondLength, minus = { charge: -1 };
type At = [x: number, y: number, z?: number, more?: object];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: At[], bonds: [number, number, number?, Bond['display']?][]): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(ids[a], ids[b], order, display);
  });
  return doc;
}
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const check = (from: Doc, to: Doc) => checkAttempt(res(from), to, new Map([...from.atoms.keys()].map((id, k) => [id, [...to.atoms.keys()][k]])));

describe('resonance structures', () => {
  /** A central atom with an R group (or none) and oxygens, `doubles` of them on double bonds. */
  const oxo = (z: number, oxygens: number, doubles: number, group = false) => build([[0, 0, z, { charge: oxygens - 1 - doubles }],
    ...([[1, 0], [0, 1], [0, -1], [-1, 0]] as const).slice(0, oxygens).map(([x, y], k): At => [x, y, 8, k < doubles ? {} : minus]), ...(group ? [[-1, 0] as At] : [])],
  [...Array.from({ length: oxygens }, (_, k): [number, number, number] => [0, k + 1, k < doubles ? 2 : 1]), ...(group ? [[0, oxygens + 1] as [number, number]] : [])]);
  // X=O and X⁺–O⁻ are two drawings of one bond: IUPAC, Graphical Representation Standards for Chemical Structure Diagrams, Pure Appl. Chem. 2008, 80, 277, GR-8
  it.each([['perbromate', 35, 'Br⁺–O⁻'], ['periodate', 53, 'I⁺–O⁻'], ['perchlorate', 17, 'Cl⁺–O⁻']])('a %s with single bonds only is one of X=O', (_name, z, pair) => {
    for (const left of [0, 1, 2]) expect(check(oxo(z, 4, 3), oxo(z, 4, left)), `${left}`).toMatchObject({ ok: true });
    expect(check(oxo(z, 4, 3), oxo(z, 4, 0)).text).toContain(`It has ${pair} where`);
  });
  it.each([['selenonate', 34, 3, 2, true], ['perchlorate', 17, 4, 3, false], ['perbromate', 35, 4, 3, false], ['sulfonate', 16, 3, 2, true]] as const)('a %s drawn with single bonds only has its double-bonded ones listed', (_name, z, oxygens, doubles, group) => {
    const from = oxo(z, oxygens, 0, group), most = Math.max(...res(from).list.map((c) => c.pi.reduce((t, n) => t + n, 0)));
    expect(most).toBe(doubles);
    expect(check(from, oxo(z, oxygens, doubles, group))).toMatchObject({ ok: true });
  });
  it('two nitro groups say how many more there are from changing both', () => {
    // two for each nitro group, 2 × 2 = 4: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford 2012, chapter 7
    const nitro = (x: number, turn: number): At[] => [[x, 0, 7, { charge: 1 }], [x + turn, 0.6, 8], [x + turn, -0.6, 8, minus]];
    const r = res(build([[0, 0], [1, 0.5], [2, 0], ...nitro(-1, -1), ...nitro(3, 1)], [[0, 1], [1, 2], [0, 3], [3, 4, 2], [3, 5], [2, 6], [6, 7, 2], [6, 8]]));
    expect(r.list).toHaveLength(3);
    expect(r.notes.join()).toContain('1 more equivalent structure comes from changing more than one part at once');
    // (beside a sulfonate, 2 × 3 = 6, of which the drawing with S⁺–O⁻ is none: with its S=O bonds drawn, four of them are listed, and without, three)
    const beside = (z: number, doubles: number, charge = 2 - doubles) => res(build([[0, 0], [1, 0.5], ...nitro(-1, -1), [2, 0, z, { charge }], ...([[3, 0], [2, 1], [2, -1]] as const).map(([x, y], k): At => [x, y, 8, k < doubles ? {} : minus])],
      [[0, 1], [0, 2], [2, 3, 2], [2, 4], [1, 5], ...[0, 1, 2].map((k): [number, number, number] => [5, 6 + k, k < doubles ? 2 : 1])]));
    expect(beside(16, 2).notes.join()).toContain('2 more equivalent structures come');
    for (const z of [16, 34]) expect(beside(z, 0).notes.join(), `${z}`).toContain('3 more equivalent structures come');
    // (one nitro group has both of its own in the list)
    expect(res(build([[0, 0], ...nitro(1, 1)], [[0, 1], [1, 2, 2], [1, 3]])).notes).toEqual([]);
  });
  it('a wedge turned round at a ring CH that is no stereocenter is no other molecule', () => {
    // cyclohexanecarboxylate: both ways round its ring are alike (IUPAC, Graphical Representation of Stereochemical Configuration, Pure Appl. Chem. 2006, 78, 1897, ST-1.1)
    const ring = (first: boolean, way: 'wedge' | 'hashWedge', far?: 'para' | 'ortho', farWay: Bond['display'] = 'wedge') => build([[0, 0], [0.87, 0.5], [0.87, 1.5], [0, 2], [-0.87, 1.5], [-0.87, 0.5], [0, -1], [-0.87, -1.5, 8, first ? {} : minus], [0.87, -1.5, 8, first ? minus : {}],
      ...(far === 'para' ? [[0, 3, 17] as At] : far === 'ortho' ? [[1.74, 0, 17] as At] : [])],
    [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6, 1, way], [6, 7, first ? 2 : 1], [6, 8, first ? 1 : 2], ...(far ? [[far === 'para' ? 3 : 1, 9, 1, farWay] as [number, number, number, Bond['display']]] : [])]);
    expect(check(ring(true, 'wedge'), ring(false, 'hashWedge'))).toMatchObject({ ok: true });
    // (cis- and trans-4-chlorocyclohexanecarboxylate are two molecules, and so are the 2-chloro ones)
    for (const far of ['para', 'ortho'] as const) {
      expect(check(ring(true, 'wedge', far), ring(false, 'hashWedge', far)).text, far).toContain('points the other way');
      expect(check(ring(true, 'wedge', far), ring(false, 'wedge', far)), far).toMatchObject({ ok: true });
    }
    // (with a chlorine beside it on a plain bond the CH is a stereocenter)
    expect(check(ring(true, 'wedge', 'ortho', 'solid'), ring(false, 'hashWedge', 'ortho', 'solid')).text).toContain('points the other way');
  });
  it('a wedge on a bridged ring is kept', () => {
    // tropane-3-carboxylate has an endo (3α) and an exo (3β) form, two molecules, as tropine and pseudotropine are: NIST WebBook C120296 (endo) and ChEBI:15742 (exo)
    const tropane = (first: boolean, way: 'wedge' | 'hashWedge') => build([[-1, 0], [-0.9, 1], [0, 1.6], [0.9, 1], [1, 0], [0.5, -0.9], [-0.5, -0.9], [0, 0.4, 7], [0, 2.6], [-0.87, 3.1, 8, first ? {} : minus], [0.87, 3.1, 8, first ? minus : {}]],
      [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [0, 7], [7, 4], [2, 8, 1, way], [8, 9, first ? 2 : 1], [8, 10, first ? 1 : 2]]);
    expect(check(tropane(true, 'wedge'), tropane(false, 'hashWedge')).text).toContain('points the other way');
    expect(check(tropane(true, 'wedge'), tropane(false, 'wedge'))).toMatchObject({ ok: true });
  });
  it('a wedge on a ring across from a double bond or an H-dot is kept', () => {
    // 4-methylcyclohexylideneacetate has an axis of chirality (IUPAC Recommendations 2013, P-92.1.2.1.2.1)
    const ylidene = (first: boolean, way: 'wedge' | 'hashWedge', end: At[]) => build([[0, 0], [0.87, 0.5], [0.87, 1.5], [0, 2], [-0.87, 1.5], [-0.87, 0.5], [0, -1], [-0.87, -1.5, 8, first ? {} : minus], [0.87, -1.5, 8, first ? minus : {}], ...end],
      [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6, 1, way], [6, 7, first ? 2 : 1], [6, 8, first ? 1 : 2], [3, 9, 2], ...end.slice(1).map((_, k): [number, number] => [9, 10 + k])]);
    const says = (end: At[]) => check(ylidene(true, 'wedge', end), ylidene(false, 'hashWedge', end));
    expect(says([[0, 3], [0.87, 3.5]]).text).toContain('points the other way');
    // (not with two methyls, or an oxygen, at its far end)
    expect(says([[0, 3], [0.87, 3.5], [-0.87, 3.5]])).toMatchObject({ ok: true });
    expect(says([[0, 3, 8]])).toMatchObject({ ok: true });
    const dotted = (first: boolean, way: 'wedge' | 'hashWedge') => { const doc = ylidene(first, way, [[0, 3, 8]]), ids = [...doc.atoms.keys()]; doc.edit('Dot', () => { doc.updateBond(doc.bondBetween(ids[3], ids[9])!.id, { order: 1 }); doc.updateAtom(ids[3], { hDot: 'dot' }); }); return doc; };
    expect(check(dotted(true, 'wedge'), dotted(false, 'hashWedge')).text).toContain('points the other way');
  });
  it('an iodonium phenolate or ylide has no double bond from carbon to iodine', () => {
    // no source needed: as those drawn with no iodine beside them are graded, a phenolate over its ring carbanions
    const phenolate = (z: number) => build([[0, 0], [0.87, 0.5], [0.87, 1.5], [0, 2], [-0.87, 1.5], [-0.87, 0.5], [0, -1, 8, minus], [0, 3, z, { charge: 1 }], [0.87, 3.5]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6], [3, 7], [7, 8]]);
    const ylide = (z: number) => build([[0, 0, z, { charge: 1 }], [-1, 0], [0.87, 0.5, 6, minus], [1.74, 0], [1.74, -1, 8], [2.6, 0.5], [0.87, 1.5], ...(z === 34 ? [[0, -1] as At] : [])], [[0, 1], [0, 2], [2, 3], [3, 4, 2], [3, 5], [2, 6], ...(z === 34 ? [[0, 7] as [number, number]] : [])]);
    for (const doc of [phenolate(53), phenolate(35), ylide(53), ylide(17), ylide(34)]) for (const c of res(doc).list) {
      expect(c.why).not.toMatch(/⁺–O⁻/);
      expect(c.pi.filter((n, b) => n && [...res(doc).base.bonds.values()][b] && [17, 34, 35, 53].some((z) => { const bd = [...res(doc).base.bonds.values()][b]; return doc.atoms.get(bd.a1)?.z === z || doc.atoms.get(bd.a2)?.z === z; }))).toEqual([]);
    }
  });
  it('Show Hint takes its arrow away after the structure was made larger', () => {
    // no source needed: where an arrow is
    const made = () => {
      const doc = build([[0, 0], [1, 0], [1.5, 0.87, 8], [1.5, -0.87, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]]), ids = [...doc.atoms.keys()];
      const flows: Flow[] = [{ from: { kind: 'atom', id: ids[3] }, to: { kind: 'bond', id: doc.bondBetween(ids[1], ids[3])!.id }, k: 2 }];
      return { doc, flows, first: drawHint(doc, flows, plainMeasure) };
    };
    const left = (change: (doc: Doc, id: number) => void) => { const { doc, flows, first } = made(), id = first.arrows[0].id; change(doc, id); drawHint(doc, flows, plainMeasure, [first]); return [doc.arrows.has(id), doc.arrows.size, doc.shapes.size]; };
    const shapes = made().doc.shapes.size, scale = (f: number, alone = false) => left((doc, id) => {
      const host = document.createElement('div'), scene = document.createElement('canvas'), over = document.createElement('canvas');
      host.append(scene, over);
      const ed = new Editor(doc, new Renderer(scene, over), host);
      if (alone) ed.setSelection({ atoms: new Set(doc.atoms.keys()) }); else ed.selectAll();
      ed.scaleSelection(f);
      expect(doc.arrows.get(id)!.headLength === made().first.arrows[0].headLength).toBe(alone);
    });
    for (const f of [0.5, 1.05, 1.6, 3]) expect(scale(f), `${f}`).toEqual([false, 1, shapes]);
    // (one changed by hand stays)
    expect(left((doc, id) => doc.edit('Bend', () => { const r = doc.arrows.get(id)!; doc.updateArrow(id, r.bez ? { bez: r.bez.map((p) => ({ x: p.x, y: p.y + 0.02 })) } : { sweep: r.sweep + 5 }); })).slice(0, 2)).toEqual([true, 2]);
    expect(left((doc, id) => doc.edit('Head', () => doc.updateArrow(id, { headLength: 9 }))).slice(0, 2)).toEqual([true, 2]);
  });
});

describe('repeat brackets, files and schemes', () => {
  it('a hidden atom’s bond does not cross a repeat bracket that shows', () => {
    // no source needed: which bonds are seen to cross
    const crossing = (hidden: boolean) => {
      const doc = build([[0, 0], [1, 0], [2, 0], [3, 0], [1, 1.4, 6, { hidden }]], [[0, 1], [1, 2], [2, 3], [1, 4]]);
      doc.edit('Brackets', () => { const [l, r] = bracketsAround({ x1: 200 + 0.5 * L, y1: 200 - L, x2: 200 + 2.5 * L, y2: 200 + L }, 'square'); doc.addShape({ ...l, grp: 1 }); doc.addShape({ ...r, grp: 1, repeat: 'n' }); });
      return visibleRepeatGroups(doc)[0].crossing.length;
    };
    expect([crossing(false), crossing(true)]).toEqual([3, 2]);
  });
  // no source needed: the text of a heading; the prefixes are IUPAC Recommendations 2013, P-93.1.3
  it.each(['(1RS,2SR)-3a', '(1R,2S)-3a', '(3R*,4S*)-3a', '(2E)-3a', '(RS)-3a', '(1R*,2S*)-3a', '(R)-3a', '(2E,4aS)-3a', '(±)-(1R,2S)-3a', '(1R,2S)-rel-3a', 'rac-(1R,2S)-3a'])('Import SI reads %s in a heading as compound 3a', (id) => {
    expect(compoundHeading(`Ethyl 2-hydroxycyclohexane-1-carboxylate (${id})`)).toEqual(['Ethyl 2-hydroxycyclohexane-1-carboxylate', '3a']);
  });
  it('a spectrum’s compound is not a locant of its name', () => {
    // no source needed: which number is the compound's
    for (const [text, id] of [['1H NMR of (2R)-2,3-dihydroxypropanal (4b)', '4b'], ['1H NMR of (2S,3R)-2,3-dibromobutane (7)', '7'], ['(4S)-4,5-Dihydrooxazole 9a, 13C NMR', '9a'], ['(S)-2-Methylbutanol (7)', '7'], ['1H NMR of (1R,2S)-3', '3'], ['(1RS,2SR)-3, 13C NMR', '3'], ['(R)-3-rac', '3']]) expect(findId(text, ['1', '2', '3', '4', '7', '4b', '9a']), text).toBe(id);
  });
  it('a color on a table of a CDXML file is its lines’ color', () => {
    // no source needed: colors
    const read = (own: string, border: string) => {
      const xml = `<?xml version="1.0"?><CDXML><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/><color r="1" g="0" b="0"/><color r="0" g="0" b="1"/></colortable><page id="1"><table id="5" ${own}BoundingBox="0 0 100 40"><page id="6" BoundingBox="0 0 50 20">${border}<t><s font="3" size="10" face="0">a</s></t></page></table></page></CDXML>`;
      return [...readCdxml(xml).doc.shapes.values()].find((s) => s.kind === 'table')?.color;
    };
    expect(read('color="4" ', '')).toBe('#ff0000');
    expect(read('color="4" ', '<border Side="top" LineWidth="1"/>')).toBe('#ff0000');
    // (all four sides have a color of their own; with one left out there are two colors, and the table keeps the style's)
    const sides = (list: string[]) => list.map((s) => `<border Side="${s}" LineWidth="1" color="5"/>`).join('');
    expect(read('color="4" ', sides(['top', 'left', 'bottom', 'right']))).toBe('#0000ff');
    expect(read('color="4" ', sides(['top']))).toBeUndefined();
    expect(read('color="4" ', sides(['top', 'left', 'bottom', 'right']).replaceAll('"5"', '"0"'))).toBeUndefined();
    expect(read('', '')).toBeUndefined();
  });
  // no source needed: two reagents are two
  it.each(['Ph2POEt,MeI', 'Ph2POEt,AcOH', 'Ph2POMe,HCl', 'Ph2POEt,NaH', 'Me3SiCl,THF', 'tBuMe2SiCl,DMF', 'Ph3SiCl,Et3N', 'Me3SiCl,DBU', 'TMSCl,Et3N', 'Ph2POEt,NaHCO3', '(CH3)3SiCl,THF'])('a scheme read from a picture keeps the comma of %s', (t) => { expect(chemWord(t)).toBe(t); });
  it('and reads a subscript where the formula needs one', () => { expect([chemWord('Me2SiCl,'), chemWord('Ph2SiCl,'), chemWord('PhSiCl,H'), chemWord('Me,SiCl')]).toEqual(['Me2SiCl,', 'Ph2SiCl,', 'PhSiCl2H', 'Me2SiCl']); });
  it('the box of a retrosynthetic arrow holds the arms of its head', () => {
    // no source needed: geometry. The arms reach the head's width past the shafts, half of shaftSpacing from the middle
    const r = { id: 1, kind: 'plain', tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, headLength: 8, headWidth: 5, shaftSpacing: 6 } as unknown as Arrow, b = arrowBox(r);
    expect(b.y1).toBeLessThanOrEqual(-8);
    expect(b.y2).toBeGreaterThanOrEqual(8);
  });
  it('a damaged entry of the search index is left out and read again', () => {
    // no source needed: which entries are kept
    const good = { spot: { kind: 'slide', slide: 2 }, atoms: [1, 2], smiles: 'C' }, file = (structure: unknown, more = {}) => ({ size: 1, modified: 1, read: 1, structures: [structure], ...more });
    const files = { '/good': file(good), '/cell': file({ ...good, spot: { kind: 'cell', sheet: 0, sheetName: 'A', row: 1, col: 1 } }), '/figure': file({ ...good, spot: { kind: 'figure', object: 3, n: 1 } }), '/failed': { size: 1, modified: 1, read: 1, structures: [], error: 'x' },
      '/kind': file({ ...good, spot: { kind: 'moon' } }), '/slide': file({ ...good, spot: { kind: 'slide', slide: 'two' } }), '/atoms': file({ ...good, atoms: ['1'] }), '/error': file(good, { error: {} }), '/read': file(good, { read: 'now' }) };
    expect(Object.keys(parseIndex(JSON.stringify({ version: INDEX_VERSION, files })).files)).toEqual(['/good', '/cell', '/figure', '/failed']);
  });
});
