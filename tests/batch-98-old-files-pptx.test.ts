// @vitest-environment jsdom
//
// PowerPoint files: damaged tags, picture parts of any type, and mirror notes. Slides are built here
// in code; the PNG is a bare signature and header written by hand to the PNG specification (W3C, 2003).

import { describe, it, expect } from 'vitest';
import { Doc, type Arrow, type Contents } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 200 }, head: { x: 80, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

/** Saved to PowerPoint, its text parts changed by `edit`, and read back. */
async function trip(d: Doc, edit?: (parts: Record<string, string>) => void): Promise<Contents> {
  const deck = Deck.design(new Doc(), { w: 720, h: 405 });
  const slide = new Doc();
  slide.restoreContents(d.contents());
  const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, opts);
  const files = unzipSync(bytes);
  if (edit) {
    const text: Record<string, string> = {};
    for (const [n, b] of Object.entries(files)) if (/\.(xml|rels)$/.test(n)) text[n] = strFromU8(b);
    edit(text);
    for (const [n, t] of Object.entries(text)) files[n] = strToU8(t);
  }
  return readPptx(zipSync(files)).slides[0].contents;
}

describe('a slide\'s links tag naming no kind of thing', () => {
  it('an entry of kind "constructor" is skipped and the rest of the slide is read', async () => {
    const d = new Doc();
    d.bulk(() => {
      const main = d.addArrow({ ...ARROW });
      d.addArrow({ ...ARROW, tail: { x: 0, y: 260 }, head: { x: 80, y: 260 }, reagentFor: main.id });
    });
    let found = false;
    const back = await trip(d, (parts) => {
      for (const k of Object.keys(parts)) {
        if (!k.startsWith('ppt/tags/')) continue;
        parts[k] = parts[k].replace(/(name="CHEMILLUSTRATOR_LINKS" val=")\[/, (_m, a: string) => {
          found = true;
          return `${a}[{&quot;k&quot;:&quot;constructor&quot;,&quot;id&quot;:1,&quot;f&quot;:{&quot;step&quot;:1}},{&quot;k&quot;:&quot;toString&quot;,&quot;id&quot;:1,&quot;f&quot;:{}},`;
        });
      }
    });
    expect(found).toBe(true);
    expect(back.arrows).toHaveLength(2);
    const feeder = back.arrows.find((r) => r.reagentFor !== undefined);
    expect(back.arrows.map((r) => r.id)).toContain(feeder?.reagentFor);
  });
});

describe('a slide\'s links tag with a field of the wrong type', () => {
  it('an arrow\'s step or morph saved as a number is skipped and the rest of the slide is read', async () => {
    const d = new Doc();
    d.bulk(() => {
      const main = d.addArrow({ ...ARROW });
      d.addArrow({ ...ARROW, tail: { x: 0, y: 260 }, head: { x: 80, y: 260 }, reagentFor: main.id });
    });
    let found = false;
    const back = await trip(d, (parts) => {
      for (const k of Object.keys(parts)) {
        if (!k.startsWith('ppt/tags/')) continue;
        parts[k] = parts[k].replace(/(name="CHEMILLUSTRATOR_LINKS" val=")\[((?:(?!&quot;id&quot;:)[\s\S])*&quot;id&quot;:(\d+))/, (_m, a: string, rest: string, id: string) => {
          found = true;
          const bad = [`{&quot;step&quot;:{&quot;reactants&quot;:5}}`, `{&quot;morph&quot;:{&quot;pairs&quot;:3}}`, `{&quot;step&quot;:{&quot;reactants&quot;:[7,{}]}}`, `{&quot;morph&quot;:{&quot;slides&quot;:[1,[2]]}}`];
          return `${a}[${bad.map((f) => `{&quot;k&quot;:&quot;r&quot;,&quot;id&quot;:${id},&quot;f&quot;:${f}},`).join('')}${rest}`;
        });
      }
    });
    expect(found).toBe(true);
    expect(back.arrows).toHaveLength(2);
    const feeder = back.arrows.find((r) => r.reagentFor !== undefined);
    expect(back.arrows.map((r) => r.id)).toContain(feeder?.reagentFor);
  });
});
