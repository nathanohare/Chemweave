// Hotkeys as data. Every key is a binding from a key press to an action, in one of these
// places: pointing at an atom, at a bond, at empty space, anywhere, in slides, in sheets, in
// documents, or while typing a caption.
// The defaults copy ChemDraw (checked in ChemDraw 25, see the notes in DEFAULT_KEYS); the
// person's own changes are kept separately, as a small readable list in the settings file,
// so new defaults in later versions still reach them.

import { RETIRED_TOOLS } from '../retired';

export type KeyContext = 'atom' | 'bond' | 'space' | 'command' | 'slides' | 'sheet' | 'document' | 'text';

export const CONTEXTS: { id: KeyContext; canvas?: boolean; title: string; note: string }[] = [
  { id: 'atom', canvas: true, title: 'Pointing at an atom (Canvas)', note: 'Point at an atom (it highlights blue) and press the key. Letters are case-sensitive: F and f do different things.' },
  { id: 'bond', canvas: true, title: 'Pointing at a bond (Canvas)', note: 'Point at a bond and press the key.' },
  { id: 'space', canvas: true, title: 'Pointing at empty space (Canvas)', note: 'Switch tools when nothing is highlighted.' },
  { id: 'command', title: 'Anywhere', note: 'Menu commands. Plain keys here only work when nothing is highlighted.' },
  { id: 'slides', title: 'In presentations', note: 'Menu commands for presentations. While a presentation is showing, these keys come before the ones for anywhere.' },
  { id: 'sheet', title: 'In spreadsheets', note: "Excel's keys for spreadsheets. While a spreadsheet is showing, these keys come before the ones for anywhere." },
  { id: 'document', title: 'In documents', note: "Word's keys for documents. While a document is showing, these come before the ones for typing and for anywhere." },
  { id: 'text', title: 'Typing text', note: 'Styling while typing a caption, a text box or a document.' },
];

/** The parts of a KeyboardEvent a key press is read from (so tests can pass plain objects). */
export interface KeyPress {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  getModifierState?(key: string): boolean;
}

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'OS', 'Dead', 'Unidentified', 'Process', 'Compose']);

/** The character a US keyboard has on each physical key, for Ctrl and Alt shortcuts. */
const CODE_CHARS: Record<string, string> = {
  Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  NumpadAdd: '+', NumpadSubtract: '-', NumpadMultiply: '*', NumpadDivide: '/', NumpadDecimal: '.',
};

/**
 * What each key of the keyboard layout in use types (by its code), where the browser says so
 * (Chrome, Edge and the Windows app); null where it doesn't.
 */
let layout: ReadonlyMap<string, string> | null = null;
export function setLayout(map: ReadonlyMap<string, string> | null): void { layout = map; }

/** Ask the browser for the layout now, and again when the window comes back or Ctrl goes down (it may have been switched). */
export function watchLayout(): void {
  const keys = (navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }).keyboard;
  if (!keys?.getLayoutMap) return;
  const ask = () => { void Promise.resolve().then(() => keys.getLayoutMap!()).then(setLayout, () => setLayout(null)); };
  ask();
  window.addEventListener('focus', ask);
  window.addEventListener('keydown', (e) => { if (!e.repeat && (e.key === 'Control' || e.key === 'Meta')) ask(); }, true);
}

/**
 * Whether a mark typed by a key that has a letter or digit on a US keyboard is the key's name in a
 * shortcut. On a layout for Latin letters it is (a comma on a French M key); on one for another
 * alphabet the key keeps its US letter or digit, as its other letters do (Hebrew types / on the Q
 * key, Bulgarian a comma, Thai - on the 3 key). The key press doesn't say which layout it is from: the
 * browser's layout map does, where there is one that agrees with the press (for a layout without
 * Latin letters, Chrome gives the map of the next one that has them). Without it, only the places
 * the French, Belgian and Dvorak layouts use count.
 */
function latinMark(key: string, code: string): boolean {
  if (key === '-' ? code === 'Digit6' : key === ',' && (code === 'KeyM' || code === 'KeyW')) return true;
  return layout?.get(code) === key && [...layout.values()].filter((k) => /^[a-z]$/.test(k)).length >= 20;
}

/**
 * The punctuation mark a key types on its own, when it is one the key map's Ctrl and Alt shortcuts
 * use: a German keyboard has - where a US one has /, and + where it has ]; a French one has - on
 * the 6 key. Null when the physical key is to be read instead:
 * - with Shift held (Ctrl+Shift+= is the = key, whatever Shift makes of it);
 * - on the number pad, whose decimal key types a comma in much of Europe;
 * - for a mark other than - on a digit key, so Ctrl+1 stays Ctrl+1 on a Czech keyboard, whose 1 key types +;
 * - on a letter or digit key of a layout for another alphabet (latinMark);
 * - on a bracket key of a layout written right to left, whose ] and [ sit the other way round: the
 *   Israeli standard SI-1452 and the Arabic, Persian and Jawi layouts of the X Keyboard Configuration
 *   Database (freedesktop.org) have ] where a US keyboard has [. A Japanese or Brazilian keyboard
 *   has [ where a US one has ] and no mirrored pair, so only the browser's layout map can tell;
 *   without it the mark typed counts;
 * - with Alt, for the brackets, slash and backquote, which Option types from digit keys on a Mac.
 */
function typedMark(key: string, code: string, shift: boolean, alt: boolean): string | null {
  if (shift || key.length !== 1 || code.startsWith('Numpad')) return null;
  if (code.startsWith('Digit') && key !== '-') return null;
  if (!(alt ? '-+=,' : '-+=,/[]`').includes(key)) return null;
  if (layout && code.startsWith('Bracket') && (key === '[' || key === ']') && !latinMark(key, code)) return null;
  return /^(?:Key|Digit)/.test(code) && !latinMark(key, code) ? null : key;
}

/**
 * The name of a key press, as stored in the key map:
 * - a plain character is itself, case and all ("f", "F" for Shift+F, "+", "'");
 * - other keys go by name, with Shift written out ("Enter", "Shift+Tab", "Space", "F5");
 * - with Ctrl or Alt, the modifiers come first in a fixed order and letters are capitals
 *   ("Ctrl+Shift+K", "Ctrl+Alt+C", "Alt+ArrowUp"). Cmd on a Mac counts as Ctrl.
 * Null for a modifier on its own.
 */
