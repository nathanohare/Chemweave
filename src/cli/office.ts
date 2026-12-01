// PowerPoint and Word files for the command line and the MCP server: a drawing saved on a blank
// slide (.pptx) or in a document of its own (.docx) with the app's own writers, and the drawings
// read back out of such files with the app's own readers, so a test can save a figure to Office,
// let Office save it again, and compare. Pictures that Office shows are made from the drawing's
// SVG with resvg (png.ts), since Node has no canvas; fonts are not put inside the files.

import { Doc } from '../model';
import { ACS_1996, type DocStyle } from '../style';
import { recordPicture, pictureSvg, pictureEmf } from '../render/picture';
import { cliMeasure } from './png-fonts';
import { writeCdxml } from '../io/cdxml-write';
import { readCdxml } from '../io/cdxml';
import { cdxmlToCdx, cdxToCdxml } from '../io/cdx';
import { structureDoc } from '../sheet/structure-doc';
import { defaultMaster, WIDE } from '../deck/deck';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../document/document';
import * as rt from '../richtext';
import { installDom } from './engine';
import { picturePng, svgPng } from './png';
import type { Drawing, Written } from './ops';

/** Office files a drawing is written to and read from here. */
export const OFFICE_FORMATS = ['pptx', 'docx'] as const;
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];

export const isOffice = (ext: string): ext is OfficeFormat => (OFFICE_FORMATS as readonly string[]).includes(ext);

/** The Office formats as the list of formats written says them. */
export const OFFICE_OUT_FORMATS: { format: OfficeFormat; about: string }[] = [
  { format: 'pptx', about: 'PowerPoint file, the drawing on one blank wide slide' },
  { format: 'docx', about: 'Word document holding the drawing as its one figure' },
];

/** The margin round a drawing's picture, in points (as the app's figures have). */
const MARGIN = 4;

/** A drawing's picture for Office: PNG (300 dpi, as the app's), SVG and its box. */
async function pictureOf(d: Doc, emf: boolean) {
  const pic = recordPicture(d, MARGIN, undefined, cliMeasure);
  if (!pic) return null;
  const { png } = await picturePng(pic, { dpi: 300 });
  return { pic, png, svg: pictureSvg(pic), ...(emf ? { emf: pictureEmf(pic) } : {}) };
}

/** A drawing's structures, for a ChemDraw object inside an Office file. */
const cdxOf = (d: Doc) => cdxmlToCdx(writeCdxml(d, { name: 'Drawing.cdxml', cdx: true }));

export interface OfficeOptions {
  /**
   * Structures and schemes as ChemDraw objects (a double-click in Office opens them in ChemDraw),
   * as Settings ▸ General ▸ Structures in Office Files can choose; otherwise as pictures with the
   * drawing inside (the app's default).
   */
  chemdrawObjects?: boolean;
}

/** A drawing on one blank wide slide, as a PowerPoint file. */
async function pptxOf(d: Drawing, o: OfficeOptions): Promise<Written> {
  const { writePptx } = await import('../io/pptx-write');
  const notes: string[] = [];
  const box = recordPicture(d.doc, 0, undefined, cliMeasure)?.box;
  if (box && (box.x1 < 0 || box.y1 < 0 || box.x2 > WIDE.w || box.y2 > WIDE.h)) notes.push(`part of the drawing is off the ${WIDE.w} × ${WIDE.h} pt slide; it is saved where it is`);
  const data = await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: d.doc, notes: '' }] }, {
    picture: async (doc) => {
      const p = await pictureOf(doc, !!o.chemdrawObjects);
      return p && { svg: p.svg, png: p.png, box: p.pic.box, ...(p.emf ? { emf: p.emf } : {}) };
    },
    svgToPng: (svg, w) => svgPng(svg, w),
    title: d.name,
    chemdrawObjects: !!o.chemdrawObjects,
  });
  return { data, notes };
}

