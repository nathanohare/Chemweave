// The Hotkeys page's keyboard: a picture of the keyboard with what each key does written on it,
// coloured by kind (atom labels, growing a structure, bond types, tools, file and editing
// commands, zoom and view, arranging, text). Pick where the pointer is (an atom, a bond, empty
// space, anywhere) and hold Shift, Ctrl or Alt to see those keys; rest on a key to read its
// action in full, and click it to give it another one or take it away.

import { tokenize } from '../chem/labels';
import { keymap, CONTEXTS, DEFAULT_KEYS, actionName, actionsFor, chordOf, displayChord, parseAction, type KeyContext, keyReserved, RESERVED_KEY } from '../editor/keymap';

/** A key on the board: what it types plain and with Shift, its physical code, and its width in key units. */
interface BoardKey { key: string; shift?: string; code: string; w?: number; label?: string; tall?: boolean; wide?: boolean }

const k = (key: string, shift: string | undefined, code: string, w?: number, label?: string): BoardKey => ({ key, shift, code, w, label });
const letter = (c: string): BoardKey => k(c, c.toUpperCase(), `Key${c.toUpperCase()}`);

/** A US keyboard, row by row (the layout most of the default keys are named on). */
export const BOARD: BoardKey[][] = [
  [k('Escape', undefined, 'Escape', 1.25, 'Esc'), ...Array.from({ length: 12 }, (_, i) => k(`F${i + 1}`, undefined, `F${i + 1}`))],
  [k('`', '~', 'Backquote'), ...'1234567890'.split('').map((d, i) => k(d, '!@#$%^&*()'[i], `Digit${d}`)), k('-', '_', 'Minus'), k('=', '+', 'Equal'), k('Backspace', undefined, 'Backspace', 1.75, '⌫')],
  [k('Tab', undefined, 'Tab', 1.4), ...'qwertyuiop'.split('').map(letter), k('[', '{', 'BracketLeft'), k(']', '}', 'BracketRight'), k('\\', '|', 'Backslash', 1.35)],
  [k('CapsLock', undefined, 'CapsLock', 1.7, 'Caps'), ...'asdfghjkl'.split('').map(letter), k(';', ':', 'Semicolon'), k("'", '"', 'Quote'), k('Enter', undefined, 'Enter', 2.05, 'Enter')],
  [k('Shift', undefined, 'ShiftLeft', 2.25), ...'zxcvbnm'.split('').map(letter), k(',', '<', 'Comma'), k('.', '>', 'Period'), k('/', '?', 'Slash'), k('Shift', undefined, 'ShiftRight', 2.5)],
  [k('Control', undefined, 'ControlLeft', 1.5, 'Ctrl'), k('Alt', undefined, 'AltLeft', 1.25, 'Alt'), k(' ', undefined, 'Space', 6.1, 'Space'), k('Alt', undefined, 'AltRight', 1.25, 'Alt'), k('Delete', undefined, 'Delete', 1.25, 'Del'),
    k('ArrowLeft', undefined, 'ArrowLeft', 1, '←'), k('ArrowUp', undefined, 'ArrowUp', 1, '↑'), k('ArrowDown', undefined, 'ArrowDown', 1, '↓'), k('ArrowRight', undefined, 'ArrowRight', 1, '→')],
];

/** Navigation & Numpad keys shown beside the main keyboard (4 columns × 6 rows, matching BOARD's height). */
export const NUMPAD: BoardKey[] = [
  k('Home', undefined, 'Home', 1, 'Home'),
  k('End', undefined, 'End', 1, 'End'),
  k('PageUp', undefined, 'PageUp', 1, 'PgUp'),
  k('PageDown', undefined, 'PageDown', 1, 'PgDn'),
  k('NumLock', undefined, 'NumLock', 1, 'Num'),
  k('/', undefined, 'NumpadDivide', 1, '÷'),
  k('*', undefined, 'NumpadMultiply', 1, '×'),
  k('-', undefined, 'NumpadSubtract', 1, '−'),
  k('7', undefined, 'Numpad7', 1, '7'),
  k('8', undefined, 'Numpad8', 1, '8'),
  k('9', undefined, 'Numpad9', 1, '9'),
  { key: '+', code: 'NumpadAdd', label: '+', tall: true },
  k('4', undefined, 'Numpad4', 1, '4'),
  k('5', undefined, 'Numpad5', 1, '5'),
  k('6', undefined, 'Numpad6', 1, '6'),
  k('1', undefined, 'Numpad1', 1, '1'),
  k('2', undefined, 'Numpad2', 1, '2'),
  k('3', undefined, 'Numpad3', 1, '3'),
  { key: 'Enter', code: 'NumpadEnter', label: '↵', tall: true },
  { key: '0', code: 'Numpad0', label: '0', wide: true },
  k('.', undefined, 'NumpadDecimal', 1, '.'),
];

const MOD_KEYS = new Set(['Shift', 'Control', 'Alt', 'CapsLock', 'NumLock']);

/**
 * The action each row of the shortcut chooser stands for, kept beside the row rather than in its
 * attributes: a custom one holds the search box's text ("label OTBS"), which stays out of the page.
 */
const ROW_ACTION = new WeakMap<Element, string>();
/** The action a shortcut chooser row binds (for tests). */
export const rowAction = (row: Element): string | undefined => ROW_ACTION.get(row);

