// File > Import > Import Structures: from a picture (a photo or scan of a hand drawing, a screenshot, a
// figure), from the clipboard, or from a PDF. Chooses the reader (the one on this computer, the
// person's AI model, or asks to download the first), then opens the review screen.

import { ask } from './ask';
import { pictureKeeper } from './kept-pictures';
import { openReview, pixelsPng, type FoundPicture } from './import-review';
import { pickDrawings, type PagePreview } from './import-pick';
import { canReadHere, cancelPack, downloadPack, localReader, packReady, readWithAi, PACK_MB, type ReadResult } from '../recognise/reader';
import { checkRead, type Checked, type Engine } from '../recognise/check';
import { afterSmiles, closedSmiles } from '../chem/reaction-io';
import { engineDownText } from '../chem/engine-down';
import { cleanPhoto, shrinkTo, viewPixels, whitePaper, type PictureView, type Pixels } from '../recognise/picture';
import { findDrawings, isProse, type Box } from '../recognise/find';
import { pageInkOf } from '../recognise/leftover';
import { aiName, aiReady, type AiPrefs } from '../ai/link';
import { fromDataUrl, imageSize } from '../render/images';
import { pdfTask } from '../render/pdfjs';
import { drawnPixels, isDrawnPicture } from './drawn-pixels';
import { fxPng, hasFx, hidesPart } from '../render/picture-fx';
import { flipsFreely, type Shape } from '../model';
import { shapeTurn } from '../objects';
import type { DocStyle } from '../style';
import type { Pasted } from '../io/clipboard';

export interface ImportHost {
  style: () => DocStyle;
  /** The chemistry engine: `error` says why it failed for good, when it has. */
  chem: Engine & { ready: boolean; error?: string };
  ai: () => AiPrefs;
  flash: (msg: string, ms?: number) => void;
  place: (chosen: { result: ReadResult; checked: Checked }[]) => void;
}

/** A picture's pixels, at most `most` pixels on its longer side. */
export async function decodePicture(bytes: Uint8Array, mime: string, most = 2000): Promise<Pixels | null> {
  // (a drawing, SVG or EMF, is drawn rather than decoded: createImageBitmap can't take either)
  if (isDrawnPicture(mime)) return drawnPixels(bytes, mime, most).then((p) => p && shrinkTo(p, most));
  try {
    // a big scan or photo is decoded already shrunk, away from the page (it froze the window for seconds),
    // the longer side to `most`; shrinkTo below still has the last word (a photo turned by its EXIF)
    const size = imageSize(bytes, mime);
    const k = size ? most / Math.max(size.w, size.h) : 1;
    const shrunk: ImageBitmapOptions = k < 1 ? { ...(size!.w >= size!.h ? { resizeWidth: most } : { resizeHeight: most }), resizeQuality: 'high' } : {};
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }), shrunk);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const d = ctx.getImageData(0, 0, c.width, c.height);
    return shrinkTo({ width: d.width, height: d.height, data: d.data }, most);
  } catch {
    return null;
  }
}

/** Which reader to use: the one here (downloading it first, if the person agrees), the AI model, or none. */
async function chooseReader(host: ImportHost, preferAi: boolean): Promise<'here' | 'ai' | null> {
  const ai = host.ai();
  const linked = await aiReady(ai).catch(() => false);
  if (linked && preferAi) return 'ai';
  if (canReadHere && await packReady()) return 'here';
  if (!canReadHere) {
    if (linked) return 'ai';
    await ask('Import Structures', [], { noCancel: true, note: 'In the browser, structures are read by an AI model you link: set one up in Edit ▸ Settings ▸ AI and Online. The desktop app can also read them on your computer, with nothing sent anywhere.' });
    return null;
  }
  const r = await ask('Import Structures', linked ? [{ name: 'how', label: 'Read with', value: 'here', options: [
    { value: 'here', label: `The structure reader on this computer (download about ${PACK_MB} MB once)` },
    { value: 'ai', label: `${aiName(ai)} (sends the pictures to it)` },
  ] }] : [], {
    ok: linked ? 'Continue' : 'Download',
    note: `The structure reader runs on this computer, so nothing is sent anywhere. It needs a one-time download of about ${PACK_MB} MB (the MolScribe model, MIT license).`,
  });
  if (!r) return null;
  if (r.how === 'ai') return 'ai';
  return await downloadReader() ? 'here' : null;
}

