// Follow-up to coordinators #1229 ([C] batch 45, outside review on #321): a molfile with an atom list
// pasted as an SI compound's structure is refused, as the Live Link refuses one, not read as its
// first element. Molfiles are made up here; the atom list lines follow BIOVIA, CTfile Formats (2020),
// the V2000 M  ALS line and the V3000 atom list in the atom block.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pastedMolfileQueries } from '../src/si/live-si';

const V2000_LIST = [
  'list', '  Example', '',
  '  2  1  0  0  0  0            999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.0000    0.0000    0.0000 L   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  'M  ALS   2  2 F C   N   ',
  'M  END',
].join('\n');
const V3000_LIST = [
  'list', '  Example', '',
  '  0  0  0     0  0            999 V3000',
  'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
  'M  V30 1 C 0 0 0 0', 'M  V30 2 [C,N] 1 0 0 0',
  'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB',
  'M  END',
].join('\n');
const ETHANE = [
  'ethane', '  Example', '',
  '  2  1  0  0  0  0            999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  'M  END',
].join('\n');

describe('SI Paste Structure and atom lists', () => {
  it('refuses a V2000 or V3000 molfile with an atom list [C,N]', () => {
    expect(pastedMolfileQueries(V2000_LIST).refused).toMatch(/atom list/);
    expect(pastedMolfileQueries(V3000_LIST).refused).toMatch(/atom list/);
  });

  it('takes a plain molfile with nothing to say', () => {
    expect(pastedMolfileQueries(ETHANE)).toEqual({ refused: null, notes: [] });
  });

  it('checks a pasted molfile before reading it into the structure', () => {
    const src = readFileSync(new URL('../src/ui/si-mode.ts', import.meta.url), 'utf8');
    const a = src.indexOf('private async pasteStructure(');
    const body = src.slice(a, src.indexOf('\n  }\n', a));
    expect(body.indexOf('pastedMolfileQueries(got.text)')).toBeGreaterThan(0);
    expect(body.indexOf('pastedMolfileQueries(got.text)')).toBeLessThan(body.indexOf('this.host.contentsOf(got.text)'));
  });
});
