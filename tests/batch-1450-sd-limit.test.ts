import { expect, it, vi } from 'vitest';

// Shrink the sheet for this test so crossing its last row does not require a million records.
vi.mock('../src/sheet/refs', async (original) => ({
  ...await original<typeof import('../src/sheet/refs')>(), MAX_ROWS: 4,
}));

import { readSheetFile, type SheetFileDeps } from '../src/io/sheet-files';

it('lays out and reads only the SD records that fit below the header', async () => {
  // Synthetic coordinates for the connectivity of methanol, PubChem CID 887.
  const record = ['Example', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.8000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.2990    0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0', 'M  END', '$$$$', ''].join('\n');
  const flattenMolfile = vi.fn(async (molblock: string) => ({ molblock, flattened: false, failed: false }));
  const got = await readSheetFile(new TextEncoder().encode(record.repeat(4)), 'Example.sdf',
    { flattenMolfile, settled: async () => {} } as SheetFileDeps);
  expect(flattenMolfile).toHaveBeenCalledTimes(3);
  expect(got.book.sheet.cell(3, 0)?.structure).toBeDefined();
  // (and the one left out is said, as before)
  expect(got.warnings.join(' ')).toContain('The last 1 record was not opened.');
});
