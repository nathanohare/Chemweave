// A drawing's warnings, those of its text too, as the Warnings list and Review Warnings show them (warnings-view.ts,
// review-warnings.ts): the same for the Canvas's one drawing and for all the drawings of a presentation,
// document or workbook. How a change is made and gone to is the file's own.

import type { Doc } from '../model';
import { currentId } from '../warnings/types';
import { slipKey, typeShown, withoutArea, withTypeOff, type FileChoices, type Finding, type WarningPlace } from '../warnings/control';
import { corrections, drawingSlips, fixDrawingText, SPELLING, type Slip } from '../warnings/text';
import type { FixEdit } from '../text/chemtext';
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
  /** Change drawings, and what the file keeps of the choices about its warnings (each one given; undefined: none left), as one step for Undo. */
  change(label: string, changes: ReadonlyMap<D, (doc: Doc) => void>, own?: FileChoices): void;
  /** What the file has turned off, and ignored in its text. */
  choices(): FileChoices | undefined;
  /** A document's own words. */
  words?(): { where?: string; slips: readonly Slip[]; goTo(x: Slip): void; fix(x: Slip, edits: FixEdit[]): void } | null;
  /** What is being typed is put in the file, before a place in its text is used. */
  settle?(): void;
  /** Said when what a warning was about has changed since it was listed. */
  gone?(): void;
  /** Add a word to the person's dictionary. */
  addWord(word: string): void;
  goTo(d: D, on: Pick<Found, 'kind' | 'id'>): void;
  /** How text is measured in a drawing where fixes are offered; undefined where they are not. */
  measure(d: D): Measure | undefined;
  /** What a fix left to be selected. */
  fixed?(d: D, made: { shape: number } | null): void;
}

interface Item<D> extends WarningItem { on: Found; d: D }
/** One in a text: a file remembers it as ignored by its words (slipKey), wherever they are in it. */
interface TextItem extends WarningItem { slip: string; x: Slip; go: () => void; change?: (label: string, edits: FixEdit[]) => void }
const isText = (x: WarningItem): x is TextItem => 'slip' in x;

const NOUN: Record<OnKind, string> = { atom: 'atom', bond: 'bond', caption: 'text box', shape: 'bracket' };

/** The host of a file's structure warnings; the rest of it (Settings, turning off everywhere) is the program's. */
export function structureWarnings<D extends WarnedDrawing>(file: FileWarnings<D>, app: Pick<WarningsHost, 'setOffEverywhere' | 'settings' | 'review'>): WarningsHost {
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
  const put = (label: string, list: readonly WarningItem[], what: typeof ignoreWarnings, own?: FileChoices) => {
    if (list.length || own) file.change(label, each(list.filter((x) => !isText(x)), (doc, on, d) => what(doc, on, (kind, id) => d.on(kind, id))), own);
  };
  const fileOff = () => file.choices()?.warningsOff;
  const slips = () => file.choices()?.textIgnored ?? [];
  /** The slips in the drawings' text, and in the document's own. */
  const textItems = (keep: (type: string) => boolean, whenIgnored: boolean): TextItem[] => {
    // (nothing ignored, as most files have it: no text is read to count that, which is done after each change)
    if (whenIgnored && !slips().length) return [];
    const out: TextItem[] = [], left = new Set(slips()), met = new Map<string, number>();
    const add = (at: string, where: string | undefined, x: Slip, goTo: () => void, change?: (label: string, edits: FixEdit[]) => void) => {
      const type = currentId(x.type), slip = slipKey(type, x.words);
      if (left.has(slip) !== whenIgnored || !keep(type)) return;
      // (the second one of the same words in a text is another one)
      const like = `${at}|${slip}`, n = (met.get(like) ?? 0) + 1;
      met.set(like, n);
      const { fix } = x;
      out.push({
        key: `${like}|${n}`, type, text: x.text, where, slip, x, go: goTo, change, goTo: () => asNow(`${like}|${n}`, (y) => y.go()),
        ...(fix && change ? { fix: { label: fix.label, run: () => asNow(`${like}|${n}`, (y) => { if (y.x.fix) y.change?.(y.x.fix.label, y.x.fix.edits); }) } } : {}),
        ...(type === SPELLING ? { choices: () => [
          ...(change ? corrections(x.words).map((word) => ({ label: word, title: `Change it to “${word}”`, run: () => asNow(`${like}|${n}`, (y) => y.change?.('Correct Spelling', [{ start: y.x.start, end: y.x.end, text: word }])) })) : []),
          { label: 'Add to Dictionary', title: `Accept “${x.words}” from now on, in every file`, all: true, run: () => file.addWord(x.words) },
        ] } : {}),
      });
    };
    file.drawings().forEach((d, i) => {
      const can = file.measure(d) !== undefined;
      for (const { on, slip } of drawingSlips(d.doc)) add(`${i}|${on.kind}${on.id}${on.cell ? `.${on.cell.r}.${on.cell.c}` : on.table ? `.${on.table}` : ''}`, d.where, slip, () => file.goTo(d, { kind: on.kind, id: on.id }),
        can ? (label, edits) => file.change(label, new Map([[d, (doc: Doc) => fixDrawingText(doc, on, edits)]])) : undefined);
    });
    const own = file.words?.();
    if (own) for (const x of own.slips) add('text', own.where, x, () => own.goTo(x), (_label, edits) => own.fix(x, edits));
    return out;
  };
  /** The same slip where it is now: the text may have been typed in since it was listed, and a change made at its old place would garble it. */
  const asNow = (key: string, run: (y: TextItem) => void) => {
    file.settle?.();
    const y = textItems(() => true, false).find((z) => z.key === key);
    if (y) run(y); else file.gone?.();
  };
  const structures = () => file.drawings().flatMap((d, i) => d.ignored().map((on) => itemOf(d, i, on)));
  const ignored = () => [...structures(), ...textItems(() => true, true)];
  const textLeft = (gone: ReadonlySet<string>): FileChoices => { const rest = slips().filter((x) => !gone.has(x)); return { textIgnored: rest.length ? rest : undefined }; };
  return {
    area: 'structure',
    ...app,
    fileOff,
    items: (place) => { const off = fileOff(); return [...file.drawings().flatMap((d, i) => d.list(place).map((on) => itemOf(d, i, on))), ...textItems((type) => typeShown(type, place, off), false)]; },
    ignored,
    ignore: (list) => put(list.length > 1 ? 'Ignore Warnings' : 'Ignore Warning', list, ignoreWarnings, list.some(isText) ? { textIgnored: [...new Set([...slips(), ...list.filter(isText).map((x) => x.slip)])] } : undefined),
    restore: (list) => put(list.length > 1 ? 'Restore Warnings' : 'Restore Warning', list, restoreWarnings, list.some(isText) ? textLeft(new Set(list.filter(isText).map((x) => x.slip))) : undefined),
    setOffHere: (type, off) => file.change(off ? 'Turn Off Warning' : 'Turn On Warning', new Map(), { warningsOff: withTypeOff(fileOff(), type, off) }),
    restoreAll: () => { const off = withoutArea(fileOff(), 'structure'); put('Restore All Warnings', structures(), restoreWarnings, off !== undefined || slips().length ? { ...(off !== undefined ? { warningsOff: off ?? undefined } : {}), textIgnored: undefined } : undefined); },
  };
}
