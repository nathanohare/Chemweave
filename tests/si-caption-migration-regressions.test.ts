// @vitest-environment jsdom
// An older project's figure and table captions, kept on their lines in a Custom section's text,
// move to the figures and tables without being lost or changed (the outside review of the change
// that gave them captions of their own), and the text box's tags behave as they should.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { addFormat, PREVIEW_FORMAT_FILE, previewFormatsJson, readPreviewFormats } from '../src/si/preview-format';
import { SiProject, type Json, type SiSection } from '../src/si/project';
import { captionSrc, sectionSrc } from '../src/si/source-map';
import { cellAt, newTable } from '../src/si/tables';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { liftCaptions } from '../src/si/object-captions';
import { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { placeholderText } from '../src/si/object-captions';
import { dropTimersAtEnd } from './pending-timers';

// (a box typed in and not left saves 700 ms later: after the last test, with no page left)
dropTimersAtEnd();

const TABLE = 't-example';
const FIGURE = 'f-example';
const host: CompileHost = { contentsOf: () => null, sizeOf: () => null, facts: async (mols) => mols.map(() => null) };

async function open() {
  const folder = new MemoryFolder();
  const j = new JournalFolder(folder);
  const p = await SiProject.create(j, 'Example project');
  const s = await p.addSection('text', 'Example section');
  return { folder, j, p, s };
}

async function addFigure(p: SiProject, s: SiSection, id = FIGURE) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
  const file = await p.addSectionPicture(s, 'example.svg', new TextEncoder().encode(svg));
  s.data.figures = { ...(s.data.figures as Json), [id]: { file } };
  await p.saveSection(s);
}

const compile = (p: SiProject, s: SiSection) => compileSi(p, host, { kind: 'section', id: s.id });

