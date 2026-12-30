// File > Export > Batch Convert: many drawings or structure files turned into one other format at
// once (CDXML, CDX, molfile, SVG, PNG or a SMILES list), saved in a zip or a folder. Each record of
// an SD file and each line of a SMILES file becomes a file of its own.

import { flatten3D, flattenEach } from './molfile-3d';
import { Doc } from '../model';
import type { DocStyle } from '../style';
import { chemDrawNotes, readCdxml } from './cdxml';
import { writeCdxml } from './cdxml-write';
import { fitsInside, pngWithDrawing, svgWithDrawing } from './picture-drawing';
import { embedDrawingOf, snapshotOf } from './picture-embed';
import { STEREO_LEFT_OUT, stereoReady } from '../chem/off-screen-stereo';
import { cdxmlToCdx, chemDrawText } from './cdx';
import { smilesMolfile } from '../chem/molfile';
import { smilesOfPolymer } from '../chem/polymer-smiles';
import { isDeviceName } from '../si/ids';
import { pathKey } from './same-path';
import { cxLeftOutNote, cxMatch } from '../chem/reaction-io';
import { addQueryCounts, chemFormatOf, drawingSpecies, flattenScene, molfileToSave, molNoteSentences, queryNotes, readScene, sceneToDoc, SOLID_FORMATS, type FScene, type MolNoteSource, type QueryCounts } from './chem-formats';
import { recordPicture, pictureCanvas, canvasPng, pictureSvgToShare, holdsCroppedPicture, dropUnreadFx, unreadFxPictures, EXPORT_MAX_SIDE, EXPORT_MAX_PIXELS } from '../render/picture';
import { pngWithDpi } from '../render/emf-read';
import { fxPicturesReady } from '../render/picture-fx';
import { decodedPictures, unreadFills } from '../render/fx-ready';
import { picturesDecoded } from '../render/images';
import { trimEndChars } from '../text/space-runs';
import { fullTitleTags, sdItems, unguarded } from './sd-text';

export type BatchFormat = 'cdxml' | 'cdx' | 'mol' | 'svg' | 'png' | 'smi';

/** What can be read: ChemDraw drawings, molfiles, SD files, SMILES lists, and RXN, Marvin, Ketcher, CML and ChemDoodle files. */
export const BATCH_INPUTS = ['cdxml', 'cdx', 'mol', 'sdf', 'sd', 'smi', 'smiles', 'rxn', 'mrv', 'ket', 'cml', 'json'];

export const BATCH_FORMATS: { value: BatchFormat; label: string }[] = [
  { value: 'cdxml', label: 'CDXML (ChemDraw XML, opens here and in ChemDraw)' },
  { value: 'cdx', label: 'CDX (binary ChemDraw)' },
  { value: 'mol', label: 'Molfile (V2000, for databases and other programs)' },
  { value: 'svg', label: 'SVG picture (stays sharp)' },
  { value: 'png', label: 'PNG picture' },
  { value: 'smi', label: 'SMILES list (one file: SMILES and name on each line)' },
];

export interface BatchItem { name: string; doc: Doc }

export interface BatchDeps {
  /** The style molfiles and SMILES are drawn in (the current drawing style). */
  style: DocStyle;
  smilesToMol(smiles: string): Promise<string | null>;
  molToSmiles(molblock: string): Promise<string | null>;
  /** A 3-D molfile laid out flat with its stereochemistry kept (src/io/molfile-3d.ts); left out where there is no engine. */
  flatten3D?(molblock: string): Promise<string | null>;
  /** How far laying out an SD file's 3-D records has got (flattenProgressNote says when to show it). */
  progress?(done: number, total: number): void;
}

/**
 * Where a record's "M  END" line ends, or -1 when it has none. The first three lines (the title, the
 * program line and the comment) are passed over, so "M  END" written in a title doesn't end the record.
 */
export function molblockEnd(body: string): number {
  let at = 0;
  for (let i = 0; i < 3; i++) {
    const nl = body.indexOf('\n', at);
    if (nl < 0) return -1;
    at = nl + 1;
  }
  const m = /^M {2}END/m.exec(body.slice(at));
  return m ? at + m.index + 6 : -1;
}