/** A drawing as the one figure of a Word document. */
async function docxOf(d: Drawing, o: OfficeOptions): Promise<Written> {
  const { writeDocx } = await import('../io/docx-write');
  const base = newDocument();
  const n = runStyleOf(base.styles.Normal);
  const para = paraFromStyle(base.styles.Normal, {});
  const t: DocText = { ...base, drawingStyle: { ...d.doc.style }, runs: rt.normalizeRuns([objectRun(1, n)]), paras: [para], objects: { 1: { kind: 'drawing', contents: d.doc.contents() } } };
  const data = await writeDocx(t, {
    picture: async (contents, style) => {
      const p = await pictureOf(structureDoc(contents, style), !!o.chemdrawObjects);
      if (!p) return null;
      const b = p.pic.box;
      return { png: p.png, svg: p.svg, w: b.x2 - b.x1, h: b.y2 - b.y1, x: b.x1, y: b.y1, ...(p.emf ? { emf: p.emf } : {}) };
    },
    svgToPng: (svg, w) => svgPng(svg, w),
    cdx: (contents, style) => cdxOf(structureDoc(contents, style)),
    chemdrawObjects: !!o.chemdrawObjects,
  }, d.name);
  return { data, notes: [] };
}

/** One drawing as a PowerPoint or Word file. */
export async function writeOffice(d: Drawing, format: OfficeFormat, o: OfficeOptions = {}): Promise<Written> {
  installDom();
  if (!d.doc.atoms.size && !d.doc.captions.size && !d.doc.arrows.size && !d.doc.shapes.size) throw new Error(`${d.name}: the drawing is empty.`);
  return format === 'pptx' ? pptxOf(d, o) : docxOf(d, o);
}

const style = (): DocStyle => ({ ...ACS_1996 });

/** A ChemDraw object or CDXML found in an Office file, as a drawing's contents (as the app opens them). */
const fromCdxml = (text: string, s: DocStyle) => {
  const d = readCdxml(text).doc;
  d.style = { ...s };
  return d.contents();
};

/**
 * The drawings in a PowerPoint file (one per slide that holds anything) or a Word file (one per
 * drawing, picture of a drawing, or ChemDraw object in it), read as the app opens them.
 */
export async function readOffice(file: string, bytes: Uint8Array, stem: string): Promise<Drawing[]> {
  installDom();
  const ext = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
  const out: Drawing[] = [];
  if (ext === 'pptx') {
    const { readPptx } = await import('../io/pptx-read');
    const r = readPptx(bytes);
    r.slides.forEach((s, i) => {
      const c = s.contents;
      if (!c.atoms.length && !c.captions.length && !c.arrows.length && !c.shapes.length) return;
      out.push({ name: r.slides.length > 1 ? `${stem} slide ${i + 1}` : stem, doc: structureDoc(c, { ...r.master.drawing ?? style() }) });
    });
    return out;
  }
  const { readDocx } = await import('../io/docx-read');
  const { doc: t } = await readDocx(bytes, {
    convertChemDraw: true,
    chemdraw: (cdx, s) => fromCdxml(cdxToCdxml(cdx), s),
    cdxml: (text, s) => fromCdxml(text, s),
  });
  let k = 0;
  for (const o of Object.values(t.objects)) {
    if (o.kind === 'drawing') out.push({ name: `${stem} figure ${++k}`, doc: structureDoc(o.contents, t.drawingStyle ?? style()) });
    else if (o.kind === 'picture') {
      // a picture alone (not a drawing): kept as one picture, so a comparison can say a figure became a picture
      const d = new Doc();
      d.style = { ...(t.drawingStyle ?? style()) };
      d.bulk(() => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: o.w, y2: o.h, src: o.src, ...(o.px ? { px: o.px } : {}), ...(o.chart ? { chart: o.chart } : {}) }); });
      out.push({ name: `${stem} figure ${++k}`, doc: d });
    }
  }
  if (out.length === 1) out[0].name = stem;
  return out;
}
