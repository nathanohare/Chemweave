// @vitest-environment jsdom
//
// Energy diagrams, Compare Slides, layout items, exported canvases, Gantt charts and the clip of a whole scheme
// (coordinators #2585, second group). The drawings are made here; AND and OR groups are the V3000 collections
// MDLV30/STERACn and MDLV30/STERELn (CTfile Formats, BIOVIA 2020). A chlorine atom has 17 electrons (IUPAC Periodic
// Table), so Cl with CH4 is a doublet and Cl- with CH4 a singlet; of Cl and Br, Cl holds a further electron more
// tightly (electron affinities 3.61 and 3.36 eV, CRC Handbook of Chemistry and Physics).

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Atom, type EnhancedStereo, type Shape } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import { slideDifferences, compareDecks, type SlideView } from '../src/deck/compare';
import { splitCanvas } from '../src/deck/canvas-export';
import { syncCamera, type Keyframe } from '../src/deck/canvas';
import type { Anim } from '../src/deck/animation';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { diagramParts, movedLines, newDiagram } from '../src/design/diagrams';
import { placeOnAxis } from '../src/design/timescale';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import { layoutText } from '../src/text/layout';
import { paragraphsXml } from '../src/io/pptx-write';
import { soundContents } from '../src/io/clip-check';
import { schemeCopy } from '../src/morph/scheme-clip';
import type { Plan } from '../src/morph/clip';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

const drawing = (fn: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => fn(d)); return d; };
/** Butane-2,3-diol, its two centers with these marks. */
const diol = (d: Doc, x: number, y: number, one: Partial<Atom>, two: Partial<Atom>): number[] => {
  const at = ([[0, 0, 6, {}], [12.5, 7.2, 6, one], [25, 0, 6, two], [37.5, 7.2, 6, {}], [12.5, 21.6, 8, {}], [25, -14.4, 8, {}]] as const)
    .map(([dx, dy, z, more]) => d.addAtom(x + dx, y + dy, z, more as Partial<Atom>).id);
  for (const [i, j] of [[0, 1], [1, 2], [2, 3]]) d.addBond(at[i], at[j]);
  d.addBond(at[1], at[4], 1, 'wedge'); d.addBond(at[2], at[5], 1, 'wedge');
  return at;
};
const group = (type: EnhancedStereo['type'], n?: number): Partial<Atom> => ({ enhStereo: { type, ...(n ? { group: n } : {}) } });
const arrow = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 4 } as const;

