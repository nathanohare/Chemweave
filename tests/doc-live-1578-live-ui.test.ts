// @vitest-environment jsdom
//
// Found by using the app: a document's panes over other tabs, blocks put in at the start of a
// paragraph, where a new document starts, and marks drawn in the text's way.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: vi.fn(async (_t: string, fields: { name: string; value?: string }[]) => Object.fromEntries(fields.map((f) => [f.name, f.value ?? '']))),
}));
// (the speller with the app's own word lists, read from the disk)
vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  const read = (f: string) => readFileSync(join(__dirname, '../public/dict', f), 'utf8');
  return { ...real, loadSpeller: async () => new real.Speller({ english: read('english.txt'), chemistry: read('chemistry.txt'), lab: read('lab-words.txt') }) };
});

import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { newOutline } from '../src/document/doc-views';
import { decideEverywhere } from '../src/document/revisions';
import { setTypingPrefs } from '../src/text/typing';
import { FloatBox } from '../src/ui/float-box';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import type { DocView } from '../src/ui/doc-view';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { ParaStyle } from '../src/model';

const viewOf = (dm: DocumentMode) => (dm as never as { view: DocView }).view;
const tabOf = (f: DocFile, id = 2) => ({ id, mode: 'document', name: 'Other', document: f, sheetState: null }) as never;
const settle = () => new Promise((r) => setTimeout(r, 20));
const paras = (f: DocFile) => f.ed.text.split('\n');

describe("a document's Word Count and Thesaurus panes", () => {
  const counts = () => document.querySelector<HTMLElement>('.word-count')!;

  it('close when a tab that is not a document shows', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Some text' }], paras: [{}] });
    dm.run('word-count');
    dm.run('thesaurus');
    expect(counts().hidden).toBe(false);
    const open = () => [...document.querySelectorAll<HTMLElement>('.float-box')].filter((b) => !b.hidden).length;
    expect(open()).toBe(2);
    dm.show(null);
    expect(open()).toBe(0);
  }, 60000);

  it('close for another document, and open again with its counts', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Some text' }], paras: [{}] });
    dm.run('word-count');
    expect(counts().textContent).toMatch(/Words\s*2/);
    dm.show(tabOf(new DocFile({ ...newDocument(), runs: [{ text: 'one two three' }], paras: [{}] } as DocText)));
    expect(counts().hidden).toBe(true);
    dm.run('word-count');
    expect(counts().hidden).toBe(false);
    expect(counts().textContent).toMatch(/Words\s*3/);
  }, 60000);
});

describe('at the start of a paragraph', () => {
  const HEAD = [{ text: 'Results\nText' }];
  const doc = async (first: ParaStyle = { style: 'Heading1' }, caret = 0) => {
    const { dm, f } = await docMode({ runs: HEAD, paras: [first, {}] });
    f.ed.setCaret(caret);
    return { dm, f };
  };

  it.each([
    ['insert-toc', 'Contents'], ['insert-tof', 'List of Figures'], ['insert-index', 'Index'], ['insert-toa', 'Table of Authorities'],
  ])('%s goes in before it, in one step', async (cmd, title) => {
    const { dm, f } = await doc();
    const before = f.t;
    dm.run(cmd);
    await settle();
    expect(paras(f)).toEqual([title, '\ufffc', 'Results', 'Text']);
    expect(f.t.paras[0].style ?? 'Normal').toBe('Normal');
    expect(f.t.paras[2].style).toBe('Heading1');
    dm.run('undo');
    expect(f.ed.text).toBe('Results\nText');
    expect(f.t.paras).toEqual(before.paras);
    expect(f.t.objects).toEqual(before.objects);
  }, 60000);

  it('elsewhere in the paragraph it goes after, and in an empty one there', async () => {
    const { dm, f } = await doc(undefined, 3);
    dm.run('insert-toc');
    await settle();
    expect(paras(f)).toEqual(['Results', 'Contents', '\ufffc', 'Text']);
    const empty = await docMode({ runs: [], paras: [{}] });
    empty.dm.run('insert-toc');
    await settle();
    expect(paras(empty.f)).toEqual(['Contents', '\ufffc']);
  }, 60000);

  it.each(['insert-toc', 'insert-tof', 'insert-index', 'insert-toa'])('%s put in with Track Changes on and rejected leaves the heading as it was', async (cmd) => {
    const { dm, f } = await doc({ style: 'Heading1', pageBreak: true, marks: ['here'] } as ParaStyle);
    f.ed.update({ ...f.t, track: true } as DocText, 'track');
    dm.run(cmd);
    await settle();
    expect(paras(f)).toHaveLength(4);
    const back = decideEverywhere(f.t, false);
    expect(back.runs.map((r) => r.text).join('')).toBe('Results\nText');
    // (an index's section breaks aren't tracked, wherever it goes)
    expect(back.paras.map(({ section: _, ...p }) => p)).toEqual([{ style: 'Heading1', pageBreak: true, marks: ['here'] }, {}]);
  }, 60000);

  it("a page break before the paragraph comes before the contents, its bookmark stays with it", async () => {
    const { dm, f } = await doc({ style: 'Heading1', pageBreak: true, marks: ['here'] } as ParaStyle);
    dm.run('insert-toc');
    await settle();
    expect(f.t.paras.map((p) => !!p.pageBreak)).toEqual([true, false, false, false]);
    expect(f.t.paras.map((p) => p.marks)).toEqual([undefined, undefined, ['here'], undefined]);
  }, 60000);
});

