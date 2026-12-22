// Your own ribbons (View > Ribbon > Customize the Ribbon): each ribbon's tabs in your order, renamed or
// hidden, and each tab's groups in your order, moved to another tab of the same ribbon, renamed
// or hidden, with groups of your own holding the commands you choose. Kept with the settings;
// the ribbons in the page are rearranged to match when the program starts and on each change.

import { cutAt } from '../feedback';
import { RETIRED_COMMANDS } from '../retired';
import { commandIcon } from './command-icons';
import { showContextMenu, topMenuEntry } from './context-menu';
import { cssEscape } from './escape';
import { buttonFor } from './command-button';

/** What is changed in one ribbon. Groups are named "g:<name>" (the ribbon's) or "own:<id>" (yours). */
export interface RibbonPrefs {
  /** The tabs in your order (tabs not listed follow, as they come). */
  tabs?: string[];
  hiddenTabs?: string[];
  tabNames?: Record<string, string>;
  /** Each tab's groups in your order; a group listed under another tab has moved there. */
  groups?: Record<string, string[]>;
  hiddenGroups?: string[];
  groupNames?: Record<string, string>;
  /** Groups of your own: their names and commands ("cmd:", "sh:", "doc:", "si…:" keys, see ITEM_KINDS). */
  own?: Record<string, { title: string; items: string[] }>;
  /** Single buttons taken off the ribbon's own groups: "<group key> <command key>" (dragged off while editing the ribbon). */
  hiddenItems?: string[];
  /** Commands added to the ribbon's own groups, after their buttons (dragged in while editing the ribbon). */
  extra?: Record<string, string[]>;
}

/** Every ribbon's changes, by ribbon (sheet, doc, slides, design, si). */
export type RibbonsPrefs = Record<string, RibbonPrefs>;

export const RIBBON_IDS = ['slides', 'doc', 'sheet', 'design', 'si'] as const;
/**
 * The kinds of command a ribbon button carries, each the data attribute that names it: "cmd" is a
 * menu command (data-cmd), "sh" a Spreadsheet one, "doc" a Document one, "sl-fmt" a Presentation or
 * Design text format (Bold, Grow Font); SI Project mode's buttons
 * carry data-si, or data-si-<kind> for the commands of a page or a contextual tab.
 */
const ITEM_KINDS = ['cmd', 'sh', 'doc', 'sl-fmt', 'si', 'si-para', 'si-pv', 'si-tbl', 'si-place', 'si-fig', 'si-figplace', 'si-attach', 'si-xray', 'si-ms', 'si-dash', 'si-spectrum', 'si-scheme', 'si-fmt', 'si-font', 'si-paint', 'si-paste-menu'] as const;
/** (SI kinds only) the key of a button whose attribute is there with no value, as Format Painter's */
const BARE = '_';
const NAME = /^[\w-]{1,60}$/;
const GROUP = /^(?:g:[\w-]{1,60}|own:[a-z0-9]{1,16})$/;
// (the kinds as ITEM_KINDS lists them; tests/si-ribbon-custom.test.ts checks the two agree)
const ITEM = /^(?:cmd|sh|doc|sl-fmt|si|si-para|si-pv|si-tbl|si-place|si-fig|si-figplace|si-attach|si-xray|si-ms|si-dash|si-spectrum|si-scheme|si-fmt|si-font|si-paint|si-paste-menu):[^\s"'<>`]{1,80}$/;
const GROUP_ITEM = /^g:[\w-]{1,60} (?:cmd|sh|doc|sl-fmt|si|si-para|si-pv|si-tbl|si-place|si-fig|si-figplace|si-attach|si-xray|si-ms|si-dash|si-spectrum|si-scheme|si-fmt|si-font|si-paint|si-paste-menu):[^\s"'<>`]{1,80}$/;
/** (for the test that ITEM, GROUP_ITEM and ITEM_KINDS list the same kinds) */
export const ITEM_PATTERNS = { kinds: ITEM_KINDS, item: ITEM, groupItem: GROUP_ITEM };
/** Every button that runs a command a ribbon can be customized with (see itemKey). */
/** The most commands a group of your own holds (more are dropped when the settings are read, so none can be added past it). */
export const OWN_GROUP_MAX = 60;
/** Said when a command is added to a group of your own that is full. */
export const OWN_GROUP_FULL = `This group is full: it holds ${OWN_GROUP_MAX} commands at most. Take one out first, or make a New Group.`;
/** The most commands added to one of the ribbon's own groups, on it (more are dropped when the settings are read, so none can be added past it). */
export const ADDED_ITEMS_MAX = 60;
/** Said when a command is added to one of the ribbon's own groups that takes no more. */
export const ADDED_ITEMS_FULL = `This group is full: it takes ${ADDED_ITEMS_MAX} added commands at most. Take one out first, or make a New Group in the Customize window.`;
/** Whether a group of your own holding `items` has room for one more command. */
export const ownGroupRoom = (items: readonly string[]): boolean => items.length < OWN_GROUP_MAX;

export const ITEM_BUTTONS = ITEM_KINDS.map((k) => `button[data-${k}]`).join(', ');
const camel = (k: string): string => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

const strings = (v: unknown, ok: RegExp, max = 200): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ok.test(x)))].slice(0, max) : []);
const names = (v: unknown, ok: RegExp): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (ok.test(k) && typeof t === 'string' && t.trim()) out[k] = cutAt(t.trim(), 40);
  return out;
};

