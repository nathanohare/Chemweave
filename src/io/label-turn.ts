// A label's text as ChemDraw has it where it is told to run left: written as drawn, MeO for OMe. The writer turns it so and the reader turns it back,
// both by the one rule here, so that a label neither is sure of is left as typed by both.

import type { Atom, Doc } from '../model';
import { labelBridge } from '../chem/diatomic-bridge';
import { labelSpec, layoutLabel, type LabelBond } from '../chem/labels';

/** A label with its marks (Atom.labelMarks), one for each character. */
export interface MarkedLabel { text: string; marks?: string }

/** A label as it is drawn running left, each mark with its character; null for one with no text to lay out, or with characters it doesn't show. */
function drawnLeft(z: number, { text, marks }: MarkedLabel, dirs: LabelBond[]): MarkedLabel | null {
  const spec = text.trim() ? labelSpec(z, text, 0, 0, 1, 1, false, false) : null;
  if (!spec) return null;
  const runs = layoutLabel({ ...spec, ...(marks !== undefined ? { marks } : {}) }, dirs, 10, (t, size) => t.length * size, 'left').runs, drawn = runs.map((r) => r.text).join('');
  if ([...drawn].sort().join('') !== [...text].sort().join('')) return null;
  if (marks === undefined) return { text: drawn };
  if (runs.some((r) => r.at === undefined)) return null;
  return { text: drawn, marks: runs.map((r) => [...r.text].map((_, k) => marks[r.at! + k] ?? '.').join('')).join('') };
}

/** A label turned round, CO2 as O2C, where turning that again gives the label; null for any other, which is written and read as it is. */
export function turnedRound(z: number, label: MarkedLabel, dirs: LabelBond[]): MarkedLabel | null {
  const turned = drawnLeft(z, label, dirs);
  return turned && turned.text !== label.text && drawnLeft(z, turned, dirs)?.text === label.text ? turned : null;
}

/** An atom and what is on it, as text: what tells the C of CO2 from its O. */
const around = (k: number, z: readonly number[], bonds: readonly (readonly [number, number])[]): string => `${z[k]}:${bonds.flatMap(([a, b]) => (a === k ? [z[b]] : b === k ? [z[a]] : [])).sort((p, q) => p - q).join()}`;

/**
 * Whether a label of this program's own file, told to run left, is written as typed and not as drawn: an earlier version wrote CH(OH)CH2 so, and
 * turned round it was its reverse, another molecule. Told by the atoms the file has inside the label (`inner`), each with the bond it is given there,
 * and only where those bonds are still where they were drawn.
 */
export function typedAsWritten(doc: Doc, a: Atom, inner: Element, turned: MarkedLabel): boolean {
  const near = (doc.adj.get(a.id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return { bid, at: doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)! }; });
  if (near.length !== 2) return false;
  const kids = Array.from(inner.childNodes).filter((k): k is Element => k.nodeType === 1), atoms: Element[] = [], points: Element[] = [];
  for (const k of kids) if (k.nodeName === 'n') (k.getAttribute('NodeType') === 'ExternalConnectionPoint' ? points : atoms).push(k);
  if (points.length !== 2) return false;
  const ids = new Map(atoms.map((n, k) => [n.getAttribute('id'), k])), z = atoms.map((n) => Number(n.getAttribute('Element') ?? 6));
  const ends = kids.filter((k) => k.nodeName === 'b').map((b) => [b.getAttribute('B'), b.getAttribute('E')]), bonds = ends.flatMap(([b, e]) => { const p = ids.get(b), q = ids.get(e); return p === undefined || q === undefined ? [] : [[p, q] as const]; });
  const met = points.map((p, k) => {
    const [x, y] = (p.getAttribute('p') ?? '').split(/\s+/).map(Number), id = p.getAttribute('id'), end = ends.find((e) => e.includes(id));
    const at = end && ids.get(end[0] === id ? end[1] : end[0]);
    return at === undefined || !(Math.hypot(x - near[k].at.x, y - near[k].at.y) < 0.1) ? null : around(at, z, bonds);
  });
  if (met.includes(null) || met[0] === met[1]) return false;
  const reads = (label: string): boolean => {
    const link = labelBridge(doc, { ...a, label });
    if (!link) return false;
    const gz = link.graph.atoms.map((m) => m.z), gb = link.graph.bonds.map((b) => [b.a, b.b] as const);
    return near.every((n, k) => around(n.bid === link.second ? link.at : 0, gz, gb) === met[k]);
  };
  return reads(a.label!) && !reads(turned.text);
}
