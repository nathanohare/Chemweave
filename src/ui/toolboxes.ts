// Toolboxes (View > Toolboxes): the drawing tools down the left, and others to show as wanted:
// structure commands, arranging, templates, colours, text formatting, guides, and one of your own that mixes any tools
// and commands. Unlocked, a toolbox is dragged by its title to float anywhere, or to an edge of
// the drawing to dock there. Where each one is, and what is in your own, is kept with the settings.

import { cutAt } from '../feedback';
import { isTauri } from '@tauri-apps/api/core';
import { enter } from './motion';
import { BOX_COLS, fullCols } from './toolbox-defaults';
import { showContextMenu, topMenuEntry, type MenuItem } from './context-menu';
import { commandIcon } from './command-icons';
import { COMMAND_NAMES } from '../editor/keymap';
import { wheelBy } from '../editor/input-prefs';
import { parseSideLayouts, type SideLayout } from './side-sections';
import { listToGrid, narrowed, parseGrid, withoutGone, type Grid } from './toolbox-grid';
import { dragPress } from './drag-press';

export type Dock = 'left' | 'right' | 'top' | 'bottom' | 'float';
export const DOCKS: Dock[] = ['left', 'right', 'top', 'bottom', 'float'];

export interface BoxPlace {
  shown: boolean; dock: Dock; x: number; y: number;
  /** Folded up to its title bar (the arrow in the title). */
  collapsed?: boolean;
  /** Locked where it is (its own padlock); unset follows the big Locked button. */
  locked?: boolean;
  /** Floating at the top right of the drawing (true), or its top left ('left'), whatever the window's size, until it is moved (the side panel starts at the right; the web app's Drawing Tools at the left). */
  corner?: boolean | 'left';
  /** Floating, dropped on purpose past the drawing's edge, over a dock: it stays there, inside the window. */
  past?: boolean;
}

export interface ToolboxState {
  /** The big Locked button: on when every toolbox is locked (each can also be locked on its own). */
  locked: boolean;
  places: Record<string, BoxPlace>;
  /** Your own toolbox: "tool:name" and "cmd:name" items, in order. */
  custom: string[];
  /** The side panel (Style, Warnings, Analysis) folded to a strip at the right, in modes without their own choice. */
  sideCollapsed: boolean;
  /** Folded or open in each mode (drawing, slides, sheet, document, design), as last left there. */
  sideByMode?: Record<string, boolean>;
  /** What is in each toolbox of buttons, where changed from how it comes (Custom Toolbox's is `custom`). See ITEM. */
  items?: Record<string, string[]>;
  /** Toolboxes of your own, made in Customize Toolboxes. */
  own?: OwnBox[];
  /** New names for the toolboxes that come with the app. */
  titles?: Record<string, string>;
  /** Toolboxes that come with the app and were deleted (Restore brings them back). */
  removed?: string[];
  /** The order the toolboxes are listed in (the View menu, and the docks), where changed. */
  order?: string[];
  /** The tools in each fly-out palette, where changed: palette name → tool names. */
  flyouts?: Record<string, string[]>;
  /** The icons jiggle while a toolbox is customized (never when the system asks for less motion). */
  jiggle?: boolean;
  /** Each toolbox's buttons on a grid of cells, where set in Customize Toolboxes (it then outranks `items`). */
  grids?: Record<string, Grid>;
  /** Each fly-out palette's tools on a grid, where set (it then outranks `flyouts`). */
  flyGrids?: Record<string, Grid>;
  /** What a toolbox does when the window is too short for it: scroll, or wrap into more columns. Unset: see `overflowOf`. */
  overflow?: Record<string, Overflow>;
  /** The side panel's height, in pixels, docked along the top or bottom (a strip across the window; its edge drags). */
  stripHeight?: number;
  /** Fly-outs of your own, made in Customize Toolboxes (their tools are in `flyouts` and `flyGrids`). */
  ownFlyouts?: OwnBox[];
  /** Set once the side panel has been floated at the top right for settings saved when it started docked. */
  sideFloats?: boolean;
  /** The side panel's sections in each mode: which are tabs, which are stacked under them, their order. */
  sideLayout?: Record<string, SideLayout>;
}

export type Overflow = 'scroll' | 'wrap';

/** The side panel docked along the top or bottom: a strip this tall to start with, and no shorter or (as a share of the window) taller. */
export const STRIP_HEIGHT = 190;
export const STRIP_MIN = 72;
export const STRIP_MAX_SHARE = 0.6;
/** The strip's height, kept within reach of the drawing in a window this tall. */
export function stripHeight(st: Pick<ToolboxState, 'stripHeight'>, windowHeight: number): number {
  const max = Math.max(STRIP_MIN, Math.round(windowHeight * STRIP_MAX_SHARE));
  return Math.min(max, Math.max(STRIP_MIN, Math.round(st.stripHeight ?? STRIP_HEIGHT)));
}

/** A toolbox of your own. */
export interface OwnBox { id: string; title: string }

/**
 * What can go in a toolbox: "tool:name" (a drawing tool), "cmd:name" (a menu command),
 * "pal:name" (a fly-out palette of tools), "w:looks" (the highlight looks), or "sep" (a divider).
 */
