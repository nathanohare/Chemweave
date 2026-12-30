// An RTF file whose many sections are linked to two equal first-page headers (coordinators #2888) opens in a moment: the two
// are compared once. Made-up text.
import { describe, expect, it } from 'vitest';
import { readRtf } from '../src/io/rtf';

/** `sections` sections, of which the first two each have a first-page header of `runs` runs. */
const file = (sections: number, runs: number): Uint8Array => {
  const header = `{\\headerf ${'\\b a\\b0 b'.repeat(runs / 2)}\\par}`;
  return new TextEncoder().encode(`{\\rtf1\\ansi\\sectd\\titlepg${header}One\\par\\sect\\sectd\\titlepg${header}Two\\par${'\\sect\\sectd\\titlepg x\\par'.repeat(sections - 2)}}`);
};

describe('an RTF file’s sections linked to equal headers', () => {
  it('are read without going through the headers for each section', () => {
    readRtf(file(100, 100));
    let t0 = performance.now();
    readRtf(file(30_000, 2));
    const short = performance.now() - t0;
    t0 = performance.now();
    const { doc } = readRtf(file(30_000, 50_000));
    const long = performance.now() - t0;
    expect(doc.paras.filter((p) => p.section).length).toBe(29_999);
    // (the headers' own text takes some of it)
    expect(long, `${short.toFixed(0)} ms with short headers`).toBeLessThan(short + 2500);
  }, 60_000);
  it('nor for each section with a header of its own', () => {
    const own = (sections: number, runs: number): Uint8Array => new TextEncoder().encode(`{\\rtf1\\ansi\\sectd\\titlepg{\\headerf ${'{\\b a}{\\i b}'.repeat(runs / 2)}\\par}One\\par${Array.from({ length: sections }, (_, i) => `\\sect\\sectd\\titlepg{\\header F${i} x\\par}x\\par`).join('')}}`);
    readRtf(own(50, 100));
    const t0 = performance.now(), { doc } = readRtf(own(800, 6000));
    expect(doc.paras.filter((p) => p.section).length).toBe(800);
    expect(performance.now() - t0).toBeLessThan(4000);
  }, 60_000);
});
