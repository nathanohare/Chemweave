// Coordinators batch 1222 (exported pictures, PDFs and printing), the parts that need no browser.
// Every test fails on the code before its fix. Test files and drawings are built here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { strToU8, unzlibSync } from 'fflate';
import ts from 'typescript';
import { Doc, type Shape, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import { newDocument, paraFromStyle, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { documentMeasure } from '../src/text/font-measure';
import { newChartBox } from '../src/sheet/chart-box';
import { itemsToEps } from '../src/render/eps';
import { writePdf } from '../src/io/pdf';
import { woffToSfnt } from '../src/io/font-embed';
import { drawingInPdf, mayHoldAttachment } from '../src/io/picture-drawing';
import { documentPictureSvgToShare, leftOutOfPages } from '../src/io/clipboard';
import { writeBatchItem } from '../src/io/batch-convert';
import { MemoryFolder } from '../src/si/folder';
import { packMemory, packMemoryInTurns, unpackToMemory } from '../src/si/unpack-memory';
import { buildSteps, planOf, DEFAULT_TIMING } from '../src/morph/clip';
import { SchemeClip } from '../src/morph/scheme-clip';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import type { Item } from '../src/render/vector';

// (not imported by name: the code before the fix has no such file, and the other tests here must still load on it)
const { LeftOutPictures } = (Object.values(import.meta.glob<typeof import('../src/render/left-out')>('../src/render/left-out.ts', { eager: true }))[0] ?? {}) as typeof import('../src/render/left-out');

/** A 1 × 1 PNG, and the same with other text after its end, so each is a picture of its own. */
const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const other = (n: number) => 'data:image/png;base64,' + Buffer.concat([Buffer.from(PNG1.split(',')[1], 'base64'), Buffer.from(`copy ${n}`)]).toString('base64');
const picture = (src: string, fx?: Shape['fx']) => ({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src, px: { w: 1, h: 1 }, ...(fx ? { fx } : {}) }) as unknown as Shape;
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fnSource = (head: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };

/** A function of main.ts with everything it uses stubbed: what `deps` gives, else a function that gives nothing. */
function mainFn(head: string, name: string, deps: Record<string, unknown>): (...a: unknown[]) => unknown {
  const scope = new Proxy(deps, {
    has: (_t, k) => typeof k === 'string' && !(k in globalThis) && k !== 'undefined',
    get: (t, k) => (typeof k === 'symbol' ? undefined : k in t ? t[k] : () => undefined),
  });
  // ("with" is not allowed in strict code: the function is made from sloppy text)
  const js = ts.transpileModule(fnSource(head), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, alwaysStrict: false } }).outputText.replace(/^"use strict";/, '');
  return new Function('scope', `with (scope) { ${js}; return ${name}; }`)(scope) as (...a: unknown[]) => unknown;
}

const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
const look = { font: 'Calibri', size: 11 };
function docWith(o: DocObject): DocText {
  const d = newDocument();
  const runs: TextRun[] = [{ ...look, obj: 1, text: '￼' }, { ...look, text: 'Text.' }];
  return { ...d, runs, paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: o } };
}
const laid = (t: DocText) => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);

describe('a Document’s flipped chart in a PDF', () => {
  it('is mirrored on the page, as on screen', () => {
    const chart = newChartBox('column', 360, 216);
    const of = (o: Partial<DocObject>) => {
      const t = docWith({ kind: 'picture', src: PNG1, w: 300, h: 180, px: { w: 1, h: 1 }, chart, ...o } as DocObject);
      return recordPages(t, laid(t), () => null)[0].items;
    };
    const texts = (items: Item[]) => items.flatMap((i) => (i.kind === 'text' ? [i] : []));
    const box = (items: Item[]) => {
      const xs = items.flatMap((i) => (i.kind === 'path' && i.fill ? i.segs.flatMap((s) => ('x' in s ? [s.x] : [])) : []));
      return { min: Math.min(...xs), max: Math.max(...xs), xs };
    };
    const plain = of({}), flipped = of({ flipH: true });
    expect(texts(plain).length).toBeGreaterThan(3);
    // (every filled corner is at the mirrored place in the chart's box)
    const a = box(plain), b = box(flipped);
    const left = 72; // the default page's left margin, 1 inch, where the chart stands
    const mirrored = a.xs.map((x) => 2 * left + 300 - x).sort((x, y) => x - y);
    expect(b.xs.sort((x, y) => x - y).map((x) => Math.round(x))).toEqual(mirrored.map((x) => Math.round(x)));
    expect(b.xs.map(Math.round)).not.toEqual(a.xs.map(Math.round).sort((x, y) => x - y));
  });
});