export function chordOf(e: KeyPress): string | null {
  const key = e.key;
  if (!key || MODIFIERS.has(key)) return null;
  // Windows reports Ctrl+Alt as AltGr. A key that still gives its own letter or digit (Ctrl+Alt+0
  // on a US keyboard) is a shortcut; one that gives another character (AltGr+Q is @ in German) is typing.
  const own = /^(?:Key([A-Z])|Digit(\d))$/.exec(e.code ?? '');
  const altGr = !!e.getModifierState?.('AltGraph') && !(e.ctrlKey && e.altKey && own && key.toUpperCase() === (own[1] ?? own[2]));
  const ctrl = !altGr && !!(e.ctrlKey || e.metaKey);
  const alt = !altGr && !!e.altKey;
  const shift = !!e.shiftKey;
  const printable = key.length === 1 && key !== ' ';
  if (ctrl || alt) {
    // The letter or digit on the key, as the keyboard layout gives it (Ctrl+Z is Z on a German or
    // French keyboard too, wherever the key sits). Ctrl and Alt change the character on some
    // keyboards (Alt+K is ˚ on a Mac), and other alphabets have no A to Z, so then the physical
    // key is read instead. A punctuation mark the shortcuts use is the one the key types too.
    const code = e.code ?? '';
    let base: string;
    const m = /^Key([A-Z])$/.exec(code) || /^(?:Digit|Numpad)(\d)$/.exec(code);
    const mark = typedMark(key, code, shift, alt);
    if (/^[a-z0-9]$/i.test(key)) base = key.toUpperCase();
    else if (mark) base = mark;
    else if (m) base = m[1];
    else if (CODE_CHARS[code]) base = CODE_CHARS[code];
    else if (printable) base = key.toUpperCase();
    else base = keyName(key);
    return [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', base].filter(Boolean).join('+');
  }
  // the number pad's + and − (and a typed minus sign) work as the main keyboard's
  if (e.code === 'NumpadSubtract' || key === '−' || key === 'Subtract') return '-';
  if (e.code === 'NumpadAdd' || key === 'Add') return '+';
  if (printable) return key;
  return (shift ? 'Shift+' : '') + keyName(key);
}

/**
 * What a key press was called before punctuation keys went by the mark they type (the - key of a
 * German keyboard was Ctrl+/), or null when that is its name now. Not for a letter key: another key
 * has that letter, and its shortcuts are that key's.
 */
function chordBefore(e: KeyPress, chord: string): string | null {
  const code = e.code ?? '';
  const base = /^Digit(\d)$/.exec(code)?.[1] ?? CODE_CHARS[code];
  if (!base || e.shiftKey || !/^(?:Ctrl\+|Alt\+)/.test(chord) || typedMark(e.key, code, false, /(?:^|\+)Alt\+/.test(chord)) === null) return null;
  const was = chord.slice(0, -1) + base;
  return was === chord ? null : was;
}

/** Whether a chord is a punctuation mark with Ctrl or Alt, which went by another name before (chordBefore). */
const marksKey = (chord: string): boolean => /^(?:Ctrl\+|Alt\+).*[-+=,/[\]`]$/.test(chord);
/** Whether `old` can be the name the key of `chord` had before: the same Ctrl and Alt with the mark of a US keyboard, or the 6 of a French - key. */
const oldName = (old: string, chord: string): boolean => old.slice(0, -1) === chord.slice(0, -1) && (/[-=,./;'[\]`\\]$/.test(old) || (old.endsWith('6') && chord.endsWith('-')));
/** The marks (and the 6) that shortcuts end in, by what stands before them: made once, a file of shortcuts can hold thousands. */
function endsOf(ch: Record<string, string | null>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const o of Object.keys(ch)) if (/[-=,./;'[\]`\\6]$/.test(o)) { const k = o.slice(0, -1), was = out.get(k); if (was) was.add(o.slice(-1)); else out.set(k, new Set(o.slice(-1))); }
  return out;
}
/** Whether a shortcut of the person's is kept under a name the key of `chord` can have had before; a default written down (`defaults`) is that key's own. */
const underOldName = (ch: Record<string, string | null>, chord: string, defaults: Readonly<Record<string, string>>, ends = endsOf(ch)): boolean => {
  const start = chord.slice(0, -1);
  return marksKey(chord) && [...ends.get(start) ?? []].some((end) => start + end !== chord && ch[start + end] && ch[start + end] !== defaults[start + end] && oldName(start + end, chord));
};

function keyName(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'Esc') return 'Escape';
  if (key === 'Del') return 'Delete';
  if (key.length === 1) return key.toUpperCase();
  return key;
}

const ARROWS: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

/** A key as people read it: "Shift+F", "f", "Ctrl+Shift+K", "Alt+↑". */
export function displayChord(chord: string, mac = false): string {
  if (chord.length === 1) return /[A-Z]/.test(chord) ? `Shift+${chord}` : chord;
  const parts = chord.split('+');
  // "Ctrl++" splits into an empty last part
  if (chord.endsWith('++')) { parts.splice(parts.length - 2, 2, '+'); }
  return parts
    .map((p) => (p === 'Ctrl' && mac ? '⌘' : p === 'Alt' && mac ? '⌥' : ARROWS[p] ?? p))
    .join('+');
}

/** "label CF3" → verb "label", arg "CF3". */
export function parseAction(action: string): { verb: string; arg: string } {
  const i = action.indexOf(' ');
  return i < 0 ? { verb: action, arg: '' } : { verb: action.slice(0, i), arg: action.slice(i + 1) };
}

// ------------------------------------------------------------------ what each action is called

const ATOM_ACTIONS: Record<string, string> = {
  bond: 'Grow a bond (zig-zag)',
  'ring-bond': 'Grow a bond (ring mode: the other side; longer on busy atoms)',
  carbonyl: 'C=O (an end atom becomes C=O with the chain continuing)',
  phenyl: 'Phenyl',
  wedge: 'Wedge (plus Me on an end atom)',
  'hash-wedge': 'Hashed wedge (plus Me on an end atom)',
  cyclohexyl: 'Cyclohexyl, or spiro on a ring atom',
  cyclopentyl: 'Cyclopentyl, or spiro on a ring atom',
  cyclobutyl: 'Cyclobutyl, or spiro on a CH₂',
  cyclopropyl: 'Cyclopropyl, or spiro on a CH₂',
  methylidene: '=CH₂ (then 1 for E, 0 for Z)',
  dimethyl: 'Two methyls (iPr, gem-dimethyl)',
  tbu: 't-Bu (on a CH₂ in a chain: a wedge and a plain bond)',
  'cp-hapto': 'η⁵-Cp on a metal',
  'arene-hapto': 'η⁶-benzene on a metal',
  alkyne: 'Alkyne',
  sulfonyl: 'Sulfonyl (SO₂)',
  plus: 'Charge +1',
  minus: 'Charge −1',
  number: 'Show or hide the atom number',
  attach: 'Attachment point',
  nickname: 'Choose an abbreviation…',
  properties: 'Atom properties (Style panel)',
  'edit-label': 'Type a label',
  clear: 'Remove the label, then the atom',
  select: 'Select the atom',
};

const BOND_ACTIONS: Record<string, string> = {
  single: 'Single', double: 'Double', triple: 'Triple', dashed: 'Dashed', partial: 'Partial (transition state)', 'dashed-double': 'Dashed double',
  bold: 'Bold', 'bold-double': 'Bold double', wavy: 'Wavy', wedge: 'Wedge (again to reverse)',
  'hash-wedge': 'Hashed wedge (again to reverse)', hashed: 'Hashed', left: 'Double bond: second line left',
  center: 'Double bond: centered', right: 'Double bond: second line right', properties: 'Bond properties (Style panel)',
  select: 'Select the bond', delete: 'Delete the bond',
};

const FUSE_ACTIONS: Record<string, string> = {
  benzene: 'Fuse benzene', cyclopentadiene: 'Fuse cyclopentadiene', '3': 'Fuse cyclopropane', '4': 'Fuse cyclobutane',
  '5': 'Fuse cyclopentane', '6': 'Fuse cyclohexane', '7': 'Fuse cycloheptane', '8': 'Fuse cyclooctane',
  chair: 'Fuse a chair cyclohexane (trans on a chair)', 'chair-2': 'Fuse the other chair cyclohexane (cis on a chair)',
};

const HOTSPOT_ACTIONS: Record<string, string> = {
  left: 'Move the highlight left', right: 'Move the highlight right', up: 'Move the highlight up', down: 'Move the highlight down',
  'far-left': 'Move the highlight about 3 bonds left', 'far-right': 'Move the highlight about 3 bonds right',
  'far-up': 'Move the highlight about 3 bonds up', 'far-down': 'Move the highlight about 3 bonds down',
};

/** The nudge commands' names say how far they go (Settings ▸ Canvas Page and Navigation ▸ Nudge distance). */
export function nameNudges(small: number, large: number): void {
  for (const way of ['Left', 'Right', 'Up', 'Down']) {
    COMMAND_NAMES[`nudge-${way.toLowerCase()}`] = `Nudge ${way} ${small} pt`;
    COMMAND_NAMES[`nudge-far-${way.toLowerCase()}`] = `Nudge ${way} ${large} pt`;
  }
}

