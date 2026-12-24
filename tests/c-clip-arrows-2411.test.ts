// @vitest-environment jsdom
//
// Paste from a menu in a browser, the head sizes of new arrows, and the lasso over a bracket.
// The clipboard is made up, and the two readers of main.ts are run with the app round them stood in
// for. No chemistry values are checked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pushArrow } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { formatDefaults } from '../src/chem/smart-format';
import { formatSmart, makeSmart } from '../src/chem/smart-scheme';
import { Editor } from '../src/editor/editor';
import * as clipboard from '../src/io/clipboard';
import { copyMarkIn } from '../src/io/table-clip';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { mayBeRaised } from '../src/sheet/raised-text';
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
  refusedCopyDrawing: () => null, nativeClipboard: false, readPasteEvent: async () => null, copiedCellsHtml: () => null, copyMarkIn, mayBeRaised,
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
    // (with no HTML nothing says whose it is: the text alone is compared, as before)
    board({ 'text/plain': '105' });
    expect((await read(null)).foreign).toBeUndefined();
  });
  it('reads raised text whatever case its style is written in', () => {
    const runs = (html: string): unknown => htmlToRich(html)!.runs;
    expect(runs('<p>10<span style="VERTICAL-ALIGN: SUPER">5</span></p>')).toEqual(runs('<p>10<span style="vertical-align: super">5</span></p>'));
    expect(runs('<p>10<span style="vertical-align: super">5</span></p>')).not.toEqual(runs('<p>10<span>5</span></p>'));
  });
});

describe('an arrow width set in the drawing style', () => {
  const styled = (style: object): Doc => { const doc = new Doc(); Object.assign(doc.style, { arrowHeadLength: undefined, arrowHeadWidth: undefined }, style); return doc; };
  it('sizes the heads that Smart Format shows and goes back to', () => {
    const doc = styled({ arrowWidth: 2 });
    // (a head is 10 line widths long where the style gives no size: src/style.ts, newArrowSizes)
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
    expect([...doc.arrows.values()].map((r) => r.headLength)).toEqual([20]);
    // (an older file's head of no size gets the style's)
    doc.edit('Draw', () => { doc.updateArrow([...doc.arrows.keys()][0], { headLength: 0 }); formatSmart(doc, m, id, { speciesSize: 9 }); });
    expect([...doc.arrows.values()].map((r) => [r.headLength, r.headWidth])).toEqual([[20, 5]]);
  });
  it('is the width of a curved arrow whose own is not told, and not of one drawn before', () => {
    const doc = styled({}), m = plainMeasure(doc), L = doc.style.bondLength;
    const ids: number[] = [];
    doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 8), b = doc.addAtom(3 * L, 0, 6); ids.push(a.id, b.id); });
    const push = (o: object): unknown => { const p = pushArrow(doc, m, { kind: 'atom', id: ids[0] }, { kind: 'atom', id: ids[1] }, o)!; return [p.tail, p.head, p.sweep, p.bez]; };
    const thin = push({});
    doc.style.arrowWidth = 4;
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
  it('is left out of an SI project’s style when it is nothing or no number', () => {
    const style = (drawing_style: object): object => { const { arrowWidth, arrowHeadLength, arrowHeadWidth } = siDrawingStyle({ drawing_style } as never); return { arrowWidth, arrowHeadLength, arrowHeadWidth }; };
    expect(style({ arrowWidth: 0, arrowHeadLength: 0, arrowHeadWidth: 'wide' })).toEqual({});
    // (within what the Drawing Style window takes)
    expect(style({ arrowWidth: 1.5, arrowHeadLength: 900, arrowHeadWidth: 3 })).toEqual({ arrowWidth: 1.5, arrowHeadLength: 30, arrowHeadWidth: 3 });
  });
});

it('the lasso leaves a bracket alone when it goes round its ends and not its middle', () => {
  const doc = new Doc(), scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div'), ids: number[] = [];
  vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } disconnect() { /* nor here */ } });
  host.append(scene, over);
  const ed = new Editor(doc, new Renderer(scene, over), host);
  doc.edit('Draw', () => { ids.push(doc.addShape({ kind: 'bracket', bracket: 'square', x1: 0, y1: 90, x2: 0, y2: 0 } as never).id); });
  const pick = (inside: (x: number, y: number) => boolean) => {
    (ed as unknown as { selectWithin(r: object, inside: (x: number, y: number) => boolean, add: boolean): void }).selectWithin({ x1: -99, y1: -99, x2: 99, y2: 99 }, inside, false);
    return [...ed.sel.shapes];
  };
  expect(pick((_x, y) => y < 20 || y > 70)).toEqual([]);
  expect(pick((x, y) => x > -5 && x < 5 && y > -5 && y < 95)).toEqual(ids);
});
