// Getting a picture into an SI project's section (a table cell's, or a figure's): from a file,
// from the clipboard (a ChemDraw or Chemweave drawing is kept as an SVG with its CDXML beside it,
// a metafile as an SVG with the metafile beside it, as SI Assistant keeps pasted originals), from
// the drawing tools (a picture made here is drawn again from its CDXML) or from a compound of
// the project. Each gives the picture's path in the section's folder (images/…).

import type { Contents, Doc } from '../model';
import { pictureMime, printedAspect } from '../render/images';
import type { Pasted } from '../io/clipboard';
import type { DocStyle } from '../style';
import type { Made, SiProject, SiSection } from '../si/project';
import type { PictureEdit } from '../si/picture-edit';
import type { SiFolder } from '../si/folder';
import { journalOf, type UndoStep } from '../si/journal';

export interface SiPictureHost {
  project: SiProject;
  section: SiSection;
  flash(msg: string): void;
  pickFiles(label: string, exts: string[]): Promise<{ name: string; bytes: Uint8Array }[]>;
  /** Draw with the drawing tools, in `style` (else the project's). */
  editStructure(contents: Contents | null, title: string, done: (c: Contents | null) => void, style?: DocStyle): void;
  /** A drawing as an SVG picture and as CDXML (to draw it again), in `style` (else the project's), or null when it is empty. */
  drawingFiles(d: Contents | Doc, style?: DocStyle): { svg: string; cdxml: string } | null | Promise<{ svg: string; cdxml: string } | null>;
  /** A CDXML drawing (a picture's original) as a drawing, with the file's own style (bond length, label size). */
  contentsOfCdxml(text: string): { contents: Contents; style: DocStyle } | null;
  /** What is on the clipboard: from a paste event, or read (a Paste button). */
  readClipboard(e?: ClipboardEvent): Promise<Pasted>;
  /** One of the project's compounds with a structure, picked; null when cancelled. */
  pickCompound(): Promise<{ id: string; mol: string } | null>;
  contentsOf(mol: string): Contents | null;
}

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
/** A picture shown with the proportions it is printed with (printedAspect); '' leaves it as its pixels are. */
export function showAspect(img: HTMLImageElement, aspect: string): void {
  if (aspect) { img.style.aspectRatio = aspect; img.style.objectFit = 'fill'; }
}
export const PICTURE_MIME: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
const extOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

/** What a picture method gives with `deferWrite` starts with this: the picture is chosen, and written by `writePending` (in the change's own step of Undo). */
const PENDING_PICTURE = 'pending:';

/** Whether a step holds nothing but new files, some of them taken away again. */
function onlyNewFiles(s: UndoStep): boolean {
  const made = new Set<string>();
  return s.changes.every((c) => {
    if (c.kind === 'write') { made.add(c.path); return c.before === null; }
    const mine = made.has(c.from);
    made.add(c.to);
    return mine;
  });
}

/**
 * `f` (a picture written, and what shows it saved) as one step of Undo, run by `step`. When it
 * fails the step is taken back, so the picture doesn't stay in the folder with nothing showing it,
 * nor a step in Undo that does nothing to see. Its failure is the caller's to say.
 */
export async function pictureStep<T>(folder: SiFolder, step: (f: () => Promise<T>) => Promise<T>, f: () => Promise<T>): Promise<T> {
  const j = journalOf(folder);
  let mine: UndoStep | null = null;
  try {
    return await step(() => {
      mine = j?.openStep ?? null;
      if (mine) j?.mayTakeBack(mine);
      return f();
    });
  } catch (e) {
    // (only while it is still the last step, and holds nothing but new files: another box's save that landed in it
    // stays, and so does what can't be taken back, for Undo)
    if (mine && onlyNewFiles(mine)) await j?.takeBack(mine).catch(() => false);
    throw e;
  }
}

