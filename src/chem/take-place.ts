// A label or a text drawn out as its atoms (Expand Label, Expand Text): the new atoms take its place
// in everything that knew it, so a compound number, a reaction step, a frame and a group it was in
// keep the structure it became.

import { mapSpeciesAtoms, type Doc, type StepRoles } from '../model';
import { ROLE_LISTS } from './gone-atoms';

/** The group a thing is in, with the groups inside that one and its name. */
export interface GroupPlace { grp?: number; grpPath?: number[]; grpName?: string }

/** Put atoms in the group `from` is in, if it is in one. Call inside an edit. */
export function joinGroupOf(doc: Doc, from: GroupPlace, ids: readonly number[]): void {
  if (from.grp === undefined) return;
  const place = { grp: from.grp, ...(from.grpPath ? { grpPath: [...from.grpPath] } : {}), ...(from.grpName ? { grpName: from.grpName } : {}) };
  for (const id of ids) if (doc.atoms.has(id)) doc.updateAtom(id, place);
}

/**
 * What names `ref` ('a<id>' for a label's atom, 'c<id>' for a text) names the atoms drawn in its
 * place: reaction steps and a Smart Scheme's species by one atom of each structure, other frames
 * and attached captions by all of them. Call inside the edit that takes `ref` away.
 */
export function nameInPlaceOf(doc: Doc, ref: string, ids: readonly number[]): void {
  const id = Number(ref.slice(1)), isAtom = ref[0] === 'a';
  const pieces: number[] = [];
  const seen = new Set<number>();
  for (const x of ids) if (!seen.has(x)) { pieces.push(x); for (const y of doc.fragmentOf(x)) seen.add(y); }
  if (!pieces.length) return;
  const inPlace = (list: number[], by: readonly number[]) => [...new Set(list.flatMap((x) => (x === id ? by : [x])))];
  for (const s of [...doc.shapes.values()]) {
    const f = s.frame;
    if (!f || !(isAtom ? f.atoms : f.captions).includes(id)) continue;
    const by = s.smart ? pieces : ids;
    // (an MO diagram's texts are known by their place in its list: gone-atoms.ts sees to those)
    // (an energy diagram's species: the first atom in the label's place in the list, the others at its end, so that every separate part of KOtBu is the species', whichever atoms are deleted later)
    if (isAtom) doc.updateShape(s.id, { frame: { ...f, atoms: inPlace(f.atoms, by), ...(f.speciesAtoms ? { speciesAtoms: mapSpeciesAtoms(f.speciesAtoms, (x) => (x === id ? ids[0] : x)).map((list, i) => (f.speciesAtoms![i].includes(id) ? [...list, ...ids.slice(1)] : list)) } : {}) } });
    else if (!s.plate?.mo) doc.updateShape(s.id, { frame: { ...f, atoms: [...new Set([...f.atoms, ...by])], captions: f.captions.filter((x) => x !== id) } });
  }
  if (isAtom) for (const c of [...doc.captions.values()]) if (c.attach?.atoms.includes(id)) doc.updateCaption(c.id, { attach: { ...c.attach, atoms: inPlace(c.attach.atoms, ids) } });
  for (const r of [...doc.arrows.values()]) {
    const st = r.step;
    if (!st || !ROLE_LISTS.some((k) => st[k]?.includes(ref))) continue;
    const next: StepRoles = { ...st };
    for (const k of ROLE_LISTS) if (st[k]) next[k] = [...new Set(st[k]!.flatMap((x) => (x === ref ? pieces.map((p) => 'a' + p) : [x])))];
    doc.updateArrow(r.id, { step: next });
  }
}
