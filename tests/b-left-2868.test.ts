// @vitest-environment jsdom
//
// Lows left over from fixes of Word, PowerPoint and equation text. Every file here is built in the test itself (simulated, not made by
// PowerPoint); the markup follows ECMA-376 Part 1. The ions are textbook ones, written as IUPAC's Red Book 2005 (IR-3.4) has them.
import './doc-mode-harness';
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { sureCharges } from '../src/text/charge-digits';

describe('Raise Charge Digits', () => {
  it('raises an ion with water after it inside a bracket in a label', () => {
    expect([...sureCharges('[SO42-(H2O)]')].sort((a, b) => a - b)).toEqual([4, 5]);
    expect(['[CO32-(H2O)2]', '[Rh2-(cod)2]', '[Co2-(CO)8]'].map((t) => sureCharges(t).size)).toEqual([2, 0, 0]);
    // (a chain's count before a hyphen is no charge)
    expect(sureCharges('[CH3O(CH2CH2O)24-(CH2)3NH2]').size).toBe(0);
  });
});

const opts = { creator: '', artwork: async () => null, svgPng: async () => null } as unknown as PptxOptions;
async function saved(slides = 1, change: (deck: Deck) => Partial<DeckData> = () => ({})): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc());
  return writePptx({ size: deck.size, master: deck.master, slides: Array.from({ length: slides }, (_, k) => ({ id: k + 1, layout: 'blank', doc: new Doc(), notes: '' })), ...change(deck) } as unknown as DeckData, opts);
}
describe('PowerPoint files', () => {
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
