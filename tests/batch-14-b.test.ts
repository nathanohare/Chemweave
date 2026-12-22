// @vitest-environment jsdom
//
// Fixes from an outside review of the PowerPoint and export changes (coordinators #294): stacking
// order across a save, kept pictures that look alike, a tiny file's id list, an attachment taken
// out of a PDF, uncompressed data over the cap, a comment before the root of an SVG, and a
// molfile whose title starts like a GIF header. Every file here is built in the tests.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { boxOf } from '../src/objects';
import { stackItems, restack } from '../src/editor/stacking';
import type { Selection } from '../src/editor/arrange';
import { writePptx, TAG, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Package, PackageReader, NS, REL, bytesHash } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObject, OLE_REL, CHEMDRAW_PROG } from '../src/io/ole-object';
import { drawingInSvg as drawingInSvgKept } from '../src/io/ole-kept';
import { writeCdxml } from '../src/io/cdxml-write';
import { writePdf } from '../src/io/pdf';
import { readPasteEvent } from '../src/io/clipboard';
import { pictureMime } from '../src/render/images';
import { PDF_FILE_NAME, PNG_KEYWORD, drawingInPdf, drawingInPng, isPictureFile, svgWithDrawing } from '../src/io/picture-drawing';
import { rgbaToPng } from '../src/render/emf-read';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const enc = (t: string) => new TextEncoder().encode(t);

/** Ethanol as our own CDXML (the structure is textbook chemistry). */
function ethanol(): string {
  const doc = new Doc();
  doc.bulk(() => {
    const c1 = doc.addAtom(100, 100), c2 = doc.addAtom(112.5, 92.8), o = doc.addAtom(125, 100, 8);
    doc.addBond(c1.id, c2.id);
    doc.addBond(c2.id, o.id);
  });
  return writeCdxml(doc, { name: 'Picture.cdxml', own: true });
}

const sel = (s: Partial<Selection>): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...s });

// ---------------------------------------------------------------- P1

const picOpts: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const b = boxOf(pts);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" data-n="${pts.length}"/>`, png: PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
  },
  async svgToPng() { return PNG; },
};

describe('a slide keeps the front-to-back order of overlapping pictures and structures when saved and opened again (coordinators #294)', () => {
  const src = 'data:image/png;base64,' + btoa(String.fromCharCode(...PNG));
  const names = (d: Doc) => stackItems(d).filter((it) => it.kind === 'structure' || it.kind === 'shape').map((it) => (it.kind === 'structure' ? 'S' : `P${Math.round(d.shapes.get(it.ids[0])!.x1)}`));

  it('holds for every order of a structure and two pictures over it', async () => {
    const perms: number[][] = [];
    const all = (a: number[], r: number[] = []): void => { if (!a.length) perms.push(r); else a.forEach((x, i) => all(a.filter((_, j) => j !== i), [...r, x])); };
    all([0, 1, 2]);
    for (const perm of perms) {
      const host = new Doc();
      const deck = Deck.blank(host);
      deck.attach();
      deck.addSlide('title-only');
      host.edit('Draw', () => {
        const a = host.addAtom(300, 300), b = host.addAtom(300 + host.style.bondLength, 300);
        host.addBond(a.id, b.id);
        host.addShape({ kind: 'picture', x1: 290, y1: 280, x2: 345, y2: 322, src, px: { w: 40, h: 30 } } as never);
        host.addShape({ kind: 'picture', x1: 300, y1: 290, x2: 355, y2: 332, src, px: { w: 40, h: 30 } } as never);
      });
      const items = stackItems(host);
      host.edit('Order', () => {
        for (const k of perm) {
          const it = items[k];
          restack(host, sel(it.kind === 'structure' ? { atoms: new Set(it.ids) } : { shapes: new Set(it.ids) }), 'front');
        }
      });
      const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, picOpts);
      const back = new Doc();
      back.restoreContents(readPptx(bytes).slides[1].contents);
      expect(names(back), perm.join()).toEqual(names(host));
    }
  });
});

// ---------------------------------------------------------------- P2

