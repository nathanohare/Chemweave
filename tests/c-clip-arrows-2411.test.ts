// @vitest-environment jsdom
//
// Paste from a menu in a browser, the head sizes of new arrows, and the lasso over a bracket.
// The clipboard is made up, and the two readers of main.ts are run with the app round them stood in
// for. No chemistry values are checked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawThings } from '../src/ai/ink-draw';
import { cleanUpArrow, pushArrow } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { formatDefaults } from '../src/chem/smart-format';
import { formatSmart, makeSmart } from '../src/chem/smart-scheme';
import { Editor } from '../src/editor/editor';
import * as clipboard from '../src/io/clipboard';
import { copyMarkIn } from '../src/io/table-clip';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { mayBeRaised, RAISES } from '../src/sheet/raised-text';
import { siDrawingStyle } from '../src/si/drawing-style';
import { htmlToRich } from '../src/text/html';

HTMLCanvasElement.prototype.getContext = (() => null) as never;

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of main.ts, run with `deps` as what it finds round it. */
function run<T>(name: string, deps: Record<string, unknown>): T {
  const at = main.indexOf(`async function ${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 3), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return new Function(...Object.keys(deps), `${js}\nreturn ${name};`)(...Object.values(deps)) as T;
}
const { looksLikeCdxml, mayHoldOwnDrawing, readWebClipboard } = clipboard;
const app = {
  refusedCopyDrawing: () => null, nativeClipboard: false, readPasteEvent: async () => null, copiedCellsHtml: () => null, copyMarkIn, mayBeRaised, RAISES,
  looksLikeCdxml, mayHoldOwnDrawing, readWebClipboard, readMenuClipboard: clipboard.readMenuClipboard,
};
/** The browser's clipboard, and how often the person would be asked about it. */
const board = (data: Record<string, string | Error>): string[] => {
  const asked: string[] = [];
  const item = { types: Object.keys(data), getType: async (t: string) => { const v = data[t]; if (v instanceof Error) throw v; return { text: async () => v, arrayBuffer: async () => new TextEncoder().encode(v).buffer }; } };
  vi.stubGlobal('navigator', { clipboard: { read: async () => { asked.push('read'); return [item]; }, readText: async () => { asked.push('readText'); const v = data['text/plain']; return typeof v === 'string' ? v : ''; } } });
  return asked;
};
afterEach(() => { vi.unstubAllGlobals(); });

describe('Paste from a menu in a browser', () => {
  it('asks once for text the browser names and does not give', async () => {
    const asked = board({ 'text/plain': new Error('NotFoundError'), 'text/html': '<b>x</b>' }), got = await clipboard.readMenuClipboard();
    expect([got.text, await got.html(), asked]).toEqual(['', '<b>x</b>', ['read']]);
  });
  it('asks once on a drawing', async () => {
    for (const text of ['CCO', 'Some words']) {
      const asked = board({ 'text/plain': text });
      expect(await clipboard.readWebMenu()).toEqual({ kind: 'text', text });
      expect(asked, text).toEqual(['read']);
    }
    // (every Paste of main.ts that no paste event starts, outside the sheet and the document, reads it so)
    expect(main.match(/readWebClipboard\(/g)).toHaveLength(3);
    expect(main.match(/readWebMenu/g)!.length).toBeGreaterThan(4);
  });
  it('pastes the text beside HTML the browser names and does not give', async () => {
    for (const name of ['readCells', 'readDocPaste']) {
      const read = run<(e: null, html?: boolean) => Promise<{ text?: string }>>(name, app);
      board({ 'text/plain': 'CCO', 'text/html': new Error('DataError'), 'image/png': new Error('DataError') });
      expect(await read(null, true), name).toMatchObject({ text: 'CCO' });
    }
  });
  it('does not paste the last drawing for a text the browser does not give', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(0, 0, 8); });
    vi.stubGlobal('ClipboardItem', undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => undefined } });
    await clipboard.copyDrawing(doc, false).catch(() => undefined);
    board({ 'text/plain': '' });
    expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    board({ 'text/plain': new Error('NotFoundError') });
    expect((await clipboard.readWebMenu()).kind).toBe('nothing');
    clipboard.forgetCopy();
  });
  it('asks once for a cell’s text that reads as a structure', async () => {
    const read = run<(e: null) => Promise<{ text?: string }>>('readCells', app);
    // (no source needed: words of letters a SMILES can have too, only passed on)
    for (const text of ['CCO', 'C10', '5N']) {
      const asked = board({ 'text/plain': text });
      expect(await read(null)).toMatchObject({ text });
      expect(asked, text).toEqual(['read']);
    }
  });
  it('asks once in a document, for text, its mark and a picture', async () => {
    const read = run<(e: null, html?: boolean) => Promise<{ text?: string; mark?: string; picture?: { mime: string } }>>('readDocPaste', app);
    let asked = board({ 'text/plain': 'Some words', 'text/html': '<p>Some words</p>' });
    expect(await read(null, true)).toMatchObject({ text: 'Some words', mark: '<p>Some words</p>' });
    expect(asked).toEqual(['read']);
    asked = board({ 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' });
    await read(null, true);
    expect(asked).toEqual(['read']);
  });
  it('takes a raised number from a web page as that, not as the same digits copied in the sheet', async () => {
    const read = run<(e: null) => Promise<{ foreign?: boolean; copyId?: string }>>('readCells', app);
    board({ 'text/plain': '105', 'text/html': '10<sup>5</sup>' });
    expect((await read(null)).foreign).toBe(true);
    board({ 'text/plain': '105', 'text/html': '<table data-cw-copy="k1"><tr><td>105</td></tr></table>' });
    expect(await read(null)).toMatchObject({ copyId: 'k1' });
    // (text with no HTML beside it at all is another program's: a copy of cells made here always
    // puts its table on the clipboard as HTML too, so the cells copied here are not pasted back
    // over text that only looks the same (#2590))
    board({ 'text/plain': '105' });
    expect((await read(null)).foreign).toBe(true);
  });
  it('reads raised text whatever case its style is written in', () => {
    const runs = (html: string): unknown => htmlToRich(html)!.runs;
    expect(runs('<p>10<span style="VERTICAL-ALIGN: SUPER">5</span></p>')).toEqual(runs('<p>10<span style="vertical-align: super">5</span></p>'));
    for (const css of ['font-weight: bold', 'font-style: italic', 'text-decoration: underline', 'font-size: 16px']) expect(runs(`<p>a<span style="${css.toUpperCase()}">b</span></p>`), css).toEqual(runs(`<p>a<span style="${css}">b</span></p>`));
    expect(runs('<p>10<span style="vertical-align: super">5</span></p>')).not.toEqual(runs('<p>10<span>5</span></p>'));
  });
});

describe('an arrow width set in the drawing style', () => {
  const styled = (style: object): Doc => { const doc = new Doc(); Object.assign(doc.style, { arrowHeadLength: undefined, arrowHeadWidth: undefined }, style); return doc; };
  it('sizes the heads that Smart Format shows and goes back to', () => {
    const doc = styled({ arrowWidth: 2 });
    // (no source needed: ten widths long and two and a half wide is the app's own rule for a head the style gives no size)
    expect(formatDefaults(doc).headLength).toBe(20);
    const m = plainMeasure(doc), sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    let id = 0;
    doc.edit('Draw', () => {
      const caps = ['A', 'B'].map((text, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text }], justify: 'center' }).id);
      for (const c of caps) sel.captions.add(c);
      sel.arrows.add(doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: 35, y: 0 }, head: { x: 85, y: 0 }, step: { reactants: [`c${caps[0]}`], products: [`c${caps[1]}`], above: [], below: [], manual: true } }).id);
      id = makeSmart(doc, m, sel)!;
      formatSmart(doc, m, id, { headLength: 7 });
      formatSmart(doc, m, id, undefined);
    });
    // (this one has no width of its own, so it is drawn at the line width and its head goes by that)
    const [arrow] = doc.arrows.keys(), lw = doc.style.lineWidth, heads = (): number[][] => [...doc.arrows.values()].map((r) => [r.headLength, r.headWidth]);
    expect(heads()[0][0]).toBeCloseTo(lw * 10);
    doc.edit('Draw', () => { doc.updateArrow(arrow, { lineWidth: 2, headLength: 6, headWidth: 1.5 }); formatSmart(doc, m, id, { headLength: 7 }); formatSmart(doc, m, id, undefined); });
    expect(heads()).toEqual([[20, 5]]);
    // (an older file's head of no size gets the style's)
    doc.edit('Draw', () => { doc.updateArrow(arrow, { headLength: 0 }); formatSmart(doc, m, id, { speciesSize: 9 }); });
    expect(heads()).toEqual([[20, 5]]);
    doc.edit('Draw', () => { doc.updateArrow(arrow, { headLength: 0, lineWidth: undefined }); formatSmart(doc, m, id, { speciesSize: 10 }); });
    expect(heads()[0][0]).toBeCloseTo(lw * 10);
  });
  it('is the width of a curved arrow whose own is not told, and not of one drawn before', () => {
    const doc = styled({}), m = plainMeasure(doc), L = doc.style.bondLength;
    const ids: number[] = [];
    doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 8), b = doc.addAtom(3 * L, 0, 6); ids.push(a.id, b.id); });
    const push = (o: object): unknown => { const p = pushArrow(doc, m, { kind: 'atom', id: ids[0] }, { kind: 'atom', id: ids[1] }, o)!; return [p.tail, p.head, p.sweep, p.bez]; };
    const thin = push({}), drawn = { tail: { x: 0, y: -4 }, head: { x: 3 * L, y: -4 }, sweep: 90, headStyle: 'full' as const }, clean = cleanUpArrow(doc, m, drawn);
    doc.style.arrowWidth = 4;
    expect(cleanUpArrow(doc, m, drawn)).toEqual(clean);
    expect(cleanUpArrow(doc, m, { ...drawn, lineWidth: 4 })).not.toEqual(clean);
    expect(push({})).toEqual(push({ lineWidth: 4 }));
    expect(push({ lineWidth: doc.style.lineWidth })).toEqual(thin);
    expect(push({})).not.toEqual(thin);
  });
  it('makes room for the heads of the arrows that Arrange adds', () => {
    const lengths = (style: object): number[] => {
      const doc = styled(style), m = plainMeasure(doc), atoms = new Set<number>();
      doc.edit('Draw', () => { for (const x of [0, 100]) { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 14, 0, 8); doc.addBond(a.id, b.id, 1); atoms.add(a.id).add(b.id); } });
      applyArrange(doc, m, planArrange(doc, m, { atoms, captions: new Set(), arrows: new Set(), shapes: new Set() } as never, { kind: 'rows', perRow: 3 } as never)!);
      return [...doc.arrows.values()].map((r) => Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y));
    };
    // (a head longer than the shortest arrow there is room for)
    const [usual] = lengths({ arrowHeadLength: 10 }), [long] = lengths({ arrowHeadLength: 60 });
    expect(long).toBeGreaterThan(Math.max(usual, 60));
  });
  it('gives an arrow that Arrange adds the head of the first step, whichever was drawn first', () => {
    for (const firstDrawn of [0, 1]) {
      const doc = styled({}), m = plainMeasure(doc), atoms = new Set<number>(), arrows = new Set<number>(), first: number[] = [];
      doc.edit('Draw', () => {
        for (const x of [0, 120, 240, 360]) { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 14, 0, 8); doc.addBond(a.id, b.id, 1); atoms.add(a.id).add(b.id); first.push(a.id); }
        for (const k of [firstDrawn, 1 - firstDrawn]) arrows.add(doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: k ? 6 : 50, headWidth: 2, tail: { x: 35 + 120 * k, y: 0 }, head: { x: 95 + 120 * k, y: 0 }, step: { reactants: [`a${first[k]}`], products: [`a${first[k + 1]}`], above: [], below: [], manual: true } }).id);
      });
      const added = applyArrange(doc, m, planArrange(doc, m, { atoms, captions: new Set(), arrows, shapes: new Set() } as never, { kind: 'line' } as never)!);
      const r = [...doc.arrows.values()].find((a) => !arrows.has(a.id))!;
      expect([r.headLength, added.length > 0], String(firstDrawn)).toEqual([50, true]);
      expect(Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y)).toBeGreaterThan(50);
    }
  });
  it('sizes the arrows that handwriting is turned into', () => {
    const arrow = (kind: string): object => {
      const doc = styled({ arrowWidth: 2 });
      doc.edit('Draw', () => { drawThings(doc, [{ item: { kind: 'arrow', arrow: kind, direction: null, above: '', below: '', marks: [1], note: '', sure: true }, box: { x1: 100, y1: 20, x2: 200, y2: 80 }, line: { tail: { x: 100, y: 50 }, head: { x: 200, y: 50 }, sweep: 0 } } as never]); });
      const [{ headLength, headWidth, lineWidth, shaftSpacing }] = doc.arrows.values();
      return { headLength, headWidth, lineWidth, shaftSpacing };
    };
    expect(arrow('reaction')).toEqual({ headLength: 20, headWidth: 5, lineWidth: 2, shaftSpacing: undefined });
    // (no source needed: a retrosynthetic arrow's shafts are six widths apart, as the arrow tool draws them)
    expect(arrow('retro')).toEqual({ headLength: 12, headWidth: 3, lineWidth: 2, shaftSpacing: 12 });
  });
  it('is left out of an SI project’s style when it is nothing or no number', () => {
    const style = (drawing_style: object): object => { const { arrowWidth, arrowHeadLength, arrowHeadWidth } = siDrawingStyle({ drawing_style } as never); return { arrowWidth, arrowHeadLength, arrowHeadWidth }; };
    expect(style({ arrowWidth: 0, arrowHeadLength: 0, arrowHeadWidth: 'wide' })).toEqual({});
    // (and the other sizes, though a margin can be nothing)
    const usual = siDrawingStyle({}), other = siDrawingStyle({ drawing_style: { bondLength: 0, lineWidth: 0, arrowTextSize: 0, marginWidth: 0 } } as never);
    expect([other.bondLength, other.lineWidth, other.arrowTextSize, other.marginWidth]).toEqual([usual.bondLength, usual.lineWidth, usual.arrowTextSize, 0]);
    // (within what the Drawing Style window takes)
    expect(style({ arrowWidth: 1.5, arrowHeadLength: 900, arrowHeadWidth: 3 })).toEqual({ arrowWidth: 1.5, arrowHeadLength: 30, arrowHeadWidth: 3 });
  });
});

describe('the lasso over a bracket', () => {
  const pick = (shape: object, inside: (x: number, y: number) => boolean): number => {
    const doc = new Doc(), scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
    vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } disconnect() { /* nor here */ } });
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    doc.edit('Draw', () => { doc.addShape({ kind: 'bracket', bracket: 'square', x1: 0, y1: 90, x2: 0, y2: 0, ...shape } as never); });
    (ed as unknown as { selectWithin(r: object, inside: (x: number, y: number) => boolean, add: boolean): void }).selectWithin({ x1: -99, y1: -99, x2: 199, y2: 199 }, inside, false);
    return ed.sel.shapes.size;
  };
  it('leaves it alone when it goes round its ends and not its middle', () => {
    for (const bracket of ['square', 'round', 'curly']) {
      expect(pick({ bracket }, (_x, y) => y < 20 || y > 70), bracket).toBe(0);
      expect(pick({ bracket }, (x, y) => x > -5 && x < 5 && y > -5 && y < 95), bracket).toBe(1);
    }
  });
  it('takes a round one when it goes close round the arc', () => {
    // (the arc bows 0.135 of the bracket's length out from the line between its ends: BOW in src/objects.ts)
    const sag = 0.135 * 90, r = (45 * 45 + sag * sag) / (2 * sag), near = (x: number, y: number) => Math.abs(Math.hypot(x - (r - sag), y - 45) - r) < 4;
    expect(pick({ bracket: 'round' }, near)).toBe(1);
    expect(pick({ bracket: 'round' }, (x, y) => near(x, y) && y < 70)).toBe(0);
  });
  it('takes a pair only with both its halves', () => {
    expect(pick({ pair: true }, (x) => x < 20)).toBe(0);
    expect(pick({ pair: true }, (x) => x < 70)).toBe(1);
  });
});
