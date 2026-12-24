// The SMILES a drawn structure is looked up by (PubChem, CAS RN). The Analysis panel's own SMILES
// leaves out the drawn and/or stereo groups, so a racemate's is the one of the enantiomer drawn;
// this one keeps them (|&1:1|), for pubchem.ts askedAs to ask for the racemate.

import type { Doc } from '../model';
import type { RepeatGroup } from './polymer';
import type { FragmentResult } from '../worker/chem-worker';
import { drawnOutMolfile, type MolfileOptions } from './molfile';

/** A structure with what it is looked up by, when that is not its SMILES ('': it couldn't be written, and is not looked up). */
export type LookedUp = FragmentResult & { lookup?: string };

/** What a structure is looked up by. */
export const lookupOf = (r: LookedUp): string => r.lookup ?? r.smiles;

/** Find what each structure with and/or stereo groups is looked up by; the others keep their SMILES. */
export async function addLookups(doc: Doc, of: { r: LookedUp; atoms: Iterable<number>; species: MolfileOptions['species'] }[], groups: readonly RepeatGroup[], analyze: (mols: { molblock: string; map: number[] }[]) => Promise<{ results: FragmentResult[] }>): Promise<void> {
  const ask = of.flatMap(({ r, atoms, species }) => {
    if (r.error || r.tooDeep || !r.smiles || r.partial || !r.smiles.includes('@')) return [];
    const ids = [...atoms];
    if (!ids.length) return [];
    const m = drawnOutMolfile(doc, ids, { species, enhanced: true }, groups);
    return /MDLV30\/STE(?:RAC|REL)\d/.test(m.molblock) ? [{ r, mol: { molblock: m.molblock, map: m.map } }] : [];
  });
  if (!ask.length) return;
  const got = await analyze(ask.map((a) => a.mol)).catch(() => null);
  ask.forEach(({ r }, i) => { const g = got?.results[i]; r.lookup = g && !g.error ? g.smiles : ''; });
}
