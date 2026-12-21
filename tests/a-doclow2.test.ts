// @vitest-environment jsdom
//
// Document mode, low-severity fixes: Footnote Options, the contents' levels, Compound Number, input
// methods on a picked shape and in Read Mode, Shift+Delete, Insert Alignment Tab, Undo of Move Up
// in Outline, Split Window's marks and Clear All Formatting in a box; and the same slips in canvas
// text and the SI Live Preview.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type AskField = { name: string; options?: { value: string; label: string }[] };
const asked: { fields: AskField[]; answer: Record<string, string> | null } = { fields: [], answer: null };
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (_title: string, fields: AskField[]) => { asked.fields = fields; return asked.answer; },
}));

import { docMode, press, type } from './doc-mode-harness';
import { OBJECT_CHAR, fieldTexts, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { SiPreview } from '../src/ui/si-preview';
import { TextEditing } from '../src/text/editing';
import * as rt from '../src/richtext';
import type { ParaStyle, TextRun } from '../src/model';

const SLOW = 60000;
type Private = {
  startBox(id: number): boolean; startCell(id: number, r: number, c: number): boolean; startHf(page: number, kind: string): boolean;
  noteOptions(): Promise<void>; tocOptions(id: number): Promise<void>; compoundNumber(): Promise<void>; hfAlignTab(): Promise<void>;
  views: { showMarks: boolean }[];
};
const priv = (dm: unknown) => dm as Private;
const labels = (name: string) => asked.fields.find((x) => x.name === name)!.options!.map((o) => o.label);
const bodyOf = (f: { t: DocText }) => rt.plainText(f.t.runs);
const boxText = (f: { t: DocText }, id: number) => rt.plainText((f.t.objects[id] as { runs: TextRun[] }).runs);

/** A word typed with an input method, as the browser announces it (the text field then holds the word). */
function compose(ta: HTMLTextAreaElement, word: string): void {
  const send = (kind: string, data: string) => ta.dispatchEvent(new CompositionEvent(kind, { data, bubbles: true }));
  send('compositionstart', '');
  send('compositionupdate', word);
  ta.value = word;
  ta.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: word, isComposing: true, bubbles: true }));
  send('compositionend', word);
}

/** Shift+Delete as a browser on Windows or Linux handles it: Cut, when the page leaves the key to the field. What was put on the clipboard. */
function shiftDelete(ta: HTMLTextAreaElement): string | null {
  const key = new KeyboardEvent('keydown', { key: 'Delete', shiftKey: true, cancelable: true, bubbles: true });
  ta.dispatchEvent(key);
  if (key.defaultPrevented) return null;
  let text: string | null = null;
  const cut = new Event('cut', { cancelable: true, bubbles: true });
  Object.defineProperty(cut, 'clipboardData', { value: { setData: (k: string, v: string) => { if (k === 'text/plain') text = v; }, getData: () => '', types: [], items: [], files: [] } });
  ta.dispatchEvent(cut);
  return text;
}

beforeEach(() => { asked.fields = []; asked.answer = null; });

describe('Document: what was deleted is not counted', () => {
  it('Footnote Options counts only the footnotes still in the text', async () => {
    const note = (text: string): DocObject => ({ kind: 'note', runs: [{ text }] });
    const { dm, f } = await docMode({ runs: [{ text: 'One' }, objectRun(1, {}), { text: ' two' }, objectRun(2, {})], paras: [{}], objects: { 1: note('First'), 2: note('Second') } });
    await priv(dm).noteOptions();
    expect(labels('convert')).toContain('All footnotes to endnotes (2)');
    f.ed.select(3, 4);
    dm.run('delete');
    await priv(dm).noteOptions();
    expect(labels('convert')).toContain('All footnotes to endnotes (1)');
    dm.run('undo');
    await priv(dm).noteOptions();
    expect(labels('convert')).toContain('All footnotes to endnotes (2)');
  }, SLOW);

  it('Save As counts only the ChemDraw objects still in the document', async () => {
    const o = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [] }, ole: new Uint8Array([1]) } as never;
    const { dm, f } = await docMode({ runs: [{ text: 'One' }], paras: [{}] });
    // (one in the text, one in a text box)
    const t = { ...f.t, runs: [...f.t.runs, objectRun(1, {}), objectRun(2, {})], objects: { 1: o, 2: { kind: 'textbox', w: 100, runs: [objectRun(3, {})] }, 3: o } } as DocText;
    expect(dm.chemdrawObjectCount({ t } as never)).toBe(2);
    expect(dm.chemdrawObjectCount({ t: { ...t, runs: f.t.runs } } as never)).toBe(0);
  }, SLOW);

  it('Mark Index Entry says how to insert the index once the index was deleted', async () => {
    const said: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'Enolates\n' }, objectRun(1, {})], paras: [{}, {}], objects: { 1: { kind: 'index' } } }, { flash: (m: string) => { said.push(m); } });
    asked.answer = { main: 'Enolates', sub: '', kind: 'page', see: '', bold: 'false', italic: 'false', all: 'false' };
    const mark = () => (dm as unknown as { indexes: { markEntry(): Promise<void> } }).indexes.markEntry();
    f.ed.select(0, 8);
    await mark();
    expect(said.at(-1)).toBe('Marked here.');
    dm.run('undo');
    f.ed.select(9, 10);
    dm.run('delete');
    f.ed.select(0, 8);
    await mark();
    expect(said.at(-1)).toContain('Insert the index');
  }, SLOW);
});