export class SiPictures {
  /**
   * `deferWrite`: the picture chosen is kept, not written, until `writePending` (a new figure:
   * the picture is written in the same step of Undo as the figure, so one Undo takes both out).
   */
  constructor(private host: SiPictureHost, private deferWrite = false) {}

  /** The pictures chosen and not written yet, by what they were given as (a second can be chosen while the first waits for its turn). */
  private pending = new Map<string, { name: string; bytes: Uint8Array; others: Record<string, Uint8Array> }>();
  private count = 0;

  private add(name: string, bytes: Uint8Array, others: Record<string, Uint8Array> = {}): Promise<string> {
    if (this.deferWrite) { const got = `${PENDING_PICTURE}${++this.count}:${name}`; this.pending.set(got, { name, bytes, others }); return Promise.resolve(got); }
    return this.host.project.addSectionPicture(this.host.section, name, bytes, others);
  }

  /** A picture chosen with `deferWrite` (`got`: what its method gave), written now: its path in the section's folder. With `made`, which gets the files written, it is kept, to be written again when the save it is part of fails. */
  writePending(got: string, made?: Made): Promise<string> {
    const p = this.pending.get(got);
    if (!p) return Promise.reject(new Error('No picture was chosen.'));
    if (!made) this.pending.delete(got);
    return this.host.project.addSectionPicture(this.host.section, p.name, p.bytes, p.others, made);
  }

  /** A picture file chosen (PNG, JPG, SVG or PDF); null when none was. */
  async fromFile(label: string): Promise<string | null> {
    const [f] = await this.host.pickFiles(label, ['png', 'jpg', 'jpeg', 'svg', 'pdf']);
    return f ? this.add(f.name, f.bytes) : null;
  }

  /** A drawing kept as SVG, with its CDXML beside it; null when it is empty. */
  async fromDrawing(d: Contents | Doc, name = 'structure.svg', style?: DocStyle): Promise<string | null> {
    const files = await this.host.drawingFiles(d, style);
    if (!files) { this.host.flash('Nothing was drawn, so nothing was changed.'); return null; }
    return this.add(name, enc(files.svg), { cdxml: enc(files.cdxml) });
  }

  /** A pasted drawing or picture; null for anything else on the clipboard. */
  async fromPasted(p: Pasted): Promise<string | null> {
    if (p.kind === 'drawing') return this.fromDrawing(p.doc, 'pasted picture.svg');
    if (p.kind !== 'picture') return null;
    if (p.mime === 'image/png' || p.mime === 'image/jpeg') return this.add(`pasted picture.${p.mime === 'image/png' ? 'png' : 'jpg'}`, p.bytes);
    if (p.mime === 'image/svg+xml') return this.add('pasted picture.svg', p.bytes);
    if (p.mime === 'image/x-emf') {
      const { emfToSvg } = await import('../render/emf-read');
      const svg = emfToSvg(p.bytes)?.svg;
      if (svg) return this.add('pasted picture.svg', enc(svg), { emf: p.bytes });
    }
    const png = await toPng(p.bytes, p.mime);
    if (png) return this.add('pasted picture.png', png);
    this.host.flash('This picture could not be read.');
    return null;
  }

  /** The clipboard read (a Paste button): its picture, or null with a message. */
  async fromClipboard(): Promise<string | null> {
    let p: Pasted;
    try { p = await this.host.readClipboard(); } catch (e) { this.host.flash(`The clipboard could not be read: ${e instanceof Error ? e.message : String(e)}`); return null; }
    return this.fromRead(p);
  }

  /** What a Paste button read from the clipboard: its picture, or null with a message (also when it holds only text). */
  async fromRead(p: Pasted): Promise<string | null> {
    const got = await this.fromPasted(p);
    if (!got && p.kind !== 'picture') this.host.flash('The clipboard has no picture or drawing. Copy a structure in ChemDraw or Chemweave, or a picture, first.');
    return got;
  }

