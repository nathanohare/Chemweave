// How drawings go into saved PowerPoint and Word files: the pictures (their margins and
// resolution), the ChemDraw objects, the SMILES alt text and the fonts put inside. The app
// (src/main.ts) and the command line (src/cli/office.ts) both build their options here, so a file
// saved from either holds the same pictures; each gives only what it draws with (a canvas in the
// app, resvg on the command line).

import type { Doc, Contents } from '../model';
import type { DocStyle } from '../style';
import { recordPicture, pictureSvg, pictureEmfWithPictures, type Picture } from '../render/picture';
import { CutPictures, cropPicturesForSvg } from '../render/svg';
import { imagePixels } from '../render/images';
import { PICTURE_DPI, type ReadPixels } from '../render/emf';
import type { TextMeasure } from '../render/renderer';
import { fxDrawingReady } from '../render/fx-ready';
import { stereoReady } from '../chem/off-screen-stereo';
import { FIGURE_MARGIN } from '../document/figures';
import { withoutHidden } from '../live/visible';
import { structureDoc } from '../sheet/structure-doc';
import { writeCdxml } from './cdxml-write';
import { cdxmlToCdx } from './cdx';
import { drawnOutMolfile } from '../chem/molfile';
import { smilesOfPolymer } from '../chem/polymer-smiles';
import { drawingSpecies } from './chem-formats';
import type { FontSource } from './font-embed';
import type { PptxOptions } from './pptx-write';
import type { DocxDeps } from './docx-write';

/**
 * The resolution of the PNG saved beside each structure's SVG in a deck. PowerPoint 2016 and later
 * show the SVG; the PNG is for programs that can't, such as Google Slides and older PowerPoint, and
 * at 150 dots to the inch it is as sharp as a 1080p projector shows a 13.33-inch slide, at a quarter
 * of the size (and encoding time) of 300.
 */
export const PPTX_FALLBACK_DPI = 150;

/** The resolution of a Word figure's PNG (300 dots to the inch, as for print). */
export const DOCX_DPI = 300;

/** The margin round a structure's picture on a slide, in points. */
export const PPTX_PICTURE_MARGIN = 1;

/** What the app or the command line draws with, for the pictures in Office files. */
export interface OfficePictureDeps {
  /** A PNG of a recorded picture of `d` at `dpi`. */
  png(d: Doc, pic: Picture, dpi: number): Promise<Uint8Array>;
  /** A PNG of an SVG picture, `w` × `h` pixels. */
  svgToPng(svg: string, w: number, h: number): Promise<Uint8Array>;
  /** The same as a JPEG, for a picture with no see-through part (RTF); null when it can't be made. */
  svgToJpeg?(svg: string, w: number, h: number): Promise<Uint8Array | null>;
  /** How text is measured for the pictures (the app's picture widths when left out). */
  measure?: TextMeasure;
  /** How text is measured for the CDX inside a ChemDraw object. */
  cdxMeasure?: TextMeasure;
  /** The drawing's structures as SMILES, for the picture's alt text. */
  smiles?(d: Doc): Promise<string | null>;
  fonts?: FontSource;
  bakePicture?: PptxOptions['bakePicture'];
  pictureToPng?: DocxDeps['pictureToPng'];
  cropPicture?: DocxDeps['cropPicture'];
  effectsPicture?: DocxDeps['effectsPicture'];
  /** A picture's pixels, for cutting cropped pictures down to the part shown (the app's canvas when left out). */
  pixels?: ReadPixels;
  /** Structures as ChemDraw objects (Settings ▸ General ▸ Structures in Office Files), read when saving. */
  chemdraw(): boolean;
}

/** Said when a drawing with a cropped picture is saved for PowerPoint or Word: the picture shown is cut, the drawing kept for editing is not. */
export const CROP_KEPT_NOTE = 'Cropped pictures in drawings are cut down to the part shown in the picture PowerPoint and Word show, but the drawing kept in the file for editing still holds each whole picture.';
/** Said when a drawing's cropped picture couldn't be read or cut: the picture shown keeps it whole under its crop. */
export const CROP_MISSED_NOTE = 'Some cropped pictures in drawings could not be cut down to the part shown, so the whole picture is in the file under its crop.';

