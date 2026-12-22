// The document model: atoms, bonds, captions, arrows and shapes, with undo/redo and a
// spatial index for fast hit-testing. Every change goes through a transaction so it can
// be undone as one step.
import { boundSweep } from './geom';
import { ACS_1996 } from './style';
import { arrowPoints, gluePoint, paintedBox } from './objects';
import { followPins, shiftArrowPins, shiftPin } from './chem/pins';
import { forgetGoneAtoms } from './chem/gone-atoms';
import { ETA_LIGAND_VALENCE, SYMBOLS } from './chem/elements';
import { inkPatch } from './design/ink';
import { AROMATIC_CHALCOGENS, GROUP_LIKE, aromaticCarbonIon, givesPairToMetal, isMetal, isMetalLabel, leadingMetal, metalBondRoom, saturatedOnium, startsAsGroup } from './chem/elements';
import { atomLabelGraph, labelGraph, NICKNAMES } from './chem/labels';
import { aromaticBondInRing, forgetAromaticRings, ringAromatic, systemKekule } from './chem/aromatic';
import { layoutText, PPT_SINGLE } from './text/layout';
import { arialWidth } from './text-metrics';
import { cisTrans3d } from './chem/perspective';
/** A partial bond (order 0.5), one forming or breaking in a transition state: drawn dashed. */
export const PARTIAL = 0.5;
/**
 * A bond that leaves both atoms' valences as they were: a dative bond (H3N→BF3) or a partial
 * bond in a transition state. Neither counts toward hydrogens, and neither goes to RDKit.
 */
/** Is the shape a chart drawn in a frame (an energy diagram, torsion chart, TLC plate, Newman projection or diagram), whose arrows are its own (Doc.chartArrowIds)? */
export function isChartFrame(s) {
    return !!s.frame && !!(s.energy || s.torsion || s.plate || s.newman || s.diagram);
}
export function outsideValence(b) {
    return b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic' || b.order === PARTIAL;
}
/**
 * The valence a bond takes from a label's atom it joins, for finding which atom of the label that
 * is (labelAtomAt): none for a dative, hydrogen, ionic or partial bond, one for an aromatic one,
 * else its order. (A metal's line to a donor atom of the label: labelJoinAt.)
 */
export function joinValence(b) {
    if (outsideValence(b))
        return 0;
    return b.order === 1.5 ? 1 : b.order;
}
/** Is the atom at the other end of bond b from atom `id` a metal, and `id` itself none (labelJoinAt's toMetal)? */
export function otherIsMetal(doc, b, id) {
    return !isMetalAtom(doc.atoms.get(id)) && isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1));
}
/** A bond drawn narrow at a1 and wide at a2: a wedge, hashed, hollow or wavy wedge. */
export function isWedge(d) {
    return d === 'wedge' || d === 'hashWedge' || d === 'hollowWedge' || d === 'wavyWedge';
}
/**
 * A wedge turned over to point the other way, as a mirror image needs to keep its stereocentres:
 * a wedge or a hollow wedge (read as a wedge, toward the viewer) becomes a hashed wedge, a hashed
 * wedge a wedge. Other bonds, a wavy wedge among them, stay as they are.
 */
export function turnedOverWedge(d) {
    return d === 'wedge' || d === 'hollowWedge' ? 'hashWedge' : d === 'hashWedge' ? 'wedge' : d;
}
/** A label that is one element with or without its hydrogens (N, NH2, H2N, OH); the match is the element. */
export const ELEMENT_WITH_H = /^(?:H\d*)?([A-Z][a-z]?)(?:H\d*)?$/;
/** A metal atom: a metal element, or a label written for one (Pd, PdCl2, LnPd, [M]). */
export function isMetalAtom(a) {
    if (!a || a.multi || a.attach)
        return false;
    // (abbreviations that start like a metal are groups: MOM, Allyl, Ind)
    return a.label ? !NICKNAMES[a.label] && metalLabel(a.label) : isMetal(a.z);
}
/**
 * Whether a ring atom's label graph is a ring carbon that can take one of the ring's double bonds:
 * an uncharged carbon first, with single bonds in the label and room for one more bond after
 * counting its drawn bonds, the label's own bonds, and its written hydrogens.
 */
function ringCarbonLabel(g, drawn) {
    const head = g?.atoms[0];
    if (!g || !head || head.dummy || head.z !== 6 || head.charge)
        return false;
    const own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
    return !own.some((b) => b.order !== 1) && drawn + own.length + (head.hCount ?? 0) < 4;
}
/**
 * Which ring N (or P) atoms drawn between two aromatic (1½) bonds carry an H, for the aromatic
 * ring system holding `start` (its atoms joined by counted 1½ bonds between non-metals): true for
 * each such N with one (pyrrole's, indole's N1), false for one without (pyridine's, imidazole's
 * N3), from the system's Kekulé structure (systemKekule, which also says how tautomers are
 * settled). A system with no Kekulé structure gives none an H, as before.
 */
function ringNH(doc, start) {
    const atoms = [start];
    const seen = new Set(atoms);
    const todo = new Set();
    for (let k = 0; k < atoms.length; k++)
        for (const bid of doc.adj.get(atoms[k]) ?? []) {
            if (!aromaticBondInRing(doc, bid))
                continue;
            todo.add(bid);
            const b = doc.bonds.get(bid);
            const o = b.a1 === atoms[k] ? b.a2 : b.a1;
            if (!seen.has(o)) {
                seen.add(o);
                atoms.push(o);
            }
        }
    const sys = systemKekule(doc, todo, atoms);
    const out = new Map();
    for (const id of atoms)
        out.set(id, !!sys?.nh.has(id));
    return out;
}
/**
 * Does a label stand for a metal? A label read as a group is one when the atom it is bonded by is
 * a metal (PdCl2, SnBu3, Ti(OiPr)3), or when the metal written first is in it (L2PdCl2, Cs2CO3,
 * LiNMe2); not when its text only starts like one: PtBu2 is a P with two tert-butyls, NiPr2 an N
 * with two isopropyls, MOMO a MOM ether's O. A label that can't be read so, or stands for any atom
 * (M, MLn, [M], LnPd's L), goes by its first element written (isMetalLabel).
 */
function metalLabel(label) {
    // a symbol that also names a group (Am, Pm, Bk, No) is the group; NiPr2 and PtBu2 are N and P
    if (GROUP_LIKE.has(label.trim()) || startsAsGroup(label))
        return false;
    const g = labelGraph(label, 1), head = g?.atoms[0];
    if (!g || !head || head.dummy || head.z <= 0)
        return isMetalLabel(label);
    if (isMetal(head.z))
        return true;
    // the metal written first, read into the group though bonded by another atom: L2PdCl2, Cs2CO3, LiNMe2
    const lead = leadingMetal(label);
    return lead !== null && g.atoms.some((a) => a.z === lead);
}
/** A multicentre point standing for several atoms at once (see Atom.multi), rather than an atom. */
export function isCentre(a) {
    return !!a?.multi;
}
/**
 * The enhanced stereo group numbers a drawing's atoms (their `incoming` groups) take when merged or pasted:
 * a number the existing atoms already have for an AND or OR group goes to the next one free, so a group of the
 * drawing merged in never joins a group already there: centres with the same AND or OR number are
 * one group, whatever structure they are in (CTfile Formats, BIOVIA 2020, the V3000 collection
 * block's MDLV30/STERACn and MDLV30/STERELn), and two structures' &1 are two mixtures, not one.
 */
export function enhancedGroupsFor(existing, incoming) {
    const used = usedStereoGroups(existing);
    if (!used.and.size && !used.or.size)
        return (_t, g) => g;
    return enhancedGroupsFrom(used, incoming);
}
/** The AND and OR group numbers these atoms use, read once. */
export function usedStereoGroups(existing) {
    const used = { and: new Set(), or: new Set() };
    for (const a of existing instanceof Doc ? existing.atoms.values() : existing)
        if (a.enhStereo && a.enhStereo.type !== 'abs')
            used[a.enhStereo.type].add(a.enhStereo.group ?? 1);
    return used;
}
/**
 * enhancedGroupsFor against numbers already known to be used (`used`), which is updated with each
 * number handed out: adding many structures one after another, each looks at that running set
 * instead of going through every atom drawn so far.
 */
export function enhancedGroupsFrom(used, incoming) {
    // (the numbers in use before this structure: the ones it hands out are added to `used` for the next one)
    const before = { and: new Set(used.and), or: new Set(used.or) };
    const map = { and: new Map(), or: new Map() };
    // (the drawing's own numbers are taken too, so two of its groups never become one)
    const taken = { and: new Set(before.and), or: new Set(before.or) };
    for (const e of incoming)
        if (e && e.type !== 'abs')
            taken[e.type].add(e.group ?? 1);
    return (type, group) => {
        const m = map[type];
        if (!m.has(group)) {
            let n = group;
            if (before[type].has(group))
                for (n = 1; taken[type].has(n); n++)
                    ;
            taken[type].add(n);
            used[type].add(n);
            m.set(group, n);
        }
        return m.get(group);
    };
}
/** An enhanced stereo label as drawn: abs, &1, or1. */
export function enhancedText(e) {
    return e.type === 'abs' ? 'abs' : e.type === 'and' ? `&${e.group ?? 1}` : `or${e.group ?? 1}`;
}
/** The chiral flags a structure can carry (ChemDraw's symbols, drawn as a boxed word). */
export const CHIRAL_FLAGS = { Absolute: 'Abs', Relative: 'Rel', Racemic: 'Rac' };
/** Size of a chiral flag's word, from its box (ChemDraw's box is 2 pt clear of the text all round). */
export function flagTextSize(s) {
    return Math.max(3, (Math.abs(s.y2 - s.y1) - 4) / 1.15);
}
/** Valence an atom's radical takes up (no hydrogens fill it). */
export function radicalElectrons(a) {
    return a.radical === 'doublet' ? 1 : a.radical ? 2 : 0;
}
/**
 * The labels `info` has now for the given atoms and bonds, kept apart from it: a copy of part of a
 * drawing shows them as the drawing did, and does not change with the drawing (whose labels are
 * live, and are swapped for another tab's when one comes to the front). Null for null.
 */
export function frozenStereo(info, atoms, bonds) {
    if (!info)
        return null;
    const keep = (kind, id) => ({
        label: kind === 'a' ? info.atom(id) : info.bond(id),
        ...(info.undecided ? { undecided: info.undecided(kind, id) } : {}),
        ...(info.asFirst ? { asFirst: info.asFirst(kind, id) } : {}),
    });
    const a = new Map(), b = new Map();
    for (const id of atoms)
        a.set(id, keep('a', id));
    for (const id of bonds)
        b.set(id, keep('b', id));
    const of = (kind, id) => (kind === 'a' ? a : b).get(id);
    return {
        atom: (id) => a.get(id)?.label,
        bond: (id) => b.get(id)?.label,
        ...(info.undecided ? { undecided: (kind, id) => !!of(kind, id)?.undecided } : {}),
        ...(info.asFirst ? { asFirst: (kind, id) => !!of(kind, id)?.asFirst } : {}),
        version: info.version ?? 0,
    };
}
const BASE_KEYS = ['size', 'font', 'color', 'bold', 'italic'];
/** Runs with the base formatting filled in wherever a run doesn't set its own. */
/** A drawing's own caption font, as the base its captions' text takes (none when it is Arial, the plain default). */
export function captionBase(style) {
    const f = style.captionFont?.trim();
    return f && !/^arial$/i.test(f) ? { font: f } : undefined;
}
export function applyBase(runs, base) {
    if (!base)
        return runs;
    return runs.map((r) => {
        const out = { ...r };
        for (const k of BASE_KEYS)
            if (out[k] === undefined && base[k] !== undefined)
                out[k] = base[k];
        return out;
    });
}
/**
 * The reverse, for runs that were given the base to edit: formatting that only repeats the base
 * is left off, so the text keeps following it. Bold or italic in the base that a run no longer
 * has was switched off on purpose, and is kept off.
 */
