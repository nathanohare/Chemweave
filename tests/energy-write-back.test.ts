// A hand edit on an energy diagram, stored with the species when the diagram is drawn again: nothing of the
// structure's stereo groups, variable attachments or crossing bonds may change on the way there and back.
// The structures are built here from plain hexagons; there are no chemistry values.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Contents, type EnhancedStereo } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';

const ed = <T,>(doc: Doc, f: () => T): T => { let r!: T; doc.edit('t', () => { r = f(); }); return r; };
const L = 14.4;

/**
 * A ring with a side chain of five atoms (`stereo`: the groups of three of them), two variable attachments that cover
 * different parts of the ring, and two bonds said to cross others. `gap`: how far its numbers are from 1.
 */
function species(stereo: (EnhancedStereo | undefined)[], gap = 0): Contents {
  const doc = new Doc();
  ed(doc, () => {
    const spare = Array.from({ length: gap }, (_, i) => doc.addAtom(900 + i * L, 900, 6).id);
    spare.slice(1).forEach((a, i) => doc.addBond(spare[i], a, 1));
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3), 6).id);
    const bonds = ring.map((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2).id);
    let last = ring[0];
    for (let i = 0; i < 5; i++) {
      const a = doc.addAtom(L * (2 + i), i % 2 ? 6 : 0, 6, stereo[i] ? { enhStereo: stereo[i] } : {}).id;
      bonds.push(doc.addBond(last, a, 1).id);
      last = a;
    }
    const p1 = doc.addAtom(0, 0, 0, { multi: ring.slice(1, 4), ringOf: ring, variable: true }), p2 = doc.addAtom(0, 0, 0, { multi: ring.slice(3, 6), ringOf: ring, variable: true });
    const b1 = doc.addBond(p1.id, doc.addAtom(-2.5 * L, 9, 9).id, 1), b2 = doc.addBond(p2.id, doc.addAtom(-2.5 * L, -9, 17).id, 1);
    doc.updateBond(b1.id, { crossing: [bonds[1], bonds[2]] });
    doc.updateBond(b2.id, { crossing: [bonds[4], b1.id] });
    for (const a of spare) doc.removeAtom(a);
  });
  return structuredClone(doc.contents());
}
/** A stored structure as text, its fields and things in one order. */
const storedText = (c: Contents) => JSON.stringify({ atoms: [...c.atoms].sort((p, q) => p.id - q.id), bonds: [...c.bonds].sort((p, q) => p.id - q.id) }, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : 1))) : v));
const and = (group: number): EnhancedStereo => ({ type: 'and', group });
const or = (group: number): EnhancedStereo => ({ type: 'or', group });

/** A structure in words, whatever its numbers and place: what each atom, group, attachment and crossing names, by place from the corner. */
function inWords(atoms: Atom[], doc: Doc): string {
  const x0 = Math.min(...atoms.map((a) => a.x)), y0 = Math.min(...atoms.map((a) => a.y));
  const at = (id: number) => { const a = doc.atoms.get(id); return a ? `${a.z}@${Math.round((a.x - x0) * 5)},${Math.round((a.y - y0) * 5)}` : 'gone'; };
  const end = (b: number) => { const bd = doc.bonds.get(b); return bd ? [at(bd.a1), at(bd.a2)].sort().join('-') : 'gone'; };
  const mine = new Set(atoms.map((a) => a.id));
  const group = (a: Atom) => (!a.enhStereo || a.enhStereo.type === 'abs' ? a.enhStereo?.type ?? '' : `${a.enhStereo.type}[${atoms.filter((o) => o.enhStereo?.type === a.enhStereo!.type && o.enhStereo.group === a.enhStereo!.group).map((o) => at(o.id)).sort().join(' ')}]`);
  return [
    ...atoms.map((a) => `${at(a.id)} ${a.charge ?? 0} ${group(a)} ${a.multi ? `on ${a.multi.map(at).sort().join(' ')} to ${[...(doc.adj.get(a.id) ?? [])].map(end).join(' ')}` : ''} ${a.ringOf ? `ring ${a.ringOf.map(at).sort().join(' ')}` : ''}`),
    ...[...doc.bonds.values()].filter((b) => mine.has(b.a1)).map((b) => `${end(b.id)} ${b.order} ${b.crossing ? `crosses ${b.crossing.filter((x) => doc.bonds.has(x)).map(end).sort().join(' ')}` : ''}`),
  ].sort().join('\n');
}

