// Import SI, structures (SPEC §13u.7): each compound's structure from the ChemDraw drawings
// embedded in a Word SI (CDX inside an OLE object), as SI Assistant's assign_structures finds
// them: the structure labeled with its ID (several: the one fitting its HRMS formula, else one
// in its own text); else, when its own text holds one drawing of one structure, that one. A
// structure that doesn't fit the HRMS formula gets a warning; when only one structure in the SI
// fits that formula, it is taken instead (a mislabeled drawing).
//
// The drawings are read with Chemweave's own CDX and CDXML readers; the formulas need RDKit
// (`facts`), so this runs after analyse(), before the review window.

import { ObjectNotes, readChemdrawObject } from '../io/chemdraw-object';
import { bracketsFor } from './cdxml-brackets';
import { parseNoDoctype } from '../io/xml';
import { fitsDoubt } from './hrms-evidence';
import { hillFormula, mainSpecies, parseMFormulaAndCharge, sameFormula, type Counts, type MolFacts } from './chem';
import { bareId, capitalSeries, isIdLabel, type ImportPlan, type ImportedCompound } from './si-import';
import type { DocObject } from './si-import-read';
import { pushAll } from '../io/min-max';
import { placesOf } from '../io/far-places';

type Box = [number, number, number, number];   // left, top, right, bottom (pt, y down)

/**
 * A structure of a drawing: its molfile, where it is, its label ("" none), its charge. `listed`: it
 * has a ChemDraw element list ([N,O]), a query with no formula, so it has no molfile ("").
 */
interface Structure { molblock: string; frags: Element[]; box: Box; label: string; charge: number; atoms: number; listed?: boolean }

/** A structure found in one of the SI's drawings. */
interface Drawn {
  molblock: string;
  label: string;
  drawing: number;                 // which drawing (index into the SI's objects)
  alone: boolean;                  // the drawing shows only this structure (and counter-ions)
  picture: Uint8Array | null;      // the drawing's picture (EMF), for `alone` ones
  facts: MolFacts | null;
  key: string;                     // what tells two structures apart (its pieces' SMILES)
  listed?: boolean;                // drawn with an element list: no molfile, not taken (said instead)
}

export interface StructureTools {
  /** What the checks read from molfiles (formula, pieces). */
  facts(mols: string[]): Promise<(MolFacts | null)[]>;
  /** One CDXML drawing's atoms as a molfile (null: none, or not readable). */
  molfileOf(cdxml: string): string | null;
}

const kids = (el: Element): Element[] => Array.from(el.children);
const CONTAINERS = new Set(['CDXML', 'page', 'group']);

function boxOf(el: Element): Box | null {
  const v = placesOf(el.getAttribute('BoundingBox'));
  if (v.length === 4) return [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])];
  const pts = kids(el).filter((c) => c.tagName === 'n').map((n) => placesOf(n.getAttribute('p')).slice(0, 2)).filter((p) => p.length === 2);
  if (!pts.length) return null;
  // (one after another: a very large drawing has more points than a call takes arguments)
  return pts.reduce<Box>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
}

const textOf = (t: Element): string => Array.from(t.getElementsByTagName('s')).map((s) => s.textContent ?? '').join('').trim() || (t.textContent ?? '').trim();

/** How far a label is from a structure (pt): a label under the structure is nearest; one beside it a little further; above it further still. */
function labelDistance(label: Box, box: Box): number {
  const lx = (label[0] + label[2]) / 2, ly = (label[1] + label[3]) / 2;
  const dx = Math.max(box[0] - lx, 0, lx - box[2]);
  if (ly >= box[3]) return ly - box[3] + 2 * dx;
  if (ly <= box[1]) return 2 * (box[1] - ly) + 2 * dx + 20;
  return 1.5 * dx + 10;
}

function boxGap(a: Box, b: Box): number {
  const dx = Math.max(a[0] - b[2], b[0] - a[2], 0), dy = Math.max(a[1] - b[3], b[1] - a[3], 0);
  return Math.hypot(dx, dy);
}

/** The top-level objects of a CDXML drawing (in its pages and groups). */
function topLevel(root: Element): Element[] {
  const out: Element[] = [];
  const walk = (el: Element): void => { for (const c of kids(el)) { if (CONTAINERS.has(c.tagName)) walk(c); else out.push(c); } };
  walk(root);
  return out;
}

// (its DOCTYPE cut out; one declaring entities, which could swell into a huge text, or nested deeper
// than the parts of an Office file may be, is read as an empty drawing: parseNoDoctype, as the app's
// own CDXML reader does)
const parseCdxml = (cdxml: string): Element => {
  const root = parseNoDoctype(cdxml).documentElement;
  return root.nodeName === 'parsererror' ? new DOMParser().parseFromString('<CDXML/>', 'application/xml').documentElement : root;
};

