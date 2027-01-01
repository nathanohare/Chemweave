// PowerPoint and Word files for the command line and the MCP server: a drawing saved on a blank
// slide (.pptx) or in a document of its own (.docx) with the app's own writers, and the drawings
// read back out of such files with the app's own readers, so a test can save a figure to Office,
// let Office save it again, and compare. The pictures, ChemDraw objects, alt text and fonts are
// made with the options the app saves with (src/io/office-options.ts); the pictures are drawn with
// resvg (png.ts), since Node has no canvas.

import { Doc } from '../model';
import { ACS_1996, type DocStyle } from '../style';
import { recordPicture } from '../render/picture';
import { bakedPart, hidesPart, showsFx } from '../render/picture-fx';
import { cliMeasure, cliBundledFaces } from './png-fonts';
import { chemDrawNotes, readCdxml } from '../io/cdxml';
import { readChemdrawObject } from '../io/chemdraw-object';
import { pptxOptionsWith, docxDepsWith, drawingSmilesWith, type OfficePictureDeps } from '../io/office-options';
import { structureDoc } from '../sheet/structure-doc';
import { FIGURE_MARGIN } from '../document/figures';
import { defaultMaster, WIDE } from '../deck/deck';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../document/document';
import * as rt from '../richtext';
import { zipHas } from '../io/ooxml';
import { PICTURE_STANDIN_NOTE } from '../io/picture-note';
import { installDom, molToSmiles } from './engine';
import { picturePng, svgPng } from './png';
import type { Drawing, Written } from './ops';
import type { ChartBox } from '../sheet/chart-box';
import { said } from '../error-text';

/** Office files a drawing is written to and read from here. */
export const OFFICE_FORMATS = ['pptx', 'docx'] as const;
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];

export const isOffice = (ext: string): ext is OfficeFormat => (OFFICE_FORMATS as readonly string[]).includes(ext);

/**
 * Office files read here besides the two formats written: macro-enabled files, templates and slide shows, which are
 * the same packages as .pptx and .docx with another extension (the app opens them the same way: SLIDES_OPEN_ONLY in
 * src/io/files.ts, DOC_OPEN_ONLY in src/io/doc-sniff.ts, less the old binary .doc).
 */
export const OFFICE_READ_ONLY = ['pptm', 'potx', 'potm', 'ppsx', 'ppsm', 'docm', 'dotx', 'dotm'] as const;

/** Which reader a file's extension names, PowerPoint's (pptx) or Word's (docx), or null when neither reads it. */
export function officeKindOf(ext: string): OfficeFormat | null {
  if (isOffice(ext)) return ext;
  return (OFFICE_READ_ONLY as readonly string[]).includes(ext) ? (ext.startsWith('p') ? 'pptx' : 'docx') : null;
}

/** The Office formats as the list of formats written says them. */
export const OFFICE_OUT_FORMATS: { format: OfficeFormat; about: string }[] = [
  { format: 'pptx', about: 'PowerPoint file, the drawing on one blank wide slide' },
  { format: 'docx', about: 'Word document holding the drawing as its one figure' },
];

export interface OfficeOptions {
  /**
   * Structures and schemes as ChemDraw objects (a double-click in Office opens them in ChemDraw),
   * as Settings ▸ General ▸ Structures in Office Files can choose; otherwise as pictures with the
   * drawing inside (the app's default).
   */
  chemdrawObjects?: boolean;
}

/** What the command line draws Office files' pictures with (resvg), with the app's own margins, resolutions, alt text and fonts. */
function pictures(o: OfficeOptions): OfficePictureDeps {
  return {
    png: async (_d, pic, dpi) => (await picturePng(pic, { dpi })).png,
    svgToPng: (svg, w, h) => svgPng(svg, w, h),
    measure: cliMeasure,
    cdxMeasure: cliMeasure,
    smiles: (d) => drawingSmilesWith(d, (mb) => molToSmiles(mb).catch(() => null)),
    fonts: cliBundledFaces,
    chemdraw: () => !!o.chemdrawObjects,
  };
}

/**
 * What to tell about the pictures in a drawing that have Picture Format settings the command line can't
 * apply. Node has no canvas to work them in (the app bakes a removed background and sharpening into the
 * picture PowerPoint and Word show, bakePicture). In a PowerPoint file such a picture is saved as the
 * original photo with its settings kept beside it, and shows whole until the file is opened and saved in
 * the app. A Word file holds the drawing as one picture drawn the way the command line draws it: a picture
 * whose settings hide part of it (Crop to Shape, a removed background, Transparent Color: hidesPart) is
 * left out of that picture, never drawn whole (fxSrcToShare); any other setting (brightness, contrast,
 * recolor, sharpening, transparency) is not applied, and the picture is the plain photo.
 */
