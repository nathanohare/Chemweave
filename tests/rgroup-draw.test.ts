// R groups drawn in the R-Group Table (its pencil): the group put on the core in place of its R label, alone or
// inside a longer label (OR1, CO2R, NR2). Each product is compared with its InChI in the NIST Chemistry WebBook
// (https://webbook.nist.gov), found there by name.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { rGroupCells, rowMolfiles, rowStructure, substituted, withGroups } from '../src/chem/rgroup';
import { attachmentStart, canDrawGroup, drawnGroupProblem, groupOnly, restartGroup, type DrawnGroup, type GroupValue } from '../src/chem/rgroup-draw';
import { buildVariant, genericSites } from '../src/chem/markush';
import { toMolfile } from '../src/chem/molfile';
import { structureDoc } from '../src/sheet/structure-doc';
import { figureBox, refitTableFigures } from '../src/editor/table-figs';
import { plainMeasure } from '../src/chem/reaction';
import { tableWithStructures } from '../src/ui/pasted-cell-drawings';
import { layoutTable } from '../src/table';

const ANISOLE = 'InChI=1S/C7H8O/c1-8-7-5-3-2-4-6-7/h2-6H,1H3';
const BIPHENYL = 'InChI=1S/C12H10/c1-3-7-11(8-4-1)12-9-5-2-6-10-12/h1-10H';
const METHOXYBIPHENYL = 'InChI=1S/C13H12O/c1-14-13-9-7-12(8-10-13)11-5-3-2-4-6-11/h2-10H,1H3';
const DIPHENYL_ETHER = 'InChI=1S/C12H10O/c1-3-7-11(8-4-1)13-12-9-5-2-6-10-12/h1-10H';
const PHENYL_BENZOATE = 'InChI=1S/C13H10O2/c14-13(11-7-3-1-4-8-11)15-12-9-5-2-6-10-12/h1-10H';
const TRIPHENYLAMINE = 'InChI=1S/C18H15N/c1-4-10-16(11-5-1)19(17-12-6-2-7-13-17)18-14-8-3-9-15-18/h1-15H';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const read = <T>(molblock: string, get: (m: { get_inchi(): string; get_stereo_tags(): string }) => T): T => { const m = RDKit.get_mol(molblock); try { return get(m); } finally { m.delete(); } };
const inchi = (molblock: string) => read(molblock, (m) => m.get_inchi());
const cip = (molblock: string) => read(molblock, (m) => (JSON.parse(m.get_stereo_tags()) as { CIP_atoms: [number, string][] }).CIP_atoms.map((t) => t[1].replace(/[()]/g, '')));

/** A benzene ring with these labels round it, by ring position. */
function benzene(at: Record<number, string>, scale = 1): { doc: Doc; ids: number[] } {
  const doc = new Doc(), L = doc.style.bondLength * scale;
  doc.edit('core', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
    ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
    for (const [i, label] of Object.entries(at)) doc.addBond(ring[+i], doc.addAtom(Math.cos((+i * Math.PI) / 3) * 2 * L, Math.sin((+i * Math.PI) / 3) * 2 * L, 6, { label }).id);
  });
  return { doc, ids: [...doc.atoms.keys()] };
}

/** A group drawn from an attachment point, `draw` adding to its first atom. */
function group(draw: (d: Doc, first: Atom, point: Atom) => void, text?: string): DrawnGroup {
  const d = structureDoc(attachmentStart(ACS_1996), ACS_1996);
  const point = [...d.atoms.values()].find((a) => a.attach)!, first = [...d.atoms.values()].find((a) => !a.attach)!;
  d.edit('draw', () => draw(d, first, point));
  return { drawing: groupOnly(d.contents()), ...(text ? { text } : {}) };
}
const phenyl = (text?: string) => group((d, c1) => {
  const L = d.style.bondLength, ring = [c1.id];
  for (let i = 1; i < 6; i++) ring.push(d.addAtom(c1.x + L + L * Math.cos(Math.PI + (i * Math.PI) / 3), c1.y + L * Math.sin(Math.PI + (i * Math.PI) / 3)).id);
  ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
}, text);
const made = (at: Record<number, string>, values: Record<string, GroupValue>) => { const { doc, ids } = benzene(at); return substituted(doc, ids, values); };

