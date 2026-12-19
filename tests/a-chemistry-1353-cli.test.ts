// The command line's and MCP server's structure numbers (batch 1353): info and read_drawing list
// a salt grouped with its counterions as one entry, and say which of the structures set_stereo
// and describe_objects count (each connected set of atoms) it is. Drawings are built here.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { structures } from '../src/cli/ops';
import { structureSets } from '../src/cli/figure-kind';

describe('structure numbers with grouped counterions', () => {
  it('gives each entry the number set_stereo uses, the salt\'s counterions named', async () => {
    const doc = new Doc();
    let eth: number[] = [];
    doc.bulk(() => {
      // Na+ and Cl- grouped (Format ▸ Group), then ethanol, C2H6O (PubChem CID 702)
      const na = doc.addAtom(0, 0, 11, { charge: 1 }), cl = doc.addAtom(40, 0, 17, { charge: -1 });
      doc.updateAtom(na.id, { grp: 1 }); doc.updateAtom(cl.id, { grp: 1 });
      const c1 = doc.addAtom(100, 0), c2 = doc.addAtom(114, 8), o = doc.addAtom(128, 0, 8);
      doc.addBond(c1.id, c2.id); doc.addBond(c2.id, o.id);
      eth = [c1.id, c2.id, o.id];
    });
    const got = await structures(doc);
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ structure: 1, includes: [2] });
    expect(got[1].formula).toBe('C2H6O');
    expect(got[1].structure).toBe(3);
    expect(got[1].includes).toBeUndefined();
    // (set_stereo's "structure 3" is the ethanol)
    expect([...structureSets(doc)[got[1].structure - 1]].sort()).toEqual([...eth].sort());
  }, 120_000);
});

describe('chemweave info with one grouped salt (outside review of #1285)', () => {
  it('heads the one entry with its number and the counterions it holds, as the JSON says', async () => {
    const { run } = await import('../src/cli/main');
    const { writeDrawing } = await import('../src/cli/ops');
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { vi } = await import('vitest');
    // Na+ and Cl- grouped (Format ▸ Group), sodium chloride (PubChem CID 5234), and nothing else
    const doc = new Doc();
    doc.bulk(() => {
      const na = doc.addAtom(0, 0, 11, { charge: 1 }), cl = doc.addAtom(40, 0, 17, { charge: -1 });
      doc.updateAtom(na.id, { grp: 1 }); doc.updateAtom(cl.id, { grp: 1 });
    });
    const got = await structures(doc);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ structure: 1, includes: [2] });
    const dir = mkdtempSync(join(tmpdir(), 'cw-salt-'));
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const file = join(dir, 'salt.cdxml');
      const w = await writeDrawing({ name: 'salt', doc }, 'cdxml');
      writeFileSync(file, w.data as string);
      expect(await run(['info', file])).toBe(0);
      expect(out.mock.calls.map((c) => String(c[0])).join('')).toContain('Structure 1 (with structure 2)');
    } finally { out.mockRestore(); err.mockRestore(); rmSync(dir, { recursive: true, force: true }); }
  }, 120_000);
});
