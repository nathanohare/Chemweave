// @vitest-environment jsdom
// Small faults in the command line, the library, the Assistant, SI Project and Morph (coordinators #1791).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, link, mkdtemp, readFile, rename, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
// (a slide is painted here by its parts only: no page, no master)
vi.mock('../src/deck/slide-view', async (orig) => ({ ...(await orig<typeof import('../src/deck/slide-view')>()), paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined }));
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { replaceFile } from '../src/cli/files';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary } from '../src/library/library';
import { blankRef } from '../src/document/references';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { clearRequestLog } from '../src/ai/assistant';
import { descriptorSig, descriptorSigNow } from '../src/editor/attached';
import { fitPasted } from '../src/io/fit-drawing';
import * as format from '../src/si/format';
import { MorphFrames } from '../src/deck/playback';
import { slideParts } from '../src/deck/animation';

const source = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
/** Part of a source file run as it is written, with stand-ins for what it uses. */
function run(code: string, deps: Record<string, unknown>): unknown {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), js)(...Object.values(deps));
}
afterEach(() => { vi.unstubAllGlobals(); clearRequestLog(); document.body.replaceChildren(); });

const refused = () => Object.assign(new Error('operation not permitted'), { code: 'EPERM' });

describe('Command line ▸ a file written in place', () => {
  it('is opened for writing only, and a link or file put in its place is left alone', async () => {
    if (process.platform === 'win32') return;
    const dir = await mkdtemp(join(tmpdir(), 'c1791-'));
    const path = join(dir, 'out.txt'), other = join(dir, 'other.txt');
    await writeFile(path, 'old');
    await writeFile(other, 'not to be written');
    const owner = (await stat(path)).uid + 1;
    // (while the new file is moved over it, a link to another file takes its place)
    await expect(replaceFile(path, 'new', async () => { await rename(path, join(dir, 'moved.txt')); await symlink(other, path); throw refused(); }, owner)).rejects.toThrow();
    expect(await readFile(other, 'utf8')).toBe('not to be written');
    // (or another file does)
    const second = join(dir, 'second.txt');
    await writeFile(second, 'old');
    await expect(replaceFile(second, 'new', async () => { await rename(second, join(dir, 'moved-2.txt')); await rename(other, second); throw refused(); }, owner)).rejects.toThrow(/replaced by another file/);
    expect(await readFile(second, 'utf8')).toBe('not to be written');
    // (or a named pipe, which is not waited for)
    const third = join(dir, 'third.txt');
    await writeFile(third, 'old');
    await expect(replaceFile(third, 'new', async () => { await rename(third, join(dir, 'moved-3.txt')); execFileSync('mkfifo', [third]); throw refused(); }, owner)).rejects.toThrow();
    // (one that can be written but not read is still written; a superuser reads every file, so there it only shows that it is)
    const both = join(dir, 'a.txt');
    await writeFile(both, 'a longer old text');
    await link(both, join(dir, 'b.txt'));
    await chmod(both, 0o200);
    await replaceFile(both, 'new');
    await chmod(both, 0o600);
    expect(await readFile(join(dir, 'b.txt'), 'utf8')).toBe('new');
  }, 30_000);
});

