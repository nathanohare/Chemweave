// @vitest-environment jsdom
//
// Edits made in PowerPoint, or here, that a save used to lose (coordinators #231): bold or italic
// words added to speaker notes PowerPoint had formatted; a PowerPoint text box moved here when its
// frame is written in another form (attributes in another order, a length in inches, as
// ECMA-376's Strict schema allows for ST_Coordinate, Part 1, 20.1.10.16); an elbow connector moved in PowerPoint; text
// realigned in a shape in PowerPoint; a table row made taller in PowerPoint; a table's name and
// Show/Hide from the Selection Pane. Decks are built here in code and changed as PowerPoint would
// write them (simulated, not made in PowerPoint).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Arrow, type Contents } from '../src/model';
import { arrowPoints } from '../src/objects';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxSlide } from '../src/io/pptx-read';
import type { NotesLook } from '../src/deck/notes-look';
import { canonicalXfrm } from '../src/io/pptx-keep';
import { listInfo } from '../src/text/paragraphs';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const ELBOW: Omit<Arrow, 'id'> = { tail: { x: 50, y: 300 }, head: { x: 200, y: 360 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, elbow: true };
const S = 'ppt/slides/slide1.xml';

async function save(doc: Doc, more: Partial<{ notes: string; notesKept: PptxSlide['notesKept']; notesLook: NotesLook }> = {}): Promise<Uint8Array> {
  const deck = Deck.design(new Doc(), { w: 720, h: 405 });
  return writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '', ...more }] }, opts);
}

function edited(bytes: Uint8Array, edit: (parts: Record<string, string>) => void): Uint8Array {
  const files = unzipSync(bytes);
  const text: Record<string, string> = {};
  for (const [n, b] of Object.entries(files)) if (/\.(xml|rels)$/.test(n)) text[n] = strFromU8(b);
  edit(text);
  for (const [n, t] of Object.entries(text)) files[n] = strToU8(t);
  return zipSync(files);
}

const docOf = (c: Contents) => { const d = new Doc(); d.restoreContents(c); return d; };

/** The slide's first element (p:sp, p:cxnSp, p:graphicFrame) whose name starts with `name`, changed by `fix`. */
function onElement(parts: Record<string, string>, name: string, fix: (el: string) => string): void {
  const xml = parts[S];
  const at = xml.indexOf(` name="${name}`);
  expect(at, name).toBeGreaterThan(-1);
  const start = Math.max(...['<p:sp>', '<p:cxnSp>', '<p:graphicFrame>'].map((t) => xml.lastIndexOf(t, at)));
  const tag = /^<p:(\w+)>/.exec(xml.slice(start))![1];
  const close = `</p:${tag}>`;
  const end = xml.indexOf(close, at) + close.length;
  const el = xml.slice(start, end);
  parts[S] = xml.slice(0, start) + fix(el) + xml.slice(end);
}

describe('speaker notes PowerPoint formatted', () => {
  it('keep bold words added here', async () => {
    // notes PowerPoint colored, so their text body is kept to be written back as it was
    const first = edited(await save(new Doc(), { notes: 'Say this' }), (parts) => {
      const k = Object.keys(parts).find((n) => /notesSlides\/notesSlide\d+\.xml$/.test(n))!;
      expect(parts[k]).toContain('<a:t>Say this</a:t>');
      parts[k] = parts[k].replace(/<a:rPr ([^>]*?)\/><a:t>Say this/, '<a:rPr $1><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>Say this');
    });
    const read = readPptx(first).slides[0];
    expect(read.notesKept?.xml).toContain('C00000');
    // "Say" made bold in the Notes pane, the words the same
    const look: NotesLook = { text: 'Say this', runs: [{ text: 'Say', bold: true }, { text: ' this' }] };
    const again = await save(docOf(read.contents), { notes: read.notes, notesKept: read.notesKept, notesLook: look });
    const back = readPptx(again).slides[0];
    expect(back.notes).toBe('Say this');
    expect(back.notesLook?.runs).toEqual(look.runs);
  });

  it('are written back as PowerPoint had them while unchanged', async () => {
    const first = edited(await save(new Doc(), { notes: 'Say this' }), (parts) => {
      const k = Object.keys(parts).find((n) => /notesSlides\/notesSlide\d+\.xml$/.test(n))!;
      parts[k] = parts[k].replace(/<a:rPr ([^>]*?)\/><a:t>Say this/, '<a:rPr $1><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>Say this');
    });
    const read = readPptx(first).slides[0];
    const again = await save(docOf(read.contents), { notes: read.notes, notesKept: read.notesKept, notesLook: read.notesLook });
    const k = Object.keys(unzipSync(again)).find((n) => /notesSlides\/notesSlide\d+\.xml$/.test(n))!;
    expect(strFromU8(unzipSync(again)[k])).toContain('C00000');
  });
});