/** Download the reader on this computer, with a progress window and Cancel; true when it is ready. */
async function downloadReader(): Promise<boolean> {
  const d = document.createElement('dialog');
  // (a download in progress: a click outside the window doesn't mean Cancel)
  d.dataset.outsideClick = 'keep';
  d.className = 'ask';
  const bar = document.createElement('progress');
  bar.max = 1;
  bar.value = 0;
  bar.style.width = '100%';
  const h = document.createElement('h2');
  h.textContent = 'Downloading the structure reader…';
  // Cancel (or Esc) drops the download; what was fetched of a file is fetched again next time
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const buttons = document.createElement('p');
  buttons.className = 'ask-buttons';
  buttons.append(cancel);
  d.append(h, bar, buttons);
  let cancelled = false;
  const stop = () => { if (cancelled) return; cancelled = true; cancel.disabled = true; h.textContent = 'Stopping the download…'; void cancelPack().catch(() => {}); };
  cancel.addEventListener('click', stop);
  d.addEventListener('cancel', (e) => { e.preventDefault(); stop(); });
  document.body.append(d);
  d.showModal();
  try {
    await downloadPack((share) => { bar.value = share; });
    return true;
  } catch (e) {
    if (cancelled) return false;
    // (the progress window closed first: `finally` runs only after the error window is answered, which would leave it open behind)
    d.close();
    d.remove();
    await ask('Import Structures', [], { noCancel: true, note: 'The structure reader could not be downloaded: ' + (e instanceof Error ? e.message : String(e)) });
    return false;
  } finally {
    d.close();
    d.remove();
  }
}

/**
 * Read the pictures and open the review screen. Photos of hand drawings go to the linked AI model
 * first, when there is one: the reader on this computer was trained on printed drawings and reads
 * few hand drawings right (about 1 in 10 on the DECIMER hand-drawn set; Claude about 3 in 4).
 */
export async function importPictures(host: ImportHost, found: FoundPicture[], o: { title: string; note: string; tickDoubtful: boolean; photo: boolean; hideJunk?: boolean }): Promise<void> {
  if (!found.length) { host.flash('No pictures to read.'); return; }
  if (!host.chem.ready) { host.flash(engineDownText(host.chem)); return; }
  const how = await chooseReader(host, o.photo);
  if (!how) return;
  await review(host, how, found, o);
}

type ReviewText = { title: string; note: string; tickDoubtful: boolean; photo: boolean; hideJunk?: boolean };

/** The review screen, reading `found` with `how` (and the other reader one click away, when there is one). */
async function review(host: ImportHost, how: 'here' | 'ai', found: FoundPicture[], o: ReviewText): Promise<void> {
  const ai = host.ai();
  const linked = await aiReady(ai).catch(() => false);
  const here = canReadHere && await packReady();
  // the reader on this computer gets a cleaned-up photo; an AI model sees the picture as it is
  const local = (p: Pixels) => localReader.read(o.photo ? cleanPhoto(p) : p);
  const viaAi = (p: Pixels) => readWithAi(ai, pixelsPng(p));
  openReview({
    title: o.title,
    note: o.note,
    found,
    read: how === 'here' ? local : viaAi,
    ...(how === 'here' && linked ? { alt: { name: aiName(ai).split(',')[0].replace(/ \(.*\)$/, ''), read: viaAi, sends: true } } : {}),
    ...(how === 'ai' && here ? { alt: { name: 'This Computer', read: local, sends: false } } : {}),
    check: (r) => checkRead(r, host.style(), host.chem),
    typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
    tickDoubtful: o.tickDoubtful,
    hideJunk: o.hideJunk,
    place: host.place,
  });
}

async function noReader(): Promise<void> {
  await ask('Import Structures', [], { noCancel: true, note: 'In the browser, structures are read by an AI model you link: set one up in Edit ▸ Settings ▸ AI and Online. The desktop app can also read them on your computer, with nothing sent anywhere.' });
}

