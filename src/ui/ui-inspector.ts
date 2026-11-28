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

/** The standard name of one element of the window. */
export function classify(el: Element): UiPart {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role') ?? '';
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  const parent = el.parentElement;
  // Chemweave's own parts first: they carry classes and ids, not roles
  if (has(el, 'rb-split')) return P('Split Button', 'A button with an arrow beside it: the button runs the command, the arrow opens choices for it.');
  if (parent && has(parent, 'rb-split') && tag === 'button') return P('Split Button (main part)', 'The part of a split button that runs the command straight away.');
  if (parent && has(parent, 'rb-split')) return P('Split Button (arrow)', 'The arrow part of a split button: it opens the choices.');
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
  if (has(el, 'tb-head')) return P('Title Bar', 'The strip along the top of a toolbox or panel: drag it to move the box.');
  if (tag === 'aside') return P('Side Panel', 'A panel docked at the side of the window (Office calls it a task pane).');
  if (tag === 'footer' || el.id === 'status') return P('Status Bar', 'The strip along the bottom of the window with readouts and view buttons.');
  if (tag === 'header') return P('Title Bar and Menu Bar', 'The top strip with the menus, the Quick Access Toolbar and the window name.');
  if (el.id === 'work') return P('Workspace', 'The main area where the document is shown.');
  if (el.id === 'flash') return P('Toast', 'A short message that appears for a few seconds and goes away by itself.');
  if (tag === 'canvas') return P('Canvas', 'A drawing surface: what is on it is painted, not made of separate controls.');
  if (has(el, 'sb-views')) return P('View Buttons', 'A set of buttons that switch between views; one is on at a time.');
  if (has(el, 'welcome-card')) return P('Card', 'A boxed block of related content.');
  // standard controls
  if (tag === 'dialog') return el.hasAttribute('open') && el.matches(':modal')
    ? P('Dialog Box (modal)', 'A window that must be closed before you can work in the rest of the program.')
    : P('Dialog Box', 'A window of settings or a message.');
  if (role === 'menu') return P('Menu', 'A list of commands that drops down from a button or appears on right-click.');
  if (role === 'menubar') return P('Menu Bar', 'The row of menu names.');
  if (role === 'menuitemcheckbox') return P('Menu Item (check)', 'A menu command that turns something on or off; a check mark shows when it is on.');
  if (role === 'menuitemradio') return P('Menu Item (option)', 'One of several menu choices of which only one can be on.');
  if (role === 'menuitem') return el.getAttribute('aria-haspopup') ? P('Submenu Item', 'A menu command that opens a further menu.') : P('Menu Item', 'One command in a menu.');
  if (role === 'tab') return parent?.closest('.ribbon') ? P('Ribbon Tab', 'The name of one page of the ribbon; click to show its commands.') : P('Tab', 'One of a row of labels that switch which page is shown below.');
  if (role === 'tablist') return P('Tab Row', 'A row of tabs (WAI-ARIA: tab list).');
  if (role === 'tabpanel') return P('Tab Page', 'The content shown for the selected tab (WAI-ARIA: tab panel).');
  if (role === 'toolbar') return P('Toolbar', 'A row or column of command buttons.');
  if (role === 'tooltip') return P('Tooltip', 'A small label that appears on hover and disappears on its own; it cannot be clicked.');
  if (role === 'listbox' || (tag === 'select' && (el as HTMLSelectElement).multiple)) return P('List Box', 'A visible list to pick one or more items from.');
  if (role === 'tree') return P('Tree View', 'A list of items that fold open and closed in levels.');
  if (role === 'grid' || tag === 'table') return P(role === 'grid' ? 'Grid' : 'Table', 'Rows and columns of cells.');
  if (role === 'radiogroup') return P('Option Group', 'A set of options of which only one can be on (WAI-ARIA: radio group).');
  if (role === 'status') return P('Status Message', 'Text that updates to say what is happening.');
  if (role === 'separator' || tag === 'hr') return P('Separator', 'A thin line that divides groups of commands.');
  if (tag === 'select') return P('Drop-Down List', 'A box that opens a list to pick one value (also called a select or combo box).');
  if (tag === 'textarea') return P('Text Box (multiline)', 'A box to type several lines of text.');
  if (tag === 'input') {
    if (type === 'checkbox') return el.getAttribute('role') === 'switch' ? P('Switch', 'An on/off control that takes effect at once.') : P('Check Box', 'A box to tick on or off; each one is independent.');
    if (type === 'radio') return P('Option Button', 'One choice of a set where only one can be on (also called a radio button).');
    if (type === 'range') return P('Slider', 'A handle dragged along a track to choose a value.');
    if (type === 'number') return P('Spin Box', 'A number box with up and down arrows (also called a stepper).');
    if (type === 'color') return P('Color Picker', 'A control that opens a choice of colors.');
    if (type === 'button' || type === 'submit') return P('Button', 'Runs a command when clicked.');
    return P('Text Box', 'A box to type a value in (also called a text field).');
  }
  if (tag === 'button' || role === 'button') {
    if (el.getAttribute('aria-haspopup') || /▾\s*$/.test(el.textContent ?? '')) return P('Menu Button', 'A button that opens a menu (also called a drop-down button).');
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
  return P('Container', 'A box that holds other parts and lays them out.');
}

/** First sentence of a tooltip, without the shortcut: "Bold (Ctrl+B): makes…" → "Bold". */
function shortTitle(t: string): string {
  return t.split(/[:.(\n]| – | — /)[0].trim();
}

/** The name Chemweave shows for this element (its label, tooltip or text), or ''. */
export function shownName(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
    if (t) return t;
  }
  if (has(el, 'rb-group')) return el.querySelector(':scope > .rb-label')?.textContent?.trim() ?? '';
  const title = el.getAttribute('title');
  if (title) return shortTitle(title);
  const tag = el.tagName.toLowerCase();
  if (tag === 'dialog' || tag === 'section') {
    const h = el.querySelector('h1, h2, h3');
    if (h?.textContent) return h.textContent.trim();
  }
  if (['button', 'a', 'label', 'h1', 'h2', 'h3', 'h4', 'kbd'].includes(tag) || /^menuitem|^tab$|^option$/.test(el.getAttribute('role') ?? '')) {
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t && t.length <= 40) return t;
  }
  return '';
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
  if (tag === 'section' && el.parentElement?.closest('aside')) { const n = shownName(el); return n ? `the ${n} pane` : 'a pane'; }
  if (has(el, 'toolbox')) return (el as HTMLElement).dataset.id === 'details' ? 'the Side Panel' : `the ${el.getAttribute('aria-label') ?? ''} toolbox`.replace('  ', ' ');
  if (tag === 'aside') return 'the Side Panel';
  if (tag === 'footer') return 'the status bar';
  if (tag === 'header') return 'the title bar';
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
  if (el.id) return `#${el.id}`;
  for (const a of Array.from(el.attributes)) {
    if (/^data-(cmd|doc|sh|sl|tool|ds)$/.test(a.name) || /^data-[a-z]+-(tab|panel)$/.test(a.name)) return `[${a.name}="${a.value}"]`;
  }
  const cls = Array.from(el.classList).filter((c) => !/^(on|active|open|sel|hover)$/.test(c));
  const own = el.tagName.toLowerCase() + (cls.length ? '.' + cls.join('.') : '');
  const anchor = el.parentElement?.closest('[id]');
  return anchor ? `#${anchor.id} ${own}` : own;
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
    gap: flexy && cs.gap && cs.gap !== 'normal' && cs.gap !== '0px' ? cs.gap : '',
    font: `${px(cs.fontSize)} px ${cs.fontWeight === '400' ? '' : `weight ${cs.fontWeight} `}${cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()}`.replace(/\s+/g, ' '),
  };
}