describe('a PowerPoint text box whose frame is written another way', () => {
  for (const [what, off] of [['attributes in another order', '<a:off y="508000" x="635000"/>'], ['a length in inches', '<a:off x="0.6944in" y="40pt"/>']] as const) {
    it(`moves when it is moved here (${what})`, async () => {
      const d = new Doc();
      d.bulk(() => { d.addCaption({ x: 50, y: 40, justify: 'left', runs: [{ text: 'Moved words' }], wrap: 200 }); });
      // PowerPoint's own text box (no tag of ours), its frame at 50 pt, 40 pt written as `off`
      const file = edited(await save(d), (parts) => {
        onElement(parts, 'TextBox ', (sp) => sp.replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, '').replace(/<a:off x="-?\d+" y="-?\d+"\/>/, off));
      });
      const read = readPptx(file).slides[0].contents;
      const c = read.captions[0];
      expect(c.pbox).toBeTruthy();
      expect(c.x).toBeCloseTo(50, 0);
      const doc = docOf(read);
      doc.edit('Move', () => doc.updateCaption(c.id, { x: c.x + 100, y: c.y + 50 }));
      const back = readPptx(await save(doc)).slides[0].contents.captions[0];
      expect(back.x).toBeCloseTo(c.x + 100, 1);
      expect(back.y).toBeCloseTo(c.y + 50, 1);
    });
  }
});

describe('an elbow connector moved in PowerPoint', () => {
  it('comes back where PowerPoint has it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW }); });
    // moved 100 pt right and 20 pt down (1 pt = 12,700 EMU)
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Elbow Connector ', (el) => el.replace(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/, (_, x: string, y: string) => `<a:off x="${Number(x) + 1270000}" y="${Number(y) + 254000}"/>`));
    });
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.elbow).toBe(true);
    expect(r.tail.x).toBeCloseTo(150, 1);
    expect(r.tail.y).toBeCloseTo(320, 1);
    expect(r.head.x).toBeCloseTo(300, 1);
    expect(r.head.y).toBeCloseTo(380, 1);
  });

  it('comes back flipped when an end was dragged past the other in PowerPoint', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW }); });
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Elbow Connector ', (el) => el.replace('<a:xfrm>', '<a:xfrm flipH="1">'));
    });
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.tail.x).toBeCloseTo(200, 1);
    expect(r.tail.y).toBeCloseTo(300, 1);
    expect(r.head.x).toBeCloseTo(50, 1);
    expect(r.head.y).toBeCloseTo(360, 1);
  });

  it('comes back turned when it was rotated right in PowerPoint', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW }); });
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Elbow Connector ', (el) => el.replace('<a:xfrm>', '<a:xfrm rot="5400000">'));
    });
    // turned a quarter clockwise about the frame's middle (125, 330)
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.tail.x).toBeCloseTo(155, 1);
    expect(r.tail.y).toBeCloseTo(255, 1);
    expect(r.head.x).toBeCloseTo(95, 1);
    expect(r.head.y).toBeCloseTo(405, 1);
  });

  it('stays put when PowerPoint did not move it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW }); });
    const r = readPptx(await save(d)).slides[0].contents.arrows[0];
    expect(r.tail).toEqual(ELBOW.tail);
    expect(r.head).toEqual(ELBOW.head);
  });
});

