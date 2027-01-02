// The selected things of a drawing as a drawing of their own (copy, export and the pictures kept inside files).
// Apart from the clipboard so that src/io/picture-embed.ts can use it without a circular import.

import { acceptorsOf, bracketsAlone, hydrogensHeldBy, turnedAsDrawn, withoutAcceptors, type Held } from '../chem/held-ligand';
import { sigmaBonds } from '../chem/orbital-follow';
import { sub } from '../geom';
import { Doc, applyBase, carryStereo, isMetalAtom, usedStereoGroups, type Shape } from '../model';
import type { Selection } from '../editor/editor';
import { turnMorphFor } from '../morph/turn-pairing';
import { atomDrawn, figureHeld, frameMembers } from '../editor/frames';
import { isHidden } from '../live/visible';
import { withCompoundParts } from '../editor/compound-parts';
import { arrowKind } from '../chem/reaction';
import { fragmentKey, isHeldKey } from '../design/newman';
import { orbitalIdSource, orbitalPartsOf } from '../chem/orbitals';
import { hybridPartsOf, showLostCharges } from '../editor/hybrid-brackets';
import { fragSpans, fragAtomsIn } from './kept-refs';
import { maxOf, minOf, pushAll } from './min-max';
import { electronsWith } from '../chem/pins';
import { keptRepeatGroups, visibleRepeatGroups, type RepeatGroup } from '../chem/polymer';
import { flagEachPart, flagOwners } from '../chem/chiral-flag';
import { hydrogensOfHeld, repeatBracketsOf } from '../chem/move-structure';
import { hydrogensReadBy } from '../chem/ring-views';
import { labelBridge } from '../chem/diatomic-bridge';
import { drawOutIfCut, endOfBond } from '../chem/label-ends';
import { configurationShown } from '../chem/shown-configuration';

/**
 * flagEachPart, and where two or more parts of a Racemic or Relative structure show a configuration (two ligands taken without their metal), their
 * stereocenters in one AND or OR group: with a flag each they would be two mixtures, the meso form among them.
 */
function flagParts(doc: Doc, out: Doc): void {
  const cut = flagEachPart(doc, out).filter(({ flag }) => flag.symbol === 'Racemic' || flag.symbol === 'Relative');
  if (!cut.length) return;
  const shown = configurationShown(out, cut.flatMap(({ parts }) => parts.flatMap((part) => [...part]))), used = usedStereoGroups(doc);
  for (const { flag, parts } of cut) {
    const type = flag.symbol === 'Racemic' ? 'and' as const : 'or' as const;
    const marked = parts.map((part) => [...part].filter((id) => shown.has(id) && !out.atoms.get(id)!.enhStereo)).filter((ids) => ids.length);
    if (marked.length < 2) continue;
    const group = maxOf([0, ...used[type]]) + 1;
    used[type].add(group);
    for (const ids of marked) for (const id of ids) out.updateAtom(id, { enhStereo: { type, group } });
  }
}

/** The same for a copy to be put somewhere else: a resonance hybrid's charge is on its atoms where its brackets, beside which it is written, aren't copied too (only some of its atoms were). */
export function copiedDrawing(doc: Doc, sel: Selection | null, without?: Pick<Selection, 'captions' | 'arrows' | 'shapes'>): Doc {
  const out = extractDrawing(doc, sel, without);
  if (sel) out.bulk(() => { showLostCharges(out, [...out.atoms.keys()]); flagParts(doc, out); });
  return out;
}

/**
 * The same for a structure's picture on a slide, where its orbitals stay beside it as shapes of the slide's own: the bonds the orbitals have
 * drawn as single ones (Single Bonds, sigmaBonds) are drawn so in the picture too.
 */
export function drawingBeside(doc: Doc, sel: Selection, without?: Pick<Selection, 'captions' | 'arrows' | 'shapes'>): Doc {
  const out = extractDrawing(doc, sel, without);
  if (doc.hasSigmaBonds) out.bulk(() => { for (const b of [...out.bonds.values()]) if (doc.bonds.get(b.id)?.sigma && !b.sigma) out.updateBond(b.id, { sigma: true }); });
  return out;
}

