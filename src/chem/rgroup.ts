// R-group tables: a core structure with R groups (R1, R2, X…) and a table of what each R group
// is in each compound. Each row's compound is made by putting its groups in place of the R
// labels, so its formula and mass can be worked out.

import { Doc } from '../model';
import { isGenericLabel, tokenize } from './labels';
import { toMolfile, type MolExport } from './molfile';
import type { TextRun } from '../model';

/** The R groups of a structure, in a sensible order (R1, R2… then R, X…), with their atoms. */
export function rGroupsOf(doc: Doc, atomIds: Iterable<number>): { label: string; atoms: number[] }[] {
  const by = new Map<string, number[]>();
  for (const id of atomIds) {
    const a = doc.atoms.get(id);
    if (!a?.label) continue;
    for (const name of groupsInLabel(a)) {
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
 * The R groups an atom's label names: the whole label (R1, Ar), or those written inside a longer
 * one (the R of OR, the Ar of OAr). A contracted group is read as drawn, not split.
 */
function groupsInLabel(a: { label: string | null; group?: string; multi?: number[] }): string[] {
  if (!a.label || a.multi) return [];
  if (isGenericLabel(a.label)) return [a.label];
  if (a.group) return [];
  return tokenize(a.label).filter((t) => t.kind === 'generic' || (t.kind === 'nick' && isGenericLabel(t.text))).map((t) => t.text);
}

/** The label with each R group written inside it replaced by its typed group (OR, R = Me: OMe). */
function labelWithGroups(label: string, values: Record<string, string>): string | undefined {
  let out = '', at = 0, changed = false;
  for (const t of tokenize(label)) {
    const i = label.indexOf(t.text, at);
    if (i < 0) return undefined;
    const v = (t.kind === 'generic' || (t.kind === 'nick' && isGenericLabel(t.text))) ? values[t.text]?.trim() : undefined;
    out += label.slice(at, i) + (v || t.text);
    at = i + t.text.length;
    if (v) changed = true;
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
  tmp.edit('r', () => {
    // every atom as drawn (a file's label read by its own rule, a ring's middle where a metal is
    // bonded), the multicentre points after the atoms they stand for, then the R groups replaced
    const order = [...ids].sort((p, q) => Number(!!doc.atoms.get(p)!.multi) - Number(!!doc.atoms.get(q)!.multi));
    for (const id of order) {
      const a = doc.atoms.get(id)!;
      const { x, y, z, ...rest } = a;
      const whole = a.label && !a.multi && isGenericLabel(a.label);
      const v = whole ? values[a.label!]?.trim() : undefined;
      // (an R group inside a longer label, the R of OR: the label with the group written in)
      const inLabel = !whole && groupsInLabel(a).length ? labelWithGroups(a.label!, values) : undefined;
      // (a group typed is read the way an atom label is: none of the R label's file reading or group)
      const typed = { label: null, fileLabel: undefined, hByRule: undefined, group: undefined, cdxInner: undefined };
      tmp.addAtom(x, y, v === 'H' ? 1 : v ? 6 : z, {
        ...rest,
        ...(a.multi ? { multi: a.multi.filter((m) => ids.has(m)) } : {}),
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

/** One compound's worked-out values, or null where they couldn't be worked out. */
export type RowMass = { formula: string; mw: number; exact: number } | null;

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
    if (cols.formula) out.push(m ? cell({ text: m.formula, formula: true }) : cell({ text: '?' }));
    if (cols.mw) out.push(cell({ text: m ? m.mw.toFixed(2) : '?' }));
    if (cols.exact) out.push(cell({ text: m ? m.exact.toFixed(4) : '?' }));
    for (const _ of cols.extra) out.push(cell());
    return out;
  });
  return [head, ...body];
}

/** What the chemistry engine returns for one compound (the parts the table uses). */
type Analyzed = { formula: string; mw: number; exact: number; error?: string } | undefined;

/**
 * Each compound's formula and masses: only the compounds in `ok` (every group given, none left as
 * something that could be anything) are sent to be analyzed, since the others show "?" whatever the
 * engine says. Null for the others, and for all when the engine fails.
 */
export async function rowMasses<M>(mols: readonly M[], ok: readonly boolean[], analyze: (sent: M[]) => Promise<{ results: Analyzed[] }>): Promise<RowMass[]> {
  const at = mols.map((_, i) => i).filter((i) => ok[i]);
  const out: RowMass[] = mols.map(() => null);
  if (!at.length) return out;
  const res = await analyze(at.map((i) => mols[i])).catch(() => null);
  at.forEach((i, k) => {
    const x = res?.results[k];
    if (x && !x.error) out[i] = { formula: x.formula, mw: x.mw, exact: x.exact };
  });
  return out;
}
