// Cut, copy and paste.
//
// A copy puts the selection on the clipboard in several forms, the most detailed first, so
// each program takes the best one it understands:
//   - the drawing whole, as this app holds it (JSON), so pasting into another window or a later
//     session here keeps everything, even what CDXML has no place for (audit G1-11);
//   - our own CDXML text, which older versions of this app read;
//   - the same drawing as CDX, ChemDraw's format, for pasting into ChemDraw;
//   - an EMF picture, which Word and PowerPoint paste as a sharp, scalable picture; the drawing
//     rides inside it, so copying the picture back out of Word brings back the structure;
//   - a bitmap, for programs that take neither (Paint, chat programs).
// Web pages can only put PNG pictures and text on the clipboard, so on Windows the desktop app
// hands the data to its own clipboard commands (src-tauri/src/clipboard.rs). Elsewhere the
// page's clipboard gets a PNG (and the drawing in a web format where the browser takes one),
// and the drawing itself is kept in memory: pasting that same picture back here gives the drawing.

import { rawBytes } from './raw-bytes';
import { trimEndChars } from '../text/space-runs';
import { copiedThumbs } from './picture-thumb';
import { startsAsCdxml, startsAsSvg, svgStartTag } from './cdxml-sniff';
import { remapField, remapFrames, remapKept, remapStep, type IdMaps, type RefKind } from './remap-refs';
import { turnMorphFor } from '../morph/turn-pairing';
import { soundContents, soundStyle } from './clip-check';
import { freshGroups } from '../editor/groups';
import { NOTHING_TO_COPY } from '../editor/can-run';
import { hasMolfile, listOnly, isStructureText, pastedTable, tableHtml, tableTsv, type PastedRows } from './table-clip';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Doc, enhancedGroupsFor, type MorphStep, type Contents, type OleMark, type PictureFx, type TableData, type Shape } from '../model';
import { withoutBook, type ChartBox } from '../sheet/chart-box';
import type { Vec } from '../geom';
import type { Selection } from '../editor/editor';
import { HIDDEN_ISOTOPE_NOTE, INNER_ISOTOPE_NOTE, keptAbbreviationNote, lostStereoAbbreviationNote, readCdxml, stereoAbbreviationNote } from './cdxml';
import { factNotes } from './chemdraw-notes';
import { xmlChars } from './xml';
import { writeCdxml } from './cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from './cdx';
import { ObjectNotes, readChemdrawObject } from './chemdraw-object';
import { chemdrawInObject } from './ole-object';
import { measureText } from '../render/renderer';
import { fitPasted, typicalBondLength } from './fit-drawing';

export { fitPasted, typicalBondLength };
import { fxDrawingLoading, fxDrawingReady, unreadFills } from '../render/fx-ready';
import { hasFx } from '../render/picture-fx';
import { chartPictureAs } from '../render/chart-box-paint';
import { recordPicture, pictureEmfWithPictures, pictureSvg, pictureCanvas, canvasPng, canvasDib, holdsCroppedPicture, pictureSvgToShare, dropUnreadFx, type Picture } from '../render/picture';
import { turnedSvgImage } from '../render/upright';
import { lookExtent, SHADOWS, type FigureLook } from '../document/document';
import { emfToSvg } from '../render/emf-read';
import { itemBounds, mitersInside, type Item } from '../render/vector';
import { turnItems } from '../document/doc-paint';
import { itemsToEmf, withDrawing, drawingInEmf, type EmfBox } from '../render/emf';
import { drawingInPng, drawingInSvg, withoutDrawing } from './picture-drawing';
import { embedDrawingOf } from './picture-embed';
import { STEREO_LEFT_OUT, stereoLeftOut, stereoReady } from '../chem/off-screen-stereo';
import { isHidden } from '../live/visible';
import { copiedDrawing, extractDrawing, readAsIn } from './extract-drawing';
import type { Held } from '../chem/held-ligand';
export { copiedDrawing, extractDrawing };
import { croppedPixels, showableSrc, turnTrig, turnedPixels, imageSize, dataUrl, fromDataUrl } from '../render/images';
import { clipboardChemistryText } from '../chem/text-molfile';
import { cxSmiles, isReactionSmiles, reactionSmiles, type SpeciesSmiles } from '../chem/reaction-io';
import { plainMeasure, reactionSteps, schemeItems } from '../chem/reaction';
import { captionSpecies, placeSpecies, stepMembers } from '../chem/species';
import { makePin, shapeAxis } from '../chem/pins';
import { smilesMolfile } from '../chem/molfile';
import { hasStereoGroups, smilesOfPolymer } from '../chem/polymer-smiles';
import { drawingSpecies, molfileToSave, queryNotes, writeMolFile } from './chem-formats';
import { pictureScale } from '../document/picture-scale';
import { maxOf } from './min-max';

/** Our own clipboard format: the drawing as CDXML text. */
export const OWN_FORMAT = 'Chem Illustrator CDXML';
/**
 * Our drawing whole, as this app holds it (JSON: its style, page colour and every atom, bond,
 * caption, arrow and shape with all their settings). Read before CDXML, so a copy pasted into
 * another window or a later session loses nothing (audit G1-11). A registered Windows clipboard
 * format; on the web, a format of the page's own where the browser takes one.
 */
export const NATIVE_FORMAT = 'Chemweave Drawing';
export const WEB_NATIVE_FORMAT = 'web application/x-chemweave-drawing';
const NATIVE_VERSION = 1;
/** ChemDraw's clipboard format (a CDX file). */
export const CDX_FORMAT = 'ChemDraw Interchange Format';
/** The formats holding a drawing, best first: ours whole, ours as CDXML, ChemDraw's. */
export const DRAWING_FORMATS = [NATIVE_FORMAT, OWN_FORMAT, CDX_FORMAT];
/** Our drawing on a web page's clipboard, where the browser takes formats of the page's own (Chrome, Edge). */
export const WEB_FORMAT = 'web application/x-chem-illustrator-cdxml';

/** Dots per inch of the picture a browser copy puts on the clipboard (see copyDrawing). */
const WEB_COPY_DPI = 150;

/** True in the Windows desktop app, where the app's own clipboard commands are used. */
export const nativeClipboard = isTauri() && /Windows/i.test(navigator.userAgent);

// ---------------------------------------------------------------- copying part of a drawing

/**
 * The selected things a copy can't carry: stand-ins for pictures from a ChemDraw file that this
 * program can't show (the picture itself stays in the file). Cut leaves these where they are
 * rather than deleting what was never copied.
 */
export function notCopied(doc: Doc, sel: Selection): number[] {
  return [...sel.shapes].filter((id) => !!doc.shapes.get(id)?.picture);
}

/** True when a drawing has nothing in it. */
export function isEmpty(doc: Doc): boolean {
  return !doc.atoms.size && !doc.captions.size && !doc.arrows.size && !doc.shapes.size;
}

/** The table, when a drawing is one table and nothing else. */
export function soleTable(doc: Doc): TableData | null {
  if (doc.atoms.size || doc.captions.size || doc.arrows.size || doc.shapes.size !== 1) return null;
  const s = doc.shapes.values().next().value!;
  return s.kind === 'table' && s.table ? s.table : null;
}

/** The table in the copy `part` when a table is all that was picked (a copy keeps the ids), whatever was copied with it. */
function pickedTable(part: Doc, picked: Selection | null): TableData | null {
  if (!picked || picked.shapes.size !== 1 || picked.atoms.size || picked.bonds.size || picked.captions.size || picked.arrows.size) return null;
  const s = part.shapes.get([...picked.shapes][0]);
  return s?.kind === 'table' ? s.table ?? null : null;
}

/**
 * Add everything in `src` to `doc` as one undoable step, centred on `center`, and return the
 * new things (to select them).
 */
export function insertDrawing(doc: Doc, src: Doc, center: Vec, label = 'Paste', keepGroups = false): Selection {
  const sel: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const b = src.bounds();
  if (!b) return sel;
  const dx = center.x - (b.x1 + b.x2) / 2, dy = center.y - (b.y1 + b.y2) / 2;
  const ids = new Map<number, number>();
  const maps: IdMaps = { atoms: ids, captions: new Map(), shapes: new Map(), arrows: new Map() };
  doc.edit(label, () => {
    // (multicentre points after the atoms they stand for, so they can point at the new ones)
    const atoms = [...src.atoms.values()];
    // an AND or OR group numbered as one the drawing has already goes to a free number: a pasted
    // copy of a racemate drawn &1 is a mixture of its own, not one with the &1 already there
    // (`keepGroups`: the person chose to keep the numbers, askStereoGroups)
    const groups = keepGroups ? (_t: 'and' | 'or', g: number) => g : enhancedGroupsFor(doc, atoms.map((a) => a.enhStereo));
    for (const a of [...atoms.filter((x) => !x.multi), ...atoms.filter((x) => x.multi)]) {
      const { id, ...rest } = structuredClone(a);
      if (rest.enhStereo && rest.enhStereo.type !== 'abs') rest.enhStereo = { ...rest.enhStereo, group: groups(rest.enhStereo.type, rest.enhStereo.group ?? 1) };
      if (rest.multi) {
        rest.multi = rest.multi.map((m) => ids.get(m)).filter((m): m is number => m !== undefined);
        if (rest.multi.length < 2) continue;
      }
      // a variable attachment's ring is the copy of its ring (review F108)
      if (rest.ringOf) {
        rest.ringOf = rest.ringOf.map((m) => ids.get(m)).filter((m): m is number => m !== undefined);
        if (rest.ringOf.length < 3) delete rest.ringOf;
      }
      delete rest.turnMorph;
      const n = doc.addAtom(a.x + dx, a.y + dy, a.z, { ...rest, x: a.x + dx, y: a.y + dy });
      ids.set(id, n.id);
      sel.atoms.add(n.id);
    }
    // a turn step's pairing names the copies of its atoms, once they are all there
    for (const a of atoms) {
      const to = ids.get(a.id);
      const m = a.turnMorph && to !== undefined ? turnMorphFor(a.turnMorph, (x) => ids.get(x)) : undefined;
      if (m && to !== undefined) doc.updateAtom(to, { turnMorph: m });
    }
    const bondIds = new Map<number, number>();
    for (const bd of src.bonds.values()) {
      const a1 = ids.get(bd.a1), a2 = ids.get(bd.a2);
      if (a1 === undefined || a2 === undefined) continue;
      const { id: _id, ...rest } = structuredClone(bd);
      const nb = doc.addBond(a1, a2, bd.order, bd.display, { ...rest, a1, a2 });
      bondIds.set(bd.id, nb.id);
      sel.bonds.add(nb.id);
    }
    // the bonds a file said each one crosses are the copies of them
    for (const [from, to] of bondIds) {
      const list = src.bonds.get(from)!.crossing;
      if (list) doc.updateBond(to, { crossing: list.map((x) => bondIds.get(x)).filter((x): x is number => x !== undefined) });
    }
    for (const c of src.captions.values()) {
      const { id: cid, ...rest } = structuredClone(c);
      // a tied caption follows the copy of its structure, not the original
      if (rest.attach) {
        const atoms = rest.attach.atoms.map((x) => ids.get(x)).filter((x): x is number => x !== undefined);
        if (atoms.length) rest.attach.atoms = atoms; else rest.attach = undefined;
      }
      const nc = doc.addCaption({ ...rest, x: c.x + dx, y: c.y + dy });
      maps.captions.set(cid, nc.id);
      sel.captions.add(nc.id);
    }
    // (numbered in the copy's order: an orbital's parts are told apart by their order, coordinators #796)
    for (const s of [...src.shapes.values()].sort((a, b) => a.id - b.id)) {
      const { id: sid, ...rest } = structuredClone(s);
      // a ring fill sits on the new copies of its ring's atoms
      const ring = rest.ring?.map((a) => ids.get(a));
      if (rest.ring) rest.ring = ring!.every((a) => a !== undefined) ? (ring as number[]) : undefined;
      const onCopy = rest.pin?.on === 'atom' ? ids.get(rest.pin.ref[0]) : undefined;
      if (rest.pin) {
        const ref = rest.pin.ref.map((x) => ids.get(x));
        // (where it was put goes with it, so it isn't taken as moved by hand: review F1d-R03)
        rest.pin = ref.every((x) => x !== undefined) ? { ...rest.pin, ref: ref as number[], ...(rest.pin.was ? { was: { x: rest.pin.was.x + dx, y: rest.pin.was.y + dy } } : {}) } : undefined;
      }
      if (rest.poly) rest.poly = rest.poly.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      const ns = doc.addShape({ ...rest, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy });
      // (its atom copied without the neighbours its place was told by: stuck to the atom as it is now)
      if (onCopy !== undefined && !rest.pin) doc.updateShape(ns.id, { pin: makePin(doc, 'atom', [onCopy], { x: (ns.x1 + ns.x2) / 2, y: (ns.y1 + ns.y2) / 2 }, shapeAxis(ns)) ?? undefined });
      maps.shapes.set(sid, ns.id);
      sel.shapes.add(ns.id);
    }
    for (const r of src.arrows.values()) {
      const { id: rid, ...rest } = structuredClone(r);
      // chosen roles (reaction steps, a Smart Scheme's order) name the copies
      if (rest.step) rest.step = remapStep(rest.step, maps);
      // pins and animation pairs point at the copies of the atoms, or are let go
      if (rest.pin) {
        for (const end of ['tail', 'head'] as const) {
          const pin = rest.pin[end];
          const ref = pin?.ref.map((x) => ids.get(x));
          if (pin && ref) { if (ref.every((x) => x !== undefined)) Object.assign(pin, { ref, ...(pin.was ? { was: { x: pin.was.x + dx, y: pin.was.y + dy } } : {}) }); else delete rest.pin[end]; }
        }
        if (!rest.pin.tail && !rest.pin.head) rest.pin = undefined;
      }
      // (its 1,2-shifts and sliding lines too; kept while any of them is left: review F552)
      if (rest.morph) {
        const m = remapField('r', 'morph', rest.morph, (k, id) => (k === 'a' ? ids.get(id) : undefined), false) as MorphStep;
        for (const k of ['pairs', 'shifts', 'slides'] as const) if (!m[k]?.length) delete m[k];
        rest.morph = m.pairs || m.shifts || m.slides ? m : undefined;
      }
      // a connector's glued ends stick to the copies of their shapes, or are let go (review F109)
      for (const end of ['from', 'to'] as const) {
        const g = rest[end];
        if (!g) continue;
        const shape = maps.shapes.get(g.shape);
        if (shape === undefined) delete rest[end]; else rest[end] = { ...g, shape };
      }
      // (a reagent arrow's main arrow, once every arrow is in, below)
      delete rest.reagentFor;
      const na = doc.addArrow({ ...rest, tail: { x: r.tail.x + dx, y: r.tail.y + dy }, head: { x: r.head.x + dx, y: r.head.y + dy } });
      maps.arrows.set(rid, na.id);
      sel.arrows.add(na.id);
    }
    for (const r of src.arrows.values()) {
      const to = r.reagentFor === undefined ? undefined : maps.arrows.get(r.reagentFor);
      if (to !== undefined) doc.updateArrow(maps.arrows.get(r.id)!, { reagentFor: to });
    }
    remapFrames(doc, maps);
    // a pasted group is a new group, not part of the one it was copied from
    freshGroups(doc, sel);
    // ChemDraw objects kept with the copy, naming the pasted things
    keepPasted(doc, src, { a: ids, b: bondIds, c: maps.captions, r: maps.arrows, s: maps.shapes });
  });
  return sel;
}

