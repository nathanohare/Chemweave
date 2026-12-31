// A drawing's structure warnings, as the Warnings list and Review Warnings show them (warnings-view.ts,
// review-warnings.ts): the same for the Canvas's one drawing and for all the drawings of a presentation,
// document or workbook. How a change is made and gone to is the file's own.

import type { Doc } from '../model';
import type { Finding, WarningPlace } from '../warnings/control';
import { withoutArea, withTypeOff } from '../warnings/control';
import { fixLabel, fixWarning, ignoreWarnings, restoreWarnings, type Found, type OnKind } from '../warnings/drawing';
import type { Measure } from '../editor/arrange';
import type { WarningItem, WarningsHost } from './warnings-view';

/** One drawing, and what is found in it. */
export interface WarnedDrawing {
  /** Where it is in the file (Slide 3), where it has more than one. */
  where?: string;
  doc: Doc;
  /** What is found in it and neither ignored nor off in this place. */
  list(place: WarningPlace): Found[];
  ignored(): Found[];
  /** Everything found on one thing, ignored or off or not. */
  on(kind: OnKind, id: number): readonly Finding[];
}

export interface FileWarnings<D extends WarnedDrawing> {
  drawings(): readonly D[];
  /** Change drawings, and the list of types off in the file (undefined: leave it; null: none), as one step for Undo. */
  change(label: string, changes: ReadonlyMap<D, (doc: Doc) => void>, off?: string[] | null): void;
  goTo(d: D, on: Found): void;
  /** How text is measured in a drawing where fixes are offered; undefined where they are not. */
  measure(d: D): Measure | undefined;
  /** What a fix left to be selected. */
  fixed?(d: D, made: { shape: number } | null): void;
}

interface Item<D> extends WarningItem { on: Found; d: D }

const NOUN: Record<OnKind, string> = { atom: 'atom', bond: 'bond', caption: 'text box', shape: 'bracket' };

/** The host of a file's structure warnings; the rest of it (Settings, turning off everywhere) is the program's. */
export function structureWarnings<D extends WarnedDrawing>(file: FileWarnings<D>, app: Pick<WarningsHost, 'fileOff' | 'setOffEverywhere' | 'settings' | 'review'>): WarningsHost {
  const itemOf = (d: D, i: number, on: Found): Item<D> => {
    const m = file.measure(d), label = m && fixLabel(on.f);
    return {
      key: `${i}|${d.where ?? ''}|${on.kind}${on.id}|${on.f.type}|${on.f.text}`, type: on.f.type, text: on.f.text, where: d.where, noun: NOUN[on.kind], on, d,
      goTo: () => file.goTo(d, on),
      ...(label ? { fix: { label, run: () => {
        let made: { shape: number } | null = null;
        file.change(label, new Map([[d, (doc: Doc) => { made = fixWarning(doc, on, m); }]]));
        file.fixed?.(d, made);
      } } } : {}),
    };
  };
  /** What is to be done in each drawing the items are in. */
  const each = (list: readonly WarningItem[], what: (doc: Doc, on: Found[], d: D) => void) => {
    const by = new Map<D, Found[]>();
    for (const x of list as Item<D>[]) { const l = by.get(x.d); if (l) l.push(x.on); else by.set(x.d, [x.on]); }
    return new Map([...by].map(([d, on]) => [d, (doc: Doc) => what(doc, on, d)]));
  };
  const put = (label: string, list: readonly WarningItem[], what: typeof ignoreWarnings, off?: string[] | null) => {
    if (list.length || off !== undefined) file.change(label, each(list, (doc, on, d) => what(doc, on, (kind, id) => d.on(kind, id))), off);
  };
  const ignored = () => file.drawings().flatMap((d, i) => d.ignored().map((on) => itemOf(d, i, on)));
  return {
    area: 'structure',
    ...app,
    items: (place) => file.drawings().flatMap((d, i) => d.list(place).map((on) => itemOf(d, i, on))),
    ignored,
    ignore: (list) => put(list.length > 1 ? 'Ignore Warnings' : 'Ignore Warning', list, ignoreWarnings),
    restore: (list) => put(list.length > 1 ? 'Restore Warnings' : 'Restore Warning', list, restoreWarnings),
    setOffHere: (type, off) => file.change(off ? 'Turn Off Warning' : 'Turn On Warning', new Map(), withTypeOff(app.fileOff(), type, off) ?? null),
    restoreAll: () => put('Restore All Warnings', ignored(), restoreWarnings, withoutArea(app.fileOff(), 'structure')),
  };
}