/**
 * What a copy `part` of some atoms of a drawing (ids kept) is written as text from: it, with its labels turned as they are in the drawing, and where the
 * metals stood that it is without. `flags`: each structure's chiral flag, one for two ligands of a metal that share it (flagEachPart draws each its own). `leftOut`: bonds taken out of the selection, which count as not there.
 */
export function readAsIn(doc: Doc, part: Doc, leftOut?: ReadonlySet<number>): { doc: Doc; held?: Held; flags?: Map<number, Shape> } {
  const held = acceptorsOf(doc, new Set(part.atoms.keys()), leftOut)?.held, turn = turnedAsDrawn(doc, part, part.atoms.keys(), leftOut);
  let out = part;
  if (turn.length) {
    out = new Doc();
    out.loadFrom(part);
    out.bulk(() => { for (const [id, just] of turn) out.updateAtom(id, { just }); });
  }
  const owners = leftOut?.size ? null : flagOwners(doc), flags = new Map<number, Shape>(), seen = new Set<number>();
  if (owners?.size) for (const id of out.atoms.keys()) {
    if (seen.has(id)) continue;
    const mine = out.fragmentOf(id), flag = owners.get(minOf(doc.fragmentOf(id)));
    for (const k of mine) seen.add(k);
    if (flag && out.shapes.has(flag.id)) flags.set(minOf(mine), flag);
  }
  return { doc: out, ...(held?.size ? { held } : {}), ...(flags.size ? { flags } : {}) };
}

/** In each drawing extractDrawing makes: the atoms only it has, of a label drawn out there (drawOutIfCut), each with that label's atom. */
const drawnFrom = new WeakMap<Doc, ReadonlyMap<number, number>>();

/** The atoms that count as selected in each of withoutLeftOut's drawings: those Copy takes, also the ones a selected frame brings. */
const taken = new WeakMap<Doc, ReadonlySet<number>>();

/** The drawing a structure copied as text is read from: `doc`, or, with bonds Shift+clicked out of the selection (Editor.copySelection), a copy without them (ids kept). */
export function withoutLeftOut(doc: Doc, sel: Selection): Doc {
  // (those Copy leaves out: not the bond to a hydrogen a stereocenter is read by, which it copies)
  const ids = sel.leftOut?.size ? copiedIds(doc, sel) : null;
  // (nor one of a molecule nothing is selected of any more: ethane's only bond clicked out of a reaction)
  const leftOut = new Set([...(ids?.leftOut ?? [])].filter((id) => { const b = doc.bonds.get(id); return !!b && (ids!.atoms.has(b.a1) || ids!.atoms.has(b.a2)); }));
  if (!leftOut.size) return doc;
  const out = extractDrawing(doc, { atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set(doc.captions.keys()), arrows: new Set(doc.arrows.keys()), shapes: new Set(doc.shapes.keys()), leftOut });
  out.bulk(() => flagParts(doc, out));
  taken.set(out, ids!.atoms);
  return out;
}

/**
 * Structures of `doc` as withoutLeftOut's drawing `from` has them: one that a left-out bond cuts in two is two, and a part
 * nothing is selected of (the Cl of a C–Cl bond Shift+clicked out, which goes out of the selection with its bond) is none. What
 * a selected frame brings counts as selected, as Copy takes it.
 */
export function structuresLeft(doc: Doc, from: Doc, structures: Iterable<Set<number>>, selected: ReadonlySet<number>): Set<number>[] {
  if (from === doc) return [...structures];
  const out: Set<number>[] = [], brought = taken.get(from), made = drawnFrom.get(from);
  for (const whole of structures) {
    const parts: Set<number>[] = [], seen = new Set<number>();
    let cut = false;
    for (const id of whole) {
      if (seen.has(id)) continue;
      const part = new Set([...from.fragmentOf(id)].filter((x) => whole.has(made?.get(x) ?? x)));
      for (const x of part) seen.add(x);
      // (cut: a bond of the drawing leaves the part, for another of the structure's atoms)
      const isCut = [...part].some((x) => doc.neighbors(x).some((n) => whole.has(n.id) && !part.has(n.id)));
      cut ||= isCut;
      if (!isCut || [...part].some((x) => selected.has(x) || brought?.has(x))) parts.push(part);
    }
    const more = cut ? [] : parts.flatMap((part) => [...part].filter((x) => !whole.has(x)));
    pushAll(out, cut ? parts : [more.length ? new Set([...whole, ...more]) : whole]);
  }
  return out;
}