describe('a straight or curved connector turned in PowerPoint (#968)', () => {
  // (a line drawn in PowerPoint, written back as a connector)
  const STRAIGHT: Omit<Arrow, 'id'> = { ...ELBOW, elbow: false, ppt: true, tail: { x: 100, y: 200 }, head: { x: 300, y: 260 } };

  it('comes back turned about its box\'s middle (straight)', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...STRAIGHT }); });
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Straight Arrow Connector ', (el) => el.replace('<a:xfrm>', '<a:xfrm rot="5400000">'));
    });
    // a quarter turn clockwise (y down) about the box's middle (200, 230), ECMA-376 Part 1, 20.1.7.6:
    // (100, 200) is (-100, -30) from it and goes to (30, -100); (300, 260) is (100, 30) and goes to (-30, 100)
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.tail.x).toBeCloseTo(230, 1);
    expect(r.tail.y).toBeCloseTo(130, 1);
    expect(r.head.x).toBeCloseTo(170, 1);
    expect(r.head.y).toBeCloseTo(330, 1);
  });

  it('comes back turned about its box\'s middle (curved)', async () => {
    const d = new Doc();
    // (a curve is written as a connector when an end is stuck to a shape: its other end is the one to follow)
    d.bulk(() => {
      const box = d.addShape({ kind: 'geo', geo: 'rect', x1: 40, y1: 180, x2: 100, y2: 220 });
      d.addArrow({ ...STRAIGHT, ppt: false, sweep: 60, from: { shape: box.id, port: 1 } });
    });
    const unturned = readPptx(await save(d)).slides[0].contents.arrows[0];
    let mid = { x: 0, y: 0 };
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Curved Arrow ', (el) => {
        const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(el)!;
        mid = { x: (Number(off[1]) + Number(off[3]) / 2) / 12700, y: (Number(off[2]) + Number(off[4]) / 2) / 12700 };
        return el.replace('<a:xfrm>', '<a:xfrm rot="10800000">');
      });
    });
    // a half turn about the box's middle takes each end to the far side of it
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.head.x).toBeCloseTo(2 * mid.x - unturned.head.x, 1);
    expect(r.head.y).toBeCloseTo(2 * mid.y - unturned.head.y, 1);
  });
});

describe('a curved connector flipped or turned a quarter in PowerPoint (#968)', () => {
  const STRAIGHT: Omit<Arrow, 'id'> = { ...ELBOW, elbow: false, ppt: true, tail: { x: 100, y: 200 }, head: { x: 300, y: 260 } };
  /** A curved connector stuck to a box, saved; then saved again with its xfrm changed by `xfrm`, and both read back with its box's middle. */
  const curve = async (xfrm: string) => {
    const d = new Doc();
    d.bulk(() => {
      const box = d.addShape({ kind: 'geo', geo: 'rect', x1: 40, y1: 180, x2: 100, y2: 220 });
      d.addArrow({ ...STRAIGHT, ppt: false, sweep: 60, from: { shape: box.id, port: 1 } });
    });
    const before = readPptx(await save(d)).slides[0].contents.arrows[0];
    let mid = { x: 0, y: 0 };
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Curved Arrow ', (el) => {
        const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(el)!;
        mid = { x: (Number(off[1]) + Number(off[3]) / 2) / 12700, y: (Number(off[2]) + Number(off[4]) / 2) / 12700 };
        return el.replace('<a:xfrm>', `<a:xfrm ${xfrm}>`);
      });
    });
    return { before, after: readPptx(file).slides[0].contents.arrows[0], mid };
  };
  /** Which side of the line from its tail to its head the curve bulges to (+1 or -1), from the point halfway along it as drawn. */
  const side = (a: Omit<Arrow, 'id'>) => {
    const m = arrowPoints(a as Arrow, 32)[16];
    return Math.sign((a.head.x - a.tail.x) * (m.y - a.tail.y) - (a.head.y - a.tail.y) * (m.x - a.tail.x));
  };

  it('flipped upside down, its free end is mirrored in its box and it bulges to the other side', async () => {
    const { before, after, mid } = await curve('flipV="1"');
    // a vertical flip mirrors every point about the box's middle line (ECMA-376 Part 1, 20.1.7.6
    // xfrm), and a mirror image turns left into right as it goes from tail to head (its tail stays
    // stuck to the box it was stuck to)
    expect(after.head.x).toBeCloseTo(before.head.x, 1);
    expect(after.head.y).toBeCloseTo(2 * mid.y - before.head.y, 1);
    expect(side(before)).not.toBe(0);
    expect(side(after)).toBe(-side(before));
  });

  it('flipped both ways (a half turn), it bulges to the same side as before', async () => {
    const { before, after } = await curve('flipH="1" flipV="1"');
    expect(side(after)).toBe(side(before));
  });

  it('turned a quarter, its free end turns about its box\'s middle and it bulges to the same side', async () => {
    const { before, after, mid } = await curve('rot="5400000"');
    // a quarter turn clockwise (y down) about the box's middle: (dx, dy) from it goes to (-dy, dx)
    expect(after.head.x).toBeCloseTo(mid.x - (before.head.y - mid.y), 1);
    expect(after.head.y).toBeCloseTo(mid.y + (before.head.x - mid.x), 1);
    expect(side(after)).toBe(side(before));
  });
});

