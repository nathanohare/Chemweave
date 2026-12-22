// @vitest-environment jsdom
// PowerPoint round trips with files built here from DrawingML and PresentationML.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Arrow, type Caption } from '../src/model';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { syncCamera } from '../src/deck/canvas';
import { writePptx, TAG, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, placeChemdraw } from '../src/io/pptx-read';
import { mergeDrawing } from '../src/io/ole-kept';
import { embedFile, readEmbedded, fileInside, OLE_REL } from '../src/io/ole-object';
import { dataUrl, fromDataUrl } from '../src/render/images';
import { withDrawing } from '../src/render/emf';
import { pictureEmf, recordPicture } from '../src/render/picture';
import { writeCdxml } from '../src/io/cdxml-write';
import { NS, REL, emu } from '../src/io/ooxml';
import { makePin } from '../src/chem/pins';
import { frameNow } from '../src/io/pptx-keep';
import { readLegacyComments, writeSlideComments } from '../src/io/pptx-comments';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const src = dataUrl(PNG, 'image/png');
const opts: PptxOptions = {
  async picture(d) {
    const b = d.bounds();
    return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null;
  },
  async svgToPng() { return PNG; },
};
const slide = 'ppt/slides/slide1.xml';
const notes = 'ppt/notesSlides/notesSlide1.xml';
const rect = '<p:sp><p:nvSpPr><p:cNvPr id="50" name="Master artwork"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="12700" y="12700"/><a:ext cx="127000" cy="127000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>';
const pic = '<p:pic><p:nvPicPr><p:cNvPr id="51" name="Master picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId900"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm></p:spPr></p:pic>';
const arrow: Omit<Arrow, 'id'> = { tail: { x: 20, y: 30 }, head: { x: 70, y: 30 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 };
const edit = (files: Record<string, Uint8Array>, path: string, f: (x: string) => string) => { files[path] = strToU8(f(strFromU8(files[path]))); };
const relsPath = (path: string) => path.replace(/([^/]+)$/, '_rels/$1.rels');
async function saved(doc = new Doc(), extra: Partial<DeckData['slides'][number]> = {}, master = defaultMaster()) {
  return unzipSync(await writePptx({ master, size: WIDE, slides: [{ layout: 'blank', doc, notes: '', ...extra }] }, opts));
}
async function resave(files: Record<string, Uint8Array>) {
  const back = readPptx(zipSync(files));
  return unzipSync(await writePptx({ master: back.master, size: back.size, slides: back.slides.map((s) => {
    const doc = new Doc();
    doc.style = back.master.drawing;
    doc.restoreContents(s.contents);
    return { ...s, doc };
  }) }, opts));
}

describe('notes and handout artwork', () => {
  it('keeps pictures and shapes from both masters, including their relationships', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 50, y2: 40, src, px: { w: 40, h: 30 } }));
    const files = await saved(doc, {}, { ...defaultMaster(), notesHF: { header: '', footer: '', date: false, pageNumbers: true } });
    const media = Object.keys(files).find((p) => /^ppt\/media\/.*\.png$/.test(p))!;
    const paths = ['ppt/notesMasters/notesMaster1.xml', 'ppt/handoutMasters/handoutMaster1.xml'];
    for (const path of paths) {
      edit(files, path, (x) => x.replace('</p:spTree>', rect + pic + '</p:spTree>'));
      edit(files, relsPath(path), (x) => x.replace('</Relationships>', `<Relationship Id="rId900" Type="${REL.image}" Target="../media/${media.split('/').pop()}"/></Relationships>`));
    }
    const back = await resave(files);
    for (const path of paths) {
      expect(strFromU8(back[path])).toContain('name="Master artwork"');
      expect(strFromU8(back[path])).toContain('name="Master picture"');
      expect(strFromU8(back[relsPath(path)])).toContain(REL.image);
    }
    expect(readPptx(zipSync(back)).master.notesMasterShapes?.length).toBe(2);
    expect(readPptx(zipSync(back)).master.handoutMasterShapes?.length).toBe(2);
  });

  it('uses the same new shape ID in mutually exclusive notes-page branches', async () => {
    const files = await saved(new Doc(), { notes: 'Speaker notes' });
    edit(files, notes, (x) => x.replace('</p:spTree>', `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><mc:Choice Requires="a14">${rect}</mc:Choice><mc:Fallback>${rect}</mc:Fallback></mc:AlternateContent></p:spTree>`));
    const back = strFromU8((await resave(files))[notes]);
    const ids = [...back.matchAll(/id="(\d+)" name="Master artwork"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('and in those of a group', async () => {
    const files = await saved(new Doc(), { notes: 'Speaker notes' });
    edit(files, notes, (x) => x.replace('</p:spTree>', `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="49" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><mc:Choice Requires="a14">${rect}</mc:Choice><mc:Fallback>${rect}</mc:Fallback></mc:AlternateContent>${rect}</p:grpSp></p:spTree>`));
    const back = strFromU8((await resave(files))[notes]);
    const ids = [...back.matchAll(/id="(\d+)" name="Master artwork"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('is left out, and the file still opens, when a master can\'t be read', async () => {
    const files = await saved(new Doc(), {}, { ...defaultMaster(), notesHF: { header: '', footer: '', date: false, pageNumbers: true } });
    for (const path of ['ppt/notesMasters/notesMaster1.xml', 'ppt/handoutMasters/handoutMaster1.xml']) {
      const back = readPptx(zipSync({ ...files, [path]: strToU8('<p:notesMaster') }));
      expect(back.slides, path).toHaveLength(1);
      expect(back.warnings.join(' '), path).toContain('could not be read');
    }
  });

  it('still gives two notes-page shapes with one id in the file an id each', async () => {
    const files = await saved(new Doc(), { notes: 'Speaker notes' });
    edit(files, notes, (x) => x.replace('</p:spTree>', `${rect}${rect}</p:spTree>`));
    const back = strFromU8((await resave(files))[notes]);
    const ids = [...back.matchAll(/id="(\d+)" name="Master artwork"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });
});

/** A slide with a bond whose ends are highlighted in two colors, the yellow one animated. */
async function highlighted() {
  const doc = new Doc();
  let id = 0;
  doc.bulk(() => {
    const a = doc.addAtom(100, 100, 6, { highlight: '#ffff00' });
    const b = doc.addAtom(140, 100, 6, { highlight: '#ff0000' });
    doc.addBond(a.id, b.id);
    id = a.id;
  });
  return { files: await saved(doc, { anims: [{ target: { kind: 'highlight', id }, effect: 'appear', start: 'click', dur: 0, delay: 0 }] }) };
}
/** The color of the highlight the slide's animation is on, once read. */
function animated(files: Record<string, Uint8Array>) {
  const back = readPptx(zipSync(files)).slides[0];
  const target = back.anims?.find((a) => a.target.kind === 'highlight')?.target.id;
  return back.contents.atoms.find((a) => a.id === target)?.highlight;
}

describe('scaled and moved drawings', () => {
  it('scales the text and arrowheads of a ChemDraw object without bonds', () => {
    const doc = new Doc();
    doc.bulk(() => {
      doc.addCaption({ x: 20, y: 20, justify: 'left', runs: [{ text: 'Example', size: 12 }] });
      doc.addArrow(arrow);
    });
    const place = placeChemdraw(doc, '<CDXML BoundingBox="0 0 100 50"/>', { x1: 0, y1: 0, x2: 200, y2: 100 }, { w: 100, h: 50 }, doc.style);
    expect(place).not.toBeNull();
    expect([...doc.captions.values()][0].runs[0].size).toBe(24);
    expect([...doc.arrows.values()][0].headLength).toBe(12);
    expect(place!([...doc.arrows.values()][0].tail)).toEqual({ x: 40, y: 60 });
  });

  it('scales a picture carrying only text and an arrow', async () => {
    const doc = new Doc();
    doc.bulk(() => {
      doc.addCaption({ x: 20, y: 20, justify: 'left', runs: [{ text: 'Example', size: 12 }], piece: 1 });
      doc.addArrow({ ...arrow, sweep: 0.5, piece: 1 });
    });
    const files = await saved(doc);
    edit(files, slide, (x) => x.replace(/(<p:pic>[\s\S]*?<a:ext cx=")(\d+)" cy="(\d+)"/, (_m, a, w, h) => `${a}${2 * Number(w)}" cy="${2 * Number(h)}"`));
    const back = readPptx(zipSync(files)).slides[0].contents;
    expect(back.captions[0].runs[0].size).toBeCloseTo(24);
    expect(back.arrows[0].headLength).toBeCloseTo(12);
  });

  it('moves stored 3-D points along with 2-D atom positions', () => {
    const doc = new Doc(), target = new Doc();
    // Arbitrary drawing coordinates in points (no source needed: these are geometry inputs).
    doc.bulk(() => doc.addAtom(10, 20, 6, { xyz: [12, 24, 3] }));
    target.bulk(() => mergeDrawing(target, doc, (p) => ({ x: p.x + 80, y: p.y - 10 })));
    expect([...target.atoms.values()][0]).toMatchObject({ x: 90, y: 10, xyz: [92, 14, 3] });
  });

  it('retains the scaled length of a pin restored from the slide links', async () => {
    const doc = new Doc();
    doc.bulk(() => {
      const a = doc.addAtom(20, 30, 6, { piece: 1 }), b = doc.addAtom(50, 30, 6, { piece: 1 });
      doc.addBond(a.id, b.id);
      const pin = makePin(doc, 'atom', [a.id], { x: 20, y: 35 })!;
      // The pin was made before the bond was stretched, so its length is independent of the bond.
      pin.len = 15; pin.at.y = 1 / 3;
      doc.addArrow({ ...arrow, tail: { x: 20, y: 35 }, pin: { tail: pin }, sweep: 0.5, piece: 1 });
    });
    const files = await saved(doc);
    edit(files, slide, (x) => x.replace(/(<p:pic>[\s\S]*?<a:ext cx=")(\d+)" cy="(\d+)"/, (_m, a, w, h) => `${a}${2 * Number(w)}" cy="${2 * Number(h)}"`));
    const back = readPptx(zipSync(files)).slides[0].contents;
    expect(back.arrows[0].pin?.tail?.len).toBeCloseTo(30);
    expect(back.arrows[0].pin?.tail?.was.x).toBeCloseTo(back.arrows[0].tail.x);
    expect(back.arrows[0].pin?.tail?.was.y).toBeCloseTo(back.arrows[0].tail.y);
  });

  // (over the picture's middle the two atoms change places, so the nearest highlighted atom to the old spot is the wrong one)
  it.each([['turned half round', ' rot="10800000"'], ['flipped', ' flipH="1"'], ['turned and flipped', ' rot="10800000" flipV="1"']])('assigns an animated highlight to the same atom when the picture is %s', async (_what, attrs) => {
    const { files } = await highlighted();
    edit(files, slide, (x) => x.replace(/(<p:pic><p:nvPicPr><p:cNvPr[^>]*name="Structure[^"]*"[\s\S]*?<a:xfrm)/, `$1${attrs}`));
    expect(animated(files)).toBe('#ffff00');
  });

  it('assigns an animated highlight to the same atom in a group flipped in PowerPoint', async () => {
    const { files } = await highlighted();
    edit(files, slide, (x) => x.replace(/(<\/p:grpSpPr>)((?:<p:pic>[\s\S]*?<\/p:pic>)+)/, (_m, head: string, pics: string) =>
      `${head}<p:grpSp><p:nvGrpSpPr><p:cNvPr id="999" name="Group 998"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1"><a:off x="${emu(80)}" y="${emu(80)}"/><a:ext cx="${emu(80)}" cy="${emu(40)}"/><a:chOff x="${emu(80)}" y="${emu(80)}"/><a:chExt cx="${emu(80)}" cy="${emu(40)}"/></a:xfrm></p:grpSpPr>${pics}</p:grpSp>`));
    expect(animated(files)).toBe('#ffff00');
  });
});

describe('canvas keyframes', () => {
  async function canvasFiles() {
    const doc = new Doc();
    const keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: WIDE.w, y: 0, zoom: 1 }];
    return saved(doc, { canvas: { keys }, anims: syncCamera([], keys), notes: 'Notes' });
  }

  it('offers to keep separate slides if a later keyframe has notes-page objects', async () => {
    const files = await canvasFiles();
    expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
    edit(files, notes, (x) => x.replace('</p:spTree>', rect + '</p:spTree>'));
    edit(files, relsPath('ppt/slides/slide2.xml'), (x) => x.replace('</Relationships>', `<Relationship Id="rId900" Type="${REL.notesSlide}" Target="../notesSlides/notesSlide1.xml"/></Relationships>`));
    const back = readPptx(zipSync(files), { edited: 'slides' });
    expect(back.canvasEdited).toBe(1);
    expect(back.slides).toHaveLength(2);
    expect(back.slides[1].notesKept?.shapes?.[0].xml).toContain('Master artwork');
  });

  describe('a background picture cropped in PowerPoint', () => {
    const bg = { kind: 'picture' as const, src, px: { w: 40, h: 30 }, fit: 'stretch' as const, crop: { l: 0.1, t: 0, r: 0, b: 0 } };
    const cropped = async () => {
      const keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: WIDE.w, y: 0, zoom: 1 }];
      return saved(new Doc(), { canvas: { keys }, anims: syncCamera([], keys), background: bg });
    };
    it('counts as a change to the slide', async () => {
      const files = await cropped();
      expect(strFromU8(files[slide])).toContain('<a:srcRect l="10000"');
      expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
      edit(files, slide, (x) => x.replace('<a:srcRect l="10000"', '<a:srcRect l="30000"'));
      expect(readPptx(zipSync(files), { edited: 'slides' }).canvasEdited).toBe(1);
    });
    it('and a file saved before crops were told still opens as it was saved', async () => {
      const files = await cropped();
      // (the print an earlier version saved: the same settings, with no crop told)
      const { slideSettingsPrint } = await import('../src/io/pptx-background');
      const { bytesHash } = await import('../src/io/ooxml');
      const { readTransition } = await import('../src/deck/animation');
      let n = 0;
      for (const k of [0, 1]) {
        const x = new DOMParser().parseFromString(strFromU8(files[`ppt/slides/slide${k + 1}.xml`]), 'application/xml').documentElement;
        const old = slideSettingsPrint(x, (s) => readTransition(s, () => undefined), () => bytesHash(PNG), undefined, true);
        expect(old).not.toMatch(/^v2/);
        for (const p of Object.keys(files)) {
          if (p.startsWith('ppt/tags/') && strFromU8(files[p]).includes(`&quot;index&quot;:${k}`)) edit(files, p, (s) => s.replace(/(&quot;look&quot;:&quot;)v2\.[0-9a-f]+/, (_m, a: string) => { n++; return a + old; }));
        }
      }
      expect(n).toBe(2);
      expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
    });
  });

});

describe('embedded objects', () => {
  it('preserves an embedded file after its preview is lost', async () => {
    const embed = embedFile('Example.txt', strToU8('Example'));
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 80, y2: 50, src, px: { w: 40, h: 30 }, embed }));
    const files = await saved(doc);
    for (const p of Object.keys(files)) if (p.startsWith('ppt/media/')) delete files[p];
    const back = readPptx(zipSync(files));
    expect(back.slides[0].contents.shapes[0].embed).toEqual(embed);
    const again = readPptx(zipSync(await resave(files)));
    expect(again.slides[0].contents.shapes[0].embed).toEqual(embed);
  });

  it('identifies a Package with no program ID from its compound file', () => {
    const bytes = strToU8('Example');
    const saved = embedFile('Example.txt', bytes);
    const read = readEmbedded('', fromDataUrl(saved.data).bytes, 'embeddings/ole1.bin', OLE_REL, false);
    expect(read.prog).toBe('Package');
    expect(read.name).toBe('Example.txt');
    const inside = fileInside(read)!;
    expect([inside.name, [...inside.bytes]]).toEqual(['Example.txt', [...bytes]]);
  });
});

describe('slide objects changed in PowerPoint', () => {
  it('keeps unframed vertical text reading in the same direction in a flipped group', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addCaption({ x: 100, y: 100, justify: 'left', runs: [{ text: 'Vertical' }], rot: 90, dir: 'vert', pbox: '{}' }));
    const files = await saved(doc);
    edit(files, slide, (x) => x.replace(/<p:sp>[\s\S]*?<\/p:sp>/, (shape) =>
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="999" name="Group 999"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1"><a:off x="0" y="0"/><a:ext cx="12700000" cy="12700000"/><a:chOff x="0" y="0"/><a:chExt cx="12700000" cy="12700000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`));
    const back = readPptx(zipSync(files)).slides[0].contents;
    expect(back.captions[0].rot).toBeCloseTo(90);
  });

  it('keeps the titles and footnotes of duplicated tables with retained tags', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 200, y2: 200, table: { cols: [100], rows: [[{ runs: [{ text: 'Data' }] }]], title: [{ text: 'Title' }], notes: [{ text: 'Footnote' }], head: 0, lines: 'grid' } }));
    const files = await saved(doc);
    edit(files, slide, (x) => {
      const body = x.match(/<p:spTree>[\s\S]*?<\/p:grpSpPr>((?:[\s\S])*?)<\/p:spTree>/)![1];
      const copy = body.replace(/(<p:cNvPr id=")(\d+)"/g, (_m, a, id) => `${a}${100 + Number(id)}"`)
        .replace(/(<a:off x=")(-?\d+)"/g, (_m, a, x) => `${a}${Number(x) + emu(300)}"`)
        .replace('>Title<', '>Second title<').replace('>Footnote<', '>Second footnote<');
      return x.replace('</p:spTree>', copy + '</p:spTree>');
    });
    const tables = readPptx(zipSync(files)).slides[0].contents.shapes.filter((s) => s.table).sort((a, b) => a.x1 - b.x1);
    expect(tables.map((s) => s.table!.title?.map((r) => r.text).join(''))).toEqual(['Title', 'Second title']);
    expect(tables.map((s) => s.table!.notes?.map((r) => r.text).join(''))).toEqual(['Footnote', 'Second footnote']);
    // (the first table's own title deleted: the copy keeps its title, and the first has none)
    edit(files, slide, (x) => x.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*>Title<[\s\S]*?<\/p:sp>/, ''));
    const after = readPptx(zipSync(files)).slides[0].contents.shapes.filter((s) => s.table).sort((a, b) => a.x1 - b.x1);
    expect(after.map((s) => s.table!.title?.map((r) => r.text).join(''))).toEqual([undefined, 'Second title']);
  });

  it('keeps a second title box of one table as text', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 200, y2: 200, table: { cols: [100], rows: [[{ runs: [{ text: 'Data' }] }]], title: [{ text: 'Title' }], head: 0, lines: 'grid' } }));
    const files = await saved(doc);
    edit(files, slide, (x) => {
      const box = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*>Title<[\s\S]*?<\/p:sp>/.exec(x)![0];
      return x.replace('</p:spTree>', `${box.replace(/(<p:cNvPr id=")\d+/, '$1900').replace(/(<a:off x="\d+" y=")(\d+)/, (_m, a: string, y: string) => a + (Number(y) + emu(200))).replace('>Title<', '>Copied<')}</p:spTree>`);
    });
    const back = readPptx(zipSync(files)).slides[0].contents;
    expect(back.shapes.find((s) => s.table)!.table!.title?.map((r) => r.text).join('')).toBe('Title');
    expect(back.captions.map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['Copied']);
  });
});

