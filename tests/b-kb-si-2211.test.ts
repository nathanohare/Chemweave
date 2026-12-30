// @vitest-environment jsdom
//
// Damaged Excel parts, OpenDocument passwords, an engine that stops, From Compound Library's search, and structures on gray cards or
// in a tilted table.
// The files and pictures are made here.

import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import ts from 'typescript';
import { ENGINE_BROKE, ENGINE_RESTARTED, isEngineMessage } from '../src/chem/client';
import { stoppedBy } from '../src/library/left-out';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { readPptx } from '../src/io/pptx-read';
import { odfWithPassword } from '../src/io/ooxml';
import { ODF_PASSWORD_NOTE } from '../src/io/sheet-sniff';
import { grayLevels, paperTones, whitePaper, type Pixels } from '../src/recognise/picture';
import { leftover, pageInkOf, partPixels, schemeParts } from '../src/recognise/leftover';
import { findDrawings } from '../src/recognise/find';

const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPES = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';
const rels = (xs: [string, string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xs.map(([id, t, to]) => `<Relationship Id="${id}" Type="${R}/${t}" Target="${to}"/>`).join('')}</Relationships>`;
const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));

describe('Excel: a damaged part beside the cells', () => {
  const HURT = '<root><unclosed>';
  const LEFT_OUT = 'Some drawings, charts, tables or notes of this file were damaged and were left out; the cells were read. Saving over the file leaves out what they held.';
  const book = (sheetRels: [string, string, string][], more: Record<string, string>) => readXlsx(zip({
    '[Content_Types].xml': TYPES, '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="One" sheetId="1" r:id="s1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['s1', 'worksheet', 'worksheets/sheet1.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels(sheetRels), ...more,
  }));
  it.each([['drawing', 'drawings/drawing1.xml'], ['table', 'tables/table1.xml'], ['comments', 'comments1.xml'], ['pivotTable', 'pivotTables/pivotTable1.xml']])('a damaged %s part costs itself, not the workbook', async (type, at) => {
    const got = await book([['a', type, `../${at}`]], { [`xl/${at}`]: HURT });
    expect(got.book.sheets[0].value(0, 0)).toBe(7);
    expect(got.warnings.filter((w) => w === LEFT_OUT)).toHaveLength(1);
  });
  it.each([['drawing', 'drawings', 'drawing1', '<wsDr xmlns="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>'], ['pivotTable', 'pivotTables', 'pivotTable1', `<pivotTableDefinition xmlns="${M}" name="P"/>`], ['table', 'tables', 'table1', `<table xmlns="${M}" ref="A1:A2"/>`]])('so do damaged relationships of a %s', async (type, dir, name, part) => {
    const got = await book([['a', type, `../${dir}/${name}.xml`]], { [`xl/${dir}/${name}.xml`]: part, [`xl/${dir}/_rels/${name}.xml.rels`]: HURT });
    expect(got.book.sheets[0].value(0, 0)).toBe(7);
    expect(got.warnings).toContain(LEFT_OUT);
  });
  it('so do damaged relationships of the query a table is filled by, and the table stays', async () => {
    const got = await book([['a', 'table', '../tables/table1.xml']], {
      'xl/_rels/workbook.xml.rels': rels([['s1', 'worksheet', 'worksheets/sheet1.xml'], ['c1', 'connections', 'connections.xml']]),
      'xl/connections.xml': `<connections xmlns="${M}"><connection id="1" name="Q" type="5"/></connections>`,
      'xl/tables/table1.xml': `<table xmlns="${M}" id="1" name="T" displayName="T" ref="A1:A2" tableType="queryTable"><tableColumns count="1"><tableColumn id="1" name="7" queryTableFieldId="1"/></tableColumns></table>`,
      'xl/tables/_rels/table1.xml.rels': rels([['q1', 'queryTable', '../queryTables/queryTable1.xml']]),
      'xl/queryTables/queryTable1.xml': `<queryTable xmlns="${M}" name="Q" connectionId="1"/>`,
      'xl/queryTables/_rels/queryTable1.xml.rels': HURT,
    });
    expect(got.book.sheets[0].value(0, 0)).toBe(7);
    expect(got.book.sheets[0].tables).toHaveLength(1);
    expect(got.warnings.join(' ')).toMatch(/quer|damaged/i);
  });
  it('a workbook whose hidden sheet of drop-down items is damaged is still refused, so a save does not lose them', async () => {
    const b = new Workbook(['One']), pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
    const items = Array.from({ length: 80 }, (_, i) => `solvent number ${i}`);
    b.sheets[0].setValidations([{ id: 1, kind: 'list', value1: items.join(','), ranges: [{ c1: 0, r1: 0, c2: 0, r2: 0 }] }]);
    const files = unzipSync(await writeXlsx(b, pictures));
    expect(strFromU8(files['xl/workbook.xml'])).toMatch(/state="hidden"/);
    await expect((async () => readXlsx(zipSync({ ...files, 'xl/worksheets/sheet2.xml': strToU8(HURT) })))()).rejects.toThrow(/not readable XML/);
  });
  it('a damaged chart is counted among what was left out', async () => {
    const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', D = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
    const cell = (tag: string, n: number) => `<xdr:${tag}><xdr:col>${n}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${n}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;
    const got = await book([['a', 'drawing', '../drawings/drawing1.xml']], {
      'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="${D}" xmlns:a="${A}"><xdr:twoCellAnchor>${cell('from', 1)}${cell('to', 6)}<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${R}" r:id="c1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
      'xl/drawings/_rels/drawing1.xml.rels': rels([['c1', 'chart', '../charts/chart1.xml']]), 'xl/charts/chart1.xml': HURT,
    });
    expect(got.book.sheets[0].value(0, 0)).toBe(7);
    expect(got.warnings).toContain(LEFT_OUT);
  });
});

