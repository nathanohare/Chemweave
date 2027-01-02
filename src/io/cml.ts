// Chemical Markup Language (CML), as Chem4Word keeps structures in Word files.
//
// Chem4Word (the free Chemistry Add-in for Word) stores each structure as a custom XML part
// holding a CML document, and shows it in the text through a content control whose tag is the
// part's id (c4w:customXmlPartGuid). Reading the CML lets those structures open here as
// drawings; writing it again after a structure is changed here keeps Chem4Word able to edit it.
//
// Written from the CML schema (xml-cml.org: molecule, atomArray/atom with elementType, x2, y2,
// formalCharge, isotopeNumber; bondArray/bond with atomRefs2, order, bondStereo) and Chem4Word's
// published notes on its use of CML (CML.md in its Apache-licensed repository: the c4w
// namespace, customXmlPartGuid, S/D/T/A bond orders and W/H/S stereo marks). Radicals go as the
// CML schema's spinMultiplicity (1 a singlet, 2 a doublet, 3 a triplet; audit G1-18; a 1 is read back
// as a singlet only on a carbene carbon, see readCml); bond looks CML has no mark
// for (a hollow wedge, a hashed or dashed bond, a dative arrow…) ride in a c4w:display attribute of
// ours, read back only while the bond's stereo mark is still the one written beside it.
//
// Hydrogens and enhanced stereo (audit G1-18). Chem4Word's own CML attributes (its ModelConstants:
// elementType, formalCharge, isotopeNumber, spinMultiplicity, c4w:explicitH and
// c4w:hydrogenPlacement, which only say whether and where hydrogens are shown) have no hydrogen
// count and no stereo groups: Chem4Word works hydrogens out from valence and has no enhanced
// stereo. So the hydrogen count goes as the CML schema's hydrogenCount (xml-cml.org: the total
// number of hydrogens on the atom, drawn ones included), written for every element whose count
// is known and read back as an element label (OH, CH) where it differs from the valence rule; and
// enhanced stereo goes as ChemAxon's mrvStereoGroup (abs, and1, or2; Marvin Documents format, a
// CML dialect), which Chem4Word passes over. Both last until Chem4Word itself saves the structure
// again, as Chem4Word writes only the attributes it knows.

import type { Atom, Bond, Contents } from '../model';
import { drawnHaptoKekule, lineLigands, metalLigandAtoms, saysOwnCharge, type HaptoKekule } from '../chem/hapto-kekule';
import { Doc, isMetalAtom, outsideValence, oxideBond, PARTIAL } from '../model';
import { toMolfile } from '../chem/molfile';
import { drawnDepthWedges, drawnHand, keepShapeWedges } from '../chem/ring-views';
import { AROMATIC_CHALCOGENS, elementNumber, givesPairToMetal, hasImplicitH, implicitHydrogens, isMetal, maxValence, metalBondRoom, saturatedOnium, spinOneIsSinglet, statedH, SYMBOLS } from '../chem/elements';
import { hLabel, labelHydrogens, labelWithoutCharge, radicalElectrons, ruleHydrogens, statedHLabel } from '../chem/hydrogen-count';
import { isMetalIonBeside } from '../chem/labels';
import { bytesHash, xml } from './ooxml';
import { descendants, parseNoDoctype } from './xml';
import { labelJoinAt } from '../chem/labels';
import { endsInText } from './label-turn';
import { ionCharge, ionOfOneMass } from '../chem/species';
import { cutTo } from '../text/space-runs';
import { bringNear, MAX_PLACE, soundLengths, soundNumbers, type PlaceIn } from './far-places';

export const CML_NS = 'http://www.xml-cml.org/schema';
export const C4W_NS = 'http://www.chem4word.com/cml';
/** Chem4Word's usual bond length, in its CML coordinates. */
const C4W_BOND = 20;

/** Elements in any namespace by local name, below `el`. */
function all(el: Element | Document, name: string): Element[] {
  // (a plain walk: a live DOM collection is slow on a large structure in some XML engines)
  const root = 'documentElement' in el ? el.documentElement : el;
  if (!root) return [];
  const out = descendants(root).filter((e) => e.localName === name);
  return el !== root && root.localName === name ? [root, ...out] : out;
}

/** An element's child elements, by a plain walk (a live children collection is quadratic to read in some XML engines). */
function kids(el: Element): Element[] {
  const out: Element[] = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) out.push(c);
  return out;
}

function parse(text: string): Element | null {
  try {
    // (its DOCTYPE taken out first, and entities it declares refused, as for other XML files read;
    // nested deeper than the parts of an Office file may be, refused before it is parsed)
    const doc = parseNoDoctype(text);
    if (doc.getElementsByTagName('parsererror').length) return null;
    return doc.documentElement;
  } catch {
    return null;
  }
}

/** Whether a custom XML part's root is a CML document. */
export function isCml(root: Element | null | undefined): boolean {
  return !!root && root.namespaceURI === CML_NS;
}

/** The structure's id in a Chem4Word CML document (c4w:customXmlPartGuid), or ''. */
export function cmlGuid(text: string): string {
  const root = parse(text);
  if (!isCml(root)) return '';
  const g = all(root!, 'customXmlPartGuid')[0];
  return g?.textContent?.trim() ?? '';
}

/** The molecule element an element is inside (the nearest), or null. */
function moleculeOf(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.localName === 'molecule') return p;
  return null;
}

const ORDERS: Record<string, number> = { S: 1, D: 2, T: 3, A: 1.5, partial01: PARTIAL, partial12: 1.5, partial23: 2, hbond: PARTIAL, other: PARTIAL };

/**
 * A bond's stereo mark as Chem4Word writes it (W, H, S, Thick), from its bondStereo's text; or as a
 * dictRef, cml:W or cml:H as the CML schema has it, or cml:S as Chem4Word does; or from MDL convention values as Marvin and
 * other programs write them (BIOVIA CTfile Formats, bond stereo: 1 wedge, 6 hash, 4 either on a
 * single bond, 3 a crossed, either, double bond). For both readers, readCml and readCmlFile (chem-formats.ts).
 */
export function stereoMark(st: Element | undefined, order: number): string {
  const text = st?.textContent?.trim() ?? '';
  const single = order === 1 || order === 1.5;
  // (text that is no mark, "C", or a wedge on a double bond says nothing: the attributes may)
  if (!st || (single ? /^(?:[WHS]|Thick)$/ : /^(?:S|Thick)$/).test(text)) return text;
  // (W with no prefix too, and as the convention)
  const ref = /^(?:cml:)?([WHS])$/.exec(st.getAttribute('dictRef')?.trim() || st.getAttribute('convention')?.trim() || '')?.[1];
  // (S is Chem4Word's mark on a bond of any order, as in the text)
  if (ref === 'S' || (ref && single)) return ref;
  if (st.getAttribute('convention') !== 'MDL') return '';
  const v = st.getAttribute('conventionValue')?.trim();
  if (single) return v === '1' ? 'W' : v === '6' ? 'H' : v === '4' ? 'S' : '';
  return order === 2 && v === '3' ? 'S' : '';
}

/** A CML bond order as the number it is read as (S, D, T, A, partial01, hbond, or a number; 1 when it is none of them). */
function orderValue(o: string): number {
  return ORDERS[o] ?? (Number.isFinite(Number(o)) && Number(o) > 0 ? Math.min(4, Number(o)) : 1);
}

/**
 * The most characters of an atom's label read from a CML or Marvin file (an elementType that isn't
 * an element, a label or alias, a group's title; a long condensed label is about 30): cut, as a damaged or hostile file can make it any length, and a label's layout takes time for each
 * character. readCml and readCmlFile (chem-formats.ts) both cut with cmlLabel;
 * opening a file says how many labels were cut (queryNotes).
 */
export const MAX_CML_LABEL = 200;

/** A label read from a CML or Marvin file, cut to MAX_CML_LABEL characters. */
export const cmlLabel = (s: string): string => cutTo(s, MAX_CML_LABEL);

/**
 * The atoms and bonds of a CML document, at its own coordinates (y down, as Chem4Word keeps
 * them); null when it has none. Atoms that are a group (Chem4Word's functional groups: OMe, Ph,
 * CO2Et) keep their name as the label.
 */

export function readCml(text: string): Contents | null {
  const root = parse(text);
  return root && isCml(root) ? readRoot(root) : null;
}

/** What readRoot tells beside the drawing: each atom and bond element's id, and the plain bonds of a chair or boat with the wedges its shape shows, noted beside them or written by an earlier version (writeCml), by bond id; and each atom's depth (and 3-D place) noted the same way. */
interface ReadNotes { ids: Map<Element, number>; wedges: Map<number, { display: 'wedge' | 'hashWedge'; a1: number }>; places?: Map<number, Placed> }
/** An atom's depth noted in the file, and, for one turned in 3-D, its place there. */
type Placed = Pick<Atom, 'depth' | 'xyz' | 'nudge'>;

