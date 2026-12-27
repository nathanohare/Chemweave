// @vitest-environment jsdom
//
// PowerPoint reader: a turned or flipped group with something in it that can't be read keeps its turn and flip for what was read
// (coordinators #2167). No damaged file is known to stop the reader inside a group, so the fault is made here: reading the look of a
// text that says "Faulty text" throws. The deck is built and saved here.
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const fault = { on: false };
vi.mock('../src/io/native-print', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/native-print')>();
  return {
    ...real,
    textPrint: (el: Element | null, ...rest: unknown[]) => {
      if (fault.on && (el?.textContent ?? '').includes('Faulty text')) throw new TypeError('a fault in the reader');
      return (real.textPrint as (...a: unknown[]) => string)(el, ...rest);
    },
  };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml', E = 12700;

describe('a turned or flipped group read only in part', () => {
  it('has what was read where the whole group puts it', async () => {
    const deck = Deck.blank(new Doc()), d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 180, y2: 140, name: 'Box' });
      d.addCaption({ x: 300, y: 200, runs: [{ text: 'Faulty text' }], justify: 'left' });
    });
    const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as DeckData, opts));
    const x = strFromU8(files[S1]);
    for (const turn of ['rot="5400000"', 'flipH="1"', 'rot="2700000" flipV="1"']) {
      const xf = `<a:xfrm ${turn}><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${400 * E}" cy="${200 * E}"/><a:chOff x="${100 * E}" y="${100 * E}"/><a:chExt cx="${400 * E}" cy="${200 * E}"/></a:xfrm>`;
      const at = x.indexOf('<p:sp>'), end = x.lastIndexOf('</p:sp>') + 7;
      const file = zipSync({ ...files, [S1]: strToU8(`${x.slice(0, at)}<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xf}</p:grpSpPr>${x.slice(at, end)}</p:grpSp>${x.slice(end)}`) });
      const read = (on: boolean) => {
        fault.on = on;
        try {
          const got = readPptx(file), c = got.slides[0].contents, s = c.shapes.find((k) => k.name === 'Box')!;
          return { at: [s.x1, s.y1, s.x2, s.y2, s.rot ?? 0, !!s.flipH, !!s.flipV], texts: c.captions.length, warnings: got.warnings.length };
        } finally { fault.on = false; }
      };
      const whole = read(false), part = read(true);
      expect(part.warnings).toBeGreaterThan(whole.warnings);
      expect(part.at, turn).toEqual(whole.at);
      expect(whole.at, turn).not.toEqual([100, 100, 180, 140, 0, false, false]);
    }
  });
});
