// Whether a structure shows a configuration, so a mirror image of it may be the other enantiomer:
// what the PowerPoint and Word readers check before saying a flipped structure came in mirrored.
import { depthCentres } from './ring-views';
import { possibleStereocentres, stereoAnchor, stereoSense } from './stereo';
/** Does a structure added since `before` show a configuration (a wedge or hash, an H-Dot or H-Dash, or a chair's shape)? */
export function chiralShown(doc, before = 0) {
    for (const b of doc.bonds.values()) {
        if (b.a1 < before || b.a2 < before)
            continue;
        // (only on a single bond, or a 1½ one the molfile writer writes single: a wedge on a double bond says nothing of a configuration, stereoSense)
        if ((b.display === 'wedge' || b.display === 'hashWedge' || b.display === 'hash' || b.display === 'hollowWedge') && stereoSense(b) !== null)
            return true;
    }
    // (a plain bold or dashed bond is a line weight, unless the engine reads it for a centre: a
    // Haworth ring's front edge, #321 on #1148)
    let centres = null;
    for (const b of doc.bonds.values()) {
        if (b.a1 < before || b.a2 < before || (b.display !== 'bold' && b.display !== 'dash'))
            continue;
        const at = stereoAnchor(doc, b);
        if (at === null)
            continue;
        centres ??= possibleStereocentres(doc, [...doc.atoms.keys()].filter((id) => id >= before));
        if (centres.has(at))
            return true;
    }
    for (const a of doc.atoms.values())
        if (a.id >= before && a.hDot)
            return true;
    // (or by a ring drawn in perspective: a chair's configuration is in its shape and depths, its
    // bonds plain, #321 on #1148)
    const seen = new Set();
    for (const a of doc.atoms.values()) {
        if (a.id < before || seen.has(a.id))
            continue;
        const f = doc.fragmentOf(a.id);
        for (const x of f)
            seen.add(x);
        if (f.size >= 6 && depthCentres(doc, f).size)
            return true;
    }
    return false;
}
