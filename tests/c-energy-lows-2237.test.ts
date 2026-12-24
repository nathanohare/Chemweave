// Coordinators #2237: what is done by hand to a species' structure on an energy diagram stays when the diagram is drawn
// again: a structure deleted, a label drawn out, and orbitals on one atom. The structures are built here from plain
// carbon chains; there are no chemistry values.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Contents } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { putOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';

const L = 14.4;
const ed = <T,>(doc: Doc, f: () => T): T => { let r!: T; doc.edit('t', () => { r = f(); }); return r; };
const orbital = (kind: OrbitalSpec['kind']): OrbitalSpec => ({ kind, look: 'outline', angle: 0, size: L });
/** A chain of `n` carbons, with orbitals on its first. */
function chain(n: number, orbitals: OrbitalSpec['kind'][] = []): Contents {
  const doc = new Doc();
  ed(doc, () => {
    const ids = Array.from({ length: n }, (_, i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id);
    ids.slice(1).forEach((a, i) => doc.addBond(ids[i], a, 1));
    for (const kind of orbitals) putOrbital(doc, orbital(kind), { x: 0, y: 0 }, ids[0]);
  });
  return structuredClone(doc.contents());
}
/** The structure with a text under it, in a group. */
const withNote = (c: Contents): Contents => ({ ...c, captions: [{ id: 900, x: 0, y: 30, runs: [{ text: 'note' }], grp: 1 } as Contents['captions'][number]] });
const notes = (doc: Doc) => [...doc.captions.values()].filter((t) => t.runs.some((r) => r.text === 'note'));
function diagram(...structures: Contents[]) {
  let doc = new Doc();
  const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180,
    paths: [{ name: '', color: '#000000', points: structures.map((drawn, k) => ({ label: 'ABC'[k], g: -5 * k, drawn })) }] };
  const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
  return {
    get doc() { return doc; },
    data: () => doc.shapes.get(id)!.energy!,
    edit: (f: (doc: Doc) => void) => ed(doc, () => f(doc)),
    reopen: () => { const c = JSON.parse(JSON.stringify(doc.contents())) as Contents; doc = new Doc(); doc.restoreContents(c); },
    /** Drawn again with the first energy changed, and its structure with `drawn`. */
    redraw: (g: number, drawn?: Contents) => ed(doc, () => {
      const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!;
      e.paths[0].points[0].g = g;
      if (drawn) e.paths[0].points[0].drawn = drawn;
      putEnergy(doc, plainMeasure(doc), e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id);
    }),
    lobes: () => [...doc.shapes.values()].filter((s) => s.orb),
  };
}

describe('a species whose whole structure is deleted from an energy diagram', () => {
  it('stays without one when an energy is changed, again, and after the file is opened', () => {
    const p = diagram(chain(4), chain(6));
    p.edit((doc) => { for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id); });
    expect(p.doc.atoms.size).toBe(6);
    p.redraw(3);
    expect(p.doc.atoms.size).toBe(6);
    p.reopen();
    p.redraw(4);
    expect(p.doc.atoms.size).toBe(6);
    expect(p.data().paths[0].points.map((q) => [q.label, q.drawn?.atoms.length])).toEqual([['A', undefined], ['B', 6]]);
  });
  it('is drawn again after Undo, and the other structure deleted leaves only the levels', () => {
    const p = diagram(chain(4), chain(6));
    p.edit((doc) => { for (const a of [...doc.atoms.keys()]) doc.removeAtom(a); });
    p.redraw(3);
    expect(p.doc.atoms.size).toBe(0);
    p.doc.undo(); p.doc.undo();
    p.redraw(3);
    expect(p.doc.atoms.size).toBe(10);
  });
  it('leaves its compound number on the drawing, once', () => {
    const p = diagram(withNote(chain(4)), chain(6));
    p.edit((doc) => { for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id); });
    for (const g of [3, 4]) {
      p.redraw(g);
      expect([p.doc.atoms.size, notes(p.doc).length]).toEqual([6, 1]);
    }
  });
  it('leaves a centered number typed longer since', () => {
    const c = withNote(chain(4));
    Object.assign(c.captions[0], { justify: 'center', width: 20 });
    const p = diagram(c, chain(6));
    p.edit((doc) => {
      const [t] = notes(doc);
      doc.updateCaption(t.id, { x: t.x - 10, width: 40, runs: [{ text: 'longer note' }] });
      for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id);
    });
    p.redraw(3);
    expect([...p.doc.captions.values()].filter((t) => t.runs.some((r) => r.text === 'longer note'))).toHaveLength(1);
  });
  it('has its number once where the settings give it another structure', () => {
    const p = diagram(withNote(chain(4)), chain(6));
    p.edit((doc) => { for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id); });
    p.redraw(3, withNote(chain(5)));
    expect([p.doc.atoms.size, notes(p.doc).length]).toEqual([11, 1]);
  });
  it('is drawn where the settings give it another, the same atoms with an orbital added', () => {
    const p = diagram(chain(4), chain(6));
    p.edit((doc) => { for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id); });
    p.redraw(3, chain(4, ['p']));
    expect([p.doc.atoms.size, p.lobes().length]).toEqual([10, 2]);
  });
  it('shows the geometry of its file where those are drawn', () => {
    const p = diagram(chain(4), chain(6));
    p.edit((doc) => {
      const s = [...doc.shapes.values()].find((x) => x.energy)!, e = structuredClone(s.energy!);
      e.structures = true;
      e.paths[0].points[0].geom = [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 1, y: 0, z: 0 }];
      doc.updateShape(s.id, { energy: e });
      for (const a of [...doc.atoms.values()].filter((x) => x.x < 500)) doc.removeAtom(a.id);
    });
    p.redraw(3);
    expect(p.data().paths[0].points.map((q) => q.drawn?.atoms.length)).toEqual([undefined, 6]);
  });
});

