// @vitest-environment jsdom
//
// A structure with an element list ([Cl, Br, I]) stands for several compounds (coordinators #469):
// the Analysis panel gives it no masses and points to Expand Generic Structure, as it does to the
// R-Group Table for R groups. The formula is the test's own (no chemistry values are checked).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { panelProps } from '../src/chem/props';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { analysisHtml } from '../src/ui/analysis-panel';

describe('element lists in the Analysis panel (coordinators #469)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any;
  beforeAll(async () => {
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const m = RDKit.get_mol('c1ccccc1*');
    r = { formula: 'C6H5', exact: 0, mw: 0, charge: 0, smiles: 'c1ccccc1*', props: panelProps(RDKit, m) };
    m.delete();
  }, 30000);
  it('an element list has no masses and points to Expand Generic Structure', () => {
    const html = analysisHtml(r, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'], rGroups: ['[Cl, Br, I]'] });
    expect(html).toContain('[Cl, Br, I] could be more than one element, so there are no masses.');
    expect(html).toContain('Expand Generic Structure… draws each compound');
    expect(html).not.toContain('Mol. wt.');
  });
  it('R groups still point to the R-Group Table', () => {
    const html = analysisHtml(r, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'], rGroups: ['R1'] });
    expect(html).toContain('R1 could be anything, so there are no masses.');
    expect(html).toContain('R-Group Table… calculates each compound');
  });
  it('R groups beside an element list point to Expand Generic Structure, which takes both', () => {
    const html = analysisHtml(r, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'], rGroups: ['R1', '[Cl, Br]'] });
    expect(html).toContain('R1, [Cl, Br] could be anything, so there are no masses.');
    expect(html).toContain('Expand Generic Structure… draws each compound');
  });
});