/**
 * The records of an SD file, each with the name on its first line (or "" when it has none). A
 * record with no "M  END" (cut short, or only data fields) comes with an empty molblock, so it is
 * counted as one that can't be read (review F533); only blank text between records is passed over.
 */
export function splitSdf(text: string): { name: string; molblock: string }[] {
  const out: { name: string; molblock: string }[] = [], read: { title: string; data: [string, string][] }[] = [];
  const named = text.includes('<Full Name');
  // (a record's first line, its name, may be blank, so only the line ending after $$$$ goes)
  for (const body of text.replace(/\r\n?/g, '\n').split(/^\$\$\$\$[ \t]*\n?/m)) {
    const end = molblockEnd(body);
    if (end < 0) { if (body.trim()) out.push({ name: body.split('\n')[0].trim(), molblock: '' }); continue; }
    const molblock = body.slice(0, end) + '\n';
    const name = molblock.split('\n')[0].trim();
    out.push({ name, molblock });
    read.push({ title: name, data: named ? sdItems(body.slice(end).split('\n')).map((x) => [x.name, x.value]) : [] });
  }
  // (a name cut to fit its title line is whole in an item of its own: sd-text.ts)
  const tags = fullTitleTags(read), records = out.filter((r) => r.molblock);
  tags.forEach((tag, k) => { if (tag !== undefined) records[k].name = unguarded(read[k].data.find(([n]) => n === tag)![1]); });
  return out;
}

/** A text file's lines, whichever way they end: \r\n (Windows), \n, or \r alone (old Mac programs). */
export const fileLines = (text: string): string[] => text.split(/\r\n?|\n/);

/** The lines of a SMILES file: the SMILES, then an optional name after a space or tab. */
export function splitSmilesList(text: string): { name: string; smiles: string }[] {
  return fileLines(text).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    // (a CXSMILES's |…| block, after a space, is part of the SMILES, as RDKit's SMILES reader takes it)
    .map((l) => {
      const cx = cxMatch(l);
      // (a field of a block has a colon, or is $atom labels$, (coordinates), r or abs: ChemAxon Extended SMILES: bars round
      // anything else, "| 5 g |", are a remark, kept with the name)
      const block = cx && (!cx[2].trim() || /:|(?:^|,)\s*(?:\(|\$[^$]*\$|(?:r|abs)\s*(?:,|$))/.test(cx[2]));
      // (an empty block says nothing of the structure: smilesNamed puts one before a name that starts with a bar)
      if (cx && block && !cx[2].trim() && /^\s+\|/.test(cx[3])) return { smiles: cx[1], name: cx[3].trim() };
      if (cx && block && !/^\S/.test(cx[3])) return { smiles: `${cx[1]} |${cx[2]}|`, name: cx[3].trim() };
      const m = /^(\S+)(?:\s+(\S[^]*))?$/.exec(l)!;
      return { smiles: m[1], name: (m[2] ?? '').trim() };
    })
    .filter((x) => !/^smiles$/i.test(x.smiles));
}

/** For each set of names used, the next number to try for each name (so many equal names don't each count up from 2). */
const nextNumber = new WeakMap<Set<string>, Map<string, number>>();

/** A file name safe on Windows and Mac, made different from the ones used already. */
export function uniqueName(stem: string, ext: string, used: Set<string>): string {
  // (cut to length first, so no dot or space is left at the end; a device name gets a _ before it; review F534)
  // (and to 220 bytes: a name has room for 255 on Linux, where a letter of some scripts takes three; the rest is for the number and the extension)
  let clean = '', bytes = 0;
  for (const ch of stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120)) { const n = ch.codePointAt(0)!; if (n >= 0xd800 && n <= 0xdfff) continue; if ((bytes += n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4) > 220) break; clean += ch; }
  clean = trimEndChars(clean, '. ') || 'structure';
  // (Windows' device names, as an SI project's: CLOCK$, CONIN$, COM¹ and the rest, si/ids.ts)
  if (isDeviceName(clean.trimStart())) clean = `_${clean}`;
  let name = `${clean}.${ext}`;
  const key = name.toLowerCase();
  let next = nextNumber.get(used);
  if (!next) nextNumber.set(used, (next = new Map()));
  // (counting on from the number the last name like this one got; review F535)
  for (let i = next.get(key) ?? 2; used.has(name.toLowerCase()); i++) { name = `${clean} (${i}).${ext}`; next.set(key, i + 1); }
  used.add(name.toLowerCase());
  return name;
}