/** Atoms of `doc` as withoutLeftOut's drawing `from` has them: a label of theirs that a left-out bond has drawn out there (drawOutIfCut) with all its atoms. */
export function withDrawnOut(doc: Doc, from: Doc, atoms: readonly number[]): number[] {
  const made = from === doc ? undefined : drawnFrom.get(from);
  if (!made?.size) return [...atoms];
  const all = new Set(atoms);
  for (const [id, label] of made) if (all.has(label)) all.add(id);
  return [...all];
}

/**
 * A species of a reaction step (its atoms in `doc`) as withoutLeftOut's drawing `from` has it: the parts a left-out bond cuts one of
 * its structures into are species of their own, after the rest of it (an ion pair stays one, and so do parts of one repeat group). A structure nothing is selected of is
 * whole, as in `doc`: the step has it, whatever was clicked out of the selection.
 */
export function speciesLeft(doc: Doc, from: Doc, atoms: readonly number[], selected: ReadonlySet<number>): { from: Doc; atoms: number[] }[] {
  if (from === doc) return [{ from: doc, atoms: [...atoms] }];
  const mine = new Set(atoms), seen = new Set<number>(), rest: number[] = [], whole: number[] = [], cut: number[][] = [];
  let groups: RepeatGroup[] | undefined;
  for (const id of atoms) {
    if (seen.has(id)) continue;
    const one = new Set([...doc.fragmentOf(id)].filter((x) => mine.has(x)));
    for (const x of one) seen.add(x);
    const [first, ...others] = structuresLeft(doc, from, [one], selected);
    if (!others.length) { pushAll(first ? rest : whole, first ?? one); continue; }
    // (the two sides of a cut inside a repeat group's brackets stay one: a group is written with every atom it holds, or not at all)
    let parts = [first, ...others];
    for (const g of (groups ??= visibleRepeatGroups(from))) {
      const holds = parts.filter((p) => g.inner.some((x) => p.has(x)));
      if (holds.length < 2) continue;
      const joined = holds[0];
      for (const p of holds.slice(1)) for (const x of p) joined.add(x);
      parts = parts.filter((p) => p === joined || !holds.includes(p));
    }
    pushAll(rest, parts[0]);
    for (const x of parts.slice(1)) cut.push([...x]);
  }
  return [...(rest.length || !whole.length ? [{ from, atoms: rest }] : []), ...(whole.length ? [{ from: doc, atoms: whole }] : []), ...cut.map((x) => ({ from, atoms: x }))];
}

