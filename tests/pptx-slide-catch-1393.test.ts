// @vitest-environment jsdom
//
// PowerPoint reader: something in one slide that can't be read costs that slide's rest, never the
// whole deck. No damaged file is known to do it now, so the fault is made here: reading a slide's
// transition throws a TypeError for the slide whose text says "Faulty slide", and finding a frame's
// members does for one whose text says "Faulty frame", and reading the print of a text box's text
// does, while a file is read, for one whose text says "Faulty text" (as a mistake in the reader would).
// The decks are built and saved here in code.

import { describe, it, expect, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions, type DeckData } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { READING_IDS } from '../src/io/remap-refs';
import { PartRefused } from '../src/io/xml';
import { writeCdxml } from '../src/io/cdxml-write';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { dataUrl } from '../src/render/images';

const mediaFault = { on: false };
vi.mock('../src/deck/animation', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/deck/animation')>();
  return {
    ...real,
    readMediaTiming: (...a: Parameters<typeof real.readMediaTiming>) => {
      if (mediaFault.on) throw new TypeError('a fault in the reader');
      return real.readMediaTiming(...a);
    },
    readTransition: (root: Element, ...rest: unknown[]) => {
      if ((root.textContent ?? '').includes('Faulty slide')) throw new TypeError('a fault in the reader');
      return (real.readTransition as (...a: unknown[]) => unknown)(root, ...rest);
    },
  };
});
const fault = { reading: false };
vi.mock('../src/io/native-print', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/native-print')>();
  return {
    ...real,
    textPrint: (el: Element | null, ...rest: unknown[]) => {
      if (fault.reading && (el?.textContent ?? '').includes('Faulty text')) throw new TypeError('a fault in the reader');
      return (real.textPrint as (...a: unknown[]) => string)(el, ...rest);
    },
  };
});
vi.mock('../src/editor/frames', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/editor/frames')>();
  return {
    ...real,
    fillFrameMembers: (doc: Doc, ...rest: unknown[]) => {
      if ([...doc.captions.values()].some((c) => c.runs.some((r) => r.text === 'Faulty frame'))) throw new TypeError('a fault in the reader');
      if ([...doc.captions.values()].some((c) => c.runs.some((r) => r.text === 'Refused frame'))) throw new PartRefused('a part this reader refuses');
      return (real.fillFrameMembers as (...a: unknown[]) => unknown)(doc, ...rest);
    },
  };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

/** A deck of a slide for each text, each made by `more` too, saved here. */
async function deckOf(texts: string[], more: (i: number) => Partial<DeckData['slides'][number]> = () => ({})): Promise<Uint8Array> {
  const host = new Doc();
  const d = Deck.blank(host);
  const docs = texts.map((t) => {
    const x = new Doc();
    x.bulk(() => { x.addCaption({ x: 100, y: 100, runs: [{ text: t }], justify: 'left' }); });
    return x;
  });
  return writePptx({ size: d.size, master: d.master, slides: docs.map((doc, i) => ({ id: i + 1, layout: 'blank', doc, notes: '', ...more(i) })) }, opts);
}
const wordsOf = (got: ReturnType<typeof readPptx>) => got.slides.map((s) => [...s.contents.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).join(' '));

describe('PowerPoint reader ▸ a slide that fails part way', () => {
  it('opens the deck with the other slides whole, that slide\'s text read so far, and a note', async () => {
    const texts = ['First slide', 'Faulty slide', 'Third slide'];
    const got = readPptx(await deckOf(texts));
    expect(got.slides).toHaveLength(3);
    expect(wordsOf(got)).toEqual(texts);
    expect(got.warnings).toContain('Part of slide 2 could not be read; what was read of it came in, but not its transition.');
  });

  it('keeps that slide\'s layout, background, Hide Slide and transition where they could be read', async () => {
    const texts = ['First slide', 'Faulty frame', 'Third slide'];
    const own = { layout: 'title-only' as const, hidden: true, background: { kind: 'solid' as const, color: '#204080' }, transition: { kind: 'fade' as const, dur: 0.7 } };
    const got = readPptx(await deckOf(texts, (i) => (i === 1 ? own : {})));
    expect(wordsOf(got)).toEqual(texts);
    const s = got.slides[1];
    expect(s.layout).toBe('title-only');
    expect(s.hidden).toBe(true);
    expect(s.background).toEqual(own.background);
    expect(s.transition?.kind).toBe('fade');
    expect(got.warnings).toContain('Part of slide 2 could not be read; what was read of it came in.');
    // (a slide saved here: its things get back the ids they were saved with, not the ones they were read with)
    expect([...s.contents.captions.keys()].every((id) => id < READING_IDS)).toBe(true);
  });

  it('still refuses a file for one of the reader\'s own refusals', async () => {
    expect(() => readPptx(new Uint8Array(0))).toThrow();
    let refused: unknown;
    try { readPptx(await deckOf(['First slide', 'Refused frame'])); } catch (e) { refused = e; }
    expect(refused).toBeInstanceOf(PartRefused);
  });

  it('still refuses a file whose slide declares XML entities', async () => {
    const files = unzipSync(await deckOf(['First slide', 'Second slide']));
    const path = 'ppt/slides/slide2.xml';
    // (a DOCTYPE that, cut out, leaves another: refused, as XML entities are never read)
    files[path] = strToU8(strFromU8(files[path]).replace(/^(<\?xml[^>]*\?>)?/, (m) => `${m}<!DOC<!DOCTYPE x>TYPE x [<!ENTITY a "b">]>`));
    let refused: unknown;
    try { readPptx(zipSync(files)); } catch (e) { refused = e; }
    expect(refused).toBeInstanceOf(PartRefused);
  });
});

/** A deck read with the reader's fault at "Faulty text" switched on. */
const readFaulty = (bytes: Uint8Array) => { fault.reading = true; try { return readPptx(bytes); } finally { fault.reading = false; } };

// Alanine connectivity and stereocenter: https://pubchem.ncbi.nlm.nih.gov/compound/5950
// AND group numbers identify membership (BIOVIA CTfile Formats, 2020, V3000 collections).
function alanine(doc: Doc, x: number): void {
  const center = doc.addAtom(x, 100, 6, { enhStereo: { type: 'and', group: 1 } });
  const methyl = doc.addAtom(x - 12.5, 92.8);
  const nitrogen = doc.addAtom(x, 114.4, 7);
  const carboxyl = doc.addAtom(x + 12.5, 92.8);
  const carbonyl = doc.addAtom(x + 12.5, 78.4, 8);
  const hydroxyl = doc.addAtom(x + 25, 100, 8);
  doc.addBond(center.id, methyl.id);
  doc.addBond(center.id, nitrogen.id, 1, 'wedge');
  doc.addBond(center.id, carboxyl.id);
  doc.addBond(carboxyl.id, carbonyl.id, 2);
  doc.addBond(carboxyl.id, hydroxyl.id);
}

describe('PowerPoint reader ▸ a slide that fails part way, with the rest of what a slide has', () => {
  const table = { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid' };
  const comment = { id: 1, x: 20, y: 30, author: 'Researcher', date: '2026-01-02T03:04:05Z', text: 'Check the yield' };

  it('keeps its comments, footer settings and tables, and names only what could not be kept', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    const doc = new Doc();
    doc.bulk(() => {
      doc.addCaption({ x: 100, y: 300, runs: [{ text: 'Faulty slide' }], justify: 'left' });
      doc.addShape({ kind: 'table', x1: 40, y1: 40, x2: 240, y2: 80, table } as never);
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc, notes: '', comments: [comment], hf: { number: false } }] }, opts);
    const got = readPptx(bytes);
    const s = got.slides[0];
    expect(s.comments?.map((c) => c.text)).toEqual(['Check the yield']);
    expect(s.hf?.number).toBe(false);
    expect([...s.contents.shapes.values()].filter((x) => x.kind === 'table')).toHaveLength(1);
    expect(got.warnings).toContain('Part of slide 1 could not be read; what was read of it came in, but not its transition.');
  });

  it('places the tables read and numbers stereo groups apart when it fails in its tree', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    const doc = new Doc();
    doc.bulk(() => {
      // a picture of a drawing copied from elsewhere (its &1 is its own), and a structure of the slide's own with an &1
      const copied = new Doc();
      copied.bulk(() => alanine(copied, 100));
      const emf = withDrawing(itemsToEmf([], copied.bounds()!), writeCdxml(copied));
      doc.addShape({ kind: 'picture', src: dataUrl(emf, 'image/x-emf'), x1: 80, y1: 100, x2: 140, y2: 140 });
      alanine(doc, 400);
      doc.addShape({ kind: 'table', x1: 40, y1: 300, x2: 240, y2: 340, table } as never);
      doc.addCaption({ x: 600, y: 400, runs: [{ text: 'Faulty text' }], justify: 'left' });
    });
    const picOpts: PptxOptions = { async picture(x) { const box = x.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; }, async svgToPng() { return PNG; } };
    const got = readFaulty(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] }, picOpts));
    expect(got.warnings.some((w) => w.startsWith('Part of slide 1 could not be read'))).toBe(true);
    const s = got.slides[0];
    expect([...s.contents.shapes.values()].filter((x) => x.kind === 'table')).toHaveLength(1);
    const groups = [...s.contents.atoms.values()].filter((a) => a.enhStereo).map((a) => a.enhStereo!.group).sort();
    expect(groups).toEqual([1, 2]);
  });
});

