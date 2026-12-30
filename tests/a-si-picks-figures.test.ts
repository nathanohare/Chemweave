// @vitest-environment jsdom
//
// SI Project, decisions of 2026-12-21 (maintainer): a figure whose picture is missing prints its
// caption; a copied and pasted figure is a figure of its own; an X-ray structure can be put under
// its compound; any number of spaces after an alignment; Delete at each place of a figure or table.
// The projects are built here (and from tests/fixtures/si-example, written by hand); textbook chemistry.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, TRASH_DIR, type Json, type SiSection } from '../src/si/project';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { isObjectLine, parseMarkup, writeMarkup } from '../src/si/markup';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { EDIT_KEY } from '../src/si/picture-edit';
import { figureKey, ownPlacement, storeOwnPlacement } from '../src/si/placement';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { plainText } from '../src/richtext';
import { SiRichBox, type FigureCopy, type SiRichHost } from '../src/ui/si-rich';
import type { SiMode } from '../src/ui/si-mode';

const asked: { text: string }[] = [];
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  askChoice: vi.fn(async (_t: string, text: string, options: { value: string; primary?: boolean }[]) => { asked.push({ text }); return (options.find((o) => o.primary) ?? options[0]).value; }),
}));

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; asked.length = 0; document.body.innerHTML = ''; });

const host: CompileHost = { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) };
/** A PNG's signature and header chunk only (PNG specification, 5.2 and 11.2.2), 40 × 30 pixels; `mark` tells one from another. */
function png(mark = 0): Uint8Array {
  const b = new Uint8Array(34);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, 8, 6]);
  b[33] = mark;
  return b;
}
const enc = (t: string): Uint8Array => new TextEncoder().encode(t);

/** A project with a Custom section "Methods" and one figure (f, its caption "Apparatus") in it. */
async function figureProject(text: (fig: string) => string = (f) => `Before.\n!figure{${f}}\nAfter.`) {
  const f = new MemoryFolder('Example');
  const p0 = await SiProject.create(f, 'Example SI');
  const s0 = await p0.addSection('text', 'Methods');
  const fig = await p0.addTextFigure(s0, png(1), 'png');
  await p0.setFigureEntry(s0, fig, { ...(s0.data.figures as Record<string, Json>)[fig], caption: 'Apparatus' });
  await p0.writeSectionText(s0, text(fig));
  const j = new JournalFolder(f);
  const p = await SiProject.open(j);
  return { f, j, p, s: p.section(s0.id), fig };
}
const figs = (s: SiSection): Record<string, Json> => s.data.figures as Record<string, Json>;
const fileOf = (s: SiSection, id: string): string => `${s.folder}/${String(figs(s)[id].file)}`;

async function openMode(p: SiProject, s: SiSection, over: Record<string, unknown> = {}): Promise<SiMode> {
  const mode = makeMode(over);
  const tab = tabOf(p);
  tab.sheetState = { pick: { kind: 'section', id: s.id } };
  show(mode, tab);
  await tick(80);
  return mode;
}
const boxEl = (): HTMLElement => document.querySelector<HTMLElement>('.si-rich.si-multi')!;
const tags = (): HTMLElement[] => [...boxEl().querySelectorAll<HTMLElement>('.si-object-line')];

class Clip {
  constructor(readonly data: Record<string, string> = {}) {}
  getData(t: string): string { return this.data[t] ?? ''; }
  setData(t: string, v: string): void { this.data[t] = v; }
  get types(): string[] { return Object.keys(this.data); }
  readonly files = []; readonly items = [];
}
function fire(el: HTMLElement, type: 'copy' | 'cut' | 'paste', clip: Clip): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: clip });
  el.dispatchEvent(e);
  return e;
}
function select(from: Node, a: number, to: Node = from, b = a): void {
  const r = document.createRange();
  r.setStart(from, a); r.setEnd(to, b);
  const sel = getSelection()!;
  sel.removeAllRanges(); sel.addRange(r);
}
const lineWith = (box: HTMLElement, t: string): HTMLElement => [...box.children].find((x) => x.textContent === t) as HTMLElement;