describe('text realigned in a shape in PowerPoint', () => {
  it('is aligned as PowerPoint has it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'geo', geo: 'rect', x1: 300, y1: 100, x2: 400, y2: 160, text: { runs: [{ text: 'Inside' }] } }); });
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Rectangle ', (sp) => sp.replace('algn="ctr"', 'algn="r"').replace('anchor="ctr"', 'anchor="b"'));
    });
    const sh = readPptx(file).slides[0].contents.shapes[0];
    expect(sh.text?.runs.map((r) => r.text).join('')).toBe('Inside');
    expect(sh.textAlign).toBe('right');
    expect(sh.textValign).toBe('bottom');
  });
});

describe('a table changed in PowerPoint', () => {
  const table = () => {
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'table', x1: 400, y1: 250, x2: 600, y2: 320, name: 'Yields', hidden: true, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }], [{ runs: [{ text: 'c' }] }, { runs: [{ text: 'd' }] }]], head: 0, lines: 'grid' } });
    });
    return d;
  };

  it('keeps its name and stays hidden', async () => {
    const sh = readPptx(await save(table())).slides[0].contents.shapes.find((s) => s.kind === 'table')!;
    expect(sh.name).toBe('Yields');
    expect(sh.hidden).toBe(true);
  });

  it('keeps a row made taller there', async () => {
    // the first row 60 pt tall (762,000 EMU)
    const file = edited(await save(table()), (parts) => {
      onElement(parts, 'Yields', (el) => el.replace(/<a:tr h="\d+">/, '<a:tr h="762000">'));
    });
    const t = readPptx(file).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rowH?.[0]?.h).toBeCloseTo(60, 1);
    expect(t.rowH?.[1] ?? null).toBeNull();
  });

  it('made in PowerPoint has rows at least as tall as PowerPoint has them', async () => {
    // PowerPoint's own table (no tag of ours), its first row 60 pt tall
    const file = edited(await save(table()), (parts) => {
      onElement(parts, 'Yields', (el) => el.replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, '').replace(/<a:tr h="\d+">/, '<a:tr h="762000">'));
    });
    const t = readPptx(file).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rowH?.[0]?.h).toBeCloseTo(60, 1);
    expect(t.rowH?.[0]?.exact).toBeUndefined();
    expect(t.rowH?.[1]?.h).toBeGreaterThan(0);
  });

  it('hidden, has its title and notes saved hidden too', async () => {
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'table', x1: 400, y1: 250, x2: 600, y2: 320, hidden: true, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', title: [{ text: 'Table 1. Yields' }], notes: [{ text: 'a Isolated yield.' }] } } as never);
    });
    const xml = strFromU8(unzipSync(await save(d))['ppt/slides/slide1.xml']);
    const shapeWith = (words: string) => { const at = xml.indexOf(words); expect(at).toBeGreaterThan(-1); return xml.slice(xml.lastIndexOf('<p:sp>', at), at); };
    for (const words of ['Table 1. Yields', 'Isolated yield.']) expect(shapeWith(words)).toContain('hidden="1"');
  });

  it('has no row heights of its own when none was changed', async () => {
    const t = readPptx(await save(table())).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rowH).toBeUndefined();
  });
});