describe('two structures that look alike do not share one kept picture (coordinators #294)', () => {
  it('keeps no picture for a drawing that was saved with two different pictures', async () => {
    let n = 0;
    const opts: PptxOptions = {
      async picture(doc) {
        const b = boxOf([...doc.atoms.values()]);
        // (a different picture each time, as two pictures of one structure drawn at different times would be)
        return { svg: `<svg xmlns="http://www.w3.org/2000/svg" data-copy="${++n}"/>`, png: new Uint8Array([...PNG, n]), box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
      },
      async svgToPng() { return PNG; },
    };
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('title-only');
    host.edit('Draw', () => {
      for (const x of [100, 500]) {
        const a = host.addAtom(x, 300), b = host.addAtom(x + host.style.bondLength, 300);
        host.addBond(a.id, b.id);
      }
    });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    // (one structure each side of the slide: two pictures, which differ)
    expect(n).toBe(2);
    expect(readPptx(bytes).picKept?.size ?? 0).toBe(0);
  });
});

describe('a structure repeated at another position keeps its kept picture (coordinators #294)', () => {
  it('keeps the picture of two copies whose SVG differs only by where they stand', async () => {
    const opts: PptxOptions = {
      async picture(doc) {
        const b = boxOf([...doc.atoms.values()]);
        // (an SVG that names its position, a PNG that does not: the same picture moved)
        return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x1} ${b.y1} 40 30"><g transform="translate(${b.x1} ${b.y1})"/></svg>`, png: PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
      },
      async svgToPng() { return PNG; },
    };
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('title-only');
    host.edit('Draw', () => {
      for (const x of [100, 500]) {
        const a = host.addAtom(x, 300), b = host.addAtom(x + host.style.bondLength, 300);
        host.addBond(a.id, b.id);
      }
    });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    expect(readPptx(bytes).picKept?.size).toBe(1);
  });
});

// ---------------------------------------------------------------- P3

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';

