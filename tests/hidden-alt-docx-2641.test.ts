// @vitest-environment jsdom
//
// A figure hidden in Word's Selection Pane carries no alt text made from what it shows, in the file or in the command
// line's describe.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText, type Float } from '../src/document/document';
import * as rt from '../src/richtext';
import type { Contents, TextRun } from '../src/model';
import { readOffice } from '../src/cli/office';
import { describe as account } from '../src/cli/ops';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = {
  async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; },
  async svgToPng() { return PNG; },
  async smiles() { return 'c1ccccc1'; },
};
const DRAWING: Contents = { atoms: [], bonds: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: 'OH' }], justify: 'left' }], arrows: [], shapes: [] };

function docWith(float?: Float): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
  const N = paraFromStyle(d.styles.Normal, {});
  return { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'drawing', contents: DRAWING, ...(float ? { float } : {}) } } };
}

describe('a figure hidden in Word\'s Selection Pane', () => {
  const xml = async (float: Float) => strFromU8(unzipSync(await writeDocx(docWith(float), deps))['word/document.xml']);

  it('has no alt text made from its structure', async () => {
    expect(await xml({ wrap: 'square', x: 10, y: 10 })).toContain('descr="');
    const hidden = await xml({ wrap: 'square', x: 10, y: 10, hidden: true });
    expect(hidden).toContain('hidden="1"');
    expect(hidden).not.toContain('descr="');
  });

  it('is not described by the command line', async () => {
    const got = await readOffice('a.docx', await writeDocx(docWith({ wrap: 'square', x: 10, y: 10, hidden: true }), deps), 'a');
    expect(await account(got[0]!)).toEqual({ name: 'a', counts: {}, structures: [] });
  });
});