/**
 * The kept ChemDraw objects of a pasted drawing (Doc.kept), each name pointed at the pasted copy
 * of the thing it named; names of things not pasted are dropped, and an object naming nothing
 * pasted is left out.
 */
export function keepPasted(doc: Doc, src: Doc, ids: Record<RefKind, Map<number, number>>): void {
  const own = ownObjects(doc, src, ids);
  // (one that names nothing belongs to its whole ChemDraw object from PowerPoint: a copy of the object
  // beside it shares it, so copying it again and again doesn't add one each time)
  // (what is here already by object, looked through once and not for each pasted record)
  const here = bareByObject(doc);
  const have = (k: Doc['kept'][number]) => k.ole !== undefined && !Object.keys(k.refs).length && !!here.get(k.ole)?.has(k.xml);
  // (one step of Undo takes them back with the paste)
  doc.addKept(remapKept(src.kept, ids).map((k) => (k.ole !== undefined && own.has(k.ole) ? { ...k, ole: own.get(k.ole)! } : k)).filter((k) => !have(k)));
}

/** The kept records that name nothing of each ChemDraw object from PowerPoint, by its number. */
function bareByObject(doc: Doc): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  for (const k of doc.kept) {
    if (k.ole === undefined || Object.keys(k.refs).length) continue;
    const l = out.get(k.ole);
    if (l) l.add(k.xml); else out.set(k.ole, new Set([k.xml]));
  }
  return out;
}

/**
 * ChemDraw objects from PowerPoint are numbered from 1 in each file read, so a pasted one can have the number of another
 * object here: with other kept records it is another object, and its pasted things get a number of their own. Those, by the old.
 */
function ownObjects(doc: Doc, src: Doc, ids: Record<RefKind, Map<number, number>>): Map<number, number> {
  const out = new Map<number, number>();
  if (!src.kept.some((k) => k.ole !== undefined) && !doc.kept.some((k) => k.ole !== undefined)) return out;
  const lists = [[doc.atoms, new Set(ids.a.values())], [doc.captions, new Set(ids.c.values())], [doc.arrows, new Set(ids.r.values())], [doc.shapes, new Set(ids.s.values())]] as const;
  const pasted = new Set<number>(), here = new Set<number>();
  for (const [list, news] of lists) for (const x of list.values()) if (x.ole) (news.has(x.id) ? pasted : here).add(x.ole.id);
  // (and an object deleted here, whose records stay in case of Undo: a pasted one with its number would take them on)
  for (const k of doc.kept) if (k.ole !== undefined && !Object.keys(k.refs).length) here.add(k.ole);
  // (past any number a file's objects get, so not another slide's object either)
  let next = Math.max(1_000_000, maxOf(here), maxOf(pasted));
  const bareHere = bareByObject(doc), bareThere = bareByObject(src);
  const bareOf = (bare: Map<number, Set<string>>, id: number) => [...(bare.get(id) ?? [])].sort().join('\n');
  for (const id of pasted) if (here.has(id) && bareOf(bareHere, id) !== bareOf(bareThere, id)) out.set(id, ++next);
  if (!out.size) return out;
  const mark = <T extends { ole?: OleMark }>(x: T | undefined): { ole: OleMark } | null => (x?.ole && out.has(x.ole.id) ? { ole: { ...x.ole, id: out.get(x.ole.id)! } } : null);
  for (const id of ids.a.values()) { const m = mark(doc.atoms.get(id)); if (m) doc.updateAtom(id, m); }
  for (const id of ids.c.values()) { const m = mark(doc.captions.get(id)); if (m) doc.updateCaption(id, m); }
  for (const id of ids.r.values()) { const m = mark(doc.arrows.get(id)); if (m) doc.updateArrow(id, m); }
  for (const id of ids.s.values()) { const m = mark(doc.shapes.get(id)); if (m) doc.updateShape(id, m); }
  return out;
}

// ---------------------------------------------------------------- the block sent to the desktop app

/**
 * Several clipboard formats in one block of bytes: a count, then each format's name and data,
 * each preceded by its length (32-bit little-endian). The desktop app reads the same layout.
 */
