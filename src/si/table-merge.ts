// Two versions of one table put together: what an open table editor has, and what its file has now,
// after another program, person or editor changed it (project.ts, saveTableEdits). By the rows and
// columns, as two people's projects are (merge/), so that what either added or typed is there.

import { cloneJson, dumpPyJson, parsePyJson } from './pyjson';
import { IDS_KEY } from './ids';
import { filesOf, itemsOf, type Files } from './merge/items';
import { mergeChecked, newHistory, record, type History } from './merge/history';
import { markIds } from './table-ids';
import type { Json } from './project';

const FILE = 'sections/table__s-1/tables/t-1.json';

/** What a cell, row or value that gave way said, in a few words ('' for one that was empty or taken out). */
function said(text: string | null): string {
  if (!text) return '';
  let out = '';
  const read = (v: unknown): void => { if (typeof v === 'string') { if (v.trim()) out += (out ? ' ' : '') + v.trim(); } else if (v && typeof v === 'object') for (const x of Array.isArray(v) ? v : Object.values(v as Json)) read(x); };
  try { read(parsePyJson(text)); } catch { return ''; }
  return out;
}

/** The parts of a table that its rows are one with. */
const PARTS = ['rows', 'columns', 'header_rows', IDS_KEY] as const;

/**
 * `mine` and `theirs`, both made from `base`: rows and columns with what either changed in them.
 * Where both changed one thing `mine` stays, and `replaced` has what `theirs` says there ('' for
 * what says nothing in words). Throws when anything would be gone without being said.
 */
export function mergeTables(base: Json, mine: Json, theirs: Json): { table: Json; replaced: string[] } {
  const text = (v: unknown): Uint8Array => new TextEncoder().encode(dumpPyJson(v));
  const filesWith = (t: Json): Files => {
    const one: Json = { id: 't-1' };
    for (const k of PARTS) if (Object.hasOwn(t, k)) one[k] = cloneJson(t[k] as Json);
    return new Map([['project.json', text({ section_tree: [{ id: 's-1' }] })], ['sections/table__s-1/section.json', text({ id: 's-1' })], [FILE, text(markIds(one))]]);
  };
  const start = filesWith(base), { items, blobs } = itemsOf(start);
  const saved = (who: string, t: Json): History => { const h = newHistory(items); record(h.state, { who, by: '', at: '' }, itemsOf(filesWith(t)).items); return h; };
  // (merge/ refuses to put them together when something entered would be nowhere)
  const { state } = mergeChecked(saved('mine', mine), saved('theirs', theirs), blobs, 'mine');
  const got = parsePyJson(new TextDecoder().decode(filesOf(state.view('mine').items, blobs, start).files.get(FILE))) as Json, table: Json = {};
  for (const k of PARTS) if (Object.hasOwn(got, k)) table[k] = got[k];
  return { table, replaced: state.conflicts.filter((c) => c.state === 'open').map((c) => said(c.other)) };
}