/** The selected things (everything when `sel` is null) as a drawing of their own; `without`, those of them (a frame's members) left out. */
export function extractDrawing(doc: Doc, sel: Selection | null, without?: Pick<Selection, 'captions' | 'arrows' | 'shapes'>): Doc {
  const ids = copiedIds(doc, sel);
  if (without) for (const k of ['captions', 'arrows', 'shapes'] as const) for (const id of without[k]) ids[k].delete(id);
  const out = new Doc();
  out.style = { ...doc.style };
  out.background = doc.background;
  // (a slide's text styles: shape text with no size of its own is in the body text's size there, in the copy's picture too)
  out.textStyles = doc.textStyles;
  const { atoms, bonds } = ids;
  let maxId = 0;
  const seen = (id: number) => { if (id > maxId) maxId = id; };
  out.bulk(() => {
    for (const id of atoms) {
      const a = doc.atoms.get(id);
      if (!a) continue;
      const copy = structuredClone(a);
      if (copy.multi) copy.multi = copy.multi.filter((m) => atoms.has(m));
      // (a variable attachment's ring, copied only with its ring; review F108)
      if (copy.ringOf) { copy.ringOf = copy.ringOf.filter((m) => atoms.has(m)); if (copy.ringOf.length < 3) delete copy.ringOf; }
      // (a turn step's pairing, with the pairs whose atoms are both copied)
      if (copy.turnMorph) { const m = turnMorphFor(copy.turnMorph, (x) => (atoms.has(x) ? x : undefined)); if (m) copy.turnMorph = m; else delete copy.turnMorph; }
      out.addAtom(a.x, a.y, a.z, copy);
      seen(id);
    }
    for (const id of bonds) {
      const b = doc.bonds.get(id);
      if (!b || !out.atoms.has(b.a1) || !out.atoms.has(b.a2)) continue;
      // (a label copied with one of its two bonds: which end of it that one is at, as it reads in the whole drawing)
      const cut = (x: number) => { const a = doc.atoms.get(x)!; return a.label && (doc.adj.get(x) ?? []).some((y) => !bonds.has(y)) ? endOfBond(doc, a, id) : undefined; };
      const beginEnd = cut(b.a1), endEnd = cut(b.a2);
      out.addBond(b.a1, b.a2, b.order, b.display, { ...structuredClone(b), ...(beginEnd ? { beginEnd } : {}), ...(endEnd ? { endEnd } : {}) });
      seen(id);
    }
    // (a label between two bonds runs as it is drawn, without a hydrogen bond it ran by: the other way round CONH is NHCO)
    for (const [id, just] of turnedAsDrawn(doc, out, atoms)) if (labelBridge(out, out.atoms.get(id))) out.updateAtom(id, { just });
    for (const id of ids.captions) {
      const c = doc.captions.get(id);
      if (!c) continue;
      const copy = structuredClone(c);
      if (copy.ph) {
        // a slide's title or text becomes plain text, formatted as it looked on the slide
        copy.runs = applyBase(copy.runs, doc.textStyles?.[copy.ph]);
        delete copy.ph;
        delete copy.boxH;
        delete copy.inBox;
      }
      out.addCaption(copy);
      seen(id);
    }
    for (const id of ids.arrows) {
      const r = doc.arrows.get(id);
      if (!r) continue;
      const copy = structuredClone(r);
      // (a reagent arrow copied without its main arrow stays plain, not a reaction step of its own, as when that arrow is deleted)
      if (r.reagentFor !== undefined && !ids.arrows.has(r.reagentFor)) {
        delete copy.reagentFor;
        if (arrowKind(r) === 'plain' && arrowKind(copy) !== 'plain') copy.kind = 'plain';
      }
      out.addArrow(copy);
      seen(id);
    }
    // (in the drawing's order, not the order they were picked in: a paste numbers them in this
    // order, and an orbital's parts are told apart by their order, coordinators #796)
    // (an orbital part from a file written before orbitals were numbered is numbered here, by the parts it
    // sits with in the whole drawing: once only some of them are copied the order no longer tells, coordinators #1164)
    const usedOrbs: number[] = [];
    for (const x of doc.shapes.values()) if (x.orb?.id !== undefined) usedOrbs.push(x.orb.id);
    const nextOrb = orbitalIdSource(usedOrbs);
    // (each part's number, found once for all the parts of its orbital)
    const numbered = new Map<number, number>();
    const partsOf = orbitalPartsOf(doc);
    for (const id of [...ids.shapes].sort((a, b) => a - b)) {
      const s = doc.shapes.get(id);
      // a placeholder for a picture from ChemDraw has no picture in it to copy
      if (!s || s.picture) continue;
      const copy = structuredClone(s);
      // a ring fill copied without its ring keeps the ring's shape, where the atoms were
      if (copy.kind === 'ring' && copy.ring && !copy.ring.every((a) => atoms.has(a))) {
        copy.poly = copy.ring.every((a) => doc.atoms.has(a)) ? copy.ring.map((a) => { const at = doc.atoms.get(a)!; return { x: at.x, y: at.y }; }) : copy.poly;
        delete copy.ring;
      }
      if (copy.orb && copy.orb.id === undefined) {
        let n = numbered.get(id);
        if (n === undefined) {
          n = nextOrb();
          for (const x of partsOf(id)) numbered.set(x.id, n);
          numbered.set(id, n);
        }
        copy.orb = { ...copy.orb, id: n };
      }
      // (a Newman projection still waiting to be drawn again waits as a copy too)
      const link = copy.newman?.link;
      if (link?.key && !isHeldKey(link.key) && fragmentKey(doc, link.front, link.key) !== link.key) link.key = '';
      // (a plain frame cut without what it is drawn round names nothing that stayed)
      if (sel?.exact && copy.frame) for (const k of ['atoms', 'captions', 'arrows', 'shapes'] as const) copy.frame[k] = copy.frame[k].filter((m) => ids[k].has(m));
      out.addShape(copy);
      seen(id);
    }
    // (copied without the orbitals on it, a molecule has all its bonds drawn)
    sigmaBonds(out);
  });
  out.reserveIds(maxId);
  // (one that its text would now say another molecule for is drawn out; its new atoms have ids the drawing has none of)
  const cut = [...atoms].filter((id) => out.atoms.get(id)?.label && out.degree(id) === 1 && doc.degree(id) > 1);
  const made = new Map<number, number>();
  if (cut.length) { out.reserveIds(doc.idMark - 1); out.bulk(() => { for (const id of cut) {
    // (where the bond it is copied without goes)
    const a = doc.atoms.get(id)!, gone = doc.adj.get(id)!.filter((b) => !out.bonds.has(b)).map((b) => doc.bonds.get(b)!), to = gone.length === 1 ? doc.atoms.get(gone[0].a1 === id ? gone[0].a2 : gone[0].a1) : undefined;
    for (const x of drawOutIfCut(out, id, to && sub(to, a))) if (x !== id) made.set(x, id);
  } }); }
  if (made.size) drawnFrom.set(out, made);
  // ChemDraw objects kept but not shown (bracketed groups, chemical properties) go with the things
  // they name: the CDXML writer points them at what is copied. A copy of part of the drawing takes
  // only those naming something copied (ids stay the same in the copy), or, naming nothing, the ones of a
  // ChemDraw object from PowerPoint that something copied is part of
  const owners = new Set<number>();
  if (sel && doc.kept.some((k) => k.ole !== undefined)) {
    for (const list of [out.atoms, out.captions, out.arrows, out.shapes]) {
      for (const x of list.values()) if (x.ole) owners.add(x.ole.id);
    }
  }
  out.kept = structuredClone(sel ? doc.kept.filter((k) => Object.values(k.refs).some((r) => holdsRef(out, r))
    || (k.ole !== undefined && owners.has(k.ole) && !Object.keys(k.refs).length)) : doc.kept);
  // (the R/S and E/Z labels the chemistry engine worked out for what is copied, as they are now, and
  // whether only highlights are drawn: a picture made from the copy shows what the drawing shows.
  // Ids are the same in the copy)
  carryStereo(out, doc.stereo);
  out.onlyHighlights = doc.onlyHighlights;
  return out;
}

