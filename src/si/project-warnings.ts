// Warnings about an SI project as a whole, as Chem SI Assistant gives them (its
// core/checks.project_warnings, shown in their own group in the Warnings panel and counted on the
// project dashboard): two items with the same label, a mention in a text that is not a compound's
// whose figure, table or scheme is gone (a compound's own texts are its check 9), a citation of a
// reference no longer in the list, a figure's picture or a table's file that is missing, two
// general procedures with the same name, an X-ray structure that can't be drawn, and an author
// line that holds several authors. Same texts as SI Assistant. Also, as on a compound's page, a PDF
// placed as a figure, a table's picture or an Attachment section's file with pages that could not
// be drawn when it was last compiled. Warnings never block anything.

import { trimEndChars } from '../text/space-runs';
import { storedCaption } from './object-captions';
import { textBlockName } from './front-layout';
import { printsAsPicture } from './compile-doc';
import { parseMarkup, mentionsIn, citationsIn, misplacedObjects } from './markup';
import { fp } from './pyrepr';
import { goneText, mentionKind, undrawnPagesMessage } from './checks';
import { computeLabels, textObjects, type SiLabels } from './labels';
import { ownValue, tableFile } from './tables';
import type { CifBlock } from '../chem/cif';
import { CrystalError, grow, structureFromCif } from '../chem/crystal';
import { crystalPartialNote } from '../design/xray';
import { xrayBlock, xrayTableRows } from './xray';
import { splitAuthors, surname } from '../document/references';
import type { FolderEntry } from './folder';
import type { Json, SiProject, SiScheme, SiSection } from './project';
import { pushAll } from '../io/min-max';

export interface ProjectWarning {
  /** 'label', 'mention', 'citation', 'object', 'pdf_pages', 'gp_name', 'reference' or 'xray' (dashboard.ts CHECK_LABELS). */
  check: string;
  message: string;
  /** The tree item to open: ['front', 'general' | 'cover'], ['section', id], ['scheme', id], ['compound', id], ['references', 'references'] (['', ''] when there is none). */
  place: [string, string];
  /** For a compound: the field to scroll to. */
  field: string;
  /** Which warning of the project it is (an ignored one is kept under it: warning-types.ts), and the code of what it was about: it comes back when that changes. */
  key: string;
  fingerprint: string;
}

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const dict = (v: unknown): Json => (isObj(v) ? v : {});
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const join = (...parts: string[]): string => parts.filter(Boolean).join('/');
/** `key`: made from the ids of what it is on, after its check; `about`: what it says of it. */
const pw = (check: string, message: string, place: [string, string], key: string, about: unknown, field = ''): ProjectWarning => ({ check, message, place, field, key: `${check}:${key}`, fingerprint: fp(JSON.stringify(about)) });

/** One stored text that is not a compound's: what kind, whose, where (for messages) and its markup. */
export interface TextPlace { kind: 'front' | 'section' | 'table' | 'gp' | 'gp_sentence' | 'scheme'; owner: string; where: string; text: string }

/** A table's cells (not empty ones) and footnotes, one a line, as SI Assistant reads them for links. */
function tableBody(t: Json): string {
  const cells: string[] = [];
  for (const row of Array.isArray(t.rows) ? t.rows : []) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      if (cell === null || cell === undefined) continue;
      const c = typeof cell === 'string' ? cell : text(dict(cell).text);
      if (c.trim()) cells.push(c);
    }
  }
  const notes = (Array.isArray(t.footnotes) ? t.footnotes : []).filter((n) => n !== null && n !== undefined).map((n) => (typeof n === 'string' ? n : String(n))).filter((n) => n.trim());
  // (its caption, kept by the table: object-captions.ts)
  const caption = storedCaption(t);
  return [...(caption?.trim() ? [caption] : []), ...cells, ...notes].join('\n');
}

async function readJson(p: SiProject, rel: string): Promise<unknown> {
  const t = await p.folder.readText(rel);
  if (t === null) return null;
  try { return JSON.parse(t); } catch { return null; }
}

async function tableTexts(p: SiProject, owner: string, folder: string, body: string, where: string): Promise<TextPlace[]> {
  const out: TextPlace[] = [];
  for (const para of parseMarkup(body)) {
    if (!para.table) continue;
    const t = await readJson(p, await tableFile(p.folder, folder, para.table));
    if (!isObj(t)) continue;
    const cells = tableBody(t);
    if (cells) out.push({ kind: 'table', owner, where: `${where} ▸ table`, text: cells });
  }
  return out;
}

