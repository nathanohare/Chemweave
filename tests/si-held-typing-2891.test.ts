// @vitest-environment jsdom
//
// Typing the Live Preview holds because it couldn't be saved (coordinators #2891): asked about as the project closes, never
// written over another program's change, and out of the way of the next project. And a library changed while it is saved,
// beside a computer whose clock is ahead. No chemistry values.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { newDocument, type DocText } from '../src/document/document';
import { customSrc } from '../src/si/preview-edit';
import type { CustomText } from '../src/si/custom-text';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { SiPreview } from '../src/ui/si-preview';
import './doc-mode-harness';

beforeEach(() => { document.body.innerHTML = ''; });

const SRC = 's:s-1|content|@text', NOTE = customSrc('k-1');
type Live = { file: { ed: { text: string; select(a: number, b: number): void } }; ta: HTMLTextAreaElement; writeNow(): Promise<void>; typingLeft(): boolean };
function made(text: string, src = SRC) {
  const at = { stored: text, custom: [{ id: 'k-1', text }] as CustomText[], fails: '' as '' | 'read' | 'write', said: [] as string[], wrote: 0 }, owner = {};
  const refused = (): never => { throw Object.assign(new Error('The disk is full.'), { isKept: true }); };
  const host = document.createElement('div');
  document.body.append(host);
  const pv = new SiPreview(host, {
    flash: (m: string) => { at.said.push(m); }, labelOf: () => 'Notes', refresh: () => {}, hoverSource: () => {}, pick: () => {},
    read: async () => (at.fails === 'read' ? refused() : at.stored),
    write: async (_s: string, t: string) => { if (at.fails) refused(); at.stored = t; at.wrote++; },
    writeCustom: async (f: (x: CustomText[]) => CustomText[]) => { if (at.fails === 'read') refused(); const to = f(at.custom); if (at.fails) refused(); at.custom = to; at.wrote++; },
  } as never);
  // (`raw`: the text stored, where it isn't what is printed)
  const show = (t: string, own: object = owner, gen?: number, raw = t) => pv.show({ compiled: { doc: { ...newDocument(), runs: [{ text: t }], paras: [{}] } as DocText, sources: [{ start: 0, end: t.length, src }], blocks: [], notes: [], custom: [], stored: new Map([[src, src === NOTE ? JSON.stringify([raw, []]) : raw]]) }, key: 'whole', owner: own, editable: true, gen } as never);
  show(text);
  const live = pv as never as Live;
  const type = (a: number, s: string, b = a) => { live.file.ed.select(a, b); for (const ch of s) live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true })); };
  return { at, pv, live, type, owner, show };
}