describe('Library ▸ moving it to a place that ignores capitals', () => {
  it('gives two PDFs whose names differ in capitals only a copy each', async () => {
    const place = (files: Map<string, Uint8Array>, text: string | null, caseless: boolean) => {
      const find = (n: string) => [...files].find(([k]) => (caseless ? k.toLowerCase() === n.toLowerCase() : k === n));
      const p = {
        text, files,
        async read() { return p.text; },
        async write(t: string) { p.text = t; },
        async writeFile(n: string, b: Uint8Array) { files.set(find(n)?.[0] ?? n, b); },
        async readFile(n: string) { return find(n)?.[1] ?? null; },
        async findFile(n: string) { return find(n)?.[1] ?? null; },
        async removeFile() {},
        async where() { return 'memory'; },
        async filePath() { return null; },
      };
      return p as typeof p & LibraryPlace;
    };
    const ref = (id: string, pdf: string, modified: number) => ({ ...blankRef('article', id), title: id, pdf, added: 1, modified });
    // (the second PDF starts with the whole of the first, so the first's copy would be taken for a copy of it cut short)
    const one = new Uint8Array([1, 2, 3, 4]), two = new Uint8Array([1, 2, 3, 4, 5, 6]), theirs = new Uint8Array([9, 9]);
    const here = place(new Map([['Paper.pdf', one], ['paper.pdf', two]]), libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Paper.pdf', 80), ref('r-2', 'paper.pdf', 80)] }), false);
    const there = place(new Map([['PAPER.pdf', theirs]]), libraryText(emptyLibrary()), true);
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    await lib.moveTo(there);
    const pdf = (id: string) => parseLibrary(there.text!).references.find((r) => r.id === id)!.pdf!;
    expect(pdf('r-1').toLowerCase()).not.toBe(pdf('r-2').toLowerCase());
    expect([...(await there.readFile(pdf('r-1')))!]).toEqual([...one]);
    expect([...(await there.readFile(pdf('r-2')))!]).toEqual([...two]);
    expect([...there.files.get('PAPER.pdf')!]).toEqual([...theirs]);
    // (an empty folder: the longer PDF is not taken for the whole of the shorter one)
    const empty = place(new Map(), null, true);
    const again = new Library(place(new Map([['Paper.pdf', one], ['paper.pdf', two]]), here.text, false), 0, 60_000);
    await again.load();
    await again.moveTo(empty);
    const kept = (id: string) => empty.readFile(parseLibrary(empty.text!).references.find((r) => r.id === id)!.pdf!);
    expect([...(await kept('r-1'))!]).toEqual([...one]);
    expect([...(await kept('r-2'))!]).toEqual([...two]);
  });
});

describe('Assistant ▸ another tab is showing when a proposal is applied', () => {
  /** A card whose proposal answers `said` once `during` has happened; its text and buttons. */
  const card = async (said: string, during: (at: { tab: object; page: number; step: number }) => void) => {
    const answer = 'The ester.\n\n```json\n{"actions":[{"type":"structure","smiles":"CC(=O)OC","replace":true}]}\n```';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const at = { tab: {}, page: 1, step: 0 };
    const host: AssistantHost = {
      prefs: () => ({ provider: 'compatible', model: 'm', base: 'http://localhost:11434/v1', localOnly: true, assistant: true }), savePrefs: () => {}, mode: () => 'drawing', items: async () => [],
      apply: async () => { during(at); return said; },
      markStep: () => true, undo: () => {}, position: () => [at.step], page: () => [at.page], openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700), tab: () => at.tab,
    };
    const bar = new AssistantBar(host);
    await bar.show();
    bar.el.querySelector('textarea')!.value = 'Make the methyl ester';
    [...bar.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
    await vi.waitFor(() => expect(bar.el.querySelector('.ai-prop')).not.toBeNull());
    const button = (t: string) => [...bar.el.querySelectorAll<HTMLButtonElement>('.ai-prop button')].find((x) => x.textContent === t)!;
    button('Accept').click();
    await vi.waitFor(() => expect(bar.el.querySelector('.ai-prop')!.textContent).toMatch(/drawing|Could not/i));
    return { text: bar.el.querySelector('.ai-prop')!.textContent!, accept: !button('Accept').disabled, reject: !button('Reject').disabled };
  };
  const away = 'Another drawing is showing now, so the structure was not drawn.';
  it('says so, and keeps Accept for when the person goes back', async () => {
    for (const go of [(at: { tab: object; step: number }) => { at.tab = {}; at.step = 5; }, (at: { page: number; step: number }) => { at.page = 2; at.step = 5; }]) {
      const got = await card(away, go);
      expect(got.text).toContain(away);
      expect(got.text).not.toContain('The drawing changed');
      expect([got.accept, got.reject]).toEqual([true, true]);
    }
    // (a failure part way may have drawn something: Accept stays off there)
    const failed = await card('Could not: an error', (at) => { at.tab = {}; });
    expect([failed.accept, failed.reject]).toEqual([false, true]);
  });
});

describe('Slides ▸ the References box while an atom label is typed', () => {
  it('does not open its list', () => {
    const src = source('src/main.ts'), at = src.indexOf('\nfunction refsPopupBlocked(');
    const none = { size: 0 };
    const blocked = (typingLabel: boolean) => run(`${src.slice(at, src.indexOf('\n}\n', at) + 3)}; return refsPopupBlocked({});`, {
      ws: { active: { mode: 'slides' } }, masterViewNow: () => false, slideViewNow: () => 'normal',
      editor: { tool: { kind: 'select' }, typingCaption: null, typingLabel, sel: { atoms: none, bonds: none, captions: none, arrows: none, shapes: none } },
    });
    expect(blocked(false)).toBe(false);
    expect(blocked(true)).toBe(true);
    // (the editor says it is typing one for as long as the label's box is there)
    expect(source('src/editor/editor.ts')).toContain('get typingLabel(): boolean { return this.labelInput !== null; }');
  });
});

describe('Properties under a salt from an older file', () => {
  it('are current when they were saved for any one of its ions', () => {
    // sodium acetate: the acetate is drawn first, so the sodium has the highest number
    const doc = new Doc();
    let c = 0, na = 0;
    const all = new Set<number>();
    doc.edit('Salt', () => {
      const me = doc.addAtom(0, 0, 6, { grp: 1 } as never).id;
      c = doc.addAtom(20, 0, 6, { grp: 1 } as never).id;
      const o = doc.addAtom(30, -17, 8, { grp: 1 } as never).id, om = doc.addAtom(30, 17, 8, { charge: -1, grp: 1 } as never).id;
      na = doc.addAtom(80, 0, 11, { charge: 1, grp: 1 } as never).id;
      doc.addBond(me, c, 1); doc.addBond(c, o, 2); doc.addBond(c, om, 1);
      for (const id of [me, c, o, om, na]) all.add(id);
    });
    const attach = (sig: string) => ({ atoms: [...all], side: 'below' as const, gap: 6, shift: 0, role: 'descriptors' as const, sig });
    for (const ion of [c, na]) {
      const a = attach(descriptorSig(doc, doc.fragmentOf(ion)));
      const got = descriptorSigNow(doc, a, all);
      expect(got.current).toBe(true);
      expect(a.sig).toBe(got.sig);
    }
    expect(descriptorSigNow(doc, attach('nothing'), all).current).toBe(false);
  });
});

describe('SI Project ▸ the text boxes of Purification and of a spectrum', () => {
  it('are not held to the width of a short box', () => {
    const style = document.createElement('style');
    style.textContent = source('src/app.css').split('\n').filter((l) => /^\.si-(part|att|field|spectra-text)/.test(l)).join('\n');
    document.head.append(style);
    try {
      const put = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; document.body.append(d); return getComputedStyle(d.querySelector('input')!).maxWidth; };
      expect(put('<div class="si-field" data-key="purification"><label class="si-part" data-part="sentence"><input></label></div>')).toBe('none');
      expect(put('<div class="si-att"><label class="si-part si-att-wide"><input></label></div>')).toBe('none');
      expect(put('<div class="si-parts si-spectra-row"><label class="si-part si-spectra-text"><input></label></div>')).toBe('none');
      // (a short one still is)
      expect(put('<div class="si-field" data-key="purification"><label class="si-part" data-part="solvent"><input></label></div>')).toBe('220px');
    } finally { style.remove(); }
  });
});

