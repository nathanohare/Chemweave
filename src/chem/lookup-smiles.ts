// The SMILES a drawn structure is looked up by (PubChem, CAS RN). The Analysis panel's own SMILES
// leaves out the drawn and/or stereo groups, so a racemate's is the one of the enantiomer drawn;
// this one keeps them (|&1:1|), for pubchem.ts askedAs to ask for the racemate.

import type { Doc, TextRun } from '../model';
import { isHidden } from '../live/visible';
import type { RepeatGroup } from './polymer';
import type { FragmentResult } from '../worker/chem-worker';
import { flagsByAtom } from './chiral-flag';
import { drawnOutMolfile, type MolfileOptions } from './molfile';
import { plainMeasure, schemeItems } from './reaction';
import { cxStereoGroups, stereoAtoms } from './namer';
import { smilesAtoms } from './reaction-io';
import { labelsOf } from './scheme-layout';
import { configurationShown } from './shown-configuration';

/**
 * A structure with what it is looked up by, when that is not its SMILES ('': it couldn't be
 * written, and is not looked up). `lookupFailed`: the engine or its link failed while it was being
 * looked up, which says nothing about the structure, so a caller leaves it to be looked up again.
 */
export type LookedUp = FragmentResult & { lookup?: string; lookupFailed?: boolean };

/**
 * What a structure is looked up by: '' when there is nothing to look it up by, or when what it is
 * couldn't be worked out this time (`lookupFailed`), where its SMILES would be one enantiomer of a racemate.
 */
export const lookupOf = (r: LookedUp): string => (r.lookupFailed ? '' : r.lookup ?? r.smiles);