/** A one-slide deck of a few kilobytes: a ChemDraw object (propane) whose tag lists the ids it gives its things. */
function tinyDeck(idsTag: string, cdxmlTag = ''): Uint8Array {
  const propane = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 30 10"><page><fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b B="1" E="2"/><b B="2" E="3"/></fragment></page></CDXML>');
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Example"><a:themeElements><a:clrScheme name="Example"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Example"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="titleOnly" preserve="1"><p:cSld name="Title Only"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.add('ppt/media/image1.png', PNG);
  pkg.add('ppt/embeddings/oleObject1.bin', chemdrawObject(propane, CHEMDRAW_PROG));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const ole = pkg.relate(S, OLE_REL, '../embeddings/oleObject1.bin');
  const pic = pkg.relate(S, REL.image, '../media/image1.png');
  const val = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  pkg.add('ppt/tags/tag1.xml', `${H}<p:tagLst ${X}><p:tag name="${TAG.oleCdx}" val="${val(bytesHash(propane))}"/><p:tag name="${TAG.oleIds}" val="${val(idsTag)}"/>${cdxmlTag ? `<p:tag name="${TAG.cdxml}" val="${val(cdxmlTag)}"/>` : ''}</p:tagLst>`, ct('presentationml.tags'));
  const tag = pkg.relate(S, REL.tags, '../tags/tag1.xml');
  const E = 12700;
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}` +
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr/><p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
    `<p:oleObj name="CS ChemDraw Drawing" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
    `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>` +
    `</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

describe('a slide that fails part way does not keep its ChemDraw object to save back', () => {
  it('takes back the object kept, with the drawing read from it still there', () => {
    const bytes = tinyDeck('{}');
    expect(readPptx(bytes).oleKept?.size).toBe(1);
    // (the fault, as a mistake in the reader would make: its notes, read after everything on the slide)
    const real = PackageReader.prototype.relOfType;
    const spy = vi.spyOn(PackageReader.prototype, 'relOfType').mockImplementation(function (this: PackageReader, from, type) {
      if (type === REL.notesSlide) throw new TypeError('a fault in the reader');
      return real.call(this, from, type);
    });
    try {
      const got = readPptx(bytes);
      expect(got.warnings.some((w) => w.startsWith('Part of slide 1 could not be read'))).toBe(true);
      expect(got.oleKept?.size ?? 0).toBe(0);
      expect(got.slides[0].contents.atoms).toHaveLength(3);
    } finally { spy.mockRestore(); }
  });
});

describe('a tiny PowerPoint file cannot make the reader expand a huge list of ids (coordinators #294)', () => {
  it('does work in proportion to what the object holds, not to a number in its tag', () => {
    const hostile = tinyDeck('{"a":[[1,190000]],"b":[[1,5000]]}');
    expect(hostile.length).toBeLessThan(20_000);
    // (a fair tag for the same object, to see the test counts what it should)
    const fair = tinyDeck('{"a":[[1,3]],"b":[[4,5]]}');
    const count = (bytes: Uint8Array) => {
      const real = Array.prototype.push;
      let n = 0;
      Array.prototype.push = function (this: unknown[], ...xs: unknown[]) { n += xs.length; return real.apply(this, xs as never); };
      try { readPptx(bytes); } finally { Array.prototype.push = real; }
      return n;
    };
    const base = count(fair);
    expect(count(hostile)).toBeLessThan(base + 5000);
    // and it still reads: the object is a drawing of three atoms
    const got = readPptx(hostile);
    expect(got.slides[0].contents.atoms).toHaveLength(3);
  });
});

describe('drawing text kept in a PowerPoint file is held to the 32 MiB cap (coordinators #294)', () => {
  it('does not read a kept drawing over the cap, from a tag or from an SVG', () => {
    const big = '<CDXML>' + ' '.repeat(33 * 1024 * 1024) + '</CDXML>';
    // (the oversized text is not read as the drawing: the object comes in as its picture)
    const got = readPptx(tinyDeck('{}', big));
    expect(got.slides[0].contents.shapes).toHaveLength(1);
    const svg = enc(`<svg xmlns="http://www.w3.org/2000/svg"><metadata><ci:drawing xmlns:ci="urn:chem-illustrator:drawing" box="0 0 1 1">${big}</ci:drawing></metadata></svg>`);
    expect(drawingInSvgKept(svg)).toBeNull();
    expect(drawingInSvgKept(enc(`<svg xmlns="http://www.w3.org/2000/svg"><metadata><ci:drawing xmlns:ci="urn:chem-illustrator:drawing" box="0 0 1 1">&lt;CDXML&gt;&lt;/CDXML&gt;</ci:drawing></metadata></svg>`))?.cdxml).toBe('<CDXML></CDXML>');
  }, 15_000); // (up to 5.3 s on a slow Checks machine, near the 5 s default; kept at 15 s, as the limit is this test's only check that the work stays bounded)
});

// ---------------------------------------------------------------- E1

describe('a PDF does not bring back an attachment that a later save took out (coordinators #294)', () => {
  it('reads the drawing from a PDF as written, and nothing after the catalog was saved without it', async () => {
    const cdxml = ethanol();
    const page = { width: 200, height: 200, items: [] } as never;
    const pdf = await writePdf([page], { image: async () => null, attachments: [{ name: PDF_FILE_NAME, mime: 'application/xml', description: 'The drawing', data: enc(cdxml) }] });
    expect(drawingInPdf(pdf)).toBe(cdxml);
    const text = new TextDecoder('latin1').decode(pdf);
    const at = text.search(/\d+ 0 obj\s*<< \/Type \/Catalog/);
    const num = /^(\d+) 0 obj/.exec(text.slice(at))![1];
    const pages = /\/Pages (\d+) 0 R/.exec(text.slice(at))![1];
    // an incremental save that replaces the catalog with one naming no attached file
    const update = enc(`\n${num} 0 obj\n<< /Type /Catalog /Pages ${pages} 0 R >>\nendobj\ntrailer\n<< /Root ${num} 0 R >>\n%%EOF\n`);
    const saved = new Uint8Array(pdf.length + update.length);
    saved.set(pdf, 0);
    saved.set(update, pdf.length);
    expect(drawingInPdf(saved)).toBeNull();
    // with an empty name tree or an empty /AF in the newest catalog
    const later = (entries: string) => { const u = enc(`\n${num} 0 obj\n<< /Type /Catalog /Pages ${pages} 0 R ${entries} >>\nendobj\ntrailer\n<< /Root ${num} 0 R >>\n%%EOF\n`); const r = new Uint8Array(pdf.length + u.length); r.set(pdf, 0); r.set(u, pdf.length); return r; };
    expect(drawingInPdf(later('/Names << /EmbeddedFiles << /Names [] >> >> /AF []'))).toBeNull();
    // with more than 64 KiB after the last trailer, the newest catalog is still found
    const long = new Uint8Array(saved.length + 70_000 + 8);
    long.set(saved, 0);
    long.set(enc('%' + 'x'.repeat(70_000) + '\n%%EOF\n'), saved.length);
    expect(drawingInPdf(long)).toBeNull();
    expect(drawingInPdf(pdf)).toBe(cdxml);
  });
});

// ---------------------------------------------------------------- E2

describe('data kept uncompressed is held to the same size cap as packed data (coordinators #294)', () => {
  const big = '<CDXML>' + ' '.repeat(33 * 1024 * 1024) + '</CDXML>';

  it('does not give back a PNG text chunk over 32 MiB', () => {
    const small = '<CDXML></CDXML>';
    // an uncompressed iTXt chunk of ours (compression flag 0), first small, then too big
    const chunkOf = (text: string) => {
      const head = new Uint8Array([...enc(`${PNG_KEYWORD}\0\x00\x00\0\0`)]);
      const data = new Uint8Array(head.length + text.length);
      data.set(head, 0);
      data.set(enc(text), head.length);
      const chunk = new Uint8Array(12 + data.length);
      new DataView(chunk.buffer).setUint32(0, data.length);
      chunk.set(enc('iTXt'), 4);
      chunk.set(data, 8);
      return chunk;
    };
    // (the chunk's own CRC isn't checked when reading; a leading drawing of ours is dropped first)
    const plain = rgbaToPng(new Uint8Array(16).fill(200), 2, 2);
    const base = (c: Uint8Array) => { const iend = plain.length - 12; const r = new Uint8Array(plain.length + c.length); r.set(plain.subarray(0, iend), 0); r.set(c, iend); r.set(plain.subarray(iend), iend + c.length); return r; };
    expect(drawingInPng(base(chunkOf(small)))).toBe(small);
    expect(drawingInPng(base(chunkOf(big)))).toBeNull();
  });

  it('does not give back an uncompressed PDF attachment over 32 MiB', () => {
    const pdf = (body: string) => enc(`%PDF-1.7\n1 0 obj\n<< /Type /EmbeddedFile /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf('<CDXML></CDXML>'))).toBe('<CDXML></CDXML>');
    expect(drawingInPdf(pdf(big))).toBeNull();
  });
});