/** readCml's reading of a parsed document. */
function readRoot(root: Element, notes: ReadNotes = { ids: new Map(), wedges: new Map() }): Contents | null {
  const { ids, wedges } = notes;
  const places = notes.places ?? new Map<number, Placed>();
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  // atom ids are looked up in the bond's own molecule: two molecules can both have an a1. Each
  // molecule knows the atoms in it and in the molecules inside it, its own first whichever comes
  // first in the file (an inner molecule's a1 never hides or takes the place of its own a1); an id
  // two of those inner molecules share (-1) is no atom, so a bond never reaches another molecule's atom.
  const top = new Map<string, number>();
  const idsIn = new Map<Element, Map<string, number>>();
  const ownIds = new Map<Map<string, number>, Set<string>>();
  const register = (map: Map<string, number>, key: string, id: number, own: boolean) => {
    let mine = ownIds.get(map);
    if (!mine) ownIds.set(map, mine = new Set());
    if (mine.has(key)) return;
    const was = map.get(key);
    if (own) { map.set(key, id); mine.add(key); }
    else if (was === undefined) map.set(key, id);
    else if (was !== id) map.set(key, -1);
  };
  let next = 1;
  const hTotal = new Map<number, number>();
  const ownMark = new Set<number>();
  const singletMark = new Set<number>();
  // (the molecules and elements with an atom with no spinMultiplicity: such a file gives it only where it means something)
  // (keyed by molecule and element: an unmarked carbon beside a marked one says the file marks only
  // what it means; an unmarked oxygen says nothing about the carbons)
  const spinless = new Set<string>();
  const molKey = new Map<Element | null, number>();
  const keyOf = (m: Element | null, z: number) => { if (!molKey.has(m)) molKey.set(m, molKey.size); return `${molKey.get(m)}:${z}`; };
  const molOf = new Map<number, Element | null>();
  for (const a of all(root, 'atom')) {
    // An atom without 2D coordinates can't be put anywhere (not at 0,0: Number(null) is 0; review
    // F554), and leaving it out would lose it from Word when the structure is saved again here, as
    // its CML is then written afresh from what was read. So the structure isn't read: Word keeps
    // Chem4Word's picture of it and its CML as they are.
    const xa = a.getAttribute('x2'), ya = a.getAttribute('y2');
    if (xa === null || ya === null || !xa.trim() || !ya.trim()) return null;
    const x = Number(xa), y = Number(ya);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const type = a.getAttribute('elementType') ?? 'C';
    const z = elementNumber(type);
    const id = next++;
    ids.set(a, id);
    const key = a.getAttribute('id') ?? `#${id}`;
    const mol = moleculeOf(a);
    if (!mol) register(top, key, id, true);
    for (let m = mol, own = true; m; m = moleculeOf(m), own = false) {
      if (!idsIn.has(m)) idsIn.set(m, new Map());
      register(idsIn.get(m)!, key, id, own);
    }
    atoms.push({
      // (an elementType that isn't an element is shown as the atom's label: cut to MAX_CML_LABEL characters, as a damaged
      // or hostile file can make it any length, and a label's layout takes time for each character)
      id, x, y, z: z ?? 6, label: z === undefined ? saidLabel(a, type) ?? cmlLabel(type) : null,
      charge: Math.round(Number(a.getAttribute('formalCharge') ?? 0)) || 0,
      isotope: Math.round(Number(a.getAttribute('isotopeNumber') ?? 0)) || (type === 'D' ? 2 : type === 'T' ? 3 : 0),
      just: 'auto',
      ...(SPIN_IN[a.getAttribute('spinMultiplicity') ?? ''] ? { radical: SPIN_IN[a.getAttribute('spinMultiplicity')!] } : {}),
      // (Marvin's radical="divalent1", written beside a singlet's spinMultiplicity: a singlet on any atom)
      ...(a.getAttribute('radical')?.trim() === 'divalent1' ? { radical: 'singlet' as const } : {}),
      ...(enhIn(a.getAttribute('mrvStereoGroup')) ? { enhStereo: enhIn(a.getAttribute('mrvStereoGroup'))! } : {}),
    });
    const dz = a.getAttributeNS(C4W_NS, 'depth') ?? a.getAttribute('c4w:depth');
    if (dz?.trim() && Number.isFinite(Number(dz))) {
      const at = (a.getAttributeNS(C4W_NS, 'xyz') ?? a.getAttribute('c4w:xyz') ?? '').trim().split(/\s+/).map(Number);
      // (how far along the page it is drawn from there, for a bond between labels to show: Atom.nudge)
      const by = (a.getAttributeNS(C4W_NS, 'nudge') ?? a.getAttribute('c4w:nudge') ?? '').trim().split(/\s+/).map(Number);
      places.set(id, { depth: Number(dz), ...(at.length === 3 && at.every(Number.isFinite) ? { xyz: at as [number, number, number] } : {}), ...(by.length === 2 && by.every((v) => Math.abs(v) <= MAX_PLACE) ? { nudge: { dx: by[0], dy: by[1] } } : {}) });
    }
    const hc = parseInt(a.getAttribute('hydrogenCount') ?? '', 10);
    if (z !== undefined && hc >= 0) hTotal.set(id, hc);
    if (z === 6 && hc >= 0 && a.hasAttribute('mrvValence')) ownMark.add(id);
    if (a.getAttribute('spinMultiplicity')?.trim() === '1') { singletMark.add(id); molOf.set(id, mol); }
    // (a heavy atom with neither mark, in this molecule: the file gives spin only where it means
    // something; a hydrogen atom left plain says nothing)
    else if (!a.hasAttribute('spinMultiplicity') && !a.hasAttribute('radical') && z !== undefined && z !== 1) spinless.add(keyOf(mol, z));
  }
  if (!atoms.length) return null;
  for (const b of all(root, 'bond')) {
    const [r1, r2] = (b.getAttribute('atomRefs2') ?? '').trim().split(/\s+/);
    const look = (ref: string) => {
      const mol = moleculeOf(b);
      const got = mol ? idsIn.get(mol)?.get(ref) : top.get(ref);
      return got === undefined || got < 0 ? undefined : got;
    };
    const a1 = look(r1), a2 = look(r2);
    if (a1 === undefined || a2 === undefined || a1 === a2) continue;
    const o = cmlOrder(b);
    const order = orderValue(o);
    const stereo = stereoMark(all(b, 'bondStereo')[0], order);
    let display: Bond['display'] = stereo === 'W' ? 'wedge' : stereo === 'H' ? 'hashWedge' : stereo === 'S' ? 'wavy' : stereo === 'Thick' ? 'bold' : order === PARTIAL ? 'dash' : 'solid';
    // our own look for it, while its stereo mark is still the one written beside it
    const own = b.getAttributeNS(C4W_NS, 'display') ?? b.getAttribute('c4w:display');
    // (a chair's plain bond with the wedge its shape shows noted beside it, writeCml: plain here, where
    // the shape still shows it, shapeWedgesRead)
    const noted = shapeMark(b);
    if (own === 'solid' && !stereo && noted && order === 1) wedges.set(next, { display: noted === 'W' ? 'wedge' : 'hashWedge', a1 });
    else if (own && (DISPLAYS as readonly string[]).includes(own) && (STEREO_OUT[own as Bond['display']] ?? '') === stereo) display = own as Bond['display'];
    // (the same as an earlier version wrote it, as a wedge Chem4Word draws)
    else if (own === 'solid' && (stereo === 'W' || stereo === 'H') && order === 1) { wedges.set(next, { display: display as 'wedge' | 'hashWedge', a1 }); display = 'solid'; }
    ids.set(b, next);
    const unsaid = (b.getAttributeNS(C4W_NS, 'faceGuessed') ?? b.getAttribute('c4w:faceGuessed')) === 'true';
    const meets = (['beginAttach', 'endAttach'] as const).flatMap((k) => { const at = Number(b.getAttributeNS(C4W_NS, k) ?? b.getAttribute(`c4w:${k}`)); return Number.isInteger(at) && at > 0 && at < MAX_CML_LABEL ? [[k, at]] : []; });
    bonds.push({ id: next++, a1, a2, order, display, dpos: 'auto', ...(unsaid ? { faceGuessed: true } : {}), ...Object.fromEntries(meets) });
  }
  // an element with the hydrogens the file states, where the valence rule gives another number, is labelled with them (OH, CH)
  const stats = bondStats(atoms, bonds);
  const byId = new Map(atoms.map((a) => [a.id, a]));
  // spinMultiplicity 1 is every ordinary atom's too, so it is read as a singlet only on a neutral
  // carbon whose bonds and stated hydrogens together use exactly two valences (a carbene, :CH2),
  // or three where its bonds are aromatic (an N-heterocyclic carbene drawn with aromatic bonds)
  for (const id of singletMark) {
    const a = byId.get(id)!, n = hTotal.get(id);
    const { sum, drawn, aromatic, own } = stats.get(id) ?? NO_BONDS;
    // (hydrogenCount counts drawn hydrogens too, whose bonds are in sum already)
    const used = sum + (n ?? drawn) - drawn, ownUsed = own + (n ?? drawn) - drawn;
    if (a.charge || a.radical || a.label) continue;
    // (a file that gives spinMultiplicity on some atoms only marks its singlets: hydrogens it doesn't
    // state, as Chem4Word re-saves a carbene, are then worked out for the singlet, where its bonds
    // alone leave the singlet's valence; outside review of #1078)
    const some = spinless.has(keyOf(molOf.get(id) ?? null, a.z));
    // (an N-heterocyclic carbene's aromatic carbon: no hydrogen left over, or none stated where the
    // file marks only what it means and the carbon sits between two N, O or S atoms, as an NHC's
    // does, so a marked benzene CH is not one; review of the #1078 fixes)
    const noH = n === drawn || (some && n === undefined && (stats.get(id)?.hetero ?? 0) >= 2);
    if ((some || n !== undefined) && (spinOneIsSinglet(a.z, used, some ? ownUsed : used, some, n !== undefined) || (a.z === 6 && aromatic && noH && Math.abs(used - 3) < 1e-6))) a.radical = 'singlet';
  }
  for (const [id, n] of hTotal) {
    const a = byId.get(id)!;
    const { sum, drawn } = stats.get(id) ?? NO_BONDS;
    // (and a charge beside a metal ligand's own, ownCharges, with the hydrogens it has)
    const label = statedHLabel(a.z, n - drawn, sum, a.charge, a.radical) ?? (ownMark.has(id) && a.charge && n >= drawn ? hLabel(a.z, n - drawn) : null);
    if (label) a.label = label;
  }
  // (an atom extremely far off is brought closer, as opening the file does: sceneToDoc. Half as far as may be when the
  // structure is then sized to the drawing it is pasted in, at up to 30 points a bond)
  const at = atoms.map((a): PlaceIn => [a, 'x', 'y']);
  soundNumbers(at);
  const long = soundLengths(bonds.map((b) => { const p = byId.get(b.a1)!, q = byId.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); }).filter((l) => l > 1e-6));
  bringNear(at, (MAX_PLACE * (long.length ? long[long.length >> 1] : 30)) / 60);
  const c: Contents = { atoms, bonds, captions: [], arrows: [], shapes: [] };
  if (wedges.size) shapeWedgesRead(c, wedges, places);
  return c;
}

/**
 * A structure as a drawing of its own, for reading its rings' shapes: at its own bond length, the
 * middle of its bonds', as a chair was drawn (a Word drawing's contents carry no style, and the
 * default's tolerances would misread one drawn larger).
 */
function shapeDoc(c: Contents): Doc {
  const d = new Doc();
  d.restoreContents(c);
  const ls = soundLengths(c.bonds.map((b) => { const p = d.atoms.get(b.a1), q = d.atoms.get(b.a2); return p && q ? Math.hypot(p.x - q.x, p.y - q.y) / (p.s ?? 1) : 0; }).filter((l) => l > 0));
  if (ls.length) d.style = { ...d.style, bondLength: ls[ls.length >> 1] };
  return d;
}

/**
 * The plain bonds of a ring drawn in perspective whose wedges are noted or written in the file
 * (`wedges`) stay plain only where the ring still shows the same configuration: by the depths noted
 * for its atoms (`places`), or else by its shape on the page, with the depths the wedges show where a
 * chair reads as its mirror image. Others (the structure changed in another program, or a fused ring
 * saved by an earlier version, which noted no depths) are drawn as the file's wedges, so the
 * configuration isn't lost (keepShapeWedges, as CDXML files are read).
 */
function shapeWedgesRead(c: Contents, wedges: Map<number, { display: 'wedge' | 'hashWedge'; a1: number }>, places: ReadonlyMap<number, Placed>): void {
  let left: typeof wedges = wedges;
  const d = shapeDoc(c);
  if (places.size) {
    // (each structure once, by any of its atoms)
    const home = new Map<number, Set<number>>();
    for (const [id] of wedges) { const a = d.bonds.get(id)!.a1; if (!home.has(a)) { const f = d.fragmentOf(a); for (const x of f) home.set(x, f); } }
    for (const id of home.keys()) { const p = places.get(id); if (p) Object.assign(d.atoms.get(id)!, p); }
    // (each structure whose depths no longer show its wedges is read again without them)
    const e = shapeDoc(d.contents());
    e.bulk(() => keepShapeWedges(e, wedges));
    const lost = new Set([...wedges.keys()].filter((id) => e.bonds.get(id)!.display !== 'solid').map((id) => home.get(d.bonds.get(id)!.a1)!));
    left = new Map([...wedges].filter(([id]) => lost.has(home.get(d.bonds.get(id)!.a1)!)));
    for (const [id, f] of home) {
      const a = d.atoms.get(id)!;
      if (lost.has(f)) { delete a.depth; delete a.xyz; delete a.nudge; }
      // (a chair with no depths noted, beside a structure with them, has the ones its wedges show)
      else { const z = e.atoms.get(id)!.depth; if (z !== undefined) a.depth = z; }
    }
  }
  if (left.size) d.bulk(() => keepShapeWedges(d, left));
  for (const a of c.atoms) { const p = d.atoms.get(a.id); if (p?.depth !== undefined) a.depth = p.depth; if (p?.xyz) a.xyz = p.xyz; if (p?.nudge) a.nudge = p.nudge; }
  for (const b of c.bonds) { const w = d.bonds.get(b.id); if (w && wedges.has(b.id)) { b.display = w.display; b.a1 = w.a1; b.a2 = w.a2; } }
}

