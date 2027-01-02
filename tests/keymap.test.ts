// The key map: how key presses are named, ChemDraw's default keys, and the person's changes
// (which are saved, so they must survive bad input).

import { parseNewmanPrefs } from '../src/design/newman-prefs';
import { parseChairPrefs } from '../src/chem/chair-prefs';
import { DEFAULT_VIEW3D_PREFS } from '../src/ui/view3d-prefs';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { defaultToolboxes } from '../src/ui/toolboxes';
import { DEFAULT_SCHEME_PREFS } from '../src/chem/scheme-layout';
import { parseAnalysisPrefs } from '../src/chem/analysis-prefs';
import { describe, it, expect } from 'vitest';
import {
  chordOf, displayChord, parseAction, Keymap, DEFAULT_KEYS, CONTEXTS, validAction, actionName, actionsFor,
  registerToolNames, KeyPress, setLayout } from '../src/editor/keymap';
import { parseSettings, settingsText, DEFAULT_SETTINGS } from '../src/settings';
import { stepUiScale } from '../src/ui/ui-scale';

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, ...more });

describe('naming key presses', () => {
  it('names plain characters by themselves, case and all', () => {
    expect(chordOf(press('f'))).toBe('f');
    expect(chordOf(press('-', { code: 'NumpadSubtract' }))).toBe('-');
    expect(chordOf(press('+', { code: 'NumpadAdd' }))).toBe('+');
    expect(chordOf(press('−'))).toBe('-');
    expect(chordOf(press('F', { shiftKey: true }))).toBe('F');
    expect(chordOf(press("'"))).toBe("'");
    expect(chordOf(press('+', { shiftKey: true }))).toBe('+');
    expect(chordOf(press('1'))).toBe('1');
  });

  it('names other keys, writing Shift out', () => {
    expect(chordOf(press('Enter'))).toBe('Enter');
    expect(chordOf(press(' '))).toBe('Space');
    expect(chordOf(press('Tab', { shiftKey: true }))).toBe('Shift+Tab');
    expect(chordOf(press('ArrowLeft', { shiftKey: true }))).toBe('Shift+ArrowLeft');
    expect(chordOf(press('F5'))).toBe('F5');
    expect(chordOf(press('Esc'))).toBe('Escape');
  });

  it('puts Ctrl, Alt and Shift first and reads letters from the physical key', () => {
    expect(chordOf(press('K', { code: 'KeyK', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+K');
    expect(chordOf(press('c', { code: 'KeyC', ctrlKey: true, altKey: true }))).toBe('Ctrl+Alt+C');
    // Alt+K types ˚ on a Mac; the key is still K
    expect(chordOf(press('˚', { code: 'KeyK', altKey: true }))).toBe('Alt+K');
    expect(chordOf(press('ArrowUp', { code: 'ArrowUp', altKey: true }))).toBe('Alt+ArrowUp');
    expect(chordOf(press('=', { code: 'Equal', ctrlKey: true }))).toBe('Ctrl+=');
    expect(chordOf(press('+', { code: 'Equal', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+=');
    expect(chordOf(press('+', { code: 'NumpadAdd', ctrlKey: true }))).toBe('Ctrl++');
    expect(chordOf(press('0', { code: 'Digit0', ctrlKey: true }))).toBe('Ctrl+0');
  });

  it('counts Cmd on a Mac as Ctrl', () => {
    expect(chordOf(press('s', { code: 'KeyS', metaKey: true }))).toBe('Ctrl+S');
  });

  it('treats AltGr characters as plain characters', () => {
    const altGr = (k: string) => k === 'AltGraph';
    expect(chordOf(press('@', { code: 'KeyQ', ctrlKey: true, altKey: true, getModifierState: altGr }))).toBe('@');
  });

  it('reads Ctrl+Alt on Windows (reported as AltGr) as a shortcut when the key gives its own digit or letter', () => {
    const altGr = (k: string) => k === 'AltGraph';
    expect(chordOf(press('0', { code: 'Digit0', ctrlKey: true, altKey: true, getModifierState: altGr }))).toBe('Ctrl+Alt+0');
    expect(chordOf(press('m', { code: 'KeyM', ctrlKey: true, altKey: true, getModifierState: altGr }))).toBe('Ctrl+Alt+M');
    // German AltGr+0 is }: still typing
    expect(chordOf(press('}', { code: 'Digit0', ctrlKey: true, altKey: true, getModifierState: altGr }))).toBe('}');
  });

  // The layouts below are the standard Windows ones (Microsoft's keyboard layout charts): what each key types on its own.
  const ctrl = (key: string, code: string, more: Partial<KeyPress> = {}) => chordOf(press(key, { code, ctrlKey: true, ...more }));
  it('reads the punctuation a key types on German, French and other keyboards', () => {
    const does = (chord: string | null, ctx: 'command' | 'sheet' | 'text' = 'command') => DEFAULT_KEYS[ctx][chord ?? '']?.replace(/^(command|text) /, '');
    // German (and Swiss, Italian, Spanish): - on the US / key, + on the US ] key
    expect(ctrl('-', 'Slash')).toBe('Ctrl+-');
    expect(ctrl('+', 'BracketRight')).toBe('Ctrl++');
    expect(does(ctrl('-', 'Slash'))).toBe('zoom-out');
    expect(does(ctrl('-', 'Slash'), 'sheet')).toBe('delete-cells');
    expect(does(ctrl('+', 'BracketRight'))).toBe('zoom-in');
    expect(does(ctrl('+', 'BracketRight'), 'text')).toBe('sup');
    expect(ctrl('-', 'Slash', { ctrlKey: false, metaKey: true })).toBe('Ctrl+-');
    // French: - on the 6 key, a comma on the US M key
    expect(ctrl('-', 'Digit6')).toBe('Ctrl+-');
    expect(does(ctrl(',', 'KeyM'))).toBe('preferences');
    expect(ctrl('=', 'Equal')).toBe('Ctrl+=');
    // Swedish: + on the US - key; Turkish Q: - on the US = key; Belgian: = on the US / key
    expect(ctrl('+', 'Minus')).toBe('Ctrl++');
    expect(ctrl('-', 'Equal')).toBe('Ctrl+-');
    expect(ctrl('=', 'Slash')).toBe('Ctrl+=');
    // Dvorak: / [ ] on other keys, and a comma on the US W key (which closed the tab)
    expect(ctrl('/', 'BracketLeft')).toBe('Ctrl+/');
    expect(ctrl('[', 'Minus')).toBe('Ctrl+[');
    expect(ctrl(',', 'KeyW')).toBe('Ctrl+,');
  });

  it('on a layout for another alphabet, a letter or digit key keeps its US letter or digit', () => {
    const table = (letters: string) => new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((l, i) => [`Key${l}`, letters[i]] as const));
    const presses = () => {
      // Hebrew types / on Q, Bulgarian (BDS) a comma on Q, Thai Kedmanee - on 3
      expect(ctrl('/', 'KeyQ')).toBe('Ctrl+Q');
      expect(ctrl(',', 'KeyQ')).toBe('Ctrl+Q');
      expect(ctrl('-', 'Digit3')).toBe('Ctrl+3');
      expect(DEFAULT_KEYS.sheet[ctrl('-', 'Digit3')!]).toBe('command cell-italic');
      // French and Dvorak, as before
      expect(ctrl(',', 'KeyM')).toBe('Ctrl+,');
      expect(ctrl(',', 'KeyW')).toBe('Ctrl+,');
      expect(ctrl('-', 'Digit6')).toBe('Ctrl+-');
    };
    try {
      // the browser doesn't say which layout it is; it gives another installed one (US); it gives this one (Hebrew)
      presses();
      setLayout(table('abcdefghijklmnopqrstuvwxyz'));
      presses();
      setLayout(table('שנבגקכעיןחלךצמםפ/רדאוה\'סטז'));
      presses();
      // one for Latin letters with a comma on G (BÉPO): the comma counts
      expect(ctrl(',', 'KeyG')).toBe('Ctrl+G');
      setLayout(new Map([...table('abcdefghijklmnopqrstuvwxyz'), ['KeyG', ',']]));
      expect(ctrl(',', 'KeyG')).toBe('Ctrl+,');
    } finally { setLayout(null); }
  });

  it('a shortcut the person set under the key\'s old name still works, until they set one under the new', () => {
    const minus = press('-', { code: 'Slash', ctrlKey: true });
    const plus = press('+', { code: 'BracketRight', ctrlKey: true });
    const km = new Keymap({ command: { 'Ctrl+/': 'command save' }, document: { 'Ctrl+]': 'command word-count' } });
    expect(km.lookup('command', chordOf(minus)!, minus)).toBe('command save');
    expect(km.lookup('document', chordOf(plus)!, plus)).toBe('command word-count');
    // (other places keep the key's own command, and so does a US keyboard)
    expect(km.lookup('sheet', chordOf(minus)!, minus)).toBe('command delete-cells');
    expect(km.lookup('command', 'Ctrl+-', press('-', { code: 'Minus', ctrlKey: true }))).toBe('command zoom-out');
    km.bind('command', 'Ctrl+-', 'command print');
    expect(km.lookup('command', chordOf(minus)!, minus)).toBe('command print');
    // the French comma key was Ctrl+M: M is on another key there, and keeps its shortcut to itself
    const french = new Keymap({ command: { 'Ctrl+M': 'command save' } });
    const comma = press(',', { code: 'KeyM', ctrlKey: true });
    expect(french.lookup('command', chordOf(comma)!, comma)).toBe('command preferences');
  });

  it('recording a key for its default command wins over a shortcut set under the key\'s old name', () => {
    const minus = press('-', { code: 'Slash', ctrlKey: true });
    const km = new Keymap({ command: { 'Ctrl+/': 'command save' } });
    // (told that Save lost the key)
    expect(km.bind('command', 'Ctrl+-', 'command zoom-out', minus)).toBe('command save');
    expect(km.lookup('command', 'Ctrl+-', minus)).toBe('command zoom-out');
    // kept in the settings file; the key still shows as its default
    const again = new Keymap(km.overrides());
    expect(again.lookup('command', 'Ctrl+-', minus)).toBe('command zoom-out');
    expect(again.isDefault('command', 'Ctrl+-')).toBe(true);
    expect(again.actionIsDefault('command', 'command zoom-out')).toBe(true);
    // Save's own shortcut stays on the key named / (the number pad's)
    expect(again.lookup('command', 'Ctrl+/', press('/', { code: 'NumpadDivide', ctrlKey: true }))).toBe('command save');
    // with no such shortcut, a default is not written down
    const plain = new Keymap({ command: { 'Ctrl+-': 'command print' } });
    plain.bind('command', 'Ctrl+-', 'command zoom-out', minus);
    expect(plain.overrides()).toEqual({});
  });

  it('on a right-to-left layout the bracket keys, which sit swapped, keep their US places', () => {
    // Israeli standard SI-1452: ] left of [ (X Keyboard Configuration Database, freedesktop.org,
    // symbols/il, keys AD11 and AD12); Japanese (symbols/jp): [ on AD12, the US ] key
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => [`Key${l}`, l.toLowerCase()] as const);
    try {
      // Chrome gives the map of the next layout that has Latin letters (US here)
      setLayout(new Map([...letters, ['BracketLeft', '['], ['BracketRight', ']']]));
      expect(ctrl(']', 'BracketLeft')).toBe('Ctrl+[');
      expect(ctrl('[', 'BracketRight')).toBe('Ctrl+]');
      // US
      expect(ctrl('[', 'BracketLeft')).toBe('Ctrl+[');
      expect(ctrl(']', 'BracketRight')).toBe('Ctrl+]');
      // the map of the Hebrew layout itself
      setLayout(new Map([['KeyA', 'ש'], ['BracketLeft', ']'], ['BracketRight', '[']]));
      expect(ctrl(']', 'BracketLeft')).toBe('Ctrl+[');
      setLayout(new Map([...letters, ['BracketLeft', '@'], ['BracketRight', '['], ['Backslash', ']']]));
      expect(ctrl('[', 'BracketRight')).toBe('Ctrl+[');
      expect(ctrl(']', 'Backslash')).toBe('Ctrl+]');
    } finally { setLayout(null); }
    expect(ctrl('[', 'BracketLeft')).toBe('Ctrl+[');
    expect(ctrl(']', 'BracketRight')).toBe('Ctrl+]');
  });

  it('text in a document grows and shrinks from every keyboard', () => {
    const does = (chord: string | null) => DEFAULT_KEYS.document[chord ?? '']?.replace('command ', '');
    // US: Shift with . and ,; German: the same keys, and the < > key beside Shift
    expect(does(ctrl('>', 'Period', { shiftKey: true }))).toBe('font-bigger');
    expect(does(ctrl('<', 'Comma', { shiftKey: true }))).toBe('font-smaller');
    expect(does(ctrl(':', 'Period', { shiftKey: true }))).toBe('font-bigger');
    expect(does(ctrl(';', 'Comma', { shiftKey: true }))).toBe('font-smaller');
    expect(does(ctrl('>', 'IntlBackslash', { shiftKey: true }))).toBe('font-bigger');
    expect(does(ctrl('<', 'IntlBackslash'))).toBe('font-smaller');
    expect(does(ctrl(']', 'BracketRight'))).toBe('font-bigger');
  });

  it('still reads the physical key where the typed mark would mislead', () => {
    // French and Czech digit keys type letters and marks: they are the digits' shortcuts
    expect(ctrl('à', 'Digit0')).toBe('Ctrl+0');
    expect(ctrl('&', 'Digit1')).toBe('Ctrl+1');
    expect(ctrl('+', 'Digit1')).toBe('Ctrl+1');
    // the number pad's decimal key types a comma in German: not Ctrl+, (Settings)
    expect(ctrl(',', 'NumpadDecimal')).toBe('Ctrl+.');
    // Option+5 types [ on a German Mac
    expect(chordOf(press('[', { code: 'Digit5', altKey: true }))).toBe('Alt+5');
    expect(chordOf(press('–', { code: 'Slash', altKey: true }))).toBe('Alt+/');
    // with Shift the physical key is read, as before
    expect(ctrl('*', 'BracketRight', { shiftKey: true })).toBe('Ctrl+Shift+]');
    expect(ctrl('=', 'Digit0', { shiftKey: true })).toBe('Ctrl+Shift+0');
    expect(ctrl('_', 'Slash', { shiftKey: true })).toBe('Ctrl+Shift+/');
    expect(ctrl('+', 'Equal', { shiftKey: true })).toBe('Ctrl+Shift+=');
  });

  it('names every US punctuation key with Ctrl and Alt as before', () => {
    const us: [string, string, string][] = [
      ['Equal', '=', '+'], ['Minus', '-', '_'], ['BracketLeft', '[', '{'], ['BracketRight', ']', '}'], ['Semicolon', ';', ':'], ['Quote', "'", '"'],
      ['Comma', ',', '<'], ['Period', '.', '>'], ['Slash', '/', '?'], ['Backslash', '\\', '|'], ['Backquote', '`', '~'],
    ];
    for (const [code, plain, shifted] of us) {
      expect(ctrl(plain, code)).toBe(`Ctrl+${plain}`);
      expect(ctrl(shifted, code, { shiftKey: true })).toBe(`Ctrl+Shift+${plain}`);
      expect(chordOf(press(plain, { code, altKey: true }))).toBe(`Alt+${plain}`);
      expect(ctrl(shifted, code, { altKey: true, shiftKey: true })).toBe(`Ctrl+Alt+Shift+${plain}`);
    }
    [...')!@#$%^&*('].forEach((c, d) => {
      expect(ctrl(String(d), `Digit${d}`)).toBe(`Ctrl+${d}`);
      expect(ctrl(c, `Digit${d}`, { shiftKey: true })).toBe(`Ctrl+Shift+${d}`);
    });
  });

  it('ignores a modifier pressed on its own', () => {
    expect(chordOf(press('Shift', { shiftKey: true }))).toBeNull();
    expect(chordOf(press('Control', { ctrlKey: true }))).toBeNull();
  });

  it('shows keys the way people read them', () => {
    expect(displayChord('F')).toBe('Shift+F');
    expect(displayChord('f')).toBe('f');
    expect(displayChord('+')).toBe('+');
    expect(displayChord('Ctrl++')).toBe('Ctrl++');
    expect(displayChord('Alt+ArrowUp')).toBe('Alt+↑');
    expect(displayChord('Ctrl+S', true)).toBe('⌘+S');
    expect(displayChord('Ctrl+Alt+C', true)).toBe('⌘+⌥+C');
  });

  it('splits an action into its verb and argument', () => {
    expect(parseAction('label CO2Me')).toEqual({ verb: 'label', arg: 'CO2Me' });
    expect(parseAction('command zoom-in')).toEqual({ verb: 'command', arg: 'zoom-in' });
  });
});

describe("ChemDraw's default keys", () => {
  registerToolNames({ select: 'Select', 'bond-single': 'Single bond', chain: 'Chain', text: 'Text', arrow: 'Reaction arrow',
    'ring-benzene': 'Benzene', 'ring-cp': 'Cyclopentadiene', 'bracket-square': 'Square brackets', 'bond-wedge': 'Wedge',
    'bond-hashWedge': 'Hashed wedge', 'bond-double': 'Double bond', 'ring-3': 'Cyclopropane', 'ring-4': 'Cyclobutane',
    'ring-5': 'Cyclopentane', 'ring-6': 'Cyclohexane', 'ring-7': 'Cycloheptane', 'ring-8': 'Cyclooctane' });

  it('are all actions that make sense where they are', () => {
    for (const { id } of CONTEXTS) {
      for (const [key, action] of Object.entries(DEFAULT_KEYS[id])) {
        expect(validAction(id, action), `${id} ${key} → ${action}`).toBe(true);
      }
    }
  });

  it('give every action a readable name', () => {
    for (const { id } of CONTEXTS) {
      for (const action of new Set(Object.values(DEFAULT_KEYS[id]))) expect(actionName(action), action).not.toBe(action);
    }
    expect(actionName('label OTBS')).toBe('Label OTBS');
    expect(actionName('tool chain')).toBe('Chain tool');
  });

  it('match what ChemDraw does with k, K, 1, 0 and Ctrl+arrows', () => {
    const km = new Keymap();
    expect(km.lookup('atom', 'k')).toBe('atom sulfonyl');
    expect(km.lookup('atom', 'K')).toBe('atom tbu');
    expect(km.lookup('atom', '1')).toBe('atom bond');
    expect(km.lookup('atom', '0')).toBe('atom ring-bond');
    expect(km.lookup('bond', '9')).toBe('fuse chair');
    expect(km.lookup('command', 'Ctrl+ArrowRight')).toBe('command reaction-right');
    expect(km.lookup('command', 'Ctrl+Shift+K')).toBe('command smart-clean');
  });

  it('list every action that could have a key', () => {
    expect(actionsFor('atom')).toContain('atom sulfonyl');
    expect(actionsFor('bond')).toContain('fuse chair-2');
    expect(actionsFor('command')).toContain('command hotkeys');
    expect(actionsFor('space')).toContain('tool chain');
  });
});

describe("the person's key map", () => {
  it('gives a key a new action and says what it did before', () => {
    const km = new Keymap();
    expect(km.bind('atom', 'q', 'atom bond')).toBe('label O');
    expect(km.lookup('atom', 'q')).toBe('atom bond');
    expect(km.keysFor('atom', 'atom bond')).toEqual(['1', 'q']);
    expect(km.isDefault('atom', 'q')).toBe(false);
    expect(km.actionIsDefault('atom', 'atom bond')).toBe(false);
    expect(km.actionIsDefault('atom', 'label O')).toBe(false);
    expect(km.overrides()).toEqual({ atom: { q: 'atom bond' } });
  });

  it("forgets a change that puts ChemDraw's key back", () => {
    const km = new Keymap();
    km.bind('atom', 'q', 'atom bond');
    km.bind('atom', 'q', 'label O');
    expect(km.overrides()).toEqual({});
    expect(km.isDefault('atom', 'q')).toBe(true);
  });

  it('takes a key away, and adds keys of its own', () => {
    const km = new Keymap();
    km.bind('atom', '1', null);
    expect(km.lookup('atom', '1')).toBeUndefined();
    expect(km.overrides()).toEqual({ atom: { '1': null } });
    km.bind('atom', 'Ctrl+Alt+T', 'label OTBS');
    expect(km.lookup('atom', 'Ctrl+Alt+T')).toBe('label OTBS');
    // taking away a key that was the person's own leaves nothing behind
    km.bind('atom', 'Ctrl+Alt+T', null);
    expect(km.overrides()).toEqual({ atom: { '1': null } });
  });

  it("puts one action's keys back", () => {
    const km = new Keymap();
    km.bind('atom', '1', null);
    km.bind('atom', 'q', 'atom bond');
    km.bind('atom', 'g', 'label TBS');
    km.resetAction('atom', 'atom bond');
    expect(km.lookup('atom', '1')).toBe('atom bond');
    expect(km.lookup('atom', 'q')).toBe('label O');
    expect(km.lookup('atom', 'g')).toBe('label TBS');
    km.resetAll();
    expect(km.overrides()).toEqual({});
    expect(km.lookup('atom', 'g')).toBe('atom select');
  });

  it('keeps keys in their own place', () => {
    const km = new Keymap();
    km.bind('bond', '1', 'bond triple');
    expect(km.lookup('atom', '1')).toBe('atom bond');
    expect(km.lookup('bond', '1')).toBe('bond triple');
  });

  it('skips saved changes that make no sense', () => {
    const km = new Keymap({
      atom: { q: 'atom bond', z: 'atom no-such-thing', '': 'label X', w: 42 as unknown as string, 'Ctrl+Q': null },
      bond: { y: 'label O' },
      command: { 'Ctrl+M': 'command zoom-in' },
      nowhere: { a: 'atom bond' },
    } as never);
    expect(km.overrides()).toEqual({ atom: { q: 'atom bond' }, command: { 'Ctrl+M': 'command zoom-in' } });
    expect(new Keymap(null as never).overrides()).toEqual({});
    expect(new Keymap({ atom: 'oops' } as never).overrides()).toEqual({});
  });

  it('tells listeners about changes', () => {
    const km = new Keymap();
    let n = 0;
    km.onChange(() => n++);
    km.bind('atom', 'q', 'atom bond');
    km.resetAll();
    expect(n).toBe(2);
  });
});

describe('the settings file', () => {
  it('starts from the defaults', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('[1,2]')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps what it understands and ignores the rest', () => {
    const s = parseSettings(JSON.stringify({ hotkeys: { atom: { q: 'atom bond' } }, fixedLength: false, keepHotspotOnBond: 'yes', extra: 1 }));
    expect(s).toEqual({ ...DEFAULT_SETTINGS, hotkeys: { atom: { q: 'atom bond' } }, fixedLength: false });
    expect(parseSettings(JSON.stringify({ hotkeys: [1, 2] })).hotkeys).toEqual({});
  });

  it('keeps the developer tools hidden unless they were switched on', () => {
    expect(DEFAULT_SETTINGS.devTools).toBe(false);
    expect(parseSettings(JSON.stringify({ devTools: true })).devTools).toBe(true);
    expect(parseSettings(JSON.stringify({ devTools: 'yes' })).devTools).toBe(false);
  });

  it('keeps typing replacements and dictionary words only when they make sense', () => {
    const s = parseSettings(JSON.stringify({ replacements: [['a', 'b'], ['', 'x'], [1, 2], 'no'], dictionary: ['word', 3, '  '] }));
    expect(s.replacements).toEqual([['a', 'b']]);
    expect(s.dictionary).toEqual(['word']);
    expect(parseSettings(null).replacements.length).toBeGreaterThan(5);
  });

  it('reads back what it writes', () => {
    const s = {
      hotkeys: { command: { 'Ctrl+M': 'command zoom-in' } }, keepHotspotOnBond: false, stickyHotspot: true, fixedLength: true, fixedAngles: false, snapAngleStep: 10 as const, devTools: true, showRoles: false, showAllRoles: true,
      chemTyping: false, autoChemRules: { formula: true, solvent: true, nucleus: false }, stereoItalic: false, boldNumbers: true, autoLinks: false, linkCtrlClick: false, spellCheck: true, chemCheck: false, chemCheckRules: { formula: true, solvent: false, nucleus: true, unit: true, range: true }, exportDpi: 600 as const, exportBackground: 'white' as const, replacements: [['oC', '°C'], ['rxn', 'reaction']] as [string, string][], dictionary: ['Fooxane'],
      modeColours: { style: 'off' as const, drawing: '#3366cc', slides: '#00aa00', sheet: '#1e8a50', document: '#2647a8', design: '#7b3fbf', si: '#aa3366' },
      nicknames: { Qq: 'CC' }, templates: [], splitWidth: 0.6, slidePaneWidth: 300, notesHeight: 150, slideNotes: false, scrollBars: false, titleBar: 'system' as const, ribbonCollapsed: true, ribbonAutoFold: true, tabsInMenu: false, menusInFile: false, uiScale: 1.25, page: { w: 523, h: 770, grow: false, name: 'a4', across: 2, down: 3 }, welcomed: true, welcomeOff: true, textBar: 'floating' as const, groupTips: false, toolTips: false, toolCells: 'both' as const, canvasRibbon: 'simple' as const, touchMode: 'on' as const, penInk: true, inkLooks: { pen: { color: '#e53935', width: 3, transparency: 0.25 }, highlighter: { color: '#8bc34a', width: 20, transparency: 0.4 } }, inkSnap: true, citeStyle: 'rsc', citeOptions: { lastAuthor: 'none', etAlOver: 5 }, methylStyle: 'Me' as const, axialStyle: 'PM' as const, stereoParens: false, stereoSize: 100, nudge: { small: 0.5, large: 20, pages: true }, wheel: 'zoom-all' as const, circledCharges: true, chargesClear: true, chargesOutside: true, bondRoom: false, piTilt: false, ionCharges: true, saltGroups: true, pasteGroups: 'keep' as const, pasteLabels: { drawing: true, slides: false, design: true, document: false, sheet: true }, pasteLabelsAllSlides: true, warningTypes: { 'structure.inside-ring': { list: false, review: false } }, groupClick: 'item' as const, groupOutline: false, rerouteArrows: false, arrowProducts: false, arrowFromMinus: true, ringArrows: 'outside' as const, resonanceTips: true, arrowStartGap: 1.5, arrowEndGap: null, superscriptR: false, superscriptRText: true, unflaggedWedges: 'absolute' as const, alkylLook: 'raised' as const, warnLook: 'corners' as const, bondEnds: 0.5, mapLook: 'custom' as const, mapBox: { fill: '', pattern: 'cross' as const, patternColor: '#112233', border: '#445566', borderWidth: 1.2, text: '#778899', bold: true, shadow: true, rounded: false }, depthShade: { on: true, near: '#000000', far: '#aaaaaa', curve: 'eased' as const, thin: true, thinTo: 0.5 }, linkLook: 'keep' as const, slideTemplate: 'harbor', slideThemes: [{ id: 'mine-1', name: 'Group', group: 'Mine' as const, background: '#fafafa', titleFont: 'Inter', bodyFont: 'Lato', titleColor: '#112233', textColor: '#223344', footerColor: '#778899', accent: '#aa0000', accent2: '#00aa00', decor: 'frame' as const, titleBold: false, titleSlide: { background: '#000000', titleColor: '#ffffff', textColor: '#eeeeee' } }], askWholeDrawing: false,
      palettes: [{ name: 'Group colours', colors: ['#1f5fbf', '#e69f00'] }],
      toolboxes: { ...defaultToolboxes(), locked: false, custom: ['tool:chain', 'cmd:clean-up'] },
      ribbons: { slides: { tabs: ['insert', 'home'], hiddenGroups: ['g:clipboard'], own: { abc: { title: 'Mine', items: ['cmd:clean-up'] } } } },
      quickBar: ['save', 'undo', 'print'],
      myStyles: [], modeStyles: { document: 'RSC' }, darkPage: true, darkPalette: 'Slate', darkPalettes: [], guides: { slides: false, design: true }, orient: { navigator: false, navCorner: 'tl' as const, navSize: 'large' as const, navHideAll: true, edgeArrows: false, arrowsTo: 'everything' as const, dotGrid: true, gridSpacing: 'fine' as const, gridStrength: 'strong' as const, tint: true, tintStrength: 'faint' as const, goButtons: false, slideScroll: true }, pageLook: { grid: false, edges: true, lineWidth: 2, lineStyle: 'dotted' as const, lineColour: '#336699', lineOpacity: 0.8, emptyShade: 'strong' as const, outsideShade: 'off' as const, ghost: false, wallStyle: 'line' as const, pasteAtWall: 'wrap' as const, wallWidth: 3, hatchSpacing: 5, hatchLength: 8, hatchWidth: 0.75, hatchAngle: 135, hatchCorner: 'mirror' as const }, highlightLooks: [{ name: 'Mine', colour: '#abcdef', style: { glow: true } }], formatFavorites: [{ name: 'Key box', look: { shape: { filled: true, fillColor: '#ffd966', shadow: true } } }], docPins: ['style', 'hf'], docRuler: true, docCropMarks: true, docWhiteSpace: false, siPreview: { dim: false, link: 'bracket' as const, custom: 'fill' as const, whiteSpace: false, ruler: true, importNotice: false }, sheetFormulaBar: false, slideRuler: false, slidePanes: { warnings: true, analysis: false }, slideGrid: false, rulerUnits: 'in', rulerFrom: 'centre', updateCheck: false, updateChannel: 'stable', pubchemNames: false, convertChemDraw: true, officeStructures: { docx: 'chemdraw' as const, pptx: 'pictures' as const, xlsx: 'chemdraw' as const }, pictureDrawing: false, matchStructure: false, fileTypesOffered: true, wordObjectsOffered: true, reviewName: 'Robin O.', skipVersion: '0.1.80', recentFiles: ['C:\\Work\\a.cdxml'], recentSymbols: ['°', 'Å', '⇌'], quickParts: [{ name: 'Lab address', runs: [{ text: 'Example', bold: true }], paras: [{ align: 'center' as const }] }], docDesign: { theme: 'Report', spacing: 'Open' },
      scheme: { ...DEFAULT_SCHEME_PREFS, structGap: 14, textAlign: 'left', fit: false },
      analysis: { ...parseAnalysisPrefs(null), units: { temp: '°F' as const, pressure: 'mmHg' as const }, autoPubchem: true },
      focal: { look: 'mass' as const, dflt: 'ring' as const, distribute: 'focal' as const, align: 'box' as const, tipShown: true },
      newman: { ...parseNewmanPrefs(null), kind: 'sawhorse' as const, chart: { ...parseNewmanPrefs(null).chart, unit: 'kJ/mol' as const } },
      view3d: { ...DEFAULT_VIEW3D_PREFS, style: 'wire' as const, hydrogens: 'polar' as const, labels: 'none' as const, background: 'black' as const, carbon: '#336699', mark: false, follow: false, conformers: true, compact: true, docked: true, w: 512, h: 220 },
      chairs: { ...parseChairPrefs(null), open: true, celsius: -80, solvent: 'Protic', own: { 'a:CH3': 1.8 } },
      keep: { ...DEFAULT_KEEP, autoSave: true, recoveryMinutes: 5, changedOnDisk: 'reload' as const, lockFiles: false },
      ai: { provider: 'anthropic' as const, model: 'claude-sonnet-5-5', base: '', localOnly: true, assistant: true },
      live: { on: true, allowed: ['Claude Code'] },
      rgroupColumns: [{ kind: 'custom' as const, name: 'ee (%)', on: true }, { kind: 'mw' as const, on: true }, { kind: 'formula' as const, on: false }, { kind: 'exact' as const, on: true }],
      straightenLinear: false,
      donorStereo: 'free' as const,
      cursorAids: { angle: false, length: true, hints: false, units: 'mm' as const, look: 'solid' as const },
      haptoDelocalized: false,
      electronMethod: 'ionic' as const,
      webLook: 2 as const,
      toolboxScale: 85,
      kbColumns: { pka: { order: ['name', 'pic', 'pka'], widths: { refs: 240 } } },
      appTheme: 'dark' as const, density: 'large' as const, shadows: 'strong' as const, iconLook: 'kind' as const, iconSet: 'classic' as const, shapeInk: 'accent' as const, oneColumnTools: true, startView: false, enterFinishesText: true, offerFigures: false, templatesOnNew: { document: false, sheet: true, slides: false }, sheetTemplateUnits: 'cell' as const, sheetSmilesStructures: false, csvSeparator: 'semicolon' as const, sheetEnter: 'right' as const, lastVersion: '0.1.90', updatedFrom: '0.1.80',
    };
    const text = settingsText(s);
    expect(text).toContain('"app": "Chem Illustrator"');
    expect(parseSettings(text)).toEqual(s);
  });
});

describe('drop-down lists for typed boxes', () => {
  it('lists every choice until typing starts, then what matches first', async () => {
    const { comboChoices } = await import('../src/ui/combo');
    const sizes = ['8', '10', '11', '12', '110'];
    expect(comboChoices(sizes, '11', false)).toEqual(sizes);
    expect(comboChoices(sizes, '11', true)).toEqual(['11', '110']);
    expect(comboChoices(['Arial', 'Times New Roman', 'Georgia'], 'new', true)).toEqual(['Times New Roman']);
    expect(comboChoices(sizes, 'zz', true)).toEqual(sizes);
  });
});

describe('interface size', () => {
  it('keeps a saved size to the sizes the window can use', () => {
    expect(parseSettings(JSON.stringify({ uiScale: 1.25 })).uiScale).toBe(1.25);
    expect(parseSettings(JSON.stringify({ uiScale: 9 })).uiScale).toBe(2);
    expect(parseSettings(JSON.stringify({ uiScale: 'big' })).uiScale).toBe(1);
    expect(parseSettings('{}').uiScale).toBe(1);
  });
  it('steps up and down the list of sizes', () => {
    expect(stepUiScale(1, 1)).toBe(1.1);
    expect(stepUiScale(1, -1)).toBe(0.9);
    expect(stepUiScale(1.2, 1)).toBe(1.25);
    expect(stepUiScale(1.5, 1)).toBe(1.5);
    expect(stepUiScale(0.8, -1)).toBe(0.8);
  });
});