/**
 * As uniqueName, and also not the name of a file already in the folder written to (`taken` says
 * whether one is), so converting into a folder never writes over a file there: the new file
 * gets a " (2)" name instead. A folder that can't be checked (`taken` fails) stops it, with why.
 * Given the `folder`, the name is also held from other conversions into it until releaseBatchName.
 */
export async function freeBatchName(stem: string, ext: string, used: Set<string>, taken: (name: string) => Promise<boolean>, folder = ''): Promise<string> {
  for (let tries = 0; tries < 10000; tries++) {
    const name = uniqueName(stem, ext, used);
    // (a name another conversion running now into the same folder has chosen and not yet written is
    // taken too: each run's own `used` doesn't know the other's, and the folder doesn't show it yet.
    // Held only for a folder named, whose writer says with releaseBatchName when it is written)
    const key = folder ? claimKey(folder, name) : null;
    if (key !== null && claimed.has(key)) continue;
    if (key !== null) claimed.add(key);
    let free: boolean;
    try { free = !(await taken(name)); } catch (e) { if (key !== null) claimed.delete(key); throw e; }
    if (free) return name;
    if (key !== null) claimed.delete(key);
  }
  throw new Error(`every name for ${stem}.${ext} is taken in the folder`);
}

/**
 * Write one converted file into `folder` under a free name (freeBatchName's), only as a new file
 * (`write` saves with createNew): when the file system says one of that name is there already,
 * which the name hold can't know when the folder is reached by two paths (a mapped drive and its
 * network path, a symbolic link) or another window writes into it, the next name is tried.
 * Returns the name written.
 */
export async function writeNewBatchFile(stem: string, ext: string, used: Set<string>, taken: (name: string) => Promise<boolean>, folder: string, write: (name: string) => Promise<void>, thereAlready: (e: unknown) => boolean): Promise<string> {
  // bounded: 10000 names, as freeBatchName tries
  for (let tries = 0; tries < 10000; tries++) {
    const name = await freeBatchName(stem, ext, used, taken, folder);
    try {
      await write(name);
      return name;
    } catch (e) {
      if (!thereAlready(e)) throw e;
    } finally {
      releaseBatchName(folder, name);
    }
  }
  throw new Error(`every name for ${stem}.${ext} is taken in the folder`);
}

/** Names freeBatchName has handed out whose files aren't written yet, by folder. */
const claimed = new Set<string>();
// (the folder as two spellings of it share it: C:\\Out and c:/out/ are one folder)
const claimKey = (folder: string, name: string) => `${pathKey(folder)}\u0000${name.toLowerCase()}`;

/** Say that the file freeBatchName named in `folder` is written (or won't be): the folder itself now says whether it is taken. */
export function releaseBatchName(folder: string, name: string): void {
  claimed.delete(claimKey(folder, name));
}

const stemOf = (file: string) => file.replace(/\.[^.\\/]+$/, '');
const extensionOf = (file: string) => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';

function molDoc(molblock: string, style: DocStyle, fromFile = false, query?: QueryCounts, lost?: { atoms: number }): Doc | null {
  return sceneDoc('x.mol', molblock, style, fromFile, query, lost);
}

/**
 * A molfile (V2000 or V3000), RXN, Marvin, Ketcher, CML or ChemDoodle file as a drawing, or null.
 * `query` is given the file's atom lists and query bonds (queryNotes), as opening it says them,
 * and `lost` the atoms left out for having no place in the file.
 */
function sceneDoc(file: string, text: string, style: DocStyle, fromFile = true, query?: QueryCounts, lost?: { atoms: number }): Doc | null {
  const fmt = chemFormatOf(file, text);
  return drawnScene(fmt ? readScene(fmt, text) : null, style, fromFile, query, lost);
}

/** sceneDoc for a scene already read. */
function drawnScene(scene: FScene | null, style: DocStyle, fromFile: boolean, query?: QueryCounts, lost?: { atoms: number }): Doc | null {
  if (!scene) return null;
  // (atoms with no place in the file (no coordinates) are counted, as opening the file says them)
  if (lost) lost.atoms += scene.leftOut ?? 0;
  try {
    const d = sceneToDoc(scene, style, null, { fromFile, either: true }).doc;
    if (query && d.atoms.size) addQueryCounts(query, scene);
    return d.atoms.size ? d : null;
  } catch {
    return null;
  }
}