/**
 * Whether a drawing has the thing a kept ChemDraw object's reference names (Doc.kept): "a12" an atom,
 * "b3" a bond, "c3" a caption, "r2" an arrow, "s4" a shape, "frag:a12-a13" the structure named by its
 * atoms, there while any of them is (one ion of a salt hidden or deleted leaves the structure).
 */
export function holdsRef(d: Doc, ref: string): boolean {
  const spans = fragSpans(ref);
  if (spans) return fragAtomsIn(spans, d.atoms, true).length > 0;
  const bare = ref;
  const id = Number(bare.slice(1));
  const m = ({ a: d.atoms, b: d.bonds, c: d.captions, r: d.arrows, s: d.shapes } as Record<string, Map<number, unknown>>)[bare[0]];
  return !!m?.has(id);
}

/**
 * The repeat brackets of a ligand taken (copied, cut) without its metal, those it would have alone (bracketsAlone).
 */
export function ligandBrackets(doc: Doc, atoms: ReadonlySet<number>): number[] {
  if (!keptRepeatGroups(doc).length) return [];
  const alone = withoutAcceptors(doc, atoms)?.doc;
  if (!alone) return [];
  const chain = bracketsAlone(doc, alone);
  return chain.size ? repeatBracketsOf(alone)(atoms).filter((id) => chain.has(id)) : [];
}