describe('typing the Live Preview could not save', () => {
  it('counts as not saved when the project is closed, and is not written into it after', async () => {
    const main = readFileSync('src/main.ts', 'utf8'), from = main.indexOf('async function siTyped(');
    const js = ts.transpileModule(main.slice(from, main.indexOf('\n}\n', from) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    vi.useFakeTimers();
    try {
      for (const fails of ['write', 'read'] as const) {
        const { at, pv, type, owner, live } = made('One two.');
        const siTyped = new Function('siMode', 'siFileStates', 'siWebStates', `${js}\nreturn siTyped;`)({ saved: () => pv.flush(), failures: () => 0, unwritten: (p: unknown) => pv.unwritten?.(p) ?? false }, new Map(), new Map()) as (p: object, wait: (x: Promise<void>) => Promise<void>) => Promise<boolean>;
        Object.assign(owner, { refusals: 0 });
        type(3, 'X');
        at.fails = fails;
        expect(await siTyped(owner, (x) => x), fails).toBe(false);
        expect(await siTyped(owner, (x) => x), fails).toBe(false);
        pv.closed(owner);
        at.fails = '';
        await vi.advanceTimersByTimeAsync(120_000);
        expect([at.stored, at.wrote, live.typingLeft()], fails).toEqual(['One two.', 0, false]);
      }
      const kept = made('One two.');
      kept.type(3, 'X');
      await kept.pv.flush();
      expect([kept.pv.unwritten(kept.owner), kept.at.stored]).toEqual([false, 'OneX two.']);
    } finally { vi.useRealTimers(); }
  });
  it('is not put in a text another program changed while it could not be read', async () => {
    const { at, live, type } = made('Stir 1 min.');
    type(6, '2');
    at.fails = 'read';
    await live.writeNow();
    at.fails = '';
    at.stored = 'Stir 15 min.';
    await live.writeNow();
    expect(at.stored).toBe('Stir 15 min.');
    expect(at.said.at(-1)).toContain('changed meanwhile, so what you typed could not be saved there: “2”');
    // (the text as it was, with markers that don't print: saved)
    // (and with words and numbers that Chemweave prints and does not store)
    for (const [raw, shown] of [['Stir **1** min.', 'Stir 1 min.'], ['Compound @{c-1} was stirred.', 'Compound 12a was stirred.']]) {
      const same = made(shown);
      same.at.stored = raw;
      same.show(shown, same.owner, undefined, raw);
      same.type(shown.length, ' Cool.');
      same.at.fails = 'read';
      await same.live.writeNow();
      same.at.fails = '';
      await same.live.writeNow();
      expect(same.at.stored).toBe(`${raw} Cool.`);
    }
    // (a change of a point or a sign alone is a change)
    const sign = made('Use 1.5 mL.');
    sign.type(11, ' Cool.');
    sign.at.fails = 'read';
    await sign.live.writeNow();
    Object.assign(sign.at, { fails: '', stored: 'Use 15 mL.' });
    await sign.live.writeNow();
    expect(sign.at.stored).toBe('Use 15 mL.');
  });
  it('is not put over a note another program changed meanwhile', async () => {
    for (const fails of ['write', 'read'] as const) {
      const { at, live, type } = made('Use dry solvent.', NOTE);
      type(4, 'fresh', 7);
      at.fails = fails;
      await live.writeNow();
      at.fails = '';
      at.custom = [{ id: 'k-1', text: 'Use dry THF only.' } as CustomText];
      await live.writeNow();
      expect(at.custom.map((x) => x.text), fails).toEqual(['Use dry THF only.']);
      expect(at.said.at(-1), fails).toContain('changed meanwhile');
      expect(at.said.at(-1), fails).toContain('fresh');
      // (one nobody changed is saved, also after an earlier write of it)
      const own = made('Use dry solvent.', NOTE);
      own.type(16, ' A');
      await own.live.writeNow();
      own.type(18, 'B');
      own.at.fails = fails;
      await own.live.writeNow();
      own.at.fails = '';
      await own.live.writeNow();
      expect(own.at.custom.map((x) => x.text), fails).toEqual(['Use dry solvent. AB']);
    }
  });
  it('does not keep the next project’s newer text from being shown', async () => {
    const { at, pv, live, type, show } = made('One two.');
    type(3, 'X');
    at.fails = 'write';
    await live.writeNow();
    const other = {};
    show('Other.', other, pv.generation);
    show('Other, newer.', other, pv.generation);
    expect(live.file.ed.text).toBe('Other, newer.');
  });
});

describe('a library changed while an earlier save is running', () => {
  const ref = (title: string, modified: number): LibReference => ({ id: 'r-1', title, modified, added: 1, authors: [], collections: [], tags: [] }) as unknown as LibReference;
  it('keeps the later change over a copy from a computer whose clock is ahead', async () => {
    const hour = 3600_000, now = Date.now();
    let file = libraryText({ ...emptyLibrary(), references: [ref('First', now - hour)] }), hold: Promise<void> | null = null;
    const place = { read: async () => { await hold; return file; }, write: async (t: string) => { file = t; } } as unknown as LibraryPlace;
    const lib = new Library(place, 0);
    await lib.load();
    const title = (t: string) => lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: t, modified: Date.now() })) }));
    file = libraryText({ ...emptyLibrary(), references: [ref('Theirs', now + hour)] });
    let go = (): void => {};
    hold = new Promise<void>((r) => { go = r; });
    title('Mine');
    const typed = Date.now();
    const saving = lib.saveNow();
    // (a later millisecond: which copy of a reference is newer goes by its time)
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(typed));
    title('Mine, later');
    hold = null;
    go();
    await saving;
    await lib.flush();
    expect(lib.data.references[0].title).toBe('Mine, later');
    expect(parseLibrary(file).references[0].title).toBe('Mine, later');
  });
});