/** A 3-D molfile laid out flat by the engine (or as it is), and whether the engine couldn't. */
const flat = async (molblock: string, deps: BatchDeps): Promise<{ molblock: string; failed: boolean }> => {
  if (!deps.flatten3D) return { molblock, failed: false };
  const f = await flatten3D(molblock, { flatten3D: deps.flatten3D });
  return { molblock: f.molblock, failed: f.failed };
};

/**
 * The drawings in one file: one for a drawing or molfile, one per record of an SD file or line of
 * a SMILES file. Records that can't be read are counted in `failed`.
 */
export async function readBatchFile(file: string, bytes: Uint8Array, deps: BatchDeps): Promise<{ items: BatchItem[]; failed: number; flatFailed: number; query: QueryCounts; leftOut: number; cxLeftOut?: number; notes?: string[] }> {
  let cxLeftOut = 0;
  const ext = extensionOf(file), stem = stemOf(file);
  const text = () => new TextDecoder().decode(bytes);
  const items: BatchItem[] = [];
  let failed = 0;
  // (3-D structures the engine couldn't lay out flat: read as their x-y projection)
  const flatFailed = { n: 0 };
  // (atom lists and query bonds a drawing can't hold, said as opening the file says them)
  const query: QueryCounts = {};
  // (atoms with no place in the file, left out of the drawings)
  const lost = { atoms: 0 };
  let notes: string[] | undefined;
  if (ext === 'cdx' || ext === 'cdxml') {
    const { doc, stats } = readCdxml(chemDrawText(bytes, ext));
    items.push({ name: stem, doc });
    notes = chemDrawNotes(stats);
  }
  else if (['mol', 'rxn', 'mrv', 'ket', 'cml', 'json'].includes(ext)) {
    // (a 3-D molfile is laid out flat with its stereochemistry kept, as opening it does; so is each 3-D molecule of an RXN, CML or Marvin file)
    const t = text(), named = chemFormatOf(file, t), fmt = named === 'mol' ? null : named, scene = fmt && SOLID_FORMATS.includes(fmt) ? readScene(fmt, t) : null;
    const solid = scene && deps.flatten3D ? await flattenScene(scene, (mb) => flatten3D(mb, { flatten3D: deps.flatten3D! })) : null;
    const f = solid ? { molblock: t, failed: solid.failed > 0 } : named === 'mol' ? await flat(t, deps) : { molblock: t, failed: false };
    const d = solid ? drawnScene(solid.scene, deps.style, true, query, lost) : sceneDoc(file, f.molblock, deps.style, true, query, lost);
    // (a record that can't be read is said once, as unreadable, not also as not laid out flat)
    if (d) { items.push({ name: stem, doc: d }); flatFailed.n += solid ? solid.failed : f.failed ? 1 : 0; } else failed++;
  } else if (ext === 'sdf' || ext === 'sd') {
    // (the 3-D records go to the engine one at a time: how far it has got is said, as opening the file says it)
    const records = splitSdf(text());
    const flats = deps.flatten3D ? await flattenEach(records.map((r) => r.molblock), (mb) => flatten3D(mb, { flatten3D: deps.flatten3D! }), deps.progress)
      : records.map((r) => ({ molblock: r.molblock, failed: false }));
    for (const [k, r] of records.entries()) {
      const f = flats[k];
      const d = molDoc(f.molblock, deps.style, true, query, lost);
      if (d) { items.push({ name: r.name || `${stem}_${k + 1}`, doc: d }); if (f.failed) flatFailed.n++; } else failed++;
    }
  } else if (ext === 'smi' || ext === 'smiles') {
    let i = 0;
    for (const r of splitSmilesList(text())) {
      i++;
      const mb = await deps.smilesToMol(r.smiles).catch(() => null);
      const d = mb ? molDoc(mb, deps.style, false, query) : null;
      if (d) items.push({ name: r.name || `${stem}_${i}`, doc: d }); else failed++;
      // (a CXSMILES whose S-groups or link nodes a drawing has no place for: counted, and said after)
      if (d && cxLeftOutNote(r.smiles)) cxLeftOut++;
    }
  } else failed++;
  return { items, failed, flatFailed: flatFailed.n, query, leftOut: lost.atoms, cxLeftOut, ...(notes?.length ? { notes } : {}) };
}