  /**
   * Draw with the drawing tools: the picture `current` again when it was drawn here, else a new
   * drawing. A picture drawn again keeps its own style (a ChemDraw drawing pasted at 70% has
   * smaller labels than the project's style): drawn in the project's, its labels would grow
   * against its bonds, in the drawing window and in the picture saved after.
   */
  draw(current: string, title: string): Promise<string | null> {
    const again = current ? current.replace(/\.[^./]+$/, '.cdxml') : '';
    return (again && again !== current ? this.host.project.readSectionFile(this.host.section, again) : Promise.resolve(null)).then((bytes) => new Promise((done) => {
      const read = bytes ? this.host.contentsOfCdxml(new TextDecoder().decode(bytes)) : null;
      if (current && !read) this.host.flash('This picture wasn’t drawn here, so you start a new drawing; it replaces the picture when you finish.');
      this.host.editStructure(read?.contents ?? null, title, (got) => {
        if (!got || (!got.atoms.length && !got.arrows.length && !got.captions.length && !got.shapes.length)) { done(null); return; }
        // (a picture that can't be written is said, and the command goes on as if it was cancelled, not left waiting)
        void this.fromDrawing(got, undefined, read?.style).then(done, (e: unknown) => { this.host.flash(`The drawing could not be saved: ${e instanceof Error ? e.message : String(e)}`); done(null); });
      }, read?.style);
    }));
  }

  /** A compound's structure picked; with its id, to mention it under the picture. */
  async fromCompound(): Promise<{ rel: string; id: string } | null> {
    const got = await this.host.pickCompound();
    if (!got) return null;
    const contents = this.host.contentsOf(got.mol);
    if (!contents) { this.host.flash('That compound’s structure could not be read.'); return null; }
    const rel = await this.fromDrawing(contents);
    return rel ? { rel, id: got.id } : null;
  }

  /** A preview of a section's picture (an <img>, or its name for a PDF or one that is missing); `edit`: a figure's, shown cropped and turned. */
  preview(rel: string, urls: string[], maxPx?: { w: number; h: number }, widthCm = 0, edit: PictureEdit | null = null): HTMLElement {
    const box = document.createElement('div');
    box.className = 'si-tpic';
    const name = rel.slice(rel.lastIndexOf('/') + 1);
    const mime = PICTURE_MIME[extOf(rel)];
    if (!mime) { box.textContent = `[${name}]`; return box; }
    void this.host.project.readSectionFile(this.host.section, rel).then(async (bytes) => {
      if (!bytes) { box.textContent = `[missing: ${name}]`; box.classList.add('si-missing'); return; }
      let data: Uint8Array = bytes, type = mime;
      // (cropped and turned as it prints, at a size the page shows; the whole picture when that can't be done)
      if (edit) {
        const got = await (await import('./si-crop')).editedPicture(rel, bytes, edit, Math.max(maxPx?.w ?? 0, maxPx?.h ?? 0, 400) * 2).catch(() => null);
        if (got) { data = got.bytes; type = got.mime; }
      }
      // (the editor repainted or left the page while the file was read: no URL is made to be forgotten)
      if (Object.isFrozen(urls)) return;
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
      urls.push(url);
      const img = document.createElement('img');
      img.src = url;
      img.alt = name;
      showAspect(img, printedAspect(data, pictureMime(name, data) ?? type));
      if (maxPx) { img.style.maxWidth = `${maxPx.w}px`; img.style.maxHeight = `${maxPx.h}px`; }
      // (about the printed size, at half of it in a table's grid)
      if (widthCm > 0) img.style.width = `${Math.round((widthCm / 2.54) * 96 * (maxPx ? 1 : 0.5))}px`;
      box.append(img);
    });
    return box;
  }
}

/** A picture the browser can show (a bitmap) as PNG bytes. */
export async function toPng(bytes: Uint8Array, mime: string): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