export function packFormats(items: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const names = items.map(([n]) => enc.encode(n));
  const size = 4 + items.reduce((s, [, d], i) => s + 8 + names[i].length + d.length, 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  let at = 0;
  v.setUint32(at, items.length, true); at += 4;
  items.forEach(([, data], i) => {
    v.setUint32(at, names[i].length, true); at += 4;
    out.set(names[i], at); at += names[i].length;
    v.setUint32(at, data.length, true); at += 4;
    out.set(data, at); at += data.length;
  });
  return out;
}

export function unpackFormats(block: Uint8Array): [string, Uint8Array][] {
  if (!block.length) return [];
  const v = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const dec = new TextDecoder();
  let at = 0;
  const take = (n: number) => {
    if (at + n > block.length) throw new Error('clipboard data is cut short');
    at += n;
    return block.subarray(at - n, at);
  };
  const u32 = () => { take(4); return v.getUint32(at - 4, true); };
  const out: [string, Uint8Array][] = [];
  for (let i = u32(); i > 0; i--) {
    const name = dec.decode(take(u32()));
    out.push([name, take(u32()).slice()]);
  }
  return out;
}

// ---------------------------------------------------------------- copy and paste

/** The last drawing copied, for pasting back where the clipboard cannot hold it (web pages). */
let lastCopy: string | null = null;
/**
 * The browser refused to put the last drawing copied here on the clipboard, which still holds
 * something older: Paste here gives that drawing rather than what the clipboard holds, until
 * something else is copied here (forgetCopy, or text copied or cut) or the window is left, where
 * something else may be copied.
 */
let writeRefused = false;
/** Whether text is selected where a copy or cut happens: in a text box, or on the page. */
function textSelected(at: EventTarget | null): boolean {
  if (at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement) {
    // (a number or date box doesn't say what is selected in it: the page's own selection may)
    if (at.selectionStart !== null) return at.selectionStart !== at.selectionEnd;
  }
  return !!window.getSelection()?.toString();
}
/** Whether something else may have been copied since the last drawing was copied here: other text here, or anything in another window the person has been in. */
let copiedSince = false;
if (typeof window !== 'undefined') {
  window.addEventListener('blur', () => { copiedSince = true; });
  // (text copied or cut with the keyboard, or by the browser's own menu, is a newer copy than a drawing still waiting for its picture)
  for (const ev of ['copy', 'cut']) window.addEventListener(ev, (e) => {
    writeRefused = false;
    if (textSelected(e.target)) { copyTurn++; copiedSince = true; }
  }, true);
  // (text the app itself shows as selected, in a caption or a document: its own listener has put it on the clipboard by now. A copy with nothing selected puts nothing there)
  for (const ev of ['copy', 'cut'] as const) window.addEventListener(ev, (e) => { if (e.defaultPrevented && e.clipboardData?.types?.length) { copyTurn++; copiedSince = true; } });
  // (the window itself losing focus: a blur is also seen, in the capture phase, as the focus moves between
  // things inside the page, as a text box or atom label opens for Paste, which is no leaving of the window)
  window.addEventListener('blur', (e) => { if (e.target === e.currentTarget) writeRefused = false; }, true);
}
/**
 * After a refused copy, or while one waits for its pictures, anything the page then writes to the clipboard itself (text a command
 * copies, as Copy SMILES or a report's Copy, without forgetting the drawing first) is what Paste
 * gives: each write the browser takes from then on ends the refusal. Set up at the first refusal or wait.
 */
let watchedClipboard: object | null = null;
/** Copies by other commands that the browser refused, counted while a later one still waited for its answer: taken back once that is refused too. */
const refusedTurns = new Set<number>();
/** The copy of this turn put nothing on the clipboard: an earlier one that still waits is the newest again. */
function giveBackTurn(turn: number): void {
  refusedTurns.add(turn);
  while (refusedTurns.delete(copyTurn)) copyTurn--; // bounded: each turn is given back once
}
/** Copies by other commands, by their turns, that may still come to nothing: one asked for before them waits to hear (overtaken). */
const waitingCopies = new Set<{ turn: number; over: Promise<unknown> }>();
function waitingCopy<T>(turn: number, over: Promise<T>): Promise<T> {
  const one = { turn, over };
  waitingCopies.add(one);
  const gone = () => { waitingCopies.delete(one); };
  over.then(gone, gone);
  return over;
}
/**
 * Whether something was copied after the copy of this turn. One still being made or asked for is waited for, as it may be
 * refused, and then neither would reach the clipboard. For the desktop app's own clipboard only: a browser's takes one
 * copy after the other, and the later one could be waiting for this one.
 */
async function overtaken(turn: number): Promise<boolean> {
  // bounded: each round waits for a copy asked for after this one to end
  while (turn !== copyTurn) {
    const later = [...waitingCopies].filter((w) => w.turn > turn);
    if (!later.length) return true;
    await Promise.allSettled(later.map((w) => w.over));
  }
  return false;
}
/**
 * A copy whose picture has to be made first (Copy as SVG): `make` is given its turn, for copySvg, so of two asked for one
 * after the other the later one is copied, whichever is made first. One that copies nothing gives its turn back.
 */
export function copyInTurn<T>(make: (turn: number) => Promise<T>): Promise<T> {
  watchLaterWrites();
  const turn = ++copyTurn;
  return waitingCopy(turn, (async () => { try { return await make(turn); } finally { giveBackTurn(turn); } })());
}
/** copyDrawing is asking the clipboard to take the drawing itself (not a write by another command, while that one waits). */
let ownWriting = false;
/** Asks a browser's clipboard to take a drawing copied here. */
function writeOwn(formats: Record<string, Blob | Promise<Blob>>): Promise<void> {
  ownWriting = true;
  try { return navigator.clipboard.write([new ClipboardItem(formats)]); } finally { ownWriting = false; }
}
/**
 * Asks a browser's clipboard to take a picture that is still being made. When something else is copied before it is, the
 * picture is let go (it would be put over that), and what to say of it is given back; null once the clipboard has it.
 */
export async function writePicture(png: Promise<Blob>): Promise<string | null> {
  watchLaterWrites();
  const turn = ++copyTurn;
  const newest = png.then((b) => { if (turn !== copyTurn) throw new Error(COPIED_SINCE); return b; });
  newest.catch(() => { /* said below, also when the clipboard is refused before the picture is made */ });
  try {
    await writeOwn({ 'image/png': newest });
  } catch (e) {
    if (turn !== copyTurn) return COPIED_SINCE;
    throw e;
  }
  if (turn === copyTurn) { writeRefused = false; lastText = null; lastTableText = null; }
  return null;
}
function watchLaterWrites(): void {
  if (typeof navigator === 'undefined') return;
  const c = navigator.clipboard as unknown as Record<string, unknown> | undefined;
  if (!c || c === watchedClipboard) return;
  watchedClipboard = c;
  for (const k of ['write', 'writeText']) {
    const f = c[k];
    if (typeof f !== 'function') continue;
    // (the drawing's own text, its SMILES or table, is not taken for it either: the clipboard holds another command's now)
    const later = (...a: unknown[]): Promise<unknown> => {
      const own = ownWriting;
      // (a drawing still waiting for its pictures isn't put over it)
      if (!own) copyTurn++;
      const mine = copyTurn;
      // (called at once, as the browser wants it while the key press still counts; a throw or a plain value is taken as a promise's)
      const answer = new Promise<unknown>((ok) => ok((f as (...b: unknown[]) => unknown).apply(c, a)))
        .then((r) => { if (!own) { writeRefused = false; copiedSince = true; lastText = null; lastTableText = null; } return r; }, (e) => {
          // (refused, so the clipboard is as it was: a drawing still being made hasn't been copied over)
          if (!own) giveBackTurn(mine);
          throw e;
        });
      return own ? answer : waitingCopy(mine, answer);
    };
    try { Object.defineProperty(c, k, { configurable: true, writable: true, value: later }); } catch { /* left as it is */ }
  }
}
/** The drawing to paste in place of the clipboard's older content, after a refused copy. */
const refusedCopy = (): Pasted | null => (writeRefused && lastCopy ? { kind: 'drawing', doc: ownDrawing(lastCopy) } : null);
/** Something else was put on the clipboard where the listeners above don't hear it: a copy whose own listener stops the event on its way down. A drawing or picture still being made isn't put over it. */
export function countCopy(): void { copyTurn++; copiedSince = true; }
/** What a text box says of a paste after such a copy: the text on the clipboard is older than the drawing, so it is not pasted. */
export const NO_TEXT_IN_DRAWING = 'There is no text to paste: the drawing copied last has none.';
/** Whether Paste gives the last drawing copied here, which the browser would not put on the clipboard (see writeRefused). */
export const copyWasRefused = (): boolean => writeRefused && !!lastCopy;
/**
 * That drawing, for the readers that look at the clipboard's text first (a document's or sheet's
 * Paste): checked before anything else, or the older text still on the clipboard is pasted instead.
 */
export function refusedCopyDrawing(): Doc | null {
  const r = refusedCopy();
  return r?.kind === 'drawing' ? r.doc : null;
}
/**
 * The last drawing copied as it is held here (audit G1-11): pasting our own copy back into this
 * window takes this rather than reading the CDXML again, so nothing the file cannot hold (a
 * caption's strikethrough, a shape's transparency, a picture's look) is lost on the way.
 */
let lastPart: Doc | null = null;

/** Which copy made here the last one was (one more each time a drawing is copied), and the drawings read back from it. */
let copyStamp = 0;
/** One more each time a copy is begun, of a drawing or of anything else: one that had to wait then sees that another came after it. */
let copyTurn = 0;
/** Which copy is the newest, for one made after a wait (copySvg's `turn`): not put over something copied since. */
export const copyTurnNow = (): number => copyTurn;
const COPIED_SINCE = 'Not copied: something else was copied after it.';
const ownRead = new WeakMap<Doc, number>();
/** The last drawing copied as the NATIVE_FORMAT's text (what the desktop and web clipboards read back first). */
let lastNative: string | null = null;

/** A drawing read from the clipboard's text: marked as the last copy made here when that text is the one written for it (the CDXML or the whole drawing). */
export function markIfLastCopy(text: string, d: Doc): Doc {
  if ((lastCopy !== null && text === lastCopy) || (lastNative !== null && text === lastNative)) ownRead.set(d, copyStamp);
  return d;
}

/** The number of the last drawing copied here (for telling, on a paste, that it is still what the clipboard holds). */
export const lastCopyStamp = (): number => copyStamp;

/** The copy a pasted drawing is, when it is the last drawing copied here read back: its number (see lastCopyStamp), else 0. */
export const ownCopyStamp = (d: Doc): number => ownRead.get(d) ?? 0;

/** How many element lists ([C,N]) the ChemDraw copy a drawing was read from had (cdxml.ts ReadStats.elementLists), by the drawing. */
const elementListsOf = new WeakMap<Doc, number>();
/** A ChemDraw copy (CDXML) read as a drawing, keeping how many element lists it had: a list with no label text is read as a plain atom, carbon unless it names an element. */
export function cdxmlDrawing(text: string): Doc {
  const r = readCdxml(text);
  if (r.stats.elementLists) elementListsOf.set(r.doc, r.stats.elementLists);
  const notes = [
    ...(r.stats.stereoAbbreviations ?? []).map((k) => stereoAbbreviationNote(k)),
    ...(r.stats.lostStereoAbbreviations ?? []).map((k) => lostStereoAbbreviationNote(k)),
    ...(r.stats.keptAbbreviations ?? []).map((k) => keptAbbreviationNote(k)),
    // (labels whose ends the file leaves in doubt)
    ...factNotes({ turnedNow: r.stats.told?.turnedNow, unsureLabels: r.stats.told?.unsureLabels }, 'objects'),
    // (and a mass number one can't show)
    ...(r.stats.otherNotes ?? []).filter((n) => n === INNER_ISOTOPE_NOTE || n === HIDDEN_ISOTOPE_NOTE),
  ];
  if (notes.length) abbreviationNotesOf.set(r.doc, notes);
  return r.doc;
}
/** What else reading a pasted ChemDraw object had to say (not its element lists, counted above), by the drawing. */
const objectNotesOf = new WeakMap<Doc, string>();
/**
 * What the ChemDraw copy a drawing was read from says of its abbreviations, as opening the file
 * does: groups with stereochemistry, kept (cdxml.ts ReadStats.stereoAbbreviations) or lost
 * (lostStereoAbbreviations), and groups other than the person's own of that name (keptAbbreviations).
 */
const abbreviationNotesOf = new WeakMap<Doc, string[]>();
/**
 * How many element lists ([C,N]) the ChemDraw copy this pasted drawing was read from had (0 for one
 * that had none, or wasn't read from a ChemDraw copy). A drawing can't hold one: a paste that needs
 * a formula, such as the SI Project's Paste Structure, refuses the drawing rather than take an atom
 * the list didn't say.
 */
export const pastedElementLists = (d: Doc): number => elementListsOf.get(d) ?? 0;
/**
 * What a paste says about the ChemDraw copy `d` was read from, as opening the file says it ('' none):
 * its element lists, its abbreviations with stereochemistry in their group, which only CDXML
 * keeps while they stay labels (stereoAbbreviationNote) or which an inner fragment loses, and its
 * abbreviations kept for another group than the person's own of that name; and what else a ChemDraw
 * object pasted from an Office program had that isn't kept or shown.
 */
export function pastedElementListNote(d: Doc): string {
  const told = queryNotes({ queryElementLists: pastedElementLists(d) });
  const lists = told.length ? `${told.join('; ').replace(/^./, (c) => c.toUpperCase())}.` : '';
  return [lists, ...(abbreviationNotesOf.get(d) ?? []), objectNotesOf.get(d)].filter(Boolean).join(' ');
}

/**
 * Our own drawing on the clipboard: when it is the copy made here last, that drawing itself (a
 * fresh copy of it, so it can be pasted again), else the drawing read from its CDXML (a copy made
 * in another window or an earlier session).
 */
export function ownDrawing(cdxml: string): Doc {
  if (lastPart && lastCopy !== null && cdxml === lastCopy) {
    const d = new Doc();
    d.style = { ...lastPart.style };
    d.background = lastPart.background;
    d.textStyles = lastPart.textStyles;
    d.restoreContents(lastPart.contents());
    ownRead.set(d, copyStamp);
    return d;
  }
  return cdxmlDrawing(cdxml);
}
/**
 * Drawing contents with each chart's kept workbook (ChartBox.book) left off: what goes on the
 * clipboard, and what is taken from it (a pasted workbook is not one a file came with, and could
 * be anything).
 */
export function withoutBooks(c: Contents): Contents {
  if (!c.shapes.some((s) => !!s.chart && 'book' in s.chart)) return c;
  return { ...c, shapes: c.shapes.map((s) => (s.chart && 'book' in s.chart ? { ...s, chart: withoutBook(s.chart) } : s)) };
}

/** A drawing as the NATIVE_FORMAT's text. */
export function nativeDrawingText(part: Doc): string {
  const { kept, ...contents } = withoutBooks(part.contents());
  return JSON.stringify({ app: 'Chemweave', v: NATIVE_VERSION, style: { ...part.style, pasteAnswers: undefined, warningsOff: undefined, textIgnored: undefined }, background: part.background, ...(part.textStyles?.body?.size !== undefined ? { shapeText: part.textStyles.body.size } : {}), contents, ...(kept ? { kept } : {}) });
}

/**
 * The drawing in a NATIVE_FORMAT text, or null when it isn't one, is damaged, or comes from a
 * later version of this program (review F1b-R05). The rule for versions: `v` is the layout's
 * version; a later program that changes the layout raises it, and a program that doesn't know
 * that version pastes the CDXML written beside it instead (which is why CDXML is still written).
 * The data is checked before it is taken, field by field (clip-check.ts soundContents; review
 * F1b-R05, F1c-R05, F1d-R03): anything unsound and the CDXML beside it is pasted instead.
 * Settings this version doesn't know are kept on the objects as they are.
 */
export function nativeDrawing(text: string): Doc | null {
  try {
    const j = JSON.parse(text) as { app?: unknown; v?: unknown; style?: unknown; background?: unknown; contents?: Record<string, unknown>; kept?: unknown; shapeText?: unknown };
    if (j?.app !== 'Chemweave' || !Number.isInteger(j.v) || (j.v as number) < 1 || (j.v as number) > NATIVE_VERSION) return null;
    if (!j.contents || typeof j.contents !== 'object') return null;
    const sound = soundContents({ ...j.contents, kept: j.kept });
    if (!sound) return null;
    const contents = withoutBooks(sound);
    type Obj = Record<string, unknown>;
    const d = new Doc();
    // (style settings only where they have the type and range a fresh drawing's have, and not what was answered or turned off for the file it was copied from)
    if (j.style && typeof j.style === 'object' && !Array.isArray(j.style)) Object.assign(d.style, soundStyle({ ...j.style, pasteAnswers: undefined, warningsOff: undefined, textIgnored: undefined }, d.style as unknown as Obj));
    if (typeof j.background === 'string') d.background = j.background;
    // (copied from a slide: the size its shape text without one of its own had)
    if (typeof j.shapeText === 'number' && j.shapeText >= 0.01 && j.shapeText <= 4000) d.textStyles = { body: { size: j.shapeText } };
    d.restoreContents(contents);
    return markIfLastCopy(text, d);
  } catch {
    return null;
  }
}

/**
 * The drawing on the Windows clipboard, our own whole first: when that is missing, damaged or from
 * a later version, our CDXML, then ChemDraw's CDX (review F1b-R06). Null when there is none.
 * `more` adds formats to try after ours (Word's "Embed Source" for the canvas paste).
 */
export async function nativeClipboardDrawing(more: string[] = []): Promise<Doc | null> {
  const whole = await nativeFirst([NATIVE_FORMAT]);
  const fromWhole = whole ? nativeDrawing(trimEndChars(new TextDecoder().decode(whole[1]), '\0')) : null;
  // (each in turn until one reads: our CDXML that is damaged gives way to the formats after it)
  const beside = async () => {
    for (const name of [OWN_FORMAT, ...more, CDX_FORMAT]) {
      const drawing = await nativeFirst([name]);
      const got = drawing ? clipboardDrawing(...drawing) : null;
      if (got) return got;
    }
    return null;
  };
  if (fromWhole) { setPasteFallback(fromWhole, beside); return fromWhole; }
  return beside();
}

/** For a drawing read from our whole-drawing format: how to read the CDXML copied beside it. */
const fallbacks = new WeakMap<Doc, () => Promise<Doc | null>>();
/** Say how to get the CDXML drawing copied beside `d` (the whole-drawing format's), for pasteDrawing. */
export function setPasteFallback(d: Doc, get: () => Promise<Doc | null>): void { fallbacks.set(d, get); }

/**
 * Paste drawing `src` into `doc` as one step (insertDrawing at `at()`, then `after` with what was
 * pasted), with a safety
 * net (review F1e-R01): if anything throws on the way, what was changed is undone and, for a
 * drawing read from our whole-drawing format, the CDXML copied beside it is pasted instead
 * (`prepare` fits it first), with a note. The error when nothing could be pasted.
 */
export async function pasteDrawing(doc: Doc, src: Doc, at: () => Vec, after?: (sel: Selection) => void, prepare?: (d: Doc) => void, keepGroups = false): Promise<{ sel: Selection; note?: string; listNote: string } | { error: string }> {
  const put = (d: Doc): Selection => {
    doc.begin('Paste');
    try {
      const sel = insertDrawing(doc, d, at(), 'Paste', keepGroups);
      after?.(sel);
      doc.commit();
      return sel;
    } catch (err) {
      doc.abandon();
      throw err;
    }
  };
  // (what the drawing actually pasted says of its element lists and abbreviations, as opening a file
  // says it: the CDXML copy's when that is pasted instead; coordinators #1346)
  try {
    const listNote = pastedElementListNote(src);
    return { sel: put(src), listNote };
  } catch (err) {
    const alt = await fallbacks.get(src)?.().catch(() => null);
    if (!alt || isEmpty(alt)) return { error: `Could not paste: ${err instanceof Error ? err.message : String(err)}` };
    prepare?.(alt);
    try {
      const listNote = pastedElementListNote(alt);
      return { sel: put(alt), note: 'Part of the copied drawing couldn\'t be read, so its CDXML copy was pasted instead.', listNote };
    } catch (err2) {
      return { error: `Could not paste: ${err2 instanceof Error ? err2.message : String(err2)}` };
    }
  }
}

/** The drawing in one of the DRAWING_FORMATS (as nativeFirst hands it over), or null when it can't be read. */
export function clipboardDrawing(name: string, data: Uint8Array): Doc | null {
  const text = name === CDX_FORMAT ? '' : trimEndChars(new TextDecoder().decode(data), '\0');
  if (name === NATIVE_FORMAT) return nativeDrawing(text);
  try {
    return name === CDX_FORMAT ? cdxmlDrawing(cdxToCdxml(data)) : ownDrawing(text);
  } catch {
    return null;
  }
}

/**
 * Makes a structure's SMILES from its molfile: set by the app once the chemistry engine is there,
 * so a copy also carries the structure as text, as ChemDraw's does (audit G1-20).
 */
let smilesMaker: ((molblock: string, asDrawn?: boolean) => Promise<string | null>) | null = null;
export function setSmilesMaker(f: ((molblock: string, asDrawn?: boolean) => Promise<string | null>) | null): void {
  smilesMaker = f;
}
/** The SMILES put on the clipboard with the last drawing copied, to know it again when it is pasted back. */
let lastText: string | null = null;

/**
 * A copied reaction scheme's reaction SMILES (reactants>agents>products, as Edit ▸ Copy As ▸
 * Reaction SMILES writes it; Daylight's reaction SMILES): one line for each step, or null when the
 * copy has no step or a species can't be written (then the plain structures' SMILES go instead).
 * Reagents written over or under the arrow (DMSO, Me₂SO) are read as the compounds they name;
 * other conditions text is left out. `held`: where the metals stood that a selection was copied without, and `flags` whose chiral flags its structures have (readAsIn).
 */
export async function reactionSmilesOf(part: Doc, held?: Held, flags?: Map<number, Shape>): Promise<string | null> {
  if (!smilesMaker) return null;
  const m = plainMeasure(part);
  const items = schemeItems(part, m, { keepHidden: true });
  const steps = reactionSteps(part, items, { keepHidden: true });
  if (!steps.length) return null;
  const lines: string[] = [];
  for (const step of steps) {
    const parts: Record<'reactants' | 'agents' | 'products', SpeciesSmiles[]> = { reactants: [], agents: [], products: [] };
    for (const w of stepMembers(part, step.roles, items, m)) {
      if (w.role === 'Conditions') continue;
      const ex = smilesMolfile(part, new Set(w.atoms), w.species, undefined, held, flags);
      if (ex.generic.length || ex.repeatLeft) return null;
      const polymer = await smilesOfPolymer(part, w.atoms, w.species, smilesMaker!, true, held, flags).catch(() => null);
      if (polymer === null) return null;
      // (the and/or groups as the drawing names them, so one spanning two species stays one group; outside review of #1078)
      let sm = polymer?.trim();
      // (a polymer is written on its own, so its and/or groups are numbered as its own: it alone is renamed)
      let own = !!sm && hasStereoGroups(sm);
      sm ??= (await smilesMaker!(ex.molblock, true).catch(() => null))?.trim();
      // (this one's groups couldn't be named so: asked again, and this one's are numbered as its own)
      if (!sm) { sm = (await smilesMaker!(ex.molblock).catch(() => null))?.trim(); if (sm) own = true; }
      if (!sm) return null;
      parts[w.role === 'Starting material' ? 'reactants' : w.role === 'Reagent' ? 'agents' : 'products'].push({ smiles: sm, own });
    }
    if (!parts.reactants.length && !parts.products.length) return null;
    lines.push(reactionSmiles(parts, true));
  }
  return lines.join('\n');
}

/**
 * The structures' SMILES in a drawing, or null (no structures, generic labels, no engine yet); a
 * reaction scheme's reaction SMILES. With the typed ions: the whole drawing's rule (drawingSpecies),
 * so a salt's typed counterion (Na⁺ beside an acetate) is in it; `picked`, a selection's text boxes
 * that are ions or set to Chemical. Other text read as chemistry, a compound number "IV", a name
 * "EtOH" or a note "THF", is a label of the structure and stays out of the SMILES text.
 * `held`: as for reactionSmilesOf.
 */
export async function structureSmiles(part: Doc, picked = false, held?: Held, flags?: Map<number, Shape>): Promise<string | null> {
  if (!smilesMaker || !part.atoms.size) return null;
  try {
    const rxn = await reactionSmilesOf(part, held, flags).catch(() => null);
    if (rxn) return rxn;
    const m = plainMeasure(part);
    const species = picked ? placeSpecies(part, [...part.captions.values()].filter((c) => c.chem === true || !!captionSpecies(part, c, m)?.charge), m) : drawingSpecies(part, m);
    const ex = smilesMolfile(part, part.atoms.keys(), species, undefined, held, flags);
    if (ex.generic.length || ex.repeatLeft) return null;
    // (a polymer's says which atoms repeat: one unit with its ends would be another compound)
    const polymer = await smilesOfPolymer(part, part.atoms.keys(), species, smilesMaker, true, held, flags);
    return (polymer === undefined ? await smilesMaker(ex.molblock) : polymer)?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * ChemDraw's MDLCT clipboard format: a molfile with each line as a byte giving its length and
 * then its characters, no line ends (MDL's clipboard form of a CTfile). Null when the drawing has
 * no structures. `picked`: `part` is a selection, whose text read as chemistry all counts, as a
 * selection counts what was selected (Copy as Molfile Text); otherwise the whole drawing's rule. `held`: as for reactionSmilesOf.
 */
export function mdlctOf(part: Doc, picked = false, held?: Held, flags?: Map<number, Shape>): Uint8Array | null {
  if (!part.atoms.size) return null;
  try {
    const species = picked ? placeSpecies(part, part.captions.values(), plainMeasure(part)) : undefined;
    const lines = (species ? molfileToSave(part, [...part.atoms.keys()], '', { species, held, ...(flags ? { flagOwners: flags } : {}) }).molblock : writeMolFile(part).text).replace(/\r/g, '').split('\n');
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    const out: number[] = [];
    for (const l of lines) {
      const bytes = [...l.slice(0, 255)].map((c) => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63));
      out.push(bytes.length, ...bytes);
    }
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

/** A table copied here as tab-separated text, to know it again when it is pasted back (web pages). */
let lastTableText: string | null = null;

/**
 * Whether drawings go on the clipboard as editable objects for Word, PowerPoint and Excel as
 * well as pictures (Windows, once the object type is registered: see src-tauri/src/ole.rs).
 */
let wordObjects = false;
export function setWordObjects(on: boolean): void {
  wordObjects = on;
}

/** "Object Descriptor" data for the Windows app: the picture's size in hundredths of a millimetre (from the EMF's frame). */
function objectSize(emf: Uint8Array): Uint8Array {
  const v = new DataView(emf.buffer, emf.byteOffset, emf.byteLength);
  const out = new DataView(new ArrayBuffer(8));
  if (emf.byteLength >= 40) {
    out.setInt32(0, v.getInt32(32, true) - v.getInt32(24, true), true);
    out.setInt32(4, v.getInt32(36, true) - v.getInt32(28, true), true);
  }
  return new Uint8Array(out.buffer);
}

/**
 * The picture of a whole drawing that Word shows for it, photos and other pictures in it too, with the drawing inside (for
 * drawings edited for Word). A drawing with a cropped picture goes without the drawing inside: that keeps each picture
 * whole, so the cropped-away part would reach whoever gets the document (as takeForExport, picture-embed.ts).
 */
export async function embeddedPicture(doc: Doc, cdxml: string): Promise<Uint8Array> {
  // (a picture with effects, a mask or a removed background among them, is drawn from a decoded copy, and is the whole
  // original until its image has decoded: wait for it, as drawingSvgToShare does, so the picture Word shows is the one on screen)
  await fxDrawingReady(doc);
  await stereoReady([doc]);
  const pic = recordPicture(doc);
  if (!pic) return new Uint8Array();
  const emf = await pictureEmfWithPictures(pic);
  return holdsCroppedPicture(doc) ? emf : withDrawing(emf, cdxml);
}

/** Whether anything in a drawing is hidden from its picture (Selection Pane, Layers panel). */
const holdsHidden = (doc: Doc): boolean => [...doc.shapes.values()].some(isHidden) || [...doc.captions.values()].some(isHidden) || [...doc.atoms.values()].some(isHidden) || [...doc.arrows.values()].some(isHidden);

/**
 * A drawing edited for Word, as the two things sent back to it: its CDXML (`cdxml`, as saved, the whole drawing: it is the
 * object's data, which a double-click opens again) and the picture Word shows, drawn from, and holding, only what the
 * picture shows (picture-embed.ts). A drawing with nothing hidden goes as it was saved.
 */
export async function embeddedForWord(doc: Doc, cdxml: string): Promise<{ cdxml: string; picture: Uint8Array }> {
  if (!holdsHidden(doc)) return { cdxml, picture: await embeddedPicture(doc, cdxml) };
  const shown = embedDrawingOf(doc);
  // (its stereo labels first, so the drawing inside the picture has them as the picture does)
  await stereoReady([shown]);
  const text = writeCdxml(shown, { name: 'Drawing.cdxml', textMeasure: measureText, own: true });
  return { cdxml, picture: await embeddedPicture(shown, text) };
}
/** The size in pixels of the picture of the last drawing copied (web pages), to know it again when it is pasted back. */
let lastPictureSize: { w: number; h: number } | null = null;
/** And a small sample of what it shows (MARK × MARK pixels, on white), to tell it from another picture of the same size. */
let lastPictureMark: Uint8ClampedArray | null = null;
/** The size in points the last picture copied here is shown at (copyPictureItems): a browser hands its pixels back without their resolution. */
let lastPictureShown: { w: number; h: number } | null = null;
const MARK = 16;

/** A picture shrunk to MARK × MARK pixels on white, or null where this browser can't do that. */
function pictureMark(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = MARK;
    const x = c.getContext('2d');
    if (!x || !w || !h) return null;
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, MARK, MARK);
    x.drawImage(src, 0, 0, w, h, 0, 0, MARK, MARK);
    const data = x.getImageData(0, 0, MARK, MARK)?.data;
    return data instanceof Uint8ClampedArray && data.length === MARK * MARK * 4 ? data : null;
  } catch {
    return null;
  }
}

/** Remember the picture a copy put on the clipboard (its size and a sample of it), to know it again when it is pasted back. */
export function rememberCopiedPicture(canvas: HTMLCanvasElement): void {
  lastPictureSize = { w: canvas.width, h: canvas.height };
  lastPictureMark = pictureMark(canvas, canvas.width, canvas.height);
}

/**
 * copyDrawing, also saying whether the system clipboard took the drawing (`onClipboard`): in a
 * browser that won't take it, it is copied for pasting here only, and the clipboard keeps what it
 * had before, so Cut must not delete it.
 */
export async function copyDrawingTold(doc: Doc, sel: Selection | null): Promise<{ message: string; onClipboard: boolean; nothing: boolean }> {
  let onClipboard = false, nothing = false;
  const message = await copyDrawing(doc, sel, (took, none) => { onClipboard = took; nothing = !!none; });
  return { message, onClipboard, nothing };
}

/**
 * Put the selection on the clipboard (`sel` null, everything, is for the structure dialogs' whole-structure copies only: the
 * Copy commands copy nothing when nothing is selected). Returns a short
 * message for the user; `taken` hears whether the system clipboard took it (copyDrawingTold).
 * Call it straight from the key press or menu click: browsers only let a page use the clipboard
 * right after the user does something.
 * `picked`: what was selected, when `sel` is that with what goes with it added: a table picked on its own goes out as
 * cells for Word and Excel, though the structures in its cells are copied with it.
 */
export async function copyDrawing(doc: Doc, sel: Selection | null, taken: (onClipboard: boolean, nothing?: boolean) => void = () => {}, picked: Selection | null = sel): Promise<string> {
  const part = copiedDrawing(doc, sel);
  // (nothing to copy: a copy still being made goes on, as the clipboard isn't touched)
  if (isEmpty(part)) { taken(false, true); return NOTHING_TO_COPY; }
  // (what the picture may hold is taken before the wait, as `part` was: a change made meanwhile is not in it)
  const hiddenOut = !isEmpty(part) && holdsHidden(doc) ? embedDrawingOf(doc, sel) : null;
  // (nor by a copy of hidden things alone, which copies nothing)
  if (hiddenOut && isEmpty(hiddenOut)) { taken(false, true); return NOTHING_TO_COPY; }
  // (a phosphine's wedge is read by where the metal it was copied without stands)
  const asIn = (d: Doc) => (sel ? readAsIn(doc, d, sel.leftOut) : { doc: d, held: undefined, flags: undefined }), forMolfile = asIn(part), forSmiles = hiddenOut ? asIn(hiddenOut) : forMolfile;
  // (in a browser the picture is promised, below, and made once the pictures in it are there)
  const later = !nativeClipboard && fxDrawingLoading(part, true);
  let pic = nativeClipboard ? null : recordPicture(part);
  // (nor by a copy that draws nothing, such as an empty text box; on the desktop app only what has no bond is asked, as the picture of the rest is made below: a bare carbon alone draws nothing)
  // (that picture is the one copied when there is nothing to wait for)
  const settled = nativeClipboard && !part.bonds.size && !fxDrawingLoading(part, true);
  if (settled) pic = recordPicture(part);
  if (settled ? !pic : !nativeClipboard && !pic && !later) { taken(false, true); return NOTHING_TO_COPY; }
  const unlabeled = part.stereo?.settled === false;
  const turn = ++copyTurn;
  // (text another command copies while this waits counts on the desktop app too)
  watchLaterWrites();
  // (found now: the selection can change while the pictures are waited for)
  const table = soleTable(part) ?? pickedTable(part, picked);
  // (a browser's clipboard cannot wait: labels still being worked out are left out, and that is said)
  let labels = part.stereo?.settled !== false && !stereoLeftOut(part);
  // (on the desktop app's own clipboard, which needs no key press to count: its pictures waited for, as
  // embeddedPicture does those with effects, so the metafile and bitmap show them as on screen; a browser's must be asked straight away)
  if (nativeClipboard) {
    await fxDrawingReady(part, true);
    // (the drawing kept inside the picture, without what is hidden, has labels of its own to wait for)
    labels = await stereoReady(hiddenOut ? [part, hiddenOut] : [part]);
    if (await overtaken(turn)) { taken(false); return COPIED_SINCE; }
    if (!settled || unlabeled) pic = recordPicture(part);
  }
  if (!pic && !later) { taken(false, true); return NOTHING_TO_COPY; }
  // our own copy keeps pictures in any format, and their cropping; ChemDraw's gets what it reads
  const own = writeCdxml(part, { name: 'Clipboard.cdxml', textMeasure: measureText, own: true });
  // The drawings on the clipboard (Chemweave's formats, Embed Source, ChemDraw's copy) are the editable drawing, so they
  // keep everything, hidden things too. Only the picture's own drawing, the CDXML inside Word's metafile, holds just what
  // the picture shows (picture-embed.ts): a metafile is a picture file, as an exported one is. (Word and PowerPoint hand back
  // the Embed Source when the object is double-clicked, not the metafile's.)
  // A drawing with a cropped picture keeps the picture whole, so the metafile goes without one: the cropped-away part would
  // reach whatever the picture is pasted into (as takeForExport, picture-embed.ts; asked of what is shown, so a hidden picture
  // does not count).
  // (and so does the SMILES text: a hidden reaction is not read out)
  const shownPart = hiddenOut ?? part;
  const shownOwn = holdsCroppedPicture(shownPart) ? null : shownPart === part ? own : writeCdxml(shownPart, { name: 'Clipboard.cdxml', textMeasure: measureText, own: true });
  const cdxNotes: string[] = [];
  const cdxml = hasPictures(part) ? writeCdxml(part, { name: 'Clipboard.cdxml', textMeasure: measureText, cdx: true, notes: cdxNotes }) : own;
  lastCopy = own;
  copiedSince = false;
  lastPart = part;
  const native = nativeDrawingText(part);
  lastNative = native;
  const stamp = ++copyStamp;
  lastText = null;
  /** Something else was copied while this one waited: this drawing isn't kept for Paste either (unless a later copy's is there by now). */
  const givenUp = (): string => {
    // (the drawing alone: the size and mark kept by now can be a picture's copied after it)
    if (stamp === copyStamp) forgetDrawing();
    taken(false);
    return COPIED_SINCE;
  };
  const what = sel ? 'Copied' : 'Copied the whole drawing';
  // a table on its own also goes out as cells, so Word and Excel paste a table they can edit
  // (Paste Special still offers the picture)
  const tsv = table ? tableTsv(table) : null;
  lastTableText = tsv;
  if (nativeClipboard && pic) {
    const { canvas, dpi } = pictureCanvas(part, pic);
    const enc = new TextEncoder();
    // (photos and other pictures in the drawing go in the EMF too: an Office paste, and a pasted object's
    // picture, shows the metafile when there is one rather than the bitmap beside it)
    const plainEmf = await pictureEmfWithPictures(pic);
    const emf = shownOwn === null ? plainEmf : withDrawing(plainEmf, shownOwn);
    // the structures as text too, after the pictures, so Word and PowerPoint still paste the picture:
    // "SMILES" for chemistry programs, and plain text for an ELN, a search box or a text editor only
    // when no object for Word goes with it (below)
    const smiles = table ? null : await structureSmiles(forSmiles.doc, !!sel, forSmiles.held, forSmiles.flags);
    if (await overtaken(turn)) return givenUp();
    const mdlct = table ? null : mdlctOf(forMolfile.doc, !!sel, forMolfile.held, forMolfile.flags);
    lastText = smiles;
    // Word, PowerPoint and Excel paste an object they can send back here to edit (a table stays cells)
    const object: [string, Uint8Array][] = wordObjects && !table ? [['Embed Source', enc.encode(own)], ['Object Descriptor', objectSize(emf)]] : [];
    // (the plain text is sent always, but the desktop app puts it on the clipboard only when the object
    // is not there: PowerPoint pastes plain text before an object, so the drawing came in as a text box.
    // An object that couldn't be made is left out and the text goes instead. Copy As ▸ Copy as SMILES
    // still copies the text; "SMILES" ends with a NUL, as text on the Windows clipboard does)
    const text: [string, Uint8Array][] = [
      ...(mdlct ? [['MDLCT', mdlct]] as [string, Uint8Array][] : []),
      ...(smiles ? [['SMILES', enc.encode(smiles + '\0')], ['CF_UNICODETEXT', enc.encode(smiles)]] as [string, Uint8Array][] : []),
    ];
    // (ChemDraw's binary copy is one format of several: one that can't be written is left out, with why, and the others still go on the clipboard)
    let cdx: Uint8Array | null = null;
    try { cdx = cdxmlToCdx(cdxml, cdxNotes); } catch (e) { cdxNotes.push(`the ChemDraw (CDX) copy was left out: ${e instanceof Error ? e.message.replace(/\.$/, '') : String(e)}`); }
    const block = packFormats([
      [NATIVE_FORMAT, enc.encode(native)],
      [OWN_FORMAT, enc.encode(own)],
      ...(cdx ? [[CDX_FORMAT, cdx]] as [string, Uint8Array][] : []),
      ...object,
      ...(table ? [['HTML Format', cfHtml(tableHtml(table))], ['CF_UNICODETEXT', enc.encode(tsv!)]] as [string, Uint8Array][] : []),
      ['CF_ENHMETAFILE', emf],
      ['CF_DIB', canvasDib(canvas, dpi)],
      ...text,
    ]);
    if (await overtaken(turn)) return givenUp();
    // (the app says when the object for Word couldn't be made and was left out)
    const left = await invoke<string | null>('clipboard_write', rawBytes(block));
    taken(true);
    // (the app's answer is the reason alone, as Windows words it: a sentence of its own, so its first letter goes small here)
    const why = left?.trim().replace(/\.$/, '').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
    if (left != null) cdxNotes.push(`the object for Word and PowerPoint was left out${why ? `: ${why}` : ''}`);
    if (!labels) cdxNotes.push(STEREO_LEFT_OUT.replace(/^Some/, 'some').replace(/\.$/, ''));
    const said = cdxNotes.length ? ` (${cdxNotes.join('; ')})` : '';
    return table ? `${what}${said}. Paste into Word or Excel for a table, or into PowerPoint for a picture.`
      : wordObjects && left == null ? `${what}${said}. In Word or PowerPoint, double-click the pasted drawing to edit it here.` : `${what}${said}. Paste into Word or PowerPoint for a picture.`;
  }
  // The PNG goes in as a promise so the clipboard is asked straight away, while the key press
  // still counts (Safari insists on this).
  // A browser's clipboard picture carries no size, so ChemDraw and Office size it from its pixels:
  // at 300 dpi a drawing pasted two to three times too big (and a big crystal structure slowed
  // ChemDraw to a crawl). At 150 dpi it pastes near its own size and stays sharp enough.
  const paint = (p: Picture): Promise<Blob> => {
    const { canvas } = pictureCanvas(part, p, WEB_COPY_DPI);
    rememberCopiedPicture(canvas);
    // (on white, as the desktop app's bitmap is: ChemDraw shows a PNG's see-through parts as black)
    // (a large picture takes a moment: something copied meanwhile is not covered by it)
    return canvasPng(canvas, '#ffffff').then((b) => { stale(); return b; });
  };
  // (a picture still loading would go out as a gray box or be left out: the clipboard is asked now and waits
  // for it)
  /** Something else was copied while this copy waited: what it still owes the clipboard fails, and so does its write, or it would be put over the later one. */
  const stale = () => { if (turn !== copyTurn) throw new Error(COPIED_SINCE); };
  const png = pic && !later ? paint(pic) : fxDrawingReady(part, true).then(() => {
    stale();
    const p = recordPicture(part);
    if (!p) throw new Error(NOTHING_TO_COPY);
    return paint(p);
  });
  png.catch(() => { /* said below, when the clipboard gives up on it */ });
  watchLaterWrites();
  try {
    const formats: Record<string, Blob | Promise<Blob>> = { 'image/png': png };
    if (table) {
      formats['text/html'] = new Blob([tableHtml(table)], { type: 'text/html' });
      formats['text/plain'] = new Blob([tsv!], { type: 'text/plain' });
    }
    if (webFormatOk()) {
      formats[WEB_NATIVE_FORMAT] = new Blob([native], { type: WEB_NATIVE_FORMAT.slice(4) });
      formats[WEB_FORMAT] = new Blob([own], { type: WEB_FORMAT.slice(4) });
    }
    // the structures' SMILES as text (as ChemDraw's copy has), worked out while the clipboard waits
    if (!table && smilesMaker && part.atoms.size) {
      formats['text/plain'] = structureSmiles(forSmiles.doc, !!sel, forSmiles.held, forSmiles.flags).then((sm) => { stale(); lastText = sm; return new Blob([sm ?? ''], { type: 'text/plain' }); });
      formats['text/plain'].catch(() => { /* said below, when the clipboard gives up on it */ });
    }
    try {
      await writeOwn(formats);
    } catch (err) {
      stale();
      // (a browser that won't take text worked out later still gets the picture)
      if (!formats['text/plain'] || table) throw err;
      delete formats['text/plain'];
      lastText = null;
      await writeOwn(formats);
    }
  } catch {
    // (what the clipboard holds, and whether it was refused, is the later copy's to say)
    if (turn !== copyTurn) return givenUp();
    // (the clipboard still holds what it had before: Paste here gives this drawing, not that)
    writeRefused = true;
    watchLaterWrites();
    taken(false);
    return `${what} for pasting here. This browser would not take the picture.`;
  }
  if (turn === copyTurn) writeRefused = false;
  taken(true);
  return `${table ? `${what} as a table and a picture.` : `${what}. Paste here for the drawing, or elsewhere for a picture.`}${labels ? '' : ` ${STEREO_LEFT_OUT}`}`;
}

/**
 * Copy a picture made of recorded shapes (a chart, say): on Windows as a metafile and a bitmap,
 * so Word and PowerPoint paste it sharp at any size; elsewhere as a PNG. `saveCommand` as copySvg's:
 * the command that saves the picture instead, named when the browser refuses (null for none).
 */
export async function copyPictureItems(items: Item[], box: EmfBox, canvas: HTMLCanvasElement, dpi: number, saveCommand: string | null): Promise<string> {
  forgetCopy();
  rememberCopiedPicture(canvas);
  lastPictureShown = { w: box.x2 - box.x1, h: box.y2 - box.y1 };
  if (nativeClipboard) {
    await invoke('clipboard_write', rawBytes(packFormats([['CF_ENHMETAFILE', itemsToEmf(items, box)], ['CF_DIB', canvasDib(canvas, dpi)]])));
    return 'Copied as a picture. Paste into Word, PowerPoint or a slide here.';
  }
  try {
    const since = await writePicture(canvasPng(canvas, '#ffffff'));
    if (since) return since;
  } catch {
    return `This browser would not take the picture.${saveCommand ? ` Use ${saveCommand} instead.` : ''}`;
  }
  return 'Copied as a picture.';
}

/**
 * Put an SVG picture on the clipboard as SVG, which Word, PowerPoint, Inkscape and Illustrator
 * paste as a picture they can scale (and ungroup into shapes). Not also as text: ChemDraw, which
 * reads no SVG, would paste the markup. Browsers that can't hand other programs SVG get the text.
 * `saveCommand`: the command that saves the picture instead, named in the message when the browser refuses
 * (Export Picture on a drawing, slide or design; a chart in a sheet and an SI crystal structure say
 * Save as Picture; null where there is none, as for a Document's figure or a sheet's cell).
 */
export async function copySvg(svg: string, saveCommand: string | null = 'Export Picture', turn = copyTurn): Promise<string> {
  if (nativeClipboard ? await overtaken(turn) : turn !== copyTurn) return COPIED_SINCE;
  forgetCopy();
  const own = copyTurn, bytes = new TextEncoder().encode(svg);
  if (nativeClipboard) {
    // (one the clipboard doesn't take gives its turn back to a copy still being made before it)
    try { await invoke('clipboard_write', rawBytes(packFormats([['image/svg+xml', bytes]]))); } catch (e) { giveBackTurn(own); throw e; }
    return 'Copied as SVG.';
  }
  const formats: Record<string, Blob> = svgFormatOk() ? { 'image/svg+xml': new Blob([svg], { type: 'image/svg+xml' }) } : { 'text/plain': new Blob([svg], { type: 'text/plain' }) };
  try {
    await navigator.clipboard.write([new ClipboardItem(formats)]);
  } catch {
    try {
      await navigator.clipboard.writeText(svg);
    } catch {
      return `This browser would not take the SVG.${saveCommand ? ` Use ${saveCommand} instead.` : ''}`;
    }
  }
  return formats['image/svg+xml'] ? 'Copied as SVG.' : 'Copied as SVG text. This browser can only hand other programs the text.';
}

/**
 * The selected things (everything when `sel` is null) as an SVG picture, or null when there is
 * nothing to show. A picture made as SVG here (a crystal structure, say) picked on its own goes
 * out as that SVG itself, so other programs get its shapes rather than a picture inside a picture
 * (not one with a border, rounded corners or a shadow, which its own file doesn't have).
 */
export function drawingSvg(doc: Doc, sel: Selection | null, margin = 2): string | null {
  return partSvg(copiedDrawing(doc, sel), margin);
}

/** A drawing's picture turned about its middle (degrees clockwise), as a Document's page shows it. */
function turnedPicture(pic: Picture | null, turn: number, margin: number): Picture | null {
  if (!pic || !(turn % 360)) return pic;
  const { x1, y1, x2, y2 } = pic.box;
  const items = turnItems(pic.items, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, { rot: turn, flipH: false, flipV: false });
  const b = itemBounds(items);
  return b ? { ...pic, items, box: mitersInside(items, { x1: b.x1 - margin, y1: b.y1 - margin, x2: b.x2 + margin, y2: b.y2 + margin }) } : pic;
}

/** drawingSvg of a drawing already taken out of the document. */
function partSvg(part: Doc, margin = 2, /** Told how many pictures were left out; '' is given when they were all there was. */ told?: { missed: number }, turn = 0): string | null {
  if (isEmpty(part)) return null;
  const only = part.shapes.size === 1 && part.atoms.size + part.captions.size + part.arrows.size === 0 ? [...part.shapes.values()][0] : null;
  if (only?.kind === 'picture' && only.src && /^data:image\/svg\+xml/.test(only.src) && !turn && !only.rot && !only.crop && !only.flipH && !only.flipV && !only.fx && !only.look) {
    try {
      // (without a drawing of ours the picture holds from before: the caller puts in the one it is now,
      // when drawings are kept in pictures, and none is kept otherwise)
      const text = withoutDrawing(new TextDecoder().decode(fromDataUrl(only.src).bytes));
      const w = Math.abs(only.x2 - only.x1), h = Math.abs(only.y2 - only.y1);
      // (sized as placed, in points)
      const root = svgStartTag(text);
      if (!root) return text;
      const size = (tag: string, name: 'width' | 'height', v: number) => tag.replace(name === 'width' ? /\swidth="[^"]*"/ : /\sheight="[^"]*"/, ` ${name}="${+v.toFixed(2)}pt"`);
      return text.slice(0, root.start) + size(size(text.slice(root.start, root.end), 'width', w), 'height', h) + text.slice(root.end);
    } catch { /* drawn below instead */ }
  }
  const pic = turnedPicture(recordPicture(part, margin), turn, margin);
  if (!pic) return null;
  const left = { count: 0 }, svg = pictureSvg(pic, left);
  if (told) told.missed = (pic.missed ?? 0) + left.count;
  // (nothing in it but pictures that were left out: no picture to give, where the caller says so)
  return told && left.count && left.count >= pic.items.length ? '' : svg;
}

/** `unlabeled`: some R/S and E/Z labels could not be worked out, so they are not in it. */
interface SharedSvg { svg: string; cropped: boolean; missed: number; unlabeled?: true }

/**
 * drawingSvg for an SVG that leaves the app (Copy as SVG): cropped pictures cut down to the part
 * shown, so the part cut away is not in it (`cropped`: there was one; `missed`: ones that couldn't
 * be read, left out).
 */
export async function drawingSvgToShare(doc: Doc, sel: Selection | null, /** Room round it, in points (a Document's picture: none, so it is its placed size). */ margin = 2, /** A Document's figure turned on its page (degrees clockwise): drawn so. */ turn = 0): Promise<SharedSvg | null> {
  const part = copiedDrawing(doc, sel);
  // (a picture with effects (cut to a shape, its background removed, recolored) reaches the SVG through its effects
  // picture, which is the whole original until its image has decoded: wait for it, so a drawing never shown on screen
  // shows them too; only pictures with effects are drawn from a decoded copy, a plain crop is cut from the data itself)
  await fxDrawingReady(part);
  const unlabeled = await stereoReady([part]) ? {} : { unlabeled: true as const };
  // (all from the drawing as it was taken out, not as it is after the wait: what was checked is what goes)
  if (!holdsCroppedPicture(part)) {
    // (a shape's picture fill that couldn't be worked in was left out: said too)
    const told = { missed: 0 };
    const svg = partSvg(part, margin, told, turn);
    if (svg !== null) return { svg, cropped: false, missed: told.missed, ...unlabeled };
    const unread = unreadFills(part);
    return unread ? { svg: '', cropped: false, missed: unread } : null;
  }
  // (one whose effects picture still isn't there, its image not decoded in time or not decodable,
  // would be drawn as the whole original: left out, and counted with the ones that couldn't be read)
  const unmade = dropUnreadFx(part);
  if (isEmpty(part)) return unmade ? { svg: '', cropped: true, missed: unmade } : null;
  const pic = turnedPicture(recordPicture(part, margin), turn, margin);
  // (nothing left to draw but hidden things: said as pictures that couldn't be read, when there were some)
  if (!pic) return unmade ? { svg: '', cropped: true, missed: unmade } : null;
  const { svg, missed, empty } = await pictureSvgToShare(pic);
  // (and when the pictures left were all cropped ones that couldn't be read: nothing is copied, and that is said)
  if (empty && missed + unmade) return { svg: '', cropped: true, missed: missed + unmade };
  return { svg, missed: missed + unmade, cropped: true, ...unlabeled };
}

/** Said when Copy as SVG had nothing to copy but pictures it couldn't read (drawingSvgToShare's svg ''). */
export const SVG_NOT_READ = 'Not copied: the picture could not be read. Try again once it shows.';

/**
 * Said after Copy as SVG, Export Picture or a table cell's picture when pictures were left out
 * (drawingSvgToShare's `missed`): cropped ones not read, or ones cut to a shape or with their
 * background removed whose effects could not be worked in.
 */
export function missedPicturesNote(n: number): string {
  return !n ? '' : n === 1 ? 'One picture could not be read or have its effects applied, so it was left out.' : `${n} pictures could not be read or have their effects applied, so they were left out.`;
}

/**
 * What is said of pictures left out of a PDF (`were`: it is saved) or a printout (`are`: it is about to
 * be printed), part of a sentence: `cropped` ones that couldn't be read or cut, and ones whose `effects`
 * hide part of them and couldn't be worked in.
 */
export function leftOutOfPages(cropped: number, effects: number, tense: 'were' | 'are' = 'were'): string {
  const n = cropped + effects, what = effects ? 'picture' : 'cropped picture', why = effects ? `read or have ${n === 1 ? 'its' : 'their'} effects applied` : 'read or cut';
  return n === 1 ? `one ${what} could not be ${why} and ${tense === 'are' ? 'is' : 'was'} left out` : `${n} ${what}s could not be ${why} and ${tense} left out`;
}

/** Said after Copy as SVG when labels were left out of it, after a space ('' for none). */
export const unlabeledNote = (got: { svg: string; unlabeled?: true }): string => (got.unlabeled ? ` ${STEREO_LEFT_OUT}` : '');

/**
 * A Document's picture as an SVG to give away (Copy as SVG): one with effects (cut to a shape, its
 * background removed), cropped, turned or flipped drawn as shown, through drawingSvgToShare, never as its original;
 * others as themselves (an SVG picture as its own file, one with a frame or shadow and any other
 * picture inside an SVG, a turned photo upright), sized as placed, in points.
 */
export async function documentPictureSvgToShare(o: { kind: 'picture'; src: string; w: number; h: number; scale?: number; px?: { w: number; h: number }; crop?: { l: number; t: number; r: number; b: number }; look?: FigureLook; fx?: PictureFx; rot?: number; flipH?: boolean; flipV?: boolean; /** A chart: drawn whole from its data now, as on the page, not the picture kept with it. */ chart?: ChartBox }): Promise<{ svg: string; missed: number } | null> {
  const k = pictureScale(o.scale), w = +(o.w * k).toFixed(2), h = +(o.h * k).toFixed(2);
  if (o.chart) o = { ...o, ...chartPictureAs(o.chart, w, h, o.src) };
  const { frame = 0, frameColor, shadow } = o.look ?? {};
  // (less than 0, as Word has it, is room round the picture)
  const c = o.crop, cropped = !!c && !!(c.l || c.t || c.r || c.b);
  if (hasFx(o.fx) || cropped || (o.rot ?? 0) % 360 || o.flipH || o.flipV) {
    const look = { ...(frame ? { line: frame, ...(frameColor ? { lineColor: frameColor } : {}) } : {}), ...(shadow ? { shadow } : {}) };
    const d = new Doc();
    // (without a drawing of ours the picture holds from before, as below)
    let src = o.src;
    if (/^data:image\/svg\+xml/.test(src)) {
      try { src = dataUrl(new TextEncoder().encode(withoutDrawing(new TextDecoder().decode(fromDataUrl(src).bytes))), 'image/svg+xml'); } catch { /* as it is */ }
    }
    d.bulk(() => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: w, y2: h, src, ...(o.px ? { px: o.px } : {}), ...(cropped ? { crop: c } : {}), ...(o.fx ? { fx: o.fx } : {}), ...(frame || shadow ? { look } : {}), ...(o.rot ? { rot: o.rot } : {}), ...(o.flipH ? { flipH: true } : {}), ...(o.flipV ? { flipV: true } : {}) }));
    const got = await drawingSvgToShare(d, null, 0);
    return got ? { svg: got.svg, missed: got.missed } : null;
  }
  // (an EMF as the SVG it shows as: no program shows one inside an SVG; a picture that can't be shown is left out, and that is said)
  let src = showableSrc(o.src) ?? (/^data:/i.test(o.src) ? '' : o.src);
  if (!src) return { svg: '', missed: 1 };
  const metafile = src !== o.src;
  if (/^data:image\/svg\+xml/.test(src)) {
    try {
      // (without a drawing of ours the picture holds from before, as Copy as SVG of a drawing's picture gives it)
      const svg = withoutDrawing(new TextDecoder().decode(fromDataUrl(src).bytes));
      // (a metafile's has the size the file says, not the one it is placed at)
      if (!frame && !shadow) return { svg: metafile ? svg.replace(/^<svg ([^>]{0,400}?)width="[^"]{0,20}" height="[^"]{0,20}"/, `<svg $1width="${w}pt" height="${h}pt" preserveAspectRatio="none"`) : svg, missed: 0 };
      src = dataUrl(new TextEncoder().encode(svg), 'image/svg+xml');
    } catch { /* goes inside an SVG below */ }
  }
  const esc = (t: string) => xmlChars(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const image = turnedSvgImage(src, 0, 0, w, h) ?? `<image width="${w}" height="${h}" preserveAspectRatio="none" href="${esc(src)}"/>`;
  // (a frame and shadow as a picture on a slide has them in an SVG: a plain gray box for the shadow, and white under the picture, as on the page)
  const off = shadow ? SHADOWS[shadow].off : 0;
  const under = shadow ? `<rect x="${off}" y="${off}" width="${w}" height="${h}" fill="${shadow === 'soft' ? '#c9c9c9' : '#8c8c8c'}"/><rect width="${w}" height="${h}" fill="#ffffff"/>` : '';
  const edge = frame ? `<rect width="${w}" height="${h}" fill="none" stroke="${esc(frameColor ?? '#000000')}" stroke-width="${frame}"/>` : '';
  const [l, t, r, b] = lookExtent(o.look), W = +(w + l + r).toFixed(2), H = +(h + t + b).toFixed(2);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}pt" height="${H}pt" viewBox="${-l || 0} ${-t || 0} ${W} ${H}">${under}${image}${edge}</svg>`, missed: 0 };
}

/**
 * Something other than a drawing was copied here (cells, a document's text, a picture): the last
 * drawing copied is forgotten, so a paste that finds nothing it can read doesn't bring it back.
 */
export function forgetCopy(): void {
  copyTurn++;
  writeRefused = false;
  forgetDrawing();
  lastPictureSize = null;
  lastPictureMark = null;
  lastPictureShown = null;
}
/** The last drawing copied and its text are forgotten. */
function forgetDrawing(): void {
  lastCopy = null;
  lastPart = null;
  lastNative = null;
  lastText = null;
  lastTableText = null;
}

/**
 * Copy a picture (any image a browser can show, as a URL) as a PNG; on Windows as a PNG and a
 * bitmap. A crop (fractions of the picture cut off each side) copies only what is shown.
 */
export { pastedPictureThumb } from './picture-thumb';

export async function copyImage(src: string, crop?: { l: number; t: number; r: number; b: number },
  /** How the picture is turned and flipped where it is shown (a Document's Arrange > Rotate): the copy is as it is seen. */ turn?: { rot: number; flipH: boolean; flipV: boolean } | null,
  /** The size it is shown at (points): a picture shown stretched is turned as it is seen. */ shown?: { w: number; h: number },
  /**
   * Told the size in pixels of the picture put on the clipboard (made smaller past 16 megapixels, and
   * rounded) and its thumbnails (copiedThumbs), to know it again when it is pasted back.
   */ sized?: (px: { w: number; h: number; thumbs?: number[][] | null }) => void): Promise<string> {
  forgetCopy();
  const canvas = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const W = Math.max(1, img.naturalWidth), H = Math.max(1, img.naturalHeight);
      const k = croppedPixels(W, H, crop);
      const fh = !!turn?.flipH, fv = !!turn?.flipV;
      // (as the page draws it, turnAbout in doc-paint.ts: flipped about its middle, then turned clockwise; the canvas holds
      // the turned picture's whole bounding box)
      const { cs, sn } = turnTrig(turn?.rot ?? 0);
      // (stretched to the shape it is shown at when turned, as cropToPng; kept to what a canvas can hold)
      const turned = !!turn && (!!turn.rot || fh || fv);
      let dw = k.w, dh = turned && shown && shown.w > 0 && shown.h > 0 ? Math.max(1, Math.round((k.w * shown.h) / shown.w)) : k.h;
      const big = turnedPixels(dw, dh, turn?.rot ?? 0);
      const s = Math.min(1, 16384 / big.w, 16384 / big.h, Math.sqrt(16e6 / (big.w * big.h)));
      dw = Math.max(1, dw * s); dh = Math.max(1, dh * s);
      const box = s < 1 ? turnedPixels(Math.round(dw), Math.round(dh), turn?.rot ?? 0) : big;
      c.width = box.w;
      c.height = box.h;
      const g = c.getContext('2d')!;
      g.setTransform(cs * (fh ? -1 : 1), sn * (fh ? -1 : 1), -sn * (fv ? -1 : 1), cs * (fv ? -1 : 1), c.width / 2, c.height / 2);
      g.drawImage(img, k.x, k.y, k.w, k.h, -dw / 2, -dh / 2, dw, dh);
      sized?.({ w: c.width, h: c.height, thumbs: copiedThumbs(c) });
      resolve(c);
    };
    img.onerror = () => reject(new Error('this picture can\'t be shown'));
    // (a Windows metafile, which no browser shows, as the SVG the page shows it as)
    img.src = showableSrc(src) ?? src;
  });
  if (nativeClipboard) {
    const mine = copyTurn;
    const c = await canvas;
    const png = new Uint8Array(await (await canvasPng(c)).arrayBuffer());
    if (await overtaken(mine)) return COPIED_SINCE;
    await invoke('clipboard_write', rawBytes(packFormats([['PNG', png], ['CF_DIB', canvasDib(c, 96)]])));
    return 'Copied the picture.';
  }
  try {
    // (the PNG goes in as a promise, so the clipboard is asked while the key press still counts)
    const since = await writePicture(canvas.then((c) => canvasPng(c)));
    if (since) return since;
  } catch {
    return 'This browser would not take the picture.';
  }
  return 'Copied the picture.';
}

