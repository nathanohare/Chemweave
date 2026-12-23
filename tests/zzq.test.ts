// @vitest-environment jsdom
import { it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { writeFileSync } from 'node:fs';
import { structures } from '../src/cli/ops';
import { Doc } from '../src/model';
import { writeCml, readCml } from '../src/io/cml';
import { toMolfile } from '../src/chem/molfile';
import { oneBondSmiles, inPlaceSmiles } from '../src/chem/expand';
import { soundLengths } from '../src/io/far-places';
const smi = async (d: Doc) => ((await structures(d)) as any[]).map((s) => s.smiles + ' ' + s.formula).join(' . ');
it('q', async () => { const o: string[] = [];
 for (const [l, ext, at] of [['CH2NMe2', true, 3], ['Me2NCH2', true, 3], ['NHCH2NMe2', false, 5], ['CH2NHOMe',true,3], ['CH2N(Me)CH2NMe2',true,3], ['OCH2NMe2', true, 4], ['CH2CH2SMe',true,6],['NHCH2NMe2',true,5]] as const) {
  const d = new Doc(); let id = 0;
  d.edit('l', () => { const a = d.addAtom(0, 0, l[0]==='N' ? 7 : l[0]==='O'? 8: 6, { label: l }).id; id = a; const ox = d.addAtom(14, 0, 8).id; d.addBond(a, ox, 1, 'dative', { beginAttach: at }); if (ext) d.addBond(a, d.addAtom(-14, 0, 6).id); });
  const cml = writeCml(d.contents ? (d as any).contents() : (d as any), 'x');
  const back = readCml(cml); const e = new Doc(); if (back) e.restoreContents(back);
  o.push(`${l}\t${await smi(d)}\n  CML ${cml.replace(/.*<cml:molecule/s, '<cml:molecule').slice(0, 700)}\n  BACK ${back ? await smi(e) : null}\n  oneBond ${oneBondSmiles(d, d.atoms.get(id)!)} inPlace ${inPlaceSmiles(d, d.atoms.get(id)!)}`);
 }
 o.push(JSON.stringify(soundLengths([0.05, 150, 151, 152])), JSON.stringify(soundLengths([0.05, 0.05, 1e20])), JSON.stringify(soundLengths([0.1, 150, 151, 152])));
 writeFileSync('/tmp/q2.txt', o.join('\n')); }, 60000);