/**
 * One drawing in the chosen format. Null when there is nothing to write (an empty drawing).
 * `keep`: SVG and PNG pictures keep the drawing inside, so Chemweave opens them again as it.
 * `missed`: told how many pictures were left out of an SVG because they couldn't be read (cropped
 * ones, and ones cut to a shape or with their background removed whose effects aren't there).
 * `notes`: given what had to change for the format to hold the drawing (a CDX file's positions, for one).
 * `mols`: given each molfile written, so what it holds differently from the drawing can be said (molNoteSentences).
 */
export async function writeBatchItem(it: BatchItem, format: Exclude<BatchFormat, 'smi'>, dpi = 300, keep = false, missed?: (n: number) => void, notes?: string[], mols?: MolNoteSource[]): Promise<Uint8Array | string | null> {
  const d = it.doc;
  // (a drawing with a cropped picture is left out of the picture: it keeps the picture whole)
  const own = () => { const part = embedDrawingOf(d); if (holdsCroppedPicture(part)) return null; const t = writeCdxml(part, { name: `${it.name}.cdxml`, own: true }); return fitsInside(t) ? t : null; };
  // (pictures with effects still loading would go into a picture plain)
  if (format === 'svg' || format === 'png') await fxPicturesReady(decodedPictures(d, true));
  if (format !== 'mol' && !await stereoReady([d])) notes?.push(STEREO_LEFT_OUT);
  switch (format) {
    case 'cdxml': case 'cdx': {
      // (an SVG or WebP picture goes in as a PNG of it, made once it has loaded, as Save As waits for it; writeCdxml says which can't be made)
      await picturesDecoded([...d.shapes.values()].map((s) => s.src ?? '').filter((u) => /^data:image\/(?:svg\+xml|webp)[;,]/i.test(u)));
      const xml = writeCdxml(d, { ...(format === 'cdx' ? { cdx: true } : {}), notes });
      return format === 'cdx' ? cdxmlToCdx(xml, notes) : xml;
    }
    // (as Save As MOL writes it)
    case 'mol': {
      // (a drawing whose chemistry is only in its captions, as Export Molfile writes it)
      const species = drawingSpecies(d);
      if (!d.atoms.size && !species.length) return null;
      const ex = molfileToSave(d, [...d.atoms.keys()], it.name, { species });
      mols?.push(ex);
      return ex.molblock;
    }
    case 'svg': {
      // (a picture cut to a shape or with its background removed whose effects picture isn't there
      // would be the whole original: left out, from a copy, and said with the ones that couldn't be read)
      const shown = unreadFxPictures(d).length ? snapshotOf(d) : d;
      const unmade = shown === d ? 0 : dropUnreadFx(shown);
      const p = recordPicture(shown, 4); if (!p) { const n = unmade + unreadFills(shown); if (n) missed?.(n); return null; }
      const inside = keep ? own() : null;
      // (cropped pictures cut down to the part shown)
      const { svg, missed: n, empty } = await pictureSvgToShare(p);
      if (n + unmade) missed?.(n + unmade);
      // (every picture in it left out: a blank file would be counted as converted)
      if (empty) return null;
      return inside ? svgWithDrawing(svg, inside) : svg; }
    case 'png': {
      const p = recordPicture(d, 4);
      if (!p) return null;
      // (up to Export Picture's own limits, as a PNG saved from the drawing would be)
      const { canvas, dpi: got } = pictureCanvas(d, p, dpi, undefined, { maxSide: EXPORT_MAX_SIDE, maxPixels: EXPORT_MAX_PIXELS });
      const png = pngWithDpi(new Uint8Array(await (await canvasPng(canvas)).arrayBuffer()), got);
      const inside = keep ? own() : null;
      return inside ? pngWithDrawing(png, inside) : png;
    }
  }
}

/**
 * What a conversion says about a name that starts with "|" in a SMILES file: Chemweave reads it as
 * the name (smilesNamed), while a program that reads a bar block after the
 * SMILES however it is held apart takes it for the structure's stereochemistry.
 */
export const BAR_NAME_NOTE = 'names that start with “|”, which some programs read as the structure’s stereochemistry rather than the name';