/**
 * A node's charge: its own, or, for an abbreviation (OTf⁻, BF₄⁻ drawn as one label), that of the atoms
 * of the fragment inside it, where ChemDraw keeps it (src/io/cdxml.ts reads it the same way).
 */
function nodeCharge(n: Element, depth = 0): number {
  if (n.hasAttribute('Charge')) return Number(n.getAttribute('Charge')) || 0;
  if (depth > 4) return 0;
  let sum = 0;
  for (const f of kids(n)) if (f.tagName === 'fragment') for (const a of kids(f)) if (a.tagName === 'n' && a.getAttribute('NodeType') !== 'ExternalConnectionPoint') sum += nodeCharge(a, depth + 1);
  return sum;
}

/**
 * Whether a fragment has a ChemDraw element list ([N,O], or a named one such as "Hal"), as the CDXML
 * reader counts them (src/io/cdxml.ts, ReadStats.elementLists).
 */
function hasElementList(frag: Element): boolean {
  return Array.from(frag.getElementsByTagName('n')).some((n) => ['ElementList', 'ElementListNickname'].includes(n.getAttribute('NodeType') ?? '') || n.hasAttribute('ElementList'));
}

/** Whether a fragment has a quadruple bond (metal to metal), which a compound's structure, a molfile, holds as a single one. (One of 4.5 or above is told of with those of an order from 2.5 to 6.) */
const hasQuadruple = (frag: Element): boolean => Array.from(frag.getElementsByTagName('b')).some((b) => { const n = Number(b.getAttribute('Order')); return n >= 4 && n < 4.5; });
export const QUADRUPLE_AS_SINGLE = 'Quadruple bonds came in as single bonds: a compound’s structure can’t hold one.';

/** The structures of a drawing with their places, each with the ID label nearest below or beside it (`series`: the capitalSeries of the SI's compounds). */
export function drawingStructures(cdxml: string, tools: Pick<StructureTools, 'molfileOf'>, series?: ReadonlySet<string>): Structure[] {
  const root = parseCdxml(cdxml);
  if (!root || root.tagName === 'parsererror' || root.getElementsByTagName('parsererror').length) return [];
  const structures: Structure[] = [];
  const labels: { text: string; box: Box }[] = [];
  for (const el of topLevel(root)) {
    if (el.tagName === 'fragment') {
      const box = boxOf(el);
      const nodes = kids(el).filter((c) => c.tagName === 'n');
      if (!box || !nodes.length) continue;
      const charge = nodes.reduce((n, a) => n + nodeCharge(a), 0);
      // (one with an element list has no formula: kept, so its label isn't given to another structure, but with no molfile)
      if (hasElementList(el)) { structures.push({ molblock: '', frags: [el], box, label: '', charge, atoms: nodes.length, listed: true }); continue; }
      const molblock = molOf([el], tools);
      if (!molblock) continue;
      structures.push({ molblock, frags: [el], box, label: '', charge, atoms: nodes.length });
    } else if (el.tagName === 't') {
      const text = textOf(el), box = boxOf(el);
      // (as a bare ID, as the compound headings give it: "(S)-3a" labels 3a)
      if (text && box && isIdLabel(text, series)) labels.push({ text: bareId(text, series), box });
    }
  }
  // each label goes to the nearest structure under it (or beside it); a structure takes only one label
  const pairs: [number, number, number][] = [];
  labels.forEach((l, li) => structures.forEach((s, si) => pairs.push([labelDistance(l.box, s.box), li, si])));
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const takenL = new Set<number>(), takenS = new Set<number>();
  for (const [dist, li, si] of pairs) {
    if (takenL.has(li) || takenS.has(si) || dist > 160) continue;
    if (structures[si].atoms <= 1 && structures[si].charge) continue;   // (a counter-ion is not what a label names)
    structures[si].label = labels[li].text;
    takenL.add(li);
    takenS.add(si);
  }
  return structures;
}

/** Every ID label written in a drawing ("5a"), wherever it is. */
export function drawingLabels(cdxml: string, series?: ReadonlySet<string>): string[] {
  const root = parseCdxml(cdxml);
  if (!root || root.tagName === 'parsererror') return [];
  return topLevel(root).filter((el) => el.tagName === 't').map(textOf).filter((t) => t && isIdLabel(t, series)).map((t) => bareId(t, series));
}

/** Fragments of a drawing as one molfile. */
function molOf(frags: Element[], tools: Pick<StructureTools, 'molfileOf'>): string | null {
  const ser = new XMLSerializer();
  try {
    // (with the repeat brackets round their atoms, which are kept beside the fragments, not in them)
    const root = frags[0]?.ownerDocument?.documentElement;
    const all = [...frags, ...(root ? bracketsFor(frags, root) : [])];
    return tools.molfileOf(`<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">${all.map((f) => ser.serializeToString(f)).join('')}</page></CDXML>`);
  } catch {
    return null;
  }
}