describe('a drawn R group on a core', () => {
  it('takes the place of its R label, beside groups that were typed', () => {
    expect(inchi(made({ 0: 'R1' }, { R1: phenyl() }).molblock)).toBe(BIPHENYL);
    expect(inchi(made({ 0: 'R1', 3: 'R2' }, { R1: phenyl(), R2: 'OMe' }).molblock)).toBe(METHOXYBIPHENYL);
  });

  it('goes inside a longer label, which is drawn out: OR1, CO2R1, NR2', () => {
    expect(inchi(made({ 0: 'OR1' }, { R1: phenyl() }).molblock)).toBe(DIPHENYL_ETHER);
    expect(inchi(made({ 0: 'CO2R1' }, { R1: phenyl() }).molblock)).toBe(PHENYL_BENZOATE);
    // (N with R twice)
    expect(inchi(made({ 0: 'NR2' }, { R: phenyl() }).molblock)).toBe(TRIPHENYLAMINE);
  });

  it('makes the same compound as the group typed', () => {
    for (const label of ['R1', 'OR1', 'CO2R1', 'NHR1', 'CONHR1', 'OCH2R1', 'SO2R1', 'SR1', 'NHCOR1']) {
      expect(inchi(made({ 0: label }, { R1: phenyl() }).molblock), label).toBe(inchi(made({ 0: label }, { R1: 'Ph' }).molblock));
    }
    // (the start of a drawing: a methyl)
    expect(inchi(made({ 0: 'OR1' }, { R1: group(() => {}) }).molblock)).toBe(ANISOLE);
  });

  it('points away from the core at the core\'s own bond length, and leaves the core\'s atoms and the drawing alone', () => {
    const { doc, ids } = benzene({ 2: 'R1' }, 1.5), g = phenyl(), before = JSON.stringify([doc.contents(), g]);
    const out = withGroups(doc, ids, { R1: g });
    for (const id of ids) expect([out.atoms.get(id)!.x, out.atoms.get(id)!.y]).toEqual([doc.atoms.get(id)!.x, doc.atoms.get(id)!.y]);
    for (const b of out.bonds.values()) { const p = out.atoms.get(b.a1)!, q = out.atoms.get(b.a2)!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(doc.style.bondLength * 1.5, 3); }
    // (no two atoms on one spot)
    const all = [...out.atoms.values()];
    for (const p of all) for (const q of all) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(doc.style.bondLength);
    expect(JSON.stringify([doc.contents(), g])).toBe(before);
    // an atom of the group is no atom of the drawing
    expect(substituted(doc, ids, { R1: g }).map.filter((id) => id === -1)).toHaveLength(5);
  });

  it('keeps its stereocenter whichever way the core turns it', () => {
    // HO wedged at 4 o'clock, the core at 9, CH3 at 2, H behind: O > C(aryl) > CH3 goes clockwise, so R (CIP, P-92.1.4)
    const g = group((d, c) => {
      const L = d.style.bondLength;
      d.addBond(c.id, d.addAtom(c.x + L / 2, c.y + L * 0.866, 8).id, 1, 'wedge');
      d.addBond(c.id, d.addAtom(c.x + L / 2, c.y - L * 0.866).id);
    });
    for (const at of [0, 1, 2, 3, 4, 5]) expect(cip(made({ [at]: 'R1' }, { R1: g }).molblock), String(at)).toEqual(['R']);
  });

  it('is left as its R label where both sides wedge the one bond', () => {
    const { doc, ids } = benzene({ 0: 'R1' });
    const joint = [...doc.bonds.values()].at(-1)!;
    doc.edit('Wedge', () => doc.updateBond(joint.id, { display: 'wedge' }));
    const g = group((d) => d.updateBond([...d.bonds.values()][0].id, { display: 'wedge' }));
    expect([...withGroups(doc, ids, { R1: g }).atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['R1']);
    expect(rowMolfiles(doc, ids, ['R1'], [{ values: [g] }])).toEqual([null]);
  });

  it('leaves no wedge on a double bond, whichever side drew the wedge', () => {
    const core = (order: 1 | 2, display: 'solid' | 'wedge') => { const doc = new Doc(); doc.edit('c', () => { const c = doc.addAtom(0, 0); doc.addBond(c.id, doc.addAtom(-12, 8).id); doc.addBond(c.id, doc.addAtom(-12, -8).id); doc.addBond(c.id, doc.addAtom(14, 0, 6, { label: 'R1' }).id, order, display); }); return doc; };
    const joint = (doc: Doc, g: DrawnGroup) => { const b = [...withGroups(doc, doc.atoms.keys(), { R1: g }).bonds.values()].at(-1)!; return [b.order, b.display]; };
    const oxo = group((d, first) => { d.updateAtom(first.id, { z: 8 }); d.updateBond([...d.bonds.values()][0].id, { order: 2 }); });
    expect(joint(core(1, 'wedge'), oxo)).toEqual([2, 'solid']);
    expect(joint(core(2, 'solid'), group((d) => d.updateBond([...d.bonds.values()][0].id, { display: 'wedge' })))).toEqual([2, 'solid']);
  });

  it('says why a drawing is not one group', () => {
    const start = attachmentStart(ACS_1996);
    expect(drawnGroupProblem(start)).toBeNull();
    const change = (f: (d: Doc) => void): Contents => { const d = structureDoc(structuredClone(start), ACS_1996); d.edit('c', () => f(d)); return d.contents(); };
    expect(drawnGroupProblem({ ...start, atoms: [], bonds: [] })).toMatch(/attachment point .* is missing/);
    expect(drawnGroupProblem(change((d) => { d.addAtom(80, 80, 6, { attach: 'Wavy' }); }))).toMatch(/one attachment point/);
    expect(drawnGroupProblem(change((d) => { d.addAtom(80, 80); }))).toMatch(/bonded together/);
    expect(drawnGroupProblem(change((d) => { d.removeBond([...d.bonds.keys()][0]); }))).toMatch(/not bonded/);
  });

  it('goes beside a typed group with a ring in one label: NR1R2', () => {
    for (const [r1, r2] of [[phenyl(), 'Ph'], ['Ph', phenyl()]] as GroupValue[][]) expect(inchi(made({ 0: 'NR1R2' }, { R1: r1, R2: r2 }).molblock)).toBe(TRIPHENYLAMINE);
    expect(inchi(made({ 0: 'NR1R2' }, { R1: phenyl(), R2: 'H' }).molblock)).toBe(inchi(made({ 0: 'NHPh' }, {}).molblock));
  });

  it('gives a C=C no E or Z that nobody drew', () => {
    for (const at of [{ 0: 'CH=CHR1' }, { 0: 'N=NR1' }]) expect(inchi(made(at, { R1: phenyl() }).molblock)).not.toContain('/b');
    // (E drawn within the group stays)
    const styryl = group((d, c) => {
      const L = d.style.bondLength, b = d.addAtom(c.x + L / 2, c.y - L * 0.866), e = d.addAtom(b.x + L, b.y, 17);
      d.addBond(c.id, b.id, 2); d.addBond(b.id, e.id);
    });
    expect(inchi(made({ 0: 'R1' }, { R1: styryl }).molblock)).toContain('/b');
  });

  it('keeps its own &1 center apart from the core\'s &1', () => {
    const { doc, ids } = benzene({ 0: 'R1', 3: 'R2' });
    doc.edit('Stereo', () => doc.updateAtom(ids[1], { enhStereo: { type: 'and', group: 1 } }));
    const g = group((d, c) => d.updateAtom(c.id, { enhStereo: { type: 'and', group: 1 } }));
    const out = withGroups(doc, ids, { R1: g, R2: g });
    expect([...out.atoms.values()].flatMap((a) => (a.enhStereo ? [a.enhStereo.group] : [])).sort()).toEqual([1, 2, 3]);
  });

  it('names an R group it can\'t go on: a double bond where the ring has no hydrogen to give', () => {
    const { doc, ids } = benzene({ 0: 'R1' }), failed = new Set<string>();
    const oxo = group((d, c) => { d.updateAtom(c.id, { z: 8 }); d.updateBond([...d.bonds.keys()][0], { order: 2 }); });
    withGroups(doc, ids, { R1: oxo }, failed);
    expect([...failed]).toEqual(['R1']);
  });

  it('is pictured with an R group typed as H left out, as anyone draws it, except on a wedge', () => {
    const { doc, ids } = benzene({ 0: 'R1', 3: 'R2' });
    expect(rowStructure(doc, ids, { R1: phenyl(), R2: 'H' }).atoms.size).toBe(12);
    doc.edit('Wedge', () => doc.updateBond([...doc.bonds.values()].at(-1)!.id, { display: 'wedge' }));
    expect(rowStructure(doc, ids, { R1: phenyl(), R2: 'H' }).atoms.size).toBe(13);
  });

  it('starts again from the attachment point as one step to undo', () => {
    const d = structureDoc(phenyl().drawing, ACS_1996), before = JSON.stringify(d.contents());
    restartGroup(d);
    expect([d.atoms.size, d.bonds.size, drawnGroupProblem(d.contents())]).toEqual([2, 1, null]);
    d.undo();
    expect(JSON.stringify(d.contents())).toBe(before);
  });

  it('can be drawn for a label alone or inside one that can be drawn out, not for a word', () => {
    const { doc } = benzene({ 0: 'R1', 1: 'OR2', 2: 'NR1R2' });
    const labeled = (l: string) => [...doc.atoms.values()].filter((a) => a.label === l).map((a) => a.id);
    expect(canDrawGroup(doc, labeled('R1'))).toBe(true);
    expect(canDrawGroup(doc, labeled('OR2'))).toBe(true);
    expect(canDrawGroup(doc, labeled('NR1R2'))).toBe(true);
    const odd = benzene({ 0: 'ZorkR1' });
    expect(canDrawGroup(odd.doc, [odd.ids.at(-1)!])).toBe(false);
  });

  it('is drawn in its table cell, or written as the label given for it', () => {
    const cells = rGroupCells(['R1'], [{ number: '1', values: [phenyl()] }, { number: '2', values: [phenyl('C6H5')] }], [null, null], [], ACS_1996);
    expect(cells[1][1].runs).toEqual([]);
    expect(cells[1][1].drawing!.contents.atoms).toHaveLength(7);
    expect(cells[2][1]).toEqual({ runs: [{ text: 'C6H5', formula: true }] });
  });

  it('is used by Expand Generic Structure with the table\'s compounds', () => {
    const { doc, ids } = benzene({ 0: 'R1', 3: 'R2' });
    const sites = genericSites(doc, ids);
    const v = buildVariant(doc, ids, sites, sites.map((s) => (s.kind === 'rgroup' && s.label === 'R1' ? phenyl() : 'OMe')));
    expect(inchi(toMolfile(v, v.atoms.keys()).molblock)).toBe(METHOXYBIPHENYL);
    // (inside a longer label too, drawn or typed)
    const o = benzene({ 0: 'OR1' }), inside = genericSites(o.doc, o.ids, true);
    for (const pick of [phenyl(), 'Ph']) { const w = buildVariant(o.doc, o.ids, inside, [pick]); expect(inchi(toMolfile(w, w.atoms.keys()).molblock)).toBe(DIPHENYL_ETHER); }
  });
});

describe('the room a drawn group takes', () => {
  const measure = (t: string, size: number) => t.length * size * 0.5;
  /** Half the wavy line of the ACS style: about one and a half labels and 3 points long in all. */
  const HALF = (1.5 * ACS_1996.labelSize + 3) / 2;
  const turned = (deg: number) => {
    const d = structureDoc(attachmentStart(ACS_1996), ACS_1996), c = [...d.atoms.values()].find((a) => !a.attach)!, L = d.style.bondLength;
    d.edit('turn', () => d.updateAtom(c.id, { x: L * Math.cos((deg * Math.PI) / 180), y: L * Math.sin((deg * Math.PI) / 180) }));
    return d;
  };

  it('counts the wavy line across the end of a bond that lies flat or stands upright', () => {
    for (const [deg, w, h] of [[0, ACS_1996.bondLength, 2 * HALF], [180, ACS_1996.bondLength, 2 * HALF], [90, 2 * HALF, ACS_1996.bondLength]]) {
      const d = turned(deg), b = figureBox(d, new Set(d.atoms.keys()), undefined, plainMeasure(d))!;
      expect(Math.abs(b.x2 - b.x1 - w), `${deg}`).toBeLessThan(1);
      expect(Math.abs(b.y2 - b.y1 - h), `${deg}`).toBeLessThan(1);
    }
  });

  it('keeps the wavy line of a methyl group inside its cell on the canvas, and stays so after the next change', () => {
    const d = turned(0);
    const layoutOf = (t: Parameters<typeof layoutTable>[0]) => layoutTable(t, ACS_1996.captionSize, measure);
    const got = tableWithStructures([[{ text: 'R' }], [{ text: '', drawing: { contents: groupOnly(d.contents()), style: ACS_1996 } }]] as Parameters<typeof tableWithStructures>[0], ACS_1996, { text: measure, measure: (x) => plainMeasure(x), layoutOf });
    const room = got.table.rows[1][0].fig!;
    expect(room.h).toBeGreaterThan(2 * HALF);
    expect(room.w).toBeGreaterThan(ACS_1996.bondLength);
    const doc = new Doc();
    doc.edit('Table', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table: got.table }); got.place(doc, { x: 0, y: 0 }); });
    const box = layoutOf(got.table).figs[0].box, point = [...doc.atoms.values()].find((a) => a.attach)!;
    expect(point.y - HALF).toBeGreaterThan(box.y1 - 1);
    expect(point.y + HALF).toBeLessThan(box.y2 + 1);
    const table = [...doc.shapes.values()].find((x) => x.kind === 'table')!;
    refitTableFigures(doc, new Map([['a' + point.id, { ...point }]]), plainMeasure(doc), layoutOf);
    expect(doc.shapes.get(table.id)!.table!.rows[1][0].fig).toEqual(room);
  });
});