/** The scheme editor's conditions (above and under each arrow) and typed ID labels, read without changing the scheme. */
function schemeTexts(k: SiScheme, where: string): TextPlace[] {
  const out: TextPlace[] = [];
  const data = dict(k.data.editor);
  const steps = (Array.isArray(data.steps) ? data.steps : []).filter(isObj);
  steps.forEach((step, i) => {
    for (const [which, word] of [['top', 'above'], ['bottom', 'under']] as const) {
      const t = text(step[which]);
      if (t.trim()) out.push({ kind: 'scheme', owner: k.id, where: `${where} ▸ step ${i + 1}, conditions ${word} the arrow`, text: t });
    }
  });
  const boxes = [...(Array.isArray(data.starting) ? data.starting : []), ...steps.flatMap((st) => (Array.isArray(st.products) ? st.products : []))].filter(isObj);
  for (const box of boxes) {
    const label = text(box.label);
    if (label.trim() && !box.compound) out.push({ kind: 'scheme', owner: k.id, where: `${where} ▸ ID label`, text: label });
  }
  return out;
}

/** The captions of the figures a text places, one a line ("" when none); also of one whose picture is gone, as its caption still prints. */
function figureCaptions(t: string, figs: Json): string {
  const used = new Set(parseMarkup(t).map((q) => q.figure).filter((f): f is string => !!f && Object.hasOwn(figs, f)));
  return [...used].map((f) => storedCaption(figs[f]) ?? '').filter((c) => c.trim()).join('\n');
}

/** Every stored text that is not a compound's own, in document order. */
export async function otherTexts(p: SiProject): Promise<TextPlace[]> {
  const out: TextPlace[] = [];
  for (const [key, where] of [['cover', 'Front matter ▸ Cover page'], ['general', 'Front matter ▸ Text block']] as const) {
    const t = await p.readFrontText(key);
    if (!t) continue;
    out.push({ kind: 'front', owner: key, where, text: t });
    if (key === 'general') {
      pushAll(out, await tableTexts(p, 'general', 'front', t, where));
      // (its figures' captions, as a Custom section's below: a reference cited only there is cited)
      const caps = figureCaptions(t, await p.ownerFigures('general'));
      if (caps) out.push({ kind: 'front', owner: 'general', where: `${where} ▸ figure caption`, text: caps });
    }
  }
  for (const s of p.sections) {
    if (s.type === 'text') {
      const t = await p.readSectionText(s);
      out.push({ kind: 'section', owner: s.id, where: s.name, text: t });
      pushAll(out, await tableTexts(p, s.id, s.folder, t, s.name));
      // (the figures' captions, kept by the figures: object-captions.ts)
      const caps = figureCaptions(t, isObj(s.data.figures) ? s.data.figures : {});
      if (caps) out.push({ kind: 'section', owner: s.id, where: `${s.name} ▸ figure caption`, text: caps });
    }
    if (s.type === 'xray') { const x = await xrayCaptions(p, s); if (x) out.push(x); }
    if (s.type !== 'data') continue;
    for (const gp of p.generalProcedures(s)) {
      const id = text(gp.id), name = text(gp.name);
      out.push({ kind: 'gp', owner: id, where: `${s.name} ▸ ${name}`, text: await p.readGpText(s, id) });
      out.push({ kind: 'gp_sentence', owner: id, where: `${s.name} ▸ ${name} (compound sentence)`, text: text(gp.sentence) });
    }
    for (const k of s.items) if (k.kind === 'scheme') pushAll(out, schemeTexts(k, `${s.name} ▸ ${text(k.data.name) || 'Scheme'}`));
  }
  // (X-ray structures anchored under a compound, printed right after it: compile-doc.ts)
  for (const s of [...p.anchored.values()].flat()) { const x = await xrayCaptions(p, s); if (x) out.push(x); }
  return out;
}

/**
 * An X-ray section's own captions, of its picture and of its table when the table is shown (the ones
 * written: not the automatic ones), as the compiled document prints them: none when the structure is
 * left out (no CIF, or one that can't be read or drawn), and no table caption for a table with no values.
 */
