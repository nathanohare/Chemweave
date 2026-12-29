// @vitest-environment jsdom
//
// The rule for energy diagrams: whatever was changed by hand on a species' structure is still there after
// anything that draws the diagram again. Each kind of change is tried with each kind of redraw, and the
// structure after it is compared with the one before it, setting by setting. The structures are drawn only
// for their atoms and places: no chemistry value is checked.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond, type Contents } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { ENERGY_DEFAULTS, insertEnergySpeciesAt, mirrorEnergyData, putEnergy, refitEnergy, withEnergyPoint, type EnergyData } from '../src/design/energy';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

const L = 14.4;

/** A ring-fusion-like carbon with an H mark, a methyl label, a wedge and a carbonyl; and, when asked, a separate molecule of two atoms. */
const species = (two: boolean): Contents => {
  const t = new Doc();
  t.edit('d', () => {
    const at = [[0, 0], [12.47, 7.2], [24.94, 0], [37.41, 7.2], [12.47, 21.6]].map(([x, y]) => t.addAtom(x, y, 6).id);
    t.updateAtom(at[0], { label: 'Me' });
    t.updateAtom(at[2], { hDot: 'dash' });
    t.updateAtom(at[4], { z: 8 });
    t.addBond(at[0], at[1], 1, 'wedge'); t.addBond(at[1], at[2], 1); t.addBond(at[2], at[3], 1); t.addBond(at[1], at[4], 2);
    if (two) { const o = t.addAtom(70, 0, 8).id, c = t.addAtom(84.4, 0, 6).id; t.addBond(o, c, 1); }
  });
  return t.contents();
};

/** Each kind of change by hand; `ids` are the species' atoms on the diagram, in the order above. */
const CHANGES: Record<string, (doc: Doc, ids: number[]) => void> = {
  'a label': (d, [a]) => d.updateAtom(a, { label: 'Et' }),
  'a label, its structure moved too': (d, ids) => { d.updateAtom(ids[0], { label: 'Et' }); d.moveAtoms(ids, 2 * L, L); },
  'an element': (d, ids) => d.updateAtom(ids[3], { z: 7 }),
  'an atom moved': (d, ids) => d.updateAtom(ids[3], { x: d.atoms.get(ids[3])!.x + 5 }),
  'an atom added': (d, ids) => { const p = d.atoms.get(ids[3])!; d.addBond(p.id, d.addAtom(p.x + 12.47, p.y - 7.2, 6).id, 1); },
  'an atom deleted': (d, ids) => d.removeAtom(ids[3]),
  'a bond\'s order': (d, ids) => d.updateBond(bond(d, ids[2], ids[3]), { order: 2 }),
  'a bond\'s wedge': (d, ids) => d.updateBond(bond(d, ids[0], ids[1]), { display: 'hashWedge' }),
  'a charge': (d, ids) => d.updateAtom(ids[4], { charge: -1 }),
  'an isotope': (d, ids) => d.updateAtom(ids[3], { isotope: 13 }),
  'a radical': (d, ids) => d.updateAtom(ids[3], { radical: 'doublet' }),
  'an H mark': (d, ids) => d.updateAtom(ids[2], { hDot: 'dot' }),
  'an H mark taken off': (d, ids) => d.updateAtom(ids[2], { hDot: undefined }),
  'flipped, its H mark the other one': (d, ids) => { const x = d.atoms.get(ids[1])!.x; for (const id of ids.slice(0, 5)) d.updateAtom(id, { x: 2 * x - d.atoms.get(id)!.x }); d.updateAtom(ids[2], { hDot: 'dot' }); },
  'moved': (d, ids) => d.moveAtoms(ids, 1.5 * L, -L),
  'scaled': (d, ids) => { const o = { ...d.atoms.get(ids[0])! }; for (const id of ids) { const a = d.atoms.get(id)!; d.updateAtom(id, { x: o.x + (a.x - o.x) * 0.7, y: o.y + (a.y - o.y) * 0.7, s: 0.7 }); } for (const b of [...d.bonds.values()]) d.updateBond(b.id, { s: 0.7 }); },
  'an atom\'s color': (d, ids) => d.updateAtom(ids[4], { color: '#c00000' }),
  'a bond\'s color': (d, ids) => d.updateBond(bond(d, ids[1], ids[2]), { color: '#c00000' }),
  'a highlight': (d, ids) => { d.updateAtom(ids[2], { highlight: '#ffe066' }); d.updateBond(bond(d, ids[1], ids[2]), { highlight: '#ffe066' }); },
  'an atom number shown': (d, ids) => d.updateAtom(ids[3], { atomNumber: '7', showNumber: true }),
  'an R/S label shown': (d, ids) => d.updateAtom(ids[1], { showStereo: true }),
  'a map number': (d, ids) => d.updateAtom(ids[3], { mapNo: 4 }),
};
const bond = (d: Doc, a: number, b: number): number => [...d.adj.get(a)!].find((id) => { const x = d.bonds.get(id)!; return x.a1 === b || x.a2 === b; })!;

