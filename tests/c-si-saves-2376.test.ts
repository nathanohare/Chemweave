// @vitest-environment jsdom
// An SI project saved while another program works in its folder: what is written over, what is written again and
// what is kept of the files (issue #2376). (no source needed: made-up texts, and a methane and an ethane)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DICTIONARY_FILE, mergedDictionary } from '../src/si/dictionary';
import { FLAGS_FILE } from '../src/si/flag-threads';
import { MemoryFolder } from '../src/si/folder';
import { ChangedOutsideError, type SiProject } from '../src/si/project';
import { allBoxes, boxMol, markAsCompound, setBoxStructure } from '../src/si/scheme-edit';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import type { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { siSettingsWindow } from '../src/ui/si-settings';
import { browserParts, button, inside, set, type Any } from './c-si-helpers';
import { decode, flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(browserParts);
const realExec = document.execCommand;
beforeEach(() => { document.body.replaceChildren(); flashes.length = 0; });
afterEach(() => { document.execCommand = realExec; vi.restoreAllMocks(); });

const chain = (n: number): string => ['', '  test', '', `  ${n}  ${n - 1}  0  0  0  0  0  0  0  0999 V2000`,
  ...Array.from({ length: n }, (_, i) => `    ${(i * 1.5).toFixed(4)}    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
  ...Array.from({ length: n - 1 }, (_, i) => `  ${i + 1}  ${i + 2}  1  0`), 'M  END', ''].join('\n');
const [WAS, MINE, THEIRS] = [chain(1), chain(2), chain(3)];

const onCompound = async (over: Any = {}): Promise<{ mode: SiMode; p: SiProject; f: MemoryFolder; file: string }> => {
  const { f, p } = await openProject(), c = p.compounds[0];
  await p.setStructure(c, WAS);
  const mode = makeMode({ molfileOf: () => ({ molblock: MINE }), contentsOf: () => ({ atoms: [{}] }), ...over }), tab = tabOf(p);
  tab.sheetState = { pick: { kind: 'compound', id: c.id } };
  show(mode, tab);
  await tick(40);
  return { mode, p, f, file: `${c.folder}/structure.mol` };
};
/** Answers the question showing (a "careful" button isn't pressed by the second click of a double-click). */
const answer = async (label: string): Promise<void> => {
  await vi.waitFor(() => expect(button(label)).toBeTruthy());
  await tick(600);
  button(label).click();
  await tick(60);
};

describe('a structure another program changed', () => {
  it('while it was being drawn is not replaced until the person says so', async () => {
    let done: (c: unknown) => void = () => {};
    const { mode, p, f, file } = await onCompound({ editStructure: (_c: unknown, _t: string, d: typeof done) => { done = d; } });
    for (const [label, end] of [['Use the Other Version', THEIRS], ['Keep Mine', MINE]] as const) {
      await p.folder.writeText(file, WAS);
      inside(mode).editStructure(p.compounds[0]);
      await tick(20);
      await p.folder.writeText(file, THEIRS);
      done({ atoms: [{}] });
      await tick(40);
      expect(decode(f, file)).toBe(THEIRS);
      await answer(label);
      expect(decode(f, file)).toBe(end);
      expect(document.querySelector('dialog[open]')).toBeNull();
    }
  });

  it('since its page was shown is not replaced by a paste, and one not changed is', async () => {
    const { mode, p, f, file } = await onCompound({ readClipboard: async () => ({ kind: 'drawing', doc: { contents: () => ({ atoms: [{}] }), atoms: [], elementLists: [] } }) });
    const c = p.compounds[0];
    const paste = async (): Promise<void> => { const done = inside(mode).pasteStructure(c); await answer('Replace'); await done; };
    // (saved again with other line ends only, as a sync program may: not a change)
    await p.folder.writeText(file, WAS.replace(/\n/g, '\r\n'));
    await paste();
    expect(decode(f, file)).toBe(MINE);
    await p.folder.writeText(file, THEIRS);
    await paste();
    expect(decode(f, file)).toBe(THEIRS);
    await answer('Cancel');
    expect(decode(f, file)).toBe(THEIRS);
  });

  it('is asked about when the page could not read the one before it', async () => {
    const { mode, p, f, file } = await onCompound({ readClipboard: async () => ({ kind: 'drawing', doc: { contents: () => ({ atoms: [{}] }), atoms: [], elementLists: [] } }) });
    await p.folder.writeText(file, THEIRS);
    inside(mode).shownMols = new WeakMap();
    const done = inside(mode).pasteStructure(p.compounds[0]);
    await answer('Replace');
    await done;
    expect(decode(f, file)).toBe(THEIRS);
    await answer('Keep Mine');
    expect(decode(f, file)).toBe(MINE);
  });

  it('on a page that had none is asked about, and shown when it stays', async () => {
    const { mode, p, f } = await onCompound({ readClipboard: async () => ({ kind: 'drawing', doc: { contents: () => ({ atoms: [{}] }), atoms: [], elementLists: [] } }) });
    const c = p.compounds.find((x) => !p.hasStructure(x)) ?? await p.addCompound(p.dataSections[0].id, undefined, 'New'), file = `${c.folder}/structure.mol`;
    inside(mode).go({ kind: 'compound', id: c.id });
    await tick(40);
    await p.folder.writeText(file, THEIRS);
    (inside(mode).kept(p) as { mols: Map<string, string> }).mols.set(c.id, 'as it was');
    await inside(mode).pasteStructure(c);
    await answer('Use the Other Version');
    expect(decode(f, file)).toBe(THEIRS);
    expect(p.hasStructure(c)).toBe(true);
    // (the formula and the warnings are worked out for the one that stays)
    expect((inside(mode).kept(p) as { mols: Map<string, string> }).mols.get(c.id)).not.toBe('as it was');
  });

  it('is replaced with Keep Mine, with the ChemDraw picture that came with it', async () => {
    const { p, f, file } = await onCompound(), c = p.compounds[0], data = `${c.folder}/compound.json`;
    const theirs = JSON.parse(decode(f, data));
    theirs.values.structure = { ...theirs.values.structure, image_override: 'files/theirs.png', image_source: 'chemdraw' };
    await p.folder.writeText(data, JSON.stringify(theirs));
    await p.folder.writeText(file, THEIRS);
    const refused = await p.setStructure(c, MINE, WAS).then(() => null, (e: unknown) => e as ChangedOutsideError);
    expect(refused).toBeInstanceOf(ChangedOutsideError);
    p.keepMine(refused!);
    await p.setStructure(c, MINE, WAS);
    expect([decode(f, file), JSON.parse(decode(f, data)).values.structure.image_override]).toEqual([MINE, '']);
  });

  it('is not replaced by one put on its page from a Canvas', async () => {
    const { mode, p, f, file } = await onCompound(), tab = tabOf(p);
    await p.folder.writeText(file, THEIRS);
    expect(await mode.replaceFromCanvas(tab as never, p.compounds[0].id, MINE, WAS)).toBe(false);
    expect(decode(f, file)).toBe(THEIRS);
    expect(await mode.replaceFromCanvas(tab as never, p.compounds[0].id, MINE, THEIRS)).toBe(true);
  });

  it('in a scheme’s box is not replaced by a drawing begun before that', async () => {
    const { p } = await openProject(), k = await p.addScheme(p.dataSections[0].id);
    const own = (): Any => allBoxes(k)[0][0], id = String(own().id);
    await setBoxStructure(p, k, id, WAS);
    const path = `${k.folder}/${String(own().structure)}`;
    await p.folder.writeText(path, THEIRS);
    await expect(setBoxStructure(p, k, id, MINE, WAS)).rejects.toBeInstanceOf(ChangedOutsideError);
    expect(await boxMol(p, k, own() as never)).toBe(THEIRS);
    await setBoxStructure(p, k, id, MINE, THEIRS);
    expect(await boxMol(p, k, own() as never)).toBe(MINE);
    // (a compound of the scheme: its own structure)
    await p.setStructure((await markAsCompound(p, k, id))!, THEIRS);
    await expect(setBoxStructure(p, k, id, MINE, WAS)).rejects.toBeInstanceOf(ChangedOutsideError);
  });

  it('is asked about on a scheme’s page too, for a drawing and for a paste', async () => {
    const { p } = await openProject(), k = await p.addScheme(p.dataSections[0].id), said: string[] = [], asked: (() => void)[] = [];
    const own = (): Any => allBoxes(k)[0][0], id = String(own().id);
    await setBoxStructure(p, k, id, WAS);
    let drawn: (c: unknown) => void = () => {};
    const page = new SiSchemePage({
      project: p, scheme: k, flash: (m: string) => { said.push(m); }, label: (r: string) => r, mentionable: () => [], contentsOf: () => null,
      molfileOf: () => ({ molblock: MINE }), pictureOf: () => null, drawingSvg: () => null, editStructure: (_c: unknown, _t: string, done: typeof drawn) => { drawn = done; },
      readClipboard: async () => ({ kind: 'drawing', doc: { contents: () => ({ atoms: [{}] }), atoms: [], elementLists: [] } }),
      idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, whose: (e: ChangedOutsideError, mine: () => void) => { asked.push(() => { p.keepMine(e); mine(); }); },
    } as never);
    document.body.append(page.el);
    const file = `${k.folder}/${String(own().structure)}`, now = (): Promise<string> => boxMol(p, k, own() as never);
    for (const command of ['draw', 'paste']) {
      await p.folder.writeText(file, WAS);
      await page.paint();
      page.picked = { kind: 'box', id };
      if (command === 'paste') await p.folder.writeText(file, THEIRS);
      await page.command(command);
      if (command === 'draw') { await p.folder.writeText(file, THEIRS); drawn({ atoms: [{}] }); }
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      await tick(20);
      expect([await now(), said]).toEqual([THEIRS, []]);
      asked.pop()!();
      await vi.waitFor(async () => expect(await now()).toBe(MINE));
    }
  });
});

describe('settings another program changed while the window was open', () => {
  it('keeps the words it added to the dictionary, and takes out the ones it took out', () => {
    expect(mergedDictionary('alpha\nbeta\ngamma\n', 'alpha\nbeta\ngamma\nmine', 'alpha\nadded\ngamma\n')).toBe('alpha\nadded\ngamma\nmine');
    // (taken out here, added on both sides in other capitals, a comment, and one before all others)
    expect(mergedDictionary('alpha\nbeta', 'beta\nCDK2', '# ours\nalpha\nbeta\ncdk2')).toBe('# ours\nbeta\nCDK2');
    expect(mergedDictionary('', 'mine', 'theirs\r\nmore\r\n')).toBe('theirs\nmore\nmine');
  });

  /** A page of the settings, open on a folder of its own. */
  const settings = async (file: string, text: string, page: string, shows: string) => {
    vi.spyOn(globalThis as unknown as { requestAnimationFrame: (f: () => void) => number }, 'requestAnimationFrame').mockImplementation((f) => { setTimeout(f); return 1; });
    const folder = new MemoryFolder('Example'), again: string[] = [];
    await folder.writeText(file, text);
    siSettingsWindow({ settings: {}, readOnly: false, folder, writtenAgain: (x: string) => { again.push(x); } } as unknown as SiProject, { save: async (f) => { await f(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} }, page);
    await vi.waitFor(() => expect(document.querySelector(shows)).toBeTruthy(), { timeout: 4000 });
    await tick(50);
    const apply = async (): Promise<void> => {
      await vi.waitFor(() => expect(button('Apply').disabled).toBe(false), { timeout: 4000 });
      button('Apply').click();
      await tick(60);
    };
    return { folder, again, apply };
  };

  it('keeps the words in the Dictionary page', async () => {
    const { folder, again, apply } = await settings(DICTIONARY_FILE, 'alpha\n', 'dictionary', 'dialog textarea');
    const words = document.querySelector<HTMLTextAreaElement>('dialog textarea')!;
    await folder.writeText(DICTIONARY_FILE, 'alpha\ntheirs\n');
    set(words as never, 'alpha\nmine');
    await apply();
    expect([decode(folder, DICTIONARY_FILE), again]).toEqual(['alpha\ntheirs\nmine\n', []]);
  });

  const LINE = '[aria-label="Normal line spacing"]';
  const styles = (x: Any): string => JSON.stringify({ version: 1, styles: x });
  const stylesIn = (folder: MemoryFolder): unknown => JSON.parse(decode(folder, SI_STYLES_FILE)).styles;
  it('keeps the styles it changed, with the one changed here', async () => {
    const { folder, apply } = await settings(SI_STYLES_FILE, styles({ Normal: { italic: true }, SICompound: { line: 1.7 } }), 'styles', LINE);
    await folder.writeText(SI_STYLES_FILE, styles({ Normal: { italic: true, spaceAfter: 9 }, SICompound: { line: 2 } }));
    set(document.querySelector<HTMLInputElement>(LINE)!, '1.3');
    await apply();
    expect(stylesIn(folder)).toEqual({ Normal: { italic: true, spaceAfter: 9, line: 1.3 }, SICompound: { line: 2 } });
  });

  it('sets every style with Use Defaults, and loses none when the file was deleted', async () => {
    const one = await settings(SI_STYLES_FILE, styles({ Normal: { italic: true } }), 'styles', LINE);
    await one.folder.writeText(SI_STYLES_FILE, styles({ Normal: { italic: true, spaceAfter: 9 }, SICompound: { line: 2 } }));
    button('Use Defaults').click();
    await one.apply();
    expect(stylesIn(one.folder)).toEqual({});
    document.body.replaceChildren();
    const two = await settings(SI_STYLES_FILE, styles({ Normal: { italic: true }, SICompound: { line: 2 } }), 'styles', LINE);
    two.folder.files.delete(SI_STYLES_FILE);
    set(document.querySelector<HTMLInputElement>(LINE)!, '1.3');
    await two.apply();
    expect([stylesIn(two.folder), two.again]).toEqual([{ Normal: { italic: true, line: 1.3 }, SICompound: { line: 2 } }, [SI_STYLES_FILE]]);
  });
});

it('a file another program deleted is written again, and that is said', async () => {
  const { mode, p, f } = await onCompound(), c = p.compounds[0], file = `${c.folder}/compound.json`;
  await inside(mode).act(() => p.setValue(c, 'yield', { percent: '80' }));
  await tick(20);
  expect(flashes).toEqual([]);
  await p.folder.remove(file);
  await inside(mode).act(() => p.setValue(c, 'yield', { percent: '82' }));
  await vi.waitFor(() => expect(flashes.at(-1)).toMatch(/compound\.json was no longer in the project’s folder .* written again/));
  expect(JSON.parse(decode(f, file)).values.yield.percent).toBe('82');
  // (a text too: only one that was there)
  await p.writeCompoundText(c, 'procedure', 'Stirred.', ['']);
  expect(p.leftUndone).toEqual([]);
  await p.folder.remove(p.textPath(c, 'procedure'));
  await p.writeCompoundText(c, 'procedure', 'Stirred well.', ['Stirred.']);
  expect(p.leftUndone.splice(0)).toHaveLength(1);
  // (a structure and the flag file)
  await p.folder.remove(`${c.folder}/structure.mol`);
  await p.setStructure(c, MINE, WAS);
  expect(p.leftUndone.splice(0)).toHaveLength(1);
  await p.addFlagNote({ section: p.sections[0].id }, 'Check this', true);
  p.leftUndone.length = 0;
  await p.folder.remove(FLAGS_FILE);
  await p.addFlagNote({ section: p.sections[0].id }, 'And this', true);
  expect(p.leftUndone.splice(0)).toHaveLength(1);
});

it('text pasted in a box while another is typed in leaves the keys in that one', async () => {
  const { p } = await openProject(), mode = makeMode();
  show(mode, tabOf(p));
  const box = (t: string): SiRichBox => { const b = new SiRichBox(t, { label: (r) => r, changed: () => {} }, true); b.el.tabIndex = 0; document.body.append(b.el); return b; };
  const first = box('One'), other = box('Two words');
  const typed: Element[] = [];
  document.execCommand = ((): boolean => { typed.push(document.activeElement!); return true; }) as never;
  first.el.focus();
  inside(mode).clipboard = async () => {
    other.el.focus();
    getSelection()!.collapse(document.createTreeWalker(other.el, NodeFilter.SHOW_TEXT).nextNode(), 3);
    return { kind: 'text', text: 'CCO' };
  };
  await inside(mode).pasteFigure(p.sections[0], new Event('paste'), () => '', new Set(), first);
  expect(typed).toEqual([first.el]);
  expect(document.activeElement).toBe(other.el);
  expect([getSelection()!.anchorNode?.textContent, getSelection()!.anchorOffset]).toEqual(['Two words', 3]);
});

it('flags with a place this version does not know stay in the file', async () => {
  const { p, f } = await openProject(), c = p.compounds[0];
  const odd = { version: 1, made: 'elsewhere', threads: { 'x:new/place': { replies: [{ text: 'ok', by: 'A', at: '1' }] } }, notes: { 'x:new/place': { comment: 'look', by: 'B', at: '2' }, [`c:${c.id}/rf`]: { comment: 'odd' } } };
  await p.folder.writeText(FLAGS_FILE, JSON.stringify(odd));
  await p.addFlagNote({ section: p.sections[0].id }, 'Check this', true);
  const got = JSON.parse(decode(f, FLAGS_FILE));
  expect(got.made).toBe('elsewhere');
  expect(got.threads).toEqual(odd.threads);
  expect(got.notes).toMatchObject(odd.notes);
  expect(Object.keys(got.notes)).toHaveLength(3);
});
