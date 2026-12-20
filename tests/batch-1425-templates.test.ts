import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { distinctChoices, drawnSignature, moleculeSignature } from '../src/chem/template-choices';
import { freePlacement, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms, templatePlan, type Template } from '../src/chem/templates';

const pl = freePlacement({ x: 0, y: 0 }, 20);

// Ordinary valences of nitrogen and ammonium, OpenStax Organic Chemistry,
// section 1.5, Describing Chemical Bonds. The coordinates are test fixtures.
function nitrogen(charge: number, count: number) {
  const d = new Doc();
  let n = 0;
  d.edit('Draw', () => {
    n = d.addAtom(0, 0, 7, { charge }).id;
    for (let k = 0; k < count; k++) d.addBond(n, d.addAtom(0, 20 + k * 20).id);
  });
  return { d, n };
}

describe('template placement, #1425', () => {
  it('reserves ring bonds before spare ends and returns only the atoms placed', () => {
    const t = templateById('chair-ae')!;
    expect(t.bondEnds).toBe(true);
    const { d, n } = nitrogen(0, 1);
    const c = { pl, existing: new Map([[0, n]]), noMerge: true };
    const plan = templatePlan(d, t, pl, c);
    expect(plan.omit).toEqual(new Set([6, 7]));
    expect(moleculeSignature(d, t, c)).not.toMatch(/^!/);
    let ids: number[] = [];
    d.edit('Place', () => { ids = placeTemplate(d, t, pl, c); });
    expect(d.degree(n)).toBe(3);
    expect(ids.length).toBe(t.atoms.length - 2);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => d.atoms.has(id))).toBe(true);
  });

  it('chooses the less crowded end independently of bond order and template name', () => {
    const { d, n } = nitrogen(1, 1);
    const t: Template = { id: 'example', name: 'Example', group: 'own', attach: 0, bondEnds: true,
      atoms: [[0, 0, 'C'], [1, 0, 'C'], [-1, 0, 'C'], [0, 1, 'C'], [0, -1, 'C']],
      bonds: [[0, 1, 1], [0, 2, 1], [1, 2, 1], [0, 3, 1], [0, 4, 1]] };
    const c = { existing: new Map([[0, n]]), noMerge: true };
    expect(templatePlan(d, t, pl, c).omit).toEqual(new Set([3]));
    expect(templatePlan(d, { ...t, bonds: [...t.bonds].reverse() }, pl, c).omit).toEqual(new Set([3]));
    d.edit('Place', () => { placeTemplate(d, t, pl, c); });
    expect(d.degree(n)).toBe(4);
  });

  it('refuses a full join and a flat terminal landing before making any changes', () => {
    const { d, n } = nitrogen(0, 3);
    const t = templateById('sawhorse-staggered')!;
    const c = { pl, existing: new Map<number, number>(), bondFrom: n, noMerge: true };
    expect(distinctChoices(d, t, [c], true)).toEqual([]);
    const flat: Template = { id: 'flat', name: 'Flat', group: 'own', attach: 0,
      atoms: [[0, 0, 'C'], [1, 0, 'C']], bonds: [[0, 1, 1]] };
    const before = d.contents();
    d.edit('Place', () => {
      expect(placeTemplate(d, t, pl, c)).toEqual([]);
      expect(placeTemplate(d, flat, pl, { existing: new Map([[0, n]]), noMerge: true })).toEqual([]);
    });
    expect(d.contents()).toEqual(before);
  });

  it('keeps contracted groups, mirrors H marks and preserves existing marks', () => {
    const source = new Doc();
    source.edit('Draw', () => {
      const a = source.addAtom(0, 0, 6, { hDot: 'dot', enhStereo: { type: 'and', group: 1 } });
      const b = source.addAtom(20, 0, 6, { label: 'Example', group: 'CC', enhStereo: { type: 'and', group: 1 } });
      source.addBond(a.id, b.id);
    });
    const saved = templateFromAtoms(source, source.atoms.keys(), 'Example', 'example')!;
    const [t] = parseOwnTemplates(JSON.parse(JSON.stringify([saved])));
    const d = new Doc();
    d.edit('Place', () => {
      const a = d.addAtom(0, 0, 6, { enhStereo: { type: 'abs' } });
      const ids = placeTemplate(d, t, { ...pl, mirror: true }, { existing: new Map([[0, a.id]]), noMerge: true });
      expect(d.atoms.get(ids[0])).toMatchObject({ hDot: 'dash', enhStereo: { type: 'abs' } });
      expect(d.atoms.get(ids[1])).toMatchObject({ group: 'CC', enhStereo: { type: 'and', group: 1 } });
    });
    // BIOVIA CTfile Formats 2020, V3000 collection block. A group may have one member.
    expect(toMolfile(d, d.atoms.keys(), '', { files: true }).molblock).toMatch(/STERAC1 ATOMS=\(1 /);
  });

  it('makes group numbers immaterial and deduplicates absolute-only orientations', () => {
    const t: Template = { id: 'example', name: 'Example', group: 'own', attach: 0,
      atoms: [[0, 0, 'C', 0, '', { enhStereo: { type: 'and', group: 1 } }], [1, 0, 'C']], bonds: [[0, 1, 1]] };
    const first = drawnSignature(t, pl);
    t.atoms[0][5]!.enhStereo!.group = 7;
    expect(drawnSignature(t, pl)).toBe(first);
    t.atoms[0][5]!.enhStereo = { type: 'abs' };
    const ways = [0, Math.PI].map((angle) => ({ pl: { ...pl, angle }, existing: new Map<number, number>() }));
    expect(distinctChoices(new Doc(), t, ways, true)).toHaveLength(1);
  });
});
