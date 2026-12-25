// The Layers panel (Design mode, in the right-hand panel): every shape, picture and table on the
// page, front to back. Click one to select it (Shift or Ctrl adds), drag it up or down to put it
// in front of or behind others, hide it, lock it so clicks pass through it, or double-click its
// name to rename it. Structures, text and arrows sit above the shapes until Format > Order
// puts them in an order of their own (editor/stacking.ts).
//
// In Slides the same panel is PowerPoint's Selection Pane (Home > Selection Pane): it also lists
// the slide's text boxes (which can be hidden and renamed too), structures and arrows, front
// to back, with Show All and Hide All.

import type { Caption, Doc, OleMark, Shape } from '../model';
import { plainText } from '../richtext';
import { shapeOrder } from '../objects';
import { usesStacking } from '../editor/stacking';
import { figureHeld, frameMembers, isFigureFrame } from '../editor/frames';
import { energyDrawn } from '../design/energy';
import { repeatBracketsOf } from '../chem/move-structure';
import { geoDef } from '../design/geo';
import { foldIntoInfo } from './info-tip';
import { dragPress } from './drag-press';

const icon = (body: string) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  shown: icon('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>'),
  hidden: icon('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" opacity=".45"/><path d="M2.5 13.5l11-11"/>'),
  locked: icon('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>'),
  unlocked: icon('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7"/>'),
};

export interface LayersHooks {
  select(ids: number[]): void;
  selected(): number[];
  /** Change shapes as one undoable step. */
  edit(label: string, f: () => void): void;
  /** Slides: select text boxes, structures (their atoms) and arrows too. */
  pick?(what: Picked): void;
  /** Slides: what is selected now. */
  picked?(): Picked;
  /** A drag on the page is under way: the list waits and is made once, when it is dropped. */
  dragging?(): boolean;
}

/** What the Selection Pane selects: shapes, text boxes, the atoms of structures, arrows. */
export interface Picked { shapes: number[]; captions: number[]; atoms: number[]; arrows: number[] }

/** The name a text box shows in the Selection Pane: its own, or what it is and the start of its text. */
export function textBoxName(c: Caption): string {
  if (c.name?.trim()) return c.name.trim();
  const kind = c.ph === 'title' ? 'Title' : c.ph === 'subtitle' ? 'Subtitle' : c.ph ? 'Content Placeholder' : 'Text Box';
  const text = plainText(c.runs).replace(/\s+/g, ' ').trim();
  return text ? `${kind}: ${text.length > 24 ? text.slice(0, 23) + '…' : text}` : kind;
}

/** The name a shape shows in the Layers panel: its own, or what it is (and the start of its text). */
export function layerName(s: Shape): string {
  if (s.name?.trim()) return s.name.trim();
  const kind = s.kind === 'geo' && s.geo === 'rect' && !s.filled && s.lineWidth === 0 ? 'Text' : s.kind === 'geo' ? geoDef(s.geo).name : s.kind === 'rect' ? 'Rectangle' : s.kind === 'oval' ? 'Oval' : s.kind === 'picture' ? 'Picture'
    : s.kind === 'table' ? 'Table' : s.kind === 'line' ? 'Line' : s.kind === 'bracket' ? 'Bracket' : s.kind === 'ring' ? 'Ring fill' : 'Symbol';
  const text = s.text?.runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
  return text ? `${kind}: ${text.length > 24 ? text.slice(0, 23) + '…' : text}` : kind;
}

/** The shapes' new places (front of the list = front of the page) after moving `ids` to `to`. */
export function reorderLayers(frontToBack: number[], ids: number[], to: number): number[] {
  const moving = frontToBack.filter((id) => ids.includes(id));
  const rest = frontToBack.filter((id) => !ids.includes(id));
  // `to` counts places in the whole list; find where that is among the ones staying
  const before = frontToBack.slice(0, to).filter((id) => !ids.includes(id)).length;
  return [...rest.slice(0, before), ...moving, ...rest.slice(before)];
}

/**
 * The shapes a figure draws itself: an energy diagram's lines, a Newman projection's lines and
 * circle, a torsional energy chart's lines and box (isFigureFrame). They have no row of their own:
 * they go with the figure's row (its text and arrows go with it too: figureHeld), and so do the repeat
 * brackets drawn with an energy diagram's structures. A shape put on an energy diagram by hand keeps a row of its own.
 */
