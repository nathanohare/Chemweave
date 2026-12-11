// @vitest-environment jsdom
//
// Excel, ODS and XLS batch (6) (coordinators #949):
// - .xls BOUNDSHEET, NAME and formula PtgStr strings read across CONTINUE breaks;
// - Excel ChemDraw objects are cached by structure across cells and sheets;
// - .xlsx pictures cut to an Office preset shape (a:prstGeom) open, draw, print and save back.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { oleCellTag } from '../src/io/ole-object';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import type { Contents } from '../src/model';
import { type SheetObject, newObjectId, objectSvg } from '../src/sheet/sheet-objects';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const EMF = new Uint8Array([1, 0, 0, 0, 9, 9, 9]);
const CDX_HEAD = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01];
const cdxOf = (n: number) => new Uint8Array([...CDX_HEAD, n & 0xff, (n >> 8) & 0xff, 1, 1]);
const mol = (label: string): Contents => ({ atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label } as never], bonds: [], captions: [], arrows: [], shapes: [] });
const u8copy = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const pic = (o: Partial<SheetObject> = {}): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 120, h: 80, src: PNG, ...o });

describe('.xls BOUNDSHEET, NAME and formula PtgStr across CONTINUE breaks', () => {
  // BIFF8 records ([MS-XLS] 2.4.28 BoundSheet8, 2.4.150 Lbl, 2.4.127 Formula, 2.4.260 ShrFmla, 2.4.58 Continue)
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const CONTINUE = 0x003c;

  function open(bounds: (at: number) => number[], globalsExtra: number[], sheetRecs: number[]) {
    const sheet = [...BOF(0x0010), ...sheetRecs, ...EOF];
    const globals = (at: number) => [...BOF(0x0005), ...globalsExtra, ...bounds(at), ...EOF];
    const g = globals(globals(0).length);
    return readXls(writeCfb([['Workbook', new Uint8Array([...g, ...sheet])]])).book;
  }
  const plainSheet = (at: number) => rec(0x0085, [...u32(at), 0, 0, 5, 0, ...latin('Sheet')]);

  it('reads a BOUNDSHEET name split across a CONTINUE record', () => {
    const splitSheet = (at: number) => [
      ...rec(0x0085, [...u32(at), 0, 0, 9, 0, ...latin('Yield')]),
      ...rec(CONTINUE, [0, ...latin('Data')]),
    ];
    const book = open(splitSheet, [], []);
    expect(book.sheets[0].name).toBe('YieldData');
  });

  it('reads a NAME whose text and formula PtgStr cross CONTINUE records', () => {
    // NAME "TargetName" = "Solvent": name split after "Target", PtgStr split after "Sol"
    const nameRec = [
      ...rec(0x0018, [...u16(0), 0, 10, ...u16(10), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, ...latin('Target')]),
      ...rec(CONTINUE, [0, ...latin('Name'), 0x17, 7, 0, ...latin('Sol')]),
      ...rec(CONTINUE, [0, ...latin('vent')]),
    ];
    const book = open(plainSheet, nameRec, []);
    expect(book.names).toEqual([{ name: 'TargetName', formula: '="Solvent"' }]);
  });

  it('reads a FORMULA and a SHRFMLA whose PtgStr crosses a CONTINUE record', () => {
    // A1: ="Ethanol"&"!" with "Ethanol" split across a CONTINUE record before the next tokens
    const fml = [
      ...rec(0x0006, [...u16(0), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(15), 0x17, 7, 0, ...latin('Eth')]),
      ...rec(CONTINUE, [0, ...latin('anol'), 0x17, 1, 0, ...latin('!'), 0x08]),
    ];
    // A2:A3: shared formula ="Water" with "Water" split across a CONTINUE record
    const exp = (r: number) => rec(0x0006, [...u16(r), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(5), 0x01, ...u16(1), ...u16(0)]);
    const shr = [
      ...rec(0x04bc, [...u16(1), ...u16(2), 0, 0, ...u16(0), ...u16(8), 0x17, 5, 0, ...latin('Wa')]),
      ...rec(CONTINUE, [0, ...latin('ter')]),
    ];
    // A4: ="αbc"&"!" switching from 16-bit to 8-bit across a CONTINUE record before the next tokens
    const mixed = [
      ...rec(0x0006, [...u16(3), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(12), 0x17, 3, 1, 0xb1, 0x03]),
      ...rec(CONTINUE, [0, ...latin('bc'), 0x17, 1, 0, ...latin('!'), 0x08]),
    ];
    const book = open(plainSheet, [], [...fml, ...exp(1), ...shr, ...exp(2), ...mixed]);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('="Ethanol"&"!"');
    expect(book.sheets[0].cell(1, 0)?.input).toBe('="Water"');
    expect(book.sheets[0].cell(2, 0)?.input).toBe('="Water"');
    expect(book.sheets[0].cell(3, 0)?.input).toBe('="\u03b1bc"&"!"');
  });

  it('reads a damaged formula as its cached value, never part of it or bytes past its end', () => {
    const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
    const head = (r: number, cached: number, cce: number) => [...u16(r), ...u16(0), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(cce)];
    // A1: =1+2 (PtgInt 1, PtgInt 2, PtgAdd: cce 7) cut short after its first token; cached 3
    const cut = rec(0x0006, [...head(0, 3, 7), 0x1e, 1, 0]);
    // A2: cce 1 holding only PtgFunc's token byte, its operand (PI, 19) past cce; cached 4
    const past = rec(0x0006, [...head(1, 4, 1), 0x21, 19, 0]);
    const book = open(plainSheet, [], [...cut, ...past]);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('3');
    expect(book.sheets[0].cell(1, 0)?.input).toBe('4');
  });

  it('reads a formula of many strings across many CONTINUE records without rescanning every break', () => {
    // ="a"&"a"&... (400 one-character strings), each string in its own CONTINUE record
    const parts: number[][] = [];
    const n = 400;
    let cce = 0;
    for (let k = 0; k < n; k++) { const t = [0x17, 1, 0, 0x61, ...(k ? [0x08] : [])]; parts.push(t); cce += t.length; }
    const recs = [...rec(0x0006, [...u16(0), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(cce), ...parts[0]])];
    for (let k = 1; k < n; k++) recs.push(...rec(CONTINUE, parts[k]));
    const started = performance.now();
    const book = open(plainSheet, [], recs);
    expect(performance.now() - started).toBeLessThan(5000);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('=' + Array(n).fill('"a"').join('&'));
  });
});

