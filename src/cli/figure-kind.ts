// The kind of a figure object (a TLC plate, an energy diagram…), as the drawing keeps it: what
// describe_objects and compare_drawings report, and what a chemistry file's writer leaves out.

import type { Doc, Shape } from '../model';
import { frameMembers } from '../editor/frames';

/** The kind of object a figure is, as the drawing keeps it (what compare_drawings and describe_objects report). */
export function figureKind(s: Shape): string | null {
  if (s.plate) return s.plate.kind === 'mo' && s.plate.mo?.dsplit ? 'd-orbital splitting diagram' : ({ tlc: 'TLC plate', gel: 'gel', mo: 'MO diagram', crystal: 'crystal structure' } as const)[s.plate.kind];
  if (s.energy) return 'energy diagram';
  if (s.torsion) return 'torsion chart';
  if (s.newman) return s.newman.kind === 'sawhorse' ? 'sawhorse projection' : 'Newman projection';
  if (s.chart) return 'chart';
  if (s.math) return 'equation';
  if (s.diagram) return 'diagram';
  if (s.table) return 'table';
  return null;
}

/** The figure objects of a drawing, by kind ("2 TLC plate, 1 chart"), or "" when it has none. */
export function figuresIn(doc: Doc): string {
  const n = new Map<string, number>();
  for (const s of doc.shapes.values()) { const k = figureKind(s); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].map(([k, c]) => `${c} ${k}`).join(', ');
}

/** A structure's atoms in the file's own order (the order the drawing holds them: as read, or as drawn from SMILES), not counting multi-center attachment points. */
export function inFileOrder(doc: Doc, atoms: Set<number>): number[] {
  return [...doc.atoms.keys()].filter((id) => atoms.has(id) && !doc.atoms.get(id)!.multi);
}

/** The atoms drawn as part of a figure (a sawhorse projection's atoms and groups, structures inside an energy diagram): not structures of their own. A plain frame's structures are not among them. */
export function figureAtoms(doc: Doc): Set<number> {
  const out = new Set<number>();
  for (const s of doc.shapes.values()) if (s.frame && figureKind(s)) for (const id of frameMembers(doc, s.frame).atoms) out.add(id);
  return out;
}

/**
 * The structures of a drawing, numbered as every command counts them (info, read_drawing,
 * set_stereo's "structure", describe_objects): each connected set of atoms that has an atom
 * other than a multi-center attachment point and is not drawn as part of a figure. A structure
 * inside a plain frame (one round a scheme) is still a structure.
 */
export function structureSets(doc: Doc): Set<number>[] {
  const inFigure = figureAtoms(doc);
  return doc.fragments().filter((f) => [...f].some((id) => !doc.atoms.get(id)?.multi && !inFigure.has(id)));
}