describe('a PowerPoint text box frame kept by an earlier version as the file had it', () => {
  it('is read in the one form the writer moves', () => {
    expect(canonicalXfrm('<a:xfrm flipH="true"><a:off y="508000" x="635000"/><a:ext cy="100" cx="200"/></a:xfrm>'))
      .toBe('<a:xfrm flipH="1"><a:off x="635000" y="508000"/><a:ext cx="200" cy="100"/></a:xfrm>');
    expect(canonicalXfrm('<d:xfrm><d:off x="1in" y="0"/><d:ext cx="12700" cy="12700"/></d:xfrm>'))
      .toBe('<a:xfrm><a:off x="914400" y="0"/><a:ext cx="12700" cy="12700"/></a:xfrm>');
  });
});

describe('a table row PowerPoint left alone', () => {
  const table = () => {
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'table', x1: 400, y1: 250, x2: 600, y2: 320, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }], [{ runs: [{ text: 'c' }] }, { runs: [{ text: 'd' }] }]], head: 0, lines: 'grid' } });
    });
    return d;
  };

  it('gets no height of its own from a height PowerPoint measured a little differently, or none', async () => {
    // PowerPoint's own measure of the same text, 1 pt taller; and a row with no height written
    const file = edited(await save(table()), (parts) => {
      onElement(parts, 'Table ', (el) => el.replace(/<a:tr h="(\d+)">/, (_, h: string) => `<a:tr h="${Number(h) + 12700}">`).replace(/(<\/a:tr>)<a:tr h="\d+">/, '$1<a:tr>'));
    });
    const t = readPptx(file).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rowH).toBeUndefined();
  });
});

describe('a numbered list PowerPoint starts again at 1', () => {
  it('starts again here too', async () => {
    const d = new Doc();
    d.bulk(() => d.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: 'one\ntwo\nthree\nfour' }], paras: [0, 1, 2, 3].map((i) => ({ list: 'number' as const, numType: 'arabicPeriod', ...(i === 0 ? { startAt: 5 } : {}) })) }));
    // PowerPoint's: Start at 5 on the first two items, Start at 1 on the last two (a word changed,
    // so the text is PowerPoint's to read)
    const file = edited(await save(d), (parts) => {
      let k = 0;
      parts[S] = parts[S].replace(/<a:buAutoNum type="arabicPeriod"(?: startAt="\d+")?\/>/g, () => `<a:buAutoNum type="arabicPeriod" startAt="${k++ < 2 ? 5 : 1}"/>`).replace('<a:t>one', '<a:t>One');
    });
    const paras = readPptx(file).slides[0].contents.captions[0].paras!;
    expect(paras.map((p) => p.startAt ?? null)).toEqual([5, null, 1, null]);
    expect(listInfo(paras).map((x) => x.n)).toEqual([5, 6, 1, 2]);
  });
});

describe('a Summary Zoom pasted from another presentation', () => {
  it('goes to the pasted copy of its last slide', () => {
    const a = Deck.blank(new Doc()); a.attach();
    for (let i = 0; i < 2; i++) a.addSlide('title-content');
    const first = a.slides[1].id, last = a.slides[2].id;
    a.go(0);
    a.host.edit('Zoom', () => { a.host.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 100, y2: 60, link: `#slide=${first}`, zoom: { summary: true, to: `#slide=${last}` } }); });
    const clip = a.copySlides([0, 1, 2]);
    const b = Deck.blank(new Doc()); b.attach();
    b.pasteSlides(clip, false, 0);
    const zoom = [...b.docOf(1).shapes.values()].find((s) => s.zoom)!;
    expect(zoom.link).toBe(`#slide=${b.slides[2].id}`);
    expect(zoom.zoom?.to).toBe(`#slide=${b.slides[3].id}`);
  });
});