// ---------------------------------------------------------------- E3

describe('an SVG with a comment before its root is still read as a picture with a drawing (coordinators #294)', () => {
  const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', ethanol());

  it('pastes as a drawing with an XML declaration and a comment before the root', async () => {
    const paste = (text: string) => ({ clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : ''), files: [], types: ['text/plain'] } } as unknown as ClipboardEvent);
    expect((await readPasteEvent(paste(svg))).kind).toBe('drawing');
    expect((await readPasteEvent(paste(`<?xml version="1.0" encoding="UTF-8"?>\n<!-- exported by a tool -->\n${svg}`))).kind).toBe('drawing');
  });

  it('accepts a root with a namespace prefix', () => {
    const bytes = enc('<?xml version="1.0"?>\n<!-- note -->\n<svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="1" height="1"/>');
    expect(pictureMime('drawing', bytes)).toBe('image/svg+xml');
    expect(isPictureFile(bytes)).toBe(true);
  });

  it('is told as SVG by its first bytes after a long comment', () => {
    const bytes = enc(`<?xml version="1.0"?>\n<!-- ${'x'.repeat(5000)} -->\n${svg}`);
    expect(pictureMime('drawing', bytes)).toBe('image/svg+xml');
    expect(isPictureFile(bytes)).toBe(true);
  });
});

// ---------------------------------------------------------------- E4

describe('a molfile whose title starts with GIF8 is not taken for a GIF (coordinators #294)', () => {
  const molfile = (title: string) => enc(`${title}\n  Example 000000000000\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.2500    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  END\n`);

  it('opens as a drawing, not a picture', () => {
    expect(isPictureFile(molfile('GIF89a ethanol'))).toBe(false);
    expect(isPictureFile(molfile('GIF8 test'))).toBe(false);
    expect(pictureMime('a.mol', molfile('GIF8 test'))).not.toBe('image/gif');
  });

  it('does not take a molfile titled BMS-123 for a bitmap', () => {
    expect(pictureMime('a.mol', molfile('BMS-123'))).not.toBe('image/bmp');
    expect(isPictureFile(molfile('BMS-123'))).toBe(false);
  });

  it('still tells a real GIF', () => {
    const gif = new Uint8Array([...enc('GIF89a'), 1, 0, 1, 0, 0, 0, 0]);
    expect(isPictureFile(gif)).toBe(true);
    expect(pictureMime('a.gif', gif)).toBe('image/gif');
    expect(isPictureFile(new Uint8Array([...enc('GIF87a'), 1, 0, 1, 0, 0, 0, 0]))).toBe(true);
    // (the old check took any "GIF8")
    expect(isPictureFile(enc('GIF8 notes, not a picture'))).toBe(false);
  });
});

