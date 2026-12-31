// @vitest-environment jsdom
//
// Faults of the stability review (coordinators #2760): pictures lost from CDXML and CDX files, and small files that froze
// the window. Every drawing and file is made here; the time limits are many times what each takes.
import { describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { StereoPlacer } from '../src/chem/stereo';
import { bracketsAround } from '../src/objects';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { KEPT_PICTURE_TAG, readCdxml } from '../src/io/cdxml';
import { grayBoxNote, writeCdxml } from '../src/io/cdxml-write';
import { insertDrawing } from '../src/io/clipboard';
import { foundIn, foundInSlides } from '../src/library/structures';
import { Doc, type Shape } from '../src/model';
import { dataUrl, imageSize, fromDataUrl } from '../src/render/images';
import { dotCentres } from '../src/render/fills';

const seconds = (f: () => unknown): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };
const read = (xml: string): Doc => readCdxml(xml).doc;
const pictures = (d: Doc): Shape[] => [...d.shapes.values()].filter((s) => s.kind === 'picture');

describe('a picture ChemDraw files can not hold', () => {
  const TIFF = dataUrl(Uint8Array.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, ...Array.from({ length: 60 }, (_, i) => i)]), 'image/tiff');
  const SVG = dataUrl(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>'), 'image/svg+xml');
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const raster = () => null;
  const withPicture = (src: string, more: Partial<Shape> = {}): Doc => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'picture', x1: 10, y1: 20, x2: 110, y2: 80, src, px: { w: 100, h: 60 }, ...more }); });
    return d;
  };
  it.each([['TIFF', TIFF], ['SVG still loading', SVG]])('is kept in the file: %s', (_n, src) => {
    const notes: string[] = [], xml = writeCdxml(withPicture(src, { alt: 'A gel', crop: { l: 0.1, t: 0, r: 0, b: 0 } }), { raster, notes });
    expect(notes).toEqual([grayBoxNote(1)]);
    for (const back of [read(xml), read(cdxToCdxml(cdxmlToCdx(writeCdxml(withPicture(src, { alt: 'A gel', crop: { l: 0.1, t: 0, r: 0, b: 0 } }), { raster, cdx: true }))))]) {
      expect(pictures(back)).toMatchObject([{ src, x1: 10, y1: 20, x2: 110, y2: 80, alt: 'A gel', crop: { l: 0.1 } }]);
    }
    // (ChemDraw has a gray box to show in its place, a sound PNG)
    const hex = / PNG="([0-9A-F]+)"/.exec(xml)![1];
    expect(imageSize(Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16)), 'image/png')).toEqual({ w: 16, h: 16 });
  });
  it('stays through later saves: as it was, moved, and with another picture in its place', () => {
    const d = read(writeCdxml(withPicture(TIFF), { raster })), [s] = pictures(d);
    expect(pictures(read(writeCdxml(d, { raster })))).toMatchObject([{ src: TIFF }]);
    d.edit('Move', () => d.updateShape(s.id, { x1: 15, x2: 115 }));
    expect(pictures(read(writeCdxml(d, { raster })))).toMatchObject([{ src: TIFF, x1: 15, x2: 115 }]);
    d.edit('Change', () => d.updateShape(s.id, { src: SVG }));
    expect(pictures(read(writeCdxml(d, { raster })))).toMatchObject([{ src: SVG }]);
    d.edit('Change', () => d.updateShape(s.id, { src: PNG }));
    const png = writeCdxml(d, { raster });
    expect(png).not.toContain(KEPT_PICTURE_TAG);
    expect(pictures(read(png))).toMatchObject([{ src: PNG }]);
    // (a picture that was fine, changed to one that can't be made)
    const e = read(writeCdxml(withPicture(PNG), { raster }));
    e.edit('Change', () => e.updateShape(pictures(e)[0].id, { src: TIFF }));
    expect(pictures(read(writeCdxml(e, { raster })))).toMatchObject([{ src: TIFF }]);
  });
  it('gets its PNG at a later save, once there is one', () => {
    const d = read(writeCdxml(withPicture(SVG), { raster })), xml = writeCdxml(d, { raster: () => PNG });
    expect(xml).not.toContain(KEPT_PICTURE_TAG);
    expect(pictures(read(xml))).toMatchObject([{ src: PNG }]);
  });
  it('gives way to a picture another program put in its place', () => {
    const hex = [...fromDataUrl(PNG).bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    const xml = writeCdxml(withPicture(TIFF), { raster }).replace(/ PNG="[0-9A-F]+"/, ` PNG="${hex}"`);
    expect(pictures(read(xml))).toMatchObject([{ src: PNG }]);
    // (and stays so once it is moved: the old one's data is gone from the file at the next save, which says nothing of gray boxes)
    const d = read(xml), notes: string[] = [], kept = writeCdxml(d, { raster, notes });
    expect(kept).not.toContain(KEPT_PICTURE_TAG);
    expect(notes).toEqual([]);
    d.edit('Resize', () => d.updateShape(pictures(d)[0].id, { x2: 160 }));
    expect(pictures(read(writeCdxml(d, { raster })))).toMatchObject([{ src: PNG, x2: 160 }]);
  });
  it('keeps its size in pixels, a type in capitals and SVG text that is not written quite right', () => {
    for (const src of [TIFF.replace('data:image/tiff', 'data:image/TIFF'), 'DATA:image/webp;base64,UklGRg==', 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>']) {
      expect(pictures(read(writeCdxml(withPicture(src, { px: { w: 640, h: 480 } }), { raster })))).toMatchObject([{ src, px: { w: 640, h: 480 } }]);
    }
  });
  it('is said to be lost where it has no data to keep, only an address', () => {
    const notes: string[] = [], xml = writeCdxml(withPicture('https://example.com/a.png'), { raster, notes });
    expect(xml).not.toContain('example.com');
    expect(notes).toEqual(['1 picture is a gray box in the file, since its data couldn\'t be read']);
  });
  it('is kept through later saves of a CDX file, and when its data is too long for one CDX property', () => {
    const long = dataUrl(Uint8Array.from({ length: 200_000 }, (_, i) => (i * 7919) & 255), 'image/tiff');
    let d = withPicture(long);
    for (const x2 of [120, 130, 140]) {
      d = read(cdxToCdxml(cdxmlToCdx(writeCdxml(d, { raster, cdx: true }))));
      expect(pictures(d)).toMatchObject([{ src: long }]);
      d.edit('Resize', () => d.updateShape(pictures(d)[0].id, { x2 }));
    }
  });
});