/** Whether anything here can read structures (asked before a PDF's pages are searched); says how to get one when not. */
export async function canReadStructures(host: ImportHost): Promise<boolean> {
  if (canReadHere || await aiReady(host.ai()).catch(() => false)) return true;
  await noReader();
  return false;
}

/**
 * File > Import > Import Structures from PDF, once the drawings are found (on this computer: nothing is sent
 * to find them): the pages are shown with each drawing outlined, the person ticks the ones to read,
 * and only those are read, by their AI model (when linked) or the reader on this computer.
 */
export async function importPdfDrawings(host: ImportHost, found: FoundPicture[], pages: PagePreview[], o: ReviewText & { file: string }): Promise<void> {
  if (!host.chem.ready) { host.flash(engineDownText(host.chem)); return; }
  const ai = host.ai();
  const linked = await aiReady(ai).catch(() => false);
  const ready = canReadHere && await packReady();
  const readers: { value: string; label: string }[] = [];
  if (linked) readers.push({ value: 'ai', label: aiName(ai) });
  if (canReadHere) readers.push({ value: 'here', label: ready ? 'This computer (nothing sent)' : `This computer (downloads about ${PACK_MB} MB once)` });
  if (!readers.length) { await noReader(); return; }
  const picked = await pickDrawings({
    title: o.title,
    note: `${o.file}: the drawings found on each page are outlined. Click one to check it or clear it; only the checked ones are read.`,
    pages,
    found,
    readers,
  }).finally(() => { freePages(pages); });
  if (!picked || !picked.chosen.length) return;
  const how = picked.reader === 'ai' ? 'ai' : 'here';
  if (how === 'here' && !ready && !await downloadReader()) return;
  await review(host, how, picked.chosen, o);
}

/** A picture to read, with its crop and orientation when it comes from the drawing. */
export interface PictureFile extends PictureView { name: string; bytes: Uint8Array; mime: string }

/**
 * The pictures selected in the drawing, each with its visible crop and orientation, and as it is shown: a picture cut
 * to a shape (Crop to Shape) or changed by Picture Format is read with that worked in, so what the shape hides is never
 * read or sent to an AI model. One cut to a shape that can't be worked out here is not read at all.
 */
export async function selectedPictures(shapes: Shape[], shown: (s: Shape) => Promise<Uint8Array | null> = (s) => fxPng(s)): Promise<PictureFile[]> {
  const pics = shapes.filter((s): s is Shape & { src: string } => s.kind === 'picture' && !!s.src);
  const out: PictureFile[] = [];
  for (const [i, s] of pics.entries()) {
    const flips = flipsFreely(s);
    let file: { mime: string; bytes: Uint8Array } = fromDataUrl(s.src);
    if (hasFx(s.fx)) {
      const png = await shown(s).catch(() => null);
      // (the picture as shown is the same size as its own, so its crop still fits it)
      if (png) file = { mime: 'image/png', bytes: png };
      else if (hidesPart(s.fx)) file = { mime: 'image/png', bytes: new Uint8Array() };
    }
    out.push({
      name: pics.length > 1 ? `Picture ${i + 1}` : 'Selected picture',
      ...file,
      ...(s.crop ? { crop: { ...s.crop } } : {}),
      rot: shapeTurn(s),
      flipH: flips && s.flipH,
      flipV: flips && s.flipV,
    });
  }
  return out;
}

/** The largest a picture is decoded at, on its longer side, for a crop to keep its detail (memory stays bounded). */
const MOST_DECODE = 4096;

/**
 * Read only the pixels the crop leaves visible, with the flips and rotation applied.
 * Null when it can't be read, 'too large' when the result is too large to make. A small crop of a
 * large picture is decoded larger, so the part shown keeps up to 2000 pixels on its longer side.
 */