describe('a Custom section’s figure whose picture can’t be printed', () => {
  const print = async (p: SiProject): Promise<{ text: string; notes: string[] }> => { const got = await compileSi(p, host); return { text: plainText(got.doc.runs), notes: got.notes }; };

  it.each([
    ['is missing', async (f: MemoryFolder, s: SiSection, id: string) => { f.files.delete(fileOf(s, id)); }, /is no longer in the project/],
    ['can’t be read', async (f: MemoryFolder, s: SiSection, id: string) => { f.files.set(fileOf(s, id), enc('not a picture')); }, /could not be read as a picture/],
    ['has no name', async (_f: MemoryFolder, s: SiSection, id: string) => { delete figs(s)[id].file; }, /no longer in the project/],
  ])('prints “Picture missing” over its caption when it %s, and the numbers after it stay', async (_what, spoil, note) => {
    const { f, p, s, fig } = await figureProject();
    const second = await p.addTextFigure(s, png(2), 'png');
    await p.setFigureEntry(s, second, { ...figs(s)[second], caption: 'Flask' });
    await p.writeSectionText(s, `See @{${second}}.\n!figure{${fig}}\nBetween.\n!figure{${second}}`);
    const whole = await print(p);
    expect(whole.text).not.toContain('Picture missing');
    expect(whole.text).toMatch(/Figure S1\..*Apparatus/);
    await spoil(f, s, fig);
    const got = await print(p);
    expect(got.text).toMatch(/Picture missing\n.*Figure S1\..*Apparatus/);
    expect(got.text).toMatch(/Figure S2\..*Flask/);
    expect(got.text).toContain('See Figure S2.');
    expect(got.text.split('Picture missing')).toHaveLength(2);
    expect(got.notes.some((n) => note.test(n) && n.includes('“Picture missing” is printed in its place'))).toBe(true);
  });

  it('is so for a TIFF, which can’t be placed yet', async () => {
    const { p, s, fig } = await figureProject();
    // (a TIFF's first bytes, little-endian: TIFF 6.0, section 2)
    figs(s)[fig].file = await p.addSectionPicture(s, 'scan.tif', new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0]));
    await p.saveSection(s);
    const got = await print(p);
    expect(got.text).toMatch(/Picture missing\n.*Apparatus/);
    expect(got.notes.join('\n')).toMatch(/TIFF pictures are not placed.*“Picture missing” is printed/);
  });

  it('is so for an older project’s picture line, with its words', async () => {
    const { p, s } = await figureProject(() => '!image{images/gone.png} An old photograph');
    void s;
    const got = await print(p);
    expect(got.text).toMatch(/Picture missing\n.*An old photograph/);
    expect(got.notes.join('\n')).toMatch(/gone\.png is no longer in the project; “Picture missing” is printed/);
  });
});

describe('spaces between an alignment and an object', () => {
  it('any number places a table, a figure and a picture', () => {
    for (const gap of ['', ' ', '  ', '      ']) {
      expect(parseMarkup(`!align{center}${gap}!table{t-1}`)[0]).toMatchObject({ align: 'center', table: 't-1', runs: [] });
      expect(parseMarkup(`!align{right}${gap}!figure{f-1} Flask`)[0]).toMatchObject({ align: 'right', figure: 'f-1', runs: [{ text: 'Flask' }] });
      expect(parseMarkup(`!align{center}${gap}!image{images/a.png}`)[0]).toMatchObject({ align: 'center', image: 'images/a.png' });
    }
    expect(writeMarkup(parseMarkup('!align{right}   !table{t-1}'))).toBe('!align{right} !table{t-1}');
    // (and the Live Preview sees such a line as the object's, never to be typed over)
    expect(['!align{center}!figure{f-1}', '!align{center}   !figure{f-1}', '!align{center}   Text'].map(isObjectLine)).toEqual([true, true, false]);
  });

  it('spaces before ordinary text stay the text’s', () => {
    expect(parseMarkup('!align{center}   Text')[0]).toMatchObject({ align: 'center', runs: [{ text: '  Text' }] });
    // (escaped: text, not a table)
    expect(parseMarkup('!align{center}   \\!table{t-1}')[0].table).toBeUndefined();
  });

  it('prints the figure, and Delete finds its line', async () => {
    const { p, s, fig } = await figureProject((f) => `One.\n!align{center}    !figure{${f}}\nTwo.`);
    expect(plainText((await compileSi(p, host)).doc.runs)).toMatch(/Figure S1\..*Apparatus/);
    await p.deleteTextObject(s, 'figure', fig);
    expect(await p.readSectionText(s)).toBe('One.\nTwo.');
  });
});