const sideText = (v: [number, number, number, number]): string =>
  v.every((x) => x === v[0]) ? `${v[0]}` : v[1] === v[3] && v[0] === v[2] ? `${v[0]} ${v[1]}` : v.join(' ');

/** The sentence Copy Description puts on the clipboard. */
export function describe(el: Element): string {
  const part = classify(el);
  const name = shownName(el);
  const places = placesOf(el).map((p) => p.text);
  const b = boxSizes(el);
  let s = `${part.name}${name ? ` "${name}"` : ''}`;
  if (places.length) s += ` in ${places.join(' of ')}`;
  s += `. Find it with ${findSelector(el)}. Size ${b.width} × ${b.height} px; padding ${sideText(b.padding)} px; margin ${sideText(b.margin)} px`;
  if (b.gap) s += `; gap ${b.gap}`;
  return s + '.';
}

const MINOR = new Set(['Text', 'Icon', 'Container', 'Label', 'Shortcut Key']);

/**
 * The part a person means when pointing: the button rather than the icon or text inside it. Climbs
 * from the element under the pointer to the nearest control or named container.
 */
export function snapToPart(el: Element): Element {
  let e: Element = el.closest('svg') ?? el;
  for (let p: Element | null = e; p && p !== p.ownerDocument.body; p = p.parentElement) {
    if (!MINOR.has(classify(p).name)) return p;
  }
  return e;
}

// ---------------------------------------------------------------- the overlay

const COLORS = { margin: 'rgba(246,178,107,.55)', border: 'rgba(255,229,153,.6)', padding: 'rgba(147,196,125,.55)', content: 'rgba(111,168,220,.55)' };