describe('an OpenDocument file with a password', () => {
  const locked = '<manifest:manifest><manifest:file-entry><manifest:encryption-data/></manifest:file-entry></manifest:manifest>', open = '<manifest:manifest/>';
  const TYPE = 'application/vnd.oasis.opendocument.presentation';
  it('renamed .pptx, is said to have one where slides are read (Reuse Slides, Compare)', () => {
    expect(() => readPptx(zip({ mimetype: TYPE, 'META-INF/manifest.xml': locked, 'content.xml': 'x' }))).toThrow(ODF_PASSWORD_NOTE);
  });
  it('is told by the first manifest listed and by the last, the one a reader is left with', () => {
    const two = (first: string, last: string) => {
      const bytes = zipSync({ mimetype: strToU8(TYPE), 'META-INF/manifest.xm0': strToU8(first), 'META-INF/manifest.xml': strToU8(last) }, { level: 0 });
      const name = strToU8('META-INF/manifest.xm0');
      for (let i = 0; i + name.length <= bytes.length; i++) if (name.every((b, k) => bytes[i + k] === b)) bytes[i + name.length - 1] = 'l'.charCodeAt(0);
      return bytes;
    };
    expect(odfWithPassword(two(open, locked))).toBe(true);
    expect(odfWithPassword(two(locked, open))).toBe(true);
    expect(odfWithPassword(two(open, open))).toBe(false);
  });
});

type P = [number, number];
const page = (w: number, h: number, paper = 255): Pixels => {
  const data = new Uint8ClampedArray(w * h * 4).fill(paper);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
};
const dot = (p: Pixels, x: number, y: number, v = 0) => { if (x >= 0 && y >= 0 && x < p.width && y < p.height) p.data.set([v, v, v], (y * p.width + x) * 4); };
const stroke = (p: Pixels, [x1, y1]: P, [x2, y2]: P, v = 0, thick = 2) => {
  const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) * 2;
  for (let i = 0; i <= n; i++) for (let a = 0; a < thick; a++) for (let b = 0; b < thick; b++) dot(p, Math.round(x1 + ((x2 - x1) * i) / n) + a, Math.round(y1 + ((y2 - y1) * i) / n) + b, v);
};
const corners = (cx: number, cy: number, r: number): P[] => [0, 1, 2, 3, 4, 5].map((i) => [cx + r * Math.sin((Math.PI / 3) * i), cy - r * Math.cos((Math.PI / 3) * i)]);
const ring = (p: Pixels, pts: P[], v = 0) => pts.forEach((a, i) => stroke(p, a, pts[(i + 1) % 6], v));
const panel = (p: Pixels, x1: number, y1: number, x2: number, y2: number, v: number) => { for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) dot(p, x, y, v); };
const level = (p: Pixels, x: number, y: number) => p.data[(Math.round(y) * p.width + Math.round(x)) * 4];
const holds = (b: { x: number; y: number; w: number; h: number }, pts: P[]) => pts.every(([x, y]) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h);

