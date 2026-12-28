// Whether a structure shows a configuration, so a mirror image of it may be the other enantiomer:
// what the PowerPoint and Word readers check before saying a flipped structure came in mirrored.

import type { Doc } from '../model';
import { atomLabelGraph } from './labels';
import { depthCentres } from './ring-views';
import { meetsCentre, stereocentresWithLabels, stereoAnchor, stereoSense } from './stereo';

/**
 * The atoms among `ids` whose configuration the drawing shows: by a wedge or hash (the atom it describes, not the one at its far
 * end), a bold or dashed bond at a stereocenter, an H-Dot, a ring drawn in perspective, or a label that has it in its abbreviation.
 * What a label such as (±), or a chiral flag, speaks for.
 */
export function configurationShown(doc: Doc, ids: Iterable<number>): Set<number> {
  const out = new Set<number>(), held = new Set(ids);
  let centres: Set<number> | null = null;
  for (const b of doc.bonds.values()) {
    if (!held.has(b.a1) || !held.has(b.a2)) continue;
    // (a wedge on a double bond says nothing of a configuration: stereoSense; nor does a wavy bond, which says it isn't known)
    const sense = stereoSense(b), at = sense === null || sense === 'either' ? null : stereoAnchor(doc, b);
    if (at === null) continue;
    // (a bold or dashed bond is a line weight, unless it is at a stereocenter: as chiralShown has it)
    if (b.display === 'bold' || b.display === 'dash') {
      centres ??= stereocentresWithLabels(doc, held);
      if (!centres.has(at) || !meetsCentre(doc, b, at)) continue;
    }
    out.add(at);
  }
  const seen = new Set<number>();
  for (const id of held) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    if (a.hDot || (a.label && !a.multi && atomLabelGraph(a)?.atoms.some((x) => x.chiral))) out.add(id);
    if (seen.has(id)) continue;
    const f = doc.fragmentOf(id);
    for (const x of f) seen.add(x);
    if (f.size >= 6) for (const x of depthCentres(doc, f)) if (held.has(x)) out.add(x);
  }
  return out;
}

/** Does a structure added since `before` show a configuration (a wedge or hash, an H-Dot or H-Dash, or a chair's shape)? */
export function chiralShown(doc: Doc, before = 0): boolean {
  for (const b of doc.bonds.values()) {
    if (b.a1 < before || b.a2 < before) continue;
    // (only on a single bond, or a 1½ one the molfile writer writes single: a wedge on a double bond says nothing of a configuration, stereoSense)
    if ((b.display === 'wedge' || b.display === 'hashWedge' || b.display === 'hash' || b.display === 'hollowWedge') && stereoSense(b) !== null) return true;
  }
  // (a plain bold or dashed bond is a line weight, unless the engine reads it for a centre: a
  // Haworth ring's front edge, #321 on #1148)
  let centres: Set<number> | null = null;
  for (const b of doc.bonds.values()) {
    if (b.a1 < before || b.a2 < before || (b.display !== 'bold' && b.display !== 'dash')) continue;
    const at = stereoAnchor(doc, b);
    if (at === null) continue;
    centres ??= stereocentresWithLabels(doc, [...doc.atoms.keys()].filter((id) => id >= before));
    if (centres.has(at) && meetsCentre(doc, b, at)) return true;
  }
  for (const a of doc.atoms.values()) if (a.id >= before && a.hDot) return true;
  // (or by a ring drawn in perspective: a chair's configuration is in its shape and depths, its
  // bonds plain, #321 on #1148)
  const seen = new Set<number>();
  for (const a of doc.atoms.values()) {
    if (a.id < before || seen.has(a.id)) continue;
    const f = doc.fragmentOf(a.id);
    for (const x of f) seen.add(x);
    if (f.size >= 6 && depthCentres(doc, f).size) return true;
  }
  return false;
}
