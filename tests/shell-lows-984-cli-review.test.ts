// Batch 984, after review: the command line's structure facts give no masses (null, not 0) for a
// structure it couldn't read, and none for a numbered repeat group whose unit holds an R group,
// as the app's Analysis panel shows that structure's formula as "core only", with no masses.
import { afterEach, describe, expect, it, vi } from 'vitest';

// (the engine as it is, but one answer can be changed)
vi.mock('../src/cli/engine', async (orig) => {
  const real = await orig<typeof import('../src/cli/engine')>();
  return { ...real, ask: vi.fn(real.ask) };
});
import { ask } from '../src/cli/engine';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structures, WILDCARD_NOTE } from '../src/cli/ops';

/** CH3–[CH2–CH(R)]5000–CH3: brackets round the middle two carbons, with an R on the second (as tests/batch-22-repeat-hdot-labels.test.ts draws it). */
function withR(): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: '5000' });
    const c = a[2];
    const rr = doc.addAtom(c.x, c.y - 14, 6, { label: 'R' });
    doc.addBond(c.id, rr.id, 1);
  });
  return doc;
}

const real = vi.mocked(ask).getMockImplementation()!;
afterEach(() => { vi.mocked(ask).mockImplementation(real); });

describe('the command line ▸ masses that can’t be given', () => {
  it('are null, not 0, for a structure the engine couldn’t read', async () => {
    vi.mocked(ask).mockImplementation((async (m: { type: string }) => (m.type === 'analyze' ? { results: [{ error: 'Could not read it.' }] } : real(m as never))) as never);
    const [s] = await structures(withR());
    expect(s.error).toBe('Could not read it.');
    expect(s.mw).toBeNull();
    expect(s.exactMass).toBeNull();
  }, 30000);

  it('are not given for a repeat unit holding an R group, though the whole structure isn’t read as having one', async () => {
    // (the unit, cut out and weighed by the engine, has the R; what the engine said of the whole is changed to say nothing of it)
    vi.mocked(ask).mockImplementation((async (m: { type: string }) => {
      const got = await real(m as never) as { results: Record<string, unknown>[] };
      if (m.type !== 'analyze') return got;
      return { ...got, results: got.results.map((r) => ({ ...r, smiles: 'CC', unknownAtoms: undefined, props: r.props ? { ...(r.props as object), unknownAtoms: undefined } : r.props })) };
    }) as never);
    const [s] = await structures(withR());
    expect(s.formula).not.toBe('');
    expect(s.mw).toBeNull();
    expect(s.exactMass).toBeNull();
    expect(s.note).toContain(WILDCARD_NOTE);
  }, 30000);
});