export function stripBase(runs, base) {
    if (!base)
        return runs;
    return runs.map((r) => {
        const out = { ...r };
        for (const k of BASE_KEYS) {
            if (out[k] !== undefined && out[k] === base[k])
                delete out[k];
            else if (out[k] === undefined && base[k] === true)
                out[k] = false;
        }
        return out;
    });
}
export const HIGHLIGHT_DEFAULTS = {
    shape: 'round', ends: 'round', size: 1, fit: true, shadow: false, soft: false, smooth: false, centre: false,
    softAmount: 0.5, softSide: 'outer', transparency: 0, fill: 'solid', colour2: '', gradAngle: 0,
    pattern: 'none', patternColour: '', patternSize: 0, line: 'none', lineColour: '', lineWidth: 0.75,
    shadowColour: '#000000', shadowOpacity: 0.22, shadowAngle: 45, shadowDistance: 0.07, shadowBlur: 0,
    glow: false, glowColour: '', glowSize: 0.15, glowTransparency: 0.4,
};
/**
 * The kinds of drawing kept as data on an invisible frame round what it draws: an energy diagram,
 * a SmartArt-style diagram, a TLC plate, gel or MO diagram, a Smart Scheme, a Newman or sawhorse
 * projection, a torsion chart. Every place that treats such a frame apart from an ordinary
 * rectangle (Format Painter, the Style panel, Action Settings) asks `isDataFrame`.
 */
export const DATA_FRAME_KINDS = ['energy', 'diagram', 'plate', 'smart', 'newman', 'torsion'];
/** Which kind of drawing kept as data this shape is the frame of, or null for any other shape. */
export function dataFrameKind(s) {
    return DATA_FRAME_KINDS.find((k) => s[k] !== undefined) ?? null;
}
/** Is this shape the invisible frame of a drawing kept as data (its fill and outline aren't its own)? */
export const isDataFrame = (s) => dataFrameKind(s) !== null;
/**
 * Can this shape be turned to any angle (Slides and Design, and an orbital's lobes anywhere),
 * keeping its box and turning it as a whole? (An orbital's lobe stuck to its atom turns too.)
 */
export function turnsFreely(s) {
    return (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo' || s.kind === 'picture') && !s.chart && !s.frame;
}
/**
 * Whether Flip Horizontal and Flip Vertical mirror it (Shape.flipH, flipV): design shapes and plain
 * pictures. An equation, a ChemDraw object, a TLC plate, gel or crystal structure, a chart, a video
 * and a zoom are drawn from what they hold, or saved without a flip, so they only move.
 */
export function flipsFreely(s) {
    if (!turnsFreely(s))
        return false;
    if (s.kind === 'geo')
        return true;
    return s.kind === 'picture' && !s.math && !s.cdObject && !s.plate && !s.video && !s.zoom && !s.ole;
}
/** The two picture shadows: how far down and right, how blurred and how dark, in points (as in Document mode). */
export const PICTURE_SHADOWS = {
    soft: { off: 3, blur: 6, alpha: 0.35 },
    hard: { off: 3, blur: 0, alpha: 0.5 },
};
/** Ready-made picture looks (Picture Format > Styles); each can be changed afterwards in the panel. */
export const PICTURE_STYLES = [
    { id: 'none', name: 'No frame', look: undefined },
    { id: 'thin', name: 'Thin line', look: { line: 1, lineColor: '#000000' } },
    { id: 'grey', name: 'Gray line', look: { line: 1.5, lineColor: '#7f7f7f' } },
    { id: 'thick', name: 'Thick line', look: { line: 4, lineColor: '#000000' } },
    { id: 'white', name: 'White frame', look: { line: 10, lineColor: '#ffffff', shadow: 'soft' } },
    { id: 'black', name: 'Black frame', look: { line: 10, lineColor: '#000000' } },
    { id: 'soft', name: 'Soft shadow', look: { shadow: 'soft' } },
    { id: 'hard', name: 'Hard shadow', look: { shadow: 'hard' } },
    { id: 'rounded', name: 'Rounded corners', look: { round: 0.08 } },
    { id: 'rounded-shadow', name: 'Rounded with shadow', look: { round: 0.08, shadow: 'soft' } },
    { id: 'rounded-line', name: 'Rounded with line', look: { round: 0.08, line: 1.5, lineColor: '#404040' } },
];
/** The corner radius of a picture with this look, in points, for a picture w × h. */
export function pictureRadius(look, w, h) {
    return Math.max(0, Math.min(0.5, look?.round ?? 0)) * Math.min(Math.abs(w), Math.abs(h));
}
/** Paper sizes, as the area ChemDraw draws on (the paper less half-inch margins). */
export const PAPER = [
    { name: 'letter', label: 'US Letter (8.5 × 11 in)', w: 540, h: 720 },
    { name: 'a4', label: 'A4 (210 × 297 mm)', w: 523, h: 770 },
    { name: 'legal', label: 'US Legal (8.5 × 14 in)', w: 540, h: 936 },
    { name: 'a3', label: 'A3 (297 × 420 mm)', w: 770, h: 1118 },
    { name: 'a5', label: 'A5 (148 × 210 mm)', w: 348, h: 523 },
    { name: 'b5', label: 'B5 (176 × 250 mm)', w: 427, h: 637 },
    { name: 'tabloid', label: 'Tabloid (11 × 17 in)', w: 720, h: 1152 },
];
/**
 * A drawing kept to its pages (File > Page Setup, a set number of pages): moved back onto them
 * where it has gone past them and fits, as one undoable step. False when it is too big to fit.
 */
export function keepOnPage(doc) {
    const p = doc.page, b = doc.bounds();
    if (!p || p.grow || !b)
        return true;
    // (the set number of pages across and down)
    const W = p.w * Math.max(1, p.across ?? 1), H = p.h * Math.max(1, p.down ?? 1);
    if (b.x2 - b.x1 > W || b.y2 - b.y1 > H)
        return false;
    const dx = b.x1 < 0 ? -b.x1 : b.x2 > W ? W - b.x2 : 0, dy = b.y1 < 0 ? -b.y1 : b.y2 > H ? H - b.y2 : 0;
    if (!dx && !dy)
        return true;
    doc.edit('Keep on Page', () => shiftDrawing(doc, dx, dy));
    return true;
}
/** Move the whole drawing. Call inside an edit. */
export function shiftDrawing(doc, dx, dy) {
    doc.moveAtoms(new Set(doc.atoms.keys()), dx, dy);
    // (what is stuck to a structure moves with it, where it was put too, so it isn't taken as moved by hand)
    const d = { x: dx, y: dy };
    for (const c of [...doc.captions.values()])
        doc.updateCaption(c.id, { x: c.x + dx, y: c.y + dy });
    for (const r of [...doc.arrows.values()])
        doc.updateArrow(r.id, { tail: { x: r.tail.x + dx, y: r.tail.y + dy }, head: { x: r.head.x + dx, y: r.head.y + dy }, ...(r.pin ? { pin: shiftArrowPins(r.pin, d) } : {}) });
    for (const s of [...doc.shapes.values()])
        doc.updateShape(s.id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : {}), ...(s.pin ? { pin: shiftPin(s.pin, d) } : {}) });
}
/** The undo entry ('y' kind) that holds the drawing's page. */
const PAGE_ENTRY = 1;
const copyPage = (p) => p && { ...p, ...(p.walls ? { walls: { ...p.walls } } : {}) };
/** The undo entry ('y' kind) that holds the drawing's guides (View ▸ Toolboxes ▸ Guides). */
const GUIDES_ENTRY = 2;
/** The undo entry ('y' kind) that holds the ChemDraw objects kept with the drawing (Doc.kept). */
const KEPT_ENTRY = 3;
const copyKept = (k) => k.map((x) => ({ xml: x.xml, refs: { ...x.refs } }));
/** keptKey's text for each kept object, worked out once (a big object's XML is not copied again each time it is looked for). */
const keptKeyCache = new WeakMap();
/** What tells a kept ChemDraw object from another, the same after Undo copies it back (CdxmlSource.kept): its XML and references, whole (a hash could take two for one). */
export function keptKey(k) {
    const cached = keptKeyCache.get(k);
    if (cached !== undefined)
        return cached;
    const key = `${k.xml}\u0000${JSON.stringify(Object.entries(k.refs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))}`;
    keptKeyCache.set(k, key);
    return key;
}
const copyGuides = (g) => g && { ...g, list: g.list.map((x) => ({ ...x })) };
/** The id of a kept ChemDraw object's own element, as its XML gives it (null without one). */
export const keptElementId = (xml) => /^\s*<[\w:]+[^>]*?\sid="([^"]*)"/.exec(xml)?.[1] ?? null;
/** What a torsional energy chart was called before it was a chart. */
const OLD_TORSION_NAME = 'Torsional energy diagram';
/**
 * A torsional energy chart in a file saved before it was called a chart gets the chart's name in the
 * Layers list. Run once on a drawing just read from a file (readCdxml): never on an edit, so a chart
 * renamed to the old name by hand keeps it.
 */
export function renameOldTorsionCharts(shapes) {
    for (const s of shapes)
        if (s.torsion && s.name === OLD_TORSION_NAME)
            s.name = 'Torsional energy chart';
}
const CELL = 12; // spatial grid cell size in points
/**
 * Bonds longer than this are found by a list of their own rather than around their atoms
 * (Doc.bondsNear, Doc.longBonds): a search round a point looks only this far for a bond's atoms.
 */