function diagram(a: Contents, b: Contents) {
  let doc = new Doc();
  // (a racemate put on the page by hand, so no structure of the diagram has the numbers it is stored with)
  ed(doc, () => { const x = doc.addAtom(3000, 0, 6, { enhStereo: and(1) }).id; doc.addBond(x, doc.addAtom(3000 + L, 0, 9).id, 1); });
  const d: EnergyData = {
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180,
    paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: a }, { label: 'B', g: -5, drawn: b }] }],
  };
  const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
  /** The two species' atoms on the diagram, by the half of it they are in. */
  const atoms = (k: number) => [...doc.atoms.values()].filter((x) => x.x < 2000 && (x.x < 500) === (k === 0));
  return {
    get doc() { return doc; },
    atoms,
    words: () => [0, 1].map((k) => inWords(atoms(k), doc)),
    stored: (k: number) => doc.shapes.get(id)!.energy!.paths[0].points[k].drawn!,
    redraw: () => ed(doc, () => { const s = doc.shapes.get(id)!, mg = s.energy!.margins!; putEnergy(doc, plainMeasure(doc), s.energy!, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); }),
    reopen: () => { const c = JSON.parse(JSON.stringify(doc.contents())) as Contents; doc = new Doc(); doc.restoreContents(c); },
    edit: (f: (doc: Doc) => void) => ed(doc, () => f(doc)),
    /** Each structure's stereo groups by their numbers on the drawing: a redraw changes none, also one number given to both by hand. */
    groups: () => [0, 1].map((k) => atoms(k).map((x) => (x.enhStereo ? `${x.enhStereo.type}${x.enhStereo.group ?? ''}` : '')).filter(Boolean).sort().join(' ')),
    /** No stereo group is in two structures. */
    apart: () => {
      const names = [0, 1].map((k) => new Set(atoms(k).flatMap((x) => (x.enhStereo && x.enhStereo.type !== 'abs' ? [`${x.enhStereo.type}${x.enhStereo.group}`] : []))));
      return [...names[0]].every((n) => !names[1].has(n) && n !== 'and1') && !names[1].has('and1');
    },
  };
}

