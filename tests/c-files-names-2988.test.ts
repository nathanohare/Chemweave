// @vitest-environment jsdom
//
// Items of the file and command-line list (coordinators #2988): whether two of the browser's handles are one file
// while a save waits, the name an embedded object's file is written under, and what an SVG export does with a
// picture no viewer can show. Everything is built in the test; no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { maybeSame } from '../src/keep/saves';
import { objectFile } from '../src/ui/watch-object-file';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import { Saves } from '../src/keep/saves';
import { Doc } from '../src/model';
import { drawingSvgToShare } from '../src/io/clipboard';
import type { FileHandle, FileRef } from '../src/io/files';

const bytes = (s: string) => new TextEncoder().encode(s);
const handle = (name: string, same?: (other: unknown) => Promise<boolean>) => ({
  name, kind: 'file' as const,
  getFile: async () => new File([bytes('x')], name),
  createWritable: async () => ({ write: async () => {}, close: async () => {} }),
  ...(same ? { isSameEntry: same } : {}),
});

describe('Whether two of the browser\u2019s handles are one file', () => {
  it('takes two of the same name for one where the browser throws', async () => {
    const a = handle('Notes.cdxml', async () => { throw new DOMException('no', 'NotAllowedError'); });
    expect(await maybeSame(a, handle('notes.cdxml'))).toBe(true);
  });

  it('keeps two of different names apart where the browser throws', async () => {
    const a = handle('Notes.cdxml', async () => { throw new DOMException('no', 'NotAllowedError'); });
    expect(await maybeSame(a, handle('Other.cdxml'))).toBe(false);
  });

  it('takes two of the same name for one where the browser cannot say at all', async () => {
    expect(await maybeSame(handle('Notes.cdxml'), handle('notes.cdxml'))).toBe(true);
    expect(await maybeSame(handle('Notes.cdxml'), handle('Other.cdxml'))).toBe(false);
  });

  it('takes one handle for itself', async () => {
    const a = handle('Notes.cdxml', async () => { throw new Error('no'); });
    expect(await maybeSame(a, a)).toBe(true);
  });

  it('is sure of none the browser does not say are one, where that is what is asked', async () => {
    const a = handle('Notes.cdxml', async () => { throw new DOMException('no', 'NotAllowedError'); });
    expect(await maybeSame(a, handle('Notes.cdxml'), true)).toBe(false);
    expect(await maybeSame(handle('Notes.cdxml'), handle('Notes.cdxml'), true)).toBe(false);
    expect(await maybeSame(handle('Notes.cdxml', async () => true), handle('Notes.cdxml'), true)).toBe(true);
  });

  it('finds a save still going on to the file an export is about to write, one of the same tab left out', async () => {
    const saves = new Saves(), tab = {}, a = handle('Notes.mol', async () => { throw new Error('no'); });
    let land = (): void => {};
    const ref = { kind: 'handle', handle: a as unknown as FileHandle } as FileRef;
    const done = saves.save({ owner: tab, ref, prepare: () => 1, write: () => new Promise<void>((r) => { land = r; }), apply: () => {}, failed: () => {} });
    await new Promise((r) => setTimeout(r, 5));
    const at = handle('notes.mol') as unknown as FileHandle;
    expect((await saves.writesTo(at)).length).toBe(1);
    expect((await saves.writesTo(at, tab)).length).toBe(0);
    expect((await saves.writesTo(handle('Other.mol') as unknown as FileHandle)).length).toBe(0);
    land();
    await done;
    expect((await saves.writesTo(at)).length).toBe(0);
  });

  it('asks the browser first where it answers', async () => {
    const a = handle('Notes.cdxml', async () => false);
    expect(await maybeSame(a, handle('notes.cdxml'))).toBe(false);
  });
});

describe('The name an embedded object\u2019s file is written under', () => {
  it('is cut to what a disk holds, counting bytes, not characters', async () => {
    const { name } = objectFile('\u6587'.repeat(300) + '.txt');
    // (83 characters of three bytes each and ".txt": one more character would be over 255)
    expect([name.length, new TextEncoder().encode(name).length]).toEqual([87, 253]);
    expect(name).toBe('\u6587'.repeat(83) + '.txt');
  });

  it('leaves a name that fits as it is', async () => {
    expect(objectFile('Sheet in the report.xlsx')).toEqual({ name: 'Sheet in the report.xlsx', extension: 'xlsx' });
  });
});

describe('A picture no SVG viewer can show', () => {
  const box = { x1: 0, y1: 0, x2: 100, y2: 100 };
  const picture = (src: string): Item[] => [{ kind: 'image', src, x: 0, y: 0, w: 50, h: 50 } as Item];

  it('is left out of an SVG export, and counted, rather than written in as it is: a Windows metafile', () => {
    const left = { count: 0 };
    const svg = itemsToSvg(picture('data:image/x-ms-wmf;base64,AQAJAAA='), box, false, left);
    expect([/image/.test(svg), left.count]).toEqual([false, 1]);
  });

  it('leaves out a Windows metafile that could not be read', () => {
    const left = { count: 0 };
    const svg = itemsToSvg(picture('data:image/x-emf;base64,AQAAAGwAAAA='), box, false, left);
    expect([/image/.test(svg), left.count]).toEqual([false, 1]);
  });

  it('keeps a TIFF, which some viewers draw', () => {
    const left = { count: 0 };
    expect(itemsToSvg(picture('data:image/tiff;base64,SUkqAA=='), box, false, left)).toContain('image/tiff');
    expect(left.count).toBe(0);
  });

  it('leaves a PNG where it is', () => {
    const left = { count: 0 };
    const svg = itemsToSvg(picture('data:image/png;base64,iVBORw0KGgo='), box, false, left);
    expect(svg).toContain('data:image/png');
    expect(left.count).toBe(0);
  });

  it('is not copied as an empty SVG when it is all there is, cropped or not', async () => {
    for (const crop of [undefined, { l: 0.1, t: 0, r: 0, b: 0 }]) {
      const doc = new Doc();
      doc.bulk(() => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 50, y2: 50, src: 'data:image/x-wmf;base64,AQAJAAA=', ...(crop ? { crop } : {}) } as never); });
      const got = await drawingSvgToShare(doc, null);
      expect([got?.svg, got?.missed]).toEqual(['', 1]);
    }
  });
});
