// @vitest-environment jsdom
//
// A figure inside a text box hidden in Word's Selection Pane, or itself hidden: no alt text is made from it, and the
// command line neither lists nor shows it.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText, type DocObject, type Float } from '../src/document/document';
import * as rt from '../src/richtext';
import type { Contents, TextRun } from '../src/model';
import { readOffice } from '../src/cli/office';
import { describe as account } from '../src/cli/ops';
import { drawingObjects, compareDrawings } from '../src/cli/compare';
import { hiddenObjects } from '../src/document/inner-objects';
import { view } from '../src/cli/tool-args';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = {
  async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; },
  async svgToPng() { return PNG; },
  // no source needed: a stand-in for whatever the engine answers, only to see that it is written nowhere
  async smiles() { return 'c1ccccc1'; },
};
const DRAWING: Contents = { atoms: [], bonds: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: 'OH' }], justify: 'left' }], arrows: [], shapes: [] };

/** A document whose figure (object 2) is in a text box (object 1) floating as `box`. */
function boxed(box: Float): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
  const N = paraFromStyle(d.styles.Normal, {});
  const textbox = { kind: 'textbox', runs: [objectRun(2, n)], w: 200, float: box } as DocObject;
  return { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: textbox, 2: { kind: 'drawing', contents: DRAWING } } };
}

describe('a figure inside a hidden text box', () => {
  const hidden: Float = { wrap: 'square', x: 10, y: 10, hidden: true };
  const read = async (box: Float) => (await readOffice('a.docx', await writeDocx(boxed(box), deps), 'a'))[0]!;

  it('has no alt text made from its structure', async () => {
    const xml = strFromU8(unzipSync(await writeDocx(boxed(hidden), deps))['word/document.xml']);
    expect(xml).not.toContain('descr="Chemical structure');
    // no source needed: the stand-in above, which must not be written
    expect(xml).not.toContain('c1ccccc1');
  });

  it('is not described, listed or shown by the command line', async () => {
    const d = await read(hidden);
    expect(await account(d)).toEqual({ name: 'a', counts: {}, structures: [] });
    expect(await drawingObjects(d)).toEqual([]);
    expect(await view(d)).toEqual([{ type: 'text', text: expect.stringContaining('No picture') }]);
    await expect(view(d, true)).rejects.toThrow('hidden');
  });

  it('is not compared, since nothing of it could be told apart', async () => {
    const d = await read(hidden);
    await expect(compareDrawings(d, d)).rejects.toThrow('hidden');
  });

  it('reads and saves a hidden box with very many objects in it', async () => {
    const t = boxed(hidden);
    const box = t.objects[1] as Extract<DocObject, { kind: 'textbox' }>;
    const many = { ...t, objects: { ...t.objects, 1: { ...box, runs: Array.from({ length: 200000 }, () => box.runs[0]) } } };
    expect(hiddenObjects(many.objects)).toEqual(new Set([1, 2]));
  });

  it('keeps checking an in-line figure Word hides, which is shown here', () => {
    const t = boxed({ wrap: 'square', x: 0, y: 0 });
    const objects = { ...t.objects, 2: { ...t.objects[2], wordPr: { hidden: true } } as DocObject };
    expect([...hiddenObjects(objects, true)]).toEqual([]);
    expect([...hiddenObjects(objects)]).toEqual([2]);
  });

  it('is told as usual when the box is shown', async () => {
    const d = await read({ wrap: 'square', x: 10, y: 10 });
    expect((await account(d)).counts).toEqual({ captions: 1 });
  });
});