function figureShapes(doc: Doc, s: Shape): number[] {
  if (!isFigureFrame(s)) return [];
  const own = s.frame!.shapes.filter((id) => doc.shapes.has(id));
  if (!s.energy) return own;
  const brackets = new Set(own.some((id) => doc.shapes.get(id)!.kind === 'bracket') ? repeatBracketsOf(doc)(frameMembers(doc, s.frame!).atoms) : []);
  return own.filter((id) => energyDrawn(doc.shapes.get(id)!) || brackets.has(id));
}

export class LayersPanel {
  private list: HTMLDivElement;
  private key = '';
  /** Counts each show() for another drawing or panel, so a name typed for one drawing isn't put on another (renameWith). */
  private shown = 0;
  private doc: Doc | null = null;
  private heading: HTMLHeadingElement;
  private note: HTMLParagraphElement;
  /** The heading's words (the heading also holds the help "i"). */
  private headText: HTMLSpanElement;
  private bar: HTMLDivElement;
  /** Slides' Selection Pane (text boxes, structures and arrows listed too) rather than Design's Layers. */
  private pane = false;
  /** Called when the Selection Pane's close button is pressed. */
  onClose: () => void = () => {};

  constructor(private section: HTMLElement, private hooks: LayersHooks) {
    this.heading = document.createElement('h2');
    this.headText = Object.assign(document.createElement('span'), { textContent: 'Layers' });
    this.heading.append(this.headText);
    this.note = document.createElement('p');
    this.note.className = 'muted small layers-note';
    this.note.textContent = 'Front at the top. Drag to reorder; double-click a name to rename.';
    this.bar = document.createElement('div');
    this.bar.className = 'style-buttons layers-bar';
    const button = (text: string, title: string, f: () => void) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, title });
      b.addEventListener('click', f);
      return b;
    };
    this.bar.append(
      button('Show All', 'Show every hidden object on the slide', () => this.showAll(false)),
      button('Hide All', 'Hide every picture, shape, arrow, text box and ChemDraw object on the slide (they stay in the file)', () => this.showAll(true)),
      button('Close', 'Close the Selection Pane', () => this.onClose()),
    );
    this.list = document.createElement('div');
    this.list.className = 'layers-list';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Layers');
    this.list.setAttribute('aria-multiselectable', 'true');
    section.replaceChildren(this.heading, this.note, this.bar, this.list);
    // the how-to goes in an "i" beside the heading, never a line of its own (UI rule 2)
    foldIntoInfo(this.note, this.heading);
  }

  /** Show the panel for a drawing: Design's Layers, or (with `pane`) Slides' Selection Pane. */
  show(doc: Doc | null, pane = false): void {
    // (shown again for the same drawing, as each time the tab's ribbon is set up: a name being typed stays)
    if (doc !== this.doc || pane !== this.pane) this.shown++;
    this.doc = doc;
    this.pane = pane;
    this.section.hidden = !doc;
    this.headText.textContent = pane ? 'Selection Pane' : 'Layers';
    this.list.setAttribute('aria-label', pane ? 'Objects on the slide' : 'Layers');
    this.note.textContent = pane
      ? 'Front at the top. Click to select, the eye to hide; drag pictures and shapes to reorder; double-click a name to rename.'
      : 'Front at the top. Drag to reorder; double-click a name to rename.';
    this.bar.hidden = !pane;
    this.key = '';
    this.refresh();
  }

  /** Hide everything that can be hidden, or show it all again. */
  private showAll(hide: boolean): void {
    const doc = this.doc;
    if (!doc) return;
    // (a part of a ChemDraw object hides with its object, below, not by its own Hide as well: Show
    // All still clears a Hide of its own)
    // (and a figure's text and arrows hide with the figure: hidden on their own as well, they would stay hidden when it is shown again)
    const fig = { captions: new Set<number>(), arrows: new Set<number>() };
    if (hide) for (const s of doc.shapes.values()) if (isFigureFrame(s)) { for (const id of s.frame!.captions) fig.captions.add(id); for (const id of s.frame!.arrows) fig.arrows.add(id); }
    const shapes = [...doc.shapes.values()].filter((x) => !!x.hidden !== hide && x.kind !== 'ring' && !x.pin && !(hide && x.ole));
    const caps = [...doc.captions.values()].filter((x) => !!x.hidden !== hide && !(hide && x.ole) && !fig.captions.has(x.id));
    // (and ChemDraw objects from PowerPoint, every part of each)
    const arrows = [...doc.arrows.values()].filter((x) => !!x.hidden !== hide && !(hide && x.ole) && !fig.arrows.has(x.id));
    const oles = new Set<number>();
    for (const x of [...doc.atoms.values(), ...doc.captions.values(), ...doc.arrows.values(), ...doc.shapes.values()]) if (x.ole && !!x.ole.hidden !== hide) oles.add(x.ole.id);
    if (!shapes.length && !caps.length && !arrows.length && !oles.size) return;
    this.hooks.edit(hide ? 'Hide All' : 'Show All', () => {
      for (const x of shapes) doc.updateShape(x.id, { hidden: hide || undefined });
      for (const x of caps) doc.updateCaption(x.id, { hidden: hide || undefined });
      for (const x of arrows) doc.updateArrow(x.id, { hidden: hide || undefined });
      for (const id of oles) this.setOleHidden(doc, id, hide);
    });
  }

  /** Rebuild when the shapes or the selection changed (cheap to call every frame). */
  refresh(): void {
    const doc = this.doc;
    if (!doc || this.section.hidden) return;
    if (this.list.querySelector('input')) return; // renaming
    if (this.hooks.dragging?.()) return; // (the key is not updated: the list is made when the drag ends)
    const sel = this.hooks.selected();
    const now = this.pane ? this.hooks.picked?.() : undefined;
    const key = `${doc.version}|${sel.join(',')}|${now ? JSON.stringify(now) : ''}`;
    if (key === this.key) return;
    this.key = key;
    const order = this.shapeRows(doc);
    const picked = new Set(sel);
    const top = this.pane ? this.topRows(doc, now) : [];
    if (!order.length && !top.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = this.pane ? 'Text boxes, structures, arrows, pictures and shapes on the slide are listed here.' : 'Shapes, pictures and tables on the page are listed here.';
      this.list.replaceChildren(p);
      return;
    }
    this.list.replaceChildren(...top, ...order.map((s, i) => this.row(s, i, order, picked)));
  }

  /** The pictures and shapes listed, front first. */
  private shapeRows(doc: Doc): Shape[] {
    // a figure's own lines are part of it, not layers of their own
    const parts = new Set<number>();
    for (const x of doc.shapes.values()) for (const id of figureShapes(doc, x)) parts.add(id);
    // ring fills, lone pairs and charges belong to their structures
    return shapeOrder([...doc.shapes.values()].filter((x) => !parts.has(x.id) && !(this.pane && (x.kind === 'ring' || x.pin)))).reverse();
  }

  /**
   * The Selection Pane's rows above the pictures and shapes (text, structures and arrows are
   * always drawn over them): text boxes first, as they are frontmost, then structures and arrows.
   */
  private topRows(doc: Doc, now: Picked | undefined): HTMLElement[] {
    const picked = (k: keyof Picked, ids: number[]) => !!now && ids.length > 0 && ids.every((id) => now[k].includes(id));
    const rows: HTMLElement[] = [];
    // (a hidden or locked figure's text, arrows and structures go with the figure's own row, not rows of their own,
    // which would pick them for Delete: figureHeld, whose locked parts include the hidden ones)
    // (but one hidden on its own in a figure that shows has a row, to show it again; in a hidden figure it goes with the figure)
    const fig = figureHeld(doc).locked;
    const hiddenFigures = [...doc.shapes.values()].filter((s) => isFigureFrame(s) && (s.hidden || s.ole?.hidden));
    const figuresHidden = { arrows: new Set(hiddenFigures.flatMap((s) => s.frame!.arrows)), captions: new Set(hiddenFigures.flatMap((s) => s.frame!.captions)) };
    for (const c of doc.captions.values()) {
      if (fig.captions.has(c.id) && (!c.hidden || figuresHidden.captions.has(c.id))) continue;
      const gone = !!c.hidden || !!c.ole?.hidden;
      const row = this.plainRow(textBoxName(c), picked('captions', [c.id]), gone, (add) => this.pick({ captions: [c.id] }, add));
      if (!gone) row.dataset.caption = String(c.id);
      const name = row.querySelector<HTMLElement>('.layer-name')!;
      name.title = 'Double-click to rename';
      name.addEventListener('dblclick', () => this.renameText(c, name));
      row.append(this.eye(doc, !!c.hidden, c.ole, (hide) => doc.updateCaption(c.id, { hidden: hide || undefined })));
      rows.push(row);
    }
    // structures, top to bottom as they sit on the slide
    // (not a hidden figure's, an energy diagram's or a Newman projection's, which isn't drawn: figureHeld)
    // (nor a locked figure's, whose row would pick it for Delete: it goes with the figure's row too)
    const held = fig.atoms;
    const frags = doc.fragments().map((f) => [...f]).filter((f) => f.length && !f.every((id) => held.has(id)))
      .map((f) => ({ ids: f, y: Math.min(...f.map((id) => doc.atoms.get(id)!.y)) })).sort((a, b) => a.y - b.y);
    frags.forEach((f, i) => {
      // a ChemDraw object from PowerPoint can be hidden there, so it has the same Show and Hide here (every part of it, in one step)
      const ole = f.ids.map((id) => doc.atoms.get(id)?.ole).find((o) => o);
      const hidden = !!ole?.hidden;
      const row = this.plainRow(ole?.name || `Structure ${i + 1}${f.ids.length > 1 ? '' : ' (one atom)'}`, picked('atoms', f.ids), hidden, (add) => this.pick({ atoms: f.ids }, add));
      if (ole) row.append(this.eye(doc, false, ole, () => {}));
      rows.push(row);
    });
    let n = 0;
    // (by its name, where it has one: a PowerPoint line's or connector's)
    // (an arrow that is part of a ChemDraw object from PowerPoint shows and hides with it)
    for (const r of doc.arrows.values()) {
      if (fig.arrows.has(r.id) && (!r.hidden || figuresHidden.arrows.has(r.id))) continue;
      ++n;
      const row = this.plainRow(r.name?.trim() || `Arrow ${n}`, picked('arrows', [r.id]), !!r.hidden || !!r.ole?.hidden, (add) => this.pick({ arrows: [r.id] }, add));
      row.append(this.eye(doc, !!r.hidden, r.ole, (hide) => doc.updateArrow(r.id, { hidden: hide || undefined })));
      rows.push(row);
    }
    return rows;
  }

  /**
   * An item's eye (one undo step): a part of a ChemDraw object from PowerPoint hides and shows the
   * whole object, so one made only of text, arrows or shapes can be shown again too; anything else
   * just itself (`own`, its own Hide, and `set`).
   */
  private eye(doc: Doc, own: boolean, ole: OleMark | undefined, set: (hide: boolean) => void): HTMLButtonElement {
    const hidden = own || !!ole?.hidden;
    return this.toggle(hidden ? ICONS.hidden : ICONS.shown, hidden ? 'Show' : 'Hide', () => this.hooks.edit(hidden ? 'Show' : 'Hide', () => {
      if (!ole) { set(!hidden); return; }
      this.setOleHidden(doc, ole.id, !hidden);
      if (hidden && own) set(false);
    }));
  }

  /** Hide or show every part of one ChemDraw object from PowerPoint (its atoms, text, arrows and shapes carry the same mark). */
  private setOleHidden(doc: Doc, id: number, hide: boolean): void {
    const mark = (o: OleMark): OleMark => { const { hidden: _h, ...rest } = o; return hide ? { ...rest, hidden: true } : rest; };
    for (const a of [...doc.atoms.values()]) if (a.ole?.id === id) doc.updateAtom(a.id, { ole: mark(a.ole) });
    for (const c of [...doc.captions.values()]) if (c.ole?.id === id) doc.updateCaption(c.id, { ole: mark(c.ole) });
    for (const r of [...doc.arrows.values()]) if (r.ole?.id === id) doc.updateArrow(r.id, { ole: mark(r.ole) });
    for (const s of [...doc.shapes.values()]) if (s.ole?.id === id) doc.updateShape(s.id, { ole: mark(s.ole) });
  }

  /** A row that is not a picture or shape: no grip (it can't move behind shapes) and no lock. */
  private plainRow(label: string, on: boolean, hidden: boolean, click: (add: boolean) => void): HTMLElement {
    const row = document.createElement('div');
    row.className = 'layer';
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(on));
    row.classList.toggle('picked', on);
    row.classList.toggle('is-hidden', hidden);
    const grip = document.createElement('span');
    grip.className = 'layer-grip';
    grip.setAttribute('aria-hidden', 'true');
    grip.style.visibility = 'hidden';
    grip.textContent = '⋮⋮';
    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = label;
    row.append(grip, name);
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button') || hidden) return;
      click(e.shiftKey || e.ctrlKey || e.metaKey);
    });
    return row;
  }

  /** Select something from a row (adding to what is selected with Shift or Ctrl). */
  private pick(what: Partial<Picked>, add: boolean): void {
    const empty: Picked = { shapes: [], captions: [], atoms: [], arrows: [] };
    const base = add ? this.hooks.picked?.() ?? empty : empty;
    const out: Picked = { shapes: [...base.shapes], captions: [...base.captions], atoms: [...base.atoms], arrows: [...base.arrows] };
    for (const k of Object.keys(what) as (keyof Picked)[]) {
      const ids = what[k]!;
      const has = ids.every((id) => out[k].includes(id));
      out[k] = add && has ? out[k].filter((id) => !ids.includes(id)) : [...new Set([...out[k], ...ids])];
    }
    this.hooks.pick?.(out);
  }

  private renameText(c: Caption, name: HTMLElement): void {
    this.renameWith(c.name ?? textBoxName(c), name, (d) => d.captions.has(c.id), (v) => { if (v !== (c.name ?? '') && !(v === textBoxName(c) && !c.name)) this.hooks.edit('Rename', () => this.doc!.updateCaption(c.id, { name: v || undefined })); else this.refresh(); });
  }

  private row(s: Shape, index: number, order: Shape[], picked: Set<number>): HTMLElement {
    const row = document.createElement('div');
    row.className = 'layer';
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(picked.has(s.id)));
    row.classList.toggle('picked', picked.has(s.id));
    row.classList.toggle('is-hidden', !!s.hidden || !!s.ole?.hidden);
    row.dataset.id = String(s.id);
    const grip = document.createElement('span');
    grip.className = 'layer-grip';
    grip.textContent = '⋮⋮';
    grip.title = 'Drag up or down to put it in front of or behind others';
    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = layerName(s);
    name.title = 'Double-click to rename';
    // (a figure's lines, which have no row of their own, are hidden, shown, locked and unlocked with it;
    // its text and arrows follow its frame, figureHeld)
    const own = [s.id, ...figureShapes(this.doc!, s)];
    const eye = this.eye(this.doc!, !!s.hidden, s.ole, (hide) => { for (const id of own) this.doc!.updateShape(id, { hidden: hide || undefined }); });
    const lock = this.toggle(s.locked ? ICONS.locked : ICONS.unlocked, s.locked ? 'Unlock (clicks select it again)' : 'Lock (clicks pass through it)', () => this.hooks.edit(s.locked ? 'Unlock' : 'Lock', () => { for (const id of own) this.doc!.updateShape(id, { locked: s.locked ? undefined : true }); }));
    lock.classList.toggle('on', !!s.locked);
    row.append(grip, name, eye, lock);
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (s.hidden || s.ole?.hidden || s.locked) return;
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      if (this.pane && this.hooks.pick) { this.pick({ shapes: [s.id] }, add); return; }
      const now = this.hooks.selected();
      if (add) this.hooks.select(now.includes(s.id) ? now.filter((x) => x !== s.id) : [...now, s.id]);
      else this.hooks.select([s.id]);
    });
    name.addEventListener('dblclick', () => this.rename(s, name));
    grip.addEventListener('pointerdown', (e) => this.drag(e, row, s, index, order));
    return row;
  }

  private toggle(svg: string, title: string, f: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'layer-toggle';
    b.innerHTML = svg;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', f);
    return b;
  }

  private rename(s: Shape, name: HTMLElement): void {
    this.renameWith(s.name ?? layerName(s), name, (d) => d.shapes.has(s.id), (v) => { if (v !== (s.name ?? '') && !(v === layerName(s) && !s.name)) this.hooks.edit('Rename', () => this.doc!.updateShape(s.id, { name: v || undefined })); else this.refresh(); });
  }

  /**
   * Rename in place: a box over the name; Enter or leaving it keeps the new name (blank for the
   * usual one), Esc doesn't. Nor is it kept when the panel was shown for another drawing meanwhile,
   * or the drawing's contents were swapped for another tab's or slide's (a tab or slide switched
   * from the keyboard), or the object is gone (`has`): the name was for an object of the drawing
   * that was showing, which the panel's drawing (the one shared Doc) may no longer hold.
   */
  private renameWith(value: string, name: HTMLElement, has: (d: Doc) => boolean, keep: (v: string) => void): void {
    const at = this.shown, contents = this.doc?.contentsKey;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'layer-rename';
    input.value = value;
    input.setAttribute('aria-label', 'Name');
    name.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      input.remove();
      this.key = '';
      if (ok && at === this.shown && this.doc && this.doc.contentsKey === contents && has(this.doc)) keep(v);
      else this.refresh();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  /** Drag a row up or down: the picked shapes (or this one) move to where it is dropped. */
  private drag(e: PointerEvent, row: HTMLElement, s: Shape, from: number, order: Shape[]): void {
    if (!dragPress(e)) return;
    e.preventDefault();
    // (the shapes' rows only: the Selection Pane's text, structure and arrow rows above them are not in `order`)
    const rows = [...this.list.querySelectorAll<HTMLElement>('.layer[data-id]')];
    const at = this.shown, contents = this.doc?.contentsKey;
    const startY = e.clientY;
    let to = from;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 4) return;
      moved = true;
      row.classList.add('dragging');
      row.style.transform = `translateY(${dy}px)`;
      to = from;
      rows.forEach((o, i) => {
        if (o === row) return;
        const r = o.getBoundingClientRect(), m = r.top + r.height / 2;
        if (i < from && ev.clientY < m) to = Math.min(to, i);
        if (i > from && ev.clientY > m) to = Math.max(to, i + 1);
      });
    };
    const up = (ev?: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      row.classList.remove('dragging');
      row.style.transform = '';
      // a drag the system cancelled (a touch gesture took over) is dropped, not carried out where it was last
      if (ev?.type === 'pointercancel' || !moved || to === from || to === from + 1) return;
      // nor is one carried out on another drawing or slide brought up from the keyboard meanwhile (its
      // objects may have the same numbers), or once the order is another (Bring Forward or Undo from the
      // keyboard, an object added or gone): the drop's place is one in the order the drag began on
      const now = this.doc;
      if (at !== this.shown || !now || now.contentsKey !== contents || this.shapeRows(now).map((x) => x.id).join() !== order.map((x) => x.id).join()) { this.key = ''; this.refresh(); return; }
      const sel = this.hooks.selected();
      const ids = sel.includes(s.id) ? sel : [s.id];
      const next = reorderLayers(order.map((x) => x.id), ids, to);
      // back to front: the first drawn gets the lowest place
      const doc = this.doc!;
      this.hooks.edit('Reorder', () => {
        const rows = next.slice().reverse();
        // (a figure's lines go with it, just in front of it, whose frame may be filled as its
        // background, in the order they had)
        const lines = (id: number): number[] => {
          const x = doc.shapes.get(id);
          return x ? shapeOrder(figureShapes(doc, x).map((l) => doc.shapes.get(l)!)).map((l) => l.id) : [];
        };
        const backToFront = rows.flatMap((id) => [id, ...lines(id)]);
        if (!usesStacking(doc)) { backToFront.forEach((id, i) => doc.updateShape(id, { z: i + 1 })); return; }
        // with structures, text and arrows in the order too (Format > Order), the rows swap places
        // among themselves and keep the places they held between the other things; a figure's
        // lines take its place (one with none of its own would be sent to the very back)
        const slots = rows.map((id) => doc.shapes.get(id)?.stack).filter((v): v is number => v !== undefined).sort((a, b) => a - b);
        if (slots.length !== rows.length) { backToFront.forEach((id, i) => doc.updateShape(id, { z: i + 1, stack: undefined })); return; }
        rows.forEach((id, i) => {
          doc.updateShape(id, { z: slots[i], stack: slots[i] });
          for (const l of lines(id)) doc.updateShape(l, { z: slots[i], stack: slots[i] });
        });
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
}