/** hydrogensOfHeld for the brackets of a ligand taken without its metal (ligandBrackets). */
export function hydrogensOfLigand(doc: Doc, atoms: ReadonlySet<number>): number[] {
  if (!keptRepeatGroups(doc).length) return [];
  const alone = withoutAcceptors(doc, atoms)?.doc;
  return alone ? hydrogensOfHeld(alone, atoms) : [];
}

/** The chiral flags of ligands taken whole without their metal: what the flag says of the complex it says of each ligand that shows a configuration, which would read as one enantiomer without it. `leftOut`: bonds that count as not there. */
function ligandFlags(doc: Doc, atoms: ReadonlySet<number>, leftOut?: ReadonlySet<number>): number[] {
  const out: number[] = [];
  let shown: Set<number> | undefined;
  for (const [first, flag] of flagOwners(doc)) {
    const frag = doc.fragmentOf(first), seen = new Set<number>();
    for (const at of frag) {
      if (seen.has(at) || !atoms.has(at)) continue;
      // (the part of the structure round this atom that is taken, and whether only bonds to metals leave it)
      let whole = true, marked = (shown ??= configurationShown(doc, atoms)).has(at);
      seen.add(at);
      const next = [at];
      for (let id = next.pop(); id !== undefined; id = next.pop()) for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!, far = b.a1 === id ? b.a2 : b.a1;
        if (!atoms.has(far) || leftOut?.has(bid)) whole &&= isMetalAtom(doc.atoms.get(far));
        else if (!seen.has(far)) { seen.add(far); marked ||= shown.has(far); next.push(far); }
      }
      if (whole && marked) { out.push(flag.id); break; }
    }
  }
  return out;
}

/**
 * The ids of what extractDrawing copies of `sel` (everything when it is null): with what its
 * frames hold, a selected bond's atoms, the bonds between selected atoms, a ring's middle with its
 * atoms, the ring fills of rings copied whole and the repeat brackets of groups copied whole. Cut watches these for changes while it copies
 * (editor/cut-guard.ts). The bonds left out (Selection.leftOut) stay named in it, so a copy made of
 * these ids leaves them out too.
 */