/** Whether a name in a SMILES file would be read as stereochemistry by a program that goes by the bar alone. */
export const barName = (name: string): boolean => name.trimStart().startsWith('|');

/**
 * A line of a SMILES file: the SMILES, a tab and the name. A name that would be read as a CXSMILES
 * block, "|&1:1|", has an empty one put before it: a block after a tab is the structure's own in
 * other programs' files, and without it the name would give the structure stereochemistry it hasn't got.
 */
export function smilesNamed(smiles: string, name: string): string {
  const line = `${smiles}\t${name}`;
  return barName(name) && splitSmilesList(line)[0]?.name !== name.trim() ? `${smiles} ||\t${name}` : line;
}

/** A line of a SMILES list for one drawing (null when it has no structure, or one SMILES can't show). */
export async function smilesLine(it: BatchItem, deps: BatchDeps): Promise<string | null> {
  const d = it.doc;
  // (a drawing whose chemistry is only in its captions too)
  const species = drawingSpecies(d);
  if (!d.atoms.size && !species.length) return null;
  const { molblock, unknownLabels, repeatLeft } = smilesMolfile(d, d.atoms.keys(), species);
  if (unknownLabels.length || repeatLeft) return null;
  // (a polymer's says which atoms repeat: one unit with its ends would be another compound)
  const polymer = await smilesOfPolymer(d, d.atoms.keys(), species, deps.molToSmiles, true).catch(() => null);
  const smi = polymer === undefined ? await deps.molToSmiles(molblock).catch(() => null) : polymer;
  return smi ? smilesNamed(smi, it.name) : null;
}

/** What Batch Convert counted, for the message when it is done. */
export interface BatchTally {
  /** The structures converted, and where they went (a zip's, a SMILES file's or a folder's name). */
  done: number;
  where: string;
  format: BatchFormat;
  failed: number;
  empty: number;
  flatFailed: number;
  missedPictures: number;
  /** Atoms left out because the file gave them no place (no coordinates). */
  leftOut: number;
  /** What had to change for the format to hold a drawing, with how many structures it happened to. */
  changed: Map<string, number>;
  /** What the files read have that can't be shown (BatchRead's notes), with how many files each is said of. */
  unshown?: Map<string, number>;
  /** Each molfile written (format 'mol'). */
  mols: MolNoteSource[];
  query: QueryCounts;
}

/** The message after Batch Convert: what was converted, and what was missed or written differently, in sentences; `notes` when there is more than the count to read. */
export function batchSummary(t: BatchTally): { text: string; notes: boolean } {
  const { failed, empty, flatFailed, missedPictures, leftOut } = t;
  const notes = [failed ? `${failed} could not be read` : '', empty ? `${empty} had no structure${t.format === 'smi' ? ' SMILES can show' : ''}` : '', flatFailed ? `${flatFailed} 3-D structure${flatFailed === 1 ? '' : 's'} could not be laid out flat, so ${flatFailed === 1 ? 'its' : 'their'} stereochemistry may be lost` : '', missedPictures ? `${missedPictures} picture${missedPictures === 1 ? '' : 's'} could not be read and ${missedPictures === 1 ? 'was' : 'were'} omitted` : '',
    leftOut ? `${leftOut} atom${leftOut === 1 ? '' : 's'} with no place in the file (no coordinates) ${leftOut === 1 ? 'was' : 'were'} left out` : '',
    ...[...t.changed].map(([c, n]) => (n > 1 ? `${c} (in ${n} structures)` : c)), ...[...t.unshown ?? []].map(([c, n]) => c.replace(/\.$/, '') + (n > 1 ? ` (in ${n} files)` : '')), ...queryNotes(t.query)].filter(Boolean).join('; ');
  // (nothing converted: nothing is written, so the file chosen isn't replaced by an empty one)
  if (!t.done) return { text: `Nothing was converted${notes ? ` (${notes})` : ''}, so no file was saved.`, notes: true };
  // (what the molfiles hold differently from the drawings: sentences after it, counted in structures as the first one is)
  const mol = molNoteSentences(t.mols);
  return { text: `Converted ${t.done} structure${t.done === 1 ? '' : 's'} into ${t.where}${notes ? ` (${notes})` : ''}.${mol.length ? ` ${mol.join(' ')}` : ''}`, notes: !!notes || mol.length > 0 };
}
