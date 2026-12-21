// A ChemDraw object's drawing (the CDX or CDXML inside an Office object), read with what there is
// to say about it. Every reader of ChemDraw objects comes through here, so none of them drops it.
import type { Doc } from '../model';
import { cdxToCdxml, isCdx } from './cdx';
import { addCount, readCdxml, skippedText, type ReadStats } from './cdxml';
import { factNotes, joinFacts, type ReadFacts } from './chemdraw-notes';

/** What reading ChemDraw objects has to say, added up over the objects of a file (or a copy) and said once. */
export class ObjectNotes {
  private facts: ReadFacts = {};
  private others = new Set<string>();
  private skipped: Record<string, number> = {};

  /** One object's (what reading its drawing found). */
  add(stats: Pick<ReadStats, 'told' | 'otherNotes' | 'skipped'>): void {
    this.facts = joinFacts(this.facts, stats.told ?? {});
    for (const n of stats.otherNotes ?? []) this.others.add(n);
    for (const [k, n] of Object.entries(stats.skipped)) addCount(this.skipped, k, n);
  }

  join(b: ObjectNotes): void {
    this.add({ told: b.facts, otherNotes: [...b.others], skipped: b.skipped });
  }

  /** The notes, a sentence or two each; none when there is nothing to say. */
  texts(): string[] {
    const sk = skippedText(this.skipped);
    return [...factNotes(this.facts, 'objects'), ...this.others, ...(sk ? [`Not shown yet from the ChemDraw objects: ${sk}.`] : [])];
  }
}

/** The drawing in a ChemDraw object's data (CDX, or CDXML as text), its CDXML, and what reading it has to say (in `notes`). Throws when it can't be read. */
export function readChemdrawObject(data: Uint8Array, notes?: ObjectNotes): { doc: Doc; text: string; stats: ReadStats } {
  const text = isCdx(data) ? cdxToCdxml(data) : new TextDecoder().decode(data);
  const { doc, stats } = readCdxml(text);
  notes?.add(stats);
  return { doc, text, stats };
}
