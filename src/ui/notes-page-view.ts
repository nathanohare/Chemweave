// View > Notes Page: every slide on its own page with its speaker notes under it, as plain text, laid out as the
// first page of each prints (the Notes Master's way up, picture size and type, and the header and footer from
// Header & Footer > Notes and Handouts). Type in a page's notes; click a slide's picture to
// go back to Normal view on it. Notes Master and Handout Master are small windows of settings.

import { slideLabels } from '../deck/behind';
import type { Deck, Master, NotesHF } from '../deck/deck';
import { firstSlideNumber, defaultNotesHF, DATE_FORMATS } from '../deck/deck';
import { HANDOUT_COUNTS, handoutSetup, notesLayout, pageTexts, type Box, type HandoutSetup, type NotesPageSetup } from '../deck/notes-pages';
import { paintSlide } from '../deck/slide-view';
import { paintFewAtATime, repaintWhenPictures } from '../render/images';
import { labelledPaint, repaintWhenLabels, type LabelledPaint } from './labelled-paint';
import { notesCharLooks, notesLookOf } from '../deck/notes-look';
import { spliceLooks } from '../sheet/rich-text';
import { ask } from './ask';

export interface NotesPageHooks {
  deck(): Deck | null;
  /** Go to slide i in Normal view. */
  open(i: number): void;
}

export class NotesPageView {
  readonly el: HTMLDivElement;
  shown = false;

  constructor(host: HTMLElement, private hooks: NotesPageHooks) {
    this.el = document.createElement('div');
    this.el.className = 'notes-pages';
    this.el.hidden = true;
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Notes pages');
    host.append(this.el);
  }

  show(on: boolean): void {
    if (!on) { this.flush(); this.round++; this.unwatch?.(); this.unwatch = undefined; }
    this.shown = on;
    this.el.hidden = !on;
    // (the floating Drawing Tools would cover the pages with nothing to draw on; see app.css)
    document.body.classList.toggle('notes-view', on);
    if (on) this.rebuild();
    else this.el.replaceChildren();
  }

  /** Keep what is being typed (before the view closes, or the deck changes under it). */
  flush(): void {
    const ta = this.el.querySelector<HTMLTextAreaElement>('textarea:focus');
    ta?.dispatchEvent(new Event('change'));
  }

  /** Draw every page again (the slides, notes or masters changed). */
  rebuild(): void {
    const d = this.hooks.deck();
    if (!this.shown || !d) return;
    // (a note going from its box onto its slide: the pages stay, or the box or picture being clicked would go from under the pointer)
    if (this.saving) { this.sync(); return; }
    const focused = this.el.querySelector<HTMLTextAreaElement>('textarea:focus');
    if (focused) return; // (typing: the page being typed in stays as it is)
    const scroll = this.el.scrollTop;
    this.el.replaceChildren();
    const m = d.master;
    const L = notesLayout(d.size, m.notesPage);
    const W = Math.max(240, Math.min(this.el.clientWidth - 48, 720));
    const k = W / L.page.w;
    const font = m.notesPage?.font || m.bodyFont || 'Arial';
    const size = (m.notesPage?.size ?? 12) * k;
    const at = (el: HTMLElement, b: Box) => Object.assign(el.style, { left: `${b.x * k}px`, top: `${b.y * k}px`, width: `${b.w * k}px`, height: `${b.h * k}px` });
    // the slides' pictures are painted a few at a time after the pages are up (every one at once would hold the view back)
    const round = ++this.round;
    const todo: LabelledPaint[] = [];
    d.slides.forEach((s, i) => {
      const page = document.createElement('div');
      page.className = 'np-page';
      page.style.width = `${W}px`;
      page.style.height = `${L.page.h * k}px`;
      if (i === d.index) page.classList.add('np-current');
      const n = i + firstSlideNumber(d.settings);
      const t = pageTexts(m.notesHF, n);
      for (const [key, align] of [['header', 'left'], ['date', 'right'], ['footer', 'left'], ['number', 'right']] as const) {
        if (!t[key]) continue;
        const span = document.createElement('div');
        span.className = `np-hf np-${key}`;
        span.textContent = t[key];
        span.style.textAlign = align;
        span.style.fontSize = `${11 * k}px`;
        at(span, L[key]);
        page.append(span);
      }
      const canvas = document.createElement('canvas');
      canvas.className = 'np-slide';
      canvas.title = `Slide ${n}: click to edit it`;
      at(canvas, L.slide);
      todo.push(labelledPaint(() => slideLabels(d, i), () => paintSlide(canvas, L.slide.w * k, L.slide.h * k, window.devicePixelRatio || 1, d.page(i), d.docOf(i))));
      canvas.addEventListener('click', () => this.hooks.open(i));
      const ta = document.createElement('textarea');
      ta.className = 'np-notes';
      ta.value = s.notes;
      ta.placeholder = 'Click to add notes';
      ta.setAttribute('aria-label', `Notes for slide ${n}`);
      ta.style.fontFamily = `"${font}", sans-serif`;
      ta.style.fontSize = `${size}px`;
      at(ta, L.notes);
      // (the words left as they were keep their bold, italic and underlining)
      // (only what was typed in the box is written: a note Undo changed meanwhile is not written back)
      const box = { slide: s, seen: s.notes };
      this.boxes.set(ta, box);
      // (each character's look, followed at every keystroke with the caret, which says which of two alike characters
      // changed: deleting the first a of "aa" keeps the second's look; compared only when the box is left, the two
      // texts can't tell them apart. `from` and `look` are the note and formatting the looks started from: ones Undo changed start again)
      const run = { from: s.notes, look: s.notesLook, text: s.notes, looks: notesCharLooks(s.notes, s.notesLook) };
      const current = () => run.from === s.notes && run.look === s.notesLook;
      const restart = () => { run.from = run.text = s.notes; run.look = s.notesLook; run.looks = notesCharLooks(s.notes, s.notesLook); };
      ta.addEventListener('input', () => {
        if (!current()) restart();
        if (ta.value === run.text) return;
        const caret = ta.selectionStart === ta.selectionEnd ? ta.selectionEnd : undefined;
        run.looks = spliceLooks(run.text, ta.value, run.looks, null, caret);
        run.text = ta.value;
      });
      const typed = () => {
        const k = d.slides.indexOf(s);
        if (ta.value !== box.seen && ta.value !== s.notes && k >= 0) {
          const looks = current() && run.text === ta.value ? run.looks : spliceLooks(s.notes, ta.value, notesCharLooks(s.notes, s.notesLook));
          this.saving = true;
          try { d.setNotes(ta.value, k, notesLookOf(ta.value, looks)); } finally { this.saving = false; }
          restart();
        }
        box.seen = ta.value;
      };
      ta.addEventListener('change', typed);
      ta.addEventListener('blur', typed);
      const label = document.createElement('div');
      label.className = 'np-label';
      label.textContent = `Slide ${n}`;
      page.append(canvas, ta);
      this.el.append(label, page);
    });
    this.el.scrollTop = scroll;
    // (a few at a time, and again once pictures still loading, drawn grey at first, are in: until the pages are drawn anew or put away)
    const live = () => round === this.round;
    // (the last pages' watch is let go first: it would otherwise wait on, holding their pictures, until a picture loads)
    this.unwatch?.();
    const pictures = repaintWhenPictures(live, () => paintFewAtATime(todo, live)), labels = repaintWhenLabels(live, () => todo);
    this.unwatch = () => { pictures(); labels(); };
    paintFewAtATime(todo, live);
  }

