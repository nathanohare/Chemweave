// What an outside review of the joined export branch found: the ions typed beside structures that
// share a stereo group, and copies that overtake each other.
import { describe, expect, it } from 'vitest';
import initRDKit from '@rdkit/rdkit';
import { Doc } from '../src/model';
import { assistantIonsEach, structuresSmiles } from '../src/chem/assistant-smiles';

const RDKit = await initRDKit();

describe('SMILES for the Assistant: ions typed as text beside structures that share an and group', () => {
  /** What is at each stereocenter: an ammonium (NH3+), a carboxylate (CO2−) or a chlorine, and the group (Format > Group) it is in. */
  type Part = { end: 'NH3+' | 'CO2-' | 'Cl'; grp?: number };
  const draw = (parts: Part[], ions: { text: string; sup: string; grp?: number }[]) => {
    const doc = new Doc(), sets: Set<number>[] = [];
    doc.edit('d', () => {
      parts.forEach(({ end, grp }, k) => {
        const x = 100 * k, g = grp === undefined ? {} : { grp };
        const c = doc.addAtom(x, 0, 6, { enhStereo: { type: 'and', group: 1 }, ...g });
        const me = doc.addAtom(x - 12, 7, 6, g), et = doc.addAtom(x + 12, 7, 6, g), tail = doc.addAtom(x + 24, 0, 6, g);
        const top = doc.addAtom(x, -14, end === 'CO2-' ? 6 : end === 'Cl' ? 17 : 7, end === 'NH3+' ? { charge: 1, ...g } : g);
        doc.addBond(c.id, top.id, 1, 'wedge'); doc.addBond(c.id, me.id); doc.addBond(c.id, et.id); doc.addBond(et.id, tail.id);
        const ids = [c.id, me.id, et.id, tail.id, top.id];
        if (end === 'CO2-') {
          const o = doc.addAtom(x - 12, -21, 8, g), om = doc.addAtom(x + 12, -21, 8, { charge: -1, ...g });
          doc.addBond(top.id, o.id, 2); doc.addBond(top.id, om.id);
          ids.push(o.id, om.id);
        }
        sets.push(new Set(ids));
      });
      ions.forEach(({ text, sup, grp }, k) => doc.addCaption({ x: 40 + 100 * k, y: 0, runs: [...text.split(/(\d+)/).filter(Boolean).map((t) => ({ text: t, ...(/\d/.test(t) ? { sub: true } : {}) })), { text: sup, sup: true }], size: 10, bold: false, ...(grp === undefined ? {} : { grp }) }));
    });
    return { doc, sets };
  };
  const send = async ({ doc, sets }: ReturnType<typeof draw>, refused = (_mb: string) => false) => structuresSmiles(doc, sets,
    async (mb) => { if (refused(mb)) return null; const m = RDKit.get_mol(mb); try { return m.get_cxsmiles() as string; } finally { m.delete(); } });
  const count = (s: string, what: string) => s.split(what).length - 1;

  it('are kept when the charges of the structures cancel', async () => {
    const got = await send(draw([{ end: 'NH3+', grp: 10 }, { end: 'CO2-', grp: 11 }], [{ text: 'Cl', sup: '−', grp: 10 }, { text: 'Na', sup: '+', grp: 11 }]));
    expect(got).toMatchObject({ count: 2 });
    expect(got.smiles).toHaveLength(1);
    for (const ion of ['[Cl-]', '[Na+]', '[NH3+]', '[O-]']) expect(count(got.smiles[0], ion), ion).toBe(1);
  });
  it('are kept when all of it is one group on the page', async () => {
    const drawn = draw([{ end: 'NH3+', grp: 10 }, { end: 'CO2-', grp: 10 }], [{ text: 'Na', sup: '+', grp: 10 }, { text: 'Cl', sup: '−', grp: 10 }]);
    const got = await send(drawn);
    for (const ion of ['[Cl-]', '[Na+]']) expect(count(got.smiles[0], ion), ion).toBe(1);
    // (the same ions as go when the structures are replaced)
    expect(assistantIonsEach(drawn.doc, drawn.sets).flat()).toHaveLength(2);
  });
  it('are kept beside a neutral structure, which takes none', async () => {
    const got = await send(draw([{ end: 'NH3+', grp: 10 }, { end: 'Cl', grp: 11 }], [{ text: 'Cl', sup: '−', grp: 10 }, { text: 'Na', sup: '+', grp: 11 }]));
    expect(got.smiles).toHaveLength(1);
    expect(count(got.smiles[0], '[Cl-]')).toBe(1);
    expect(count(got.smiles[0], '[Na+]')).toBe(0);
  });
  it('are there once when one text is the ion of both', async () => {
    const got = await send(draw([{ end: 'NH3+', grp: 10 }, { end: 'NH3+', grp: 10 }], [{ text: 'SO4', sup: '2−', grp: 10 }]));
    expect(got.smiles).toHaveLength(1);
    expect(count(got.smiles[0], '[NH3+]')).toBe(2);
    expect(count(got.smiles[0], 'S(')).toBe(1);
    expect(count(got.smiles[0], '[O-]')).toBe(2);
  });
  it('go with their own structure when the two are sent one by one after all', async () => {
    // (both stereocenters in one molfile are refused)
    const got = await send(draw([{ end: 'NH3+', grp: 10 }, { end: 'CO2-', grp: 11 }], [{ text: 'Cl', sup: '−', grp: 10 }, { text: 'Na', sup: '+', grp: 11 }]), (mb) => /\bN\b/.test(mb) && /\bO\b/.test(mb));
    expect(got.smiles).toHaveLength(2);
    expect(got.smiles.find((s) => s.includes('[NH3+]'))).toContain('[Cl-]');
    expect(got.smiles.find((s) => s.includes('[O-]'))).toContain('[Na+]');
  });
});