/** The kinds keys are coloured by. */
export const KINDS: { id: string; name: string; colour: string }[] = [
  { id: 'label', name: 'Atom labels', colour: '#2f6fdf' },
  { id: 'grow', name: 'Growing a structure', colour: '#1e8a50' },
  { id: 'ring', name: 'Rings', colour: '#0f8f8f' },
  { id: 'bond', name: 'Bond types', colour: '#7b3fbf' },
  { id: 'mark', name: 'Charges and marks', colour: '#c2410c' },
  { id: 'move', name: 'Moving the highlight', colour: '#8a6d1f' },
  { id: 'tool', name: 'Tools', colour: '#b0337a' },
  { id: 'file', name: 'File and editing', colour: '#475569' },
  { id: 'view', name: 'Zoom and view', colour: '#0369a1' },
  { id: 'arrange', name: 'Arranging', colour: '#a16207' },
  { id: 'chem', name: 'Chemistry commands', colour: '#15803d' },
  { id: 'text', name: 'Text and formatting', colour: '#9333ea' },
  { id: 'other', name: 'Other', colour: '#6b7280' },
];

/** The kind an action is, for its colour. */
export function kindOf(action: string): string {
  const { verb, arg } = parseAction(action);
  if (verb === 'label') return 'label';
  if (verb === 'hotspot') return 'move';
  if (verb === 'fuse') return 'ring';
  if (verb === 'tool') return /^ring|^tpl-/.test(arg) ? 'ring' : 'tool';
  if (verb === 'text') return 'text';
  if (verb === 'bond') return /^(select|delete|properties)$/.test(arg) ? 'file' : 'bond';
  if (verb === 'atom') {
    if (/^(plus|minus|number|attach)$/.test(arg)) return 'mark';
    if (/^(cyclo|phenyl|cp-hapto|arene-hapto)/.test(arg)) return 'ring';
    if (/^(select|clear|edit-label|properties|nickname)$/.test(arg)) return 'file';
    return 'grow';
  }
  if (verb === 'command') {
    if (/^(new|open|save|save-as|print|close-tab|undo|redo|cut|copy|paste|select-all|copy-|paste-|find|replace|preferences|command-search|help-here|next-tab|prev-tab|next-region|prev-region|new-)/.test(arg)) return 'file';
    if (/^(zoom|ui-scale|focus-view|view-|present|presenter|selection-pane|styles-pane|next-slide|prev-slide|go-to|doc-go-to|outline-)/.test(arg)) return 'view';
    if (/^(nudge|align|distribute|flip|turn|rotate|scale|reaction-|group|ungroup|join|next-structure|prev-structure)/.test(arg)) return 'arrange';
    if (/^(clean-up|aromatic|fixed-|name-to-structure|structure-from-name|compound-number)/.test(arg)) return 'chem';
    if (/^(cell-|doc-|font-|line-|style-|format-|insert-|change-case|clear-char|page-break|col-break|track-changes|spelling|thesaurus|word-count|mark-)/.test(arg)) return 'text';
  }
  return 'other';
}

/** Names short enough for a key, where the full name is long. */
const SHORT: Record<string, string> = {
  'atom bond': 'Bond', 'atom ring-bond': 'Bond ⟲', 'atom carbonyl': 'C=O', 'atom phenyl': 'Ph', 'atom wedge': 'Wedge', 'atom hash-wedge': 'Hash',
  'atom cyclohexyl': 'C₆ ring', 'atom cyclopentyl': 'C₅ ring', 'atom cyclobutyl': 'C₄ ring', 'atom cyclopropyl': 'C₃ ring', 'atom methylidene': '=CH₂',
  'atom dimethyl': 'Me₂', 'atom tbu': 'tBu', 'atom cp-hapto': 'η⁵-Cp', 'atom arene-hapto': 'η⁶-Ar', 'atom alkyne': 'C≡C', 'atom sulfonyl': 'SO₂',
  'atom plus': '+1', 'atom minus': '−1', 'atom number': 'Number', 'atom attach': 'Attach', 'atom nickname': 'Abbr.', 'atom properties': 'Style',
  'atom edit-label': 'Label', 'atom clear': 'Clear', 'atom select': 'Select',
  'bond left': 'Left', 'bond center': 'Center', 'bond right': 'Right', 'bond dashed-double': 'Dash dbl', 'bond bold-double': 'Bold dbl', 'bond hash-wedge': 'Hash',
  'bond properties': 'Style', 'bond select': 'Select', 'bond delete': 'Delete',
  'fuse benzene': 'Benzene', 'fuse cyclopentadiene': 'Cp', 'fuse 3': 'C₃', 'fuse 4': 'C₄', 'fuse 5': 'C₅', 'fuse 6': 'C₆', 'fuse 7': 'C₇', 'fuse 8': 'C₈', 'fuse chair': 'Chair', 'fuse chair-2': 'Chair 2',
  'hotspot left': '←', 'hotspot right': '→', 'hotspot up': '↑', 'hotspot down': '↓', 'hotspot far-left': '⇐', 'hotspot far-right': '⇒', 'hotspot far-up': '⇑', 'hotspot far-down': '⇓',
  'command reaction-right': 'Rxn →', 'command reaction-left': 'Rxn ←', 'command reaction-up': 'Rxn ↑', 'command reaction-down': 'Rxn ↓',
  'command zoom-in': 'Zoom +', 'command zoom-out': 'Zoom −', 'command zoom-fit': 'Fit', 'command zoom-actual': '100%', 'command zoom-selection': 'Zoom sel.',
  'command nudge-left': 'Nudge', 'command nudge-right': 'Nudge', 'command nudge-up': 'Nudge', 'command nudge-down': 'Nudge',
  'command next-structure': 'Next', 'command prev-structure': 'Previous', 'command next-tab': 'Next tab', 'command prev-tab': 'Prev tab',
  'command fixed-length': 'Fix length', 'command fixed-angles': 'Fix angles', 'command copy-smiles': 'SMILES', 'command copy-cdxml': 'CDXML',
  'command rotate-dialog': 'Rotate', 'command preferences': 'Settings', 'command command-search': 'Search', 'command help-here': 'Help',
};