export function pictureSettingsNotes(doc: Doc, format: OfficeFormat = 'pptx'): string[] {
  let n = 0, hidden = 0, plain = 0;
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'picture' || s.hidden || s.ole?.hidden || !showsFx(s)) continue;
    if (format === 'pptx') {
      if (bakedPart(s.fx)) n++;
    } else if (hidesPart(s.fx)) hidden++;
    else plain++;
  }
  const some = (k: number, one: string, many: string) => (k === 1 ? one : `${k} ${many}`);
  if (format === 'pptx') {
    return n ? [`${some(n, 'a picture has', 'pictures have')} Picture Format settings (a removed background or sharpening) that the command line cannot apply: ${n === 1 ? 'it is' : 'they are'} saved as the original photo, whole, with the settings kept for Chemweave; open the file in Chemweave and save it again to apply them`] : [];
  }
  const out: string[] = [];
  if (hidden) out.push(`${some(hidden, 'a picture has', 'pictures have')} Picture Format settings that hide part of it (Crop to Shape, a removed background or a Transparent Color), which the command line cannot apply and Word cannot show: ${hidden === 1 ? 'it is' : 'they are'} left out of the Word file; open the drawing in Chemweave and save it as a Word file there`);
  if (plain) out.push(`${some(plain, 'a picture has', 'pictures have')} Picture Format settings (brightness, contrast, recolor, sharpening or transparency) that the Word file does not apply: ${plain === 1 ? 'it is' : 'they are'} saved as the plain photo; open the drawing in Chemweave and save it as a Word file there`);
  return out;
}

/** A drawing on one blank wide slide, as a PowerPoint file. */
async function pptxOf(d: Drawing, o: OfficeOptions): Promise<Written> {
  const { writePptx } = await import('../io/pptx-write');
  const notes: string[] = pictureSettingsNotes(d.doc);
  const box = recordPicture(d.doc, 0, undefined, cliMeasure)?.box;
  if (box && (box.x1 < 0 || box.y1 < 0 || box.x2 > WIDE.w || box.y2 > WIDE.h)) notes.push(`part of the drawing is off the ${WIDE.w} × ${WIDE.h} pt slide; it is saved where it is`);
  // (the slide master's drawing style is the drawing's own, so the slide keeps its bond lengths, fonts and colors)
  const master = { ...defaultMaster(), drawing: { ...d.doc.style } };
  const data = await writePptx({ size: WIDE, master, slides: [{ layout: 'blank', doc: d.doc, notes: '' }] }, { ...pptxOptionsWith(pictures(o)), title: d.name, notes });
  return { data, notes };
}

/** A drawing as the one figure of a Word document. */
async function docxOf(d: Drawing, o: OfficeOptions): Promise<Written> {
  const { writeDocx } = await import('../io/docx-write');
  const base = newDocument();
  const n = runStyleOf(base.styles.Normal);
  const para = paraFromStyle(base.styles.Normal, {});
  const { scale, rot, flipH, flipV } = d.figureTransform ?? {};
  const t: DocText = { ...base, drawingStyle: { ...d.doc.style }, runs: rt.normalizeRuns([objectRun(1, n)]), paras: [para], objects: { 1: { kind: 'drawing', contents: d.doc.contents(), scale, rot, flipH, flipV } } };
  const notes: string[] = pictureSettingsNotes(d.doc, 'docx');
  // (a drawing of nothing but pictures that settings hide is a gray box: the note for them says that, so the writer's own is left out)
  const onlyHidden = ![...d.doc.shapes.values()].some((s) => s.kind !== 'picture' || (!s.hidden && !s.ole?.hidden && !(showsFx(s) && hidesPart(s.fx)))) && !d.doc.atoms.size && !d.doc.arrows.size && !d.doc.captions.size;
  if (onlyHidden && notes.length) notes[0] = notes[0].replace('left out of the Word file', 'left out of the Word file, which holds a gray box in its place');
  const data = await writeDocx(t, { ...docxDepsWith(pictures(o)), warn: (w) => { if (!notes.includes(w) && !(onlyHidden && w === PICTURE_STANDIN_NOTE)) notes.push(w); } }, d.name);
  return { data, notes };
}

/** One drawing as a PowerPoint or Word file. */
export async function writeOffice(d: Drawing, format: OfficeFormat, o: OfficeOptions = {}): Promise<Written> {
  installDom();
  if (!d.doc.atoms.size && !d.doc.captions.size && !d.doc.arrows.size && !d.doc.shapes.size) throw said`${d.name}: the drawing is empty.`;
  return format === 'pptx' ? pptxOf(d, o) : docxOf(d, o);
}

