// @vitest-environment jsdom
// What the outside recheck of the aromatic warning found: a complete Cp ring with no metal yet, and
// the bond out of an aromatic ring that some files write as aromatic.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { TEMPLATES, freePlacement, placeTemplate } from '../src/chem/templates';
import { StructureChecks } from '../src/chem/warnings';
import { splitHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

let RDKit: { get_mol(s: string): { get_descriptors(): string; delete(): void } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
function exactMass(doc: Doc): number {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  try { return (JSON.parse(m.get_descriptors()) as { exactmw: number }).exactmw; } finally { m.delete(); }
}

const warnings = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return [...c.bonds.values()].flat(); };
/** A ring of n carbons with this order of bonds, and a chain of atoms out of its first one. */
function ring(n: number, order: number, out: [number, number][] = []) {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const at = Array.from({ length: n }, (_, i) => doc.addAtom(100 + 14 * Math.cos(i * 2 * Math.PI / n), 100 + 14 * Math.sin(i * 2 * Math.PI / n)).id);
    at.forEach((a, i) => doc.addBond(a, at[(i + 1) % n], order));
    let from = at[0], x = 114;
    for (const [z, o] of out) { x += 14; const next = doc.addAtom(x, 100, z).id; doc.addBond(from, next, o); from = next; }
    return at;
  });
  return { doc, ids };
}

/** A five-ring with one or two benzene rings fused to it (indenyl, fluorenyl), every bond aromatic; `ids` are the five-ring's. */
function fused(n: number) {
  const { doc, ids } = ring(5, 1.5);
  doc.edit('Draw', () => {
    for (let k = 0; k < n; k++) {
      const more = [0, 1, 2, 3].map((i) => doc.addAtom(140 + 60 * k + 14 * (i % 2), 100 + 14 * i).id), chain = [ids[1 + 2 * k], ...more, ids[2 + 2 * k]];
      chain.slice(1).forEach((a, i) => doc.addBond(chain[i], a, 1.5));
    }
  });
  return { doc, ids };
}
/** An iron atom on the middle of a ring. Gives its bond. */
const onMetal = (doc: Doc, ids: number[]) => doc.edit('Draw', () => doc.addBond(doc.addAtom(100, 140, 26).id, doc.addAtom(100, 100, 0, { multi: [...ids] }).id).id);

