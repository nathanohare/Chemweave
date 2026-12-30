// @vitest-environment jsdom
import { createRequire } from 'node:module';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';
const Z: Record<string, number> = { Pd: 46, Pt: 78, Al: 13, B: 5, Cu: 29, Ti: 22, Fe: 26, Zn: 30, C: 6, N: 7, Rh: 45, Ga: 31 };
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
it('p', async () => {
  const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const can = (t: string) => { try { const m = RDKit.get_mol(t); if (!m) return 'refused'; const s = m.get_smiles(); m.delete(); return s; } catch { return 'crash'; } };
  writeFileSync('/tmp/pall70.txt', '');
  for (const line of readFileSync('/tmp/qall.b', 'utf8').split('\n').filter(Boolean)) {
    const [label, b = '0', sub = ''] = line.split('|');
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label }).id; for (let k = 0; k < +b; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, id);
      // sub: metals as "Pd,p" (plain) or "Pd,d" (dative from the label), several with ;
      sub.split(';').filter(Boolean).forEach((x, k) => { const [el, how] = x.split(','); const m = doc.addAtom(k ? 20 : -20, 0, Z[el]).id; how === 'd' ? doc.addBond(id, m, 1, 'dative') : doc.addBond(m, id); }); });
    let out = '';
    try {
      const e = countElectrons(doc, id) as any;
      out = `${label}|${b} => ${can(toMolfile(doc, doc.atoms.keys(), '', {}).molblock)} | f=${labelTip(label, [])?.formula} | w=${atomWarnings(doc, doc.atoms.get(id)!).join(' ').slice(0, 150)} | e=${e?.length ? e.map((m: any) => `${m.symbol}(${m.oxidation}) ${m.electrons}e [${m.ligands.map((l: any) => `${l.count}×${l.name}:${l.type}`).join(', ')}] ${m.notes.join(' ')}`).join(' ;; ') : ''}`;
    } catch (x) { out = `${label} THROW ${(x as Error).message}`; }
    appendFileSync('/tmp/pall70.txt', out + '\n');
  }
}, 900000);
