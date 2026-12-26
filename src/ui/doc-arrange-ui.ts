// Arrange in Document mode, as Word's (Layout > Arrange, Picture Format > Arrange): Position on
// the page, Rotate and Flip, Bring Forward and Send Backward, Group, and the Selection Pane that
// lists the figures floating on the pages to pick, rename, hide or group.

import type { DocFile } from '../document/doc-file';
import { floatOf, lookExtent, lookOf, withFloat, type DocObject, type DocText, type Float } from '../document/document';
import {
  floatingIds, groupOf, grouped, inLine, objectName, placeName, positioned, restackedGroup, stackOrder, staysInLine, turned, unaligned, ungrouped, withFloats,
  POSITION_PLACES, type PositionPlace, type Restack, type Turn,
} from '../document/arrange';
import { ask } from './ask';
import { FloatBox } from './float-box';
import { addInfo } from './info-tip';
import { popupMenu } from './sheet-view';

export interface DocArrangeHost {
  file(): DocFile | null;
  /** The figure picked on the page (or the one the caret is next to). */
  picked(): number | null;
  /** Pick a figure on the page and show it. */
  pick(id: number): void;
  /** Pick no figure on the page. */
  unpick(): void;
  /** Keep figures just placed from the margins (the first one picked) on the page they were on, in the step of Undo before. */
  /** (`at`: where those of another page go, their boxes' corners from the page's.) */
  keepOnPage(page: number, ids: number[], at?: { id: number; x: number; y: number }[]): void;
  /** Where a floating figure hidden in the Selection Pane would be on its page, without its frame and shadow. */
  hiddenAt(id: number): { page: number; x: number; y: number; w: number; h: number } | null;
  /** Take a figure out of its line (Wrap Text), keeping where it shows. */
  float(id: number): void;
  /** A figure was changed, as a step of Undo (the table cell holding it may be typed into). */
  changed?(): void;
  flash(msg: string, ms?: number): void;
}

/** A ribbon button to open a box under, if it is showing (else the box opens at the right). */
const shown = (el: HTMLElement | null | undefined) => (el && el.offsetParent !== null ? el : null);

export class DocArrangeUI {
  private pane: FloatBox | null = null;
  /** The figures picked in the Selection Pane (Ctrl+click picks more, to group). */
  private chosen = new Set<number>();
  /** The document they are in, and the figure that was picked on the page when the pane was last shown. */
  private chosenIn: DocFile | null = null;
  private lastPicked: number | null = null;

  constructor(private host: DocArrangeHost) {}

  /** False when the change was refused (a protected document, which says so itself). */
  private update(t: DocText, kind: string): boolean {
    const made = !!this.host.file()?.ed.update(t, kind);
    if (made) this.host.changed?.();
    this.refresh();
    return made;
  }

  /** The figures picked in the pane: none once it is closed, or another document is shown. */
  private chosenNow(): Set<number> {
    const f = this.host.file();
    if (this.chosenIn !== f || !this.pane?.open) this.chosen.clear();
    this.chosenIn = f;
    return this.chosen;
  }

  /** The figure the pane's ▲ and ▼ move: the one picked in the pane, else on the page. */
  private toMove(): number | null {
    const chosen = this.chosenNow();
    return chosen.size === 1 ? [...chosen][0] : this.host.picked();
  }

  /** The figure the ribbon's commands work on: the one picked on the page, else a hidden one picked in the pane (it can't be picked on the page). */
  onRibbon(): number | null {
    const picked = this.host.picked();
    if (picked !== null) return picked;
    const id = this.toMove();
    return id !== null && floatOf(this.host.file()?.t.objects[id])?.hidden ? id : null;
  }

  private target(): number | null {
    const id = this.onRibbon();
    const o = id !== null ? this.host.file()?.t.objects[id] : undefined;
    if (id === null || !o || (o.kind !== 'drawing' && o.kind !== 'picture' && o.kind !== 'textbox')) {
      this.host.flash('Click a structure, picture or text box first.');
      return null;
    }
    return id;
  }

  /** Position: in line with the text, or at one of nine places on the page with the text round it. */
  positionMenu(x: number, y: number): void {
    const id = this.target();
    if (id === null) return;
    // (a text box always floats)
    const boxed = this.host.file()?.t.objects[id]?.kind === 'textbox';
    popupMenu(x, y, [
      ...(boxed ? [] : [['In Line with Text', () => this.toInline(id)] as [string, () => void], null]),
      ...POSITION_PLACES.map((p): [string, () => void] => [`${placeName(p)}, Square Wrapping`, () => this.place(id, p)]),
    ]);
  }