describe('SI Project ▸ the gray hints of a spectrum', () => {
  it('have the nucleus and the solvent as the SI prints them', () => {
    // (what the box shows, with the line of the app that makes it)
    const line = source('src/ui/si-mode.ts').split('\n').find((l) => l.includes('inp.placeholder = auto ?'))!;
    const hint = (auto: string) => { const inp = { placeholder: '' }; run(line, { ...format, inp, auto, part: {}, p: { settings: {} } }); return inp.placeholder; };
    expect(hint('3a — 1H NMR (400 MHz, CDCl3)')).toBe('auto: 3a — ¹H NMR (400 MHz, CDCl₃)');
    const spectra = source('src/ui/si-spectra.ts').split('\n').find((l) => l.includes('box.placeholder ='))!;
    const box = { placeholder: '' };
    run(spectra.replace(/this\./g, 'self.'), { ...format, box, auto: '19F NMR (376 MHz, CDCl3)', self: { p: { settings: {} }, words: undefined } });
    expect(box.placeholder).toBe('¹⁹F NMR (376 MHz, CDCl₃)');
    expect(hint('13C{1H} NMR (CDCl3, 101 MHz)')).toBe('auto: ¹³C{¹H} NMR (CDCl₃, 101 MHz)');
  });
});

describe('Morph ▸ the drawing order of what is on only one of the slides', () => {
  type Add = (d: Doc) => void;
  const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  // (each thing has a width of its own, by which it is told in what is drawn; 16 points of room are added round it)
  const box = (w: number, own: object = {}): Add => (d) => { d.addShape({ kind: 'geo', geo: 'rect', filled: true, fillColor: '#0000ff', x1: 100, y1: 100, x2: 100 + w, y2: 200, ...own } as never); };
  const photo = (w: number, own: object = {}): Add => (d) => { d.addShape({ kind: 'picture', src: PX, px: { w: 1, h: 1 }, x1: 100, y1: 100, x2: 100 + w, y2: 200, ...own } as never); };
  const slide = (adds: Add[]) => { const d = new Doc(); d.edit('Add', () => { for (const a of adds) a(d); }); return d; };
  const W = (w: number) => Math.round((w + 16) / 10) * 10;
  /** The widths of what the morph draws `p` of the way, back to front. */
  const drawn = (from: Add[], to: Add[], p: number): number[] => {
    const noop = () => undefined, page = { size: { w: 960, h: 540 } } as never;
    const paint = new Proxy({ canvas: null } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : noop), set: (t, k, v) => { t[k as string] = v; return true; } });
    const was = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => paint) as never;
    try {
      const a = slide(from), b = slide(to), m = new MorphFrames(page, a, slideParts(a), page, b, 960, 540, 1, null);
      const out: number[] = [];
      const ctx = { globalAlpha: 1, setTransform: noop, save: noop, restore: noop, beginPath: noop, rect: noop, clip: noop, translate: noop, rotate: noop, scale: noop, drawImage: (_c: unknown, _x: number, _y: number, w?: number) => { if (w !== undefined) out.push(Math.round(w / 10) * 10); } };
      m.draw(ctx as never, p);
      return out;
    } finally { HTMLCanvasElement.prototype.getContext = was; }
  };
  it('is as on the first slide at the start and as on the second at the end', () => {
    // a box on both slides; the first slide has a photo behind it, the second a photo on it
    const back = [photo(300, { stack: -2 }), box(200, { stack: -1 })], front = [box(200), photo(400)];
    expect(drawn(back, [box(200)], 0)).toEqual([W(300), W(200)]);
    expect(drawn([box(200)], front, 1)).toEqual([W(200), W(400)]);
    // (all the way, so nothing jumps in front of another; a photo on the first slide's box is in front of it too)
    for (const p of [0.3, 0.7]) expect(drawn([box(200)], front, p)).toEqual([W(200), W(400)]);
    expect(drawn(front, [box(200)], 0.3)).toEqual([W(200), W(400)]);
    // (a photo that comes in behind the box is behind it)
    for (const p of [0.3, 1]) expect(drawn([box(200)], back, p)).toEqual([W(300), W(200)]);
  });
  it('follows Format ▸ Order, not the kinds of things', () => {
    expect(drawn([box(200)], [box(200, { stack: 2 }), photo(400, { stack: 1 })], 1)).toEqual([W(400), W(200)]);
    expect(drawn([box(200)], [box(200, { stack: 1 }), photo(400, { stack: 2 })], 1)).toEqual([W(200), W(400)]);
  });
});

