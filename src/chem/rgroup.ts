// R-group tables: a core structure with R groups (R1, R2, X…) and a table of what each R group
// is in each compound. Each row's compound is made by putting its groups in place of the R
// labels, so its formula and mass can be worked out.

import { Doc, type Atom } from '../model';
import { isGenericLabel, rCountedAfter, tokenize } from './labels';
import { haptoJoins, toMolfile, type MolExport } from './molfile';
import { hasWildcard } from './formula';
import { isHidden } from '../live/visible';
import { bracketRegions, expandNumbered, movedCuts, repeatGroups, cutBondAtoms, unpairedRepeatAtoms, unpairedRepeats, type RepeatGroup } from './polymer';
import { inPolygon } from '../geom';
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
    if ((t.kind !== 'generic' && t.kind !== 'nick') || t.at === undefined || !/^(?:R\d*'*|Ar\d*'*|Het\d*'*|X)$/.test(t.text) || !isGenericLabel(t.text)) return;
    const counted = /^R\d$/.test(t.text) && !t.rNum && rCountedAfter((j) => toks[j], k);
    out.push({ name: counted ? t.text.slice(0, -1) : t.text, at: t.at, end: t.at + t.text.length, n: counted ? Number(t.text.slice(-1)) : 1 });
  });
  return out;
}

/**
 * The label with each R group written inside it replaced by its typed group (OR, R = Me: OMe;
 * NR2, R = Et: N(Et)2). A group is put in brackets unless it is one plain token, so that SR with
 * nBu doesn't read as tin (S(nBu)), nor SR with iPr as silicon; a bare element other than H is
 * bracketed too, so CR with N is C(N), not cyano.
 */