/** Is this the table last copied here (so the copy with its title and column widths can be pasted)? */
const ownTable = (text: string) => {
  if (!lastCopy || lastTableText === null) return false;
  const own = text.replace(/\r\n/g, '\n'), last = lastTableText.replace(/\r\n/g, '\n');
  // (a table of empty cells is only the tabs and line ends between them)
  return own.trim() ? own.trim() === last.trim() : /\t/.test(own) && own === last;
};
/**
 * Is this the SMILES put on the clipboard with the last drawing copied here (so the drawing itself
 * is pasted)? Our copy always puts its picture beside the text: the same SMILES copied as text from
 * somewhere else, with no picture, is that text.
 */
const ownSmiles = (text: string, picture: boolean) => picture && !!lastCopy && !!lastText && text.trim() === lastText;
/**
 * Whether a paste event holds a picture. One that shows no types or files at all can't say: it is
 * taken to have one, so our own SMILES there is the drawing, as it was before pictures were asked for.
 */
const eventPicture = (e: ClipboardEvent) => {
  const files = [...(e.clipboardData?.files ?? [])], types = [...(e.clipboardData?.types ?? [])];
  if (!files.length && !types.length) return true;
  return files.some((f) => f.type.startsWith('image/')) || types.includes('Files');
};

const hasPictures = (d: Doc) => [...d.shapes.values()].some((s) => s.kind === 'picture');

