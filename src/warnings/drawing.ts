// Ignoring a drawing's warnings and bringing them back, and the fixes a warning offers. Call the ones that
// change the drawing inside one edit, so that each is one Undo step.

import type { Atom, Bond, Caption, Doc, Shape } from '../model';
import { setStereoShown } from '../chem/stereo';
import { captionSpecies, chargeSign } from '../chem/species';
import type { Measure } from '../editor/arrange';
import { isIgnored, withIgnored, type Finding, type Ignored, type Ignores } from './control';
import { factsCode } from './facts';
import { bondWidths } from '../style';

/** What a warning can be on. */
export type OnKind = 'atom' | 'bond' | 'caption' | 'shape';
/** One warning, with what it is on. */
export interface Found { kind: OnKind; id: number; f: Finding }

const holder = (doc: Doc, kind: OnKind, id: number): (Atom | Bond | Caption | Shape) | undefined =>
  (kind === 'atom' ? doc.atoms : kind === 'bond' ? doc.bonds : kind === 'caption' ? doc.captions : doc.shapes).get(id);

function put(doc: Doc, kind: OnKind, id: number, v: Ignores): void {
  const patch = { ignoreWarnings: v.ignoreWarnings, ignored: v.ignored };
  if (kind === 'atom') doc.updateAtom(id, patch);
  else if (kind === 'bond') doc.updateBond(id, patch);
  else if (kind === 'caption') doc.updateCaption(id, patch);
  else doc.updateShape(id, patch);
}

/** Whether a text box's warning is ignored. */
export const captionIgnores = (doc: Doc, c: Caption, f: Finding): boolean => isIgnored(c, f.type, () => factsCode(doc, 'caption', c.id, f));

/** The warnings put together by what they are on. */
function byHolder(list: readonly Found[]): Found[][] {
  const at = new Map<string, Found[]>();
  for (const x of list) { const k = `${x.kind}${x.id}`; const l = at.get(k); if (l) l.push(x); else at.set(k, [x]); }
  return [...at.values()];
}

/**
 * Ignore these warnings, for the facts they were made from. `all`: everything found on a thing. Once all of it is
 * ignored the thing is also marked as other programs mark it (IgnoreWarnings), and not before: that mark would hide
 * the rest there too.
 */
export function ignoreWarnings(doc: Doc, list: readonly Found[], all: (kind: OnKind, id: number) => readonly Finding[]): void {
  for (const on of byHolder(list)) {
    const { kind, id } = on[0], x = holder(doc, kind, id);
    if (!x) continue;
    let ignored: Ignored | undefined = x.ignored;
    for (const { f } of on) ignored = withIgnored(ignored, f.type, factsCode(doc, kind, id, f));
    const every = all(kind, id).every((f) => isIgnored({ ignored }, f.type, () => factsCode(doc, kind, id, f)));
    put(doc, kind, id, { ignored, ignoreWarnings: every || undefined });
  }
}

/** Show these ignored warnings again. The other warnings on the same thing stay ignored. */
export function restoreWarnings(doc: Doc, list: readonly Found[], all: (kind: OnKind, id: number) => readonly Finding[]): void {
  const allOf = (kind: OnKind, id: number) => all(kind, id).reduce<Ignored | undefined>((m, f) => withIgnored(m, f.type, factsCode(doc, kind, id, f)), undefined);
  for (const on of byHolder(list)) {
    const { kind, id } = on[0], x = holder(doc, kind, id);
    if (!x) continue;
    // (everything on it was ignored without saying what: what else is found on it now is what stays so)
    let ignored = x.ignored ?? (x.ignoreWarnings ? allOf(kind, id) : undefined);
    for (const { f } of on) {
      ignored = withIgnored(ignored, f.type, null);
      // (a ring's may be kept on another of its bonds)
      for (const b of f.ring ?? []) {
        const other = b === id ? undefined : doc.bonds.get(b);
        if (other?.ignored) put(doc, 'bond', b, { ignored: withIgnored(other.ignored, f.type, null) });
        else if (other?.ignoreWarnings) put(doc, 'bond', b, { ignored: withIgnored(allOf('bond', b), f.type, null) });
      }
    }
    // (a double bond's, ignored by an older version on its first atom: what else is found there stays so)
    const b = kind === 'bond' && on.some(({ f }) => f.type === 'structure.stereo-label') ? doc.bonds.get(id) : undefined, a = b && doc.atoms.get(b.a1);
    if (a?.ignoreWarnings && !a.ignored) put(doc, 'atom', a.id, { ignored: allOf('atom', a.id) });
    put(doc, kind, id, { ignored });
  }
}

/** The button of a warning's fix, where one change is certainly what was meant; null for the others. */
export const fixLabel = (f: Finding): string | null => (f.fix === 'plus' ? 'Add + Charge' : f.fix === 'ion-charge' ? 'Add Charge' : f.fix === 'stereo' ? 'Use the Drawn One' : f.fix === 'line' ? 'Change to Line' : null);

/** Make a warning's fix; what is to be selected after it (a line drawn in place of a bond), if anything. */
export function fixWarning(doc: Doc, { kind, id, f }: Found, m: Measure): { shape: number } | null {
  if (f.fix === 'plus') doc.updateAtom(id, { charge: 1 });
  else if (f.fix === 'stereo') {
    const [atoms, bonds]: [number[], number[]] = kind === 'atom' ? [[id], []] : [[], [id]];
    setStereoShown(doc, atoms, bonds, false);
    setStereoShown(doc, atoms, bonds, true);
  } else if (f.fix === 'ion-charge') addIonCharge(doc, id, m);
  else if (f.fix === 'line') {
    const b = doc.bonds.get(id), p = b && doc.atoms.get(b.a1), q = b && doc.atoms.get(b.a2);
    if (!p || !q) return null;
    // (in its group, dashed or bold as it was drawn, and at the structure's own line width where it has one)
    const both = <T>(x: T, y: T): T | undefined => (x === y ? x : undefined), grp = both(p.grp, q.grp);
    const w = bondWidths(doc.style, b);
    const own = w.lineWidth === doc.style.lineWidth ? undefined : b.display === 'bold' ? w.boldWidth : w.lineWidth;
    const line = { kind: 'line' as const, x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...(b.color ? { color: b.color } : {}),
      ...(b.display === 'dash' || b.display === 'hash' ? { dashed: true } : b.display === 'bold' ? { bold: true } : {}),
      ...(own === undefined ? {} : { lineWidth: own }),
      ...(grp === undefined ? {} : { grp, ...(p.grpPath && JSON.stringify(p.grpPath) === JSON.stringify(q.grpPath) ? { grpPath: [...p.grpPath] } : {}), ...(both(p.grpName, q.grpName) ? { grpName: p.grpName } : {}) }) };
    doc.removeAtom(p.id);
    doc.removeAtom(q.id);
    return { shape: doc.addShape(line).id };
  }
  return null;
}

/** Write the charge an ion typed as text carries after it (BF4 → BF4−); the sign written, or null when it has one or none is certain. */
export function addIonCharge(doc: Doc, id: number, m: Measure): string | null {
  const c = doc.captions.get(id), sp = c && captionSpecies(doc, c, m);
  if (!c || !sp || sp.expected === undefined || sp.written) return null;
  const sign = chargeSign(sp.expected), last = c.runs[c.runs.length - 1];
  doc.updateCaption(id, { runs: [...c.runs, { ...last, text: sign, sub: undefined, sup: true, formula: undefined }] });
  return sign;
}
