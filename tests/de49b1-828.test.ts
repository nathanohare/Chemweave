// @vitest-environment jsdom
//
// PDF, EMF, SVG and picture export lows (batch 3 of 3): kept ChemDraw records through a merged
// drawing, Word objects given back with a new file, Office files told apart by their zip's list of
// contents, EMF PolyDraw, cropped JPEG/PNG and clipped text, pictures loading together, Remove
// Background at a low tolerance, an SVG with a long prolog, Batch Convert's names and caption-only
// chemistry, Copy as SVG of an SVG picture, browser and Windows paste, and Insert Object's TIFF.
// Every file here is built in the test. Chemistry is textbook: ethanol C2H6O (PubChem CID 702) and
// water H2O (PubChem CID 962).

import { describe, it, expect, vi } from 'vitest';
import { zipSync } from 'fflate';

/** The Windows clipboard as the stand-in holds it: format name → bytes (the first of the names asked for that it has). */
const board = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: { names: string[] }) => {
    if (cmd !== 'clipboard_read') return new ArrayBuffer(0);
    const { packFormats } = await import('../src/io/clipboard');
    const name = args.names.find((n) => board.has(n));
    return name ? packFormats([[name, board.get(name)!]]).buffer : new ArrayBuffer(0);
  },
}));

import { Doc } from '../src/model';
import { mergeDrawing } from '../src/io/ole-kept';
import { withFile, fromEmbedSource } from '../src/io/ole-object';
import { writeCfb } from '../src/io/cfb';
import { emfToSvg, rgbaToPng } from '../src/render/emf-read';
import { picturesDecoded, imageSize } from '../src/render/images';
import { removeBackground } from '../src/render/picture-fx';
import { freeBatchName, releaseBatchName, writeBatchItem, smilesLine } from '../src/io/batch-convert';
import { drawingSvgToShare, copyDrawing, forgetCopy, nativeClipboardDrawing, nativeDrawingText, readPasteEvent, readWebClipboard, rememberCopiedPicture, setSmilesMaker, CDX_FORMAT, OWN_FORMAT, WEB_NATIVE_FORMAT } from '../src/io/clipboard';
import { svgWithDrawing } from '../src/io/picture-drawing';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx } from '../src/io/cdx';
import { dataUrl } from '../src/render/images';
import { showsContents } from '../src/render/object-picture';

/** Ethanol (C–C–O) with a caption saying `note`. */
function ethanol(note = 'ethanol'): Doc {
  const d = new Doc();
  d.bulk(() => {
    const c1 = d.addAtom(100, 100), c2 = d.addAtom(112.5, 92.8), o = d.addAtom(125, 100, 8);
    d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
    d.addCaption({ x: 100, y: 130, runs: [{ text: note }], justify: 'left' });
  });
  return d;
}

/** Builds an EMF a record at a time, with a header for a 1000 × 500 pixel picture on a 100 px/mm device (as tests/emf-read.test.ts). */
class Emf {
  private recs: number[][] = [];
  rec(type: number, ...ints: number[]): this { this.recs.push([type, 8 + ints.length * 4, ...ints]); return this; }
  raw(type: number, body: Uint8Array): this {
    const padded = new Uint8Array(Math.ceil(body.length / 4) * 4);
    padded.set(body);
    const words = new Int32Array(padded.buffer);
    this.recs.push([type, 8 + padded.length, ...words]);
    return this;
  }
  bytes(): Uint8Array {
    const header = new DataView(new ArrayBuffer(108));
    const h = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    h.forEach((v, i) => header.setInt32(i * 4, v | 0, true));
    const words = [...this.recs, [14, 20, 0, 16, 20]].flat();
    const out = new Uint8Array(108 + words.length * 4);
    out.set(new Uint8Array(header.buffer));
    const dv = new DataView(out.buffer);
    words.forEach((v, i) => dv.setInt32(108 + i * 4, v | 0, true));
    return out;
  }
}

describe('kept ChemDraw records go with a merged drawing', () => {
  it('mergeDrawing copies the records, naming the merged atoms', () => {
    const src = ethanol();
    const [c1] = [...src.atoms.keys()];
    src.kept = [{ xml: '<annotation Keyword="x"/>', refs: { '1': `a${c1}` } }];
    const doc = new Doc();
    let ids!: ReturnType<typeof mergeDrawing>;
    doc.bulk(() => { doc.addAtom(0, 0); /* (so the merged atoms get other ids) */ ids = mergeDrawing(doc, src, (p) => p); });
    expect(doc.kept).toHaveLength(1);
    expect(doc.kept[0].refs['1']).toBe(`a${ids.a.get(c1)}`);
  });
});

