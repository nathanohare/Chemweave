// @vitest-environment jsdom
//
// The file's own keys (Ctrl+S, Ctrl+O, Ctrl+P…) from any text box (G3-08): the fix for the
// speaker notes (#620) now covers Outline View, Smart Scheme rows, comments, the Find box and
// text typed on the drawing, through one handler (editor/field-keys.ts).

import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS } from '../src/editor/keymap';
import { FIELD_FILE_KEYS, fieldFileCommand, fieldKeyHandler, fileKeyAction, isTypingField, type FieldKeyMode } from '../src/editor/field-keys';
import * as fieldKeys from '../src/editor/field-keys';
import { threadCard, type ThreadActions } from '../src/ui/comment-cards';
import { OutlineView } from '../src/ui/outline-view';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { slideOutline } from '../src/deck/outline';

const KEYS: Record<string, string> = { 'Ctrl+S': 'command save', 'Ctrl+Shift+S': 'command save-as', 'Ctrl+O': 'command open', 'Ctrl+P': 'command print', 'Ctrl+W': 'command close-tab', 'Ctrl+B': 'command bold', 'Ctrl+Z': 'command undo' };
const lookup = (c: string) => KEYS[c];

function field(html: string, pick: string): HTMLElement {
  document.body.innerHTML = html;
  return document.querySelector<HTMLElement>(pick)!;
}

/** (nothing here before the fix: what the File view ran then) */
const fileViewKey: typeof fieldKeys.fileViewKey = (c, mode, look) => { if (fieldKeys.fileViewKey) return fieldKeys.fileViewKey(c, mode, look); const a = fileKeyAction(c, mode, look); return a ? { run: a.slice(8) } : null; };

describe('file keys from a text box', () => {
  it('Save, Save As, Open, Print and Close are sent from Outline View, a Smart Scheme row, the notes and the Find box', () => {
    const boxes = [
      field('<div id="slide-outline"><input class="ol-title"></div>', '.ol-title'),
      field('<div id="slide-outline"><textarea class="ol-body"></textarea></div>', '.ol-body'),
      field('<div class="smart-pane"><div class="sp-rich" contenteditable="true"></div></div>', '.sp-rich'),
      field('<aside><input class="df-find" type="text"></aside>', '.df-find'),
      field('<textarea class="text-input"></textarea>', 'textarea'),
    ];
    for (const b of boxes) {
      document.body.append(b);
      expect(fieldFileCommand(b, 'Ctrl+S', lookup), b.className).toBe('save');
      expect(fieldFileCommand(b, 'Ctrl+Shift+S', lookup)).toBe('save-as');
      expect(fieldFileCommand(b, 'Ctrl+O', lookup)).toBe('open');
      expect(fieldFileCommand(b, 'Ctrl+P', lookup)).toBe('print');
      expect(fieldFileCommand(b, 'Ctrl+W', lookup)).toBe('close-tab');
    }
  });

  it('keys the box uses itself (Bold, Undo, typing) stay with the box', () => {
    const b = field('<input class="ol-title">', 'input');
    expect(fieldFileCommand(b, 'Ctrl+B', lookup)).toBeNull();
    expect(fieldFileCommand(b, 'Ctrl+Z', lookup)).toBeNull();
    expect(fieldFileCommand(b, 'S', lookup)).toBeNull();
    expect(fieldFileCommand(b, null, lookup)).toBeNull();
    for (const k of ['save', 'open', 'print', 'close-tab', 'next-tab', 'prev-tab']) expect(FIELD_FILE_KEYS.has(k)).toBe(true);
  });

  it('not from a window, a document\'s text or a sheet (they keep the keys or send them themselves)', () => {
    expect(fieldFileCommand(field('<dialog open><input></dialog>', 'input'), 'Ctrl+S', lookup)).toBeNull();
    expect(fieldFileCommand(field('<textarea class="text-input doc-input"></textarea>', 'textarea'), 'Ctrl+S', lookup)).toBeNull();
    expect(fieldFileCommand(field('<div id="sheet-pane"><textarea id="sh-formula"></textarea></div>', 'textarea'), 'Ctrl+S', lookup)).toBeNull();
  });

  it('only boxes being typed in count (not check boxes, buttons or the page)', () => {
    expect(isTypingField(field('<input type="checkbox">', 'input'))).toBe(false);
    expect(isTypingField(field('<button>x</button>', 'button'))).toBe(false);
    expect(isTypingField(document.body)).toBe(false);
    expect(isTypingField(field('<input type="number">', 'input'))).toBe(true);
    expect(fieldFileCommand(field('<button>x</button>', 'button'), 'Ctrl+S', lookup)).toBeNull();
  });
});