describe('Split view ▸ Insert from a slide into a document or a spreadsheet', () => {
  it('fits the drawing to the style there, so text in a shape keeps its size', async () => {
    const src = source('src/main.ts'), first = src.indexOf("  if (pair.target.mode === 'document') {\n    fitPasted(part, docStyle());"), last = src.indexOf('  } else {', first);
    expect(first).toBeGreaterThan(0);
    for (const mode of ['document', 'sheet']) {
      const part = new Doc(ACS_1996);
      // (the slide master's body text is 28 points: the shape's text has no size of its own)
      part.textStyles = { body: { size: 28 } } as never;
      part.edit('Add', () => { part.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, text: { runs: [{ text: 'Example' }] } } as never); });
      let got: { shapes: { text?: { runs: { size?: number }[] } }[] } | null = null;
      const take = (c: never) => { got = c; };
      await (run(`return (async () => {${src.slice(first, last)}}})();`, { pair: { target: { mode } }, setSplitSide: () => {}, part, fitPasted, docStyle: () => ACS_1996, sheetStyle: () => ACS_1996, docMode: { insertChecked: take }, sheetMode: { insertChecked: take } }) as Promise<void>);
      expect(got!.shapes[0].text!.runs[0].size, mode).toBeCloseTo(28, 6);
    }
  });
});