async function xrayCaptions(p: SiProject, s: SiSection): Promise<TextPlace | null> {
  const picture = text(s.data.caption), table = s.data.table !== false ? text(s.data.table_caption) : '';
  if (!picture.trim() && !table.trim()) return null;
  // (whether it is drawn: the check the Warnings make, kept until its CIF changes, not the drawing itself)
  const { error, block } = await xrayCheck(p, s).catch(() => ({ error: 'unread', block: null }));
  if (error || !block) return null;
  const caps = [picture, table && xrayTableRows(s.data, block).length ? table : ''].filter((c) => c.trim());
  return caps.length ? { kind: 'section', owner: s.id, where: `${s.name} ▸ caption`, text: caps.join('\n') } : null;
}

function textPlace(p: SiProject, t: TextPlace): [string, string] {
  if (t.kind === 'front') return ['front', t.owner];
  if (t.kind === 'scheme') return ['scheme', t.owner];
  if (t.kind === 'section' || t.kind === 'table') return t.owner === 'general' ? ['front', 'general'] : ['section', t.owner];
  const found = p.generalProcedure(t.owner);
  return found ? ['section', found.section.id] : ['', ''];
}

/** What is quoted from a text, cut to about 60 characters. */
const short = (s: string): string => (s.length > 60 ? `${[...s.slice(0, 118)].slice(0, 59).join('').trimEnd()}…` : s);

/** Pictures the compile can't place (compile-doc.ts pictureObject). */
const NOT_PRINTED = /\.(?:tiff?|emf|wmf|eps|heic|heif|avif)$/i;

/** Whether a file with such a name holds a picture the compile places all the same: a PNG named .tif (it goes by the bytes). */
async function printsAnyway(p: SiProject, path: string, listed: (folder: string) => Promise<FolderEntry[]>): Promise<boolean> {
  // (the check runs after every change: a large picture is read again only once it is another one)
  const cut = path.lastIndexOf('/'), file = (await listed(path.slice(0, cut))).find((e) => e.name === path.slice(cut + 1)), as = file && (file.change || file.modified) ? `${file.size} ${file.modified} ${file.change}` : '';
  let known = PRINTS.get(p.folder);
  if (!known) PRINTS.set(p.folder, known = new Map());
  const had = known.get(path);
  if (as && had?.as === as) return had.is;
  const bytes = await p.folder.readBytes(path).catch(() => null), is = !!bytes && printsAsPicture(path, bytes);
  if (bytes) known.set(path, { as, is });
  return is;
}
/** What was found of each such file, by its folder, and which state of the file that was. */
const PRINTS = new WeakMap<object, Map<string, { as: string; is: boolean }>>();

/** Figures and tables in General Information's or a Custom section's text whose picture or table file is no longer there, or whose line prints as text. */
async function missingObjects(p: SiProject): Promise<ProjectWarning[]> {
  const out: ProjectWarning[] = [];
  // (each folder is listed once, however many such pictures are in it)
  const lists = new Map<string, Promise<FolderEntry[]>>();
  const listed = (folder: string): Promise<FolderEntry[]> => { let got = lists.get(folder); if (!got) lists.set(folder, got = p.folder.entries(folder).catch(() => [])); return got; };
  // (a picture placed many times is read once)
  const read = new Map<string, Promise<boolean>>();
  const prints = (path: string): Promise<boolean> => { let got = read.get(path); if (!got) read.set(path, got = printsAnyway(p, path, listed)); return got; };
  const owners: { key: string; name: string; folder: string; section: SiSection | null }[] = [
    { key: 'general', name: textBlockName(p.settings), folder: 'front', section: null },
    ...p.sections.filter((s) => s.type === 'text').map((s) => ({ key: s.id, name: s.name, folder: s.folder, section: s })),
  ];
  for (const o of owners) {
    const body = o.section ? await p.readSectionText(o.section) : await p.readFrontText('general');
    const place: [string, string] = o.key === 'general' ? ['front', 'general'] : ['section', o.key];
    let figures: Json | null = null;
    // (a line meant to place one, whose marker isn't read where it stands: said, as it prints as typed)
    for (const m of misplacedObjects(body)) {
      const marker = `!${m.kind}{${short(m.id)}}`;
      out.push(pw('object', `${o.name}: “${short(m.line)}” prints as text, not as a ${m.kind === 'table' ? 'table' : 'figure'}. Start the line with ${marker}, or with !align{left}, !align{center} or !align{right} and then ${marker}.`, place, `${o.key}:line:${m.kind}:${m.id}:${fp(m.line)}`, m.line));
    }
    for (const obj of textObjects(body)) {
      if (obj.kind !== 'table') {
        // (an older picture paragraph, !image{images/x.png}, names its file itself)
        if (obj.kind === 'figure') figures ??= await p.ownerFigures(o.section ?? 'general');
        const file = obj.kind === 'image' ? obj.id : text(dict(ownValue(figures ?? {}, obj.id)).file);
        if (!file || !(await p.folder.exists(join(o.folder, file)))) {
          out.push(pw('object', `${o.name}: a figure's picture is missing, so the SI prints “Picture missing” over its caption. Restore it from the Trash if it was removed, or replace the picture (right-click it).`, place, `${o.key}:${obj.kind}:${obj.id}`, 'missing'));
        } else if (NOT_PRINTED.test(file) && !(await prints(join(o.folder, file)))) {
          out.push(pw('object', `${o.name}: ${short(file.slice(file.lastIndexOf('/') + 1))} is a kind of picture that can't be printed, so the SI prints “Picture missing” over its caption. Replace it with a PNG, JPEG, SVG or PDF (right-click it).`, place, `${o.key}:${obj.kind}:${obj.id}`, ['kind', file]));
        }
      } else if (!(await p.folder.exists(await tableFile(p.folder, o.folder, obj.id)))) {
        out.push(pw('object', `${o.name}: a table's file is missing, so the table is omitted from the SI. Restore it from the Trash if it was removed.`, place, `${o.key}:${obj.kind}:${obj.id}`, 'missing'));
      }
    }
  }
  return out;
}

