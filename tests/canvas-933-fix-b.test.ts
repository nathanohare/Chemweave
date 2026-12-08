// Review fixes for the B side of batch 933 (chemistry: 3-D fusion, step members, compound
// numbers, curved arrows, cycle layouts and ring views).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { plainMeasure, schemeItems, rolesOf } from '../src/chem/reaction';
import { stepMembers } from '../src/chem/species';
import { planNumbers, nextNumber, pastedLabelClashes } from '../src/chem/compound-numbers';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { pushEndAt } from '../src/chem/mechanism';

const L = 14.4;

describe('3-D ring fusion onto a ring with a heteroatom', () => {
  // Quinolizidine (octahydro-2H-quinolizine, PubChem CID 119036, SMILES C1CCN2CCCCC2C1) is two
  // six-membered rings sharing the nitrogen and the carbon next to it, so a six-membered chair
  // fuses onto the N-C bond of a drawn piperidine chair as it does onto a cyclohexane chair.
  it('offers the chair fusions on a bond of a drawn piperidine chair that runs through the nitrogen', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.bulk(() => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    doc.bulk(() => doc.updateAtom(ids[0], { z: 7 }));
    const through = [...doc.bonds.values()].filter((b) => b.a1 === ids[0] || b.a2 === ids[0]);
    expect(through).toHaveLength(2);
    for (const b of through) {
      const f = fusions3d(doc, templateById('chair')!, b.id);
      expect(f, `bond ${b.id}`).not.toBeNull();
      expect(f!.map((x) => x.join), `bond ${b.id}`).toEqual(['trans', 'cis', 'cis']);
    }
  });
});

describe('a Results line among the step members', () => {
  // Thionyl chloride turns an alcohol into an alkyl chloride, with HCl and SO2 as byproducts
  // (Chemistry LibreTexts, Organic Chemistry, Supplemental Modules, "Thionyl Chloride"); the
  // Results line under the arrow is written as HCl here only so that it reads as a formula.
  it('comes back as conditions text with no compound read from it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let res = 0;
    const arrowLook = { headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const, line: 'solid' as const, noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };
    doc.edit('setup', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 8);
      doc.addBond(a.id, b.id, 1);
      const c = doc.addAtom(8 * L, 0, 6), d = doc.addAtom(9 * L, 0, 17);
      doc.addBond(c.id, d.id, 1);
      doc.addCaption({ x: 3 * L, y: 1.2 * L, runs: [{ text: 'SOCl2' }] });
      res = doc.addCaption({ x: 3 * L, y: 2.6 * L, runs: [{ text: 'HCl' }], results: true }).id;
      doc.addArrow({ ...arrowLook, tail: { x: 2.5 * L, y: 0 }, head: { x: 6.5 * L, y: 0 } });
    });
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const roles = rolesOf([...doc.arrows.values()][0], items, L);
    const got = stepMembers(doc, roles, items, m).filter((w) => w.cap?.id === res);
    expect(got).toEqual([{ role: 'Conditions', atoms: [], cap: doc.captions.get(res), species: [] }]);
  });
});

// Hydrogenation: an alkene and H2 over a metal catalyst give the alkane (Chemistry LibreTexts,
// Organic Chemistry (OpenStax), 8.6 "Reduction of Alkenes - Hydrogenation"). Hex-1-ene is drawn
// at the top, an arrow runs down from it to hexane, and the arrow's condition, H2, is written
// beside the shaft just under hex-1-ene, where a compound number would sit.
function hydrogenation(): { doc: Doc; h2: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  let h2 = 0;
  doc.edit('setup', () => {
    const chain = (y: number, double: boolean) => {
      const ids: number[] = [];
      for (let i = 0; i < 6; i++) ids.push(doc.addAtom(i * 0.866 * L, y + (i % 2 ? 0.5 * L : 0), 6).id);
      for (let i = 1; i < 6; i++) doc.addBond(ids[i - 1], ids[i], double && i === 1 ? 2 : 1);
    };
    chain(0, true);
    chain(6 * L, false);
    const cx = (5 * 0.866 * L) / 2;
    doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, tail: { x: cx, y: 1.2 * L }, head: { x: cx, y: 5 * L } });
    h2 = doc.addCaption({ x: cx + 0.4 * L, y: 1.6 * L, runs: [{ text: 'H2' }], justify: 'left' }).id;
  });
  return { doc, h2 };
}