/** A short name for the action, to fit on a key: "CF3", "Bond", "Save". */
export function shortName(action: string): string {
  const { verb, arg } = parseAction(action);
  if (verb === 'label') return arg;
  const own = SHORT[`${verb} ${arg}`];
  if (own) return own;
  const full = actionName(action).replace(/\s*\(.*\)$/, '').replace(/…$/, '');
  if (full.length <= 9) return full;
  const words = full.split(/\s+/);
  return words[0].length <= 9 ? words[0] : full;
}

/** The key map's name for a board key with these modifiers held, as a key press of it would give. */
export function chordFor(b: BoardKey, mods: { shift: boolean; ctrl: boolean; alt: boolean }): string | null {
  if (MOD_KEYS.has(b.key)) return null;
  const key = mods.shift && b.shift ? b.shift : b.key;
  return chordOf({ key, code: b.code, shiftKey: mods.shift, ctrlKey: mods.ctrl, altKey: mods.alt });
}

export interface KeyBoardOptions {
  mac: boolean;
  /** A key was given an action (or null to take it away); say what changed. */
  bind: (ctx: KeyContext, chord: string, action: string | null) => void;
  /** Called when the selected shortcut context changes. */
  onContextChange?: (ctx: KeyContext) => void;
}

/** The keyboard, ready to put on the page; it redraws when the key map changes. */
export function keyBoard(o: KeyBoardOptions): HTMLElement {
  const root = document.createElement('div');
  root.className = 'kb';
  // (choosing what the keyboard shows is not a change to apply)
  root.dataset.noDirty = '';
  const state = { ctx: 'atom' as KeyContext, shift: false, ctrl: false, alt: false, picked: null as string | null };

  const bar = document.createElement('div');
  bar.className = 'kb-bar';
  const ctxSel = document.createElement('select');
  ctxSel.setAttribute('aria-label', 'Shortcut context');
  for (const c of CONTEXTS) ctxSel.add(new Option(c.title, c.id));
  ctxSel.addEventListener('change', () => {
    state.ctx = ctxSel.value as KeyContext;
    state.picked = null;
    activeCat = 'all';
    query = '';
    draw();
    o.onContextChange?.(state.ctx);
  });
  bar.append(ctxSel);
  const modBtn = (name: 'shift' | 'ctrl' | 'alt', text: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kb-mod';
    b.textContent = text;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { state[name] = !state[name]; state.picked = null; draw(); });
    bar.append(b);
    return b;
  };
  const mods = { shift: modBtn('shift', o.mac ? '⇧ Shift' : 'Shift'), ctrl: modBtn('ctrl', o.mac ? '⌘ Cmd' : 'Ctrl'), alt: modBtn('alt', o.mac ? '⌥ Option' : 'Alt') };
  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'kb-mod kb-pad-toggle';
  padBtn.textContent = 'Numpad';
  let narrowExpanded = false;
  padBtn.setAttribute('aria-pressed', 'false');
  padBtn.title = 'Show or hide the numpad on narrow screens';
  bar.append(padBtn);
  const info = document.createElement('p');
  info.className = 'kb-info muted';
  info.setAttribute('aria-live', 'polite');
  const wrap = document.createElement('div');
  wrap.className = 'kb-wrap';
  const board = document.createElement('div');
  board.className = 'kb-board kb-main';
  const numpad = document.createElement('div');
  numpad.className = 'kb-board kb-numpad';
  numpad.setAttribute('aria-label', 'Numpad');
  wrap.append(board, numpad);
  padBtn.addEventListener('click', () => {
    narrowExpanded = !narrowExpanded;
    wrap.classList.toggle('kb-pad-open', narrowExpanded);
    padBtn.classList.toggle('on', narrowExpanded);
    padBtn.setAttribute('aria-pressed', String(narrowExpanded));
  });
  const edit = document.createElement('div');
  edit.className = 'kb-edit';
  const legend = document.createElement('div');
  legend.className = 'kb-legend';
  root.append(bar, wrap, info, edit, legend);

  const describe = (chord: string, action: string | undefined) =>
    `${displayChord(chord, o.mac)}: ${action ? actionName(action) : 'nothing here'}`;

  const makeKeyEl = (b: BoardKey, used: Set<string>): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'kb-key';
    if (b.w !== undefined) el.style.flexGrow = String(b.w);
    if (b.tall) el.classList.add('kb-tall');
    if (b.wide) el.classList.add('kb-wide');
    const cap = document.createElement('span');
    cap.className = 'kb-cap';
    const shown = b.label ?? (state.shift && b.shift ? b.shift : b.key.length === 1 ? b.key.toUpperCase() : b.key);
    cap.textContent = shown;
    el.append(cap);
    const chord = chordFor(b, state);
    if (!chord) {
      el.classList.add('kb-modkey');
      const held = (b.key === 'Shift' && state.shift) || (b.key === 'Control' && state.ctrl) || (b.key === 'Alt' && state.alt);
      el.classList.toggle('on', held);
      if (b.key === 'Shift') el.addEventListener('click', () => { state.shift = !state.shift; state.picked = null; draw(); });
      else if (b.key === 'Control') el.addEventListener('click', () => { state.ctrl = !state.ctrl; state.picked = null; draw(); });
      else if (b.key === 'Alt') el.addEventListener('click', () => { state.alt = !state.alt; state.picked = null; draw(); });
      else el.disabled = true;
    } else if (keyReserved(state.ctx, chord)) {
      el.classList.add('kb-modkey');
      el.disabled = true;
      el.title = RESERVED_KEY;
      el.setAttribute('aria-label', RESERVED_KEY);
    } else {
      const action = keymap.lookup(state.ctx, chord);
      el.dataset.chord = chord;
      if (action) {
        const kind = kindOf(action);
        used.add(kind);
        el.style.setProperty('--kb', KINDS.find((x) => x.id === kind)!.colour);
        el.classList.add('kb-bound');
        if (!keymap.isDefault(state.ctx, chord)) el.classList.add('kb-changed');
        const name = document.createElement('span');
        name.className = 'kb-act';
        name.textContent = shortName(action);
        el.append(name);
      }
      el.title = describe(chord, action);
      el.setAttribute('aria-label', describe(chord, action));
      el.classList.toggle('picked', state.picked === chord);
      el.addEventListener('mouseenter', () => { info.textContent = describe(chord, action); });
      el.addEventListener('focus', () => { info.textContent = describe(chord, action); });
      el.addEventListener('click', () => {
        const switching = state.picked !== chord;
        state.picked = chord;
        if (switching) { query = ''; kbIdx = 0; }
        draw(true);
      });
    }
    return el;
  };

  const draw = (focusSearch = false) => {
    for (const [n, b] of Object.entries(mods)) { const on = state[n as 'shift' | 'ctrl' | 'alt']; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    board.replaceChildren();
    numpad.replaceChildren();
    const used = new Set<string>();
    for (const row of BOARD) {
      const r = document.createElement('div');
      r.className = 'kb-row';
      for (const b of row) r.append(makeKeyEl(b, used));
      board.append(r);
    }
    for (const b of NUMPAD) numpad.append(makeKeyEl(b, used));
    legend.replaceChildren(...KINDS.filter((x) => used.has(x.id)).map((x) => {
      const s = document.createElement('span');
      s.className = 'kb-kind';
      s.style.setProperty('--kb', x.colour);
      s.textContent = x.name;
      return s;
    }));
    drawEdit(focusSearch);
  };

  // the key clicked: searchable, categorized command browser to remap or clear it
  let activeCat = 'all';
  let query = '';
  let kbIdx = 0;

  const drawEdit = (focusSearch = false) => {
    edit.replaceChildren();
    const chord = state.picked;
    if (!chord || keyReserved(state.ctx, chord)) return;
    const now = keymap.lookup(state.ctx, chord);
    const shownChord = displayChord(chord, o.mac);

    const panel = document.createElement('div');
    panel.className = 'kb-remap';

    // 1. Header bar: key badge, current assignment, Unassign / Restore Default / Done
    const head = document.createElement('div');
    head.className = 'kb-remap-head';
    const keyBadge = document.createElement('kbd');
    keyBadge.className = 'kb-picked-chord';
    keyBadge.textContent = shownChord;
    const curWrap = document.createElement('span');
    curWrap.className = 'kb-remap-cur';
    if (now) {
      const dot = document.createElement('span');
      dot.className = 'kb-cat-dot';
      dot.style.setProperty('--kb', KINDS.find((x) => x.id === kindOf(now))?.colour ?? '#6b7280');
      const strong = document.createElement('strong');
      strong.textContent = actionName(now);
      curWrap.append('Assigned to ', dot, strong);
    } else {
      const muted = document.createElement('span');
      muted.className = 'muted';
      muted.textContent = 'Not assigned in this context';
      curWrap.append(muted);
    }

    const headBtns = document.createElement('span');
    headBtns.className = 'kb-remap-btns';
    const unassignBtn = document.createElement('button');
    unassignBtn.type = 'button';
    unassignBtn.textContent = 'Unassign';
    unassignBtn.disabled = !now;
    unassignBtn.title = 'Remove the action assigned to this key';
    unassignBtn.addEventListener('click', () => {
      o.bind(state.ctx, chord, null);
      draw();
    });
    headBtns.append(unassignBtn);

    if (!keymap.isDefault(state.ctx, chord)) {
      const defAct = defaultFor(state.ctx, chord);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Standard Key';
      reset.title = defAct ? `Restore standard action: ${actionName(defAct)}` : 'Restore standard action: unassigned';
      reset.addEventListener('click', () => {
        const target = defaultFor(state.ctx, chord);
        o.bind(state.ctx, chord, target);
        draw();
      });
      headBtns.append(reset);
    }

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.textContent = 'Done';
    doneBtn.title = 'Close the command chooser';
    doneBtn.addEventListener('click', () => {
      state.picked = null;
      query = '';
      activeCat = 'all';
      draw();
    });
    headBtns.append(doneBtn);
    head.append(keyBadge, curWrap, headBtns);

    // 2. Gather & categorize all candidate actions for this context
    const candidates = candidateActionsFor(state.ctx, now);
    const grouped = groupCandidates(state.ctx, candidates);
    if (activeCat !== 'all' && !grouped.some((g) => g.id === activeCat)) activeCat = 'all';

    // 3. Search input + Category filter pills
    const controls = document.createElement('div');
    controls.className = 'kb-remap-controls';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'kb-remap-search';
    search.value = query;
    search.placeholder = state.ctx === 'atom'
      ? `Search actions or type an atom label for ${shownChord} (e.g. phenyl, wedge, OTBS)…`
      : `Search commands to assign to ${shownChord} (e.g. clean up, align, zoom)…`;
    search.setAttribute('aria-label', `Search commands for ${shownChord}`);

    const catsBar = document.createElement('div');
    catsBar.className = 'kb-remap-cats';
    catsBar.setAttribute('role', 'tablist');
    catsBar.setAttribute('aria-label', 'Command categories');

    const listBox = document.createElement('div');
    listBox.className = 'kb-remap-list';
    listBox.setAttribute('role', 'listbox');
    listBox.setAttribute('aria-label', `Commands available for ${shownChord}`);

    const applyChoice = (action: string) => {
      o.bind(state.ctx, chord, action);
      draw();
    };

    // the row the mouse moves onto is the one Enter takes; not one the list puts under a mouse at rest,
    // for which a browser sends the same events
    // (nor one a hand resting on the mouse stirs it over: a move of a few pixels counts)
    let mouseAt: { x: number; y: number } | null = null;
    listBox.addEventListener('mousemove', (e) => {
      const at = { x: e.screenX, y: e.screenY };
      const moved = mouseAt !== null && Math.hypot(at.x - mouseAt.x, at.y - mouseAt.y) >= 4;
      if (!mouseAt || moved) mouseAt = at;
      const row = moved && e.target instanceof Element ? e.target.closest('.kb-remap-item') : null;
      const idx = row ? [...listBox.querySelectorAll('.kb-remap-item')].indexOf(row) : -1;
      if (idx >= 0 && idx !== kbIdx) { kbIdx = idx; syncActiveRow(); }
    });

    let visibleActions: string[] = [];

    const syncActiveRow = () => {
      const rows = [...listBox.querySelectorAll<HTMLButtonElement>('.kb-remap-item')];
      rows.forEach((r, idx) => {
        const on = idx === kbIdx;
        r.classList.toggle('kb-active', on);
        if (on) r.scrollIntoView({ block: 'nearest' });
      });
    };

    const renderList = () => {
      // Category pills
      catsBar.replaceChildren();
      const makePill = (id: string, title: string, count: number, color?: string) => {
        const p = document.createElement('button');
        p.type = 'button';
        p.className = 'kb-cat-pill' + (activeCat === id ? ' on' : '');
        p.dataset.cat = id;
        p.setAttribute('aria-pressed', String(activeCat === id));
        if (color) {
          const dot = document.createElement('span');
          dot.className = 'kb-cat-dot';
          dot.style.setProperty('--kb', color);
          p.append(dot);
        }
        const txt = document.createElement('span');
        txt.textContent = `${title} (${count})`;
        p.append(txt);
        p.addEventListener('click', () => {
          activeCat = id;
          kbIdx = 0;
          renderList();
          search.focus();
        });
        return p;
      };
      const totalCount = grouped.reduce((s, g) => s + g.items.length, 0);
      if (grouped.length > 1) {
        catsBar.append(makePill('all', 'All', totalCount));
        for (const g of grouped) catsBar.append(makePill(g.id, g.title, g.items.length, g.colour));
      }
      catsBar.hidden = grouped.length <= 1;

      // Filter by query + category
      const q = query.trim();
      const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      listBox.replaceChildren();
      visibleActions = [];

      // An atom label can be typed (OTBS, Bpin). It is first in the list, and what Enter takes, unless the
      // text names a command (wedge, phenyl): Cy is a label, not Cyclobutyl. A command named has it last.
      const asLabel = state.ctx === 'atom' && q && !/\s/.test(q) && q.length <= 18 ? `label ${q}` : null;
      const inCat = grouped.filter((g) => activeCat === 'all' || g.id === activeCat);
      const forEnter = asLabel
        ? namedAction(q, inCat.flatMap((g) => g.items.map((it) => it.action)))
        : null;
      const addLabel = (action: string) => {
        visibleActions.push(action);
        const known = candidates.includes(action);
        const row = buildItemRow(action, known ? actionName(action) : `Label ${q} (new custom label)`, '#2f6fdf', action === now, known ? keymap.keysFor(state.ctx, action) : []);
        row.classList.add('kb-remap-custom');
        listBox.append(row);
      };
      if (asLabel && !forEnter) addLabel(asLabel);

      for (const g of inCat) {
        const matching = tokens.length === 0
          ? g.items
          : g.items.filter((it) => tokens.every((t) => it.haystack.includes(t)));
        if (!matching.length) continue;

        const gh = document.createElement('div');
        gh.className = 'kb-remap-group';
        const gdot = document.createElement('span');
        gdot.className = 'kb-cat-dot';
        gdot.style.setProperty('--kb', g.colour);
        const gname = document.createElement('span');
        gname.textContent = g.title;
        gh.append(gdot, gname);
        listBox.append(gh);

        for (const it of matching) {
          visibleActions.push(it.action);
          listBox.append(buildItemRow(it.action, it.label, g.colour, it.action === now, it.keys));
        }
      }

      if (asLabel && forEnter && !candidates.includes(asLabel) && (activeCat === 'all' || activeCat === 'label')) addLabel(asLabel);

      if (!visibleActions.length) {
        const empty = document.createElement('p');
        empty.className = 'kb-remap-empty muted';
        empty.textContent = q
          ? `No commands match “${q}”${activeCat !== 'all' ? ' in this category' : ''}.`
          : 'No commands in this category.';
        listBox.append(empty);
      } else {
        // what Enter takes: the command or label named, else (elsewhere than on an atom) the one whose name
        // starts with the text (Wedge, not Hashed wedge listed before it), else the first
        const typed = q.toLowerCase();
        kbIdx = Math.max(0, forEnter ? visibleActions.indexOf(forEnter)
          : typed && !asLabel ? visibleActions.findIndex((a) => actionName(a).toLowerCase().startsWith(typed)) : 0);
        syncActiveRow();
      }
    };

    function buildItemRow(action: string, text: string, colour: string, isCurrent: boolean, existingKeys: string[]): HTMLButtonElement {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'kb-remap-item' + (isCurrent ? ' current' : '');
      ROW_ACTION.set(row, action);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(isCurrent));

      const dot = document.createElement('span');
      dot.className = 'kb-cat-dot';
      dot.style.setProperty('--kb', colour);

      const lbl = document.createElement('span');
      lbl.className = 'kb-remap-name';
      appendHighlighted(lbl, text, query.trim());

      const meta = document.createElement('span');
      meta.className = 'kb-remap-keys';
      if (isCurrent) {
        const curChip = document.createElement('span');
        curChip.className = 'kb-cur-badge';
        curChip.textContent = 'Current';
        meta.append(curChip);
      }
      for (const kStr of existingKeys.slice(0, 3)) {
        const kbd = document.createElement('kbd');
        kbd.textContent = displayChord(kStr, o.mac);
        meta.append(kbd);
      }

      row.append(dot, lbl, meta);
      row.addEventListener('click', () => applyChoice(action));
      return row;
    }

    search.addEventListener('input', () => {
      query = search.value;
      kbIdx = 0;
      renderList();
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (visibleActions.length) { kbIdx = (kbIdx + 1) % visibleActions.length; syncActiveRow(); }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (visibleActions.length) { kbIdx = (kbIdx - 1 + visibleActions.length) % visibleActions.length; syncActiveRow(); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (visibleActions[kbIdx]) applyChoice(visibleActions[kbIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (query) {
          query = '';
          search.value = '';
          kbIdx = 0;
          renderList();
        } else {
          state.picked = null;
          activeCat = 'all';
          draw();
        }
      }
    });

    controls.append(search, catsBar);
    panel.append(head, controls, listBox);
    edit.append(panel);
    renderList();
    if (focusSearch) requestAnimationFrame(() => search.focus({ preventScroll: true }));
  };

  keymap.onChange(() => { if (root.isConnected) draw(); });
  draw();
  info.textContent = 'Hover over a key to see what it does; click it to change it.';
  return root;
}

const defaultFor = (ctx: KeyContext, chord: string): string | null => DEFAULT_KEYS[ctx][chord] ?? null;

/** Whether text reads as an atom label (Cy, Bz, OH, CO2Me), not a word: groups, elements and brackets only. */
const readsAsLabel = (text: string): boolean => tokenize(text).every((t) => t.kind !== 'other' || /^[()[\]]$/.test(t.text));

/**
 * The action that text typed in the chooser on an atom names, or null when it is a label of its own.
 * A command is named by its whole name, or by three letters or more that start a word of it when they
 * aren't an atom label; a label on a key now by itself, or, for text that is no label, in other capitals (boc).
 * Fewer letters, or part of a word, name nothing: Cy is in Cyclobutyl and Bz in Cbz, which are other groups.
 */
export function namedAction(text: string, actions: string[]): string | null {
  if (actions.includes(`label ${text}`)) return `label ${text}`;
  const q = text.toLowerCase();
  const commands = actions.filter((a) => !a.startsWith('label '));
  const whole = commands.find((a) => actionName(a).toLowerCase() === q);
  if (whole) return whole;
  if (q.length < 3 || readsAsLabel(text)) return null;
  const starts = (words: string) => words.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q));
  return actions.find((a) => a.toLowerCase() === `label ${q}`)
    ?? commands.find((a) => actionName(a).toLowerCase().startsWith(q))
    ?? commands.find((a) => starts(actionName(a)))
    ?? commands.find((a) => starts(parseAction(a).arg))
    ?? null;
}