/** Whether this browser takes a format of the page's own on the clipboard. */
function svgFormatOk(): boolean {
  try {
    return typeof ClipboardItem !== 'undefined' && !!(ClipboardItem as unknown as { supports?: (t: string) => boolean }).supports?.('image/svg+xml');
  } catch {
    return false;
  }
}

function webFormatOk(): boolean {
  try {
    return typeof ClipboardItem !== 'undefined' && !!(ClipboardItem as unknown as { supports?: (t: string) => boolean }).supports?.(WEB_FORMAT);
  } catch {
    return false;
  }
}

/**
 * Is this pasted picture the one copied here last? Browsers hand back their own copy of a picture
 * (the same size and pixels, not the same bytes), so its size and a sample of what it shows are
 * compared: a picture from somewhere else that only has the same size is not taken for the
 * drawing. Where the picture can't be looked at, it is not taken for it.
 */
export async function isOwnPicture(bytes: Uint8Array, mime: string): Promise<boolean> {
  return !!lastCopy && await isLastPicture(bytes, mime);
}

/** isOwnPicture, for the last picture copied here whether or not it was a drawing's. */
async function isLastPicture(bytes: Uint8Array, mime: string): Promise<boolean> {
  if (!lastPictureSize || !lastPictureMark) return false;
  const px = imageSize(bytes, mime);
  if (!px || px.w !== lastPictureSize.w || px.h !== lastPictureSize.h) return false;
  const want = lastPictureMark;
  try {
    if (typeof createImageBitmap !== 'function') return false;
    const img = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    const got = pictureMark(img, px.w, px.h);
    img.close?.();
    // (a little leeway for a browser's colour handling)
    return !!got && got.every((v, i) => Math.abs(v - want[i]) <= 8);
  } catch {
    return false;
  }
}