/** The ligands drawn with a line from a metal to each of their atoms, as Doc.valenceSum counts them (chem/hapto-kekule.ts); null when there is none. */
function lineKekule(atoms: Atom[], bonds: Bond[]): HaptoKekule | null {
  const metals = new Set(atoms.filter((a) => isMetalAtom(a)).map((a) => a.id));
  if (!metals.size || bonds.filter((b) => metals.has(b.a1) || metals.has(b.a2)).length < 3) return null;
  const here = new Set(atoms.filter((a) => !a.multi).map((a) => a.id));
  return drawnHaptoKekule(shapeDoc({ captions: [], arrows: [], shapes: [], atoms: atoms.filter((a) => here.has(a.id)), bonds: bonds.filter((b) => here.has(b.a1) && here.has(b.a2)) }));
}

interface BondStat { sum: number; drawn: number; aromatic: boolean; /** Its N, O and S neighbours by aromatic bonds: two for an N-heterocyclic carbene's carbon. */ hetero: number; /** The bonds that count for a singlet: double bonds to metals (a Fischer carbene's) left out, single ones kept. */ own: number }
const NO_BONDS: BondStat = { sum: 0, drawn: 0, aromatic: false, hetero: 0, own: 0 };

/**
 * Each atom's bond orders that count toward its valence, its hydrogen atoms drawn, and whether it
 * has an aromatic bond, in one pass over the bonds. Counted as the drawing counts them
 * (Doc.valenceSum): not dative, hydrogen, ionic or partial bonds, and bonds to metals only as far
 * as the atom's next normal valence has room (PMe3 on a metal has no P–H, a bridging Cl no H);
 * the lines from a metal to each atom of a ring or an allyl take none.
 */
function bondStats(atoms: Atom[], bonds: Bond[]): Map<number, BondStat> {
  let around: Map<number, Bond[]> | undefined;
  const bondsAt = (id: number) => {
    if (!around) { around = new Map(); for (const b of bonds) for (const i of [b.a1, b.a2]) { const l = around.get(i); if (l) l.push(b); else around.set(i, [b]); } }
    return around.get(id) ?? [];
  };
  const at = new Map(atoms.map((a) => [a.id, a]));
  const lines = lineKekule(atoms, bonds);
  const acc = new Map<number, { own: number; toMetal: number; metalOne: number; drawn: number; aromatic: boolean; hetero: number; arom: number }>();
  const get = (id: number) => { let s = acc.get(id); if (!s) acc.set(id, s = { own: 0, toMetal: 0, metalOne: 0, drawn: 0, aromatic: false, hetero: 0, arom: 0 }); return s; };
  for (const b of bonds) {
    // (the O of an N-oxide drawn N→O is complete, as Doc.valenceSum counts it)
    if (b.display === 'dative' && oxideBond(b, (id) => at.get(id), bondsAt)) get(b.a2).own += 2;
    for (const [id, otherId] of [[b.a1, b.a2], [b.a2, b.a1]]) {
      const s = get(id), other = at.get(otherId);
      if (b.order === 1.5) { s.aromatic = true; if (other?.z === 7 || other?.z === 8 || other?.z === 16) s.hetero++; }
      // (a hydrogen or ionic bond to a drawn H isn't that atom's H: only bonds that count do)
      if (outsideValence(b) || lines?.spokes.has(b.id)) continue;
      if (other?.z === 1 && !other.label) s.drawn++;
      const order = lines?.kekule.get(b.id) ?? b.order;
      if (isMetalAtom(other)) { s.toMetal += order; if (order < 2) s.metalOne += order; }
      else { s.own += order; if (b.order === 1.5) s.arom++; }
    }
  }
  // (each atom's bonds that count, for an ylide's carbanion next to its onium: chem/elements.ts, givesPairToMetal)
  const counted = new Map<number, { other: Atom | undefined; order: number }[]>();
  for (const b of bonds) {
    if (outsideValence(b)) continue;
    for (const [id, otherId] of [[b.a1, b.a2], [b.a2, b.a1]]) counted.set(id, [...(counted.get(id) ?? []), { other: at.get(otherId), order: b.order }]);
  }
  const nextToOnium = (id: number) => (counted.get(id) ?? []).some(({ other: n }) => {
    if (!n || n.label || isMetalAtom(n)) return false;
    const bs = counted.get(n.id) ?? [];
    return saturatedOnium(n.z, n.charge, bs.map((b) => b.order), bs.some((b) => isMetalAtom(b.other)));
  });
  const out = new Map<number, BondStat>();
  for (const [id, s] of acc) {
    const a = at.get(id);
    let toMetal = s.toMetal;
    if (lines?.anions.has(id)) s.own += 1;
    // (an uncharged O, S, Se or Te between two aromatic bonds gives a lone pair: they count as single, as Doc.valenceSum counts them)
    if (a && s.arom === 2 && !a.label && !a.charge && AROMATIC_CHALCOGENS.has(a.z)) s.own -= 1;
    if (toMetal && a && !a.label && !isMetalAtom(a)) {
      const room = metalBondRoom(a.z, s.own, a.charge, radicalElectrons(a.radical));
      if (room !== undefined) toMetal = Math.min(toMetal, room);
      if (a.charge < 0 && givesPairToMetal(a.z, a.charge, (counted.get(id) ?? []).filter((b) => isMetalAtom(b.other)).map((b) => b.order), nextToOnium(id))) toMetal = 0;
    }
    out.set(id, { sum: s.own + toMetal, drawn: s.drawn, aromatic: s.aromatic, hetero: s.hetero, own: s.own + s.metalOne });
  }
  return out;
}

/** Enhanced stereo from ChemAxon's mrvStereoGroup (abs, and1, or2). */
function enhIn(v: string | null): Atom['enhStereo'] | undefined {
  const m = /^(abs|and|or)(\d*)$/i.exec(v?.trim() ?? '');
  if (!m) return undefined;
  return m[1].toLowerCase() === 'abs' ? { type: 'abs' } : { type: m[1].toLowerCase() as 'and' | 'or', group: parseInt(m[2], 10) || 1 };
}

/** An atom's enhanced stereo as mrvStereoGroup has it, or '' for none. */
const enhOut = (e: Atom['enhStereo']): string => (!e ? '' : e.type === 'abs' ? 'abs' : `${e.type}${e.group ?? 1}`);

/** The hydrogens on an atom for CML's hydrogenCount (drawn ones included), or null when not known: a group label, or a count that depends on an aromatic ring. */
function hydrogenCount(a: Atom, stats: Map<number, BondStat>): number | null {
  if (a.z === 1 || cmlElementType(a) !== SYMBOLS[a.z]) return null;
  const { sum, drawn, aromatic } = stats.get(a.id) ?? NO_BONDS;
  // (a lead or aluminum label with its hydrogens, PbH3 or a bare bonded Pb: its count, where the
  // reader gives the same label back (statedHLabel); left out, the engine gave the atom its own
  // hydrogens; review of the #1300 fix)
  // (spelled either way, H3Pb as PbH3, and not a ChemDraw file's label with no count of its own, whose
  // hydrogens are the rule's, as the molfile writer's shownValence has them; outside review of PR #1232)
  if (!hasImplicitH(a.z)) {
    const label = a.label && !(a.fileLabel && a.hByRule) ? labelWithoutCharge(a.label, a.z) : null;
    const shown = label === null ? null : labelHydrogens(label, a.z);
    return shown !== null && statedHLabel(a.z, shown, sum, a.charge, a.radical) !== null ? shown + drawn : null;
  }
  const label = a.label && labelWithoutCharge(a.label, a.z);
  // (an aromatic atom's count depends on its ring, except a singlet carbene's, which has none beside its bonds)
  const rule = aromatic && a.radical !== 'singlet' ? null : ruleHydrogens(a.z, sum, a.charge, a.radical);
  // a label's count, as it shows: a bonded label that shows another number than the rule (a methyl N
  // labelled "N") means that atom with those hydrogens, as the .cml file and this program's molfile
  // say too (maintainer, 2026-11-23; it was left out before, review F1b-R12)
  // (a label read from a file whose hydrogens the file left to the rule, N with no NumHydrogens, has
  // the rule's: as this program's molfile says, shownValence)
  // (an aromatic carbon labelled C has its ring's count, as an unlabelled one has and as the molfile
  // writer gives it: the label shows no hydrogens of its own there)
  const n = label && !(a.fileLabel && a.hByRule) && !(aromatic && a.z === 6 && label === 'C') ? labelHydrogens(label, a.z) : rule;
  return n === null ? null : n + drawn;
}

/** Bonds' median length as drawn, whatever size their atoms are (for scaling between this app's points and Chem4Word's units). */
function medianBond(c: Contents): number {
  const at = new Map(c.atoms.map((a) => [a.id, a]));
  const lens = c.bonds.map((b) => { const p = at.get(b.a1), q = at.get(b.a2); return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0; }).filter((l) => l > 0).sort((a, b) => a - b);
  return lens.length ? lens[Math.floor(lens.length / 2)] : 0;
}

// (Chem4Word's orders stop at T: it reads an order of 4 as no order it knows and draws it as a
// single line (Chem4Word Version3 source, Chem4Word.Model Bond.OrderToOrderValue and the OoXml
// renderer's BondLinePositioner). So a quadruple bond goes out as T, which Chem4Word draws as a
// triple bond, with its true order in c4w:order="4", which this reader takes back.)
const ORDER_OUT: [number, string][] = [[PARTIAL, 'partial01'], [1, 'S'], [1.5, 'A'], [2, 'D'], [3, 'T'], [4, '4']];
/** A bond's CML order: S, D, T, A, 4 or partial01; another order (2.5) as the nearest whole one. */
function orderOut(order: number): string {
  return ORDER_OUT.find(([v]) => Math.abs(v - order) < 1e-6)?.[1] ?? ORDER_OUT.find(([v]) => v === Math.max(1, Math.min(4, Math.round(order))))![1];
}
/**
 * A bond element's order: its order attribute (S if none), or 4 where c4w:order says so beside a T, and S where it says so
 * beside a partial01 (a metal's line to one atom of a ring, ligandLines).
 */
function cmlOrder(b: Element): string {
  const o = b.getAttribute('order') ?? 'S';
  const own = b.getAttributeNS(C4W_NS, 'order') ?? b.getAttribute('c4w:order');
  return own === '4' && (o === 'T' || o === '3') ? '4' : own === 'S' && o === 'partial01' ? 'S' : o;
}
/** What a Word file with a hapto complex or a variable attachment in a Chem4Word structure is said to lose. */
export const C4W_MULTICENTER_NOTE = 'Chem4Word has no bond to several atoms at once: hapto (η) and variable attachment bonds are left out of Chem4Word structures, a complex of Cp, allyl or another ligand bound by an odd number of atoms written as ions (Cp⁻, Fe²⁺) instead.';
/** The note for a Word file whose Chem4Word structures have quadruple bonds. */
export const C4W_QUADRUPLE_NOTE = 'Chem4Word has no quadruple bond: it shows the quadruple bonds of Chem4Word structures as triple bonds (they stay quadruple when the file is opened here again).';
/** A CML bond's order as the number it is read as, for File ▸ Open of a CML file (cmlMolecule in chem-formats.ts): 0.5 for a partial bond, 4 for a quadruple one. */
export const cmlBondOrder = (b: Element): number => orderValue(cmlOrder(b));
const STEREO_OUT: Partial<Record<Bond['display'], string>> = { wedge: 'W', hashWedge: 'H', wavy: 'S', bold: 'Thick', hollowWedge: 'W', wavyWedge: 'S' };
/**
 * What a CML bond says of its look beside its stereo mark, for File ▸ Open of a CML file (cmlMolecule
 * in chem-formats.ts), as readRoot reads it: Chem4Word's thick bond, a partial bond's dashes, the look written in c4w:display
 * while the stereo mark is still the one written beside it (a wedge, a wavy or a plain bond needs
 * none), and a group placed on a chair with no face given (Bond.faceGuessed).
 */