export const LONG_BOND = 200;
/** Whether a range of grid cells can be gone through one by one: past 2^53 a cell's number plus one is the same number (a file's huge coordinate), so it never ends. */
const cellsCount = (...cells) => cells.every((c) => Math.abs(c) < 2 ** 50);
function cellKey(cx, cy) {
    return cx * 100003 + cy; // cx, cy stay well inside ±1e5 for any real drawing
}
function clone(e) {
    return { ...e };
}
export class Doc {
    style = { ...ACS_1996 };
    /** Page colour. */
    background = '#ffffff';
    /** The page the drawing is on (File > Page Setup): its size in points, and whether it grows to hold the drawing. Null: no page shown. */
    page = null;
    /** Guides drawn over the drawing to line things up by (View > Toolboxes > Guides). Saved with the file, never exported or printed. */
    guides = null;
    /**
     * Draw only the highlights (a highlight animated on its own in a slide show, or saved to
     * PowerPoint as its own picture behind its structure). Not saved.
     */
    onlyHighlights = false;
    /** Set when the drawing came from a CDXML file. */
    source = null;
    /**
     * ChemDraw objects this program doesn't show but keeps for writing back (plain bracketed groups,
     * chemical properties): each one's XML, and which of the drawing's things ("a12", "s5") the
     * ids in it named, so a writer can point them at those things again. A structure (fragment) is
     * named by its atoms as "frag:a12,a13" (src/io/kept-refs.ts).
     */
    kept = [];
    /** Live R/S and E/Z labels from the chemistry engine (not saved, not undone). */
    stereo = null;
    /** Formatting of placeholder text by kind (from a slide master); null outside slides. */
    textStyles = null;
    /** Called each time an undoable change is recorded (a slide deck keeps one history across its slides). */
    onCommit = null;
    /** Called when amend() adds to the last step instead of making a new one. */
    onAmend = null;
    /** Called when the newest step is taken back as if never made (dropStep), for a listener counting steps. */
    onDrop = null;
    /**
     * Called as an undoable change finishes, with what it changed (and how those things were
     * before); changes made here join the same undo step (frames follow what they surround).
     */
    beforeCommit = null;
    /** Called after what names atoms the change took away has let go of them (chem/gone-atoms.ts), with the shapes whose frame lists it changed (frames fit what they hold now). */
    afterForget = null;
    atoms = new Map();
    bonds = new Map();
    captions = new Map();
    arrows = new Map();
    shapes = new Map();
    /** Bonds at each atom. */
    adj = new Map();
    /** The multicentre points (Atom.multi) each atom belongs to. */
    centresOf = new Map();
    /** Incremented on every change; the renderer and analysis use it to know when to redo work. */
    version = 0;
    /**
     * How many times restoreVersion has put `version` back: a memo kept outside the drawing by its
     * version keys on this too, as the same version number can then come round again for a
     * different drawing.
     */
    restores = 0;
    /** Changes joined to the last undo step (amend), for Developer ▸ Command Log. */
    amends = 0;
    /** Atoms and bonds changed since the renderer last looked (it caches layout per atom and bond). */
    dirtyAtoms = new Set();
    dirtyBonds = new Set();
    allDirty = true;
    /** Areas that changed since the renderer last looked (old and new places), for repainting only those. */
    dirtyRects = [];
    /** Captions removed, added or changed (old and new versions), whose boxes need repainting. */
    dirtyCaptions = [];
    nextId = 1;
    watches = [];
    grid = new Map();
    atomCell = new Map();
    maxBondLen = 0;
    /** Longest bond drawn so far (used to know how far around a point to look). */
    /** Set when the longest bond may have got shorter (an atom moved, a bond went): worked out again when next asked. */
    bondLenStale = false;
    /**
     * Set when the longest bond may have got shorter during the edit going on. Too long a value
     * only widens searches a little, so a drag doesn't rescan every bond on every move: the
     * rescan waits until the edit is done.
     */
    bondLenShrunk = false;
    /** The longest bond (for how far around a point to look for bonds that reach it). */
    get maxBondLength() {
        if (this.bondLenShrunk && !this.tx) {
            this.bondLenShrunk = false;
            this.bondLenStale = true;
        }
        if (this.bondLenStale) {
            this.bondLenStale = false;
            this.maxBondLen = 0;
            for (const b of this.bonds.values())
                this.noteBondLength(b);
        }
        return this.maxBondLen;
    }
    tx = null;
    /**
     * When each object first came into the drawing (by kind, then id), so an undo or redo that puts
     * back an object deleted keeps the drawing's order (the order files are written in, and text,
     * arrows and structures are drawn in) as it was.
     */
    born = {};
    births = 0;
    undoStack = [];
    /** The last step on the undo list (to amend later only that step: Doc.amend's onto). */
    lastStep() { return this.undoStack[this.undoStack.length - 1]; }
    redoStack = [];
    /** Start collecting the ids of atoms that change (an atom's bonds changing counts too). */
    watchAtoms() {
        const w = { ids: new Set(), all: true };
        this.watches.push(w);
        return w;
    }
    noteAtom(id) {
        for (const w of this.watches)
            if (!w.all)
                w.ids.add(id);
    }
    newId() {
        return this.nextId++;
    }
    /** The id the next new object will get (objects made after this have this id or higher). */
    get idMark() {
        return this.nextId;
    }
    /** Make sure new ids are above `id` (ids used by a file for things not in the model). */
    reserveIds(id) {
        if (id >= this.nextId)
            this.nextId = id + 1;
    }
    // ---------------------------------------------------------------- transactions
    /** Whether a step is being made (between `begin` and `commit`, such as during a drag). */
    get editing() { return this.tx !== null; }
    begin(label) {
        if (this.tx)
            return; // nested: fold into the outer transaction
        this.tx = { label, before: new Map(), after: new Map() };
    }
    commit() {
        const tx = this.tx;
        if (!tx)
            return;
        // (the tidying below that throws still ends the step, as amend does, and keeps what it changed
        // undoable: the drawing is never left inside a step nothing will finish)
        try {
            this.dropLoneCentres(tx.before);
            // arrow ends, lone pairs and charges stuck to atoms that moved go with them
            if (tx.before.size)
                followPins(this, tx.before);
            if (tx.before.size && this.beforeCommit)
                this.beforeCommit(new Map(tx.before));
            // what still names an atom the change took away (a frame, a label, a reaction step) lets go of it
            if (tx.before.size) {
                const changed = forgetGoneAtoms(this, tx.before);
                if (changed.size && this.afterForget)
                    this.afterForget(changed);
            }
        }
        finally {
            this.tx = null;
            this.record(tx);
        }
    }
    /** Keep a finished step `tx` for Undo (commit). */
    record(tx) {
        if (tx.before.size === 0)
            return;
        for (const key of tx.before.keys())
            tx.after.set(key, this.snapshot(key));
        // a command that touched things but changed none of them (Remove Highlight with none) makes
        // no step, so Undo never seems to do nothing (stops at the first difference: usually the first)
        if (unchanged(tx))
            return;
        this.undoStack.push(tx);
        if (this.undoStack.length > 500)
            this.undoStack.shift();
        this.redoStack.length = 0;
        this.onCommit?.();
    }
    /**
     * Multicentre points left with no bond (the bond to the metal erased, or the metal) go too,
     * at the end of the step, so a step that moves their bonds elsewhere keeps them.
     */
    dropLoneCentres(before) {
        const ends = new Set();
        for (const [key, was] of before) {
            if (key[0] !== 'b')
                continue;
            const now = this.bonds.get(Number(key.slice(1)));
            for (const b of [was, now])
                if (b) {
                    ends.add(b.a1);
                    ends.add(b.a2);
                }
        }
        for (const id of ends)
            if (this.atoms.get(id)?.multi && !this.degree(id))
                this.removeAtom(id);
    }
    /**
     * Put the change counter back to `version`, once the drawing itself is back as it was then (a
     * step made only to write the file, and given up). Nothing that worked out something from the
     * drawing in between may keep it.
     */
    restoreVersion(version) {
        this.version = version;
        this.restores++;
        this.boundsMemo = null;
        this.nhMemo = null;
        this.longMemo = null;
        this.chartMemo = null;
        forgetAromaticRings(this);
    }
    /** Give up the step being made: what it changed goes back as it was, with nothing to undo or redo. */
    abandon() {
        const tx = this.tx;
        if (!tx)
            return;
        this.tx = null;
        if (tx.before.size)
            this.apply(tx.before);
    }
    /** Run `fn` inside one undoable step. */
    edit(label, fn) {
        const outer = this.tx !== null;
        this.begin(label);
        try {
            return fn();
        }
        finally {
            if (!outer)
                this.commit();
        }
    }
    /**
     * Changes worked out after the last step finished (a caption's masses, from the chemistry
     * engine): they join that step, so one undo takes back both. With nothing to join, they make
     * a step of their own.
     */
    amend(label, fn, onto) {
        if (this.tx) {
            fn();
            return;
        }
        // (onto: the step this belongs to; another on top of it, or it undone, and this is a step of its own;
        // coordinators #932, from #916)
        const top = this.undoStack[this.undoStack.length - 1];
        const last = onto === undefined || top === onto ? top : undefined;
        this.begin(label);
        const tx = this.tx;
        try {
            fn();
            if (tx.before.size)
                followPins(this, tx.before);
            if (tx.before.size && this.beforeCommit)
                this.beforeCommit(new Map(tx.before));
            if (tx.before.size) {
                const changed = forgetGoneAtoms(this, tx.before);
                if (changed.size && this.afterForget)
                    this.afterForget(changed);
            }
        }
        finally {
            this.tx = null;
        }
        if (!tx.before.size)
            return;
        // a change made after an undo: what was undone can't be redone over it any more (as commit does)
        this.redoStack.length = 0;
        if (!last) {
            for (const key of tx.before.keys())
                tx.after.set(key, this.snapshot(key));
            this.undoStack.push(tx);
            this.onCommit?.();
        }
        else {
            for (const [key, was] of tx.before) {
                if (!last.before.has(key))
                    last.before.set(key, was);
                last.after.set(key, this.snapshot(key));
            }
            // no new step: a listener counting steps (Slides' undo across slides) must not count one
            this.amends++;
            this.onAmend?.();
        }
    }
    /**
     * Take back `step`, the newest step, as if it had never been made, with nothing to redo (a text
     * box Add Caption made, left empty). False, with nothing changed, when it is not the newest.
     */
    dropStep(step) {
        if (this.tx || !step || this.topStep !== step)
            return false;
        const e = this.undoStack.pop();
        this.apply(e.before);
        this.onDrop?.();
        return true;
    }
    /** The things the last undo or redo put back (keys such as "a12"), for selecting them. */
    lastApplied = [];
    /** The mark (see markStep) on the side of the step the last undo or redo went back to. */
    lastMark = undefined;
    /** The newest undo step, as a token: compare it before and after an edit to see if one was made. */
    get topStep() { return this.undoStack[this.undoStack.length - 1]; }
    /**
     * Note what the editor had highlighted before and after the newest step, so an undo or redo
     * of it can put the highlight back (keyboard building carries on where it was).
     */
    markStep(before, after) {
        const top = this.undoStack[this.undoStack.length - 1];
        if (top && !this.tx)
            top.marks = { before, after };
    }
    /** A step is still being made (a drag): Undo and Redo wait for it. */
    get inStep() { return !!this.tx; }
    canUndo() { return this.undoStack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }
    /** The name of the step Undo (or Redo) would take back, such as "Add Ring" ('' with none). */
    get undoLabel() { return this.undoStack[this.undoStack.length - 1]?.label ?? ''; }
    get redoLabel() { return this.redoStack[this.redoStack.length - 1]?.label ?? ''; }
    /** Developer ▸ Command Log: the names of the undo steps, newest first, and of the redo steps. */
    undoLabels() { return this.undoStack.map((e) => e.label ?? '').reverse(); }
    redoLabels() { return this.redoStack.map((e) => e.label ?? '').reverse(); }
    /** How many undo steps were made since `token` (topStep then) was the newest; -1 when it has gone (undone). */
    stepsSince(token) {
        if (this.undoStack[this.undoStack.length - 1] === token)
            return 0;
        for (let i = this.undoStack.length - 1; i >= 0; i--)
            if (this.undoStack[i] === token)
                return this.undoStack.length - 1 - i;
        return token === undefined ? this.undoStack.length : -1;
    }
    undo() {
        // not while a step is still being made (a drag): it would be undone half-way and lost
        if (this.tx)
            return false;
        const e = this.undoStack.pop();
        if (!e)
            return false;
        this.apply(e.before);
        this.lastApplied = [...e.before.keys()];
        this.lastMark = e.marks?.before;
        this.redoStack.push(e);
        return true;
    }
    redo() {
        if (this.tx)
            return false;
        const e = this.redoStack.pop();
        if (!e)
            return false;
        this.apply(e.after);
        this.lastApplied = [...e.after.keys()];
        this.lastMark = e.marks?.after;
        this.undoStack.push(e);
        return true;
    }
    apply(states) {
        // Bonds removed first and atoms restored first, so adjacency stays consistent.
        const keys = [...states.keys()].sort((a, b) => order(a) - order(b));
        const back = new Set();
        for (const key of keys) {
            const kind = key[0];
            const id = Number(key.slice(1));
            const st = states.get(key) ?? null;
            if (st && kind !== 'y' && !this.mapOf(kind).has(id))
                back.add(kind);
            this.rawSet(kind, id, st ? clone(st) : null);
        }
        // objects put back go back to their places in the drawing's order (not to its end)
        for (const kind of back) {
            const m = this.mapOf(kind), born = this.born[kind];
            if (!born)
                continue;
            const all = [...m.entries()];
            const at = (id) => born.get(id) ?? Infinity;
            all.sort((p, q) => at(p[0]) - at(q[0]));
            m.clear();
            for (const [id, e] of all)
                m.set(id, e);
        }
        this.version++;
        function order(k) {
            // atoms before bonds when restoring
            return k[0] === 'y' ? -1 : k[0] === 'a' ? 0 : k[0] === 'b' ? 1 : 2;
        }
    }
    snapshot(key) {
        const kind = key[0];
        const id = Number(key.slice(1));
        if (kind === 'y')
            return (id === PAGE_ENTRY ? { page: copyPage(this.page) } : id === GUIDES_ENTRY ? { guides: copyGuides(this.guides) } : id === KEPT_ENTRY ? { kept: copyKept(this.kept) } : clone(this.style));
        const e = this.mapOf(kind).get(id);
        return e ? clone(e) : null;
    }
    touch(kind, id) {
        if (!this.tx)
            throw new Error('Document changes must happen inside an edit');
        // a bulk change is never undone: nothing to remember (a big file opens faster)
        if (this.tx.bulk) {
            this.version++;
            return;
        }
        const key = kind + id;
        if (!this.tx.before.has(key))
            this.tx.before.set(key, this.snapshot(key));
        this.version++;
    }
    /** Add ChemDraw objects to keep with the drawing (a paste's), as part of the edit going on, so Undo takes them back with it. */
    addKept(items) {
        if (!items.length)
            return;
        this.touch('y', KEPT_ENTRY);
        this.kept = [...this.kept, ...copyKept(items)];
    }
    /** Change the drawing style (bond length, line widths, fonts), as part of the edit going on. */
    setStyle(st) {
        this.touch('y', 0);
        this.style = { ...st };
        this.allDirty = true;
    }
    /** Change the page (File ▸ Page Setup, a page edge fixed or freed), as part of the edit going on. */
    setPage(p) {
        this.touch('y', PAGE_ENTRY);
        this.page = copyPage(p);
        this.allDirty = true;
    }
    /**
     * Change the drawing's guides (add, move, clear, their ticks, snapping and look), as part of the
     * edit going on, so each change to them is one step of Undo.
     */
    setGuides(g) {
        this.touch('y', GUIDES_ENTRY);
        this.guides = copyGuides(g);
    }
    mapOf(kind) {
        switch (kind) {
            case 'y': return new Map();
            case 'a': return this.atoms;
            case 'b': return this.bonds;
            case 'c': return this.captions;
            case 'r': return this.arrows;
            case 's': return this.shapes;
        }
    }
    /** Low-level set used by undo/redo and the public mutators; keeps indexes in sync. */
    markDirty(kind, e) {
        if (!e)
            return;
        const pt = (x, y) => this.dirtyRects.push({ x1: x, y1: y, x2: x, y2: y });
        // a bond's whole length, so the tiles along a long one are drawn again however short the longest bond is now
        const span = (p, q) => this.dirtyRects.push({ x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) });
        if (kind === 'a') {
            const a = e;
            pt(a.x, a.y);
            for (const bid of this.adj.get(a.id) ?? []) {
                const b = this.bonds.get(bid), q = b && this.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
                if (q)
                    span(a, q);
                // a hapto bond may be drawn to each of its point's atoms
                for (const m of q?.multi ?? []) {
                    const r = this.atoms.get(m);
                    if (r)
                        span(a, r);
                }
            }
            // and the bonds to a multicentre point this atom is part of
            for (const c of this.centresOf.get(a.id) ?? [])
                for (const bid of this.adj.get(c) ?? []) {
                    const b = this.bonds.get(bid), q = b && this.atoms.get(b.a1 === c ? b.a2 : b.a1);
                    if (q)
                        span(a, q);
                }
        }
        else if (kind === 'b') {
            const b = e;
            const p = this.atoms.get(b.a1), q = this.atoms.get(b.a2);
            if (p && q)
                span(p, q);
            else if (p)
                pt(p.x, p.y);
            else if (q)
                pt(q.x, q.y);
            for (const [x, y] of [[p, q], [q, p]])
                for (const m of x?.multi ?? []) {
                    const r = this.atoms.get(m);
                    if (r && y)
                        span(y, r);
                }
        }
        else if (kind === 'c')
            this.dirtyCaptions.push(e);
        else if (kind === 'r') {
            const r = e;
            const pad = r.sweep || r.bez ? Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y) * (r.bez ? 1.5 : 1) : r.headWidth + 2;
            this.dirtyRects.push({ x1: Math.min(r.tail.x, r.head.x) - pad, y1: Math.min(r.tail.y, r.head.y) - pad, x2: Math.max(r.tail.x, r.head.x) + pad, y2: Math.max(r.tail.y, r.head.y) + pad });
            // an arc bent far round (past about 250°) reaches further from its chord than that: its own points too
            if (r.sweep || r.bez) {
                let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
                for (const q of arrowPoints(r, 24)) {
                    x1 = Math.min(x1, q.x);
                    y1 = Math.min(y1, q.y);
                    x2 = Math.max(x2, q.x);
                    y2 = Math.max(y2, q.y);
                }
                const m = (r.headWidth || 0) + (r.lineWidth ?? 1) + 4;
                if (x1 <= x2)
                    this.dirtyRects.push({ x1: x1 - m, y1: y1 - m, x2: x2 + m, y2: y2 + m });
            }
        }
        else {
            // its glow, shadow and reflection reach past its box (and a turned shape's corners stick out):
            // all it paints, as the renderer finds what to draw in a tile (paintedBox)
            const b = paintedBox(e);
            this.dirtyRects.push({ x1: b.x1 - 4, y1: b.y1 - 4, x2: b.x2 + 4, y2: b.y2 + 4 });
        }
    }
    rawSet(kind, id, e) {
        if (kind === 'y') {
            // (guides are drawn over the drawing: nothing under them needs drawing again)
            if (e && id === GUIDES_ENTRY) {
                this.guides = copyGuides(e.guides);
                return;
            }
            // (kept objects aren't drawn)
            if (e && id === KEPT_ENTRY) {
                this.kept = copyKept(e.kept);
                return;
            }
            if (e && id === PAGE_ENTRY)
                this.page = copyPage(e.page);
            else if (e)
                this.style = { ...e };
            this.allDirty = true;
            return;
        }
        if (!this.allDirty) {
            this.markDirty(kind, this.mapOf(kind).get(id));
            this.markDirty(kind, e);
        }
        if (kind === 'a') {
            this.dirtyAtoms.add(id);
            this.noteAtom(id);
            const was = this.atoms.get(id);
            // a moved or removed atom shortens the longest bond only if one of its bonds was that long
            if (was && !this.bondLenStale && !this.bondLenShrunk && (!e || e.x !== was.x || e.y !== was.y)) {
                for (const bid of this.adj.get(id) ?? []) {
                    const bd = this.bonds.get(bid), other = bd && this.atoms.get(bd.a1 === id ? bd.a2 : bd.a1);
                    if (other && Math.hypot(other.x - was.x, other.y - was.y) >= this.maxBondLen - 1e-6) {
                        this.bondLenShrunk = true;
                        break;
                    }
                }
            }
            if (was?.multi)
                this.unlinkCentre(was);
            // (a multicentre point's atoms are drawn by how it is: a ring bonded to a metal is drawn delocalized)
            for (const m of [...(was?.multi ?? []), ...(e?.multi ?? [])])
                this.dirtyAtoms.add(m);
            if (e) {
                this.atoms.set(id, e);
                if (!this.adj.has(id))
                    this.adj.set(id, []);
                this.indexAtom(e);
                if (e.multi)
                    this.linkCentre(e);
                // (an undo or redo that moves an atom back can make one of its bonds the longest)
                if (was && (e.x !== was.x || e.y !== was.y)) {
                    for (const bid of this.adj.get(id) ?? []) {
                        const bd = this.bonds.get(bid);
                        if (bd)
                            this.noteBondLength(bd);
                    }
                }
            }
            else {
                this.atoms.delete(id);
                this.unindexAtom(id);
                this.adj.delete(id);
            }
        }
        else if (kind === 'b') {
            this.dirtyBonds.add(id);
            const old = this.bonds.get(id);
            if (old) {
                this.bondLenShrunk = true;
                this.detach(old.a1, id);
                this.detach(old.a2, id);
                this.dirtyAtoms.add(old.a1);
                this.dirtyAtoms.add(old.a2);
                this.noteAtom(old.a1);
                this.noteAtom(old.a2);
            }
            if (e) {
                const b = e;
                this.dirtyAtoms.add(b.a1);
                this.dirtyAtoms.add(b.a2);
                this.noteAtom(b.a1);
                this.noteAtom(b.a2);
                this.bonds.set(id, b);
                this.attach(b.a1, id);
                this.attach(b.a2, id);
                this.noteBondLength(b);
            }
            else {
                this.bonds.delete(id);
            }
        }
        else {
            const m = this.mapOf(kind);
            if (e)
                m.set(id, e);
            else
                m.delete(id);
        }
        if (e) {
            const born = (this.born[kind] ??= new Map());
            if (!born.has(id))
                born.set(id, ++this.births);
        }
        if (id >= this.nextId)
            this.nextId = id + 1;
    }
    linkCentre(c) {
        for (const m of new Set([...c.multi, ...(c.ringOf ?? [])])) {
            const l = this.centresOf.get(m);
            if (!l)
                this.centresOf.set(m, [c.id]);
            else if (!l.includes(c.id))
                l.push(c.id);
        }
    }
    unlinkCentre(c) {
        for (const m of new Set([...c.multi, ...(c.ringOf ?? [])])) {
            const l = this.centresOf.get(m);
            if (!l)
                continue;
            const i = l.indexOf(c.id);
            if (i >= 0)
                l.splice(i, 1);
            if (!l.length)
                this.centresOf.delete(m);
        }
    }
    /** The middle of a multicentre point's atoms, where it sits (null when none of them are left). */
    centreOf(c) {
        let x = 0, y = 0, n = 0;
        // a variable attachment sits in the middle of its ring
        const ring = c.ringOf?.filter((id) => this.atoms.has(id));
        for (const id of ring && ring.length > 2 ? ring : c.multi ?? []) {
            const a = this.atoms.get(id);
            if (a) {
                x += a.x;
                y += a.y;
                n++;
            }
        }
        return n ? { x: x / n, y: y / n } : null;
    }
    attach(atomId, bondId) {
        let l = this.adj.get(atomId);
        if (!l) {
            l = [];
            this.adj.set(atomId, l);
        }
        if (!l.includes(bondId))
            l.push(bondId);
    }
    detach(atomId, bondId) {
        const l = this.adj.get(atomId);
        if (!l)
            return;
        const i = l.indexOf(bondId);
        if (i >= 0)
            l.splice(i, 1);
    }
    // ---------------------------------------------------------------- spatial index
    indexAtom(a) {
        const key = cellKey(Math.floor(a.x / CELL), Math.floor(a.y / CELL));
        const old = this.atomCell.get(a.id);
        if (old === key)
            return;
        if (old !== undefined)
            this.removeFromCell(old, a.id);
        let l = this.grid.get(key);
        if (!l) {
            l = [];
            this.grid.set(key, l);
        }
        l.push(a.id);
        this.atomCell.set(a.id, key);
    }
    unindexAtom(id) {
        const old = this.atomCell.get(id);
        if (old !== undefined)
            this.removeFromCell(old, id);
        this.atomCell.delete(id);
    }
    removeFromCell(key, id) {
        const l = this.grid.get(key);
        if (!l)
            return;
        const i = l.indexOf(id);
        if (i >= 0) {
            l[i] = l[l.length - 1];
            l.pop();
        }
        if (l.length === 0)
            this.grid.delete(key);
    }
    noteBondLength(b) {
        const p = this.atoms.get(b.a1), q = this.atoms.get(b.a2);
        if (!p || !q)
            return;
        const l = Math.hypot(p.x - q.x, p.y - q.y);
        if (l > this.maxBondLen)
            this.maxBondLen = l;
    }
    /** Atoms within `r` points of p. */
    atomsNear(p, r) {
        const out = [];
        const c0x = Math.floor((p.x - r) / CELL), c1x = Math.floor((p.x + r) / CELL);
        const c0y = Math.floor((p.y - r) / CELL), c1y = Math.floor((p.y + r) / CELL);
        const r2 = r * r;
        if (!cellsCount(c0x, c1x, c0y, c1y)) {
            for (const a of this.atoms.values())
                if ((a.x - p.x) ** 2 + (a.y - p.y) ** 2 <= r2)
                    out.push(a);
            return out;
        }
        for (let cx = c0x; cx <= c1x; cx++) {
            for (let cy = c0y; cy <= c1y; cy++) {
                const l = this.grid.get(cellKey(cx, cy));
                if (!l)
                    continue;
                for (const id of l) {
                    const a = this.atoms.get(id);
                    const dx = a.x - p.x, dy = a.y - p.y;
                    if (dx * dx + dy * dy <= r2)
                        out.push(a);
                }
            }
        }
        return out;
    }
    /** Atoms inside a rectangle. */
    atomsIn(r) {
        const out = [];
        const c0x = Math.floor(r.x1 / CELL), c1x = Math.floor(r.x2 / CELL);
        const c0y = Math.floor(r.y1 / CELL), c1y = Math.floor(r.y2 / CELL);
        if ((c1x - c0x + 1) * (c1y - c0y + 1) > this.grid.size * 2 || !cellsCount(c0x, c1x, c0y, c1y)) {
            for (const a of this.atoms.values())
                if (a.x >= r.x1 && a.x <= r.x2 && a.y >= r.y1 && a.y <= r.y2)
                    out.push(a);
            return out;
        }
        for (let cx = c0x; cx <= c1x; cx++) {
            for (let cy = c0y; cy <= c1y; cy++) {
                const l = this.grid.get(cellKey(cx, cy));
                if (!l)
                    continue;
                for (const id of l) {
                    const a = this.atoms.get(id);
                    if (a.x >= r.x1 && a.x <= r.x2 && a.y >= r.y1 && a.y <= r.y2)
                        out.push(a);
                }
            }
        }
        return out;
    }
    /** Bonds that could lie within `r` of p (candidates; caller checks distance). */
    bondsNear(p, r) {
        const longest = this.maxBondLength;
        const reach = Math.min(longest, LONG_BOND) / 2 + r;
        const seen = new Set();
        const out = [];
        for (const a of this.atomsNear(p, reach)) {
            for (const bid of this.adj.get(a.id) ?? []) {
                if (seen.has(bid))
                    continue;
                seen.add(bid);
                out.push(this.bonds.get(bid));
            }
        }
        // the middle of a bond longer than the search reaches is far from both its atoms: such bonds
        // (few, and only in drawings that have one) are kept in a list of their own, checked by their box
        if (longest > LONG_BOND) {
            for (const b of this.longBonds()) {
                if (seen.has(b.id))
                    continue;
                const u = this.atoms.get(b.a1), v = this.atoms.get(b.a2);
                if (p.x < Math.min(u.x, v.x) - r || p.x > Math.max(u.x, v.x) + r || p.y < Math.min(u.y, v.y) - r || p.y > Math.max(u.y, v.y) + r)
                    continue;
                seen.add(b.id);
                out.push(b);
            }
        }
        return out;
    }
    chartMemo = null;
    /**
     * The arrows that are part of a chart or diagram drawn in a frame (an energy diagram's, a
     * torsional energy chart's, a TLC plate's, a Newman projection's, a SmartArt diagram's), found
     * again only when the drawing has changed: a scheme asks for each of its arrows (chartArrow).
     */
    chartArrowIds() {
        if (this.chartMemo?.version === this.version)
            return this.chartMemo.ids;
        const ids = new Set();
        for (const s of this.shapes.values())
            if (isChartFrame(s))
                for (const a of s.frame.arrows)
                    ids.add(a);
        this.chartMemo = { version: this.version, ids };
        return ids;
    }
    longMemo = null;
    /**
     * Bonds longer than LONG_BOND (worked out again only when the drawing has changed): a search that
     * looks round a point for bonds' atoms only as far as LONG_BOND checks these too.
     */
    longBonds() {
        if (this.longMemo?.version === this.version)
            return this.longMemo.bonds;
        const bonds = [];
        for (const b of this.bonds.values()) {
            const u = this.atoms.get(b.a1), v = this.atoms.get(b.a2);
            if (u && v && Math.hypot(u.x - v.x, u.y - v.y) > LONG_BOND)
                bonds.push(b);
        }
        this.longMemo = { version: this.version, bonds };
        return bonds;
    }
    // ---------------------------------------------------------------- mutators
    addAtom(x, y, z = 6, extra = {}) {
        const id = extra.id ?? this.newId();
        this.touch('a', id);
        const a = { id, x, y, z, label: null, charge: 0, isotope: 0, just: 'auto', ...extra };
        this.rawSet('a', id, a);
        return a;
    }
    updateAtom(id, patch) {
        const a = this.atoms.get(id);
        if (!a)
            return;
        this.touch('a', id);
        const n = { ...a, ...patch, id };
        if (n.label !== a.label && !('ringH' in patch))
            delete n.ringH;
        // a contracted label's group belongs to the label it was made with: new label text (typed,
        // replaced, pasted or set in the Properties pane) stands for what it says, not the old group (#351)
        // (the mass number it kept was the group's attachment atom's: [13CH2]CC contracted as a label, #351)
        if ('label' in patch && n.label !== a.label && !('group' in patch)) {
            if (a.group && !('isotope' in patch))
                n.isotope = 0;
            delete n.group;
        }
        // a multicentre point always sits in the middle of its atoms, wherever it is asked to go
        if (n.multi) {
            const c = this.centreOf(n);
            if (c) {
                n.x = c.x;
                n.y = c.y;
            }
        }
        this.rawSet('a', id, n);
        if ('label' in patch && n.label !== a.label) {
            // the label characters its bonds met (ChemDraw's BeginAttach/EndAttach) no longer name the same ones
            for (const bid of this.adj.get(id) ?? []) {
                const b = this.bonds.get(bid);
                const key = b?.a1 === id ? 'beginAttach' : 'endAttach';
                if (!b || b[key] === undefined)
                    continue;
                this.touch('b', bid);
                const next = { ...b };
                delete next[key];
                this.rawSet('b', bid, next);
            }
        }
        if (n.x !== a.x || n.y !== a.y || patch.multi) {
            for (const bid of this.adj.get(id) ?? [])
                this.noteBondLength(this.bonds.get(bid));
            for (const c of [...(this.centresOf.get(id) ?? [])])
                this.updateAtom(c, {});
        }
    }
    moveAtoms(ids, dx, dy) {
        const list = [...ids];
        const doubles = this.depthDoubles(list);
        for (const id of list) {
            const a = this.atoms.get(id);
            // (a 3-D place kept with it, in the page's frame, moves with it: see Atom.xyz)
            if (a)
                this.updateAtom(id, { x: a.x + dx, y: a.y + dy, ...(a.xyz ? { xyz: [a.xyz[0] + dx, a.xyz[1] + dy, a.xyz[2]] } : {}) });
        }
        if (doubles.length)
            this.recheckDepthDoubles(doubles, new Set(list));
    }
    /**
     * The double bonds by the atoms `ids` drawn in perspective (both ends and the first other
     * neighbour of each, by id, with depths: as keepDepthDoubles in the molfile reads them), with
     * where those four atoms are now. See recheckDepthDoubles.
     */
    depthDoubles(ids) {
        if (!ids.some((id) => this.atoms.get(id)?.depth !== undefined))
            return [];
        const near = new Set(ids);
        for (const id of ids)
            for (const o of this.neighbors(id))
                near.add(o.id);
        const out = [];
        const seen = new Set();
        for (const id of near)
            for (const bid of this.adj.get(id) ?? []) {
                const b = this.bonds.get(bid);
                if (b.order !== 2 || seen.has(bid))
                    continue;
                seen.add(bid);
                const first = (end, partner) => this.neighbors(end).map((a) => a.id).filter((o) => o !== partner).sort((p, q) => p - q)[0];
                const four = [b.a1, b.a2, first(b.a1, b.a2), first(b.a2, b.a1)];
                const at = four.map((k) => (k === undefined ? undefined : this.atoms.get(k)));
                if (at.some((a) => a?.depth === undefined))
                    continue;
                out.push({ bond: bid, four, was: at.map((a) => [a.x, a.y, a.depth]) });
            }
        return out;
    }
    /**
     * A group moved across a double bond's line in the page by hand (or the line moved past it)
     * changes the bond's E or Z, as the picture shows. Depths kept from a turn, or from a chair or
     * boat beside it, would still say the old one where the molfile reads E or Z from depths (the
     * bond seen nearly edge-on, or beside a chair or boat: keepDepthDoubles), so the moved neighbour's
     * depth is set to the nearest that reads the other way round in 3-D too (a later turn keeps it),
     * or dropped (the picture then decides) where none does. Review of #795.
     */
    recheckDepthDoubles(doubles, moved) {
        // cis (1) or trans (−1) as the picture shows it: the two neighbours on one side of the bond's line or not
        const picture = (p) => {
            const side = (k) => Math.sign((p[1][0] - p[0][0]) * (p[k][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[k][0] - p[0][0]));
            return side(2) * side(3);
        };
        const read = (p) => { const ct = cisTrans3d(p[0], p[1], p[2], p[3]); return ct === 'c' ? 1 : ct === 't' ? -1 : 0; };
        for (const { bond, four, was } of doubles) {
            const at = four.map((k) => this.atoms.get(k));
            if (!this.bonds.has(bond) || at.some((a) => a?.depth === undefined))
                continue;
            const now = at.map((a) => [a.x, a.y, a.depth]);
            const p0 = picture(was), p1 = picture(now);
            if (!p0 || !p1 || p0 === p1)
                continue;
            // (E or Z as the picture now shows it)
            const want = p1;
            // the neighbour to set: one that moved (or the first)
            const k = moved.has(four[2]) || !moved.has(four[3]) ? 2 : 3;
            const L = Math.hypot(was[1][0] - was[0][0], was[1][1] - was[0][1], was[1][2] - was[0][2]) || 1;
            // (the depth nearest the one that puts it in the plane of the bond and the other end's
            // neighbour, so a flat alkene stays flat and a later turn's picture shows what its depths
            // say; within two bonds of where it was)
            const [e, f, o] = k === 2 ? [now[0], now[1], now[3]] : [now[1], now[0], now[2]];
            const ax = [f[0] - e[0], f[1] - e[1], f[2] - e[2]], ov = [o[0] - e[0], o[1] - e[1], o[2] - e[2]];
            const nrm = [ax[1] * ov[2] - ax[2] * ov[1], ax[2] * ov[0] - ax[0] * ov[2], ax[0] * ov[1] - ax[1] * ov[0]];
            const z0 = now[k][2];
            const flat = Math.abs(nrm[2]) > 0.05 * Math.hypot(...nrm) ? e[2] - (nrm[0] * (now[k][0] - e[0]) + nrm[1] * (now[k][1] - e[1])) / nrm[2] : z0;
            const zs = [flat, z0];
            for (let j = 1; j <= 40; j++)
                zs.push(z0 + j * L / 20, z0 - j * L / 20);
            const near = zs.filter((z) => Math.abs(z - z0) <= 2 * L).sort((p, q) => Math.abs(p - flat) - Math.abs(q - flat));
            const best = near.find((z) => read(now.map((v, i) => (i === k ? [v[0], v[1], z] : v))) === want);
            if (best !== now[k][2])
                this.updateAtom(four[k], { depth: best });
        }
    }
    removeAtom(id) {
        if (!this.atoms.has(id))
            return;
        for (const bid of [...(this.adj.get(id) ?? [])])
            this.removeBond(bid);
        const centres = [...(this.centresOf.get(id) ?? [])];
        this.touch('a', id);
        this.rawSet('a', id, null);
        // a multicentre point loses the atom, and goes once fewer than two are left
        for (const c of centres) {
            const ca = this.atoms.get(c);
            if (!ca?.multi)
                continue;
            const rest = ca.multi.filter((m) => m !== id && this.atoms.has(m));
            const ring = ca.ringOf?.filter((m) => m !== id && this.atoms.has(m));
            if (rest.length < 2)
                this.removeAtom(c);
            else
                this.updateAtom(c, { multi: rest, ...(ca.ringOf ? { ringOf: ring } : {}) });
        }
    }
    addBond(a1, a2, order = 1, display = 'solid', extra = {}) {
        // an atom typed on its own with the Text tool (N or NH2: just what is written) is an atom
        // like any other once it is bonded, its hydrogens worked out and shown (benzene on N is pyridine)
        for (const at of [a1, a2]) {
            const a = this.atoms.get(at);
            if (a?.asTyped)
                this.updateAtom(at, { asTyped: undefined, ...(a.label && ELEMENT_WITH_H.exec(a.label)?.[1] === SYMBOLS[a.z] ? { label: null } : {}) });
        }
        const id = extra.id ?? this.newId();
        this.touch('b', id);
        const b = { id, a1, a2, order, display, dpos: 'auto', ...extra };
        // (a second line is a double bond's: one given for another order is not kept, as updateBond has it)
        if (b.order !== 2)
            delete b.line2;
        this.rawSet('b', id, b);
        return b;
    }
    updateBond(id, patch) {
        const b = this.bonds.get(id);
        if (!b)
            return;
        this.touch('b', id);
        const next = { ...b, ...patch, id };
        // (a ChemDraw order kept from the file goes once the bond is given another order)
        if (next.order !== b.order && !('fileOrder' in patch))
            delete next.fileOrder;
        // (a chair's wavy bond given a look by hand, wavy again too, or another order, is no longer the
        // chair's; a recolor or another change that leaves its look keeps it)
        if (('display' in patch || 'order' in patch) && !('shapeWavy' in patch))
            delete next.shapeWavy;
        // (a single bond's face the chair noted as not given is given once a wedge is drawn on it; any
        // other look, plain bold say, gives no face and keeps the note; a ring S=O's =O keeps its note,
        // as Bond.faceGuessed says)
        if ('display' in patch && next.order === 1 && !('faceGuessed' in patch)
            && (next.display === 'wedge' || next.display === 'hashWedge' || next.display === 'hollowWedge'))
            delete next.faceGuessed;
        if ('faceGuessed' in patch && !patch.faceGuessed)
            delete next.faceGuessed;
        if ('fileOrder' in patch && patch.fileOrder === undefined)
            delete next.fileOrder;
        // (a dashed, bold or hashed second line is a double bond's: a bond given another order loses it, so it doesn't come back when the bond is made double again)
        if (('order' in patch || 'line2' in patch) && next.order !== 2 && next.line2)
            delete next.line2;
        if ((next.a1 !== b.a1 || next.a2 !== b.a2) && !('beginAttach' in patch) && !('endAttach' in patch)) {
            // the label characters a bond meets go with their atoms: swapped with the ends, dropped for a new atom
            const at = (a) => (a === b.a1 ? b.beginAttach : a === b.a2 ? b.endAttach : undefined);
            const s = at(next.a1), e = at(next.a2);
            delete next.beginAttach;
            delete next.endAttach;
            if (s)
                next.beginAttach = s;
            if (e)
                next.endAttach = e;
        }
        this.rawSet('b', id, next);
    }
    removeBond(id) {
        if (!this.bonds.has(id))
            return;
        this.touch('b', id);
        this.rawSet('b', id, null);
    }
    addCaption(c) {
        const id = c.id ?? this.newId();
        this.touch('c', id);
        const cap = { ...c, id };
        this.rawSet('c', id, cap);
        return cap;
    }
    updateCaption(id, patch) {
        const c = this.captions.get(id);
        if (!c)
            return;
        this.touch('c', id);
        this.rawSet('c', id, { ...c, ...patch, id });
    }
    removeCaption(id) {
        if (!this.captions.has(id))
            return;
        this.touch('c', id);
        this.rawSet('c', id, null);
    }
    addArrow(a) {
        const id = a.id ?? this.newId();
        this.touch('r', id);
        const arr = arcInBounds({ ...a, id });
        this.rawSet('r', id, arr);
        return arr;
    }
    updateArrow(id, patch) {
        const a = this.arrows.get(id);
        if (!a)
            return;
        this.touch('r', id);
        this.rawSet('r', id, arcInBounds({ ...a, ...patch, id }));
    }
    removeArrow(id) {
        if (!this.arrows.has(id))
            return;
        this.touch('r', id);
        this.rawSet('r', id, null);
    }
    addShape(s) {
        const id = s.id ?? this.newId();
        this.touch('s', id);
        const sh = { ...s, id };
        this.rawSet('s', id, sh);
        return sh;
    }
    updateShape(id, patch) {
        const s = this.shapes.get(id);
        if (!s)
            return;
        this.touch('s', id);
        this.rawSet('s', id, { ...s, ...inkPatch(s, patch), id });
        this.followGlue(id);
    }
    removeShape(id) {
        if (!this.shapes.has(id))
            return;
        this.touch('s', id);
        this.rawSet('s', id, null);
        this.followGlue(id);
    }
    /** Connectors stuck to a shape follow it when it moves or changes size, and come loose when it goes. */
    followGlue(id) {
        const s = this.shapes.get(id);
        for (const r of this.arrows.values()) {
            if (r.from?.shape !== id && r.to?.shape !== id)
                continue;
            const patch = {};
            if (r.from?.shape === id) {
                if (s)
                    patch.tail = gluePoint(s, r.from.port);
                else
                    patch.from = undefined;
            }
            if (r.to?.shape === id) {
                if (s)
                    patch.head = gluePoint(s, r.to.port);
                else
                    patch.to = undefined;
            }
            this.updateArrow(r.id, patch);
        }
    }
    /** Replace the whole document (e.g. after opening a file). Clears undo history. */
    loadFrom(other, own = false) {
        // `own`: `other` is thrown away afterwards, so its things are taken rather than copied
        const take = (e) => (own ? e : clone(e));
        this.style = { ...other.style };
        this.background = other.background;
        this.page = other.page && { ...other.page };
        this.guides = copyGuides(other.guides);
        this.source = other.source;
        this.kept = other.kept.slice();
        this.nextId = Math.max(this.nextId, other.nextId);
        this.atoms.clear();
        this.bonds.clear();
        this.captions.clear();
        this.arrows.clear();
        this.shapes.clear();
        this.adj.clear();
        this.centresOf.clear();
        this.grid.clear();
        this.atomCell.clear();
        this.maxBondLen = 0;
        this.bondLenStale = false;
        this.bondLenShrunk = false;
        for (const a of other.atoms.values())
            this.rawSet('a', a.id, take(a));
        for (const b of other.bonds.values())
            this.rawSet('b', b.id, take(b));
        for (const c of other.captions.values())
            this.rawSet('c', c.id, take(c));
        for (const r of other.arrows.values())
            this.rawSet('r', r.id, arcInBounds(take(r)));
        for (const s of other.shapes.values())
            this.rawSet('s', s.id, take(s));
        this.undoStack.length = 0;
        this.redoStack.length = 0;
        this.allDirty = true;
        for (const w of this.watches) {
            w.all = true;
            w.ids.clear();
        }
        this.version++;
    }
    /**
     * Which drawing this document holds now: the same object until swap() brings another one in (and
     * again once it comes back), so work that waits (the chemistry engine, a dialog, the network) can
     * check it still has the drawing it started on.
     */
    get contentsKey() { return this.atoms; }
    /**
     * Exchange everything drawn, with its style, file, the ChemDraw objects kept for writing back
     * (`kept`, so they are saved with their own drawing) and undo history, with another document. A
     * slide deck keeps each slide in a document of its own and swaps the one being edited into
     * this one, so the editor, the checks and the chemistry engine always work on this document.
     * Watchers, live stereo labels and the commit hook stay with this document.
     */
    swap(other) {
        if (this.tx || other.tx)
            throw new Error('Cannot swap documents in the middle of an edit');
        const fields = ['style', 'background', 'page', 'guides', 'source', 'kept', 'textStyles', 'atoms', 'bonds', 'captions', 'arrows', 'shapes', 'adj', 'centresOf',
            'grid', 'atomCell', 'maxBondLen', 'bondLenStale', 'bondLenShrunk', 'undoStack', 'redoStack', 'born'];
        const a = this, b = other;
        for (const f of fields) {
            const t = a[f];
            a[f] = b[f];
            b[f] = t;
        }
        // ids stay unique across both, so things moved between them never clash
        this.nextId = other.nextId = Math.max(this.nextId, other.nextId);
        this.births = other.births = Math.max(this.births, other.births);
        for (const d of [this, other]) {
            d.allDirty = true;
            d.dirtyAtoms.clear();
            d.dirtyBonds.clear();
            d.dirtyRects.length = 0;
            d.dirtyCaptions.length = 0;
            for (const w of d.watches) {
                w.all = true;
                w.ids.clear();
            }
            d.version++;
        }
    }
    /** A copy of everything drawn, to put back later with `restoreContents`. */
    contents() {
        return {
            atoms: [...this.atoms.values()].map(clone), bonds: [...this.bonds.values()].map(clone), captions: [...this.captions.values()].map(clone),
            arrows: [...this.arrows.values()].map(clone), shapes: [...this.shapes.values()].map(clone),
        };
    }
    /** Put back what `contents` copied, outside the undo history (the slide deck's own history does this). */
    restoreContents(c) {
        this.bulk(() => {
            for (const id of [...this.bonds.keys()])
                this.rawSet('b', id, null);
            for (const id of [...this.atoms.keys()])
                this.rawSet('a', id, null);
            for (const k of ['c', 'r', 's'])
                for (const id of [...this.mapOf(k).keys()])
                    this.rawSet(k, id, null);
            for (const a of c.atoms)
                this.rawSet('a', a.id, clone(a));
            for (const b of c.bonds)
                this.rawSet('b', b.id, clone(b));
            for (const x of c.captions)
                this.rawSet('c', x.id, clone(x));
            for (const x of c.arrows)
                this.rawSet('r', x.id, arcInBounds(clone(x)));
            for (const x of c.shapes)
                this.rawSet('s', x.id, clone(x));
        });
        this.allDirty = true;
    }
    /**
     * Build without undo tracking (file loading, tests). What names an atom it takes away is not
     * tidied, as a finished step's is (chem/gone-atoms.ts says why).
     */
    bulk(fn) {
        // a step already open (a drag) is kept as it was, not folded into this or closed by it
        const outer = this.tx;
        this.tx = null;
        this.begin('bulk');
        this.tx.bulk = true;
        try {
            fn();
        }
        finally {
            this.tx = outer;
            this.version++;
        }
    }
    // ---------------------------------------------------------------- queries
    neighbors(atomId) {
        const out = [];
        for (const bid of this.adj.get(atomId) ?? []) {
            const b = this.bonds.get(bid);
            const other = b.a1 === atomId ? b.a2 : b.a1;
            const a = this.atoms.get(other);
            if (a)
                out.push(a);
        }
        return out;
    }
    bondBetween(a1, a2) {
        for (const bid of this.adj.get(a1) ?? []) {
            const b = this.bonds.get(bid);
            if ((b.a1 === a1 && b.a2 === a2) || (b.a1 === a2 && b.a2 === a1))
                return b;
        }
        return undefined;
    }
    degree(atomId) {
        return this.adj.get(atomId)?.length ?? 0;
    }
    /**
     * Bond orders plus any radical electrons: what an atom's hydrogens are worked out from. Bonds
     * to metals count only as far as the atom's next normal valence has room for them, as the rest
     * are its lone pairs given to the metal: PPh₃ on a metal stays P (not PH), a chloride bridging
     * two metals stays Cl, a methyl on one is still CH₃, and a phosphonate's P(=O)(OEt)₂ or a
     * sulfonyl's SO₂R on one gains no H (its bond to the metal makes up P(V) or S(VI)).
     */
    valenceSum(atomId) {
        const a = this.atoms.get(atomId);
        const rad = a ? radicalElectrons(a) : 0;
        let own = 0, toMetal = 0, aromatic = 0;
        for (const bid of this.adj.get(atomId) ?? []) {
            const b = this.bonds.get(bid);
            if (outsideValence(b))
                continue;
            if (isMetalAtom(this.atoms.get(b.a1 === atomId ? b.a2 : b.a1)))
                toMetal += b.order;
            else {
                own += b.order;
                if (b.order === 1.5)
                    aromatic++;
            }
        }
        // A neutral ring chalcogen or a charged carbon in an odd-sized carbocyclic ring (cyclopentadienide,
        // tropylium) can have single bonds in its aromatic ring; a phenyl anion's or cation's, or a
        // 2-thienyl anion's (its S brings the lone pair), keeps a double bond. A single 1.5 bond still counts in full.
        if (a && !a.label && (aromaticCarbonIon(a.z, a.charge, aromatic) && this.inOddAromaticRing(atomId)
            || aromatic === 2 && !a.charge && AROMATIC_CHALCOGENS.has(a.z)))
            own -= aromatic / 2;
        // so does a ring N between two aromatic bonds that has an H in a Kekulé structure of its ring
        // system (pyrrole's, indole's), not one that has a double bond (pyridine's, imidazole's N3)
        else if (a && aromatic === 2 && own === 3 && !toMetal && !rad && !a.label && !a.charge && (a.z === 7 || a.z === 15) && this.hasRingNH(atomId))
            own -= 1;
        if (toMetal && a && !a.label && !isMetalAtom(a)) {
            const room = metalBondRoom(a.z, own, a.charge, rad);
            if (room !== undefined)
                toMetal = Math.min(toMetal, room);
            // an anion next to a saturated onium (the C⁻ of a phosphonium ylide, Pd–CH₂⁻–P⁺Me₃, or the N⁻ of
            // an iminophosphorane) gives the metal its lone pair: an L donor like PR₃ (Miessler, Fischer and
            // Tarr, Inorganic Chemistry, 5th ed., section 13.3.1, Table 13.1), so the bond takes none of its
            // valence and it keeps its hydrogens (CH₂, not CH). An onium with a multiple bond (the N⁺ of an
            // azide, M–N⁻–N⁺≡N, or of a nitro group) is one resonance form of a covalent X ligand instead.
            if (a.charge < 0 && givesPairToMetal(a.z, a.charge, this.metalOrders(atomId), this.nextToOnium(atomId)))
                toMetal = 0;
        }
        // An O or S at the end of a chain bonded η³ to a metal through its middle (a carboxylate's or
        // dithiocarboxylate's O–C–O, CpFe(η³-O2CH)) is one end of the anion's π-system: it carries no
        // hydrogen, as the molfile writer writes it (one O the anion, the other C=O), so it shows O, not OH.
        if (a && own === 1 && !toMetal && !rad && !a.label && !a.charge && this.haptoChalcogenEnd(atomId))
            own += 1;
        // (and the chain's middle atom drawn with single bonds to both ends, the C of formate drawn O–C–O,
        // takes the double bond to one end the writer gives it: CH, not CH2)
        else if (a && !toMetal && !rad && !a.label && !a.charge && this.haptoChalcogenMiddle(atomId))
            own += 1;
        return own + toMetal + rad;
    }
    /**
     * Is the atom the middle of a three-atom chain bonded η³ to a metal, single bonds to both ends,
     * one end of which is an O, S, Se or Te that takes no hydrogen there (haptoChalcogenEnd)?
     */
    haptoChalcogenMiddle(atomId) {
        const centres = this.centresOf.get(atomId);
        if (!centres)
            return false;
        return centres.some((cid) => {
            const c = this.atoms.get(cid);
            if (!c?.multi || c.variable || c.multi.length !== 3)
                return false;
            const ends = c.multi.filter((m) => m !== atomId);
            const toEnds = (this.adj.get(atomId) ?? []).map((bid) => this.bonds.get(bid)).filter((b) => !outsideValence(b) && ends.includes(b.a1 === atomId ? b.a2 : b.a1));
            return toEnds.length === 2 && toEnds.every((b) => b.order === 1) && ends.some((e) => this.haptoChalcogenEnd(e));
        });
    }
    /**
     * Is the atom an O, S, Se or Te with one single bond that ends a three-atom chain bonded η³ to a
     * metal through its middle (valenceSum), one the molfile writer writes out with this atom as the
     * anion or doubly bonded (toMolfile's solve)? Only where that can be done: no atom of the chain
     * charged (the writer leaves such a chain as drawn), and the middle atom and the other end each
     * with room for one more bond by ETA_LIGAND_VALENCE and no double bond out of the chain, so an
     * O–S–O, O–P(CH3)–O or O–O–O chain keeps the hydrogens it had.
     */
    haptoChalcogenEnd(atomId) {
        const a = this.atoms.get(atomId);
        if (![8, 16, 34, 52].includes(a.z) || a.label || a.charge || a.radical)
            return false;
        const centres = this.centresOf.get(atomId);
        if (!centres)
            return false;
        const own = (this.adj.get(atomId) ?? []).map((bid) => this.bonds.get(bid)).filter((b) => !outsideValence(b));
        if (own.length !== 1 || own[0].order !== 1)
            return false;
        const next = own[0].a1 === atomId ? own[0].a2 : own[0].a1;
        /** An uncharged atom of the chain, plain or its bare symbol, with room for one more bond (a double bond in the chain). */
        const room = (id, members) => {
            const x = this.atoms.get(id);
            if (!x || x.charge || (x.label && x.label !== SYMBOLS[x.z]) || !Object.hasOwn(ETA_LIGAND_VALENCE, x.z))
                return false;
            let used = 0;
            for (const bid of this.adj.get(id) ?? []) {
                const b = this.bonds.get(bid);
                const o = b.a1 === id ? b.a2 : b.a1;
                if (outsideValence(b) || isMetalAtom(this.atoms.get(o)))
                    continue;
                if (members.includes(o)) {
                    used += 1;
                    continue;
                }
                if (b.order >= 2)
                    return false;
                used += b.order === 1.5 ? 1 : b.order;
            }
            return used + 1 <= ETA_LIGAND_VALENCE[x.z];
        };
        return centres.some((cid) => {
            const c = this.atoms.get(cid);
            if (!c?.multi || c.variable || c.multi.length !== 3 || !c.multi.includes(next))
                return false;
            const members = c.multi;
            // (the middle is the atom bonded to both ends: the one this atom is bonded to)
            const other = members.find((m) => m !== atomId && m !== next);
            if (!(this.adj.get(next) ?? []).some((bid) => { const b = this.bonds.get(bid); return (b.a1 === next ? b.a2 : b.a1) === other && !outsideValence(b); }))
                return false;
            if (members.some((m) => this.atoms.get(m)?.charge) || !room(next, members) || !room(other, members))
                return false;
            return (this.adj.get(cid) ?? []).some((bid) => { const b = this.bonds.get(bid); return isMetalAtom(this.atoms.get(b.a1 === cid ? b.a2 : b.a1)); });
        });
    }
    /**
     * Does this unlabeled ring N (or P) between two aromatic bonds carry an H, as pyrrole's does and
     * pyridine's doesn't (see systemKekule)? Worked out once per ring system for each version of the drawing.
     */
    hasRingNH(atomId) {
        if (this.nhMemo?.version !== this.version)
            this.nhMemo = { version: this.version, nh: new Map() };
        const memo = this.nhMemo.nh;
        if (!memo.has(atomId)) {
            const found = ringNH(this, atomId);
            memo.set(atomId, false);
            for (const [id, h] of found)
                memo.set(id, h);
        }
        return memo.get(atomId);
    }
    nhMemo = null;
    /** An atom's bonds that count (not dative, ionic or partial): to whom, their order, and whether to a metal. */
    countedBonds(atomId) {
        return (this.adj.get(atomId) ?? []).map((bid) => this.bonds.get(bid)).filter((b) => !outsideValence(b)).map((b) => {
            const other = b.a1 === atomId ? b.a2 : b.a1;
            return { other, order: b.order, metal: isMetalAtom(this.atoms.get(other)) };
        });
    }
    metalOrders(atomId) {
        return this.countedBonds(atomId).filter((b) => b.metal).map((b) => b.order);
    }
    /** Whether an atom is bonded to a saturated onium drawn as an element (chem/elements.ts, saturatedOnium). */
    nextToOnium(atomId) {
        return this.countedBonds(atomId).some(({ other, metal }) => {
            const n = this.atoms.get(other);
            if (metal || !n || n.label)
                return false;
            const bs = this.countedBonds(other);
            return saturatedOnium(n.z, n.charge, bs.map((b) => b.order), bs.some((b) => b.metal));
        });
    }
    bondOrderSum(atomId) {
        let s = 0;
        for (const bid of this.adj.get(atomId) ?? []) {
            const b = this.bonds.get(bid);
            // a dative bond doesn't change either atom's hydrogens (H3N→BF3), nor does a partial bond
            if (outsideValence(b))
                continue;
            s += b.order;
        }
        return s;
    }
    /** Connected atoms of the structure containing `atomId`. */
    fragmentOf(atomId) {
        const seen = new Set([atomId]);
        const stack = [atomId];
        while (stack.length) {
            const id = stack.pop();
            for (const n of this.neighbors(id)) {
                if (!seen.has(n.id)) {
                    seen.add(n.id);
                    stack.push(n.id);
                }
            }
            // a metal bonded to a ring through its middle is one structure with it
            const a = this.atoms.get(id);
            for (const m of [...(a?.multi ?? []), ...(this.centresOf.get(id) ?? [])]) {
                if (!seen.has(m) && this.atoms.has(m)) {
                    seen.add(m);
                    stack.push(m);
                }
            }
        }
        return seen;
    }
    /** All structures as sets of atom ids. */
    fragments() {
        const seen = new Set();
        const out = [];
        for (const id of this.atoms.keys()) {
            if (seen.has(id))
                continue;
            const f = this.fragmentOf(id);
            for (const x of f)
                seen.add(x);
            out.push(f);
        }
        return out;
    }
    /**
     * Whether an atom's smallest ring through one of its aromatic (1.5) bonds has an odd number of
     * atoms and no other π-donor: a carbocyclic ion like cyclopentadienide or tropylium, where the
     * charged carbon brings the ring's lone pair or empty orbital. In a ring with another donor (a
     * thiophene's S, a furan's O, a pyrrole's or N-methylimidazole's N–R, a B, or another charged
     * atom) that atom brings it instead, and the charged carbon keeps its place in a double bond.
     * At a fusion carbon each of its aromatic bonds' rings is looked at, so the answer doesn't depend
     * on the order its bonds were drawn in; rings of up to 9 (cyclononatetraenide) are found.
     */
    inOddAromaticRing(atomId) {
        return this.oddAromaticRings(atomId).some((ring) => !ring.some((id) => id !== atomId && this.ringDonor(id)));
    }
    /**
     * The smallest rings through an atom's counted aromatic bonds (up to 9 atoms), keeping the
     * odd-sized ones. Only counted 1½ bonds between nonmetals can close these rings. (Up to 9 for
     * cyclononatetraenide; Circle Rings, kekulize and circledRingsThroughBond still stop at 8, so a
     * nine-membered ring is counted here but isn't given a circle: chemweavecoordinators#667. Only
     * the smallest ring through each bond is looked at, so at an atom shared by three rings one of
     * them can be missed.)
     */
    oddAromaticRings(atomId) {
        const out = [];
        const aromatic = (b) => ringAromatic(this, b);
        for (const bid of this.adj.get(atomId) ?? []) {
            const ring = this.ringThroughBond(bid, 9, aromatic);
            if (ring && ring.length % 2 === 1)
                out.push(ring);
        }
        return out;
    }
    /** Whether a ring atom can give an aromatic ring two π electrons or an empty orbital (see inOddAromaticRing). */
    ringDonor(id) {
        const a = this.atoms.get(id);
        if (!a)
            return false;
        // A bare N or P symbol follows the element's donor rule. A carbon label such as
        // CMe still takes a ring double bond if it has room after all its bonds are counted.
        const pnictogen = a.z === 7 || a.z === 15;
        if (a.label && (!pnictogen || a.group || a.label !== SYMBOLS[a.z])) {
            // Count the aromatic bonds as singles to see if the label can take a double bond.
            const drawn = this.countedBonds(id).filter((b) => !b.metal)
                .reduce((sum, b) => sum + (b.order === 1.5 ? 1 : b.order), 0);
            return a.charge !== 0 || !ringCarbonLabel(atomLabelGraph(a, 1), drawn);
        }
        if (a.charge || a.z === 5)
            return true;
        if (AROMATIC_CHALCOGENS.has(a.z))
            return true;
        return pnictogen && this.countedBonds(id).length >= 3;
    }
    /** Smallest ring through a bond (atom ids in order) using only accepted bonds if specified. */
    ringThroughBond(bondId, maxSize = 8, accept) {
        const b = this.bonds.get(bondId);
        if (!b || (accept && !accept(b)))
            return null;
        // BFS from a2 back to a1 without using the bond itself.
        const prev = new Map([[b.a2, -1]]);
        let frontier = [b.a2];
        for (let depth = 1; depth < maxSize && frontier.length; depth++) {
            const next = [];
            for (const id of frontier) {
                for (const bid of this.adj.get(id) ?? []) {
                    if (bid === bondId)
                        continue;
                    const bb = this.bonds.get(bid);
                    if (accept && !accept(bb))
                        continue;
                    const o = bb.a1 === id ? bb.a2 : bb.a1;
                    if (prev.has(o))
                        continue;
                    prev.set(o, id);
                    if (o === b.a1) {
                        const path = [o];
                        let cur = id;
                        while (cur !== -1) {
                            path.push(cur);
                            cur = prev.get(cur);
                        }
                        return path; // a1 … a2
                    }
                    next.push(o);
                }
            }
            frontier = next;
        }
        return null;
    }
    bounds() {
        // (asked for by every tile of a repaint, for the page; the same until the drawing changes)
        if (this.boundsMemo?.version === this.version)
            return this.boundsMemo.box && { ...this.boundsMemo.box };
        const box = this.measureBounds();
        this.boundsMemo = { version: this.version, box };
        return box && { ...box };
    }
    boundsMemo = null;
    extentMemo = new WeakMap();
    /**
     * The room a caption takes, as bounds() counts it: its text measured (every line of it), at
     * least the stored width when it has one.
     */
    captionExtent(c) {
        // (a guess past a short caption at the page's edge adds a page; each caption's layout is kept
        // while it, the caption size and the text styles stay the same, so a drag doesn't lay out every one)
        const size = this.style.captionSize, ts = this.textStyles;
        let memo = this.extentMemo.get(c);
        if (!memo || memo.size !== size || memo.ts !== ts) {
            memo = { size, ts, box: layoutText(ts ? { ...c, single: PPT_SINGLE } : c, size, (t, s, _f, st) => arialWidth(t, s, st.includes('bold'))).box };
            this.extentMemo.set(c, memo);
        }
        const b = memo.box;
        const bottom = Math.max(c.y + 4, c.y + b.y2, c.fit && c.boxH ? c.y + b.y1 + c.boxH : -Infinity);
        return { x1: c.x + Math.min(0, b.x1), y1: Math.min(c.y - 10, c.y + b.y1), x2: c.x + (c.width === undefined ? b.x2 : c.width), y2: bottom };
    }
    measureBounds() {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        const grow = (x, y) => { if (x < x1)
            x1 = x; if (y < y1)
            y1 = y; if (x > x2)
            x2 = x; if (y > y2)
            y2 = y; };
        for (const a of this.atoms.values())
            grow(a.x, a.y);
        for (const c of this.captions.values()) {
            const b = this.captionExtent(c);
            grow(b.x1, b.y1);
            grow(b.x2, b.y2);
        }
        for (const r of this.arrows.values())
            for (const p of arrowPoints(r, 12))
                grow(p.x, p.y);
        // (a shape as painted: turned, a bracket's other half, a shadow; #797, from #753)
        for (const s of this.shapes.values()) {
            const b = paintedBox(s);
            grow(b.x1, b.y1);
            grow(b.x2, b.y2);
        }
        if (x1 === Infinity)
            return null;
        return { x1, y1, x2, y2 };
    }
}
/** Whether a finished step leaves everything it touched as it was. */
/**
 * The same data, whatever order their fields were set in (a run's { text, bold } and { bold, text }),
 * a field set to undefined counting as left out.
 */