describe('two species of an energy diagram that differ only in stereochemistry', () => {
  /** Two pathways through one level, each with its own structure there. */
  const profile = (a: Doc, b: Doc): EnergyData => ({
    ...ENERGY_DEFAULTS, w: 300, h: 200, quantity: 'ΔG', unit: 'kcal/mol', structures: true,
    paths: [a, b].map((s, i) => ({ name: `Path ${i + 1}`, color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'Int', g: 5, drawn: structuredClone(s.contents()) }, { label: 'P', g: -5 - i }] })),
  });
  const drawnOn = (data: EnergyData): Doc => drawing((d) => { putEnergy(d, plainMeasure(d), data, { x: 100, y: 100 }); });
  const structures = (d: Doc) => d.fragments().length;

  it('are both drawn: a hydrogen up or down at a center', () => {
    const [up, down] = (['dot', 'dash'] as const).map((hDot) => drawing((d) => {
      const c = d.addAtom(0, 0, 6, { hDot }).id;
      for (const [x, y, z] of [[-12.5, 7.2, 6], [12.5, 7.2, 8], [0, -14.4, 9]]) d.addBond(c, d.addAtom(x, y, z).id);
    }));
    expect(structures(drawnOn(profile(up, down)))).toBe(2);
    expect(structures(drawnOn(profile(up, up)))).toBe(1);
  });

  it('are both drawn: one racemate and two of unknown relation', () => {
    const one = drawing((d) => { diol(d, 0, 0, group('and', 1), group('and', 1)); });
    const two = drawing((d) => { diol(d, 0, 0, group('and', 1), group('and', 2)); });
    const other = drawing((d) => { diol(d, 0, 0, group('and', 3), group('and', 3)); });
    expect(structures(drawnOn(profile(one, two)))).toBe(2);
    // (the group's number says nothing by itself)
    expect(structures(drawnOn(profile(one, other)))).toBe(1);
  });

  it('are drawn again as they are, when the diagram is', () => {
    const one = drawing((d) => { diol(d, 0, 0, group('and', 1), group('and', 1)); });
    const two = drawing((d) => { diol(d, 0, 0, group('and', 1), group('and', 2)); });
    const data = profile(one, two), doc = drawnOn(data);
    const frame = () => [...doc.shapes.values()].find((s) => s.energy)!;
    doc.edit('again', () => { putEnergy(doc, plainMeasure(doc), frame().energy!, { x: 100, y: 100 }, frame().id); });
    expect(structures(doc)).toBe(2);
    expect(frame().energy!.paths.map((p) => p.points[1].drawn)).toEqual(data.paths.map((p) => p.points[1].drawn));
  });

  it('keep a structure turned by hand on a diagram an earlier version drew, with one of the two', () => {
    const R = drawing((d) => { const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0, 8).id; d.addBond(a, b); });
    const [one, two] = [1, 2].map((n) => drawing((d) => { diol(d, 0, 0, group('and', 1), group('and', n)); }));
    const data = profile(one, two);
    for (const p of data.paths) p.points[0].drawn = structuredClone(R.contents());
    const doc = drawnOn({ ...data, paths: [data.paths[0], { ...data.paths[1], points: data.paths[1].points.map((q, i) => (i === 1 ? structuredClone(data.paths[0].points[1]) : q)) }] });
    const frame = () => [...doc.shapes.values()].find((s) => s.energy)!;
    expect(structures(doc)).toBe(2);
    const o = [...doc.atoms.values()].find((a) => a.z === 8 && doc.fragmentOf(a.id).size === 2)!, c = [...doc.fragmentOf(o.id)].find((id) => id !== o.id)!;
    doc.edit('turn', () => {
      doc.updateShape(frame().id, { energy: { ...frame().energy!, paths: data.paths } });
      doc.updateAtom(o.id, { x: doc.atoms.get(c)!.x, y: doc.atoms.get(c)!.y + 14.4 });
    });
    doc.edit('again', () => { putEnergy(doc, plainMeasure(doc), frame().energy!, { x: 100, y: 100 }, frame().id); });
    expect(doc.fragments().map((f) => f.size).sort()).toEqual([2, 6, 6]);
    const [x, y] = [...doc.atoms.values()].filter((a) => [...doc.fragmentOf(a.id)].length === 2).map((a) => a.x);
    expect(x).toBeCloseTo(y);
  });
});