/**
 * PDFs placed as figures, as pictures in tables, or as an Attachment section's file, with pages
 * that could not be drawn when last compiled or previewed (project.undrawnPages), while they are
 * still placed there: each a warning on its section (or General Information), like a compound's.
 * What was found about a file no longer placed there is forgotten, as when a compound's
 * attachment is taken off.
 */
async function undrawnPdfs(p: SiProject): Promise<ProjectWarning[]> {
  const out: ProjectWarning[] = [];
  for (const [id, found] of p.undrawnPages) {
    const section = id === 'general' ? null : p.sections.find((x) => x.id === id);
    if (section === undefined) continue;
    const name = section ? section.name : textBlockName(p.settings);
    const place: [string, string] = section ? ['section', id] : ['front', 'general'];
    // the files placed there now: the figures and pictures in its text, its tables' pictures, its attached file
    const placed = new Map<string, Set<string>>([['figure', new Set()], ['table', new Set()], ['file', new Set()]]);
    if (section?.type === 'file') placed.get('file')!.add(text(section.data.file));
    if (!section || section.type === 'text') {
      const body = section ? await p.readSectionText(section) : await p.readFrontText('general');
      const folder = section ? section.folder : 'front';
      let figures: Json | null = null;
      for (const obj of textObjects(body)) {
        if (obj.kind === 'image') placed.get('figure')!.add(obj.id);
        else if (obj.kind === 'figure') placed.get('figure')!.add(text(dict(ownValue((figures ??= await p.ownerFigures(section ?? 'general')), obj.id)).file));
        else {
          const t = dict(await readJson(p, await tableFile(p.folder, folder, obj.id)));
          for (const row of Array.isArray(t.rows) ? t.rows : []) for (const cell of Array.isArray(row) ? row : []) placed.get('table')!.add(text(dict(cell).image));
        }
      }
    }
    let figuresRead: boolean | undefined;
    for (const [at, pages] of [...found]) {
      const [field, file] = at.split('\n');
      // (no longer placed there: forgotten, so a PDF of the same name placed again starts afresh)
      // (General Information's figures unread: what they place is not known, so nothing is forgotten)
      if (!file || (!placed.get(field)?.has(file) && (field !== 'figure' || section || (figuresRead ??= await p.frontFiguresReadable())))) { p.forgetUndrawnPages(id, { field, file }); continue; }
      out.push(pw('pdf_pages', `${name}: ${undrawnPagesMessage(file.slice(file.lastIndexOf('/') + 1), pages)}`, place, `${id}:${field}:${file}`, pages));
    }
  }
  return out;
}

