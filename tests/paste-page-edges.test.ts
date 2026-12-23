// @vitest-environment jsdom
//
// What is pasted, dropped or inserted on a drawing whose pages have fixed edges: text, tables and
// pictures are kept inside them as structures are, in the same undo step, and the paste's own
// message is not replaced by the one about the edges. (main.ts runs the app when imported, so its
// functions are run from their source. Plumbing test: the sizes and places are invented.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { type Selection, units, joinLoose, moveUnit, selectionBox } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { type PageLook, DEFAULT_PAGE_LOOK, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces } from '../src/page-grid';
import { placedSize } from '../src/render/images';
import { tableWithStructures } from '../src/ui/pasted-cell-drawings';
import { rowsLeftOutNote } from '../src/io/table-clip';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The source of one top-level function of main.ts, `async` and all. */
const fnSource = (name: string): string => {
  const plain = main.indexOf(`\nfunction ${name}(`), later = main.indexOf(`\nasync function ${name}(`);
  const at = Math.max(plain, later);
  expect(at, name).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};
const js = (src: string) => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

const W = 612, H = 792;
const none = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** One page with three fixed edges (it grows only downwards), and the paste functions on it, pasting at `at`. */
function page(at: { x: number; y: number }, how: PageLook['pasteAtWall'] = 'ask', over: Record<string, unknown> = {}) {
  const doc = new Doc();
  doc.bulk(() => doc.setPage({ w: W, h: H, grow: true, walls: { l: 0, r: 0, t: 0 } }));
  const said: string[] = [];
  let asked = 0;
  const editor = {
    sel: none(), tablePart: null as unknown,
    changed: () => {}, placeClear: () => {}, editTable: () => {}, selectedHolder: () => null,
    hasSelection: () => editor.sel.atoms.size + editor.sel.captions.size + editor.sel.arrows.size + editor.sel.shapes.size > 0,
    measure: () => plainMeasure(doc), selBox: () => selectionBox(doc, editor.sel, plainMeasure(doc)), movingBox: () => editor.selBox(),
  };
  const deps: Record<string, unknown> = {
    doc, editor, units, joinLoose, moveUnit, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces, tableWithStructures, plainMeasure, placedSize, rowsLeftOutNote,
    PASTE_MARGIN: 18, pageLook: { ...DEFAULT_PAGE_LOOK, grid: true, pasteAtWall: how }, setPageLook: () => {},
    gridPage: () => doc.page, sameDrawing: () => ({ left: () => false }), finishTyping: () => {},
    ask: async () => { asked++; return { how: 'pages', remember: 'false' }; },
    flash: (m: string) => { said.push(m); }, pasteCentre: () => at, pastePoint: () => at, placingPage: () => undefined, slideContentArea: () => null, deckNow: () => null,
    renderer: { width: 800, height: 600, view: { scale: 1 }, useStyle: () => {}, tableLayout: () => ({ width: 200, height: 90 }), captionFrame: () => ({ x1: 0, y1: -10, x2: 120, y2: 4 }) },
    textMeasure: (t: string, size: number) => t.length * size * 0.5,
    looksLikeChemistry: () => false, htmlToRich: () => null, chem: { ready: true }, isRxn: () => false, leftOutNote: (html?: string) => (html ? 'A picture was left out.' : ''), isReactionSmiles: () => false, engineDownText: (s: string) => `The chemistry engine is loading;${s}.`,
    imageSize: () => ({ w: 200, h: 100 }), dataUrl: () => 'data:image/png;base64,', showableSrc: () => true, webpToPng: async () => new Uint8Array([1]),
    isEmpty: (d: Doc) => !d.atoms.size, fitPasted: () => {}, typicalBondLength: () => 14.4, labelsAllowPaste: async () => true, askStereoGroups: async () => 'keep',
    historyMark: () => ({}), pastedElementListNote: () => '', offerInsertAsPicture: () => {}, placeDrawingInside: async () => false, pickPicture: async () => ({ bytes: new Uint8Array([1]), mime: 'image/png' }),
    ...over,
  };
  const names = ['keepPasteInside', 'keepPasteInsideTold', 'placeTable', 'pasteTable', 'placePicture', 'insertPicture', 'pasteText', 'pasteFrom'];
  const run = new Function(...Object.keys(deps), `${js(names.map(fnSource).join('\n'))}; return { ${names.join(', ')} };`)(...Object.values(deps)) as Record<string, (...a: unknown[]) => Promise<unknown>>;
  return { doc, editor, said, run, asked: () => asked, steps: () => doc.stepsSince(undefined) };
}

