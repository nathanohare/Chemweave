// Where the Problems box (the warnings count at the end of a ribbon's tabs) goes, and what it counts.
// On the Canvas, alone or beside a document or sheet in a split screen, it counts the drawing's
// problems; on the other ribbons, those of every structure in the file (mode-problems.ts).

import { warningPrefs } from '../warnings/control';
import type { Doc } from '../model';
import type { PlacedDrawing, FileProblems } from './mode-problems';
import { fileChecksUnchanged } from './shell-guards';

/** The Problems box's ribbon in each mode (the Canvas's is canvasRibbon's row of tabs). */
export const PROBLEMS_RIBBON: Partial<Record<string, string>> = { slides: '#ribbon', design: '#design-ribbon', sheet: '#sheet-ribbon', document: '#doc-ribbon' };

const HINTS: Partial<Record<string, string>> = {
  slides: 'Each problem is marked on its slide.',
  design: 'Each problem is marked on the design.',
};

export interface ProblemsPlaceHost<T extends { mode: string }> {
  /** The tab whose ribbon shows: in a split screen, the side with the keys (focus-tab.ts). */
  tab(): T;
  /** The end of the Canvas ribbon's row of tabs. */
  canvasEnd: HTMLElement;
  box: { button: HTMLElement; setFile(p: FileProblems | null, hint?: string): void };
  /** Every drawing in the tab's file, with where it is. */
  drawings(tab: T): PlacedDrawing[];
  /** The types of warnings turned off in the tab's file. */
  off?(tab: T): readonly string[] | undefined;
  /** What else the count depends on, as text that changes with it. */
  state?(): string;
  check(list: readonly PlacedDrawing[], off?: readonly string[]): FileProblems;
}

export class ProblemsPlace<T extends { mode: string }> {
  /** The drawings the box shows the problems of, as they were (null: it shows no file's). */
  private key: string | null = null;
  /** A number for each drawing checked (the same for the same drawing, another for another). */
  private numbers = new WeakMap<Doc, number>();
  private count = 0;

  constructor(private host: ProblemsPlaceHost<T>) {}

  /** The Problems box goes on the ribbon showing, in every mode; outside the Canvas it checks the file's structures (grayed out when it has none). */
  place(): void {
    const { box, canvasEnd } = this.host;
    // (what it counted before is found again: another tab, or this one after the Canvas's own count showed)
    this.key = null;
    const sel = PROBLEMS_RIBBON[this.host.tab().mode];
    const gear = sel ? document.querySelector(`${sel} > .rb-tabs > .rb-gear`) : null;
    if (!gear) {
      canvasEnd.append(box.button);
      box.setFile(null);
      return;
    }
    if (box.button.nextElementSibling !== gear) gear.before(box.button);
    this.check();
  }

  /** Outside the Canvas: check the file's structures again (each slide's, cell's or drawing's checks are kept, so only what changed is redone). */
  check(): void {
    const tab = this.host.tab();
    if (!PROBLEMS_RIBBON[tab.mode]) return;
    const list = this.host.drawings(tab);
    // (nothing to redo while the same drawings are there unchanged)
    // (each drawing by its own number too: a cell's drawing made again can have the same version and atom count)
    // (and by the types of warnings turned off, which change what counts in all of them)
    const off = this.host.off?.(tab);
    const key = `${warningPrefs.version}|${off?.join() ?? ''}|${this.host.state?.() ?? ''}|` + list.map((d) => `${d.where}:${this.numberOf(d.doc)}:${d.doc.stamp}:${d.doc.atoms.size}`).join('|');
    if (fileChecksUnchanged(this.key, key, this.host.box.button.isConnected)) return;
    this.key = key;
    this.host.box.setFile(this.host.check(list, off), HINTS[tab.mode] ?? 'Double-click a structure to open it in the drawing tools, where each problem is marked.');
  }

  private numberOf(d: Doc): number {
    let n = this.numbers.get(d);
    if (n === undefined) this.numbers.set(d, (n = ++this.count));
    return n;
  }
}