export const COMMAND_NAMES: Record<string, string> = {
  'ink-pen': 'Pen', 'ink-highlighter': 'Highlighter', 'ink-eraser': 'Ink Eraser', 'ink-snap': 'Snap to Text', 'ink-convert': 'Convert Ink with AI', 'pen-draws-ink': 'Pen Always Draws Ink',
  new: 'New Canvas', open: 'Open…', save: 'Save', 'save-as': 'Save As…', 'export-mol': 'Export Molfile…',
  undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste',
  'copy-smiles': 'Copy as SMILES', 'paste-smiles': 'Paste SMILES', 'copy-mol': 'Copy as Molfile', 'copy-cdxml': 'Copy as CDXML Text', 'copy-svg': 'Copy as SVG',
  'select-all': 'Select All', 'next-structure': 'Select the Next Structure', 'prev-structure': 'Select the Previous Structure',
  'nudge-left': 'Nudge Left 1 pt', 'nudge-right': 'Nudge Right 1 pt', 'nudge-up': 'Nudge Up 1 pt', 'nudge-down': 'Nudge Down 1 pt',
  'nudge-far-left': 'Nudge Left 10 pt', 'nudge-far-right': 'Nudge Right 10 pt', 'nudge-far-up': 'Nudge Up 10 pt', 'nudge-far-down': 'Nudge Down 10 pt',
  'align-left': 'Align Left', 'align-hcenter': 'Align Center', 'align-right': 'Align Right',
  'align-top': 'Align Top', 'align-vcenter': 'Align Middle', 'align-bottom': 'Align Bottom',
  'align-hcenter-box': 'Align Center: Box Centers', 'align-hcenter-focal': 'Align Center: Focal Points',
  'align-vcenter-box': 'Align Middle: Box Centers', 'align-vcenter-focal': 'Align Middle: Focal Points',
  'distribute-h': 'Distribute Horizontally', 'distribute-v': 'Distribute Vertically',
  'distribute-h-gaps': 'Distribute Horizontally: Equal Gaps', 'distribute-v-gaps': 'Distribute Vertically: Equal Gaps',
  'distribute-h-focal': 'Distribute Focal Points Horizontally', 'distribute-v-focal': 'Distribute Focal Points Vertically',
  'set-focal-point': 'Set as Focal Point', 'pick-focal-point': 'Select Focal Point on Drawing', 'match-focal-points': 'Match Focal Points', 'reset-focal-point': 'Reset Focal Point', 'show-focal-points': 'Show Focal Points', 'arrange-row': 'Arrange in a Row', 'arrange-column': 'Arrange in a Column', 'arrange-grid': 'Arrange in a Grid…',
  'flip-h': 'Flip Horizontal (Left-Right)', 'flip-v': 'Flip Vertical (Top-Bottom)',
  'rotate-cw': 'Rotate Right 90°', 'rotate-ccw': 'Rotate Left 90°', 'rotate-180': 'Rotate 180°',
  'turn-ccw-1': 'Rotate 1° Counterclockwise', 'turn-cw-1': 'Rotate 1° Clockwise',
  'turn-ccw-15': 'Rotate 15° Counterclockwise', 'turn-cw-15': 'Rotate 15° Clockwise',
  'rotate-dialog': 'Rotate by an Angle…', scale: 'Scale…',
  'attach-wavy': 'Attachment Point: Wavy Bond', 'attach-star': 'Attachment Point: Star', 'attach-numbered': 'Attachment Point: Numbered', 'attach-bead': 'Attachment Point: Polymer Bead', 'h-dot': 'H-Dot', 'h-dash': 'H-Dash', 'attach-remove': 'Remove Attachment Point',
  'turn-3d': '3-D Rotation…', 'flatten-3d': 'Flatten (Forget 3-D Depth)', 'newman-projection': 'Newman Projection…', 'chair-conformations': 'Chair Conformations', 'edit-newman': 'Edit Newman Projection…', 'unlink-newman': 'Unlink from Structure', 'torsion-chart': 'Torsional Energy Chart…', 'edit-torsion': 'Edit Torsional Energy Chart…', 'copy-torsion-data': 'Copy Chart Data',
  'depth-shading': 'Depth Shading', 'depth-shading-settings': 'Depth Shading Settings…',
  'reaction-right': 'Reaction: Arrow and Copy to the Right', 'reaction-left': 'Reaction: Arrow and Copy to the Left',
  'reaction-down': 'Reaction: Arrow and Copy Below', 'reaction-up': 'Reaction: Arrow and Copy Above',
  'fixed-length': 'Fixed Bond Lengths', 'fixed-angles': 'Fixed Angles',
  join: 'Join',
  'clean-up': 'Clean Up Structure', 'smart-clean': 'Smart Clean', 'resonance-structures': 'Resonance Structures…', 'draw-resonance': 'Draw Resonance Structures', 'practice-resonance': 'Practice Resonance Structures', 'arrow-kind-reaction': 'Reaction Arrow', 'arrow-kind-mechanism': 'Mechanism Arrow', 'arrow-kind-plain': 'Plain Arrow', 'clean-up-options': 'Clean Up Options…', 'aromatic-circles': 'Aromatic Rings: Circle or Kekulé', 'periodic-table': 'Periodic Table…', 'chain-ends': 'Show/Hide Terminal Methyls', 'methyls-ch3': 'Terminal Methyls as CH₃', 'methyls-me': 'Terminal Methyls as Me', highlight: 'Highlight', 'remove-highlight': 'Remove Highlight', 'smooth-highlight': 'Smooth Highlight', 'centre-highlight': 'Center Highlight on Double Bonds', 'soft-highlight': 'Soft Highlight Edges', 'outline-highlight': 'Outline-Only Highlight', 'shadow-highlight': 'Highlight Shadow', 'glow-highlight': 'Highlight Glow', 'highlight-look': 'Highlight Style…', 'select-highlight': 'Select Highlight', 'save-highlight-look': 'Save Highlight Style…', 'save-format-favorite': 'Save Format as Favorite…', 'format-favorites': 'Format Favorites…', 'delete-highlight-look': 'Delete Highlight Style…', 'fill-rings': 'Fill Rings', 'ring-shadow': 'Ring Fill Shadow', 'show-style': 'Show Style Panel', 'contract-label': 'Contract Label…', 'expand-label': 'Expand Label', 'expand-label-full': 'Expand Label Fully', 'repeat-label': 'Repeat Last Label', 'hapto-bond': 'Add Hapto Bond (η)', 'split-hapto': 'Split Hapto Bond', 'hapto-kekule': 'Kekulé Form for η Ligand (or Delocalized)', 'ring-flat': 'Ring Shape: Flat (\\ on a chair)', 'ring-chair': 'Ring Shape: Chair (\\ on a flat ring)', 'ring-chair-flip': 'Ring Shape: Flipped Chair', 'ring-boat': 'Ring Shape: Boat', 'ring-flip': 'Ring Flip (Shift+Tab on a chair)', 'ring-walk-cw': 'Walk Ring Clockwise (Tab on a chair)', 'ring-walk-ccw': 'Walk Ring Counterclockwise ([ on a chair)', 'define-nickname': 'Define Abbreviation…', 'delete-nickname': 'Delete Abbreviation…', 'save-template': 'Save as Template…', 'delete-template': 'Delete Template…', 'explicit-h': 'Show/Hide Explicit Hydrogens', 'lone-pairs': 'Show/Hide Lone Pairs', 'clean-up-reaction': 'Clean Up Reaction', 'clean-up-arrow': 'Clean Up Arrow', 'text-guides': 'Show Text Guides', 'split-steps': 'Split Steps onto Lines', 'clean-up-cycle': 'Clean Up Cycle', 'arrow-s-shape': 'Make S-Shaped Arrow', 'arrow-single-curve': 'Make Single-Curve Arrow', 'flip-arrow-bend': 'Flip Arrow Bend', 'arrow-shape-u': 'U-Turn Arrow', 'arrow-shape-loop': 'Loop Arrow', 'arrow-reverse': 'Reverse Arrow Direction', 'arrow-smooth-path': 'Smooth Arrow Path', 'arrow-simplify-path': 'Simplify Arrow Path', 'arrow-add-bend': 'Add Bend Here', 'arrow-remove-bend': 'Remove Bend', 'arrow-smooth-join': 'Smooth Join', 'arrow-symmetric-join': 'Symmetric Join', 'homolysis-arrows': 'Homolysis Arrows (Fishhook Pair)', 'attach-arrow': 'Attach to Structure', 'detach-arrow': 'Detach from Structure', 'command-search': 'Search Commands…', assistant: 'Assistant…', 'help-here': 'Help on This Tool or Mode', 'whats-new': 'What’s New', 'focus-view': 'Focus View', 'one-column-tools': 'Toolboxes in One Column Outside Canvas', group: 'Group', ungroup: 'Ungroup', 'link-text': 'Link Text to Structure', 'raise-charge-digits': 'Raise Charge Digits', 'unlink-text': 'Unlink Text', 'next-region': 'Next Pane', 'prev-region': 'Previous Pane', print: 'Print…', 'arrange-scheme': 'Arrange Scheme…', 'stoichiometry-table': 'Stoichiometry Table…', 'check-balance': 'Check Balance…', 'map-atoms': 'Map Atoms…', 'clear-atom-map': 'Clear Atom Map', 'map-format': 'Map Number Format…', 'copy-reaction-smiles': 'Copy Reaction as SMILES', 'copy-rxn': 'Copy Reaction as RXN', 'lab-calculator': 'Lab Calculator', 'batch-convert': 'Batch Convert…', 'tlc-plate': 'TLC Plate…', 'crystal-structure': 'Crystal Structure (CIF)…', 'edit-plate': 'Edit Lab Figure…', 'p-orbitals': 'p Orbitals on Selected Atoms', 'pi-orbitals': 'π Molecular Orbitals', 'edit-orbital': 'Edit Orbital…', 'mo-diagram': 'MO Diagram…', 'd-orbital-splitting': 'd-Orbital Splitting…', 'smart-scheme': 'Smart Scheme…', 'convert-smart-scheme': 'Convert to Smart Scheme', 'fold-side': 'Side Panel', 'ungroup-smart-scheme': 'Ungroup Smart Scheme', 'smart-add-loop': 'Add Loop…', 'smart-add-branch': 'Add Off-Cycle Species…', 'smart-add-route': 'Add Branch…', 'smart-reverse-step': 'Reverse Step', 'energy-diagram': 'Energy Diagram…', 'ts-brackets': 'Transition State Brackets ‡', 'edit-energy': 'Edit Energy Diagram…', 'insert-diagram': 'Diagram…', 'edit-diagram': 'Edit Diagram…', 'diagram-to-shapes': 'Convert Diagram to Shapes', 'animate-reaction': 'Animate Reaction…', 'animate-step': 'Animate This Step…', 'auto-animate-steps': 'Auto-Animate Steps…', 'insert-action-button': 'Action Button…', 'number-compounds': 'Number Compounds…', 'scheme-settings': 'Scheme Settings…', 'add-id-label': 'Add ID Label', 'lock-structures': 'Lock Structures (Presentation)', 'add-caption': 'Add Caption', 'bring-front': 'Bring Bond to Front', 'send-back': 'Send Bond to Back', 'show-roles': 'Show Reaction Roles', 'link-steps': 'Link Steps in Order', 'check-structure': 'Check Structure', 'review-warnings': 'Review Warnings', 'stereo-labels': 'Show Stereo Labels', 'predict-nmr': 'Predict NMR', 'nmr-1h': 'NMR: Show ¹H', 'nmr-13c': 'NMR: Show ¹³C', 'nmr-solvent': 'NMR Solvent…', 'nmr-window': 'NMR Spectrum Window', 'nmr-marks': 'Show NMR on Drawing', 'nmr-check': 'Check NMR Data…', 'nmr-settings': 'NMR Settings…',
  'name-to-structure': 'Structure from Name or SMILES…',
  'sequence-to-structure': 'Structure from Sequence…',
  'ui-scale-in': 'Interface Size: Larger', 'ui-scale-out': 'Interface Size: Smaller', 'ui-scale-reset': 'Interface Size: Reset to 100%',
  'zoom-in': 'Zoom In', 'zoom-out': 'Zoom Out', 'zoom-fit': 'Fit to Window', 'zoom-selection': 'Go to Selection', 'zoom-actual': 'Actual Size', navigator: 'Document Map', 'edge-arrows': 'Edge Arrows', 'dot-grid': 'Dot Grid', 'outside-tint': 'Tint Outside the Drawing', 'navigation-settings': 'Navigation Settings…', 'page-grid': 'Page Grid', 'page-grid-settings': 'Page Grid Settings…',
  hotkeys: 'Keyboard Shortcuts…', 'typing-spelling': 'Typing and Spelling…', 'mode-colours': 'Mode Colors…', 'edit-palettes': 'Color Palettes…', preferences: 'Settings…',
  'new-slides': 'New Presentation', 'close-tab': 'Close the File', 'next-tab': 'Next File', 'prev-tab': 'Previous File',
  'export-pdf': 'Export PDF…', 'insert-picture': 'Insert a Picture…', 'import-pdf': 'Import Structures from PDF…', 'import-picture': 'Import Structures from Picture…', 'import-paste': 'Paste Picture as Structure', crop: 'Crop the Selected Picture',
  'new-slide': 'New Slide', 'duplicate-slide': 'Duplicate Slide', 'delete-slide': 'Delete Slide',
  'new-canvas-slide': 'New Canvas Slide', 'add-keyframe': 'Add Keyframe', 'keyframe-here': 'Keyframe from Window', 'fit-keyframe': 'Fit Keyframe to Selection', 'delete-keyframe': 'Delete Keyframe', 'keyframe-title': 'Keyframe Title…', 'keyframe-zone': 'Zone Color…', 'canvas-background': 'Canvas Background…', 'canvas-heading': 'Canvas Heading', 'keyframe-spotlight': 'Spotlight Selection', 'keyframe-unspot': 'Remove Spotlight', 'keyframe-detour': 'Mark as Detour', 'canvas-show-options': 'Canvas Show Options…',
  'cut-slides': 'Cut Slides', 'copy-slides': 'Copy Slides', 'paste-slides': 'Paste Slides', 'paste-slides-keep': 'Paste Slides (Keep Source Formatting)',
  'hide-slide': 'Hide Slide', 'selection-pane': 'Selection Pane', 'reuse-slides': 'Reuse Slides…',
  'next-slide': 'Next Slide', 'prev-slide': 'Previous Slide', 'slide-master': 'Slide Master', 'close-master-view': 'Close Master View', 'insert-layout': 'Insert Layout', 'duplicate-layout': 'Duplicate Layout', 'rename-layout': 'Rename Layout…', 'delete-layout': 'Delete Layout',
  'insert-placeholder-title': 'Insert Title Placeholder', 'insert-placeholder-body': 'Insert Text Placeholder', 'insert-placeholder-subtitle': 'Insert Subtitle Placeholder',
  'edit-layouts': 'Edit Layouts', 'edit-layout': 'Edit Layout', 'insert-placeholder-refs': 'References Placeholder', 'layout-has-refs': 'References Placeholder', 'unlock-layout-items': 'Unlock Layout Items on This Slide', 'lock-layout-items': 'Lock Layout Items on This Slide', 'lock-items-deck': 'Lock Layout Items on Slides', 'size-custom': 'Custom Slide Size…', 'view-normal': 'Normal View (Slides)', 'view-sorter': 'Slide Sorter View',
  'add-section': 'Add Section', 'rename-section': 'Rename Section…', 'remove-section': 'Remove Section', 'remove-section-slides': 'Remove Section & Slides', 'remove-all-sections': 'Remove All Sections',
  'section-up': 'Move Section Up', 'section-down': 'Move Section Down', 'collapse-sections': 'Collapse All Sections', 'expand-sections': 'Expand All Sections', 'format-background': 'Format Background…',
  present: 'Present from Beginning', 'present-current': 'Present from This Slide', 'presenter-view': 'Presenter View',
  'dev-tools': 'Developer Tools', 'inspect-element': 'Inspect Element', 'annotate-window': 'Annotate Window', 'style-check': 'Style Check', 'round-trip-check': 'Round-Trip Check', 'command-log': 'Command Log', 'window-size': 'Window Size',
  // sheets
  'new-sheet': 'New Spreadsheet', 'insert-sheet': 'Insert a Worksheet',
  'cell-bold': 'Bold (Cells)', 'cell-italic': 'Italic (Cells)', 'cell-underline': 'Underline (Cells)',
  'fill-down': 'Fill Down', 'fill-right': 'Fill Right', autosum: 'AutoSum', find: 'Find…',
  'format-cells': 'Number Format', 'format-general': 'General Number Format', 'format-number': 'Number with 2 Decimal Places',
  'format-percent': 'Percentage', 'format-scientific': 'Scientific Notation', 'format-chem': 'Formula Style', 'cell-raise-charges': 'Raise Charge Digits',
  'insert-cells': 'Insert Rows or Columns', 'delete-cells': 'Delete Rows or Columns',
  'hide-rows': 'Hide Rows', 'unhide-rows': 'Show Hidden Rows', 'hide-cols': 'Hide Columns', 'unhide-cols': 'Show Hidden Columns',
  'sort-up': 'Sort Smallest to Largest', 'sort-down': 'Sort Largest to Smallest', filter: 'Filter (On or Off)',
  'filter-structure': 'Filter by a Substructure…', 'freeze-header': 'Freeze Header Row',
  'property-column': 'Property Columns…', 'isotope-pattern': 'Isotope Pattern…', 'structure-from-name': 'Structure from Name or SMILES…',
  'draw-structure': 'Structure in Cell', 'reset-calculated': 'Reset to Calculated',
  'merge-cells': 'Merge and Center', 'remove-embedded-objects': 'Remove Embedded Objects',
  'new-note': 'New Note or Edit Note', 'edit-note': 'Edit Note', 'delete-note': 'Delete Notes and Comments',
  'show-note': 'Show/Hide Note', 'show-all-notes': 'Show All Notes', 'convert-notes': 'Convert Notes to Comments',
  'data-validation': 'Data Validation…', 'circle-invalid': 'Circle Invalid Data', 'pick-from-list': 'Pick From Drop-down List',
  'find-next': 'Find Next', 'go-to': 'Go To…', 'go-to-special': 'Go To Special…', 'fill-series': 'Fill a Series…', 'flash-fill': 'Flash Fill',
  'paste-special': 'Paste Special…', 'paste-values': 'Paste Values', 'paste-transpose': 'Paste Transposed', 'text-to-columns': 'Text to Columns…', 'remove-duplicates': 'Remove Duplicates…',
  'custom-sort': 'Sort by Several Columns…', 'advanced-filter': 'Advanced Filter…', 'clear-filter': 'Clear Filter',
  'freeze-panes': 'Freeze Panes', 'freeze-top-row': 'Freeze the Top Row', 'freeze-first-col': 'Freeze the First Column', 'unfreeze-panes': 'Unfreeze Panes',
  'split-window': 'Split',
  'insert-picture-sheet': 'Insert Picture…', 'insert-text-box': 'Insert Text Box', 'format-object': 'Format Shape or Picture…',
  'page-setup': 'Page Setup…', 'header-footer': 'Header and Footer…', 'print-titles': 'Print Titles…', 'page-scale': 'Print Scale…',
  'set-print-area': 'Set Print Area', 'clear-print-area': 'Clear the Print Area', 'insert-page-break': 'Insert a Page Break',
  'print-gridlines': 'Print Gridlines', 'print-headings': 'Print Headings', 'show-page-breaks': 'Show Page Breaks', 'print-preview': 'Print Preview',
  'add-print-area': 'Add to Print Area', 'remove-page-break': 'Remove a Page Break', 'reset-page-breaks': 'Reset All Page Breaks',
  'sheet-margins-normal': 'Print Margins: Normal', 'sheet-margins-wide': 'Print Margins: Wide', 'sheet-margins-narrow': 'Print Margins: Narrow', 'sheet-margins-custom': 'Custom Print Margins…',
  'sheet-portrait': 'Print in Portrait', 'sheet-landscape': 'Print in Landscape',
  'sheet-paper-letter': 'Paper Size: Letter', 'sheet-paper-legal': 'Paper Size: Legal', 'sheet-paper-tabloid': 'Paper Size: Tabloid', 'sheet-paper-a4': 'Paper Size: A4', 'sheet-paper-a3': 'Paper Size: A3', 'sheet-paper-a5': 'Paper Size: A5',
  'sheet-no-scaling': 'Print with No Scaling', 'sheet-fit-page': 'Fit Sheet on One Page', 'sheet-fit-columns': 'Fit All Columns on One Page', 'sheet-fit-rows': 'Fit All Rows on One Page',
  // documents
  'new-document': 'New Document', 'doc-align-left': 'Align Text Left', 'doc-align-center': 'Center Text', 'doc-align-right': 'Align Text Right',
  'doc-justify': 'Justify Text', 'style-normal': 'Normal Style', 'style-title': 'Title Style', 'style-h1': 'Heading 1 Style', 'style-h2': 'Heading 2 Style',
  'style-h3': 'Heading 3 Style', 'style-caption': 'Caption Style', 'page-break': 'Page Break', 'col-break': 'Column Break', 'breaks-nextPage': 'Section Break (Next Page)', 'breaks-continuous': 'Section Break (Continuous)', 'breaks-evenPage': 'Section Break (Even Page)', 'breaks-oddPage': 'Section Break (Odd Page)', 'linenums-continuous': 'Line Numbers', 'linenums-none': 'No Line Numbers', 'linenums-options': 'Line Numbering Options…', 'page-number-format': 'Page Number Format…', 'line-single': 'Single Line Spacing',
  'line-1-5': '1.5 Line Spacing', 'line-double': 'Double Line Spacing', 'font-bigger': 'Larger Text', 'font-smaller': 'Smaller Text',
  'doc-bullets': 'Bullets', 'doc-numbering': 'Numbering', replace: 'Find and Replace…', 'insert-structure': 'Insert Structure', 'insert-figure': 'Insert Figure', 'make-figure': 'Convert Structure to Figure', 'make-figures': 'Convert All Structures to Figures…', 'figure-fit': 'Fit Figure to Structure', 'remove-figure': 'Convert Figure to Structure',
  'insert-caption': 'Insert a Caption…', 'cross-reference': 'Insert a Cross-Reference…', 'compound-number': 'Insert a Compound Number…', 'structure-from-name-doc': 'Structure from Name or SMILES…',
  'insert-citation': 'Insert a Citation…', 'insert-bibliography': 'Insert the Bibliography', 'manage-references': 'Manage References…',
  'zotero-menu': 'Zotero (Menu)', 'zotero-cite': 'Zotero: Add/Edit Citation…', 'zotero-bib': 'Zotero: Add/Edit Bibliography…', 'zotero-refresh': 'Zotero: Refresh', 'zotero-prefs': 'Zotero: Document Preferences…', 'zotero-unlink': 'Zotero: Unlink Citations…',
  references: 'Reference Manager…', 'slide-references': 'References on the Slide…', 'references-slide': 'Insert a References Slide…', 'insert-reference': 'Insert a Formatted Reference…',
  'doc-go-to': 'Go To…', 'doc-select': 'Select (Menu)', 'select-similar': 'Select Text with Similar Formatting',
  'spelling-grammar': 'Spelling and Grammar…', 'thesaurus': 'Thesaurus…', 'word-count': 'Word Count…', 'insert-date': 'Date & Time…', 'insert-field': 'Insert a Field…',
  'doc-property': 'Insert a Document Property…', 'doc-properties': 'Document Properties (Title, Author…)…', 'quick-parts': 'Quick Parts (Menu)', 'cover-page': 'Cover Page (Menu)', 'blank-page': 'Insert a Blank Page', 'remove-cover': 'Remove the Cover Page',
  'show-marks': 'Show/Hide ¶', 'para-borders': 'Paragraph Borders (Menu)', 'para-border-last': 'Paragraph Borders (Last Used)', 'borders-shading': 'Borders and Shading…', 'shading-none': 'No Paragraph Shading', 'para-sort': 'Sort…',
  'insert-toc': 'Table of Contents…', 'insert-tof': 'Table of Figures…', 'mark-entry': 'Mark an Index Entry…', 'insert-index': 'Insert an Index…', 'mark-citation': 'Mark Citation…', 'insert-toa': 'Table of Authorities…', 'restrict-editing': 'Restrict Editing…', 'insert-form-text': 'Text Form Field…', 'insert-form-check': 'Check Box Form Field…', 'insert-form-drop': 'Drop-Down Form Field…', 'insert-footnote': 'Insert a Footnote', 'insert-link': 'Link…', 'remove-link': 'Remove the Link', 'open-link': 'Open the Link', 'insert-bookmark': 'Bookmark…', 'insert-endnote': 'Insert an Endnote', 'note-options': 'Footnote and Endnote Options…', 'insert-equation': 'Insert an Equation…', 'edit-equation': 'Change the Equation…', 'track-changes': 'Track Changes', 'accept-change': 'Accept the Change', 'reject-change': 'Reject the Change',
  'accept-all': 'Accept All Changes', 'reject-all': 'Reject All Changes', 'next-change': 'Next Change', 'prev-change': 'Previous Change', 'review-name': 'Your Name on Changes…', 'compare-docs': 'Compare Documents…', 'combine-docs': 'Combine…', 'new-comment': 'New Comment', 'delete-comment': 'Delete the Comment', 'delete-all-comments': 'Delete All Comments', 'resolve-comment': 'Resolve Comment', 'next-comment': 'Next Comment', 'prev-comment': 'Previous Comment', 'show-comments': 'Show Comments', 'compare-slides': 'Compare Presentations…', 'check-accessibility': 'Check Accessibility', 'rehearse-here': 'Rehearse from This Slide', 'record-show-here': 'Record from This Slide…', 'clear-timings-slide': 'Clear Timing on This Slide', 'clear-timings-all': 'Clear Timings on All Slides', 'clear-narration-slide': 'Clear Narration on This Slide', 'clear-narration-all': 'Clear Narration on All Slides', 'preflight': 'Check Figure for Journal…', 'alt-text': 'Alt Text…', 'new-from-template': 'New Document or Spreadsheet from a Template…',
  'view-print': 'Print Layout View', 'view-read': 'Read Mode', 'view-web': 'Web Layout View', 'view-outline': 'Outline View', 'view-draft': 'Draft View',
  'view-sideways': 'Pages Side to Side', 'view-multiple': 'Multiple Pages', 'view-one-page': 'One Page', 'view-split': 'Split',
  'doc-new-window': 'New Window', 'outline-promote': 'Promote (Outline)', 'outline-demote': 'Demote (Outline)', 'outline-heading1': 'Promote to Heading 1',
  'outline-body': 'Demote to Body Text', 'outline-up': 'Move Up (Outline)', 'outline-down': 'Move Down (Outline)',
  'outline-expand': 'Expand the Heading (Outline)', 'outline-collapse': 'Collapse the Heading (Outline)', 'outline-all': 'Show All Levels (Outline)',
  'outline-level-1': 'Show Level 1 (Outline)', 'outline-level-2': 'Show Levels 1 and 2 (Outline)', 'outline-level-3': 'Show Levels 1 to 3 (Outline)',
  'outline-level-4': 'Show Levels 1 to 4 (Outline)', 'outline-level-5': 'Show Levels 1 to 5 (Outline)', 'outline-level-6': 'Show Levels 1 to 6 (Outline)',
  'outline-level-7': 'Show Levels 1 to 7 (Outline)', 'outline-level-8': 'Show Levels 1 to 8 (Outline)', 'outline-level-9': 'Show Levels 1 to 9 (Outline)',
  'doc-strike': 'Strikethrough', 'doc-small-caps': 'Small Capitals', 'doc-all-caps': 'All Capitals', 'change-case': 'Change Case',
  'clear-char-formatting': 'Clear Text Formatting', 'clear-formatting': 'Clear All Formatting', 'styles-pane': 'Show the Styles Pane', 'styles-launcher': 'Styles Pane (Styles group corner)',
  'style-h4': 'Heading 4 Style', 'style-h5': 'Heading 5 Style', 'style-h6': 'Heading 6 Style',
  'outline-first': 'Show First Line Only', 'outline-format': 'Show Text Formatting',
};

