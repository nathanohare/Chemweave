// The message Map Atoms gives after it has mapped (Chemistry ▸ Map Atoms). Kept apart from the mapping
// itself so the app can say it without loading the mapping code.

/** What a mapping found, as far as the message needs it. */
export interface MapSummary {
  /** Atoms followed through the scheme: each has one map number. */
  numbers: ReadonlyMap<unknown, number>;
  steps: number;
  made: readonly unknown[];
  broken: readonly unknown[];
  unmatched: number;
  errors: readonly string[];
  /** Steps too large to pair by how the bonds are made. */
  byBonds?: number;
}

/** The sentences of the message: what was mapped, bonds made and broken, and what the person had added that was kept. */
export function mapNotes(res: MapSummary, kept: { keptNumbers: number; keptColours: number }): string {
  const top = new Set(res.numbers.values()).size;
  const notes = [
    `Mapped ${top} atom${top === 1 ? '' : 's'} across ${res.steps} step${res.steps === 1 ? '' : 's'}`,
    `${res.made.length} bond${res.made.length === 1 ? '' : 's'} made, ${res.broken.length} broken`,
    res.unmatched ? `${res.unmatched} product atom${res.unmatched === 1 ? ' has' : 's have'} no starting-material atom (from a reagent?)` : '',
    res.byBonds ? `${res.steps === 1 ? 'The step was' : res.byBonds === 1 ? '1 step was' : `${res.byBonds} steps were`} too large to compare by reaction type, so check the atoms of any ester, amide or acetal formed` : '',
    kept.keptNumbers ? `${kept.keptNumbers} atom number${kept.keptNumbers === 1 ? ' you added was' : 's you added were'} kept` : '',
    kept.keptColours ? `${kept.keptColours} highlight${kept.keptColours === 1 ? ' you added was' : 's you added were'} kept` : '',
    ...res.errors.map((e) => `Pairs saved in Animate Reaction omitted: ${e}`),
  ].filter(Boolean);
  return notes.join('. ') + '.';
}