/** Developer-only diagnostic commands omitted from user-facing remapping lists. */
const DEV_ONLY_CMDS = new Set([
  'dev-tools', 'inspect-element', 'annotate-window', 'style-check', 'round-trip-check', 'command-log', 'window-size',
]);

/** All assignable actions in `ctx`, including built-in and custom atom labels when `ctx === 'atom'`. */
function candidateActionsFor(ctx: KeyContext, current: string | undefined): string[] {
  const raw = actionsFor(ctx).filter((a) => {
    const { verb, arg } = parseAction(a);
    return !(verb === 'command' && DEV_ONLY_CMDS.has(arg) && a !== current);
  });
  if (ctx === 'atom') {
    const labels: string[] = [];
    for (const a of [...Object.values(DEFAULT_KEYS.atom), ...keymap.entries('atom').map(([, act]) => act)]) {
      if (a.startsWith('label ') && !labels.includes(a)) labels.push(a);
    }
    raw.unshift(...labels);
  }
  if (current && !raw.includes(current)) raw.unshift(current);
  return raw;
}

interface ActionCategoryDef {
  id: string;
  title: string;
  colour: string;
}

interface GroupedCategory extends ActionCategoryDef {
  items: { action: string; label: string; keys: string[]; haystack: string }[];
}

const SLIDE_CMD_RE = /^(new-slides|new-slide|duplicate-slide|delete-slide|new-canvas-slide|add-keyframe|keyframe-|fit-keyframe|delete-keyframe|canvas-background|canvas-heading|canvas-show-options|cut-slides|copy-slides|paste-slides|hide-slide|reuse-slides|next-slide|prev-slide|slide-master|close-master-view|insert-layout|duplicate-layout|rename-layout|delete-layout|insert-placeholder-|edit-layout|layout-has-refs|unlock-layout-items|lock-layout-items|lock-items-deck|lock-structures|size-custom|view-normal|view-sorter|add-section|rename-section|remove-section|remove-all-sections|section-up|section-down|collapse-sections|expand-sections|format-background|present$|present-current|presenter-view|animate-|auto-animate-steps|insert-action-button|turn-3d|slide-references|references-slide|compare-slides|rehearse-here|record-show-here|clear-timings-|clear-narration-)/;