/** The pictures cut so far, by what reads their pixels (the app's one reader, for as long as it is open): not cut again at the next save. */
const cutBy = new WeakMap<NonNullable<OfficePictureDeps['pixels']>, CutPictures>();

/**
 * The SVG Office shows of a picture, its cropped pictures cut down to the part shown (as Print and
 * Export to PDF do), so the cut-away part isn't in that picture under a clip. Each is cut at print
 * resolution where it is placed, the picture shown `scale` times its size: a photo at its own
 * resolution would make the file several times larger. A cropped picture that can't be read or cut
 * stays whole under its clip, as before, rather than be left out; the others are cut all the same.
 * Either way `note` says so: the drawing a ChemDraw object, a slide's SVG or a Word file
 * keeps for editing stays whole (it is the editable copy, as a .cdxml save keeps it).
 * With `svg` false, for a file that holds no SVG, only the note.
 */
async function shownSvg(pic: Picture, deps: OfficePictureDeps, svg = true, scale = 1): Promise<{ svg?: string; note?: string }> {
  const cropped = pic.items.some((it) => it.kind === 'image' && !!it.crop && (it.crop.l > 0 || it.crop.t > 0 || it.crop.r > 0 || it.crop.b > 0));
  if (!svg) return cropped ? { note: CROP_KEPT_NOTE } : {};
  if (!cropped) return { svg: pictureSvg(pic) };
  const pixels = deps.pixels ?? imagePixels;
  let kept = cutBy.get(pixels);
  if (!kept) cutBy.set(pixels, (kept = new CutPictures()));
  const cut = await cropPicturesForSvg(pic.items, pixels, undefined, { dpi: PICTURE_DPI * scale, keepMissed: true, kept }).catch(() => null);
  if (!cut) return { svg: pictureSvg(pic), note: CROP_MISSED_NOTE };
  return { svg: pictureSvg({ ...pic, items: cut.items }), note: cut.missed ? CROP_MISSED_NOTE : CROP_KEPT_NOTE };
}

/** How slides are saved for PowerPoint: structures as pictures (PNG and SVG) or ChemDraw objects, the bundled fonts inside. */
export function pptxOptionsWith(deps: OfficePictureDeps): PptxOptions {
  return {
    picture: async (d, want) => {
      // (pictures with effects shown with them, not as the whole original still decoding: as embeddedPicture, clipboard.ts)
      await fxDrawingReady(d);
      await stereoReady([d]);
      const pic = recordPicture(d, PPTX_PICTURE_MARGIN, undefined, deps.measure);
      if (!pic) return null;
      const png = await deps.png(d, pic, PPTX_FALLBACK_DPI);
      // (a ChemDraw object keeps an EMF of it, as ChemDraw does, to show until it is opened)
      const shown = await shownSvg(pic, deps);
      return { svg: shown.svg!, png, box: pic.box, ...(shown.note ? { note: shown.note } : {}), ...(want?.emf || deps.chemdraw() ? { emf: await pictureEmfWithPictures(pic) } : {}) };
    },
    svgToPng: deps.svgToPng,
    ...(deps.bakePicture ? { bakePicture: deps.bakePicture } : {}),
    ...(deps.fonts ? { fonts: deps.fonts } : {}),
    ...(deps.smiles ? { smiles: deps.smiles } : {}),
    // (read when saving: Settings ▸ General can change it after these options are made)
    get chemdrawObjects() { return deps.chemdraw(); },
  };
}