export function copiedIds(doc: Doc, sel: Selection | null): Selection {
  // (a compound object's parts as Delete takes them, a diagram's structures and their linked text
  // too, so a cut copies all it deletes; coordinators #796, from #350)
  // (bonds Shift+clicked out of the selection, which Delete leaves: not copied, coordinators #1158)
  let leftOut = sel?.leftOut;
  // (what Cut takes is worked out already: a plain frame goes without the table or text it is drawn round, which stay in the drawing)
  if (sel) sel = sel.exact ? withCompoundParts(doc, sel) : withFrameMembers(doc, withCompoundParts(doc, sel));
  const atoms = new Set<number>(sel ? sel.atoms : doc.atoms.keys());
  // (nor by a frame round them, which brings all it holds)
  const bonds = new Set<number>(sel ? [...sel.bonds].filter((id) => !leftOut?.has(id)) : doc.bonds.keys());
  // a selected bond brings its atoms, and selected atoms bring the bonds between them
  for (const id of bonds) {
    const b = doc.bonds.get(id);
    if (b) { atoms.add(b.a1); atoms.add(b.a2); }
  }
  // a stereocentre brings the hydrogen it is read by, picked or not (its bond Shift+clicked out too): without it the copy
  // would lose the configuration (as Hide Hydrogens keeps it). So does a repeat group the plain hydrogens inside it: without
  // them it isn't whole, and its brackets would stay behind
  if (sel) {
    const hs = [...new Set([...hydrogensReadBy(doc, atoms, leftOut), ...hydrogensHeldBy(doc, atoms, leftOut)])];
    for (const h of hs) atoms.add(h);
    for (const h of [...hydrogensOfHeld(doc, atoms), ...hydrogensOfLigand(doc, atoms)]) { atoms.add(h); hs.push(h); }
    if (hs.length && leftOut?.size) leftOut = new Set([...leftOut].filter((id) => { const b = doc.bonds.get(id); return !b || !hs.includes(b.a1) && !hs.includes(b.a2); }));
  }
  // a ring's middle comes with its atoms; and with the ring and the metal bonded to it, it comes too
  for (const id of [...atoms]) for (const m of doc.atoms.get(id)?.multi ?? []) atoms.add(m);
  if (sel) for (const id of [...atoms]) for (const c of doc.centresOf.get(id) ?? []) {
    const ca = doc.atoms.get(c);
    if (ca?.multi?.every((m) => atoms.has(m)) && doc.neighbors(c).some((n) => atoms.has(n.id))) atoms.add(c);
  }
  if (sel) for (const b of doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2) && !leftOut?.has(b.id)) bonds.add(b.id);
  // ring fills come along with their rings, picked or not
  const shapes = new Set<number>(sel ? sel.shapes : doc.shapes.keys());
  if (sel) for (const s of doc.shapes.values()) if (s.kind === 'ring' && s.ring?.length && s.ring.every((a) => atoms.has(a))) shapes.add(s.id);
  // so do the repeat brackets of groups copied whole, locked ones too: without them the copy is another
  // compound (CH3-[CH2]4-CH3 would be propane)
  if (sel) for (const id of repeatBracketsOf(doc)(atoms)) shapes.add(id);
  if (sel) for (const id of ligandBrackets(doc, atoms)) shapes.add(id);
  if (sel) for (const id of ligandFlags(doc, atoms, leftOut)) shapes.add(id);
  // and the signs that show its atoms' charges, however far from them they were moved: an atom whose charge is
  // hidden would be a cation with nothing to say so; its lone pairs and radical dots too
  if (sel) for (const id of electronsWith(doc, atoms)) shapes.add(id);
  const captions = new Set<number>(sel ? sel.captions : doc.captions.keys());
  // and the brackets, charge and δ• of a resonance hybrid
  if (sel) { const own = hybridPartsOf(doc, atoms); for (const id of own.captions) captions.add(id); for (const id of own.shapes) shapes.add(id); }
  return { atoms, bonds, captions, arrows: new Set(sel ? sel.arrows : doc.arrows.keys()), shapes, ...(leftOut?.size ? { leftOut } : {}) };
}

/** Whether a frame (an energy diagram or any framed group) is picked: what it holds is what a copy or a saved file takes. */
export const framePicked = (doc: Doc, sel: Selection): boolean => [...sel.shapes].some((id) => doc.shapes.get(id)?.frame);

/**
 * A selection with what its frames hold: an energy diagram (or any framed group) picked by its
 * frame copies as the diagram, not as its invisible frame alone. `shown`: without what is hidden in it, as a SMILES
 * or a molfile of what the person sees leaves it out.
 */
export function withFrameMembers(doc: Doc, sel: Selection, shown = false): Selection {
  if (!framePicked(doc, sel)) return sel;
  const out: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  const todo = [...sel.shapes];
  while (todo.length) {
    const f = doc.shapes.get(todo.pop()!)?.frame;
    if (!f) continue;
    const m = frameMembers(doc, f), drawn = (id: number) => { const c = doc.captions.get(id); return !!c && !isHidden(c) && !figureHeld(doc).hidden.captions.has(id); };
    if (shown) {
      for (const id of m.atoms) if (atomDrawn(doc, id)) out.atoms.add(id);
      for (const id of m.captions) if (drawn(id)) out.captions.add(id);
    }
    for (const k of shown ? ['bonds', 'arrows'] as const : ['atoms', 'bonds', 'captions', 'arrows'] as const) for (const id of m[k]) out[k].add(id);
    for (const id of m.shapes) if (!out.shapes.has(id)) { out.shapes.add(id); todo.push(id); }
  }
  return out;
}