describe("an arrow's condition written just under a structure", () => {
  it('is not renumbered by Number Compounds', () => {
    const { doc, h2 } = hydrogenation();
    const plan = planNumbers(doc, plainMeasure(doc), new Set(), { start: 1 });
    expect(plan.labels).toHaveLength(2);
    expect(plan.labels.map((l) => l.caption)).not.toContain(h2);
  });

  it('does not count towards the next free compound number', () => {
    const { doc } = hydrogenation();
    expect(nextNumber(doc, plainMeasure(doc))).toBe(1);
  });

  it('is not reported as a compound label already used when pasting another such scheme', async () => {
    const { doc } = hydrogenation();
    const src = hydrogenation();
    // the pasted hex-1-ene loses its double bond, so the two top structures are different compounds
    src.doc.edit('change', () => { for (const b of src.doc.bonds.values()) if (b.order === 2) src.doc.updateBond(b.id, { order: 1 }); });
    // (each structure's own key: its molfile, which differs between hex-1-ene and hexane)
    const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(1).join('\n') })) });
    expect(await pastedLabelClashes(doc, src.doc, plainMeasure(doc), plainMeasure(src.doc), analyze)).toEqual([]);
  });
});

describe('Insert Catalytic Cycle round a structure selected with its caption', () => {
  it('takes a caption the person selected with the structure along, though an arrow elsewhere holds it', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let atoms: number[] = [], held = 0;
    doc.edit('setup', () => {
      // a structure (ethane) with a short caption just under it that a reaction arrow elsewhere
      // also holds as its text
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 6);
      doc.addBond(a.id, b.id, 1);
      atoms = [a.id, b.id];
      held = doc.addCaption({ x: 0.5 * L, y: 1.2 * L, runs: [{ text: '1' }], justify: 'center' }).id;
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        tail: { x: 20 * L, y: 20 * L }, head: { x: 23 * L, y: 20 * L }, step: { reactants: [], products: [], above: [], below: ['c' + held] } });
    });
    const made = buildCycle(doc, m, CYCLE_PRESETS[0].spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 }, [{ atoms }], new Set([held]));
    expect(made.captions).toContain(held);
  });
});

describe('curved arrow ends on a long atom label', () => {
  // (methyl ester groups written as CO2Me labels; no chemistry is read from them here)
  it('goes to the nearer of two overlapping labelled atoms', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let a = 0, b = 0;
    doc.bulk(() => {
      a = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      b = doc.addAtom(1.1 * L, 0.2 * L, 6, { label: 'CO2Me' }).id;
    });
    const p = { x: 0.8 * L, y: 0.1 * L };
    // (the point is on both labels)
    const on = (id: number) => m.atomBoxes(doc.atoms.get(id)!).some((x) => p.x >= x.x1 && p.x <= x.x2 && p.y >= x.y1 && p.y <= x.y2);
    expect(on(a) && on(b)).toBe(true);
    expect(pushEndAt(doc, m, p)).toEqual({ kind: 'atom', id: b });
  });

  it('goes to a bond whose middle is nearer than the labelled atom, though the point is on the label', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let a = 0, c = 0, d = 0;
    doc.bulk(() => {
      a = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      c = doc.addAtom(1.2 * L, -0.6 * L, 6).id;
      d = doc.addAtom(2.2 * L, -0.6 * L, 6).id;
    });
    let bond = 0;
    doc.bulk(() => { bond = doc.addBond(c, d, 1).id; });
    const p = { x: 1.7 * L, y: -0.31 * L };
    expect(m.atomBoxes(doc.atoms.get(a)!).some((x) => p.x >= x.x1 && p.x <= x.x2 && p.y >= x.y1 && p.y <= x.y2)).toBe(true);
    expect(pushEndAt(doc, m, p)).toEqual({ kind: 'bond', id: bond });
  });
});