export function c4wBondLook(b: Element, order: number): { display?: Bond['display']; faceGuessed?: true } {
  const stereo = stereoMark(all(b, 'bondStereo')[0], order);
  const own = b.getAttributeNS(C4W_NS, 'display') ?? b.getAttribute('c4w:display');
  const says = own && own !== 'solid' && (DISPLAYS as readonly string[]).includes(own) && (STEREO_OUT[own as Bond['display']] ?? '') === stereo ? own as Bond['display'] : stereo === 'Thick' ? 'bold' : order === PARTIAL && !stereo && own !== 'solid' ? 'dash' : undefined;
  const guessed = (b.getAttributeNS(C4W_NS, 'faceGuessed') ?? b.getAttribute('c4w:faceGuessed')) === 'true';
  return { ...(says ? { display: says } : {}), ...(guessed ? { faceGuessed: true } : {}) };
}
/** The look a bond's CML stereo mark (or, for a partial bond, its order) says: one written with another has a c4w:display. */
const plainLook = (b: Bond): string => {
  const stereo = STEREO_OUT[b.display];
  return stereo ? ({ W: 'wedge', H: 'hashWedge', S: 'wavy', Thick: 'bold' } as Record<string, string>)[stereo] : b.order === PARTIAL ? 'dash' : 'solid';
};
/** Chem4Word looks (c4w:display) that make another bond in the kept-name signature: a dative (with its direction), hydrogen, ionic or dashed bond. */
const SIG_KINDS = ['dative', 'hydrogen', 'ionic', 'dash'] as const;
/** Bond looks this program draws (the ones a c4w:display attribute can name). */
const DISPLAYS = ['solid', 'wedge', 'hashWedge', 'hash', 'bold', 'dash', 'wavy', 'dative', 'hollowWedge', 'wavyWedge', 'hydrogen', 'ionic'] as const satisfies readonly Bond['display'][];
/** The CML schema's spinMultiplicity for a radical, and back (1, a singlet, is also every ordinary atom's: read only on a carbene carbon, see readCml). */
const SPIN_OUT: Record<NonNullable<Atom['radical']>, string> = { singlet: '1', doublet: '2', triplet: '3' };
const SPIN_IN: Record<string, Atom['radical']> = { '2': 'doublet', '3': 'triplet' };


/**
 * What a group whose name is an element's symbol too is written as (Ac is actinium to any reader of
 * CML, Pr praseodymium): its formula, or R, the schema's type for a group, for Ar, which is any aryl.
 * Another symbol typed on an atom (Cl on a carbon) is read as that element here, and goes out as it.
 */
const SYMBOL_GROUPS: ReadonlyMap<string, string> = new Map([['Ac', 'COCH3'], ['Pr', 'CH2CH2CH3'], ['Ts', 'SO2C6H4CH3'], ['Np', 'C10H7'], ['Ar', 'R']]);
const groupType = (label: string): string => SYMBOL_GROUPS.get(label) ?? label;
/** A group's type in a kept-name signature: Ar and R are both written as R, and argon is Ar. */
const sigType = (type: string, label: string | undefined): string => (type === 'R' && label === 'Ar' ? 'R:Ar' : type);
/** The label an atom element says it has beside its elementType (c4w:label), where the two are the same group (groupType); or undefined. */
export function saidLabel(a: Element, type: string): string | undefined {
  const own = (a.getAttributeNS(C4W_NS, 'label') ?? a.getAttribute('c4w:label'))?.trim();
  return own && own !== type && elementNumber(own) !== undefined && groupType(own) === type ? own : undefined;
}

/**
 * An atom's CML elementType: its element, unless its label names a group (Ph, OMe, C6H5, N3; a
 * label that is just the element with hydrogens, NH2 or OH, with or without its charge, is the
 * element). An atom of no element (an attachment point, a generic atom) is its label, or R, the
 * CML schema's type for a group the structure is joined to: never a carbon.
 */
function cmlElementType(a: Atom, stats?: ReadonlyMap<number, unknown>): string {
  const label = a.label?.trim();
  const own = SYMBOLS[a.z];
  if (!own) return label ? groupType(label) : 'R';
  if (!label) return own;
  // (Ac, Pr or Np with no bond and a charge of 2 or more is the metal's ion: `stats` has the atoms with bonds, bondStats)
  if (stats && !stats.has(a.id) && isMetalIonBeside(a)) return label;
  return labelHydrogens(labelWithoutCharge(label, a.z), a.z) !== null ? own : groupType(label);
}

/**
 * An atom labeled as one element with its charge typed in the label (Cl−, NH4+ or Ca²⁺ alone, NH3+ or O− on a carbon) as
 * that element with the charge beside it, which CML has a place for (formalCharge); any other atom as it is.
 */
function chargeBeside(a: Atom, bonds: number): Atom {
  if (!a.label || a.charge || a.group || !/[+\-−–⁺⁻]/.test(a.label)) return a;
  const only = ionOfOneMass(a.label, bonds);
  if (!only) return a;
  const typed = only.hCount ?? 0;
  // (an OH, NH2 or SH joined to the rest with a −: one hydrogen fewer, as the molfile and ChemDraw writers have it)
  const h = only.charge === -1 && bonds && [7, 8, 15, 16, 33, 34].includes(only.z) ? Math.min(typed, ruleHydrogens(only.z, bonds, -1)) : typed;
  return { ...a, z: only.z, label: hLabel(only.z, h), charge: only.charge, ...(only.iso ? { isotope: only.iso } : {}) };
}

/**
 * A molecule's chemistry, for telling whether a structure is still the same one: each atom's
 * type, charge and isotope with its bonds (order and stereo mark) and neighbors. Moving or
 * turning a structure keeps it; changing an atom, a bond or a wedge does not.
 */
function chemSig(atoms: SigAtom[], bonds: SigBond[]): string {
  const at = new Map(atoms.map((a) => [a.key, a]));
  // Each atom's place in the whole structure, not only its neighbors: its type refined round by
  // round with its neighbors' (Weisfeiler–Lehman, as Morgan's algorithm does), so ortho- and
  // para-xylene, or a methyl and an ethyl swapped at a stereocenter, are told apart.
  const refined = refinedTypes(atoms, bonds);
  const own = (a: SigAtom) => refined.get(a.key)!;
  const near = new Map<string, string[]>(atoms.map((a) => [a.key, []]));
  const ring = new Map<string, { to: SigAtom; mark: string }[]>(atoms.map((a) => [a.key, []]));
  for (const b of bonds) {
    const p = at.get(b.a), q = at.get(b.b);
    if (!p || !q) continue;
    // (a direction only for a wedge, hash or dative bond, as in refinedTypes; both sides are worked out here)
    const kind = b.kind ? `:${b.kind}` : '';
    const [out, back] = sides(b);
    near.get(b.a)!.push(`${b.order}${b.stereo}${kind}${out}${own(q)}`);
    near.get(b.b)!.push(`${b.order}${b.stereo}${kind}${back}${own(p)}`);
    ring.get(b.a)!.push({ to: q, mark: b.stereo ? `${b.stereo}>` : '' });
    ring.get(b.b)!.push({ to: p, mark: b.stereo ? `${b.stereo}<` : '' });
  }
  // Stereo as drawn, which moving or turning the structure keeps and a mirror image or a cis/trans
  // change does not: on each double bond, whether each pair of groups across it is on the same side
  // (Z) or not (E); round each atom with a wedge or hash, its neighbors' order going round it.
  // (neighbors in a straight line, as an allene's, a ketene's or an azide's, are on neither side: a
  // turn or a move rounds them a hair off the line, either way)
  const cross = (o: SigAtom, p: SigAtom, q: SigAtom) => {
    const ax = p.x - o.x, ay = p.y - o.y, bx = q.x - o.x, by = q.y - o.y;
    const c = ax * by - ay * bx;
    return Math.abs(c) <= 1e-3 * Math.hypot(ax, ay) * Math.hypot(bx, by) ? 0 : Math.sign(c);
  };
  const geo: string[] = [];
  for (const b of bonds) {
    const p = at.get(b.a), q = at.get(b.b);
    if (!p || !q || b.order !== 'D') continue;
    for (const r of ring.get(b.a)!) for (const s of ring.get(b.b)!) {
      if (r.to === q || s.to === p) continue;
      const side = cross(p, q, r.to) * cross(p, q, s.to);
      geo.push([own(r.to), own(s.to)].sort().join(side > 0 ? 'Z' : side < 0 ? 'E' : '~'));
    }
  }
  for (const a of atoms) {
    const round = ring.get(a.key)!;
    if (!round.some((n) => n.mark.endsWith('>'))) continue;
    const seq = [...round].sort((m, n) => Math.atan2(m.to.y - a.y, m.to.x - a.x) - Math.atan2(n.to.y - a.y, n.to.x - a.x)).map((n) => `${n.mark}${own(n.to)}`);
    // the same order whichever neighbor it starts at
    geo.push(own(a) + '@' + seq.map((_, i) => [...seq.slice(i), ...seq.slice(0, i)].join(',')).sort()[0]);
  }
  // Round each atom whose configuration a chair's or boat's shape shows (no wedge drawn): its
  // handedness, its neighbors in the order of their types, or, where two are alike (the ring's two
  // sides at C1 of a 1,4-disubstituted cyclohexane), in their order going round it on the page.
  for (const a of atoms) {
    const nbrs = a.hand?.nbrs.map((k) => at.get(k));
    if (!a.hand || !nbrs || nbrs.some((n) => !n)) continue;
    const ns = nbrs as SigAtom[], types = ns.map(own);
    const way = (n: SigAtom) => Math.atan2(n.y - a.y, n.x - a.x);
    const told = (order: number[]) => {
      // (each two out of place turn the handedness over)
      let sign = a.hand!.sign;
      for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) if (order[i] > order[j]) sign = -sign;
      return `${order.map((i) => types[i]).join(',')}${sign > 0 ? '+' : '-'}`;
    };
    const ix = ns.map((_, i) => i);
    if (new Set(types).size === types.length) { geo.push(`${own(a)}*${told(ix.sort((i, j) => (types[i] < types[j] ? -1 : 1)))}`); continue; }
    ix.sort((i, j) => way(ns[i]) - way(ns[j]));
    geo.push(`${own(a)}*${ix.map((_, i) => told([...ix.slice(i), ...ix.slice(0, i)])).sort()[0]}`);
  }
  return atoms.map((a) => `${own(a)}[${near.get(a.key)!.sort().join(',')}]`).sort().join(';') + '|' + geo.sort().join(';');
}
/** `letterA` and `letterB`: the atom of a label the bond meets at each end by its letter (c4w:beginAttach, c4w:endAttach), '' or left out for the first. `spin`: d or t for a doublet or triplet (a singlet's 1 is every ordinary atom's too, so not told); `h`: its hydrogenCount, '' when not given; `enh`: its enhanced stereo group (abs, and1, or2). */
/** `hand`: its configuration as a chair's shape shows it (Hand), its neighbors by key. */
interface SigAtom { key: string; type: string; charge: number; iso: number; spin?: string; h?: string; enh?: string; x: number; y: number; rad?: boolean; hand?: { nbrs: string[]; sign: number } }
interface SigBond { a: string; b: string; order: string; stereo: string; kind?: string; letterA?: string; letterB?: string }