describe('Excel ChemDraw objects cached by structure', () => {
  it('builds each structure once across cells and sheets, while tagging every cell', async () => {
    const ethanol = makeStructure(mol('CCO'));
    const acetone = makeStructure(mol('CC(=O)C'));
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    wb.edit('fill', () => {
      wb.sheets[0].setCell(1, 1, { structure: ethanol });
      wb.sheets[0].setCell(2, 1, { structure: ethanol });
      wb.sheets[0].setCell(3, 1, { structure: ethanol });
      wb.sheets[0].setCell(1, 2, { structure: ethanol });
      wb.sheets[0].setColHidden(2, true);
      wb.sheets[0].setCell(4, 1, { structure: acetone });
      wb.sheets[1].setCell(1, 1, { structure: ethanol });
    });
    const calls: number[] = [];
    const asObjects: XlsxPictures = {
      ...pictures,
      chemdrawObjects: true,
      chemdraw: async (s) => { calls.push(s.id); return { cdx: cdxOf(s.id), emf: EMF, w: 30, h: 20 }; },
    };
    const bytes = await writeXlsx(wb, asObjects);
    expect(calls).toEqual([ethanol.id, acetone.id]);
    const files = unzipSync(bytes);
    const tags = Object.entries(files).filter(([n]) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n)).map(([, b]) => oleCellTag(b)).sort();
    expect(tags).toEqual(['B2', 'B2', 'B3', 'B4', 'B5']);
    const { book, warnings } = await readXlsx(bytes);
    expect(book.sheets[0].ole ?? []).toHaveLength(0);
    expect(book.sheets[1].ole ?? []).toHaveLength(0);
    expect(warnings.join(' ')).not.toMatch(/embedded object/i);
  });

  it('builds the same drawing once also when each cell has its own copy (as read back from a file)', async () => {
    const a = makeStructure(mol('CCO')), b = makeStructure(mol('CCO')), c = makeStructure(mol('CC(=O)C'));
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      wb.sheet.setCell(1, 1, { structure: a });
      wb.sheet.setCell(2, 1, { structure: b });
      wb.sheet.setCell(3, 1, { structure: c });
    });
    const calls: number[] = [];
    await writeXlsx(wb, { ...pictures, chemdrawObjects: true, chemdraw: async (s) => { calls.push(s.id); return { cdx: cdxOf(s.id), emf: EMF, w: 30, h: 20 }; } });
    expect(calls).toEqual([a.id, c.id]);
  });

  it('caches a null result and falls back to pictures without rebuilding per cell', async () => {
    const ethanol = makeStructure(mol('CCO'));
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      wb.sheet.setCell(1, 1, { structure: ethanol });
      wb.sheet.setCell(2, 1, { structure: ethanol });
    });
    let calls = 0;
    const png = new Uint8Array([137, 80, 78, 71]);
    const bytes = await writeXlsx(wb, {
      box: () => ({ w: 60, h: 40 }),
      picture: async () => png,
      chemdrawObjects: true,
      chemdraw: async () => { calls++; return null; },
    });
    expect(calls).toBe(1);
    const files = unzipSync(bytes);
    expect(strFromU8(files['xl/drawings/drawing1.xml'])).toContain('name="Structure B2"');
    expect(strFromU8(files['xl/drawings/drawing1.xml'])).toContain('name="Structure B3"');
  });
});

