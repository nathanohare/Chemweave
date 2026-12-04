// Floatable Canvas ribbon groups: any group on the Canvas ribbon can undock into an
// icon-only, 4-cells-wide toolbox (via drag onto the canvas, its ↗ pop-out icon, or right-click ▸
// Float) and dock back into the ribbon (via dragging back onto the ribbon, clicking its recall chip
// on the ribbon, clicking ↙ Return to Ribbon, or right-click ▸ Return to Ribbon). Groups with more
// than 24 commands split automatically into 24-cell toolboxes, and floated groups can also dock
// flush to any screen edge and collapse to a vertical-title strip.

import { showContextMenu, type MenuItem } from './context-menu';
import { FONT_LOOK } from './font-group';
import {
  CANVAS_CONTEXT_TABS,
  CANVAS_TABS,
  FLOAT_GRID_COLS,
  MAX_FLOAT_CELLS,
  allGroupCommands,
  groupKey,
  splitGroupCommands,
  type GroupFloatCell,
  type RibbonButton,
  type RibbonGroup,
} from './canvas-ribbon';
import { DOCKS, dropTarget, freeSpot, type Dock } from './toolboxes';

export interface FloatedGroupPlace {
  dock: Dock;
  x: number;
  y: number;
  collapsed?: boolean;
}

export interface RibbonFloatHost {
  ribbonEl(): HTMLElement;
  work(): HTMLElement;
  command(cmd: string, arg?: string): void;
  pickTool(tool: string): void;
  hasTool(tool: string): boolean;
  icon(item: RibbonButton): string | undefined;
  runFormat(id: string): void;
  isFormatActive?(id: string): boolean;
  isCommandChecked?(cmd: string): boolean | undefined;
  syncRibbon(floated: ReadonlySet<string>): void;
  onLayoutChanged?(): void;
}

const STORAGE_KEY = 'chemweave.floatedGroups.v1';

const RETURN_SVG = '<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 9.5h-5v-5M2.5 9.5l6-6"/></svg>';

const DOCK_LABEL: Record<Dock, string> = {
  left: 'Dock Left',
  right: 'Dock Right',
  top: 'Dock at the Top',
  bottom: 'Dock at the Bottom',
  float: 'Float',
};

const pSvg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">${body}</svg>`;