export const ITEM = /^(?:(?:tool|cmd|pal|w):[^\s"'<>`]{1,80}|sep)$/;
/** The name of a toolbox of your own. */
const OWN_ID = /^own-[a-z0-9]{1,16}$/;
/** A fly-out of your own: its palette name. */
const OWN_FLY = /^fly-[a-z0-9]{1,16}$/;
export const isOwnFlyout = (name: string): boolean => OWN_FLY.test(name);
/** The toolboxes whose buttons can be chosen (the rest are laid out by the app: highlight, colours, the side panel). */
export const EDITABLE: readonly string[] = ['main', 'structure', 'arrange', 'templates', 'custom'];
/** Toolboxes that can't be deleted (they can still be hidden, except the side panel). */
export const KEEP: readonly string[] = ['main', 'details'];

export const isOwnBox = (id: string): boolean => OWN_ID.test(id);
export const isEditable = (id: string): boolean => EDITABLE.includes(id) || isOwnBox(id);

/** Whether a toolbox is locked where it is. */
export function boxLocked(st: ToolboxState, id: string): boolean {
  return st.places[id]?.locked ?? st.locked;
}

/** Every toolbox locked or unlocked together (the big Locked button). */
export function withAllLocked(st: ToolboxState, locked: boolean): ToolboxState {
  const places: Record<string, BoxPlace> = {};
  for (const [id, p] of Object.entries(st.places)) places[id] = { ...p, locked };
  return { ...st, locked, places };
}

/** One toolbox locked or unlocked (its own padlock). The big button shows locked while every shown one is. */
export function withBoxLocked(st: ToolboxState, id: string, locked: boolean): ToolboxState {
  // (every box's own lock is written down, so the others keep theirs whatever the big button then shows)
  const places: Record<string, BoxPlace> = {};
  for (const [k, p] of Object.entries(st.places)) places[k] = { ...p, locked: k === id ? locked : boxLocked(st, k) };
  const any = Object.values(places).some((p) => p.shown);
  return withLockedCounted({ ...st, places, ...(any ? {} : { locked }) });
}

/**
 * The big Locked button worked out again after toolboxes were shown, hidden, made or deleted: it is
 * on while every toolbox showing is locked (left as it is with none showing). Each toolbox keeps
 * the lock it has.
 */
export function withLockedCounted(st: ToolboxState): ToolboxState {
  const shown = Object.keys(st.places).filter((k) => st.places[k].shown);
  const locked = shown.length ? shown.every((k) => boxLocked(st, k)) : st.locked;
  if (locked === st.locked) return st;
  const places: Record<string, BoxPlace> = {};
  for (const [k, p] of Object.entries(st.places)) places[k] = { ...p, locked: boxLocked(st, k) };
  return { ...st, locked, places };
}

/** A toolbox shown or hidden. */
export function withBoxShown(st: ToolboxState, id: string, shown: boolean): ToolboxState {
  return withLockedCounted({ ...st, places: { ...st.places, [id]: { ...st.places[id], shown } } });
}

/**
 * Modes where the side panel starts folded, until it is opened there: with nothing chosen it has
 * little to say beside a slide, a sheet or a page, and the room goes to the work instead.
 */
export const SIDE_FOLDED_AT_FIRST: readonly string[] = ['slides', 'sheet', 'document'];

/** Whether the side panel is folded away in a mode. */
export function sideFolded(st: ToolboxState, mode: string): boolean {
  return st.sideByMode?.[mode] ?? (st.sideCollapsed || SIDE_FOLDED_AT_FIRST.includes(mode));
}

/** The side panel folded or opened in one mode only. */
export function withSideFolded(st: ToolboxState, mode: string, folded: boolean): ToolboxState {
  return { ...st, sideByMode: { ...st.sideByMode, [mode]: folded } };
}

/**
 * The toolboxes and where they start: the drawing tools on the left, the rest hidden until wanted.
 * "details" is the side panel taken out of its place at the right, to float or dock elsewhere.
 * Smart Schemes, Diagrams, Tables and Charts, Biopolymers and Perspective and 3-D are context
 * toolboxes: hidden until opened, and brought out while their kind of object is selected.
 */
export const TOOLBOX_IDS = ['main', 'structure', 'arrange', 'templates', 'colours', 'highlight', 'text', 'guides', 'custom', 'smart', 'schemes', 'diagrams', 'tables', 'biopolymers', 'perspective', 'ink', 'details'] as const;
export type ToolboxId = (typeof TOOLBOX_IDS)[number];
/** The context toolboxes (see TOOLBOX_IDS). */
/**
 * Toolboxes left out of View ▸ Toolboxes: the Side Panel has its own command, and the Smart Scheme
 * Species Table is contextual (it shows by itself beside a selected Smart Scheme; its pin docks it).
 */
export const NOT_IN_TOOLBOX_MENU: readonly string[] = ['details', 'smart'];
export const CONTEXT_BOXES = ['schemes', 'diagrams', 'tables', 'biopolymers', 'perspective'] as const;
export type ContextBox = (typeof CONTEXT_BOXES)[number];

/** The web version (not the desktop app). */
function webToolboxes(): boolean {
  try { return !isTauri(); } catch { return true; }
}

/** Whether this is a tablet: a finger or a pen is what points here first (a laptop with a touch screen has its touchpad). */
const tablet = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function defaultToolboxes(): ToolboxState {
  const places: Record<string, BoxPlace> = {};
  TOOLBOX_IDS.forEach((id, i) => { places[id] = { shown: id === 'main', dock: id === 'main' ? 'left' : 'float', x: 110 + i * 24, y: 90 + i * 64 }; });
  // the web app's Drawing Tools float at the top left of the drawing, with no dock beside it (maintainer, 2026-11-25)
  if (webToolboxes()) places.main = { ...places.main, dock: 'float', x: 70, y: 90, corner: 'left' };
  // the Ink toolbox floats near the foot of the window, free to drag; on a tablet, where the ribbon is a
  // reach away from the pen, it shows from the start, above the atom keypad
  const pad = tablet(), [wide, high] = typeof innerWidth === 'number' ? [innerWidth, innerHeight] : [1280, 800];
  places.ink = { ...places.ink, shown: pad, x: Math.max(8, Math.round(wide / 2) - (pad ? 390 : 330)), y: Math.max(90, high - (pad ? 200 : 90)), locked: false };
  // the side panel (Style, Warnings, Analysis) is always shown, floating at the top right of the drawing to start with
  places.details = { shown: true, dock: 'float', x: 900, y: 90, corner: true };
  // the Smart Scheme species list floats beside its scheme until docked (then it is a toolbox, at the right to start with)
  places.smart = { shown: false, dock: 'right', x: 900, y: 140 };
  return { locked: true, places, custom: ['cmd:clean-up', 'cmd:add-frame', 'cmd:fill-rings', 'cmd:highlight', 'cmd:chain-ends'], sideCollapsed: false, sideFloats: true };
}

/**
 * Every toolbox back where it starts (View > Toolboxes > Reset Toolboxes): shown or hidden, docked or floating,
 * open, and locked as they come. What is in them, their names and your own toolboxes are kept.
 */
export function withLayoutReset(st: ToolboxState): ToolboxState {
  const d = defaultToolboxes();
  const places = d.places;
  (st.own ?? []).forEach((b, i) => { places[b.id] = { shown: true, dock: 'float', x: 160 + i * 24, y: 120 + i * 64 }; });
  for (const id of st.removed ?? []) places[id] = { ...places[id], shown: false };
  const { sideByMode: _, sideLayout: _2, ...rest } = st;
  return { ...rest, locked: d.locked, places, sideCollapsed: d.sideCollapsed };
}

/**
 * The toolboxes as the settings keep them: those that came out by themselves for what is selected
 * (`auto`) are kept as put away, so they don't stay out for good when the program stops meanwhile.
 */
export function withoutAuto(st: ToolboxState, auto: Iterable<string>): ToolboxState {
  const places = { ...st.places };
  for (const id of auto) if (places[id]?.shown) places[id] = { ...places[id], shown: false };
  return { ...st, places };
}

/** Toolbox settings read from the settings file, keeping only what makes sense. */
export function parseToolboxes(raw: unknown): ToolboxState {
  const s = defaultToolboxes();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Record<string, unknown>;
  if (typeof r.locked === 'boolean') s.locked = r.locked;
  if (typeof r.sideCollapsed === 'boolean') s.sideCollapsed = r.sideCollapsed;
  if (r.sideByMode && typeof r.sideByMode === 'object') {
    const by: Record<string, boolean> = {};
    for (const [m, v] of Object.entries(r.sideByMode as Record<string, unknown>)) if (/^[a-z]+$/.test(m) && typeof v === 'boolean') by[m] = v;
    s.sideByMode = by;
  }
  if (r.places && typeof r.places === 'object') {
    for (const [id, v] of Object.entries(r.places as Record<string, unknown>)) {
      if (!(TOOLBOX_IDS as readonly string[]).includes(id) || !v || typeof v !== 'object') continue;
      const p = v as Record<string, unknown>;
      const num = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
      s.places[id] = {
        shown: typeof p.shown === 'boolean' ? p.shown : s.places[id].shown,
        dock: DOCKS.includes(p.dock as Dock) ? (p.dock as Dock) : s.places[id].dock,
        x: num(p.x, s.places[id].x), y: num(p.y, s.places[id].y),
        ...(p.collapsed === true ? { collapsed: true } : {}),
        ...(typeof p.locked === 'boolean' ? { locked: p.locked } : {}),
        ...((p.corner === true || p.corner === 'left') && p.dock === 'float' ? { corner: p.corner } : {}),
        ...(p.past === true && p.dock === 'float' ? { past: true } : {}),
      };
    }
  }
  // settings saved while the side panel started docked at the right: it floats there now, once (U4,
  // #633). Docked again after that move (sideFloats is then saved as true), it stays docked (S87)
  if (r.sideFloats !== true && s.places.details.dock === 'right') s.places.details = { ...s.places.details, dock: 'float', corner: true };
  // the side panel can't be hidden (older settings could put it away)
  s.places.details = { ...s.places.details, shown: true };
  // (a divider may come more than once)
  const items = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ITEM.test(x)).filter((x, i, a) => x === 'sep' || a.indexOf(x) === i).slice(0, 200) : null);
  const custom = items(r.custom);
  if (custom) s.custom = custom.filter((x) => !x.startsWith('w:') || x === 'w:looks');
  if (Array.isArray(r.own)) {
    const seen = new Set<string>();
    s.own = [];
    for (const b of r.own as unknown[]) {
      if (!b || typeof b !== 'object') continue;
      const { id, title } = b as Record<string, unknown>;
      if (typeof id !== 'string' || !OWN_ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      s.own.push({ id, title: typeof title === 'string' && title.trim() ? cutAt(title.trim(), 60) : 'Custom Toolbox' });
    }
    if (!s.own.length) delete s.own;
  }
  const known = (id: string) => (TOOLBOX_IDS as readonly string[]).includes(id) || !!s.own?.some((b) => b.id === id);
  if (r.items && typeof r.items === 'object') {
    const by: Record<string, string[]> = {};
    for (const [id, v] of Object.entries(r.items as Record<string, unknown>)) { const l = items(v); if (l && id !== 'custom' && known(id) && isEditable(id)) by[id] = l; }
    if (Object.keys(by).length) s.items = by;
  }
  if (r.titles && typeof r.titles === 'object') {
    const by: Record<string, string> = {};
    for (const [id, v] of Object.entries(r.titles as Record<string, unknown>)) if ((TOOLBOX_IDS as readonly string[]).includes(id) && typeof v === 'string' && v.trim()) by[id] = cutAt(v.trim(), 60);
    if (Object.keys(by).length) s.titles = by;
  }
  // (toolbox ids, not button items: the item pattern would turn every one of them away)
  const removed = Array.isArray(r.removed) ? [...new Set(r.removed.filter((id): id is string => typeof id === 'string' && (TOOLBOX_IDS as readonly string[]).includes(id) && !KEEP.includes(id)))] : null;
  if (removed?.length) s.removed = removed;
  const order = Array.isArray(r.order) ? [...new Set((r.order as unknown[]).filter((x): x is string => typeof x === 'string' && known(x)))] : [];
  if (order.length) s.order = order;
  if (r.flyouts && typeof r.flyouts === 'object') {
    const by: Record<string, string[]> = {};
    for (const [id, v] of Object.entries(r.flyouts as Record<string, unknown>)) {
      const l = Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[^\s"'<>`]{1,80}$/.test(x)))].slice(0, 400) : null;
      if (l && /^[\w-]{1,40}$/.test(id)) by[id] = l;
    }
    if (Object.keys(by).length) s.flyouts = by;
  }
  if (Array.isArray(r.ownFlyouts)) {
    const own = (r.ownFlyouts as unknown[]).filter((x): x is OwnBox => !!x && typeof x === 'object' && isOwnFlyout(String((x as OwnBox).id)) && typeof (x as OwnBox).title === 'string')
      .map((x) => ({ id: x.id, title: cutAt(x.title, 60) })).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i).slice(0, MAX_OWN_FLYOUTS);
    if (own.length) s.ownFlyouts = own;
  }
  if (r.jiggle === false) s.jiggle = false;
  const sideLayout = parseSideLayouts(r.sideLayout);
  if (sideLayout) s.sideLayout = sideLayout;
  if (typeof r.stripHeight === 'number' && isFinite(r.stripHeight)) s.stripHeight = Math.min(4000, Math.max(STRIP_MIN, Math.round(r.stripHeight)));
  const grids = (v: unknown, valid: (k: string) => boolean, ok: (id: string) => boolean): Record<string, Grid> | undefined => {
    if (!v || typeof v !== 'object') return undefined;
    const by: Record<string, Grid> = {};
    for (const [id, g] of Object.entries(v as Record<string, unknown>)) { const p = ok(id) ? parseGrid(g, valid) : null; if (p) by[id] = p; }
    return Object.keys(by).length ? by : undefined;
  };
  const boxGrids = grids(r.grids, (k) => ITEM.test(k), (id) => known(id) && isEditable(id));
  if (boxGrids) s.grids = boxGrids;
  const flyGrids = grids(r.flyGrids, (k) => /^[^\s"'<>`]{1,80}$/.test(k), (id) => /^[\w-]{1,40}$/.test(id));
  if (flyGrids) s.flyGrids = flyGrids;
  if (r.overflow && typeof r.overflow === 'object') {
    const by: Record<string, Overflow> = {};
    for (const [id, v] of Object.entries(r.overflow as Record<string, unknown>)) if (known(id) && (v === 'scroll' || v === 'wrap')) by[id] = v;
    if (Object.keys(by).length) s.overflow = by;
  }
  // a toolbox of your own goes where the settings say, or floats
  for (const b of s.own ?? []) {
    const p = (r.places as Record<string, Record<string, unknown>> | undefined)?.[b.id];
    const num = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
    s.places[b.id] = {
      shown: typeof p?.shown === 'boolean' ? p.shown : true,
      dock: DOCKS.includes(p?.dock as Dock) ? (p!.dock as Dock) : 'float',
      x: num(p?.x, 160), y: num(p?.y, 120),
      ...(p?.collapsed === true ? { collapsed: true } : {}),
      ...(typeof p?.locked === 'boolean' ? { locked: p.locked } : {}),
      ...(p?.past === true && (p.dock ?? 'float') === 'float' ? { past: true } : {}),
    };
  }
  for (const id of s.removed ?? []) s.places[id] = { ...s.places[id], shown: false };
  // (settings saved before the Locked button was worked out again on every change)
  return withLockedCounted(s);
}

// ---------------------------------------------------------------- changing the toolboxes (Customize Toolboxes)

/** The buttons in a toolbox, in order: as changed, or as it comes (`given`). */
export function boxItems(st: ToolboxState, id: string, given: readonly string[] = []): string[] {
  if (id === 'custom') return st.custom;
  return st.items?.[id] ?? (isOwnBox(id) ? [] : [...given]);
}

/**
 * The toolboxes without buttons, palettes and fly-out tools the app no longer has (a palette taken
 * off the tool bar, a template hidden): kept in old settings, they would show as empty cells.
 * `item` says whether a toolbox button is still there, `tool` whether a fly-out still has a tool,
 * `palette` whether the app still has a fly-out palette.
 */
export function withoutGoneItems(st: ToolboxState, item: (k: string) => boolean, tool: (palette: string, name: string) => boolean, palette: (id: string) => boolean = () => true): ToolboxState {
  const keep = (k: string) => k === 'sep' || item(k);
  const lists = (by: Record<string, string[]> | undefined, ok: (id: string, k: string) => boolean) =>
    by && Object.fromEntries(Object.entries(by).map(([id, l]) => [id, l.filter((k) => ok(id, k))]));
  const grids = (by: Record<string, Grid> | undefined, ok: (id: string, k: string) => boolean) =>
    by && Object.fromEntries(Object.entries(by).map(([id, g]) => [id, withoutGone(g, (k) => ok(id, k))]));
  // a fly-out left with nothing (its palette gone) goes back to what it comes with; one emptied on
  // purpose (Customize Toolboxes, every tool taken off) stays empty
  const full = (v: string[] | Grid) => (Array.isArray(v) ? v : v.cells).some((k) => k);
  // (and an empty entry of a palette the app no longer has goes, emptied on purpose or not: kept, it
  // would stay for good. One with tools still in it is left alone)
  const some = <T extends string[] | Grid>(by: Record<string, T> | undefined, before: Record<string, T> | undefined) =>
    by && Object.fromEntries(Object.entries(by).filter(([id, v]) => full(v) || (palette(id) && (!before || !full(before[id])))));
  const out: ToolboxState = { ...st, custom: st.custom.filter(keep) };
  if (st.items) out.items = lists(st.items, (_, k) => keep(k));
  if (st.grids) out.grids = grids(st.grids, (_, k) => keep(k));
  if (st.flyouts) out.flyouts = some(lists(st.flyouts, tool), st.flyouts);
  if (st.flyGrids) out.flyGrids = some(grids(st.flyGrids, tool), st.flyGrids);
  return out;
}

/** The toolboxes with tools that have a new name (`names`: old to new) under that name, each once in a toolbox or fly-out. */
export function withRenamedTools(st: ToolboxState, names: ReadonlyMap<string, string>): ToolboxState {
  const now = (k: string) => (k.startsWith('tool:') ? 'tool:' + (names.get(k.slice(5)) ?? k.slice(5)) : names.get(k) ?? k);
  // (one renamed to what is there already goes; a grid's cell is then empty)
  const again = (l: readonly (string | null)[], k: string | null, i: number) => k !== null && now(k) !== k && l.some((o, j) => o !== null && now(o) === now(k) && (j < i || o === now(k)));
  const list = (l: string[]) => l.filter((k, i) => !again(l, k, i)).map(now);
  const each = <T>(by: Record<string, T> | undefined, f: (v: T) => T) => by && Object.fromEntries(Object.entries(by).map(([id, v]) => [id, f(v)]));
  const grid = (g: Grid): Grid => ({ ...g, cells: g.cells.map((k, i) => (k === null || again(g.cells, k, i) ? null : now(k))) });
  const out: ToolboxState = { ...st, custom: list(st.custom) };
  if (st.items) out.items = each(st.items, list);
  if (st.grids) out.grids = each(st.grids, grid);
  if (st.flyouts) out.flyouts = each(st.flyouts, list);
  if (st.flyGrids) out.flyGrids = each(st.flyGrids, grid);
  return out;
}

/** A toolbox's buttons changed. */
export function withItems(st: ToolboxState, id: string, items: string[]): ToolboxState {
  if (id === 'custom') return { ...st, custom: items };
  return { ...st, items: { ...st.items, [id]: items } };
}

/** A toolbox's buttons back as they come. */
export function withItemsReset(st: ToolboxState, id: string, given: readonly string[] = []): ToolboxState {
  const grids = { ...st.grids };
  delete grids[id];
  if (id === 'custom') return { ...st, custom: [...given], grids };
  const items = { ...st.items };
  delete items[id];
  return { ...st, items, grids };
}

/** A fly-out palette's tools changed, or back as they come (null). */
export function withFlyout(st: ToolboxState, palette: string, tools: string[] | null): ToolboxState {
  const flyouts = { ...st.flyouts };
  const flyGrids = { ...st.flyGrids };
  // (a list of tools sets the grid aside: it is laid out again from the list)
  delete flyGrids[palette];
  if (tools) flyouts[palette] = tools; else delete flyouts[palette];
  return { ...st, flyouts, flyGrids };
}

/** The most fly-outs of your own there can be (more are dropped when the settings are read). */
export const MAX_OWN_FLYOUTS = 100;
/** Whether another fly-out of your own can be made (no more than are kept when the settings are read again). */
export const ownFlyoutRoom = (st: ToolboxState): boolean => (st.ownFlyouts?.length ?? 0) < MAX_OWN_FLYOUTS;

/**
 * A new fly-out of your own holding `cells` (tool names, or "cmd:name" for a command), named
 * "Fly-out N" unless a title is given. Check ownFlyoutRoom first.
 */
export function withNewFlyout(st: ToolboxState, cells: readonly string[] = [], title?: string, id = `fly-${Date.now().toString(36)}`): { state: ToolboxState; id: string } {
  const own = st.ownFlyouts ?? [];
  const names = new Set(own.map((f) => f.title));
  let n = own.length + 1;
  while (names.has(`Fly-out ${n}`)) n++;
  const state: ToolboxState = { ...st, ownFlyouts: [...own, { id, title: cutAt(title ?? `Fly-out ${n}`, 60) }] };
  if (cells.length) state.flyouts = { ...st.flyouts, [id]: [...cells] };
  return { state, id };
}

/** A fly-out of your own renamed. */
export function withFlyoutTitle(st: ToolboxState, id: string, title: string): ToolboxState {
  const t = cutAt(title.trim(), 60);
  if (!t || !st.ownFlyouts?.some((f) => f.id === id)) return st;
  return { ...st, ownFlyouts: st.ownFlyouts.map((f) => (f.id === id ? { ...f, title: t } : f)) };
}

/** A fly-out of your own deleted: gone from every toolbox, with its layout. */
export function withoutFlyout(st: ToolboxState, id: string): ToolboxState {
  if (!st.ownFlyouts?.some((f) => f.id === id)) return st;
  const key = `pal:${id}`;
  const out: ToolboxState = { ...st, ownFlyouts: st.ownFlyouts.filter((f) => f.id !== id), custom: st.custom.filter((k) => k !== key) };
  if (!out.ownFlyouts!.length) delete out.ownFlyouts;
  if (st.items) out.items = Object.fromEntries(Object.entries(st.items).map(([b, l]) => [b, l.filter((k) => k !== key)]));
  if (st.grids) out.grids = Object.fromEntries(Object.entries(st.grids).map(([b, g]) => [b, { ...g, cells: g.cells.map((k) => (k === key ? null : k)) }]));
  if (st.flyouts) { const f = { ...st.flyouts }; delete f[id]; out.flyouts = f; }
  if (st.flyGrids) { const f = { ...st.flyGrids }; delete f[id]; out.flyGrids = f; }
  return out;
}

/** Every toolbox there is now (the app's, less deleted ones, then your own), in the order they are listed. */
export function boxIds(st: ToolboxState): string[] {
  const ids = [...TOOLBOX_IDS.filter((id) => !st.removed?.includes(id)), ...(st.own ?? []).map((b) => b.id)];
  const at = (id: string) => { const i = st.order?.indexOf(id) ?? -1; return i < 0 ? 1000 + ids.indexOf(id) : i; };
  return ids.sort((a, b) => at(a) - at(b));
}

/** A toolbox's name: your own, or as the app names it (`given`). */
export function boxTitle(st: ToolboxState, id: string, given = ''): string {
  return st.own?.find((b) => b.id === id)?.title ?? st.titles?.[id] ?? given;
}

/** A new toolbox of your own, empty, shown floating. */
export function withNewBox(st: ToolboxState, title: string, at = { x: 160, y: 120 }, id = `own-${Date.now().toString(36)}`): { state: ToolboxState; id: string } {
  while (st.own?.some((b) => b.id === id)) id += 'a';
  const made: ToolboxState = {
    ...st,
    own: [...(st.own ?? []), { id, title: cutAt(title.trim(), 60) || 'Custom Toolbox' }],
    items: { ...st.items, [id]: [] },
    places: { ...st.places, [id]: { shown: true, dock: 'float', x: at.x, y: at.y, locked: false } },
    ...(st.order ? { order: [...st.order, id] } : {}),
  };
  return { state: withLockedCounted(made), id };
}

/** A toolbox renamed (one of the app's keeps the new name in `titles`). */
export function withTitle(st: ToolboxState, id: string, title: string): ToolboxState {
  const t = cutAt(title.trim(), 60);
  if (!t) return st;
  if (isOwnBox(id)) return { ...st, own: st.own?.map((b) => (b.id === id ? { ...b, title: t } : b)) };
  return { ...st, titles: { ...st.titles, [id]: t } };
}

/** A toolbox deleted: one of your own goes for good, one of the app's until Restore. */
export function withoutBox(st: ToolboxState, id: string): ToolboxState {
  if (KEEP.includes(id)) return st;
  const order = st.order?.filter((x) => x !== id);
  if (isOwnBox(id)) {
    const places = { ...st.places };
    delete places[id];
    const items = { ...st.items };
    delete items[id];
    const grids = { ...st.grids };
    delete grids[id];
    return withLockedCounted({ ...st, own: st.own?.filter((b) => b.id !== id), places, items, grids, ...(order ? { order } : {}) });
  }
  return withBoxShown({ ...st, removed: [...new Set([...(st.removed ?? []), id])] }, id, false);
}

/** The app's deleted toolboxes back (hidden, to show from View > Toolboxes), and their names as they come. */
export function withBoxesRestored(st: ToolboxState): ToolboxState {
  return { ...st, removed: undefined, titles: undefined };
}

/** A toolbox moved up (-1) or down (+1) the list. */
export function withBoxMoved(st: ToolboxState, id: string, by: number): ToolboxState {
  const ids = boxIds(st);
  const i = ids.indexOf(id), j = Math.max(0, Math.min(ids.length - 1, i + by));
  if (i < 0 || i === j) return st;
  ids.splice(j, 0, ...ids.splice(i, 1));
  return { ...st, order: ids };
}

/** A list with one entry moved from `from` to before what is now at `to` (after taking it out). */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const n = list.slice();
  const [x] = n.splice(from, 1);
  n.splice(Math.max(0, Math.min(n.length, to)), 0, x);
  return n;
}

/** A button put in a list at `at`: one already there moves (a divider can be there more than once). */
export function inserted(list: readonly string[], key: string, at: number): string[] {
  const i = key === 'sep' ? -1 : list.indexOf(key);
  if (i >= 0) return moved(list, i, i < at ? at - 1 : at);
  const n = list.slice();
  n.splice(Math.max(0, Math.min(n.length, at)), 0, key);
  return n;
}

/**
 * Where a toolbox dropped at (x, y) goes: a dock when near an edge of the drawing, else floating there.
 * With `free` (Ctrl held) it always floats, so it can sit right at an edge.
 */
export function dropTarget(x: number, y: number, work: { left: number; top: number; right: number; bottom: number }, edge = 44, free = false): Dock {
  if (free) return 'float';
  if (x < work.left + edge) return 'left';
  if (x > work.right - edge) return 'right';
  if (y < work.top + edge) return 'top';
  if (y > work.bottom - edge) return 'bottom';
  return 'float';
}

/** What a toolbox shows, as the app knows it. */
export interface ToolboxDef {
  /** One of TOOLBOX_IDS, or a toolbox of your own ("own-…"). */
  id: string;
  title: string;
  /** How to use it, shown on an "i" beside the title (instead of a line of help in the box). */
  info?: string;
  /** Fill the toolbox's body; `vertical` when it is docked at the left or right. */
  build(body: HTMLElement, vertical: boolean): void;
}

export interface ToolboxHooks {
  get(): ToolboxState;
  set(s: ToolboxState): void;
  /** The drawing area, whose edges are the docks' drop zones. */
  work(): HTMLElement;
  /** Open Customize Toolboxes, at a toolbox. */
  customize(id?: string): void;
  /** Whether a toolbox is folded, when the app keeps that itself (the side panel, per mode). */
  folded?(id: string): boolean | undefined;
  /** Fold or open a toolbox the app folds itself; true when it did. */
  fold?(id: string): boolean;
  /** Show a short message in the status bar. */
  say?(text: string): void;
  /** After the toolboxes are laid out again. */
  rendered?(): void;
}

export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Where a newly shown floating toolbox of size w × h goes: the first place inside the area,
 * scanning down from the top right corner (structures are usually drawn in the middle) and then
 * leftwards, that overlaps none of the boxes already there. The top right corner when none is free.
 */
export function freeSpot(w: number, h: number, area: Box, taken: Box[], gap = 8, step = 16): { x: number; y: number } {
  return clearSpot(w, h, area, taken, gap, step) ?? { x: Math.round(Math.max(area.left + gap, area.right - w - gap)), y: Math.round(area.top + gap) };
}

/** As freeSpot, but null when no place in the area is free. */
export function clearSpot(w: number, h: number, area: Box, taken: Box[], gap = 8, step = 16): { x: number; y: number } | null {
  const clear = (x: number, y: number) => taken.every((t) => x + w + gap <= t.left || x >= t.right + gap || y + h + gap <= t.top || y >= t.bottom + gap);
  const right = area.right - w - gap, bottom = area.bottom - h - gap;
  for (let x = right; x >= area.left + gap; x -= step) {
    for (let y = area.top + gap; y <= bottom; y += step) if (clear(x, y)) return { x: Math.round(x), y: Math.round(y) };
  }
  return null;
}

/**
 * The open canvas area inside `work`, trimmed clear of visible panes docked inside it
 * (the slide list, outline or shape library on the left—or along the top in a narrow window—and
 * the chart pane or Slide Master panel on the right), so corner-anchored floating toolboxes
 * sit over the canvas instead of covering those panes.
 */
export function workArea(work: Box, leftPanes: readonly Box[], rightPanes: readonly Box[], least: { w: number; h: number } = { w: 0, h: 0 }): Box {
  let { left, top, right, bottom } = work;
  const width = right - left, height = bottom - top;
  // (a pane that would leave the canvas less than `least`, the room the toolbox being placed needs, as the slide
  // list along the top of a short window, is covered instead: a toolbox pushed past it would run off the window or
  // over the status bar. With no toolbox to measure, a pane is covered when it would leave less than this share)
  const ROOM = 0.4;
  const roomH = least.h > 0 ? least.h : ROOM * height, roomW = least.w > 0 ? least.w : ROOM * width;
  for (const p of leftPanes) {
    const pw = p.right - p.left, ph = p.bottom - p.top;
    if (pw <= 0 || ph <= 0) continue;
    if (width > 0 && pw >= width * 0.8 && p.top <= top + 4 && p.bottom > top && p.bottom < bottom) {
      if (bottom - p.bottom >= roomH) top = Math.max(top, p.bottom);
    } else if (p.left <= left + 4 && p.right > left && p.right < right) {
      if (right - p.right >= roomW) left = Math.max(left, p.right);
    }
  }
  // (outermost first: a pane only touches the edge once the one beyond it is trimmed off, as the
  // chart pane beside the Slide Master panel)
  for (const p of [...rightPanes].sort((a, b) => b.right - a.right)) {
    const pw = p.right - p.left, ph = p.bottom - p.top;
    if (pw <= 0 || ph <= 0) continue;
    if (p.right >= right - 4 && p.left > left && p.left < right && p.left - left >= roomW) right = Math.min(right, p.left);
  }
  return { left, top, right: Math.max(left, right), bottom: Math.max(top, bottom) };
}

const DOCK_LABEL: Record<Dock, string> = { left: 'Dock Left', right: 'Dock Right', top: 'Dock at the Top', bottom: 'Dock at the Bottom', float: 'Float' };

/** What a toolbox's × says it does (it names the toolbox, so it changes when the toolbox is renamed). */
export const hideTip = (title: string): string => `Hide ${title} (View ▸ Toolboxes shows it again)`;

export class Toolboxes {
  private frames = new Map<string, HTMLElement>();
  private toldLocked = false;
  private docks: Record<Exclude<Dock, 'float'>, HTMLElement>;

  /** `defs` gives the toolboxes there are now (your own come and go), with their names as they are now. */
  constructor(private defs: () => ToolboxDef[], private hooks: ToolboxHooks) {
    this.docks = {
      left: document.getElementById('dock-left')!, right: document.getElementById('dock-right')!,
      top: document.getElementById('dock-top')!, bottom: document.getElementById('dock-bottom')!,
    };
    window.addEventListener('resize', () => this.keepOnScreen());
    // (and when the drawing's area changes or moves without the window changing size: another kind of
    // tab, whose ribbon is taller, the ribbon folded, the menu bar or the file tabs' row turned on or
    // onto a line of their own, so a toolbox kept at a corner never sits over the ribbon or under the
    // status bar. The rows above the drawing are watched too, since they move it without resizing it)
    if (typeof ResizeObserver !== 'undefined') {
      this.rowWatch = new ResizeObserver(() => this.keepOnScreen());
      queueMicrotask(() => this.watchRows());
    }
    document.addEventListener('chrome-moved', () => { this.watchRows(); requestAnimationFrame(() => this.keepOnScreen()); });
  }

  private rowWatch: ResizeObserver | null = null;
  private watched = new WeakSet<Element>();
  /** Watch the drawing's area, docked panes inside it, and the rows above it (ribbons are made as their kind of tab first opens). */
  private watchRows(): void {
    if (!this.rowWatch) return;
    for (const el of [this.hooks.work(), ...document.querySelectorAll('body > header, #tabs, .ribbon, #canvas-host, #slide-list, #slide-outline, #design-lib, #master-panel, #chart-pane, #split-pane'), this.frames.get('details')]) {
      if (el && !this.watched.has(el)) { this.watched.add(el); this.rowWatch.observe(el); }
    }
  }

  /** Show every toolbox where the settings say (building them again, so their contents are up to date). */
  render(): void {
    const st = this.hooks.get();
    const defs = this.defs();
    // toolboxes deleted go
    for (const [id, f] of this.frames) if (!defs.some((d) => d.id === id)) { f.remove(); this.frames.delete(id); }
    for (const def of defs) {
      const place = st.places[def.id];
      let f = this.frames.get(def.id);
      if (!place?.shown) { f?.remove(); continue; }
      if (!f) { f = this.frame(def); this.frames.set(def.id, f); }
      // (renamed in Customize Toolboxes)
      { const t = f.querySelector<HTMLElement>('.tb-title')!; t.textContent = def.title; t.title = def.title; }
      f.setAttribute('aria-label', def.title);
      const head = f.querySelector<HTMLElement>(':scope > .tb-head');
      if (head) head.title = `${def.title} — Drag to move: to an edge of the drawing to dock it, anywhere else to float. Hold Ctrl to float it at an edge. Right-click for more.`;
      const vertical = place.dock === 'left' || place.dock === 'right';
      f.classList.toggle('vertical', vertical);
      f.classList.toggle('floating', place.dock === 'float');
      const folded = this.hooks.folded?.(def.id) ?? !!place.collapsed;
      f.classList.toggle('collapsed', folded);
      const locked = boxLocked(st, def.id);
      f.classList.toggle('locked', locked);
      const fold = f.querySelector<HTMLElement>('.tb-fold');
      if (fold) { fold.textContent = folded ? '▸' : '▾'; fold.title = folded ? `Open ${def.title} out` : `Collapse ${def.title} to its title`; }
      const close = f.querySelector<HTMLElement>('.tb-close');
      if (close) { close.title = hideTip(def.title); close.setAttribute('aria-label', close.title); }
      const tab = f.querySelector<HTMLElement>('.tb-tab-fold');
      if (tab) { tab.title = `Collapse ${def.title} to its title`; tab.setAttribute('aria-label', tab.title); }
      for (const lock of f.querySelectorAll<HTMLElement>(':scope > :is(.tb-head, .tb-tab) > .tb-lock')) { lock.innerHTML = lockIcon(locked, 14); lock.title = locked ? `Lock this toolbox's place (locked). Click to unlock it, then drag it by its title. The drawing itself is never locked.` : `Lock this toolbox's place (unlocked: drag it by its title). Click to lock it where it is.`; lock.setAttribute('aria-pressed', String(locked)); }
      f.dataset.dock = place.dock;
      if (def.id === 'details') f.style.setProperty('--strip-h', `${stripHeight(st, innerHeight)}px`);
      // the drawing tools keep their docked columns when they float, so their title goes above the
      // buttons as when docked, rather than making the box as wide as a one-line title bar
      const upright = vertical || (place.dock === 'float' && def.id === 'main');
      f.classList.toggle('upright', upright);
      const body = f.querySelector<HTMLElement>('.tb-body')!;
      body.replaceChildren();
      def.build(body, upright);
      if (place.dock === 'float') {
        document.body.append(f);
        f.style.left = `${place.x}px`;
        f.style.top = `${place.y}px`;
        if (place.corner && f.offsetWidth) this.toCorner(f);
      } else {
        f.style.left = f.style.top = '';
        this.docks[place.dock].append(f);
      }
    }
    // the docks keep the order the toolboxes are listed in
    const order = boxIds(st);
    for (const d of Object.values(this.docks)) {
      const kids = [...d.children] as HTMLElement[];
      kids.sort((a, b) => order.indexOf(a.dataset.id!) - order.indexOf(b.dataset.id!)).forEach((k) => d.append(k));
    }
    this.keepOnScreen();
    this.hooks.rendered?.();
  }

  /** Put a floating toolbox at the top right of the drawing (where the side panel starts). */
  private toCorner(f: HTMLElement): void {
    const w = this.workRect(f);
    const id = [...this.frames].find(([, g]) => g === f)?.[0];
    const left = id ? this.hooks.get().places[id]?.corner === 'left' : false;
    f.style.left = `${left ? Math.round(w.left + 6) : Math.max(w.left, Math.round(w.right - f.offsetWidth - 6))}px`;
    f.style.top = `${Math.round(w.top + 6)}px`;
  }

  /** Show or hide a toolbox (View > Toolboxes). */
  toggle(id: string, show?: boolean): void {
    const st = this.hooks.get();
    const p = st.places[id];
    if (!p) return;
    const shown = show ?? !p.shown;
    this.change(withBoxShown(st, id, shown));
    this.found.delete(id);
    // (the Ink toolbox comes back where it was left: it goes by the hand that draws)
    if (shown && !p.shown && p.dock === 'float' && id !== 'ink') { this.findRoom(id); this.found.add(id); }
    // a toolbox opened fades in
    if (shown && !p.shown) enter(this.frames.get(id), 'fade');
  }

  /** The toolboxes put in free space as they came out, and not moved by hand since. */
  private found = new Set<string>();

  /**
   * A toolbox put in free space is given a new one when a pane or the Side Panel has come up over it
   * since (the Side Panel fills in just after a selection; the Chart Data pane opens on a double-click).
   */
  private clearFound(): void {
    // (placing one renders the toolboxes, which ends here again: once is enough, wherever it then stands)
    if (this.clearing) return;
    this.clearing = true;
    for (const id of [...this.found]) {
      const f = this.frames.get(id);
      if (!f?.isConnected || !f.offsetWidth || this.hooks.get().places[id]?.dock !== 'float') continue;
      const r = f.getBoundingClientRect();
      const over = [this.frames.get('details'), ...['chart-pane', 'master-panel'].map((x) => document.getElementById(x))]
        .some((el) => { const b = el?.offsetWidth ? el.getBoundingClientRect() : null; return !!b && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top; });
      if (over) this.findRoom(id);
    }
    this.clearing = false;
  }

  private clearing = false;

  /** Move a floating toolbox just shown to free space over the drawing, clear of the other toolboxes. */
  private findRoom(id: string): void {
    const f = this.frames.get(id);
    // (one kept at a corner of the drawing goes back to its corner whenever it is drawn)
    if (!f?.isConnected || this.hooks.get().places[id]?.corner) return;
    // (measured at the left, where it has its full width: beside the window's right edge its rows would wrap)
    const now = f.getBoundingClientRect(), was = f.style.left;
    f.style.left = '0px';
    const r = f.getBoundingClientRect();
    f.style.left = was;
    const taken = [...this.frames.entries()].filter(([k, g]) => k !== id && g.isConnected && g.classList.contains('floating')).map(([, g]) => g.getBoundingClientRect());
    const area = this.workRect(f), side = id === 'details' ? [] : this.sideColumn();
    const { x, y } = clearSpot(r.width, r.height, area, [...taken, ...side]) ?? freeSpot(r.width, r.height, area, taken);
    // (no room anywhere: left where it is, not placed again and again)
    if (Math.abs(x - now.left) >= 1 || Math.abs(y - now.top) >= 1) this.place(id, { x, y, past: undefined });
  }

  /**
   * The column the floating side panel takes, down to the bottom of the drawing: hidden while nothing
   * is selected, and as tall as what is selected needs, it would come up over a toolbox put there.
   */
  private sideColumn(): Box[] {
    const p = this.hooks.get().places.details, f = this.frames.get('details');
    if (!p?.shown || p.dock !== 'float' || !f?.isConnected || this.hooks.folded?.('details')) return [];
    // (measured as it is when shown: ss-asked shows it with nothing selected)
    const asked = f.classList.contains('ss-asked');
    f.classList.add('ss-asked');
    const at = f.getBoundingClientRect(), width = f.offsetWidth, area = this.workRect(f);
    if (!asked) f.classList.remove('ss-asked');
    if (!width) return [];
    const left = p.corner === 'left' ? area.left + 6 : p.corner ? area.right - width - 6 : at.left;
    return [{ left, right: left + width, top: p.corner ? area.top : at.top, bottom: area.bottom }];
  }

  isShown(id: string): boolean {
    return !!this.hooks.get().places[id]?.shown;
  }

  /** Lock or unlock every toolbox (the big Locked button). */
  setLocked(locked: boolean): void {
    this.change(withAllLocked(this.hooks.get(), locked));
  }

  /** Lock or unlock one toolbox (its own padlock). */
  setBoxLocked(id: string, locked: boolean): void {
    this.change(withBoxLocked(this.hooks.get(), id, locked));
  }

  /** Fold a toolbox up to its title bar, or open it out again. */
  fold(id: string, collapsed?: boolean): void {
    if (this.hooks.fold?.(id)) return;
    const p = this.hooks.get().places[id];
    if (p) this.place(id, { collapsed: (collapsed ?? !p.collapsed) || undefined });
  }

  /** Every toolbox back where it starts (View > Toolboxes > Reset Toolboxes). */
  reset(): void {
    this.change(withLayoutReset(this.hooks.get()));
  }

  /** Fold the side panel to a strip at the right, or open it again, in one mode. */
  setSideCollapsed(mode: string, collapsed: boolean): void {
    this.change(withSideFolded(this.hooks.get(), mode, collapsed));
  }

  /** Show a toolbox at a place (a dock, or floating at x, y). */
  put(id: string, p: Partial<BoxPlace>): void {
    this.place(id, { ...p, shown: true });
  }

  private place(id: string, p: Partial<BoxPlace>): void {
    const st = this.hooks.get();
    this.change(withLockedCounted({ ...st, places: { ...st.places, [id]: { ...st.places[id], ...p } } }));
  }

  private change(s: ToolboxState): void {
    this.hooks.set(s);
    this.render();
  }

  private frame(def: ToolboxDef): HTMLElement {
    const f = document.createElement('section');
    f.className = 'toolbox';
    f.dataset.id = def.id;
    f.setAttribute('aria-label', def.title);
    const head = document.createElement('div');
    head.className = 'tb-head';
    head.title = 'Drag to move: to an edge of the drawing to dock it, anywhere else to float. Hold Ctrl to float it at an edge. Right-click for more.';
    const grip = document.createElement('span');
    grip.className = 'tb-grip';
    grip.textContent = '⋮⋮';
    const name = document.createElement('span');
    name.className = 'tb-title';
    name.textContent = def.title;
    name.title = def.title; // the full name when a narrow header cuts it short
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tb-close';
    close.textContent = '×';
    close.title = hideTip(def.title);
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => this.toggle(def.id, false));
    // fold the box up to its title, and lock or unlock it, from the title bar
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'tb-fold';
    fold.addEventListener('click', () => this.fold(def.id));
    const lock = document.createElement('button');
    lock.type = 'button';
    lock.className = 'tb-lock';
    lock.addEventListener('click', () => this.setBoxLocked(def.id, !boxLocked(this.hooks.get(), def.id)));
    head.append(grip, name);
    if (def.info) head.append(infoIcon(def.info, 'tb-info'));
    head.append(lock, fold, close);
    // a locked docked box hides its title bar, so this slim strip folds it instead (folded, the title
    // shows again to open it) and keeps its padlock showing: a rail down its left end when docked along
    // the top or bottom (no row over its buttons), a slim row over them when docked down a side
    const tab = document.createElement('div');
    tab.className = 'tb-tab';
    const tabLock = document.createElement('button');
    tabLock.type = 'button';
    tabLock.className = 'tb-lock';
    tabLock.addEventListener('click', () => this.setBoxLocked(def.id, !boxLocked(this.hooks.get(), def.id)));
    const tabFold = document.createElement('button');
    tabFold.type = 'button';
    tabFold.className = 'tb-tab-fold';
    tabFold.textContent = '▴';
    tabFold.addEventListener('click', () => this.fold(def.id, true));
    // (the side panel folds by its own button, #side-fold)
    tab.append(tabLock, ...(def.id === 'details' ? [] : [tabFold]));
    const body = document.createElement('div');
    body.className = 'tb-body';
    f.append(head, tab, body);
    if (def.id === 'details') this.stripEdge(f, body);
    // (the header's buttons drag it too once the pointer moves, so a narrow header full of buttons,
    // the upright Drawing Tools, can still be moved; a press that doesn't move is the button's click)
    head.addEventListener('pointerdown', (e) => {
      if (!dragPress(e)) return;
      const onButton = !!(e.target as Element).closest('button');
      if (onButton && boxLocked(this.hooks.get(), def.id)) return;
      this.drag(def.id, f, e, onButton);
    });
    // right-click the title, or the box round its buttons (a locked docked box has no title showing)
    f.addEventListener('contextmenu', (e) => {
      if ((e.target as Element).closest('.tb-body button, .tb-body input, .tb-body select')) return;
      e.preventDefault();
      // (its name as it is now: it may have been renamed since this frame was made)
      this.menu(this.defs().find((d) => d.id === def.id) ?? def, e.clientX, e.clientY);
    });
    return f;
  }

  /**
   * Docked along the top or bottom, the side panel is a strip across the window (its sections side by side,
   * scrolling sideways): its inner edge drags it taller or shorter, kept with the settings. The wheel scrolls it
   * sideways there too, where there is nothing to scroll up and down.
   */
  private stripEdge(f: HTMLElement, body: HTMLElement): void {
    const edge = document.createElement('div');
    edge.className = 'tb-strip-edge';
    edge.setAttribute('role', 'separator');
    edge.setAttribute('aria-orientation', 'horizontal');
    edge.title = 'Drag to make the side panel taller or shorter (double-click: back to its first height)';
    f.append(edge);
    const docked = () => f.dataset.dock === 'top' || f.dataset.dock === 'bottom';
    const keep = (h: number) => {
      const st = this.hooks.get();
      this.hooks.set({ ...st, stripHeight: Math.round(h) });
      f.style.setProperty('--strip-h', `${stripHeight(this.hooks.get(), innerHeight)}px`);
    };
    edge.addEventListener('pointerdown', (e) => {
      if (!dragPress(e) || !docked()) return;
      e.preventDefault();
      const from = e.clientY;
      const start = body.getBoundingClientRect().height;
      const sign = f.dataset.dock === 'top' ? 1 : -1;
      const height = (y: number) => stripHeight({ stripHeight: start + sign * (y - from) }, innerHeight);
      edge.setPointerCapture(e.pointerId);
      edge.classList.add('dragging');
      const move = (ev: PointerEvent) => f.style.setProperty('--strip-h', `${height(ev.clientY)}px`);
      const up = (ev: PointerEvent) => {
        edge.removeEventListener('pointermove', move);
        edge.removeEventListener('pointerup', up);
        edge.removeEventListener('pointercancel', up);
        edge.classList.remove('dragging');
        // (a drag the browser called off keeps the height it had: nothing is saved)
        if (ev.type === 'pointercancel') { f.style.setProperty('--strip-h', `${stripHeight(this.hooks.get(), innerHeight)}px`); return; }
        keep(height(ev.clientY));
        window.dispatchEvent(new Event('resize'));
      };
      edge.addEventListener('pointermove', move);
      edge.addEventListener('pointerup', up);
      edge.addEventListener('pointercancel', up);
    });
    edge.addEventListener('dblclick', () => { if (docked()) { keep(STRIP_HEIGHT); window.dispatchEvent(new Event('resize')); } });
    body.addEventListener('wheel', (e) => {
      if (!docked() || e.shiftKey || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      // a list or box inside that scrolls up and down keeps the wheel
      for (let el = e.target as HTMLElement | null; el && el !== body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      }
      if (body.scrollWidth <= body.clientWidth) return;
      e.preventDefault();
      body.scrollLeft += wheelBy(e, body)[1];
    }, { passive: false });
  }

  /** The toolbox's own menu: dock it, float it, lock it or all of them, hide it. */
  private menu(def: ToolboxDef, x: number, y: number): void {
    const st = this.hooks.get();
    const items: MenuItem[] = [
      ...DOCKS.map((d) => ({ cmd: `tbx:${d}`, label: DOCK_LABEL[d] })), null,
      { cmd: 'tbx:lock', label: boxLocked(st, def.id) ? `Unlock ${def.title}` : `Lock ${def.title}` },
      { cmd: 'tbx:lock-all', label: st.locked ? 'Unlock All Toolboxes' : 'Lock All Toolboxes' },
      { cmd: 'tbx:fold', label: (this.hooks.folded?.(def.id) ?? st.places[def.id]?.collapsed) ? 'Expand' : 'Collapse' },
      { cmd: 'tbx:customize', label: isEditable(def.id) ? 'Customize This Toolbox…' : 'Customize Toolboxes…' },
      ...(def.id === 'details' ? [] : [{ cmd: 'tbx:hide', label: `Hide ${def.title}` }]),
    ];
    showContextMenu(x, y, items, {
      key: () => undefined,
      run: (cmd) => {
        const what = cmd.slice(4);
        if (what === 'lock') this.setBoxLocked(def.id, !boxLocked(st, def.id));
        else if (what === 'lock-all') this.setLocked(!st.locked);
        else if (what === 'hide') this.toggle(def.id, false);
        else if (what === 'fold') this.fold(def.id);
        else if (what === 'customize') this.hooks.customize(def.id);
        else if (DOCKS.includes(what as Dock)) {
          const r = this.frames.get(def.id)?.getBoundingClientRect();
          this.place(def.id, what === 'float' && r ? { dock: 'float', x: Math.round(r.left + 24), y: Math.round(r.top + 24), corner: undefined, past: undefined } : { dock: what as Dock, corner: undefined, past: undefined });
        }
      },
    });
  }

  /** Drag a toolbox by its title: it follows the pointer, and the dock it would go to lights up. */
  private drag(id: string, f: HTMLElement, e: PointerEvent, fromButton = false): void {
    if (boxLocked(this.hooks.get(), id)) {
      // say once why nothing moves
      if (!this.toldLocked) this.hooks.say?.('This toolbox is locked in place. Click its padlock, or the Locked button at the top, to move it.');
      this.toldLocked = true;
      return;
    }
    // (a button keeps its own press: only a plain header press stops the browser's selection)
    if (!fromButton) e.preventDefault();
    const r = f.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    let moved = false;
    let target: Dock = 'float';
    const work = this.hooks.work();
    // the window hears the pointer (moving the toolbox out of its dock would lose a capture)
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
      if (!moved) {
        moved = true;
        // lift it out of its dock while it moves
        f.classList.add('dragging', 'floating');
        f.classList.remove('vertical');
        // (whole while it moves: a short room below where it was is no limit where it goes)
        f.style.maxHeight = '';
        document.body.append(f);
      }
      f.style.left = `${m.clientX - dx}px`;
      f.style.top = `${m.clientY - dy}px`;
      const w = work.getBoundingClientRect();
      // (Ctrl held: it floats wherever it is let go, even at an edge)
      target = dropTarget(m.clientX, m.clientY, w, undefined, m.ctrlKey || m.metaKey);
      for (const [d, el] of Object.entries(this.docks)) el.classList.toggle('drop', d === target);
    };
    const up = (ev?: Event) => {
      // (one drag, by the pointer that started it)
      if (ev && (ev as PointerEvent).pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      for (const el of Object.values(this.docks)) el.classList.remove('drop');
      f.classList.remove('dragging');
      if (!moved) return;
      // (dragged by one of its buttons: the click the release makes is not a press of that button)
      if (fromButton) {
        const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      }
      // a drag the system cancelled: the toolbox goes back where it was
      if (ev?.type === 'pointercancel') { this.render(); return; }
      const fr = f.getBoundingClientRect();
      this.found.delete(id);
      const w = work.getBoundingClientRect();
      const past = fr.left < w.left || fr.right > w.right || undefined;
      this.place(id, target === 'float' ? { dock: 'float', x: Math.round(fr.left), y: Math.round(fr.top), corner: undefined, past } : { dock: target, corner: undefined, past: undefined });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /**
   * The open canvas area inside `work`, clear of visible side panes (a corner-anchored toolbox stays clear of them).
   * `f`: the toolbox being placed; a pane is covered rather than avoided when the room beside or below it is too
   * small for that toolbox's title and a row of its tools.
   */
  private workRect(f?: HTMLElement): DOMRect {
    // (split screen: the side with the drawing, never the other tab's; the canvas beside a document or
    // sheet is inside the split's own pane)
    const split = document.getElementById('split-pane'), splitShown = !!split && !split.hidden && split.offsetWidth > 0;
    const canvas = document.getElementById('canvas-host');
    const inSplit = splitShown && !!canvas && split.contains(canvas);
    let w = (inSplit ? canvas : this.hooks.work()).getBoundingClientRect();
    if (inSplit) return w;
    // (in a narrow window the other side is below the drawing, or above it)
    const other = splitShown ? split.getBoundingClientRect() : null;
    if (other && other.width >= w.width * 0.8) {
      if (other.top > w.top + 4 && other.top < w.bottom) w = new DOMRect(w.left, w.top, w.width, other.top - w.top);
      else if (other.bottom < w.bottom - 4 && other.bottom > w.top) w = new DOMRect(w.left, other.bottom, w.width, w.bottom - other.bottom);
    }
    const boxes = (ids: readonly string[]): Box[] => ids.flatMap((id) => {
      const el = document.getElementById(id);
      return el && !el.hidden && el.offsetWidth && el.offsetHeight ? [el.getBoundingClientRect()] : [];
    });
    const aside = splitShown ? ['split-pane'] : [];
    const flip = document.body.classList.contains('split-flip');
    const left = boxes([...(flip ? aside : []), 'slide-list', 'slide-outline', 'design-lib']);
    const right = boxes(['chart-pane', 'master-panel', ...(flip ? [] : aside)]);
    if (!left.length && !right.length) return w;
    // (the toolbox's own header, to drag it by, and a row of its tools at their size now, Touch Mode and
    // Toolbox Button Size included; its own width, so it goes beside a pane it fits beside)
    // (and its frame's padding and border, and the 6 px it keeps from the area's edge; folded, the header alone)
    const least = { w: 0, h: 0 };
    if (f?.offsetWidth) {
      const head = f.querySelector<HTMLElement>(':scope > .tb-head')?.offsetHeight ?? 0;
      const body = f.querySelector<HTMLElement>(':scope > .tb-body');
      const rows = body?.offsetHeight ? [...body.querySelectorAll<HTMLElement>('button')].slice(0, 12).map((b) => b.offsetHeight) : [];
      const row = f.classList.contains('collapsed') || !body?.offsetHeight ? 0 : Math.max(0, ...rows) || 40;
      const cs = getComputedStyle(f);
      const frame = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + (parseFloat(cs[k as 'paddingTop']) || 0), 0);
      least.h = head + row + frame + 6 + 2;
      least.w = f.offsetWidth + 12;
    }
    const a = workArea(w, left, right, least);
    return new DOMRect(a.left, a.top, a.right - a.left, a.bottom - a.top);
  }

  /**
   * Floating toolboxes stay over the drawing when the window gets smaller, clear of the docks and of each
   * other, and go back to where they were put when it is larger again (their saved places don't change).
   */
  keepOnScreen(): void {
    this.watchRows();
    const st = this.hooks.get();
    // (the bottom of the drawing's area: a floating toolbox never hangs over the status bar below it,
    // whose buttons must stay in reach; a short window gives it a scroll bar instead)
    const work = this.hooks.work()?.getBoundingClientRect();
    const bottom = work?.bottom || innerHeight;
    const settled: Box[] = [], moved: { f: HTMLElement; w: number; h: number }[] = [];
    for (const [id, f] of this.frames) {
      if (!f.classList.contains('floating') || !f.isConnected) { if (f.style.maxHeight) f.style.maxHeight = ''; continue; }
      // (a toolbox hidden for now, in another kind of tab, has no size to place by: it keeps its place)
      if (!f.offsetWidth) continue;
      // (at least its title shows above the status bar, to drag it by: a big one in Touch Mode)
      const least = Math.max(40, titleHeight(f) + 8);
      if (st.places[id]?.corner) {
        this.toCorner(f);
        // (a drawing area shorter than the title, in a short window in Touch Mode: the title moves up
        // over the rows above rather than down over the status bar, as a toolbox placed by hand does)
        const top = f.getBoundingClientRect().top;
        if (top > bottom - least) f.style.top = `${Math.max(0, Math.floor(bottom - least))}px`;
      } else {
        // (one being dragged goes where the pointer takes it)
        if (f.classList.contains('dragging')) continue;
        const p = st.places[id], was = f.getBoundingClientRect();
        // (its own width, measured at the left: near the window's right edge its rows would wrap)
        f.style.left = '0px';
        const w = f.offsetWidth, x0 = p?.x ?? was.left, y0 = p?.y ?? was.top;
        // (one wider than the drawing's area, or put past its edge by hand, keeps inside the window)
        const inside = !!work && !p?.past && w <= work.right - work.left;
        const lo = inside ? work.left : 0, hi = (inside ? work.right : innerWidth) - w;
        const x = Math.max(lo, Math.min(x0, hi)), y = Math.max(0, Math.min(y0, bottom - least));
        f.style.left = `${x}px`;
        f.style.top = `${y}px`;
        if (x !== x0 || y !== y0) moved.push({ f, w, h: f.offsetHeight });
      }
      const room = `${Math.max(least, Math.floor(bottom - f.getBoundingClientRect().top))}px`;
      if (f.style.maxHeight !== room) f.style.maxHeight = room;
      if (!moved.some((m) => m.f === f) && f.dataset.id !== 'details') settled.push(f.getBoundingClientRect());
    }
    if (moved.length) this.spread(moved, settled);
  }

  /** Toolboxes a smaller window has moved, put clear of the others and of the side panel's column where there is room. */
  private spread(moved: { f: HTMLElement; w: number; h: number }[], settled: Box[]): void {
    const over = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const area = this.workRect();
    for (const { f, w, h } of moved) {
      // (the side panel's own column is no obstacle to itself)
      const side = f.dataset.id === 'details' ? [] : this.sideColumn();
      const r = f.getBoundingClientRect(), hits = (boxes: Box[]) => boxes.some((b) => over(r, b));
      const to = hits([...settled, ...side]) ? clearSpot(w, h, area, [...settled, ...side]) ?? (hits(settled) ? clearSpot(w, h, area, settled) : null) : null;
      if (to) {
        f.style.left = `${to.x}px`;
        f.style.top = `${to.y}px`;
        // (all of it fits there)
        f.style.maxHeight = `${Math.floor(area.bottom - to.y)}px`;
      }
      settled.push(f.getBoundingClientRect());
    }
    this.clearFound();
  }
}

/** How tall a toolbox's title is: its title bar's height, or the row's where the title is an end of the row (the Ink toolbox). */
function titleHeight(f: HTMLElement): number {
  return f.querySelector<HTMLElement>(':scope > .tb-head')?.offsetHeight || f.querySelector<HTMLElement>(':scope > .tb-head > .tb-grip')?.offsetHeight || 0;
}

/** A padlock, shut or open, for the lock buttons (in the text colour). */
export function lockIcon(locked: boolean, size = 16): string {
  const shackle = locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.6-1.8';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${shackle}"/></svg>`;
}

// ---------------------------------------------------------------- buttons for commands and tools

/** A button for a menu command, named as in the top menus (with its tick shown as pressed). */
export function commandButton(cmd: string, run: (cmd: string) => void, label?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tb-cmd';
  b.dataset.cmd = cmd;
  const top = topMenuEntry(cmd);
  const name = label ?? top?.label ?? COMMAND_NAMES[cmd] ?? cmd;
  const icon = commandIcon(cmd);
  // an icon when the command has one (its name shows on hover), else the name
  if (icon) { b.innerHTML = icon; b.classList.add('tb-icon'); b.setAttribute('aria-label', name); } else b.textContent = name;
  b.title = top?.label ?? name;
  if (top?.checked != null) b.setAttribute('aria-pressed', String(top.checked));
  b.addEventListener('click', () => {
    run(cmd);
    // a checked command changes its tick: show the new one
    const now = topMenuEntry(cmd);
    if (now?.checked != null) b.setAttribute('aria-pressed', String(now.checked));
  });
  return b;
}

/** Every command in the top menus, by menu, for choosing what goes in your own toolbox. */
export function menuCommands(): { menu: string; items: { cmd: string; label: string }[] }[] {
  const out: { menu: string; items: { cmd: string; label: string }[] }[] = [];
  for (const wrap of document.querySelectorAll<HTMLElement>('header .menu-wrap')) {
    const menu = wrap.querySelector<HTMLElement>(':scope > button')?.textContent?.trim() ?? '';
    const items: { cmd: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const b of wrap.querySelectorAll<HTMLElement>('[data-cmd]')) {
      const cmd = b.dataset.cmd!;
      // (left out of the menus only for being another mode's still counts)
      if (seen.has(cmd) || (b.hidden && !b.dataset.modeHid)) continue;
      seen.add(cmd);
      const e = topMenuEntry(cmd);
      items.push({ cmd, label: e?.label ?? cmd });
    }
    if (items.length) out.push({ menu, items });
  }
  return out;
}

/** A tool, command or palette, as Customize Toolboxes lists it. */
export interface Pickable { key: string; label: string; icon?: string }

/**
 * Where something dragged over a packed grid of buttons goes, as an index among `boxes` (in
 * reading order): before the first box below the pointer, or before the first one in the
 * pointer's row whose middle is right of it; at the end otherwise.
 */
export function slotAt(boxes: readonly Box[], x: number, y: number): number {
  for (let i = 0; i < boxes.length; i++) {
    const r = boxes[i];
    if (y < r.top) return i;
    if (y <= r.bottom && x < (r.left + r.right) / 2) return i;
  }
  return boxes.length;
}

// ---------------------------------------------------------------- grids of buttons (Customize Toolboxes)

/** How wide a toolbox's grid is when made from a list (the drawing tools: two columns, as on the bar). */
const LIST_COLS: Record<string, number> = { main: 2 };

/** The drawing tools are never more than this many columns wide, in any mode or dock (they scroll instead). */
export const MAIN_COLS = 2;

/** A toolbox's buttons on their grid: as set, or laid out from its list (`given`: what it comes with). */
export function boxGrid(st: ToolboxState, id: string, given: readonly string[] = []): Grid {
  const g = st.grids?.[id];
  // (a drawing tools grid made wider before they were held to two columns closes up into two)
  if (g) return id === 'main' ? narrowed(g, MAIN_COLS) : g;
  const list = boxItems(st, id, given);
  // a new toolbox of your own starts as an empty 4 × 3
  if (!list.length) return { cols: 4, rows: 3, cells: Array(12).fill(null) };
  // (as wide as the toolbox comes, or the nearest width that leaves no cell empty when buttons were added or taken away)
  // a list you chose yourself before toolboxes had grids keeps the width it had: as wide as its longest group
  const own = id === 'custom' ? st.custom.join() !== defaultToolboxes().custom.join() : !!st.items?.[id];
  const cols = own ? LIST_COLS[id] : BOX_COLS[id] && !list.includes('sep') ? fullCols(list.length, BOX_COLS[id]) : LIST_COLS[id];
  return listToGrid(list, cols);
}

/** A toolbox's grid changed. */
export function withGrid(st: ToolboxState, id: string, g: Grid): ToolboxState {
  return { ...st, grids: { ...st.grids, [id]: g } };
}

/** A fly-out's tools on their grid: as set, or laid out from its list (`tools`) in `cols` columns. */
export function flyGrid(st: ToolboxState, palette: string, tools: readonly string[], cols = 3): Grid {
  return st.flyGrids?.[palette] ?? listToGrid(tools, Math.max(1, Math.min(cols, tools.length || 1)));
}

/** A fly-out's grid changed, or back as it comes (null). */
export function withFlyGrid(st: ToolboxState, palette: string, g: Grid | null): ToolboxState {
  const flyGrids = { ...st.flyGrids };
  const flyouts = { ...st.flyouts };
  delete flyouts[palette];
  if (g) flyGrids[palette] = g; else delete flyGrids[palette];
  return { ...st, flyGrids, flyouts };
}

/** What a toolbox does when the window is too short: as set, else scroll. The drawing tools always scroll, so they stay two columns wide. */
export function overflowOf(st: ToolboxState, id: string): Overflow {
  return id === 'main' ? 'scroll' : st.overflow?.[id] ?? 'scroll';
}

export function withOverflow(st: ToolboxState, id: string, o: Overflow): ToolboxState {
  return { ...st, overflow: { ...st.overflow, [id]: o } };
}

import { infoIcon } from './info-tip';
export { infoIcon };