/**
 * The drawing inside a picture copied or exported from here (a metafile, as Word and PowerPoint
 * copy it; a PNG or SVG exported with the drawing inside: src/io/picture-drawing.ts), or null.
 */
export function pictureDrawing(bytes: Uint8Array, mime: string): Doc | null {
  const cdxml = mime === 'image/x-emf' ? drawingInEmf(bytes)
    : mime === 'image/png' ? drawingInPng(bytes)
    : mime === 'image/svg+xml' ? drawingInSvg(new TextDecoder().decode(bytes))
    : null;
  if (!cdxml) return null;
  try {
    return ownDrawing(cdxml);
  } catch {
    return null;
  }
}

/**
 * The drawing in a ChemDraw object (PowerPoint's or Word's copy of one, a compound file whose
 * CONTENTS stream is ChemDraw's CDX), or null when the object isn't ChemDraw's or can't be read.
 */
export function chemdrawObjectDrawing(object: Uint8Array): Doc | null {
  const data = chemdrawInObject(object);
  if (!data) return null;
  try {
    const { doc, text, stats } = readChemdrawObject(data);
    if (!looksLikeCdxml(text) || isEmpty(doc)) return null;
    if (stats.elementLists) elementListsOf.set(doc, stats.elementLists);
    const notes = new ObjectNotes();
    notes.add({ ...stats, told: { ...stats.told, elementLists: 0, unlabelledLists: 0 } });
    objectNotesOf.set(doc, notes.texts().join(' '));
    return doc;
  } catch {
    return null;
  }
}

/** Whether this text is SVG markup (which may have a drawing from here inside it). */
const looksLikeSvgText = (text: string): boolean => startsAsSvg(text);

/** SVG text with a drawing from here inside it: that drawing (null for any other text). */
function svgTextDrawing(text: string): Doc | null {
  return looksLikeSvgText(text) ? pictureDrawing(new TextEncoder().encode(text), 'image/svg+xml') : null;
}