const FMT_HTML: Record<string, string> = {
  bold: FONT_LOOK.bold.html,
  italic: FONT_LOOK.italic.html,
  underline: FONT_LOOK.underline.html,
  strike: FONT_LOOK.strike.html,
  sub: FONT_LOOK.sub.html,
  sup: FONT_LOOK.sup.html,
  formula: FONT_LOOK.formula.html,
  charges: FONT_LOOK.charges.html,
  stereo: '<span aria-hidden="true">(<i>R</i>)</span>',
  grow: FONT_LOOK.grow.html,
  shrink: FONT_LOOK.shrink.html,
  clear: FONT_LOOK.clear.html,
  'align-left': pSvg('<rect x="1" y="2" width="14" height="1.6"/><rect x="1" y="5.5" width="9" height="1.6"/><rect x="1" y="9" width="14" height="1.6"/><rect x="1" y="12.5" width="9" height="1.6"/>'),
  'align-center': pSvg('<rect x="1" y="2" width="14" height="1.6"/><rect x="3.5" y="5.5" width="9" height="1.6"/><rect x="1" y="9" width="14" height="1.6"/><rect x="3.5" y="12.5" width="9" height="1.6"/>'),
  'align-right': pSvg('<rect x="1" y="2" width="14" height="1.6"/><rect x="6" y="5.5" width="9" height="1.6"/><rect x="1" y="9" width="14" height="1.6"/><rect x="6" y="12.5" width="9" height="1.6"/>'),
  'align-justify': pSvg('<rect x="1" y="2" width="14" height="1.6"/><rect x="1" y="5.5" width="14" height="1.6"/><rect x="1" y="9" width="14" height="1.6"/><rect x="1" y="12.5" width="14" height="1.6"/>'),
  bullet: pSvg('<circle cx="2.5" cy="3" r="1.3"/><rect x="6" y="2.2" width="9" height="1.6"/><circle cx="2.5" cy="8" r="1.3"/><rect x="6" y="7.2" width="9" height="1.6"/><circle cx="2.5" cy="13" r="1.3"/><rect x="6" y="12.2" width="9" height="1.6"/>'),
  number: pSvg('<text x="1" y="4.8" font-size="5.5" font-family="sans-serif">1.</text><rect x="6" y="2.2" width="9" height="1.6"/><text x="1" y="9.8" font-size="5.5" font-family="sans-serif">2.</text><rect x="6" y="7.2" width="9" height="1.6"/><text x="1" y="14.8" font-size="5.5" font-family="sans-serif">3.</text><rect x="6" y="12.2" width="9" height="1.6"/>'),
  outdent: pSvg('<rect x="1" y="2" width="14" height="1.6"/><path d="M5 5.5 2 8l3 2.5z"/><rect x="7" y="6.2" width="8" height="1.6"/><rect x="7" y="9.5" width="8" height="1.6"/><rect x="1" y="12.8" width="14" height="1.6"/>'),
  indent: pSvg('<rect x="1" y="2" width="14" height="1.6"/><path d="M2 5.5 5 8 2 10.5z"/><rect x="7" y="6.2" width="8" height="1.6"/><rect x="7" y="9.5" width="8" height="1.6"/><rect x="1" y="12.8" width="14" height="1.6"/>'),
};

export function parseFloatedGroups(raw: unknown): Map<string, FloatedGroupPlace> {
  const out = new Map<string, FloatedGroupPlace>();
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z0-9-]+:[a-z0-9-]+(?:#\d+)?$/.test(k) || !v || typeof v !== 'object') continue;
    const p = v as Record<string, unknown>;
    const dock = DOCKS.includes(p.dock as Dock) ? (p.dock as Dock) : 'float';
    const x = typeof p.x === 'number' && Number.isFinite(p.x) ? Math.round(p.x) : 180;
    const y = typeof p.y === 'number' && Number.isFinite(p.y) ? Math.round(p.y) : 110;
    out.set(k, { dock, x, y, ...(p.collapsed === true ? { collapsed: true } : {}) });
  }
  return out;
}

export class RibbonFloatManager {
  private places = new Map<string, FloatedGroupPlace>();
  private frames = new Map<string, HTMLElement>();
  private canvasVisible = true;
  private docks: Record<Exclude<Dock, 'float'>, HTMLElement | null>;

  constructor(private host: RibbonFloatHost, initial?: Map<string, FloatedGroupPlace>) {
    this.docks = {
      left: document.getElementById('dock-left'),
      right: document.getElementById('dock-right'),
      top: document.getElementById('dock-top'),
      bottom: document.getElementById('dock-bottom'),
    };
    if (initial) this.places = new Map(initial);
    else this.load();
    window.addEventListener('resize', () => this.keepOnScreen());
    this.render();
  }

  private lookupGroup(baseKey: string): RibbonGroup | null {
    for (const t of [...CANVAS_TABS, ...CANVAS_CONTEXT_TABS]) {
      for (const g of t.groups) {
        if (groupKey(t.id, g.name) === baseKey) return g;
      }
    }
    return null;
  }

  /** Base ribbon group keys (`tabId:slug`) currently floated. */
  get floatedKeys(): Set<string> {
    const out = new Set<string>();
    for (const k of this.places.keys()) out.add(k.split('#')[0]!);
    return out;
  }

  isFloated(baseKey: string): boolean {
    return this.floatedKeys.has(baseKey);
  }