describe('PowerPoint reader ▸ a slide that fails part way, its media, highlight animations and own items', () => {
  const wav = `data:audio/wav;base64,${btoa('RIFF\u0024\u0000\u0000\u0000WAVEfmt ')}`;
  const picOpts: PptxOptions = { async picture(x) { const box = x.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; }, async svgToPng() { return PNG; } };
  /** A slide with a sound muted at half volume, and a structure whose highlighted atom appears on a click. */
  const bytesOf = async (text: string) => {
    const d = Deck.blank(new Doc());
    const doc = new Doc();
    doc.bulk(() => {
      alanine(doc, 400);
      const a = [...doc.atoms.values()][0];
      doc.updateAtom(a.id, { highlight: '#ffff00' });
      doc.addShape({ kind: 'picture', src: dataUrl(PNG, 'image/png'), x1: 80, y1: 300, x2: 120, y2: 340, video: { src: wav, audio: true, vol: 0.5, mute: true } } as never);
      doc.addCaption({ x: 600, y: 400, runs: [{ text }], justify: 'left' });
    });
    const id = [...doc.atoms.values()][0].id;
    const anims = [{ target: { kind: 'highlight' as const, id }, effect: 'appear' as const, start: 'click' as const, dur: 0, delay: 0 }];
    return writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc, notes: '', anims, ownItems: true }] }, picOpts);
  };
  const seen = (got: ReturnType<typeof readPptx>) => {
    const s = got.slides[0];
    const sound = s.contents.shapes.find((x) => x.video);
    return { sound: [sound?.video?.vol, sound?.video?.mute], anims: s.anims?.map((a) => a.target.kind), ownItems: s.ownItems };
  };

  it('come back as on a slide read whole', async () => {
    const whole = seen(readPptx(await bytesOf('Whole slide')));
    expect(whole).toEqual({ sound: [0.5, true], anims: ['highlight'], ownItems: true });
    const got = readPptx(await bytesOf('Faulty frame'));
    expect(got.warnings.some((w) => w.startsWith('Part of slide 1'))).toBe(true);
    expect(seen(got)).toEqual(whole);
  });

  it('are named in the note when they can\'t be read', async () => {
    mediaFault.on = true;
    try {
      const got = readPptx(await bytesOf('Faulty frame'));
      expect(got.warnings.find((w) => w.startsWith('Part of slide 1'))).toContain('video and sound settings');
      expect(seen(got).anims).toEqual(['highlight']);
    } finally { mediaFault.on = false; }
  });
});

