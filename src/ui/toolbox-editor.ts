// Customize Toolboxes (View > Toolboxes): every tool and command down the left, with its icon,
// and the toolbox picked at the right laid out on its grid, cell by cell, as it shows on screen,
// its icons jiggling as on a phone's home screen being rearranged. The grid's size is chosen
// (typed, or from a few presets); cells can be left empty to keep groups apart, and a thin line
// put between two rows. Drag icons from cell to cell (two swap), drag tools and commands in from
// the left, and drag them out (or click their ✕) to take them away. A fly-out palette opens like
// a folder to lay out its own grid of tools, and a tool dropped on one goes inside. Toolboxes are
// made, renamed, deleted and put in order here too. Every change shows at once in the toolbox
// itself, and Undo takes changes back one at a time.

import { dragPress } from './drag-press';
import {
  boxGrid, boxIds, boxTitle, isEditable, isOwnBox, KEEP, MAIN_COLS, overflowOf, withBoxesRestored, withBoxMoved, withBoxShown, withFlyGrid,
  withGrid, withItemsReset, withNewBox, withoutBox, withOverflow, withTitle, type Overflow, type Pickable, type ToolboxState, isOwnFlyout, withFlyoutTitle, withNewFlyout, withoutFlyout, MAX_OWN_FLYOUTS, ownFlyoutRoom,
} from './toolboxes';
import { added, cutOff, emptied, emptyGrid, GRID_PRESETS, gridItems, MAX_COLS, MAX_ROWS, placed, resized, withLine, type Grid } from './toolbox-grid';
import { inside } from './tile-drag';
import { choose } from './keep-ui';
import { addInfo } from './info-tip';

export interface ToolboxEditorHooks {
  get(): ToolboxState;
  /** Use these toolboxes now (shown, and kept in the settings). */
  set(s: ToolboxState): void;
  /** Everything that can go in a toolbox, in groups, for the list on the left. */
  catalogue(): { name: string; items: Pickable[] }[];
  /** A button's name and icon. */
  describe(key: string): Pickable;
  /** A toolbox's name as the app gives it. */
  title(id: string): string;
  /** What is in one of the app's toolboxes as it comes. */
  given(id: string): readonly string[];
  /** A fly-out palette's name; null when its tools can't be changed. A fly-out of your own is here too. */
  palette(name: string): { title: string } | null;
  /** A fly-out's tools on their grid now (tool names). */
  flyGrid(name: string): Grid;
  /** Where a new toolbox of your own floats. */
  newPlace(): { x: number; y: number };
}

export class ToolboxEditor {
  private d: HTMLDialogElement | null = null;
  private box = 'custom';
  /** A fly-out opened like a folder (its palette's name), or none. */
  private folder: string | null = null;
  private undo: ToolboxState[] = [];
  private filter = '';
  /** Groups of the list folded shut (the long template lists start shut). */
  private shut = new Set<string>();
  private shutSet = false;
  /** The list on the left, read once each time the window opens. */
  private cat: { name: string; items: Pickable[] }[] = [];
  /** Ends the drag under way with nothing changed. */
  private endDrag: (() => void) | null = null;
  /** What the list was last drawn from. */
  private listShows = '';
  private els!: {
    list: HTMLElement; board: HTMLElement; size: HTMLElement; cols: HTMLInputElement; rows: HTMLInputElement; preset: HTMLSelectElement;
    overflow: HTMLSelectElement; fit: HTMLElement; pick: HTMLSelectElement; name: HTMLInputElement; shown: HTMLInputElement;
    del: HTMLButtonElement; up: HTMLButtonElement; down: HTMLButtonElement; crumb: HTMLElement; note: HTMLElement;
    say: HTMLElement; undo: HTMLButtonElement; reset: HTMLButtonElement; restore: HTMLButtonElement; jiggle: HTMLInputElement;
  };

  constructor(private hooks: ToolboxEditorHooks) {}

  /** Open the window at a toolbox (Custom Toolbox unless one is named). */
  open(id?: string): void {
    const st = this.hooks.get();
    if (id && boxIds(st).includes(id)) this.box = id;
    else if (!boxIds(st).includes(this.box)) this.box = 'custom';
    this.folder = null;
    this.undo = [];
    if (!this.d) this.build();
    this.cat = this.hooks.catalogue();
    this.listShows = '';
    if (!this.shutSet) {
      for (const g of this.cat) if (g.items.length > 40) this.shut.add(g.name);
      this.shutSet = true;
    }
    this.draw();
    this.say('');
    if (!this.d!.open) this.d!.showModal();
  }

  // ------------------------------------------------------------ the window