  /** Show floated Canvas group toolboxes in Canvas mode and hide them in other modes. */
  setCanvasVisible(on: boolean): void {
    if (this.canvasVisible === on) return;
    this.canvasVisible = on;
    for (const f of this.frames.values()) f.hidden = !on;
  }

  /** Toggle a group between floated and docked in the ribbon. */
  toggleGroup(baseKey: string, at?: { x: number; y: number }): void {
    if (this.isFloated(baseKey)) this.returnGroup(baseKey);
    else this.floatGroup(baseKey, at);
  }

  /** Undock `baseKey` into one or more 4-cell-wide floating toolboxes (24 cells max per split box). */
  floatGroup(baseKey: string, at?: { x: number; y: number }): void {
    const g = this.lookupGroup(baseKey);
    if (!g) return;
    const cells = allGroupCommands(g).filter((c) => c.kind !== 'tool' || this.host.hasTool(c.id));
    if (!cells.length) return;
    const chunks = splitGroupCommands(g.name, cells, MAX_FLOAT_CELLS);
    const wRect = this.host.work().getBoundingClientRect();
    const taken = [...document.querySelectorAll<HTMLElement>('.toolbox.floating:not([hidden])')].map((el) => el.getBoundingClientRect());
    chunks.forEach((ch, idx) => {
      const boxKey = idx === 0 ? baseKey : `${baseKey}#${idx}`;
      const rows = Math.ceil(ch.cells.length / FLOAT_GRID_COLS);
      const boxW = FLOAT_GRID_COLS * 28 + 12;
      const boxH = rows * 28 + 28;
      const pos = at
        ? { x: Math.round(at.x + idx * (boxW + 10)), y: Math.round(at.y) }
        : freeSpot(boxW, boxH, wRect.width ? wRect : { left: 80, top: 90, right: 960, bottom: 640 }, taken);
      this.places.set(boxKey, { dock: 'float', x: pos.x, y: pos.y });
      taken.push(new DOMRect(pos.x, pos.y, boxW, boxH));
    });
    this.save();
    this.render();
  }

  /** Return `baseKey` (including any split companion boxes) back to its ribbon slot. */
  returnGroup(baseKey: string): void {
    const base = baseKey.split('#')[0]!;
    for (const k of [...this.places.keys()]) {
      if (k === base || k.startsWith(`${base}#`)) this.places.delete(k);
    }
    this.save();
    this.render();
  }

  /** Return all floated groups to the ribbon (View ▸ Toolboxes ▸ Reset Toolboxes). */
  resetAll(): void {
    if (!this.places.size) return;
    this.places.clear();
    this.save();
    this.render();
  }

  /** Right-click context menu on a ribbon group or its recall chip. */
  openRibbonGroupMenu(baseKey: string, name: string, x: number, y: number): void {
    const floated = this.isFloated(baseKey);
    const items: MenuItem[] = floated
      ? [{ cmd: 'rg:return', label: `Return ${name} to Ribbon` }]
      : [{ cmd: 'rg:float', label: `Float ${name}` }];
    showContextMenu(x, y, items, {
      key: () => undefined,
      run: (cmd) => {
        if (cmd === 'rg:float') this.floatGroup(baseKey);
        else if (cmd === 'rg:return') this.returnGroup(baseKey);
      },
    });
  }

  /** Refresh active/pressed states on floated group buttons (e.g. Bold, Italic, Show Reaction Roles). */
  refreshState(): void {
    for (const f of this.frames.values()) {
      for (const b of f.querySelectorAll<HTMLButtonElement>('button[data-rg-fmt]')) {
        const id = b.dataset.rgFmt!;
        if (this.host.isFormatActive) b.setAttribute('aria-pressed', String(!!this.host.isFormatActive(id)));
      }
      for (const b of f.querySelectorAll<HTMLButtonElement>('button[data-cmd]')) {
        const cmd = b.dataset.cmd!;
        if (this.host.isCommandChecked) {
          const checked = this.host.isCommandChecked(cmd);
          if (checked !== undefined) b.setAttribute('aria-pressed', String(checked));
        }
      }
    }
  }

