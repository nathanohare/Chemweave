// Decision (outside review of #1254, the maintainer 2026-12-16):
// a. CHCl3 (or CHCl₃) as the solvent of a bracketed NMR header is read as CDCl3, with a note that the formula written
//    is not the deuterated one; never in the Knowledge Base's tables, nor from a preamble or an eluent.
// b. DMSO-d is read as DMSO-d6, with a note asking whether DMSO-d6 was meant, as acetone-d is.
// c. Copy and every Copy As command (SMILES, Molfile Text, CDXML Text, SVG, Reaction as SMILES and RXN) copy
//    nothing when nothing is selected, and say "Select something to copy."
// d. SI spectrum headers and captions write solvent formulas with real subscripts (CDCl₃, CD₃OD, (CD₃)₂SO, D₂O).
// Formulas: IUPAC, "Nomenclature of Organic Chemistry", Section H, Pure Appl. Chem. 1979, 51, 353.
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../../src/chem/nmr/check';
import { nmrSolventOf } from '../../src/chem/nmr/known-peaks';
import { headerSolvent } from '../../src/si/nmr';
import { nmrConditions } from '../../src/si/spectra';
import { whyNot, WHY } from '../../src/editor/can-run';
import { openProject } from '../review-batch06-helpers';

const list = (head: string) => `1H NMR (${head}) δ 7.26 (s, 1H), 2.10 (s, 3H)`;

describe('decision: CHCl3 and DMSO-d in an NMR header, Copy As with nothing selected, subscripts in SI captions', () => {
  it('reads CHCl3 in a bracketed header as CDCl3 with a note, and nowhere else', () => {
    expect(parsePeakLists(list('400 MHz, CHCl3'))[0]).toMatchObject({ solvent: 'CDCl3', solventNote: expect.stringMatching(/CDCl₃ was assumed/) });
    expect(headerSolvent(list('400 MHz, CHCl₃'))?.name).toBe('CDCl3');
    expect(headerSolvent('Purified (CHCl3). 1H NMR δ 7.26 (s, 1H)')).toBeNull();
    expect(nmrSolventOf('CHCl3', true)).toBeNull();
  });
  it('reads DMSO-d as DMSO-d6 with a note', () => {
    expect(parsePeakLists(list('400 MHz, DMSO-d'))[0]).toMatchObject({ solvent: 'DMSO-d6', solventNote: expect.stringMatching(/DMSO-d₆ was meant/) });
    expect(headerSolvent(list('400 MHz, DMSO-d'))?.note).toMatch(/DMSO-d₆ was meant/);
  });
  it('copies nothing with nothing selected, with every Copy As command', () => {
    const nothing = { any: false, count: 0, empty: false, drawnAtoms: 6, drawnArrows: 1 } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-smiles', 'copy-mol', 'copy-cdxml', 'copy-svg', 'copy-reaction-smiles', 'copy-rxn']) expect(whyNot(cmd, nothing), cmd).toBe(WHY.copySelect);
  });
  it('writes the solvent of an SI spectrum header with real subscripts', async () => {
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    c.data.values = { nmr: [{ id: 'r1', nucleus: '1H', text: list('400 MHz, CD3OD') }] };
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'CD₃OD']);
  });
});