/** A group's added buttons, without commands taken out of the program (retired.ts). */
const buttons = (v: unknown, max: number): string[] => strings(Array.isArray(v) ? v.filter((x) => !(typeof x === 'string' && x.startsWith('cmd:') && RETIRED_COMMANDS.has(x.slice(4)))) : v, ITEM, max);

/** Ribbon settings read from the settings file, keeping only what makes sense. */
export function parseRibbons(raw: unknown): RibbonsPrefs {
  const out: RibbonsPrefs = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of RIBBON_IDS) {
    const r = (raw as Record<string, unknown>)[id];
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const v = r as Record<string, unknown>;
    const p: RibbonPrefs = {};
    const tabs = strings(v.tabs, NAME);
    if (tabs.length) p.tabs = tabs;
    const hiddenTabs = strings(v.hiddenTabs, NAME);
    if (hiddenTabs.length) p.hiddenTabs = hiddenTabs;
    const tabNames = names(v.tabNames, NAME);
    if (Object.keys(tabNames).length) p.tabNames = tabNames;
    if (v.groups && typeof v.groups === 'object' && !Array.isArray(v.groups)) {
      const g: Record<string, string[]> = {};
      const seen = new Set<string>();
      for (const [tab, list] of Object.entries(v.groups as Record<string, unknown>)) {
        if (!NAME.test(tab)) continue;
        // a group is in one tab only
        g[tab] = strings(list, GROUP).filter((x) => !seen.has(x) && seen.add(x));
      }
      if (Object.keys(g).length) p.groups = g;
    }
    const hiddenGroups = strings(v.hiddenGroups, GROUP);
    if (hiddenGroups.length) p.hiddenGroups = hiddenGroups;
    const groupNames = names(v.groupNames, GROUP);
    if (Object.keys(groupNames).length) p.groupNames = groupNames;
    if (v.own && typeof v.own === 'object' && !Array.isArray(v.own)) {
      const own: Record<string, { title: string; items: string[] }> = {};
      for (const [id, g] of Object.entries(v.own as Record<string, unknown>)) {
        if (!/^[a-z0-9]{1,16}$/.test(id) || !g || typeof g !== 'object') continue;
        const { title, items } = g as Record<string, unknown>;
        own[id] = { title: typeof title === 'string' && title.trim() ? cutAt(title.trim(), 40) : 'My Commands', items: buttons(items, OWN_GROUP_MAX) };
      }
      if (Object.keys(own).length) p.own = own;
    }
    const hiddenItems = strings(v.hiddenItems, GROUP_ITEM, 400);
    if (hiddenItems.length) p.hiddenItems = hiddenItems;
    if (v.extra && typeof v.extra === 'object' && !Array.isArray(v.extra)) {
      const extra: Record<string, string[]> = {};
      for (const [g, list] of Object.entries(v.extra as Record<string, unknown>)) {
        if (!/^g:[\w-]{1,60}$/.test(g)) continue;
        const items = buttons(list, ADDED_ITEMS_MAX);
        if (items.length) extra[g] = items;
      }
      if (Object.keys(extra).length) p.extra = extra;
    }
    // The Spreadsheet's Number group used to repeat Formula Style (the Font group's button). Someone who
    // took the Font copy off still saw the Number one: put it back there as an added button, so the
    // layout they saw keeps its one Formula Style button.
    if (id === 'sheet' && p.hiddenItems?.includes('g:font sh:format-chem') && !p.hiddenItems.includes('g:number sh:format-chem')
      && !Object.values(p.extra ?? {}).some((l) => l.includes('sh:format-chem'))) {
      p.extra = { ...p.extra, 'g:number': [...(p.extra?.['g:number'] ?? []), 'sh:format-chem'] };
    }
    if (Object.keys(p).length) out[id] = p;
  }
  return out;
}