  private build(): void {
    const d = document.createElement('dialog');
    d.className = 'toolbox-dialog tbe';
    d.setAttribute('aria-label', 'Customize Toolboxes');
    d.tabIndex = -1; // (it can take the keyboard itself: keepFocus)
    // (every change is kept as it is made: a click outside closes it with nothing to discard)
    d.dataset.outsideClick = 'cancel';
    d.innerHTML = `
      <h2>Customize Toolboxes</h2>
      <div class="tbe-cols">
        <div class="tbe-all">
          <input type="search" placeholder="Find a tool or command" aria-label="Find a tool or command" />
          <div class="tbe-list" role="listbox" aria-label="Tools and commands: drag one into a cell of the toolbox, or press Enter to put it in the first empty cell"></div>
        </div>
        <div class="tbe-side">
          <div class="tbe-pick">
            <select aria-label="Toolbox to change"></select>
            <button type="button" data-act="new" title="A new custom toolbox, empty, to drag tools and commands into">New</button>
            <button type="button" data-act="up" title="Move this toolbox up the list (the View menu, and its place in a dock)" aria-label="Move up the list">↑</button>
            <button type="button" data-act="down" title="Move this toolbox down the list" aria-label="Move down the list">↓</button>
            <button type="button" data-act="delete" title="Delete this toolbox (Undo brings it back)">Delete</button>
          </div>
          <div class="tbe-name">
            <label>Name <input type="text" maxlength="60" /></label>
            <label class="check"><input type="checkbox" data-act="shown" /> Shown</label>
            <button type="button" data-act="newfly" title="A new custom fly-out in this toolbox: one button that opens a set of tools and commands. To turn a button into a fly-out, point at it and click the corner mark (or press F on it)">New Fly-out</button>
          </div>
          <div class="tbe-crumb" hidden></div>
          <div class="tbe-size">
            <label title="Columns across the grid">Grid <input type="number" data-act="cols" min="1" max="${MAX_COLS}" aria-label="Columns" /></label>
            <span aria-hidden="true">×</span>
            <input type="number" data-act="rows" min="1" max="${MAX_ROWS}" aria-label="Rows" title="Rows down the grid" />
            <select data-act="preset" aria-label="Grid size presets">
              <option value="">Presets…</option>
              ${GRID_PRESETS.map((p) => `<option value="${p.cols}x${p.rows}">${p.label}</option>`).join('')}
            </select>
            <label class="tbe-fit" title="When the window is too short (or narrow) for the whole grid">If there isn't room
              <select data-act="overflow">
                <option value="scroll">Scroll</option>
                <option value="wrap">Wrap into more columns</option>
              </select>
            </label>
          </div>
          <div class="tbe-board" role="grid"></div>
          <p class="tbe-note muted" hidden></p>
          <p class="tbe-say muted" aria-live="polite"></p>
        </div>
      </div>
      <div class="hk-foot tbe-foot">
        <button type="button" data-act="undo" title="Undo the last change (Ctrl+Z)">Undo</button>
        <button type="button" data-act="reset">Reset This Toolbox</button>
        <button type="button" data-act="restore" title="Bring back the toolboxes that come with the app that were deleted, with their own names">Restore Deleted Toolboxes</button>
        <label class="check" title="Off: the icons keep still. They always keep still when Windows (or your system) is set to show fewer animations."><input type="checkbox" data-act="jiggle" /> Jiggle icons</label>
        <span class="tbe-gap"></span>
        <button type="button" class="primary" data-act="done">Done</button>
      </div>`;
    const q = <T extends HTMLElement>(sel: string) => d.querySelector<T>(sel)!;
    addInfo(q('[data-act=shown]').closest('label'), 'A hidden toolbox stays hidden while you customize it. Check Shown to display it.');
    this.els = {
      list: q('.tbe-list'), board: q('.tbe-board'), size: q('.tbe-size'), cols: q('[data-act=cols]'), rows: q('[data-act=rows]'),
      preset: q('[data-act=preset]'), overflow: q('[data-act=overflow]'), fit: q('.tbe-fit'), pick: q('.tbe-pick select'),
      name: q('.tbe-name input[type=text]'), shown: q('[data-act=shown]'), del: q('[data-act=delete]'), up: q('[data-act=up]'),
      down: q('[data-act=down]'), crumb: q('.tbe-crumb'), note: q('.tbe-note'), say: q('.tbe-say'), undo: q('[data-act=undo]'),
      reset: q('[data-act=reset]'), restore: q('[data-act=restore]'), jiggle: q('[data-act=jiggle]'),
    };
    const search = q<HTMLInputElement>('input[type=search]');
    search.addEventListener('input', () => { this.filter = search.value; this.drawList(); });
    // keys stay in the window (Escape still closes it)
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return;
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !(e.target as Element).matches('input[type=text], input[type=search], input[type=number]')) { e.preventDefault(); this.takeBack(); }
    });
    d.addEventListener('close', () => { this.endDrag?.(); this.folder = null; });
    this.els.pick.addEventListener('change', () => { this.endDrag?.(); this.box = this.els.pick.value; this.folder = null; this.draw(); this.say(''); });
    this.els.name.addEventListener('change', () => this.change((s) => withTitle(s, this.box, this.els.name.value), true));
    this.els.shown.addEventListener('change', () => this.change((s) => withBoxShown(s, this.box, this.els.shown.checked)));
    q('[data-act=new]').addEventListener('click', () => this.newBox());
    q('[data-act=newfly]').addEventListener('click', () => this.newFlyout(null));
    this.els.up.addEventListener('click', () => this.change((s) => withBoxMoved(s, this.box, -1)));
    this.els.down.addEventListener('click', () => this.change((s) => withBoxMoved(s, this.box, 1)));
    this.els.del.addEventListener('click', () => this.deleteBox());
    this.els.undo.addEventListener('click', () => this.takeBack());
    this.els.reset.addEventListener('click', () => this.reset());
    this.els.restore.addEventListener('click', () => { this.change(withBoxesRestored); this.say('The toolboxes that come with the app are back in View ▸ Toolboxes, with their own names.'); });
    this.els.jiggle.addEventListener('change', () => this.change((s) => ({ ...s, jiggle: this.els.jiggle.checked ? undefined : false })));
    this.els.cols.addEventListener('change', () => void this.resize(Number(this.els.cols.value), this.grid().rows));
    this.els.rows.addEventListener('change', () => void this.resize(this.grid().cols, Number(this.els.rows.value)));
    // a press on a cell's × or fly-out mark takes the focus from a grid size just typed, which draws the
    // board again under the mouse: the button is gone before its click, so what it does is done as the mouse comes up
    // (by its button, which may be in another cell of the new grid)
    let pressed: { b: HTMLElement; cell: string; x: number; y: number } | null = null;
    d.addEventListener('mousedown', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.tbe-x, .tbe-mk, .tbe-rule');
      const cell = b && (this.grid().cells[Number(b.closest<HTMLElement>('.tbe-cell')?.dataset.i)] ?? '');
      pressed = b && (cell || b.dataset.r) && e.button === 0 ? { b, cell: cell ?? '', x: e.clientX, y: e.clientY } : null;
    }, true);
    d.addEventListener('mouseup', (e) => {
      const p = pressed;
      pressed = null;
      if (!p || p.b.isConnected || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;
      // (a line between rows: that of the same rows, where the new grid has them)
      if (p.b.dataset.r) { this.els.board.querySelector<HTMLElement>(`.tbe-rule[data-r="${Number(p.b.dataset.r)}"]`)?.click(); return; }
      const i = this.grid().cells.indexOf(p.cell);
      if (i < 0) return;
      if (p.b.classList.contains('tbe-x')) this.remove(i);
      else this.newFlyout(i);
    }, true);
    this.els.preset.addEventListener('change', () => {
      const [c, r] = this.els.preset.value.split('x').map(Number);
      this.els.preset.value = '';
      if (c && r) void this.resize(c, r);
    });
    this.els.overflow.addEventListener('change', () => this.change((s) => withOverflow(s, this.box, this.els.overflow.value as Overflow)));
    q('[data-act=done]').addEventListener('click', () => d.close());
    document.body.append(d);
    this.d = d;
  }

  private say(text: string): void {
    this.els.say.textContent = text;
  }

  /**
   * Make a change (kept for Undo), show it everywhere, and draw the window again. A `rename` changes
   * only the names shown: it is made as the press on the next button takes the focus from the name
   * box, and a button drawn again before the mouse comes up would lose its click.
   */
  private change(f: (s: ToolboxState) => ToolboxState, rename = false): void {
    const before = this.hooks.get();
    const next = f(before);
    if (next === before) return;
    this.undo.push(before);
    if (this.undo.length > 100) this.undo.shift();
    this.hooks.set(next);
    if (rename) this.drawBar();
    else this.draw();
  }

  private takeBack(): void {
    const s = this.undo.pop();
    if (!s) return;
    this.hooks.set(s);
    if (!boxIds(s).includes(this.box)) this.box = 'custom';
    if (this.folder && !this.hooks.palette(this.folder)) this.folder = null;
    this.draw();
    this.say('Took back the last change.');
  }

  private newBox(): void {
    const st = this.hooks.get();
    let n = 1;
    const names = new Set(boxIds(st).map((id) => boxTitle(st, id, this.hooks.title(id))));
    while (names.has(`Toolbox ${n}`)) n++;
    const made = withNewBox(st, `Toolbox ${n}`, this.hooks.newPlace());
    this.undo.push(st);
    this.hooks.set(made.state);
    this.box = made.id;
    this.folder = null;
    this.draw();
    this.say('A new toolbox, floating over the drawing: name it, choose its grid size, then drag tools and commands into its cells from the left.');
    this.els.name.focus();
    this.els.name.select();
  }

  private deleteBox(): void {
    const st = this.hooks.get();
    const name = boxTitle(st, this.box, this.hooks.title(this.box));
    if (KEEP.includes(this.box)) return;
    // (the toolbox deleted, not the one shown after it: only the app's own can be restored)
    const own = isOwnBox(this.box);
    this.change((s) => withoutBox(s, this.box));
    this.box = 'custom' === this.box || !boxIds(this.hooks.get()).includes('custom') ? 'main' : 'custom';
    this.folder = null;
    this.draw();
    this.say(`Deleted ${name}. Undo brings it back${own ? '' : ', and so does Restore Deleted Toolboxes for the app’s own'}.`);
  }

  private reset(): void {
    if (this.folder) {
      const name = this.folder;
      // (a fly-out of your own comes with no tools: it is emptied, as a toolbox of your own is)
      if (isOwnFlyout(name)) {
        const g = this.grid();
        this.setGrid({ cols: g.cols, rows: g.rows, cells: g.cells.map(() => null) });
        this.say('Emptied the fly-out (its grid keeps its size).');
        return;
      }
      this.change((s) => withFlyGrid(s, name, null));
      this.say('The fly-out has its own tools again, laid out as they come.');
      return;
    }
    const st = this.hooks.get();
    if (isOwnBox(this.box)) { const g = this.grid(); this.setGrid({ cols: g.cols, rows: g.rows, cells: g.cells.map(() => null) }); }
    else this.change((s) => withItemsReset(s, this.box, this.hooks.given(this.box)));
    this.say(isOwnBox(this.box) ? 'Emptied the toolbox (its grid keeps its size).' : `${boxTitle(st, this.box, this.hooks.title(this.box))} has what it comes with again, laid out as it comes.`);
  }

  // ------------------------------------------------------------ the grid being changed

  /** The most columns the grid showing can have: the drawing tools are held to two (they scroll when the window is short). */
  private maxCols(): number {
    return !this.folder && this.box === 'main' ? MAIN_COLS : MAX_COLS;
  }

  /** The grid showing now: the toolbox's, or the open fly-out's (its cells tool names). */
  private grid(): Grid {
    if (this.folder) return this.hooks.flyGrid(this.folder);
    return boxGrid(this.hooks.get(), this.box, this.hooks.given(this.box));
  }

  /** A cell's button as a key ("tool:…" in a fly-out). */
  private keyOf(cell: string): string {
    return this.folder ? (cell.startsWith('cmd:') ? cell : `tool:${cell}`) : cell;
  }

  /** What goes in a cell for a key (a fly-out's cells hold tool names). */
  private cellOf(key: string): string {
    return this.folder ? (key.startsWith('tool:') ? key.slice(5) : key) : key;
  }

  /** The keys in the grid now. */
  private keys(): string[] {
    return gridItems(this.grid()).map((c) => this.keyOf(c));
  }

  private setGrid(g: Grid): void {
    const folder = this.folder;
    if (folder) this.change((s) => withFlyGrid(s, folder, g));
    else this.change((s) => withGrid(s, this.box, g));
  }

  /**
   * A new size for the grid: the buttons stay in their cells (those past the new edges move into
   * empty ones), and it asks first before any are taken out. Nothing changes until it is answered
   * (laptop bench: window.confirm did not hold the change back in the desktop app, so Cancel
   * kept it).
   */
  private async resize(cols: number, rows: number): Promise<void> {
    const g = this.grid();
    const folder = this.folder, box = this.box;
    cols = Math.max(1, Math.min(this.maxCols(), Math.round(cols) || g.cols));
    rows = Math.max(1, Math.min(MAX_ROWS, Math.round(rows) || g.rows));
    if (cols === g.cols && rows === g.rows) { this.draw(); return; }
    const lost = cutOff(g, cols, rows);
    if (lost.length) {
      this.draw();
      const names = lost.map((k) => this.hooks.describe(this.keyOf(k)).label);
      const list = names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ');
      const one = lost.length === 1;
      const answer = await choose(`Make it ${cols} × ${rows}?`,
        `A ${cols} × ${rows} grid has ${cols * rows} cells, too few for ${one ? 'this button' : `these ${lost.length} buttons`}: ${list}.\n\nMake it ${cols} × ${rows} anyway, taking ${one ? 'it' : 'them'} out? (Undo brings ${one ? 'it' : 'them'} back.)`,
        [`Take ${one ? 'It' : 'Them'} Out`, 'Cancel'], 1);
      // the grid changed, or another toolbox was picked, while the question was up (what is in it is compared:
      // a grid not stored yet is made afresh by every call, so the object itself is never the same)
      if (answer !== 0 || this.folder !== folder || this.box !== box || gridKey(this.grid()) !== gridKey(g)) { this.draw(); return; }
    }
    this.setGrid(resized(g, cols, rows));
    this.say(`The grid is ${cols} × ${rows} now${lost.length ? `; took out ${lost.length}` : ''}.`);
  }

  private draw(): void {
    this.keepFocus(() => {
      this.drawBar();
      this.drawBoard();
      this.drawList();
    });
  }

  /**
   * Draw part of the window again without losing the keyboard's place: what had the focus is found
   * again among what was drawn, or else the window itself takes it. (Left on the page, the next key
   * would not reach this window at all, and Ctrl+Z here takes back its last change. Not the toolbox
   * list: a letter pressed there goes to another toolbox.)
   */
  private keepFocus(redraw: () => void): void {
    const d = this.d!;
    const had = document.activeElement;
    const kinds: [string, string][] = [['.tbe-cell', 'i'], ['.tbe-rule', 'r'], ['.tbe-row', 'key'], ['.tbe-group', 'group']];
    const was = had && d.contains(had) ? kinds.map(([sel, name]) => ({ sel, name, value: had.closest<HTMLElement>(sel)?.dataset[name] })).find((k) => k.value !== undefined) : undefined;
    redraw();
    const now = document.activeElement;
    if (!d.open || (now && now !== document.body && !(d.contains(now) && (now.matches(':disabled') || now.closest('[hidden]'))))) return;
    const again = was && [...d.querySelectorAll<HTMLElement>(was.sel)].find((el) => el.dataset[was.name] === was.value && !el.matches(':disabled'));
    if (again && was.sel === '.tbe-cell') this.focusCell(Number(was.value));
    else (again ?? d).focus({ preventScroll: true });
  }

  /** The toolbox's name, the buttons over and under the grid, and the open fly-out's bar. */
  private drawBar(): void {
    const st = this.hooks.get();
    const ids = boxIds(st);
    const { pick, name, shown, del, up, down, undo, reset, restore, jiggle } = this.els;
    pick.replaceChildren(...ids.map((id) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = boxTitle(st, id, this.hooks.title(id)) + (st.places[id]?.shown ? '' : ' (hidden)');
      return o;
    }));
    pick.value = this.box;
    name.value = boxTitle(st, this.box, this.hooks.title(this.box));
    shown.checked = !!st.places[this.box]?.shown;
    // the side panel always shows
    shown.disabled = this.box === 'details';
    del.disabled = KEEP.includes(this.box);
    del.title = del.disabled ? 'This toolbox can’t be deleted (it can be hidden: clear Shown)' : 'Delete this toolbox (Undo brings it back)';
    up.disabled = ids[0] === this.box;
    down.disabled = ids[ids.length - 1] === this.box;
    undo.disabled = !this.undo.length;
    restore.hidden = !st.removed?.length && !Object.keys(st.titles ?? {}).length;
    jiggle.checked = st.jiggle !== false;
    const editable = isEditable(this.box);
    reset.hidden = !editable;
    this.d!.querySelector<HTMLElement>('[data-act=newfly]')!.hidden = !!this.folder;
    reset.textContent = this.folder ? (isOwnFlyout(this.folder) ? 'Empty This Fly-out' : 'Reset This Fly-out') : isOwnBox(this.box) ? 'Empty This Toolbox' : 'Reset This Toolbox';
    this.d!.classList.toggle('still', st.jiggle === false);
    this.drawCrumb();
  }

  private drawCrumb(): void {
    const { crumb } = this.els;
    crumb.hidden = !this.folder;
    const backTo = `‹ ${boxTitle(this.hooks.get(), this.box, this.hooks.title(this.box))}`;
    const flyTitle = this.folder ? this.hooks.palette(this.folder)?.title ?? '' : '';
    // the same fly-out's bar is kept, and only its names written again (a press may be on one of its buttons: see change())
    if (this.folder && crumb.dataset.folder === this.folder && crumb.firstElementChild) {
      crumb.firstElementChild.textContent = backTo;
      const name = crumb.querySelector('input');
      if (name) name.value = flyTitle;
      return;
    }
    crumb.replaceChildren();
    crumb.dataset.folder = this.folder ?? '';
    if (!this.folder) return;
    const folderNow = this.folder;
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = backTo;
    back.title = 'Back to the toolbox';
    back.addEventListener('click', () => { this.folder = null; this.draw(); this.focusKey(`pal:${folderNow}`); });
    const t = document.createElement('span');
    t.textContent = `${flyTitle} fly-out, as it opens: drag its tools from cell to cell, in from the left, or out to remove them`;
    crumb.append(back, t);
    // a fly-out of your own: its name, and Delete
    if (isOwnFlyout(this.folder)) {
      const folder = this.folder;
      const name = document.createElement('input');
      name.type = 'text';
      name.maxLength = 60;
      name.value = flyTitle;
      name.setAttribute('aria-label', 'Fly-out name');
      name.title = 'The fly-out’s name (in its tooltip)';
      name.addEventListener('change', () => this.change((s) => withFlyoutTitle(s, folder, name.value), true));
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Delete Fly-out';
      del.title = 'Delete this fly-out from every toolbox (Undo brings it back)';
      del.addEventListener('click', () => { this.folder = null; this.change((s) => withoutFlyout(s, folder)); this.say('Deleted the fly-out.'); });
      crumb.replaceChildren(back, name, del);
    }
  }

  // ------------------------------------------------------------ the toolbox, cell by cell

  private drawBoard(): void {
    const { board, note, size, cols, rows, overflow, fit } = this.els;
    board.replaceChildren();
    const editable = isEditable(this.box);
    board.hidden = size.hidden = !editable;
    note.hidden = editable;
    if (!editable) {
      note.textContent = this.box === 'details'
        ? 'The side panel shows the Style, Warnings and Analysis boxes (Format in documents, Cell in sheets). You can rename it, and move it in the list.'
        : 'The app lays this toolbox out itself. You can rename it, show or hide it, move it in the list, or delete it. To choose custom buttons, make a New toolbox.';
      return;
    }
    const g = this.grid();
    cols.value = String(g.cols);
    cols.max = String(this.maxCols());
    rows.value = String(g.rows);
    for (const o of this.els.preset.options) o.disabled = !!o.value && Number(o.value.split('x')[0]) > this.maxCols();
    // (the drawing tools always scroll)
    fit.hidden = !!this.folder || this.box === 'main';
    overflow.value = overflowOf(this.hooks.get(), this.box);
    // a gutter down the left for the lines between rows (not in a fly-out), then the cells
    const gutter = !this.folder;
    board.classList.toggle('lines', gutter);
    board.style.gridTemplateColumns = `${gutter ? '14px ' : ''}repeat(${g.cols}, minmax(38px, auto))`;
    const lines = new Set(g.lines ?? []);
    for (let r = 0; r < g.rows; r++) {
      if (gutter) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tbe-rule' + (lines.has(r) ? ' on' : '');
        b.dataset.r = String(r);
        b.disabled = r === 0;
        if (r) {
          b.title = lines.has(r) ? 'Remove the line above this row' : 'Put a thin line above this row, to set a group apart';
          b.setAttribute('aria-label', b.title);
          b.setAttribute('aria-pressed', String(lines.has(r)));
          b.addEventListener('click', () => this.setGrid(withLine(this.grid(), r, !lines.has(r))));
        } else b.setAttribute('aria-hidden', 'true');
        board.append(b);
      }
      for (let c = 0; c < g.cols; c++) board.append(this.cell(g, r * g.cols + c, lines.has(r)));
    }
    if (!gridItems(g).length) this.say(this.folder ? 'Nothing in this fly-out: it won’t show. Drag tools in from the left.' : 'Empty: drag tools and commands into its cells from the left.');
  }

  private cell(g: Grid, i: number, lineAbove: boolean): HTMLElement {
    const k = g.cells[i];
    const cell = document.createElement('div');
    cell.className = 'tbe-cell' + (k ? '' : ' empty') + (lineAbove ? ' line-above' : '');
    cell.dataset.i = String(i);
    cell.setAttribute('role', 'gridcell');
    cell.tabIndex = i === 0 ? 0 : -1;
    const r = Math.floor(i / g.cols) + 1, c = (i % g.cols) + 1;
    if (!k) {
      cell.title = `Empty cell (row ${r}, column ${c}): drag a tool or command here`;
      cell.setAttribute('aria-label', `Empty, row ${r}, column ${c}`);
    } else {
      const key = this.keyOf(k);
      const it = this.hooks.describe(key);
      const single = !this.folder && (key.startsWith('tool:') || key.startsWith('cmd:'));
      cell.title = `${it.label}. Drag to another cell to swap, or out to remove${key.startsWith('pal:') ? '; click to lay out its tools' : ''}. Ctrl+arrow keys move it; Delete removes it${single ? '; F turns it into a fly-out' : ''}.`;
      cell.setAttribute('aria-label', `${it.label}, row ${r}, column ${c}`);
      const t = document.createElement('div');
      t.className = 'tbe-tile' + (key.startsWith('pal:') ? ' folder' : '');
      t.dataset.key = key;
      const wig = document.createElement('div');
      wig.className = 'tbe-wig';
      // a different start in the jiggle for each, as on the phone
      wig.style.animationDelay = `${-((i * 37) % 23) / 100}s`;
      wig.append(this.icon(key));
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'tbe-x';
      x.textContent = '×';
      x.title = `Take ${it.label} out`;
      x.setAttribute('aria-label', x.title);
      x.tabIndex = -1;
      x.addEventListener('pointerdown', (e) => e.stopPropagation());
      x.addEventListener('click', () => this.remove(i));
      t.append(wig, x);
      if (single) {
        const mk = document.createElement('button');
        mk.type = 'button';
        mk.className = 'tbe-mk';
        mk.title = `Turn ${it.label} into a fly-out, to add more tools or commands behind this button`;
        mk.setAttribute('aria-label', mk.title);
        mk.tabIndex = -1;
        mk.addEventListener('pointerdown', (e) => e.stopPropagation());
        mk.addEventListener('click', () => this.newFlyout(i));
        t.append(mk);
      }
      cell.append(t);
      cell.addEventListener('pointerdown', (e) => this.press(e, key, i, cell));
    }
    cell.addEventListener('keydown', (e) => this.cellKey(e, i));
    return cell;
  }

  /** A fly-out's icon: its tool in the first cell, with the corner mark the toolbox shows. */
  private folderIcon(palette: string): HTMLElement {
    const box = document.createElement('div');
    box.className = 'tbe-fly';
    const first = gridItems(this.hooks.flyGrid(palette))[0];
    const it = first ? this.hooks.describe(first.startsWith('cmd:') ? first : `tool:${first}`) : null;
    if (it?.icon) box.innerHTML = it.icon;
    else if (it) { box.classList.add('word'); box.textContent = initials(it.label); }
    const mark = document.createElement('span');
    mark.className = 'tbe-fly-mark';
    box.append(mark);
    return box;
  }

  private remove(i: number): void {
    const g = this.grid();
    const k = g.cells[i];
    if (!k) return;
    this.setGrid(emptied(g, i));
    this.say(`Took ${this.hooks.describe(this.keyOf(k)).label} out.`);
    this.focusCell(i);
  }

  private focusCell(i: number): void {
    const cells = this.els.board.querySelectorAll<HTMLElement>('.tbe-cell');
    cells.forEach((c) => { c.tabIndex = -1; });
    const c = this.els.board.querySelector<HTMLElement>(`.tbe-cell[data-i="${i}"]`);
    if (c) { c.tabIndex = 0; c.focus(); }
  }

  /** Put the focus on the cell holding a button (nowhere new when no cell does). */
  private focusKey(key: string): void {
    const i = this.grid().cells.indexOf(this.cellOf(key));
    if (i >= 0) this.focusCell(i);
  }

  private cellKey(e: KeyboardEvent, i: number): void {
    const g = this.grid();
    const r = Math.floor(i / g.cols), c = i % g.cols;
    const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (dr || dc) {
      e.preventDefault();
      const nr = Math.max(0, Math.min(g.rows - 1, r + dr)), nc = Math.max(0, Math.min(g.cols - 1, c + dc));
      const j = nr * g.cols + nc;
      const k = g.cells[i];
      if (j !== i && k && (e.ctrlKey || e.altKey || e.metaKey)) { const n = placed(g, k, j); if (n) this.setGrid(n); }
      this.focusCell(j);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.remove(i);
    } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && !this.folder && /^(tool|cmd):/.test(g.cells[i] ?? '')) {
      e.preventDefault();
      this.newFlyout(i);
    } else if ((e.key === 'Enter' || e.key === ' ') && g.cells[i]?.startsWith('pal:') && !this.folder) {
      e.preventDefault();
      this.openFolder(g.cells[i]!.slice(4));
    }
  }

  /**
   * A fly-out of your own in this toolbox: empty in the first free cell (`at` null), or made from
   * the button in cell `at`, which becomes its first tool. It opens, to drag more in.
   */
  private newFlyout(at: number | null): void {
    if (this.folder) { this.folder = null; }
    if (!isEditable(this.box)) { this.say('Choose or make a toolbox you can put buttons in (New makes one).'); return; }
    const g = this.grid();
    const from = at === null ? null : g.cells[at];
    if (at !== null && !/^(tool|cmd):/.test(from ?? '')) return;
    // (three columns across to start with, as the app's own fly-outs)
    const first = from ? (from.startsWith('tool:') ? from.slice(5) : from) : null;
    if (!ownFlyoutRoom(this.hooks.get())) { this.say(`You have ${MAX_OWN_FLYOUTS} custom fly-outs, the most there can be: delete one first.`); return; }
    const made = withNewFlyout(this.hooks.get());
    made.state = withFlyGrid(made.state, made.id, { ...emptyGrid(3, 1), cells: [first, null, null] });
    const key = `pal:${made.id}`;
    const cells = [...g.cells];
    let grid: Grid;
    if (at !== null) { cells[at] = key; grid = { ...g, cells }; }
    else grid = added(g, key);
    // (no room in the toolbox for the new fly-out's button: no fly-out is made)
    if (!grid.cells.includes(key)) { this.say('The toolbox is full: take a button out of it first.'); return; }
    const box = this.box;
    this.change(() => withGrid(made.state, box, grid));
    this.folder = made.id;
    this.draw();
    this.focusCell(0);
    this.say(from ? `${this.hooks.describe(from).label} is now a fly-out: drag more tools or commands in from the left.` : 'A new fly-out: drag tools or commands in from the left. It shows in the toolbox once it holds something.');
  }

  private openFolder(palette: string): void {
    if (this.folder) return;
    if (!this.hooks.palette(palette)) { this.say('This fly-out’s tools come from custom templates (save one with Chemistry ▸ Abbreviations and Templates ▸ Save as Template).'); return; }
    this.folder = palette;
    this.draw();
    this.focusCell(0);
  }

  // ------------------------------------------------------------ the list down the left

  private drawList(): void {
    const { list } = this.els;
    const q = this.filter.trim().toLowerCase();
    const editable = isEditable(this.box);
    const inBox = new Set(editable ? this.keys() : []);
    // (kept as it is when nothing in it changes: a grid size typed and then a click on +, see change())
    const shows = JSON.stringify([q, this.folder, editable, [...inBox].sort(), [...this.shut]]);
    if (shows === this.listShows) return;
    this.listShows = shows;
    list.replaceChildren();
    for (const g of this.cat) {
      const items = g.items.filter((it) => (!q || it.label.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)) && (!this.folder || it.key.startsWith('tool:') || it.key.startsWith('cmd:')));
      if (!items.length) continue;
      const shut = !q && this.shut.has(g.name);
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'tbe-group';
      head.dataset.group = g.name;
      head.setAttribute('aria-expanded', String(!shut));
      head.textContent = `${shut ? '▸' : '▾'} ${g.name}`;
      head.addEventListener('click', () => { if (this.shut.has(g.name)) this.shut.delete(g.name); else this.shut.add(g.name); this.keepFocus(() => this.drawList()); });
      list.append(head);
      if (shut) continue;
      for (const it of items) list.append(this.row(it, inBox.has(it.key)));
    }
  }

  private row(it: Pickable, there: boolean): HTMLElement {
    const r = document.createElement('div');
    r.className = 'tbe-row' + (there ? ' there' : '');
    r.dataset.key = it.key;
    r.tabIndex = 0;
    r.setAttribute('role', 'option');
    r.setAttribute('aria-selected', String(there));
    r.title = there ? `${it.label}: in this ${this.folder ? 'fly-out' : 'toolbox'} (drag to move it to another cell)` : `Drag ${it.label} into a cell of the ${this.folder ? 'fly-out' : 'toolbox'}, or click + to put it in the first empty cell`;
    const ic = document.createElement('span');
    ic.className = 'tbe-row-ic';
    if (it.icon) ic.innerHTML = it.icon;
    else { ic.classList.add('word'); ic.textContent = initials(it.label); }
    const name = document.createElement('span');
    name.className = 'tbe-row-name';
    name.textContent = it.label;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'tbe-add';
    add.textContent = there ? '✓' : '+';
    add.title = there ? 'Already there' : 'Put it in the first empty cell (a row is added when the grid is full)';
    add.setAttribute('aria-label', `${add.title}: ${it.label}`);
    add.tabIndex = -1;
    add.disabled = there || !isEditable(this.box);
    add.addEventListener('pointerdown', (e) => e.stopPropagation());
    add.addEventListener('click', () => this.addFirst(it.key));
    r.append(ic, name, add);
    r.addEventListener('pointerdown', (e) => this.press(e, it.key, null, r));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !there) { e.preventDefault(); this.addFirst(it.key); } });
    return r;
  }

  /** Whether a key can go in the grid showing (say why not). */
  private fits(key: string): boolean {
    if (!isEditable(this.box)) { this.say('Choose or make a toolbox you can put buttons in (New makes one).'); return false; }
    if (this.folder && !/^(tool|cmd):/.test(key)) { this.say('A fly-out holds drawing tools and commands.'); return false; }
    return true;
  }

  /** Put a button in the first empty cell (a row added when the grid is full). */
  private addFirst(key: string): void {
    if (!this.fits(key)) return;
    const g = this.grid();
    const n = added(g, this.cellOf(key));
    if (n === g) { if (!g.cells.includes(this.cellOf(key))) this.say('The toolbox is full: take a button out of it first.'); return; }
    this.setGrid(n);
    this.say(`Put ${this.hooks.describe(key).label} in${n.rows > g.rows ? ', in a new row at the foot' : ''}.`);
  }

  /** Put a button in a cell: one in the grid moves (two swap); one from the list pushes what is there along to the next empty cell. */
  private putAt(key: string, at: number): void {
    if (!this.fits(key)) return;
    const n = placed(this.grid(), this.cellOf(key), at);
    if (!n) { this.say('No empty cell for what is there to move to: make the grid larger first.'); this.draw(); return; }
    this.setGrid(n);
    this.say(`Put ${this.hooks.describe(key).label} in.`);
    this.focusCell(at);
  }

  // ------------------------------------------------------------ dragging

  /**
   * Press on a button in the grid (`from` its cell) or a row of the list (`from` null): after a
   * small move it lifts and follows the pointer, and the cell it would go to lights up. Let go
   * over a cell to put it there, over a fly-out's middle to put a tool inside, or away from the
   * grid to take it out. A press that doesn't move is a click (it opens a fly-out).
   */
  private press(e: PointerEvent, key: string, from: number | null, el: HTMLElement): void {
    if (!dragPress(e)) return;
    // (one drag at a time: a second finger changes nothing, and a new first press ends one whose release was never heard)
    if (this.endDrag && e.isPrimary === false) return;
    this.endDrag?.();
    const { board } = this.els;
    const d = this.d!;
    const x0 = e.clientX, y0 = e.clientY;
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    let into = false, out = false;
    const light = (on: boolean) => { over?.classList.toggle(into ? 'drop-in' : 'drop-at', on); };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (!ghost) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
        if (!this.fits(key)) { done(); return; }
        ghost = document.createElement('div');
        ghost.className = 'tbe-ghost';
        ghost.append(this.icon(key));
        d.append(ghost);
        d.classList.add('dragging');
        if (from !== null) el.classList.add('hole');
      }
      m.preventDefault();
      ghost.style.left = `${m.clientX}px`;
      ghost.style.top = `${m.clientY}px`;
      light(false);
      const b = board.getBoundingClientRect();
      out = !(m.clientX > b.left - 16 && m.clientX < b.right + 16 && m.clientY > b.top - 16 && m.clientY < b.bottom + 16);
      const hit = out ? null : (document.elementFromPoint(m.clientX, m.clientY) as Element | null)?.closest<HTMLElement>('.tbe-cell') ?? null;
      over = hit && board.contains(hit) ? hit : null;
      // over a fly-out's middle, a tool goes inside it
      const k = over ? this.grid().cells[Number(over.dataset.i)] : null;
      into = !!over && !this.folder && /^(tool|cmd):/.test(key) && !!k?.startsWith('pal:') && inside(over, m.clientX, m.clientY, 0.22);
      light(true);
      ghost.classList.toggle('removing', out && from !== null);
    };
    const done = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.endDrag = null;
      d.classList.remove('dragging');
      el.classList.remove('hole');
      light(false);
      ghost?.remove();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const was = ghost;
      done();
      // (a drag the system cancelled changes nothing, nor one whose window was closed meanwhile)
      if (!d.open || ev.type === 'pointercancel') return;
      if (!was) { if (from !== null && key.startsWith('pal:')) this.openFolder(key.slice(4)); return; }
      // (its cell now: a grid size typed just before the press is taken as the press leaves the box, and lays the cells out anew)
      const cell = from === null ? null : this.grid().cells.indexOf(this.cellOf(key));
      if (cell !== null && cell < 0) return;
      if (out) { if (cell !== null) this.remove(cell); return; }
      if (!over) return;
      const at = Number(over.dataset.i);
      if (into) this.dropInto(key, cell, this.grid().cells[at]!.slice(4));
      else if (at !== cell) this.putAt(key, at);
    };
    this.endDrag = done;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /** A tool dropped on a fly-out goes inside it (in its first empty cell), leaving the toolbox when it came from there. */
  private dropInto(key: string, from: number | null, palette: string): void {
    const pal = this.hooks.palette(palette);
    if (!pal) { this.say('That fly-out holds custom templates only.'); return; }
    const fg = this.hooks.flyGrid(palette);
    const tool = key.startsWith('tool:') ? key.slice(5) : key;
    if (fg.cells.includes(tool)) { this.say(`${this.hooks.describe(key).label} is in that fly-out already.`); return; }
    // (a fly-out with every cell taken and no room for another row: the button stays where it was)
    const into = added(fg, tool);
    if (!into.cells.includes(tool)) { this.say(`The ${pal.title} fly-out is full: take a button out of it first.`); return; }
    this.change((s) => {
      let n = withFlyGrid(s, palette, into);
      if (from !== null) n = withGrid(n, this.box, emptied(this.grid(), from));
      return n;
    });
    this.say(`Put ${this.hooks.describe(key).label} in the ${pal.title} fly-out.`);
    this.focusKey(`pal:${palette}`);
  }

  /** A button's picture, as the toolbox shows it. */
  private icon(key: string): HTMLElement {
    const it = this.hooks.describe(key);
    const ic = document.createElement('div');
    ic.className = 'tbe-ic';
    if (key.startsWith('pal:')) ic.append(this.folderIcon(key.slice(4)));
    else if (it.icon) ic.innerHTML = it.icon;
    else { ic.classList.add('word'); ic.textContent = initials(it.label); }
    return ic;
  }
}

/** A grid's contents as text, to tell whether one has changed (the same grid is not always the same object). */
function gridKey(g: Grid): string {
  return JSON.stringify([g.cols, g.rows, g.cells, g.lines ?? []]);
}

/** Up to two letters for a command with no icon of its own. */
export function initials(label: string): string {
  const words = label.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}
