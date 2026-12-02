// @vitest-environment jsdom
//
// Edits made in PowerPoint, or here, that a save used to lose (coordinators #231): bold or italic
// words added to speaker notes PowerPoint had formatted; a PowerPoint text box moved here when its
// frame is written in another form (attributes in another order, a length in inches, which
// ECMA-376 Part 1, 20.1.10.16 ST_Coordinate allows); an elbow connector moved in PowerPoint; text
// realigned in a shape in PowerPoint; a table row made taller in PowerPoint; a table's name and
// Show/Hide from the Selection Pane. Decks are built here in code and changed as PowerPoint would
// write them (simulated, not made in PowerPoint).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Arrow, type Contents } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxSlide } from '../src/io/pptx-read';
import type { NotesLook } from '../src/deck/notes-look';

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

/** The slide's element (p:sp, p:cxnSp, p:graphicFrame) named `name`, changed by `fix`. */
function onElement(parts: Record<string, string>, name: string, fix: (el: string) => string): void {
  const m = new RegExp(`<p:(sp|cxnSp|graphicFrame)><p:nv\\w+><p:cNvPr id="\\d+" name="${name}"[\\s\\S]*?</p:\\1>`).exec(parts[S]);
  expect(m, name).not.toBeNull();
  parts[S] = parts[S].replace(m![0], fix(m![0]));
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
        onElement(parts, 'TextBox \\d+', (sp) => sp.replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, '').replace(/<a:off x="-?\d+" y="-?\d+"\/>/, off));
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
      onElement(parts, 'Elbow Connector \\d+', (el) => el.replace(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/, (_, x: string, y: string) => `<a:off x="${Number(x) + 1270000}" y="${Number(y) + 254000}"/>`));
    });
    const r = readPptx(file).slides[0].contents.arrows[0];
    expect(r.elbow).toBe(true);
    expect(r.tail.x).toBeCloseTo(150, 1);
    expect(r.tail.y).toBeCloseTo(320, 1);
    expect(r.head.x).toBeCloseTo(300, 1);
    expect(r.head.y).toBeCloseTo(380, 1);
  });

  it('stays put when PowerPoint did not move it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW }); });
    const r = readPptx(await save(d)).slides[0].contents.arrows[0];
    expect(r.tail).toEqual(ELBOW.tail);
    expect(r.head).toEqual(ELBOW.head);
  });
});

describe('text realigned in a shape in PowerPoint', () => {
  it('is aligned as PowerPoint has it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'geo', geo: 'rect', x1: 300, y1: 100, x2: 400, y2: 160, text: { runs: [{ text: 'Inside' }] } }); });
    const file = edited(await save(d), (parts) => {
      onElement(parts, 'Rectangle \\d+', (sp) => sp.replace('algn="ctr"', 'algn="r"').replace('anchor="ctr"', 'anchor="b"'));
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

  it('has no row heights of its own when none was changed', async () => {
    const t = readPptx(await save(table())).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rowH).toBeUndefined();
  });
});