describe('Word objects and Office files', () => {
  it('an Office object whose name has no extension takes a changed file back as its Office part', () => {
    const docx = zipSync({ 'word/document.xml': new TextEncoder().encode('<w:document/>') });
    const got = withFile({ prog: 'Word.Document.12', part: 'ole', ext: 'bin', data: 'data:application/octet-stream;base64,', name: 'Report' }, { name: 'Report.docx', bytes: docx });
    expect(got?.part).toBe('package');
    expect(got?.ext).toBe('docx');
    expect(got?.name).toBe('Report');
  });
  it('an Office file whose main part comes after more than 1 MiB of other parts is still told apart', () => {
    // (a stored picture first, its bytes all different from a part name)
    const big = new Uint8Array(1_200_000).fill(0x20);
    const xlsx = zipSync({ 'xl/media/image1.png': [big, { level: 0 }], 'xl/workbook.xml': new TextEncoder().encode('<workbook/>') });
    const got = fromEmbedSource(writeCfb([['Package', xlsx]]));
    expect(got?.ext).toBe('xlsx');
    expect(got?.part).toBe('package');
  });
});

describe('EMF pictures', () => {
  it('PolyDraw closes a figure when the close flag is on a Bézier\'s end point', () => {
    // PT_MOVETO 6, then PT_BEZIERTO 4, 4 and PT_BEZIERTO | PT_CLOSEFIGURE 5 ([MS-EMF] 2.3.5.26, Point enumeration)
    const body = new Uint8Array(16 + 4 + 4 * 8 + 4);
    const v = new DataView(body.buffer);
    v.setUint32(16, 4, true);
    [[0, 0], [100, 0], [100, 100], [0, 100]].forEach(([x, y], i) => { v.setInt32(20 + i * 8, x, true); v.setInt32(24 + i * 8, y, true); });
    body.set([6, 4, 4, 5], 52);
    const r = emfToSvg(new Emf().raw(56, body).bytes())!;
    expect(r.svg).toMatch(/M0 0C100 0 100 100 0 100Z/);
    // and not when it is only on the first control point
    body.set([6, 5, 4, 4], 52);
    const r2 = emfToSvg(new Emf().raw(56, body).bytes())!;
    expect(r2.svg).toMatch(/M0 0C100 0 100 100 0 100"/);
  });

  it('a PNG inside StretchDIBits draws only the part its source rectangle names', () => {
    // a 4 × 2 PNG, of which the right half (x 2, width 2) is drawn into a 100 × 50 box
    const png = rgbaToPng(new Uint8Array(4 * 2 * 4).fill(255), 4, 2);
    const bmi = new Uint8Array(40);
    const b = new DataView(bmi.buffer);
    b.setUint32(0, 40, true); b.setInt32(4, 4, true); b.setInt32(8, 2, true); b.setUint16(12, 1, true); b.setUint32(16, 5, true); b.setUint32(20, png.length, true);
    // StretchDIBits ([MS-EMF] 2.3.1.7): bounds, dest x y, src x y w h, bmi offset and size, bits offset and size, usage, rop, dest w h
    const head = new Uint8Array(72);
    const h = new DataView(head.buffer);
    const ints = [0, 0, 100, 50, 10, 20, 2, 0, 2, 2, 80, 40, 120, png.length, 0, 0xcc0020, 100, 50];
    ints.forEach((n, i) => h.setInt32(i * 4, n, true));
    const body = new Uint8Array(72 + 40 + png.length);
    body.set(head); body.set(bmi, 72); body.set(png, 112);
    const r = emfToSvg(new Emf().raw(81, body).bytes())!;
    expect(r.svg).toContain('<clipPath id="emfclip1"><rect width="1" height="1"/></clipPath>');
    expect(r.svg).toMatch(/<image x="-1" y="0" width="2" height="1" preserveAspectRatio="none" href="data:image\/png;base64,/);
  });

  it('ExtTextOut with ETO_CLIPPED cuts the text to its rectangle', () => {
    const txt = new Uint8Array(76 + 4);
    const tv = new DataView(txt.buffer);
    // reference point, 2 characters, string at 76 + 8, options ETO_CLIPPED (4), rectangle 0 0 30 20
    tv.setInt32(28, 5, true); tv.setInt32(32, 10, true); tv.setUint32(36, 2, true); tv.setUint32(40, 84, true); tv.setUint32(44, 4, true);
    [0, 0, 30, 20].forEach((n, i) => tv.setInt32(48 + i * 4, n, true));
    [...'Hi'].forEach((c, i) => tv.setUint16(76 + i * 2, c.charCodeAt(0), true));
    const r = emfToSvg(new Emf().rec(18, 1).raw(84, txt).bytes())!;
    expect(r.svg).toContain('<clipPath id="emfclip1"><path d="M0 0L30 0L30 20L0 20Z"');
    expect(r.svg).toMatch(/<g clip-path="url\(#emfclip1\)"><text [^>]*>Hi<\/text>/);
  });
});

describe('pictures', () => {
  it('waiting for pictures starts every one of them loading at once', async () => {
    const started: string[] = [];
    const real = (globalThis as { Image?: unknown }).Image;
    (globalThis as { Image?: unknown }).Image = class { onload: unknown; onerror: unknown; set src(s: string) { started.push(s); } };
    try {
      const a = 'data:image/png;base64,QUFB', b = 'data:image/png;base64,QkJC';
      await picturesDecoded([a, b], 10);
      expect(started).toEqual([a, b]);
    } finally {
      (globalThis as { Image?: unknown }).Image = real;
    }
  });

  it('Remove Background at 1% tolerance takes a pure white border', () => {
    // 10 × 10 white with a black 4 × 4 square in the middle
    const w = 10, h = 10, d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) d.set([0, 0, 0, 255], (y * w + x) * 4);
    const gone = removeBackground(d, w, h, { tol: 0.01 });
    expect(gone).toBe(100 - 16);
    expect(d[(5 * w + 5) * 4 + 3]).toBeGreaterThan(0);
  });

  it('an SVG with a prolog of more than 2000 bytes still has a size', () => {
    const svg = `<?xml version="1.0"?>\n<!-- ${'x'.repeat(3000)} -->\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>`;
    expect(imageSize(new TextEncoder().encode(svg), 'image/svg+xml')).toEqual({ w: 10, h: 20 });
  });

  it('Insert Object does not say a TIFF picture is shown as its contents (it is shown as an icon)', () => {
    expect(showsContents('scan.tiff')).toBe(false);
    expect(showsContents('scan.tif')).toBe(false);
    expect(showsContents('photo.png')).toBe(true);
  });
});

describe('Batch Convert', () => {
  it('two conversions into one folder at the same time never pick the same name', async () => {
    // (the folder holds nothing yet; each check waits, as a real folder's does)
    const taken = async () => { await new Promise((r) => setTimeout(r, 5)); return false; };
    const [a, b] = await Promise.all([freeBatchName('ethanol', 'png', new Set(), taken, '/out'), freeBatchName('ethanol', 'png', new Set(), taken, '/out')]);
    expect(a).not.toBe(b);
    releaseBatchName('/out', a); releaseBatchName('/out', b);
    // once written (released), the folder itself says whether a name is taken
    expect(await freeBatchName('ethanol', 'png', new Set(), async () => false, '/out')).toBe('ethanol.png');
    releaseBatchName('/out', 'ethanol.png');
  });

  it('a drawing whose chemistry is only a caption is written as MOL and SMILES', async () => {
    const d = new Doc();
    d.bulk(() => { d.addCaption({ x: 0, y: 0, runs: [{ text: 'H2O' }], justify: 'left', chem: true }); });
    const mol = await writeBatchItem({ name: 'water', doc: d }, 'mol');
    expect(typeof mol).toBe('string');
    // water: one oxygen (PubChem CID 962)
    expect(mol as string).toMatch(/\d O {3}/);
    const line = await smilesLine({ name: 'water', doc: d }, { style: d.style, smilesToMol: async () => null, molToSmiles: async () => 'O' });
    expect(line).toBe('O\twater');
  });
});

describe('Copy as SVG of an SVG picture', () => {
  it('leaves out the drawing the picture held from before', async () => {
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', writeCdxml(ethanol()));
    expect(svg).toContain('chemweave-drawing');
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: dataUrl(new TextEncoder().encode(svg), 'image/svg+xml') }); });
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg).toContain('<rect');
    expect(got?.svg).not.toContain('chemweave-drawing');
  });
});

