// @vitest-environment jsdom
//
// Lows of pictures from Windows, copies, the library, recovery copies and folders (coordinators #2170). Pictures are built here.

import { unzlibSync, zlibSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bracketsAround } from '../src/objects';
import { drawnOutMolfile, savedMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writePicture } from '../src/io/clipboard';
import { copiedDrawing } from '../src/io/extract-drawing';
import { writePdf, type PdfPage } from '../src/io/pdf';
import { Recovery } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';
import { mergeLibraries, parseLibrary } from '../src/library/library';
import { Doc } from '../src/model';
import { emfToSvg } from '../src/render/emf-read';
import { dibInWmf } from '../src/render/wmf-read';
import { partialNote } from '../src/ui/find-in-files';
import { lostFrozen } from '../scripts/frozen-check.mjs';

const ints = (...v: number[]) => new Uint8Array(new Int32Array(v).buffer);
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** An EMF of these records, on a picture 1000 by 500 pixels. */
function emf(...records: [type: number, body: Uint8Array][]): Uint8Array {
  const header = ints(1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000);
  return join(header, ...records.flatMap(([type, body]) => [ints(type, 8 + body.length), body]), ints(14, 20, 0, 16, 20));
}
type Pixel = [number, number, number];
const RED: Pixel = [255, 0, 0], GREEN: Pixel = [0, 255, 0], BLUE: Pixel = [0, 0, 255], WHITE: Pixel = [255, 255, 255], BLACK: Pixel = [0, 0, 0], CLEAR = [0, 0, 0, 0];
/** A bitmap 2 wide, top row first (24 bits a pixel). */
const bitmap = (...px: Pixel[]) => {
  const bits: number[] = [];
  px.forEach(([r, g, b], i) => { bits.push(b, g, r); if (i % 2) bits.push(0, 0); });
  return { head: ints(40, 2, -px.length / 2, 1 | (24 << 16), 0, 0, 0, 0, 0, 0), bits: new Uint8Array(bits) };
};
const float = (v: number) => new Int32Array(new Float32Array([v]).buffer)[0];
/** A BitBlt record ([MS-EMF] 2.3.1.2) of a bitmap at 10, 20, `size` big; `scale`: its source's transform. */
const blt = (rop: number, b: ReturnType<typeof bitmap>, size = [2, 2], from = [0, 0], scale = 1): [number, Uint8Array] => [76, join(
  ints(0, 0, 1, 1, 10, 20, ...size, rop, ...from, float(scale), 0, 0, float(scale), 0, 0, 0, 0, 100, 40, 140, b.bits.length), b.head, b.bits)];
/** Each picture in an SVG, as its pixels [r, g, b, a], left to right and down. */
const pictures = (svg: string): number[][][] => [...svg.matchAll(/base64,([^"]+)"/g)].map((m) => {
  const png = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)), dv = new DataView(png.buffer), w = dv.getUint32(16), h = dv.getUint32(20), data: number[] = [];
  for (let at = 8; at < png.length; at += 12 + dv.getUint32(at)) if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === 'IDAT') data.push(...png.subarray(at + 8, at + 8 + dv.getUint32(at)));
  const raw = unzlibSync(new Uint8Array(data)), out: number[][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = [...raw.subarray(y * (w * 4 + 1) + 1 + x * 4, y * (w * 4 + 1) + 5 + x * 4)]; out.push(p[3] ? p : CLEAR); }
  return out;
});
const solid = (...px: Pixel[]) => px.map((p) => [...p, 255]);
// (raster operations: wingdi.h, and the ternary raster operations in the Windows GDI reference)
const SRCCOPY = 0xcc0020, SRCAND = 0x8800c6, SRCPAINT = 0xee0086, SRCINVERT = 0x660046, MERGEPAINT = 0xbb0226, SRCERASE = 0x440328, NOTSRCERASE = 0x1100a6;
/** A line, as something drawn before (MoveToEx and LineTo). */
const LINE: [number, Uint8Array][] = [[27, ints(0, 0)], [54, ints(100, 100)]];

