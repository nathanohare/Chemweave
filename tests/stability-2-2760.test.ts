// @vitest-environment jsdom
//
// Damaged and very large files (coordinators #2760, second round): a damaged SVG's size, damaged data of what was read in a
// picture, many pictures imported at once, and a compound's report files read a few at a time. Made-up files only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STYLE_PRESETS } from '../src/drawing-styles';
import { editableFromParts, type PartRead } from '../src/recognise/editable';
import type { Pixels } from '../src/recognise/picture';
import { svgSize } from '../src/render/images';
import type { SiFolder } from '../src/si/folder';
import { forgetReports, readReportFile } from '../src/si/report-files';
import { editSvg, NO_CROP, svgSize as sizeInSi } from '../src/si/picture-edit';
import { ACS_1996 } from '../src/style';
import type { FoundPicture } from '../src/ui/import-review';
import { importPictureFiles, type ImportHost } from '../src/ui/import-structures';

const took = (f: () => unknown): number => { const t0 = performance.now(); f(); return performance.now() - t0; };

describe('the size of an SVG picture', () => {
  it('of a damaged file with a long run of spaces is read at once', () => {
    const gap = ' '.repeat(80_000);
    for (const at of [`width="10${gap}!"`, `width="${gap}"`, `a${gap}`, `viewBox="0 0 10${gap}!"`]) expect(took(() => svgSize(`<svg ${at} viewBox="0 0 30 20">`)), at.slice(0, 20)).toBeLessThan(700);
  });
  it('is read at once in an SI project too, and turning it', () => {
    const gap = ' '.repeat(80_000), edit = { rotate: 1, flip: false, crop: NO_CROP } as unknown as Parameters<typeof editSvg>[1];
    for (const at of [`width="10${gap}!" height="5"`, `width="10" height="5"${gap}id="a"`]) {
      const svg = `<svg ${at} viewBox="0 0 30 20"></svg>`;
      expect(took(() => { sizeInSi(svg); editSvg(svg, edit); }), at.slice(0, 20)).toBeLessThan(700);
    }
    expect(sizeInSi('<svg width=" 1 in " height="48"/><svg></svg>')).toBeNull();
    expect(sizeInSi('<svg width=" 1 in " height="48"></svg>')).toEqual({ w: 96, h: 48 });
  });
  it('is read as before', () => {
    expect(svgSize('<svg width="10" height=\' 20 px \'>')).toEqual({ w: 10, h: 20 });
    expect(svgSize('<svg\n viewBox = " 0,0 30 , 20 " stroke-width="3" WIDTH="60px">')).toEqual({ w: 60, h: 40 });
    expect(svgSize('<svg width="100%" height="100%" viewBox="-1.5 0 3e1 20"/>')).toEqual({ w: 30, h: 20 });
    expect(svgSize('<svg title="width=\'5\' height=\'5\'" width="1in" height="2in">')).toEqual({ w: 96, h: 192 });
    expect(svgSize('<svg width="0" height="5">')).toBeNull();
  });
});

describe('what was read in a picture, in a damaged file', () => {
  const W = 200, H = 100;
  const picture = (): Pixels => { const data = new Uint8ClampedArray(W * H * 4).fill(255); for (let x = 50; x < 150; x++) for (let k = 0; k < 3; k++) data[(50 * W + x) * 4 + k] = 0; return { width: W, height: H, data }; };
  /** Two carbons and their bond, at the places given (0 to 1 across the frame). */
  const read = (coords: number[][], frame = { x: 0, y: 0, w: W, h: H }, box?: PartRead['box']): PartRead => ({ ...(box ? { box } : {}), frame, graph: { smiles: '', symbols: ['C', 'C'], coords: coords as [number, number][], edges: [[0, 1], [1, 0]], atomScores: [1, 1], confidence: 1 } });
  const make = (...parts: PartRead[]) => editableFromParts(parts, picture(), 0.5, 'match', ACS_1996, STYLE_PRESETS);
  it('is kept as a picture at once where it lies far outside it', () => {
    make(read([[0.25, 0.5], [0.75, 0.5]]));
    for (const part of [read([[0, 0], [1000, 1000]]), read([[0, 0], [1, 1]], { x: 0, y: 0, w: 2e5, h: 2e5 }), read([[0.25, 0.5], [0.75, 0.5]], undefined, { x: 0, y: 0, w: 9000, h: 9000 })]) {
      let made: ReturnType<typeof make> | undefined;
      expect(took(() => { made = make(part); })).toBeLessThan(250);
      expect(made!.contents.atoms).toEqual([]);
      expect(made!.problems).toEqual(['A structure was read at the wrong size and is kept as a picture.']);
      expect(made!.rest).not.toBeNull();
    }
  });
  it('is kept as a picture where it has thousands of atoms', () => {
    const n = 5000, part = read([]);
    if ('graph' in part) part.graph = { ...part.graph, symbols: Array.from({ length: n }, () => 'C'), coords: Array.from({ length: n }, (_, i) => [i / n, 0.5] as [number, number]), edges: [] };
    let made: ReturnType<typeof make> | undefined;
    expect(took(() => { made = make(part); })).toBeLessThan(250);
    expect(made!.contents.atoms).toEqual([]);
  });
  it('is still made where it fits', () => {
    expect(make(read([[0.25, 0.5], [0.75, 0.5]])).contents.atoms).toHaveLength(2);
    // (and beside a part that doesn't)
    const both = make(read([[0, 0], [1000, 1000]]), read([[0.25, 0.5], [0.75, 0.5]]));
    expect([both.contents.atoms.length, both.problems.length]).toEqual([2, 1]);
  });
});

