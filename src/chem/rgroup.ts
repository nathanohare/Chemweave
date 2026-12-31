// R-group tables: a core structure with R groups (R1, R2, X…) and a table of what each R group
// is in each compound. Each row's compound is made by putting its groups in place of the R
// labels, so its formula and mass can be worked out.

import { ignoresType } from '../warnings/control';
import { Doc, type Atom } from '../model';
import { maxOf } from '../io/min-max';
import { isGenericLabel, rCountedAfter, tokenize } from './labels';
import { haptoJoins, toMolfile, type MolExport, type MolfileOptions } from './molfile';
import { flagsByAtom, flagsOfSource, putSourceFlags } from './chiral-flag';
import { hasWildcard } from './formula';
import { isHidden } from '../live/visible';
import { bracketRegions, expandNumbered, keptRepeatGroups, movedCuts, visibleRepeatGroups, cutBondAtoms, ionLabel, unpairedRepeatAtoms, unpairedRepeats, withoutStrays, type RepeatGroup } from './polymer';
import { inPolygon } from '../geom';
import { graftGroup, groupGiven, groupText, isDrawnGroup, openLabel, settleGroupFlags, type GroupValue, type PutGroup } from './rgroup-draw';
import type { CopiedDrawing } from '../io/table-clip';
import type { DocStyle } from '../style';
import type { TextRun } from '../model';

/**
 * The R groups of a structure, in a sensible order (R1, R2… then R, X…), with their atoms. With
 * `inLabels`, for the R-Group Table, also those written inside a longer label (the R of OR).
 */