describe('a copied figure', () => {
  it('whose caption is still in its line, as an older project has it, keeps it', async () => {
    const { p, s, fig } = await figureProject((f) => `!figure{${f}} Apparatus **A**`);
    const entry = { ...figs(s)[fig] };
    delete entry.caption;
    await p.setFigureEntry(s, fig, entry);
    await p.copyTextFigure(s, fig, s, 'f-copy0002');
    expect(figs(s)['f-copy0002'].caption).toBe('Apparatus **A**');
  });
  it('is a figure of its own: its own file, its caption, width, crop and place; a typed label stays with the first', async () => {
    const { f, p, s, fig } = await figureProject();
    const original = String(figs(s)[fig].file);
    const shown = await p.addSectionPicture(s, 'cropped.png', png(7));
    await p.setFigureEntry(s, fig, { ...figs(s)[fig], file: shown, width: 6, label: 'Figure X', [EDIT_KEY]: { original, copy: shown, crop: { l: 0.1, t: 0, r: 0, b: 0 }, rotate: 90 } });
    storeOwnPlacement(p.settings, figureKey(fig), { wrap: 'square' } as never);
    await p.saveSettings();
    await p.copyTextFigure(s, fig, s, 'f-copy0001');
    const a = figs(s)[fig], b = figs(s)['f-copy0001'];
    expect(b).toMatchObject({ caption: 'Apparatus', width: 6 });
    expect(b.label).toBeUndefined();
    expect(a.label).toBe('Figure X');
    expect(b.file).not.toBe(a.file);
    expect(f.files.get(fileOf(s, 'f-copy0001'))).toEqual(png(7));
    const ea = a[EDIT_KEY] as Json, eb = b[EDIT_KEY] as Json;
    expect(eb.original).not.toBe(ea.original);
    expect(f.files.get(`${s.folder}/${String(eb.original)}`)).toEqual(png(1));
    expect(eb).toMatchObject({ crop: ea.crop, rotate: 90 });
    expect(ownPlacement(p.settings, figureKey('f-copy0001'))).toEqual(ownPlacement(p.settings, figureKey(fig)));
  });

  it('keeps its picture when either is deleted, and one Restore brings the other back', async () => {
    for (const first of [true, false]) {
      const { f, p, s, fig } = await figureProject();
      await p.copyTextFigure(s, fig, s, 'f-copy0001');
      await p.writeSectionText(s, `!figure{${fig}}\n!figure{f-copy0001}`);
      const [gone, left] = first ? [fig, 'f-copy0001'] : ['f-copy0001', fig];
      await p.deleteTextObject(s, 'figure', gone);
      expect(f.files.get(fileOf(s, left))).toEqual(png(1));
      const item = (await listTrash(p)).find((x) => x.name !== '')!;
      await restoreFromTrash(p, item.id);
      await p.reload();
      const again = p.section(s.id);
      expect(f.files.get(fileOf(again, gone))).toEqual(png(1));
      expect(f.files.get(fileOf(again, left))).toEqual(png(1));
    }
  });

  it('a picture two older figures share is left with the other when one is deleted', async () => {
    const { f, p, s, fig } = await figureProject();
    await p.setFigureEntry(s, 'f-shared01', { file: figs(s)[fig].file, caption: 'Same picture' });
    await p.writeSectionText(s, `!figure{${fig}}\n!figure{f-shared01}`);
    await p.deleteTextObject(s, 'figure', fig);
    expect(f.files.get(fileOf(s, 'f-shared01'))).toEqual(png(1));
    // (and the deleted one's picture is in the Trash, for Restore)
    expect([...f.files].some(([k, v]) => k.startsWith(TRASH_DIR) && k.endsWith('.png') && v.length === png().length)).toBe(true);
  });

  it('is there after the project is reopened, and in its .chemsi file', async () => {
    const { f, p, s, fig } = await figureProject();
    await p.copyTextFigure(s, fig, s, 'f-copy0001');
    await p.writeSectionText(s, `!figure{${fig}}\n!figure{f-copy0001}`);
    for (const folder of [f, unpackToMemory(packMemory(f), 'Example.chemsi')]) {
      const q = await SiProject.open(folder);
      const t = q.section(s.id);
      expect(figs(t)['f-copy0001']).toEqual(figs(s)['f-copy0001']);
      expect(folder.files.get(fileOf(t, 'f-copy0001'))).toEqual(png(1));
      expect(plainText((await compileSi(q, host)).doc.runs)).toMatch(/Figure S1\..*Apparatus[\s\S]*Figure S2\..*Apparatus/);
    }
  });
});