describe('a halogen or metal atom on its own in a calculated geometry', () => {
  const CH4 = [['C', 0, 0, 0], ['H', 0.63, 0.63, 0.63], ['H', -0.63, -0.63, 0.63], ['H', -0.63, 0.63, -0.63], ['H', 0.63, -0.63, -0.63]] as const;
  const CH3 = [['C', 0, 0, 0], ['H', 1.08, 0, 0], ['H', -0.54, 0.93, 0], ['H', -0.54, -0.93, 0]] as const;
  const texts = (atoms: readonly (readonly [string, number, number, number])[], geomState?: [number, number]): string[] => {
    const d = drawing((doc) => {
      const geom = atoms.map(([el, x, y, z]) => ({ el, x, y, z }));
      putEnergy(doc, plainMeasure(doc), {
        ...ENERGY_DEFAULTS, w: 300, h: 200, quantity: 'ΔG', unit: 'kcal/mol', structures: true, structureStyle: '2d',
        paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, geom, view: { style: '2d' }, ...(geomState ? { geomState } : {}) } as never, { label: 'P', g: -5 }] }],
      } as never, { x: 100, y: 100 });
    });
    return [...d.captions.values()].map((c) => plainText(c.runs)).filter((t) => /^(Cl|Br|Na|Fe)/.test(t));
  };

  it('is the atom where the charge and spin say so', () => {
    expect(texts([['Cl', 0, 0, 4], ...CH4], [0, 2])).toEqual(['Cl']);
    // (Na+ stays the ion beside it)
    expect(texts([['Cl', 0, 0, 4], ['Na', 0, 0, -4], ...CH4], [1, 2]).sort()).toEqual(['Cl', 'Na+']);
    // (both ends of a broken bond, and of two halogens the one that holds the electron less)
    expect(texts([['Cl', 0, 0, 4], ...CH3], [0, 3])).toEqual(['Cl']);
    expect(texts([['Cl', 0, 0, 4], ['Cl', 0, 0, -4]], [0, 3])).toEqual(['Cl', 'Cl']);
    expect(texts([['Cl', 0, 0, 4], ['Br', 0, 0, -4], ...CH4], [-1, 2]).sort()).toEqual(['Br', 'Cl−']);
  });

  it('is the ion beside another ion and a radical, and has its own charge when it is all there is', () => {
    // no source needed: NH4+, Cl- and CH3 together have no charge and one unpaired electron
    const at = (dz: number, atoms: readonly (readonly [string, number, number, number])[]) => atoms.map(([el, x, y, z]) => [el, x, y, z + dz] as const);
    const NH4 = at(9, CH4.map(([el, x, y, z]) => [el === 'C' ? 'N' : el, x, y, z] as const));
    expect(texts([['Cl', 0, 0, 4], ...NH4, ...CH3], [0, 2])).toEqual(['Cl−']);
    // (and beside an iminium ion, CH2=NH2+, whose charge its bonds don't say; C=N 1.28 Å, a usual imine length: CRC Handbook)
    const iminium = at(9, [['C', 0, 0, 0], ['N', 1.28, 0, 0], ['H', -0.55, 0.93, 0], ['H', -0.55, -0.93, 0], ['H', 1.8, 0.87, 0], ['H', 1.8, -0.87, 0]] as const);
    expect(texts([['Cl', 0, 0, 4], ...iminium, ...CH3], [0, 2])).toEqual(['Cl−']);
    expect(texts([['Cl', 0, 0, 0]], [0, 2])).toEqual(['Cl']);
    expect(texts([['Cl', 0, 0, 0]], [-1, 1])).toEqual(['Cl−']);
    expect(texts([['Cl', 0, 0, 0]], [1, 3])).toEqual(['Cl+']);
  });

  it('is the ion everywhere else', () => {
    expect(texts([['Cl', 0, 0, 4], ...CH4], [-1, 1])).toEqual(['Cl−']);
    // (the radical here is CH3)
    expect(texts([['Cl', 0, 0, 4], ...CH3], [-1, 2])).toEqual(['Cl−']);
    expect(texts([['Cl', 0, 0, 4], ['Na', 0, 0, -4]], [0, 1]).sort()).toEqual(['Cl−', 'Na+']);
    // (sodium beside a radical anion; a chloride beside an iron center with unpaired electrons)
    expect(texts([['Na', 0, 0, 4], ...CH4], [0, 2])).toEqual(['Na+']);
    expect(texts([['Fe', 0, 0, 0], ['Cl', 0, 0, 6]], [0, 6]).sort()).toEqual(['Cl−', 'Fe']);
    // (a diagram of an earlier version, which kept no charge)
    expect(texts([['Cl', 0, 0, 4], ...CH4])).toEqual(['Cl−']);
  });
});

/** A deck whose master has what `draw` draws, with a slide on it. */
const withLayout = (draw: (d: Doc) => void): Deck => {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addSlide('title-content');
  d.openMasterView(); d.go(0);
  d.host.edit('Draw', () => draw(d.host));
  d.closeMasterView(); d.go(1);
  return d;
};
const groupsOf = (d: Doc) => [...d.atoms.values()].flatMap((a) => (a.enhStereo ? [`${Math.round(a.x)} ${a.enhStereo.type}${a.enhStereo.group ?? ''}`] : []));