/** The atoms of labels a bond meets by their letters, as a kept name's signature has them: '' for a label's first atom, which no letter says too. */
function lettersMet(from: string | number | null | undefined, to: string | number | null | undefined, labels: readonly (string | null | undefined)[]): Pick<SigBond, 'letterA' | 'letterB'> {
  const [p, q] = [from, to].map((v, i) => {
    const n = Number(v), label = labels[i];
    if (!label || !Number.isInteger(n) || n <= 0 || n >= MAX_CML_LABEL) return '';
    return String(labelJoinAt(label, 1, n, 1, false).k || '');
  });
  return p || q ? { letterA: p, letterB: q } : {};
}

/** A short hash of a text (two FNV-1a 32-bit hashes), standing for it in the next round. */
function shortHash(t: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ t.length;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

/**
 * Each atom's type (element, charge, isotope) refined with its neighbors' and the bonds to them
 * until the atoms fall into no more classes (at most one round per atom, fewer in a very big
 * molecule): two atoms get the same type only when everything round them is alike.
 */
/** A bond mark that has a direction: a wedge, a hash (CML's W and H) or a dative bond; a wavy or bold one has none. */
const hasWay = (stereo: string, kind?: string): boolean => stereo === 'W' || stereo === 'H' || kind === 'dative';

/** What is told apart about a bond from its first atom's side and from its second's: its direction, and the letters of labels it meets (CONH joined by its C, or by its N). */
const sides = (b: SigBond): [string, string] => {
  const way = hasWay(b.stereo, b.kind), met = b.letterA || b.letterB;
  return [`${way ? '>' : ''}${met ? `@${b.letterA ?? ''}-${b.letterB ?? ''}` : ''}`, `${way ? '<' : ''}${met ? `@${b.letterB ?? ''}-${b.letterA ?? ''}` : ''}`];
};

function refinedTypes(atoms: SigAtom[], bonds: SigBond[]): Map<string, string> {
  let type = new Map(atoms.map((a) => [a.key, `${a.type}${a.charge || ''}${a.iso ? `@${a.iso}` : ''}${a.spin ? `^${a.spin}` : ''}${a.h ? `H${a.h}` : ''}${a.enh ? `&${a.enh}` : ''}`]));
  const near = new Map<string, { to: string; mark: string }[]>(atoms.map((a) => [a.key, []]));
  // (with the smallest ring through each bond: rounds of neighbors alone can't tell some ring
  // systems apart, decalin from bicyclopentyl, whose atoms all have alike neighbors)
  const ringOf = smallestRings(bonds.filter((b) => type.has(b.a) && type.has(b.b)));
  for (const b of bonds) {
    if (!type.has(b.a) || !type.has(b.b)) continue;
    // (a direction only for a bond that has one, a wedge, hash or dative bond: a plain bond drawn the other way
    // round is the same bond; review of PR #1074)
    const kind = b.kind ? `:${b.kind}` : '';
    const way = sides(b);
    const r = ringOf.get(b) ? `r${ringOf.get(b)}` : '';
    near.get(b.a)!.push({ to: b.b, mark: `${b.order}${b.stereo}${kind}${r}${way[0]}` });
    near.get(b.b)!.push({ to: b.a, mark: `${b.order}${b.stereo}${kind}${r}${way[1]}` });
  }
  const classes = (m: Map<string, string>) => new Set(m.values()).size;
  let count = classes(type);
  // (a small molecule is refined all the way; a big one, a polymer chain of thousands of atoms, as far
  // as a fixed budget of work allows, never fewer than 12 rounds: twelve bonds out from every atom)
  const rounds = Math.min(atoms.length, Math.max(12, Math.floor(200_000 / Math.max(1, atoms.length))));
  for (let round = 0; round < rounds; round++) {
    const next = new Map<string, string>();
    for (const [k, t] of type) next.set(k, shortHash(`${t}[${near.get(k)!.map((n) => n.mark + type.get(n.to)).sort().join(',')}]`));
    const c = classes(next);
    type = next;
    if (c === count) break;
    count = c;
  }
  return type;
}

/** Rings looked for up to this size: a larger ring is told as no ring (a macrocycle's atoms are still told apart by their neighbors). */
const RING_MAX = 12;

/**
 * The size of the smallest ring through each bond (0 for a bond in no ring of up to RING_MAX atoms):
 * a breadth-first search from one end to the other without the bond itself.
 */
function smallestRings<B extends { a: string; b: string }>(bonds: B[]): Map<B, number> {
  const adj = new Map<string, { to: string; bond: B }[]>();
  for (const b of bonds) {
    if (b.a === b.b) continue;
    for (const [p, q] of [[b.a, b.b], [b.b, b.a]]) { const l = adj.get(p); if (l) l.push({ to: q, bond: b }); else adj.set(p, [{ to: q, bond: b }]); }
  }
  const out = new Map<B, number>();
  for (const b of bonds) {
    // (an end with no other bond is in no ring)
    if (b.a === b.b || (adj.get(b.a)?.length ?? 0) < 2 || (adj.get(b.b)?.length ?? 0) < 2) { out.set(b, 0); continue; }
    const seen = new Set([b.a]);
    let layer = [b.a], size = 0;
    for (let d = 1; d < RING_MAX && layer.length && !size; d++) {
      const next: string[] = [];
      for (const k of layer) for (const n of adj.get(k)!) {
        if (n.bond === b || seen.has(n.to)) continue;
        if (n.to === b.b) { size = d + 1; break; }
        // (an atom with one bond leads nowhere)
        if (adj.get(n.to)!.length < 2) continue;
        seen.add(n.to);
        next.push(n.to);
      }
      layer = next;
    }
    out.set(b, size);
  }
  return out;
}

/** A copy of a CML element in document `d`: CML elements with the cml prefix, others in their own namespace. */
function copyEl(el: Element, d: Document): Element {
  const ns = el.namespaceURI;
  const out = ns === CML_NS ? d.createElementNS(CML_NS, `cml:${el.localName}`) : d.createElementNS(ns, el.prefix ? `${el.prefix}:${el.localName}` : el.localName);
  for (const at of Array.from(el.attributes)) {
    if (at.name === 'xmlns' || at.prefix === 'xmlns') continue;
    out.setAttributeNS(at.namespaceURI, at.name, at.value);
  }
  for (let k = el.firstChild; k; k = k.nextSibling) {
    if (k.nodeType === 1) out.appendChild(copyEl(k as Element, d));
    else if (k.nodeType === 3 || k.nodeType === 4) out.appendChild(d.createTextNode(k.nodeValue ?? ''));
  }
  return out;
}

/** The namespaces the written CML document's root declares (prefix, URI). */
const ROOT_NS: [string, string][] = [['conventions', 'http://www.xml-cml.org/convention/'], ['cml', CML_NS], ['cmlDict', 'http://www.xml-cml.org/dictionary/cml/'], ['nameDict', 'http://www.xml-cml.org/dictionary/cml/name/'], ['c4w', C4W_NS]];

/** A doublet's or triplet's spinMultiplicity, for a molecule's signature (chemSig). */
const SIG_SPIN: Record<string, string> = { 2: 'd', 3: 't' };
/** Before the signature of a kept molecule whose file left out some atoms' hydrogenCount. */
const NO_H = 'noH:';
/** Whether a molecule's signature compares an atom's hydrogenCount: an element with implicit hydrogens, not H, not aromatic (whose count the writer leaves to the ring). */
const hCounted = (type: string, aromatic: boolean): boolean => { const z = elementNumber(type); return z !== undefined && z !== 1 && hasImplicitH(z) && !aromatic; };
/**
 * Whether a molecule's signature compares an atom's hydrogenCount where the file gives one: lead,
 * aluminum and the other main-group elements whose hydrogens only a label states (statedH, with a
 * highest valence: not iron, whose count hydrogenCount never writes), so a PbH3 made PbH2
 * is a changed structure, as hydrogenCount writes it; outside review of PR #1232.
 */
const hStated = (type: string): boolean => { const z = elementNumber(type); return z !== undefined && z !== 1 && !hasImplicitH(z) && statedH(z) && maxValence(z) !== undefined; };
/**
 * Whether an aromatic atom's hydrogenCount is compared: a neutral nitrogen's with no hydrogen drawn
 * on it, as in a pyrrole or an imidazole. Of two tautomers of an aromatic ring only this differs. The
 * writer has no count for the others (a pyridinium's), and an aromatic carbon's is left to the ring.
 */
const ringNH = (type: string, charge: number, drawnH: boolean): boolean => type === 'N' && !charge && !drawnH;
/** Such a nitrogen's count as compared: none (0, or not given) is ''. */
const ringH = (h: string): string => (Number(sigH(h)) > 0 ? sigH(h) : '');
/** A hydrogenCount as a number's text ("04" is 4), or '' when there is none. */
const sigH = (v: string): string => (/^\s*\d+\s*$/.test(v) ? String(Number(v)) : '');

/**
 * A molecule of the CML being replaced: its Chem4Word names, formulae and labels, the middle of its
 * atoms (x2, y2, in bond lengths), and, for one matched without hydrogens (its file left some atoms'
 * hydrogenCount out), the counts given or worked out by the valence rule, and 'spin' for each atom
 * with a spin or radical marked: each as its atom's place in the structure (refinedTypes, without
 * hydrogens) and the count.
 */
interface KeptMolecule { names: string[]; x: number; y: number; stated?: [string, string][] }

/**
 * A molecule's hydrogen counts by its atoms' places (refinedTypes, without hydrogens): how many atoms
 * at each place have each count, and how many have a spin or radical of any kind ('spin').
 */
function countsByPlace(atoms: SigAtom[], bonds: SigBond[]): Map<string, number> {
  const types = refinedTypes(atoms.map((a) => ({ ...a, h: '' })), bonds);
  const have = new Map<string, number>();
  const add = (k: string) => have.set(k, (have.get(k) ?? 0) + 1);
  for (const a of atoms) {
    add(`${types.get(a.key)}|${a.h}`);
    if (a.rad) add(`${types.get(a.key)}|spin`);
  }
  return have;
}

/** Whether a molecule (its countsByPlace) has the hydrogens a kept one's file gave: each stated count on an atom at the same place, counted as often as it is stated. */
function holdsStated(stated: [string, string][], counts: Map<string, number>): boolean {
  if (!stated.length) return true;
  const have = new Map(counts);
  for (const [type, h] of stated) {
    const k = `${type}|${h}`, n = have.get(k) ?? 0;
    if (!n) return false;
    have.set(k, n - 1);
  }
  return true;
}

/** The wedge (W or H) noted beside a plain bond for the configuration its ring's shape shows (writeCml), or none. */
function shapeMark(b: Element): '' | 'W' | 'H' {
  const v = b.getAttributeNS(C4W_NS, 'shapeWedge') ?? b.getAttribute('c4w:shapeWedge');
  return v === 'W' || v === 'H' ? v : '';
}

/** Chem4Word's own data on each molecule of a CML document (its names, formulae and labels, and where it is), by the molecule's chemistry. */
function keptNames(text: string | undefined): Map<string, KeptMolecule[]> {
  const out = new Map<string, KeptMolecule[]>();
  /** Every bond's length, for the file's median: the middles are kept in bond lengths, as the writer's are. */
  const lengths: number[] = [];
  const root = text ? parse(text) : null;
  if (!root || !isCml(root)) return out;
  const ser = new XMLSerializer();
  // (the wedges a chair's shape shows, as writeCml notes them, for a file whose chair has none noted,
  // Chem4Word's own or one saved before: with them on both sides, a chair moved keeps its names and one
  // made cis from trans doesn't. Read only when there is a name to give back)
  const notes: ReadNotes = { ids: new Map(), wedges: new Map() };
  const read = ['name', 'formula', 'label'].some((n) => all(root, n).length) ? readRoot(root, notes) : null;
  const hands = read ? handsOf(read, new Map<number, { display: Bond['display']; a1: number }>([...chairWedges(read), ...notes.wedges])) : new Map<number, Hand>();
  const drawnAs = new Map(read?.bonds.map((b) => [b.id, b.display]) ?? []);
  const d = root.ownerDocument.implementation.createDocument(CML_NS, 'cml:cml', null);
  // the root's own declarations are left off each copy, in tags only; any other stays where it is needed
  const decls = ROOT_NS.map(([p, uri]) => ` xmlns:${p}="${uri}"`);
  const written = (el: Element) => ser.serializeToString(copyEl(el, d)).replace(/<[^>]*>/g, (tag) => decls.reduce((t, x) => t.split(x).join(''), tag));
  for (const m of all(root, 'molecule')) {
    const arr = kids(m).find((k) => k.localName === 'atomArray');
    if (!arr) continue;
    // (each atom's type and isotope as this program reads it and writes it again, as writeCml's are: D is hydrogen of mass 2, and a group's name is its label)
    const atoms = kids(arr).filter((k) => k.localName === 'atom').map((a) => {
      const type = a.getAttribute('elementType') ?? 'C';
      const z = elementNumber(type);
      return {
        el: a, key: a.getAttribute('id') ?? '', type: sigType(cmlElementType({ z: z ?? 6, label: z === undefined ? type : null } as Atom), saidLabel(a, type)),
        charge: Math.round(Number(a.getAttribute('formalCharge') ?? 0)) || 0,
        iso: Math.round(Number(a.getAttribute('isotopeNumber') ?? 0)) || (type === 'D' ? 2 : type === 'T' ? 3 : 0),
        spin: SIG_SPIN[a.getAttribute('spinMultiplicity')?.trim() ?? ''] ?? '', enh: enhOut(enhIn(a.getAttribute('mrvStereoGroup'))), h: a.getAttribute('hydrogenCount')?.trim() ?? '',
        x: Number(a.getAttribute('x2')) || 0, y: Number(a.getAttribute('y2')) || 0,
        // (a count left out, rather than one given in a form not read; and a spin or radical of any kind, a singlet's too)
        noH: !a.hasAttribute('hydrogenCount'), marked: a.hasAttribute('spinMultiplicity') || a.hasAttribute('radical'),
        hand: undefined as SigAtom['hand'],
      };
    });
    const labelOf = new Map(atoms.map((a) => [a.key, elementNumber(a.type) === undefined ? a.type : null]));
    const bondArr = kids(m).find((k) => k.localName === 'bondArray');
    const bonds = bondArr ? kids(bondArr).filter((k) => k.localName === 'bond').map((b) => {
      const [a, z] = (b.getAttribute('atomRefs2') ?? '').trim().split(/\s+/);
      // (the order as this program reads it and writes it again: a hydrogen bond is partial01, partial12 is A)
      const mark = stereoMark(all(b, 'bondStereo')[0], orderValue(cmlOrder(b))) || shapeMark(b);
      // (a look of Chem4Word's own that isn't a wedge's or a plain line's: a dative, hydrogen, ionic or dashed bond, which the valence doesn't count as a bond)
      const own = b.getAttributeNS(C4W_NS, 'display') ?? b.getAttribute('c4w:display');
      const looks = !own || own === 'solid' || own in STEREO_OUT;
      // (a dashed partial bond's dashes are its order's, as writeCml's sigBonds has them: no look of its own)
      const order = orderValue(cmlOrder(b));
      const kind = own && (SIG_KINDS as readonly string[]).includes(own) && !(own === 'dash' && order === PARTIAL) ? own : '';
      // (a chair's plain bond with the wedge its shape shows noted, or written as that wedge by an earlier version, is plain, its centre's configuration
      // told by `hand`, as writeCml's signature has it; `drawn`: read here as that wedge, its shape not showing it)
      const chair = notes.wedges.has(notes.ids.get(b) ?? -1);
      const drawn = chair && drawnAs.get(notes.ids.get(b)!) !== 'solid' ? mark : '';
      return { a, b: z, ...lettersMet(b.getAttributeNS(C4W_NS, 'beginAttach') ?? b.getAttribute('c4w:beginAttach'), b.getAttributeNS(C4W_NS, 'endAttach') ?? b.getAttribute('c4w:endAttach'), [labelOf.get(a), labelOf.get(z)]), order: orderOut(order), stereo: !chair && ['W', 'H', 'S', 'Thick'].includes(mark) ? mark : '', ...(kind ? { kind } : {}), looks, drawn, from: chair ? a : '' };
    }) : [];
    if (hands.size) {
      const keyOf = new Map(atoms.map((a) => [notes.ids.get(a.el), a.key]));
      for (const a of atoms) { const h = hands.get(notes.ids.get(a.el) ?? -1); if (h) a.hand = { nbrs: h.nbrs.map((id) => keyOf.get(id) ?? ''), sign: h.sign }; }
    }
    const at = new Map(atoms.map((a) => [a.key, a]));
    for (const b of bonds) { const p = at.get(b.a), q = at.get(b.b); if (p && q && p !== q) { const l = Math.hypot(p.x - q.x, p.y - q.y); if (l > 0) lengths.push(l); } }
    const names = kids(m).filter((k) => k.localName === 'name' || k.localName === 'formula' || k.localName === 'label').map(written);
    // (with each atom's hydrogenCount where the file gives every heavy atom's, so a changed count is a
    // changed structure; a file that leaves some out is matched without them, the counts it gave checked)
    // (only where the writer gives a count too: not on hydrogens, metals or aromatic atoms, hCounted)
    const arom = new Set(bonds.filter((b) => b.order === 'A').flatMap((b) => [b.a, b.b]));
    // (a hydrogen, ionic, dative or partial bond to an H is none of the atom's own, as bondStats counts)
    const hs = new Set(atoms.filter((a) => a.type === 'H').map((a) => a.key)), onH = new Set(bonds.filter((b) => !['hydrogen', 'ionic', 'dative'].includes(b.kind ?? '') && b.order !== 'partial01').flatMap((b) => [...(hs.has(b.a) ? [b.b] : []), ...(hs.has(b.b) ? [b.a] : [])]));
    const rings = new Set(atoms.filter((a) => arom.has(a.key) && ringNH(a.type, a.charge, onH.has(a.key))).map((a) => a.key));
    for (const a of atoms) a.h = hCounted(a.type, arom.has(a.key)) || hStated(a.type) ? sigH(a.h) : rings.has(a.key) ? ringH(a.h) : '';
    // (a count left out is the valence rule's, as CML and Chem4Word read it: worked out where the
    // atom's bonds are plain single, double or triple ones to non-metals and it has no spin or
    // radical marked, so a change to the hydrogens of such an atom is a changed structure. Others,
    // next to a metal, with a dative or partial bond, or a carbene's, are left unknown: only the
    // counts the file gave are compared for them)
    const byKey = new Map(atoms.map((a) => [a.key, a]));
    const bondsOf = new Map<string, typeof bonds>();
    for (const b of bonds) for (const k of [b.a, b.b]) { const l = bondsOf.get(k); if (l) l.push(b); else bondsOf.set(k, [b]); }
    const ORD: Record<string, number> = { S: 1, D: 2, T: 3 };
    for (const a of atoms) {
      if (a.h || !a.noH || a.marked || !hCounted(a.type, arom.has(a.key))) continue;
      // (with the hydrogens drawn as atoms on it too: hydrogenCount is all of the atom's, as the writer counts)
      let sum = 0, plain = true, drawnH = 0;
      for (const b of bondsOf.get(a.key) ?? []) {
        const other = byKey.get(b.a === a.key ? b.b : b.a);
        const z = other ? elementNumber(other.type) : undefined;
        if (!ORD[b.order] || !b.looks || b.a === b.b || z === undefined || isMetal(z)) { plain = false; break; }
        sum += ORD[b.order];
        if (z === 1) drawnH++;
      }
      if (plain) a.h = String(implicitHydrogens(elementNumber(a.type)!, sum, a.charge) + drawnH);
    }
    const everyH = atoms.every((a) => a.h || (rings.has(a.key) ? !a.noH : !hCounted(a.type, arom.has(a.key))));
    // (an entry for every molecule, named or not, with where it is: of two of the same chemistry, each keeps its own, found by place, so a later copy's names never land on an earlier one)
    const sigOf = (as: SigAtom[], bs: SigBond[]) => (everyH ? chemSig(as, bs) : NO_H + chemSig(as.map((a) => ({ ...a, h: '' })), bs));
    const sigs = [sigOf(atoms, bonds)];
    // (and as read back, where some of a chair's wedges are drawn as wedges, readCml: the structure
    // written is either the drawing it was saved from or the one opened from the file)
    if (bonds.some((b) => b.drawn)) {
      const wedged = new Set(bonds.filter((b) => b.drawn).map((b) => b.from));
      sigs.push(sigOf(atoms.map((a) => (wedged.has(a.key) ? { ...a, hand: undefined } : a)), bonds.map((b) => (b.drawn ? { ...b, stereo: b.drawn } : b))));
    }
    // (matched without hydrogens, the counts given or worked out are still compared, atom by atom's
    // place, and so is each spin or radical marked: a singlet carbene made an ordinary carbon is a changed structure)
    let stated: [string, string][] | undefined;
    if (!everyH) {
      const types = refinedTypes(atoms.map((a) => ({ ...a, h: '' })), bonds);
      stated = atoms.filter((a) => a.h).map((a): [string, string] => [types.get(a.key)!, a.h]);
      // (spinMultiplicity 1 is every ordinary atom's too: only an atom read with a radical, readRoot)
      const radical = new Map(read?.atoms.map((a) => [a.id, a.radical]));
      for (const a of atoms) if (radical.get(notes.ids.get(a.el) ?? -1)) stated.push([types.get(a.key)!, 'spin']);
    }
    const n = atoms.length || 1;
    const entry: KeptMolecule = { names, x: atoms.reduce((t, a) => t + a.x, 0) / n, y: atoms.reduce((t, a) => t + a.y, 0) / n, ...(stated ? { stated } : {}) };
    for (const sig of new Set(sigs)) { const list = out.get(sig); if (list) list.push(entry); else out.set(sig, [entry]); }
  }
  // (in bond lengths, so a file drawn at another scale than Chem4Word's is matched by place all the same)
  lengths.sort((p, q) => p - q);
  const L = lengths.length ? lengths[lengths.length >> 1] : 0;
  if (L > 0) for (const e of new Set([...out.values()].flat())) { e.x /= L; e.y /= L; }
  return out;
}

/**
 * A drawing's atoms and bonds as a Chem4Word CML document carrying the structure's id, at
 * Chem4Word's scale: each connected structure a molecule of its own. Labels that are not an
 * element's symbol go out as Chem4Word's functional groups, by name. With the CML it replaces
 * (`old`), a molecule that is still the same chemistry (its stereo as drawn included) keeps Chem4Word's names and formulae.
 */
export function writeCml(c: Contents, guid: string, old?: string, warn?: (note: string) => void): string {
  c = endsInText(c);
  const multi = new Set(c.atoms.filter((a) => a.multi).map((a) => a.id));
  if (c.bonds.some((b) => multi.has(b.a1) || multi.has(b.a2))) warn?.(C4W_MULTICENTER_NOTE);
  // (of the drawing as it is, before its rings are charged: that tells the lines counted as no bond)
  const lines = ligandLines(c);
  const beside = ownCharges(c);
  c = ionicHapto(c);
  const joined = new Map<number, number>();
  for (const b of c.bonds) if (!outsideValence(b)) for (const id of [b.a1, b.a2]) joined.set(id, (joined.get(id) ?? 0) + Math.max(1, Math.floor(b.order)));
  c = { ...c, atoms: c.atoms.map((a) => chargeBeside(a, joined.get(a.id) ?? 0)) };
  const shapeWedges = chairWedges(c);
  const shapeWedgeOf = (b: Bond) => (b.display === 'solid' && b.order === 1 ? shapeWedges.get(b.id) : undefined);
  const names = keptNames(old);
  // (signatures are worked out only when some molecule of the old CML has names to give back)
  const anyNames = [...names.values()].some((l) => l.some((e) => e.names.length));
  const hands = anyNames ? handsOf(c, shapeWedges) : new Map<number, Hand>();
  const anyLoose = anyNames && [...names.keys()].some((s) => s.startsWith(NO_H));
  const L = medianBond(c);
  const k = L > 0 ? C4W_BOND / L : 1;
  const num = (v: number) => String(Math.round(v * k * 1e4) / 1e4);
  // connected structures, each a molecule
  // (a multicentre point, the middle of a ring a metal is bonded to, is no atom: CML and Chem4Word
  // have no hapto bond, so it is left out with its bonds rather than written as a carbon)
  const kept = c.atoms.filter((a) => !a.multi);
  const parent = new Map<number, number>(kept.map((a) => [a.id, a.id]));
  const find = (x: number): number => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; let y = x; while (y !== r) { const up = parent.get(y)!; parent.set(y, r); y = up; } return r; };
  const keptBonds = c.bonds.filter((b) => parent.has(b.a1) && parent.has(b.a2));
  for (const b of keptBonds) parent.set(find(b.a1), find(b.a2));
  const groups = new Map<number, { atoms: Atom[]; bonds: Bond[] }>();
  for (const a of kept) { const r = find(a.id); let g = groups.get(r); if (!g) groups.set(r, g = { atoms: [], bonds: [] }); g.atoms.push(a); }
  for (const b of keptBonds) groups.get(find(b.a1))!.bonds.push(b);
  const stats = bondStats(c.atoms, c.bonds);
  /** Each molecule written: its chemistry, the middle of its atoms as written, and its atoms and bonds as CML. */
  const mols: WrittenMolecule[] = [];
  let m = 0;
  const atomId = new Map<number, string>();
  for (const { atoms, bonds } of groups.values()) {
    m++;
    // (CML has no depths: those of a structure drawn in perspective are noted for this program, as a
    // fused ring's shape can't be read from the page alone; with the 3-D place of an atom turned in 3-D,
    // whose depth may be a conformer's guess and then says nothing of its configuration)
    const deep = bonds.some((b) => shapeWedgeOf(b));
    const atomXml = atoms.map((a) => {
      const id = `a${atomId.size + 1}`;
      atomId.set(a.id, id);
      const sym = cmlElementType(a, stats);
      const charge = a.charge ? ` formalCharge="${a.charge}"` : '';
      const iso = a.isotope ? ` isotopeNumber="${a.isotope}"` : '';
      // (a singlet's spinMultiplicity 1 is every ordinary atom's too: Marvin's radical="divalent1"
      // beside it says so on any atom, a nitrene or a silylene as well as a carbene)
      const spin = a.radical ? ` spinMultiplicity="${SPIN_OUT[a.radical]}"${a.radical === 'singlet' ? ' radical="divalent1"' : ''}` : '';
      const { sum, drawn } = stats.get(a.id) ?? NO_BONDS, ownH = beside.get(a.id), n = ownH !== undefined ? ownH + drawn : hydrogenCount(a, stats);
      // (beside a charge that is not the metal ligand's own, its valence too, as in a .cml file: what tells it from the ligand's)
      const hc = `${n !== null ? ` hydrogenCount="${n}"` : ''}${ownH !== undefined ? ` mrvValence="${Math.round(sum) + ownH}"` : ''}`;
      const enh = a.enhStereo ? ` mrvStereoGroup="${enhOut(a.enhStereo)}"` : '';
      // (a group whose name is an element's symbol: the name, for this program to read back)
      const named = a.label?.trim(), said = named && named !== sym && elementNumber(named) !== undefined && groupType(named) === sym ? ` c4w:label="${xml(named)}"` : '';
      return `<cml:atom id="${id}" elementType="${xml(sym)}" x2="${num(a.x)}" y2="${num(a.y)}"${charge}${iso}${spin}${hc}${enh}${said}${deep && a.depth !== undefined ? ` c4w:depth="${num(a.depth)}"${a.xyz ? ` c4w:xyz="${a.xyz.map(num).join(' ')}"` : ''}${a.nudge ? ` c4w:nudge="${num(a.nudge.dx)} ${num(a.nudge.dy)}"` : ''}` : ''}/>`;
    });
    const bondXml = bonds.map((b, i) => {
      const order = orderOut(b.order);
      // (a plain bond of a chair or boat is written plain, so Chem4Word draws it as it is drawn here
      // (the maintainer's choice, coordinators #1629). The wedge that shows the shape's configuration is
      // only noted beside it, for this program to read back: shapeMark)
      const w = shapeWedgeOf(b);
      const stereo = STEREO_OUT[b.display];
      // a look the stereo mark (or, for a partial bond, its order) doesn't say
      const own = w ? ` c4w:display="solid" c4w:shapeWedge="${STEREO_OUT[w.display]}"` : b.display !== plainLook(b) ? ` c4w:display="${b.display}"` : '';
      // (a group a chair or boat placed with no face given, Bond.faceGuessed: said beside it, so the
      // chair doesn't read as a configuration when it is opened again; coordinators #1629)
      // (on a bond made bold or wavy too, and on one with a wedge, which is the group's own atom's then)
      const guessed = b.faceGuessed ? ' c4w:faceGuessed="true"' : '';
      if (order === '4') warn?.(C4W_QUADRUPLE_NOTE);
      const [p, q] = w ? [w.a1, w.a2] : [b.a1, b.a2];
      // (the letter of a label the bond meets, the N of OCH2NMe2, which CML has no place for: noted for this program)
      const [from, to] = p === b.a1 ? [b.beginAttach, b.endAttach] : [b.endAttach, b.beginAttach];
      const meets = `${from ? ` c4w:beginAttach="${from}"` : ''}${to ? ` c4w:endAttach="${to}"` : ''}`;
      return `<cml:bond id="m${m}.b${i + 1}" atomRefs2="${atomId.get(p)} ${atomId.get(q)}" order="${order === '4' ? 'T" c4w:order="4' : order === 'S' && lines.has(b.id) ? 'partial01" c4w:order="S' : order}"${own}${guessed}${meets}${stereo ? `><cml:bondStereo>${stereo}</cml:bondStereo></cml:bond>` : '/>'}`;
    });
    // (worked out only when the earlier CML kept names to give back: with the hydrogens as written,
    // and, for a file that left some out, without them)
    const sigAtoms = (withH: boolean) => atoms.map((a) => ({
      key: atomId.get(a.id)!, type: sigType(cmlElementType(a, stats), a.label?.trim()), charge: a.charge || 0, iso: a.isotope || 0,
      spin: a.radical === 'doublet' ? 'd' : a.radical === 'triplet' ? 't' : '', enh: enhOut(a.enhStereo), rad: !!a.radical,
      h: !withH ? '' : hCounted(cmlElementType(a), !!stats.get(a.id)?.aromatic) || hStated(cmlElementType(a)) ? sigH(String(hydrogenCount(a, stats) ?? ''))
        : stats.get(a.id)?.aromatic && ringNH(cmlElementType(a), a.charge || 0, !!stats.get(a.id)?.drawn) ? ringH(String(hydrogenCount(a, stats) ?? '')) : '', x: a.x, y: a.y,
      // (a configuration a chair's shape shows, so one changed there is a changed structure)
      ...(hands.has(a.id) ? { hand: { nbrs: hands.get(a.id)!.nbrs.map((id) => atomId.get(id) ?? ''), sign: hands.get(a.id)!.sign } } : {}),
    }));
    const labelAt = new Map(atoms.map((a) => [a.id, a.label]));
    const sigBonds = (): SigBond[] => bonds.map((b) => {
      // (as the c4w:display written names it: a partial bond's dashes are its order's, not a look of its own)
      const kind = (SIG_KINDS as readonly string[]).includes(b.display) && b.display !== plainLook(b) ? b.display : '';
      return { a: atomId.get(b.a1)!, b: atomId.get(b.a2)!, ...lettersMet(b.beginAttach, b.endAttach, [labelAt.get(b.a1), labelAt.get(b.a2)]), order: orderOut(b.order), stereo: STEREO_OUT[b.display] ?? '', ...(kind ? { kind } : {}) };
    });
    const withH = anyNames ? sigAtoms(true) : [], sb = anyNames ? sigBonds() : [];
    const sig = anyNames ? chemSig(withH, sb) : '';
    const loose = anyLoose ? NO_H + chemSig(sigAtoms(false), sb) : '';
    // (the middle in bond lengths, as keptNames keeps the old ones)
    const n = (atoms.length || 1) * (L > 0 ? L : 1);
    mols.push({ sig, loose, withH, sb, x: atoms.reduce((t, a) => t + a.x, 0) / n, y: atoms.reduce((t, a) => t + a.y, 0) / n,
      body: `<cml:atomArray>${atomXml.join('')}</cml:atomArray>${bondXml.length ? `<cml:bondArray>${bondXml.join('')}</cml:bondArray>` : ''}` });
  }
  const own = keptFor(mols, names);
  const out = mols.map((w, i) => `<cml:molecule id="m${i + 1}">${own[i].join('')}${w.body}</cml:molecule>`);
  return `<?xml version="1.0" encoding="utf-8"?>\n<cml:cml${ROOT_NS.map(([p, uri]) => ` xmlns:${p}="${uri}"`).join('')} conventions="convention:molecular"><c4w:customXmlPartGuid>${xml(guid)}</c4w:customXmlPartGuid>${out.join('')}</cml:cml>`;
}

