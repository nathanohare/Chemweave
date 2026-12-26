// @vitest-environment jsdom
//
// What Word and PowerPoint exports keep of a text's effects while they work (coordinators #2541), and brackets typed round a
// marked-up word in a title from Crossref (#2538). Every file and record is built here.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { newDocument } from '../src/document/document';
import { fromCrossref, plainTitle, untagged } from '../src/document/references';
import { W14_NS } from '../src/io/docx-base';
import { writeDocx } from '../src/io/docx';
import { runKept } from '../src/io/pptx-keep';
import { writePptx } from '../src/io/pptx-write';
import { Doc, type TextRun } from '../src/model';

afterEach(() => { vi.restoreAllMocks(); });
/** How often what `run` does parses XML that has `mark` in it. */
async function parses(mark: string, run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(DOMParser.prototype, 'parseFromString');
  await run();
  const n = spy.mock.calls.filter(([x]) => String(x).includes(mark)).length;
  spy.mockRestore();
  return n;
}
const deps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };

describe('a Word file with a very long text effect', () => {
  const docx = (wfx: string) => { const d = newDocument(); d.runs = [{ text: 'x', wfx }]; d.paras = [{}]; return writeDocx(d, deps as never); };
  const glow = (id: string, long: number) => `<w14:glow xmlns:w14="${W14_NS}" w14:rad="63500"><!--${id}${'.'.repeat(long)}--><w14:srgbClr w14:val="00B0F0"/></w14:glow>`;
  it('is saved with it, and the effect is not held on to after that', async () => {
    const long = glow('long', 1_000_000), short = glow('short', 10);
    expect(strFromU8(unzipSync(await docx(long))['word/document.xml'])).toContain('w14:rad="63500"');
    // (looked at again in the next file: nothing of it was kept, while a short one is)
    expect(await parses('<!--long', () => docx(long))).toBeGreaterThan(0);
    await docx(short);
    expect(await parses('<!--short', () => docx(short))).toBe(0);
  });
});

describe('a PowerPoint file whose texts have the same damaged effect', () => {
  it('has it mended once, not once for each text', async () => {
    // (a blur whose radius is no number is taken out; the glow after it stays)
    const fx = '<a:effectDag name="same2541"><a:blur rad="x"/><a:glow rad="63500"><a:srgbClr val="00B0F0"/></a:glow></a:effectDag>';
    const run = (i: number): TextRun => ({ text: `t${i}`, pfx: JSON.stringify({ fx, c: `#0000${String(10 + i)}`, f: i % 3 ? 'Arial' : null }), ...(i % 2 ? { bold: true } : {}) });
    const file = async (texts: number) => {
      const d = new Deck();
      const doc = new Doc();
      doc.edit('Text', () => { doc.addCaption({ x: 100, y: 100, justify: 'left', runs: Array.from({ length: texts }, (_, i) => run(i)) }); });
      return unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] } as unknown as Parameters<typeof writePptx>[0], deps));
    };
    let slide = '';
    const times = await parses('same2541', async () => { slide = strFromU8((await file(40))['ppt/slides/slide1.xml']); });
    expect(slide.split('<a:glow rad="63500">').length - 1).toBe(40);
    expect(slide).not.toContain('a:blur');
    expect(times).toBeLessThan(10);
  });
  it('gives each text what it kept, which a change to one leaves as it is', () => {
    const r = { text: 'x', pfx: JSON.stringify({ c: '#ff0000', f: 'Arial' }) } as TextRun;
    const a = runKept(r)!;
    a.c = null;
    expect(runKept(r)!.c).toBe('#ff0000');
  });
  it('and is not stopped by a damaged part nested very deep', () => {
    const r = { text: 'x', pfx: `{"lat":"<a:latin typeface=\\"Arial\\"/>","odd":${'['.repeat(200_000)}${']'.repeat(200_000)}}` } as TextRun;
    expect(runKept(r)).toEqual({ c: null, lat: '<a:latin typeface="Arial"/>' });
  });
});

describe('a title with brackets typed round a marked-up word', () => {
  it('keeps them, and loses the tags', () => {
    const crossref = (title: string) => fromCrossref({ title: [title] }).title;
    const title = 'The mean radius &lt;<named-content content-type="variable">r</named-content>&gt; of a droplet';
    expect(crossref(title)).toBe('The mean radius <r> of a droplet');
    // (and read again from the project it was saved in)
    expect(untagged(plainTitle(crossref(title)))).toBe('The mean radius <r> of a droplet');
    expect(crossref('&lt;<i>r</i><sub>e</sub>&gt; and &#60;<i>r</i><sup>2</sup>&#x3E; and &lt;<i>r</i>&nbsp;&gt;')).toBe('<re> and <r²> and <r >');
    // (a zero before the entity's number, a > typed as itself, and a tag that closes itself inside the brackets)
    expect(crossref('&#060;<i>r</i>&#x03e; and &lt;<i>r</i>> and &lt;r<mspace/>&gt;')).toBe('<r> and <r> and <r>');
    // (a tag or a comment written as entities, with one inside; and a number for what is no character)
    expect(crossref('&lt;<i>inline-formula</i>&gt;H2O&lt;/inline-formula&gt; &lt;!-- <i>note</i> --&gt;ice &lt;<i>x-ref</i>/&gt;')).toBe('H2O ice');
    expect(crossref('a&#xFDD0;b&#64977;c')).toBe('abc');
    // (tags written as entities still go, also with one inside, and so does one cut in two)
    expect(crossref('CO&lt;sub&gt;2&lt;/sub&gt; and <<i>i>water</i>')).toBe('CO2 and water');
    expect(crossref('A &lt;span class="<b>x</b>"&gt;word&lt;/span&gt;')).not.toContain('<span class="x">');
    expect(crossref('n &lt; 5 and <b>m</b> &gt; 3')).toBe('n < 5 and m > 3');
    expect(crossref(`&lt;${'<i>x</i>'.repeat(200_000)}`).length).toBe(200_001);
  });
});