function labelWithGroups(label: string, values: Record<string, string>): string | undefined {
  let out = '', at = 0, changed = false;
  for (const g of groupTokens(label)) {
    const v = Object.prototype.hasOwnProperty.call(values, g.name) ? values[g.name]?.trim() : undefined;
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
 * The compound with these groups in place of the R labels, as a molfile. A group is typed the way
 * an atom label is (Me, Ph, OMe, CO2Et, Cl, H…); an empty one leaves the R label as it is.
 */
export function substituted(doc: Doc, atomIds: Iterable<number>, values: Record<string, string>): MolExport {
  const ids = new Set([...atomIds].filter((id) => doc.atoms.has(id)));
  const tmp = new Doc();
  tmp.style = doc.style;
  const noGroup = (a: Atom): boolean => !!a.label && !a.multi && !a.charge && !a.radical && !a.isotope && !doc.degree(a.id)
    && Object.prototype.hasOwnProperty.call(values, a.label) && values[a.label]?.trim() === 'H' && isGenericLabel(a.label);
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
      // (only the table's own groups: a label such as "toString" is no key of the object's prototype)
      const v = whole && Object.prototype.hasOwnProperty.call(values, a.label!) ? values[a.label!]?.trim() : undefined;
      // (an R group inside a longer label, the R of OR: the label with the group written in)
      const inLabel = a.label && !whole && !a.multi && !a.group ? labelWithGroups(a.label, values) : undefined;
      // (a group typed is read the way an atom label is: none of the R label's file reading, group,
      // letter marks or raised digits)
      const typed = { label: null, fileLabel: undefined, hByRule: undefined, group: undefined, cdxInner: undefined, labelMarks: undefined, supDigits: undefined };
      tmp.addAtom(x, y, v === 'H' ? 1 : v ? 6 : z, {
        ...rest,
        ...(a.multi ? { multi: a.multi.filter((m) => ids.has(m) && tmp.atoms.has(m)) } : {}),
        ...(a.ringOf ? { ringOf: a.ringOf.filter((m) => ids.has(m)) } : {}),
        ...(v === 'H' ? typed : v ? { ...typed, label: v } : inLabel ? { ...typed, label: inLabel } : {}),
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
  });
  return toMolfile(tmp, tmp.atoms.keys());
}

/**
 * The compounds typed for one set of R groups, as they stand for another: reused only when it is
 * the same R groups by name (R1 and R2, not R1 and R3, and not any two that merely number alike),
 * each row's groups put in the order of `labels`. Nothing, when the names differ.
 */
export function rowsForLabels<T extends { values: string[] }>(rows: readonly T[], saved: readonly string[] | undefined, labels: readonly string[]): T[] {
  if (!saved || saved.length !== labels.length || new Set(saved).size !== saved.length || !labels.every((l) => saved.includes(l))) return [];
  return rows.filter((r) => r.values.length === saved.length).map((r) => ({ ...r, values: labels.map((l) => r.values[saved.indexOf(l)]) }));
}

/** Compound numbers for the rows: 2a, 2b… after a number, else 1, 2, 3. */
export function rowNumbers(n: number, prefix: string): string[] {
  const p = prefix.trim();
  const letter = (i: number): string => (i < 26 ? String.fromCharCode(97 + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(97 + (i % 26)));
  return Array.from({ length: n }, (_, i) => (p ? p + letter(i) : String(i + 1)));
}

export interface RGroupColumns {
  formula: boolean;
  mw: boolean;
  exact: boolean;
  /** Headings of extra empty columns to fill in by hand (yield, ee…). */
  extra: string[];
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

/**
 * The table's cells: a heading row, then a row per compound with its number (bold), its groups,
 * the worked-out columns and empty extra columns. Everything is ordinary table text afterwards,
 * so any of it can be typed over.
 */
export function rGroupCells(labels: string[], rows: { number: string; values: string[] }[], masses: RowMass[], cols: RGroupColumns): { runs: TextRun[] }[][] {
  const cell = (...runs: TextRun[]) => ({ runs: runs.filter((r) => r.text) });
  const head = [cell({ text: 'Compound' }), ...labels.map((l) => cell({ text: l, formula: true }))];
  if (cols.formula) head.push(cell({ text: 'Formula' }));
  if (cols.mw) head.push(cell({ text: 'MW' }));
  if (cols.exact) head.push(cell({ text: 'Exact mass' }));
  for (const e of cols.extra) head.push(cell({ text: e }));
  const body = rows.map((r, i) => {
    const m = masses[i];
    const out = [cell({ text: r.number, bold: true }), ...r.values.map((v) => cell({ text: v, formula: true }))];
    if (cols.formula) out.push(m ? cell(...formulaRuns(m)) : cell({ text: '?' }));
    if (cols.mw) out.push(cell({ text: m?.mw != null ? m.mw.toFixed(2) : '?' }));
    if (cols.exact) out.push(cell({ text: m?.exact != null ? m.exact.toFixed(4) : '?' }));
    for (const _ of cols.extra) out.push(cell());
    return out;
  });
  return [head, ...body];
}

/** A row's compound as a molfile, with the repeat groups left to count by arithmetic (a polymer's n), as the Analysis panel's export has them. */
export type RowExport = MolExport & { left: RepeatGroup[]; groups: RepeatGroup[]; moved?: Map<number, [number, number][]>; joins: [number, number][] };

/**
 * Whether brackets that say nothing of how often they repeat are drawn on this structure: a pair with no label
 * that cuts through its bonds, or a labeled half with no partner (not one hidden, nor one beside the structure whose warning the person ignores: it is only drawn there). (A pair round a whole ion or transition state repeats nothing.)
 */
function unknownRepeat(doc: Doc, ids: ReadonlySet<number>): boolean {
  const inside = (id: number, poly: readonly { x: number; y: number }[]) => inPolygon(doc.atoms.get(id)!, [...poly]);
  const cut = (poly: readonly { x: number; y: number }[]) => [...doc.bonds.values()].some((b) => ids.has(b.a1) && inside(b.a1, poly) !== inside(b.a2, poly));
  return bracketRegions(doc).some((r) => !r.shapes.some((s) => s.repeat?.trim()) && !r.shapes.every(isHidden) && cut(r.poly))
    || unpairedRepeats(doc).some((s) => !isHidden(s) && (s.ignoreWarnings ? cutBondAtoms(doc, s) : unpairedRepeatAtoms(doc, s)).some((at) => ids.has(at)));
}

/**
 * Each row's compound as a molfile, for its formula and masses, or null for a row that gets none
 * (it shows "?"): a row with a group left empty is known without building its molfile; one left
 * with a label that could be anything (R, Ar, OAr, #366) or that can't be read has no one formula
 * or mass. A plain attachment point, with no label, is no such group. Nor does any row have one with
 * brackets that give no number or letter (unknownRepeat). A polymer's n is left for the caller to count (`left`).
 */
export function rowMolfiles(doc: Doc, atomIds: readonly number[], labels: readonly string[], rows: readonly { values: readonly string[] }[]): (RowExport | null)[] {
  // Expand the core once, including any R labels inside a repeated unit.
  const ids = new Set(atomIds);
  if (unknownRepeat(doc, ids)) return rows.map(() => null);
  const groups = repeatGroups(doc).filter((g) => g.inner.some((id) => ids.has(id)));
  const expanded = expandNumbered(doc, ids, groups);
  const left = (expanded?.left ?? groups).filter((g) => g.count !== 1);
  return rows.map((r) => {
    if (!r.values.every((v) => v)) return null;
    const m = substituted(expanded?.doc ?? doc, expanded?.ids ?? atomIds, Object.fromEntries(labels.map((l, k) => [l, r.values[k]])));
    if (m.unknownLabels.length || m.generic.some(([, l]) => l)) return null;
    // (where a crossing bond is now, and what holds a hapto complex together, before the copies lose their numbers)
    const more = { left, groups, moved: movedCuts(expanded, m), joins: haptoJoins(expanded?.doc ?? doc, m) };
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