describe('a species of an energy diagram drawn as one label', () => {
  /** A diagram whose first species is one label, drawn out by Expand Label. */
  async function expanded(label: string, more: (c: Contents) => Contents = (c) => c) {
    const c = chain(1);
    Object.assign(c.atoms[0], { label });
    const p = diagram(more(c), chain(6));
    const a = [...p.doc.atoms.values()].find((x) => x.label === label)!;
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const mb = RDKit.get_mol(expandSmiles(p.doc, a.id, oneBondSmiles(p.doc, a)!)).get_molblock();
    p.edit((doc) => expandWithMolblock(doc, a.id, mb));
    return { p, own: () => [...p.doc.atoms.values()].filter((x) => x.x < 500), stored: () => p.data().paths[0].points[0].drawn?.atoms.length };
  }
  it('is the expanded structure after Expand Label, once', async () => {
    const { p, stored } = await expanded('CH3CH2OH');
    const size = p.doc.atoms.size;
    expect(size).toBe(9);
    for (const g of [3, 4]) {
      p.redraw(g);
      expect(p.doc.atoms.size).toBe(size);
      expect(stored()).toBe(size - 6);
    }
  });
  it.each(['KOtBu', 'NaBH4', 'LiAlH4'])('keeps every separate part of an expanded %s', async (label) => {
    const { p, own, stored } = await expanded(label);
    const n = own().length;
    expect(new Set(own().map((x) => Math.min(...p.doc.fragmentOf(x.id)))).size).toBe(2);
    p.reopen();
    for (const g of [3, 4]) {
      p.redraw(g);
      expect([own().length, stored(), p.doc.atoms.size]).toEqual([n, n, n + 6]);
    }
  });
  it('stays with the atoms left after any one of the expanded ones is deleted, and goes with the last', async () => {
    for (const label of ['CH3CH2OH', 'KOtBu']) for (let i = 0; i < (await expanded(label)).own().length; i++) {
      const { p, own, stored } = await expanded(label, withNote);
      const n = own().length - 1;
      p.edit((doc) => doc.removeAtom(own()[i].id));
      for (const g of [3, 4]) {
        p.redraw(g);
        expect([label, i, own().length, stored(), p.doc.atoms.size, notes(p.doc).length]).toEqual([label, i, n, n, n + 6, 1]);
      }
      p.edit((doc) => { for (const a of own()) doc.removeAtom(a.id); });
      p.redraw(5);
      expect([p.doc.atoms.size, stored()]).toEqual([6, undefined]);
    }
  });
});

describe('an s and a dz² orbital on one atom of a species of an energy diagram', () => {
  it('stay whole where an s and a dz² are on one atom and the s was sent behind or brought in front', () => {
    const p = diagram(chain(4, ['dz2', 's']), chain(6));
    const parts = () => p.lobes().map((s) => `${s.orb!.kind}${s.orb!.id === p.lobes().find((o) => o.orb!.kind === s.orb!.kind)!.orb!.id}`).sort();
    const s = p.lobes().find((o) => o.orb!.kind === 's')!;
    // (the s in front of the ring in the list, as Send to Back leaves it, and recolored)
    p.edit((doc) => { const all = [...doc.shapes.values()]; doc.shapes.clear(); for (const x of [s, ...all.filter((o) => o.id !== s.id)]) doc.shapes.set(x.id, x); doc.updateShape(s.id, { fillColor: '#ff0000' }); });
    p.redraw(3);
    expect(parts()).toEqual(['dz2true', 'dz2true', 'dz2true', 'strue']);
    expect(p.lobes().filter((o) => o.fillColor === '#ff0000').map((o) => o.orb!.kind)).toEqual(['s']);
    expect(p.lobes().filter((o) => o.orb!.id === p.lobes().find((x) => x.orb!.kind === 's')!.orb!.id)).toHaveLength(1);
  });
});

describe('an orbital put by hand on a species of an energy diagram', () => {
  it('does not join a text of the structure that is in a group', () => {
    const p = diagram(withNote(chain(4)), chain(6));
    p.edit((doc) => {
      const a = [...doc.atoms.values()].sort((x, y) => x.x - y.x)[0];
      putOrbital(doc, orbital('p'), a, a.id, 77);
    });
    p.redraw(3);
    const [note] = notes(p.doc);
    expect(note).toBeDefined();
    expect(p.lobes().length).toBe(2);
    expect(p.lobes().some((s) => s.grp === undefined || s.grp === note.grp)).toBe(false);
  });
});
