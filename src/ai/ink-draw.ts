// Convert Ink with AI: what was read from ink, drawn where the ink was (inside the caller's edit).

import type { Rect, Vec } from '../geom';
import { rectsOverlap } from '../geom';
import { Doc, type Contents, type TextRun } from '../model';
import { arrowTextFontOf, arrowTextSizeOf } from '../drawing-styles';
import { elementNumber } from '../chem/elements';
import { atomsBox, type Selection } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import { structureMover } from '../chem/move-structure';
import { addMolfile } from '../io/chem-formats';
import { insertDrawing } from '../io/clipboard';
import { dimerUnit, ionsAsTyped, leftNote, sureCharges } from '../text/charge-digits';
import { drawnFormulas } from '../text/chemtext';
import { newArrowSizes, type DocStyle } from '../style';
import type { InkItem } from './ink-read';

/** Something read from ink, ready to draw: where its ink was, a structure's molfile, an arrow's line; or, once changed by hand, the drawing it was made into. */
export interface InkThing { item: InkItem; box: Rect; molblock?: string | null; line?: { tail: Vec; head: Vec; sweep: number }; contents?: Contents }

/** What is an anion with a minus after it, where another word (Ph-, TBS-, E/Z-, N-) has a bond or a hyphen. */
const ANION = /^(?:[inst]-?)?(?:F|Cl|Br|I|X|H|Nu|LG|CN|NC|SCN|NCS|OCN|NCO|TFSI|NTf|TFA|TCA|HMDS|BArF|OH|SH|HS|HOO|HCOO|OCl|ClO|OBr|BrO|Cp|(?:Tf|Ts|Ms|Ac|Bz|Bn|Me|Et|Pr|Bu|Ph|Ar|R|H|Cl)[OS]|O(?:Tf|Ts|Ms|Ac|Bz|Bn|Me|Et|Pr|Bu|Ph|Ar|R))$/;