export function rGroupsOf(doc: Doc, atomIds: Iterable<number>, inLabels = false): { label: string; atoms: number[] }[] {
  const by = new Map<string, number[]>();
  for (const id of atomIds) {
    const a = doc.atoms.get(id);
    if (!a?.label || a.multi) continue;
    const names = isGenericLabel(a.label) ? [a.label] : inLabels && !a.group ? groupTokens(a.label).map((g) => g.name) : [];
    for (const name of names) {
      const list = by.get(name) ?? by.set(name, []).get(name)!;
      if (!list.includes(id)) list.push(id);
    }
  }
  const key = (l: string) => { const m = /^([A-Za-z]+)(\d*)('*)$/.exec(l); return m ? [m[1] === 'R' ? 0 : 1, m[1], Number(m[2] || 0), m[3].length] as const : [2, l, 0, 0] as const; };
  return [...by.entries()].map(([label, atoms]) => ({ label, atoms })).sort((p, q) => {
    const a = key(p.label), b = key(q.label);
    return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || a[2] - b[2] || a[3] - b[3];
  });
}

/**
 * The R groups written inside a longer label, where they are in it and how many times each is
 * counted: the R of OR, the Ar of OAr, R1 and R2 of NR1R2. NR2 and SiR3 are R counted two and three
 * times, not the R2 of a numbered set, as the label reader takes them. Only R, Ar, Het and X are
 * read this way, not the one-letter generics (A, E, L, M…) that are also letters of abbreviations.
 */
function groupTokens(label: string): { name: string; at: number; end: number; n: number }[] {
  const toks = tokenize(label);
  const out: { name: string; at: number; end: number; n: number }[] = [];
  toks.forEach((t, k) => {
    if ((t.kind !== 'generic' && t.kind !== 'nick') || t.at === undefined || !/^(?:R\d*'*|Ar\d*'*|Het(?:Ar)?\d*'*|X)$/.test(t.text) || !isGenericLabel(t.text)) return;
    const counted = /^R\d$/.test(t.text) && !t.rNum && rCountedAfter((j) => toks[j], k);
    out.push({ name: counted ? t.text.slice(0, -1) : t.text, at: t.at, end: t.at + t.text.length, n: counted ? Number(t.text.slice(-1)) : 1 });
  });
  return out;
}

/** The group typed, or nothing for one that was drawn (graftGroups puts it on). */
const typedOf = (v: GroupValue | undefined): string | undefined => (typeof v === 'string' ? v.trim() : undefined);

/** What is given for an R group (only the table's own groups: a label such as "toString" is no key of the object's prototype). */
const valueIn = (values: Readonly<Record<string, GroupValue>>, label: string): GroupValue | undefined => (Object.prototype.hasOwnProperty.call(values, label) ? values[label] : undefined);

/** A group typed is read the way an atom label is: none of the R label's file reading, group, letter marks or raised digits. */
const TYPED = { label: null, fileLabel: undefined, hByRule: undefined, group: undefined, cdxInner: undefined, labelMarks: undefined, supDigits: undefined } as const;

/**
 * The R groups written inside longer labels (the R of OR) filled in, inside an edit: typed ones written into the label
 * (OMe), a label with a drawn one drawn out as atoms, whose R groups' atoms it gives, still to fill. `failed` gets a drawn
 * group whose label can't be drawn out.
 */
export function fillLabels(doc: Doc, atomIds: Iterable<number>, values: Readonly<Record<string, GroupValue>>, bondLength: number, failed?: Set<string>): number[] {
  const out: number[] = [];
  for (const id of atomIds) {
    const a = doc.atoms.get(id);
    if (!a?.label || a.multi || a.group || isGenericLabel(a.label)) continue;
    const drawn = groupTokens(a.label).map((g) => g.name).filter((n) => isDrawnGroup(valueIn(values, n)));
    if (drawn.length) {
      const made = openLabel(doc, id, bondLength);
      if (made) for (const x of made) out.push(x); else for (const n of drawn) failed?.add(n);
      continue;
    }
    const label = labelWithGroups(a.label, values);
    if (label) doc.updateAtom(id, { ...TYPED, label });
  }
  return out;
}

/**
 * The label with each R group written inside it replaced by its typed group (OR, R = Me: OMe;
 * NR2, R = Et: N(Et)2). A group is put in brackets unless it is one plain token, so that SR with
 * nBu doesn't read as tin (S(nBu)), nor SR with iPr as silicon; a bare element other than H is
 * bracketed too, so CR with N is C(N), not cyano.
 */
function labelWithGroups(label: string, values: Readonly<Record<string, GroupValue>>): string | undefined {
  let out = '', at = 0, changed = false;
  for (const g of groupTokens(label)) {
    const v = typedOf(valueIn(values, g.name));
    if (!v) continue;
    const toks = tokenize(v);
    const plain = toks.length === 1 && toks[0].count <= 1 && !toks[0].charge && /^[A-Z][A-Za-z]*$/.test(v);
    const inBrackets = label[g.at - 1] === '(' && label[g.end] === ')';
    // (a bare element other than H is bracketed too: CR with N written CN would read as cyano)
    // (not next to a bond sign, C=R or R=N, which needs the element itself beside it: C=N)
    const bare = plain && g.n === 1 && (toks[0].kind !== 'el' || v === 'H' || /[=≡#]$/.test(label.slice(0, g.at)) || /^[=≡#]/.test(label.slice(g.end)));
    out += label.slice(at, g.at) + (inBrackets || bare ? v : `(${v})`) + (g.n > 1 ? String(g.n) : '');
    at = g.end;
    changed = true;
  }
  return changed ? out + label.slice(at) : undefined;
}

/**
 * The compound with these groups in place of the R labels, as a drawing of its own (each atom with the id it has
 * in `doc`; a drawn group's further atoms have new ones). A group is typed the way an atom label is (Me, Ph, OMe,
 * CO2Et, Cl, H…) or drawn (rgroup-draw.ts); an empty one leaves the R label as it is. `failed` gets the R groups
 * whose drawing can't be put on, which stay as they are too.
 */
export function withGroups(doc: Doc, atomIds: Iterable<number>, values: Record<string, GroupValue>, failed?: Set<string>): Doc {
  const ids = new Set([...atomIds].filter((id) => doc.atoms.has(id)));
  const tmp = new Doc();
  tmp.style = doc.style;
  tmp.reserveIds(maxOf([0, ...ids, ...[...ids].flatMap((id) => doc.adj.get(id) ?? [])]));
  const noGroup = (a: Atom): boolean => !!a.label && !a.multi && !a.charge && !a.radical && !a.isotope && !doc.degree(a.id)
    && isGenericLabel(a.label) && typedOf(valueIn(values, a.label)) === 'H';
  // (a compound that is nothing else keeps its hydrogens)
  const someLeft = [...ids].some((id) => !noGroup(doc.atoms.get(id)!));
  tmp.edit('r', () => {
    // every atom as drawn (a file's label read by its own rule, a ring's middle where a metal is
    // bonded), the multicentre points after the atoms they stand for, then the R groups replaced
    const order = [...ids].sort((p, q) => Number(!!doc.atoms.get(p)!.multi) - Number(!!doc.atoms.get(q)!.multi));
    for (const id of order) {
      const a = doc.atoms.get(id)!;
      // (R = H bonded to nothing, a counterion's place left empty, is no hydrogen beside the compound, as in Expand Generic Structure)
      if (someLeft && noGroup(a)) continue;
      const { x, y, z, ...rest } = a;
      const whole = a.label && !a.multi && isGenericLabel(a.label);
      const v = whole ? typedOf(valueIn(values, a.label!)) : undefined;
      tmp.addAtom(x, y, v === 'H' ? 1 : v ? 6 : z, {
        ...rest,
        ...(a.multi ? { multi: a.multi.filter((m) => ids.has(m) && tmp.atoms.has(m)) } : {}),
        ...(a.ringOf ? { ringOf: a.ringOf.filter((m) => ids.has(m)) } : {}),
        ...(v === 'H' ? TYPED : v ? { ...TYPED, label: v } : {}),
      });
    }
    const seen = new Set<number>();
    for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      const b = doc.bonds.get(bid)!;
      if (!ids.has(b.a1) || !ids.has(b.a2)) continue;
      const { a1, a2, order: o, display, ...rest } = b;
      tmp.addBond(a1, a2, o, display, rest);
    }
    const L = medianBond(tmp), made = fillLabels(tmp, ids, values, L, failed);
    for (const id of made) { const v = typedOf(valueIn(values, tmp.atoms.get(id)!.label!)); if (v) tmp.updateAtom(id, { ...TYPED, z: v === 'H' ? 1 : 6, label: v === 'H' ? null : v }); }
    // (the core's own R labels, not one left in a group as drawn or typed)
    const drawn = [...ids, ...made].flatMap((id) => { const l = tmp.atoms.get(id)?.label, v = l && isGenericLabel(l) ? valueIn(values, l) : undefined; return isDrawnGroup(v) ? [[id, l!, v] as const] : []; });
    const put: PutGroup[] = [];
    for (const [id, l, v] of drawn) if (!graftGroup(tmp, id, v, L, put)) failed?.add(l);
    // (the core's own flags say of the compound what they said of it)
    const flags = flagsOfSource(doc, ids);
    settleGroupFlags(tmp, put, flagsByAtom(doc, ids));
    putSourceFlags(tmp, flags, (id) => id);
  });
  return tmp;
}

/** A compound of the table as it is drawn for a look at it: withGroups, a group typed as H left to the atom it is on (as anyone draws it) unless its bond is a wedge, with the core's repeat brackets. */
export function rowStructure(doc: Doc, atomIds: Iterable<number>, values: Record<string, GroupValue>): Doc {
  const out = withGroups(doc, atomIds, values);
  const inside = new Set(atomIds);
  out.bulk(() => {
    for (const s of new Set(withoutStrays(doc, keptRepeatGroups(doc)).filter((g) => g.inner.some((id) => inside.has(id))).flatMap((g) => [g.label, g.other]))) out.addShape(structuredClone(s));
    for (const a of [...out.atoms.values()]) {
      const was = doc.atoms.get(a.id)?.label, bonds = out.adj.get(a.id) ?? [];
      // (a deuterium, an ion or a radical there is no plain hydrogen: it stays to be seen)
      if (a.z !== 1 || a.isotope === 2 || a.isotope === 3 || a.charge || a.radical || a.label || !was || valueIn(values, was) !== 'H' || bonds.length !== 1) continue;
      const b = out.bonds.get(bonds[0])!, on = out.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!;
      if (b.display === 'solid' && b.order === 1 && on.z === 6 && !on.label && !on.multi) out.removeAtom(a.id);
    }
  });
  return out;
}

/** The usual length of a structure's bonds (a core scaled by hand gets its groups at its own size). */
function medianBond(doc: Doc): number {
  const lens = [...doc.bonds.values()].flatMap((b) => {
    const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!, d = Math.hypot(p.x - q.x, p.y - q.y);
    return p.multi || q.multi || d < 1e-6 ? [] : [d];
  }).sort((p, q) => p - q);
  return lens[lens.length >> 1] ?? doc.style.bondLength;
}

/**
 * The compound with these groups in place of the R labels (withGroups), as a molfile. An atom that
 * isn't one of `doc`'s is -1 in its map. `joins` says what holds a hapto complex together, worked
 * out on the compound itself: a group drawn with a hapto bond, a ferrocenyl put in for R1, has its
 * multicentre point among the group's own atoms, which the drawing the R label stands in knows
 * nothing of.
 */
export function substituted(doc: Doc, atomIds: Iterable<number>, values: Record<string, GroupValue>, species?: MolfileOptions['species']): MolExport & { joins: [number, number][] } {
  const ids = new Set(atomIds), tmp = withGroups(doc, ids, values);
  const m = toMolfile(tmp, tmp.atoms.keys(), '', species?.length ? { species } : {});
  const joins = haptoJoins(tmp, m);
  return { ...m, joins, map: m.map.map((id) => (ids.has(id) ? id : -1)) };
}

/**
 * The compounds typed for one set of R groups, as they stand for another: reused only when it is
 * the same R groups by name (R1 and R2, not R1 and R3, and not any two that merely number alike),
 * each row's groups put in the order of `labels`. Nothing, when the names differ.
 */
export function rowsForLabels<T extends { values: GroupValue[] }>(rows: readonly T[], saved: readonly string[] | undefined, labels: readonly string[]): T[] {
  if (!saved || saved.length !== labels.length || new Set(saved).size !== saved.length || !labels.every((l) => saved.includes(l))) return [];
  return rows.filter((r) => r.values.length === saved.length).map((r) => ({ ...r, values: labels.map((l) => r.values[saved.indexOf(l)]) }));
}

/** a, b… z, aa, ab…: the letters of a series, from 0. */
const seriesLetter = (i: number): string => (i < 26 ? String.fromCharCode(97 + i) : seriesLetter(Math.floor(i / 26) - 1) + String.fromCharCode(97 + (i % 26)));

/** Compound numbers for the rows: 2a, 2b… after a number, else 1, 2, 3. */
export function rowNumbers(n: number, prefix: string): string[] {
  const p = prefix.trim();
  return Array.from({ length: n }, (_, i) => (p ? p + seriesLetter(i) : String(i + 1)));
}

/**
 * The compound number after this one: 2a gives 2b, 2z gives 2aa, 7 gives 8, S12 gives S13, a gives b. Null for a name
 * that isn't one of a series (SM, ent-A). `long`: a number already in a series, whose letters may be more than two (2zz, 2aaa).
 */
export function nextNumber(n: string, long = false): string | null {
  const t = n.trim();
  const digits = /^(\D|.*\D)?(\d{1,15})$/.exec(t);
  if (digits) return (digits[1] ?? '') + String(Number(digits[2]) + 1).padStart(digits[2].length, '0');
  // (one or two letters, all small or all capital: 2a, 2AB, not the word in 3ester)
  const letters = /^(.*\d['′-]?|)([a-z]+|[A-Z]+)$/.exec(t);
  if (!letters || (!long && letters[2].length > (letters[1] ? 2 : 1))) return null;
  const low = letters[2].toLowerCase(), at = [...low].reduce((v, ch) => v * 26 + ch.charCodeAt(0) - 96, 0);
  return letters[1] + (low === letters[2] ? seriesLetter(at) : seriesLetter(at).toUpperCase());
}

/**
 * Each compound's number: the one typed for it, or the next after the compound above it (2a typed in the first row gives
 * 2b, 2c…; nothing typed anywhere gives 1, 2, 3…), leaving out the numbers typed for others. A name that isn't one of a
 * series (SM) is passed over: the row below it goes on from the last that is.
 */
export function seriesNumbers(typed: readonly (string | undefined)[]): string[] {
  // (the numbers typed, then also each one given)
  const own = new Set(typed.flatMap((t) => (t?.trim() ? [t.trim()] : [])));
  let last: string | null = null;
  return typed.map((t) => {
    const mine = t?.trim();
    if (mine) { if (nextNumber(mine) !== null) last = mine; return mine; }
    let n: string = last === null ? '1' : nextNumber(last, true) ?? last;
    for (let k = 0; k <= typed.length && own.has(n); k++) n = nextNumber(n, true) ?? n;
    last = n;
    own.add(n);
    return n;
  });
}

/** A column of the table after the compound numbers and R groups: calculated, or named by the person and filled in by hand. */
export type RGroupColumn = { kind: 'formula' | 'mw' | 'exact'; on: boolean } | { kind: 'custom'; name: string; on: boolean };

/** A compound of the table: its groups in the order of the labels, its own number if one was typed, and what was filled in under the custom columns, by columnKeys. */
export interface RGroupRow { number?: string; values: GroupValue[]; own?: Readonly<Record<string, string>> }

/** What each custom column's cells are kept under (its heading, told apart from another of the same heading), null for a calculated one. */
export function columnKeys(columns: readonly RGroupColumn[]): (string | null)[] {
  const seen = new Map<string, number>();
  return columns.map((c) => {
    if (c.kind !== 'custom') return null;
    const name = c.name.trim(), n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return `${n}:${name}`;
  });
}

/** What the calculated columns are headed. */
export const CALCULATED_COLUMNS = { formula: 'Formula', mw: 'MW', exact: 'Exact mass' } as const;

export const DEFAULT_RGROUP_COLUMNS: readonly RGroupColumn[] = [{ kind: 'formula', on: true }, { kind: 'mw', on: true }, { kind: 'exact', on: false }, { kind: 'custom', name: 'Yield (%)', on: true }];

/** The most custom columns kept, and the longest name of one. */
export const CUSTOM_MAX = 40, NAME_MAX = 200;

/** The columns saved in the settings, in their order: each calculated one once (added at the end, off, when it isn't there). */
export function parseRGroupColumns(raw: unknown): RGroupColumn[] {
  if (!Array.isArray(raw)) return DEFAULT_RGROUP_COLUMNS.map((c) => ({ ...c }));
  const out: RGroupColumn[] = [], calc = new Set<string>();
  let custom = 0;
  for (const c of raw.slice(0, 1000) as Record<string, unknown>[]) {
    if (!c || typeof c !== 'object') continue;
    const on = c.on === true;
    if (typeof c.kind === 'string' && Object.hasOwn(CALCULATED_COLUMNS, c.kind) && !calc.has(c.kind)) { calc.add(c.kind); out.push({ kind: c.kind as 'formula', on }); }
    else if (c.kind === 'custom' && typeof c.name === 'string' && c.name.trim() && custom++ < CUSTOM_MAX) out.push({ kind: 'custom', name: c.name.trim().slice(0, NAME_MAX), on });
  }
  for (const kind of Object.keys(CALCULATED_COLUMNS) as (keyof typeof CALCULATED_COLUMNS)[]) if (!calc.has(kind)) out.push({ kind, on: false });
  return out;
}

/**
 * One compound's worked-out values, or null where they couldn't be worked out. A polymer has
 * `units`: its formula is that of its end groups, then each unit with its label, (C2H4)n, and it has no mass.
 */
export type RowMass = { formula: string; units?: { formula: string; text: string }[]; mw: number | null; exact: number | null } | null;

/** A row's formula as table text: C8H10, or the end groups and each repeat unit, C2H6(C2H4)n. */
function formulaRuns(m: NonNullable<RowMass>): TextRun[] {
  return [
    { text: m.formula, formula: true },
    ...(m.units ?? []).flatMap((u): TextRun[] => [{ text: '(' }, { text: u.formula, formula: true }, { text: ')' }, { text: u.text, sub: true, italic: true }]),
  ];
}

/** A calculated column's cell for one compound: ? where it couldn't be calculated. */
export function calculatedRuns(kind: keyof typeof CALCULATED_COLUMNS, m: RowMass): TextRun[] {
  if (kind === 'formula') return m ? formulaRuns(m) : [{ text: '?' }];
  const n = kind === 'mw' ? m?.mw : m?.exact;
  return [{ text: n != null ? n.toFixed(kind === 'mw' ? 2 : 4) : '?' }];
}

/**
 * The table's cells: a heading row, then a row per compound with its number (bold), its groups (typed as text, drawn
 * ones as their drawing or the text given for it), and the columns that are on, in their order: calculated ones filled
 * in, custom ones as filled in. Everything is an ordinary table afterwards, so any of it can be typed over.
 */
export function rGroupCells(labels: string[], rows: { number: string; values: GroupValue[]; own?: RGroupRow['own'] }[], masses: RowMass[], columns: readonly RGroupColumn[], style?: DocStyle): { runs: TextRun[]; drawing?: CopiedDrawing }[][] {
  const cell = (...runs: TextRun[]) => ({ runs: runs.filter((r) => r.text) });
  const cols = columns.filter((c) => c.on), keys = columnKeys(columns).filter((_, i) => columns[i].on);
  const head = [cell({ text: 'Compound' }), ...labels.map((l) => cell({ text: l, formula: true })),
    ...cols.map((c) => cell({ text: c.kind === 'custom' ? c.name : CALCULATED_COLUMNS[c.kind] }))];
  const body = rows.map((r, i) => {
    const m = masses[i];
    const group = (v: GroupValue) => (isDrawnGroup(v) && !v.text && style ? { runs: [], drawing: { contents: v.drawing, style } } : cell({ text: groupText(v), formula: true }));
    return [cell({ text: r.number, bold: true }), ...r.values.map(group), ...cols.map((c, k) => {
      if (c.kind === 'custom') return cell({ text: r.own?.[keys[k]!] ?? '' });
      return cell(...calculatedRuns(c.kind, m));
    })];
  });
  return [head, ...body];
}

/** A row's compound as a molfile, with the repeat groups left to count by arithmetic (a polymer's n), as the Analysis panel's export has them. */
export type RowExport = MolExport & { left: RepeatGroup[]; groups: RepeatGroup[]; moved?: Map<number, [number, number][]>; joins: [number, number][] };

/**
 * Whether brackets that say nothing of how often they repeat are drawn on this structure: a pair with no label
 * that cuts through its bonds, or a labeled half with no partner (not one hidden, nor one beside the structure whose warning the person ignores: it is only drawn there). (A pair round a whole ion or transition state repeats nothing, nor does a lone half labeled ‡, • or 2+.)
 */
function unknownRepeat(doc: Doc, ids: ReadonlySet<number>): boolean {
  const inside = (id: number, poly: readonly { x: number; y: number }[]) => inPolygon(doc.atoms.get(id)!, [...poly]);
  const cut = (poly: readonly { x: number; y: number }[]) => [...doc.bonds.values()].some((b) => ids.has(b.a1) && inside(b.a1, poly) !== inside(b.a2, poly));
  return bracketRegions(doc).some((r) => !r.shapes.some((s) => s.repeat?.trim()) && !r.shapes.every(isHidden) && cut(r.poly))
    || unpairedRepeats(doc).some((s) => !isHidden(s) && !ionLabel(s.repeat!) && (ignoresType(s, 'structure.repeat-bracket') ? cutBondAtoms(doc, s) : unpairedRepeatAtoms(doc, s)).some((at) => ids.has(at)));
}

/**
 * Each row's compound as a molfile, for its formula and masses, or null for a row that gets none
 * (it shows "?"): a row with a group left empty is known without building its molfile; one left
 * with a label that could be anything (R, Ar, OAr, #366) or that can't be read has no one formula
 * or mass. A plain attachment point, with no label, is no such group. Nor does any row have one with
 * brackets that give no number or letter (unknownRepeat). A polymer's n is left for the caller to count (`left`).
 * `species`: the counterions typed as text beside the core, in each row's compound too.
 */
export function rowMolfiles(doc: Doc, atomIds: readonly number[], labels: readonly string[], rows: readonly { values: readonly GroupValue[] }[], species?: MolfileOptions['species']): (RowExport | null)[] {
  // Expand the core once, including any R labels inside a repeated unit.
  const ids = new Set(atomIds);
  if (unknownRepeat(doc, ids)) return rows.map(() => null);
  const groups = withoutStrays(doc, visibleRepeatGroups(doc)).filter((g) => g.inner.some((id) => ids.has(id)));
  const expanded = expandNumbered(doc, ids, groups);
  const left = (expanded?.left ?? groups).filter((g) => g.count !== 1);
  return rows.map((r) => {
    if (!r.values.every(groupGiven)) return null;
    const m = substituted(expanded?.doc ?? doc, expanded?.ids ?? atomIds, Object.fromEntries(labels.map((l, k) => [l, r.values[k]])), species);
    if (m.unknownLabels.length || m.generic.some(([, l]) => l)) return null;
    // (where a crossing bond is now, and what holds a hapto complex together, before the copies lose their numbers)
    const more = { left, groups, moved: movedCuts(expanded, m), joins: m.joins };
    // (a repeated unit's copies are no atoms of the drawing: -1, as the Analysis panel's export gives them)
    if (expanded?.copies.size) m.map = m.map.map((id) => (expanded.copies.has(id) ? -1 : id));
    return { ...m, ...more };
  });
}

/** What the chemistry engine returns for one compound (the parts the table uses). */
type Analyzed = { formula: string; mw: number; exact: number; smiles?: string; props?: { unknownAtoms?: boolean }; error?: string } | undefined;

/**
 * Each compound's formula and masses: only the compounds in `ok` (every group given, none left as
 * something that could be anything) are sent to be analyzed, since the others show "?" whatever the
 * engine says. `counted` counts a compound's repeat groups in the engine's answer (null where they
 * can't be, undefined for a compound with none left to count). Null for the others, and for all when the engine fails.
 */
export async function rowMasses<M, R extends NonNullable<Analyzed>>(
  mols: readonly M[], ok: readonly boolean[], analyze: (sent: M[]) => Promise<{ results: (R | undefined)[] }>,
  counted?: (mol: M, x: R) => Promise<RowMass> | undefined,
): Promise<RowMass[]> {
  const at = mols.map((_, i) => i).filter((i) => ok[i]);
  const out: RowMass[] = mols.map(() => null);
  if (!at.length) return out;
  const res = await analyze(at.map((i) => mols[i])).catch(() => null);
  for (const [k, i] of at.entries()) {
    const x = res?.results[k];
    // (a compound the engine finds a wildcard atom in, *, has no one formula or mass: "?")
    if (!x || x.error || hasWildcard(x)) continue;
    const units = counted?.(mols[i], x);
    out[i] = units ? await units : { formula: x.formula, mw: x.mw, exact: x.exact };
  }
  return out;
}
