// What is typed on the pages of an SI project with saves of their own (the front matter, a table, a figure, an attachment, a scheme, a crystal
// structure, spectra), from the moment its save starts until it is in the project's folder: one record for a project, by the field typed in. The newest
// text of a field takes the place of the one before it, so only that one can be given back; a page says how its save went and nothing else.
import { tick } from '../si/asked';
import { plainMarkup } from '../si/markup';
import { ChangedOutsideError, type SiProject } from '../si/project';
import { richBoxAt } from './si-rich';

export interface TypedText {
  /** The field, called the same when its box is drawn again ("t-1/label"). */
  field: string;
  box: HTMLElement;
  text: string;
  /** What a message calls it; a text box with formatting needs none. */
  name?: string;
  /** What the project holds for it now, as last saved: a text that is there already is not lost. */
  saved?: () => unknown;
  /** Its box as the page is now, when the page can draw it again by itself. */
  now?: () => HTMLElement | undefined;
}
/** A page's save of a text typed there; the promise gives why it could not be saved, or undefined once it is. */
export type SaveTyped = (x: TypedText, save: Promise<unknown>) => void;
/** `text`: as a message shows it; `html`: with its formatting, when it has any. */
export interface GivenBack { text: string; html?: string; name: string; isTheirs: boolean }
interface Typed extends TypedText { why?: unknown; shown?: { plain: string; html: string } }
/** The boxes typed in since their last save started, with when that began and when it was last: what they hold now is still to be saved. */
const TYPED_ON = new WeakMap<Element, { from: number; last: number }>();

/** A page's box marked as the one of `field`, so the record finds it when the page is drawn again. */
export function markField(box: HTMLElement, field: string): void {
  if (!box.dataset.siTyped) box.addEventListener('input', () => { const last = tick(); TYPED_ON.set(box, { from: TYPED_ON.get(box)?.from ?? last, last }); });
  box.dataset.siTyped = field;
}
/** When typing in a box began (now, if nothing was typed since its last save started). */
export const typedAt = (box: HTMLElement): number => TYPED_ON.get(box)?.from ?? tick();
/** `to` is `from` drawn again, with what was typed there in it. */
export function sameTyping(from: Element, to: Element): void { const at = TYPED_ON.get(from); if (at !== undefined) TYPED_ON.set(to, at); }
const textIn = (box: HTMLElement): string => (box instanceof HTMLInputElement ? box.value : richBoxAt(box)?.text ?? '').trim();
/** A save's outcome as SaveTyped takes it, from whether it was saved and why not. */
export const whyNot = (save: Promise<boolean>, why: () => unknown): Promise<unknown> => save.then((ok) => (ok ? undefined : why() ?? 'not saved'));

export class TypedTexts {
  private all = new Map<string, Typed>();
  /** How many saves are not over. */
  private under = 0;
  private looking: Promise<void> | null = null;
  private told = new WeakMap<Element, string>();

  /** `quiet`: done once the project's changes on their way are written; `isAsking`: the person is asked whose version of something stays, which settles it. */
  constructor(private host: { isShown: () => boolean; isAsking: () => boolean; quiet: () => Promise<void>; giveBack: (texts: GivenBack[]) => void }) {}

  save: SaveTyped = (x, save) => {
    const mine: Typed = { ...x };
    this.all.set(x.field, mine);
    markField(x.box, x.field);
    TYPED_ON.delete(x.box);
    this.under++;
    void save.catch((e: unknown) => e ?? 'not saved').then((why) => {
      this.under--;
      if (why === undefined) this.forget(x.field, mine);
      else { mine.why = why; if (textIn(x.box) === x.text.trim()) mine.shown = richBoxAt(x.box)?.shown(); }
      this.look();
    });
  };

  /** What was typed there is given up (`only`: unless something newer was typed). */
  forget(field: string | undefined, only?: TypedText): void { if (field && (!only || this.all.get(field) === only)) this.all.delete(field); }