describe('the pictures a slide’s export waits for', () => {
  it('are those of the layouts the slides use, not of every layout in the template', () => {
    const deck = Deck.blank(new Doc());
    const used = deck.slides[deck.index].layout;
    deck.master = {
      ...deck.master,
      art: { master: { contents: { shapes: [picture(other(1))] } }, layouts: { [used]: { contents: { shapes: [picture(other(2))] } }, elsewhere: { contents: { shapes: [picture(other(3))] } } } },
    } as unknown as Deck['master'];
    // (what Export, Print and Present wait for; its helpers are in a file of their own since this fix)
    const helpers = Object.values(import.meta.glob('../src/deck/deck-pictures.ts', { eager: true }))[0] as Record<string, unknown> | undefined;
    const waits = mainFn('function tabPictures(', 'tabPictures', { ...helpers }) as (tab: unknown, slides: number[]) => { src?: string }[];
    const srcs = waits({ deck, mode: 'slides' }, [deck.index]).map((p) => p.src);
    expect(srcs).toContain(other(1));
    expect(srcs).toContain(other(2));
    expect(srcs).not.toContain(other(3));
  });
});

describe('pictures left out of a PDF or printout', () => {
  const hidden = { clear: '#ffffff' } as Shape['fx'];
  it('are counted as a Document’s pages are recorded, its own and those in its figures', () => {
    const t = docWith({ kind: 'picture', src: PNG1, w: 100, h: 50, px: { w: 1, h: 1 }, fx: hidden } as DocObject);
    let missed = 0;
    recordPages(t, laid(t), () => null, (n) => { missed += n; });
    expect(missed).toBe(1);
    const fig = docWith({ kind: 'drawing', contents: { shapes: [] } } as unknown as DocObject);
    missed = 0;
    recordPages(fig, laid(fig), () => ({ items: [], box: { x1: 0, y1: 0, x2: 10, y2: 10 }, missed: 2 }), (n) => { missed += n; });
    expect(missed).toBe(2);
  });
  it('are counted as a slide is recorded', () => {
    const deck = Deck.blank(new Doc()), d = deck.docOf(0);
    d.edit('pic', () => d.addShape(picture(PNG1, hidden) as never));
    let missed = 0;
    recordSlide(deck.page(0), deck.docOf(0), undefined, (n) => { missed += n; });
    expect(missed).toBe(1);
  });
  it('are said in one message, with the cropped ones that couldn’t be read', () => {
    expect(leftOutOfPages(1, 0)).toBe('one cropped picture could not be read or cut and was left out');
    expect(leftOutOfPages(0, 1)).toBe('one picture could not be read or have its effects applied and was left out');
    expect(leftOutOfPages(1, 2)).toBe('3 pictures could not be read or have their effects applied and were left out');
    // (on the Print screen, before it prints)
    expect(leftOutOfPages(0, 1, 'are')).toBe('one picture could not be read or have its effects applied and is left out');
    expect(leftOutOfPages(2, 0, 'are')).toBe('2 cropped pictures could not be read or cut and are left out');
  });

  /** A command of main.ts run so, and what it says. */
  async function runMain(head: string, name: string, deps: Record<string, unknown>): Promise<string[]> {
    const said: string[] = [];
    await mainFn(head, name, { flash: (m: string) => { said.push(m); }, showError: async (m: string) => { said.push(`error: ${m}`); }, ...deps })();
    return said;
  }
  const tab = { name: 'Figure 1', mode: 'draw' };
  const pic = { items: [], box: { x1: 0, y1: 0, x2: 10, y2: 10 }, missed: 1 };
  const common = {
    ws: { active: tab }, focusTab: () => tab, docActive: () => false, tabPictures: () => [], fxPicturesReady: async () => {}, zoomPicturesReady: async () => true, drawnLabelsReady: async () => true, stereoReady: async () => true,
    saveCopy: async (n: string, _t: unknown, write: (t: unknown) => unknown) => write({ ref: null, name: n }), withExtension: (n: string, e: string) => `${n}.${e}`, writeFile: async () => {}, leftOutOfPages,
    PDF: { extension: 'pdf' }, SVG: { extension: 'svg' }, EMF: { extension: 'emf' }, EPS: { extension: 'eps' }, TIFF: { extension: 'tiff' }, PICTURE: { extension: 'png' },
    takeForExport: () => ({ pic, snap: {}, inside: null, note: '' }), recordPicture: () => ({ ...pic, missed: 0 }),
  };
  it('are said after Export to PDF of a drawing', async () => {
    const said = await runMain('async function exportPdf(', 'exportPdf', { ...common, cropPagesForSvg: async () => 0, writePdf: async () => new Uint8Array() });
    expect(said).toEqual(['Saved Figure 1.pdf; one picture could not be read or have its effects applied and was left out']);
  });
  it('are said on the Print screen, for a drawing and for slides', async () => {
    const one = 'one picture could not be read or have its effects applied and is left out';
    const missedNote = (0, eval)(`(leftOutOfPages) => { ${ts.transpile(main.slice(main.indexOf('const missedNote = '), main.indexOf('\n', main.indexOf('const missedNote = '))))}; return missedNote; }`)(leftOutOfPages) as unknown;
    type Source = { make(o: object, picked?: number[]): Promise<{ note?: string }> };
    const base = { ...common, missedNote, LeftOutPictures, navigator, PAPERS: {}, cropPagesForSvg: async () => 0, endPrintCutProgress: () => {}, itemsToSvg: () => '<svg/>' };
    const canvas = mainFn('function printSource(', 'printSource', { ...base, recordPicture: () => pic, doc: {}, editor: { hasSelection: () => false } })(tab) as Source;
    expect((await canvas.make({})).note).toBe(one);
    const deck = Deck.blank(new Doc()), d = deck.docOf(0);
    d.edit('pic', () => d.addShape(picture(PNG1, hidden) as never));
    const slides = mainFn('function printSource(', 'printSource', { ...base, recordSlide, slidePages: () => [{ page: deck.page(0), doc: d }] })({ ...tab, mode: 'design', deck }) as Source;
    expect((await slides.make({})).note).toBe(one);
  });
  it.each([['emf', 'one picture'], ['eps', 'one picture']])('are said after Export Picture as %s', async (format, what) => {
    const said = await runMain('async function exportPicture(', 'exportPicture', {
      ...common, preflightPane: { now: () => null }, ask: async () => ({ format, dpi: '300', bg: 'white', keep: 'false' }), exportSizes: {}, exportBgPref: 'white', keepDrawingInPictures: false,
      dropUnreadFx: () => 1, itemsToEmfWithPictures: async () => new Uint8Array(), cropPagesForSvg: async () => 0, printCutProgress: () => {}, endPrintCutProgress: () => {}, itemsToEps: async () => '',
      takeForExport: () => ({ pic: { ...pic, missed: 0 }, snap: {}, inside: null, note: '' }),
    });
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(` without ${what} that could not be read`);
  });
});