interface ShapeWedge { display: Bond['display']; a1: number; a2: number }

/** An atom's handedness as a wedge on one of its bonds shows it: its neighbors, by id, and drawnHand's sign for them in that order. */
interface Hand { nbrs: number[]; sign: number }

/**
 * The handedness of each centre these wedges (chairWedges) show, by atom id: the same whichever of
 * its bonds is wedged, so a chair read back with a wedge on another bond is still the same structure.
 */
function handsOf(c: Contents, wedges: ReadonlyMap<number, { display: Bond['display']; a1: number }>): Map<number, Hand> {
  const out = new Map<number, Hand>();
  if (!wedges.size) return out;
  const d = shapeDoc(c);
  for (const [id, w] of wedges) {
    const sign = drawnHand(d, w.a1, id, w.display === 'wedge');
    const nbrs = [...(d.adj.get(w.a1) ?? [])].map((bid) => d.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => (b.a1 === w.a1 ? b.a2 : b.a1)).sort((p, q) => p - q);
    if (sign) out.set(w.a1, { nbrs, sign });
  }
  return out;
}

/**
 * The wedges a chair, boat or other ring drawn in perspective shows its configuration by, at the
 * atoms' drawn places (drawnDepthWedges), by bond id: for each
 * structure of six or more atoms with an atom of three or more bonds. Empty where there is none, or
 * where reading them fails (the structure is then written as drawn).
 */