/** A label that starts by saying its structure is racemic, "(±)-3", "rac-BINAP", "(RS)-3", "DL-3", or has a relative configuration, "rel-4a" (IUPAC Recommendations 2013, P-93). */
const SAYS_GROUP = /^(?:\(? ?(±|\+ ?\/ ?[-−–]|[-−–] ?\/ ?\+)(?! ?(?:\d{0,4}\.\d|\d{1,4} ?(?:%|°|ppm\b|m?g\/|mg\b|mL\b|min\b|mol ?%|mmol\b|equiv|[mnµμ]M\b|kcal\b|kJ\b|[µμ][glL]\b|[nµμ]mol\b)|\d{1,4} (?:k?g|u[gLl]|L|hr?s?|s|sec|[mn]m|M|K|eq|[kM]?Hz|k?Pa|m?bar|atm|torr)(?![\w-])))|\( ?(?:(rac|RS|DL|D,L|dl|d,l)|rel) ?\)|([Rr]ac[-‐‑–\s]|[Rr]acemic\b|(?:DL|dl|D,L|d,l)[-‐‑–](?!\d{3}))|rel[-‐‑–](?!\d{3}))/;
/** A compound number that says so after it: "3-rac", "3a (rac)", "3 (±)", "S4-rel"; not "3 rel. to 4" or "3 (rac) or (R)". */
const SAYS_AFTER = /^\(?S?\d{1,3}[a-z]?['′]{0,2}\)?(?:[-‐‑–\s]?\((?:(rac|RS|±)|rel)\)|[-‐‑–](?:(rac)|rel))(?=$|[,;:]|\s(?!\s?(?:→|->|or\b)))/;
/** A label's text, a subscript marked as one: "(R" with a subscript S, a sulfoxide's own R, is not "(RS)". */
const labelText = (runs: readonly TextRun[]): string => runs.map((r) => (r.sub ? `_${r.text}` : r.text)).join('').trimStart();
/** What a label says of its structure's configuration: racemic (&), relative (o), or nothing of it. */
function saysOf(label: string): '&' | 'o' | null {
  const m = SAYS_GROUP.exec(label);
  if (m) return m[1] || m[2] || m[3] ? '&' : 'o';
  const after = SAYS_AFTER.exec(label);
  return after && (after[1] || after[2] ? '&' : 'o');
}

/**
 * saidByLabel for the drawing as it is now, worked out once for each version of it: it reads every
 * label and every structure in the drawing, which a caption's signature would otherwise do again
 * for each caption.
 */
let saidFor: { key: object; version: number; said: Map<number, '&' | 'o'> } | null = null;
export function labelsSayStereo(doc: Doc): Map<number, '&' | 'o'> {
  if (saidFor && saidFor.key === doc.contentsKey && saidFor.version === doc.version) return saidFor.said;
  const said = saidByLabel(doc);
  saidFor = { key: doc.contentsKey, version: doc.version, said };
  return said;
}

/** The structures whose own label under them says they are racemic (&) or have a relative configuration (o), by their atoms. */
function saidByLabel(doc: Doc): Map<number, '&' | 'o'> {
  const out = new Map<number, '&' | 'o'>();
  const says = new Map<number, '&' | 'o'>();
  for (const c of doc.captions.values()) { const g = isHidden(c) ? null : saysOf(labelText(c.runs)); if (g) says.set(c.id, g); }
  if (!says.size) return out;
  for (const [item, labels] of labelsOf(schemeItems(doc, plainMeasure(doc)), new Set(), doc, doc.style.bondLength || 14.4, true)) {
    for (const l of labels) { const g = l.caption === undefined ? undefined : says.get(l.caption); if (g) for (const a of item.atoms) out.set(a, g); }
  }
  return out;
}

const V2_ATOM = /^ *-?\d+\.\d{4} *-?\d+\.\d{4} *-?\d+\.\d{4} \S/;
/** A molfile's structure as its mirror image: every atom across a vertical line, the wedges as they are. A V2000 file's line is the middle of the structure, so no x grows past its ten columns ("10416.6667" has no room for a minus). */
const mirrored = (molblock: string): string => {
  const lines = molblock.split('\n');
  let lo = Infinity, hi = -Infinity;
  for (const l of lines) if (V2_ATOM.test(l)) { const x = Number(l.slice(0, 10)); lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return lines.map((l) => {
    const v3 = /^(M {2}V30 \d+ [^\s=]+ )(-?[\d.]+)( -?[\d.]+ -?[\d.]+ \d+)/.exec(l);
    if (v3) return v3[1] + flipped(v3[2]) + l.slice(v3[1].length + v3[2].length);
    return V2_ATOM.test(l) ? (lo + hi - Number(l.slice(0, 10))).toFixed(4).padStart(10) + l.slice(10) : l;
  }).join('\n');
};
const flipped = (x: string): string => (x.startsWith('-') ? x.slice(1) : `-${x}`);

/** Does the one and/or group of a CXSMILES hold every stereocenter it has, of two or more (one alone makes no meso compound)? */
function oneGroupOfAll(lookup: string): boolean {
  const groups = cxStereoGroups(lookup);
  const centers = stereoAtoms(lookup);
  return centers.length > 1 && groups.length === 1 && groups[0].kind !== 'a' && centers.every((i) => groups[0].atoms.includes(i));
}

/** Find what each structure with and/or stereo groups, or a label that says it is racemic, is looked up by; the others keep their SMILES. */
export async function addLookups(doc: Doc, given: { r: LookedUp; atoms: Iterable<number>; species: MolfileOptions['species'] }[], groups: readonly RepeatGroup[], analyze: (mols: { molblock: string; map: number[] }[]) => Promise<{ results: FragmentResult[] }>): Promise<void> {
  // (read twice, so not an iterator used up by the first)
  const of = given.map((x) => ({ ...x, atoms: [...x.atoms] }));
  // (a failure is of the time before: each is worked out anew)
  for (const { r } of of) delete r.lookupFailed;
  const said = of.some(({ r }) => !!r.smiles?.includes('@')) ? saidByLabel(doc) : new Map<number, '&' | 'o'>();
  const ask = of.flatMap(({ r, atoms, species }) => {
    if (r.error || r.tooDeep || !r.smiles || r.partial || !r.smiles.includes('@')) return [];
    const ids = atoms;
    if (!ids.length) return [];
    const m = drawnOutMolfile(doc, ids, { species, enhanced: true }, groups);
    if (/MDLV30\/STE(?:RAC|REL)\d/.test(m.molblock)) return [{ r, mol: { molblock: m.molblock, map: m.map } }];
    // (not where the drawing itself says one enantiomer: an Abs flag, or centers marked abs)
    const g = ids.map((id) => said.get(id)).find(Boolean);
    // (a label such as (±) is written under one structure: where this is a salt or another group of
    // structures, it is written under one part of it. A counterion or a water says nothing about
    // stereochemistry, so they are passed over; but where another part shows a configuration of its
    // own that the label says nothing about, the group would cover centers nobody spoke for, and a
    // mark on that part would take it away again. So nothing is written then.)
    const covered = !!g && [...configurationShown(doc, ids)].every((id) => said.get(id) === g);
    if (g && covered && !ids.some((id) => doc.atoms.get(id)?.enhStereo) && !flagsByAtom(doc, ids).size) {
      const at = smilesAtoms(r.smiles).flatMap((a, i) => (a.includes('@') ? [i] : []));
      if (at.length) r.lookup = `${r.smiles} |${g}1:${at.join(',')}|`;
    }
    return [];
  });
  if (ask.length) {
    const got = await analyze(ask.map((a) => a.mol)).catch(() => null);
    // (the engine itself failed, or its link did: nothing is written down about these structures,
    // and the caller is told, since a chemistry the engine refuses is a different thing)
    ask.forEach(({ r }, i) => { if (!got) { r.lookupFailed = true; return; } const g = got.results[i]; r.lookup = g && !g.error ? g.smiles : ''; });
  }
  // (a meso compound is its own mirror image, so a group of all its centers says nothing, and its record is its own)
  const whole = of.flatMap(({ r, atoms, species }) => {
    if (!r.lookup || !r.smiles || !oneGroupOfAll(r.lookup)) return [];
    const m = drawnOutMolfile(doc, atoms, { species }, groups);
    return [{ r, mol: { molblock: mirrored(m.molblock), map: m.map } }];
  });
  if (!whole.length) return;
  const other = await analyze(whole.map((w) => w.mol)).catch(() => null);
  whole.forEach(({ r }, i) => { if (!other) { r.lookupFailed = true; return; } const g = other.results[i]; if (g && !g.error && g.smiles === r.smiles) r.lookup = r.smiles; });
}
