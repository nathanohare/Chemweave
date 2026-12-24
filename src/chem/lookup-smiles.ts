// The SMILES a drawn structure is looked up by (PubChem, CAS RN). The Analysis panel's own SMILES
// leaves out the drawn and/or stereo groups, so a racemate's is the one of the enantiomer drawn;
// this one keeps them (|&1:1|), for pubchem.ts askedAs to ask for the racemate.

import type { Doc } from '../model';
import { isHidden } from '../live/visible';
import { plainText } from '../richtext';
import type { RepeatGroup } from './polymer';
import type { FragmentResult } from '../worker/chem-worker';
import { flagsByAtom } from './chiral-flag';
import { drawnOutMolfile, type MolfileOptions } from './molfile';
import { plainMeasure, schemeItems } from './reaction';
import { smilesAtoms } from './reaction-io';
import { labelsOf } from './scheme-layout';

/** A structure with what it is looked up by, when that is not its SMILES ('': it couldn't be written, and is not looked up). */
export type LookedUp = FragmentResult & { lookup?: string };

/** What a structure is looked up by. */
export const lookupOf = (r: LookedUp): string => r.lookup ?? r.smiles;

/** A label that starts by saying its structure is racemic, "(±)-3", "rac-BINAP", or has a relative configuration, "rel-4a" (IUPAC Recommendations 2013, P-93). */
const SAYS_GROUP = /^(?:\(? ?(±|\+ ?\/ ?[-−–]|[-−–] ?\/ ?\+)|\( ?(?:(rac)|rel) ?\)|([Rr]ac[-‐–\s]|[Rr]acemic\b)|rel[-‐–](?!\d{3}))/;

/** The structures whose own label under them says they are racemic (&) or have a relative configuration (o), by their atoms. */
function saidByLabel(doc: Doc): Map<number, '&' | 'o'> {
  const out = new Map<number, '&' | 'o'>();
  const says = new Map<number, '&' | 'o'>();
  for (const c of doc.captions.values()) { const m = isHidden(c) ? null : SAYS_GROUP.exec(plainText(c.runs).trimStart()); if (m) says.set(c.id, m[1] || m[2] || m[3] ? '&' : 'o'); }
  if (!says.size) return out;
  for (const [item, labels] of labelsOf(schemeItems(doc, plainMeasure(doc)), new Set(), doc, doc.style.bondLength || 14.4, true)) {
    for (const l of labels) { const g = l.caption === undefined ? undefined : says.get(l.caption); if (g) for (const a of item.atoms) out.set(a, g); }
  }
  return out;
}

/** Find what each structure with and/or stereo groups, or a label that says it is racemic, is looked up by; the others keep their SMILES. */
export async function addLookups(doc: Doc, of: { r: LookedUp; atoms: Iterable<number>; species: MolfileOptions['species'] }[], groups: readonly RepeatGroup[], analyze: (mols: { molblock: string; map: number[] }[]) => Promise<{ results: FragmentResult[] }>): Promise<void> {
  const said = of.some(({ r }) => !!r.smiles?.includes('@')) ? saidByLabel(doc) : new Map<number, '&' | 'o'>();
  const ask = of.flatMap(({ r, atoms, species }) => {
    if (r.error || r.tooDeep || !r.smiles || r.partial || !r.smiles.includes('@')) return [];
    const ids = [...atoms];
    if (!ids.length) return [];
    const m = drawnOutMolfile(doc, ids, { species, enhanced: true }, groups);
    if (/MDLV30\/STE(?:RAC|REL)\d/.test(m.molblock)) return [{ r, mol: { molblock: m.molblock, map: m.map } }];
    // (not where the drawing itself says one enantiomer: an Abs flag, or centers marked abs)
    const g = ids.map((id) => said.get(id)).find(Boolean);
    if (g && !ids.some((id) => doc.atoms.get(id)?.enhStereo) && !flagsByAtom(doc, ids).size) {
      const at = smilesAtoms(r.smiles).flatMap((a, i) => (a.includes('@') ? [i] : []));
      if (at.length) r.lookup = `${r.smiles} |${g}1:${at.join(',')}|`;
    }
    return [];
  });
  if (!ask.length) return;
  const got = await analyze(ask.map((a) => a.mol)).catch(() => null);
  ask.forEach(({ r }, i) => { const g = got?.results[i]; r.lookup = g && !g.error ? g.smiles : ''; });
}
