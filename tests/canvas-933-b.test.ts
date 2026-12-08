// Canvas low-severity fixes, batch 933 (B side, items 16 to 25).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { TEMPLATES, templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d, template3d } from '../src/chem/fuse3d';
import { elementNumber } from '../src/chem/elements';

const L = 14.4;

describe('3-D ring fusion keeps the template ring whole', () => {
  // A drawn atom shared with a template atom keeps its own element, and a drawn bond shared with a
  // template bond keeps its own order, so a fusion that maps an O onto a C or a C=C onto a single
  // bond would draw a different ring from the one picked.
  it('never maps a template atom onto a drawn atom of another element, or a template bond onto one of another order', () => {
    const doc = new Doc();
    doc.bulk(() => { placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    let checked = 0;
    for (const t of TEMPLATES) {
      if (!template3d(t)) continue;
      for (const b of [...doc.bonds.values()]) {
        for (const f of fusions3d(doc, t, b.id) ?? []) {
          for (const [i, id] of f.existing) {
            expect(doc.atoms.get(id)!.z, `${t.id} atom ${i}`).toBe(elementNumber(t.atoms[i][2]) ?? 6);
          }
          for (const [i, j, order] of t.bonds) {
            const a = f.existing.get(i), c = f.existing.get(j);
            if (a === undefined || c === undefined) continue;
            const drawn = doc.bondBetween(a, c);
            if (drawn) expect(drawn.order, `${t.id} bond ${i}-${j}`).toBe(order);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