describe('an older project’s captions, moved', () => {
  it('a mounted table editor keeps a caption migrated while it was open', async () => {
    const { j, p, s } = await open();
    const text = 'Before.\n!table{t-example} Table notes';
    await p.writeTable(s, newTable(TABLE, 1, 1));
    await p.writeSectionText(s, text);
    await j.clear();
    const editor = new SiTableEditor({
      project: p, section: s, flash: vi.fn(), label: () => '', mentionable: () => [],
      textWidth: () => 468, selectionChanged: () => {},
    } as unknown as SiTableHost, TABLE, 'Table');
    await editor.load();

    await j.step('Edit', async () => {
      await p.liftSectionCaptions(s);
      await p.writeSectionText(s, 'After.\n!table{t-example}');
    });
    const cell = editor.el.querySelector<HTMLElement>('td .si-rich')!;
    cell.textContent = 'Edited cell';
    cell.dispatchEvent(new Event('input'));
    await editor.commit();
    expect(cellAt((await p.readTable(s, TABLE))!, 0, 0)?.text).toBe('Edited cell');
    expect(await p.objectCaption(s, 'table', TABLE)).toBe('Table notes');

    await j.undo();
    expect(await p.objectCaption(s, 'table', TABLE)).toBe('Table notes');
    expect(await j.undo()).toBe('Edit');
    expect(await p.readSectionText(s)).toBe(text);
    expect(await p.objectCaption(s, 'table', TABLE)).toBeNull();
    editor.dispose();
  });

  it('retries a failed figure caption write without losing the caption', async () => {
    const { folder, j, p, s } = await open();
    await addFigure(p, s);
    const text = '!figure{f-example} Figure notes';
    await p.writeSectionText(s, text);
    await j.clear();
    const fail = vi.spyOn(folder, 'writeText').mockRejectedValueOnce(new Error('Disk full'));
    await expect(j.step('Edit', () => p.liftSectionCaptions(s))).rejects.toThrow('Disk full');
    fail.mockRestore();
    expect(await p.readSectionText(s)).toBe(text);
    expect(await p.objectCaption(s, 'figure', FIGURE)).toBeNull();

    await j.step('Edit', () => p.liftSectionCaptions(s));
    const reopened = await SiProject.open(folder);
    const section = reopened.section(s.id);
    expect(await reopened.readSectionText(section)).toBe('!figure{f-example}');
    expect(await reopened.objectCaption(section, 'figure', FIGURE)).toBe('Figure notes');
  });

  it('keeps different legacy captions for each placement of a figure or table', async () => {
    const { p, s } = await open();
    await addFigure(p, s);
    await p.writeTable(s, newTable(TABLE, 1, 1));
    const text = '!table{t-example} First table caption\n!figure{f-example} First figure caption\n!table{t-example} Second table caption\n!figure{f-example} Second figure caption\n!table{t-example}';
    await p.writeSectionText(s, text);
    await p.liftSectionCaptions(s);
    expect(await p.readSectionText(s)).toBe(text);
    expect((await compile(p, s)).targets.map((t) => t.caption)).toEqual([
      'First table caption', 'First figure caption', 'Second table caption', 'Second figure caption', '',
    ]);
  });

  it.each(['f:pilot', '__proto__'])('migrates an existing figure with JSON key %s', async (id) => {
    const { p, s } = await open();
    await addFigure(p, s, id);
    await p.writeSectionText(s, `!figure{${id}} Figure notes`);
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect(await p.readSectionText(s)).toBe(`!figure{${id}}`);
    expect(await p.objectCaption(s, 'figure', id)).toBe('Figure notes');
    expect(Object.prototype).not.toHaveProperty('caption');
  });

  it('moves Live Preview formatting and links to the caption sources', async () => {
    const { folder, p, s } = await open();
    await addFigure(p, s);
    await p.writeTable(s, newTable(TABLE, 1, 1));
    await p.writeSectionText(s, 'Shared words.\n!table{t-example} Shared words.\n!figure{f-example} Figure notes');
    const src = sectionSrc(s.id);
    const printed = 'Shared words.\nShared words.\nFigure notes';
    const link = 'https://example.org/';
    const tableAt = printed.lastIndexOf('Shared');
    const figureAt = printed.indexOf('Figure notes');
    const linked = addFormat([], src, printed, tableAt, tableAt + 'Shared'.length, { link });
    const formats = addFormat(linked, src, printed, figureAt, printed.length, { color: '#0055aa' });
    await p.folder.writeText(PREVIEW_FORMAT_FILE, previewFormatsJson(formats));
    const before = await compile(p, s);
    expect(before.doc.runs.filter((r) => r.link === link).map((r) => r.text).join('')).toBe('Shared');
    expect(before.doc.runs.filter((r) => r.color === '#0055aa').map((r) => r.text).join('')).toBe('Figure notes');

    const guard = folder.beforeChange;
    folder.beforeChange = async (path) => {
      if (path === PREVIEW_FORMAT_FILE) throw new Error('Could not save formatting');
      await guard?.(path);
    };
    await expect(p.liftSectionCaptions(s)).rejects.toThrow('Could not save formatting');
    folder.beforeChange = guard;
    expect((await compile(p, s)).doc.runs).toEqual(before.doc.runs);

    await p.liftSectionCaptions(s);
    const after = await compile(p, s);
    expect(after.doc.runs).toEqual(before.doc.runs);
    expect((await readPreviewFormats(p.folder)).map((f) => f.src)).toEqual([
      captionSrc(s.id, 'table', TABLE), captionSrc(s.id, 'figure', FIGURE),
    ]);
  });

  it.each(['table', 'figure'] as const)('restores a legacy %s caption starting with a heading marker', async (kind) => {
    const { p, s } = await open();
    const id = kind === 'table' ? TABLE : FIGURE;
    if (kind === 'table') await p.writeTable(s, newTable(TABLE, 1, 1));
    else await addFigure(p, s);
    await p.writeSectionText(s, `!align{right} !${kind}{${id}} # of runs`);
    await p.deleteTextObject(s, kind, id);
    const [entry] = await listTrash(p);
    await restoreFromTrash(p, entry.id);
    expect(await p.objectCaption(s, kind, id)).toBe('\\# of runs');
    expect((await compile(p, s)).targets[0].caption).toBe('# of runs');
  });

  it.each(['!table{t-example}  B', '!table{t-example} B ', '!table{t-example} B\\ '])('keeps a short caption’s Live Preview formatting and spaces, its line %j', async (line) => {
    const { p, s } = await open();
    await p.writeTable(s, newTable(TABLE, 1, 1));
    await p.writeSectionText(s, `Before.\n${line}`);
    // (the section's printed text: the caption as its line prints it, an escaped space a space)
    const printed = `Before.\n${line.slice('!table{t-example} '.length).replace('\\ ', ' ')}`;
    const at = printed.lastIndexOf('B');
    await p.folder.writeText(PREVIEW_FORMAT_FILE, previewFormatsJson(addFormat([], sectionSrc(s.id), printed, at, at + 1, { color: '#0055aa' })));
    const before = await compile(p, s);
    expect(before.doc.runs.filter((r) => r.color === '#0055aa').map((r) => r.text)).toEqual(['B']);
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect(await p.readSectionText(s)).toBe('Before.\n!table{t-example}');
    expect((await compile(p, s)).doc.runs).toEqual(before.doc.runs);
  });

  it('still moves the caption when its Live Preview formatting can’t be re-keyed, leaving the formatting as it was', async () => {
    const { p, s } = await open();
    await p.writeTable(s, newTable(TABLE, 1, 1));
    await p.writeSectionText(s, 'Before.\n!table{t-example} Table notes');
    const printed = 'Before.\nTable notes';
    const raw = previewFormatsJson(addFormat([], sectionSrc(s.id), printed, 0, 6, { color: '#0055aa' }));
    await p.folder.writeText(PREVIEW_FORMAT_FILE, raw);
    // (the compile that re-keys the formatting fails: the text read again for it can't be)
    const read = p.readSectionText.bind(p);
    const spy = vi.spyOn(p, 'readSectionText').mockImplementationOnce(read).mockRejectedValue(new Error('Could not compile'));
    try {
      expect(await p.liftSectionCaptions(s)).toBe(true);
      expect(spy.mock.calls.length).toBeGreaterThan(1);
    } finally { spy.mockRestore(); }
    expect(await p.readSectionText(s)).toBe('Before.\n!table{t-example}');
    expect(await p.objectCaption(s, 'table', TABLE)).toBe('Table notes');
    expect(await p.folder.readText(PREVIEW_FORMAT_FILE)).toBe(raw);
    // (and the text's next change saves)
    await p.writeSectionText(s, 'After.\n!table{t-example}');
    expect(await p.liftSectionCaptions(s)).toBe(false);
  });

  it('moves a caption shared by two placements that differ only in spaces after it', () => {
    const got = liftCaptions('!table{t-1} Yields\nText.\n!table{t-1} Yields ', () => ({}));
    expect(got.text).toBe('!table{t-1}\nText.\n!table{t-1}');
    expect(got.captions).toEqual([{ kind: 'table', id: 't-1', caption: 'Yields' }]);
  });

  it('keeps a figure added while another figure of the section is being saved', async () => {
    const { folder, p, s } = await open();
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const [, added] = await Promise.all([
      p.setFigureEntry(s, 'f-first', { file: 'images/first.svg', caption: 'First' }),
      p.addTextFigure(s, svg, 'svg'),
    ]);
    const reopened = await SiProject.open(folder);
    const figs = reopened.section(s.id).data.figures as Json;
    expect(Object.keys(figs).sort()).toEqual(['f-first', added].sort());
    expect(Object.keys(s.data.figures as Json).sort()).toEqual(['f-first', added].sort());
  });
});