describe('a document not shown before', () => {
  it('starts at its top, and one shown before where it was left', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'text\n'.repeat(200) }], paras: Array.from({ length: 201 }, () => ({})) });
    const sc = viewOf(dm).scroller;
    Object.defineProperty(sc, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(sc, 'clientHeight', { value: 900, configurable: true });
    const first = { id: 1, mode: 'document', name: 'Test', document: f, sheetState: null };
    dm.show(first as never);
    sc.scrollTop = 60;
    dm.show(tabOf(new DocFile(newDocument())));
    expect(sc.scrollTop).toBe(0);
    dm.show(first as never);
    expect(sc.scrollTop).toBe(60);
  }, 60000);
});

/** What is drawn on a canvas: the points of its lines and circles, with the color they are drawn in. */
function recorder() {
  const lines: { x: number; y: number; color: string }[] = [], arcs: { x: number; r: number }[] = [];
  const own: Record<string, unknown> = {
    strokeStyle: '', measureText: (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    moveTo: (x: number, y: number) => lines.push({ x, y, color: String(own.strokeStyle) }),
    lineTo: (x: number, y: number) => lines.push({ x, y, color: String(own.strokeStyle) }),
    arc: (x: number, _y: number, r: number) => arcs.push({ x, r }),
  };
  const ctx = new Proxy(own, { get: (t, k) => (k in t ? t[k as string] : () => ({ addColorStop: () => undefined })) }) as unknown as CanvasRenderingContext2D;
  return { ctx, lines, arcs };
}
/** The pages painted as on a large screen. */
function painted(dm: DocumentMode) {
  const v = viewOf(dm), rec = recorder();
  Object.assign(v, { w: 1600, h: 1200, zoom: 1 });
  v.canvas.getContext = (() => rec.ctx) as never;
  v.paint();
  return rec;
}

describe('Outline view', () => {
  it("puts the dot of body text left of a list's bullet or number", async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'plain\nbullet\nnumber' }], paras: [{}, { list: 'bullet' }, { list: 'number' }] as ParaStyle[] });
    f.view = { kind: 'outline', width: 500, outline: newOutline() };
    const { arcs } = painted(dm);
    const lines = f.layout().text.lines;
    const dots = arcs.filter((a) => a.r === 1.6);
    expect(dots.length).toBe(3);
    expect(lines[1].marker).toBeTruthy();
    lines.forEach((l, i) => expect(dots[i].x).toBeLessThan(Math.min(l.left, l.marker?.x ?? l.left) - 5));
    // (as far from a bullet as from plain text)
    expect(lines[1].marker!.x - dots[1].x).toBeCloseTo(lines[0].left - dots[0].x, 3);
  }, 60000);
});

