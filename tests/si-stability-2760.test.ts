// @vitest-environment jsdom
//
// What the stability review found in SI Project (coordinators #2760): what was typed or drawn when a save fails or another
// tab is shown. The project is the hand-written fixture (tests/fixtures/si-example). No chemistry values.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import type { Json, SiProject, SiSection } from '../src/si/project';
import type { MemoryFolder } from '../src/si/folder';
import type { SourceSpan } from '../src/si/source-map';
import { SiPreview } from '../src/ui/si-preview';
import { decode, flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import './doc-mode-harness';

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; document.body.innerHTML = ''; });

describe('text typed in the Live Preview that can’t be saved yet', () => {
  const SRC = 's:s-1|content|@text';
  type Live = { file: { ed: { text: string; select(a: number, b: number): void } }; ta: HTMLTextAreaElement; writeNow(): Promise<void>; typingLeft(): boolean; ready(): Promise<boolean> };
  const shown = (text: string, spans: SourceSpan[], owner: object) => ({ compiled: { doc: { ...newDocument(), runs: [{ text }], paras: [{}] } as DocText, sources: spans, blocks: [], notes: [], custom: [] }, key: 'whole', owner, editable: true, gen: undefined }) as never;
  const made = () => {
    const at = { stored: 'One two.', custom: [] as { text: string }[], full: true, said: [] as string[], asked: 0 }, owner = {};
    const refused = () => Object.assign(new Error('Not saved'), { name: 'SaidAlready', isKept: true });
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, {
      flash: (m: string) => { at.said.push(m); }, labelOf: () => 'Text', refresh: () => { at.asked++; }, hoverSource: () => {}, pick: () => {},
      read: async () => at.stored,
      write: async (_s: string, t: string) => { if (at.full) throw refused(); at.stored = t; },
      writeCustom: async (f: (x: { text: string }[]) => { text: string }[]) => { const to = f(at.custom); if (at.full) throw refused(); at.custom = to; },
    } as never);
    pv.show(shown('One two.', [{ start: 0, end: 8, src: SRC }], owner));
    const live = pv as never as Live;
    const type = (at0: number, s: string) => { live.file.ed.select(at0, at0); for (const ch of s) live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true })); };
    return { at, pv, live, type, owner };
  };
  it('stays, and is saved with what is typed after it once it can be', async () => {
    const { at, pv, live, type, owner } = made();
    type(3, 'X');
    await live.writeNow();
    expect([live.file.ed.text, live.typingLeft(), at.asked]).toEqual(['OneX two.', true, 0]);
    // (a compile of the stored text doesn't take it away, and a command that needs it saved waits no 20 seconds)
    pv.show(shown('One two.', [{ start: 0, end: 8, src: SRC }], owner));
    const from = performance.now();
    expect(await live.ready()).toBe(false);
    expect(performance.now() - from).toBeLessThan(5000);
    type(8, 'Y');
    await live.writeNow();
    expect(live.file.ed.text).toBe('OneX twoY.');
    at.full = false;
    await live.writeNow();
    expect([at.stored, live.typingLeft()]).toEqual(['OneX twoY.', false]);
  });
  it('is tried again by itself', async () => {
    vi.useFakeTimers();
    try {
      const { at, live, type } = made();
      type(3, 'X');
      await live.writeNow();
      at.full = false;
      await vi.advanceTimersByTimeAsync(6000);
      expect([at.stored, live.typingLeft()]).toEqual(['OneX two.', false]);
    } finally { vi.useRealTimers(); }
  });
  it('is said, with its words, when another project’s text is shown', async () => {
    const { at, pv, live, type } = made();
    type(3, 'X');
    await live.writeNow();
    pv.show(shown('Other.', [{ start: 0, end: 6, src: SRC }], {}));
    expect([live.file.ed.text, live.typingLeft(), at.said.join()]).toEqual(['Other.', false, expect.stringContaining('could not be saved: “X”')]);
  });
});