const TEXT_ACTIONS: Record<string, string> = {
  bold: 'Bold', italic: 'Italic', underline: 'Underline', sub: 'Subscript', sup: 'Superscript', formula: 'Formula style', link: 'Link…',
};

/** Tool names, filled in by the app (the tool bar knows what each tool is called). */
let toolNames: Record<string, string> = {};
export function registerToolNames(names: Record<string, string>): void {
  toolNames = { ...names };
}

const TABLES: Record<string, Record<string, string>> = {
  atom: ATOM_ACTIONS, bond: BOND_ACTIONS, fuse: FUSE_ACTIONS, hotspot: HOTSPOT_ACTIONS, command: COMMAND_NAMES, text: TEXT_ACTIONS,
};

/** What an action is called in the Hotkeys window and tool tips. */
export function actionName(action: string): string {
  const { verb, arg } = parseAction(action);
  if (verb === 'label') return `Label ${arg}`;
  if (verb === 'tool') return toolNames[arg] ? `${toolNames[arg]} tool` : `Tool: ${arg}`;
  return TABLES[verb]?.[arg] ?? action;
}

/** Every action that can have a key in a place, whether or not it has one now. */
export function actionsFor(ctx: KeyContext): string[] {
  const pre = (verb: string, table: Record<string, string>) => Object.keys(table).map((k) => `${verb} ${k}`);
  switch (ctx) {
    case 'atom': return [...pre('atom', ATOM_ACTIONS), ...pre('hotspot', HOTSPOT_ACTIONS)];
    case 'bond': return [...pre('bond', BOND_ACTIONS), ...pre('fuse', FUSE_ACTIONS), ...pre('hotspot', HOTSPOT_ACTIONS)];
    case 'space': return Object.keys(toolNames).map((t) => `tool ${t}`);
    case 'command': case 'slides': case 'sheet': case 'document': return pre('command', COMMAND_NAMES);
    case 'text': return pre('text', TEXT_ACTIONS);
  }
}