describe('a bitmap of a metafile drawn with what is under it', () => {
  const px = bitmap(RED, GREEN, WHITE, BLACK);
  const only = (...r: Parameters<typeof emf>) => { const got = pictures(emfToSvg(emf(...r))!.svg); expect(got).toHaveLength(1); return got[0]; };
  it('over the white page is what Windows gives there', () => {
    expect(only(blt(MERGEPAINT, px))).toEqual([...solid(WHITE, WHITE), CLEAR, ...solid(WHITE)]);
    expect(only(blt(SRCINVERT, px))).toEqual([...solid([0, 255, 255], [255, 0, 255], BLACK), CLEAR]);
    // (S and not D, and neither S nor D: black over white, whatever the bitmap)
    for (const rop of [SRCERASE, NOTSRCERASE]) expect(only(blt(rop, px)).map((p) => p.slice(0, 3))).toEqual([BLACK, BLACK, BLACK, BLACK]);
  });
  it('drawn in steps on one place is one picture: its outline cleared, then filled in', () => {
    // (the mask ANDed: black where the picture is; the picture, black around, ORed)
    const mask = bitmap(BLACK, BLACK, WHITE, WHITE), picture = bitmap(RED, WHITE, BLACK, BLACK);
    for (const before of [[], LINE]) {
      expect(only(...before, blt(SRCAND, mask), blt(SRCPAINT, picture))).toEqual([...solid(RED, WHITE), CLEAR, CLEAR]);
      // (XORed on, masked and XORed on again, with any color around it)
      const round = bitmap(RED, BLUE, GREEN, WHITE);
      expect(only(...before, blt(SRCINVERT, round), blt(SRCAND, mask), blt(SRCINVERT, round))).toEqual([...solid(RED, BLUE), CLEAR, CLEAR]);
    }
  });
  it('and on other places are pictures of their own', () => {
    expect(pictures(emfToSvg(emf(blt(SRCCOPY, px), blt(SRCCOPY, px, [4, 4])))!.svg)).toHaveLength(2);
  });
  it('is the part its source transform gives', () => {
    // (the source is measured in units of two pixels each: the lower row of a bitmap 2 by 4 from 0, 1)
    const tall = bitmap(RED, RED, GREEN, GREEN, BLUE, WHITE, WHITE, BLUE);
    expect(only(blt(SRCCOPY, tall, [1, 1], [0, 1], 2))).toEqual(solid(BLUE, WHITE, WHITE, BLUE));
    expect(only(blt(SRCCOPY, tall, [2, 2], [0, 1]))).toEqual(solid(GREEN, GREEN, BLUE, WHITE));
    // (a quarter of a pixel is one, not all of it)
    expect(only(blt(SRCCOPY, tall, [1, 1], [0, 4], 0.25))).toEqual(solid(GREEN));
  });
});

