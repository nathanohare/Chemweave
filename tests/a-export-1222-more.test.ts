// Exported pictures, PDFs and copies: more of the fixes in a-export-1222.test.ts, for the ways round them
// that were left. Every test fails on the code before its fix. Test files and drawings are built here.
// @vitest-environment jsdom

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import ts from 'typescript';
import { Doc, type Shape } from '../src/model';
import { systemKekule } from '../src/chem/aromatic';
import { PackageReader } from '../src/io/ooxml';
import { copyDrawing, documentPictureSvgToShare } from '../src/io/clipboard';
import { drawingInPdf, svgWithDrawing } from '../src/io/picture-drawing';
import { newDocument, paraFromStyle, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { documentMeasure } from '../src/text/font-measure';
import { unreadFills } from '../src/render/fx-ready';
import { recordPicture, unreadFxPictures } from '../src/render/picture';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { saveSnapshot } from '../src/si/snapshot';
import { packMemoryInTurns } from '../src/si/unpack-memory';
import { SiSpectraPage } from '../src/ui/si-spectra';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const photo = (n: number) => `data:image/png;base64,${btoa(`photo ${n}`)}`;
const drawing = (o: object) => { const d = new Doc(); d.edit('add', () => d.addShape({ x1: 0, y1: 0, x2: 40, y2: 20, ...o } as never)); return d; };
/** Text that takes the packer a while. */
const slowText = (n: number) => { const b = new Uint8Array(n); for (let i = 0, x = 1; i < n; i++) { x = (x * 48271) % 2147483647; b[i] = 32 + (x % 60); } return b; };

function siExample(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example'), f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the hydrogens on the N of a very large aromatic ring', () => {
  it('are placed in time that grows with the ring, not with its square', () => {
    /** How often an atom's bonds are looked up, for each atom of a ring of n, C and N by turns. */
    const looks = (n: number) => {
      const doc = new Doc(), todo = new Set<number>();
      doc.bulk(() => {
        const ids = Array.from({ length: n }, (_, i) => doc.addAtom(5 * n * Math.cos((2 * Math.PI * i) / n), 5 * n * Math.sin((2 * Math.PI * i) / n), i % 2 ? 7 : 6).id);
        ids.forEach((a, i) => todo.add(doc.addBond(a, ids[(i + 1) % n], 1.5).id));
      });
      const atoms = [...doc.atoms.keys()], real = doc.adj.get.bind(doc.adj);
      let k = 0;
      doc.adj.get = (id: number) => { k++; return real(id); };
      const sys = systemKekule(doc, todo, atoms)!;
      // (counted, not looked up: each C takes a double bond to an N, so no N has an H, whatever the size)
      expect([sys.doubles.size, sys.nh.size]).toEqual([n / 2, 0]);
      return k / n;
    };
    expect(looks(1000)).toBeLessThan(looks(100) * 2);
  });
});

describe('the type of a part of an Office file', () => {
  // ECMA-376 Part 2 §6.2.2.3: names differing only in ASCII case, or in é written as %C3%A9, are the same part
  const reader = (partName: string) => new PackageReader(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="${partName}" ContentType="application/vnd.example+xml"/></Types>`),
  }));
  it('is found when its name is written with percent signs in one place only', () => {
    expect(reader('/ppt/charts/r%C3%A9sum%C3%A9.xml').contentType('ppt/charts/résumé.xml')).toBe('application/vnd.example+xml');
    expect(reader('/ppt/charts/résumé.xml').contentType('ppt/charts/r%c3%a9sum%c3%a9.xml')).toBe('application/vnd.example+xml');
    expect(reader('/ppt/Charts/Chart1.xml').contentType('ppt/charts/chart1.xml')).toBe('application/vnd.example+xml');
    // (an escaped slash is not a folder, and a malformed escape is read as it is written)
    expect(reader('/ppt/a%2Fb.xml').contentType('ppt/a/b.xml')).toBe('application/xml');
    expect(reader('/ppt/100%.xml').contentType('ppt/100%.xml')).toBe('application/vnd.example+xml');
  });
});

describe('Copy in a browser while a photo is still loading', () => {
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const was = { getContext: proto.getContext, toBlob: proto.toBlob };
  let asked: { src: string; onload?: () => void }[] = [];
  beforeEach(() => {
    asked = [];
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 4; naturalHeight = 2; width = 4; height = 2; constructor() { asked.push(this as never); } });
    vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
    const ctx: unknown = new Proxy({}, {
      get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx),
      set: () => true,
    });
    proto.getContext = () => ctx;
    proto.toBlob = (cb: BlobCallback) => cb(new Blob(['png'], { type: 'image/png' }));
  });
  afterEach(() => { Object.assign(proto, was); });

  it('asks the clipboard at once, and gives it the drawing once the photo is there, though it has no effects', async () => {
    const src = photo(1);
    let wanted = false, gave = false;
    vi.stubGlobal('ClipboardItem', class { static supports() { return false; } constructor(public items: Record<string, Promise<Blob> | Blob>) {} });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (list: { items: Record<string, Promise<Blob>> }[]) => { wanted = true; await list[0].items['image/png']; gave = true; } } });
    const copy = copyDrawing(drawing({ kind: 'picture', src, px: { w: 4, h: 2 } }), null);
    await tick(10);
    expect([wanted, gave]).toEqual([true, false]);
    asked.filter((i) => i.src === src).forEach((i) => i.onload?.());
    await copy;
    expect(gave).toBe(true);
  });
});

describe('Copy as SVG of a Document’s flipped SVG picture', () => {
  it('leaves out the drawing the picture holds, as for one not flipped', async () => {
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0L9 9"/></svg>', '<CDXML><page/></CDXML>');
    const src = `data:image/svg+xml;base64,${btoa(svg)}`;
    const inside = (s: string) => atob(/href="data:image\/svg\+xml;base64,([^"]+)"/.exec(s)![1]);
    const got = await documentPictureSvgToShare({ kind: 'picture', src, w: 40, h: 20, flipH: true });
    expect(svg).toContain('chemweave-drawing');
    expect(inside(got!.svg)).not.toContain('chemweave-drawing');
    expect(inside(got!.svg)).toContain('M0 0L9 9');
    expect(got!.svg).toContain('scale(-1 1)');
  });
});

describe('a drawing of nothing but a picture that can’t be read', () => {
  const cut = { kind: 'picture', src: photo(2), px: { w: 4, h: 2 }, fx: { shape: 'ellipse' } };
  it('is counted when it is a figure in a Document', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    const pages = (shape: object) => {
      const d = newDocument(), look = { font: 'Calibri', size: 11 };
      const o = { kind: 'drawing', contents: drawing(shape).contents() } as unknown as DocObject;
      const t: DocText = { ...d, runs: [{ ...look, obj: 1, text: '\uFFFC' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: o } };
      let missed = 0;
      recordPages(t, new DocLayouter({ measure, drawingSize: () => ({ w: 40, h: 20 }) }).layout(t), () => null, (n) => { missed += n; });
      return missed;
    };
    expect(pages(cut)).toBe(1);
    expect(pages({ ...cut, hidden: true })).toBe(0);
  });

  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  /** What a function of main.ts says of a drawing with nothing to record, everything else it uses stubbed. */
  async function said(head: string, name: string, snap: Doc): Promise<string> {
    const at = main.indexOf(head), says: string[] = [], tab = { name: 'Figure 1', mode: 'draw' };
    expect(at).toBeGreaterThan(-1);
    const notRead = /const PICTURE_NOT_READ = '([^']+)'/.exec(main)?.[1];
    const deps: Record<string, unknown> = {
      ws: { active: tab }, focusTab: () => tab, docActive: () => false, tabPictures: () => [], fxPicturesReady: async () => {}, withExtension: (n: string, e: string) => `${n}.${e}`,
      takeForExport: () => ({ snap, pic: recordPicture(snap), inside: null, note: '' }), unreadFills, unreadFxPictures, PICTURE_NOT_READ: notRead, flash: (m: string) => { says.push(m); },
      ...Object.fromEntries(['PDF', 'SVG', 'EMF', 'EPS', 'TIFF', 'PICTURE'].map((k) => [k, { extension: k.toLowerCase() }])),
      preflightPane: { now: () => null }, ask: async () => ({ format: 'png', dpi: '300', bg: 'white', keep: 'false' }), exportSizes: {}, exportBgPref: 'white', keepDrawingInPictures: false,
    };
    const scope = new Proxy(deps, { has: (_t, k) => typeof k === 'string' && !(k in globalThis) && k !== 'undefined', get: (t, k) => (typeof k === 'symbol' ? undefined : k in t ? t[k] : () => undefined) });
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, alwaysStrict: false } }).outputText.replace(/^"use strict";/, '');
    await (new Function('scope', `with (scope) { ${js}; return ${name}; }`)(scope) as () => Promise<unknown>)();
    return says.join('\n');
  }
  it('is said by Export PDF and Export Picture, which called the drawing empty', async () => {
    const filled = { kind: 'geo', geo: 'ellipse', picFill: { src: photo(3) } };
    for (const shape of [cut, ...(recordPicture(drawing(filled)) ? [] : [filled])]) {
      expect(await said('async function exportPdf(', 'exportPdf', drawing(shape))).toMatch(/could not be read/);
      expect(await said('async function exportPicture(', 'exportPicture', drawing(shape))).toMatch(/could not be read/);
    }
    expect(await said('async function exportPdf(', 'exportPdf', new Doc())).toMatch(/nothing to put in a PDF/);
    expect(await said('async function exportPicture(', 'exportPicture', new Doc())).toMatch(/nothing to export/);
  });
});

describe('a large PDF that packs its objects in streams', () => {
  /** A PDF of `n` bytes and more with a table of its objects, one of them named as an object stream; `names`: what its catalog holds. */
  const pdf = (n: number, names = '') => {
    const parts: Uint8Array[] = [], at: number[] = [];
    let size = 0;
    const put = (b: Uint8Array) => { parts.push(b); size += b.length; };
    const obj = (s: string) => { at.push(size); put(strToU8(`${at.length} 0 obj\n${s}\nendobj\n`)); };
    put(strToU8('%PDF-1.7\n'));
    obj(`<< /Type /Catalog /Pages 2 0 R ${names} >>`);
    obj('<< /Type /Pages /Kids [] /Count 0 >>');
    obj('<< /Type /ObjStm /N 0 /First 0 /Length 0 >>\nstream\n\nendstream');
    at.push(size);
    put(strToU8(`4 0 obj\n<< /Length ${n} >>\nstream\n`)); put(new Uint8Array(n).fill(0x41)); put(strToU8('\nendstream\nendobj\n'));
    const table = size;
    put(strToU8(`xref\n0 5\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`));
    const out = new Uint8Array(size);
    let i = 0;
    for (const p of parts) { out.set(p, i); i += p.length; }
    return out;
  };
  it('is not all turned into text when its own list of attached files is empty', () => {
    const big = pdf(9 * 1024 * 1024);
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');
    expect(drawingInPdf(big)).toBeNull();
    expect(decode.mock.calls.length).toBeGreaterThan(0);
    // (its last megabyte is read, for the place of its table)
    expect(decode.mock.calls.every(([x]) => !x || (x as Uint8Array).byteLength <= 1024 * 1024)).toBe(true);
  });
});

describe('packing a large SI project', () => {
  it('goes on at full speed in a background tab, where a timer is given only now and then', async () => {
    const f = new MemoryFolder('p');
    f.files.set('project.json', strToU8('{"id":"p"}'));
    f.files.set('notes.txt', slowText(6_000_000));
    const timers = vi.spyOn(globalThis, 'setTimeout'), turns = vi.spyOn(MessagePort.prototype, 'postMessage');
    const zip = await packMemoryInTurns(f);
    expect(timers).not.toHaveBeenCalled();
    expect(turns.mock.calls.length).toBeGreaterThan(0);
    expect(unzipSync(zip)['notes.txt']).toHaveLength(6_000_000);
  });

  it('gives the page its turn while a snapshot is saved, which holds the same files, dated when it was asked for', async () => {
    const f = siExample();
    f.files.set('data/notes.txt', slowText(6_000_000));
    const p = await SiProject.open(f);
    const turns = vi.spyOn(MessagePort.prototype, 'postMessage');
    const at = await saveSnapshot(p, '', new Date(2026, 0, 2, 3, 4, 6));
    expect(turns.mock.calls.length).toBeGreaterThan(0);
    const zip = f.files.get(at)!, back = unzipSync(zip);
    expect(back['si-example/data/notes.txt']).toHaveLength(6_000_000);
    expect(Buffer.compare(Buffer.from(back['si-example/project.json']), Buffer.from(f.files.get('project.json')!))).toBe(0);
    // (the first file's date in the zip, MS-DOS form: APPNOTE.TXT 4.4.6)
    const v = new DataView(zip.buffer, zip.byteOffset), when = v.getUint32(10, true);
    expect([(when >>> 25) + 1980, (when >>> 21) & 15, (when >>> 16) & 31, (when >>> 11) & 31, (when >>> 5) & 63, (when & 31) * 2]).toEqual([2026, 1, 2, 3, 4, 6]);
  });
});

describe('the Spectra page while one long PDF is read', () => {
  type PageOf = { src: string; w: number; h: number; of: number };
  async function reading() {
    const f = siExample(), p0 = await SiProject.open(f), c = p0.compounds[0];
    (c.data.values as Json).spectra = [{ file: 'scan.pdf', type: '1H' }];
    f.files.set(`${c.folder}/spectra/scan.pdf`, strToU8(`%PDF ${Math.random()}`));
    let each: ((p: PageOf) => void) | undefined, done: (p: PageOf[] | null) => void = () => {};
    const page = new SiSpectraPage({
      project: p0, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: (_b: Uint8Array, _most?: number, e?: (p: PageOf) => void) => { each = e; return new Promise<PageOf[] | null>((ok) => { done = ok; }); },
      contentBox: async () => null, inkMap: async () => null, act: async (g: () => Promise<unknown>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(page.el);
    await tick(30);
    const pic = (n: number): PageOf => ({ src: photo(100 + n), w: 792, h: 612, of: 3 });
    return {
      page, next: (n: number) => each?.(pic(n)), finish: async (ok = true) => { done(ok ? [1, 2, 3].map(pic) : null); await tick(10); },
      items: () => [...page.el.querySelectorAll<HTMLButtonElement>('.si-spectra-item')],
      list: () => page.el.querySelector('.si-spectra-list')!.textContent!,
    };
  }
  it('shows each page as it is drawn, and keeps the one picked and the keyboard’s place', async () => {
    const s = await reading();
    s.next(1); s.next(2);
    expect(s.items()).toHaveLength(2);
    expect(s.list()).toContain('Reading more spectra…');
    s.items()[1].click();
    s.items()[1].focus();
    s.next(3);
    expect(document.activeElement).toBe(s.items()[1]);
    await s.finish();
    expect(s.items().map((b) => /page \d/.exec(b.textContent!)?.[0])).toEqual(['page 1', 'page 2', 'page 3']);
    expect(s.items()[1].getAttribute('aria-pressed')).toBe('true');
    expect(s.list()).not.toContain('Reading');
  });
  it('says so in place of its pages when the rest can’t be read', async () => {
    const s = await reading();
    s.next(1); s.next(2);
    await s.finish(false);
    expect(s.items()).toHaveLength(1);
    expect(s.page.el.textContent).toContain('missing or can’t be read');
  });
});
