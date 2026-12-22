// The compound IDs (3a, 3b…) that are not what they were after other people's changes were
// taken in. They go by a compound's place in its section (compound-ids.ts), so a compound that
// someone added or moved gives the ones after it other IDs: said, never changed back.

import { assignIds } from '../compound-ids';
import { idOverride, type SiCompound } from '../project';
import { atKey, jsonKey, jsonValue, type Items } from './items';

export interface IdChange { compound: string; from: string | null; to: string | null }

/** Each compound's ID as printed (null: none), by its internal ID. */
export function printedIds(items: Items): Map<string, string | null> {
  const value = (key: string): unknown => { const it = items.get(key); return it ? jsonValue(it.value).v : undefined; };
  const list = (key: string): string[] => { const it = items.get(key); return it?.kind === 'order' ? (JSON.parse(it.value) as string[]) : []; };
  const out = new Map<string, string | null>();
  for (const [key, it] of items) {
    // (a section that is not in the Trash)
    if (it.kind !== 'at' || !key.startsWith('s-') || !it.value.startsWith(':sections/')) continue;
    const section = key.slice(0, -3);
    const ids = list(jsonKey(section, 'section.json', 'compound_order')).flatMap((id) => (id.startsWith('k-') ? list(jsonKey(id, 'scheme.json', 'children')) : [id])).filter((id) => items.has(atKey(id)));
    const own = ids.map((id) => idOverride({ data: { id_override: value(jsonKey(id, 'compound.json', 'id_override')) } } as unknown as SiCompound));
    const got = assignIds(own, value(jsonKey(section, 'section.json', 'id_table')));
    ids.forEach((id, i) => out.set(id, got[i]));
  }
  return out;
}

/** The compounds in both whose printed ID changed. */
export function idChanges(before: Items, after: Items): IdChange[] {
  const was = printedIds(before), now = printedIds(after);
  return [...now].filter(([id, to]) => was.has(id) && was.get(id) !== to).map(([compound, to]) => ({ compound, from: was.get(compound)!, to })).sort((a, b) => (a.compound < b.compound ? -1 : 1));
}