/**
 * A ribbon button's command key ("cmd:", "sh:", "doc:" or an SI kind's, as "si-para:bullets"), or ''
 * for one with none. An SI button's data-arg follows an "@" (Align Left and Align Right are both
 * data-si-scheme="align"); an SI attribute with no value is "_".
 */
export function itemKey(b: HTMLElement): string {
  for (const k of ITEM_KINDS) {
    const v = b.dataset[camel(k)];
    if (v === undefined) continue;
    if (!k.startsWith('si')) { if (v) return `${k}:${v}`; continue; }
    const key = `${k}:${v || BARE}${b.dataset.arg ? `@${b.dataset.arg}` : ''}`;
    return ITEM.test(key) ? key : '';
  }
  return b.dataset.ownCmd ? `cmd:${b.dataset.ownCmd}` : '';
}

/** A button's tooltip as it was made: not the reason it is grayed now (can-run.ts, SI's Live Preview commands). */
export const buttonTip = (b: HTMLElement): string => b.getAttribute('aria-label') || b.dataset.canRunTitle || b.dataset.tip || b.title || '';

/** The ribbon's own button for a command key (not a copy in a group of your own), if there is one. */
export function findItem(root: ParentNode, key: string): HTMLElement | undefined {
  const i = key.indexOf(':');
  const kind = key.slice(0, i);
  if (!(ITEM_KINDS as readonly string[]).includes(kind)) return undefined;
  let name = key.slice(i + 1), arg: string | undefined;
  if (kind.startsWith('si')) {
    const at = name.indexOf('@');
    if (at >= 0) { arg = name.slice(at + 1); name = name.slice(0, at); }
    if (name === BARE) name = '';
  }
  return [...root.querySelectorAll<HTMLElement>(`button[data-${kind}="${name.replace(/["\\]/g, '\\$&')}"]`)]
    .find((b) => !b.closest('.rb-own, .rb-extra') && (!kind.startsWith('si') || (b.dataset.arg || undefined) === arg));
}

/** Single buttons: the ones taken off a group shown or not, and the commands added to it after its own. */
function applyItems(info: RibbonInfo, key: string, el: HTMLElement, p: RibbonPrefs, hooks: OwnGroupHooks): void {
  el.querySelector(':scope > .rb-row > .rb-extra')?.remove();
  const off = new Set((p.hiddenItems ?? []).filter((x) => x.startsWith(key + ' ')).map((x) => x.slice(key.length + 1)));
  for (const b of el.querySelectorAll<HTMLElement>(ITEM_BUTTONS)) {
    if (b.closest('.rb-extra, .rb-fold-btn, .rb-fly-menu')) continue;
    b.classList.toggle('rb-user-hidden', off.has(itemKey(b)));
  }
  const extra = p.extra?.[key] ?? [];
  const row = el.querySelector<HTMLElement>(':scope > .rb-row');
  if (!extra.length || !row) return;
  const wrap = document.createElement('div');
  wrap.className = 'rb-extra';
  const buttons = extra.map((k) => ownButton(info, k, hooks)).filter((b): b is HTMLElement => !!b);
  for (let i = 0; i < buttons.length; i += 3) {
    const col = document.createElement('div');
    col.className = 'rb-col';
    col.append(...buttons.slice(i, i + 3));
    wrap.append(col);
  }
  row.append(wrap);
}

