// Word's Styles pane (Home > Styles > More Styles, Ctrl+Alt+Shift+S): every paragraph style
// (Normal, the nine headings, Caption and the person's own) and every character style
// (Emphasis, Strong, Compound Number…), each shown in its own look. Click one to give it to
// the paragraphs or text picked; New Style makes one from the text the caret is in; Modify
// changes one (every paragraph or word in it follows); Delete takes away one made here.

import { FloatBox } from './float-box';
import { charStylesOf, styleOf, STANDARD_STYLES, type CharStyle, type DocText, type NamedStyle } from '../document/document';
import type { ParaStyle } from '../model';
import type * as rt from '../richtext';
import { cssFamily } from '../text/layout';

export interface StylesPaneHost {
  doc(): { t: DocText; para: ParaStyle; look: rt.RunStyle; /** Where the caret or selection is (anything that changes when it moves). */ at?: string } | null;
  applyPara(id: string): void;
  applyChar(id: string | null): void;
  newStyle(): void;
  modify(kind: 'para' | 'char', id: string): void;
  remove(kind: 'para' | 'char', id: string): void;
  focus(): void;
}

export class StylesPane {
  private box: FloatBox;
  private list: HTMLDivElement;
  private preview: HTMLInputElement;
  private picked: { kind: 'para' | 'char'; id: string } | null = null;
  /** Where the caret was when a style was clicked (a character style stays picked only while it is still there). */
  private pickedAt: string | undefined;
  /** The character style clicked has been the caret's own since: once it isn't, it was taken off (Clear Formatting), not just missed by the caret. */
  private pickedSeen = false;
  /** The document's text once that style was applied: changed since with the caret where it was, a style never seen at the caret was taken off too. */
  private pickedRuns: unknown;
  private del: HTMLButtonElement;
  private mod: HTMLButtonElement;

  constructor(private host: StylesPaneHost) {
    this.box = new FloatBox('Styles', () => {});
    this.box.el.classList.add('styles-pane');
    this.box.el.querySelector<HTMLElement>('.fb-pin')?.setAttribute('hidden', '');
    this.list = document.createElement('div');
    this.list.className = 'sp-list';
    this.list.setAttribute('role', 'listbox');
    const buttons = document.createElement('div');
    buttons.className = 'sp-buttons';
    const button = (label: string, title: string, f: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', f);
      buttons.append(b);
      return b;
    };
    button('New Style…', 'Create a style from the current text formatting (a paragraph style, or a character style for selected text)', () => this.host.newStyle());
    this.mod = button('Modify…', 'Edit the selected style’s formatting: every paragraph or text span using it updates automatically (except manually formatted text)', () => {
      const p = this.picked ?? this.current();
      if (p) this.host.modify(p.kind, p.id);
    });
    this.del = button('Delete', 'Delete a custom style: its paragraphs revert to Normal and character-styled text reverts to paragraph formatting', () => {
      // (as Modify: the style clicked, else the one the caret is in, which the list highlights)
      const p = this.picked ?? this.current();
      if (p) this.host.remove(p.kind, p.id);
    });
    button('Clear Character Style', 'Remove the character style from the selected text (Word’s Default Paragraph Font)', () => {
      // (the character style clicked before is no longer the text's: Delete and Modify go back to the style the caret
      // is in, the one highlighted, rather than the one just taken off)
      if (this.picked?.kind === 'char') this.picked = null;
      this.host.applyChar(null);
      this.setButtons();
    });
    const pv = document.createElement('label');
    pv.className = 'sp-preview';
    this.preview = document.createElement('input');
    this.preview.type = 'checkbox';
    this.preview.checked = true;
    this.preview.addEventListener('change', () => this.refresh());
    pv.append(this.preview, 'Show Preview');
    this.box.body.append(this.list, buttons, pv);
  }

  get open(): boolean {
    return this.box.open;
  }

  toggle(near?: HTMLElement | null): void {
    if (this.box.open) { this.box.close(); return; }
    this.picked = null;
    this.box.show(near);
    this.refresh();
  }

  close(): void {
    this.box.close();
  }

  /** The styles the caret is in: its paragraph's, and its text's character style. */
  private current(): { kind: 'para' | 'char'; id: string } | null {
    const d = this.host.doc();
    if (!d) return null;
    return d.look.cstyle ? { kind: 'char', id: d.look.cstyle } : { kind: 'para', id: styleOf(d.t, d.para).id };
  }