describe('the window\'s handler for the file keys (what is typed goes in first)', () => {
  const MAPS: Record<FieldKeyMode | 'command', Record<string, string>> = { sheet: { 'Ctrl+N': 'command new-sheet', 'Ctrl+D': 'command fill-down' }, document: { 'Ctrl+N': 'command new-document' }, slides: { 'Ctrl+N': 'command new-slides', 'Ctrl+M': 'command new-slide' }, command: { 'Ctrl+N': 'command new', 'Ctrl+S': 'command save' } };
  /** The handler on the window, with what it ran and when the box's text had gone in. */
  function install(mode: FieldKeyMode | null = null, atRun: () => void = () => undefined) {
    const ran: string[] = [];
    let flushed = 0;
    const h = fieldKeyHandler({ lookup: (ctx, c) => MAPS[ctx][c], mode: () => mode, flush: () => { flushed++; }, run: (n) => { atRun(); ran.push(n); } });
    window.addEventListener('keydown', h, true);
    return { ran, flushed: () => flushed, off: () => window.removeEventListener('keydown', h, true) };
  }
  const press = (el: Element, key: string, more: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...more }));

  it('Ctrl+S in a comment\'s box saves the comment as typed before the file', () => {
    document.body.innerHTML = '';
    const seen: string[] = [];
    const k = install();
    try {
    const a: ThreadActions = { edit: (t) => { seen.push(`edit ${t} (save run: ${k.ran.length})`); }, reply: () => undefined, removeReply: () => undefined, resolve: () => undefined, remove: () => undefined, focus: () => undefined };
    const card = threadCard({ author: 'Robin', date: '', text: 'Dry it' }, { active: true, editing: true, actions: a, rich: true });
    document.body.append(card);
    const box = card.querySelector<HTMLElement>('.cmt-rich')!;
    // (jsdom doesn't give the attribute for the property, nor isContentEditable)
    box.setAttribute('contenteditable', 'true');
    (box.querySelector('span')!.firstChild as Text).data = 'Dry it first';
    box.dispatchEvent(new Event('input'));
    press(box, 's');
    expect(seen).toEqual(['edit Dry it first (save run: 0)']);
    expect(k.ran).toEqual(['save']);
    } finally { k.off(); }
  });

  it('Ctrl+S in Outline View\'s box puts the words on the slide first, once a press', () => {
    document.body.innerHTML = '';
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('title-content');
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    view.show(true);
    const title = parent.querySelector<HTMLElement>('.ol-title')!;
    title.setAttribute('contenteditable', 'true');
    title.append('Aldol reactions');
    title.dispatchEvent(new Event('input'));
    let titleAtSave = '';
    const k = install(null, () => { titleAtSave = slideOutline(d.docOf(0)).title ?? ''; });
    const was = k.ran.length;
    try {
    press(title, 's');
    expect(k.ran.slice(was)).toEqual(['save']);
    expect(slideOutline(d.docOf(0)).title).toBe('Aldol reactions');
    expect(titleAtSave).toBe('Aldol reactions');
    expect(k.flushed()).toBe(1);
    // held down: not again; while an input method is composing: not at all
    press(title, 's', { repeat: true });
    press(title, 's', { isComposing: true } as KeyboardEventInit);
    expect(k.ran.slice(was)).toEqual(['save']);
    } finally { view.show(false); k.off(); }
  });

  it('in a presentation, Ctrl+N from a text box is New Presentation, as from the slide', () => {
    document.body.innerHTML = '<div class="sp-rich" contenteditable="true"></div>';
    const box = document.querySelector('.sp-rich')!;
    const inDeck = install('slides');
    try { press(box, 'n'); } finally { inDeck.off(); }
    const inCanvas = install(null);
    try { press(box, 'n'); } finally { inCanvas.off(); }
    expect(inDeck.ran).toEqual(['new-slides']);
    expect(inCanvas.ran).toEqual(['new']);
  });
  it('in a document or a spreadsheet, Ctrl+N from a text box beside it is New Document or New Spreadsheet', () => {
    document.body.innerHTML = '<input class="df-find" type="text">';
    const box = document.querySelector('input')!;
    for (const [mode, name] of [['document', 'new-document'], ['sheet', 'new-sheet']] as const) {
      const k = install(mode);
      try {
        press(box, 'n');
        // (the file's other keys still come from the keys for anywhere, and its editing keys stay with the box)
        press(box, 's');
        press(box, 'd');
      } finally { k.off(); }
      expect(k.ran).toEqual([name, 'save']);
    }
  });

  it('a file key the showing file uses for an editing command still runs the file command from a text box, as in the File view', () => {
    document.body.innerHTML = '<input class="df-find" type="text">';
    const had = MAPS.sheet['Ctrl+S'];
    MAPS.sheet['Ctrl+S'] = 'command fill-down';
    const k = install('sheet');
    try { press(document.querySelector('input')!, 's'); } finally { k.off(); if (had) MAPS.sheet['Ctrl+S'] = had; else delete MAPS.sheet['Ctrl+S']; }
    expect(k.ran).toEqual(['save']);
  });

  it('in the File view, Ctrl+N makes the kind of file showing, and that file\'s editing keys are left alone', () => {
    const look = (ctx: FieldKeyMode | 'command', c: string) => MAPS[ctx][c];
    expect(fileKeyAction('Ctrl+N', 'document', look)).toBe('command new-document');
    expect(fileKeyAction('Ctrl+N', null, look)).toBe('command new');
    expect(fileKeyAction('Ctrl+S', 'sheet', look)).toBe('command save');
    expect(fileKeyAction('Ctrl+D', 'sheet', look)).toBeNull();
  });

  it('in the File view, the keys that paste into, edit or zoom what is behind it do nothing', () => {
    const look = (ctx: FieldKeyMode | 'command', c: string) => DEFAULT_KEYS[ctx][c];
    for (const mode of [null, 'slides', 'sheet', 'document'] as const) {
      const does = (chords: string[]) => chords.map((c) => fileViewKey(c, mode, look));
      // (the browser copies text marked there, and the paste event refuses a paste)
      expect(does(['Ctrl+V', 'Ctrl+X', 'Ctrl+C', 'Ctrl+Shift+F9'])).toEqual(Array(4).fill(null));
      expect(does(['Ctrl+Z', 'Ctrl+Y', 'Ctrl+A', 'Ctrl+Alt+P', 'Ctrl+J', 'Ctrl+=', 'Ctrl+ArrowLeft', 'Alt+ArrowLeft'])).toEqual(Array(8).fill('held'));
      expect(does(['Ctrl+S', 'Ctrl+P', 'Ctrl+W', 'Ctrl+,', 'Ctrl+Alt+='])).toEqual(['save', 'print', 'close-tab', 'preferences', 'ui-scale-in'].map((run) => ({ run })));
    }
  });

  it('in the File view, a key the person set for a command that edits what is behind it does nothing either', () => {
    const mine: Record<string, string> = { 'Ctrl+Alt+K': 'command import-paste', 'Ctrl+Alt+J': 'command paste-slides', 'Ctrl+Alt+D': 'command delete', 'Ctrl+Alt+U': 'command user-guide' };
    expect(Object.keys(mine).map((c) => fileViewKey(c, null, (ctx, k) => (ctx === 'command' ? mine[k] : undefined)))).toEqual(['held', 'held', 'held', { run: 'user-guide' }]);
  });
});