describe('Document: a table of contents’ levels', () => {
  it('changing them leaves entries without links as they are', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'toc', levels: 3, noLinks: true, look: [{ bold: true }] } } as never });
    asked.answer = { levels: '2', look: 'word' };
    await priv(dm).tocOptions(1);
    expect(f.t.objects[1]).toMatchObject({ kind: 'toc', levels: 2, noLinks: true, look: [{ bold: true }] });
    // the look switched off: only that goes
    asked.answer = { levels: '2', look: 'styles' };
    await priv(dm).tocOptions(1);
    const o = f.t.objects[1] as { noLinks?: boolean; look?: unknown };
    expect(o.noLinks).toBe(true);
    expect(o.look).toBeUndefined();
  }, SLOW);
});

describe('Document: Compound Number and numbers in table cells', () => {
  const seq: DocObject = { kind: 'seq', name: 'Compound' };
  const table = (a: TextRun[], b: TextRun[]) => ({ kind: 'table', table: { cols: [100, 100], rows: [[{ runs: a }, { runs: b }]], head: 0 } }) as never;
  const open = () => docMode({
    runs: [objectRun(1, {}), { text: '\nThe product ' }], paras: [{}, {}],
    objects: { 1: table([{ text: 'Benzoic acid ' }, objectRun(2, {})], [{ text: 'Yield' }]), 2: seq },
  });

  it('offers a compound first numbered in a table cell, and counts it', async () => {
    const { dm, f } = await open();
    f.ed.setCaret(bodyOf(f).length);
    asked.answer = { which: 'new' };
    await priv(dm).compoundNumber();
    expect(labels('which')).toEqual(['A new compound (2)', '1: …Benzoic acid 1']);
    // the number it said is the number it shows
    const id = Math.max(...Object.keys(f.t.objects).map(Number));
    expect(fieldTexts(f.t).get(id)).toBe('2');
  }, SLOW);

  it('counts from the caret in the cell typed into, and from before the table', async () => {
    const { dm, f } = await open();
    priv(dm).startCell(1, 0, 0);
    f.textEd.setCaret(0);
    await priv(dm).compoundNumber();
    expect(labels('which')[0]).toBe('A new compound (1)');
    priv(dm).startCell(1, 0, 1);
    await priv(dm).compoundNumber();
    expect(labels('which')[0]).toBe('A new compound (2)');
    press(document.querySelector<HTMLTextAreaElement>('.doc-input')!, 'Escape');
    f.ed.setCaret(0);
    await priv(dm).compoundNumber();
    expect(labels('which')[0]).toBe('A new compound (1)');
  }, SLOW);
});

describe('Document: typing with an input method', () => {
  const shape = (geo?: string) => ({ kind: 'textbox', w: 100, runs: [{ text: 'A' }], ...(geo ? { geo, h: 50 } : {}) }) as never;

  it('on a picked shape goes into the shape, in one step of Undo', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'See ' }, objectRun(1, {})], paras: [{}], objects: { 1: shape('rect') } });
    f.ed.select(4, 5);
    compose(ta, '水');
    expect(bodyOf(f)).toBe('See ' + OBJECT_CHAR);
    expect(boxText(f, 1)).toBe('A水');
    dm.run('undo');
    expect(boxText(f, 1)).toBe('A');
    // given up in the input method: nothing changes
    compose(ta, '');
    expect(boxText(f, 1)).toBe('A');
    expect(bodyOf(f)).toBe('See ' + OBJECT_CHAR);
  }, SLOW);

  it('in Read Mode changes nothing', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'A paragraph' }], paras: [{}] });
    dm.run('view-read');
    f.ed.select(0, 11);
    compose(ta, '水');
    expect(bodyOf(f)).toBe('A paragraph');
    expect(ta.value).toBe('A paragraph');
    // back in Print Layout it types again
    press(ta, 'Escape');
    f.ed.select(0, 11);
    compose(ta, '水');
    expect(bodyOf(f)).toBe('水');
  }, SLOW);
});