/** SVG text with a drawing from here inside it, as a paste: the drawing, with the SVG kept for Insert as Picture. */
function svgTextPasted(text: string): Pasted | null {
  const inside = svgTextDrawing(text);
  return inside ? { kind: 'drawing', doc: inside, picture: { mime: 'image/svg+xml', bytes: new TextEncoder().encode(text) } } : null;
}

/** A pasted picture: the drawing it came from, when it is a copy of one made here, else the picture. */
async function picturePasted(bytes: Uint8Array, mime: string): Promise<Pasted> {
  // (the picture goes along, so a paste can offer Insert as Picture, as Office's paste options do)
  const inside = pictureDrawing(bytes, mime);
  if (inside) return { kind: 'drawing', doc: inside, picture: { mime, bytes } };
  const copy = lastCopy;
  // (a picture of something copied here, shapes or text with no drawing inside it: pasted as what was copied, with no picture to offer instead)
  if (copy && await isOwnPicture(bytes, mime)) return { kind: 'drawing', doc: ownDrawing(copy) };
  // (a chart or a crystal structure copied here as a picture: at the size it was copied at)
  const size = lastPictureShown;
  if (size && await isLastPicture(bytes, mime)) return { kind: 'picture', mime, bytes, size };
  return { kind: 'picture', mime, bytes };
}

/** What a paste found on the clipboard. */
export type Pasted =
  /** `picture`: the picture the drawing was read from (one exported or copied from here), so a paste can offer to keep it as the picture. */
  | { kind: 'drawing'; doc: Doc; picture?: { mime: string; bytes: Uint8Array } }
  | { kind: 'text'; text: string; html?: string }
  /** `size`: the size in points it was copied at here, when the picture itself no longer says. */
  | { kind: 'picture'; mime: string; bytes: Uint8Array; size?: { w: number; h: number } }
  | { kind: 'table'; rows: PastedRows }
  /** `html`: HTML with no text in it (a mark of this program's own copy, say). */
  | { kind: 'nothing'; html?: string };

/**
 * One word made only of what a SMILES string is made of (OpenSMILES: the organic-subset atoms B C
 * N O P S F Cl Br I, aromatic b c n o p s, * , atoms in brackets, bonds, branches, ring closures
 * and dots), with an atom in it: "Yield", "picture.png" or a web address isn't one (review F553).
 */
