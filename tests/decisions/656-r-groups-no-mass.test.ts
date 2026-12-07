// @vitest-environment jsdom
//
// Decision (coordinators #656): a structure with R groups gets no mass calculated at all, not the
// mass of its drawn core; the Analysis panel says why and points to the R-Group Table. The
// formula below is the test's own (no chemistry value is checked).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { panelProps } from '../../src/chem/props';
import { DEFAULT_ANALYSIS } from '../../src/chem/analysis-prefs';
import { analysisHtml } from '../../src/ui/analysis-panel';

describe('decision: no mass for a structure with R groups (coordinators #656)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any;
  beforeAll(async () => {
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const m = RDKit.get_mol('c1ccccc1*');
    r = { formula: 'C6H5', exact: 0, mw: 0, charge: 0, smiles: 'c1ccccc1*', props: panelProps(RDKit, m) };
    m.delete();
  }, 30000);

  it('shows no weight or exact mass, and says why', () => {
    const html = analysisHtml(r, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'], rGroups: ['R1'] });
    expect(html).toContain('R1 could be anything, so there are no masses.');
    expect(html).not.toContain('Mol. wt.');
    expect(html).not.toContain('Exact mass');
  });
});
