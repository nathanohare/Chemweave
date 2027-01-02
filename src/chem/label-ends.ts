// Which end of a label each of its two bonds is at. A label between two bonds, CO2 or CONH, reads on the page with the bond on its left at the left end of
// its text, so a half turn, a flip, Clean Up or a drag that puts the other bond there would make the ester C(=O)O its reverse, OC(=O): another molecule. So
// each bond says which end it is at, from the step that gave the label its bonds on (Bond.beginEnd), and is read there wherever it is drawn. Every command's
// step comes through here as it ends (Doc.commit): the text is shown turned round where the page would say otherwise, O2C, for the reader and for files.

import { sub, type Vec } from '../geom';
import { Doc, isWedge, type Atom, type Bond } from '../model';
import { endBonds, endLetters, groupText, labelBridge, leftAsSaid, leftOnPage, saidAndShown, type LabelBridge } from './diatomic-bridge';
import { atomLabelGraph, type MiniGraph } from './labels';
import { arrowStart } from './label-sides';
import { cutSaysOther, drawOutCut, endOfOne } from './expand-bridge';

/** Whether a label's first atom has something of its own beside the text, which would go to another atom with the label typed from its other end. */
const onFirst = (a: Atom): boolean => !!a.isotope || a.mapNo !== undefined || !!a.ownNumber || !!a.atomNumber || !!a.enhStereo;

/** The character of a label a bond is drawn to, if it says one. */
const charOf = (b: Bond, id: number): number | undefined => (b.a1 === id ? b.beginAttach : b.endAttach);

/** A label's bonds. */
const bondsOf = (doc: Doc, id: number): Bond[] => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);

/** The two bonds at a label's ends, in the order of its text as typed. Null for a label joined otherwise. */
function endsOf(doc: Doc, id: number): { left: number; right: number; link: LabelBridge } | null {
  const link = labelBridge(doc, doc.atoms.get(id)), left = link?.left;
  const right = left === undefined ? undefined : bondsOf(doc, id).find((b) => b.id !== left && !['hydrogen', 'ionic', 'dative'].includes(b.display))?.id;
  return link && left !== undefined && right !== undefined ? { left, right, link } : null;
}

/** How many bonds apart each two atoms of a label are, from one of them. */
function stepsFrom(g: MiniGraph, from: number): number[] {
  const out = g.atoms.map(() => -1);
  out[from] = 0;
  const todo = [from];
  // bounded: each atom is put in once
  for (const k of todo) for (const b of g.bonds) { const to = b.a === k ? b.b : b.b === k ? b.a : -1; if (to >= 0 && out[to] < 0) { out[to] = out[k] + 1; todo.push(to); } }
  return out;
}

/** What each bond of a label meets: the group read from there, and for a dative one, from the carbonyl O of C(=O)NH and not its N, how far that is from the two ends. */
function meets(doc: Doc, id: number): Map<number, string> {
  const e = endsOf(doc, id), out = new Map<number, string>();
  if (!e) return out;
  const { graph, second, at } = e.link, first = second === e.left ? e.right : e.left, steps = [e.left, e.right].map((bid) => stepsFrom(graph, bid === second ? at : 0));
  out.set(first, groupText(graph, -1, 0, 0)).set(second, groupText(graph, -1, at, 0));
  for (const b of bondsOf(doc, id)) if (b.display === 'dative' && b.a1 === id) { const k = arrowStart(doc, b); out.set(b.id, `${groupText(graph, -1, k, 0)} ${steps.map((s, i) => `${[e.left, e.right][i]}:${s[k]}`).sort().join()}`); }
  return out;
}

/** Whether a label reads the same with its bonds at each other's ends: CH2CH2, with nothing more on it that is at one of them. */
function alike(doc: Doc, a: Atom, e: { left: number; right: number; link: LabelBridge }): boolean {
  return !onFirst(a) && doc.degree(a.id) === 2 && groupText(e.link.graph, -1, 0, 0) === groupText(e.link.graph, -1, e.link.at, 0);
}

/** Which end of a label a bond is at, as Bond.beginEnd says it: as it is read, or as it was said for one that isn't read by its ends for now: charged, or with one bond or three. */
export function endOfBond(doc: Doc, a: Atom, bid: number): string | undefined {
  const e = endsOf(doc, a.id), b = doc.bonds.get(bid)!;
  if (e) return bid === e.left ? `L:${a.label}` : bid === e.right ? `R:${a.label}` : undefined;
  const said = b.a1 === a.id ? b.beginEnd : b.endEnd;
  return said?.slice(2) === a.label ? said : undefined;
}