describe('small raised and lowered characters in EPS and PDF', () => {
  const line = (text: string): Item => ({ kind: 'text', text, x: 10, y: 20, size: 10, family: 'Arial', bold: false, italic: false, color: '#000000', widths: [...text].map(() => 6) }) as unknown as Item;
  it('are written small in EPS, not as "?"', async () => {
    // (H₂O, SO₄²⁻: ² is in the standard fonts, ₂ ₄ and ⁻ are not)
    const eps = await itemsToEps([line('SO₄⁻')], { x1: 0, y1: 0, x2: 100, y2: 40 }, async () => null);
    expect(eps).not.toContain('?)');
    expect(eps).toMatch(/ 6 sf 12 -1\.4 m \(4\) show/);
    expect(eps).toMatch(/ 6 sf 18 2\.8 m /);
  });
  it('are written small in a PDF without embedded fonts, not as "?"', async () => {
    const pdf = Buffer.from(await writePdf([{ w: 100, h: 40, items: [line('H₂O')] }], { image: async () => null })).toString('latin1');
    const at = pdf.indexOf('stream\n');
    const body = Buffer.from(unzlibSync(Buffer.from(pdf.slice(at + 7, pdf.indexOf('\nendstream', at)), 'latin1'))).toString('latin1');
    expect(body).not.toMatch(/\?\)|<3f>/i);
    // (the 2 at 6 pt, 1.4 pt below the line of the letters, which are 10 pt)
    expect(body).toMatch(/ 6 Tf 1 0 0 -1 16 21\.4 Tm/);
  });
});