describe('SI Live Preview: an input method with a structure picked', () => {
  /** The preview's text field on a text of its own, with nothing drawn. */
  function preview(t: Partial<DocText>) {
    const ed = new TextEditing({ ...newDocument(), ...t } as DocText, {}, (s, size) => s.length * size * 0.5, 10);
    const said: string[] = [];
    const ta = document.createElement('textarea');
    const pv = Object.assign(Object.create(SiPreview.prototype) as Record<string, unknown>, {
      ta, view: { scroller: document.createElement('div'), redraw: () => {} }, file: { ed, get t() { return ed.t; } }, structures: [], pickedStructure: null, waiting: null,
      dirty: new Set(), fresh: new Map(), api: { flash: (m: string) => said.push(m) },
    });
    (pv.wire as () => void).call(pv);
    return { pv, ta, ed, said };
  }

  it('types nothing at the hidden cursor, and says so', () => {
    const { pv, ta, ed, said } = preview({ runs: [{ text: 'Text' }], paras: [{}] });
    ed.setCaret(4);
    pv.pickedStructure = 's:1';
    compose(ta, '水');
    expect(ed.text).toBe('Text');
    expect(said).toHaveLength(1);
    pv.pickedStructure = null;
    compose(ta, '水');
    expect(ed.text).toBe('Text水');
  });

  it('types after a floating structure’s place at the start of a paragraph, as the keyboard does', () => {
    const { pv, ta, ed } = preview({ runs: [objectRun(1, {}), { text: 'Text' }], paras: [{}] });
    pv.structures = [{ key: 's:1', obj: 1 }];
    ed.setCaret(0);
    compose(ta, '水');
    expect(ed.text).toBe(OBJECT_CHAR + '水Text');
  });

  it('Shift+Delete cuts the selected text', () => {
    const { ta, ed } = preview({ runs: [{ text: 'One two' }], paras: [{}] });
    ed.select(0, 4);
    expect(shiftDelete(ta)).toBe('One ');
    expect(ed.text).toBe('two');
  });
});

describe('Shift+Delete', () => {
  it('in a document cuts the selected text, and with nothing selected deletes the next character', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'One two' }], paras: [{}] });
    f.ed.select(0, 4);
    expect(shiftDelete(ta)).toBe('One ');
    expect(bodyOf(f)).toBe('two');
    dm.run('undo');
    expect(bodyOf(f)).toBe('One two');
    f.ed.setCaret(0);
    expect(shiftDelete(ta)).toBeNull();
    expect(bodyOf(f)).toBe('ne two');
    // Delete alone still deletes
    f.ed.select(0, 3);
    press(ta, 'Delete');
    expect(bodyOf(f)).toBe('two');
  }, SLOW);

  it('in canvas and slide text cuts the selected text', () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'One two' }] }, {}, () => {});
    ed.ed.select(0, 4);
    expect(shiftDelete(host.querySelector('textarea')!)).toBe('One ');
    expect(ed.ed.text).toBe('two');
    ed.finish();
  });
});

describe('Document: Insert Alignment Tab', () => {
  it('is one step of Undo in the header', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    expect(priv(dm).startHf(0, 'header')).not.toBe(false);
    type(ta, 'Notes');
    const ed = f.textEd;
    const before = ed.t.paras, text = ed.text;
    asked.answer = { align: 'center', leader: 'dot' };
    await priv(dm).hfAlignTab();
    expect(ed.text).toBe(text + '\t');
    expect(ed.t.paras[0].tabs?.some((x) => x.leader === 'dot')).toBe(true);
    dm.run('undo');
    expect(ed.text).toBe(text);
    expect(ed.t.paras).toEqual(before);
  }, SLOW);
});

describe('Document: Outline, a folded heading moved', () => {
  const open = async () => {
    // (Beta and Gamma have a paragraph under them)
    const got = await docMode({ runs: [{ text: 'Alpha\nBeta\none\nGamma\ntwo' }], paras: [{ style: 'Heading1' }, { style: 'Heading1' }, {}, { style: 'Heading1' }, {}] });
    got.dm.run('view-outline');
    const folded = () => got.f.view.outline!.collapsed.map((p) => bodyOf(got.f).split('\n')[p]);
    got.f.ed.setCaret(bodyOf(got.f).indexOf('Beta') + 1);
    got.dm.run('outline-collapse');
    expect(folded()).toEqual(['Beta']);
    return { ...got, folded };
  };

  it('stays the folded one through Undo and Redo of Move Up', async () => {
    const { dm, f, folded } = await open();
    dm.run('outline-up');
    expect(bodyOf(f)).toBe('Beta\none\nAlpha\nGamma\ntwo');
    expect(folded()).toEqual(['Beta']);
    dm.run('undo');
    expect(bodyOf(f)).toBe('Alpha\nBeta\none\nGamma\ntwo');
    expect(folded()).toEqual(['Beta']);
    dm.run('redo');
    expect(bodyOf(f)).toBe('Beta\none\nAlpha\nGamma\ntwo');
    expect(folded()).toEqual(['Beta']);
  }, SLOW);

  it('keeps a heading folded after the move folded when the move is undone', async () => {
    const { dm, f, folded } = await open();
    dm.run('outline-up');
    f.ed.setCaret(bodyOf(f).indexOf('Gamma') + 1);
    dm.run('outline-collapse');
    expect(folded()).toEqual(['Beta', 'Gamma']);
    dm.run('undo');
    expect(bodyOf(f).startsWith('Alpha')).toBe(true);
    expect(folded()).toEqual(['Beta', 'Gamma']);
  }, SLOW);
});