/** Say on a label's two bonds which end each is at (Bond.beginEnd). */
function say(doc: Doc, a: Atom, left: number, right: number): void {
  sayOne(doc, a, left, 'L');
  sayOne(doc, a, right, 'R');
}

/** The same for one of them, if the label still has it. */
function sayOne(doc: Doc, a: Atom, bid: number, side: 'L' | 'R'): void {
  const b = doc.bonds.get(bid), key = b?.a1 === a.id ? 'beginEnd' : 'endEnd', said = `${side}:${a.label}`;
  if (b && b[key] !== said) doc.updateBond(bid, { [key]: said });
}

/**
 * The same as the label is read, before one of its bonds is taken off and drawn again to another atom (mergeAtom): the new one takes it over.
 * Said of none yet, as in a drawing just opened, it is as read before the step, which may have moved the atoms first.
 */
export function sayLabelEnds(doc: Doc, id: number): void {
  const a = doc.atoms.get(id), e = a?.label ? endsOf(doc, id) : null;
  if (!a || !e) return;
  const left = saysEnds(doc, a) ? e.left : leftBefore(doc, a, doc.stepBefore, [], e) ?? e.left;
  say(doc, a, left, left === e.left ? e.right : e.left);
}

/**
 * Say so too for a label whose right end is known by the character its bond there is drawn to, the last (a Molfile's group). Where the page has that bond on
 * the other side, as once flipped, the bond lets go of the character, which would cross the text, and the text is shown turned round. Call inside the step.
 */
export function endsOfCharacter(doc: Doc, id: number): void {
  const a = doc.atoms.get(id), e = a?.label ? endsOf(doc, id) : null, drawn = e ? [e.left, e.right].filter((bid) => charOf(doc.bonds.get(bid)!, id) !== undefined) : [];
  if (!a || !e || drawn.length !== 1 || drawn[0] !== e.right || charOf(doc.bonds.get(e.right)!, id) !== a.label!.length - 1) return;
  const at = (ch: number | undefined) => doc.updateBond(e.right, doc.bonds.get(e.right)!.a1 === id ? { beginAttach: ch } : { endAttach: ch });
  at(undefined);
  say(doc, a, e.left, e.right);
  if (leftOnPage(doc, a) !== e.left) turnRound(doc, a, e.left, e.right); else at(a.label!.length - 1);
}

/** Whether a bond of a label says which end of it it is at. */
const saysEnds = (doc: Doc, a: Atom): boolean => bondsOf(doc, a.id).some((b) => (b.a1 === a.id ? b.beginEnd : b.endEnd));

/** The bond at the left end of a label as it was read before the step, by a bond it still has, of the order it had. Undefined for a label of this step. */
function leftBefore(doc: Doc, a: Atom, before: ReadonlyMap<string, unknown>, gone: readonly Bond[], e: { left: number; right: number }): number | undefined {
  const was = before.has(`a${a.id}`) ? before.get(`a${a.id}`) as Atom | null : a, then = was?.label === a.label ? endsOf(asItWas(doc, a.id, before, gone), a.id) : null;
  const has = (bid: number) => (bid === e.left || bid === e.right) && ((before.get(`b${bid}`) as Bond | null | undefined) ?? doc.bonds.get(bid)!).order === doc.bonds.get(bid)!.order;
  return !then ? undefined : has(then.left) ? then.left : has(then.right) ? (then.right === e.left ? e.right : e.left) : undefined;
}

/**
 * The bond at the left end of a label that had one bond before the step and now has two: the one it had stays at the atom it met, its first, and the new one
 * goes to the other end, whichever side it is drawn on. Undefined where that can't be told, and where a bond is drawn to a character of its own.
 */
function leftOfOne(doc: Doc, a: Atom, before: ReadonlyMap<string, unknown>, gone: readonly Bond[], e: { left: number; right: number; link: LabelBridge }): number | undefined {
  const was = asItWas(doc, a.id, before, gone), old = was.atoms.get(a.id), [one, more] = old ? endBonds(was, old) : [], now = one && !more ? doc.bonds.get(one.id) : undefined;
  if (!now || old!.label !== a.label || now.order !== one.order || ![e.left, e.right].includes(one.id) || endBonds(doc, a).some((b) => charOf(b, a.id) !== undefined)) return undefined;
  // (the hydrogens left out: an end's own depend on its bonds)
  const text = (g: MiniGraph, k: number) => groupText({ ...g, atoms: g.atoms.map((x) => ({ ...x, hCount: undefined })) }, -1, k, 0);
  const g = atomLabelGraph(old!), met = g && text(g, 0), { graph, second, at } = e.link, other = one.id === e.left ? e.right : e.left;
  const meet = (bid: number) => text(graph, bid === second ? at : 0);
  // (ends that read the same: a mass number is on the first atom)
  return meet(one.id) === meet(other) ? one.id : met === meet(one.id) ? e.left : met === meet(other) ? (one.id === e.left ? other : one.id) : undefined;
}

