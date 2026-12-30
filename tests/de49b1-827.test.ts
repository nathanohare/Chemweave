// Fixes for batch 827 (PDF, EMF, SVG and picture export lows, 2 of 3): one describe block per fix.
import { crc32 } from '../src/render/image-header';
import { describe, expect, it } from 'vitest';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { fitFonts } from '../src/cli/png-fonts';
import { shownDpi } from '../src/render/images';
import { pastedPictureToRead } from '../src/ui/import-structures';
import { Doc } from '../src/model';
import { framesSavedText } from '../src/morph/frame';
import { clearOfChartsOn } from '../src/sheet/layout';
import { Workbook } from '../src/sheet/workbook';
import type { Chart } from '../src/sheet/chart';
import { spaceGroupMarked } from '../src/chem/crystal';
import { writePdf } from '../src/io/pdf';
import { planOf } from '../src/morph/clip';
import { withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { readFileSync } from 'node:fs';

const measure = (s: string, size: number) => s.length * size * 0.5;
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Document PDF export turns a shadow and frame with a turned picture', () => {
  it('records the shadow, white back and frame of a picture turned a quarter turn as the turned box', () => {
    const d = newDocument();
    const t: DocText = {
      ...d,
      runs: [{ text: 'Text ' }, objectRun(1, {})],
      paras: [{}],
      objects: {
        1: { kind: 'picture', src: PNG_1PX, rot: 90, look: { shadow: 'hard', frame: 1 }, w: 100, h: 40, float: { wrap: 'front', x: 100, y: 100 } },
      },
    };
    const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t);
    const pages = recordPages(t, lay, () => null);
    const box = (fill?: string, stroked = false) => {
      const it = pages[0].items.find((i) => i.kind === 'path' && (stroked ? !!i.stroke : i.fill === fill));
      if (!it || it.kind !== 'path') throw new Error('no path');
      const xs = it.segs.flatMap((s) => (s.k === 'Z' ? [] : [s.x])), ys = it.segs.flatMap((s) => (s.k === 'Z' ? [] : [s.y]));
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), x: Math.min(...xs), y: Math.min(...ys) };
    };
    const white = box('#fff'), shadow = box('#8c8c8c'), frame = box(undefined, true);
    // (turned a quarter turn, a 100 × 40 box stands 40 wide and 100 tall about the same middle)
    expect(white.w).toBeCloseTo(40, 6);
    expect(white.h).toBeCloseTo(100, 6);
    expect(frame.w).toBeCloseTo(40, 6);
    expect(frame.h).toBeCloseTo(100, 6);
    expect(shadow.w).toBeCloseTo(40, 6);
    // the shadow still falls down and to the right
    expect(shadow.x).toBeGreaterThan(white.x);
    expect(shadow.y).toBeGreaterThan(white.y);
  });
});

describe('PNG export reads a double-quoted font name', () => {
  it('draws Wingdings letters as signs when the family is written in double quotes', () => {
    // (0xFC in Wingdings is a check mark, U+2713: the Wingdings character chart)
    const f = fitFonts('<svg xmlns="http://www.w3.org/2000/svg"><text x="0" y="10" font-family="&quot;Wingdings&quot;, Arial, sans-serif" font-size="12">ü</text></svg>');
    expect(f.svg).toContain('\u2713');
    expect(f.svg).not.toContain('ü');
  });
});

/** PNG chunks (length, type, data, CRC). */
function png(chunks: [string, number[]][]): Uint8Array {
  const out = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (const [type, data] of chunks) {
    const n = data.length;
    const body = [...[...type].map((c) => c.charCodeAt(0)), ...data];
    out.push(...u32(n), ...body, ...u32(crc32(Uint8Array.from(body))));
  }
  return new Uint8Array(out);
}
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

describe('SI picture with a pixel density of 0', () => {
  it('reads no resolution from a pHYs chunk of 0 pixels a meter (so the picture is at 96 an inch)', () => {
    // (PNG 1.2 section 4.2.4.2: pHYs is pixels per unit, X then Y, then the unit, 1 = meter)
    const b = png([['IHDR', [...u32(10), ...u32(10), 8, 6, 0, 0, 0]], ['pHYs', [...u32(0), ...u32(0), 1]], ['IEND', []]]);
    expect(shownDpi(b, 'image/png')).toBeNull();
    // (and 3780 pixels a meter is 96 an inch: 3780 × 0.0254 = 96.012)
    const c = png([['IHDR', [...u32(10), ...u32(10), 8, 6, 0, 0, 0]], ['pHYs', [...u32(3780), ...u32(3780), 1]], ['IEND', []]]);
    expect(shownDpi(c, 'image/png')?.x).toBeCloseTo(96.012, 3);
  });
});