type Diagram = { doc: Doc; id: number; data: () => EnergyData };
const put = ({ doc, id }: Diagram, d: EnergyData): void => {
  const s = doc.shapes.get(id)!, mg = s.energy!.margins!;
  doc.edit('Edit Diagram', () => putEnergy(doc, plainMeasure(doc), d, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id));
};

/** Each thing that draws the diagram again. */
const REDRAWS: Record<string, (g: Diagram) => void> = {
  'its energy values hidden': (g) => put(g, { ...g.data(), values: !g.data().values }),
  'a level moved': (g) => put(g, withEnergyPoint(g.data(), 0, 0, 14)),
  'a species renamed': (g) => { const d = g.data(); put(g, { ...d, paths: d.paths.map((p) => ({ ...p, points: p.points.map((q, k) => (k ? q : { ...q, label: 'SM' })) })) }); },
  'a species put in before it': (g) => put(g, insertEnergySpeciesAt(g.data(), 0, -1)),
  'read from right to left': (g) => put(g, mirrorEnergyData(g.data())),
  'its frame resized': ({ doc, id }) => {
    const was = structuredClone(doc.shapes.get(id)!);
    doc.edit('Resize', () => { doc.updateShape(id, { x2: was.x2 + 60, y2: was.y2 + 40 }); refitEnergy(doc, new Map([[`s${id}`, was]]) as never, plainMeasure(doc)); });
  },
};

/** The structure on the diagram, setting by setting, with its atoms numbered by where they sit from each other. */
function shown(doc: Doc): { atoms: unknown[]; bonds: unknown[] } {
  const all = [...doc.atoms.values()];
  const x0 = Math.min(...all.map((a) => a.x)), y0 = Math.min(...all.map((a) => a.y));
  const at = (a: Atom) => `${Math.round(a.x - x0)},${Math.round(a.y - y0)}`;
  const clean = (v: object, skip: string[]) => Object.fromEntries(Object.entries(v).filter(([k, x]) => !skip.includes(k) && x && !(k === 's' && x === 1)).sort(([a], [b]) => (a < b ? -1 : 1)));
  const by = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  return {
    atoms: all.map((a) => ({ at: at(a), ...clean(a, ['id', 'x', 'y', 'cdxInner']) })).sort(by),
    bonds: [...doc.bonds.values()].map((b: Bond) => ({ at: `${at(doc.atoms.get(b.a1)!)}>${at(doc.atoms.get(b.a2)!)}`, ...clean(b, ['id', 'a1', 'a2']) })).sort(by),
  };
}

function diagram(two: boolean): Diagram & { ids: number[] } {
  const drawn = species(two);
  const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn }, { label: 'B', g: 10 }] }] };
  const doc = new Doc();
  const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
  return { doc, id, data: () => doc.shapes.get(id)!.energy!, ids: [...doc.shapes.get(id)!.frame!.speciesAtoms![0]] };
}