/**
 * Spell a label's text another way that stands for the same, iPr as i-Pr (`patch`): its bonds stay at the ends and the characters they are at. Call inside the step.
 */
export function respellLabel(doc: Doc, id: number, patch: Partial<Atom> & { label: string }): void {
  const a = doc.atoms.get(id)!, from = a.label ?? '', { label } = patch;
  const were = bondsOf(doc, id).map((b) => ({ bid: b.id, end: from ? endOfBond(doc, a, b.id) : undefined, ch: charOf(b, id) }));
  // (a dash put in or taken out moves the characters after it)
  const places = (t: string) => [...t].flatMap((c, k) => (c === '-' ? [] : [k])), [was, now] = [places(from), places(label)];
  doc.updateAtom(id, patch);
  if (label === from) return;
  const fits = was.length === now.length && was.every((k, i) => from[k] === label[now[i]]);
  for (const { bid, end, ch } of were) {
    const at = fits && ch !== undefined ? now[was.indexOf(ch)] : undefined, first = doc.bonds.get(bid)!.a1 === id;
    if (at !== undefined) doc.updateBond(bid, first ? { beginAttach: at } : { endAttach: at });
    if (end) doc.updateBond(bid, { [first ? 'beginEnd' : 'endEnd']: `${end[0]}:${label}` });
  }
}

/** A label typed another way, with its marks (Atom.labelMarks), one for each character. `from`: where each character was. */
interface Typed { patch: { label: string; labelMarks?: string }; from: number[] }

/**
 * Ways to type a label from its other end, in parts that keep their own order: N=CH for CH=N, COO for OCO, O(CH2)2 for (CH2)2O. Fewest parts first,
 * and last without a double bond that the hydrogens say as well (OCHCH for CH=CHO).
 */
function otherWay({ label, labelMarks }: Atom): Typed[] {
  const units: string[] = label!.match(/(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[A-Z][a-z]?|[-=≡–])\d*/g) ?? []; // redos-ok: each bracket is matched by its own kind, in a label a person typed
  if (units.join('') !== label || units.length < 2 || units.length > 9) return [];
  const places: number[][] = [];
  let at = 0;
  for (const u of units) places.push([...u].map(() => at++));
  const out: { typed: Typed; cuts: number }[] = [];
  for (const plain of [false, true]) {
    if (plain && !units.includes('=')) break;
    // bounded: 9 units have 8 places to cut, 255 ways
    for (let m = 1; m < 1 << (units.length - 1); m++) {
      const parts = [[0]];
      for (let k = 1; k < units.length; k++) if (m & (1 << (k - 1))) parts.push([k]); else parts[parts.length - 1].push(k);
      const order = parts.reverse().flat().filter((k) => !plain || units[k] !== '=');
      const text = order.map((k) => units[k]).join(''), from = order.flatMap((k) => places[k]);
      // (the hydrogens stay after their atom: no H=NNCH for CH=NNH)
      if (/^H(?![a-z])|[-=≡–]H(?![a-z])/.test(text) && !/^H(?![a-z])/.test(label!)) continue;
      out.push({ typed: { patch: { label: text, ...(labelMarks !== undefined ? { labelMarks: from.map((k) => labelMarks[k] ?? '.').join('') } : {}) }, from }, cuts: parts.length + (plain ? 9 : 0) });
    }
  }
  return out.sort((p, q) => p.cuts - q.cuts).map((x) => x.typed);
}

/** Whether a bond or atom is as it was. */
const same = (p: object, q: object): boolean => { const a = p as Record<string, unknown>, b = q as Record<string, unknown>; return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => a[k] === b[k]); };

/**
 * Say which end of each label its two bonds are at, where the step gave it them, and show each label turned round whose bonds have changed sides since
 * `before` (the step's atoms and bonds as they were, by key), so that the page says the same. A label typed over is what it says on
 * the page now. Call inside the step. `of`: the labels looked at, all of them if not given.
 */