function chairWedges(c: Contents): Map<number, ShapeWedge> {
  const out = new Map<number, ShapeWedge>();
  if (c.atoms.length < 6 || !c.bonds.length) return out;
  try {
    const d = shapeDoc(c);
    const seen = new Set<number>();
    for (const a of d.atoms.values()) {
      if (seen.has(a.id) || a.multi || d.degree(a.id) < 3) continue;
      const f = d.fragmentOf(a.id);
      for (const id of f) seen.add(id);
      if (f.size < 6) continue;
      for (const [k, v] of drawnDepthWedges(d, f)) out.set(k, v);
    }
  } catch { /* written as drawn */ }
  return out;
}

/** The carbons of a metal's ligands whose label says that their charge is their own beside the ligand's (saysOwnCharge), with the hydrogens it shows. */
function ownCharges(c: Contents): Map<number, number> {
  const out = new Map<number, number>();
  const charged = c.atoms.filter((a) => a.z === 6 && a.charge && a.label);
  if (!charged.length || !c.atoms.some(isMetalAtom)) return out;
  const d = new Doc();
  d.restoreContents(c);
  let ligand: Set<number> | undefined;
  for (const a of charged) {
    const h = labelHydrogens(labelWithoutCharge(a.label!, a.z), a.z);
    if (h !== null && saysOwnCharge(d, a, h, () => (ligand ??= metalLigandAtoms(d)))) out.set(a.id, h);
  }
  return out;
}