describe.each([['one molecule', false], ['two molecules', true]] as const)('Energy diagrams: a change by hand to a species of %s stays when the diagram is drawn again', (_name, two) => {
  it.each(Object.keys(CHANGES))('%s', (change) => {
    for (const [how, redraw] of Object.entries(REDRAWS)) {
      const g = diagram(two);
      g.doc.edit('By hand', () => CHANGES[change](g.doc, g.ids));
      // (and the same in the diagram saved and opened again, as the file has it)
      const back = readCdxml(writeCdxml(g.doc)).doc, backId = [...back.shapes.values()].find((s) => s.energy)!.id;
      const opened: Diagram = { doc: back, id: backId, data: () => back.shapes.get(backId)!.energy! };
      for (const [where, x] of [['', g], [' in the file opened again', opened]] as const) {
        const was = shown(x.doc);
        // (twice: a second copy would be found by the second)
        for (let k = 0; k < 2; k++) redraw(x);
        expect(shown(x.doc), `${change}, then ${how}${where}`).toEqual(was);
      }
    }
  });
});

it('Energy diagrams: atoms added to one molecule of a species of two leave both with their level', () => {
  // (a lone O and a chain of two; a carbon bonded to the O by hand)
  const t = new Doc();
  t.edit('d', () => { t.addAtom(0, 0, 8); const a = t.addAtom(40, 0, 6).id; t.addBond(a, t.addAtom(54.4, 0, 6).id, 2); });
  for (const added of [1, 2, 5]) {
    const doc = new Doc();
    const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: t.contents() }, { label: 'B', g: 10 }] }] };
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const g: Diagram = { doc, id, data: () => doc.shapes.get(id)!.energy! };
    const o = doc.atoms.get(doc.shapes.get(id)!.frame!.speciesAtoms![0][0])!;
    doc.edit('Draw', () => { let last = o.id; for (let k = 1; k <= added; k++) { const n = doc.addAtom(o.x - k * 12, o.y + (k % 2) * 7, 6).id; doc.addBond(last, n, 1); last = n; } });
    const was = shown(doc);
    put(g, withEnergyPoint(g.data(), 0, 0, 14));
    put(g, withEnergyPoint(g.data(), 0, 0, 3));
    expect(shown(doc)).toEqual(was);
    expect(g.data().paths[0].points[0].drawn!.atoms).toHaveLength(3 + added);
  }
});

it('Energy diagrams: a compound number moved by hand stays there where only some of its structure\'s atoms are deleted', () => {
  const t = new Doc();
  t.edit('d', () => { const a = t.addAtom(0, 0, 6).id, b = t.addAtom(14.4, 0, 6).id, c = t.addAtom(28.8, 0, 8).id; t.addBond(a, b, 1); t.addBond(b, c, 1); t.addCaption({ x: 10, y: 24, runs: [{ text: '7a' }], justify: 'left' }); });
  const doc = new Doc();
  const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: t.contents() }, { label: 'B', g: 10 }] }] };
  const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
  const g: Diagram = { doc, id, data: () => doc.shapes.get(id)!.energy! };
  const number = () => [...doc.captions.values()].filter((c) => c.runs.map((r) => r.text).join('') === '7a');
  const first = () => doc.shapes.get(id)!.frame!.speciesAtoms![0], from = () => { const a = doc.atoms.get(first()[0])!, n = number()[0]; return [n.x - a.x, n.y - a.y]; };
  doc.edit('Move', () => doc.updateCaption(number()[0].id, { x: number()[0].x + 40, y: number()[0].y + 9 }));
  const was = from();
  doc.edit('Delete', () => doc.removeAtom(first()[2]));
  for (const values of [false, true]) {
    put(g, { ...g.data(), values });
    expect(number()).toHaveLength(1);
    from().forEach((v, i) => expect(v).toBeCloseTo(was[i], 3));
  }
});