describe('Document: Split Window', () => {
  it('shows the formatting marks in the new pane when they are on', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    dm.run('show-marks');
    dm.run('view-split');
    expect(priv(dm).views.map((v) => v.showMarks)).toEqual([true, true]);
    dm.run('show-marks');
    expect(priv(dm).views.map((v) => v.showMarks)).toEqual([false, false]);
  }, SLOW);
});

describe('Document: Clear All Formatting in a table cell or text box', () => {
  const look: ParaStyle = { align: 'center', list: 'bullet', indent: 36, spaceAfter: 12, shade: '#ffff00' };
  const objects = {
    1: { kind: 'textbox', w: 100, runs: [{ text: 'One\nTwo', bold: true }], paras: [look, { ...look, pageBreak: true }] },
    2: { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: 'One\nTwo', bold: true }], paras: [look, { ...look, pageBreak: true }] }]], head: 0 } },
    3: { kind: 'note', runs: [{ text: 'One\nTwo', bold: true }], paras: [look, { ...look, pageBreak: true }] },
  };
  it.each([['a text box', 1], ['a table cell', 2], ['a footnote', 3]] as const)('in %s resets the paragraphs selected too, in one step of Undo', async (_what, id) => {
    const { dm, f } = await docMode({ runs: [1, 2, 3].map((i) => objectRun(i, {})), paras: [{}], objects: objects as never });
    if (id === 2) priv(dm).startCell(2, 0, 0); else priv(dm).startBox(id);
    const ed = f.textEd;
    const before = ed.t;
    // only the text is cleared by Clear Text Formatting
    ed.select(0, 7);
    dm.run('clear-char-formatting');
    expect(ed.t.paras[0]).toEqual(look);
    dm.run('undo');
    dm.run('clear-formatting');
    // (a page break is what the paragraph is, not its look)
    expect(ed.t.paras).toEqual([{}, { pageBreak: true }]);
    expect(ed.t.runs).toEqual([{ text: 'One\nTwo' }]);
    dm.run('undo');
    expect(ed.t).toEqual(before);
    // the cursor in the second paragraph: that one alone, and what is typed next is plain
    ed.setCaret(7);
    dm.run('clear-formatting');
    expect(ed.t.paras).toEqual([look, { pageBreak: true }]);
    expect(ed.typingStyle().bold).toBeFalsy();
  }, SLOW);
  it('with only the cursor in a paragraph clears its text too, as in the body, in one step of Undo', async () => {
    const runs = [{ text: 'One\n', bold: true }, { text: 'Two ', bold: true, size: 20 }, { text: 'here', color: '#0000ff', underline: true, italic: true, link: 'https://example.com' }, { text: '\nThree\n', bold: true }];
    const paras: ParaStyle[] = [look, look, look, look];
    const cleared = [{ text: 'One\n', bold: true }, { text: 'Two ' }, { text: 'here', color: '#0000ff', underline: true, link: 'https://example.com' }, { text: '\n' }, { text: 'Three\n', bold: true }];
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'table', table: { cols: [100], rows: [[{ runs, paras }]], head: 0 } } } as never });
    priv(dm).startCell(1, 0, 0);
    const ed = f.textEd, before = ed.t;
    ed.setCaret(6);
    dm.run('clear-formatting');
    expect(ed.t.runs).toEqual(cleared);
    expect(ed.t.paras).toEqual([look, {}, look, look]);
    expect([ed.start, ed.end]).toEqual([6, 6]);
    dm.run('undo');
    expect(ed.t).toEqual(before);
    // Clear Text Formatting (Ctrl+Space): what is typed next alone
    ed.setCaret(6);
    dm.run('clear-char-formatting');
    expect(ed.t).toEqual(before);
    expect(ed.typingStyle().bold).toBeFalsy();
    // an empty paragraph, with no text of its own: what is typed there is plain
    ed.setCaret(ed.text.length);
    dm.run('clear-formatting');
    expect(ed.t.runs).toEqual(before.runs);
    expect(ed.typingStyle().bold).toBeFalsy();
  }, SLOW);
});
