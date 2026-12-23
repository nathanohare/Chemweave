import { isModal, popupHost } from './popup-host';
import { closeTip, infoIcon, toggleTip } from './info-tip';
import { onAction, onFirst, ownRoot, toolButton } from './dev-capture';
import { parseAction } from '../editor/keymap';
import { isTypingField } from '../editor/field-keys';

/**
 * Developer ▸ Inspect Element: point at any part of the window to see its standard UI name, the
 * label Chemweave gives it, where it sits, and its size and spacing (like a browser's Inspect
 * Element). Click pins a card; Copy Description puts a sentence on the clipboard that names the part
 * precisely for whoever changes the program.
 *
 * Names follow common usage (Microsoft Office, WAI-ARIA roles, Apple HIG) where they agree.
 */

/** What a part of the window is called. */
export interface UiPart {
  /** The standard name, in Title Case: "Split Button". */
  name: string;
  /** One plain sentence on what it is. */
  what: string;
}

const P = (name: string, what: string): UiPart => ({ name, what });

/** A value for inside "…" in a selector. */
const quoted = (v: string): string => v.replace(/["\\]/g, '\\$&');

const has = (el: Element, cls: string): boolean => el.classList.contains(cls);

/** The arrow of a split button: a drop-down list, or a button that opens the choices. */
function isSplitArrow(el: Element): boolean {
  return el.tagName === 'SELECT' || has(el, 'rb-drop') || has(el, 'rb-fly-btn') || el.hasAttribute('aria-haspopup')
    || /^[▾▼⌄]$/.test((el.textContent ?? '').trim());
}

/** The standard name of one element of the window. */
export function classify(el: Element): UiPart {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role') ?? '';
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  const parent = el.parentElement;
  if (role === 'menu') return P('Menu', 'A list of commands that drops down from a button or appears on right-click.');
  // Chemweave's own parts first: they carry classes and ids, not roles
  if (has(el, 'rb-split')) return P('Split Button', 'A button with an arrow beside it: the button runs the command, the arrow opens choices for it.');
  if (parent && has(parent, 'rb-split')) {
    return isSplitArrow(el)
      ? P('Split Button (arrow)', 'The arrow part of a split button: it opens the choices.')
      : P('Split Button (main part)', 'The part of a split button that runs the command straight away.');
  }
  if (has(el, 'rb-launch')) return P('Dialog Box Launcher', 'The small arrow in the corner of a ribbon group that opens a window with all of that group\'s settings.');
  if (has(el, 'rb-group')) return P('Ribbon Group', 'A set of related commands on a ribbon tab, named underneath.');
  if (has(el, 'rb-label')) return P('Group Label', 'The name under a ribbon group.');
  if (has(el, 'rb-panel')) return P('Ribbon Tab Contents', 'The commands shown for the selected ribbon tab.');
  if (has(el, 'rb-tablist')) return P('Ribbon Tab Row', 'The row of ribbon tab names.');
  if (has(el, 'ribbon')) return P('Ribbon', 'The band of commands under the title bar, arranged in tabs and groups.');
  if (has(el, 'rb-styles-host') || has(el, 'rb-icongrid')) return P('Gallery', 'A grid of ready-made choices shown as pictures.');
  if (el.id === 'quick-bar') return P('Quick Access Toolbar', 'A small row of favorite commands, always visible.');
  if (el.id === 'tools' || el.id === 'dock-left') return P('Toolbox', 'The palette of drawing tools; one is active at a time.');
  if (el.id === 'side-fold') return P('Close Button', 'Closes the panel it sits on.');
  if (has(el, 'toolbox')) {
    const where = has(el, 'floating') ? 'floating' : 'docked';
    return (el as HTMLElement).dataset.id === 'details'
      ? P(`Side Panel (${where})`, 'The panel of Style, Analysis and other panes; it can float or dock at an edge (Office calls it a task pane).')
      : P(`Toolbox (${where})`, 'A movable palette of tools that can float or dock at an edge of the drawing.');
  }
  if (has(el, 'tb-head')) return P('Toolbox Title Bar', 'The strip along the top of a toolbox or panel: drag it to move the box.');
  if (tag === 'aside' && parent === el.ownerDocument.body) return P('Side Panel', 'A panel docked at the side of the window (Office calls it a task pane).');
  if (el.id === 'backstage') return P('File Page', 'The full-window page the File tab opens, with Open, Save, Print and the other file commands (Office calls it the Backstage view).');
  if (has(el, 'rb-file') || el.id === 'btn-file') return P('File Tab', 'Opens the File page (or the File menu) with Open, Save, Print and the other file commands.');
  if (el.id === 'status') return P('Status Bar', 'The strip along the bottom of the window with readouts and view buttons.');
  if (tag === 'header' && parent === el.ownerDocument.body) return P('Title Bar and Menu Bar', 'The top strip with the menus, the Quick Access Toolbar and the window name.');
  if (el.id === 'work') return P('Workspace', 'The main area where the document is shown.');
  if (el.id === 'flash') return P('Toast', 'A short message that appears for a few seconds and goes away automatically.');
  if (tag === 'canvas') return P('Canvas', 'A drawing surface: what is on it is painted, not made of separate controls.');
  if (has(el, 'sb-zoom') || el.id === 'slide-zoom') return P('Zoom Slider', 'Zoom out and in buttons around a slider that sets the zoom.');
  if (has(el, 'sb-views')) return P('View Buttons', 'A set of buttons that switch between views; one is on at a time.');
  if (has(el, 'welcome-card')) return P('Card', 'A boxed block of related content.');
  if (has(el, 'info-icon')) return P('Info Button', 'An "i" that shows more about the thing beside it when pointed at or clicked.');
  // standard controls
  // a window shown as a page of the Settings window (dialog-host.ts) is a page, not a window
  if (tag === 'dialog' && has(el, 'embedded')) return P('Settings Page', 'One page of the Settings window, chosen from the list on its left.');
  if (tag === 'dialog') return el.hasAttribute('open') && isModal(el)
    ? P('Dialog Box (modal)', 'A window that must be closed before you can work in the rest of Chemweave.')
    : P('Dialog Box', 'A window of settings or a message.');
  if (role === 'menubar') return P('Menu Bar', 'The row of menu names.');
  if (role === 'menuitemcheckbox') return P('Menu Item (check)', 'A menu command that turns something on or off; a check mark shows when it is on.');
  if (role === 'menuitemradio') return P('Menu Item (option)', 'One of several menu choices of which only one can be on.');
  if (role === 'menuitem') return el.getAttribute('aria-haspopup') ? P('Submenu Item', 'A menu command that opens a further menu.') : P('Menu Item', 'One command in a menu.');
  if (role === 'tab' || has(el, 'tab')) return el.closest('#tabs') ? P('Document Tab', 'The tab of one open file; click to show it.') : parent?.closest('.ribbon') && role === 'tab' ? P('Ribbon Tab', 'The name of one page of the ribbon; click to show its commands.') : P('Tab', 'One of a row of labels that switch which page is shown below.');
  if (role === 'tablist') return P('Tab Row', 'A row of tabs (WAI-ARIA: tab list).');
  if (role === 'tabpanel') return P('Tab Page', 'The content shown for the selected tab (WAI-ARIA: tab panel).');
  if (role === 'toolbar') return P('Toolbar', 'A row or column of command buttons.');
  if (role === 'tooltip') return P('Tooltip', 'A small label that appears on hover and disappears on its own; it cannot be clicked.');
  if (role === 'listbox' || (tag === 'select' && (el as HTMLSelectElement).multiple)) return P('List Box', 'A visible list to choose one or more items from.');
  if (role === 'tree') return P('Tree View', 'A list of items that fold open and closed in levels.');
  if (role === 'grid' || tag === 'table') return P(role === 'grid' ? 'Grid' : 'Table', 'Rows and columns of cells.');
  if (role === 'radiogroup') return P('Option Group', 'A set of options of which only one can be on (WAI-ARIA: radio group).');
  if (role === 'status') return P('Status Message', 'Text that updates to say what is happening.');
  if (role === 'separator' || tag === 'hr') return P('Separator', 'A thin line that divides groups of commands.');
  if (tag === 'select') return P('Drop-Down List', 'A box that opens a list to choose one value (also called a select or combo box).');
  if (role === 'dialog' || role === 'alertdialog') return P('Dialog Box', 'A window of settings or a message.');
  if (role === 'combobox') return P('Combo Box', 'A box to type in or choose from a list.');
  if (role === 'switch') return P('Switch', 'An on/off control that takes effect at once.');
  if (role === 'slider') return P('Slider', 'A handle dragged along a track to choose a value.');
  if (role === 'checkbox') return P('Check Box', 'A box to check or clear; each one is independent.');
  if (tag === 'summary') return P('Disclosure Button', 'Opens or folds a section below it.');
  if (tag === 'details') return P('Disclosure Section', 'A section that folds open and closed.');
  if ((el as HTMLElement).isContentEditable && !el.parentElement?.closest('[contenteditable]')) return P('Text Area', 'Text you can type in and edit in place.');
  if (tag === 'textarea') return P('Text Box (multiline)', 'A box to type several lines of text.');
  if (tag === 'input') {
    if (type === 'checkbox') return el.getAttribute('role') === 'switch' ? P('Switch', 'An on/off control that takes effect at once.') : P('Check Box', 'A box to check or clear; each one is independent.');
    if (type === 'radio') return P('Option Button', 'One choice of a set where only one can be on (also called a radio button).');
    if (type === 'range') return P('Slider', 'A handle dragged along a track to choose a value.');
    if (type === 'number') return P('Spin Box', 'A number box with up and down arrows (also called a stepper).');
    if (type === 'color') return P('Color Picker', 'A control that opens a choice of colors.');
    if (type === 'button' || type === 'submit') return P('Button', 'Runs a command when clicked.');
    return P('Text Box', 'A box to type a value in (also called a text field).');
  }
  if (tag === 'button' || role === 'button') {
    if (has(el, 'tb-fold')) return P('Collapse Button', 'Folds the box up to its title bar, or opens it again.');
    const pop = el.getAttribute('aria-haspopup');
    // aria-haspopup="dialog" opens a window, and is an ordinary button
    if (pop === 'listbox') return P('Drop-Down Button', 'A button that opens a list to choose from.');
    if (pop === 'true' || pop === 'menu' || /▾\s*$/.test(el.textContent ?? '')) return P('Menu Button', 'A button that opens a menu (also called a drop-down button).');
    if (el.hasAttribute('aria-pressed')) return P('Toggle Button', 'A button that stays pressed in while its setting is on.');
    const text = (el.textContent ?? '').trim();
    if (el.querySelector('svg, img') && !/[A-Za-z]{3}/.test(text)) return P('Icon Button', 'A button shown as a picture only; its name is in the tooltip.');
    return P('Button', 'Runs a command when clicked.');
  }
  if (tag === 'a') return P('Link', 'Text that goes somewhere when clicked.');
  if (tag === 'label') return P('Label', 'The name next to a control; clicking it works the control.');
  if (/^h[1-6]$/.test(tag)) return P('Heading', 'The title of a section.');
  if (tag === 'kbd') return P('Shortcut Key', 'The keyboard shortcut for a command.');
  if (tag === 'svg' || tag === 'img') return P('Icon', 'A small picture.');
  if (tag === 'fieldset' || role === 'group') return P('Group', 'Controls that belong together.');
  if (tag === 'section') return parent?.closest('aside') ? P('Pane', 'One section of the side panel.') : P('Section', 'A block of related content.');
  if (tag === 'ul' || tag === 'ol' || role === 'list') return P('List', 'Items one under another.');
  if (tag === 'li' || role === 'listitem' || role === 'option') return P('List Item', 'One item in a list.');
  if (tag === 'p' || tag === 'span') return P('Text', 'Plain text.');
  return el.id || el.hasAttribute('aria-label')
    ? P('Panel', 'A named area that holds other parts and lays them out.')
    : P('Container', 'A box that holds other parts and lays them out.');
}

/** First sentence of a tooltip, without the shortcut: "Bold (Ctrl+B): makes…" → "Bold". */
function shortTitle(t: string): string {
  return t.split(/[:.(\n]| – | — /)[0].trim();
}

/** The name Chemweave shows for this element (its label, tooltip or text), or '' when that only repeats what it is. */
export function shownName(el: Element): string {
  const n = rawName(el);
  return n.toLowerCase() === classify(el).name.toLowerCase() ? '' : n;
}

function rawName(el: Element): string {
  const tag = el.tagName.toLowerCase();
  // an "i" is named by what it is beside, not by its tip (a whole sentence)
  if (has(el, 'info-icon')) return '';
  const role = el.getAttribute('role') ?? '';
  // the words on screen first: what a person reads is what they will call it
  if (['button', 'a', 'label', 'h1', 'h2', 'h3', 'h4', 'summary'].includes(tag) || /^menuitem|^tab$|^option$/.test(role)) {
    const t = visibleText(el);
    if (t && t.length <= 40 && /[A-Za-z]{2}/.test(t)) return t;
  }
  // a check box, drop-down list or text box is named by its label
  const labels = (el as HTMLInputElement).labels;
  if (labels?.length) { const t = visibleText(labels[0]); if (t && t.length <= 40) return t; }
  const aria = el.getAttribute('aria-label');
  if (aria && aria.length <= 40) return aria.trim();
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
    if (t) return t;
  }
  if (has(el, 'rb-group')) return el.querySelector(':scope > .rb-label')?.textContent?.trim() ?? '';
  if (has(el, 'tb-head')) return el.querySelector('.tb-title')?.textContent?.trim() ?? '';
  if (tag === 'dialog' || tag === 'section') {
    const h = el.querySelector('h1, h2, h3');
    if (h?.textContent) return h.textContent.trim();
  }
  const title = el.getAttribute('title');
  if (title) { const t = shortTitle(title); if (t.length <= 40) return t; }
  if (aria) return shortTitle(aria);
  if (tag === 'kbd') return visibleText(el);
  return '';
}

/** The text on screen, without shortcut keys and arrows: "Cut" for "Cut Ctrl+X". */
function visibleText(el: Element): string {
  const c = el.cloneNode(true) as Element;
  // a label that wraps its control: the control's own options and value are not the label's words
  for (const k of Array.from(c.querySelectorAll('kbd, .shortcut, .mi-key, .key, svg, [aria-hidden="true"], .info-icon, select, option, input, textarea'))) k.remove();
  // lines and blocks are separate words ("Line one" + "Line two"), while H<sub>2</sub>O stays H2O
  for (const b of Array.from(c.querySelectorAll('div, p, li, br, h1, h2, h3, h4, h5, h6, td, th'))) b.before(' ');
  return (c.textContent ?? '').replace(/[▾▸›]/g, '').replace(/\s+/g, ' ').trim();
}

/** The ribbon tab a ribbon panel belongs to, from its data-*-panel / data-*-tab pair. */
function ribbonTabName(panel: Element): string {
  for (const a of Array.from(panel.attributes)) {
    if (!/^data-[a-z-]*panel$/.test(a.name)) continue;
    const tabAttr = a.name.replace(/panel$/, 'tab');
    const ribbon = panel.closest('.ribbon') ?? panel.ownerDocument;
    const tab = ribbon.querySelector(`[${tabAttr}="${quoted(a.value)}"]`);
    if (tab?.textContent) return tab.textContent.trim();
  }
  return '';
}

/** A container worth naming in "where it sits": the ribbon group, tab, ribbon, menu, panel… */
function placeOf(el: Element): string {
  if (has(el, 'rb-group')) { const n = shownName(el); return n ? `the ${n} group` : 'a ribbon group'; }
  if (has(el, 'rb-panel')) { const n = ribbonTabName(el); return n ? `the ${n} tab` : 'a ribbon tab'; }
  if (has(el, 'ribbon')) { const n = el.getAttribute('aria-label'); return n ? `the ribbon (${n} mode)` : 'the ribbon'; }
  if (el.getAttribute('role') === 'menu') {
    const owner = el.id ? el.ownerDocument.querySelector(`[aria-controls="${quoted(el.id)}"]`) : null;
    const n = owner ? shownName(owner) : shownName(el);
    return n ? `the ${n} menu` : 'a menu';
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'dialog') { const n = shownName(el); return n ? `the ${n} dialog box` : 'a dialog box'; }
  if (tag === 'section' && !has(el, 'toolbox') && el.parentElement?.closest('aside, .toolbox[data-id="details"]')) { const n = shownName(el); return n ? `the ${n} pane` : 'a pane'; }
  if (has(el, 'toolbox')) return (el as HTMLElement).dataset.id === 'details' ? 'the Side Panel' : `the ${el.getAttribute('aria-label') ?? ''} toolbox`.replace('  ', ' ');
  const shell = el.parentElement === el.ownerDocument.body;
  if (tag === 'aside' && shell) return 'the Side Panel';
  if (el.id === 'status') return 'the status bar';
  if (tag === 'header' && shell) return 'the title bar';
  if (el.id === 'tabs') return 'the document tabs';
  if (el.id === 'quick-bar') return 'the Quick Access Toolbar';
  if (el.id === 'tools') return 'the Toolbox';
  if (el.id === 'work') return 'the workspace';
  return '';
}

/** The named containers around an element, innermost first, with the elements themselves. */
export function placesOf(el: Element): { el: Element; text: string }[] {
  const out: { el: Element; text: string }[] = [];
  for (let p = el.parentElement; p && p !== p.ownerDocument.body; p = p.parentElement) {
    const t = placeOf(p);
    if (t) out.push({ el: p, text: t });
  }
  return out;
}

/** A selector that finds the element in the code (index.html or the TypeScript that builds it). */
export function findSelector(el: Element): string {
  const doc = el.ownerDocument;
  const count = (sel: string): number => { try { return doc.querySelectorAll(sel).length; } catch { return 0; } };
  const own = compound(el);
  if (own.startsWith('#') || count(own) === 1) return own;
  // climb, naming each level, until the path finds only this element
  const chain: string[] = [];
  for (let cur: Element | null = el; cur && cur !== doc.body && cur !== doc.documentElement; cur = cur.parentElement) {
    let c = compound(cur);
    const parent = cur.parentElement;
    if (!c.startsWith('#') && parent) {
      const kind = Array.from(parent.children).filter((x) => x.tagName === cur!.tagName);
      if (kind.length > 1 && count(`${c}`) > 1) c += `:nth-of-type(${kind.indexOf(cur) + 1})`;
    }
    chain.unshift(c);
    const sel = chain.join(' > ');
    if (count(sel) === 1) return sel;
    if (c.startsWith('#')) break;
  }
  // a path that starts at a child of the page itself: anchor it there
  if (!chain[0]?.startsWith('#') && count(`body > ${chain.join(' > ')}`) === 1) return `body > ${chain.join(' > ')}`;
  return chain.join(' > ');
}

/** One level of a selector: the id, a command attribute, or the tag with its lasting classes. */
function compound(el: Element): string {
  if (el.id) return `#${cssId(el.id)}`;
  for (const a of Array.from(el.attributes)) {
    if (/^data-(cmd|doc|sh|sl|tool|ds|id)$/.test(a.name) || /^data-[a-z]+-(tab|panel)$/.test(a.name)) return `[${a.name}="${quoted(a.value)}"]`;
  }
  const cls = Array.from(el.classList).filter((c) => !/^(on|active|open|sel|hover|uii-on)$/.test(c) && /^[A-Za-z_-][\w-]*$/.test(c));
  return el.tagName.toLowerCase() + (cls.length ? '.' + cls.join('.') : '');
}

/** An id for a selector: escaped where CSS.escape is there (every browser; not jsdom). */
function cssId(id: string): string {
  const css = (globalThis as { CSS?: { escape?: (s: string) => string } }).CSS;
  return css?.escape ? css.escape(id) : id.replace(/[^\w-]/g, (c) => `\\${c}`);
}

/** Box sizes in CSS pixels, read from the computed style. */
export interface BoxSizes {
  width: number; height: number;
  margin: [number, number, number, number];
  border: [number, number, number, number];
  padding: [number, number, number, number];
  gap: string;
  font: string;
}

const px = (s: string): number => Math.round((parseFloat(s) || 0) * 10) / 10;
const sides = (cs: CSSStyleDeclaration, pre: string, post = ''): [number, number, number, number] =>
  ['top', 'right', 'bottom', 'left'].map((s) => px(cs.getPropertyValue(`${pre}-${s}${post}`))) as [number, number, number, number];

export function boxSizes(el: Element): BoxSizes {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const flexy = /flex|grid/.test(cs.display);
  return {
    width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10,
    margin: sides(cs, 'margin'), border: sides(cs, 'border', '-width'), padding: sides(cs, 'padding'),
    gap: flexy && cs.gap && cs.gap !== 'normal' && cs.gap !== '0px' ? cs.gap.replace(/(\d)px/g, '$1 px') : '',
    font: `${px(cs.fontSize)} px, ${cs.fontWeight === '400' ? '' : `weight ${cs.fontWeight}, `}${cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()}`,
  };
}

/** "4 px", "top and bottom 2 px, left and right 6 px", or each side by name. */
export function sideText(v: [number, number, number, number]): string {
  const [t, r, b, l] = v;
  if (t === r && r === b && b === l) return `${t} px`;
  if (t === b && r === l) return `top and bottom ${t} px, left and right ${r} px`;
  return `top ${t} px, right ${r} px, bottom ${b} px, left ${l} px`;
}

/** The description Copy Description puts on the clipboard. */
export function describe(el: Element): string {
  const part = classify(el);
  const name = shownName(el);
  const places = placesOf(el).map((p) => p.text);
  const b = boxSizes(el);
  let s = `${part.name}${name ? ` "${name}"` : ''}`;
  if (places.length) s += ` in ${places.join(' of ')}`;
  s += `. Find it with ${findSelector(el)}. Size ${b.width} × ${b.height} px; padding ${sideText(b.padding)}; margin ${sideText(b.margin)}`;
  if (b.gap) s += `; gap ${b.gap}`;
  return s + '.';
}

const MINOR = new Set(['Text', 'Icon', 'Container', 'Label', 'Shortcut Key']);

/**
 * The part a person means when pointing: the button rather than the icon or text inside it. Climbs
 * from the element under the pointer to the nearest control or named container.
 */
export function snapToPart(el: Element): Element {
  const e: Element = el.closest('svg') ?? el;
  const lab = e.closest('label');
  if (lab && (lab as HTMLLabelElement).control) return (lab as HTMLLabelElement).control!;
  for (let p: Element | null = e; p && p !== p.ownerDocument.body; p = p.parentElement) {
    if (!MINOR.has(classify(p).name)) return p;
  }
  return e;
}

// ---------------------------------------------------------------- the overlay

const COLORS = { margin: 'rgba(246,178,107,.55)', border: 'rgba(255,229,153,.6)', padding: 'rgba(147,196,125,.55)', content: 'rgba(111,168,220,.55)' };

/** Something drawn in a drawing (atom, bond, arrow, text, shape): not a part of the window but of the document. */
export interface DrawingObject {
  /** Stays the same while the pointer is over the same object. */
  key: string;
  /** "Atom", "Bond", "Arrow"… */
  name: string;
  /** What it shows: "N", "Double bond". */
  label: string;
  /** Its box on the screen. */
  box: { left: number; top: number; width: number; height: number };
  /** Its own values, as stored in the drawing. */
  fields: [string, string][];
  /** Where to find it in the code: doc.atoms.get(12). */
  code: string;
  /** Just this object as a CDXML file (as Copy As ▸ CDXML Text gives for a selection). */
  cdxml: () => string;
  /** The same object found again as it is now (moved, zoomed, edited), or null once it is gone. */
  refresh?: () => DrawingObject | null;
}

export interface InspectorHooks {
  /** Put text on the clipboard; `what` names it ("Atom as CDXML") when the text itself is too long to show. */
  copy: (text: string, what?: string) => void;
  onStop?: () => void;
  /** The drawing object under a point of the screen, when the point is over a drawing. */
  /** The drawing object at a point of `el` (the element under the pointer), when `el` is the drawing. */
  drawingAt?: (x: number, y: number, el: Element) => DrawingObject | null;
}

/** The description Copy Description gives for a drawing object. */
export function describeObject(o: DrawingObject): string {
  const vals = o.fields.map(([k, v]) => `${k} ${v}`).join('; ');
  return `${o.name}${o.label ? ` "${o.label}"` : ''} in the drawing. Find it with ${o.code}. ${vals}.`;
}

/** The developer tool a key-map entry starts ("command inspect-element"), or null. */
export function devToolFor(bound: string | null | undefined): 'inspect-element' | 'annotate-window' | null {
  if (!bound) return null;
  const { verb, arg } = parseAction(bound);
  return verb === 'command' && (arg === 'inspect-element' || arg === 'annotate-window') ? arg : null;
}

/** Pointer and mouse events: while inspecting, none reach the app. */
export const POINTER_EVENTS = ['pointerdown', 'pointerup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'dragstart', 'touchstart', 'touchend'] as const;

/** A field the person is typing in: the arrows and Ctrl+C there are theirs, not the inspector's. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false;
  // (a drop-down list, slider or option button is not typed in: its arrow keys change a setting, so they are kept from it)
  return isTypingField(t) || !!t.closest('[contenteditable=""], [contenteditable="true"]');
}

/**
 * Keep an overlay where it shows: in the topmost modal window when one is open (a window opened with
 * showModal() sits above every z-index and makes the rest of the page inert), else in the page.
 */
export function keepOnTop(root: HTMLElement): MutationObserver {
  const place = (): void => {
    if (typeof document === 'undefined') return;
    const host = popupHost();
    if (root.parentElement !== host) host.append(root);
    // the File page makes everything else inert while it is open; the overlay must stay usable
    if (root.hasAttribute('inert')) root.removeAttribute('inert');
  };
  place();
  const mo = new MutationObserver(place);
  // childList too: a window removed from the page with the overlay in it takes the overlay along,
  // and it comes straight back (the check is cheap: one lookup, and nothing when it is in place)
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'inert'] });
  return mo;
}