  private toInline(id: number): void {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || !o || o.kind === 'textbox' || !floatOf(o)) return;
    this.update(inLine(f.t, id), 'Position');
  }

  private place(id: number, p: PositionPlace): void {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || !o) return;
    const why = staysInLine(f.t, id);
    if (why) { this.host.flash(why); return; }
    const onPage = (x: number) => f.layout().objects.find((q) => q.id === x);
    // (one hidden in the Selection Pane, and the others of its group, hidden with it: where they would be)
    const hidden = !onPage(id);
    const where = (x: number) => onPage(x) ?? (hidden ? this.host.hiddenAt(x) : null);
    const placed = where(id);
    const size = f.layout().sizes.get(id) ?? (placed ? { w: placed.w, h: placed.h } : null);
    if (!size) return;
    // the section the figure is in decides the margins (Word's Position is inside them)
    const page = (placed ? f.layout().pages[placed.page]?.setup : undefined) ?? f.t.page;
    // a group goes there as one: the box round its figures on this page at the place, each where it was in it
    const others = groupOf(f.t, id).filter((x) => x !== id);
    const boxes = (placed ? [id, ...others] : [id]).flatMap((x) => {
      const at = where(x);
      if (!at || !placed) return [];
      const [l, t, r, b] = lookExtent(lookOf(f.t.objects[x]));
      // (one on another page than the figure picked: at its place there, on that figure's page, where it goes with it)
      const pages = f.layout().pages, own = pages[at.page], to = pages[placed.page];
      if (at.page !== placed.page && (!own || !to)) return [];
      const dx = at.page === placed.page ? 0 : to.x - own.x, dy = at.page === placed.page ? 0 : to.top - own.top;
      return [{ id: x, x1: at.x - l + dx, y1: at.y - t + dy, x2: at.x + at.w + r + dx, y2: at.y + at.h + b + dy }];
    });
    const one = boxes.length < 2;
    const x1 = Math.min(...boxes.map((b) => b.x1)), y1 = Math.min(...boxes.map((b) => b.y1));
    const whole = one ? size : { w: Math.max(...boxes.map((b) => b.x2)) - x1, h: Math.max(...boxes.map((b) => b.y2)) - y1 };
    const fl = positioned(floatOf(o), p, whole, page, one ? lookExtent(lookOf(o)) : undefined);
    const from = { x: fl.x, y: fl.y };
    if (!one) { fl.x += boxes[0].x1 - x1; fl.y += boxes[0].y1 - y1; }
    const moved = withFloat(o, fl);
    const away: { id: number; x: number; y: number }[] = [];
    const rest = others.map((x): [number, Partial<Float>] => {
      const b = boxes.find((q) => q.id === x);
      // (one that comes from another page stays as it is until it goes there: keepOnPage puts it at its place)
      if (b && where(x)?.page !== placed?.page) { away.push({ id: x, x: page.left + from.x + b.x1 - x1, y: page.top + from.y + b.y1 - y1 }); return [x, {}]; }
      if (b) return [x, { x: from.x + b.x1 - x1, y: from.y + b.y1 - y1, xFrom: 'margin', yFrom: 'margin' }];
      // (one not shown on this page, hidden for one: moved as far as the figure picked)
      const g = floatOf(f.t.objects[x])!;
      const s = f.layout().sizes.get(x)?.w ?? 0;
      const [l, , r] = lookExtent(lookOf(f.t.objects[x]));
      const pg = placed ? f.layout().pages[placed.page] : undefined;
      if (!boxes.length || !pg) return [x, {}];
      return [x, { x: unaligned(g, s + l + r, page).x + pg.x + page.left + fl.x - boxes[0].x1, y: g.y + pg.top + page.top + fl.y - boxes[0].y1 }];
    });
    if (!this.update(withFloats({ ...f.t, objects: { ...f.t.objects, [id]: moved } }, rest), 'Position')) return;
    // (in a line on a later page than its paragraph starts on: that page's place, not the one before's)
    if (placed) this.host.keepOnPage(placed.page, [id, ...others], away);
    // (a picture hidden in Word, shown here while in the line: hidden once it floats, as in Word)
    if (floatOf(moved)?.hidden && !floatOf(o)) this.host.flash('This figure is hidden in Word. Show it in the Selection Pane.');
  }

  /** Rotate: a quarter right or left, flipped, or by any angle (a picture, or a drawing as a whole: an icon, a shape, a structure). */
  rotateMenu(x: number, y: number): void {
    const id = this.onRibbon();
    const o = id !== null ? this.host.file()?.t.objects[id] : undefined;
    if (id === null || (o?.kind !== 'picture' && o?.kind !== 'drawing')) { this.host.flash('Click a picture, icon, shape or structure first.'); return; }
    popupMenu(x, y, [
      ['Rotate Right 90°', () => this.turn(id, 'right')],
      ['Rotate Left 90°', () => this.turn(id, 'left')],
      ['Flip Vertical', () => this.turn(id, 'flipV')],
      ['Flip Horizontal', () => this.turn(id, 'flipH')],
      null,
      ['More Rotation Options…', () => void this.turnBy(id)],
    ]);
  }

  private turn(id: number, how: Turn | number): void {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || (o?.kind !== 'picture' && o?.kind !== 'drawing')) return;
    this.update({ ...f.t, objects: { ...f.t.objects, [id]: turned(o, how) } }, 'Rotate');
  }

  private async turnBy(id: number): Promise<void> {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (o?.kind !== 'picture' && o?.kind !== 'drawing') return;
    const got = await ask('Rotation', [{ name: 'deg', label: 'Rotation (degrees, clockwise)', value: String(o.rot ?? 0), type: 'number' }], { ok: 'Rotate' });
    const deg = Number(got?.deg);
    // (another document shown while the window was open: its figure with the same number is not turned)
    if (got && Number.isFinite(deg) && this.host.file() === f) this.turn(id, deg);
  }

  /** Bring Forward or Send Backward (and to the front or back), for a floating figure. */
  orderMenu(x: number, y: number, forward: boolean): void {
    const id = this.target();
    if (id === null) return;
    if (!floatOf(this.host.file()?.t.objects[id])) { this.host.flash('A figure in line with the text has no order: choose a Wrap Text other than In Line first.'); return; }
    popupMenu(x, y, forward
      ? [['Bring Forward', () => this.restack(id, 'forward')], ['Bring to Front', () => this.restack(id, 'front')]]
      : [['Send Backward', () => this.restack(id, 'backward')], ['Send to Back', () => this.restack(id, 'back')]]);
  }

  restack(id: number, how: Restack): void {
    const f = this.host.file();
    if (!f) return;
    // a group moves up and down the stack together
    const t = restackedGroup(f.t, groupOf(f.t, id), how);
    this.update(t, how === 'forward' || how === 'front' ? 'Bring Forward' : 'Send Backward');
  }

  /** Group: the figures picked in the Selection Pane together (they move together); or ungroup the picked one's group. */
  groupMenu(x: number, y: number, near?: HTMLElement | null): void {
    const f = this.host.file();
    if (!f) return;
    const id = this.onRibbon();
    const inGroup = id !== null && floatOf(f.t.objects[id])?.group !== undefined;
    popupMenu(x, y, [
      ['Group', () => this.group(near), this.chosenNow().size >= 2 || !this.pane?.open],
      ['Ungroup', () => { if (id !== null) this.update(ungrouped(f.t, id), 'Ungroup'); }, inGroup],
    ]);
  }

  private group(near?: HTMLElement | null): void {
    const f = this.host.file();
    if (!f) return;
    const ids = [...this.chosenNow()].filter((id) => floatOf(f.t.objects[id]));
    if (ids.length < 2) {
      this.selectionPane(near);
      this.host.flash('Select two or more figures in the Selection Pane (Ctrl+click), then Group.', 6000);
      return;
    }
    if (!this.update(grouped(f.t, ids), 'Group')) return;
    this.host.flash(`Grouped ${ids.length} figures: they move together. Ungroup to move them one by one.`);
  }

  // ---------------------------------------------------------------- the Selection Pane

  /** The Selection Pane: every floating figure from front to back, to pick, rename, hide, reorder or group. */
  selectionPane(near?: HTMLElement | null): void {
    if (!this.pane) {
      this.pane = new FloatBox('Selection', () => {}, () => this.chosen.clear());
      this.pane.el.classList.add('doc-sel-pane');
      addInfo(this.pane.el.querySelector('.fb-title'), 'The figures that float on the pages, front first. Structures, pictures and text boxes show here once their Wrap Text is other than In Line with Text.');
      this.pane.el.querySelector<HTMLElement>('.fb-pin')?.style.setProperty('display', 'none');
    }
    this.pane.show(shown(near));
    this.refresh();
  }

  /** Another kind of tab is showing: the pane's figures aren't in it. */
  closePane(): void {
    this.pane?.close();
  }

  get paneOpen(): boolean {
    return !!this.pane?.open;
  }

  /** Show the pane's list again (after any change to the document). */
  refresh(): void {
    const pane = this.pane;
    const f = this.host.file();
    if (!pane?.open) return;
    const body = pane.body;
    body.replaceChildren();
    if (!f) return;
    const t = f.t;
    // (another figure picked on the page: that one, no longer the one picked here)
    const picked = this.host.picked();
    if (this.chosenNow().size === 1 && picked !== null && picked !== this.lastPicked && !this.chosen.has(picked)) this.chosen.clear();
    this.lastPicked = picked;
    const all = new Set(floatingIds(t));
    for (const id of [...this.chosen]) if (!all.has(id)) this.chosen.delete(id);
    const tools = document.createElement('div');
    tools.className = 'sel-tools';
    const tool = (label: string, title: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', fn);
      tools.append(b);
    };
    const ids = [...this.chosen];
    tool('Show All', 'Show every figure hidden here', () => this.update(withFloats(t, [...all].map((id) => [id, { hidden: undefined }])), 'Show All'));
    tool('Hide All', 'Hide every floating figure from the pages (they stay in the document)', () => this.update(withFloats(t, [...all].map((id) => [id, { hidden: true }])), 'Hide All'));
    tool('▲', 'Bring Forward', () => { const id = this.toMove(); if (id !== null && all.has(id)) this.restack(id, 'forward'); });
    tool('▼', 'Send Backward', () => { const id = this.toMove(); if (id !== null && all.has(id)) this.restack(id, 'backward'); });
    tool('Group', 'Group the figures selected here (Ctrl+click selects more): they move together', () => this.group());
    body.append(tools);
    const list = document.createElement('div');
    list.className = 'sel-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-multiselectable', 'true');
    // front first, as Word lists them
    const order = stackOrder(t).reverse();
    if (!order.length) {
      const none = document.createElement('p');
      none.className = 'sel-none';
      none.textContent = 'No floating figures.';
      list.append(none);
    }
    for (const id of order) {
      const fl = floatOf(t.objects[id])!;
      const row = document.createElement('div');
      row.className = 'sel-row';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(this.chosen.has(id) || id === picked));
      if (fl.group !== undefined) row.classList.add('grouped');
      const name = document.createElement('span');
      name.className = 'sel-name';
      name.textContent = (fl.group !== undefined ? `Group ${fl.group} · ` : '') + objectName(t, id);
      name.title = 'Click to select (Ctrl+click to select more); double-click to rename';
      name.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) { if (this.chosen.has(id)) this.chosen.delete(id); else this.chosen.add(id); }
        else { this.chosen = new Set([id]); if (fl.hidden) this.host.unpick(); else this.host.pick(id); }
        this.refresh();
      });
      name.addEventListener('dblclick', () => void this.rename(id));
      const eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'sel-eye';
      eye.textContent = fl.hidden ? '—' : '👁';
      eye.title = fl.hidden ? 'Hidden: click to show it on its page' : 'Click to hide it from its page (it stays in the document)';
      eye.setAttribute('aria-pressed', String(!fl.hidden));
      eye.addEventListener('click', () => this.update(withFloats(t, groupOf(t, id).map((m) => [m, { hidden: fl.hidden ? undefined : true }])), fl.hidden ? 'Show' : 'Hide'));
      row.append(name, eye);
      list.append(row);
    }
    body.append(list);
    if (ids.length >= 2) {
      const note = document.createElement('p');
      note.className = 'sel-none';
      note.textContent = `${ids.length} selected.`;
      body.append(note);
    }
  }

  private async rename(id: number): Promise<void> {
    const f = this.host.file();
    if (!f || !floatOf(f.t.objects[id])) return;
    const got = await ask('Rename', [{ name: 'name', label: 'Name', value: objectName(f.t, id) }], { ok: 'Rename' });
    // (another document shown, or the figure gone or put in line, while the window was open: nothing to rename)
    if (!got || this.host.file() !== f || !floatOf(f.t.objects[id])) return;
    const name = got.name.trim();
    const own = name && name !== objectName({ objects: { [id]: { ...f.t.objects[id], float: { ...floatOf(f.t.objects[id])!, name: undefined } } as DocObject } }, id) ? name : undefined;
    this.update(withFloats(f.t, [[id, { name: own } as Partial<Float>]]), 'Rename');
  }
}