describe('Copy and Paste of a figure in a Custom section’s text', () => {
  it('pastes a new figure with its own number and picture, in one step of Undo', async () => {
    const { f, j, p, s, fig } = await figureProject();
    const mode = await openMode(p, s);
    const clip = new Clip();
    select(lineWith(boxEl(), 'Before.').firstChild!, 0, lineWith(boxEl(), 'After.').firstChild!, 0);
    expect(fire(boxEl(), 'copy', clip).defaultPrevented).toBe(true);
    expect(clip.data['text/plain']).toContain('Apparatus');
    const files = new Set(f.files.keys());
    const after = lineWith(boxEl(), 'After.').firstChild!;
    select(after, 6);
    fire(boxEl(), 'paste', clip);
    await mode.saved(p);
    const lines = (await p.readSectionText(s)).split('\n');
    expect(lines.slice(0, 3)).toEqual(['Before.', `!figure{${fig}}`, 'After.Before.']);
    const copy = parseMarkup(lines[3])[0].figure!;
    expect(copy).not.toBe(fig);
    expect(figs(s)[copy].caption).toBe('Apparatus');
    expect(fileOf(s, copy)).not.toBe(fileOf(s, fig));
    expect(f.files.get(fileOf(s, copy))).toEqual(png(1));
    // (editing one leaves the other)
    await j.undo();
    await p.reload();
    expect(await p.readSectionText(p.section(s.id))).toBe(`Before.\n!figure{${fig}}\nAfter.`);
    expect(Object.keys(figs(p.section(s.id)))).toEqual([fig]);
    expect([...f.files.keys()].filter((k) => k.startsWith('sections/') && !files.has(k))).toEqual([]);
  });

  it('saves the text when a figure of the section that is not in it is pasted back', async () => {
    const { p, s, fig } = await figureProject();
    const mode = await openMode(p, s), clip = new Clip();
    select(lineWith(boxEl(), 'Before.').firstChild!, 0, lineWith(boxEl(), 'After.').firstChild!, 0);
    fire(boxEl(), 'copy', clip);
    for (const t of tags()) t.remove();
    select(lineWith(boxEl(), 'After.').firstChild!, 6);
    fire(boxEl(), 'paste', clip);
    await mode.saved(p);
    expect((await p.readSectionText(s)).split('\n')).toEqual(['Before.', 'After.Before.', `!figure{${fig}}`]);
    expect(Object.keys(figs(s))).toEqual([fig]);
  });

  it('is not another version’s figure of the same id: only one copied from this project, or the same in both, is pasted', async () => {
    for (const [mark, want] of [
      [(_: string, sum: string) => `o-other ${sum}x`, 1], [(_: string, sum: string) => `o-other ${sum}`, 2], [(open: string) => `${open} changed`, 2],
    ] as [(open: string, sum: string) => string, number][]) {
      const { p, s } = await figureProject();
      const mode = await openMode(p, s);
      const clip = new Clip(), all = [...boxEl().children];
      select(all[0], 0, all[all.length - 1], 1);
      fire(boxEl(), 'copy', clip);
      const html = clip.data['text/html'], [was, open, sum] = /data-figure-mark="([^ "]+) ([^"]+)"/.exec(html)!;
      const typed: string[] = [];
      Object.assign(document, { execCommand: (_c: string, _ui: boolean, t: string) => { typed.push(t); return true; } });
      try {
        select(lineWith(boxEl(), 'After.').firstChild!, 6);
        fire(boxEl(), 'paste', new Clip({ 'text/html': html.replace(was, `data-figure-mark="${mark(open, sum)}"`), 'text/plain': 'x' }));
        await mode.saved(p);
      } finally { delete (document as { execCommand?: unknown }).execCommand; }
      // (another version's: its caption's words, as for another project's)
      expect([Object.keys(figs(s)).length, typed.length + 1]).toEqual([want, 3 - want]);
      document.body.replaceChildren();
    }
  });

  it('pasted in another section goes there with its picture; one gone from the project pastes nothing new', async () => {
    const { f, p, s, fig } = await figureProject();
    const other = await p.addSection('text', 'Results');
    await p.writeSectionText(other, 'Here.');
    const mode = await openMode(p, other);
    select(lineWith(boxEl(), 'Here.').firstChild!, 5);
    fire(boxEl(), 'paste', new Clip({ 'text/html': `<div class="si-object si-object-line" data-figure="${fig}"><span>Figure S1. Apparatus</span></div>`, 'text/plain': 'x' }));
    await mode.saved(p);
    const copy = parseMarkup((await p.readSectionText(other)).split('\n')[1])[0].figure!;
    expect(f.files.get(fileOf(other, copy))).toEqual(png(1));
    expect(await p.readSectionText(s)).toContain(`!figure{${fig}}`);
  });
});

