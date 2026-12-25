import { createRequire } from 'node:module';
import { beforeAll, it, vi } from 'vitest';
import { appendFileSync, readFileSync, writeFileSync } from 'fs';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { Doc } from '../src/model';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
it('p', () => {
  writeFileSync('/tmp/zze.out', '');
  for (const line of readFileSync('/tmp/zze.in', 'utf8').split('\n').filter(Boolean)) {
    const [text, on] = line.split('\t');
    const doc = new Doc(); let id = 0;
    doc.edit('D', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; if (on) doc.addBond(id, doc.addAtom(20, 3, Number(on)).id, 1); });
    let s = '?'; try { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); s = m ? m.get_smiles() : 'refused'; m?.delete(); } catch (e) { s = 'ERR ' + String(e).slice(0, 80); }
    let ec = ''; try { const r: any = countElectrons(doc, id); ec = JSON.stringify(r.map?.((x: any) => [x.metal ?? x.symbol, x.ox ?? x.oxidation, x.total, x.ligands?.map?.((l: any) => `${l.n ?? l.count ?? ''}${l.name ?? l.label}:${l.cls ?? l.kind ?? ''}`).join(' ')]) ?? r).slice(0, 300); } catch (e) { ec = 'ERR ' + e; }
    appendFileSync('/tmp/zze.out', `${text}${on ? ' on ' + on : ''}  ${s}\n      ${ec}\n      ${[...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ').slice(0, 160)}\n`);
  }
}, 100000);