/** Pictures of a document's drawings for Word files, and their ChemDraw objects. */
export function docxDepsWith(deps: OfficePictureDeps, pages?: DocxDeps['pages'], pageCount?: DocxDeps['pageCount'], endnotePages?: DocxDeps['endnotePages'], gone?: DocxDeps['gone'], innerPages?: DocxDeps['innerPages']): DocxDeps {
  return {
    ...(pages ? { pages } : {}),
    ...(pageCount ? { pageCount } : {}),
    ...(endnotePages ? { endnotePages } : {}),
    ...(gone ? { gone } : {}),
    ...(innerPages ? { innerPages } : {}),
    picture: async (contents, style, frame, want) => {
      const d = structureDoc(contents, style);
      await fxDrawingReady(d);
      await stereoReady([d]);
      const drawn = recordPicture(d, FIGURE_MARGIN, undefined, deps.measure);
      // a figure: a picture of its whole area (an empty one is clear), never cutting off what reaches past it
      const fb = frame && { x1: frame.x, y1: frame.y, x2: frame.x + frame.w, y2: frame.y + frame.h };
      const pic = fb ? { items: drawn?.items ?? [], box: drawn ? { x1: Math.min(fb.x1, drawn.box.x1), y1: Math.min(fb.y1, drawn.box.y1), x2: Math.max(fb.x2, drawn.box.x2), y2: Math.max(fb.y2, drawn.box.y2) } : fb } : drawn;
      if (!pic) return null;
      const png = await deps.png(d, pic, DOCX_DPI);
      const shown = await shownSvg(pic, deps, want?.svg !== false, want?.scale);
      return { png, ...(shown.svg !== undefined ? { svg: shown.svg } : {}), w: pic.box.x2 - pic.box.x1, h: pic.box.y2 - pic.box.y1, x: pic.box.x1, y: pic.box.y1, ...(shown.note ? { note: shown.note } : {}), ...(want?.emf !== false && deps.chemdraw() ? { emf: await pictureEmfWithPictures(pic) } : {}) };
    },
    svgToPng: deps.svgToPng,
    ...(deps.pictureToPng ? { pictureToPng: deps.pictureToPng } : {}),
    ...(deps.svgToJpeg ? { svgToJpeg: deps.svgToJpeg } : {}),
    ...(deps.cropPicture ? { cropPicture: deps.cropPicture } : {}),
    ...(deps.effectsPicture ? { effectsPicture: deps.effectsPicture } : {}),
    ...(deps.bakePicture ? { bakePicture: deps.bakePicture } : {}),
    ...(deps.fonts ? { fonts: deps.fonts } : {}),
    ...(deps.smiles ? { smiles: (contents: Contents, style: DocStyle) => deps.smiles!(structureDoc(contents, style)) } : {}),
    // structures as ChemDraw objects (Settings ▸ General)
    cdx: (contents, style, notes) => cdxmlToCdx(writeCdxml(structureDoc(contents, style), { name: 'Document drawing.cdxml', textMeasure: deps.cdxMeasure, cdx: true, notes }), notes),
    get chemdrawObjects() { return deps.chemdraw(); },
  };
}

/**
 * A drawing's structures as SMILES (for a picture's alt text), or null when it has none, a label
 * isn't read as chemistry or a numbered repeat group is too large to draw out. Numbered repeat
 * groups are drawn out (drawnOutMolfile), so CH3–[CH2]4–CH3 is hexane, not the propane drawn;
 * a polymer's SMILES says which atoms repeat (polymer-smiles.ts).
 */
export async function drawingSmilesWith(all: Doc, molToSmiles: (molblock: string) => Promise<string | null>): Promise<string | null> {
  // (what is hidden in the drawing is not in its alt text, which anyone with the file can read)
  const d = withoutHidden(all);
  if (!d.atoms.size) return null;
  // (with its and/or stereo groups and Rac or Rel flag: a racemate's alt text is not one enantiomer's)
  const { molblock, unknownLabels, repeatLeft } = drawnOutMolfile(d, d.atoms.keys(), { species: drawingSpecies(d), enhanced: true });
  if (unknownLabels.length || repeatLeft) return null;
  const polymer = await smilesOfPolymer(d, d.atoms.keys(), drawingSpecies(d), molToSmiles);
  return polymer === undefined ? molToSmiles(molblock) : polymer;
}