/** Whether an action string means something in a place (labels on atoms, tools in space…). */
export function validAction(ctx: KeyContext, action: string): boolean {
  const { verb, arg } = parseAction(action);
  if (!arg) return false;
  switch (ctx) {
    case 'atom': return verb === 'label' || (verb === 'atom' && arg in ATOM_ACTIONS) || (verb === 'hotspot' && arg in HOTSPOT_ACTIONS);
    case 'bond': return (verb === 'bond' && arg in BOND_ACTIONS) || (verb === 'fuse' && arg in FUSE_ACTIONS) || (verb === 'hotspot' && arg in HOTSPOT_ACTIONS);
    case 'space': return verb === 'tool' && !RETIRED_TOOLS.has(arg);
    case 'command': case 'slides': case 'sheet': case 'document': return verb === 'command' && arg in COMMAND_NAMES;
    case 'text': return verb === 'text' && arg in TEXT_ACTIONS;
  }
}

// ------------------------------------------------------------------ ChemDraw's defaults

const labels = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, `label ${v}`]));
const verbs = (verb: string, m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, `${verb} ${v}`]));
const HOTSPOT_KEYS = verbs('hotspot', {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  'Shift+ArrowLeft': 'far-left', 'Shift+ArrowRight': 'far-right', 'Shift+ArrowUp': 'far-up', 'Shift+ArrowDown': 'far-down',
});

