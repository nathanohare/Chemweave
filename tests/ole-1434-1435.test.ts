// @vitest-environment jsdom
//
// Drawings copied to and edited for Word and PowerPoint on Windows.
// - A drawing copied in the Windows app as an object for Word and PowerPoint ("Embed Source") goes
//   without plain text beside it once the object is made: PowerPoint pastes plain text before an
//   object, so the drawing came in as a text box of its SMILES. The SMILES still goes as the "SMILES"
//   format, which Paste SMILES, the app's own text boxes, cells and documents read. The object holds
//   its picture, which Word and PowerPoint draw it from (coordinators #1434).
// - Word's calls reach the drawings on the thread that keeps them (coordinators #1435).
// The desktop app's clipboard commands are stood in for here; the Windows code itself (COM) runs
// only on Windows, so for it the source is read (its byte layouts are tested in ole_pres.rs).
// Ethanol, SMILES CCO (PubChem CID 702).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { writes, board, answer } = vi.hoisted(() => {
  // the desktop app on Windows
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chemweave', configurable: true });
  // (`answer.note`: what the app answers a copy with, a note when the object for Word was left out)
  return { writes: [] as Uint8Array[], board: new Map<string, Uint8Array>(), answer: { note: null as string | null } };
});

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    if (cmd === 'clipboard_write') { writes.push(new Uint8Array(args as Uint8Array)); return answer.note; }
    if (cmd === 'clipboard_read') {
      const { packFormats } = await import('../src/io/clipboard');
      const name = (args as { names: string[] }).names.find((n) => board.has(n));
      return name ? packFormats([[name, board.get(name)!]]).buffer : new ArrayBuffer(0);
    }
    return null;
  },
}));

// (jsdom has no canvas: the bitmap beside the metafile is stood in for)
vi.mock('../src/render/picture', async (orig) => ({
  ...(await orig<typeof import('../src/render/picture')>()),
  pictureCanvas: () => ({ canvas: { width: 1, height: 1 }, dpi: 300 }),
  canvasDib: () => new Uint8Array(44),
}));

import { clipboardTextOf, copyDrawing, nativeClipboard, pasteLacksText, readClipboardText, readNativeClipboard, setSmilesMaker, setWordObjects, unpackFormats } from '../src/io/clipboard';
import { RichInput } from '../src/ui/rich-input';
import { fieldPasteNeedsText } from '../src/ui/window-drop';
import { Doc } from '../src/model';

function ethanol(): Doc {
  const d = new Doc();
  d.bulk(() => {
    const c1 = d.addAtom(0, 0), c2 = d.addAtom(12.5, -7.2), o = d.addAtom(25, 0, 8);
    d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
  });
  return d;
}

let said = '';
async function copiedFormats(objects: boolean): Promise<Map<string, string>> {
  setWordObjects(objects);
  setSmilesMaker(async () => 'CCO');
  writes.length = 0;
  said = await copyDrawing(ethanol(), null);
  expect(writes).toHaveLength(1);
  return new Map(unpackFormats(writes[0]).map(([n, d]) => [n, new TextDecoder().decode(d)]));
}