  /** Show the styles again (after the caret moved or a style changed). */
  refresh(): void {
    if (!this.box.open) return;
    const d = this.host.doc();
    this.list.replaceChildren();
    // (no document text to show: nothing is picked, so Delete and Modify have nothing to act on)
    if (!d) { this.picked = null; this.del.disabled = this.mod.disabled = true; return; }
    const paraId = styleOf(d.t, d.para).id;
    const charId = d.look.cstyle;
    // the style clicked is only the one Modify and Delete act on while it is still the one shown on: once the
    // caret has moved to text in another style, they act on that one (the one highlighted)
    // (a character style stays picked while the caret is still where it was clicked, even if that is in text
    // with none: applying one to a word at the caret's edge can leave the caret just outside it)
    if (this.picked) {
      const moved = this.picked.kind === 'char' && d.at !== this.pickedAt;
      if (this.picked.kind === 'para' ? this.picked.id !== paraId : moved || (charId ? this.picked.id !== charId : this.pickedSeen || (this.pickedRuns !== undefined && d.t.runs !== this.pickedRuns))) this.picked = null;
      else if (this.picked.kind === 'char' && charId) this.pickedSeen = true;
    }
    const head = (text: string) => {
      const h = document.createElement('div');
      h.className = 'sp-head';
      h.textContent = text;
      this.list.append(h);
    };
    const item = (kind: 'para' | 'char', id: string, name: string, look: Partial<NamedStyle & CharStyle>, on: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sp-item';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-pressed', String(on));
      b.title = kind === 'para' ? `${name}: paragraph style (click to apply to the selected paragraphs)` : `${name}: character style (click to apply to the selected text)`;
      const n = document.createElement('span');
      n.className = 'sp-name';
      n.textContent = name;
      if (this.preview.checked) {
        if (look.font) n.style.fontFamily = cssFamily(look.font);
        if (look.size) n.style.fontSize = `${Math.max(10, Math.min(18, look.size * 1.15))}px`;
        if (look.bold) n.style.fontWeight = '700';
        if (look.italic) n.style.fontStyle = 'italic';
        if (look.color) n.style.color = look.color;
        if (look.underline || look.strike) n.style.textDecoration = [look.underline ? 'underline' : '', look.strike ? 'line-through' : '', look.strike && look.dstrike && !look.underline ? 'double' : ''].join(' ').trim();
        if (look.smallCaps) n.style.fontVariant = 'small-caps';
        if (look.allCaps) n.style.textTransform = 'uppercase';
      }
      const k = document.createElement('span');
      k.className = 'sp-kind';
      k.textContent = kind === 'para' ? '¶' : 'a';
      b.append(n, k);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        this.picked = { kind, id };
        this.pickedSeen = false;
        this.pickedAt = this.host.doc()?.at;
        this.pickedRuns = undefined;
        if (kind === 'para') this.host.applyPara(id);
        else this.host.applyChar(id);
        this.pickedRuns = this.host.doc()?.t.runs;
        // (a click that changes nothing in the text, so no refresh follows, still sets Delete and Modify)
        this.setButtons();
      });
      b.addEventListener('dblclick', () => this.host.modify(kind, id));
      this.list.append(b);
    };
    head('Paragraph styles');
    // the headings in order, then the rest as the document has them
    const ids = Object.keys(d.t.styles).sort((a, b) => order(d.t.styles[a]) - order(d.t.styles[b]));
    for (const id of ids) item('para', id, d.t.styles[id].name, d.t.styles[id], id === paraId);
    head('Character styles');
    const cs = charStylesOf(d.t);
    for (const id of Object.keys(cs)) item('char', id, cs[id].name, cs[id], id === charId);
    this.setButtons();
  }

  /** Delete and Modify act on the style clicked, else on the one the caret is in: on only when there is one (Delete: one made here). */
  private setButtons(): void {
    const d = this.host.doc();
    const p = this.picked ?? this.current();
    const deletable = !!d && !!p && (p.kind === 'para' ? !STANDARD_STYLES.has(p.id) && !!d.t.styles[p.id] : !!charStylesOf(d.t)[p.id]?.custom);
    this.del.disabled = !deletable;
    this.mod.disabled = !p;
  }
}

/** Where a paragraph style goes in the list: Normal, Title, the headings by level, then the others. */
function order(s: NamedStyle): number {
  if (s.id === 'Normal') return 0;
  if (s.id === 'Title') return 1;
  if (s.outline) return 1 + s.outline;
  return s.custom ? 20 : 11;
}