describe('the text box', () => {
  const make = (text: string, where: Record<string, 'here' | 'other'>): { box: SiRichBox; got: { text: string; copies: FigureCopy[] }[]; refused: string[] } => {
    const got: { text: string; copies: FigureCopy[] }[] = [], refused: string[] = [];
    const h: SiRichHost = {
      label: () => '2a', changed: () => {}, objectTitle: (k, id) => `[${k} ${id}]`, refused: (m) => { refused.push(m); },
      figureFrom: (id) => where[id] ?? null, pasteFigures: (t, copies) => { got.push({ text: t, copies }); },
    };
    const box = new SiRichBox(text, h);
    document.body.append(box.el);
    return { box, got, refused };
  };
  const fig = (id: string, words = ''): string => `<div class="si-object${words ? '' : ' si-object-line'}" data-figure="${id}">${words || 'tag'}</div>`;

  it('a figure cut from the text and pasted back is the same figure, moved', () => {
    const { box, got } = make('One.\nTwo.', { 'f-1': 'here' });
    select(lineWith(box.el, 'Two.').firstChild!, 4);
    fire(box.el, 'paste', new Clip({ 'text/html': fig('f-1', '<b>Flask</b>') }));
    expect(got).toEqual([{ text: 'One.\nTwo.\n!figure{f-1} **Flask**', copies: [] }]);
  });

  it('pasted twice, only the first is the figure cut', () => {
    const { box, got } = make('One.', { 'f-1': 'here' });
    select(lineWith(box.el, 'One.').firstChild!, 4);
    fire(box.el, 'paste', new Clip({ 'text/html': fig('f-1') + fig('f-1') }));
    expect(got[0].copies).toHaveLength(1);
    expect(got[0].text).toBe(`One.\n!figure{f-1}\n!figure{${got[0].copies[0].id}}`);
  });

  it('pastes in the middle of a line, with the text around it, and gives an older line’s caption', () => {
    const { box, got } = make('# Heading\nLeft right', { 'f-1': 'other' });
    select(lineWith(box.el, 'Left right').firstChild!, 5);
    fire(box.el, 'paste', new Clip({ 'text/html': `<div>new <b>words</b></div>${fig('f-1', 'A <i>flask</i>')}<div>last</div>` }));
    const [{ text, copies }] = got;
    expect(copies).toEqual([{ from: 'f-1', id: copies[0].id, caption: 'A *flask*' }]);
    expect(text.split('\n')).toEqual(['# Heading', 'Left new **words**', `!figure{${copies[0].id}}`, 'lastright']);
  });

  it('keeps text typed after everything was deleted, which has no line of its own', () => {
    for (const [html, at, want] of [
      ['New text', 3, ['New', '!figure{*}', ' text']], ['New text', 8, ['New text', '!figure{*}']],
      ['New <b>text</b>', 4, ['New ', '!figure{*}', '**text**']], ['New text<div>Next</div>', 8, ['New text', '!figure{*}', 'Next']],
    ] as [string, number, string[]][]) {
      const { box, got } = make('Old', { 'f-1': 'other' });
      box.el.innerHTML = html;
      select(box.el.firstChild!, at);
      fire(box.el, 'paste', new Clip({ 'text/html': fig('f-1') }));
      expect(got[0].text.replace(got[0].copies[0].id, '*').split('\n').map((x) => x.trim()), html).toEqual(want.map((x) => x.trim()));
      box.el.remove();
    }
  });

  it('pastes after a figure whose line the caret is in, and on an empty line in its place', () => {
    const { box, got } = make('A\n\nB', { 'f-1': 'other' });
    select(box.el.children[1], 0);
    fire(box.el, 'paste', new Clip({ 'text/html': fig('f-1') }));
    expect(got[0].text).toBe(`A\n!figure{${got[0].copies[0].id}}\nB`);
  });

  it('keeps a figure’s tag that is selected: neither typed over by a paste nor cut', () => {
    const { box, got, refused } = make('A\n!figure{f-1}\nB', { 'f-1': 'here' });
    select(lineWith(box.el, 'A').firstChild!, 0, lineWith(box.el, 'B').firstChild!, 1);
    fire(box.el, 'paste', new Clip({ 'text/html': fig('f-1') }));
    const cut = new Clip();
    expect(fire(box.el, 'cut', cut).defaultPrevented).toBe(true);
    expect(cut.types).toEqual([]);
    expect(got).toEqual([]);
    expect(refused).toHaveLength(2);
    expect(box.text).toBe('A\n!figure{f-1}\nB');
  });

  it('a line copied only in part is its words, not its figure', () => {
    const { box } = make('A\n!figure{f-1} A long caption\nB', { 'f-1': 'here' });
    const line = lineWith(box.el, 'A long caption').firstChild!;
    const clip = new Clip();
    select(line, 7, lineWith(box.el, 'B').firstChild!, 1);
    expect(fire(box.el, 'copy', clip).defaultPrevented).toBe(false);
    select(lineWith(box.el, 'A').firstChild!, 0, line, 14);
    expect(fire(box.el, 'copy', clip).defaultPrevented).toBe(true);
    expect(clip.data['text/html']).toContain('data-figure="f-1"');
  });

  it('isn’t copied with the paragraph above it, whose selection ends where it starts', () => {
    const { box } = make('A paragraph\n!figure{f-1}\nB', { 'f-1': 'here' });
    const clip = new Clip();
    select(lineWith(box.el, 'A paragraph').firstChild!, 0, box.el.children[1], 0);
    fire(box.el, 'copy', clip);
    expect(clip.data['text/html'] ?? '').not.toContain('data-figure');
  });

  it('in the middle of a line is pasted on a line of its own; a table’s tag and a figure’s card are no text', () => {
    const { box, got } = make('One.', { 'f-1': 'other' });
    select(lineWith(box.el, 'One.').firstChild!, 4);
    const table = '<div class="si-object si-object-line" data-table="t-1">[Table] - Yields</div>';
    fire(box.el, 'paste', new Clip({ 'text/html': `<div>5 ${fig('f-1').replace(/div/g, 'span')} 6</div>${table}<div class="si-card si-figure-card" data-figure="f-1">7</div>` }));
    expect(got).toHaveLength(1);
    const lines = got[0].text.split('\n');
    expect(lines).toContain(`!figure{${got[0].copies[0].id}}`);
    expect(got[0].copies).toHaveLength(1);
    expect(got[0].text).not.toMatch(/[\uE0F1\uE0F2]|\[Table\]/);
  });

  it('leaves a paste of a figure of another project as its words', () => {
    const { box, got } = make('A', {});
    document.execCommand = vi.fn(() => true);
    select(lineWith(box.el, 'A').firstChild!, 1);
    fire(box.el, 'paste', new Clip({ 'text/html': fig('f-9', 'A flask'), 'text/plain': 'A flask' }));
    expect(got).toEqual([]);
    expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'A flask');
  });
});

