// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { defaultMaster } from '../src/deck/deck';
import { writeCdxml } from '../src/io/cdxml-write';
import { NS } from '../src/io/ooxml';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { dataUrl } from '../src/render/images';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(doc) {
    const box = doc.bounds();
    return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null;
  },
  async svgToPng() { return PNG; },
};
const SLIDE = 'ppt/slides/slide1.xml';

// Alanine connectivity and stereocenter: https://pubchem.ncbi.nlm.nih.gov/compound/5950
// AND and OR group numbers identify membership (BIOVIA CTfile Formats, 2020, V3000 collections).
function alanine(doc: Doc, x: number, type: 'and' | 'or'): void {
  const center = doc.addAtom(x, 100, 6, { enhStereo: { type, group: 1 } });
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

it.each(['tagged pictures', 'SVG fallback', 'tagged OLE objects'] as const)(
  'keeps imported stereo groups separate from %s in both shape orders',
  async (savedAs) => {
    const ole = savedAs === 'tagged OLE objects';
    const type = savedAs === 'SVG fallback' ? 'or' : 'and';
    const doc = new Doc();
    doc.bulk(() => {
      if (ole) alanine(doc, 120, type);
      else {
        const copied = new Doc();
        copied.bulk(() => {
          alanine(copied, 100, type);
          alanine(copied, 155, type);
        });
        const box = copied.bounds()!;
        const emf = withDrawing(itemsToEmf([], box), writeCdxml(copied));
        doc.addShape({ kind: 'picture', src: dataUrl(emf, 'image/x-emf'), x1: 80, y1: 100, x2: 200, y2: 140 });
      }
      alanine(doc, 400, type);
      alanine(doc, 650, type);
    });
    const bytes = await writePptx({
      size: { w: 960, h: 540 }, master: defaultMaster(),
      slides: [{ layout: 'blank', doc, notes: '' }],
    }, { ...opts, chemdrawObjects: ole });
    const files = unzipSync(bytes);
    const xml = new DOMParser().parseFromString(strFromU8(files[SLIDE]), 'application/xml');
    const tree = xml.getElementsByTagNameNS(NS.p, 'spTree')[0];
    const shapes = [...tree.children].filter((el) => el.localName === (ole ? 'graphicFrame' : 'pic'));
    expect(shapes).toHaveLength(3);
    const imported = shapes.find((el) => Number(el.getElementsByTagNameNS(NS.a, 'off')[0].getAttribute('x')) < 300 * 12700)!;
    const saved = shapes.filter((el) => el !== imported);
    if (ole) imported.getElementsByTagNameNS(NS.p, 'custDataLst')[0].remove();
    if (savedAs === 'SVG fallback') for (const el of saved) el.getElementsByTagNameNS(NS.p, 'custDataLst')[0].remove();

    const checkGroups = () => {
      files[SLIDE] = strToU8(new XMLSerializer().serializeToString(xml));
      const { atoms } = readPptx(zipSync(files)).slides[0].contents;
      const centers = atoms.filter((a) => a.enhStereo);
      expect(centers.filter((a) => a.x < 300).map((a) => a.enhStereo)).toEqual(
        Array.from({ length: ole ? 1 : 2 }, () => ({ type, group: 2 })),
      );
      expect(centers.filter((a) => a.x >= 300).map((a) => a.enhStereo)).toEqual([{ type, group: 1 }, { type, group: 1 }]);
    };
    tree.insertBefore(imported, saved[0]);
    checkGroups();
    tree.append(imported);
    checkGroups();
  },
);

it('gives two pasted pictures their own stereo groups, apart from the slide\'s', async () => {
  const pasted = (x: number) => {
    const copied = new Doc();
    copied.bulk(() => alanine(copied, 100, 'and'));
    const box = copied.bounds()!;
    return { kind: 'picture' as const, src: dataUrl(withDrawing(itemsToEmf([], box), writeCdxml(copied)), 'image/x-emf'), x1: x, y1: 100, x2: x + 60, y2: 140 };
  };
  const doc = new Doc();
  doc.bulk(() => {
    doc.addShape(pasted(40));
    doc.addShape(pasted(160));
    alanine(doc, 400, 'and');
  });
  const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
  const { atoms } = readPptx(bytes).slides[0].contents;
  const groups = atoms.filter((a) => a.enhStereo).sort((a, b) => a.x - b.x).map((a) => a.enhStereo?.group);
  // three separate mixtures: three AND numbers, the slide's own &1 kept
  expect(groups[2]).toBe(1);
  expect(new Set(groups).size).toBe(3);
});