describe('paste', () => {
  /** What each copy put on the browser's clipboard. */
  const written: Record<string, unknown>[] = [];
  /** Stand-ins for what jsdom lacks (a canvas that measures text, Path2D, ClipboardItem), as tests/clipboard-outside-review-g.test.ts. */
  function browserStandIns(): () => void {
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
    const real = proto.getContext;
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    const gp = globalThis as unknown as { Path2D?: unknown; ClipboardItem?: unknown };
    const realPath = gp.Path2D, realItem = gp.ClipboardItem;
    gp.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    gp.ClipboardItem = class { static supports() { return true; } constructor(public items: Record<string, unknown>) { written.push(items); } };
    const realClip = (navigator as unknown as { clipboard?: unknown }).clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {} } });
    return () => {
      proto.getContext = real;
      gp.Path2D = realPath;
      gp.ClipboardItem = realItem;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
      forgetCopy();
    };
  }
  const item = (types: Record<string, string>) => ({ types: Object.keys(types), getType: async (t: string) => ({ text: async () => types[t] }) });
  const pngFile = { type: 'image/png', arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer } as unknown as File;
  const captionOf = (got: { kind: string }) => [...(got as { doc: Doc }).doc.captions.values()][0]?.runs[0].text;

  it('a browser paste reads another window\'s drawing with the same SMILES before this window\'s last copy', async () => {
    const undo = browserStandIns();
    setSmilesMaker(async () => 'CCO');
    try {
      await copyDrawing(ethanol('this window'), null).catch(() => '');
      await written.at(-1)?.['text/plain'];
      const other = nativeDrawingText(ethanol('another window'));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => 'CCO',
        read: async () => [item({ [WEB_NATIVE_FORMAT]: other, 'image/png': '' })],
      } });
      expect(captionOf(await readWebClipboard())).toBe('another window');
      const ev = { clipboardData: { getData: (t: string) => (t === 'text/plain' ? 'CCO' : ''), files: [pngFile], types: ['text/plain', 'Files'] } } as unknown as ClipboardEvent;
      expect(captionOf(await readPasteEvent(ev))).toBe('another window');
      // (with nothing of ours there, this window's own copy, as before)
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'CCO', read: async () => [item({ 'image/png': '' })] } });
      expect(captionOf(await readWebClipboard())).toBe('this window');
    } finally {
      setSmilesMaker(null);
      undo();
    }
  });

  it('a Windows paste takes ChemDraw\'s CDX when our CDXML copy is damaged', async () => {
    board.clear();
    board.set(OWN_FORMAT, new TextEncoder().encode('<?xml version="1.0"?><CDXML><page><fragment'));
    board.set(CDX_FORMAT, cdxmlToCdx(writeCdxml(ethanol())));
    const d = await nativeClipboardDrawing();
    expect(d?.atoms.size).toBe(3);
    board.clear();
  });
  it('review round: Ctrl+V of this window\'s own copy, told by its picture, does not ask the browser for the clipboard', async () => {
    const undo = browserStandIns();
    setSmilesMaker(async () => 'CCO');
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
    const g = globalThis as unknown as { createImageBitmap?: unknown };
    const realBitmap = g.createImageBitmap;
    const standIn = proto.getContext;
    try {
      await copyDrawing(ethanol('this window'), null).catch(() => '');
      await written.at(-1)?.['text/plain'];
      // a canvas whose sample is the shade of what was drawn on it last (a stand-in for pixels, as tests/clipboard-outside-review-g.test.ts)
      let shade = 0;
      proto.getContext = () => ({ fillRect() {}, drawImage(src: { shade?: number }) { shade = src.shade ?? 3; }, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(shade * 10) }) });
      rememberCopiedPicture(Object.assign(document.createElement('canvas'), { width: 40, height: 20 }));
      let pastedShade = 3;
      g.createImageBitmap = async () => ({ shade: pastedShade, close() {} });
      // a PNG's signature and IHDR, 40 × 20 pixels (PNG specification, 11.2.2 IHDR)
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 20, 8, 6, 0, 0, 0]);
      const file = { type: 'image/png', arrayBuffer: async () => png.buffer } as unknown as File;
      let reads = 0;
      const other = nativeDrawingText(ethanol('another window'));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'CCO', read: async () => { reads++; return [item({ [WEB_NATIVE_FORMAT]: other, 'image/png': '' })]; } } });
      const ev = { clipboardData: { getData: (t: string) => (t === 'text/plain' ? 'CCO' : ''), files: [file], types: ['text/plain', 'Files'] } } as unknown as ClipboardEvent;
      expect(captionOf(await readPasteEvent(ev))).toBe('this window');
      expect(reads).toBe(0);
      // another picture beside the same SMILES: another window's copy, read from the clipboard
      pastedShade = 9;
      expect(captionOf(await readPasteEvent(ev))).toBe('another window');
      expect(reads).toBe(1);
    } finally {
      proto.getContext = standIn;
      g.createImageBitmap = realBitmap;
      setSmilesMaker(null);
      undo();
    }
  });
});