export async function picturePixels(p: PictureFile, decode: (bytes: Uint8Array, mime: string, most?: number) => Promise<Pixels | null> = decodePicture): Promise<Pixels | 'too large' | null> {
  const c = p.crop;
  const part = (a: number | undefined, b: number | undefined) => { const v = 1 - (Number.isFinite(a) ? a! : 0) - (Number.isFinite(b) ? b! : 0); return v > 0 ? v : 1; };
  // (the part shown's longer side as a share of the picture's longer side: from the picture's own size where it can be read)
  const size = c ? imageSize(p.bytes, p.mime) : null;
  const fw = c ? part(c.l, c.r) : 1, fh = c ? part(c.t, c.b) : 1;
  const frac = !c ? 1 : size && size.w > 0 && size.h > 0 ? Math.max(fw * size.w, fh * size.h) / Math.max(size.w, size.h) : Math.max(fw, fh);
  const most = frac < 1 ? Math.min(MOST_DECODE, Math.ceil(2000 / frac)) : 2000;
  const px = await decode(p.bytes, p.mime, most);
  const view = px && viewPixels(px, p);
  if (px && !view) return 'too large';
  // (the part shown, at most 2000 pixels on its longer side, as a whole picture is read)
  return view && (most > 2000 ? shrinkTo(view, 2000) : view);
}

/**
 * What Paste Picture as Structure reads from the clipboard: its picture, or what to tell the person
 * when there is none (a structure copied here or from a drawing program is already a structure:
 * Paste places it).
 */
export function pastedPictureToRead(p: Pasted | null): { bytes: Uint8Array; mime: string } | string {
  if (p?.kind === 'picture') return { bytes: p.bytes, mime: p.mime };
  if (p?.kind === 'drawing') return 'The clipboard holds a structure, not a picture: use Paste to place it.';
  return 'Copy a picture of a structure first (a screenshot works), then use this again.';
}

/** File > Import > Import Structures from Picture (or Paste Picture as Structure): the pictures read, and the review screen. */
export async function importPictureFiles(host: ImportHost, pics: PictureFile[]): Promise<void> {
  if (!pics.length) return;
  const found: FoundPicture[] = [], keep = pictureKeeper();
  host.flash(pics.length === 1 ? 'Reading the picture…' : 'Reading the pictures…');
  for (const p of pics) {
    const px = await picturePixels(p);
    if (px === 'too large') host.flash(`${p.name} is too large to read as it is cropped; crop it closer to the drawing.`);
    else if (px) found.push({ where: p.name, pixels: await keep(px) });
    else if (p.mime === 'image/x-emf') host.flash(`${p.name} is a Windows metafile (EMF) whose drawing can't be shown here. Save or copy it as a PNG picture and try again.`, 8000);
    else host.flash(`${p.name} can't be read as a picture.`);
  }
  // none could be read: the message naming the file stays
  if (!found.length) return;
  await importPictures(host, found, {
    title: 'Import Structures from Picture',
    note: 'Photos and scans of hand drawings work best with dark lines on plain paper, one structure to a picture. Check each structure against its picture before you place it: fix the SMILES, or clear it.',
    tickDoubtful: true,
    photo: true,
  });
}

/** A small picture of a page for the pick screen (a JPEG, as an object URL; revoke it when done). */
async function pagePicture(page: HTMLCanvasElement): Promise<string> {
  const k = Math.min(1, 900 / page.width);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(page.width * k));
  c.height = Math.max(1, Math.round(page.height * k));
  c.getContext('2d')!.drawImage(page, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  return blob ? URL.createObjectURL(blob) : c.toDataURL('image/jpeg', 0.85);
}

/** Lets go of the pages' pictures, which are no longer shown. */
function freePages(pages: PagePreview[]): void {
  for (const p of pages) if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
}

/** Pages read at most in one go (a thesis is read a part at a time). */
export const MOST_PAGES = 40;

/** Pixels a page is drawn in at most (a poster), and on its longer side: canvases larger than this can't be made everywhere. */
const MOST_PIXELS = 16e6, MOST_SIDE = 8000;

/**
 * How large a page of `w` × `h` points is drawn (about 150 dots to the inch: structures come out a few
 * hundred pixels across, as the reader likes; less on a poster), and how far apart two strokes can be and
 * still be one drawing, in pixels: a set distance on the page (a letter page's width / 120), not a share of its width.
 */
export function pageRender(w: number, h: number): { scale: number; gap: number } {
  const scale = Math.min(2, Math.sqrt(MOST_PIXELS / (w * h)), MOST_SIDE / Math.max(w, h));
  return { scale, gap: Math.max(1, Math.round((612 / 120) * scale)) };
}