export function keepLabelEnds(doc: Doc, before: ReadonlyMap<string, unknown>, of = (_id: number): boolean => true): void {
  const look = new Set<number>(), gone = new Map<number, Bond[]>();
  const see = (id: number) => { if ((doc.atoms.get(id)?.label || (before.get(`a${id}`) as Atom | null | undefined)?.label) && doc.atoms.has(id) && of(id)) look.add(id); };
  for (const [key, was] of before) {
    if (key[0] === 'b') {
      // (a bond gone, made or changed at the label: its atom joined to another, which puts that one's place at the end)
      const now = doc.bonds.get(Number(key.slice(1)));
      if (was && now && same(was, now)) continue;
      for (const b of [was as Bond | null, now]) if (b) for (const id of [b.a1, b.a2]) see(id);
      if (was && !now) for (const end of [(was as Bond).a1, (was as Bond).a2]) gone.set(end, [...(gone.get(end) ?? []), was as Bond]);
    }
    if (key[0] !== 'a') continue;
    const id = Number(key.slice(1)), a = was as Atom | null, now = doc.atoms.get(id);
    if (!now) continue;
    // (whatever changed on it may show it the other way round, centered or set to run another way, or have it read by its ends again, a charge taken off)
    if (a && same(a, now)) continue;
    see(id);
    if (!a || now.x !== a.x || now.y !== a.y || now.z !== a.z || now.label !== a.label) for (const n of doc.neighbors(id)) see(n.id);
  }
  for (const id of look) {
    const was = before.has(`a${id}`) ? before.get(`a${id}`) as Atom | null : doc.atoms.get(id)!;
    runsByBonds(doc, id, was, before, gone.get(id) ?? []);
    const now = doc.atoms.get(id)!;
    if (!now.label) continue;
    if (!endsOf(doc, id)) {
      // (nothing said yet, as in a drawing just opened: as it was read before the step)
      const own = bondsOf(doc, id), then = own.length && was?.label === now.label && !saysEnds(doc, now) ? endsOf(asItWas(doc, id, before, gone.get(id) ?? []), id) : null;
      if (then) for (const [bid, side] of [[then.left, 'L'], [then.right, 'R']] as const) sayOne(doc, now, bid, side);
      // (one with two bonds that isn't read by its ends for now, for a charge, a bond's order or a dative bond, keeps what was said, for when it is again, and is shown so)
      const two = saidAndShown(doc, now);
      if (two && two.said !== two.shown) { if (!WAYS.some((just) => { doc.updateAtom(id, { just }); return saidAndShown(doc, doc.atoms.get(id)!)?.shown === two.said; })) doc.updateAtom(id, { just: now.just }); }
      // (with one bond left, read from its first atom, or a third for a while, each bond keeps what was said, for when it has two again: one erased and drawn anew)
      continue;
    }
    const kept = was?.label === now.label, old = (bid: number) => before.get(`b${bid}`) as Bond | null | undefined;
    // (a bond drawn to another character says itself which end it is at)
    const byHand = kept && bondsOf(doc, id).some((b) => { const o = old(b.id), ch = charOf(b, id); return !!o && ch !== undefined && ch !== charOf(o, id); });
    if (kept && !byHand) { endsOfCharacter(doc, id); if (doc.atoms.get(id) !== now) continue; }
    const page = leftOnPage(doc, now), other = (bid: number) => { const e = endsOf(doc, id)!; return bid === e.left ? e.right : e.left; };
    if (byHand && page !== undefined) say(doc, now, page, other(page));
    else if (kept && !saysEnds(doc, now)) {
      // (nothing said yet, as in a drawing just opened)
      const then = gone.get(id) ?? [], e = endsOf(doc, id)!, left = leftBefore(doc, now, before, then, e) ?? leftOfOne(doc, now, before, then, e);
      if (left !== undefined) say(doc, now, left, other(left));
    }
    const ends = endsOf(doc, id)!, left = alike(doc, now, ends) && page !== undefined ? page : ends.left;
    // (one read the other way round only for a double bond its end has no room for keeps what was said, for when that bond is single again)
    const first = left === ends.left ? leftAsSaid(doc, now) ?? left : left;
    say(doc, now, first, other(first));
    if (left !== page) turnRound(doc, now, left, other(left));
  }
}

/**
 * Draw out each label near what the step changed that has only one of its two bonds left, where its text would now say another molecule (drawOutCut): an ester's
 * CO2 with its acyl side erased. Call inside the step, after keepLabelEnds.
 */