describe('a drawing copied as an object for Word and PowerPoint (coordinators #1434)', () => {
  beforeEach(() => { board.clear(); answer.note = null; });

  it('is the Windows app here', () => expect(nativeClipboard).toBe(true));

  it('goes with its SMILES as "SMILES", and its plain text only when the object is not made, so PowerPoint pastes the object', async () => {
    const f = await copiedFormats(true);
    expect(f.has('Embed Source')).toBe(true);
    // (ethanol, CCO, PubChem CID 702, with a closing NUL, as text on the Windows clipboard has)
    expect(f.get('SMILES')).toBe('CCO\0');
    // the page sends the plain text; the app leaves it out once the object is made (and the
    // object's descriptor out when it isn't), decided in ole_pres::goes_beside_object, whose Rust
    // test plain_text_goes_only_without_an_object holds the rule
    expect(f.get('CF_UNICODETEXT')).toBe('CCO');
    const write = rustFn(rust('clipboard.rs'), 'write');
    expect(write).toContain('crate::ole_pres::goes_beside_object(name, made)');
    // (the object is made before the clipboard is emptied: what goes beside it depends on it)
    expect(write.indexOf('embed_source(')).toBeGreaterThan(-1);
    expect(write.indexOf('embed_source(')).toBeLessThan(write.indexOf('EmptyClipboard()'));
    expect(rust('ole_pres.rs')).toMatch(/"CF_UNICODETEXT" => object != Some\(true\)/);
    expect(rust('ole_pres.rs')).toMatch(/"Object Descriptor" => object == Some\(true\)/);
    // the picture still goes, after the object
    const names = [...f.keys()];
    expect(names.indexOf('CF_ENHMETAFILE')).toBeGreaterThan(names.indexOf('Embed Source'));
    expect(said).toMatch(/double-click the pasted drawing to edit it here/);
  });

  it('says so when the object for Word could not be made and was left out', async () => {
    // (the app answers with the reason alone, as Windows words it)
    answer.note = 'Not enough memory resources are available to complete this operation.\r\n';
    await copiedFormats(true);
    expect(said).toContain('(the object for Word and PowerPoint was left out: not enough memory resources are available to complete this operation)');
    // (said once: not "could not be copied as an object" again inside "left out")
    expect(said).not.toMatch(/could not be copied as an object/i);
    expect(rustFn(rust('ole.rs'), 'embed_source')).not.toMatch(/format!\("The drawing could not be copied as an object/);
    // (no double-click to edit an object that isn't there)
    expect(said).not.toMatch(/double-click/);
    expect(said).toMatch(/Paste into Word or PowerPoint for a picture\.$/);
  });

  it('keeps the plain text when no object goes (the object type not registered)', async () => {
    const f = await copiedFormats(false);
    expect(f.has('Embed Source')).toBe(false);
    // (ethanol, CCO, PubChem CID 702)
    expect(f.get('CF_UNICODETEXT')).toBe('CCO');
    expect(f.get('SMILES')).toBe('CCO\0');
  });

  it('Paste SMILES reads the "SMILES" format when there is no plain text', async () => {
    // (cut at its NUL: the clipboard's block may be bigger than what was written, with anything after it)
    board.set('SMILES', new TextEncoder().encode('CCO\0x7'));
    expect(await readClipboardText()).toBe('CCO');
    // plain text, when there is some, comes first (benzene, PubChem CID 241)
    board.set('CF_UNICODETEXT', new TextEncoder().encode('c1ccccc1'));
    expect(await readClipboardText()).toBe('c1ccccc1');
  });

  it('text read from the clipboard ends at its first NUL', () => {
    expect(clipboardTextOf(new TextEncoder().encode('CCO\0junk\0'))).toBe('CCO');
    expect(clipboardTextOf(new TextEncoder().encode('CCO'))).toBe('CCO');
  });

  it('Paste reads the "SMILES" format when there is no plain text', async () => {
    board.set('SMILES', new TextEncoder().encode('CCO\0'));
    const got = await readNativeClipboard();
    expect(got.kind).not.toBe('nothing');
  });

  it('a sheet\'s and a document\'s paste read the "SMILES" format too', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    // (one reader for the clipboard's text: nothing reads plain text alone)
    expect(main).not.toMatch(/nativeFirst\(\['CF_UNICODETEXT'\]\)/);
    expect(main.match(/await nativeText\(\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

/** A paste event as the WebView sends it, with the clipboard types and text it gives. */
function pasteEvent(data: Record<string, string>, types = Object.keys(data)): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { types, getData: (t: string) => data[t] ?? '', files: [] } });
  return e;
}

describe('a drawing copied as an object for Word, pasted into the app\'s own text editors (coordinators #1434)', () => {
  beforeEach(() => { board.clear(); });
  const src = (f: string): string => readFileSync(join(__dirname, '..', f), 'utf8');

  it('a paste with no plain text reads the clipboard\'s own in the Windows app', () => {
    expect(pasteLacksText(pasteEvent({}, ['Files']).clipboardData as DataTransfer)).toBe(true);
    expect(pasteLacksText(null)).toBe(true);
    // (benzene, PubChem CID 241)
    expect(pasteLacksText(pasteEvent({ 'text/plain': 'c1ccccc1' }).clipboardData as DataTransfer)).toBe(false);
  });

  it('a rich cell or note box (RichInput) types the SMILES in', async () => {
    // (ethanol, CCO, PubChem CID 702)
    board.set('SMILES', new TextEncoder().encode('CCO\0'));
    const box = new RichInput();
    document.body.append(box.el);
    // (jsdom gives a contenteditable box no focus of its own)
    box.el.tabIndex = 0;
    box.el.focus();
    expect(document.activeElement).toBe(box.el);
    const e = pasteEvent({}, ['Files']);
    box.el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(box.value).toBe('CCO'));
    box.el.remove();
  });

  it('a caption, an atom label, the SI Project\'s boxes and its Live Preview read it too', () => {
    // (each reads the paste event's text itself and stops the window's paste, so each falls back on its own)
    for (const f of ['src/ui/caption-editor.ts', 'src/editor/editor.ts', 'src/ui/si-rich.ts', 'src/ui/si-preview.ts']) {
      expect(src(f), f).toMatch(/pasteLacksText\((data|e\.clipboardData)\)[^\n]*\n?[^]{0,200}nativeText\(\)/);
    }
    // SI ▸ Paste ▸ Keep Text Only and the ribbon's Paste read the Windows clipboard themselves too
    const si = src('src/ui/si-mode.ts');
    expect(si).toMatch(/private async clipboardText\(\)[^]*?await readClipboardText\(\)/);
    expect(si).toMatch(/private async clipboardRich\(\)[^]*?if \(!plain && nativeClipboard\) plain = await nativeText\(\)/);
  });

  it('a document\'s Keep Text Only and its text boxes get the SMILES of a copied drawing', () => {
    const main = src('src/main.ts');
    const read = main.slice(main.indexOf('async function readDocPaste('), main.indexOf('function pickedFigureDoc('));
    // (the drawing is read with its text, for Keep Text Only, which leaves the drawing out)
    expect(read).toMatch(/if \(got\) \{ const t = await nativeText\(\)[^\n]*\{ \.\.\.drawn\(got\), \.\.\.\(t \? \{ text: t \}/);
    // (a text box's paste with an event but no plain text reads the clipboard too)
    expect(src('src/ui/doc-mode.ts')).toMatch(/const read = e && !pasteLacksText\(e\.clipboardData\) \? null : await this\.host\.readPaste\(null/);
  });

  it('a rich field, which pastes text only, gets the SMILES though a picture is beside it', () => {
    expect(src('src/ui/rich-field.ts')).toMatch(/el\.dataset\.pasteTextOnly = ''/);
    expect(src('src/main.ts')).toMatch(/plainBox: [^\n]*field\.closest\?\.\('\[data-paste-text-only\]'\)/);
  });

  it('the SMILES typed in after the clipboard is read goes where the caret was, and only into the box that still has the focus', () => {
    const main = src('src/main.ts');
    const fn = main.slice(main.indexOf('async function typeClipboardText('), main.indexOf('function caretOf('));
    // (the caret is taken before the clipboard is read, and put back after)
    expect(fn.indexOf('caretOf(')).toBeGreaterThan(-1);
    expect(fn.indexOf('caretOf(')).toBeLessThan(fn.indexOf('await nativeText()'));
    expect(fn).toMatch(/putCaret\(box, caret\);\s*\/\/[^\n]*\n\s*document\.execCommand\('insertText'/);
    // (the focus fallen to the page, which holds every box, is not the box)
    expect(fn).toMatch(/at !== box/);
    expect(fn).toMatch(/!isTyping\(at\)/);
  });
});

describe('a drawing copied as an object for Word, pasted into a text box here (coordinators #1434)', () => {
  const base = { native: true, typing: true, taken: false, plainBox: true, types: [] as string[] };
  it('the window types the SMILES in when the clipboard has no plain text', () => {
    expect(fieldPasteNeedsText(base)).toBe(true);
    // (WebView2 shows the copy's bitmap as a file: an input or text area pastes no picture anyway)
    expect(fieldPasteNeedsText({ ...base, types: ['Files'] })).toBe(true);
  });
  it('leaves the paste to the box otherwise', () => {
    expect(fieldPasteNeedsText({ ...base, types: ['text/plain'] })).toBe(false);
    expect(fieldPasteNeedsText({ ...base, native: false })).toBe(false);
    expect(fieldPasteNeedsText({ ...base, typing: false })).toBe(false);
    expect(fieldPasteNeedsText({ ...base, taken: true })).toBe(false);
    // a rich box keeps a picture or HTML that is there
    expect(fieldPasteNeedsText({ ...base, plainBox: false })).toBe(true);
    expect(fieldPasteNeedsText({ ...base, plainBox: false, types: ['Files'] })).toBe(false);
    expect(fieldPasteNeedsText({ ...base, plainBox: false, types: ['text/html'] })).toBe(false);
  });
  it('the window\'s paste listener asks it for a paste it leaves to the page', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    expect(main).toMatch(/if \(to === 'none'\) \{[^]*?fieldPasteNeedsText\([^]*?typeClipboardText\(field\)/);
  });
});

const rust = (f: string): string => readFileSync(join(__dirname, '..', 'src-tauri/src', f), 'utf8').replace(/\r\n/g, '\n');
/** A Rust function's text, from its `fn name(` to the next line that closes at its indent. */
function rustFn(src: string, name: string): string {
  const fn = src.indexOf(`fn ${name}(`);
  expect(fn, name).toBeGreaterThan(-1);
  const at = src.lastIndexOf('\n', fn);
  const indent = src.slice(at + 1, fn).replace(/\S.*$/, '');
  const end = src.indexOf(`\n${indent}}`, fn);
  return src.slice(at, end);
}

describe('the object copied for Word and PowerPoint carries its picture (coordinators #1434)', () => {
  it('the clipboard\'s object is written with the picture beside it as a presentation stream', () => {
    const embed = rustFn(rust('ole.rs'), 'embed_source');
    expect(embed).toMatch(/fn embed_source\(cdxml: &\[u8\], emf: &\[u8\]\)/);
    expect(embed).toContain('write_picture(&stg, emf)');
    expect(rustFn(rust('ole.rs'), 'write_picture')).toContain('ole_pres::presentation(ole_pres::CF_METAFILEPICT');
    // the metafile copied beside it is the picture handed to it
    expect(rust('clipboard.rs')).toMatch(/n == "CF_ENHMETAFILE"[^\n]*\n[^\n]*embed_source\(data, emf\)/);
  });
  it('a new, empty drawing has a blank picture of its size, so GetData answers as GetExtent does', () => {
    const src = rust('ole.rs');
    expect(rustFn(src, 'InitNew')).toContain('s.emf = blank_picture()');
    expect(rustFn(src, 'blank_picture')).toContain('ole_pres::blank_emf(NEW_SIZE.cx, NEW_SIZE.cy)');
  });
  it('an object opened from a document reads its picture and size back, so it answers with a size', () => {
    const src = rust('ole.rs');
    const load = rustFn(src, 'Load');
    expect(load).toContain('read_picture(stg)');
    expect(load).toContain('read_size(stg)');
    expect(rustFn(src, 'GetExtent')).toContain('extent(&s.emf).or(s.size)');
  });
});

describe('a drawing put back in Word (coordinators #1435)', () => {
  it('an emptied drawing is saved with a blank picture, not the one from before', () => {
    // (the rule, saved_picture, has the Rust test an_emptied_drawing_is_saved_with_a_blank_picture)
    const save = rustFn(rust('ole.rs'), 'save');
    expect(save).toContain('s.emf = ole_pres::saved_picture(emf, blank_picture)');
    expect(save).not.toMatch(/if !emf\.is_empty\(\) \{\s*s\.emf = emf;/);
  });
  it('nothing is written that could not be read back, and the size stream is read only as far as its size', () => {
    const src = rust('ole.rs');
    expect(rustFn(src, 'write_all')).toContain('ole_pres::fits_in_stream(bytes.len())');
    expect(rustFn(src, 'save')).toContain('ole_pres::fits_in_stream(cdxml.len())');
    expect(rustFn(src, 'read_size')).toContain('read_at_most(&stream, 8)');
    expect(rustFn(src, 'read_size')).not.toContain('read_all(');
  });
});

describe('Word\'s calls reach the drawings on their own thread (coordinators #1435)', () => {
  it('every COM object of the object server is not agile, so COM keeps its calls on the object thread', () => {
    const marks = rust('ole.rs').match(/#\[implement\([^)]*\)\]/g) ?? [];
    expect(marks.length).toBeGreaterThanOrEqual(2);
    for (const m of marks) expect(m, m).toContain('Agile = false');
  });
});