describe('structures on gray', () => {
  const left = corners(110, 120, 50), right = corners(330, 120, 50);
  const cards = (v: number) => { const p = page(440, 260); panel(p, 20, 30, 200, 220, v); panel(p, 240, 30, 420, 220, v); ring(p, left); ring(p, right); return p; };

  it.each([230, 204, 192, 160, 120, 100])('two cards of gray %i on a white page: each structure is a part, on white', (v) => {
    const p = cards(v), got = schemeParts(p, 10)!;
    expect(got).toHaveLength(2);
    [left, right].forEach((pts, i) => {
      expect(holds(got[i], pts)).toBe(true);
      expect(got[i].w).toBeLessThan(130);
      const sub = partPixels(p, got[i]);
      expect(level(sub, 60 - 6, 60)).toBe(255);
      expect(level(sub, pts[0][0] - got[i].x, pts[0][1] - got[i].y)).toBeLessThan(10);
    });
  });
  it('one structure on a dark enough card is a part too, and is taken out of the card, not white', () => {
    const p = page(300, 260);
    panel(p, 20, 30, 200, 220, 192);
    ring(p, left);
    const got = schemeParts(p, 10)!;
    expect(got).toHaveLength(1);
    const rest = leftover(p, [{ atoms: left, bonds: left.map((_, i) => ({ a: i, b: (i + 1) % 6, order: 1, display: 'plain' })), labelled: left.map(() => false), bondPx: 50 }])!;
    left.forEach((a, i) => { const b = left[(i + 1) % 6]; expect(Math.abs(level(rest, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - 192)).toBeLessThan(3); });
    expect(level(rest, 280, 20)).toBe(255);
  });
  it.each([40, 55, 60, 90])('a card that fits closely round a structure with bonds of %i pixels stays, and the structure goes', (L) => {
    const w = Math.round(2.4 * L), h = Math.round(2.6 * L);
    for (const off of [0, 7, 19, 31]) {
      const p = page(w + 60 + off, h + 60 + off), pts = corners(20 + off + w / 2, 20 + off + h / 2, L);
      panel(p, 20 + off, 20 + off, 20 + off + w, 20 + off + h, 192);
      ring(p, pts);
      const rest = leftover(p, [{ atoms: pts, bonds: pts.map((_, i) => ({ a: i, b: (i + 1) % 6, order: 1, display: 'plain' })), labelled: pts.map(() => false), bondPx: L, lineWidthPx: 2 }])!;
      pts.forEach((a, i) => { const b = pts[(i + 1) % 6]; expect(Math.abs(level(rest, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - 192)).toBeLessThan(3); });
      expect(level(rest, 24 + off, 24 + off)).toBe(192);
    }
  });
  it('a structure drawn in gray is ink, not a card', () => {
    const p = page(440, 260);
    for (const pts of [left, right]) pts.forEach((a, i) => stroke(p, a, pts[(i + 1) % 6], 170, 6));
    expect(paperTones(grayLevels(p), 440, 260, 10).some(Boolean)).toBe(false);
    expect(schemeParts(p, 10)).toHaveLength(2);
  });
  it('nor are thick gray strokes, level and upright', () => {
    for (const v of [128, 170]) {
      const p = page(1600, 900);
      for (const x of [200, 900]) for (const [a, b] of [[[x, 200], [x + 500, 200]], [[x + 500, 200], [x + 500, 700]], [[x + 500, 700], [x, 700]], [[x, 700], [x, 200]]] as [P, P][]) stroke(p, a, b, v, 20);
      expect(schemeParts(p, 10)).toHaveLength(2);
      expect(findDrawings(pageInkOf(p, 10), 1600, 900, [], 10)).toHaveLength(2);
    }
  });
  it('a card with the noise of a scan is a card', () => {
    const p = cards(192);
    let s = 7;
    for (let i = 0; i < 440 * 260; i++) { s = (s * 16807) % 2147483647; const g = p.data[i * 4]; if (g === 192) p.data.fill(192 - 4 + (s % 9), i * 4, i * 4 + 3); }
    expect(schemeParts(p, 10)).toHaveLength(2);
  });
  it('a PDF page of gray paper, or with gray cards, has its structures found', () => {
    for (const p of [cards(192), (() => { const q = page(440, 260, 192); ring(q, left); ring(q, right); return q; })()]) {
      const got = findDrawings(pageInkOf(p, 10), p.width, p.height, [], 10);
      expect(got).toHaveLength(2);
      expect(holds({ x: got[0].x - 2, y: got[0].y - 2, w: got[0].w + 4, h: got[0].h + 4 }, left)).toBe(true);
    }
  });
  it('paper as dark as #787878 is made white, and one darker is left', () => {
    const p = page(200, 200, 0x78);
    ring(p, corners(100, 100, 60));
    expect(level(whitePaper(p), 100, 100)).toBe(255);
    const q = page(200, 200, 0x50);
    ring(q, corners(100, 100, 60));
    expect(whitePaper(q)).toBe(q);
  });
});

describe('a table round structures, scanned askew', () => {
  const askew = (deg: number, draw: (at: (x: number, y: number) => P, p: Pixels) => void): Pixels => {
    const p = page(640, 640), t = (deg * Math.PI) / 180;
    draw((x, y) => [320 + (x - 320) * Math.cos(t) - (y - 320) * Math.sin(t), 320 + (x - 320) * Math.sin(t) + (y - 320) * Math.cos(t)], p);
    return p;
  };
  const inkOf = (p: Pixels) => pageInkOf(p, 10);
  it.each([0, 1, 2, -2, 3.5, -4])('turned by %d degrees: the four structures are found, not the grid', (deg) => {
    const spots: P[] = [[180, 180], [460, 180], [180, 460], [460, 460]];
    const p = askew(deg, (at, q) => {
      for (const v of [40, 320, 600]) { stroke(q, at(v, 40), at(v, 600)); stroke(q, at(40, v), at(600, v)); }
      for (const [x, y] of spots) { const c = at(x, y); ring(q, corners(c[0], c[1], 60)); }
    });
    expect(findDrawings(inkOf(p), 640, 640, [], 10, [], true)).toHaveLength(4);
  });
  it('a large ring with a small one in it is still one structure, at any angle', () => {
    for (const deg of [0, 2, 10, 15, 28, 30]) {
      const p = askew(deg, (at, q) => { const pts = corners(320, 320, 290).map(([x, y]) => at(x, y)); ring(q, pts); ring(q, corners(320, 320, 60)); });
      expect(findDrawings(inkOf(p), 640, 640, [], 10, [], true), String(deg)).toHaveLength(1);
    }
  });
});

describe('a rectangular ring of zigzag chains round a small structure', () => {
  /** A zigzag from one corner to the next, its bonds `len` long. */
  const zigzag = (p: Pixels, [x1, y1]: P, [x2, y2]: P, len: number) => {
    const L = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, 2 * Math.round(L / (len * Math.cos(Math.PI / 6)) / 2)), ux = (x2 - x1) / L, uy = (y2 - y1) / L, a = len / 2;
    const at = (k: number): P => [x1 + ux * (L * k) / n - uy * (k % 2) * a, y1 + uy * (L * k) / n + ux * (k % 2) * a];
    for (let k = 0; k < n; k++) stroke(p, at(k), at(k + 1));
  };
  it.each([[20, 6], [30, 10], [40, 14], [60, 20]])('is read whole, level or askew (bonds of %i pixels, gap %i)', (len, gap) => {
    for (const deg of [0, 1, 3]) {
      const p = page(1200, 800), t = (deg * Math.PI) / 180;
      const c = ([[-500, -300], [500, -300], [500, 300], [-500, 300]] as P[]).map(([x, y]): P => [600 + x * Math.cos(t) - y * Math.sin(t), 400 + x * Math.sin(t) + y * Math.cos(t)]);
      c.forEach((a, i) => zigzag(p, a, c[(i + 1) % 4], len));
      ring(p, corners(600, 400, 80));
      const got = findDrawings(pageInkOf(p, gap), 1200, 800, [], gap, [], true);
      expect(got, String(deg)).toHaveLength(1);
      expect(got[0].w).toBeGreaterThan(900);
    }
  });
});

describe('the chemistry engine stops while structures are weighed', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  /** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
  const run = <T>(name: string, deps: Record<string, unknown>): T => {
    const plain = main.indexOf(`function ${name}(`), at = main.lastIndexOf('\n', plain) + 1;
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };
  type Said = { stopped: string };
  const weigh = (analyze: () => Promise<unknown>) => run<(mbs: string[], said?: Said) => Promise<unknown[]>>('weighMolfiles', { chem: { analyze }, isEngineMessage, stoppedBy, withoutMasses: (r: unknown) => r });
  const withSmiles = run<(got: unknown[], said?: Said) => unknown>('withSmiles', { REPEAT_LEFT_SMILES: '' });

  it('is said in its own words, not that the structure is unreadable', async () => {
    const all: Said & { missed?: number } = { stopped: '' };
    expect(await weigh(() => Promise.reject(new Error(ENGINE_RESTARTED)))(['a'], all)).toEqual([null]);
    expect(withSmiles([], all)).toBe(ENGINE_RESTARTED);
    const one: Said = { stopped: '' };
    expect(await weigh(async () => ({ results: [{ smiles: 'C' }, { smiles: '', error: ENGINE_BROKE, engineFailed: true }] }))(['a', 'b'], one)).toEqual([{ smiles: 'C' }, null]);
    expect(one).toEqual({ stopped: ENGINE_BROKE, missed: 1 });
    // (another failure's words are not the engine's)
    const other: Said = { stopped: '' };
    await weigh(() => Promise.reject(new TypeError('x is undefined')))(['a'], other);
    expect(other.stopped).toBe('');
  });
  it('a structure the engine can\'t read is still called that', async () => {
    const said: Said = { stopped: '' };
    await weigh(async () => ({ results: [{ smiles: '', error: 'no valence' }] }))(['a'], said);
    expect(withSmiles([], said)).toBe('The structure couldn\'t be read (check its valences).');
  });
  it('Export Picture as SVG and EPS says how far it has got', () => {
    expect(main.split('await cropPagesForSvg([p], imagePixels, printCutProgress).finally(endPrintCutProgress);')).toHaveLength(3);
    expect(main).not.toContain('cropPicturesForSvg');
  });
});

describe('From Compound Library in an SI project', () => {
  let pickFromList: typeof import('../src/ui/si-mode').pickFromList;
  beforeAll(async () => { ({ pickFromList } = await import('../src/ui/si-mode')); }, 60000);
  it('finds a stored - by a typed −', () => {
    HTMLDialogElement.prototype.showModal ??= function () { /* jsdom has none */ };
    void pickFromList('From Compound Library', ['BF4-', 'C6H6'], (x) => x, () => '', 'None');
    const search = document.querySelector<HTMLInputElement>('.si-pick input[type="search"]')!;
    const rows = () => [...document.querySelectorAll('.si-pick-row span')].map((x) => x.textContent);
    expect(rows()).toHaveLength(2);
    search.value = 'BF4−';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toEqual(['BF4-']);
  });
});
