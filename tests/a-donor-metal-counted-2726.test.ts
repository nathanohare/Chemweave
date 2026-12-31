// @vitest-environment jsdom
//
// A stereocenter that gives its lone pair to a metal or boron (a phosphine, a sulfoxide): its shape is read with the metal as the
// fourth group, wherever that stands, and its R or S counts the metal or, by a setting, is the free ligand's.
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answerTo, LiveStereo, questionsOf, stereoJobOf } from '../src/chem/live-stereo';
import { atomSymbol, metalCounted, metalCountedText } from '../src/chem/held-ligand';
import { toMolfile } from '../src/chem/molfile';
import { setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import { atomStereoText, donorStereo, stereoTags } from '../src/chem/stereo';
import { Doc, type BondDisplay } from '../src/model';
import { analysisHtml } from '../src/ui/analysis-panel';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
afterEach(() => { donorStereo.free = false; });
const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const engine = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '').molblock);
const shown = (doc: Doc, id: number): string => {
  const q = stereoJobOf(doc, new Set(doc.atoms.keys()));
  if (!q) return '';
  const got = new Map(questionsOf(q).map(({ key, job }) => [key, stereoTags(RDKit, job.molblock, job.skip, undefined, job.generic)]));
  return answerTo(q, (key) => got.get(key))!.atoms.filter(([k]) => q.map[k] === id).map(([, l]) => l).join();
};
const both = (doc: Doc, id: number): string => { donorStereo.free = false; const metal = shown(doc, id); donorStereo.free = true; const free = shown(doc, id); donorStereo.free = false; return `${metal} ${free}`; };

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

  it('counts the metal as one of the four groups', () => {
    // (by hand, IUPAC 2013 recommendations, P-92.2.1: higher atomic number first. Pt before phenyl, ethyl, methyl; with methyl toward the reader they go round counterclockwise, so R. Boron comes after carbon: phenyl, ethyl, methyl, boron)
    const groups = (mark: BondDisplay): Group[] => [{ is: 6, at: 90, mark }, { is: 'Ph', at: 30 }, { is: 'Et', at: 150 }];
    const at = (mark: BondDisplay, metal: number | string) => { const { doc, id } = center(15, groups(mark), { is: metal, at: 270 }); return shown(doc, id); };
    expect([at('wedge', 78), at('hashWedge', 78), at('wedge', 'PtCl2'), at('wedge', 5), at('wedge', 'BH3'), at('hashWedge', 5)]).toEqual(['R', 'S', 'R', 'S', 'S', 'R']);
  });

  it('has the letters published for tBuMeP(O)H and its ruthenium complex', () => {
    // (Francos et al., Coord. Chem. Rev. 2019, on Group 8 complexes of phosphinous acids, Scheme 12: (S)-tBuMeP(O)H gives (R)-[RuCl2(p-cymene){P(OH)MetBu}] with the shape at phosphorus kept, as the order of the groups changes)
    const oxide = center(15, [{ is: '=O', at: 90 }, { is: 1, at: 270 }, { is: 6, at: 0, mark: 'wedge' }, { is: 'tBu', at: 180 }]);
    const complex = center(15, [{ is: 'OH', at: 90 }, { is: 6, at: 0, mark: 'wedge' }, { is: 'tBu', at: 180 }], { is: 44, at: 270 });
    const mirror = center(15, [{ is: 'OH', at: 90 }, { is: 6, at: 0, mark: 'hashWedge' }, { is: 'tBu', at: 180 }], { is: 44, at: 270 });
    const free = shown(oxide.doc, oxide.id);
    expect(free).toMatch(/^[RS]$/);
    const opposite = free === 'S' ? 'R' : 'S';
    expect(both(complex.doc, complex.id)).toBe(`${opposite} ${free}`);
    expect(both(mirror.doc, mirror.id)).toBe(`${free} ${opposite}`);
  });

  it('is worked out for a sulfoxide and a secondary phosphine too, and again when the setting changes', async () => {
    // (by hand, IUPAC 2013 recommendations, P-92.2.1 and P-93.3.3.2: Pd, O, ethyl, methyl; on its own O, ethyl, methyl, lone pair. One step round is the other hand)
    const sulfoxide = center(16, [{ is: '=O', at: 270 }, { is: 6, at: 0, mark: 'wedge' }, { is: 'Et', at: 180 }], { is: 46, at: 90 });
    const [metal, free] = both(sulfoxide.doc, sulfoxide.id).split(' ');
    expect([metal, free].sort()).toEqual(['R', 'S']);
    const secondary = center(15, [{ is: 6, at: 0, mark: 'wedge' }, { is: 'Ph', at: 200 }], { is: 46, at: 90 });
    expect(shown(secondary.doc, secondary.id)).toMatch(/^[RS]$/);
    const live = new LiveStereo(sulfoxide.doc, (jobs) => Promise.resolve(jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic))));
    await live.update();
    expect(live.atom(sulfoxide.id)).toBe(metal);
    donorStereo.free = true;
    await live.redo();
    expect(live.atom(sulfoxide.id)).toBe(free);
  });

  const run = (jobs: { molblock: string; skip: number[]; generic: [number, string][] }[]) => Promise.resolve(jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic)));

  it('has one letter with a plain bond to the metal and with a dative one, and one as the free ligand', () => {
    // (no source needed: one compound drawn two ways)
    for (const mark of ['wedge', 'hashWedge'] as const) for (const to of [270, 330]) for (const kind of ['phosphine', 'sulfoxide']) {
      const drawn = (plain: boolean) => {
        const { doc, id } = kind === 'phosphine' ? center(15, [{ is: 6, at: 90, mark }, { is: 'Ph', at: 30 }, { is: 'Et', at: 150 }], { is: 46, at: to }) : center(16, [{ is: '=O', at: 90 }, { is: 6, at: 0, mark }, { is: 'Et', at: 180 }], { is: 46, at: to });
        if (plain) doc.edit('Plain', () => { for (const b of [...doc.bonds.values()]) if (b.display === 'dative') doc.updateBond(b.id, { display: 'solid' }); });
        return both(doc, id);
      };
      expect(drawn(false), `${kind} ${mark} ${to}`).toMatch(/^[RS] [RS]$/);
      expect(drawn(true), `${kind} ${mark} ${to}`).toBe(drawn(false));
    }
  });

  it('says that the metal is counted, and what the free ligand is', async () => {
    const { doc, id } = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 30 }, { is: 'Et', at: 150 }], { is: 'PtCl2', at: 270 }), [metal, free] = both(doc, id).split(' ');
    const pt = [...doc.atoms.values()].find((a) => a.label === 'PtCl2')!, live = new LiveStereo(doc, run);
    await live.update();
    expect(live.countsMetal(id)).toEqual({ metal: pt.id, counted: true, free });
    // (by hand, as above: R with Pt counted; on its own phenyl, ethyl, methyl, lone pair, S)
    expect(metalCountedText(metal, atomSymbol(doc.atoms.get(id)!), atomSymbol(pt), free)).toBe('R at P counts Pt as one of the four groups. The free ligand is S, with the same shape.');
    // (kept up with an edit, and nothing is said once the metal has gone or the free ligand's letter is the one shown)
    donorStereo.free = true;
    await live.redo();
    expect([live.atom(id), live.countsMetal(id)]).toEqual([free, undefined]);
    donorStereo.free = false;
    await live.redo();
    expect(live.countsMetal(id)?.free).toBe(free);
    doc.edit('Delete', () => doc.removeAtom(pt.id));
    await live.update();
    expect(live.countsMetal(id)).toBeUndefined();
  });

  /** The phosphine of the tests above (R with a metal counted, S on its own), on `to`, with a dative bond or a plain one. */
  const phosphineOn = (to: number | string, plain = false, z = 15) => {
    const c = center(z, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 30 }, { is: 'Et', at: 150 }], { is: to, at: 270 });
    if (plain) c.doc.edit('Plain', () => { for (const b of [...c.doc.bonds.values()]) if (b.display === 'dative') c.doc.updateBond(b.id, { display: 'solid' }); });
    return c;
  };

  it('has its letter on boranes and other Lewis acids with their full number of bonds, and leaves the others in the structure theirs', () => {
    // (by hand, as above: anything from aluminum on comes before phenyl, R; boron after methyl, S. On its own S)
    for (const to of ['BF3', 'BPh3', 'BCl3', 'BEt3', 'B(OMe)3', 'BH3', 'BeCl2']) { const { doc, id } = phosphineOn(to); expect(both(doc, id), to).toBe('S S'); }
    for (const to of ['AlCl3', 'AlMe3', 'GaCl3', 'InCl3']) for (const plain of [false, true]) { const { doc, id } = phosphineOn(to, plain); expect(both(doc, id), `${to} ${plain}`).toBe('R S'); }
    for (const to of ['SnCl4', 'SiCl4', 'SbF5']) { const { doc, id } = phosphineOn(to); expect(both(doc, id), to).toBe('R S'); }
  });

  it('has its letter at arsenic, and at the sulfur or selenium of a thioether or selenoether', () => {
    // (by hand, as above; a thioether on its own has two groups and no R or S. With Pd counted, Pd, ethyl, methyl, lone pair: counterclockwise with the lone pair behind, S)
    for (const plain of [false, true]) { const { doc, id } = phosphineOn(46, plain, 33); expect(both(doc, id)).toBe('R S'); }
    for (const z of [16, 34]) { const { doc, id } = center(z, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Et', at: 30 }], { is: 46, at: 270 }); expect(both(doc, id)).toBe('S '); }
  });

  it('counts a metal in brackets, and says that one without its element is not counted', async () => {
    for (const plain of [false, true]) for (const [to, letter, said] of [['[Pd]', 'R', ' (Pd counted; free ligand S)'], ['M', 'S', ' (free ligand; M not counted)'], ['MLn', 'S', ' (free ligand; MLn not counted)']]) {
      const { doc, id } = phosphineOn(to, plain), live = new LiveStereo(doc, run);
      await live.update();
      doc.stereo = live;
      expect([live.atom(id), metalCounted(doc, id)], `${to} ${plain}`).toEqual([letter, said]);
    }
    expect(metalCountedText('S', 'P', 'M', undefined, false)).toBe('S at P is the free ligand’s: M doesn’t say which metal to count.');
  });

  it('counts neither of two metals, and only a metal, boron or the like', async () => {
    for (const [one, two] of [['dative', 'dative'], ['solid', 'solid'], ['dative', 'solid']] as const) {
      const { doc, id } = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 150 }], { is: 46, at: 230 });
      doc.edit('Two', () => { for (const b of [...doc.bonds.values()]) if (b.display === 'dative') doc.updateBond(b.id, { display: one }); doc.addBond(id, doc.addAtom(13, 15, 78).id, 1, two); });
      const live = new LiveStereo(doc, run), [metal, free] = both(doc, id).split(' ');
      await live.update();
      expect(live.countsMetal(id), `${one} ${two}`).toBeUndefined();
      expect(metal).toBe(free);
    }
    const { doc, id } = phosphineOn(7);
    expect(both(doc, id)).toBe('S S');
    // (a borane on a phosphide that a metal holds)
    const bridged = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 150 }], { is: 'BH3', at: 230 }), live = new LiveStereo(bridged.doc, run);
    bridged.doc.edit('Metal', () => bridged.doc.addBond(bridged.id, bridged.doc.addAtom(13, 15, 46).id));
    await live.update();
    expect(live.countsMetal(bridged.id)).toBeUndefined();
  });

  it('leaves the other labels where a P or S with no lone pair is drawn on the metal', () => {
    // (no source needed: the carbon's groups are the same, whatever is on the metal)
    const letters = [null, 'PF6-', 'PF5', 'SF6', 'SO3'].map((to) => {
      const { doc, id } = center(6, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 30 }, { is: 46, at: 270 }]), pd = [...doc.atoms.values()].find((a) => a.z === 46)!;
      if (to) doc.edit('On', () => doc.addBond(pd.id, doc.addAtom(0, 40, 6, { label: to }).id));
      return shown(doc, id);
    });
    expect(letters[0]).toMatch(/^[RS]$/);
    expect(new Set(letters).size).toBe(1);
  });

  it('says nothing of the free ligand where the hydrogen of its phosphorus is not drawn', async () => {
    const { doc, id } = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 30 }], { is: 46, at: 270 }), live = new LiveStereo(doc, run);
    await live.update();
    doc.stereo = live;
    expect(live.countsMetal(id)).toMatchObject({ counted: true, free: undefined });
    expect(metalCounted(doc, id)).toBe(' (Pd counted)');
  });

  it('asks for the free ligands of a big drawing in one go', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => { for (let i = 0; i < 100; i++) { const x = i * 200, p = doc.addAtom(x, 0, 15).id; doc.addBond(p, doc.addAtom(x, -20, 6).id, 1, 'wedge'); doc.addBond(p, doc.addAtom(x + 17, 10, 6, { label: 'Ph' }).id); doc.addBond(p, doc.addAtom(x - 17, 10, 6, { label: 'Et' }).id); doc.addBond(p, doc.addAtom(x + i * 0.01, 20, 46).id, 1, 'dative'); } });
    let asked = 0;
    const live = new LiveStereo(doc, (jobs) => { asked++; return run(jobs); });
    await live.update();
    expect(asked).toBe(2);
    expect([...doc.atoms.keys()].filter((id) => live.countsMetal(id)?.free === 'S')).toHaveLength(100);
  });

  it('keeps a label from a file through a change of the setting, and does not bring back one that an edit made wrong', async () => {
    const { doc, id } = phosphineOn(46), live = new LiveStereo(doc, run);
    const other = doc.edit('Draw', () => {
      const c = doc.addAtom(300, 0, 6).id;
      doc.addBond(c, doc.addAtom(300, -20, 9).id, 1, 'wedge'); doc.addBond(c, doc.addAtom(317, 10, 17).id); doc.addBond(c, doc.addAtom(283, 10, 6).id);
      return c;
    });
    await live.update();
    const file = live.atom(other)!;
    doc.edit('Label', () => { doc.updateAtom(id, { stereoLabel: { text: '(R)', fromFile: true } }); doc.updateAtom(other, { stereoLabel: { text: `(${file})`, fromFile: true } }); });
    await live.update();
    const text = (x: number) => atomStereoText(doc.atoms.get(x)!, live);
    expect([text(id), text(other)]).toEqual(['(R)', `(${file})`]);
    doc.edit('Turn over', () => { for (const b of [...doc.bonds.values()]) if (b.a1 === other && b.display === 'wedge') doc.updateBond(b.id, { display: 'hashWedge' }); });
    await live.update();
    const turned = file === 'R' ? '(S)' : '(R)';
    expect(text(other)).toBe(turned);
    for (const free of [true, false]) {
      donorStereo.free = free;
      await live.redo();
      expect(live.atom(id)).toBe(free ? 'S' : 'R');
      expect([text(id), text(other)]).toEqual(['(R)', turned]);
    }
  });

  it('keeps a label from a file when the setting is changed and changed back at once', async () => {
    const { doc, id } = phosphineOn(46), live = new LiveStereo(doc, run);
    donorStereo.free = true;
    doc.edit('Label', () => doc.updateAtom(id, { stereoLabel: { text: '(R)', fromFile: true } }));
    await live.update();
    expect(atomStereoText(doc.atoms.get(id)!, live)).toBe('(R)');
    donorStereo.free = false;
    void live.redo();
    await Promise.resolve();
    donorStereo.free = true;
    await live.redo();
    expect([live.atom(id), atomStereoText(doc.atoms.get(id)!, live)]).toEqual(['S', '(R)']);
  });

  it('gives a drawing that is not open another version when the setting changes, so that its pictures are drawn again', async () => {
    const { doc, id } = phosphineOn(46);
    doc.edit('Show', () => doc.updateAtom(id, { showStereo: true }));
    setStereoEngine(run);
    try {
      const seen = new Set<number>();
      for (const free of [false, true, false, true]) { donorStereo.free = free; await stereoReady([doc]); expect(doc.stereo!.atom(id)).toBe(free ? 'S' : 'R'); seen.add(doc.stereo!.version); }
      expect(seen.size).toBe(4);
    } finally { setStereoEngine(null); }
  });

  it('says nothing at a carbon, or at a phosphorus on no metal', async () => {
    const { doc, id } = center(15, [{ is: 6, at: 90, mark: 'wedge' }, { is: 'Ph', at: 30 }, { is: 'Et', at: 150 }]), live = new LiveStereo(doc, run);
    await live.update();
    expect(live.atom(id)).toMatch(/^[RS]$/);
    expect(live.countsMetal(id)).toBeUndefined();
  });

  it('is told in the Stereo row of the Analysis panel', () => {
    const r = { formula: 'C9H13P', mw: 1, exact: 1, charge: 0, smiles: 'C', error: '' } as unknown as Parameters<typeof analysisHtml>[0];
    const row = (metalCounted: boolean) => analysisHtml(r, 0, '[M+H]+', { stereo: 'R (Pt counted; free ligand S)', metalCounted }).match(/<tr data-row="stereo".*?<\/tr>/)![0];
    expect(row(true)).toContain('R (Pt counted; free ligand S)');
    expect(row(true)).toContain('data-info=');
    expect(row(false)).not.toContain('data-info=');
  });
});