const SHEET_CMD_RE = /^(new-sheet|insert-sheet|cell-|fill-down|fill-right|fill-series|flash-fill|autosum|format-cells|format-general|format-number|format-percent|format-scientific|format-chem|insert-cells|delete-cells|hide-rows|unhide-rows|hide-cols|unhide-cols|sort-up|sort-down|custom-sort|filter$|filter-structure|advanced-filter|clear-filter|freeze-|unfreeze-panes|split-window|property-column|isotope-pattern|structure-from-name$|draw-structure|reset-calculated|merge-cells|remove-embedded-objects|new-note|edit-note|delete-note|show-note|show-all-notes|convert-notes|data-validation|circle-invalid|pick-from-list|go-to$|go-to-special|paste-special|paste-values|paste-transpose|text-to-columns|remove-duplicates|insert-picture-sheet|insert-text-box|format-object|page-setup|print-titles|page-scale|set-print-area|clear-print-area|add-print-area|insert-page-break|remove-page-break|reset-page-breaks|print-gridlines|print-headings|show-page-breaks|print-preview|sheet-)/;

const DOC_CMD_RE = /^(new-document|doc-|style-normal|style-title|style-caption|style-h\d|page-break|col-break|breaks-|linenums-|page-number-format|line-single|line-1-5|line-double|font-bigger|font-smaller|insert-structure|insert-figure|make-figure|figure-fit|remove-figure|insert-caption|cross-reference|compound-number|structure-from-name-doc|insert-citation|insert-bibliography|manage-references|zotero-|references$|insert-reference|select-similar|spelling-grammar|thesaurus|word-count|insert-date|insert-field|quick-parts|cover-page|blank-page|remove-cover|show-marks|para-|borders-shading|shading-none|insert-toc|insert-tof|mark-entry|insert-index|mark-citation|insert-toa|restrict-editing|insert-form-|insert-footnote|insert-endnote|note-options|insert-link|remove-link|open-link|insert-bookmark|insert-equation|edit-equation|track-changes|accept-|reject-|next-change|prev-change|review-name|compare-docs|combine-docs|new-comment|delete-comment|delete-all-comments|resolve-comment|next-comment|prev-comment|show-comments|view-print|view-read|view-web|view-outline|view-draft|view-sideways|view-multiple|view-one-page|view-split|outline-|change-case|clear-char-formatting|clear-formatting|styles-pane|styles-launcher|header-footer)/;