describe('the spelling check in a document', () => {
  beforeEach(() => setTypingPrefs({ spelling: true }));
  const wrong = async (t: Partial<DocText>) => {
    const { dm, f } = await docMode(t);
    f.ed.setCaret(f.ed.text.length);
    const checks = () => (dm as never as { checks(): { spell: [number, number][] } }).checks().spell.map(([a, b]) => f.ed.text.slice(a, b));
    checks();
    await settle();
    return { dm, f, words: checks() };
  };

  it("reads a word without the author's mark against it", async () => {
    const { words } = await wrong({ runs: [{ text: 'Researcher' }, { text: 'a', sup: true }, { text: ' and ' }, { text: 'b', sup: true }, { text: 'Department of Chemsitry' }, { text: 'c', sup: true }, { text: ' end' }], paras: [{}] });
    expect(words).toEqual(['Chemsitry']);
  }, 60000);

  it('underlines the words, not through them, on a line made tall by a figure', async () => {
    const pic = { kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=', w: 120, h: 90 };
    const { dm, f } = await wrong({ runs: [{ text: 'teh ' }, objectRun(1, {}), { text: ' recieve it' }], paras: [{}], objects: { 1: pic } as never });
    const l = f.layout().text.lines[0];
    expect(l.ascent + l.descent).toBeGreaterThan(80);
    const colors = (viewOf(dm) as never as { overlay(): { squiggles: { color: string }[] } }).overlay().squiggles.map((q) => q.color);
    expect(colors.length).toBe(2);
    const waves = painted(dm).lines.filter((p) => p.color === colors[0]);
    expect(waves.length).toBeGreaterThan(4);
    for (const p of waves) {
      expect(p.y).toBeGreaterThan(l.y);
      expect(p.y).toBeLessThan(l.y + 5);
    }
  }, 60000);
});

describe('the check in a text box on a drawing', () => {
  it('underlines a small word beside a large one just below its letters', () => {
    setTypingPrefs({ spelling: true, chemCheck: true });
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'H2O' }, { text: ' LARGE', size: 60 }, { text: ' x' }] }, {}, () => {}, 0);
    ed.ed.setCaret(ed.ed.text.length);
    const base = ed.ed.layout().lines[0].y;
    const { ctx, lines } = recorder();
    ed.draw(ctx);
    const under = lines.filter((p) => p.x >= 0 && p.x <= 15 && p.y > base - 40 && lines.filter((q) => Math.abs(q.y - p.y) < 0.01).length > 2);
    expect(under.length).toBeGreaterThan(3);
    for (const p of under) { expect(p.y).toBeGreaterThan(base); expect(p.y).toBeLessThan(base + 4); }
  });
});

describe("the spelling check in an SI project's text", () => {
  it("reads a word without the author's mark against it", async () => {
    setTypingPrefs({ spelling: true });
    const shown = new Map<string, Range[]>();
    vi.stubGlobal('CSS', { highlights: shown });
    vi.stubGlobal('Highlight', class { constructor(...r: Range[]) { return r as never; } });
    const { checkSpelling } = await import('../src/ui/si-spell');
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.innerHTML = 'Researcher<sup>a</sup> of the <sup>b</sup>Department of Chemsitry<sup>c</sup>';
    document.body.replaceChildren(box);
    checkSpelling(box);
    await settle();
    checkSpelling(box);
    expect(shown.get('si-misspelled')!.map(String)).toEqual(['Chemsitry']);
    vi.unstubAllGlobals();
  }, 60000);
});

describe('a pane opened with its ribbon button folded away', () => {
  it('opens at its usual place, not in the top left corner', () => {
    const button = document.createElement('button');
    document.body.append(button);
    const box = new FloatBox('Styles', () => {});
    box.show(button);
    // (no layout in jsdom: the pane has no width, and a button not on the screen has no size)
    expect(parseFloat(box.el.style.left)).toBeGreaterThan(window.innerWidth / 2);
    box.el.remove();
    const shown = new FloatBox('Styles', () => {});
    button.getBoundingClientRect = () => ({ left: 300, right: 400, top: 40, bottom: 60, width: 100, height: 20 }) as DOMRect;
    shown.show(button);
    expect(parseFloat(shown.el.style.left)).toBe(400);
    expect(parseFloat(shown.el.style.top)).toBe(66);
    shown.el.remove();
  });
});
