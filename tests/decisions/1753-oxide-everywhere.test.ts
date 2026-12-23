// Decision (#1753, 2026-12-23): "Oxide, O²⁻, everywhere". O2- typed on the line is oxide in an atom label, in a text
// box and to Raise Charge Digits, as S2- is sulfide; superoxide is typed with its 2 lowered, O₂⁻.
// (IUPAC Red Book 2005, table IX: oxide O2−, dioxide(•1−) O2•−)
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readSpecies } from '../../src/chem/species';
import { toMolfile } from '../../src/chem/molfile';
import { chargeDigitEdits } from '../../src/text/charge-digits';
import { formatWhole } from '../../src/text/format';
import { Doc } from '../../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** The engine's SMILES, as chem-respond.ts writes it (null for one it can't read). */
const toSmiles = async (mb: string): Promise<string | null> => {
  const m = RDKit.get_mol(mb);
  if (!m) return null;
  try { return /MDLV30\/STE/.test(mb) ? m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })) : m.get_smiles(); } finally { m.delete(); }
};
const same = (a: string | null, b: string) => { const m = RDKit.get_mol(b), s = m.get_smiles(); m.delete(); expect(a).toBe(s); };

describe('decision: O2- typed on the line', () => {
  const label = (text: string) => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, 6, { label: text }); });
    return toMolfile(doc, [...doc.atoms.keys()]).molblock;
  };
  it('is oxide in an atom label and a text box, and superoxide has its 2 lowered', async () => {
    // (IUPAC Red Book 2005, table IX: oxide O2−, dioxide(•1−) O2•−)
    same(await toSmiles(label('O2-')), '[O-2]');
    same(await toSmiles(label('O₂-')), '[O-][O]');
    expect(readSpecies('O2-')?.charge).toBe(-2);
    expect(readSpecies('O2-')?.graph.atoms.length).toBe(1);
    expect(readSpecies('O₂⁻')?.charge).toBe(-1);
    expect(readSpecies('O₂⁻')?.graph.atoms.length).toBe(2);
  });
  it('has its charge raised by Raise Charge Digits', () => {
    expect(chargeDigitEdits('O2-', () => false).map((e) => [e.start, e.pos])).toEqual([[1, 'sup'], [2, 'sup']]);
    // (typed with an en dash for its minus too, but not in a range of formulas)
    expect(chargeDigitEdits('O2–', () => false).map((e) => [e.start, e.pos])).toEqual([[1, 'sup'], [2, 'sup']]);
    expect(chargeDigitEdits('O2–N2', () => false)).toEqual([]);
    // (with its 2 lowered by hand it is superoxide, and stays so)
    const run = (text: string, look: object) => ({ text, ...look });
    const raised = (runs: { text: string }[]) => formatWhole({ runs } as never, { kind: 'charges' }, {}, 10).runs.map((r) => `${r.sup ? '^' : r.sub ? '_' : ''}${r.text}`).join('');
    expect(raised([run('O', {}), run('2', { sub: true }), run('−', { sup: true })])).toBe('O_2^−');
    expect(raised([run('O', {}), run('2', { sub: true }), run('-', {})])).toBe('O_2-');
    expect(raised([run('O2-', {})])).toBe('O^2-');
  });
});