// ---- review round (findings of the three reviews of this PR) ----

describe('review round: EMF pictures', () => {
  it('a PNG whose record names a source rectangle larger than the picture is drawn whole, not shrunk into a corner', () => {
    // a 4 × 2 PNG drawn into a 100 × 50 box, the record's source size the destination's (as BitBlt gives it, [MS-EMF] 2.3.1.2)
    const png = rgbaToPng(new Uint8Array(4 * 2 * 4).fill(255), 4, 2);
    const bmi = new Uint8Array(40);
    const b = new DataView(bmi.buffer);
    b.setUint32(0, 40, true); b.setInt32(4, 4, true); b.setInt32(8, 2, true); b.setUint16(12, 1, true); b.setUint32(16, 5, true); b.setUint32(20, png.length, true);
    const head = new Uint8Array(72);
    const h = new DataView(head.buffer);
    [0, 0, 100, 50, 10, 20, 0, 0, 100, 50, 80, 40, 120, png.length, 0, 0xcc0020, 100, 50].forEach((n, i) => h.setInt32(i * 4, n, true));
    const body = new Uint8Array(72 + 40 + png.length);
    body.set(head); body.set(bmi, 72); body.set(png, 112);
    const r = emfToSvg(new Emf().raw(81, body).bytes())!;
    expect(r.svg).toContain('href="data:image/png;base64,');
    expect(r.svg).not.toContain('<rect width="1" height="1"/>');
    expect(r.svg).not.toMatch(/<image x="0" y="0" width="0\.04"/);
  });

  it('two texts cut to the same rectangle share one clip', () => {
    const txt = new Uint8Array(76 + 4);
    const tv = new DataView(txt.buffer);
    tv.setInt32(28, 5, true); tv.setInt32(32, 10, true); tv.setUint32(36, 2, true); tv.setUint32(40, 84, true); tv.setUint32(44, 4, true);
    [0, 0, 30, 20].forEach((n, i) => tv.setInt32(48 + i * 4, n, true));
    [...'Hi'].forEach((c, i) => tv.setUint16(76 + i * 2, c.charCodeAt(0), true));
    const r = emfToSvg(new Emf().rec(18, 1).raw(84, txt).raw(84, txt).bytes())!;
    expect(r.svg.match(/<clipPath /g)).toHaveLength(1);
  });
});