const CHEM_CMD_RE = /^(clean-up|smart-clean|aromatic-circles|name-to-structure|sequence-to-structure|number-compounds|add-id-label|add-caption|check-structure|stereo-labels|explicit-h|lone-pairs|chain-ends|methyls-|contract-label|expand-label|repeat-label|define-nickname|delete-nickname|save-template|delete-template|periodic-table|newman-projection|chair-conformations|edit-newman|unlink-newman|torsion-chart|edit-torsion|copy-torsion-data|predict-nmr|nmr-|energy-diagram|edit-energy|ts-brackets|smart-scheme|convert-smart-scheme|ungroup-smart-scheme|smart-|arrange-scheme|stoichiometry-table|check-balance|map-atoms|clear-atom-map|map-format|copy-reaction-smiles|copy-rxn|reaction-|show-roles|link-steps|split-steps|text-guides|scheme-settings|lab-calculator|tlc-plate|crystal-structure|edit-plate|p-orbitals|pi-orbitals|edit-orbital|mo-diagram|d-orbital-splitting|hapto-|split-hapto|ring-flat|ring-chair|ring-boat|ring-flip|ring-walk-|homolysis-arrows|resonance-|draw-resonance|practice-resonance|preflight)/;

const DRAW_CMD_RE = /^(fixed-length|fixed-angles|arrow-|flip-arrow-bend|attach-arrow|detach-arrow|attach-wavy|attach-star|attach-numbered|attach-bead|attach-remove|h-dot|h-dash|highlight|remove-highlight|smooth-highlight|centre-highlight|soft-highlight|outline-highlight|shadow-highlight|glow-highlight|select-highlight|save-highlight-look|delete-highlight-look|save-format-favorite|format-favorites|fill-rings|ring-shadow|depth-shading|flatten-3d|link-text|unlink-text|raise-charge-digits|insert-diagram|edit-diagram|diagram-to-shapes|insert-picture$|import-pdf|import-picture|import-paste|crop|alt-text)/;