/** A general procedure's name as names are compared: capitals and spaces ignored ("General Procedure A" = "generalprocedurea"). */
export const gpNameKey = (name: string): string => name.toLowerCase().replace(/\s+/g, '');

/** Two general procedures with the same name (ignoring capitals and spaces) anywhere in the project. */
function duplicateGpNames(p: SiProject): ProjectWarning[] {
  const out: ProjectWarning[] = [];
  const groups = new Map<string, [SiSection, Json][]>();
  for (const s of p.dataSections) {
    for (const gp of p.generalProcedures(s)) {
      const k = gpNameKey(text(gp.name));
      if (k) groups.set(k, [...(groups.get(k) ?? []), [s, gp]]);
    }
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const [s, gp] of group) {
      const others = group.filter(([, o]) => o !== gp).map(([os, o]) => `“${text(o.name)}” in “${os.name}”`).join('; ');
      out.push(pw('gp_name', `General procedure “${text(gp.name)}” (in “${s.name}”) has the same name as ${others}. Rename one of them (Data section ▸ General procedures).`, ['section', s.id], text(gp.id), group.map(([, o]) => [text(o.id), gpNameKey(text(o.name))])));
    }
  }
  return out;
}

// (a CIF is read again only when it changes, as SI Assistant keeps it: one result for each X-ray
// section, written over when its CIF, file or data block changes; a check of every section in turn
// then finds them all however many sections the project has)
const xrayCache = new Map<string, { file: string; wanted: string; cif: string; error: string; note: string; block: CifBlock | null }>();
/** A bound on the sections kept, over all the projects opened (the oldest goes first). */
const XRAY_CACHE_SIZE = 1024;

/** Why an X-ray structure section can't be drawn ('' when it can). */
export async function xrayError(p: SiProject, s: SiSection): Promise<string> {
  return (await xrayCheck(p, s)).error;
}

/** What an X-ray structure section that can be drawn leaves out ('' when nothing): a space group whose symmetry operations the CIF doesn't list, so only the asymmetric unit is shown. */
export async function xrayNote(p: SiProject, s: SiSection): Promise<string> {
  return (await xrayCheck(p, s)).note;
}

/** Why an X-ray structure section can't be drawn, and what one that can leaves out (each '' when none). */
async function xrayCheck(p: SiProject, s: SiSection): Promise<{ error: string; note: string; block?: CifBlock | null }> {
  const none = (error: string) => ({ error, note: '' });
  const file = text(s.data.file);
  if (!file) return none('No CIF file has been chosen yet.');
  const name = file.slice(file.replace(/\\/g, '/').lastIndexOf('/') + 1);
  const cif = await p.folder.readText(join(s.folder, file));
  if (cif === null) return none(`The CIF file ${name} is missing from the section's folder.`);
  const wanted = text(s.data.block);
  const key = `${p.folder.where}\u0000${s.folder}`;
  const hit = xrayCache.get(key);
  if (hit && hit.file === file && hit.wanted === wanted && hit.cif === cif) return { error: hit.error, note: hit.note, block: hit.block };
  let error = '', note = '', block: CifBlock | null = null;
  try {
    const got = xrayBlock(cif, wanted);
    if (!got.block) error = `${got.error.replace(/^its CIF/, () => name)}.`;
    else {
      block = got.block;
      const st = structureFromCif(block);
      grow(st);
      note = crystalPartialNote({ noSymmetry: st.noSymmetry, unreadOps: st.unreadOps, sharedSites: st.sharedSites }) ?? '';
    }
  } catch (e) {
    error = e instanceof CrystalError ? e.message : `${name} could not be read: ${e instanceof Error ? e.message : String(e)}`;
  }
  xrayCache.delete(key);
  while (xrayCache.size >= XRAY_CACHE_SIZE) xrayCache.delete(xrayCache.keys().next().value!);
  xrayCache.set(key, { file, wanted, cif, error, note, block });
  return { error, note, block };
}

async function xrayProblems(p: SiProject): Promise<ProjectWarning[]> {
  const out: ProjectWarning[] = [];
  for (const s of [...p.sections.filter((x) => x.type === 'xray'), ...[...p.anchored.values()].flat()]) {
    const { error, note } = await xrayCheck(p, s);
    // (one full stop after the error, whether or not its own message ended with one)
    if (error) out.push(pw('xray', `X-ray structure “${s.name}”: ${trimEndChars(error.trim(), '.')}. It is omitted from the SI until it can be drawn.`, ['section', s.id], s.id, error));
    // (drawn, but without the molecules its symmetry would add)
    else if (note) out.push(pw('xray', `X-ray structure “${s.name}”: ${note}`, ['section', s.id], s.id, note));
  }
  return out;
}