  render(): void {
    const wanted = new Map<string, { baseKey: string; title: string; cells: GroupFloatCell[]; place: FloatedGroupPlace }>();
    for (const baseKey of this.floatedKeys) {
      const g = this.lookupGroup(baseKey);
      if (!g) continue;
      const cells = allGroupCommands(g).filter((c) => c.kind !== 'tool' || this.host.hasTool(c.id));
      const chunks = splitGroupCommands(g.name, cells, MAX_FLOAT_CELLS);
      chunks.forEach((ch, idx) => {
        const boxKey = idx === 0 ? baseKey : `${baseKey}#${idx}`;
        const place = this.places.get(boxKey) ?? this.places.get(baseKey) ?? { dock: 'float', x: 180 + idx * 130, y: 110 };
        this.places.set(boxKey, place);
        wanted.set(boxKey, { baseKey, title: ch.title, cells: ch.cells, place });
      });
    }

    for (const [k, f] of this.frames) {
      if (!wanted.has(k)) {
        f.remove();
        this.frames.delete(k);
      }
    }

    for (const [boxKey, info] of wanted) {
      let f = this.frames.get(boxKey);
      if (!f) {
        f = this.buildFrame(boxKey, info.baseKey, info.title);
        this.frames.set(boxKey, f);
      }
      f.hidden = !this.canvasVisible;
      f.setAttribute('aria-label', info.title);
      f.querySelector('.tb-title')!.textContent = info.title;
      const { place } = info;
      const vertical = place.dock === 'left' || place.dock === 'right';
      f.classList.toggle('vertical', vertical);
      f.classList.toggle('floating', place.dock === 'float');
      f.classList.toggle('collapsed', !!place.collapsed);
      f.dataset.dock = place.dock;
      const fold = f.querySelector<HTMLButtonElement>(':scope > .tb-head > .tb-fold');
      if (fold) {
        fold.textContent = place.collapsed ? '▸' : '▾';
        fold.title = place.collapsed ? `Expand ${info.title}` : `Collapse ${info.title}`;
        fold.setAttribute('aria-label', fold.title);
      }
      const body = f.querySelector<HTMLElement>(':scope > .tb-body')!;
      this.fillCells(body, info.cells);
      if (place.dock === 'float') {
        this.host.work().append(f);
        f.style.left = `${place.x}px`;
        f.style.top = `${place.y}px`;
      } else {
        f.style.left = '';
        f.style.top = '';
        (this.docks[place.dock] ?? this.host.work()).append(f);
      }
    }

    this.keepOnScreen();
    this.host.syncRibbon(this.floatedKeys);
    this.refreshState();
    this.host.onLayoutChanged?.();
  }