describe('a small damaged file does not freeze the window', () => {
  it('multicenter points that name each other', () => {
    // each point names the two before it: the work doubled with every one
    const points = 60, at = (i: number) => 100 + points - i;
    const nodes = Array.from({ length: points }, (_, i) => `<n id="${at(i)}" p="${i} 5" NodeType="MultiAttachment" Attachments="${i ? at(i - 1) : 1} ${i > 1 ? at(i - 2) : 2} 1 2"/>`).reverse().join('');
    let d = new Doc();
    expect(seconds(() => { d = read(`<?xml version="1.0"?><CDXML><page id="1000"><fragment id="1001"><n id="1" p="0 0"/><n id="2" p="14 0"/><b id="3" B="1" E="2"/>${nodes}</fragment></page></CDXML>`); })).toBeLessThan(3);
    const centers = [...d.atoms.values()].filter((a) => a.multi);
    expect(centers).toHaveLength(points);
    for (const c of centers) expect(c.multi!.map((m) => d.atoms.get(m)!.multi)).toEqual([undefined, undefined]);
    // (and still follow their atoms)
    const ends = [...d.atoms.values()].filter((a) => !a.multi).map((a) => a.id);
    d.edit('Move', () => d.moveAtoms(ends, 100, 0));
    expect(d.atoms.get(centers[0].id)!.x).toBeCloseTo(107, 5);
  });
  it('nor do such points in a drawing pasted or already open', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const ids = [d.addAtom(0, 0).id, d.addAtom(14, 0).id];
      for (let i = 0; i < 60; i++) ids.push(d.addAtom(i, 5, 0, { multi: ids.slice(-2) }).id);
    });
    expect(seconds(() => d.edit('Move', () => d.moveAtoms([...d.atoms.keys()], 5, 0)))).toBeLessThan(3);
    const to = new Doc();
    expect(seconds(() => { const sel = insertDrawing(to, d, { x: 0, y: 0 }); to.edit('Move', () => to.moveAtoms(sel.atoms, 5, 0)); })).toBeLessThan(3);
  });
  it('a contracted Cp drawn with the same bonds many times over', () => {
    const cp = (group: string) => {
      const d = new Doc();
      let fe = 0;
      d.edit('Draw', () => { fe = d.addAtom(0, 0, 26).id; d.addBond(fe, d.addAtom(20, 0, 6, { label: 'Cp', group, charge: 0 }).id); });
      return { d, fe };
    };
    const many = Array.from({ length: 60 }, (_, i) => `%${i + 20}`).join('');
    const { d, fe } = cp(`[CH-]1C=C${many}C${many}=C1`);
    expect(seconds(() => countElectrons(d, fe))).toBeLessThan(3);
    // (methylcyclopentadienide under the name Cp is still L2X, as Hartwig, Organotransition Metal Chemistry, 2010, ch. 1, counts a cyclopentadienyl)
    const plain = cp('[C-]1(C)C=CC=C1');
    expect(countElectrons(plain.d, plain.fe)[0].ligands.map((l) => [l.l, l.x])).toEqual([[2, 1]]);
  });
  it('a bond length of next to nothing', () => {
    for (const length of ['1e-300', '0.000001', '0.02']) {
      const d = read(`<?xml version="1.0"?><CDXML BondLength="${length}" LabelSize="10"><page id="1"><fragment id="2"><n id="3" p="50 50"/><n id="4" p="64 50" Element="8"/><n id="5" p="43 62"/><n id="6" p="43 38" Element="17"/><b id="7" B="3" E="4" Display="WedgeBegin"/><b id="8" B="3" E="5"/><b id="9" B="3" E="6"/></fragment></page></CDXML>`);
      const [a] = d.atoms.values(), placer = new StereoPlacer(d, (t, size) => t.length * size * 0.5);
      let at = { x: NaN, y: NaN };
      expect(seconds(() => { at = placer.atom(a, '(R)'); }), length).toBeLessThan(3);
      expect(Number.isFinite(at.x) && Number.isFinite(at.y)).toBe(true);
    }
  });
  it('many structures with large repeat groups, looked for at every save', () => {
    const drawing = (n: number, count: string) => {
      const d = new Doc();
      d.edit('Draw', () => {
        for (let i = 0; i < n; i++) {
          const y = i * 60, a = d.addAtom(0, y), b = d.addAtom(12.5, y + 7.2), c = d.addAtom(25, y);
          d.addBond(a.id, b.id); d.addBond(b.id, c.id);
          const [l, r] = bracketsAround({ x1: 6.5, y1: y, x2: 18.5, y2: y + 14 }, 'square');
          d.addShape(l); d.addShape({ ...r, repeat: count });
        }
      });
      return d;
    };
    const many = drawing(300, '1900');
    let found = 0;
    expect(seconds(() => { found = foundIn(many, { kind: 'drawing' }).length; })).toBeLessThan(5);
    // (up to 50,000 atoms drawn out in all; one past that is left out, as one too large by itself is)
    expect(found).toBe(26);
    // (over all of a deck's slides, not on each)
    expect(foundInSlides(6, () => drawing(10, '1900'))).toHaveLength(26);
    expect(foundIn(drawing(3, '4'), { kind: 'drawing' }).map((f) => Number(f.molblock.split('\n')[3].slice(0, 3)))).toEqual([6, 6, 6]);
  }, 20_000);
  it('a reaction step that names a big group over and over', () => {
    const texts = Array.from({ length: 1500 }, (_, i) => `<t id="${i + 10}" p="10 ${i}"><s font="3" size="10">x</s></t>`).join('');
    const file = (steps: string) => `<?xml version="1.0"?><CDXML><page id="1"><group id="2">${texts}</group>${Array.from({ length: 1500 }, (_, i) => `<arrow id="${30000 + i}" Head3D="100 ${i} 0" Tail3D="0 ${i} 0"/>`).join('')}<scheme id="8000">${steps}</scheme></page></CDXML>`;
    let d = new Doc();
    expect(seconds(() => { d = read(file(`<step id="7000" ReactionStepReactants="${Array(20_000).fill('2').join(' ')}" ReactionStepArrows="30000"/>`)); })).toBeLessThan(5);
    expect([...d.arrows.values()][0].step!.reactants).toHaveLength(1500);
    expect(seconds(() => read(file(Array.from({ length: 1500 }, (_, i) => `<step id="${40000 + i}" ReactionStepReactants="2" ReactionStepArrows="${30000 + i}"/>`).join(''))))).toBeLessThan(5);
  }, 20_000);
  it('dots with next to no space between them', () => {
    expect(seconds(() => dotCentres([[{ x: 0, y: 0 }, { x: 1e-317, y: 0 }, { x: 1e-317, y: 1 }, { x: 0, y: 1 }]], 5e-324))).toBeLessThan(3);
    expect(dotCentres([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]], 2).length).toBeGreaterThan(20);
  });
});