describe('unlocking layout items', () => {
  const unlocked = () => {
    const d = withLayout((h) => { diol(h, 100, 100, group('and', 1), group('and', 1)); });
    d.host.edit('Draw', () => { diol(d.host, 300, 100, group('and', 1), group('or', 1)); });
    expect(d.setOwnItems([1], true)).toBe(1);
    return d;
  };

  it('leaves the slide\'s own AND and OR groups apart from the layout\'s', () => {
    expect(groupsOf(unlocked().host).sort()).toEqual(['113 and2', '125 and2', '313 and1', '325 or1']);
  });

  it('locks one whose stereo a damaged file holds no type of', () => {
    const d = withLayout((h) => { diol(h, 100, 100, { enhStereo: {} as never }, {}); });
    d.setOwnItems([1], true);
    d.docOf(1).edit('Mark', () => { for (const a of d.docOf(1).atoms.values()) if (a.enhStereo && !a.enhStereo.type) d.docOf(1).updateAtom(a.id, { enhStereo: undefined }); });
    expect(() => d.setOwnItems([1], false)).not.toThrow();
    expect(d.docOf(1).atoms.size).toBe(0);
  });

  it('and one of the slide\'s own in the same place stays when the layout\'s is locked again', () => {
    const d = withLayout((h) => { diol(h, 100, 100, group('and', 1), group('and', 1)); });
    d.host.edit('Draw', () => { diol(d.host, 100, 100, group('and', 2), group('and', 2)); });
    d.setOwnItems([1], true);
    d.setOwnItems([1], false);
    expect(groupsOf(d.docOf(1))).toEqual(['113 and2', '125 and2']);
  });

  it('is not stopped by a label with no kind, which a damaged drawing can have', () => {
    const d = withLayout((h) => { diol(h, 100, 100, { enhStereo: {} as never }, {}); });
    expect(d.setOwnItems([1], true)).toBe(1);
    const c = { atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, enhStereo: {} }], bonds: [], captions: [], arrows: [], shapes: [] };
    expect(soundContents(c)).toBeNull();
    expect(soundContents({ ...c, atoms: [{ ...c.atoms[0], enhStereo: { type: 'abs' } }] })).not.toBeNull();
  });

  it('and locking them again takes the layout\'s off, but not ones put in other groups', () => {
    const d = unlocked();
    expect(d.setOwnItems([1], false)).toBe(1);
    expect(groupsOf(d.docOf(1)).sort()).toEqual(['313 and1', '325 or1']);
    const e = unlocked();
    e.host.edit('Group', () => { e.host.updateAtom([...e.host.atoms.values()].find((a) => Math.round(a.x) === 113)!.id, group('and', 1)); });
    e.setOwnItems([1], false);
    expect(e.docOf(1).atoms.size).toBe(12);
    // (nor one with a center moved away; one of the slide's own put in the copy's group leaves the copy as it was)
    const f = unlocked();
    f.host.edit('Move', () => { f.host.updateAtom([...f.host.atoms.values()].find((a) => Math.round(a.x) === 113)!.id, { x: 90 }); });
    f.setOwnItems([1], false);
    expect(f.docOf(1).atoms.size).toBe(12);
    const g = unlocked();
    g.host.edit('Group', () => { g.host.updateAtom([...g.host.atoms.values()].find((a) => Math.round(a.x) === 325)!.id, group('and', 2)); });
    g.setOwnItems([1], false);
    expect(g.docOf(1).atoms.size).toBe(6);
  });
});

describe('locking layout items', () => {
  it('keeps a layout\'s shape given another picture fill on the slide', () => {
    const rect = (h: Doc) => h.addShape({ kind: 'geo', geo: 'rect', x1: 50, y1: 50, x2: 150, y2: 120, filled: true });
    const d = withLayout(rect);
    d.setOwnItems([1], true);
    const mine = () => [...d.docOf(1).shapes.values()].filter((s) => s.geo === 'rect');
    d.host.edit('Fill', () => { d.host.updateShape(mine()[0].id, { picFill: { src: 'data:image/png;base64,AAAA' } }); });
    d.setOwnItems([1], false);
    expect(mine()).toHaveLength(1);
    const plain = withLayout(rect);
    plain.setOwnItems([1], true); plain.setOwnItems([1], false);
    expect([...plain.docOf(1).shapes.values()].filter((s) => s.geo === 'rect')).toHaveLength(0);
  });
});

const slide = (fn: (d: Doc) => void): SlideView => ({ layout: 'blank', contents: drawing(fn).contents(), notes: '' });