  /** Once every save is over: what could not be saved and is in its box no more is given back, in one message. */
  look(): void {
    if (!this.all.size || this.looking) return;
    this.looking = this.host.quiet().then(() => {
      this.looking = null;
      // (looked at again as that ends)
      if (this.under || this.host.isAsking()) return;
      const back: GivenBack[] = [];
      for (const [field, x] of [...this.all]) {
        if (x.saved && String(x.saved() ?? '').trim() === x.text.trim()) { this.all.delete(field); continue; }
        const box = this.boxOf(field, x);
        if (box && textIn(box) === x.text.trim()) continue;
        // (typed on since, in the box still there: the save of that takes this one's place)
        if (box && TYPED_ON.has(box)) continue;
        this.all.delete(field);
        // (typed on since, and the box gone before a save of that: the newer text is the one lost)
        if (TYPED_ON.has(x.box) && textIn(x.box) !== x.text.trim()) {
          const on = richBoxAt(x.box);
          x.text = on?.text ?? (x.box as HTMLInputElement).value;
          x.shown = on?.shown();
          if (x.saved && String(x.saved() ?? '').trim() === x.text.trim()) continue;
        }
        // (a page that is gone can try its boxes once more: said once)
        if (this.told.get(x.box) === x.text) continue;
        this.told.set(x.box, x.text);
        // (the editors of a tab left are kept until it shows again: what was given back is not saved from there then)
        if (!this.host.isShown() || !x.box.isConnected) richBoxAt(x.box)?.giveUp();
        back.push({ text: x.shown?.plain ?? (richBoxAt(x.box) ? plainMarkup(x.text) : x.text), html: x.shown?.html, name: x.name ?? '', isTheirs: x.why instanceof ChangedOutsideError });
      }
      if (back.length) this.host.giveBack(back);
    });
  }
  private boxOf(field: string, x: TypedText): HTMLElement | undefined {
    if (!this.host.isShown()) return undefined;
    const box = x.box.isConnected ? x.box : x.now?.() ?? [...document.querySelectorAll<HTMLElement>('[data-si-typed]')].find((b) => b.dataset.siTyped === field);
    return box?.isConnected ? box : undefined;
  }
}

/** Saves of one thing asked for before another program's change to it was found: refused with the one that found it, so none of them goes over that change. */
class Refusals {
  constructor(private p: SiProject) {}
  private last = new Map<string, { e: ChangedOutsideError; at: number }>();
  /** Called as the save is asked for; what it gives is run in its turn. `box`: what it saves was typed there, before the refusal if the last key was. `from`: when that was begun, if not now. */
  guard<T>(keys: readonly string[], save: () => Promise<T>, box?: HTMLElement, from = box ? typedAt(box) : tick()): () => Promise<T> {
    // (typed on after the refusal was said: it goes in. A change no one was told of is another matter: typed over from before it came in, it is refused)
    const asked = (box && TYPED_ON.get(box)?.last) ?? from;
    return async () => {
      const refuse = (e: ChangedOutsideError): void => { if (box) this.boxes.add(box); throw e; };
      for (const k of keys) { const r = this.last.get(k); if (r && r.at > asked) refuse(r.e); }
      try {
        const got = await this.p.askedAt(from, save);
        if (box) this.boxes.delete(box);
        return got;
      } catch (e) {
        if (e instanceof ChangedOutsideError) { for (const k of keys) this.last.set(k, { e, at: tick() }); refuse(e); }
        throw e;
      }
    };
  }
  private boxes = new WeakSet<Element>();
  /** Whether what is in a box was refused over another program's change, and nothing was typed there since. */
  isRefused(box: Element): boolean { return this.boxes.has(box) && !TYPED_ON.has(box); }
}

const REFUSALS = new WeakMap<SiProject, Refusals>();
/** The refusals of a project: its pages share them, as one drawn again has the saves of the one before it on their way. */
export function refusalsOf(p: SiProject): Refusals {
  let r = REFUSALS.get(p);
  if (!r) REFUSALS.set(p, r = new Refusals(p));
  return r;
}