const ARRANGE_CMD_RE = /^(align-|distribute-|set-focal-point|pick-focal-point|match-focal-points|reset-focal-point|show-focal-points|arrange-row|arrange-column|arrange-grid|flip-h|flip-v|rotate-|turn-cw-|turn-ccw-|scale$|nudge-|group$|ungroup$|join$|bring-front|send-back|next-structure|prev-structure|selection-pane|show-style)/;

const VIEW_CMD_RE = /^(zoom-|ui-scale-|navigator|edge-arrows|dot-grid|outside-tint|navigation-settings|page-grid|focus-view|fold-side|one-column-tools|next-region|prev-region)/;

function categoryForAction(ctx: KeyContext, action: string): ActionCategoryDef {
  const { verb, arg } = parseAction(action);
  if (ctx === 'atom') {
    if (verb === 'label') return { id: 'label', title: 'Atom labels', colour: '#2f6fdf' };
    if (verb === 'hotspot') return { id: 'move', title: 'Moving the highlight', colour: '#8a6d1f' };
    if (/^(plus|minus|number|attach)$/.test(arg)) return { id: 'mark', title: 'Charges and marks', colour: '#c2410c' };
    if (/^(cyclo|phenyl|cp-hapto|arene-hapto)/.test(arg)) return { id: 'ring', title: 'Rings and η-ligands', colour: '#0f8f8f' };
    if (/^(select|clear|edit-label|properties|nickname)$/.test(arg)) return { id: 'edit', title: 'Editing and properties', colour: '#475569' };
    return { id: 'grow', title: 'Growing a structure', colour: '#1e8a50' };
  }
  if (ctx === 'bond') {
    if (verb === 'fuse') return { id: 'ring', title: 'Fusing rings', colour: '#0f8f8f' };
    if (verb === 'hotspot') return { id: 'move', title: 'Moving the highlight', colour: '#8a6d1f' };
    if (/^(select|delete|properties)$/.test(arg)) return { id: 'edit', title: 'Editing and properties', colour: '#475569' };
    return { id: 'bond', title: 'Bond types and alignment', colour: '#7b3fbf' };
  }
  if (ctx === 'space') {
    if (/^(select|lasso|text|eraser|pen)/.test(arg)) return { id: 'tool-sel', title: 'Selection and text tools', colour: '#475569' };
    if (/^(bond-|chain)/.test(arg)) return { id: 'tool-bond', title: 'Bond and chain tools', colour: '#1e8a50' };
    if (/^(ring|tpl-|chair)/.test(arg)) return { id: 'tool-ring', title: 'Ring and template tools', colour: '#0f8f8f' };
    return { id: 'tool-other', title: 'Arrows, orbitals and shapes', colour: '#b0337a' };
  }
  if (ctx === 'text') {
    return { id: 'text', title: 'Text formatting', colour: '#9333ea' };
  }
  // command / slides / sheet / document
  if (SLIDE_CMD_RE.test(arg)) return { id: 'cmd-slides', title: 'Presentations', colour: '#c8572a' };
  if (SHEET_CMD_RE.test(arg)) return { id: 'cmd-sheet', title: 'Spreadsheets', colour: '#1e8a50' };
  if (DOC_CMD_RE.test(arg)) return { id: 'cmd-doc', title: 'Documents and references', colour: '#2647a8' };
  if (CHEM_CMD_RE.test(arg)) return { id: 'cmd-chem', title: 'Chemistry and analysis', colour: '#15803d' };
  if (DRAW_CMD_RE.test(arg)) return { id: 'cmd-draw', title: 'Drawing, arrows and highlights', colour: '#7b3fbf' };
  if (ARRANGE_CMD_RE.test(arg)) return { id: 'cmd-arrange', title: 'Arrange, align and transform', colour: '#a16207' };
  if (VIEW_CMD_RE.test(arg)) return { id: 'cmd-view', title: 'View and navigation', colour: '#0369a1' };
  return { id: 'cmd-file', title: 'File, clipboard and general', colour: '#475569' };
}