describe('Compare Slides: enhanced stereochemistry', () => {
  const with2 = (one: Partial<Atom>, two: Partial<Atom>) => slide((d) => { diol(d, 100, 100, one, two); });

  it('put on, changed or split into two groups is a change, another number for the same group is not', () => {
    const racemate = with2(group('and', 1), group('and', 1));
    for (const other of [with2({}, {}), with2(group('or', 1), group('or', 1)), with2(group('and', 1), group('and', 2)), with2(group('abs'), group('abs'))]) {
      expect(slideDifferences(racemate, other)).toEqual(['Structure changed']);
    }
    expect(slideDifferences(racemate, with2(group('and', 4), group('and', 4)))).toEqual([]);
  });

  it('says which center of a meso compound has which label, and which centers are in a group together', () => {
    // no source needed: butane-2,3-diol with one center turned to the other's mirror image is meso, its two ends not the same; with both alike the two ends are
    const meso = (one: Partial<Atom>, two: Partial<Atom>, display: 'wedge' | 'hashWedge') => slide((d) => { const at = diol(d, 100, 100, one, two); d.updateBond(d.bondBetween(at[2], at[5])!.id, { display }); });
    expect(slideDifferences(meso(group('abs'), group('and', 1), 'hashWedge'), meso(group('and', 1), group('abs'), 'hashWedge'))).toEqual(['Structure changed']);
    expect(slideDifferences(meso(group('abs'), group('and', 1), 'wedge'), meso(group('and', 1), group('abs'), 'wedge'))).toEqual([]);
    // hexane-2,3,4,5-tetrol: neighbors in one group, or every other center
    const tetrol = (groups: number[]) => slide((d) => {
      const at = [0, 1, 2, 3, 4, 5].map((i) => d.addAtom(100 + 12.5 * i, 100 + 7.2 * (i % 2), 6, groups[i - 1] ? group('and', groups[i - 1]) : {}).id);
      at.forEach((a, i) => { if (i) d.addBond(at[i - 1], a); if (groups[i - 1]) d.addBond(a, d.addAtom(100 + 12.5 * i, i % 2 ? 121.6 : 85.6, 8).id); });
    });
    expect(slideDifferences(tetrol([1, 1, 2, 2]), tetrol([1, 2, 1, 2]))).toEqual(['Structure changed']);
    expect(slideDifferences(tetrol([1, 1, 2, 2]), tetrol([2, 2, 1, 1]))).toEqual([]);
  });

  it('tells a group over two structures from one in each', () => {
    const pair = (n: number, second = 1) => slide((d) => { diol(d, 100, 100, group('and', 1), group('and', 1)); diol(d, 300, 100, group('and', n), group('and', second === 1 ? n : second)); });
    expect(slideDifferences(pair(1), pair(2))).toEqual(['Stereo groups changed']);
    expect(slideDifferences(pair(2), pair(5))).toEqual([]);
    expect(slideDifferences(pair(1), pair(1, 3))).toEqual(['Structure changed']);
    // (and where another structure was added meanwhile; a group is not said to change by the structure it is shared with being taken away)
    const third = (n: number) => slide((d) => { diol(d, 100, 100, group('and', 1), group('and', 1)); diol(d, 300, 100, group('and', n), group('and', n)); d.addBond(d.addAtom(500, 100).id, d.addAtom(512.5, 107.2).id); });
    expect(slideDifferences(pair(1), third(2))).toEqual(['Structure added', 'Stereo groups changed']);
    expect(slideDifferences(pair(1), third(1))).toEqual(['Structure added']);
    expect(slideDifferences(pair(1), slide((d) => { diol(d, 100, 100, group('and', 1), group('and', 1)); }))).toEqual(['Structure removed']);
  });

  it('of the same molecule turned over is no change', () => {
    // cis-1,4-dimethylcyclohexane, and the same drawing seen from behind, its wedges now hashes
    const ring = (over: boolean) => slide((d) => {
      const at = [0, 1, 2, 3, 4, 5].map((i) => d.addAtom(200 + (over ? -1 : 1) * 14.4 * Math.sin((i * Math.PI) / 3), 200 - 14.4 * Math.cos((i * Math.PI) / 3), 6, i % 3 ? {} : group('abs')).id);
      at.forEach((a, i) => d.addBond(a, at[(i + 1) % 6]));
      for (const i of [0, 3]) d.addBond(at[i], d.addAtom(200, i ? 228.8 : 171.2).id, 1, over ? 'hashWedge' : 'wedge');
    });
    expect(slideDifferences(ring(false), ring(true))).toEqual([]);
  });
});