describe('review round: pictures', () => {
  it('Remove Background at 1% tolerance keeps an edge pixel in the background\'s color bin that is not near the background', () => {
    // white 10 × 10 with a black square in the middle and one light gray (241) pixel on the top edge:
    // 241 is in the same 16-level bin as 255 but 14 levels away on each channel, far past 1%
    const w = 10, h = 10, d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) d.set([0, 0, 0, 255], (y * w + x) * 4);
    d.set([241, 241, 241, 255], 5 * 4);
    removeBackground(d, w, h, { tol: 0.01 });
    expect(d[5 * 4 + 3]).toBeGreaterThan(0);
    // (the white still goes)
    expect(d[0 + 3]).toBe(0);
  });

  it('Insert Object says what the file\'s bytes will show, as the object then shows them', () => {
    // a PNG's signature and IHDR, 2 × 2 pixels (PNG specification, 11.2.2 IHDR); a TIFF's little-endian header (TIFF 6.0, section 2)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0]);
    const tiff = new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0]);
    expect(showsContents('scan.tif', png)).toBe(true);
    expect(showsContents('photo.png', tiff)).toBe(false);
  });
});

describe('review round: Batch Convert', () => {
  it('a name chosen with no folder to hold it in is not held from later conversions', async () => {
    expect(await freeBatchName('benzene', 'png', new Set(), async () => false)).toBe('benzene.png');
    expect(await freeBatchName('benzene', 'png', new Set(), async () => false)).toBe('benzene.png');
  });
});