export class UiInspector {
  private root: HTMLDivElement | null = null;
  private boxes: HTMLDivElement[] = [];
  private tag!: HTMLDivElement;
  private card!: HTMLDivElement;
  private hovered: Element | null = null;
  private pinned: Element | null = null;
  private hoverObj: DrawingObject | null = null;
  private pinObj: DrawingObject | null = null;
  private raf = 0;
  private exact = false;
  private last: { x: number; y: number } | null = null;
  private host: MutationObserver | null = null;
  private off: (() => void)[] = [];
  /** What the card was built for (an element, or a drawing object's key). */
  private cardFor: unknown = null;
  /** Where the part was last drawn, to follow it when the layout moves it. */
  private drawnAt = '';
  private follow = 0;
  constructor(private hooks: InspectorHooks) {}

  get on(): boolean { return this.root !== null; }

  toggle(): void { if (this.on) this.stop(); else this.start(); }

  start(): void {
    if (this.root) return;
    const root = document.createElement('div');
    root.id = 'ui-inspector';
    root.className = 'uii';
    for (const k of ['margin', 'border', 'padding', 'content'] as const) {
      const b = document.createElement('div');
      b.className = `uii-box uii-${k}`;
      if (k === 'content') b.style.background = COLORS[k];
      else b.style.borderColor = COLORS[k];
      root.append(b);
      this.boxes.push(b);
    }
    this.tag = document.createElement('div');
    this.tag.className = 'uii-tag';
    this.card = document.createElement('div');
    this.card.className = 'uii-card';
    this.card.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-label', 'Inspect Element');
    root.append(this.tag, this.card);
    this.root = root;
    this.host = keepOnTop(root);
    document.documentElement.classList.add('uii-on');
    // first of every handler (src/ui/dev-capture.ts): the card's own clicks work but go no further,
    // so the app's outside-click handlers never shut the menu or window being looked at
    this.off = [ownRoot(root), onFirst((e, inside) => {
      if (e.type === 'pointermove') this.move(e as PointerEvent, inside);
      else if (!inside && (POINTER_EVENTS as readonly string[]).includes(e.type)) this.swallow(e);
    })];
    window.addEventListener('scroll', this.redraw, true);
    window.addEventListener('resize', this.redraw);
    // a panel that opens or a ribbon that folds moves things without a scroll or a resize: each
    // frame, the part's place is checked and the outline redrawn when it has moved
    const follow = (): void => {
      if (!this.root) return;
      const el = this.pinned ?? this.hovered;
      const obj = this.pinned ? this.pinObj : this.hoverObj;
      if (obj) {
        // a drawing object moves with a pan or a zoom, and changes with an edit: found again each
        // frame by what it is (its kind and number), and let go once it is gone or the tab changed
        const again = obj.refresh ? obj.refresh() : obj;
        if (!again) { if (this.pinned) this.pin(null); else { this.hoverObj = null; this.draw(); } }
        else {
          const at = `${JSON.stringify(again.box)} ${JSON.stringify(again.fields)} ${again.label}`;
          if (this.pinned) this.pinObj = again; else this.hoverObj = again;
          if (at !== this.drawnAt) { this.drawnAt = at; this.cardFor = null; this.draw(); }
        }
      } else if (el) {
        const r = el.getBoundingClientRect();
        const at = `${r.left} ${r.top} ${r.width} ${r.height} ${el.isConnected}`;
        if (at !== this.drawnAt) { this.drawnAt = at; this.draw(); }
      }
      this.follow = requestAnimationFrame(follow);
    };
    this.follow = requestAnimationFrame(follow);
  }