describe('the warning on aromatic bonds that count as single', () => {
  const cp = TEMPLATES.filter((t) => t.id.startsWith('persp-cp'));
  it('is one, about its charge or metal, for each perspective Cp template placed', () => {
    expect(cp.length).toBe(6);
    for (const t of cp) {
      const doc = new Doc();
      doc.edit('Template', () => placeTemplate(doc, t, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
      expect(warnings(doc)).toEqual([expect.stringMatching(/Give it its charge, or bond a metal to its middle/)]);
    }
  });
  it('goes from a Cp ring once it has its charge, and comes back without it', () => {
    const { doc, ids } = ring(5, 1.5), live = new StructureChecks(doc);
    live.update();
    expect(live.bonds.size).toBe(1);
    doc.edit('Charge', () => doc.updateAtom(ids[3], { charge: -1 }));
    live.update();
    expect(live.bonds.size).toBe(0);
    doc.undo();
    live.update();
    expect(live.bonds.size).toBe(1);
  });
  it('moves to another bond when the one it is on changes', () => {
    const { doc } = ring(5, 1.5), live = new StructureChecks(doc);
    live.update();
    const [on] = live.bonds.keys();
    doc.edit('Single', () => doc.updateBond(on, { order: 1 }));
    live.update();
    expect([...live.bonds.keys()]).toHaveLength(4);
    expect([...live.bonds.values()].flat()).toEqual(warnings(doc));
  });
  it('is not on a bond out of an aromatic ring that a file writes as aromatic, as in toluene', () => {
    expect(warnings(ring(6, 1.5, [[6, 1.5]]).doc)).toEqual([]);
  });
  it('is not on a CH3 bond of a Kekulé ring or of a Cp ring on a metal either', () => {
    const kekule = ring(6, 1, [[6, 1.5]]);
    kekule.doc.edit('Draw', () => [...kekule.doc.bonds.values()].slice(0, 6).forEach((b, i) => { if (i % 2) kekule.doc.updateBond(b.id, { order: 2 }); }));
    expect(warnings(kekule.doc)).toEqual([]);
    const { doc, ids } = ring(5, 1.5, [[6, 1.5]]);
    onMetal(doc, ids);
    expect(warnings(doc)).toEqual([]);
  });
  it('is on a ring with lines from a metal to its atoms, unless they give each its hydrogens', () => {
    // [the ring, its atoms, those a metal has a line to, whether it is warned about]
    const cases: [string, { doc: Doc; ids: number[] }, number[], boolean][] = [
      ['C5H5, five lines', ring(5, 1.5), [0, 1, 2, 3, 4], false], ['C5H5, three lines', ring(5, 1.5), [0, 1, 2], true], ['C5H5, two lines', ring(5, 1.5), [0, 1], true],
      ['C5H4CH3', ring(5, 1.5, [[6, 1]]), [0, 1, 2, 3, 4], true], ['indenyl', fused(1), [0, 1, 2, 3, 4], true], ['fluorenyl', fused(2), [0, 1, 2, 3, 4], true],
    ];
    for (const [name, { doc, ids }, to, warned] of cases) {
      const fe = doc.edit('Draw', () => { const m = doc.addAtom(100, 140, 26).id; for (const i of to) doc.addBond(m, ids[i]); return m; });
      expect([name, warnings(doc)]).toEqual([name, warned ? [expect.stringMatching(/Bond the metal to its middle/)] : []]);
      expect(doc.degree(fe)).toBe(to.length);
    }
  });
  it('is on an allyl with lines from a metal, unless they give each carbon its hydrogens', () => {
    // [a CH3 on the middle carbon, the number of its three carbons with a line, the bonds warned about]
    const cases: [boolean, number, number][] = [[false, 3, 0], [true, 3, 2], [false, 2, 1]];
    for (const [methyl, lines, warned] of cases) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const [a, b, c] = [0, 1, 2].map((i) => doc.addAtom(100 + 12 * i, 100 + 7 * (i % 2)).id), fe = doc.addAtom(112, 130, 26).id;
        doc.addBond(a, b, 1.5); doc.addBond(b, c, 1.5);
        [a, b, c].slice(0, lines).forEach((x) => doc.addBond(fe, x));
        if (methyl) doc.addBond(b, doc.addAtom(112, 80).id);
      });
      expect([methyl, lines, warnings(doc).length]).toEqual([methyl, lines, warned]);
    }
  });
  it('comes when a fused ligand on the middle of its ring is split into lines, as its formula changes', () => {
    for (const n of [1, 2]) {
      const { doc, ids } = fused(n), live = new StructureChecks(doc);
      const hapto = onMetal(doc, ids);
      live.update();
      expect(live.bonds.size).toBe(0);
      const mass = exactMass(doc);
      doc.edit('Split Hapto Bond', () => splitHapto(doc, hapto));
      live.update();
      expect(exactMass(doc)).not.toBeCloseTo(mass, 1);
      expect(live.bonds.size).toBe(1);
      expect([...live.bonds.values()].flat()).toEqual(warnings(doc));
      doc.undo();
      live.update();
      expect(live.bonds.size).toBe(0);
    }
    // (a C5H5 keeps its formula, and has none)
    const { doc, ids } = ring(5, 1.5), hapto = onMetal(doc, ids), mass = exactMass(doc);
    doc.edit('Split Hapto Bond', () => splitHapto(doc, hapto));
    expect(exactMass(doc)).toBeCloseTo(mass, 3);
    expect(warnings(doc)).toEqual([]);
  });
  it('is still there when a Cp template is saved as CDXML and opened', () => {
    for (const t of cp) {
      const doc = new Doc();
      doc.edit('Template', () => placeTemplate(doc, t, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
      expect(warnings(readCdxml(writeCdxml(doc)).doc)).toEqual(warnings(doc));
    }
  });
  it('stays on each aromatic bond of a half-aromatic ring fused to a benzene ring', () => {
    const { doc, ids } = ring(6, 1.5);
    doc.edit('Draw', () => {
      const more = [0, 1, 2, 3].map((i) => doc.addAtom(130 + 14 * (i % 2), 100 + 14 * i).id), chain = [ids[0], ...more, ids[1]];
      chain.slice(1).forEach((a, i) => doc.addBond(chain[i], a, i === 0 || i === 4 ? 1.5 : 1));
    });
    expect(warnings(doc)).toEqual(Array(2).fill(expect.stringMatching(/not in a complete aromatic ring/)));
  });
  it('stays when an edit near the far end of the bond leaves the ring alone', () => {
    const { doc } = ring(5, 1.5, [[6, 1.5]]), live = new StructureChecks(doc);
    const ch3 = [...doc.atoms.values()].at(-1)!;
    const o = doc.edit('Draw', () => doc.addAtom(ch3.x + 1, ch3.y, 8).id);
    live.update();
    doc.edit('Move', () => doc.updateAtom(o, { x: 300 }));
    live.update();
    expect([...live.bonds.values()].flat().sort()).toEqual(warnings(doc).sort());
    expect(live.bonds.size).toBe(2);
  });
  it('is on a bond drawn dashed, not on a plain one, and says to draw the bonds of a ring no charge would make aromatic', () => {
    const { doc } = ring(5, 1.5), first = [...doc.bonds.keys()][0];
    doc.edit('Draw', () => doc.updateBond(first, { plain: true }));
    const c = new StructureChecks(doc);
    c.update();
    expect([...c.bonds.keys()]).toEqual([first + 1]);
    expect(warnings(ring(6, 1.5, [[8, 2]]).doc)).toEqual([expect.stringMatching(/Draw its single and double bonds instead/)]);
  });
  it('is still on aromatic bonds away from the ring, and on one out of a ring that is not aromatic', () => {
    expect(warnings(ring(6, 1.5, [[6, 1.5], [8, 1.5]]).doc)).toHaveLength(1);
    expect(warnings(ring(6, 1, [[6, 1.5]]).doc)).toHaveLength(1);
  });
});
