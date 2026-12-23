// @vitest-environment jsdom
// A Custom section's figures and tables keep their own captions (object-captions.ts): the text
// holds only their places, shown as tags that can be dragged, and an older project's captions
// (on the figures' and tables' lines in the text) move to the figures and tables with the first
// change to the section's text, printing the same before and after.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { compileSi } from '../src/si/compile-doc';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { plainText } from '../src/richtext';
import { captionPlain, captionRuns, liftCaptions, placeholderText, storedCaption } from '../src/si/object-captions';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { JournalFolder } from '../src/si/journal';
import { captionSrc, sourceAccess } from '../src/si/source-map';
import { SiRichBox } from '../src/ui/si-rich';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

function folder(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}
const TEXT = 's-c1aa3466', TABLE = 't-1ece4eb2';
const OLD_CAPTION = 'Optimization of the reduction of 4′-bromoacetophenone';

async function compiledText(p: SiProject): Promise<string> {
  const { doc } = await compileSi(p, {
    contentsOf: (mol) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
    sizeOf: () => null,
    facts: async (mols) => mols.map((m) => (m ? molFacts(RDKit, m) : null)),
  });
  return plainText(doc.runs);
}

describe('the compiled SI', () => {
  it('says which figures and tables printed the caption kept with them', async () => {
    const p = await SiProject.open(folder());
    const host = { contentsOf: () => null, sizeOf: () => null, facts: async (m: (string | null)[]) => m.map(() => null) };
    const src = captionSrc(TEXT, 'table', TABLE);
    expect((await compileSi(p, host)).ownCaptions!.has(src)).toBe(false);
    const s = p.section(TEXT)!, t = (await p.readTable(s, TABLE))!;
    await p.writeTable(s, { ...t, caption: 'Kept' });
    expect((await compileSi(p, host)).ownCaptions!.has(src)).toBe(true);
  });
});

describe('liftCaptions', () => {
  it('takes captions off figure and table lines, keeping alignment, and leaves other lines', () => {
    const text = 'Some **text**.\n!align{right} !figure{f-1} The *plot*.\n!table{t-1} Yields^{a}\n# Heading\n!table{t-1} Yields^{a}\n!figure{f-2}';
    const got = liftCaptions(text, () => ({}));
    expect(got.changed).toBe(true);
    expect(got.text).toBe('Some **text**.\n!align{right} !figure{f-1}\n!table{t-1}\n# Heading\n!table{t-1}\n!figure{f-2}');
    // Identical captions can be shared by both placements.
    expect(got.captions).toEqual([
      { kind: 'figure', id: 'f-1', caption: 'The *plot*.' },
      { kind: 'table', id: 't-1', caption: 'Yields^{a}' },
    ]);
  });

  it('drops a line’s caption when the object keeps one, and leaves a missing object’s line as it is', () => {
    const got = liftCaptions('!table{t-1} Old\n!figure{f-9} Lost?', (kind) => kind === 'table' ? { caption: 'Current caption' } : null);
    expect(got.text).toBe('!table{t-1}\n!figure{f-9} Lost?');
    expect(got.captions).toEqual([]);
    expect(liftCaptions('Plain.\n!table{t-1}', () => ({})).changed).toBe(false);
  });

  it('prints a kept caption over the line’s, and the line’s while there is none', () => {
    expect(captionRuns({ caption: 'New **one**' }, [{ text: 'Old' }]).map((r) => r.text)).toEqual(['New ', 'one']);
    expect(captionRuns({}, [{ text: 'Old' }])).toEqual([{ text: 'Old' }]);
    expect(captionRuns({ caption: '' }, [{ text: 'Old' }])).toEqual([]);
    expect(storedCaption({ caption: 3 })).toBeNull();
  });

  it('says what the tag shows', () => {
    expect(placeholderText('table', captionPlain('Yields of **@{c-1}**', () => '2b'))).toBe('[Table] - Yields of 2b');
    expect(placeholderText('figure', '', 'Figure S2')).toBe('[Figure] - Figure S2');
    expect(placeholderText('table', '')).toBe('[Table] -');
  });
});