describe('Delete at a place in the text', () => {
  const rightClick = (el: HTMLElement): HTMLButtonElement[] => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    return [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')];
  };

  it.each(['figure', 'table'] as const)('takes the %s out of the place right-clicked, and it stays in the other', async (kind) => {
    const { f, j, p, s, fig } = await figureProject();
    const id = kind === 'figure' ? fig : await p.addTextTable(s, { header_rows: 0, columns: [], rows: [[{ text: 'A' }]], footnotes: [], caption: 'Yields' } as unknown as Json);
    const text = `!${kind}{${id}}\nOne.\n!${kind}{${id}}\nTwo.\n!${kind}{${id}}`;
    await p.writeSectionText(s, text);
    const mode = await openMode(p, s);
    expect(tags()).toHaveLength(3);
    const items = rightClick(tags()[1]);
    const name = kind === 'figure' ? 'Figure' : 'Table';
    expect(items.map((b) => b.textContent)).toEqual([`Go To ${name}`, ...(kind === 'figure' ? ['Copy Figure'] : []), `Delete ${name}`]);
    items[items.length - 1].click();
    await vi.waitFor(async () => expect(await p.readSectionText(s)).toBe(`!${kind}{${id}}\nOne.\nTwo.\n!${kind}{${id}}`), { timeout: 3000 });
    await mode.saved(p);
    expect(asked[0].text).toMatch(/placed 3 times in the text\. Delete this place\? It stays in its other places/);
    expect(kind === 'figure' ? f.files.has(fileOf(s, id)) : !!(await p.readTable(s, id))).toBe(true);
    await j.undo();
    expect(await p.readSectionText(s)).toBe(text);
  });

  it('the last place takes the figure with it, to the Trash', async () => {
    const { p, s, fig } = await figureProject();
    const mode = await openMode(p, s);
    rightClick(tags()[0]).find((b) => b.textContent === 'Delete Figure')!.click();
    await vi.waitFor(async () => expect(await p.readSectionText(s)).toBe('Before.\nAfter.'), { timeout: 3000 });
    await mode.saved(p);
    expect(figs(s)[fig]).toBeUndefined();
    expect(asked[0].text).toMatch(/Trash/);
  });

  it('is grayed out in a project open read-only', async () => {
    const { f, s } = await figureProject();
    const p = await SiProject.open(new JournalFolder(f), { readOnly: true });
    await openMode(p, p.section(s.id));
    expect(rightClick(tags()[0]).find((b) => b.textContent === 'Delete Figure')!.disabled).toBe(true);
  });

  it('a place that is no longer there is said, and nothing else goes', async () => {
    const { p, s, fig } = await figureProject((f) => `!figure{${f}}\n!figure{${f}}`);
    await expect(p.deleteTextObject(s, 'figure', fig, 2)).rejects.toThrow(/no longer in that place/);
    expect((await p.readSectionText(s)).split('\n')).toHaveLength(2);
  });
});