export function drawOutCutLabels(doc: Doc, before: ReadonlyMap<string, unknown>): void {
  const look = new Set<number>(), lost = new Map<number, number[]>();
  for (const [key, was] of before) {
    if (key[0] === 'a') look.add(Number(key.slice(1)));
    if (key[0] !== 'b') continue;
    const old = was as Bond | null, now = doc.bonds.get(Number(key.slice(1)));
    for (const b of [old, now]) if (b) look.add(b.a1).add(b.a2);
    // (where each bond an atom lost went)
    if (old) for (const [id, to] of [[old.a1, old.a2], [old.a2, old.a1]]) if (now?.a1 !== id && now?.a2 !== id) lost.set(id, [...(lost.get(id) ?? []), to]);
  }
  const placeOf = (id: number) => (before.get(`a${id}`) ?? doc.atoms.get(id)) as Atom | undefined;
  for (const id of look) {
    if (!cutAt(doc, id)) continue;
    const gone = lost.get(id) ?? [], at = placeOf(id), to = gone.length === 1 ? placeOf(gone[0]) : undefined;
    drawOutIfCut(doc, id, at && to ? sub(to, at) : undefined);
  }
}

/** The end of its text that the only bond of a label is at, where that was said while it had two. */
function cutAt(doc: Doc, id: number): 'L' | 'R' | undefined {
  const a = doc.atoms.get(id), [b, more] = a?.label ? endBonds(doc, a) : [], said = a && b && !more ? (b.a1 === id ? b.beginEnd : b.endEnd) : undefined;
  return said && said.slice(2) === a!.label ? said[0] as 'L' | 'R' : undefined;
}

/** The same for one label, whose lost bond `went` there from it: the atoms it became, none for any other. */
export function drawOutIfCut(doc: Doc, id: number, went?: Vec): number[] {
  const end = cutAt(doc, id);
  return end ? drawOutCut(doc, id, end, went) : [];
}

/** Say the end that the one bond of a label just put down is at, as it is read, before it is given another. */
export function sayOnly(doc: Doc, id: number): void {
  const a = doc.atoms.get(id)!, [b] = a.label ? endBonds(doc, a) : [], end = b && !endOfBond(doc, a, b.id) ? endOfOne(doc, a) : undefined;
  if (end) sayOne(doc, a, b.id, end);
}

/** Whether a label that lost one of its two bonds says another molecule than it is, and couldn't be drawn out: one with an isotope or a ring in it. */
export function cutMisread(doc: Doc, a: Atom): boolean {
  const end = cutAt(doc, a.id);
  return !!end && cutSaysOther(doc, a, end);
}

/** Read a label's ends as the page shows it running by its bonds, for one typed again, CONH over a CONH shown as HNOC. Call inside the step. */
export function readAsTyped(doc: Doc, id: number): void {
  doc.updateAtom(id, { just: 'auto' });
  const a = doc.atoms.get(id)!, e = endsOf(doc, id), left = leftOnPage(doc, a);
  if (!e) for (const b of bondsOf(doc, id)) if (endOfBond(doc, a, b.id)) doc.updateBond(b.id, b.a1 === id ? { beginEnd: undefined } : { endEnd: undefined });
  if (e && left !== undefined) say(doc, a, left, left === e.left ? e.right : e.left);
}

/** The ways a label can run, the way its bonds have it first. */
const WAYS = ['auto', 'left', 'right'] as const;

/**
 * A label between two bonds may have been set to run left to keep its bonds at their ends. Typed over, cleared, or left with one bond, it runs by its
 * bonds again, so that what is typed there is shown, and read, as typed.
 */
function runsByBonds(doc: Doc, id: number, was: Atom | null, before: ReadonlyMap<string, unknown>, gone: readonly Bond[]): void {
  const now = doc.atoms.get(id)!;
  if (!was?.label || now.just === 'auto' || now.just !== was.just || now.centred || now.stacked) return;
  const typed = now.label !== was.label && !saysEnds(doc, now);
  if ((typed || endBonds(doc, now).length < 2) && endsOf(asItWas(doc, id, before, gone), id)) doc.updateAtom(id, { just: 'auto' });
}