/** A ribbon as it comes: its tabs in order, each with its groups in order. */
export interface RibbonPlan { tabs: { key: string; groups: string[] }[] }

/** The tabs in the order to show them: yours, then the rest as they come. */
export function tabOrder(plan: RibbonPlan, p: RibbonPrefs = {}): string[] {
  const keys = plan.tabs.map((t) => t.key);
  const mine = (p.tabs ?? []).filter((k) => keys.includes(k));
  return [...mine, ...keys.filter((k) => !mine.includes(k))];
}

/**
 * Where every group goes, tab by tab, in order: the groups you listed under a tab, then that
 * tab's own groups you didn't move anywhere, as they come. Groups of your own not placed
 * (or placed under a tab that isn't there) go at the end of the first tab. Hidden ones are
 * still placed (they keep their place for when they show again).
 */
export function groupLayout(plan: RibbonPlan, p: RibbonPrefs = {}): Record<string, string[]> {
  const known = new Set(plan.tabs.flatMap((t) => t.groups));
  for (const id of Object.keys(p.own ?? {})) known.add(`own:${id}`);
  const tabs = plan.tabs.map((t) => t.key);
  const placed = new Set<string>();
  const out: Record<string, string[]> = {};
  for (const t of plan.tabs) {
    const mine = (p.groups?.[t.key] ?? []).filter((g) => known.has(g) && !placed.has(g));
    mine.forEach((g) => placed.add(g));
    out[t.key] = mine;
  }
  for (const t of plan.tabs) {
    for (const g of t.groups) if (!placed.has(g)) { out[t.key].push(g); placed.add(g); }
  }
  const first = tabs[0];
  for (const id of Object.keys(p.own ?? {})) if (!placed.has(`own:${id}`) && first) out[first].push(`own:${id}`);
  return out;
}

/** A group's name made into its key: lower case words joined by hyphens, made unique among `taken`. */
export function groupKey(label: string, taken: Set<string>): string {
  const base = `g:${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'group'}`;
  let k = base, n = 2;
  while (taken.has(k)) k = `${base}-${n++}`;
  taken.add(k);
  return k;
}

// ---------------------------------------------------------------- the ribbons in the page

/** One ribbon in the page, as it came, so changes can be laid over it again from the start. */
export interface RibbonInfo {
  id: string;
  title: string;
  el: HTMLElement;
  plan: RibbonPlan;
  /** Each tab's button (none in an untabbed ribbon) and the panel holding its groups. */
  tabs: Map<string, { button: HTMLElement | null; panel: HTMLElement; name: string }>;
  /** Each group by key, with its name as it came. */
  groups: Map<string, { el: HTMLElement; tab: string; name: string }>;
  /** Groups of your own made so far, by id. */
  own: Map<string, HTMLElement>;
}

const TAB_ATTR: Record<string, string> = { sheet: 'sh', doc: 'doc', slides: 'sl', design: 'dz', si: 'si' };
const RIBBON_EL: Record<string, string> = { sheet: '#sheet-ribbon', doc: '#doc-ribbon', slides: '#ribbon', design: '#design-ribbon', si: '#si-ribbon' };
const RIBBON_TITLE: Record<string, string> = { slides: 'Presentation', doc: 'Document', sheet: 'Spreadsheet', design: 'Design', si: 'SI Project' };