describe('Compare Slides: video and audio', () => {
  const media = (video: Shape['video']) => slide((d) => { d.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: 'data:image/png;base64,AAAA', video }); });
  const clip = { src: 'data:video/mp4;base64,AAAA' };

  it('another file, or another way of playing, is a change', () => {
    for (const other of [{ src: 'data:video/mp4;base64,BBBB' }, { ...clip, mute: true }, { ...clip, vol: 0 }, { ...clip, vol: 0.0002 }, { ...clip, trimStart: 2 }, { ...clip, start: 'click' as const }]) {
      expect(slideDifferences(media(clip), media(other))).toEqual(['Video changed']);
    }
    const sound = { src: 'data:audio/mpeg;base64,AAAA', audio: true };
    expect(slideDifferences(media(sound), media({ ...sound, across: true }))).toEqual(['Audio changed']);
    // (an animation of it is the same one)
    const played = (video: Shape['video']): SlideView => { const v = media(video); return { ...v, show: { anims: [{ target: { kind: 'shape', id: v.contents.shapes[0].id }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 }] } } as SlideView; };
    expect(slideDifferences(played(clip), played({ ...clip, mute: true }))).toEqual(['Video changed']);
    expect(slideDifferences(played(clip), played({ ...clip, src: 'data:video/mp4;base64,BBBB' }))).toEqual(['Video changed', 'Animations changed']);
    expect(slideDifferences(media(clip), media(sound))).toEqual(['Video replaced by an audio']);
    // (a damaged one, with no file, is one more to compare)
    expect(slideDifferences(media({} as never), media({} as never))).toEqual([]);
    // (what is as usual, said or not)
    expect(slideDifferences(media(clip), media({ ...clip, start: 'auto', vol: 1, mute: false, length: 12 }))).toEqual([]);
  });
});

describe('a canvas text box one of whose paragraphs has gone', () => {
  const keys: Keyframe[] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 100, y: 0, zoom: 1 }];
  const size = { w: 960, h: 540 };
  const slides = (anims: (id: number) => Anim[], later: (id: number) => Anim[] = () => []) => {
    let id = 0;
    const doc = drawing((d) => { id = d.addCaption({ x: 200, y: 100, runs: [{ text: 'One\nTwo', underline: true }, { text: ' more\nThree' }], justify: 'left' }).id; });
    const [m] = syncCamera([], keys);
    return splitCanvas({ id: 1, layout: 'blank', doc, notes: '', anims: [...anims(id), m, ...later(id)], canvas: { keys } }, defaultMaster(), size)
      .map((s) => [...s.doc.captions.values()].map((c) => c.runs.map((r) => (r.noFill && !r.underline ? r.text.replace(/./g, '_') : r.text)).join('')));
  };
  const para = (id: number, k: number, more: Partial<Anim> = {}): Anim => ({ target: { kind: 'caption', id, para: k }, effect: 'fade', start: 'click', dur: 0.5, delay: 0, ...more });

  it('stays on the slides after it with the other paragraphs where they were', () => {
    expect(slides((id) => [para(id, 1, { exit: true })])).toEqual([['One\nTwo more\nThree'], ['One\n________\nThree']]);
  });

  it('shows no number for one that is left out', () => {
    const lines = (noFill: boolean) => layoutText({ runs: [{ text: 'One\n' }, { text: 'Two', ...(noFill ? { noFill } : {}) }], justify: 'left', paras: [{ list: 'number' }, { list: 'number' }] }, 12, (t) => t.length * 6).lines.map((l) => l.marker?.text);
    expect(lines(false)).toEqual(['1.', '2.']);
    expect(lines(true)).toEqual(['1.', undefined]);
    // (nor in PowerPoint; one of whose words only some are left out keeps it)
    const saved = (rest: boolean) => paragraphsXml({ id: 1, x: 0, y: 0, runs: [{ text: 'One\n' }, { text: 'Two', noFill: true }, ...(rest ? [{ text: ' more' }] : [])], justify: 'left', paras: [{ list: 'number' }, { list: 'number' }] } as never, null, 12, (t: string) => t.length * 6).match(/<a:bu(?:AutoNum|None)/g);
    expect(saved(false)).toEqual(['<a:buAutoNum', '<a:buNone']);
    expect(saved(true)).toEqual(['<a:buAutoNum', '<a:buAutoNum']);
    expect(layoutText({ runs: [{ text: 'One', noFill: true }, { text: ' more' }], justify: 'left', paras: [{ list: 'bullet' }] }, 12, (t) => t.length * 6).lines[0].marker?.text).toBeTruthy();
  });

  it('goes once all of them have, and has those not in yet left out', () => {
    expect(slides((id) => [0, 1, 2].map((k) => para(id, k, { exit: true })))).toEqual([['One\nTwo more\nThree'], []]);
    // (Three comes in on the second slide, so it is on it)
    expect(slides((id) => [para(id, 0)], (id) => [para(id, 2)])).toEqual([['One\nTwo more\n_____'], ['One\nTwo more\nThree']]);
    // (one it no longer has: nothing plays)
    expect(slides((id) => [para(id, 7, { exit: true })])[1]).toEqual(['One\nTwo more\nThree']);
    expect(slides(() => [], (id) => [0, 1, 2].map((k) => para(id, k)))).toEqual([[], ['One\nTwo more\nThree']]);
  });
});