describe('text typed in the Live Preview, tried again', () => {
  const SRC = 's:s-1|content|@text';
  const shown = (text: string, owner: object) => ({ compiled: { doc: { ...newDocument(), runs: [{ text }], paras: [{}] } as DocText, sources: [{ start: 0, end: text.length, src: SRC }], blocks: [], notes: [], custom: [] }, key: 'whole', owner, editable: true, gen: undefined }) as never;
  const made = (more: object = {}) => {
    const at = { stored: 'One two.', fails: 'write' as '' | 'read' | 'write', said: [] as string[] }, owner = {};
    const refused = (): never => { throw Object.assign(new Error('The disk is full.'), { isKept: true }); };
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, {
      flash: (m: string) => { at.said.push(m); }, labelOf: () => 'Notes', refresh: () => {}, hoverSource: () => {}, pick: () => {},
      read: async () => (at.fails === 'read' ? refused() : at.stored),
      write: async (_s: string, t: string) => { if (at.fails) refused(); at.stored = t; }, ...more,
    } as never);
    pv.show(shown(at.stored, owner));
    const live = pv as never as { file: { ed: { text: string; select(a: number, b: number): void } }; ta: HTMLTextAreaElement; writeNow(): Promise<void>; typingLeft(): boolean };
    const type = (at0: number, s: string) => { live.file.ed.select(at0, at0); for (const ch of s) live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true })); };
    return { at, pv, live, type, owner };
  };
  it('is kept when the drive can’t even be read, and the reason is said once', async () => {
    const { at, live, type } = made();
    type(3, 'X');
    await live.writeNow();
    at.fails = 'read';
    await live.writeNow();
    expect([live.typingLeft(), live.file.ed.text]).toEqual([true, 'OneX two.']);
    expect(at.said).toEqual(['Could not save the change: The disk is full. What you typed stays in the Live Preview and is saved as soon as it can be.']);
    at.fails = '';
    await live.writeNow();
    expect(at.stored).toBe('OneX two.');
  });
  it('is not put into text that was changed meanwhile: its words are said', async () => {
    const { at, live, type } = made();
    type(3, 'XYZ');
    await live.writeNow();
    at.fails = '';
    at.stored = 'Rewritten wholly elsewhere.';
    await live.writeNow();
    expect(at.stored).toBe('Rewritten wholly elsewhere.');
    expect(at.said.at(-1)).toContain('“XYZ”');
  });
  it('goes past the text of another project that comes while it is tried', async () => {
    const { pv, live, type } = made();
    type(3, 'X');
    const going = live.writeNow();
    await Promise.resolve();
    pv.show(shown('Other.', {}));
    await going;
    expect(live.file.ed.text).toBe('Other.');
  });
  it('a formatted paste that waited is not put in another project’s text', async () => {
    let go: () => Promise<void> = async () => {};
    const { at, pv, live } = made({ oneStep: async (_l: string, _o: unknown, f: () => Promise<void>) => { go = f; } });
    await pv.pasteFormatted('<b>Bold</b>', 'Bold');
    pv.show(shown('Other.', {}));
    await go();
    expect(live.file.ed.text).toBe('Other.');
    expect(at.said.join()).toContain('was not pasted');
  });
  it('does not draw the page again when it fails, which would empty a box that can’t be saved either', async () => {
    const { p } = await openProject(), mode = makeMode();
    show(mode, tabOf(p));
    type Inside = { live: { host: HTMLElement }; livePreview(): Promise<{ api: { writeCustom(f: (x: unknown[]) => unknown[], owner: unknown): Promise<void> } }>; refresh(): void };
    const inside = mode as unknown as Inside, api = (await inside.livePreview() as unknown as { api: { writeCustom(f: (x: unknown[]) => unknown[], owner: unknown): Promise<void> } }).api;
    // (the facts of the page just shown are read first, and draw it once more)
    await vi.waitFor(async () => { const n = vi.spyOn(inside, 'refresh'); n.mockClear(); await tick(100); expect(n).not.toHaveBeenCalled(); }, 10_000);
    const drawn = vi.spyOn(inside, 'refresh'), write = vi.spyOn(p.folder, 'writeText').mockRejectedValue(new Error('The disk is full.'));
    await expect(api.writeCustom(() => [], p)).rejects.toMatchObject({ isKept: true, message: 'The disk is full.' });
    expect(drawn).not.toHaveBeenCalled();
    write.mockRestore();
  });
});

describe('a setting that another program changed too', () => {
  type Mode = Record<string, (...a: unknown[]) => Promise<void>>;
  const elsewhere = (f: MemoryFolder, path: string, change: (o: Json) => void): void => { const o = JSON.parse(decode(f, path)) as Json; change(o); f.files.set(path, new TextEncoder().encode(JSON.stringify(o))); };
  it('stays as that program left it when the save is refused', async () => {
    const { p, f } = await openProject(), mode = makeMode(), run = mode as unknown as Mode;
    show(mode, tabOf(p));
    const file = [...f.files.keys()].find((x) => /(^|\/)project\.json$/.test(x))!;
    const theirs = { hyphenation: true, watermark: { text: 'THEIRS' } };
    elsewhere(f, file, (o) => { o.page = theirs; ((o.settings ?? {}) as Json).page = theirs; });
    await run.pageLook('watermark', '0');
    await tick(20);
    expect(flashes.join() + document.body.textContent).toMatch(/another program/i);
    expect(JSON.stringify(p.settings.page)).toContain('THEIRS');
  });
});

describe('a figure drawn while another tab is shown', () => {
  it('goes in the section it was drawn for', async () => {
    const { p } = await openProject(), other = (await openProject('Other')).p;
    const s = await p.addSection('text', 'Notes') as SiSection;
    let over = (_: unknown): void => {}, asked = 0;
    const mode = makeMode({ pickFiles: () => new Promise((r) => { over = r; asked++; }) });
    show(mode, tabOf(p));
    const count = (x: SiProject): number => x.sections.reduce((n, y) => n + Object.keys((y.data.figures as Json | undefined) ?? {}).length, 0);
    for (const to of [other, null]) {
      show(mode, tabOf(p));
      asked = 0;
      const was = [count(p), count(other)], done = (mode as unknown as Record<string, (...a: unknown[]) => Promise<void>>).newFigure(s, 'picture');
      await vi.waitFor(() => expect(asked).toBe(1));
      show(mode, to ? tabOf(to, 2) : null);
      await tick(5);
      over([{ name: 'x.png', bytes: new Uint8Array([1, 2, 3]) }]);
      await done;
      expect([count(p), count(other)], to ? 'another project' : 'no project').toEqual([was[0] + 1, was[1]]);
      expect(await p.readSectionText(s)).toContain('!figure{');
    }
  });
});
