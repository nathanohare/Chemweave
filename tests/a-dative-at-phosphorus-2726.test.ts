// @vitest-environment jsdom
//
// A stereocenter that gives its lone pair to a metal or boron (a phosphine, a sulfoxide): its shape is read with the metal as the
// fourth group, wherever that stands.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { answerTo, questionsOf, stereoJobOf } from '../src/chem/live-stereo';
import { toMolfile } from '../src/chem/molfile';
import { stereoTags } from '../src/chem/stereo';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { Doc, type BondDisplay } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const engine = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '').molblock);
const shown = (doc: Doc, id: number): string => {
  // (the free ligand's letters, as Settings can have them; with the metal counted: a-donor-metal-counted-2726)
  const q = stereoJobOf(doc, new Set(doc.atoms.keys()), true);
  if (!q) return '';
  const got = new Map(questionsOf(q).map(({ key, job }) => [key, stereoTags(RDKit, job.molblock, job.skip, undefined, job.generic)]));
  return answerTo(q, (key) => got.get(key))!.atoms.filter(([k]) => q.map[k] === id).map(([, l]) => l).join();
};

/** A group on the center: an element, a label, or O double bonded; the wedge or hash on its bond; the direction it stands in, in degrees from the right, counterclockwise. */
interface Group { is: number | string; at: number; mark?: BondDisplay; end?: number }
function center(z: number, groups: Group[], acceptor?: { is: number | string; at: number }): { doc: Doc; id: number } {
  const doc = new Doc(), put = (is: number | string, at: number, r = 20) => { const x = r * Math.cos(at * Math.PI / 180), y = -r * Math.sin(at * Math.PI / 180); return typeof is === 'number' ? doc.addAtom(x, y, is).id : doc.addAtom(x, y, 6, { label: is }).id; };
  const id = doc.edit('Draw', () => {
    const p = doc.addAtom(0, 0, z).id;
    for (const g of groups) {
      const a = put(g.is === '=O' ? 8 : g.is, g.at);
      doc.addBond(p, a, g.is === '=O' ? 2 : 1, g.mark ?? 'solid');
      if (g.end) doc.addBond(a, put(g.end, g.at + 20, 34));
    }
    if (acceptor) doc.addBond(p, put(acceptor.is, acceptor.at), 1, 'dative');
    return p;
  });
  return { doc, id };
}

const swaps = (order: number[]): number => order.reduce((n, x, i) => n + order.slice(i + 1).filter((y) => y < x).length, 0);
const orders = (xs: number[]): number[][] => (xs.length < 2 ? [xs] : xs.flatMap((x) => orders(xs.filter((y) => y !== x)).map((r) => [x, ...r])));