describe('an AlphaBlend or TransparentBlt record', () => {
  const px = bitmap(RED, GREEN, WHITE, BLACK);
  /** One ([MS-EMF] 2.3.1.1 and 2.3.1.8) of the whole bitmap, its source `w` wide from `x`, measured by `scale` across. */
  const record = (type: 114 | 116, x: number, w: number, scale: number): [number, Uint8Array] => [type, join(
    ints(0, 0, 1, 1, 10, 20, 2, 2, type === 114 ? 255 << 16 : 0x123456, x, 0, float(scale), 0, 0, float(1), 0, 0, 0, 0, 108, 40, 148, px.bits.length, w, 2), px.head, px.bits)];
  it('is mirrored when its source transform is, and draws nothing for a part counted backward', () => {
    for (const type of [114, 116] as const) {
      const plain = emfToSvg(emf(record(type, 0, 2, 1)))!.svg, over = emfToSvg(emf(record(type, -2, 2, -1)))!.svg;
      expect(pictures(over)).toEqual(pictures(plain));
      expect(over).toMatch(/<image [^>]*matrix\(-/);
      expect(plain).not.toMatch(/<image [^>]*matrix\(-/);
      expect(pictures(emfToSvg(emf(...LINE, record(type, 2, -2, 1)))!.svg)).toEqual([]);
    }
  });
});

describe('a Windows metafile of bitmaps on one place', () => {
  /** META_STRETCHDIB ([MS-WMF] 2.3.1.6) of a whole bitmap, `side` wide on the page. */
  const stretch = (rop: number, b: ReturnType<typeof bitmap>, side = 40) => {
    const h = b.bits.length / 8, words = (22 + 40 + b.bits.length + 6) / 2, r = new Uint8Array(words * 2), v = new DataView(r.buffer);
    v.setUint32(0, words, true); v.setUint16(4, 0x0f43, true); v.setUint32(6, rop, true);
    [0, h, 2, 0, 0, side, side, 0, 0].forEach((x, i) => v.setInt16(10 + i * 2, x, true));
    r.set(b.head, 28); r.set(b.bits, 68);
    return r;
  };
  const wmf = (...records: Uint8Array[]) => join(new Uint8Array(new Uint16Array([1, 9, 0x300, 0, 0, 0, 0, 0, 0]).buffer), ...records, new Uint8Array([3, 0, 0, 0, 0, 0]));
  /** The packed bitmap's pixels, top row first (24 bits, bottom row first). */
  const read = (d: Uint8Array | null) => { const v = new DataView(d!.buffer, d!.byteOffset), h = v.getInt32(8, true); return [0, 1, 2, 3].map((i) => { const o = 40 + (h - 1 - (i >> 1)) * 8 + (i % 2) * 3; return [d![o + 2], d![o + 1], d![o]]; }); };
  it('is read as the picture they make', () => {
    const mask = bitmap(BLACK, BLACK, WHITE, WHITE), picture = bitmap(RED, GREEN, BLACK, BLACK);
    expect(read(dibInWmf(wmf(stretch(SRCAND, mask), stretch(SRCPAINT, picture))))).toEqual([RED, GREEN, WHITE, WHITE]);
    // (NOTSRCCOPY)
    expect(read(dibInWmf(wmf(stretch(0x330008, picture))))).toEqual([[0, 255, 255], [255, 0, 255], WHITE, WHITE]);
  });
  it('and not when they are put on two places, or take the brush', () => {
    const a = bitmap(RED, GREEN, BLACK, BLACK);
    expect(dibInWmf(wmf(stretch(SRCCOPY, a), stretch(SRCCOPY, a, 80)))).toBeNull();
    // (MERGECOPY)
    expect(dibInWmf(wmf(stretch(0xc000ca, a)))).toBeNull();
    expect(dibInWmf(wmf())).toBeNull();
  });
  it('and not when the page is moved under them, but for a move taken back', () => {
    const a = bitmap(RED, RED, RED, RED), b = bitmap(BLUE, BLUE, BLUE, BLUE);
    /** A record of these 16-bit values. */
    const rec = (fn: number, ...values: number[]) => new Uint8Array(new Uint16Array([3 + values.length, 0, fn, ...values.map((x) => x & 0xffff)]).buffer);
    // (META_SETWINDOWORG and META_SETVIEWPORTORG, [MS-WMF] 2.3.5.31 and 2.3.5.29)
    for (const fn of [0x020b, 0x020d]) {
      expect(dibInWmf(wmf(rec(fn, 0, 0), stretch(SRCCOPY, a), rec(fn, 0, 100), stretch(SRCCOPY, b)))).toBeNull();
      expect(read(dibInWmf(wmf(rec(fn, 0, 0), stretch(SRCCOPY, a), rec(0x001e), rec(fn, 0, 100), rec(0x0127, -1), stretch(SRCCOPY, b))))).toEqual([BLUE, BLUE, BLUE, BLUE]);
    }
  });
  it('in a CDXML file is shown, one worked out from steps as far as the file’s budget goes', () => {
    const shown = (file: Uint8Array, beside = '') => [...readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" WindowsMetafile="${[...file].map((b) => b.toString(16).padStart(2, '0')).join('')}"${beside}/></page></CDXML>`).doc.shapes.values()][0];
    const picture = bitmap(RED, GREEN, BLUE, WHITE), one = shown(wmf(stretch(SRCCOPY, picture)));
    expect([one.kind, one.src?.slice(0, 15), one.px]).toEqual(['picture', 'data:image/bmp;', { w: 2, h: 2 }]);
    const steps = wmf(stretch(SRCAND, bitmap(BLACK, BLACK, WHITE, WHITE)), stretch(SRCPAINT, picture));
    expect(shown(steps).src?.startsWith('data:image/bmp;')).toBe(true);
    expect(dibInWmf(steps, 7)).toBeNull();
    expect(dibInWmf(steps, 8)).not.toBeNull();
    expect(dibInWmf(wmf(stretch(SRCCOPY, picture)), 3)).toBeNull();
    // (beside an enhanced metafile that can't be read)
    expect(shown(steps, ` EnhancedMetafile="${'00'.repeat(60)}"`).src?.startsWith('data:image/bmp;')).toBe(true);
  });
  it('of two sizes is refused before either is read, and what is read counts even when no picture comes of it', () => {
    let read = 0;
    const count = (n: number) => { read += n; }, four = bitmap(RED, GREEN, BLUE, WHITE), eight = bitmap(RED, GREEN, BLUE, WHITE, RED, GREEN, BLUE, WHITE);
    expect(dibInWmf(wmf(stretch(SRCAND, four), stretch(SRCPAINT, eight)), 50e6, count)).toBeNull();
    expect(read).toBe(0);
    expect(dibInWmf(wmf(stretch(SRCAND, four), stretch(SRCPAINT, four)), 50e6, count)).not.toBeNull();
    expect(read).toBe(8);
  });
  it('of more pixels than are read while the window waits is refused before any is, and said', () => {
    // (two bitmaps of 4000 by 4000, black and white: 4 MB, which pack to a few kB in a compressed file)
    const side = 4000, row = side / 8, head = join(ints(40, side, side), new Uint8Array([1, 0, 1, 0]), ints(0, row * side, 0, 0, 2, 0), ints(0, 0xffffff));
    const big = (rop: number) => {
      const words = (28 + head.length + row * side) / 2, r = new Uint8Array(words * 2), v = new DataView(r.buffer);
      v.setUint32(0, words, true); v.setUint16(4, 0x0f43, true); v.setUint32(6, rop, true);
      [0, side, side, 0, 0, 40, 40, 0, 0].forEach((x, i) => v.setInt16(10 + i * 2, x, true));
      r.set(head, 28);
      return r;
    };
    const said: string[] = [], file = wmf(big(SRCAND), big(SRCPAINT));
    // (compared here: a failure must not print 48 MB)
    expect(dibInWmf(file, 50e6, () => said.push('read'), () => said.push('too large')) === null).toBe(true);
    expect(said).toEqual(['too large']);
    // (one alone needs no working out)
    expect(dibInWmf(wmf(big(SRCCOPY))) !== null).toBe(true);
    const over = readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" CompressedWindowsMetafile="${zlibSync(file).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '')}"/></page></CDXML>`);
    expect(over.stats.notes?.join(' ')).toContain('not unpacked');
  });
  it('is read without its last record too', () => {
    const whole = wmf(stretch(SRCCOPY, bitmap(RED, GREEN, BLUE, WHITE)));
    expect(dibInWmf(whole)).not.toBeNull();
    expect(dibInWmf(whole.subarray(0, whole.length - 6))).toEqual(dibInWmf(whole));
  });
});

describe('a PDF page over 200 inches', () => {
  const pdf = async (w: number, h: number) => {
    const page = { w, h, items: [], links: [{ x: 0, y: 0, w: w / 2, h: h / 2, uri: 'https://example.org/' }], outline: [{ title: 'Example', level: 1, y: h / 2 }] } as unknown as PdfPage;
    return new TextDecoder('latin1').decode(await writePdf([page], {} as never));
  };
  it('is measured in larger units', async () => {
    // (at most 14,400 units a side, ISO 32000-1, Annex C; UserUnit, table 30)
    const big = await pdf(28800, 14400);
    expect(big).toContain('/MediaBox [0 0 14400 7200] /UserUnit 2');
    expect(big).toContain('/Rect [0 3600 7200 7200]');
    expect(big).toContain('/XYZ null 3600 null');
    const plain = await pdf(14400, 7200);
    expect(plain).toContain('/MediaBox [0 0 14400 7200] /Resources');
    expect(plain).not.toContain('UserUnit');
    // (a side that is 200 inches but for rounding, and a page longer than any: no number is written with an exponent)
    expect(await pdf(14400.000000000002, 7200)).not.toContain('UserUnit');
    const long = await pdf(3e10, 200);
    expect(long).toContain('/MediaBox [0 0 14400 3]');
    expect(long).not.toMatch(/\de-\d/);
  });
});

describe('a browser’s clipboard that refuses a later copy', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('gets the picture still being made', async () => {
    vi.stubGlobal('ClipboardItem', class { constructor(readonly formats: Record<string, Promise<Blob>>) {} });
    let refuse = true;
    const had: string[] = [];
    const clipboard = {
      write: async (items: { formats: Record<string, Promise<Blob>> }[]) => { for (const f of Object.values(items[0].formats)) await f; had.push('picture'); },
      writeText: async (t: string) => { if (refuse) throw new Error('not allowed'); had.push(t); },
    };
    vi.stubGlobal('navigator', { clipboard });
    const copy = async () => {
      let done!: (b: Blob) => void;
      const got = writePicture(new Promise<Blob>((ok) => { done = ok; }));
      await (navigator.clipboard.writeText('x') as Promise<void>).catch(() => {});
      done(new Blob(['x']));
      return got;
    };
    expect(await copy()).toBeNull();
    expect(had).toEqual(['picture']);
    // (two copies made after it, both refused)
    let done!: (b: Blob) => void;
    const got = writePicture(new Promise<Blob>((ok) => { done = ok; }));
    await Promise.allSettled([navigator.clipboard.writeText('x'), navigator.clipboard.writeText('y')]);
    done(new Blob(['x']));
    expect(await got).toBeNull();
    had.length = 1;
    refuse = false;
    expect(await copy()).toContain('something else was copied');
    expect(had).toEqual(['picture', 'x']);
  });
});

describe('a recovery copy being deleted as the app stops', () => {
  const tab = (id: number, token = 1) => ({ id, name: `${id}.cdxml`, mode: 'drawing' as const, path: null, stamp: null, dirty: true, token, copy: async () => ({ name: 'x.cdxml', data: new TextEncoder().encode(`${id} ${token}`) }) });
  /** A store that stops for good at the `n`th thing done to it from when `arm` is called. */
  const stopping = () => {
    const store = memoryStore();
    let left = Infinity;
    const step = () => { if (left-- <= 0) throw new Error('stopped'); };
    const cut = { ...store, list: store.list.bind(store), get: store.get.bind(store), put: async (...a: Parameters<typeof store.put>) => { step(); return store.put(...a); }, remove: async (...a: Parameters<typeof store.remove>) => { step(); return store.remove(...a); } } as typeof store;
    return { store, cut, arm: (n: number) => { left = n; } };
  };
  const found = async (store: ReturnType<typeof memoryStore>) => {
    const next = new Recovery(store, 'next');
    next.oneCopy = true;
    const out: string[] = [];
    for (const s of await next.leftOver(30)) for (const t of s.tabs) { const b = await next.read(s.session, t.file); out.push(b ? new TextDecoder().decode(b) : 'no file'); }
    return out.sort();
  };
  it('is not offered, wherever it stops, and the other tab’s is', async () => {
    for (let n = 0; n <= 3; n++) {
      const { store, cut, arm } = stopping(), r = new Recovery(cut, 'me');
      await r.copy([tab(1), tab(2)]);
      arm(n);
      await r.closed(1).catch(() => {});
      expect(await found(store), `stopped after ${n}`).toEqual(n === 0 ? ['1 1', '2 1'] : ['2 1']);
    }
  });
  it('is offered again once the tab has new changes, wherever it stops', async () => {
    for (let n = 1; n <= 4; n++) {
      const { store, cut, arm } = stopping(), r = new Recovery(cut, 'me');
      await r.copy([tab(1)]);
      await r.copy([{ ...tab(1), dirty: false }]);
      arm(n);
      await r.copy([tab(1, 2)]).catch(() => {});
      expect(await found(store), `stopped after ${n}`).toEqual(n === 1 ? [] : ['1 2']);
    }
  });
  it('goes though the list can’t be written, on a full disk', async () => {
    const store = memoryStore(), put = store.put.bind(store);
    let full = false;
    const r = new Recovery({ ...store, list: store.list.bind(store), get: store.get.bind(store), remove: async (k: string) => { await store.remove(k); full = false; }, put: async (...a: Parameters<typeof put>) => { if (full) throw new Error('full'); return put(...a); } } as typeof store, 'me');
    await r.copy([tab(1), tab(2)]);
    full = true;
    await r.closed(1);
    expect(await found(store)).toEqual(['2 1']);
  });
  it('that can’t be deleted is tried again', async () => {
    const store = memoryStore(), remove = store.remove.bind(store);
    let held = true;
    const r = new Recovery({ ...store, list: store.list.bind(store), get: store.get.bind(store), put: store.put.bind(store), remove: async (k: string) => { if (held) throw new Error('in use'); return remove(k); } } as typeof store, 'me');
    await r.copy([tab(1)]);
    await expect(r.closed(1)).rejects.toThrow('in use');
    expect(await found(store)).toEqual([]);
    held = false;
    await r.copy([tab(2)]);
    expect((await store.list('recovery/me')).map((f) => f.name).filter((n) => n.startsWith('tab-'))).toEqual(['tab-2.cdxml']);
  });
});

it('two copies of a library with the same two items under one id, in another order, are two items merged', () => {
  const item = (title: string, added: number) => ({ id: 'r1', type: 'article', title, added, modified: 5 });
  for (const [a, b] of [[item('One', 1), item('Two', 2)], [item('One', 1), item('Two', 1)]]) {
    const read = (...references: object[]) => parseLibrary(JSON.stringify({ version: 1, references }));
    const both = mergeLibraries(read(a, b), read(b, a));
    expect(both.references.map((r) => r.title).sort()).toEqual(['One', 'Two']);
  }
});

it('a repeat group with only its drawn hydrogen left out is still drawn out', () => {
  // CH3–[CHF]3–CH3
  const doc = new Doc();
  const h = doc.edit('Draw', () => {
    const a = [0, 1, 2].map((i) => doc.addAtom(312 + i * 14, 100)), f = doc.addAtom(326, 86, 9), h = doc.addAtom(326, 114, 1);
    doc.addBond(a[0].id, a[1].id, 1); doc.addBond(a[1].id, a[2].id, 1); doc.addBond(a[1].id, f.id, 1); doc.addBond(a[1].id, h.id, 1);
    const [l, r] = bracketsAround({ x1: 320, y1: 78, x2: 332, y2: 122 }, 'square');
    doc.addShape(l); doc.addShape({ ...r, repeat: '3' });
    return h.id;
  });
  const ids = [...doc.atoms.keys()], heavy = ids.filter((id) => id !== h);
  const count = (molblock: string) => (molblock.match(/ F {3}/g) ?? []).length;
  expect(count(savedMolfile(doc, ids, '').molblock)).toBe(3);
  expect(count(savedMolfile(doc, heavy, '').molblock)).toBe(3);
  const smiles = drawnOutMolfile(doc, heavy);
  expect([count(smiles.molblock), smiles.repeatLeft]).toEqual([3, undefined]);
  // Copy takes the group whole, and Cut leaves nothing of it
  const part = copiedDrawing(doc, { atoms: new Set(heavy), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
  expect([part.atoms.size, part.shapes.size]).toEqual([5, 2]);
  // (without its fluorine it is not whole)
  expect(drawnOutMolfile(doc, heavy.filter((id) => doc.atoms.get(id)!.z !== 9)).repeatLeft).toBe(true);
});

it('Find in Files says links were not followed', () => {
  expect(partialNote({ complete: false, leftOut: ['link'] })).toContain('Links');
});

it('the frozen-print check tells lists apart that were renamed together, or have no name', () => {
  const lists = (...l: [string, string[]][]) => `const F = [${l.map(([what, frozen]) => `{ ${what ? `what: '${what}', ` : ''}frozen: ${JSON.stringify(frozen)} }`).join(', ')}];`;
  const before = lists(['a', ['1', '2']], ['b', ['3', '4']]);
  expect(lostFrozen(before, lists(['c', ['1', '2']], ['d', ['3', '4']]))).toEqual([]);
  expect(lostFrozen(before, lists(['c', ['1', '2', '3']], ['d', ['4']]))).toEqual(['3']);
  const bare = lists(['', ['1', '2']], ['', ['3', '4']]);
  expect(lostFrozen(bare, lists(['', ['3', '4', '5']], ['', ['1', '2']]))).toEqual([]);
  expect(lostFrozen(bare, lists(['', ['1', '2', '3']], ['', ['4']]))).toEqual(['3']);
});