/** Show a label turned round, so that the page says its bonds are at the ends they have been said to be at: the plainest way that does. */
function turnRound(doc: Doc, a: Atom, left: number, right: number): void {
  const { id, just } = a, label = a.label!;
  const at = (bid: number) => charOf(doc.bonds.get(bid)!, id), shown = () => leftOnPage(doc, doc.atoms.get(id)!) === left;
  const drawTo = (bid: number, ch: number | undefined) => { if (at(bid) !== ch) doc.updateBond(bid, doc.bonds.get(bid)!.a1 === id ? { beginAttach: ch } : { endAttach: ch }); };
  for (const to of WAYS) { doc.updateAtom(id, { just: to }); if (shown()) return; }
  doc.updateAtom(id, { just });
  // (a label typed anew forgets the characters its bonds were drawn to, so they are kept here; and what its bonds meet, a metal's too)
  const were = bondsOf(doc, id).map((b) => ({ bid: b.id, ch: charOf(b, id) })), others = were.filter((w) => w.bid !== left && w.bid !== right), want = meets(doc, id);
  const told = () => { const now = meets(doc, id); return [...want].every(([bid, text]) => now.get(bid) === text); };
  // (one that reads the same turned round, OCO, or that is not shown so, CH=N, is typed from its other end)
  // (not one whose first atom has more than its text says, nor one drawn with a wedge, whose groups the text puts in their order)
  const wedged = bondsOf(doc, id).some((b) => isWedge(b.display) && b.a1 === id);
  // (the atoms a file has inside it are the same ones: an isotope only they say is kept)
  const inner = a.cdxInner;
  for (const { patch, from } of onFirst(a) || wedged ? [] : otherWay(a)) {
    doc.updateAtom(id, { ...patch, ...(inner?.label === label ? { cdxInner: { ...inner, label: patch.label } } : {}) });
    const now = meets(doc, id);
    if (now.get(left) !== want.get(left) || now.get(right) !== want.get(right)) continue;
    for (const w of others) {
      if (w.ch !== undefined && from.includes(w.ch)) drawTo(w.bid, from.indexOf(w.ch));
      // (drawn to the atom it starts from, where the label typed so would start it from another)
      for (let k = 0; k < from.length && meets(doc, id).get(w.bid) !== want.get(w.bid); k++) if (/[A-GI-Z]/.test(patch.label[k])) drawTo(w.bid, k);
    }
    if (told()) { const e = endsOf(doc, id)!; say(doc, doc.atoms.get(id)!, e.left, e.right); return; }
  }
  doc.updateAtom(id, { label, ...(a.labelMarks !== undefined ? { labelMarks: a.labelMarks } : {}), ...(inner ? { cdxInner: inner } : {}) });
  for (const { bid, ch } of were) drawTo(bid, ch);
  say(doc, doc.atoms.get(id)!, left, right);
  // (any other: each bond is drawn to the end it is at)
  const [first, last] = endLetters(label);
  drawTo(left, first); drawTo(right, last);
  if (shown()) return;
  for (const { bid, ch } of were) drawTo(bid, ch);
  // (one stacked or centered that no other way shows, C2H4 with its mass number, is beside its atom again)
  if (a.stacked || a.centred) for (const to of WAYS) { doc.updateAtom(id, { just: to, stacked: undefined, stackedLoose: undefined, centred: undefined }); if (shown()) return; }
}

/** A label with its bonds and the atoms at their other ends, as they were before the step (`gone`: the bonds it lost). */
function asItWas(doc: Doc, id: number, before: ReadonlyMap<string, unknown>, gone: readonly Bond[]): Doc {
  const old = new Doc(), of = <T>(key: string, now: T | undefined): T | undefined => (before.has(key) ? (before.get(key) as T | null) ?? undefined : now);
  old.style = doc.style;
  const own = new Set([...(doc.adj.get(id) ?? []), ...gone.map((b) => b.id)]);
  old.bulk(() => {
    const add = (x: number) => { const a = old.atoms.has(x) ? undefined : of(`a${x}`, doc.atoms.get(x)); if (a) old.addAtom(a.x, a.y, a.z, structuredClone(a)); return old.atoms.has(x); };
    for (const bid of [...own].sort((p, q) => p - q)) {
      const b = of(`b${bid}`, doc.bonds.get(bid));
      if (b && (b.a1 === id || b.a2 === id) && add(b.a1) && add(b.a2)) old.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    }
  });
  return old;
}

/** Whether shown this way the page would say that a label's bonds are at each other's ends (O2C for CO2 between the same two bonds). */
export function turnsEnds(doc: Doc, a: Atom, patch: Partial<Atom>): boolean {
  const e = endsOf(doc, a.id);
  return !!e && !alike(doc, a, e) && leftOnPage(doc, { ...a, ...patch }) !== e.left;
}