describe('a font file that stands in for two families', () => {
  it('is in the PDF once', async () => {
    const woff = () => woffToSfnt(new Uint8Array(readFileSync('node_modules/@fontsource/arimo/files/arimo-latin-400-normal.woff')));
    const text = (family: string, y: number): Item => ({ kind: 'text', text: 'Benzene', x: 10, y, size: 10, family, bold: false, italic: false, color: '#000000', widths: Array(7).fill(6) }) as unknown as Item;
    const pdf = Buffer.from(await writePdf([{ w: 100, h: 60, items: [text('Arial', 20), text('Helvetica', 40)] }], { image: async () => null, fonts: async () => [woff()] })).toString('latin1');
    const refs = [...pdf.matchAll(/\/FontFile2 (\d+) 0 R/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    expect((pdf.match(/\/Length1 \d+/g) ?? [])).toHaveLength(1);
    expect(new Set(refs).size).toBe(1);
  });
});

describe('opening a large PDF as a picture', () => {
  const pdfOf = (s: string) => strToU8(`%PDF-1.7\n${s}\n%%EOF`, true);
  it('does not turn all of it into text when it can hold no drawing', () => {
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');
    try {
      const b = new Uint8Array(3_000_000).fill(0x41);
      b.set(pdfOf('1 0 obj << /Type /Catalog >> endobj'));
      expect(drawingInPdf(b)).toBeNull();
      expect(decode.mock.calls.every(([x]) => !x || (x as Uint8Array).byteLength < 1_000_000)).toBe(true);
    } finally { decode.mockRestore(); }
  });
  it('looks further into one that may hold an attached file, however its names are written', () => {
    for (const s of ['/EmbeddedFiles 3 0 R', '/Type/EmbeddedFile', '/EF<</F 4 0 R>>', '/Type /ObjStm /N 5', '/Embedded#46iles 3 0 R', '/#45#46 <<']) expect(mayHoldAttachment(pdfOf(s)), s).toBe(true);
    for (const s of ['/EFfect 1', '/Embedded 2', '(no names)', '/Type /Page', '/']) expect(mayHoldAttachment(pdfOf(s)), s).toBe(false);
  });
});

describe('Batch Convert to SVG', () => {
  it('gives no file, and counts the picture, when the only picture in a drawing could not be read', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ ...picture(PNG1), crop: { l: 0.2, t: 0, r: 0, b: 0 } } as never));
    let missed = 0;
    expect(await writeBatchItem({ name: 'x', doc: d }, 'svg', 300, false, (n) => { missed += n; })).toBeNull();
    expect(missed).toBe(1);
  });
});

describe('Copy as SVG of a Document’s flipped picture', () => {
  it('is flipped as on the page', async () => {
    const pic = { kind: 'picture' as const, src: PNG1, w: 60, h: 30, px: { w: 1, h: 1 } };
    // (mirrored about its own middle)
    const flipped = async (f: object) => (await documentPictureSvgToShare({ ...pic, ...f } as never))!.svg;
    expect(await flipped({ flipH: true })).toContain('transform="translate(30 15) scale(-1 1) translate(-30 -15)"');
    // (upside down: turned half round, then mirrored)
    expect(await flipped({ flipV: true })).toContain('transform="rotate(-180 30 15) translate(30 15) scale(-1 1) translate(-30 -15)"');
    expect((await documentPictureSvgToShare(pic as never))!.svg).not.toContain('transform');
  });
});