describe('Paste Picture as Structure with a structure on the clipboard', () => {
  it('says to use Paste instead of asking for a picture', () => {
    const said = pastedPictureToRead({ kind: 'drawing', doc: new Doc() });
    expect(typeof said).toBe('string');
    expect(said).toMatch(/use Paste/);
    expect(pastedPictureToRead({ kind: 'nothing' })).toMatch(/Copy a picture/);
    expect(pastedPictureToRead({ kind: 'picture', mime: 'image/png', bytes: new Uint8Array([1]) })).toEqual({ mime: 'image/png', bytes: new Uint8Array([1]) });
  });
});

describe('Save PNG Frames says how many frames it saved', () => {
  it('counts only the frames it could make', () => {
    expect(framesSavedText(8, 10, 'clip.zip')).toBe('Saved 8 of 10 frames in clip.zip; 2 frames could not be made.');
    expect(framesSavedText(9, 10, 'clip.zip')).toMatch(/1 frame could not/);
    expect(framesSavedText(10, 10, 'clip.zip')).toBe('Saved 10 frames in clip.zip.');
  });
});

describe('Isotope Pattern chart placed on another sheet', () => {
  const chart = (id: number, col: number, w: number): Chart => ({ id, kind: 'column', at: { row: 0, col, dx: 0, dy: 0 }, w, h: 200, x: {}, y: {}, legend: 'none', series: [] } as unknown as Chart);
  it('is kept clear of that sheet\'s charts by its own column widths', () => {
    const wb = new Workbook(['Sheet1', 'Data']);
    const s = wb.sheets[1];
    for (let c = 0; c < 10; c++) s.colWidths.set(c, 200);
    s.charts = [chart(1, 0, 300)];
    // (column D starts 600 px along there, clear of the chart 300 px wide in column A: it stays)
    expect(clearOfChartsOn(chart(2, 3, 300), s).at).toEqual({ row: 0, col: 3, dx: 0, dy: 0 });
    // one that would cover it goes below it, 12 px down: 212 px is row 10 (rows of 22 px), 14 px in
    const moved = clearOfChartsOn(chart(3, 1, 300), s);
    expect(moved.at).toEqual({ row: 9, col: 1, dx: 0, dy: 14 });
  });
  // Outside review: the table's own column widths were set after the chart was placed, so a chart
  // clear by the old widths could end up over another once the table's columns narrowed.
  it('is placed by the column widths the table is about to set', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    for (let c = 0; c < 10; c++) s.colWidths.set(c, 200);
    s.charts = [chart(1, 0, 500)];
    // (by today's widths column D starts at 600 px, clear of the chart 500 px wide; the table sets
    // columns A to C to 76, 92 and 72 px, so D starts at 240 px, under that chart: it goes below)
    const widths = new Map([[0, 76], [1, 92], [2, 72]]);
    expect(clearOfChartsOn(chart(2, 3, 300), s).at.row).toBe(0);
    expect(clearOfChartsOn(chart(2, 3, 300), s, new Map(), widths).at.row).toBeGreaterThan(0);
    // and Insert Isotope Pattern passes them (sheet-mode.ts is checked in its source)
    const src = readFileSync('src/ui/sheet-mode.ts', 'utf8');
    expect(src).toContain('v.clearOfCharts(t.chart, s, t.widths)');
  });
});

describe('CIF space group written with an underscore', () => {
  it('prints P 2_1/c with the screw axis subscript, as P 21/c', () => {
    // P2₁/c is space group 14 (International Tables for Crystallography, Vol. A, 2016, space group 14)
    expect(spaceGroupMarked('P 2_1/c')).toBe(spaceGroupMarked('P 21/c'));
    expect(spaceGroupMarked('P 2_1/c')).toContain('2_{1}');
    expect(spaceGroupMarked('P 2_1 2_1 2_1')).toBe('*P*2_{1}2_{1}2_{1}');
  });
  // Review of the fix above. P2₁2₁2₁ is space group 19, P2₁ space group 4 (International Tables
  // for Crystallography, Vol. A, 2016); a screw axis n_m always has m less than n.
  it('keeps an underscore between two numbers a space when it is not a screw axis', () => {
    expect(spaceGroupMarked('P_21_21_21')).toBe(spaceGroupMarked('P 21 21 21'));
    expect(spaceGroupMarked('P_1_21_1')).toBe(spaceGroupMarked('P 1 21 1'));
  });
  // Outside review: with underscores for spaces throughout, a one-digit axis before another axis
  // ("P_4_2_2") or after a two-digit one ("P_43_21_2") was read as a screw axis. P422 is space group
  // 89 and P4₃2₁2 space group 96 (Ref.: International Tables for Crystallography, Vol. A, 2016).
  it('reads every underscore as a space when the symbol is written with underscores for spaces', () => {
    expect(spaceGroupMarked('P_4_2_2')).toBe(spaceGroupMarked('P 4 2 2'));
    expect(spaceGroupMarked('P_4_2_2')).toBe('*P*422');
    expect(spaceGroupMarked('P_43_21_2')).toBe(spaceGroupMarked('P 43 21 2'));
    expect(spaceGroupMarked('P_43_21_2')).toBe('*P*4_{3}2_{1}2');
  });
  it('reads screw axes written one after another with no spaces', () => {
    expect(spaceGroupMarked('P2_12_12_1')).toBe('*P*2_{1}2_{1}2_{1}');
    expect(spaceGroupMarked('P2_1/c')).toBe(spaceGroupMarked('P 21/c'));
  });
});