export interface InspectorHooks {
  copy: (text: string) => void;
  onStop?: () => void;
}

export class UiInspector {
  private root: HTMLDivElement | null = null;
  private boxes: HTMLDivElement[] = [];
  private tag!: HTMLDivElement;
  private card!: HTMLDivElement;
  private hovered: Element | null = null;
  private pinned: Element | null = null;
  private raf = 0;
  private exact = false;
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
    document.body.append(root);
    this.root = root;
    document.documentElement.classList.add('uii-on');
    for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'mousedown', 'mouseup'] as const) window.addEventListener(t, this.swallow, true);
    window.addEventListener('pointermove', this.move, true);
    window.addEventListener('keydown', this.key, true);
    window.addEventListener('scroll', this.redraw, true);
    window.addEventListener('resize', this.redraw);
  }

  stop(): void {
    if (!this.root) return;
    for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'mousedown', 'mouseup'] as const) window.removeEventListener(t, this.swallow, true);
    window.removeEventListener('pointermove', this.move, true);
    window.removeEventListener('keydown', this.key, true);
    window.removeEventListener('scroll', this.redraw, true);
    window.removeEventListener('resize', this.redraw);
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.root = null;
    this.boxes = [];
    this.hovered = this.pinned = null;
    document.documentElement.classList.remove('uii-on');
    this.hooks.onStop?.();
  }

  /** Select an element as if it had been clicked (also used by the tests and the screenshots). */
  pin(el: Element | null): void {
    this.pinned = el;
    this.hovered = el;
    this.draw();
  }

  private inCard(e: Event): boolean {
    return !!this.root && e.composedPath().includes(this.card);
  }

  private target(x: number, y: number): Element | null {
    for (const el of document.elementsFromPoint(x, y)) {
      if (this.root?.contains(el)) continue;
      // Shift points at the exact element, like a browser's Inspect Element
      return this.exact ? el : snapToPart(el);
    }
    return null;
  }

  private swallow = (e: Event): void => {
    if (this.inCard(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.type === 'click') {
      const me = e as MouseEvent;
      this.exact = me.shiftKey;
      this.pin(this.target(me.clientX, me.clientY));
    }
  };

  private move = (e: PointerEvent): void => {
    this.exact = e.shiftKey;
    if (this.inCard(e) || this.pinned) return;
    const t = this.target(e.clientX, e.clientY);
    if (t === this.hovered) return;
    this.hovered = t;
    this.draw();
  };

  private key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.pinned) this.pin(null); else this.stop(); return; }
    const cur = this.pinned ?? this.hovered;
    if (!cur) return;
    if (e.key === 'ArrowUp' && cur.parentElement && cur.parentElement !== document.body) { e.preventDefault(); e.stopPropagation(); this.pin(cur.parentElement); }
    else if (e.key === 'ArrowDown' && cur.firstElementChild) { e.preventDefault(); e.stopPropagation(); this.pin(cur.firstElementChild); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !e.shiftKey && this.pinned && !getSelection()?.toString()) { e.preventDefault(); e.stopPropagation(); this.hooks.copy(describe(this.pinned)); }
  };

  private redraw = (): void => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.draw());
  };

  private draw(): void {
    const el = this.pinned ?? this.hovered;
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
    this.fillCard(el, part, name, s);
    this.position(this.card, r);
  }

  private fillCard(el: Element, part: UiPart, name: string, s: BoxSizes): void {
    const head = div('uii-head');
    const title = span('uii-title', part.name);
    const info = span('uii-i', 'i');
    info.title = part.what;
    const close = button('uii-x', '×', 'Close (Esc)', () => this.pin(null));
    head.append(title, info, close);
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
    row('Padding', `${sideText(s.padding)} px`);
    row('Margin', `${sideText(s.margin)} px`);
    if (s.border.some((x) => x)) row('Border', `${sideText(s.border)} px`);
    if (s.gap) row('Gap', s.gap);
    row('Font', s.font);
    const sel = findSelector(el);
    row('Code', sel);
    const foot = div('uii-foot');
    foot.append(
      button('uii-btn', '↑ Parent', 'Select the part around this one (↑)', () => { if (el.parentElement && el.parentElement !== document.body) this.pin(el.parentElement); }),
      button('uii-btn uii-primary', 'Copy Description', 'Copy a sentence that names this part, for asking for a change (Ctrl+C)', () => this.hooks.copy(describe(el))),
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

function span(cls: string, text: string): HTMLSpanElement {
  const s = document.createElement('span'); s.className = cls; s.textContent = text; return s;
}
function div(cls: string): HTMLDivElement {
  const d = document.createElement('div'); d.className = cls; return d;
}
function button(cls: string, text: string, title: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = text; b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
  return b;
}
