// @vitest-environment jsdom
// Decision (#1629, the maintainer, 2026-12-22): a chair, boat or other ring drawn in perspective is
// saved as it is drawn, in CDXML, CDX and Chem4Word's CML. No wedges, thin wedges or other marks are
// added so that another program reads its stereochemistry: looking the same everywhere comes first.
// This replaces the visible wedges written before (#388).
import { describe, expect, it } from 'vitest';
import { Doc } from '../../src/model';
import { freePlacement, placeTemplate, templateById } from '../../src/chem/templates';
import { writeCdxml } from '../../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../../src/io/cdx';
import { writeCml } from '../../src/io/cml';

describe('decision: chairs are saved as drawn (#1629)', () => {
  it('writes no wedge, bold or hashed bond, and no line width of its own', () => {
    for (const id of ['b-glc-chair', 'trans-decalin', 'cis-decalin']) {
      const doc = new Doc();
      doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
      expect([...doc.bonds.values()].every((b) => b.display === 'solid'), id).toBe(true);
      const cdxml = writeCdxml(doc);
      for (const text of [cdxml, cdxToCdxml(cdxmlToCdx(cdxml))]) {
        for (const b of new DOMParser().parseFromString(text, 'text/xml').querySelectorAll('b')) {
          for (const k of ['Display', 'BoldWidth', 'LineWidth']) expect(b.hasAttribute(k), `${id} ${k}`).toBe(false);
        }
      }
      expect(writeCml(doc.contents(), 'g'), id).not.toContain('bondStereo');
    }
  });
});
