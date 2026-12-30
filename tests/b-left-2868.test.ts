// @vitest-environment jsdom
//
// Lows left over from fixes of Word, PowerPoint and equation text. Every file here is built in the test itself (simulated, not made by
// PowerPoint); the markup follows ECMA-376 Part 1. The ions are textbook ones, written as IUPAC's Red Book 2005 (IR-3.4) has them.
import './doc-mode-harness';
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import type { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import type { Vec } from '../src/geom';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { sureCharges } from '../src/text/charge-digits';
import { SiPreview } from '../src/ui/si-preview';

const LINK = 'https://example.org/box';
describe('a link in a text box behind a table of contents in the Live Preview', () => {
  it('gives way to the line of the contents over it', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, { flash: () => {}, labelOf: () => 'Text', read: async () => '', write: async () => {}, refresh: () => {}, hoverSource: () => {}, pick: () => {} } as never);
    const doc = {
      ...newDocument(), runs: [objectRun(1, {}), objectRun(2, {}), { text: '\nMethods' }], paras: [{}, { style: 'Heading1' }],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'box link '.repeat(40), link: LINK }], w: 400, float: { wrap: 'behind', x: 0, y: -3.6 } }, 2: { kind: 'toc', levels: 3 } },
    } as unknown as DocText;
    pv.show({ compiled: { doc, sources: [], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
    const priv = pv as never as { file: DocFile; view: { toDoc(x: number, y: number): Vec }; linkAtPointer(e: MouseEvent): string | null };
    const lay = priv.file.layout(), box = lay.objects.find((o) => o.id === 1)!;
    const line = lay.text.lines.find((l) => l.pieces.some((g) => g.link?.startsWith('#')))!, words = line.pieces.find((g) => g.link)!;
    const at = (x: number, y: number) => { priv.view.toDoc = () => ({ x, y }); return priv.linkAtPointer(new MouseEvent('click')); };
    expect(at(words.x + 5, line.y - 3)).not.toBe(LINK);
    // (beside the contents, below them, the box's own)
    expect(at(box.x + 30, line.y + 24)).toBe(LINK);
  });
});

describe('Raise Charge Digits', () => {
  it('raises an ion with water after it inside a bracket in a label', () => {
    expect([...sureCharges('[SO42-(H2O)]')].sort((a, b) => a - b)).toEqual([4, 5]);
    expect(['[CO32-(H2O)2]', '[Rh2-(cod)2]', '[Co2-(CO)8]'].map((t) => sureCharges(t).size)).toEqual([2, 0, 0]);
  });
});

const opts = { creator: '', artwork: async () => null, svgPng: async () => null } as unknown as PptxOptions;
async function saved(slides = 1, change: (deck: Deck) => Partial<DeckData> = () => ({})): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc());
  return writePptx({ size: deck.size, master: deck.master, slides: Array.from({ length: slides }, (_, k) => ({ id: k + 1, layout: 'blank', doc: new Doc(), notes: '' })), ...change(deck) } as unknown as DeckData, opts);
}
describe('PowerPoint files', () => {
  it('have every spacing within PowerPoint’s limits', async () => {
    const doc = new Doc();
    doc.edit('Type', () => { doc.addCaption({ x: 50, y: 50, justify: 'left', runs: [{ text: 'far apart', spacing: 9000 }], paras: [{ spaceBefore: 5000, spaceAfter: -20, linePt: 9000 }] }); });
    const x = strFromU8(unzipSync(await saved(1, () => ({ slides: [{ id: 1, layout: 'blank', doc, notes: '' }] } as never)))['ppt/slides/slide1.xml']);
    const all = (re: RegExp) => [...x.matchAll(re)].map((m) => Number(m[1]));
    // (ST_TextSpacingPoint: 0 to 158400, and ST_TextPoint: -400000 to 400000; ECMA-376 Part 1, 20.1.10.78 and 20.1.10.74)
    expect(all(/<a:spcPts val="([^"]+)"/g).filter((n) => !(n >= 0 && n <= 158_400))).toEqual([]);
    const lines = async (para: object) => {
      const d = new Doc();
      d.edit('Type', () => { d.addCaption({ x: 50, y: 50, justify: 'left', runs: [{ text: 'lines' }], paras: [para] }); });
      return /<a:lnSpc>.*?<\/a:lnSpc>/.exec(strFromU8(unzipSync(await saved(1, () => ({ slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as never)))['ppt/slides/slide1.xml']))?.[0];
    };
    // (ST_TextSpacingPercent: 0 to 13200000, 20.1.10.77; a height below nothing is left out)
    expect(await lines({ line: 5000 })).toBe('<a:lnSpc><a:spcPct val="13200000"/></a:lnSpc>');
    expect(await lines({ linePt: -5 })).toBeUndefined();
    expect([Math.max(...all(/<a:spcPts val="([^"]+)"/g)), ...all(/ spc="([^"]+)"/g)]).toEqual([158_400, 400_000]);
  });
  it('keep the slides of Set Up Show’s From and To where one before them is missing from the file', async () => {
    const show = async (lost: number[], from: number, to?: number) => {
      const files = unzipSync(await saved(6, () => ({ settings: { show: { type: 'speaker', from, to } } })));
      for (const k of lost) delete files[`ppt/slides/slide${k}.xml`];
      const got = readPptx(zipSync(files));
      expect(got.slides.length).toBe(6 - lost.length);
      return [got.settings?.show?.from, got.settings?.show?.to];
    };
    expect(await show([], 3, 5)).toEqual([3, 5]);
    expect(await show([2], 3, 5)).toEqual([2, 4]);
    expect(await show([3, 5], 3, 5)).toEqual([3, 3]);
    // (the last ones missing, with a From alone after them)
    expect(await show([5, 6], 5)).toEqual([undefined, undefined]);
    expect(await show([6], 5)).toEqual([5, undefined]);
    // (none of them left: the whole show)
    expect(await show([3, 4], 3, 4)).toEqual([undefined, undefined]);
  });
});