describe('an older project’s captions', () => {
  it('move to the table, once, and print the same', async () => {
    const f = folder();
    const j = new JournalFolder(f);
    const p = await SiProject.open(j);
    const s = p.section(TEXT);
    // (opening writes nothing)
    expect(j.history(false)).toBeNull();
    const before = await compiledText(p);
    expect(before).toContain(OLD_CAPTION);
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect((await p.readSectionText(s)).split('\n').pop()).toBe(`!table{${TABLE}}`);
    expect((await p.readTable(s, TABLE))!.caption).toBe(OLD_CAPTION);
    expect(await p.liftSectionCaptions(s)).toBe(false);
    expect(await compiledText(p)).toBe(before);
    // (reopened: the same)
    const again = await SiProject.open(f);
    expect(await compiledText(again)).toBe(before);
    // (and the Live Preview can type in the caption: it is the table's own)
    expect(sourceAccess(p, captionSrc(TEXT, 'table', TABLE))).not.toBeNull();
    await sourceAccess(p, captionSrc(TEXT, 'table', TABLE))!.write('New caption');
    expect((await p.readTable(s, TABLE))!.caption).toBe('New caption');
  });

  it('keep a caption that starts like a heading as text, and leave a hostile id alone', () => {
    const got = liftCaptions('!table{t-1} # of runs\n!figure{__proto__} X', (kind) => kind === 'table' ? {} : null);
    expect(got.captions[0].caption).toBe('\\# of runs');
    expect(captionPlain(got.captions[0].caption, (r) => r)).toBe('# of runs');
    expect(got.text.split('\n')[1]).toBe('!figure{__proto__} X');
  });

  it('never touch Object.prototype for a figure line named __proto__', async () => {
    const p = await SiProject.open(folder());
    const s = p.section(TEXT);
    await p.writeSectionText(s, '!figure{__proto__} Hostile');
    await p.liftSectionCaptions(s);
    expect(({} as Record<string, unknown>).caption).toBeUndefined();
    expect(await p.readSectionText(s)).toBe('!figure{__proto__} Hostile');
  });

  it('are counted where a caption cites a reference or mentions a compound', async () => {
    const p = await SiProject.open(folder());
    const s = p.section(TEXT);
    await p.setObjectCaption(s, 'table', TABLE, 'Yields @cite{r-only-here}');
    const uses = await p.referenceUses();
    expect(uses.get('r-only-here')?.texts).toEqual([s.name]);
  });

  it('are left where they are in a project open read-only', async () => {
    const f = folder();
    const p = await SiProject.open(f, { readOnly: true });
    const s = p.section(TEXT);
    const text = await p.readSectionText(s);
    expect(await p.liftSectionCaptions(s)).toBe(false);
    expect(await p.readSectionText(s)).toBe(text);
  });

  it('a figure’s moves into its entry in section.json, and prints the same', async () => {
    const p = await SiProject.open(folder());
    const s = p.section(TEXT);
    // (a picture that can be drawn: a figure whose picture can't be is left out with its caption)
    const path = await p.addSectionPicture(s, 'plot.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>'));
    s.data.figures = { 'f-1': { file: path, label: '' } };
    await p.saveSection(s);
    await p.writeSectionText(s, 'Text.\n!figure{f-1} The **plot**.');
    const before = await compiledText(p);
    expect(before).toContain('The plot.');
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect(await p.readSectionText(s)).toBe('Text.\n!figure{f-1}');
    const reopened = await SiProject.open(p.folder);
    expect(((reopened.section(TEXT).data.figures as Json)['f-1'] as Json).caption).toBe('The **plot**.');
    expect(await compiledText(reopened)).toBe(before);
  });
});

describe('the Trash keeps a table’s caption', () => {
  it('with the table, its line coming back without it', async () => {
    const p = await SiProject.open(folder());
    const s = p.section(TEXT);
    await p.liftSectionCaptions(s);
    await p.deleteTextObject(s, 'table', TABLE);
    const [entry] = await listTrash(p);
    expect(entry.info.caption).toBe(OLD_CAPTION);
    await restoreFromTrash(p, entry.id);
    expect((await p.readSectionText(s)).split('\n').pop()).toBe(`!table{${TABLE}}`);
    expect((await p.readTable(s, TABLE))!.caption).toBe(OLD_CAPTION);
  });

  it('an older deletion’s caption, from the Trash entry, goes to the table', async () => {
    const p = await SiProject.open(folder());
    const s = p.section(TEXT);
    // (deleted by an older Chemweave: the caption was on the line, the table file has none)
    await p.deleteTextObject(s, 'table', TABLE);
    const [entry] = await listTrash(p);
    await restoreFromTrash(p, entry.id);
    expect((await p.readSectionText(s)).split('\n').pop()).toBe(`!table{${TABLE}}`);
    expect((await p.readTable(s, TABLE))!.caption).toBe(OLD_CAPTION);
  });
});