function groupCandidates(ctx: KeyContext, actions: string[]): GroupedCategory[] {
  const byId = new Map<string, GroupedCategory>();
  for (const action of actions) {
    const cat = categoryForAction(ctx, action);
    let grp = byId.get(cat.id);
    if (!grp) {
      grp = { ...cat, items: [] };
      byId.set(cat.id, grp);
    }
    const label = actionName(action);
    const keys = keymap.keysFor(ctx, action);
    const haystack = `${label} ${action} ${cat.title} ${keys.join(' ')}`.toLowerCase();
    grp.items.push({ action, label, keys, haystack });
  }
  for (const grp of byId.values()) {
    grp.items.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  }

  // Order categories logically, putting mode-specific categories first when editing that mode
  const preferredOrder: Record<KeyContext, string[]> = {
    atom: ['label', 'grow', 'ring', 'mark', 'edit', 'move'],
    bond: ['bond', 'ring', 'edit', 'move'],
    space: ['tool-sel', 'tool-bond', 'tool-ring', 'tool-other'],
    command: ['cmd-file', 'cmd-chem', 'cmd-draw', 'cmd-arrange', 'cmd-view', 'cmd-slides', 'cmd-sheet', 'cmd-doc'],
    slides: ['cmd-slides', 'cmd-file', 'cmd-arrange', 'cmd-draw', 'cmd-chem', 'cmd-view', 'cmd-doc', 'cmd-sheet'],
    sheet: ['cmd-sheet', 'cmd-file', 'cmd-chem', 'cmd-view', 'cmd-arrange', 'cmd-draw', 'cmd-slides', 'cmd-doc'],
    document: ['cmd-doc', 'cmd-file', 'cmd-chem', 'cmd-view', 'cmd-arrange', 'cmd-draw', 'cmd-slides', 'cmd-sheet'],
    text: ['text'],
  };
  const order = preferredOrder[ctx] ?? [];
  return [...byId.values()].sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

function appendHighlighted(el: HTMLElement, text: string, rawQuery: string): void {
  const firstTok = rawQuery.split(/\s+/).filter(Boolean)[0];
  if (!firstTok) {
    el.textContent = text;
    return;
  }
  const idx = text.toLowerCase().indexOf(firstTok.toLowerCase());
  if (idx < 0) {
    el.textContent = text;
    return;
  }
  el.append(
    text.slice(0, idx),
    Object.assign(document.createElement('mark'), {
      className: 'kb-hit',
      textContent: text.slice(idx, idx + firstTok.length),
    }),
    text.slice(idx + firstTok.length),
  );
}