/**
 * The drawings on the pages of a PDF, as pictures (pages from `first` to `last`, from 1). `leftOut`:
 * the pages with a picture that could not be decoded, so nothing on it was looked at.
 */
export async function pdfDrawings(bytes: Uint8Array, pick: (pages: number) => Promise<[number, number] | null>, progress: (msg: string) => void): Promise<{ found: FoundPicture[]; pages: PagePreview[]; leftOut: number[] } | null> {
  const { pdfjs, task, leftOut: lacks } = await pdfTask(bytes);
  const pages: PagePreview[] = [];
  try {
    const pdf = await task.promise;
    const range = pdf.numPages > 1 ? await pick(pdf.numPages) : [1, 1] as [number, number];
    if (!range) return null;
    const found: FoundPicture[] = [], keep = pictureKeeper();
    const leftOut: number[] = [];
    for (let n = range[0]; n <= range[1]; n++) {
      progress(`Looking for structures on page ${n} of ${range[1]}…`);
      const page = await pdf.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const { scale, gap } = pageRender(size.width, size.height);
      const view = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(view.width);
      canvas.height = Math.ceil(view.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: view }).promise;
      if (await lacks(page)) leftOut.push(n);
      const text = await page.getTextContent();
      const prose: Box[] = [], labels: Box[] = [];
      for (const it of text.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const t = pdfjs.Util.transform(view.transform, it.transform);
        const size = Math.hypot(t[2], t[3]);
        (isProse(it.str) ? prose : labels).push({ x: t[4], y: t[5] - size, w: it.width * view.scale, h: size * 1.25 });
      }
      const w = canvas.width, h = canvas.height;
      const ink = pageInkOf(ctx.getImageData(0, 0, w, h), gap);
      const boxes = findDrawings(ink, w, h, prose, gap, labels);
      for (const [k, b] of boxes.entries()) {
        const pad = 6;
        const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad), bw = Math.min(w - x, b.w + 2 * pad), bh = Math.min(h - y, b.h + 2 * pad);
        const d = ctx.getImageData(x, y, bw, bh);
        found.push({ where: boxes.length > 1 ? `Page ${n}, ${k + 1}` : `Page ${n}`, pixels: await keep(whitePaper({ width: d.width, height: d.height, data: d.data })), page: n, box: { x, y, w: bw, h: bh } });
      }
      if (boxes.length) pages.push({ n, url: await pagePicture(canvas), width: w, height: h });
      page.cleanup();
    }
    return { found, pages, leftOut };
  } catch (e) {
    // (the pictures of the pages read before the one that failed are shown nowhere)
    freePages(pages);
    throw e;
  } finally {
    void task.destroy();
  }
}

/**
 * Make Editable (Document mode): one picture of a structure read, by the reader on this computer
 * when it is ready (nothing sent), else the AI model linked, else after asking to download the
 * reader. Null when nothing can read it or the person stopped; an error is said in a message.
 */
/** Read a picture with the reader on this computer, only when it is set up already: no questions and no messages (null otherwise). */
export async function readHereQuietly(p: Pixels): Promise<{ result: ReadResult; molblock: null } | null> {
  if (!canReadHere || !(await packReady().catch(() => false))) return null;
  try { return { result: await localReader.read(p), molblock: null }; } catch { return null; }
}

export async function readForEditing(host: ImportHost, p: Pixels): Promise<{ result: ReadResult; molblock: string | null } | null> {
  if (!host.chem.ready) { host.flash(engineDownText(host.chem)); return null; }
  const how = await chooseReader(host, false);
  if (!how) return null;
  host.flash(how === 'here' ? 'Reading the picture…' : `Reading the picture with ${aiName(host.ai()).split(',')[0]}…`, 60000);
  try {
    const result = how === 'here' ? await localReader.read(p) : await readWithAi(host.ai(), pixelsPng(p));
    // (part of an answer is not drawn: there is no window here to say what was left out)
    const smiles = result.kind === 'smiles' ? closedSmiles(result.smiles) : '', molblock = smiles && !afterSmiles(smiles) ? await host.chem.smilesToMol(smiles) : null;
    return { result, molblock };
  } catch (e) {
    host.flash(`The picture could not be read: ${e instanceof Error ? e.message : String(e)}`, 8000);
    return null;
  }
}
