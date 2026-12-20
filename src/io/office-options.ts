// How drawings go into saved PowerPoint and Word files: the pictures (their margins and
// resolution), the ChemDraw objects, the SMILES alt text and the fonts put inside. The app
// (src/main.ts) and the command line (src/cli/office.ts) both build their options here, so a file
// saved from either holds the same pictures; each gives only what it draws with (a canvas in the
// app, resvg on the command line).

import type { Doc, Contents } from '../model';
import type { DocStyle } from '../style';
import { recordPicture, pictureSvg, pictureEmfWithPictures, type Picture } from '../render/picture';
import { cropPicturesForSvg } from '../render/svg';
import { imagePixels } from '../render/images';
import type { EmfPixels } from '../render/emf';
import type { TextMeasure } from '../render/renderer';
import { fxDrawingReady } from '../render/fx-ready';
import { FIGURE_MARGIN } from '../document/figures';
import { structureDoc } from '../sheet/structure-doc';
import { writeCdxml } from './cdxml-write';
import { cdxmlToCdx } from './cdx';
import { drawnOutMolfile } from '../chem/molfile';
import { allSpecies } from '../chem/species';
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
  pixels?(src: string): Promise<EmfPixels | null>;
  /** Structures as ChemDraw objects (Settings ▸ General ▸ Structures in Office Files), read when saving. */
  chemdraw(): boolean;
}

/**
 * The SVG Office shows of a picture, its cropped pictures cut down to the part shown (as Print and
 * Export to PDF do), so the cut-away part isn't in the file under a clip for anyone to uncrop. When a
 * cropped picture can't be read or cut, the SVG keeps it whole under its clip, as before, rather than
 * leave it out. (The drawing a ChemDraw object or a slide keeps for editing stays whole: it is the
 * editable copy, as a .cdxml save keeps it.)
 */
async function shownSvg(pic: Picture, deps: OfficePictureDeps): Promise<string> {
  const cropped = pic.items.some((it) => it.kind === 'image' && !!it.crop && (it.crop.l > 0 || it.crop.t > 0 || it.crop.r > 0 || it.crop.b > 0));
  if (!cropped) return pictureSvg(pic);
  const cut = await cropPicturesForSvg(pic.items, deps.pixels ?? imagePixels).catch(() => null);
  return pictureSvg(cut && !cut.missed ? { ...pic, items: cut.items } : pic);
}

/** How slides are saved for PowerPoint: structures as pictures (PNG and SVG) or ChemDraw objects, the bundled fonts inside. */
export function pptxOptionsWith(deps: OfficePictureDeps): PptxOptions {
  return {
    picture: async (d, want) => {
      // (pictures with effects shown with them, not as the whole original still decoding: as embeddedPicture, clipboard.ts)
      await fxDrawingReady(d);
      const pic = recordPicture(d, PPTX_PICTURE_MARGIN, undefined, deps.measure);
      if (!pic) return null;
      const png = await deps.png(d, pic, PPTX_FALLBACK_DPI);
      // (a ChemDraw object keeps an EMF of it, as ChemDraw does, to show until it is opened)
      return { svg: await shownSvg(pic, deps), png, box: pic.box, ...(want?.emf || deps.chemdraw() ? { emf: await pictureEmfWithPictures(pic) } : {}) };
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
export function docxDepsWith(deps: OfficePictureDeps, pages?: DocxDeps['pages'], pageCount?: DocxDeps['pageCount']): DocxDeps {
  return {
    ...(pages ? { pages } : {}),
    ...(pageCount ? { pageCount } : {}),
    picture: async (contents, style, frame) => {
      const d = structureDoc(contents, style);
      await fxDrawingReady(d);
      const drawn = recordPicture(d, FIGURE_MARGIN, undefined, deps.measure);
      // a figure: a picture of its whole area (an empty one is clear), never cutting off what reaches past it
      const fb = frame && { x1: frame.x, y1: frame.y, x2: frame.x + frame.w, y2: frame.y + frame.h };
      const pic = fb ? { items: drawn?.items ?? [], box: drawn ? { x1: Math.min(fb.x1, drawn.box.x1), y1: Math.min(fb.y1, drawn.box.y1), x2: Math.max(fb.x2, drawn.box.x2), y2: Math.max(fb.y2, drawn.box.y2) } : fb } : drawn;
      if (!pic) return null;
      const png = await deps.png(d, pic, DOCX_DPI);
      return { png, svg: await shownSvg(pic, deps), w: pic.box.x2 - pic.box.x1, h: pic.box.y2 - pic.box.y1, x: pic.box.x1, y: pic.box.y1, ...(deps.chemdraw() ? { emf: await pictureEmfWithPictures(pic) } : {}) };
    },
    svgToPng: deps.svgToPng,
    ...(deps.pictureToPng ? { pictureToPng: deps.pictureToPng } : {}),
    ...(deps.cropPicture ? { cropPicture: deps.cropPicture } : {}),
    ...(deps.effectsPicture ? { effectsPicture: deps.effectsPicture } : {}),
    ...(deps.bakePicture ? { bakePicture: deps.bakePicture } : {}),
    ...(deps.fonts ? { fonts: deps.fonts } : {}),
    ...(deps.smiles ? { smiles: (contents: Contents, style: DocStyle) => deps.smiles!(structureDoc(contents, style)) } : {}),
    // structures as ChemDraw objects (Settings ▸ General)
    cdx: (contents, style, notes) => cdxmlToCdx(writeCdxml(structureDoc(contents, style), { name: 'Document drawing.cdxml', textMeasure: deps.cdxMeasure, cdx: true }), notes),
    get chemdrawObjects() { return deps.chemdraw(); },
  };
}

/**
 * A drawing's structures as SMILES (for a picture's alt text), or null when it has none, a label
 * isn't read as chemistry or a numbered repeat group is too large to draw out. Numbered repeat
 * groups are drawn out (drawnOutMolfile), so CH3–[CH2]4–CH3 is hexane, not the propane drawn.
 */
export async function drawingSmilesWith(d: Doc, molToSmiles: (molblock: string) => Promise<string | null>): Promise<string | null> {
  if (!d.atoms.size) return null;
  // (with its and/or stereo groups and Rac or Rel flag: a racemate's alt text is not one enantiomer's)
  const { molblock, unknownLabels, repeatLeft } = drawnOutMolfile(d, d.atoms.keys(), { species: allSpecies(d), enhanced: true });
  return unknownLabels.length || repeatLeft ? null : molToSmiles(molblock);
}