/** Whether a drawing is only structures: no text of its own (labels, conditions), no arrows or other graphics (its picture can then be the compound's structure picture as it is). */
export function isPlain(cdxml: string): boolean {
  const root = parseCdxml(cdxml);
  if (!root) return false;
  return !topLevel(root).some((el) => ['t', 'graphic', 'curve', 'arrow', 'step'].includes(el.tagName) || (el.tagName === 'scheme' && el.children.length > 0));
}

const countsOf = (f: MolFacts | null): Counts | null => {
  if (!f?.info) return null;
  return f.pieces.length > 1 ? f.pieces[mainSpecies(f.pieces)].info.counts : f.info.counts;
};

/** Every structure in the ChemDraw drawings, with its label (a salt's counter-ion, drawn near its cation and not labeled itself, is joined to it), with what reading them has to say added to `notes`. */
async function drawnStructures(objects: DocObject[], tools: StructureTools, notes: ObjectNotes, series: ReadonlySet<string>): Promise<Drawn[]> {
  const out: Omit<Drawn, 'facts' | 'key'>[] = [];
  objects.forEach((obj, index) => {
    if (obj.kind !== 'chemdraw' || !obj.cdx) return;
    let read: ReturnType<typeof readChemdrawObject>;
    try { read = readChemdrawObject(obj.cdx, undefined, { pictures: false }); } catch { return; }
    const cdxml = read.text;
    const structures = drawingStructures(cdxml, tools, series);
    // (its element lists are said with the compound; what isn't shown yet is no part of a structure)
    if (structures.length) notes.add({ told: { ...read.stats.told, elementLists: 0, unlabelledLists: 0 }, otherNotes: [...(read.stats.otherNotes ?? []), ...(structures.some((s) => s.frags.some(hasQuadruple)) ? [QUADRUPLE_AS_SINGLE] : [])], skipped: {} });
    // (a charged structure without a label is a counter-ion, or a reagent salt's ion ("AgOTf" drawn beside
    // the compound), when the drawing has a labeled or neutral structure; in a drawing of only unlabeled
    // ions it is a counter-ion when a larger ion of the opposite charge takes it: that one is the compound)
    const others = structures.some((s) => !!s.label || (!s.charge && s.atoms > 1));
    // (an ion with an element list is a counter-ion too: the salt it joins is then a query, not taken)
    const ions = structures.filter((s) => s.charge && !s.label && (others || structures.some((o) => o !== s && o.charge * s.charge < 0 && o.atoms > s.atoms)));
    const used = new Set<Structure>();
    const mains: [string, string, boolean][] = [];
    for (const s of structures) {
      if (ions.includes(s) || (s.atoms <= 1 && !s.charge)) continue;   // (a counter-ion, or a lone atom: a label read as carbon)
      let molblock = s.molblock, listed = !!s.listed;
      if (s.charge && !s.listed) {   // join the nearest unlabeled ions of the opposite charge
        let need = s.charge;
        const frags = [...s.frags];
        for (const ion of [...ions].sort((a, b) => boxGap(a.box, s.box) - boxGap(b.box, s.box))) {
          if (!need || used.has(ion) || ion.charge * need > 0 || boxGap(ion.box, s.box) > 80) continue;
          pushAll(frags, ion.frags);
          used.add(ion);
          need += ion.charge;
          if (ion.listed) listed = true;   // (its counter-ion is a query: the salt is not taken, rather than its cation alone)
        }
        if (frags.length > 1 && !listed) molblock = molOf(frags, tools) ?? molblock;
      }
      mains.push([listed ? '' : molblock, s.label, listed]);
    }
    // its picture only for a drawing of just this one structure, with no text or arrows
    const plain = mains.length === 1 && isPlain(cdxml);
    for (const [molblock, label, listed] of mains) out.push({ molblock, label, drawing: index, alone: mains.length === 1, picture: plain ? obj.picture : null, ...(listed ? { listed } : {}) });
  });
  if (!out.length) return [];
  // (a structure with an element list has no molfile, so no facts)
  const read = out.filter((d) => !d.listed);
  const got = read.length ? await tools.facts(read.map((d) => d.molblock)) : [];
  const facts = new Map(read.map((d, i) => [d, got[i] ?? null]));
  return out.map((d, i) => {
    const f = facts.get(d) ?? null;
    return { ...d, facts: f, key: d.listed ? `listed ${d.drawing} ${i}` : (f?.pieces ?? []).map((p) => p.smiles).sort().join('.') || d.molblock };
  });
}

function hrmsCounts(c: ImportedCompound): Counts | null {
  const h = c.values.hrms as Record<string, unknown> | undefined;
  const f = String(h?.formula ?? '');
  if (!f) return null;
  try { return parseMFormulaAndCharge(f)[0]; } catch { return null; }
}