/**
 * ChemDraw's default keys (User Guide pp. 67–84, then checked in ChemDraw 25). Where the guide
 * and ChemDraw disagree, ChemDraw wins: k on an atom makes a sulfonyl group, not a K label.
 */
export const DEFAULT_KEYS: Record<KeyContext, Record<string, string>> = {
  atom: {
    ...labels({
      f: 'F', F: 'CF3', p: 'P', P: 'Ph', A: 'Ac', h: 'H', b: 'Br', B: 'B', i: 'I', r: 'R',
      s: 'S', S: 'Si', m: 'Me', n: 'N', w: 'N', N: 'NO2', c: 'C', l: 'Cl', C: 'Cl', x: 'X',
      o: 'O', q: 'O', d: 'D', e: 'Et', E: 'CO2Me', Z: 'N3', M: 'MgBr', L: 'Li', O: 'OMe',
      Q: 'Fmoc', H: 'Cbz', y: 'Boc', Y: 'Boc',
    }),
    ...verbs('atom', {
      '0': 'ring-bond', '1': 'bond', '2': 'carbonyl', '3': 'phenyl', a: 'phenyl', '4': 'wedge', '5': 'hash-wedge',
      '6': 'cyclohexyl', '7': 'cyclopentyl', '8': 'methylidene', '9': 'dimethyl', z: 'alkyne', v: 'cyclopropyl',
      u: 'cyclobutyl', K: 'tbu', k: 'sulfonyl', '+': 'plus', '-': 'minus', "'": 'number', '.': 'attach',
      '=': 'nickname', '/': 'properties', '?': 'properties', Enter: 'edit-label', Backspace: 'clear', Delete: 'clear',
      g: 'select', j: 'cp-hapto', J: 'arene-hapto',
    }),
    ...HOTSPOT_KEYS,
  },
  bond: {
    ...verbs('bond', {
      '1': 'single', '2': 'double', '3': 'triple', d: 'dashed', p: 'partial', D: 'dashed-double', b: 'bold', B: 'bold-double',
      y: 'wavy', w: 'wedge', h: 'hash-wedge', W: 'hash-wedge', H: 'hashed', l: 'left', c: 'center', r: 'right',
      '/': 'properties', '?': 'properties', g: 'select', Delete: 'delete', Backspace: 'delete',
    }),
    ...verbs('fuse', {
      a: 'benzene', z: 'cyclopentadiene', v: '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': 'chair', '0': 'chair-2',
    }),
    ...HOTSPOT_KEYS,
  },
  space: verbs('tool', {
    Space: 'select', x: 'bond-single', X: 'chain', t: 'text', e: 'arrow', j: 'ring-benzene', J: 'ring-cp',
    T: 'bracket-square',
    // not ChemDraw's, but free keys over empty space
    w: 'bond-wedge', h: 'bond-hashWedge', '2': 'bond-double', '3': 'ring-3', '4': 'ring-4', '5': 'ring-5',
    '6': 'ring-6', '7': 'ring-7', '8': 'ring-8',
  }),
  command: verbs('command', {
    'Ctrl+N': 'new', 'Ctrl+O': 'open', 'Ctrl+S': 'save', 'Ctrl+Shift+S': 'save-as',
    'Ctrl+Z': 'undo', 'Ctrl+Y': 'redo', 'Ctrl+Shift+Z': 'redo',
    'Ctrl+X': 'cut', 'Ctrl+C': 'copy', 'Ctrl+V': 'paste',
    'Ctrl+Alt+C': 'copy-smiles', 'Ctrl+Alt+P': 'paste-smiles', 'Ctrl+Alt+O': 'copy-mol', 'Ctrl+D': 'copy-cdxml',
    'Ctrl+A': 'select-all', Tab: 'next-structure', 'Shift+Tab': 'prev-structure',
    ArrowLeft: 'nudge-left', ArrowRight: 'nudge-right', ArrowUp: 'nudge-up', ArrowDown: 'nudge-down',
    'Shift+ArrowLeft': 'nudge-far-left', 'Shift+ArrowRight': 'nudge-far-right', 'Shift+ArrowUp': 'nudge-far-up', 'Shift+ArrowDown': 'nudge-far-down',
    'Ctrl+Alt+Shift+L': 'align-left', 'Ctrl+Alt+Shift+C': 'align-hcenter', 'Ctrl+Alt+Shift+R': 'align-right',
    'Ctrl+Alt+Shift+T': 'align-top', 'Ctrl+Alt+Shift+M': 'align-vcenter', 'Ctrl+Alt+Shift+B': 'align-bottom',
    'Ctrl+Alt+Shift+H': 'distribute-h', 'Ctrl+Alt+Shift+V': 'distribute-v',
    'Ctrl+Shift+H': 'flip-h', 'Ctrl+Shift+V': 'flip-v',
    'Alt+ArrowLeft': 'turn-ccw-1', 'Alt+ArrowRight': 'turn-cw-1', 'Alt+ArrowUp': 'turn-ccw-15', 'Alt+ArrowDown': 'turn-cw-15',
    'Ctrl+R': 'rotate-dialog', 'Ctrl+K': 'scale',
    'Ctrl+ArrowRight': 'reaction-right', 'Ctrl+ArrowLeft': 'reaction-left', 'Ctrl+ArrowDown': 'reaction-down', 'Ctrl+ArrowUp': 'reaction-up',
    'Ctrl+L': 'fixed-length', 'Ctrl+E': 'fixed-angles', 'Ctrl+J': 'join', 'Ctrl+G': 'group', 'Ctrl+Shift+G': 'ungroup',
    'Ctrl+Shift+K': 'smart-clean', 'Alt+K': 'aromatic-circles', 'Alt+R': 'resonance-structures', 'Ctrl+Shift+R': 'clean-up-reaction', 'Ctrl+Shift+8': 'show-roles', 'Ctrl+Shift+N': 'name-to-structure',
    'Ctrl+Alt+=': 'ui-scale-in', 'Ctrl+Alt+Shift+=': 'ui-scale-in', 'Ctrl+Alt++': 'ui-scale-in', 'Ctrl+Alt+-': 'ui-scale-out', 'Ctrl+Alt+0': 'ui-scale-reset',
    'Ctrl+0': 'zoom-fit', 'Ctrl+=': 'zoom-in', 'Ctrl+Shift+=': 'zoom-in', 'Ctrl++': 'zoom-in', 'Ctrl+-': 'zoom-out',
    F5: 'zoom-actual', F6: 'zoom-fit', 'Shift+F6': 'zoom-selection', F7: 'zoom-in', F8: 'zoom-out',
    'Ctrl+W': 'close-tab', 'Ctrl+Tab': 'next-tab', 'Ctrl+Shift+Tab': 'prev-tab', 'Alt+Q': 'command-search', 'Ctrl+/': 'assistant', F1: 'help-here', 'Ctrl+Shift+F1': 'focus-view', 'Ctrl+,': 'preferences', 'Ctrl+P': 'print', 'Ctrl+F6': 'next-region', 'Ctrl+Alt+B': 'fold-side', 'Ctrl+Alt+Shift+I': 'inspect-element', 'Ctrl+Alt+Shift+N': 'annotate-window', 'Ctrl+Shift+F6': 'prev-region',
  }),
  // PowerPoint's keys
  slides: verbs('command', {
    'Alt+F10': 'selection-pane', F5: 'present', 'Shift+F5': 'present-current', 'Alt+F5': 'presenter-view', 'Ctrl+M': 'new-slide', 'Ctrl+N': 'new-slides',
    PageDown: 'next-slide', PageUp: 'prev-slide', 'Ctrl+Alt+M': 'new-comment', 'Alt+=': 'insert-equation', 'Ctrl+K': 'insert-link',
  }),
  // Excel's keys
  sheet: verbs('command', {
    'Ctrl+B': 'cell-bold', 'Ctrl+I': 'cell-italic', 'Ctrl+U': 'cell-underline',
    'Ctrl+2': 'cell-bold', 'Ctrl+3': 'cell-italic', 'Ctrl+4': 'cell-underline',
    'Ctrl+D': 'fill-down', 'Ctrl+R': 'fill-right', 'Alt+=': 'autosum', 'Ctrl+F': 'find', 'Ctrl+1': 'format-cells',
    'Ctrl+Shift+`': 'format-general', 'Ctrl+Shift+1': 'format-number', 'Ctrl+Shift+5': 'format-percent', 'Ctrl+Shift+6': 'format-scientific',
    'Ctrl+Shift+=': 'insert-cells', 'Ctrl++': 'insert-cells', 'Ctrl+-': 'delete-cells',
    'Ctrl+9': 'hide-rows', 'Ctrl+Shift+9': 'unhide-rows', 'Ctrl+0': 'hide-cols', 'Ctrl+Shift+0': 'unhide-cols',
    'Ctrl+Shift+L': 'filter', 'Ctrl+N': 'new-sheet', 'Shift+F11': 'insert-sheet',
    'Ctrl+Shift+N': 'structure-from-name', 'Shift+F2': 'new-note', 'Ctrl+Alt+M': 'new-comment', 'Ctrl+K': 'insert-link',
    'Ctrl+H': 'replace', 'Shift+F4': 'find-next', 'Ctrl+G': 'go-to', F5: 'go-to', 'Ctrl+E': 'flash-fill', 'Ctrl+Alt+V': 'paste-special',
  }),
  // Word's keys
  document: verbs('command', {
    'Ctrl+L': 'doc-align-left', 'Ctrl+E': 'doc-align-center', 'Ctrl+R': 'doc-align-right', 'Ctrl+J': 'doc-justify',
    'Ctrl+Alt+1': 'style-h1', 'Ctrl+Alt+2': 'style-h2', 'Ctrl+Alt+3': 'style-h3', 'Ctrl+Shift+N': 'style-normal',
    'Ctrl+Enter': 'page-break', 'Ctrl+Shift+Enter': 'col-break', 'Ctrl+1': 'line-single', 'Ctrl+5': 'line-1-5', 'Ctrl+2': 'line-double',
    // (Word's Ctrl+Shift+> and Ctrl+Shift+< too, as many keyboards have no ] key: the . and , keys with
    // Shift, and the key that types < and > beside the left Shift of a German or French keyboard)
    'Ctrl+]': 'font-bigger', 'Ctrl+[': 'font-smaller', 'Ctrl+Shift+.': 'font-bigger', 'Ctrl+Shift+,': 'font-smaller', 'Ctrl+Shift+>': 'font-bigger', 'Ctrl+<': 'font-smaller',
    'Ctrl+Shift+L': 'doc-bullets',
    'Ctrl+F': 'find', 'Ctrl+H': 'replace', 'Ctrl+N': 'new-document', 'Ctrl+Shift+E': 'track-changes', 'Ctrl+Alt+M': 'new-comment', 'Alt+=': 'insert-equation',
    'Ctrl+Alt+F': 'insert-footnote', 'Ctrl+Alt+D': 'insert-endnote', 'Ctrl+K': 'insert-link', 'Ctrl+Shift+F5': 'insert-bookmark',
    'Ctrl+Alt+N': 'view-draft', 'Ctrl+Alt+S': 'view-split',
    'Alt+Shift+ArrowLeft': 'outline-promote', 'Alt+Shift+ArrowRight': 'outline-demote', 'Alt+Shift+ArrowUp': 'outline-up', 'Alt+Shift+ArrowDown': 'outline-down',
    'Alt+Shift+=': 'outline-expand', 'Alt+Shift+-': 'outline-collapse', 'Alt+Shift+A': 'outline-all', 'Alt+Shift+N': 'compound-number', 'Alt+Shift+X': 'mark-entry', 'Alt+Shift+I': 'mark-citation',
    'Alt+Shift+1': 'outline-level-1', 'Alt+Shift+2': 'outline-level-2', 'Alt+Shift+3': 'outline-level-3', 'Alt+Shift+4': 'outline-level-4', 'Alt+Shift+5': 'outline-level-5',
    'Alt+Shift+6': 'outline-level-6', 'Alt+Shift+7': 'outline-level-7', 'Alt+Shift+8': 'outline-level-8', 'Alt+Shift+9': 'outline-level-9',
    'Ctrl+Shift+K': 'doc-small-caps', 'Ctrl+Shift+A': 'doc-all-caps', 'Shift+F3': 'change-case', 'Ctrl+Space': 'clear-char-formatting',
    'Ctrl+Alt+Shift+S': 'styles-pane', 'Ctrl+G': 'doc-go-to', F5: 'doc-go-to', F7: 'spelling-grammar', 'Shift+F7': 'thesaurus', 'Ctrl+Shift+G': 'word-count',
    'Alt+Shift+D': 'insert-date', 'Ctrl+Shift+8': 'show-marks',
  }),
  text: verbs('text', {
    'Ctrl+B': 'bold', 'Ctrl+I': 'italic', 'Ctrl+U': 'underline', 'Ctrl+=': 'sub', 'Ctrl+Shift+=': 'sup', 'Ctrl++': 'sup',
    F9: 'sub', F10: 'sup', 'Ctrl+F': 'formula', 'Ctrl+K': 'link',
  }),
};