describe('a stereocenter that gives its lone pair to a metal', () => {
  it('is the same structure wherever the metal and the wedge stand', () => {
    // (no source needed: one shape drawn many ways. Turning the four groups round by one place, or swapping two, or a hash for a wedge, each turns it over)
    const found = new Map<number, Set<string>>([[0, new Set()], [1, new Set()]]);
    // (a cross; a five- and a four-membered chelate ring with its outside bonds 120° apart; a chain with both groups on one side)
    for (const angles of [[0, 90, 180, 270], [54, 120, 240, 306], [45, 120, 240, 315], [90, 180, 300, 330]]) for (const order of orders([0, 1, 2, 3])) for (let w = 0; w < 4; w++) for (const mark of ['wedge', 'hashWedge'] as const) for (const pair of [false, true]) {
      // (group 0 is the metal, which carries no mark; with `pair`, the next group round has the opposite one)
      const next = (w + 1) % 4, other = mark === 'wedge' ? 'hashWedge' : 'wedge';
      if (order[w] === 0 || (pair && order[next] === 0)) continue;
      const groups = order.flatMap((g, i): Group[] => (g ? [{ is: 6, at: angles[i], end: [0, 0, 9, 17][g], mark: i === w ? mark : pair && i === next ? other : undefined }] : []));
      found.get((swaps(order) + w + (mark === 'wedge' ? 0 : 1)) % 2)!.add(engine(center(15, groups, { is: 46, at: angles[order.indexOf(0)] }).doc));
    }
    const [one, two] = [...found.values()].map((s) => [...s]);
    expect(one).toHaveLength(1);
    expect(two).toHaveLength(1);
    expect(one[0]).toMatch(/P@/);
    expect(two[0]).toMatch(/P@/);
    expect(one[0]).not.toBe(two[0]);
  });

  it('shows the letter of the ligand on its own, wherever the metal stands', () => {
    // (by hand, IUPAC 2013 recommendations, P-92.2.1 and P-93.3.4.1: phenyl, ethyl, methyl, then the lone pair, which is where the metal is. With methyl
    // on a wedge, seen from the side away from the metal, phenyl, ethyl and methyl go round counterclockwise: S)
    for (const metal of [46, 'PtCl2', 'BH3']) for (const [methyl, phenyl, ethyl, to] of [[90, 30, 150, 270], [90, 0, 180, 270], [270, 200, 340, 90], [240, 120, 306, 54]]) {
      const drawn = (mark: BondDisplay, swap = false) => { const { doc, id } = center(15, [{ is: 6, at: methyl, mark }, { is: 'Ph', at: swap ? ethyl : phenyl }, { is: 'Et', at: swap ? phenyl : ethyl }], { is: metal, at: to }); return shown(doc, id); };
      expect([drawn('wedge'), drawn('hashWedge'), drawn('wedge', true)], `${metal} at ${to}`).toEqual(['S', 'R', 'R']);
    }
    // (a sulfoxide bonded through sulfur is read the same way)
    const sulfoxide = (to: number) => { const { doc, id } = center(16, [{ is: '=O', at: to + 180 }, { is: 6, at: to - 90, mark: 'wedge' }, { is: 'Et', at: to + 90 }], { is: 46, at: to }); return shown(doc, id); };
    expect(sulfoxide(90)).toMatch(/^[RS]$/);
    expect(new Set([0, 90, 200].map(sulfoxide)).size).toBe(1);
  });

  it('leaves alone what the four bonds do not tell', () => {
    // (a wedge across from a hash; a wavy bond; a phosphine between two metals)
    const marks = (m: (BondDisplay | undefined)[]) => center(15, [0, 180, 270].map((at, i): Group => ({ is: 6, at, end: [0, 9, 17][i], mark: m[i] })), { is: 46, at: 90 }).doc;
    expect(engine(marks(['wedge', 'hashWedge']))).not.toMatch(/@/);
    expect(engine(marks(['wavy']))).not.toMatch(/@/);
    const doc = marks(['wedge']);
    doc.edit('Draw', () => doc.addBond(1, doc.addAtom(-20, -20, 46).id, 1, 'dative'));
    expect(() => engine(doc)).not.toThrow();
  });

  it('is the same with bonds a degree out of line, from the ligand alone and with the arrow drawn from the metal', () => {
    // (no source needed: the same drawing with its bonds in line)
    const drawn = (methyl: number) => center(15, [{ is: 6, at: methyl, mark: 'wedge' }, { is: 'Ph', at: 180 }, { is: 'Et', at: 270 }], { is: 46, at: 90 });
    const want = drawn(0), smiles = engine(want.doc), letter = shown(want.doc, want.id);
    expect(letter).toMatch(/^[RS]$/);
    for (const methyl of [-1.5, -0.5, 0.3, 0.5, 0.9, 1.5]) { const d = drawn(methyl); expect([engine(d.doc), shown(d.doc, d.id)], String(methyl)).toEqual([smiles, letter]); }
    const across = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 9, at: 210 }, { is: 17, at: 330 }], { is: 46, at: 270 }), all = engine(across.doc);
    expect(all).toMatch(/P@/);
    const ligand = [...across.doc.atoms.values()].filter((a) => a.z !== 46).map((a) => a.id);
    expect(`${canonical(toMolfile(across.doc, ligand, '').molblock)}.[Pd]`).toBe(all);
    const arrow = [...across.doc.bonds.values()].find((b) => b.display === 'dative')!, metal = arrow.a2;
    across.doc.edit('Turn', () => { across.doc.removeBond(arrow.id); across.doc.addBond(metal, across.id, 1, 'dative'); });
    expect(engine(across.doc)).toBe(all);
  });

  it('leaves the S of an S(O) label to its own three bonds when the arrow is drawn at its O', () => {
    // (no source needed: the same label with no metal)
    const drawn = (to?: number, from = false) => {
      const doc = new Doc();
      const id = doc.edit('Draw', () => {
        const s = doc.addAtom(0, 0, 16, { label: 'S(O)' }).id;
        doc.addBond(s, doc.addAtom(17, -10, 6).id, 1, 'wedge');
        doc.addBond(s, doc.addAtom(-17, -10, 6, { label: 'Et' }).id);
        if (to !== undefined) { const m = doc.addAtom(30 * Math.cos(to * Math.PI / 180), -30 * Math.sin(to * Math.PI / 180), 46).id; const b = from ? doc.addBond(m, s, 1, 'dative')! : doc.addBond(s, m, 1, 'dative')!; doc.updateBond(b.id, from ? { endAttach: 2 } : { beginAttach: 2 }); }
        return s;
      });
      return shown(doc, id);
    };
    const alone = drawn();
    expect(alone).toMatch(/^[RS]$/);
    for (const to of [45, 90, 135, 180, 225, 270, 315]) for (const from of [false, true]) expect(drawn(to, from), `${to} ${from}`).toBe(alone);
  });

  it('is read from the ligand alone beside a sugar drawn as a chair', () => {
    // (no source needed: the ligand with and without the sugar)
    const { doc } = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 9, at: 210 }, { is: 17, at: 330 }], { is: 46, at: 270 });
    const ligand = [...doc.atoms.values()].filter((a) => a.z !== 46).map((a) => a.id), had = new Set(doc.atoms.keys()), want = canonical(toMolfile(doc, ligand, '').molblock);
    expect(want).toMatch(/P@/);
    doc.edit('Sugar', () => placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    const sugar = [...doc.atoms.keys()].filter((id) => !had.has(id));
    expect(canonical(toMolfile(doc, [...ligand, ...sugar], '').molblock).split('.')).toContain(want);
  });
});
