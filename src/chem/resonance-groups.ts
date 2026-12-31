// Resonance structures of a drawing with abbreviated groups (NO2, CO2Et, CN): each group that takes
// part is drawn out first, so its electrons can be moved. The others stay as they are written.
// Looking changes nothing: the groups are drawn out in a copy of the drawing, and in the drawing
// itself only once the structures are placed on it (openGroups).

import type { Atom } from '../model';
import { Doc, isMetalAtom } from '../model';
import { isMetal } from './elements';
import { atomLabelGraph } from './labels';
import { drawOut, drawsOut } from './draw-out';
import { expandSmiles } from './expand';
import { wedgeEnd } from './stereo';
import { expandNote, foldsPi, labelElectrons, resonanceOf, type NoResonance, type Resonance } from './resonance';

/** The groups drawn out for some resonance structures, and what it takes to do the same again in the drawing they are of. */
export interface OpenedGroups {
  list: { id: number; template: boolean }[];
  molblocks: Map<number, string>;
  /** The drawing's next id when they were drawn out: the same now, and the new atoms get the same ids. */
  mark: number;
}

/** The most labels drawn out to see whether they take part, those with a multiple bond first. */
const MAX_LABELS = 40;

/** Is this a group of two atoms or more, besides hydrogens, that can be drawn out with nothing lost? */
function group(doc: Doc, a: Atom): boolean {
  if (!a.label) return false;
  const g = atomLabelGraph(a, Math.max(1, Math.round(doc.bondOrderSum(a.id))));
  if (!g || g.atoms.filter((x) => x.z !== 1).length < 2 || g.atoms.some((x) => x.dummy || isMetal(x.z))) return false;
  if (doc.neighbors(a.id).some(isMetalAtom)) return false;
  // (nor one with a wedge from it, which its groups' places could turn into another R or S)
  return !(doc.adj.get(a.id) ?? []).some((b) => wedgeEnd(doc, doc.bonds.get(b)!)?.at === a.id);
}

/**
 * As resonanceOf, with the abbreviated groups that take part drawn out. `layOut` gives the chemistry engine's
 * molfile for a SMILES, or null where it can't be read or the engine isn't there: such a group is left as it is.
 */
export async function resonanceWithGroups(doc: Doc, atoms: Iterable<number>, layOut: (smiles: string) => Promise<string | null>, strict = false): Promise<Resonance | NoResonance> {
  const picked = new Set([...atoms].filter((id) => doc.atoms.has(id)));
  const plain = resonanceOf(doc, picked, strict);
  // (a label between two bonds, NHCO, can read as an atom with too many until it is drawn out)
  if (plain === 'aromatic') return plain;
  const all = new Set<number>();
  for (const id of picked) if (!all.has(id)) for (const x of doc.fragmentOf(id)) all.add(x);
  const ways = [...all].map((id) => doc.atoms.get(id)!).filter((a) => group(doc, a))
    .sort((a, b) => Number(foldsPi(b)) - Number(foldsPi(a))).slice(0, MAX_LABELS).flatMap((a) => drawsOut(doc, a) ?? []);
  if (!ways.length) return plain;
  // (the drawing as it is now: it may be changed while the engine works)
  const now = new Doc();
  now.loadFrom(doc);
  const mark = doc.idMark, molblocks = new Map<number, string>(), asked = new Map<string, Promise<string | null>>();
  await Promise.all(ways.map(async (w) => {
    if (!w.smiles) return;
    const smiles = expandSmiles(now, w.id, w.smiles);
    if (!asked.has(smiles)) asked.set(smiles, layOut(smiles).catch(() => null));
    const mb = await asked.get(smiles);
    if (mb) molblocks.set(w.id, mb);
  }));
  const can = ways.filter((w) => w.template || molblocks.has(w.id)).map(({ id, template }) => ({ id, template }));
  /** The structures with these groups drawn out, and the atoms each became. */
  const open = (list: OpenedGroups['list']) => {
    const d = new Doc();
    d.loadFrom(now);
    let made = new Map<number, number[]>();
    // (as an edit, so the signs and lone pairs on a side of the structure that makes room go with it)
    d.edit('open', () => { made = drawOut(d, list, molblocks).made; });
    const ids = [...picked].flatMap((id) => made.get(id) ?? [id]);
    return { r: resonanceOf(d, ids, strict), made };
  };
  if (!can.length) return plain;
  const whole = open(can);
  if (typeof whole.r === 'string') return plain;
  const { moved, changed } = whole.r;
  // A group whose first atom's lone pair is all it gives (OMe, OBn) can be left written: a charge there is written on its label.
  const takes = (id: number, on: ReadonlySet<number>): boolean => {
    const ids = whole.made.get(id) ?? [], first = labelElectrons(now, now.atoms.get(id)!) ? ids[0] : null;
    return ids.some((x) => x !== first && on.has(x));
  };
  // (no word to expand a label whose bonds stay as they are when it is drawn out)
  const told = (r: Resonance): Resonance => {
    const idle = new Set(can.filter((w) => !takes(w.id, changed)).map((w) => w.id)), left = r.folded.filter((a) => !idle.has(a.id));
    return left.length === r.folded.length ? r : { ...r, folded: left, notes: r.notes.flatMap((n) => (n !== expandNote(r.folded) ? n : left.length ? expandNote(left) : [])) };
  };
  let list = can.filter((w) => takes(w.id, moved));
  // (with nothing else to show, a phenyl's two forms are)
  if (!list.length) { if (typeof plain !== 'string') return told(plain); list = can.filter((w) => takes(w.id, changed)); }
  if (!list.length && plain !== 'valence') return plain;
  let r = list.length === can.length ? whole.r : open(list).r;
  if (r === 'valence') { r = whole.r; list = can; }
  return typeof r === 'string' ? plain : { ...told(r), opened: { list, molblocks, mark } };
}

/** Can the groups be drawn out in the drawing just as they were for these structures? */
export const canOpen = (doc: Doc, r: Resonance): boolean => !r.opened || doc.idMark === r.opened.mark && r.opened.list.every((x) => doc.atoms.has(x.id));

/** Draw out in the drawing the groups that were drawn out for these structures, whose atoms then have the same ids. Call inside an edit. */
export function openGroups(doc: Doc, r: Resonance): void {
  if (r.opened && canOpen(doc, r)) drawOut(doc, r.opened.list, r.opened.molblocks);
}