describe('the section text box’s tags', () => {
  const host = (refused: string[] = []) => ({
    label: (r: string) => r, changed: () => {}, refused: (m: string) => { refused.push(m); },
    objectTitle: (kind: 'figure' | 'table') => placeholderText(kind, ''),
  });

  it('keeps a blank line made with Enter on the empty line beside a tag', () => {
    const box = new SiRichBox('!table{t-1}', host(), true);
    document.body.replaceChildren(box.el);
    const gap = box.el.lastElementChild as HTMLElement;
    expect(gap.className).toBe('si-gap');
    // (what a browser leaves after Enter: a copy of the line's div, its class too, the caret in it)
    const copy = gap.cloneNode(false) as HTMLElement;
    copy.append(document.createElement('br'));
    gap.after(copy);
    getSelection()!.collapse(copy, 0);
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertParagraph' }));
    expect(box.text).toBe('!table{t-1}\n');
    box.dispose();
    box.el.remove();
  });

  it('keeps a typed line beside a tag, and the blank line, after Enter at its start', () => {
    const box = new SiRichBox('!table{t-1}', host(), true);
    document.body.replaceChildren(box.el);
    const gap = box.el.lastElementChild as HTMLElement;
    gap.textContent = 'Typed.';
    // (Enter at the start: the browser's copy of the line, empty, before it; the caret stays in the typed half)
    const copy = gap.cloneNode(false) as HTMLElement;
    copy.append(document.createElement('br'));
    gap.before(copy);
    getSelection()!.collapse(gap, 0);
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertParagraph' }));
    expect(box.text).toBe('!table{t-1}\n\nTyped.');
    box.dispose();
    box.el.remove();
  });

  it('lets Bold, Italic and Underline through over a selection holding a tag, and still refuses deleting it', () => {
    const refused: string[] = [];
    const box = new SiRichBox('One.\n!table{t-1}\nTwo.', host(refused), true);
    document.body.replaceChildren(box.el);
    const r = document.createRange();
    r.selectNodeContents(box.el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    for (const inputType of ['formatBold', 'formatItalic', 'formatUnderline']) {
      const e = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true });
      box.el.dispatchEvent(e);
      expect(e.defaultPrevented, inputType).toBe(false);
    }
    expect(refused).toEqual([]);
    // (other formatting, such as an indent, would change the tag's line: still refused)
    const indent = new InputEvent('beforeinput', { inputType: 'formatIndent', cancelable: true, bubbles: true });
    box.el.dispatchEvent(indent);
    expect(indent.defaultPrevented).toBe(true);
    const del = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true, bubbles: true });
    box.el.dispatchEvent(del);
    expect(del.defaultPrevented).toBe(true);
    box.dispose();
    box.el.remove();
  });
});