/** Read every ribbon in the page as it comes (once, at start; SI Project's when its mode is first opened). */
export function readRibbons(ids: readonly string[] = RIBBON_IDS): RibbonInfo[] {
  const out: RibbonInfo[] = [];
  for (const id of ids) {
    const el = document.querySelector<HTMLElement>(RIBBON_EL[id]);
    if (!el) continue;
    const info: RibbonInfo = { id, title: RIBBON_TITLE[id], el, plan: { tabs: [] }, tabs: new Map(), groups: new Map(), own: new Map() };
    const taken = new Set<string>();
    const a = TAB_ATTR[id];
    const panels: { key: string; button: HTMLElement | null; panel: HTMLElement; name: string }[] = a
      ? [...el.querySelectorAll<HTMLElement>(`.rb-tabs [data-${a}-tab]`)].map((b) => {
        const key = b.getAttribute(`data-${a}-tab`)!;
        return { key, button: b, panel: el.querySelector<HTMLElement>(`[data-${a}-panel="${key}"]`)!, name: b.textContent!.trim() };
      }).filter((t) => t.panel)
      : [{ key: 'main', button: null, panel: el, name: RIBBON_TITLE[id] }];
    for (const t of panels) {
      info.tabs.set(t.key, { button: t.button, panel: t.panel, name: t.name });
      const groups: string[] = [];
      for (const g of t.panel.querySelectorAll<HTMLElement>(':scope > .rb-group')) {
        const name = g.querySelector(':scope > .rb-label')?.textContent?.trim() || 'Group';
        const key = groupKey(name, taken);
        g.dataset.groupKey = key;
        info.groups.set(key, { el: g, tab: t.key, name });
        groups.push(key);
      }
      info.plan.tabs.push({ key: t.key, groups });
    }
    out.push(info);
  }
  return out;
}

export interface OwnGroupHooks {
  /** Run a menu command. */
  run(cmd: string): void;
}

/**
 * Run a menu command from a button of your own, or say why not: the reason the mode gives when it
 * has one (Nothing to paste.), else that it isn't available here when the command doesn't run.
 */
export function runOrSay(cmd: string, h: { why(cmd: string): string | null | undefined; run(cmd: string): boolean; label(cmd: string): string; flash(msg: string): void }): void {
  const why = h.why(cmd);
  if (why) { h.flash(why); return; }
  if (!h.run(cmd)) h.flash(`${h.label(cmd)} isn't available here.`);
}

/** A button for a command in a group of your own: a copy of the ribbon's own, or one made from the menus. */
export function ownButton(info: RibbonInfo, key: string, hooks: OwnGroupHooks): HTMLElement | null {
  const [kind, ...rest] = key.split(':');
  const name = rest.join(':');
  if (!ITEM.test(key)) return null;
  const src = findItem(info.el, key);
  let b: HTMLElement;
  if (src) {
    b = src.cloneNode(true) as HTMLElement;
    b.removeAttribute('id');
    b.removeAttribute('hidden');
    b.classList.remove('rb-big', 'rb-user-hidden');
  } else if (kind === 'cmd' && topMenuEntry(name)) {
    b = document.createElement('button');
    b.setAttribute('type', 'button');
    const icon = commandIcon(name);
    const label = topMenuEntry(name)!.label;
    b.innerHTML = icon ? `<span class="rb-own-ic">${icon}</span>` : '';
    b.append(label);
    b.title = label;
    // (a menu command that is on or off, as Atom Keypad: the copy starts as it is, and mirrorPressed keeps it so)
    const on = menuTick(name);
    if (on !== null) b.setAttribute('aria-pressed', String(on));
  } else return null;
  // a Presentation text format's copy starts plain: its ribbon sets its pressed and grayed state
  // as it does the button's (a copy keeping the button's would keep it until the next change)
  if (kind === 'sl-fmt') {
    b.removeAttribute('aria-disabled');
    b.removeAttribute('aria-pressed');
    b.classList.remove('on');
  }
  // menu commands run here (the ribbons' own buttons run through each ribbon)
  if (kind === 'cmd') {
    b.removeAttribute('data-cmd');
    // (the copy is not grayed with the button it was copied from: with no data-cmd, nothing would
    // give it back when the command can run again; the command says why when it can't)
    b.removeAttribute('disabled');
    b.removeAttribute('aria-disabled');
    if (b.dataset.cantRun !== undefined) {
      const tip = b.dataset.canRunTitle ?? '';
      delete b.dataset.cantRun;
      delete b.dataset.canRunTitle;
      if (tip) b.title = tip; else b.removeAttribute('title');
    }
    b.dataset.ownCmd = name;
    b.addEventListener('click', (e) => { e.stopPropagation(); hooks.run(name); });
  }
  return b;
}

/**
 * Where a ribbon command's drop-down opens: under the button just pressed when it runs the command
 * (a copy in a group of your own, which has no data-cmd, included), else under a button for it
 * that is showing, else under the tabs of the ribbon showing. Null when no ribbon is showing.
 */