  /**
   * The notes shown made what the slides now hold (Undo and Redo change a note without changing
   * the slides' list, so the pages aren't built again): a page left showing an undone note would
   * write it back when its box loses focus.
   */
  sync(): void {
    const d = this.hooks.deck();
    if (!this.shown || !d) return;
    this.el.querySelectorAll<HTMLTextAreaElement>('textarea.np-notes').forEach((ta) => {
      const box = this.boxes.get(ta);
      // (a box being typed in keeps what is typed)
      if (!box || ta.value !== box.seen || !d.slides.includes(box.slide)) return;
      if (ta.value !== box.slide.notes) ta.value = box.seen = box.slide.notes;
    });
  }

  /** Each notes box's slide, and the note it last showed or wrote. */
  private boxes = new WeakMap<HTMLTextAreaElement, { slide: Deck['slides'][number]; seen: string }>();

  /** A note typed here is going onto its slide. */
  private saving = false;

  /** Which building of the pages is current (the pictures of an older one stop being painted when a newer begins). */
  private round = 0;
  /** Stops the pages' wait for pictures still loading (repaintWhenPictures). */
  private unwatch?: () => void;

  /** Bring the current slide's page into view. */
  reveal(i: number): void {
    // (scrolls only this view: scrollIntoView would also scroll the canvas host under it)
    const label = this.el.querySelectorAll<HTMLElement>('.np-label')[i];
    if (label) this.el.scrollTop = Math.max(0, label.offsetTop - 10);
  }
}