describe('.xlsx pictures cut to a preset shape (a:prstGeom)', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  async function excelShaped(prstGeom: string, extraSpPr = ''): Promise<Uint8Array> {
    const wb = new Workbook();
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic()]); });
    const files: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, pictures)))) files[k] = u8copy(v);
    const dr = strFromU8(files['xl/drawings/drawing1.xml']);
    files['xl/drawings/drawing1.xml'] = u8copy(strToU8(dr.replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', `${prstGeom}${extraSpPr}`)));
    return zipSync(files);
  }

  it('reads, prints and saves back preset shapes including flowchart presets', async () => {
    for (const prst of ['ellipse', 'roundRect', 'flowChartTerminator']) {
      const { book } = await readXlsx(await excelShaped(`<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>`, '<a:ln w="19050"><a:solidFill><a:srgbClr val="1B7F79"/></a:solidFill></a:ln>'));
      const o = book.sheet.objects[0];
      expect(o.clip).toBe(prst);
      const svg = new DOMParser().parseFromString(objectSvg(o), 'image/svg+xml');
      const cp = svg.getElementsByTagName('clipPath')[0];
      expect(cp).toBeDefined();
      const clipD = cp.getElementsByTagName('path')[0]?.getAttribute('d') ?? '';
      expect(clipD.length).toBeGreaterThan(0);
      expect(svg.getElementsByTagName('image')[0].parentElement?.getAttribute('clip-path')).toBe(`url(#${cp.getAttribute('id')})`);
      // the picture's border follows the clip shape, not a rectangle
      const border = Array.from(svg.getElementsByTagName('path')).find((p) => p.parentElement?.localName !== 'clipPath');
      expect(border?.getAttribute('d')).toBe(clipD);
      const saved = await writeXlsx(book, pictures);
      const dr = strFromU8(unzipSync(saved)['xl/drawings/drawing1.xml']);
      expect(dr).toContain(`<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>`);
      // and opened again, still that shape
      expect((await readXlsx(saved)).book.sheet.objects[0].clip).toBe(prst);
    }
  });

  it('keeps rectangles plain and drops unknown or hostile preset names', async () => {
    const rect = (await readXlsx(await excelShaped('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'))).book.sheet.objects[0];
    expect(rect.clip).toBeUndefined();
    expect(objectSvg(rect)).not.toContain('clipPath');
    const unknown = (await readXlsx(await excelShaped('<a:prstGeom prst="notAShape"><a:avLst/></a:prstGeom>'))).book.sheet.objects[0];
    expect(unknown.kind).toBe('picture');
    expect(unknown.clip).toBeUndefined();
    const hostile = pic({ clip: 'a"/><x:evil/><a x="' });
    expect(objectSvg(hostile)).not.toContain('clipPath');
    const wb = new Workbook();
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([hostile]); });
    const dr = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/drawings/drawing1.xml']);
    expect(dr).toContain('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>');
    expect(dr).not.toContain('x:evil');
  });

  it('clips the picture and strokes its shape on the sheet canvas', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(100);
    const quiet = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => quiet as never);
    const host = new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const view = new SheetView(root, host);
      const ops: string[] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (..._a: unknown[]) => { ops.push(String(k)); }, set: () => true }) as unknown as CanvasRenderingContext2D;
      view.paintObject(ctx, pic({ w: 120, h: 80, clip: 'ellipse', line: '#1b7f79', lineW: 1.5 }), 1);
      expect(ops.indexOf('clip')).toBeGreaterThan(-1);
      expect(ops.indexOf('clip')).toBeLessThan(ops.indexOf('drawImage'));
      expect(ops.indexOf('restore')).toBeGreaterThan(ops.indexOf('drawImage'));
      expect(ops).toContain('bezierCurveTo');
      expect(ops).toContain('stroke');
      expect(ops).not.toContain('strokeRect');
    } finally {
      root.remove();
      vi.unstubAllGlobals();
    }
  });
});