/** Words that are element symbols too: "In 2+ steps" is no indium ion. */
const WORDS: ReadonlySet<string> = new Set(['I', 'In', 'As', 'At', 'He', 'Be', 'No', 'Am']);
/** A charge written after a space (Hg2 2+, Fe 3+), with the end of the writing, a mark, a state, a solvent in brackets or another ion after it: "K2CO3 2+ equiv" is an amount, and "K2CO3 2-MeTHF" and "Et3N 4-DMAP" are two reagents. */
const APART = /(^|[\s(,·/])\d?([A-Z][A-Za-z0-9()[\]]*) ([1-9][+\-−])(?=$|[),;·/]|\n(?!\d)| (?:[+/→]|->|\((?:aq|s|l|g)\b|and [A-Z]|\([A-Z][A-Za-z0-9]*\)(?![\-−A-Za-z0-9])|[A-Z][A-Za-z0-9()[\]]* ?\d?[+\-−](?![A-Za-z0-9]))|\((?:aq\.?|s|l|g)\)(?![\-−A-Za-z0-9]))/g;

/** Why a charge in an item's writing is left as it was written (O2-: a count or a charge?), or ''. */
export function unsureCharges(item: InkItem): string {
  return (item.kind === 'text' ? [item.text] : item.kind === 'arrow' ? [item.above, item.below] : []).map((t) => leftNote(ionsAsTyped(t).map((i) => i.text))).filter(Boolean).join(' ');
}

/** A text's runs as it is written in a drawing: its formulas set as formulas, and nothing else (80-90 °C, 2-3 h and 10/22/2026 have no charges or counts). */
const runsOf = (text: string, look: Partial<TextRun> = {}): TextRun[] => {
  // (a charge written on the line, as in Fe3+, is raised with its digits)
  const up = sureCharges(text);
  const how: (Partial<TextRun> | undefined)[] = Array.from({ length: text.length }), formula = { formula: true }, sup = { sup: true }, isotope = { italic: true }, count = { sub: true };
  for (const f of drawnFormulas(text)) {
    // (the d6 of DMSO-d6: an italic d, its count lowered)
    if (f.text[0] === 'd') { how[f.start] = isotope; how.fill(count, f.start + 1, f.end); continue; }
    how.fill(formula, f.start, f.end);
    // (the sign after it, NH4+ and BF4-, but not the hyphen of K2CO3-mediated, a bond of CH3-(CH2)4-CH3 or the dash after a metal dimer, [Rh(cod)Cl]2- BINAP)
    if (/\][24]$/.test(f.text) && text[f.end] !== '+' && dimerUnit(f.text)) continue;
    if (/^(?:\+(?![A-Za-z0-9])|[\-−](?:(?![A-Za-z0-9([>])|(?=\((?:aq\.?|s|l|g)\)(?![\-−A-Za-z0-9]))))/.test(text.slice(f.end))) how[f.end] = sup;
  }
  // (an ion of one element or a group with no count, Na+, Cl- and TfO-, and the second of Na+/K+)
  for (const m of text.matchAll(/(^|[\s(,·/])\d?((?:[inst]-?)?(?:[A-Z][a-z]?)+)(\+(?![A-Za-z0-9+−]|-(?![A-Za-z]))|[\-−](?:(?![A-Za-z0-9+\-−([>])|(?=\((?:aq\.?|s|l|g)\)(?![\-−A-Za-z0-9]))))/g)) if ((m[3] === '+' ? m[2].length <= 6 : ANION.test(m[2])) && (m[1] !== '/' || /[+\-−]/.test(text[m.index! - 1]))) how[m.index! + m[0].length - 1] = sup;
  for (const i of up) how[i] = sup;
  for (const m of text.matchAll(APART)) {
    const end = m.index! + m[0].length;
    // (one element with a count, the Hg2 of Hg2 2+, is a formula by its charge)
    const pair = /^([A-Z][a-z]?)\d$/.exec(m[2]), counted = !!pair && elementNumber(pair[1]) !== undefined;
    if (!counted && how[end - 4] !== formula && (elementNumber(m[2]) === undefined || WORDS.has(m[2]))) continue;
    if (counted) how.fill(formula, end - 3 - m[2].length, end - 3);
    how.fill(sup, end - 2, end);
  }
  // (the count before a charge that was told from it: Hg22+, O22-, (SO4)2- has none)
  for (const m of text.matchAll(/[A-Z][a-z]?\d+(?=\d[+\-−])/g)) if (up.has(m.index! + m[0].length) && !up.has(m.index! + m[0].length - 1)) how.fill(formula, m.index!, m.index! + m[0].length);
  // (the digits and sign of one the review says it can't read stay as written: NO31-, VO2+)
  for (const i of ionsAsTyped(text)) how.fill(undefined, i.start, i.end);
  const out: TextRun[] = [];
  for (let i = 0, from = 0; i < text.length; i++) if (i + 1 === text.length || how[i + 1] !== how[i]) { out.push({ text: text.slice(from, i + 1), ...how[i], ...look }); from = i + 1; }
  return out;
};

/** A locant or stereo prefix before a comma, and another after it: the comma of N1,N2-dimethyl and cis,trans-farnesol, which no line breaks at. */
const PREFIX_END = /(?:^|[^A-Za-z0-9])(?:[NOSCP]\d{1,2}|cis|trans|syn|anti|exo|endo|a?[RS]|[a-zαβ]{2})$/, PREFIX_START = /^(?:[NOSCP]\d{1,2}|cis|trans|syn|anti|exo|endo|a?[RS]|[a-z]{2})[-,)]/;

/** Where to break a line of reagents and conditions at most about `most` characters long: at spaces (or, with none, after a comma), after a comma or semicolon where one is far enough along, and never between a number and its unit, or before a % or a charge. */
function lineBreaks(text: string, most: number): number[] {
  const out: number[] = [], spaces = [...text.matchAll(/ /g)].map((m) => m.index!).filter((i) => text[i + 1] !== '%' && !/^[1-9][+\-−](?![A-Za-z0-9])/.test(text.slice(i + 1, i + 4)) && !(/\d$/.test(text.slice(Math.max(0, i - 1), i)) && /^[A-Za-zµμ°%]/.test(text.slice(i + 1, i + 2))));
  const commas = [...text.matchAll(/[A-Za-z0-9)\]%][A-Za-z0-9)\]%+\-−][,;](?=[A-Za-z([][A-Za-z0-9+])/g)].map((m) => m.index! + 2).filter((i) => !(PREFIX_END.test(text.slice(Math.max(0, i - 6), i)) && PREFIX_START.test(text.slice(i + 1, i + 7))));
  for (let from = 0, k = 0; text.length - from > most;) {
    let last = -1, mark = -1;
    for (; k < spaces.length && spaces[k] - from <= most; k++) { last = spaces[k]; if (/[,;]/.test(text[last - 1] ?? '') && last - from >= most * 0.4) mark = last; }
    // (with no space near enough, after a comma between two names, NaOH,H2O,THF, but not in N,N-dimethyl, N1,N2-dimethyl or 1,4-dioxane)
    let comma = -1;
    if (last < 0) for (const c of commas) if (c > from && (c - from < most || comma < 0) && !(comma >= 0 && c - from >= most)) comma = c;
    const at = mark >= 0 ? mark : last >= 0 ? last : comma >= 0 && comma < (spaces[k] ?? Infinity) ? comma : spaces[k];
    if (at === undefined) break;
    out.push(at);
    from = at + 1;
    while (k > 0 && spaces[k - 1] > at) k--;
    if (spaces[k] === at) k++;
  }
  return out;
}

/** Whether anything is drawn of a thing: one of which nothing is (a structure with no atoms, text that is all spaces) keeps its ink. */
export function drawsSomething(thing: InkThing, style: DocStyle): boolean {
  const doc = new Doc();
  doc.style = { ...style };
  doc.edit('Read', () => { drawThings(doc, [thing]); });
  return doc.atoms.size + doc.arrows.size + doc.shapes.size > 0 || [...doc.captions.values()].some((c) => c.runs.some((r) => r.text.trim()));
}

/** Runs with a new line in place of the space, or after the comma, at each of these places. */
function brokenAt(runs: TextRun[], places: ReadonlySet<number>): TextRun[] {
  let at = 0;
  return runs.map((r) => ({ ...r, text: r.text.replace(/[\s\S]/g, (c) => (places.has(at++) ? (/[,;]/.test(c) ? c + '\n' : '\n') : c)) }));
}

interface Drawn { item: InkItem; /** Its ink's box, and the middle of it. */ ink: Rect; mid: Vec; /** The box it takes, round its own middle. */ box: Rect; to(at: Vec, ends?: [Vec, Vec]): void; /** An electron-pushing arrow's ends, where they were drawn. */ ends?: readonly [Vec, Vec]; /** Curved arrows alone: they may lie over the rest. */ over?: boolean; /** Has atoms, for a curved arrow to run between. */ atoms?: boolean }

const middle = (r: Rect): Vec => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });

/**
 * Draws the things where their ink was, at the drawing's own size. Structures drawn small by hand
 * can come out larger than their ink: everything is then moved apart, as little as keeps the things
 * clear of each other, and back over the edges of `within` (the slide or page) it then passes.
 * Returns what was added.
 */
export function drawThings(doc: Doc, things: InkThing[], within: Partial<Rect> = {}): Selection {
  const sel: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() },
     m = plainMeasure(doc), { bondLength: L } = doc.style, aw = doc.style.arrowWidth ?? doc.style.lineWidth;
  const all = things.map((t) => t.box);
  const from = middle({ x1: Math.min(...all.map((b) => b.x1)), y1: Math.min(...all.map((b) => b.y1)), x2: Math.max(...all.map((b) => b.x2)), y2: Math.max(...all.map((b) => b.y2)) });
  const box = (id: number) => m.captionBox(doc.captions.get(id)!);
  const put = (id: number, to: { x?: number; y1?: number; y2?: number; y?: number }) => {
    const c = doc.captions.get(id)!, b = box(id), mid = middle(b);
    doc.updateCaption(id, { x: c.x + (to.x === undefined ? 0 : to.x - mid.x), y: c.y + (to.y1 !== undefined ? to.y1 - b.y1 : to.y2 !== undefined ? to.y2 - b.y2 : to.y !== undefined ? to.y - mid.y : 0) });
  };
  const caption = (runs: TextRun[], justify: 'left' | 'center') => { const { id } = doc.addCaption({ x: 0, y: 0, runs, justify }); sel.captions.add(id); return id; };
  // (made before anything is drawn, so brackets already at the page's corner stay where they are)
  const move = structureMover(doc);
  /** What the person made of a thing: it goes where the ink was, or an arrow's line, by its own middle. */
  const edited = (item: InkItem, ink: Rect, c: Contents, line: InkThing['line']): Drawn[] => {
    const src = new Doc();
    src.style = { ...doc.style };
    src.restoreContents(c);
    let b = src.bounds();
    if (!b) return [];
    const sm = plainMeasure(src);
    for (const r of [...(src.atoms.size ? [atomsBox(src, src.atoms.keys(), sm)] : []), ...[...src.captions.values()].map((x) => sm.captionBox(x))]) b = { x1: Math.min(b.x1, r.x1), y1: Math.min(b.y1, r.y1), x2: Math.max(b.x2, r.x2), y2: Math.max(b.y2, r.y2) };
    const arrows = [...src.arrows.values()], over = arrows.length > 0 && !src.atoms.size && !src.shapes.size && arrows.every((a) => a.sweep);
    // (an arrow is lined up by its line, not by the text at it)
    const byLine = item.kind === 'arrow' && line && arrows.length === 1 ? arrows[0] : null;
    const p = byLine ? middle({ x1: byLine.tail.x, y1: byLine.tail.y, x2: byLine.head.x, y2: byLine.head.y }) : middle(b);
    const mid = byLine ? middle({ x1: line!.tail.x, y1: line!.tail.y, x2: line!.head.x, y2: line!.head.y }) : middle(ink);
    // (insertDrawing goes by the middle of bounds())
    const c0 = middle(src.bounds()!);
    return [{ item, ink, mid, over, atoms: src.atoms.size > 0, ...(byLine && over ? { ends: [byLine.tail, byLine.head] as const } : {}), box: { x1: b.x1 - p.x, y1: b.y1 - p.y, x2: b.x2 - p.x, y2: b.y2 - p.y }, to: (at, ends) => {
      const to = ends ? middle({ x1: ends[0].x, y1: ends[0].y, x2: ends[1].x, y2: ends[1].y }) : at;
      const got = insertDrawing(doc, src, { x: to.x + c0.x - p.x, y: to.y + c0.y - p.y }, 'Convert Ink');
      if (ends) for (const id of got.arrows) doc.updateArrow(id, { tail: ends[0], head: ends[1] });
      for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of got[k]) sel[k].add(id);
    } }];
  };
  // each thing drawn round the page's corner first, to see how much room it takes
  const drawn = things.flatMap(({ item, box: ink, molblock, line, contents }): Drawn[] => {
    if (contents) return edited(item, ink, contents, line);
    const mid = middle(ink);
    if (item.kind === 'structure' && molblock) {
      const ids = addMolfile(doc, molblock, 0, 0, { either: true }), b = atomsBox(doc, ids, m), c = middle(b);
      for (const id of ids) { sel.atoms.add(id); for (const x of doc.adj.get(id) ?? []) sel.bonds.add(x); }
      return [{ item, ink, mid, atoms: true, box: { x1: b.x1 - c.x, y1: b.y1 - c.y, x2: b.x2 - c.x, y2: b.y2 - c.y }, to: (at: Vec) => move(ids, { x: at.x - c.x, y: at.y - c.y }) }];
    }
    if (item.kind === 'text') {
      const id = caption(runsOf(item.text), 'left'), b = box(id), c = middle(b);
      return [{ item, ink, mid, box: { x1: b.x1 - c.x, y1: b.y1 - c.y, x2: b.x2 - c.x, y2: b.y2 - c.y }, to: (at: Vec) => put(id, at) }];
    }
    if (item.kind === 'arrow' && line) {
      const look = { size: arrowTextSizeOf(doc.style), font: arrowTextFontOf(doc.style) };
      const reach = Math.hypot(line.head.x - line.tail.x, line.head.y - line.tail.y);
      const [above, below] = [item.above, item.below].map((t) => {
        if (!t) return null;
        const runs = runsOf(t, look), id = caption(runs, 'center'), b = box(id), w = b.x2 - b.x1;
        // (text much longer than the arrow goes on several lines, more broad than high however long it is)
        const room = Math.max(reach, L * 10, Math.sqrt(w * look.size * 3.6));
        if (w > room) {
          // (each line it was written on by itself)
          const lines = t.split('\n'), most = Math.floor((Math.max(...lines.map((l) => l.length)) * room) / w), places = new Set<number>();
          let from = 0;
          for (const l of lines) { for (const p of lineBreaks(l, most)) places.add(from + p); from += l.length + 1; }
          doc.updateCaption(id, { runs: brokenAt(runs, places) });
        }
        return id;
      });
      const wide = Math.max(0, ...[above, below].flatMap((id) => (id === null ? [] : [box(id).x2 - box(id).x1])));
      const tall = (id: number | null) => (id === null ? 0 : box(id).y2 - box(id).y1);
      const arc = item.arrow === 'curved' || item.arrow === 'fishhook', d = { x: line.head.x - line.tail.x, y: line.head.y - line.tail.y }, long = Math.hypot(d.x, d.y) || 1;
      const level = !arc && Math.abs(d.x) >= Math.abs(d.y);
      // (as long as its text needs, and never so short that it is only a head)
      const half = Math.max(long, arc ? 0 : aw * 25, level ? wide + L * 0.6 : 0) / 2, way = { x: (d.x / long) * half, y: (d.y / long) * half };
      const retro = item.arrow === 'retro', both = item.arrow === 'resonance';
      const { id } = doc.addArrow({
        tail: { x: -way.x, y: -way.y }, head: way, headStyle: item.arrow === 'equilibrium' || (item.arrow === 'fishhook' && line.sweep > 0) ? 'halfLeft' : item.arrow === 'fishhook' ? 'halfRight' : 'full',
        tailStyle: item.arrow === 'equilibrium' ? 'halfLeft' : both ? 'full' : 'none',
        ...newArrowSizes(doc.style), headType: retro ? 'angle' : 'solid', line: 'solid', noGo: false, equilibrium: item.arrow === 'equilibrium', sweep: line.sweep,
        ...(retro ? { shaftSpacing: aw * 6, headLength: aw * 6, headWidth: aw * 1.5 } : {}),
      });
      sel.arrows.add(id);
      // (further off at a sloping arrow, so that no corner of the text is on it)
      const high = Math.max(0, ...[above, below].map(tall));
      const off = 0.3 * look.size + (retro || item.arrow === 'equilibrium' ? aw * 3 : 0) + (arc ? 0 : level ? (Math.abs(d.y / d.x) * wide) / 2 : (Math.abs(d.x / d.y) * high) / 2);
      // (text at an upright arrow goes beside it: what is "over" it at its left)
      const side = (arc ? Math.abs(way.x) : 0) + off + wide / 2;
      // (how far the line, and the open head of a retrosynthetic arrow, wider than its two lines, reach to each side of the way it runs)
      const reachBy = retro ? aw * 4.5 : 2;
      const span = level ? { x: half, up: Math.max(Math.abs(way.y) + reachBy, above === null ? 0 : off + tall(above)), down: Math.max(Math.abs(way.y) + reachBy, below === null ? 0 : off + tall(below)) } : { x: Math.max(Math.abs(way.x) + reachBy, wide ? side + wide / 2 : 0), up: Math.abs(way.y), down: Math.abs(way.y) };
      const c = middle({ x1: line.tail.x, y1: line.tail.y, x2: line.head.x, y2: line.head.y });
      return [{ item, ink, mid: c, over: arc, ...(arc ? { ends: [line.tail, line.head] as const } : {}), box: { x1: -span.x, y1: -span.up, x2: span.x, y2: span.down }, to: (at: Vec, ends) => {
        doc.updateArrow(id, ends ? { tail: ends[0], head: ends[1] } : { tail: { x: at.x - way.x, y: at.y - way.y }, head: { x: at.x + way.x, y: at.y + way.y } });
        if (above !== null) put(above, level ? { x: at.x, y2: at.y - off } : { x: at.x - side, y: at.y });
        if (below !== null) put(below, level ? { x: at.x, y1: at.y + off } : { x: at.x + side, y: at.y });
      } }];
    }
    return [];
  });
  const pad = L * 0.2;
  // (an electron-pushing arrow lies over the structures it is about)
  const solid = drawn.filter((d) => !d.over);
  // (room put in between things too near to be spread apart: how far each goes over for it)
  const pushed = new Map<Drawn, Vec>(solid.map((d) => [d, { x: 0, y: 0 }]));
  const boxes = (kx: number, ky: number) => solid.map((d): Rect => {
    const by = pushed.get(d)!, c = { x: from.x + (d.mid.x - from.x) * kx + by.x, y: from.y + (d.mid.y - from.y) * ky + by.y };
    return { x1: c.x + d.box.x1 - pad, y1: c.y + d.box.y1 - pad, x2: c.x + d.box.x2 + pad, y2: c.y + d.box.y2 + pad };
  });
  const clashes = (kx: number, ky: number) => {
    const all = boxes(kx, ky);
    let n = 0;
    all.forEach((a, i) => { for (const b of all.slice(i + 1)) if (rectsOverlap(a, b)) n++; });
    return n;
  };
  // (across and down each as little as it takes: a scheme in one row is spread along it only)
  let best = { kx: 1, ky: 1, n: clashes(1, 1) }, mild = best;
  for (let both = 1; best.n && both <= 40; both++) { // bounded: 40 sizes, from 1.1 to 5
    for (let j = 0; j <= both; j++) { const kx = 1 + (both - j) * 0.1, ky = 1 + j * 0.1, n = clashes(kx, ky); if (n < best.n) best = { kx, ky, n }; }
    if (both === 10) mild = best;
  }
  // (two arrows a few points apart would take the whole scheme many times its size: at most twice, and room put in between those alone)
  if (best.n) {
    best = mild;
    let all = boxes(best.kx, best.ky);
    // what is past `hi` all goes over with it, but not what stands level with something that stays (a product beside its
    // starting material, right of two arrows one above the other): the scheme keeps its rows
    const past = (lo: number, hi: number, axis: 'x' | 'y'): number[] => {
      const k1 = `${axis}1` as const, k2 = `${axis}2` as const, cut = solid[hi].mid[axis];
      const stays = solid.filter((d, k) => k !== hi && k !== lo && d.mid[axis] < cut);
      const level = (d: Drawn) => stays.some((s) => Math.min(s.ink[k2], d.ink[k2]) - Math.max(s.ink[k1], d.ink[k1]) > Math.min(s.ink[k2] - s.ink[k1], d.ink[k2] - d.ink[k1]) / 2);
      return solid.flatMap((d, k) => (k === hi || (k !== lo && d.mid[axis] >= cut && !level(d)) ? [k] : []));
    };
    for (let round = 0; round < 3; round++) for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) { // bounded: each pair three times
      if (!rectsOverlap(all[i], all[j])) continue;
      // (along the way that takes less, of those they are not level in)
      const ways = (['x', 'y'] as const).flatMap((axis) => {
        const [lo, hi] = solid[i].mid[axis] < solid[j].mid[axis] ? [i, j] : [j, i], k1 = `${axis}1` as const, k2 = `${axis}2` as const;
        return solid[hi].mid[axis] > solid[lo].mid[axis] ? [{ axis, lo, hi, by: all[lo][k2] - all[hi][k1] + 0.01 }] : [];
      });
      const least = ways.sort((p, q) => p.by - q.by)[0];
      if (least) { for (const k of past(least.lo, least.hi, least.axis)) pushed.get(solid[k])![least.axis] += least.by; all = boxes(best.kx, best.ky); }
    }
  }
  const spread = (p: Vec, axis: 'x' | 'y', d?: Drawn) => from[axis] + (p[axis] - from[axis]) * (axis === 'x' ? best.kx : best.ky) + (d && pushed.get(d)?.[axis] || 0);
  // (what then passes an edge is brought back as one; too large for the page, it starts at the top left)
  const took = boxes(best.kx, best.ky), low = (key: 'x1' | 'y1') => Math.min(...took.map((b) => b[key])), top = (key: 'x2' | 'y2') => Math.max(...took.map((b) => b[key]));
  const back = (a: number, b: number, lo = -Infinity, hi = Infinity) => (b > hi ? Math.max(hi - b, lo - a) : 0) || (a < lo ? lo - a : 0);
  const by = solid.length ? { x: back(low('x1'), top('x2'), within.x1, within.x2), y: back(low('y1'), top('y2'), within.y1, within.y2) } : { x: 0, y: 0 };
  const at = (p: Vec, d?: Drawn): Vec => ({ x: spread(p, 'x', d) + by.x, y: spread(p, 'y', d) + by.y });
  // an end of an electron-pushing arrow stays at the same place on (or as far off) the structure it was drawn at
  const structures = solid.filter((d) => d.atoms);
  const off = (v: number, a: number, b: number) => (v < a ? v - a : v > b ? v - b : 0);
  const endAt = (p: Vec): Vec => {
    let near: Drawn | null = null, least = L * 2;
    for (const d of structures) { const far = Math.hypot(off(p.x, d.ink.x1, d.ink.x2), off(p.y, d.ink.y1, d.ink.y2)); if (far < least) { near = d; least = far; } }
    if (!near) return at(p);
    const c = at(near.mid, near), { ink, box: b, mid } = near;
    const along = (v: number, m: number, a: number, z: number, half: number) => { const out = off(v, a, z); return ((v - out - m) / Math.max(1, (z - a) / 2)) * half + out; };
    return { x: c.x + along(p.x, mid.x, ink.x1, ink.x2, b.x2), y: c.y + along(p.y, mid.y, ink.y1, ink.y2, b.y2) };
  };
  for (const d of drawn) d.to(at(d.mid, d), d.ends && [endAt(d.ends[0]), endAt(d.ends[1])]);
  return sel;
}