function smilesShaped(t: string): boolean {
  const part = /Cl|Br|[BCNOPSFIbcnops*]|\[[^[\]]*\]|%\d\d|[\d\-=#$:/\\.~()@+]/y;
  let atom = false;
  part.lastIndex = 0;
  while (part.lastIndex < t.length) {
    const m = part.exec(t);
    if (!m) return false;
    if (/^(?:Cl|Br|[A-Za-z*]|\[)/.test(m[0])) atom = true;
  }
  return atom;
}

/**
 * Whether the clipboard's text is a structure rather than its cells. A table in its HTML wins when
 * the text is cells too (it has a tab: Excel's cells, one of which holds a molfile), or when the
 * table's cells each hold a whole molfile (a column of them from Excel, with no tab); a page's code
 * listing or layout table around a molfile with no tab is still the molfile.
 */
function structureNotCells(text: string, html?: string | null): boolean {
  if (!isStructureText(text) || !/<table\b/i.test(html ?? '')) return isStructureText(text);
  if (text.includes('\t')) return false;
  // (with no tab, the table wins only when it is cells each holding a whole molfile, as Excel
  // copies a column of them: in a code listing the molfile runs over many cells, or sits beside
  // line numbers)
  const cells = (pastedTable(html, null) ?? []).flat().map((c) => c.runs.map((x) => x.text).join('')).filter((t) => t.trim());
  return !(cells.length >= 2 && cells.every((t) => hasMolfile(t, true)));
}

/** Text that could be a structure (a molfile, one word that could be SMILES, or a CXSMILES with its |…| extras). */
export function looksLikeChemistry(text: string): boolean {
  const t = text.trim();
  return t.includes('M  END') || isReactionSmiles(t) || !!cxSmiles(t) || (!!t && !/\s/.test(t) && smilesShaped(t));
}

/**
 * A Windows bitmap from the clipboard (no file header) as a .bmp file a web page can show. One
 * that can't be shown throws an Error (the paste then takes the text beside it): too short for its
 * header or for its pixels, or with an OS/2 2.x header (16 to 39 bytes). After a plain 40-byte
 * header come the color masks (three, 12 bytes, for BI_BITFIELDS, 3; four, 16 bytes, for
 * BI_ALPHABITFIELDS, 6) and the palette (3 bytes an entry after the 12-byte core header, 4 after
 * the others; none for a bit count of 0, whose pixels are a JPEG or PNG); each row of pixels is
 * padded to a whole number of 4-byte words. Microsoft's BITMAPINFOHEADER, BITMAPCOREHEADER and
 * "Bitmap Storage" documentation.
 */
export function dibToBmp(dib: Uint8Array): Uint8Array {
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const short = () => new Error('The bitmap on the clipboard is cut short.');
  if (dib.length < 12) throw short();
  const headerSize = v.getUint32(0, true);
  const core = headerSize === 12;
  if (!core && headerSize < 40 && headerSize >= 16) throw new Error('The bitmap on the clipboard has an OS/2 2.x header, which cannot be shown.');
  if (!core && (headerSize < 40 || dib.length < headerSize)) throw short();
  const width = core ? v.getUint16(4, true) : Math.abs(v.getInt32(4, true));
  const height = core ? v.getUint16(6, true) : Math.abs(v.getInt32(8, true));
  const bits = v.getUint16(core ? 10 : 14, true);
  const compression = core ? 0 : v.getUint32(16, true);
  let colors = core ? 0 : v.getUint32(32, true);
  if (!colors && bits >= 1 && bits <= 8) colors = 1 << bits;
  // three or four color masks follow a plain header when the bits are packed by masks
  const masks = headerSize === 40 ? (compression === 3 ? 12 : compression === 6 ? 16 : 0) : 0;
  const pixelsAt = headerSize + masks + colors * (core ? 3 : 4);
  // (uncompressed or packed by masks: every row is there, each padded to 4 bytes; RLE, JPEG and PNG pixels have no fixed length)
  if (compression === 0 || compression === 3 || compression === 6) {
    const row = Math.floor((bits * width + 31) / 32) * 4;
    if (dib.length < pixelsAt + row * height) throw short();
  } else if (dib.length <= pixelsAt) throw short(); // (with no pixel data at all it is no picture: the text pastes instead)
  const out = new Uint8Array(14 + dib.length);
  const o = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d; // "BM"
  o.setUint32(2, out.length, true);
  o.setUint32(10, 14 + pixelsAt, true);
  out.set(dib, 14);
  return out;
}

export function looksLikeCdxml(text: string): boolean {
  return startsAsCdxml(text);
}

/** Text from the clipboard (with its HTML, for its bold, italics and so on, when it came with some). */
function fromText(text: string, html?: string | null): Pasted {
  // (a damaged CDXML text is pasted as the text it is, not an error, as the other CDXML paths do)
  if (looksLikeCdxml(text)) { try { return { kind: 'drawing', doc: ownDrawing(text) }; } catch { /* pasted as text */ } }
  // (a molfile keeps its blank title line: only its end is trimmed)
  const t = clipboardChemistryText(text);
  return html ? { kind: 'text', text: t, html } : { kind: 'text', text: t };
}

/**
 * Text read from the Windows clipboard, up to its first NUL: text there ends with one, and the
 * memory after it, up to the block's size, may hold anything.
 */
export function clipboardTextOf(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
}

/**
 * The Windows clipboard's plain text, else the "SMILES" beside a drawing copied here: a drawing
 * copied as an object for Word and PowerPoint has its SMILES there only, not as plain text
 * (PowerPoint pastes plain text before an object). '' when neither is there.
 */
export async function nativeText(): Promise<string> {
  const t = await nativeFirst(['CF_UNICODETEXT', 'SMILES']);
  return t ? clipboardTextOf(t[1]) : '';
}

/**
 * In the Windows app, a paste whose event has no plain text, as after a drawing copied here as an
 * object for Word and PowerPoint (its SMILES goes only as "SMILES"): a text box that reads the
 * event's text itself reads `nativeText()` instead.
 */
export function pasteLacksText(data: DataTransfer | null | undefined): boolean {
  return nativeClipboard && !data?.getData('text/plain');
}

/** The first of these formats on the Windows clipboard. */
export async function nativeFirst(names: string[]): Promise<[string, Uint8Array] | null> {
  const res = await invoke<ArrayBuffer>('clipboard_read', { names });
  return unpackFormats(new Uint8Array(res))[0] ?? null;
}

/**
 * Read the Windows clipboard through the desktop app: a drawing (ours or ChemDraw's, or a ChemDraw object copied in PowerPoint or Word) first,
 * then text that could be a structure, then a picture (PNG, SVG, a Windows metafile as
 * MestReNova and Office copy, or a bitmap), then any other text.
 */
export async function readNativeClipboard(): Promise<Pasted> {
  // our drawing whole first (a copy from another window or session loses nothing), then as CDXML
  // ("Embed Source" is a drawing from here copied back out of Word: the app reads only its own objects)
  const drawing = await nativeClipboardDrawing(['Embed Source']);
  if (drawing) return { kind: 'drawing', doc: drawing };
  // a ChemDraw object copied in PowerPoint or Word: no ChemDraw data of its own on the clipboard,
  // but the object (a compound file) holds ChemDraw's drawing; its picture is only the fallback
  const object = await nativeFirst(['Embedded Object']).catch(() => null);
  const fromObject = object ? chemdrawObjectDrawing(object[1]) : null;
  if (fromObject) return { kind: 'drawing', doc: fromObject };
  // a picture of a drawing copied from here, copied back out of Word or PowerPoint: the drawing rides inside it
  const emf = await nativeFirst(['CF_ENHMETAFILE']);
  const inside = emf ? pictureDrawing(emf[1], 'image/x-emf') : null;
  if (inside) return { kind: 'drawing', doc: inside, picture: { mime: 'image/x-emf', bytes: emf![1] } };
  const text = await nativeText();
  // a table copied here, then cells from Excel, Word or a sheet here, before a word that could be
  // SMILES: a one-cell table's word is the table's (review F553); Excel also puts a picture of them on the clipboard
  if (ownTable(text)) return { kind: 'drawing', doc: ownDrawing(lastCopy!) };
  // an SVG copied from here as text, with its drawing inside (as the paste event and Edit ▸ Paste read it)
  const svgDrawing = svgTextPasted(text);
  if (svgDrawing) return svgDrawing;
  const html = await nativeFirst(['HTML Format']);
  const htmlText = html ? fromCfHtml(html[1]) : null;
  // (a molfile, SD record or CXSMILES with a tab in it is a structure, not a table)
  const table = structureNotCells(text, htmlText) ? null : pastedTable(htmlText, text);
  if (table) return { kind: 'table', rows: table };
  // (with its HTML, for Keep Source Formatting: a word such as CO or C1 may be text)
  if (looksLikeChemistry(text)) return fromText(text, htmlText);
  // (a list is text, though Word puts a picture of it beside it; one copied with a picture is pasted as the picture)
  if (text.trim() && listOnly(htmlText)) return fromText(text, htmlText);
  // a metafile with lines and text (a spectrum or chart from MestReNova or Excel) stays sharp, so it
  // beats a PNG of the same thing; a metafile that only wraps a photo, or can't be shown, does not
  if (emf && (emfToSvg(emf[1])?.vectors ?? 0) > 0) return { kind: 'picture', mime: 'image/x-emf', bytes: emf[1] };
  const pic = await nativeFirst(['PNG', 'image/svg+xml', 'CF_ENHMETAFILE', 'CF_DIB']);
  if (pic) {
    const [name, data] = pic;
    // (a PNG or SVG exported from here may hold its drawing)
    if (name === 'PNG') return picturePasted(data, 'image/png');
    if (name === 'image/svg+xml') return picturePasted(data, 'image/svg+xml');
    if (name === 'CF_ENHMETAFILE') return { kind: 'picture', mime: 'image/x-emf', bytes: data };
    // (a bitmap too short to be one is left out, and the text, if any, is pasted)
    try { return { kind: 'picture', mime: 'image/bmp', bytes: dibToBmp(data) }; } catch { /* no picture */ }
  }
  return text.trim() ? fromText(text, htmlText) : { kind: 'nothing' };
}

/**
 * Whether a paste event's text is only a drawing's structure as SMILES, put on the clipboard
 * beside the drawing itself: the SMILES of the last drawing copied here, or a one-word SMILES
 * (or molfile) with a picture and no formatted text, as ChemDraw copies (a text box then takes
 * the drawing, not the text).
 */
export function pasteHoldsDrawing(e: ClipboardEvent): boolean {
  if (copyWasRefused()) return true;
  const text = e.clipboardData?.getData('text/plain') ?? '';
  if (!text.trim()) return false;
  const picture = eventPicture(e);
  if (ownSmiles(text, picture)) return true;
  const html = e.clipboardData?.getData('text/html') ?? '';
  return !html.trim() && picture && looksLikeChemistry(text);
}

/**
 * What a browser paste event holds: a drawing or structure text, else a picture, else other
 * text, else the last drawing copied here.
 */
export async function readPasteEvent(e: ClipboardEvent, cells = false): Promise<Pasted> {
  const refused = refusedCopy();
  if (refused) return refused;
  const text = e.clipboardData?.getData('text/plain') ?? '';
  const picture = eventPicture(e);
  if (ownSmiles(text, picture)) {
    // (the same SMILES may be another window's copy of another drawing: where the browser keeps our own
    // formats, the drawing there is read first, and this window's last copy taken only when there is none.
    // Not when the picture beside it is the one copied here: that is this window's copy, pasted without
    // asking the browser for the clipboard, which Chrome and Edge may ask the person to allow)
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    const ask = webFormatOk() && !(file && await isOwnPicture(new Uint8Array(await file.arrayBuffer()), file.type));
    const whole = ask ? await webDrawing() : null;
    return whole ?? { kind: 'drawing', doc: ownDrawing(lastCopy!) };
  }
  // (a table copied here first: one cell's word would otherwise pass for a structure; review F553.
  // A sheet or document takes the table's own cells instead, so it passes `cells`)
  if (!cells && ownTable(text)) return { kind: 'drawing', doc: ownDrawing(lastCopy!) };
  if (looksLikeCdxml(text)) return fromText(text);
  // an SVG copied from here as text (browsers that can't copy SVG as a picture), with its drawing inside
  const svgDrawing = svgTextPasted(text);
  if (svgDrawing) return svgDrawing;
  // (a structure's text is never cells: on to the structure below, after a drawing copied here)
  const table = structureNotCells(text, e.clipboardData?.getData('text/html')) ? null : pastedTable(e.clipboardData?.getData('text/html'), text);
  if (table) return { kind: 'table', rows: table };
  if (looksLikeChemistry(text)) {
    // a structure's text with a picture beside it may be a drawing copied in another window here,
    // whose whole drawing a paste event doesn't show: read the clipboard for it before the text
    if (picture && !(e.clipboardData?.getData('text/html') ?? '').trim()) {
      const whole = await webDrawing();
      if (whole) return whole;
    }
    return fromText(text, e.clipboardData?.getData('text/html'));
  }
  // (a list is text, though Word puts a picture of it beside it; one copied with a picture is pasted as the picture)
  const listHtml = e.clipboardData?.getData('text/html');
  if (text.trim() && listOnly(listHtml)) return fromText(text, listHtml);
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
  // (a drawing with no structures copied in another window here puts no text beside its picture: read the clipboard for
  // the drawing before taking the picture, as the Paste menu does)
  if (file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // (not for this window's own copy, which picturePasted knows without asking the browser)
    if (!text.trim() && !(e.clipboardData?.getData('text/html') ?? '').trim() && !(lastCopy && await isOwnPicture(bytes, file.type))) {
      const whole = await webDrawing();
      if (whole) return whole;
    }
    return picturePasted(bytes, file.type);
  }
  if (text.trim()) return fromText(text, e.clipboardData?.getData('text/html'));
  // (HTML with no text beside it, a line across a page say, is something else copied since)
  if (listHtml?.trim()) return { kind: 'nothing', html: listHtml };
  return lastCopy ? { kind: 'drawing', doc: ownDrawing(lastCopy) } : { kind: 'nothing' };
}

/**
 * Whether this text, read from the clipboard, could have a drawing of ours beside it: the SMILES of
 * the last drawing copied here, structure text (another window's copy puts its SMILES there), or
 * SVG markup (a drawing copied here as SVG text has its drawing inside). Plain text and a
 * table's cells do not, so a paste of those need not look through the clipboard's other formats.
 */
export function mayHoldOwnDrawing(text: string): boolean {
  return ownSmiles(text, true) || looksLikeChemistry(text) || looksLikeSvgText(text);
}

/** What one reading of the clipboard gave: its text, its HTML when asked for, and all it holds, where the browser shows that. */
export interface MenuClipboard {
  text: string;
  html: () => Promise<string | null>;
  items: ClipboardItems;
  /** What was copied here last may not be what it holds: it has a text that the browser named and then did not give, or the browser would not show it and something else may have been copied since. */
  unread?: boolean;
}

const notAllowed = (err: unknown): boolean => (err as Error | null)?.name === 'NotAllowedError';

/**
 * The clipboard's text, and its HTML when asked for, for a Paste from a menu, in one reading: Firefox and Safari put
 * their own question to the person at each. No HTML there is '', and HTML the browser would not show is null.
 */
export async function readMenuClipboard(): Promise<MenuClipboard> {
  const board = navigator.clipboard;
  // (as it is before the browser asks: a click on its question can take the person out of the window for a moment, which is no copy)
  const since = copiedSince;
  if (typeof board?.read === 'function') {
    try {
      const items = await board.read();
      copiedSince = since;
      const get = async (type: string) => {
        const item = items.find((it) => it.types.includes(type));
        return item ? (await item.getType(type)).text() : '';
      };
      // (text it names and then doesn't give is no reason to ask the person again)
      const text = await get('text/plain').catch(() => null);
      return { text: text ?? '', html: () => get('text/html').catch(() => null), items, ...(text === null ? { unread: true } : {}) };
    } catch (err) {
      copiedSince = since;
      // (the person said no: not asked again)
      if (notAllowed(err)) return { text: '', html: async () => null, items: [], ...(since ? { unread: true } : {}) };
    }
  }
  let unread = false;
  const text = (await board?.readText?.().catch(() => { unread = since; return ''; })) ?? '';
  copiedSince = since;
  return { text, html: async () => null, items: [], ...(unread ? { unread } : {}) };
}

/**
 * For the Paste menu item in a browser, which gets no paste event. `cells`: a sheet or document
 * is pasting, which takes a table copied here as its cells rather than as a drawing. `seen` is
 * given the clipboard's HTML whatever is pasted ('' where there is none, left unset where the
 * browser doesn't say), to know this window's own copy by the mark in it. `menu`: the clipboard
 * as it was just read (readMenuClipboard), so the person is not asked about it a second time.
 */
export async function readWebClipboard(cells = false, seen?: { html?: string }, menu?: MenuClipboard): Promise<Pasted> {
  const refused = refusedCopy();
  if (refused) return refused;
  // (as it is before the browser asks: see readMenuClipboard)
  const since = copiedSince;
  const text = menu ? menu.text : await navigator.clipboard.readText().catch(() => '');
  // (a picture, and our own formats, when the browser lets the page see them). Not for a
  // structure's text that can't be a copy of ours: the SMILES of the drawing last copied here, or,
  // where the browser keeps formats of the page's own (Chrome, Edge), a copy in another window.
  // Safari and Firefox ask the person each time the rest of the clipboard is read.
  const mayBeOurs = (!!lastCopy && !!lastText && text.trim() === lastText) || webFormatOk() || !!seen;
  const items = menu ? menu.items : (looksLikeCdxml(text) || looksLikeChemistry(text)) && !mayBeOurs ? [] : await navigator.clipboard.read?.().catch(() => []) ?? [];
  copiedSince = since;
  // (where the browser won't show the page what else is there, the text is taken as ours as before;
  // a drawing in our own formats is read first: another window's copy of another drawing can have the same SMILES)
  if (ownSmiles(text, !items.length || items.some((it) => it.types.some((t) => t.startsWith('image/'))))) {
    const whole = await webDrawing(items);
    return whole ?? { kind: 'drawing', doc: ownDrawing(lastCopy!) };
  }
  // (a table copied here first: one cell's word would otherwise pass for a structure; review F553)
  if (!cells && ownTable(text)) return { kind: 'drawing', doc: ownDrawing(lastCopy!) };
  // our drawing, where the browser kept a format of our own, before the structure's text beside
  // it: a copy made in another window here pastes whole, not as its SMILES (when it can't be
  // read, the text below is pasted)
  const damaged = { text: '' };
  const ours = await webDrawing(items, damaged);
  if (ours) return ours;
  // the same order as a paste event: CDXML, an SVG with its drawing inside, a table (a one-cell
  // table's word such as NO or CO is the table's, review F553; seen where the browser showed the
  // clipboard's other formats), then structure text
  if (looksLikeCdxml(text)) return fromText(text);
  const svgDrawing = svgTextPasted(text);
  if (svgDrawing) return svgDrawing;
  const htmlItem = items.find((it) => it.types.includes('text/html'));
  // (HTML or a picture that the browser names and then doesn't give is passed over, and the rest pasted)
  const html = htmlItem ? await htmlItem.getType('text/html').then((b) => b.text()).catch(() => null) : null;
  if (seen && items.length && !(htmlItem && html === null)) seen.html = html ?? '';
  const table = structureNotCells(text, html) ? null : pastedTable(html, text);
  if (table) return { kind: 'table', rows: table };
  if (looksLikeChemistry(text)) return fromText(text, html);
  if (text.trim() && listOnly(html)) return fromText(text, html);
  for (const it of items) {
    for (const type of it.types.filter((t) => t.startsWith('image/'))) {
      const bytes = await it.getType(type).then((b) => b.arrayBuffer()).catch(() => null);
      if (bytes?.byteLength) return picturePasted(new Uint8Array(bytes), type);
    }
  }
  if (text.trim()) return fromText(text, html);
  // (our own CDXML that can't be read, with nothing else beside it: pasted as the text it is, as fromText pastes damaged CDXML)
  if (damaged.text.trim()) return fromText(damaged.text);
  // (nor when the clipboard was seen to hold something else: HTML alone, say. Our own formats and a picture that can't be read, or an
  // empty clipboard, are that drawing's while nothing else can have been copied)
  const likeOurs = (t: string) => t === WEB_FORMAT || t === WEB_NATIVE_FORMAT || t.startsWith('image/');
  const other = items.some((it) => it.types.some((t) => t !== 'text/plain' && !likeOurs(t)));
  return lastCopy && !menu?.unread && !copiedSince && !other ? { kind: 'drawing', doc: ownDrawing(lastCopy) } : { kind: 'nothing', ...(html ? { html } : {}) };
}

/** What Paste from a menu on a drawing takes in a browser, read in one go, so the person is asked about it once. */
export const readWebMenu = async (): Promise<Pasted> => refusedCopy() ?? readWebClipboard(false, undefined, await readMenuClipboard());

/**
 * Our drawing in the browser's clipboard formats of our own (`items`, else read now): whole
 * first, then as CDXML; null when neither is there or can be read (`damaged` is then given our
 * CDXML that could not be read, for the caller to paste as text when nothing else is there).
 */
async function webDrawing(items?: ClipboardItems, damaged?: { text: string }): Promise<Pasted | null> {
  try {
    items ??= webFormatOk() ? await navigator.clipboard.read?.() ?? [] : [];
  } catch {
    return null;
  }
  const whole = items.find((it) => it.types.includes(WEB_NATIVE_FORMAT));
  const wholeText = whole ? await whole.getType(WEB_NATIVE_FORMAT).then((b) => b.text()).catch(() => '') : '';
  const fromWhole = wholeText ? nativeDrawing(wholeText) : null;
  const own = items.find((it) => it.types.includes(WEB_FORMAT));
  const ownText = own ? await own.getType(WEB_FORMAT).then((b) => b.text()).catch(() => '') : '';
  if (fromWhole) {
    if (looksLikeCdxml(ownText)) setPasteFallback(fromWhole, async () => cdxmlDrawing(ownText));
    return { kind: 'drawing', doc: fromWhole };
  }
  if (looksLikeCdxml(ownText)) {
    try {
      return { kind: 'drawing', doc: ownDrawing(ownText) };
    } catch {
      if (damaged) damaged.text = ownText;
      return null;
    }
  }
  return null;
}

/** The clipboard's plain text, ignoring any drawing on it (Paste SMILES). */
export async function readClipboardText(): Promise<string> {
  // (after a drawing copied here that the browser would not put on the clipboard, the clipboard
  // still holds older text from before the copy: never return that stale text)
  if (copyWasRefused()) return '';
  if (nativeClipboard) return nativeText();
  return navigator.clipboard.readText();
}

/** Names of the formats on the Windows clipboard (to see what another program copied). */
export async function clipboardFormats(): Promise<string[]> {
  return nativeClipboard ? invoke<string[]>('clipboard_formats') : [];
}

/** Put these formats on the Windows clipboard (most detailed first). */
export async function writeNativeFormats(items: [string, Uint8Array][]): Promise<void> {
  await invoke('clipboard_write', rawBytes(packFormats(items)));
}

/** Our own copy of sheet cells on the clipboard. */
export const CELLS_FORMAT = 'Chem Illustrator Cells';

/**
 * HTML for the Windows clipboard ("HTML Format"): a header giving where the page and the copied
 * part start and end, counted in bytes of UTF-8, as Word and Excel read it.
 */
export function cfHtml(fragment: string): Uint8Array {
  const enc = new TextEncoder();
  const pre = '<html><head><meta charset="utf-8"></head><body><!--StartFragment-->';
  const post = '<!--EndFragment--></body></html>';
  const head = (a: number, b: number, c: number, d: number) =>
    `Version:0.9\r\nStartHTML:${pad(a)}\r\nEndHTML:${pad(b)}\r\nStartFragment:${pad(c)}\r\nEndFragment:${pad(d)}\r\n`;
  const pad = (n: number) => String(n).padStart(10, '0');
  const h = head(0, 0, 0, 0).length;
  const startFrag = h + enc.encode(pre).length;
  const endFrag = startFrag + enc.encode(fragment).length;
  const end = endFrag + enc.encode(post).length;
  return enc.encode(head(h, end, startFrag, endFrag) + pre + fragment + post);
}

/**
 * The HTML inside "HTML Format" clipboard data. Its header (the "Name:value" lines before the
 * markup; Microsoft's "HTML Clipboard Format" documentation) gives where the HTML starts and ends as
 * byte offsets. Only the header is read for them, never the HTML. EndHTML is trusted only where it
 * ends a tag: a program that counted characters instead of bytes puts it short of the end in text
 * that isn't ASCII, and then the HTML runs to the end of its </html>, or of the data. StartHTML -1
 * (no HTML context) gives the fragment, StartFragment to EndFragment.
 */
export function fromCfHtml(bytes: Uint8Array): string {
  const firstTag = bytes.indexOf(0x3c);
  // (the header is ASCII: read byte for byte, up to the first markup)
  let header = '';
  for (let i = 0; i < Math.min(firstTag < 0 ? bytes.length : firstTag, 4096); i++) header += String.fromCharCode(bytes[i]);
  const field = (name: string) => { const m = /^([A-Za-z]+):(-?\d+)\s*$/.exec(header.split(/\r\n|\r|\n/).find((l) => l.startsWith(`${name}:`)) ?? ''); return m ? Number(m[2]) : null; };
  const noNuls = (t: string) => { let n = t.length; while (n > 0 && t.charCodeAt(n - 1) === 0) n--; return t.slice(0, n); };
  const dec = new TextDecoder();
  const startHtml = field('StartHTML'), endHtml = field('EndHTML');
  const inside = (n: number | null): n is number => n !== null && n >= 0 && n <= bytes.length;
  if (startHtml === -1) {
    // (the fragment alone: its end is where "<!--EndFragment-->" or the data's end is)
    const from = field('StartFragment'), to = field('EndFragment');
    if (inside(from) && from < bytes.length) {
      const fits = inside(to) && to > from && (to === bytes.length || bytes[to] === 0x3c);
      const rest = dec.decode(bytes.subarray(from, fits ? to : bytes.length));
      const cut = fits ? rest.length : rest.indexOf('<!--EndFragment-->');
      return noNuls(cut < 0 ? rest : rest.slice(0, cut));
    }
  }
  const start = inside(startHtml) && startHtml > 0 && startHtml < bytes.length ? startHtml : firstTag;
  if (start < 0) return '';
  // (EndHTML where it ends a tag; else to the end of the last </html>, or of the text)
  if (inside(endHtml) && endHtml > start && bytes[endHtml - 1] === 0x3e) return noNuls(dec.decode(bytes.subarray(start, endHtml)));
  const rest = dec.decode(bytes.subarray(start));
  const close = rest.toLowerCase().lastIndexOf('</html>');
  return noNuls(close < 0 ? rest : rest.slice(0, close + 7));
}