const style = (): DocStyle => ({ ...ACS_1996 });

/** A ChemDraw object or CDXML found in an Office file, as a drawing's contents (as the app opens them). */
const styled = (d: Doc, s: DocStyle) => {
  d.style = { ...s };
  return d.contents();
};

/**
 * The drawings in a PowerPoint file (one per slide, null for a slide that holds nothing) or a Word file (one per
 * drawing, picture of a drawing, or ChemDraw object in it), read as the app opens them. Charts are drawn only in those
 * `wanted` (by place, from 0): drawing one takes a while, and most calls want one slide.
 */
export async function readOffice(file: string, bytes: Uint8Array, stem: string, warnings: string[] = [], wanted: (k: number) => boolean = () => true): Promise<(Drawing | null)[]> {
  installDom();
  const { chartPng } = await import('./figures');
  // (with no canvas here, the readers give a chart a blank picture: it is drawn again as chart figures are)
  const chartPicture = async (s: { chart?: ChartBox; src?: string }, w: number, h: number) => {
    if (s.chart) try { s.src = await chartPng(s.chart, w, h); } catch { /* the reader's picture is kept */ }
  };
  const ext = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
  const out: Drawing[] = [];
  // (read by what the package holds, as the app opens a file, whatever its name says: a PowerPoint package named .docx is read as slides; the extension decides only when the package shows neither)
  const kind = zipHas(bytes, 'word/document.xml') ? 'docx' : zipHas(bytes, 'ppt/presentation.xml') ? 'pptx' : officeKindOf(ext);
  if (kind === 'pptx') {
    const { readPptx } = await import('../io/pptx-read');
    const r = readPptx(bytes);
    for (const w of r.warnings) warnings.push(w);
    // (an empty slide keeps its place, as null, so each slide's index is its place in the file)
    const slides = r.slides.map((s, i) => {
      const c = s.contents;
      if (!c.atoms.length && !c.captions.length && !c.arrows.length && !c.shapes.length) return null;
      return { name: r.slides.length > 1 ? `${stem} slide ${i + 1}` : stem, doc: structureDoc(c, { ...r.master.drawing ?? style() }) };
    });
    for (const [i, d] of slides.entries()) if (wanted(i)) for (const s of d?.doc.shapes.values() ?? []) if (s.chart) await chartPicture(s, s.x2 - s.x1, s.y2 - s.y1);
    return slides;
  }
  const { readDocx } = await import('../io/docx-read');
  const { hiddenObjects } = await import('../document/inner-objects');
  const { doc: t, warnings: read } = await readDocx(bytes, {
    convertChemDraw: true,
    chemdraw: (cdx, s, notes) => styled(readChemdrawObject(cdx, notes).doc, s),
    cdxml: (text, s) => {
      const { doc: d, stats } = readCdxml(text);
      warnings.push(...chemDrawNotes(stats));
      return styled(d, s);
    },
    drawingSize: (contents, s) => {
      const b = recordPicture(structureDoc(contents, s), FIGURE_MARGIN, undefined, cliMeasure)?.box;
      return b ? { w: b.x2 - b.x1, h: b.y2 - b.y1 } : null;
    },
  });
  for (const w of read) warnings.push(w);
  let k = 0;
  const hidden = hiddenObjects(t.objects);
  for (const [key, o] of Object.entries(t.objects)) {
    if (o.kind === 'drawing') {
      const { scale, rot, flipH, flipV } = o;
      out.push({
        name: `${stem} figure ${++k}`, doc: structureDoc(o.contents, t.drawingStyle ?? style()),
        figureTransform: { scale, rot, flipH, flipV },
        ...(hidden.has(Number(key)) ? { unseen: true } : {}),
      });
    } else if (o.kind === 'picture') {
      // a picture alone (not a drawing): kept as one picture, so a comparison can say a figure became a picture
      if (o.chart && wanted(k)) await chartPicture(o, o.w, o.h);
      const d = new Doc();
      d.style = { ...(t.drawingStyle ?? style()) };
      d.bulk(() => {
        // (with its crop and picture corrections, as the app keeps them: an SVG or PNG made from it shows the part Word shows)
        d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: o.w, y2: o.h, rot: o.rot, flipH: o.flipH, flipV: o.flipV, src: o.src, ...(o.px ? { px: o.px } : {}), ...(o.chart ? { chart: o.chart } : {}), ...(o.crop ? { crop: { ...o.crop } } : {}), ...(o.fx ? { fx: structuredClone(o.fx) } : {}) });
      });
      out.push({ name: `${stem} figure ${++k}`, doc: d, ...(hidden.has(Number(key)) ? { unseen: true } : {}) });
    }
  }
  if (out.length === 1) out[0].name = stem;
  return out;
}