describe('packing a large SI project in the browser', () => {
  const project = () => {
    const f = new MemoryFolder('p');
    f.files.set('project.json', strToU8('{"id":"p"}'));
    // (text that takes the packer a while, and a file it keeps as it is)
    const big = new Uint8Array(6_000_000);
    for (let i = 0, x = 1; i < big.length; i++) { x = (x * 48271) % 2147483647; big[i] = 32 + (x % 60); }
    f.files.set('notes.txt', big);
    f.files.set('spectrum.png', big.slice(0, 700_000));
    f.files.set('empty.txt', new Uint8Array());
    return f;
  };
  it('gives the page its turn while it packs, and packs the same files', async () => {
    const f = project();
    let turns = 0;
    const zip = await packMemoryInTurns(f, [], {}, async () => { turns++; });
    expect(turns).toBeGreaterThan(1);
    const back = unpackToMemory(zip, 'p.chemsi');
    expect([...back.files.keys()].sort()).toEqual([...f.files.keys()].sort());
    for (const [k, b] of f.files) expect(Buffer.compare(Buffer.from(back.files.get(k)!), Buffer.from(b)), k).toBe(0);
    expect(back.files.size).toBe(unpackToMemory(packMemory(f), 'p.chemsi').files.size);
    // (what Save and the recovery copy use)
    expect(fnSource('async function packWeb(')).toContain('packMemoryInTurns(');
  });
});

describe('Animate Reaction: a reagent the next step brings in', () => {
  it('is not drawn as formed by the step that makes the product it joins (A → B, then B + C → D)', () => withMeasure((t, s) => arialWidth(t, s), () => {
    // ethanol → acetaldehyde, then acetaldehyde + methylamine → the hemiaminal
    const doc = new Doc(), L = doc.style.bondLength;
    const at = (x: number, y: number, z = 6) => doc.addAtom(x * L, y * L, z).id;
    const arrow = (x: number) => doc.addArrow({ tail: { x: x * L, y: 0 }, head: { x: (x + 3) * L, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 });
    let amine = 0, carbonyl = 0;
    doc.edit('build', () => {
      const a = [at(0, 0), at(0.87, 0.5), at(1.73, 0, 8)]; doc.addBond(a[0], a[1]); doc.addBond(a[1], a[2]);
      arrow(3);
      const b = [at(8, 0), at(8.87, 0.5), at(9.73, 0, 8)]; doc.addBond(b[0], b[1]); carbonyl = doc.addBond(b[1], b[2], 2)!.id;
      doc.addCaption({ x: 11.1 * L, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const c = [at(12.5, 0), at(13.37, 0.5, 7)]; amine = doc.addBond(c[0], c[1])!.id;
      arrow(16);
      const d = [at(21, 0), at(21.87, 0.5), at(22.73, 0, 8), at(21.87, 1.5, 7), at(22.73, 2)];
      doc.addBond(d[0], d[1]); doc.addBond(d[1], d[2]); doc.addBond(d[1], d[3]); doc.addBond(d[3], d[4]);
    });
    const plan = planOf(doc);
    expect(plan.groups).toHaveLength(3);
    const none = { getContext: () => null } as unknown as HTMLCanvasElement;
    const ren = new Renderer(none, none);
    const clip = new SchemeClip(doc, plan, buildSteps(doc, plan, ren), { ...DEFAULT_TIMING }, ren);
    // (part way through the first step, the bonds colored as forming)
    const mid = clip.colorsAt(0, 0.7), forming = [...[...mid.bonds].filter(([, c]) => c !== undefined).map(([id]) => id), ...mid.pi.keys()];
    expect(forming).not.toContain(amine);
    // (what the step does make is still shown)
    expect(forming).toContain(carbonyl);
  }));
});