describe('keeping what is pasted inside the page\'s fixed edges', () => {
  const near = { x: W - 10, y: 5 };
  it.each([
    ['text', async (p: ReturnType<typeof page>) => p.run.pasteText('A long note about the workup')],
    ['a table', async (p: ReturnType<typeof page>) => p.run.pasteFrom(() => ({ kind: 'table', rows: [['Entry', 'Yield'], ['1', '90']].map((r) => r.map((text) => ({ runs: [{ text }] }))) }))],
    ['a picture', async (p: ReturnType<typeof page>) => p.run.pasteFrom(() => ({ kind: 'picture', bytes: new Uint8Array([1]), mime: 'image/png' }))],
    ['a WebP picture', async (p: ReturnType<typeof page>) => p.run.placePicture(new Uint8Array([1]), 'image/webp', near)],
    ['an inserted picture', async (p: ReturnType<typeof page>) => p.run.insertPicture()],
  ] as const)('%s pasted across a corner is moved in, unasked, and one undo takes it back', async (_what, paste) => {
    const p = page(near);
    await paste(p);
    const b = p.editor.selBox()!;
    expect(b.x1).toBeGreaterThanOrEqual(0);
    expect(b.x2).toBeLessThanOrEqual(W);
    expect(b.y1).toBeGreaterThanOrEqual(0);
    // (one piece has nothing to wrap, so there is nothing to ask)
    expect(p.asked()).toBe(0);
    p.doc.undo();
    expect(p.doc.captions.size + p.doc.shapes.size).toBe(0);
    expect(p.doc.canUndo()).toBe(false);
  });

  it('a picture dropped in the middle of the page stays where it was dropped', async () => {
    const p = page({ x: 0, y: 0 });
    await p.run.placePicture(new Uint8Array([1]), 'image/png', { x: 300, y: 300 });
    const b = p.editor.selBox()!;
    expect((b.x1 + b.x2) / 2).toBeCloseTo(300, 6);
    expect((b.y1 + b.y2) / 2).toBeCloseTo(300, 6);
  });
});

describe('the paste\'s own message and the one about the page\'s edges', () => {
  it('are said together when a pasted drawing is too large for the room between the edges', async () => {
    let offered = '';
    const src = new Doc();
    const p = page({ x: 300, y: 100 }, 'pages', {
      offerInsertAsPicture: (_p: unknown, _at: unknown, _m: unknown, note: string) => { offered = note; },
      pasteDrawing: async (d: Doc, _s: Doc, at: () => { x: number; y: number }, select: (s: Selection) => void) => {
        const sel = none();
        // (hexane drawn far wider than the page)
        d.edit('Paste', () => { let last = 0; for (let i = 0; i < 6; i++) { const a = d.addAtom(at().x + i * 200, at().y + (i % 2) * 8).id; if (i) d.addBond(last, a); last = a; sel.atoms.add(a); } });
        select(sel);
        return { sel, note: 'The element lists were left out.' };
      },
    });
    src.edit('make', () => src.addAtom(0, 0));
    await p.run.pasteFrom(() => ({ kind: 'drawing', doc: src, picture: { bytes: new Uint8Array([1]), mime: 'image/png' } }));
    const last = p.said[p.said.length - 1];
    expect(last).toContain('The element lists were left out.');
    expect(last).toContain('larger than the room');
    // (and the offer to insert the picture itself keeps both)
    expect(offered).toBe(last);
  });

  it('says what text from a web page left out together with it', async () => {
    const p = page({ x: W - 10, y: 5 });
    await p.run.pasteText('A long note about the workup', '<p>A long note</p><img>');
    expect(p.said[p.said.length - 1]).toContain('A picture was left out.');
  });

  it('pastes a structure\'s notes with the message about the edges', () => {
    const src = fnSource('pasteChemistry');
    expect(src).toContain("await keepPasteInside(false, false, notes.join(' '))");
  });
});
