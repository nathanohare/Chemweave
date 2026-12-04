// @vitest-environment jsdom
//
// PowerPoint robustness (coordinators #235): a long numbered list opens in time linear in its
// length; text that happens to read like a link to a slide ("#slide-n=0") stays as typed; and a
// tag of ours holding valid but wrong JSON does not stop a deck opening. Decks are built here in
// code; the PNG is a bare signature and header written by hand to the PNG specification (W3C, 2003).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { slideIdLinks } from '../src/links';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(doc) { if (!doc.atoms.size) return null; return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: { x1: 0, y1: 0, x2: 100, y2: 100 } }; },
  async svgToPng() { return PNG; },
};

async function saved(d: Doc): Promise<Uint8Array> {
  const deck = Deck.design(new Doc(), { w: 720, h: 405 });
  return writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: d, notes: '' }] }, opts);
}

function edited(bytes: Uint8Array, edit: (parts: Record<string, string>) => void): Uint8Array {
  const files = unzipSync(bytes);
  const text: Record<string, string> = {};
  for (const [n, b] of Object.entries(files)) if (/\.(xml|rels)$/.test(n)) text[n] = strFromU8(b);
  edit(text);
  for (const [n, t] of Object.entries(text)) files[n] = strToU8(t);
  return zipSync(files);
}

describe('a long numbered list from PowerPoint', () => {
  it('opens quickly, keeping its start only on its first item', async () => {
    // PowerPoint writes a list's start (startAt) on every one of its items
    const N = 6000;
    const d = new Doc();
    d.bulk(() => d.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: Array.from({ length: N }, (_, i) => `item ${i + 1}`).join('\n') }], paras: Array.from({ length: N }, (_, i) => ({ list: 'number' as const, numType: 'arabicPeriod', ...(i === 0 ? { startAt: 5 } : {}) })) }));
    const bytes = edited(await saved(d), (parts) => {
      const k = 'ppt/slides/slide1.xml';
      expect(parts[k]).toContain('startAt="5"');
      // (and a word changed there, so the text is PowerPoint's to read)
      parts[k] = parts[k].replace(/<a:buAutoNum type="arabicPeriod"(?: startAt="\d+")?\/>/g, '<a:buAutoNum type="arabicPeriod" startAt="5"/>').replace('<a:t>item 1</a:t>', '<a:t>item one</a:t>');
    });
    const t0 = performance.now();
    const back = readPptx(bytes).slides[0].contents;
    // (counted again for each item, the reading took minutes)
    expect(performance.now() - t0).toBeLessThan(6000);
    const paras = back.captions[0].paras!;
    expect(paras).toHaveLength(N);
    expect(paras[0].startAt).toBe(5);
    expect(paras.slice(1).filter((p) => p.startAt !== undefined)).toEqual([]);
  }, 20000);
});

describe('text that reads like a link to a slide', () => {
  it('stays as typed when a deck from PowerPoint opens', async () => {
    const d = new Doc();
    d.bulk(() => {
      d.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: '#slide-n=0' }] });
      d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 300, y2: 200, text: { runs: [{ text: '#slide=1' }] } });
    });
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }, { id: 2, layout: 'blank', doc: new Doc(), notes: '' }] }, opts);
    const read = readPptx(bytes);
    const c = read.slides[0].contents;
    expect(c.captions[0].runs.map((r) => r.text).join('')).toBe('#slide-n=0');
    expect(c.shapes.find((s) => s.text)?.text?.runs.map((r) => r.text).join('')).toBe('#slide=1');
  });

  it('stays as typed when a read slide\'s links are made into slide ids', () => {
    const contents = { captions: [{ runs: [{ text: '#slide-n=1' }, { text: 'Next', link: '#slide-n=1' }] }], shapes: [{ link: '#slide-n=0', zoom: { to: '#slide-n=1' } }] };
    expect(slideIdLinks(contents, [7, 9])).toEqual({ captions: [{ runs: [{ text: '#slide-n=1' }, { text: 'Next', link: '#slide=9' }] }], shapes: [{ link: '#slide=7', zoom: { to: '#slide=9' } }] });
  });
});

describe('a tag of ours holding valid but wrong JSON', () => {
  it('does not stop the deck opening', async () => {
    const host = new Doc(); const d = Deck.blank(host); d.attach();
    host.edit('x', () => {
      const a = host.addAtom(100, 100); const b = host.addAtom(130, 100); host.addBond(a.id, b.id);
      host.addCaption({ x: 300, y: 300, runs: [{ text: 'Hello', bold: true }], justify: 'left' });
      host.addShape({ kind: 'rect', x1: 400, y1: 100, x2: 500, y2: 200, filled: true, fill: '#ff0000' });
    });
    d.setNotes('Say this');
    d.addCanvasSlide();
    host.edit('y', () => { host.addCaption({ x: 1200, y: 100, runs: [{ text: 'Two' }], justify: 'left' }); });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, canvas: s.canvas, anims: s.anims })) }, opts);
    const z = unzipSync(bytes);
    const bad = ['null', '1', '"x"', '[]', '{}', '[null]', '{"v":1,"s":null}', '[1,2,3]'];
    const failed: string[] = [];
    const names = Object.keys(z).filter((n) => /tags\/tag\d+\.xml$/.test(n));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const xml = strFromU8(z[name]);
      for (const t of xml.matchAll(/<p:tag name="([^"]+)" val="([^"]*)"/g)) for (const b of bad) {
        const z2 = { ...z, [name]: strToU8(xml.replace(t[0], `<p:tag name="${t[1]}" val="${b.replace(/"/g, '&quot;')}"`)) };
        try { readPptx(zipSync(z2)); } catch (e) { failed.push(`${t[1]} = ${b}: ${(e as Error).message}`); }
      }
    }
    expect(failed).toEqual([]);
  }, 120000);
});