/** Give each compound its structure from the SI's ChemDraw drawings (see above). */
export async function assignStructures(plan: ImportPlan, tools: StructureTools): Promise<void> {
  const objects = plan.objects;
  const notes = new ObjectNotes();
  const drawn = await drawnStructures(objects, tools, notes, capitalSeries(plan.compounds.map((c) => c.cid)));
  pushAll(plan.warnings, notes.texts('si'));
  if (!drawn.length) return;
  const byLabel = new Map<string, Drawn[]>();
  for (const d of drawn) if (d.label) { const k = d.label.trim(); byLabel.set(k, [...(byLabel.get(k) ?? []), d]); }
  const indexOf = new Map(objects.map((o, i) => [o, i]));
  // (with no adduct printed the HRMS formula is a guess: the structure fits when any ion of it has the mass)
  const fits = (d: Drawn, want: Counts | null, c: ImportedCompound): boolean => { const ion = fitsDoubt(c, d.facts); if (c.adduct_doubt) return !!ion; const got = countsOf(d.facts); return !!want && !!got && sameFormula(got, want); };
  plan.compounds.forEach((c, k) => {
    const own = new Set((plan.own_objects[k] ?? []).map((o) => indexOf.get(o)).filter((i): i is number => i !== undefined));
    const want = hrmsCounts(c);
    const cands = byLabel.get(c.cid) ?? [];
    let chosen: Drawn | null = null, note = '';
    if (cands.length) {
      // (a drawing with an element list comes last: a drawn structure with the label is taken before it)
      const rank = (d: Drawn): [number, number, number, number] => [d.listed ? 1 : 0, fits(d, want, c) ? 0 : 1, own.has(d.drawing) ? 0 : 1, d.drawing];
      chosen = [...cands].sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3]; })[0];
      note = `from the ChemDraw drawing labeled “${c.cid}”`;
      const others = new Set(cands.map((d) => d.key));
      others.delete(chosen.key);
      // (none was taken when the one chosen has an element list: the warning below says so)
      if (others.size && !chosen.listed) c.warnings.push(`“${c.cid}” labels ${others.size + 1} different structures in the SI's drawings; the one that fits its HRMS formula (or is next to its text) was taken. Check it.`);
    } else {
      const mine = drawn.filter((d) => own.has(d.drawing) && (!d.label || d.label === c.cid));
      if (mine.length === 1 && mine[0].alone) { chosen = mine[0]; note = 'from the ChemDraw drawing next to its text'; }
    }
    if (!chosen) return;
    if (chosen.listed) {
      // (the import's warnings say so; the structure is drawn by hand on the compound's page)
      c.warnings.push(`The ChemDraw drawing ${chosen.label ? `labeled “${chosen.label}”` : 'next to its text'} has an element list (such as [N,O]), which is a query with no formula, so its structure was not taken. Draw it on the compound's page.`);
      // (its picture is kept, when the drawing shows only it: setStructure stores it as the structure's picture)
      c.structure_picture = chosen.alone ? chosen.picture : null;
      return;
    }
    let got = countsOf(chosen.facts);
    const isOff = (facts: MolFacts | null): boolean => { const n = countsOf(facts); return c.adduct_doubt ? fitsDoubt(c, facts) === false : !!want && !!n && !sameFormula(n, want); };
    if (got && isOff(chosen.facts)) {
      // the labeled structure doesn't fit the HRMS: if just one structure in the whole SI does (by its formula), it is that one, labeled otherwise
      const fitting = new Map<string, Drawn>();
      for (const d of drawn) if (fits(d, want, c) && !fitting.has(d.key)) fitting.set(d.key, d);
      if (fitting.size === 1) {
        const other = [...fitting.values()][0];
        c.warnings.push(`The drawing labeled “${c.cid}” shows a structure (${hillFormula(got)}) that does not fit its HRMS; the only structure in the SI that does (drawn ${other.label ? `as “${other.label}”` : 'unlabeled'}) was taken instead. Check it.`);
        chosen = other;
        got = countsOf(other.facts);
        note = 'the one structure in the SI\'s drawings that fits its HRMS formula';
      }
    }
    c.structure = chosen.molblock;
    c.structure_note = note;
    c.structure_picture = chosen.alone ? chosen.picture : null;
    if (got && isOff(chosen.facts)) {
      c.warnings.push(`The structure found (${hillFormula(got)}) does not fit the ${c.adduct_doubt && !c.adduct_doubt.ion ? `m/z of its HRMS (${c.adduct_doubt.calcd})` : `formula of its HRMS (${c.adduct_doubt?.ion || String((c.values.hrms as Record<string, unknown>).formula)})`}: check the structure or the HRMS.`);
    }
  });
}