describe('PDF attached files listed in name order', () => {
  it('lists a name written in UTF-16 after the plain ones, by the bytes of the names', async () => {
    // (ISO 32000-1, 7.9.6: a name tree's keys are in lexical order of their bytes; a text string
    // with characters outside PDFDocEncoding's ASCII part is written as UTF-16BE after FE FF, 7.9.2.2)
    const data = new Uint8Array([1]);
    const pdf = await writePdf([{ w: 100, h: 50, items: [] }], { image: async () => null, attachments: [
      { name: 'b.txt', mime: 'text/plain', data }, { name: 'a\u00e9.txt', mime: 'text/plain', data }, { name: 'a.txt', mime: 'text/plain', data },
    ] });
    const text = new TextDecoder('latin1').decode(pdf);
    const names = /\/EmbeddedFiles << \/Names \[(.*?)\]/.exec(text)![1];
    const plainB = names.indexOf('(b.txt)'), plainA = names.indexOf('(a.txt)'), wide = names.indexOf('<FEFF');
    expect(plainA).toBeGreaterThanOrEqual(0);
    expect(plainA).toBeLessThan(plainB);
    expect(plainB).toBeLessThan(wide);
  });
});

describe('Animate Reaction with a structure redrawn across an equivalency sign', () => {
  // Ethanol (CH3CH2OH) drawn twice, with the usual space around the sign, then oxidized to ethanal
  // (CH3CHO), the textbook primary-alcohol oxidation (Clayden, Organic Chemistry, 2nd ed., ch. 23).
  it('turns the first drawing into the copy, then the copy into the product, not both into the product', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const chain = (x0: number, dir: number, orders: number[] = []) => {
      const ids = [6, 6, 8].map((z, i) => doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id);
      for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], orders[i - 1] ?? 1);
      return ids;
    };
    let left: number[] = [], copy: number[] = [], arrow = 0;
    doc.edit('Draw', () => {
      left = chain(0, 1);
      doc.addShape({ kind: 'line', x1: 48, y1: -6, x2: 58, y2: -6 } as never);
      doc.addShape({ kind: 'line', x1: 48, y1: -2, x2: 58, y2: -2 } as never);
      copy = chain(106, -1);
      arrow = doc.addArrow({ tail: { x: 119, y: -5 }, head: { x: 184, y: -5 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never).id;
      chain(199, 1, [1, 2]);
    });
    const plan = withMeasure((t, s) => arialWidth(t, s), () => planOf(doc, { arrow }));
    expect(plan.kinds).toEqual(['turn', 'morph']);
    expect(plan.groups[0].sort()).toEqual([...left].sort());
    expect(plan.groups[1].sort()).toEqual([...copy].sort());
  });
});

describe('the helpers of this batch are used where the program shows their text', () => {
  // (review: the tests above check the helpers; these check the code that shows what they say still
  // calls them, as main.ts and the dialogs can't be loaded in a test)
  it('calls them from the paste command, Save PNG Frames, the sheet, the 3-D Model window and the NMR panel', () => {
    const src = (f: string) => readFileSync(f, 'utf8');
    expect(src('src/main.ts')).toMatch(/= pastedPictureToRead\(/);
    expect(src('src/ui/animate-dialog.ts')).toMatch(/this\.say\(framesSavedText\(saved, f\.n, /);
    expect(src('src/ui/sheet-view.ts')).toMatch(/if \(sheet !== this\.sheet \|\| widths\?\.size\) return clearOfChartsOn\(c, sheet, /);
    const v3d = src('src/ui/viewer3d.ts');
    expect(v3d).toMatch(/this\.info\.title = conformerTip\(/);
    expect(v3d).toMatch(/xtbFoundText\(n, /);
    expect(v3d).toMatch(/this\.flash\(xtbDoneText\(/);
  });
});