describe('a Gantt chart with lines in days among ones in weeks', () => {
  it('has a line in another unit with no bar and its whole text', () => {
    const { spans, axis } = placeOnAxis(['Week 1 – 3', 'Day 2', 'wks 2 – 4', '5', 'Week 2 – Day 9']);
    expect(axis).toMatchObject({ stepWord: 'Week', lo: 1, hi: 6 });
    expect(spans.map((s) => !!s)).toEqual([true, false, true, true, false]);
    const said = diagramParts(newDiagram('gantt', 'Synthesis: Week 1 – 3\nWorkup: Day 2')).shapes.map((s) => plainText(s.text?.runs ?? []));
    expect(said).toContain('Synthesis');
    expect(said).toContain('Workup: Day 2');
    expect(placeOnAxis(['Lab week 2', 'Lab day 2']).spans.map((s) => !!s)).toEqual([true, false]);
    // (words that are no unit of time are names of the same steps)
    expect(placeOnAxis(['Batch 1', 'Run 2']).spans.every(Boolean)).toBe(true);
    expect(placeOnAxis(['Group D 1', 'Group H 2', 'Week 3']).spans.every(Boolean)).toBe(true);
    // (one that is no range, first of all, doesn't say what the axis counts)
    expect(placeOnAxis(['Week 8 – 2', 'Day 3']).spans.map((s) => !!s)).toEqual([false, true]);
    expect(placeOnAxis(['Week 1 – Day 3', '14 Mar 2026']).axis?.unit).toBe('day');
  });
});

describe('the clip of a whole scheme', () => {
  it('leaves out what a hidden figure drew', () => {
    let ids: number[] = [], shown = 0;
    const doc = drawing((d) => {
      const a = d.addAtom(0, 0).id, b = d.addAtom(14.4, 0, 8).id;
      d.addBond(a, b); ids = [a, b];
      shown = d.addArrow({ ...arrow, tail: { x: 0, y: 10 }, head: { x: 14, y: 10 } }).id;
      const r = d.addArrow({ ...arrow, tail: { x: 0, y: 14 }, head: { x: 14, y: 14 } }).id;
      const c = d.addCaption({ x: 2, y: 16, runs: [{ text: 'TS1' }], justify: 'left' }).id;
      d.addCaption({ x: 2, y: -8, runs: [{ text: 'heat' }], justify: 'left' });
      // (and the text of a hidden ChemDraw object)
      d.updateCaption(d.addCaption({ x: 6, y: 4, runs: [{ text: 'object' }], justify: 'left' }).id, { ole: { hidden: true } as never });
      d.addShape({ kind: 'rect', x1: -5, y1: -5, x2: 20, y2: 20, hidden: true, energy: { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', paths: [] } as never, frame: { atoms: [], captions: [c], arrows: [r], shapes: [], padX: 0, padY: 0, fit: false } });
    });
    const copy = schemeCopy(doc, { groups: [ids], arrows: [], kinds: [] } as unknown as Plan);
    expect([...copy.captions.values()].map((c) => plainText(c.runs))).toEqual(['heat']);
    expect([...copy.arrows.keys()]).toHaveLength(1);
    expect([...copy.arrows.values()][0].tail.y).toBe(doc.arrows.get(shown)!.tail.y);
  });
});

describe('matching up what two versions have alike at their start and end', () => {
  it('diagram lines and slides go where they went before', () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `Item ${i}`);
    const moved = movedLines(lines.join('\n'), [...lines.slice(0, 1500), 'New', ...lines.slice(1500)].join('\n'));
    expect([moved.get(1), moved.get(1500), moved.get(1501), moved.get(3000)]).toEqual([1, 1500, 1502, 3001]);
    expect([...movedLines('a\nb\nc', 'a\nc')]).toEqual([[1, 1], [3, 2]]);
    const titled = (t: string) => slide((d) => { d.addCaption({ x: 50, y: 50, runs: [{ text: t }], justify: 'left', ph: 'title' }); });
    const deck = ['A', '', 'B', 'C'].map(titled);
    expect(compareDecks(deck, [deck[0], deck[1], titled('X'), deck[2], deck[3]]).map((c) => [c.kind, c.kind === 'inserted' ? c.after : 0])).toEqual([['inserted', 1]]);
  });
});