/**
 * A hapto complex in the ionic form CML has without hapto bonds (Cp⁻ Fe²⁺ Cp⁻), as the molfile
 * writer gives formats with none (toMolfile, `multicentres` false): each η-bonded ring or chain
 * written Kekulé with its anion's charge, and the metal's charge raised to match, so Chem4Word reads
 * the rings with their hydrogens and the complex whole. Other atoms and bonds are as drawn.
 */
function ionicHapto(c: Contents): Contents {
  const byId = new Map(c.atoms.map((a) => [a.id, a]));
  const hapto = c.atoms.filter((a) => a.multi && !a.variable && a.multi.length % 2 === 1);
  // (or lines from a metal to each atom of a ring, a ferrocene after Split Hapto Bond on both its rings)
  // (each metal's bonds counted in one pass over them, not in one for each metal)
  const lines = new Map<number, number>();
  for (const b of c.bonds) for (const k of [b.a1, b.a2]) lines.set(k, (lines.get(k) ?? 0) + 1);
  if (!hapto.length && !c.atoms.some((a) => (lines.get(a.id) ?? 0) > 2 && isMetalAtom(a))) return c;
  const d = new Doc();
  d.restoreContents(c);
  const ex = toMolfile(d, c.atoms.map((a) => a.id), '', { files: true, v3000: true, multicentres: false });
  // the atoms of each ring or chain, and the 1½ bonds joined to them (a fused benzo ring), whose bonds are written as the molfile has them
  // (and those of an odd ligand on the same metal with a line to each of its atoms, the other ring of a ferrocene after
  // Split Hapto Bond, whose charge the metal's counts too)
  // (and a ferrocene drawn so beside another hapto complex)
  const metals = new Set(c.atoms.filter((a) => isMetalAtom(a)).map((a) => a.id));
  const onLines = lineLigands(d, metals, { has: (id) => !byId.get(id)?.multi }).filter((l) => l.atoms.length % 2 === 1);
  if (!hapto.length && !onLines.length) return c;
  // (only the metals of those ligands and of the hapto bonds)
  const ofLigands = new Set([...onLines.map((l) => l.metal), ...hapto.flatMap((h) => c.bonds.filter((b) => b.a1 === h.id || b.a2 === h.id).map((b) => (b.a1 === h.id ? b.a2 : b.a1)))]);
  const typed = (a: Atom) => (a.label && metals.has(a.id) ? ionCharge({ ...a, charge: 0 }) : 0);
  const system = new Set<number>([...hapto.flatMap((a) => a.multi!), ...onLines.flatMap((l) => l.atoms)]);
  const adj = new Map<number, Bond[]>();
  for (const b of c.bonds) for (const k of [b.a1, b.a2]) { const l = adj.get(k); if (l) l.push(b); else adj.set(k, [b]); }
  const stack = [...system];
  while (stack.length) {
    const m = stack.pop()!;
    for (const b of adj.get(m) ?? []) {
      const o = b.a1 === m ? b.a2 : b.a1;
      if (b.order === 1.5 && !system.has(o) && !isMetalAtom(byId.get(o))) { system.add(o); stack.push(o); }
    }
  }
  const charge = new Map<number, number>();
  // (the charge of every atom its label stands for together, the Fe and the Cl of FeCl-)
  const whole = new Map<number, number>();
  // (atoms whose label isn't read, Fe(EDTA)-: the charge there is without the one typed)
  const unread = new Set<number>();
  const order = new Map<string, number>();
  const key = (p: number, q: number) => (p < q ? `${p},${q}` : `${q},${p}`);
  let part = '';
  for (const line of ex.molblock.split('\n')) {
    const begin = /^M {2}V30 (BEGIN|END) (ATOM|BOND)/.exec(line);
    if (begin) { part = begin[1] === 'BEGIN' ? begin[2] : ''; continue; }
    // (V3000 atom lines: index, type, x, y, z, map, then key=value fields; bond lines: index, type, its two atoms)
    const f = line.startsWith('M  V30 ') ? line.slice(7).trim().split(/\s+/) : [];
    if (part === 'ATOM' && f.length >= 6) {
      const id = ex.map[+f[0] - 1];
      const chg = f.slice(6).find((x) => x.startsWith('CHG=')), q = chg ? +chg.slice(4) : 0;
      if (id !== undefined && id >= 0) charge.set(id, q);
      const of = ex.owners[+f[0] - 1];
      if (f[1] === '*' && id !== undefined) unread.add(id);
      if (of >= 0) whole.set(of, (whole.get(of) ?? 0) + q);
    } else if (part === 'BOND' && f.length >= 4) {
      const p = ex.map[+f[2] - 1], q = ex.map[+f[3] - 1];
      if (p !== undefined && q !== undefined && p >= 0 && q >= 0 && +f[1] >= 1 && +f[1] <= 3) order.set(key(p, q), +f[1]);
    }
  }
  const atomQ = (a: Atom): number => (a.label && metals.has(a.id) ? whole : charge).get(a.id)! + (unread.has(a.id) && !a.charge ? typed(a) : 0);
  return {
    ...c,
    // (a ring atom labelled with its bare symbol, C, is written as the molfile writer took it: as unlabelled, with its hydrogens)
    atoms: c.atoms.map((a) => {
      let out = a;
      // (a charge written in a metal's label, Fe+ or ZrCl+, is part of the one written, so no longer in the label too: also where that is 0, CpFe(CO)2-)
      if ((system.has(a.id) || ofLigands.has(a.id)) && charge.has(a.id) && (atomQ(a) !== a.charge || typed(a))) out = { ...out, charge: atomQ(a) };
      if (out !== a && typed(a)) out = { ...out, label: labelWithoutCharge(a.label!, a.z) };
      if (system.has(a.id) && a.label && a.label === SYMBOLS[a.z] && !isMetalAtom(a)) out = { ...out, label: null };
      return out;
    }),
    bonds: c.bonds.map((b) => {
      const o = order.get(key(b.a1, b.a2));
      return system.has(b.a1) && system.has(b.a2) && o !== undefined && o !== b.order ? { ...b, order: o } : b;
    }),
  };
}

/**
 * The single bonds from a metal to each atom of a ring or chain it holds by all of them (a ferrocene after Split Hapto Bond). Together they are
 * the ligand's π electrons given to the metal, not a bond more on each carbon, which has its hydrogen and its ring's bonds already:
 * written as order S, a program that adds up the bonds finds five on every carbon of the ring. So they go out as partial01, a line that
 * counts as no bond, with the order they are drawn with beside it.
 */
function ligandLines(c: Contents): ReadonlySet<number> {
  const metals = new Set(c.atoms.filter((a) => isMetalAtom(a)).map((a) => a.id));
  if (!metals.size) return metals;
  const d = new Doc();
  d.restoreContents(c);
  // (only those counted as the ligand's pairs: the two carbons of a metallacyclopentadiene are bonded to its metal)
  return new Set(lineLigands(d, metals, d.atoms).flatMap((l) => [...l.lines.values()].filter((b) => b.order === 1 && d.haptoWritten(l.atoms[0])?.spokes.has(b.id)).map((b) => b.id)));
}

/** A molecule written: its chemistry with its hydrogens (sig) and without (loose), its signature atoms and bonds, and the middle of its atoms (in bond lengths). */
interface WrittenMolecule { sig: string; loose: string; withH: SigAtom[]; sb: SigBond[]; x: number; y: number; body: string }

/**
 * The kept names of each molecule written: from a molecule of the old CML with the same chemistry,
 * the nearest pairs first (by the middles of their atoms), so each of two identical structures keeps
 * its own, and one deleted or changed takes only its own names with it.
 */
function keptFor(mols: WrittenMolecule[], kept: Map<string, KeptMolecule[]>): string[][] {
  const own: string[][] = mols.map(() => []);
  const matched = new Set<number>();
  // (a kept molecule can be under two signatures, as saved and as read back: its names are given once)
  const given = new Set<KeptMolecule>();
  const bySig = new Map<string, number[]>();
  mols.forEach((w, i) => { if (kept.has(w.sig)) { const l = bySig.get(w.sig); if (l) l.push(i); else bySig.set(w.sig, [i]); } });
  for (const [sig, written] of bySig) {
    const old = kept.get(sig)!;
    // (thousands of copies of one molecule: paired in order, as measuring every pair would take too
    // long; and only when none was added or deleted, as one would shift every later copy's names)
    if (written.length * old.length > 250_000) {
      if (written.length === old.length) written.forEach((i, j) => { own[i] = old[j].names; matched.add(i); });
      else for (const i of written) matched.add(i);
      continue;
    }
    const pairs: [number, number, number][] = [];
    for (const i of written) for (let j = 0; j < old.length; j++) pairs.push([Math.hypot(mols[i].x - old[j].x, mols[i].y - old[j].y), i, j]);
    // (the order of the file breaks a tie, as before)
    pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    const doneW = new Set<number>(), doneO = new Set<number>();
    for (const [, i, j] of pairs) {
      if (doneW.has(i) || doneO.has(j) || given.has(old[j])) continue;
      doneW.add(i); doneO.add(j); given.add(old[j]);
      own[i] = old[j].names;
      matched.add(i);
    }
  }
  // then a molecule of a file that left some hydrogen counts out, matched without hydrogens: the
  // nearest that still has the counts given or worked out (a count changed is a changed structure)
  const byLoose = new Map<string, number[]>();
  mols.forEach((w, i) => { if (!matched.has(i) && kept.has(w.loose)) { const l = byLoose.get(w.loose); if (l) l.push(i); else byLoose.set(w.loose, [i]); } });
  for (const [sig, written] of byLoose) {
    const old = kept.get(sig)!;
    const pairs: [number, number, number][] = [];
    // (thousands of copies: each only with the old one in the same place in order, as measuring every pair would take too long)
    const many = written.length * old.length > 250_000;
    if (many && written.length !== old.length) continue;
    const anyStated = old.some((e) => e.stated?.length);
    for (const [w, i] of written.entries()) {
      const counts = anyStated ? countsByPlace(mols[i].withH, mols[i].sb) : new Map<string, number>();
      for (let j = many ? w : 0; j < (many ? Math.min(w + 1, old.length) : old.length); j++) {
        if (holdsStated(old[j].stated ?? [], counts)) pairs.push([Math.hypot(mols[i].x - old[j].x, mols[i].y - old[j].y), i, j]);
      }
    }
    pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    const doneW = new Set<number>(), doneO = new Set<number>();
    for (const [, i, j] of pairs) {
      if (doneW.has(i) || doneO.has(j) || given.has(old[j])) continue;
      doneW.add(i); doneO.add(j); given.add(old[j]);
      own[i] = old[j].names;
    }
  }
  return own;
}

/** A fingerprint of a drawing's contents, to tell later whether it was changed. */
export function contentsSig(c: Contents): string {
  return bytesHash(new TextEncoder().encode(JSON.stringify(c)));
}