const FIXED_HELP = 'A fixed date is set in Insert ▸ Header & Footer; choosing a format here shows today\'s date instead.';
/** The form Date as shows at first (the list's first when the one kept is not in it, as a list shows). */
const shownFormat = (hf: NotesHF): string => (DATE_FORMATS.some((f) => f.id === hf.dateFormat) ? hf.dateFormat! : DATE_FORMATS[0].id);
const OFF_HELP = 'Turned off in Insert ▸ Header & Footer, so not shown; change the text here to show it again.';
const hfFields = (hf: NotesHF) => [
  { name: 'header', label: 'Header', value: hf.header, placeholder: 'Top left of every page', ...(hf.headerOff && hf.header.trim() ? { help: OFF_HELP } : {}) },
  { name: 'footer', label: 'Footer', value: hf.footer, placeholder: 'Bottom left of every page', ...(hf.footerOff && hf.footer.trim() ? { help: OFF_HELP } : {}) },
  { name: 'date', label: 'Date at the top right', value: String(hf.date), type: 'checkbox' as const },
  { name: 'dateFormat', label: 'Date as', value: shownFormat(hf), options: DATE_FORMATS.map((f) => ({ value: f.id, label: f.name })), disabledWhen: (v: Record<string, string>) => v.date !== 'true', ...(hf.dateFixed?.trim() ? { help: FIXED_HELP } : {}) },
  { name: 'pageNumbers', label: 'Page number at the bottom right', value: String(hf.pageNumbers), type: 'checkbox' as const },
];
const hfOf = (v: Record<string, string>, was: NotesHF): NotesHF => {
  // (Date as left as it showed keeps the form kept, and a fixed date with it)
  const picked = v.dateFormat !== shownFormat(was);
  const out: NotesHF = { ...was, header: v.header, footer: v.footer, date: v.date === 'true', dateFormat: picked || !was.dateFormat ? v.dateFormat as NotesHF['dateFormat'] : was.dateFormat, pageNumbers: v.pageNumbers === 'true' };
  // a header or footer turned off in Header & Footer stays off, unless its text is changed here
  if (!out.header.trim() || out.header !== was.header) delete out.headerOff;
  if (!out.footer.trim() || out.footer !== was.footer) delete out.footerOff;
  // a fixed date (set in Header & Footer) gives way to today's when Date as is changed here, as it has no box of its own here
  if (picked) delete out.dateFixed;
  return out;
};

/** View > Notes Master: notes pages' way up, how big the slide's picture is, the notes' font and size, and their header and footer. */
export async function editNotesMaster(m: Master): Promise<Master | null> {
  const s: NotesPageSetup = m.notesPage ?? {};
  const hf = m.notesHF ?? defaultNotesHF();
  const bodyFont = m.bodyFont || 'Arial';
  const shownFont = s.font || bodyFont;
  // a font typed in is kept, even the body font's own name; left as shown, the notes follow the body font
  let fontEdited = false;
  const v = await ask('Notes Master', [
    { name: 'way', label: 'Page', value: s.landscape ? 'landscape' : 'portrait', options: [{ value: 'portrait', label: 'Portrait (7.5 × 10 in)' }, { value: 'landscape', label: 'Landscape (10 × 7.5 in)' }] },
    { name: 'slide', label: 'Slide picture', value: String(Math.round((s.slide ?? 0.42) * 100)), type: 'number', unit: '% of the page', help: 'How far down the page the slide\'s picture reaches; the notes fill the rest.' },
    { name: 'font', label: 'Notes font', value: shownFont, help: 'Leave blank to use the slides’ body font.' },
    { name: 'size', label: 'Notes size', value: String(s.size ?? 12), type: 'number', unit: 'pt' },
    ...hfFields(hf),
  ], { ok: 'Apply', note: 'Notes pages show this way in View ▸ Notes Page and when printed (File ▸ Print ▸ Notes Pages). The header and footer are shared with handouts. Saved as PowerPoint\'s own notes master.', onInput: (vals) => { if (vals.font !== shownFont) fontEdited = true; } });
  if (!v) return null;
  const slide = Math.max(20, Math.min(75, Number(v.slide) || 42)) / 100;
  const size = Math.max(6, Math.min(48, Number(v.size) || 12));
  const font = v.font.trim();
  const notesPage: NotesPageSetup = { ...(v.way === 'landscape' ? { landscape: true } : {}), ...(Math.abs(slide - 0.42) > 0.001 ? { slide } : {}), ...(font && (s.font || fontEdited || font !== bodyFont) ? { font } : {}), ...(size !== 12 ? { size } : {}) };
  return { ...m, notesPage: Object.keys(notesPage).length ? notesPage : undefined, notesHF: hfOf(v, hf) };
}

/** View > Handout Master: slides to a page, the page's way up, frames, and the header and footer. */
export async function editHandoutMaster(m: Master): Promise<Master | null> {
  const s: HandoutSetup = handoutSetup(m.handout);
  const hf = m.notesHF ?? defaultNotesHF();
  const v = await ask('Handout Master', [
    { name: 'per', label: 'Slides per page', value: String(s.perPage), options: HANDOUT_COUNTS.map((n) => ({ value: String(n), label: n === 3 ? '3 (with lines for notes)' : String(n) })) },
    { name: 'way', label: 'Page', value: s.landscape ? 'landscape' : 'portrait', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
    { name: 'frame', label: 'Frame the slides', value: String(s.frame !== false), type: 'checkbox' },
    ...hfFields(hf),
  ], { ok: 'Apply', note: 'File ▸ Print ▸ Handouts as the Handout Master sets them prints this way. The header and footer are shared with notes pages. Saved as PowerPoint\'s own handout master.' });
  if (!v) return null;
  const handout: HandoutSetup = { perPage: Number(v.per) as HandoutSetup['perPage'], ...(v.way === 'landscape' ? { landscape: true } : {}), frame: v.frame === 'true' };
  return { ...m, handout, notesHF: hfOf(v, hf) };
}