export function dropAnchorFor(cmd: string, pressed?: Element | null, also = ''): HTMLElement | null {
  // (`pressed`: the button pressed last when not given; `also`: the other buttons that run it, as a Document ribbon's data-doc button and its copies)
  return buttonFor(cmd, { pressed, also })
    ?? [...document.querySelectorAll<HTMLElement>('.ribbon .rb-tabs')].find((x) => x.isConnected && !!x.offsetParent) ?? null;
}

/** A group of your own, as the ribbon shows it: its buttons in columns of three, its name under them. */
function ownGroup(info: RibbonInfo, id: string, g: { title: string; items: string[] }, hooks: OwnGroupHooks): HTMLElement {
  const el = info.own.get(id) ?? document.createElement('div');
  el.className = 'rb-group rb-own';
  el.dataset.groupKey = `own:${id}`;
  el.replaceChildren();
  const row = document.createElement('div');
  row.className = 'rb-row';
  const buttons = g.items.map((k) => ownButton(info, k, hooks)).filter((b): b is HTMLElement => !!b);
  for (let i = 0; i < buttons.length; i += 3) {
    const col = document.createElement('div');
    col.className = 'rb-col';
    col.append(...buttons.slice(i, i + 3));
    row.append(col);
  }
  if (!buttons.length) {
    const none = document.createElement('span');
    none.className = 'rb-own-empty';
    none.textContent = 'Empty: View ▸ Ribbon ▸ Customize the Ribbon';
    row.append(none);
  }
  const label = document.createElement('div');
  label.className = 'rb-label';
  label.textContent = g.title;
  el.append(row, label);
  info.own.set(id, el);
  return el;
}

/** Lay a ribbon out as it came, then with your changes over it. */
export function applyRibbon(info: RibbonInfo, p: RibbonPrefs = {}, hooks: OwnGroupHooks): void {
  // tabs: your order, names and hidden ones
  const order = tabOrder(info.plan, p);
  const buttons = order.map((k) => info.tabs.get(k)!.button).filter((b): b is HTMLElement => !!b);
  if (buttons.length) {
    const strip = buttons[0].parentElement!;
    const tabsNow = [...strip.children].filter((c) => buttons.includes(c as HTMLElement));
    const after = tabsNow[tabsNow.length - 1]?.nextSibling ?? null;
    for (const b of buttons) strip.insertBefore(b, after);
  }
  for (const [key, t] of info.tabs) {
    if (!t.button) continue;
    t.button.textContent = p.tabNames?.[key] ?? t.name;
    t.button.classList.toggle('rb-user-hidden', !!p.hiddenTabs?.includes(key));
  }
  // groups: where they go, named and shown or not
  const layout = groupLayout(info.plan, p);
  const live = new Set<string>();
  for (const [tab, list] of Object.entries(layout)) {
    const panel = info.tabs.get(tab)!.panel;
    for (const key of list) {
      let el: HTMLElement | undefined;
      if (key.startsWith('own:')) {
        const id = key.slice(4);
        el = ownGroup(info, id, p.own![id], hooks);
        live.add(id);
      } else el = info.groups.get(key)?.el;
      if (!el) continue;
      // (a group folded to fit keeps its button first, so the name is set on the label itself)
      if (!key.startsWith('own:')) {
        const label = el.querySelector<HTMLElement>(':scope > .rb-label');
        const name = p.groupNames?.[key] ?? info.groups.get(key)!.name;
        if (label && label.textContent !== name) label.textContent = name;
        // (only the words: the button's first span is its picture)
        const fold = el.querySelector<HTMLElement>(':scope > .rb-fold-btn .rb-fold-text');
        if (fold && fold.textContent !== `${name} `) fold.textContent = `${name} `;
        const foldBtn = el.querySelector<HTMLElement>(':scope > .rb-fold-btn');
        if (foldBtn && foldBtn.getAttribute('aria-label') !== name) { foldBtn.setAttribute('aria-label', name); foldBtn.title = `${name}: show this group's buttons`; }
        applyItems(info, key, el, p, hooks);
      } else if (p.groupNames?.[key]) el.querySelector<HTMLElement>(':scope > .rb-label')!.textContent = p.groupNames[key];
      el.classList.toggle('rb-user-hidden', !!p.hiddenGroups?.includes(key));
      panel.append(el);
    }
  }
  for (const [id, el] of info.own) if (!live.has(id)) { el.remove(); info.own.delete(id); }
  // a hidden tab that was open gives way to the first one showing
  const open = buttons.find((b) => b.getAttribute('aria-selected') === 'true');
  if (open?.classList.contains('rb-user-hidden')) buttons.find((b) => !b.hidden && !b.classList.contains('rb-user-hidden'))?.click();
}