  stop(): void {
    if (!this.root) return;
    cancelAnimationFrame(this.follow);
    closeTips(this.root);
    for (const off of this.off) off();
    this.off = [];
    window.removeEventListener('scroll', this.redraw, true);
    window.removeEventListener('resize', this.redraw);
    cancelAnimationFrame(this.raf);
    this.host?.disconnect();
    this.host = null;
    this.root.remove();
    this.root = null;
    this.boxes = [];
    this.hovered = this.pinned = null;
    this.hoverObj = this.pinObj = null;
    this.exact = false;
    this.last = null;
    this.cardFor = null;
    this.drawnAt = '';
    document.documentElement.classList.remove('uii-on');
    this.hooks.onStop?.();
  }

  /** Select an element as if it had been clicked (also used by the tests and the screenshots). */
  pin(el: Element | null, obj: DrawingObject | null = null): void {
    this.cardFor = null;
    this.pinned = el;
    this.hovered = el;
    this.pinObj = this.hoverObj = el ? obj : null;
    this.draw();
  }

  /** The drawing object under a point, when the point is over a drawing and Shift is not held. */
  private objectAt(el: Element | null, x: number, y: number): DrawingObject | null {
    if (!el || this.exact || !this.hooks.drawingAt || el.tagName !== 'CANVAS') return null;
    return this.hooks.drawingAt(x, y, el);
  }