describe('a Custom section’s page', () => {
  const FIXTURE = join(__dirname, 'fixtures', 'si-example');
  const SECTION = 's-c1aa3466', FIXTURE_TABLE = 't-1ece4eb2';
  const OLD_CAPTION = 'Optimization of the reduction of 4′-bromoacetophenone';
  const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

  async function page(extra = ''): Promise<{ mode: SiMode; p: SiProject; j: JournalFolder; s: SiSection; text: string }> {
    const f = new MemoryFolder('Example');
    const walk = (dir: string): void => {
      for (const n of readdirSync(dir)) {
        const x = join(dir, n);
        if (statSync(x).isDirectory()) walk(x);
        else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
      }
    };
    walk(FIXTURE);
    const j = new JournalFolder(f);
    const p = await SiProject.open(j);
    const s = p.section(SECTION);
    if (extra) {
      await p.writeTable(s, newTable(TABLE, 1, 1));
      await p.writeSectionText(s, `${await p.readSectionText(s)}\n${extra}`);
    }
    await j.clear();
    const text = await p.readSectionText(s);
    document.body.innerHTML = '<div id="work"></div>';
    try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
    const base: Record<string, unknown> = {
      flash: () => {}, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
      analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    };
    const mode = new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick: { kind: 'section', id: SECTION } } } as never);
    for (let i = 0; i < 100 && !tables(mode).length; i++) await tick(10);
    return { mode, p, j, s, text };
  }
  const tables = (mode: SiMode): SiTableEditor[] => (mode as unknown as { tables: SiTableEditor[] }).tables;

  it('draws the tables again in their new order when a tag is dragged', async () => {
    const { mode, p } = await page('!table{t-example}');
    expect(tables(mode).map((t) => t.id)).toEqual([FIXTURE_TABLE, TABLE]);
    const box = (mode as unknown as { boxes: SiRichBox[] }).boxes.find((b) => b.el.querySelector('.si-object-tag'))!;
    const lines = [...box.el.children] as HTMLElement[];
    // (jsdom lays nothing out: each line's box is given by hand, 20 px a line)
    lines.forEach((l, i) => { l.getBoundingClientRect = () => ({ top: i * 20, height: 20, bottom: i * 20 + 20, left: 0, right: 100, width: 100, x: 0, y: i * 20, toJSON: () => ({}) }); });
    const tag = box.el.querySelector('[data-table="t-example"] .si-object-tag')!;
    const fire = (target: EventTarget, type: string, y: number): void => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: y })); };
    const y = lines.indexOf(tag.parentElement as HTMLElement) * 20 + 5;
    fire(tag, 'pointerdown', y);
    fire(window, 'pointermove', 1);
    fire(window, 'pointerup', 1);
    await mode.saved(p);
    for (let i = 0; i < 100 && tables(mode)[0]?.id !== TABLE; i++) await tick(10);
    expect(tables(mode).map((t) => t.id)).toEqual([TABLE, FIXTURE_TABLE]);
  });

  it('moves an older caption and saves one typed in the table’s Caption box as one step of Undo', async () => {
    const { mode, p, j, s, text } = await page();
    expect(text).toContain(`!table{${FIXTURE_TABLE}} ${OLD_CAPTION}`);
    const caption = (tables(mode)[0] as unknown as { captionBox: SiRichBox }).captionBox;
    expect(caption.text).toBe(OLD_CAPTION);
    caption.el.textContent = 'Reduction of acetophenone';
    caption.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
    caption.commit();
    await mode.saved(p);
    await tables(mode)[0].settled();
    expect(await p.objectCaption(s, 'table', FIXTURE_TABLE)).toBe('Reduction of acetophenone');
    expect((await p.readSectionText(s)).split('\n')).toContain(`!table{${FIXTURE_TABLE}}`);
    expect(j.history(false)).toBe('Edit');
    // (the text box, typed in next, never writes the old caption back on its line)
    const box = (mode as unknown as { boxes: SiRichBox[] }).boxes.find((b) => b.el.querySelector('.si-object-tag'))!;
    expect(box.text.split('\n')).toContain(`!table{${FIXTURE_TABLE}}`);
    expect(box.el.querySelector('.si-object-tag')!.textContent).toContain('Reduction of acetophenone');
    const first = box.el.firstElementChild as HTMLElement;
    first.append(' More.');
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '.' }));
    box.commit();
    await mode.saved(p);
    const typed = await p.readSectionText(s);
    expect(typed).toContain('More.');
    expect(typed).not.toContain(OLD_CAPTION);
    expect(await p.objectCaption(s, 'table', FIXTURE_TABLE)).toBe('Reduction of acetophenone');
    await j.undo();
    expect(await j.undo()).toBe('Edit');
    expect(await p.readSectionText(s)).toBe(text);
    expect(await p.objectCaption(s, 'table', FIXTURE_TABLE)).toBeNull();
  });
});