const opened: { found: FoundPicture[] }[] = [];
vi.mock('../src/ui/import-review', async (whole) => ({ ...await whole<object>(), openReview: (o: { found: FoundPicture[] }) => { opened.push(o); } }));
vi.mock('../src/recognise/reader', async (whole) => ({ ...await whole<object>(), canReadHere: true, packReady: async () => true }));

describe('many pictures imported at once', () => {
  beforeEach(() => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2000, height: 2000, close: () => {} }));
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect() {}, drawImage() {}, putImageData() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) }) } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => { done(new Blob(['png'], { type: 'image/png' })); });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('are packed while they wait for the review, past the first few', async () => {
    const host = { style: () => ACS_1996, chem: { ready: true }, ai: () => ({ provider: 'none', model: '', base: '' }), flash: () => {}, place: () => {} } as unknown as ImportHost;
    await importPictureFiles(host, Array.from({ length: 8 }, (_, i) => ({ name: `scan ${i + 1}.png`, bytes: new Uint8Array(4), mime: 'image/png' })));
    const { found } = opened[0], raw = found.reduce((n, f) => n + ((f.pixels as Pixels).data?.length ?? 0), 0);
    expect(found.map((f) => f.where)).toEqual(Array.from({ length: 8 }, (_, i) => `scan ${i + 1}.png`));
    expect(raw).toBeGreaterThan(0);
    expect(raw).toBeLessThanOrEqual(64 * 1024 * 1024);
  });
});

describe('the report files of one compound', () => {
  /** A folder of files of `size` MB whose reading ends when it is let go. */
  const folder = (sizes: number[]) => {
    const started: string[] = [], go: (() => void)[] = [];
    const f = { where: 'x', entries: async () => sizes.map((s, i) => ({ name: `r${i}.csv`, folder: false, size: s * 1024 * 1024, modified: `${i}` })), readBytes: (path: string) => { started.push(path); return new Promise((done) => { go.push(() => done(new TextEncoder().encode('m/z,intensity\n100.1,5\n'))); }); } };
    return { f: f as unknown as SiFolder, started, go };
  };
  const rest = () => new Promise((r) => { setTimeout(r, 30); });
  it('are read a few at a time when they are large, and all of them', async () => {
    forgetReports();
    const { f, started, go } = folder([100, 40, 20, 40, 1]), all = Promise.all([0, 1, 2, 3, 4].map((i) => readReportFile(f, 'hrms', `r${i}.csv`)));
    const seen: number[] = [];
    for (let k = 0; k < 5; k++) { await rest(); seen.push(started.length); go[k]?.(); }
    // (one of 100 MB by itself; then 40 and 20 together; then 20, 40 and 1)
    expect(seen).toEqual([1, 3, 5, 5, 5]);
    expect((await all).map((d) => d.readable)).toEqual([true, true, true, true, true]);
  });
  it('go on past one that is never read, and whatever sizes the folder gives', async () => {
    forgetReports();
    vi.useFakeTimers();
    try {
      const { f, started, go } = folder([100, NaN, -5, 40, 40]), all = [0, 1, 2, 3, 4].map((i) => readReportFile(f, 'hrms', `r${i}.csv`));
      await vi.advanceTimersByTimeAsync(1000);
      expect(started).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(started).toHaveLength(3);
      go.slice(1).forEach((g) => g());
      await vi.advanceTimersByTimeAsync(100);
      expect(started).toHaveLength(4);
      go[3]();
      await vi.advanceTimersByTimeAsync(100);
      go[4]();
      expect((await Promise.all(all.slice(1))).map((d) => d.readable)).toEqual([true, true, true, true]);
    } finally { vi.useRealTimers(); }
  });
});
