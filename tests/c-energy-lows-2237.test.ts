// Coordinators #2237: what is done by hand to a species' structure on an energy diagram stays when the diagram is drawn
// again: a structure deleted, a Group or Ungroup, and orbitals on one atom. The structures are built here from plain
// carbon chains; there are no chemistry values.
import { describe, expect, it } from 'vitest';
import { Doc, type Contents, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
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
    /** Drawn again with the first energy changed. */
    redraw: (g: number) => ed(doc, () => {
      const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!;
      e.paths[0].points[0].g = g;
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
});

describe('orbitals on a species of an energy diagram', () => {
  const groups = (shapes: Shape[]) => new Set(shapes.map((s) => s.grp)).size;
  it('keep a Group or Ungroup done by hand, with nothing else changed', () => {
    const p = diagram(chain(4, ['p', 'p']), chain(6));
    expect([p.lobes().length, groups(p.lobes())]).toEqual([4, 2]);
    p.edit((doc) => { const g = p.lobes()[0].grp; for (const s of p.lobes()) doc.updateShape(s.id, { grp: g }); });
    p.redraw(3);
    expect(groups(p.lobes())).toBe(1);
    p.edit((doc) => { for (const s of p.lobes()) doc.updateShape(s.id, { grp: undefined }); });
    p.redraw(4);
    expect(p.lobes().map((s) => s.grp)).toEqual([undefined, undefined, undefined, undefined]);
  });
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
  it('put on by hand do not join a text of the structure that is in a group', () => {
    const c = chain(4);
    c.captions.push({ id: 900, x: 0, y: 30, runs: [{ text: 'note' }], grp: 1 } as Contents['captions'][number]);
    const p = diagram(c, chain(6));
    p.edit((doc) => {
      const a = [...doc.atoms.values()].sort((x, y) => x.x - y.x)[0];
      putOrbital(doc, orbital('p'), a, a.id, 77);
    });
    p.redraw(3);
    const note = [...p.doc.captions.values()].find((t) => t.runs.some((r) => r.text === 'note'));
    expect(note).toBeDefined();
    expect(p.lobes().length).toBe(2);
    expect(p.lobes().some((s) => s.grp === undefined || s.grp === note!.grp)).toBe(false);
  });
});