// ------------------------------------------------------------------ the person's key map

/** The person's changes: a key bound to a different action, or null for a default key removed. */
export type KeyOverrides = Partial<Record<KeyContext, Record<string, string | null>>>;

const CTX_IDS = CONTEXTS.map((c) => c.id);

/**
 * Whether a key can't be given an action in a place: Esc on the Canvas and in presentations always
 * ends what is under way or clears the selection before any action's key is looked up. (In a
 * document or a spreadsheet it can have one.)
 */
export const keyReserved = (ctx: KeyContext, chord: string): boolean => chord === 'Escape' && ['atom', 'bond', 'space', 'command', 'slides'].includes(ctx);

/** Said of a reserved key. */
export const RESERVED_KEY = 'Esc always cancels a drag, closes a menu or window, or clears the selection, so it can\'t have another action here.';

export class Keymap {
  private maps = {} as Record<KeyContext, Map<string, string>>;
  private changes: KeyOverrides = {};
  private listeners: (() => void)[] = [];

  constructor(overrides: KeyOverrides = {}) {
    this.setOverrides(overrides);
  }

  /**
   * The action a key does in a place, if any. With the key press `e`, a shortcut the person set
   * themselves under the name the key had before (chordBefore) still works, unless they have since
   * set one under its name now.
   */
  lookup(ctx: KeyContext, chord: string, e?: KeyPress): string | undefined {
    const own = this.changes[ctx];
    if (e && own && !(chord in own)) {
      const was = chordBefore(e, chord);
      // (a default written down under that name, bind and resetAction, is the other key's own)
      if (was && own[was] && own[was] !== DEFAULT_KEYS[ctx][was]) return own[was] ?? undefined;
    }
    return this.maps[ctx].get(chord);
  }