describe('a structure changed by hand on an energy diagram', () => {
  const two = () => diagram(species([and(1), undefined, and(1), or(1)], 3), species([and(1), and(2), and(1), and(2)], 7));
  const stereo = (c: Contents) => [...c.atoms].sort((p, q) => p.id - q.id).flatMap((a) => (a.enhStereo ? [`${a.enhStereo.type}${a.enhStereo.group}`] : []));

  it('stays one racemic group when one of its atoms is moved', () => {
    const g = two(), was = [0, 1].map((k) => stereo(g.stored(k)));
    for (const k of [0, 1]) {
      const a = g.atoms(k).find((x) => x.enhStereo)!;
      g.edit((doc) => doc.moveAtoms([a.id], 2, 1));
    }
    const shown = g.words();
    g.redraw();
    expect(g.words()).toEqual(shown);
    expect([0, 1].map((k) => stereo(g.stored(k)))).toEqual(was);
  });

  it('keeps the bonds another one crosses, in the stored structure\'s numbers', () => {
    const crossings = (c: Contents) => [...c.bonds].sort((p, q) => p.id - q.id).map((b) => b.crossing);
    const g = two(), was = crossings(g.stored(1));
    const b = [...g.doc.bonds.values()].find((x) => g.doc.atoms.get(x.a1)!.x > 500 && g.doc.atoms.get(x.a1)!.x < 2000 && x.order === 2)!;
    g.edit((doc) => doc.updateBond(b.id, { order: 1 }));
    const shown = g.words();
    g.redraw();
    expect(g.words()).toEqual(shown);
    expect(crossings(g.stored(1))).toEqual(was);
  });

  it('keeps an atom added to a variable attachment, with another attachment on the same ring', () => {
    const g = two();
    const pts = g.atoms(1).filter((x) => x.multi);
    g.edit((doc) => doc.updateAtom(pts[0].id, { multi: [...pts[0].multi!, pts[0].ringOf![0]] }));
    const shown = g.words();
    g.redraw();
    expect(g.words()).toEqual(shown);
  });

  it('keeps two variable attachments of one ring apart when a bond is changed', () => {
    const g = two();
    const b = [...g.doc.bonds.values()].find((x) => g.atoms(0).some((a) => a.id === x.a1) && x.order === 2)!;
    g.edit((doc) => doc.updateBond(b.id, { order: 1 }));
    g.redraw();
    expect(g.stored(0).atoms.filter((a) => a.multi).map((p) => g.stored(0).bonds.filter((x) => x.a1 === p.id || x.a2 === p.id).length)).toEqual([1, 1]);
  });

  it('keeps each of two variable attachments where it was when one is deleted and put back', () => {
    for (const which of [0, 1]) {
      const g = two();
      const p = g.atoms(1).filter((x) => x.multi)[which], far = (doc: Doc) => { const b = doc.bonds.get(doc.adj.get(p.id)![0])!; return doc.atoms.get(b.a1 === p.id ? b.a2 : b.a1)!; };
      const shown = g.words();
      g.edit((doc) => {
        const { id: _i, ...point } = structuredClone(p), x = far(doc), { id: _j, ...held } = structuredClone(x);
        const crossing = doc.bonds.get(doc.adj.get(p.id)![0])!.crossing;
        doc.removeAtom(p.id);
        doc.removeAtom(x.id);
        const at = doc.addAtom(point.x, point.y, 0, point).id;
        doc.updateBond(doc.addBond(at, doc.addAtom(held.x, held.y, held.z).id, 1).id, { crossing });
      });
      g.redraw();
      expect(g.words()[1].split('\n').filter((l) => l.includes(' on '))).toEqual(shown[1].split('\n').filter((l) => l.includes(' on ')));
    }
  });

  it('keeps two variable attachments apart when their piece of the species is moved', () => {
    for (const same of [false, true]) {
      const doc = new Doc();
      ed(doc, () => {
        let last = doc.addAtom(-14 * L, 0, 6).id;
        for (let i = 1; i < 16; i++) { const a = doc.addAtom((i - 14) * L * 0.6 - 6 * L, i % 2 ? 7 : 0, 6).id; doc.addBond(last, a, 1); last = a; }
        const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3), 6).id);
        ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
        for (const [k, z] of [[0, 9], [3, 17]]) doc.addBond(doc.addAtom(0, 0, 0, { multi: same ? ring.slice(0, 3) : ring.slice(k, k + 3), ringOf: ring, variable: true }).id, doc.addAtom(2.5 * L, k ? 9 : -9, z).id, 1);
      });
      const g = diagram(structuredClone(doc.contents()), species([and(1)]));
      const pts = g.atoms(0).filter((x) => x.multi);
      const piece = new Set(pts.flatMap((x) => [x.id, ...x.ringOf!, ...g.doc.adj.get(x.id)!.flatMap((b) => { const bd = g.doc.bonds.get(b)!; return [bd.a1, bd.a2]; })]));
      const attached = () => g.words()[0].split('\n').filter((l) => l.includes(' on ')).map((l) => l.match(/(?:9|17)@/g)!.join());
      expect(attached().sort()).toEqual(['17@', '9@']);
      g.edit((d) => d.moveAtoms([...piece], 8, 5));
      const shown = g.words();
      for (let i = 0; i < 2; i++) {
        g.redraw();
        const ids = g.stored(0).atoms.map((a) => a.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(g.words()).toEqual(shown);
      }
    }
  });

  it('keeps a stereo group set, changed or cleared by hand', () => {
    for (const enhStereo of [{ type: 'abs' as const }, or(1), and(9), undefined]) {
      const g = two();
      expect(g.apart()).toBe(true);
      const a = g.atoms(1).find((x) => x.enhStereo)!;
      g.edit((doc) => doc.updateAtom(a.id, { enhStereo }));
      const shown = g.words(), groups = g.groups();
      g.redraw();
      expect(g.words()).toEqual(shown);
      expect(g.groups()).toEqual(groups);
    }
  });

  it('reads a diagram drawn when its copies still had the stored numbers', () => {
    const g = two(), was = g.stored(1), ringOf = was.atoms.find((a) => a.multi)!.ringOf!, crossing = was.bonds.map((b) => b.crossing);
    g.edit((doc) => {
      for (const a of g.atoms(1).filter((x) => x.multi)) doc.updateAtom(a.id, { ringOf: ringOf.slice() });
      const live = [...doc.bonds.values()].filter((b) => b.crossing && doc.atoms.get(b.a1)!.x > 500);
      live.forEach((b, i) => doc.updateBond(b.id, { crossing: crossing.filter((x) => x)[i] }));
      doc.moveAtoms([g.atoms(1).find((x) => x.enhStereo)!.id], 2, 1);
    });
    g.redraw();
    expect(g.stored(1).atoms.filter((a) => a.multi).map((a) => a.ringOf)).toEqual([ringOf, ringOf]);
    expect(g.stored(1).bonds.map((b) => b.crossing)).toEqual(crossing);
  });

  it('is drawn and stored the same after any run of edits, redraws, saving and opening', () => {
    let seed = 1;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const pick = <T,>(l: T[]): T => l[rnd(l.length)];
    for (let run = 0; run < 60; run++) {
      const sets = [[and(1), undefined, and(1), or(1)], [and(1), and(2), and(1), and(2)], [or(2), and(3), or(2), { type: 'abs' as const }, and(3)], [and(2), and(1), or(1), and(1), or(1)]];
      const g = diagram(species(pick(sets), rnd(9)), species(pick(sets), rnd(9)));
      const done: string[] = [];
      expect(g.apart()).toBe(true);
      for (let round = 0; round < 6; round++) {
        const k = rnd(2), plain = g.atoms(k).filter((x) => !x.multi && x.z === 6), a = pick(plain);
        const what = pick(['move', 'element', 'charge', 'order', 'add', 'delete', 'group', 'attach', 'twist']);
        g.edit((doc) => {
          if (what === 'move') doc.moveAtoms([a.id], 1 + rnd(4), rnd(4));
          if (what === 'element') doc.updateAtom(pick(plain.filter((x) => (doc.adj.get(x.id) ?? []).length)).id, { z: 7 });
          if (what === 'charge') doc.updateAtom(a.id, { charge: 1 });
          if (what === 'order') { const b = doc.bonds.get(pick([...doc.adj.get(a.id)!]))!; doc.updateBond(b.id, { order: b.order === 1 ? 2 : 1 }); }
          if (what === 'add') doc.addBond(a.id, doc.addAtom(a.x + 5, a.y + 13, 8).id, 1);
          if (what === 'delete') { const end = plain.filter((x) => doc.adj.get(x.id)!.length === 1); if (end.length) doc.removeAtom(end[0].id); }
          if (what === 'group') doc.updateAtom(a.id, { enhStereo: pick([and(1 + rnd(5)), or(1 + rnd(4)), undefined]) });
          if (what === 'attach') { const p = g.atoms(k).find((x) => x.multi)!; doc.updateAtom(p.id, { multi: p.multi!.length > 2 ? p.multi!.slice(1) : p.ringOf!.slice(1, 5) }); }
          if (what === 'twist') { const e = plain.filter((x) => x.enhStereo); if (e.length) doc.moveAtoms([pick(e).id], 0, 3); const b = [...doc.bonds.values()].find((x) => x.order === 2 && x.a1 === plain[0].id); if (b) doc.updateBond(b.id, { order: 1 }); }
        });
        done.push(`${what} ${k}`);
        const shown = g.words(), groups = g.groups();
        if (rnd(2)) { g.reopen(); done.push('reopen'); }
        g.redraw();
        expect(g.words(), `run ${run}: ${done.join(', ')}`).toEqual(shown);
        expect(g.groups(), done.join(', ')).toEqual(groups);
        const stored = [0, 1].map((i) => storedText(g.stored(i)));
        g.reopen();
        g.redraw();
        expect(g.words()).toEqual(shown);
        // (nothing changed since, so nothing is stored anew)
        expect([0, 1].map((i) => storedText(g.stored(i)))).toEqual(stored);
      }
    }
  }, 30000);
});