/**
 * Keep the copies of ribbon buttons in groups of your own pressed as their buttons are (Selection
 * Pane, Hide Slide): whatever sets a button's aria-pressed sets its copies' too, so the many places
 * that update a command's button need not know of the copies. A menu item's tick (aria-checked, as
 * Atom Keypad's) is mirrored the same way, as the copy's pressed state. Watches `root` until disconnected.
 */
export function mirrorPressed(root: Node = document.body): MutationObserver {
  const mo = new MutationObserver((records) => {
    // (nothing to keep when no group of your own holds a menu command's copy)
    if (!document.querySelector('[data-own-cmd]')) return;
    // each command once, as its last change left it
    const changed = new Map<string, string | null>();
    for (const r of records) {
      const cmd = (r.target as HTMLElement).dataset?.cmd;
      if (cmd && r.attributeName) changed.set(cmd, (r.target as HTMLElement).getAttribute(r.attributeName));
    }
    for (const [cmd, last] of changed) {
      const sel = `[data-cmd="${cssEscape(cmd)}"]`;
      // (a state taken away from one place, as a menu item's tick, is still the button's where it has one)
      let v = last;
      if (v === null) {
        const other = document.querySelector<HTMLElement>(`${sel}[aria-pressed], ${sel}[aria-checked]`);
        v = other?.getAttribute('aria-pressed') ?? other?.getAttribute('aria-checked') ?? null;
      }
      for (const c of document.querySelectorAll<HTMLElement>(`[data-own-cmd="${cssEscape(cmd)}"]`)) {
        if (v === null) c.removeAttribute('aria-pressed');
        else if (c.getAttribute('aria-pressed') !== v) c.setAttribute('aria-pressed', v);
      }
    }
  });
  mo.observe(root, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked'] });
  return mo;
}

/** A menu command's tick (a checkbox's or a radio item's), or null for a command that is not on or off. */
function menuTick(cmd: string): boolean | null {
  const b = document.querySelector(`.menu-wrap [data-cmd="${cssEscape(cmd)}"]`);
  const role = b?.getAttribute('role');
  return role === 'menuitemcheckbox' || role === 'menuitemradio' ? b!.getAttribute('aria-checked') === 'true' : null;
}

/**
 * A right-click that is for the ribbon itself (its tabs, a group's name): not one on a file tab or the
 * Quick Access Toolbar, which sit in the ribbon's row of tabs with menus of their own. (Told by where
 * it is, not by defaultPrevented: the desktop app sets that on every right-click, leaveOutWebviewMenu.)
 */
export function ribbonMenuWanted(e: MouseEvent): boolean {
  const t = e.target as Element;
  return !!t.closest('.rb-tabs, .rb-label, .rb-fold-btn') && !t.closest('.tab-strip .tab, .quick-bar');
}

/** Right-clicking a ribbon's tabs, or a group's name, shows the menu that customizes or collapses the ribbon. */
export function ribbonContextMenu(el: HTMLElement, h: { collapsed(): boolean; key(cmd: string): string | undefined; customize(): void; run(cmd: string): void }): void {
  el.addEventListener('contextmenu', (e) => {
    if (!ribbonMenuWanted(e)) return;
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, [
      { cmd: 'customize-ribbon', label: 'Customize the Ribbon…' },
      { cmd: 'collapse-ribbon', label: h.collapsed() ? 'Show the Whole Ribbon' : 'Collapse the Ribbon' },
    ], { key: (c) => h.key(c), run: (c) => (c === 'customize-ribbon' ? h.customize() : h.run(c)) });
  });
}