export function sameData(a, b) {
    if (a === b)
        return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
        return false;
    if (Array.isArray(a) !== Array.isArray(b))
        return false;
    if (Array.isArray(a))
        return a.length === b.length && a.every((x, i) => sameData(x, b[i]));
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => sameData(a[k], b[k]));
}
function unchanged(tx) {
    for (const [key, was] of tx.before) {
        const now = tx.after.get(key) ?? null;
        if (was === now)
            continue;
        if (!was || !now || JSON.stringify(was) !== JSON.stringify(now))
            return false;
    }
    return true;
}
/** The order this program draws for a ChemDraw order it has no bond for (fileOrder): 2.5 as 2, 3.5 as 3, 4.5 to 6 as 4. Null for any other. */
export function fileOrderShown(order) {
    const n = /^\s*\d+(\.\d+)?\s*$/.test(order) ? Number(order) : NaN;
    return [2.5, 3.5, 4.5, 5, 5.5, 6].includes(n) ? Math.min(4, Math.floor(n)) : null;
}
/**
 * The arrow with its arc less than a whole turn, as an arc between two points is (boundSweep): a
 * pasted drawing's or a file's sweep of turns upon turns, or one that is no number, would otherwise
 * be drawn as a huge or misshapen arc, or not at all. Every way an arrow comes into a drawing goes
 * through here, so the screen, hit tests, paths and files all see the same arc. The same object when
 * nothing changes.
 */
export function arcInBounds(a) {
    // (a ChemDraw ellipse's angle is left as it is: its curve is the Bézier pieces made from it, which
    // it must still match to be written back as that arc, and the pieces were made no more than a turn
    // round, as ellipseArcPoints makes them; a file's angle past a turn is brought in range as it is read)
    const sweep = boundSweep(a.sweep ?? 0);
    if (sweep === (a.sweep ?? 0) || (a.sweep === undefined && !sweep))
        return a;
    return { ...a, sweep };
}