describe('the text box', () => {
  const host = (changed: string[], titles: Record<string, string>) => ({
    label: (r: string) => r, changed: (v: string) => { changed.push(v); },
    objectTitle: (kind: 'figure' | 'table', id: string) => placeholderText(kind, titles[id] ?? ''),
  });

  it('shows a figure or table as its tag alone, and saves its line unchanged', () => {
    const changed: string[] = [];
    const text = 'First **line**.\n!align{left} !table{t-1}\n!figure{f-1}\nLast.';
    const box = new SiRichBox(text, host(changed, { 't-1': 'Yields' }), true);
    const tags = [...box.el.querySelectorAll('.si-object-tag')].map((t) => t.textContent);
    expect(tags).toEqual(['[Table] - Yields', '[Figure] -']);
    expect(box.text).toBe(text);
  });

  it('says a new caption when told', () => {
    const titles: Record<string, string> = { 't-1': 'Old' };
    const box = new SiRichBox('!table{t-1}', host([], titles), true);
    expect(box.text).toBe('!table{t-1}');
    titles['t-1'] = 'New';
    box.refreshObjects();
    expect(box.el.querySelector('.si-object-tag')!.textContent).toBe('[Table] - New');
  });

  it('shows an older line’s caption to be typed in, never dropping it', () => {
    const box = new SiRichBox('!table{t-1} Old', host([], {}), true);
    expect(box.el.querySelector('.si-object-tag')).toBeNull();
    expect(box.text).toBe('!table{t-1} Old');
  });

  it('has an empty line to type in after a last tag and between two tags, never saved', () => {
    const box = new SiRichBox('!table{t-1}\n!figure{f-1}', host([], {}), true);
    expect([...box.el.children].map((c) => c.className)).toEqual(['si-gap', 'si-object si-object-line', 'si-gap', 'si-object si-object-line', 'si-gap']);
    expect(box.text).toBe('!table{t-1}\n!figure{f-1}');
    (box.el.children[4] as HTMLElement).textContent = 'After.';
    expect(box.text).toBe('!table{t-1}\n!figure{f-1}\nAfter.');
  });

  it('refuses typing over or deleting a tag, and says why', () => {
    const refused: string[] = [];
    const box = new SiRichBox('One.\n!table{t-1}\nTwo.', { ...host([], {}), refused: (m: string) => { refused.push(m); } }, true);
    document.body.append(box.el);
    const r = document.createRange();
    r.selectNodeContents(box.el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    const e = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true, bubbles: true });
    box.el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    // (Backspace at the start of the line after the tag)
    const two = [...box.el.children].find((c) => c.textContent === 'Two.')!;
    r.setStart(two.firstChild!, 0);
    r.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    const k = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true, bubbles: true });
    box.el.dispatchEvent(k);
    expect(k.defaultPrevented).toBe(true);
    expect(refused.length).toBe(2);
    box.el.remove();
  });

  it('keeps the caption on the line, to type there, without objectTitle', () => {
    const box = new SiRichBox('!table{t-1} Old', { label: (r) => r, changed: () => {} }, true);
    expect(box.el.querySelector('.si-object-tag')).toBeNull();
    expect(box.text).toBe('!table{t-1} Old');
  });

  it('moves a dragged tag between lines, in one save, and Esc leaves it', () => {
    const changed: string[] = [];
    const box = new SiRichBox('!table{t-1}\nOne.\nTwo.', host(changed, {}), true);
    document.body.append(box.el);
    const lines = [...box.el.children] as HTMLElement[];
    // (jsdom lays nothing out: each line's box is given by hand, 20 px a line)
    lines.forEach((l, i) => { l.getBoundingClientRect = () => ({ top: i * 20, height: 20, bottom: i * 20 + 20, left: 0, right: 100, width: 100, x: 0, y: i * 20, toJSON: () => ({}) }); });
    const tag = box.el.querySelector('.si-object-tag')!;
    const fire = (target: EventTarget, type: string, y: number, extra: Record<string, unknown> = {}): void => { target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: y }), extra)); };
    // (an empty line to type in comes first, before the tag on the first line)
    expect(lines.map((l) => l.textContent)).toEqual(['', '[Table] -', 'One.', 'Two.']);
    fire(tag, 'pointerdown', 25);
    fire(window, 'pointermove', 65);
    expect(lines[3].classList.contains('si-drop-before')).toBe(true);
    fire(window, 'pointerup', 65);
    expect(box.text).toBe('One.\n!table{t-1}\nTwo.');
    expect(changed).toEqual(['One.\n!table{t-1}\nTwo.']);
    // (dragged past the last line: at the end; then Esc leaves it where it is)
    const tag2 = box.el.querySelector('.si-object-tag')!;
    fire(tag2, 'pointerdown', 25);
    fire(window, 'pointermove', 200);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fire(window, 'pointerup', 200);
    expect(box.text).toBe('One.\n!table{t-1}\nTwo.');
    expect(box.el.querySelector('.si-drop-before, .si-drop-after')).toBeNull();
    box.el.remove();
  });
});