  /** The keys that do an action in a place, defaults first. */
  keysFor(ctx: KeyContext, action: string): string[] {
    const out: string[] = [];
    for (const [k, a] of this.maps[ctx]) if (a === action) out.push(k);
    return out;
  }

  /** Every binding in a place. */
  entries(ctx: KeyContext): [string, string][] {
    return [...this.maps[ctx]];
  }

  /**
   * Give a key an action in a place (null takes the key away). Returns the action the key did
   * before, if it was something else, so the window can say that action lost its key. With the key
   * press `e` it was recorded from, the key's default is written down too when a shortcut set under
   * the key's old name would otherwise still come first (lookup).
   */
  bind(ctx: KeyContext, chord: string, action: string | null, e?: KeyPress): string | undefined {
    if (keyReserved(ctx, chord)) return undefined;
    const before = this.lookup(ctx, chord, e);
    const def = DEFAULT_KEYS[ctx][chord];
    const ch = (this.changes[ctx] ??= {});
    const was = e ? chordBefore(e, chord) : null;
    if ((action ?? undefined) === def && !(e ? was && ch[was] : underOldName(ch, chord, DEFAULT_KEYS[ctx]))) delete ch[chord];
    else ch[chord] = action;
    if (!Object.keys(ch).length) delete this.changes[ctx];
    this.rebuild(ctx);
    this.emit();
    return before !== undefined && before !== action ? before : undefined;
  }

  /** Whether a key in a place is as ChemDraw has it. */
  isDefault(ctx: KeyContext, chord: string): boolean {
    const ch = this.changes[ctx];
    return !ch || !(chord in ch) || (ch[chord] ?? undefined) === DEFAULT_KEYS[ctx][chord];
  }

  /** Whether an action's keys are as ChemDraw has them. */
  actionIsDefault(ctx: KeyContext, action: string): boolean {
    const ch = this.changes[ctx];
    if (!ch) return true;
    for (const [k, a] of Object.entries(ch)) if (a !== DEFAULT_KEYS[ctx][k] && (a === action || DEFAULT_KEYS[ctx][k] === action)) return false;
    return true;
  }

  /** Put one action's keys back to ChemDraw's. */
  resetAction(ctx: KeyContext, action: string): void {
    const ch = this.changes[ctx];
    if (!ch) return;
    const back = Object.entries(ch).filter(([k, a]) => a !== DEFAULT_KEYS[ctx][k] && (a === action || DEFAULT_KEYS[ctx][k] === action)).map(([k]) => k);
    // (all of them out first: one that goes too keeps nothing under its old name)
    for (const k of back) delete ch[k];
    // (each one given back can be another's old name, so until none is; bounded: each round gives back one at least)
    for (let again = true; again;) {
      const ends = endsOf(ch);
      again = false;
      // (a shortcut kept under the name such a key had before would do its work again on a German or French
      // keyboard, as in bind: the default is written down, or that there is none)
      for (const k of back) if (!Object.hasOwn(ch, k) && underOldName(ch, k, DEFAULT_KEYS[ctx], ends)) { ch[k] = DEFAULT_KEYS[ctx][k] ?? null; again = true; }
    }
    if (!Object.keys(ch).length) delete this.changes[ctx];
    this.rebuild(ctx);
    this.emit();
  }

  /** Back to ChemDraw's keys everywhere. */
  resetAll(): void {
    this.setOverrides({});
  }

  /** The person's changes, ready to save. */
  overrides(): KeyOverrides {
    return JSON.parse(JSON.stringify(this.changes));
  }

  /** Load saved changes. Anything that doesn't make sense is skipped, never fatal. */
  setOverrides(o: KeyOverrides): void {
    this.changes = {};
    for (const ctx of CTX_IDS) {
      const src = o?.[ctx];
      if (!src || typeof src !== 'object') continue;
      const ch: Record<string, string | null> = {};
      const given = Object.entries(src).filter(([k]) => k && !keyReserved(ctx, k));
      for (const [k, v] of given) if (typeof v === 'string' && validAction(ctx, v)) ch[k] = v;
      // (that a key does nothing says something only of one that has a default, or an old name that is in use)
      const ends = endsOf(ch);
      for (const [k, v] of given) if (v === null && (Object.hasOwn(DEFAULT_KEYS[ctx], k) || underOldName(ch, k, DEFAULT_KEYS[ctx], ends))) ch[k] = null;
      if (Object.keys(ch).length) this.changes[ctx] = ch;
    }
    for (const ctx of CTX_IDS) this.rebuild(ctx);
    this.emit();
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private rebuild(ctx: KeyContext): void {
    const m = new Map(Object.entries(DEFAULT_KEYS[ctx]));
    for (const [k, v] of Object.entries(this.changes[ctx] ?? {})) {
      if (v === null) m.delete(k);
      else m.set(k, v);
    }
    this.maps[ctx] = m;
  }

  private emit(): void {
    for (const f of this.listeners) f();
  }
}

/** The app's key map. */
export const keymap = new Keymap();