describe('a picture of a drawing with no bonds pasted into PowerPoint', () => {
  it('opens at the size it was copied at', async () => {
    const copied = new Doc();
    copied.bulk(() => { copied.addCaption({ x: 30, y: 60, justify: 'left', runs: [{ text: 'Na', size: 10 }] }); copied.addArrow({ ...arrow, head: { x: 40, y: 30 } }); });
    const shown = recordPicture(copied)!;
    const { x1, y1, x2, y2 } = shown.box, doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'picture', src: dataUrl(withDrawing(pictureEmf(shown), writeCdxml(copied)), 'image/x-emf'), x1: 100, y1: 100, x2: 100 + x2 - x1, y2: 100 + y2 - y1 }));
    const c = readPptx(zipSync(await saved(doc))).slides[0].contents;
    expect(c.captions[0].runs[0].size ?? 10).toBeCloseTo(10, 2);
    expect(c.arrows[0].head.x - c.arrows[0].tail.x).toBeCloseTo(20, 1);
  });
});

describe('malformed and Strict settings', () => {
  it('opens and saves a deck whose saved master tag has settings of the wrong type', async () => {
    const files = await saved();
    const path = Object.keys(files).find((p) => p.startsWith('ppt/tags/') && strFromU8(files[p]).includes(TAG.master))!;
    const was = strFromU8(files[path]);
    for (const [key, value] of [['footer', 1], ['footer', null], ['titleSize', 'x'], ['dateFixed', 1], ['template', {}], ['layouts', [1]], ['phBoxes', 'x'], ['items', {}],
      ['notesHF', { header: 1, footer: 2 }], ['titleSlide', { background: 1 }], ['phBoxes', [{ x: 1, y: 1, w: 1, h: 1, kind: 5 }]],
      ['items', { atoms: [null], bonds: [], captions: [], arrows: [], shapes: [] }], ['items', { atoms: [1], bonds: [], captions: [null], arrows: [], shapes: ['x'] }],
      ['layouts', [{ id: 'a', name: 'b', boxes: [], pics: 1 }]], ['layouts', [{ id: 'a', name: 'b', boxes: [], items: { atoms: [1], bonds: [], captions: [], arrows: [], shapes: [] } }]]] as const) {
      const bad = `&quot;${key}&quot;:${JSON.stringify(value).replaceAll('"', '&quot;')}`;
      // (put last, where it takes the place of the one saved)
      const end = was.indexOf('}"', was.indexOf(`name="${TAG.master}" val="`));
      edit(files, path, () => `${was.slice(0, end)},${bad}${was.slice(end)}`);
      expect(strFromU8(files[path]), key).toContain(bad);
      const back = readPptx(zipSync(files));
      expect(back.master.footer, key).toBe('');
      expect(back.master.titleSize, key).toBe(defaultMaster().titleSize);
      expect(readPptx(zipSync(await resave(files))).slides, key).toHaveLength(1);
    }
  });

  it('keeps negative and universal-measure insets when fitting a text box', () => {
    const c: Caption = { id: 1, x: 10, y: 10, justify: 'left', runs: [{ text: 'New' }], pbox: JSON.stringify({
      xf: '<a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></a:xfrm>',
      bp: '<a:bodyPr lIns="-12700" rIns="-2pt" wrap="none"><a:spAutoFit/></a:bodyPr>',
      x: 10, y: 10, wrap: null, boxH: null, fit: null, dir: null, rot: null, t: 'Old',
    }) };
    expect(frameNow(c, emu, { w: 50, h: 20, top: 0 })?.xfrm).toContain(`cx="${emu(47)}"`);
  });

  it('names layouts in the warning for lost template objects', async () => {
    const files = await saved();
    const path = Object.keys(files).find((p) => p.startsWith('ppt/slideLayouts/') && p.endsWith('.xml'))!;
    // Treat the deck as a foreign template, and put a picture with no media relationship on a layout.
    edit(files, 'ppt/presentation.xml', (x) => x.replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, ''));
    edit(files, path, (x) => x.replace('</p:spTree>', pic + '</p:spTree>'));
    expect(readPptx(zipSync(files)).warnings.some((w) => w.includes('slide master or layouts'))).toBe(true);
  });

  it('keeps undated comments and replies undated', () => {
    const { slides } = writeSlideComments([[{ id: 1, x: 0, y: 0, author: 'Researcher', date: '', text: 'Example', replies: [{ author: 'Researcher', date: '', text: 'Reply' }] }]]);
    const doc = new DOMParser().parseFromString(slides[0]!, 'application/xml');
    expect([...doc.getElementsByTagNameNS(NS.p, 'cm')].every((cm) => !cm.hasAttribute('dt'))).toBe(true);
    const back = readLegacyComments(doc, new Map());
    expect(back[0].date).toBe('');
    expect(back[0].replies?.[0].date).toBe('');
  });
});