/** A reference's authors as SI Assistant reads them (a line of text split at ";" and "and"; empty ones dropped). */
function authorsOf(r: Json): string[] {
  const v = r.authors;
  if (typeof v === 'string') return splitAuthors(v);
  return (Array.isArray(v) ? v : []).filter((a) => a !== null && a !== undefined).map((a) => String(a).trim()).filter(Boolean);
}

/** "Fulmer 2010", "Fulmer & Miller 2010", "Smith et al. 2020": how a reference is named in lists. */
function shortLabel(r: Json): string {
  const names = authorsOf(r).map(surname).filter(Boolean);
  const who = !names.length ? (text(r.title) || 'Untitled').slice(0, 30) : names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names[0]} et al.`;
  return `${who} ${text(r.year).trim()}`.trim();
}

/**
 * What in a reference can't be printed as typed. (SI Assistant also reports a year that is not a
 * plain year and a web address Typst can't print; Chemweave prints both as typed, so they are not.)
 */
export function referenceProblems(r: Json): string[] {
  return authorsOf(r).filter((a) => a.includes(';') || (a.match(/,/g) ?? []).length >= 3).map((a) => `the author line “${a}” looks like several authors; put one author per line`);
}

/**
 * Warnings about the project as a whole, as SI Assistant's Warnings panel lists them: duplicate
 * labels, broken mentions and citations in texts that are not a compound's, missing figure and
 * table files, PDFs placed in sections with pages that can't be drawn, duplicate general-procedure
 * names, X-ray structures that can't be drawn and references that can't be printed as typed. Pass `labels` when they are already worked out.
 */
export async function projectWarnings(p: SiProject, labels?: SiLabels): Promise<ProjectWarning[]> {
  labels ??= await computeLabels(p);
  const out: ProjectWarning[] = [];
  for (const items of labels.duplicates.values()) {
    for (const item of items) {
      const others = items.filter((o) => o !== item).map((o) => o.where).join('; ');
      out.push(pw('label', `“${item.label}” (${item.where}) has the same label as ${others}. Give one of them its own label, or let both be numbered automatically.`, item.place, `${item.owner}:${item.kind}:${item.id || item.index}`, [item.label, ...items.map((o) => [o.owner, o.kind, o.id || o.index])], item.place[0] === 'compound' ? 'files' : ''));
    }
  }
  let exists: Set<string> | null = null;
  for (const t of await otherTexts(p)) {
    const ps = parseMarkup(t.text);
    const gone = [...new Set(mentionsIn(ps))].filter((m) => (mentionKind(m) === 'compound' ? !(exists ??= new Set(p.compounds.map((c) => c.id))).has(m) : !labels!.byId.has(m)));
    const missing = [...new Set(citationsIn(ps))].filter((r) => !p.reference(r));
    if (!gone.length && !missing.length) continue;
    const target = textPlace(p, t);
    for (const id of gone) out.push(pw('mention', `${t.where}: ` + goneText(p, id), target, `${t.kind}:${t.owner}:${id}`, id));
    for (const id of missing) out.push(pw('citation', `${t.where}: cites a reference that is no longer in the References list; it will be omitted from the SI.`, target, `${t.kind}:${t.owner}:${id}`, id));
  }
  pushAll(out, await missingObjects(p));
  pushAll(out, await undrawnPdfs(p));
  pushAll(out, duplicateGpNames(p));
  pushAll(out, await xrayProblems(p));
  for (const r of p.references) {
    for (const problem of referenceProblems(r)) out.push(pw('reference', `Reference “${shortLabel(r)}”: ${problem}. Edit it on the References page.`, ['references', 'references'], `${text(r.id)}:${fp(problem)}`, problem));
  }
  // (the same thing said of two texts, tables or author lines of one page: each is ignored on its own)
  const times = new Map<string, number>();
  for (const x of out) {
    const n = (times.get(x.key) ?? 0) + 1;
    times.set(x.key, n);
    if (n > 1) x.key += `#${n}`;
  }
  return out;
}
