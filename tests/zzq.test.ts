// @vitest-environment jsdom
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { groupFormula } from '../src/chem/group-formula';
import { labelOverValent } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { possibleStereocentres } from '../src/chem/stereo';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write'; import { readCdxml } from '../src/io/cdxml';
type Read = { smiles: string; formula: string };
const read = async (d: Doc) => (await structures(d)) as unknown as Read[];
/** The formula and SMILES of a label alone, or (`bonded`) on a methyl group. */
const label = async (text: string, bonded = false) => {
  const d = new Doc();
  d.edit('label', () => { const a = d.addAtom(0, 0, 6, { label: text }).id; if (bonded) d.addBond(a, d.addAtom(-14, 0, 6).id); });
  const got = await read(d);
  return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') };
};
const typed = (text: string) => { const s = readSpecies(text); return s && groupFormula(s.graph, 0); };
const count = (text: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label: text }).id; }); return countElectrons(d, id).map((c) => c.oxidation); };
const back = async (text: string, bonded: boolean) => { const d = new Doc();
  d.edit('l', () => { const a = d.addAtom(0, 0, 6, { label: text }).id; if (bonded) d.addBond(a, d.addAtom(-14, 0, 6).id); });
  try { return (await read(readCdxml(writeCdxml(d)).doc)).map((s) => s.smiles).join('.'); } catch (e) { return 'ERR ' + (e as Error).message; } };
it('q', async () => { const o: string[] = [];
 const alone = ['H2+', 'H3+', 'H+', 'HD', 'H2', 'O−', 'N+', 'OH−', 'NH4+', 'Cl−'];
 const on = ['N+', 'OH+', 'O+', 'N−', 'NH2+', 'NH3+', 'S+', 'NH−', 'NH+', 'OH', 'O−', 'S−', 'SH−', 'C−', 'CH2−', 'CH2+', 'B−', 'BH3−', 'P+', 'PH3+', 'NMe3+', 'Cl+', 'C6H4NO2-2'];
 for (const [l, b] of [[alone, false], [on, true]] as const) for (const t of l) { let r; try { r = await label(t, b); } catch (e) { r = { formula: 'ERR', smiles: (e as Error).message }; }
  let c; try { c = JSON.stringify(count(t)); } catch { c = 'ERR'; }
  const k = await back(t, b); o.push(`${b ? 'Me-' : ''}${t}\t${r.formula}\t${r.smiles}\tox ${c}\tflag ${labelOverValent(t, b ? 1 : 0).length}${k === r.smiles ? '' : '\tBACK ' + k}`); }
 writeFileSync('/tmp/q.txt', o.join('\n')); }, 300000);