  private buildFrame(boxKey: string, baseKey: string, title: string): HTMLElement {
    const f = document.createElement('section');
    f.className = 'toolbox rg-toolbox';
    f.dataset.id = `rg:${boxKey}`;
    f.dataset.rgBox = boxKey;
    f.setAttribute('aria-label', title);

    const head = document.createElement('div');
    head.className = 'tb-head';
    head.title = 'Drag onto the ribbon to return, to an edge to dock, or anywhere on the canvas to float. Right-click for options.';

    const grip = document.createElement('span');
    grip.className = 'tb-grip';
    grip.textContent = '⋮⋮';

    const name = document.createElement('span');
    name.className = 'tb-title';
    name.textContent = title;

    const ret = document.createElement('button');
    ret.type = 'button';
    ret.className = 'tb-dock-ribbon';
    ret.innerHTML = RETURN_SVG;
    ret.title = `Return ${title} to the ribbon`;
    ret.setAttribute('aria-label', `Return ${title} to the ribbon`);
    ret.addEventListener('click', (e) => {
      e.stopPropagation();
      this.returnGroup(baseKey);
    });

    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'tb-fold';
    fold.textContent = '▾';
    fold.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = this.places.get(boxKey);
      if (!cur) return;
      this.places.set(boxKey, { ...cur, collapsed: cur.collapsed ? undefined : true });
      this.save();
      this.render();
    });

    head.append(grip, name, ret, fold);
    const body = document.createElement('div');
    body.className = 'tb-body rg-cells';
    body.style.setProperty('--rg-cols', String(FLOAT_GRID_COLS));
    f.append(head, body);

    head.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !(e.target as Element).closest('button')) {
        if (f.classList.contains('collapsed') && f.classList.contains('vertical')) {
          // clicking a collapsed vertical strip without dragging expands it; dragging moves it
          this.dragOrExpand(boxKey, baseKey, f, e);
        } else {
          this.drag(boxKey, baseKey, f, e);
        }
      }
    });

    f.addEventListener('contextmenu', (e) => {
      if ((e.target as Element).closest('.tb-body button')) return;
      e.preventDefault();
      e.stopPropagation();
      this.openBoxMenu(boxKey, baseKey, title, e.clientX, e.clientY);
    });

    return f;
  }

  private fillCells(body: HTMLElement, cells: readonly GroupFloatCell[]): void {
    body.replaceChildren();
    for (const cell of cells) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tb-cmd tb-icon rg-cell';
      b.title = cell.tip ?? cell.label;
      b.setAttribute('aria-label', cell.label.replace(/…$/, ''));
      if (cell.keepsTyping) {
        b.dataset.keepsTyping = '';
        b.addEventListener('mousedown', (e) => e.preventDefault());
      }
      if (cell.kind === 'fmt') {
        b.dataset.rgFmt = cell.id;
        b.innerHTML = cell.html ?? FMT_HTML[cell.id] ?? cell.label.slice(0, 2);
        b.addEventListener('click', () => {
          this.host.runFormat(cell.id);
          this.refreshState();
        });
      } else if (cell.kind === 'tool') {
        b.dataset.tool = cell.id;
        b.innerHTML = this.host.icon({ tool: cell.id, label: cell.label }) ?? cell.label.slice(0, 2);
        b.addEventListener('click', () => this.host.pickTool(cell.id));
      } else {
        b.dataset.cmd = cell.id;
        if (cell.arg) b.dataset.arg = cell.arg;
        b.innerHTML = this.host.icon({ cmd: cell.id, label: cell.label }) ?? cell.label.slice(0, 2);
        b.addEventListener('click', () => {
          this.host.command(cell.id, cell.arg);
          this.refreshState();
        });
      }
      body.append(b);
    }
  }

  private openBoxMenu(boxKey: string, baseKey: string, title: string, x: number, y: number): void {
    const cur = this.places.get(boxKey);
    const items: MenuItem[] = [
      { cmd: 'rg:return', label: 'Return to Ribbon' },
      null,
      ...DOCKS.map((d) => ({ cmd: `rg:dock:${d}`, label: DOCK_LABEL[d] })),
      null,
      { cmd: 'rg:fold', label: cur?.collapsed ? `Expand ${title}` : `Collapse ${title}` },
    ];
    showContextMenu(x, y, items, {
      key: () => undefined,
      run: (cmd) => {
        if (cmd === 'rg:return') {
          this.returnGroup(baseKey);
        } else if (cmd === 'rg:fold' && cur) {
          this.places.set(boxKey, { ...cur, collapsed: cur.collapsed ? undefined : true });
          this.save();
          this.render();
        } else if (cmd.startsWith('rg:dock:') && cur) {
          const d = cmd.slice(8) as Dock;
          const r = this.frames.get(boxKey)?.getBoundingClientRect();
          this.places.set(
            boxKey,
            d === 'float'
              ? { dock: 'float', x: Math.round((r?.left ?? cur.x) + 18), y: Math.round((r?.top ?? cur.y) + 18) }
              : { ...cur, dock: d },
          );
          this.save();
          this.render();
        }
      },
    });
  }

  private dragOrExpand(boxKey: string, baseKey: string, f: HTMLElement, e: PointerEvent): void {
    const startX = e.clientX, startY = e.clientY;
    let dragged = false;
    const onMove = (ev: PointerEvent) => {
      if (!dragged && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 5) {
        dragged = true;
        cleanup();
        this.drag(boxKey, baseKey, f, e);
      }
    };
    const onUp = () => {
      cleanup();
      if (!dragged) {
        const cur = this.places.get(boxKey);
        if (cur) {
          this.places.set(boxKey, { ...cur, collapsed: undefined });
          this.save();
          this.render();
        }
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', cleanup);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cleanup);
  }

  private drag(boxKey: string, baseKey: string, f: HTMLElement, e: PointerEvent): void {
    e.preventDefault();
    const r = f.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    let moved = false;
    let overRibbon = false;
    let target: Dock = 'float';
    const work = this.host.work();
    const ribbon = this.host.ribbonEl();

    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
      if (!moved) {
        moved = true;
        f.classList.add('dragging', 'floating');
        f.classList.remove('vertical');
        work.append(f);
      }
      f.style.left = `${Math.round(m.clientX - dx)}px`;
      f.style.top = `${Math.round(m.clientY - dy)}px`;
      const rr = ribbon.getBoundingClientRect();
      overRibbon = m.clientY >= rr.top && m.clientY <= rr.bottom + 6 && m.clientX >= rr.left && m.clientX <= rr.right;
      ribbon.classList.toggle('rb-drop-return', overRibbon);
      const w = work.getBoundingClientRect();
      target = overRibbon ? 'float' : dropTarget(m.clientX, m.clientY, w, undefined, m.ctrlKey || m.metaKey);
      for (const [d, el] of Object.entries(this.docks)) el?.classList.toggle('drop', !overRibbon && d === target);
    };

    const up = (ev?: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ribbon.classList.remove('rb-drop-return');
      for (const el of Object.values(this.docks)) el?.classList.remove('drop');
      f.classList.remove('dragging');
      if (!moved) return;
      if (ev?.type === 'pointercancel') {
        this.render();
        return;
      }
      if (overRibbon) {
        this.returnGroup(baseKey);
        return;
      }
      const fr = f.getBoundingClientRect();
      const prev = this.places.get(boxKey);
      this.places.set(
        boxKey,
        target === 'float'
          ? { dock: 'float', x: Math.round(fr.left), y: Math.round(fr.top), ...(prev?.collapsed ? { collapsed: true } : {}) }
          : { dock: target, x: Math.round(fr.left), y: Math.round(fr.top), ...(prev?.collapsed ? { collapsed: true } : {}) },
      );
      this.save();
      this.render();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private keepOnScreen(): void {
    const w = this.host.work().getBoundingClientRect();
    const bottom = w.bottom || innerHeight;
    for (const [k, f] of this.frames) {
      if (!f.classList.contains('floating') || !f.isConnected || f.hidden || !f.offsetWidth) continue;
      const r = f.getBoundingClientRect();
      const x = Math.max(0, Math.min(r.left, innerWidth - Math.min(r.width, innerWidth)));
      const y = Math.max(Math.round(w.top), Math.min(r.top, bottom - 36));
      if (x !== r.left) f.style.left = `${Math.round(x)}px`;
      if (y !== r.top) f.style.top = `${Math.round(y)}px`;
      const prev = this.places.get(k);
      if (prev && prev.dock === 'float') this.places.set(k, { ...prev, x: Math.round(x), y: Math.round(y) });
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) this.places = parseFloatedGroups(JSON.parse(raw));
    } catch {
      /* ignore unavailable storage */
    }
  }

  private save(): void {
    try {
      if (!this.places.size) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(this.places)));
    } catch {
      /* ignore unavailable storage */
    }
  }
}