  /**
   * The inspector's keys. main.ts calls this from a key handler registered before the app's own, so
   * a key the inspector uses never also reaches the app. True when it took the key.
   */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.root) return false;
    const take = (): true => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); return true; };
    if (e.key === 'Shift') {
      this.exact = e.type === 'keydown';
      this.retarget();
      return false;
    }
    if (e.type !== 'keydown') return false;
    if (e.key === 'Escape') {
      if (this.pinned) this.pin(null); else this.stop();
      return take();
    }
    // keys typed in a field (including the app's own) stay with the field
    if (isTypingTarget(e.target)) return false;
    // Enter or Space on a focused control (reached with Tab) names it, rather than working it;
    // in a menu, the File page or a window they still move about (their click is named instead)
    const at = e.target instanceof Element ? e.target : null;
    if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey && at && at !== document.body
      && at.tagName !== 'CANVAS' && !at.closest(BROWSING) && !this.root.contains(at)) {
      this.pin(snapToPart(at));
      e.preventDefault();
      return take();
    }
    const cur = this.pinned;
    // Ctrl+C with text selected (in the card, say) copies that text as usual
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && getSelection()?.toString()) return false;
    if (this.pinObj && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c' && !getSelection()?.toString()) {
      this.hooks.copy(describeObject(this.pinObj));
      return take();
    }
    // Ctrl+C copies the part pinned, or else the one under the pointer
    const copyTarget = cur ?? this.hovered;
    if (copyTarget && !this.hoverObj && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !getSelection()?.toString()) {
      this.hooks.copy(describe(copyTarget));
      return take();
    }
    if (!cur && this.hoverObj && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c') {
      this.hooks.copy(describeObject(this.hoverObj));
      return take();
    }
    if (!cur || e.altKey) return swallowAppKey(e) ? take() : false;
    if (e.key === 'ArrowUp' && !e.ctrlKey && !e.metaKey) {
      const up = cur.parentElement;
      if (up && up !== document.body) this.pin(up);
      return take();
    }
    if (e.key === 'ArrowDown' && !e.ctrlKey && !e.metaKey) {
      const down = Array.from(cur.children).find(shows);
      if (down) this.pin(down);
      return take();
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c' && !getSelection()?.toString()) {
      this.hooks.copy(describe(cur));
      return take();
    }
    return swallowAppKey(e) ? take() : false;
  }

  private target(x: number, y: number): Element | null {
    for (const el of document.elementsFromPoint(x, y)) {
      if (this.root?.contains(el)) continue;
      if (el === document.body || el === document.documentElement) return null;
      // Shift points at the exact element, like a browser's Inspect Element
      return this.exact ? el : snapToPart(el);
    }
    return null;
  }

  private retarget(): void {
    if (!this.last || this.pinned) return;
    const t = this.target(this.last.x, this.last.y);
    const o = this.objectAt(t, this.last.x, this.last.y);
    if (t !== this.hovered || o?.key !== this.hoverObj?.key) { this.hovered = t; this.hoverObj = o; this.draw(); }
  }

  private swallow = (e: Event): void => {
    // (a touch's preventDefault on a passive window listener only warns; its pointer events are stopped)
    if (!e.type.startsWith('touch')) e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;
    const me = e as MouseEvent;
    // a click made with Enter or Space has no point (detail 0): it names the focused control
    if (me.detail === 0) { if (e.target instanceof Element && e.target !== document.body) this.pin(snapToPart(e.target)); return; }
    this.exact = me.shiftKey;
    const t = this.target(me.clientX, me.clientY);
    this.pin(t, this.objectAt(t, me.clientX, me.clientY));
  };

  private move = (e: PointerEvent, inside: boolean): void => {
    this.exact = e.shiftKey;
    this.last = { x: e.clientX, y: e.clientY };
    if (inside || this.pinned) return;
    this.retarget();
  };

  private redraw = (): void => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      // what is under a still pointer changes as the page scrolls
      if (!this.pinned && this.last) { this.hovered = null; this.retarget(); return; }
      // (a pinned drawing object is followed by the frame loop in start())
      this.draw();
    });
  };

  private draw(): void {
    // a pinned part that has gone (its window closed, a panel redrawn) lets go
    if (this.pinned && !this.pinned.isConnected) this.pinned = this.hovered = null;
    const el = this.pinned ?? this.hovered;
    const obj = this.pinned ? this.pinObj : this.hoverObj;
    if (el && obj) { this.drawObject(obj); return; }
    const show = !!el;
    for (const b of this.boxes) b.hidden = !show;
    this.tag.hidden = !show || !!this.pinned;
    this.card.hidden = !this.pinned;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const s = boxSizes(el);
    const [mt, mr, mb, ml] = s.margin, [bt, br, bb, bl] = s.border, [pt, pr, pb, pl] = s.padding;
    const place = (b: HTMLDivElement, x: number, y: number, w: number, h: number): void => {
      Object.assign(b.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` });
    };
    // each of margin, border and padding is a frame as thick as that side (border-box), so the
    // colors never stack; the content box is filled
    const frame = (b: HTMLDivElement, w: [number, number, number, number]): void => {
      b.style.borderWidth = w.map((x) => `${Math.max(0, x)}px`).join(' ');
    };
    place(this.boxes[0], r.left - ml, r.top - mt, r.width + ml + mr, r.height + mt + mb);
    frame(this.boxes[0], s.margin);
    place(this.boxes[1], r.left, r.top, r.width, r.height);
    frame(this.boxes[1], s.border);
    place(this.boxes[2], r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb);
    frame(this.boxes[2], s.padding);
    place(this.boxes[3], r.left + bl + pl, r.top + bt + pt, r.width - bl - br - pl - pr, r.height - bt - bb - pt - pb);
    const part = classify(el);
    const name = shownName(el);
    if (!this.pinned) {
      this.tag.replaceChildren(
        span('uii-name', part.name), name ? span('uii-shown', ` “${name}”`) : '', span('uii-size', `  ${s.width} × ${s.height}`));
      this.position(this.tag, r);
      return;
    }
    if (this.cardFor !== el) { this.fillCard(el, part, name, s); this.cardFor = el; }
    this.position(this.card, r);
  }

  /** A drawing object: an outline round it, and its name or a card of its own values. */
  private drawObject(o: DrawingObject): void {
    const r = o.box;
    for (const b of this.boxes) b.hidden = true;
    const content = this.boxes[3];
    content.hidden = false;
    Object.assign(content.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const rect = new DOMRect(r.left, r.top, r.width, r.height);
    const pinned = this.pinObj === o;
    this.tag.hidden = pinned;
    this.card.hidden = !pinned;
    if (!pinned) {
      this.tag.replaceChildren(span('uii-name', o.name), o.label ? span('uii-shown', ` “${o.label}”`) : '', span('uii-size', '  in the drawing'));
      this.position(this.tag, rect);
      return;
    }
    // the card is built once for what is pinned; a scroll only moves it (a rebuilt card would lose
    // a click under way, and its open "i")
    if (this.cardFor === o.key) { this.position(this.card, rect); return; }
    this.cardFor = o.key;
    const head = div('uii-head');
    head.append(span('uii-title', o.name), toolInfo('Something drawn in the document, not a part of the window. Its values are as the drawing stores them; positions are in points from the drawing\'s top left.', 'uii-info'),
      button('uii-x', '×', 'Close (Esc)', () => this.pin(null)));
    const rows = div('uii-rows');
    const row = (k: string, v: string): void => { rows.append(span('uii-k', k), span('uii-v', v)); };
    if (o.label) row('Label', o.label);
    row('In', 'the drawing');
    for (const [k, v] of o.fields) row(k, v);
    row('Code', o.code);
    const foot = div('uii-foot');
    foot.append(
      button('uii-btn', 'Copy CDXML', 'Copy just this object as CDXML text', () => this.hooks.copy(o.cdxml(), `${o.name} as CDXML`)),
      button('uii-btn uii-primary', 'Copy Description', 'Copy a description of this object and its values (Ctrl+C)', () => this.hooks.copy(describeObject(o))),
    );
    this.card.replaceChildren(head, rows, foot);
    this.position(this.card, rect);
  }

  private fillCard(el: Element, part: UiPart, name: string, s: BoxSizes): void {
    const head = div('uii-head');
    const title = span('uii-title', part.name);
    const close = button('uii-x', '×', 'Close (Esc)', () => this.pin(null));
    head.append(title, toolInfo(part.what, 'uii-info'), close);
    const rows = div('uii-rows');
    const row = (k: string, v: Node | string): void => { rows.append(span('uii-k', k), typeof v === 'string' ? span('uii-v', v) : v); };
    if (name) row('Label', name);
    const places = placesOf(el);
    if (places.length) {
      const crumbs = span('uii-v uii-crumbs', '');
      places.forEach((p, i) => {
        if (i) crumbs.append(' ‹ ');
        crumbs.append(button('uii-crumb', p.text.replace(/^the /, ''), 'Select this', () => this.pin(p.el)));
      });
      row('In', crumbs);
    }
    row('Size', `${s.width} × ${s.height} px`);
    row('Padding', sideText(s.padding));
    row('Margin', sideText(s.margin));
    if (s.border.some((x) => x)) row('Border', sideText(s.border));
    if (s.gap) row('Gap', s.gap);
    row('Font', s.font);
    row('Code', findSelector(el));
    const foot = div('uii-foot');
    foot.append(
      button('uii-btn', '↑ Parent', 'Select the part around this one (↑)', () => { if (el.parentElement && el.parentElement !== document.body) this.pin(el.parentElement); }),
      button('uii-btn uii-primary', 'Copy Description', 'Copy a description that names this part, for asking for a change (Ctrl+C)', () => this.hooks.copy(describe(el))),
    );
    this.card.replaceChildren(head, rows, foot);
  }

  /** Below the element if there is room, else above; kept inside the window. */
  private position(box: HTMLElement, r: DOMRect): void {
    box.style.left = '0px'; box.style.top = '0px';
    const w = box.offsetWidth, h = box.offsetHeight, vw = innerWidth, vh = innerHeight;
    let y = r.bottom + 6;
    if (y + h > vh - 4) y = r.top - h - 6;
    if (y < 4) y = Math.min(vh - h - 4, Math.max(4, r.top + 6));
    const x = Math.min(Math.max(4, r.left), vw - w - 4);
    box.style.left = `${x}px`; box.style.top = `${y}px`;
  }
}

/** Shown on screen: not hidden, a style or a script, and with some size. */
function shows(el: Element): boolean {
  if (el instanceof HTMLElement && el.hidden) return false;
  if (['STYLE', 'SCRIPT', 'TEMPLATE'].includes(el.tagName)) return false;
  const r = el.getBoundingClientRect();
  // jsdom has no layout: count an element with no size there as shown
  return r.width > 0 || r.height > 0 || typeof (globalThis as { process?: unknown }).process === 'object';
}

/** Where the keys move around a menu, the File page, a window or a row of tabs, not the drawing. */
const BROWSING = '[role="menu"], [role="menubar"], [role="dialog"], dialog, #backstage, [role="tablist"], [role="listbox"], [role="tree"]';
const MENU = '[role="menu"], [role="menubar"]';
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * A key that would change the document or run a command while a developer tool covers the window.
 * Only these still work: Tab, F10, Alt on its own and Alt with a letter the app does not bind to a
 * command (to reach the menus), Ctrl+, (Settings), the
 * keys that move around a menu, the File page, a window or a row of tabs while one has the focus,
 * and a menu's own letters. Everything else (the drawing tools' letters, Delete, the arrows that
 * nudge, Ctrl and Alt shortcuts, F-keys) is swallowed.
 */
let boundInApp: (e: KeyboardEvent) => boolean = () => false;
/** main.ts tells the tools which keys the app binds to commands (Keyboard Shortcuts, as set). */
export function setAppKeys(isBound: (e: KeyboardEvent) => boolean): void { boundInApp = isBound; }

export function swallowAppKey(e: KeyboardEvent): boolean {
  if (isTypingTarget(e.target)) return false;
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'Tab', 'F10', 'Escape'].includes(e.key)) return false;
  if ((e.ctrlKey || e.metaKey) && e.key === ',' && !e.altKey) return false;
  const at = e.target instanceof Element ? e.target : null;
  if (!e.ctrlKey && !e.metaKey && !e.altKey && at?.closest(BROWSING)) {
    if (MOVE_KEYS.has(e.key)) return false;
    if (e.key.length === 1 && at.closest(MENU)) return false;
  }
  // Alt and a letter opens a menu (Alt+F the File menu), unless the app binds it to a command (Alt+K)
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^[a-z]$/i.test(e.key)) return boundInApp(e);
  return true;
}

function span(cls: string, text: string): HTMLSpanElement {
  const s = document.createElement('span'); s.className = cls; s.textContent = text; return s;
}
function div(cls: string): HTMLDivElement {
  const d = document.createElement('div'); d.className = cls; return d;
}
const button = toolButton;

/** An "i" for a tool's card or bar: its click toggles the tip there, since the app never sees it. */
/** Shut any open tip of a tool's "i" (the press that would shut it never reaches the tip). */
export function closeTips(root: Element): void {
  if (root.querySelector('.info-icon[aria-expanded="true"]')) closeTip();
}

export function toolInfo(text: string, cls: string): HTMLElement {
  const i = infoIcon(text, cls);
  onAction(i, () => toggleTip(i));
  return i;
}