describe('Crystal Structure ▸ Under the Compound', () => {
  async function xrays(n: number): Promise<{ f: MemoryFolder; j: JournalFolder; p: SiProject; cid: string; ids: string[] }> {
    const { f, j, p } = await openProject();
    const cid = p.compounds[0].id;
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const s = await p.addSection('xray', `Crystal ${'CBA'[i]}`);
      s.data.compound = cid;
      await p.saveSection(s);
      ids.push(s.id);
    }
    return { f, j, p, cid, ids };
  }
  const under = (p: SiProject, cid: string): string[] => (p.anchored.get(cid) ?? []).map((s) => s.id);
  const button = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('[data-si-xray="under-compound"]')!;

  it('puts the structure under its compound and back, each one step of Undo', async () => {
    const { j, p, cid, ids } = await xrays(1);
    const mode = await openMode(p, p.section(ids[0]));
    expect(button().getAttribute('aria-pressed')).toBe('false');
    const inTree = p.top.map((s) => s.id);
    button().click();
    await vi.waitFor(() => expect(button().getAttribute('aria-pressed')).toBe('true'), { timeout: 3000 });
    await mode.saved(p);
    expect(under(p, cid)).toEqual(ids);
    expect(p.top.map((s) => s.id)).not.toContain(ids[0]);
    const q = await SiProject.open(j);
    expect(under(q, cid)).toEqual(ids);
    button().click();
    await vi.waitFor(() => expect(button().getAttribute('aria-pressed')).toBe('false'), { timeout: 3000 });
    await mode.saved(p);
    // (right after the compound's own section)
    const top = p.top.map((s) => s.id);
    let sec = p.section(p.compounds[0].sectionId);
    while (sec.parentId) sec = p.section(sec.parentId);
    expect(top.indexOf(ids[0])).toBe(top.indexOf(sec.id) + 1);
    await j.undo(); await p.reload();
    expect(under(p, cid)).toEqual(ids);
    await j.undo(); await p.reload();
    expect(under(p, cid)).toEqual([]);
    expect(p.top.map((s) => s.id)).toEqual(inTree);
  });

  it('several go in the order they were put there, and Move Up and Move Down change it, kept in the project and its .chemsi', async () => {
    const { f, p, cid, ids } = await xrays(3);
    for (const id of ids) await p.setXrayUnderCompound(id, true);
    expect(under(p, cid)).toEqual(ids);
    await p.reload();
    expect(under(p, cid)).toEqual(ids);
    const mode = await openMode(p, p.section(ids[2]));
    await mode.run('move-up');
    await mode.saved(p);
    const now = [ids[0], ids[2], ids[1]];
    expect(under(p, cid)).toEqual(now);
    await mode.run('move-down'); await mode.run('move-down');
    await mode.saved(p);
    expect(under(p, cid)).toEqual(ids);
    await mode.run('move-up'); await mode.saved(p);
    for (const folder of [f, unpackToMemory(packMemory(f), 'Example.chemsi')]) expect(under(await SiProject.open(folder), cid)).toEqual(now);
  });

  it('an older project’s structures with no order keep theirs (their names) until one is moved', async () => {
    const { p, cid, ids } = await xrays(2);
    for (const id of ids) { p.section(id).data.anchored = true; await p.saveSection(p.section(id)); }
    await p.reload();
    const byName = [ids[1], ids[0]];
    expect(under(p, cid)).toEqual(byName);
    expect(p.section(ids[0]).data.anchor_order).toBeUndefined();
    expect(await p.moveXrayUnder(ids[0], -1)).toBe(true);
    await p.reload();
    expect(under(p, cid)).toEqual(ids);
    expect(await p.moveXrayUnder(ids[0], -1)).toBe(false);
  });

  it('deleted and restored, it is under its compound again, in its place', async () => {
    const { p, cid, ids } = await xrays(2);
    for (const id of ids) await p.setXrayUnderCompound(id, true);
    await p.deleteSection(ids[0]);
    expect(under(p, cid)).toEqual([ids[1]]);
    const item = (await listTrash(p))[0];
    await restoreFromTrash(p, item.id);
    await p.reload();
    expect(under(p, cid)).toEqual(ids);
  });

  it('asks for the compound first when the structure shows none', async () => {
    const { p, ids } = await xrays(1);
    p.section(ids[0]).data.compound = '';
    await p.saveSection(p.section(ids[0]));
    await openMode(p, p.section(ids[0]));
    button().click();
    await vi.waitFor(() => expect(flashes.join(' ')).toMatch(/Choose the compound/), { timeout: 3000 });
    expect(p.top.map((s) => s.id)).toContain(ids[0]);
    await expect(p.setXrayUnderCompound(ids[0], true)).rejects.toThrow(/Choose the compound/);
  });
});