describe('PowerPoint reader ▸ a shape whose saved tag is damaged', () => {
  it('opens without the damaged ring or pin, and the slide reads whole', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    const doc = new Doc();
    doc.bulk(() => { doc.addShape({ kind: 'geo', geo: 'rect', x1: 50, y1: 50, x2: 150, y2: 100, color: '#000000' } as never); });
    const files = unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] }, opts));
    let changed = 0;
    for (const name of Object.keys(files).filter((n) => n.startsWith('ppt/tags/'))) {
      const xml = new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml');
      for (const tag of Array.from(xml.getElementsByTagNameNS('*', 'tag'))) {
        if (tag.getAttribute('name') !== 'CHEMILLUSTRATOR_GEO') continue;
        const v = JSON.parse(tag.getAttribute('val')!);
        v.s.pin = { on: 'atom' };
        v.s.ring = 'not a list';
        tag.setAttribute('val', JSON.stringify(v));
        changed++;
      }
      files[name] = strToU8(new XMLSerializer().serializeToString(xml));
    }
    expect(changed).toBe(1);
    const got = readPptx(zipSync(files));
    const sh = [...got.slides[0].contents.shapes.values()].find((x) => x.kind === 'geo')!;
    expect(sh.pin).toBeUndefined();
    expect(sh.ring).toBeUndefined();
    expect(got.warnings.filter((w) => w.startsWith('Part of slide'))).toEqual([]);
  });
});
