// Import SI, writing (SPEC §13u.4, §13u.6, §13u.16): what the review window kept of an
// ImportPlan (si-import.ts) written into the open SI project, as one Undo step (as SI
// Assistant's core/si_import_apply.py writes it, so the project reads the same in either):
//
// * the references (one the project has already, by its DOI, is not added again), so the
//   citations in everything written next can be linked to them;
// * the cover page's title, authors and affiliations (only where the project has none);
// * the SI's sections in reading order (si-import-text.ts): the General Information page,
//   Custom sections with their figures and tables, and a Data section for each part with
//   compounds, holding its general procedures and compounds;
// * or, into an existing Data section: all the compounds there (a compound whose ID is there
//   already is merged: only its empty fields are filled, nothing typed is overwritten), and
//   the other sections as new sections.
//
// New sections go before the Spectra section, so they print before the spectra.

import { sameBytes } from './journal';
import { ALL_FIELDS, KNOWN_COMPOUND_SENTENCE, partText, typedPart, type FieldDef, type FieldEntry } from './fields';
import { journalOf } from './journal';
import { clean as cleanLayout } from './spectra';
import { compoundName, compoundsOf, fieldKeys, idTableOf, offPage, removedFieldsOf, valuesOf, type Json, type SiCompound, type SiProject, type SiSection } from './project';
import { citationMapFor, linkCitations, type ImportedReference } from './si-import-refs';
import type { ImportedCompound, ImportedGP, ImportPlan } from './si-import';
import type { ImportedCover, ImportedFigure, ImportedSection } from './si-import-text';
import { hrmsSpecies } from './checks';
import { settleAdduct } from './hrms-evidence';
import { UNDECIDED_KEY, suggestedParts, suggestionOf } from './suggestions';
import { rstrip } from './py';
import { pastedMolfileQueries } from './live-si';
import { sameFormula, type MolFacts } from './chem';
import { trimEndChars, trimEndNewlines } from '../text/space-runs';
import { LONG_TABLE_NOTE } from '../table';

export const PRINT_FROM_FIELDS = 'fields';        // the program writes the text from the fields
export const PRINT_AS_IMPORTED = 'as_imported';   // each compound's imported text, in its SI text field
export type PrintMode = typeof PRINT_FROM_FIELDS | typeof PRINT_AS_IMPORTED;

/** The order of the fields on an imported compound's page (= the order they print in). */
export const FIELD_ORDER = ['structure', 'name', 'procedure', 'scale', 'yield', 'physical_state', 'purification', 'rf', 'mp', 'ir', 'rotation', 'ee', 'dr', 'nmr', 'hrms', 'ea', 'xray', 'references', 'spectra', 'si_text'] as const;
const DEFAULT_SECTION_FIELDS = ['structure', 'name', 'procedure', 'yield', 'physical_state', 'nmr', 'hrms', 'spectra'];
const REQUIRED = new Set(['structure', 'procedure', 'yield', 'physical_state', 'nmr', 'hrms', 'spectra']);
export const notesHeading = (file: string): string => `Imported from ${file}, not recognized:`;
const DEFAULT_GENERAL_HEADING = 'General Information';

/** A spectrum found in the SI (si-import-spectra.ts): a Word Mnova picture (EMF), or a part of a PDF page (a picture, `ext`). */
export interface ImportedSpectrum {
  /** The compound it belongs to ('' not matched). */
  cid: string;
  /** The compound itself, once the review window has told (IDs can be empty, doubled or retyped there); it then counts instead of `cid`. null: not matched. */
  owner?: ImportedCompound | null;
  /** "1H", "13C", …, "Other NMR", "2D NMR", "HPLC/SFC", "IR", "Other". */
  type: string;
  kind: 'emf' | 'pdf';
  data: Uint8Array;
  keep: boolean;
  /** Where it was found, its header or title, and how its compound was found (in words). */
  where?: string;
  title?: string;
  how?: string;
  /** (PDF) the page shows the structure already: printed without the program's structure box. */
  shows_structure?: boolean;
  /** (PDF) the picture's type: ".png" (cut out of the page), ".pdf" (default). */
  ext?: string;
}

/** A picture to store: [bytes, ext, vector original or null, its ext]. */
export type Picture = [Uint8Array, string, Uint8Array | null, string];
/** A spectrum to store: [bytes, ext, original or null, its ext]. */
export type SpectrumPicture = [Uint8Array, string, Uint8Array | null, string];

export interface ApplyOptions {
  /** An existing Data section for the compounds (else new Data sections are made). */
  sectionId?: string | null;
  /** The new Data section's name, when there is just one. */
  sectionName?: string;
  mode?: PrintMode;
  /** A ChemDraw picture to store with a structure, from its EMF. */
  pictureFor?: ((emf: Uint8Array) => Promise<Picture | null>) | null;
  /** A figure's picture from an embedded drawing's EMF. */
  figureFor?: ((emf: Uint8Array) => Promise<Picture | null>) | null;
  /** A spectrum from a Word MestReNova picture (EMF). */
  spectrumFor?: ((emf: Uint8Array) => Promise<SpectrumPicture | null>) | null;
  /** The structure's facts (for the HRMS formula the structure now gives). */
  factsOf?: ((molblock: string) => Promise<MolFacts | null>) | null;
  /** How the spectra (the slow part) are going. */
  progress?: ((done: number, total: number, text: string) => void) | null;
}

export interface ApplyResult {
  section_id: string;                 // the (first) Data section
  created: string[];                  // new compounds' internal ids
  merged: Record<string, string[]>;   // ID -> fields kept as they were
  gps: string[];                      // new general procedures' ids
  notes: string[];
  /** What each kept compound's page got for its structure: the structure itself, only a picture cut out of the PDF, or only its drawing's picture; `had`: the page had one before, which was kept. */
  structures: { drawn: number; cut: number; picture: number; had: number };
  spectra: number;
  sections: string[];                 // new sections' ids (text and data)
  general: boolean;                   // General Information written
  references: number;                 // references added
  references_known: number;           // …already in the project
  figures: number;
  tables: number;
  cover: string[];                    // cover values filled in
  /** The values left empty for the person to decide, with a picture of their line when the SI was a PDF. */
  undecided: { compound: string; field: string; part: string; picture?: Uint8Array }[];
}

const newResult = (): ApplyResult => ({ section_id: '', created: [], merged: {}, gps: [], notes: [], structures: { drawn: 0, cut: 0, picture: 0, had: 0 }, spectra: 0, sections: [], general: false, references: 0, references_known: 0, figures: 0, tables: 0, cover: [], undecided: [] });
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

function usedKeys(compounds: ImportedCompound[], mode: PrintMode): string[] {
  const keys = new Set(DEFAULT_SECTION_FIELDS);
  for (const c of compounds) for (const k of Object.keys(c.values)) if (ALL_FIELDS.has(k)) keys.add(k);
  if (mode === PRINT_AS_IMPORTED) keys.add('si_text');
  return FIELD_ORDER.filter((k) => keys.has(k));
}

/** Links numbered citations in imported text to the imported references. */
class Citer {
  /** `of`: what the numbers cite in the text that goes with each of the SI's reference lists. */
  constructor(readonly of: (list: number) => Map<string, string[]>, readonly numbers: Map<string, string[]> = of(0)) {}
  /** The citer for the text of `list` (the sections up to that reference list). */
  for = (list: number): Citer => new Citer(this.of, this.of(list));
  cite = (markup: string): string => (this.numbers.size ? linkCitations(markup, this.numbers) : markup);
  ids(cited: string[]): string[] {
    const out: string[] = [];
    for (const n of cited) for (const rid of this.numbers.get(n) ?? []) if (!out.includes(rid)) out.push(rid);
    return out;
  }
}

/**
 * Write what the review window kept of `plan` (see above), as one Undo step "Import SI from
 * <name>". The compounds go into `sectionId` (an existing Data section), or into new Data
 * sections, one for each part of the SI with compounds (named `sectionName` when there is just
 * one and it is given). Without `pictureFor`, structures are stored without their ChemDraw
 * picture; without `figureFor`/`spectrumFor`, such figures and Word spectra are left out.
 */
export async function applyPlan(project: SiProject, plan: ImportPlan, sourceName: string, opts: ApplyOptions = {}): Promise<ApplyResult> {
  // (a General Information figure can't be added over a damaged front.json: refused before anything is written)
  const general = ((plan.sections ?? []) as ImportedSection[]).filter((s) => s.kind === 'general' && s.keep);
  if (general.some((s) => placedFigures(s).some((fig) => storesPicture(fig, opts.figureFor)))) await project.checkFrontFigures();
  const j = journalOf(project.folder);
  const run = (): Promise<ApplyResult> => write(project, plan, sourceName, opts);
  return j ? j.step(`Import SI from ${sourceName}`, run) : run();
}

async function write(project: SiProject, plan: ImportPlan, sourceName: string, opts: ApplyOptions): Promise<ApplyResult> {
  const mode = opts.mode ?? PRINT_FROM_FIELDS;
  const gps = plan.gps.filter((g) => g.keep);
  const compounds = plan.compounds.filter((c) => c.keep);
  const result = newResult();
  const citer = new Citer(await addReferences(project, plan, result));
  // (a compound's and a general procedure's citations are to the reference list of the section they are in)
  const listOf = new Map<unknown, number>(((plan.sections ?? []) as ImportedSection[]).flatMap((s) => [...s.compounds, ...s.gps].map((x): [unknown, number] => [x, s.list ?? 0])));
  const citerOf = (x: unknown): Citer => citer.for(listOf.get(x) ?? 0);
  await setCover(project, plan, result);
  const dataSections = await writeSections(project, plan, result, opts.figureFor ?? null, citer, !opts.sectionId);
  const gpIds = new Map<string, string>();
  const byCid = new Map<string, SiCompound>();
  const byObj = new Map<ImportedCompound, SiCompound>();
  const fill = (comp: SiCompound, c: ImportedCompound): Promise<void> => fillCompound(project, comp, c, gpIds, mode, sourceName, opts, citerOf(c), result);
  if (opts.sectionId) {
    const section = project.section(opts.sectionId);
    result.section_id = section.id;
    for (const [k, v] of await writeGps(project, section, gps, result, citerOf)) gpIds.set(k, v);
    const report = project.idReport();
    const existing = new Map<string, SiCompound>();
    for (const comp of compoundsOf(section)) {
      const shown = report.ids.get(comp.id);
      if (shown && !existing.has(shown)) existing.set(shown, comp);
    }
    for (const c of compounds) {
      const target = existing.get(c.cid);
      if (target) {
        result.merged[c.cid] = await mergeCompound(project, target, c, gpIds, mode, sourceName, opts, citerOf(c), result);
        byObj.set(c, target);
        if (!byCid.has(c.cid)) byCid.set(c.cid, target);
      } else {
        await makeRoomForId(project, section, c.cid);
        const comp = await project.addCompound(section.id, undefined, c.name);
        await fill(comp, c);
        result.created.push(comp.id);
        byObj.set(c, comp);
        if (!byCid.has(c.cid)) byCid.set(c.cid, comp);
      }
    }
  } else {
    const placed = new Set<unknown>(dataSections.flatMap(([, imp]) => [...imp.compounds, ...imp.gps]));
    const looseC = compounds.filter((c) => !placed.has(c));
    const looseG = gps.filter((g) => !placed.has(g));
    if (looseC.length || looseG.length) {
      // (no outline, or compounds outside it: one Data section, as before; none for an import with no compound or procedure ticked)
      const section = await project.addSection('data', opts.sectionName || plan.section_name || 'Synthesis and Characterization', beforeSpectra(project));
      result.sections.push(section.id);
      dataSections.push([section, { compounds: looseC, gps: looseG }]);
    } else if (opts.sectionName && dataSections.length === 1) {
      await project.renameSection(dataSections[0][0].id, opts.sectionName);
    }
    for (const [section, imp] of dataSections) {
      const mine = imp.compounds.filter((c) => c.keep);
      await project.setDefaultFields(section.id, usedKeys(mine, mode).map((k) => ({ key: k, required: REQUIRED.has(k) })));
      await project.setIdTable(section.id, mine.map((c) => c.cid));
      for (const [k, v] of await writeGps(project, section, imp.gps.filter((g) => g.keep), result, citerOf)) gpIds.set(k, v);
    }
    result.section_id = dataSections.length ? dataSections[0][0].id : '';
    for (const [section, imp] of dataSections) {
      for (const c of imp.compounds) {
        if (!c.keep) continue;
        const comp = await project.addCompound(section.id, undefined, c.name);
        await fill(comp, c);
        result.created.push(comp.id);
        byObj.set(c, comp);
        if (!byCid.has(c.cid)) byCid.set(c.cid, comp);
      }
    }
  }
  result.spectra = await attachSpectra(project, plan, byCid, byObj, opts, result);
  return result;
}

/** The top-level place just before the Spectra section (undefined: at the end). */
function beforeSpectra(project: SiProject): number | undefined {
  const spectra = project.sections.find((s) => s.type === 'spectra');
  if (!spectra || spectra.parentId) return undefined;
  return project.top.indexOf(spectra);
}

// ---------------------------------------------------------------------- references, cover

/** Add the kept references; for each of the SI's reference lists, {number as cited: [reference ids]} for the citations. */
async function addReferences(project: SiProject, plan: ImportPlan, result: ApplyResult): Promise<(list: number) => Map<string, string[]>> {
  const found = (plan.references ?? []) as ImportedReference[];
  const ids = new Map<number, string>(), maps = new Map<number, Map<string, string[]>>();
  const listed = (list: number): Map<string, string[]> => { let m = maps.get(list); if (!m) maps.set(list, (m = citationMapFor(found, ids, list))); return m; };
  // (a reference list that isn't saved over, one with a damaged entry say, takes no more: those it hasn't by their DOI are
  // left out, and said, and the rest is imported, their citation numbers as text)
  if (project.referencesHeld) {
    const doiOf = (r: Json): string => String(r.doi ?? '').trim().toLowerCase();
    const have = new Map(project.references.filter((r) => doiOf(r) && r.id).map((r) => [doiOf(r), String(r.id)]));
    let out = 0;
    for (const [k, r] of found.entries()) {
      if (!r.keep) continue;
      const id = have.get(doiOf(r.ref as unknown as Json));
      if (id) { ids.set(k, id); result.references_known++; } else out++;
    }
    if (out) result.notes.push(`${out === 1 ? 'One reference was' : `${out} references were`} not imported, and ${out === 1 ? 'its citation number stays' : 'their citation numbers stay'} as text: ${project.referencesHeld}`);
    return listed;
  }
  for (let k = 0; k < found.length; k++) {
    const r = found[k];
    if (!r.keep) continue;
    const before = project.references.length;
    ids.set(k, await project.addReference(r.ref as unknown as Json));
    if (project.references.length > before) result.references++;
    else result.references_known++;
  }
  return listed;
}

/** The cover page's title, authors and affiliations, where the project has none (a title still the project's folder name counts as none). */
async function setCover(project: SiProject, plan: ImportPlan, result: ApplyResult): Promise<void> {
  const cover = plan.cover as ImportedCover | null;
  if (!cover || !cover.keep) return;
  const s = project.settings;
  const folderName = trimEndChars(project.folder.where.replace(/\\/g, '/'), '/').split('/').pop() ?? '';
  const title = String(s.title ?? '').trim();
  const next: Json = {}, said: string[] = [];
  if (cover.title && (!title || title === folderName)) { next.title = cover.title; said.push('title'); }
  if (cover.authors.length && !(Array.isArray(s.authors) && s.authors.length)) {
    next.authors = cover.authors.map((a) => ({ ...a, affiliations: [...a.affiliations] }));
    said.push('authors');
  }
  if (cover.affiliations.length && !(Array.isArray(s.affiliations) && s.affiliations.length)) {
    next.affiliations = cover.affiliations.map((a) => ({ ...a }));
    said.push('author notes');
  }
  if (!said.length) return;
  await project.changeSettings(Object.keys(next), () => Object.assign(s, next));
  result.cover = [...result.cover, ...said];
}

/** The printed heading of the General Information page ("" prints none); the default is not stored. */
function storeGeneralHeading(settings: Json, text: string): void {
  text = text.trim();
  const info: Json = isObj(settings.general_information) ? { ...settings.general_information } : {};
  if (text === DEFAULT_GENERAL_HEADING) delete info.heading; else info.heading = text;
  if (Object.keys(info).length) settings.general_information = info; else delete settings.general_information;
}

// ---------------------------------------------------------------------- sections

type Loose = { compounds: ImportedCompound[]; gps: ImportedGP[] };

/** The kept sections, in order; [project Data section, imported section] for the Data sections made (`makeData`). */
async function writeSections(project: SiProject, plan: ImportPlan, result: ApplyResult, figureFor: ApplyOptions['figureFor'], citer: Citer, makeData: boolean): Promise<[SiSection, Loose][]> {
  const made = new Map<string, SiSection>();      // imported key -> project section
  const data: [SiSection, Loose][] = [];
  const sections = (plan.sections ?? []) as ImportedSection[];
  for (const s of sections) {
    if (s.kind === 'references' || s.kind === 'toc' || (s.kind === 'spectra' && !s.keep)) continue;
    if (s.kind === 'data') {
      if (!makeData || (!s.compounds.some((c) => c.keep) && !s.gps.some((g) => g.keep))) continue;
    } else if (!s.keep) continue;
    let parent = made.get(s.parent) ?? null;
    if (s.parent && !parent) parent = nearestMade(sections, s.parent, made);
    if (s.kind === 'general') {
      let text = await resolve(project, 'general', s, result, figureFor, citer.for(s.list ?? 0));
      const old = await project.readFrontText('general');
      if (old.trim()) text = trimEndNewlines(old) + '\n\n' + text;
      else if (s.name && s.name.trim().toLowerCase() !== 'general information') {
        const heading = s.name;
        await project.changeSettings(['general_information'], () => storeGeneralHeading(project.settings, heading));
      }
      await project.writeFrontText('general', text);
      result.general = true;
      continue;
    }
    const kind = s.kind === 'data' ? 'data' : 'text';
    const name = s.name.trim() || (kind === 'data' ? 'Compounds' : 'Imported text');
    const section = parent ? await project.addSection(kind, name, undefined, parent.id) : await project.addSection(kind, name, beforeSpectra(project));
    made.set(s.key, section);
    result.sections.push(section.id);
    if (kind === 'data') data.push([section, s]);
    else {
      await project.writeSectionText(section, await resolve(project, section, s, result, figureFor, citer.for(s.list ?? 0)));
      // (the captions read with the text kept by its figures and tables, as Chemweave keeps them: object-captions.ts)
      await project.liftSectionCaptions(section);
    }
  }
  return data;
}

/** The nearest section above `key` that was made (its parent was left out). */
function nearestMade(sections: ImportedSection[], key: string, made: Map<string, SiSection>): SiSection | null {
  const byKey = new Map(sections.map((s) => [s.key, s]));
  while (key) {
    const hit = made.get(key);
    if (hit) return hit;
    key = byKey.get(key)?.parent ?? '';
  }
  return null;
}

const PLACEHOLDER = /^(?<prefix>(?:!align\{\w+\}\s*)?)!(?<kind>figure|table)\{(?<key>\w+)\}(?<caption>[^]*)$/;

/** The figures a section's text places (as resolve() finds them). */
function placedFigures(s: ImportedSection): ImportedFigure[] {
  return (s.text || '').split('\n').map((line) => PLACEHOLDER.exec(line)?.groups?.key).filter((k): k is string => !!k && s.figures.has(k)).map((k) => s.figures.get(k)!);
}

const isTable = (fig: ImportedFigure): boolean => fig.kind === 'table' && !!fig.table && Object.keys(fig.table).length > 0;
/** Whether resolve() stores a figure's picture as a figure of the text (a kept figure with a picture, not a table). */
function storesPicture(fig: ImportedFigure, figureFor: ApplyOptions['figureFor']): boolean {
  if (!fig.keep || isTable(fig) || !fig.data) return false;
  // (as figurePicture: a Word object or metafile needs figureFor, and a WMF is left out)
  return !((fig.kind === 'object' || fig.ext === '.emf' || fig.ext === '.wmf') && (!figureFor || fig.ext === '.wmf'));
}

/**
 * The section's text with its figures and tables stored (their lines pointing to them) and its
 * citations linked. A figure that can't be stored (left out, or a PDF's picture that could not
 * be cut out) leaves its caption as text.
 */
async function resolve(project: SiProject, owner: SiSection | 'general', s: ImportedSection, result: ApplyResult, figureFor: ApplyOptions['figureFor'], citer: Citer): Promise<string> {
  const cite = citer.cite;
  const out: string[] = [];
  let skip: string[] = [];          // (a PDF figure's labels, under its caption: in its picture)
  for (const line of (s.text || '').split('\n')) {
    if (skip.length && line === skip[0]) { skip.shift(); continue; }
    skip = [];
    const m = PLACEHOLDER.exec(line);
    const g = m?.groups;
    if (!g || !s.figures.has(g.key)) { out.push(cite(line)); continue; }
    const fig = s.figures.get(g.key)!;
    if (fig.cut_below && fig.data) skip = [...fig.below_labels];
    // (the short lines above a PDF caption are the figure's labels only when its picture was cut from above it: otherwise they are text)
    if (fig.kind === 'cut' && !(fig.data && !fig.cut_below)) for (const l of fig.above_labels ?? []) out.push(cite(l));
    const caption = cite(g.caption.trim());
    if (!fig.keep) continue;
    if (isTable(fig)) {
      const t = fig.table as Json;
      const rows = (Array.isArray(t.rows) ? t.rows : []) as (Json | null)[][];
      const table: Json = {
        id: '', label: fig.label, header_rows: t.header_rows ?? 0, columns: t.columns ?? [],
        rows: rows.map((row) => row.map((c) => (c === null ? null : { ...c, text: cite(String(c.text ?? '')) }))),
        footnotes: (Array.isArray(t.footnotes) ? t.footnotes : []).map((n) => cite(String(n))),
      };
      for (const [k, v] of Object.entries(t)) if (!(k in table)) table[k] = v;
      delete table.id;
      if (table.cut && !result.notes.includes(LONG_TABLE_NOTE)) result.notes.push(LONG_TABLE_NOTE);
      delete table.cut;
      const stored = await project.addTextTable(owner, table);
      result.tables++;
      out.push(`${g.prefix}!table{${stored}} ${caption}`.trimEnd());
      continue;
    }
    const picture = await figurePicture(fig, figureFor);
    if (picture) {
      const [bytes, ext, vector, vectorExt] = picture;
      const stored = await project.addTextFigure(owner, bytes, ext, { vector, vectorExt, label: fig.label, width: fig.width_cm });
      result.figures++;
      out.push(`${g.prefix}!figure{${stored}} ${caption}`.trimEnd());
    } else if (fig.label || caption) {
      out.push(fig.label ? `**${fig.label}.** ${caption}`.trim() : caption);
    }
  }
  // (line breaks at its ends taken off: a pattern ending in \n+$ is tried again from each break of a long run)
  return trimEndNewlines(out.join('\n')).replace(/^\n+/, '');
}

/** The picture to store for a figure, or null. */
async function figurePicture(fig: ImportedFigure, figureFor: ApplyOptions['figureFor']): Promise<Picture | null> {
  if (!fig.data) return null;
  if (fig.kind === 'object' || fig.ext === '.emf' || fig.ext === '.wmf') {
    if (!figureFor || fig.ext === '.wmf') return null;
    return figureFor(fig.data);
  }
  return [fig.data, fig.ext || '.png', null, ''];
}

// ---------------------------------------------------------------------- spectra

/**
 * The kept spectra of the plan (SPEC §13u.8), each in its compound's Spectra field: a Word
 * MestReNova picture converted like a pasted Mnova spectrum (its EMF kept beside it); a spectrum
 * cut out of a PDF page as a one-page PDF (printed without the program's structure box: the page
 * shows the structure already). Gives how many.
 */
async function attachSpectra(project: SiProject, plan: ImportPlan, byCid: Map<string, SiCompound>, byObj: Map<ImportedCompound, SiCompound>, opts: ApplyOptions, result: ApplyResult): Promise<number> {
  // (its compound as the review window told it; else by its ID, and a spectrum without one belongs to no compound)
  const compOf = (s: ImportedSpectrum): SiCompound | undefined => (s.owner !== undefined ? (s.owner ? byObj.get(s.owner) : undefined) : s.cid ? byCid.get(s.cid) : undefined);
  const todo = ((plan.spectra ?? []) as ImportedSpectrum[]).filter((s) => s.keep && compOf(s));
  let count = 0, skipped = 0, removed = 0;
  for (let k = 0; k < todo.length; k++) {
    const s = todo[k];
    opts.progress?.(k, todo.length, `Spectrum ${k + 1} of ${todo.length} (${s.cid}, ${s.type})`);
    const comp = compOf(s)!;
    // (not onto a page whose Spectra field was taken off on purpose)
    if (offPage(comp).has('spectra')) { removed++; continue; }
    if (!fieldKeys(comp).includes('spectra')) await project.addFields(comp, [{ key: 'spectra' }]);
    const subdir = ALL_FIELDS.get('spectra')?.subdir || 'spectra';
    const item: Json = {};
    let file: { name: string; bytes: Uint8Array; original?: { ext: string; bytes: Uint8Array } };
    if (s.kind === 'emf') {
      const picture = opts.spectrumFor ? await opts.spectrumFor(s.data) : null;
      if (!picture) { skipped++; continue; }
      const [bytes, ext, original, originalExt] = picture;
      const stem = `pasted ${s.type.replace(/\//g, '-')}`;
      const e = ext.replace(/^\./, ''), oe = (originalExt || '.emf').replace(/^\./, '');
      let name = `${stem}.${e}`;
      for (let n = 2; (await project.folder.exists(`${comp.folder}/${subdir}/${name}`)) || (await project.folder.exists(`${comp.folder}/${subdir}/${name.replace(/\.[^.]+$/, `.${oe}`)}`)); n++) name = `${stem} (${n}).${e}`;
      file = { name, bytes, original: { ext: oe, bytes: original ?? s.data } };
    } else {
      file = { name: `${s.cid || 'spectrum'} ${s.type.replace(/\//g, '-')}${s.ext || '.pdf'}`, bytes: s.data };
      if (s.shows_structure) item.layout = cleanLayout({ struct_box: false }, false, true);
    }
    await project.attachListed(comp, { key: 'spectra' }, subdir, [{ ...file, item: (name) => ({ ...item, file: name, type: s.type, title: item.title ?? '', struct_caption: item.struct_caption ?? '' }) }]);
    count++;
  }
  if (removed) result.notes.push(`${removed} spectrum file(s) were skipped: their compound's Spectra field was removed from its page.`);
  if (skipped) result.notes.push(`${skipped} spectrum picture(s) could not be converted here and were skipped.`);
  return count;
}

// ---------------------------------------------------------------------- general procedures, compounds

/** {plan key: GP id}: new general procedures; one whose name the section has already is not made again, and its compounds keep their own sentence (not linked). */
async function writeGps(project: SiProject, section: SiSection, gps: ImportedGP[], result: ApplyResult, citerOf: (x: unknown) => Citer): Promise<Map<string, string>> {
  const low = (n: unknown): string => String(n ?? '').trim().toLowerCase();
  const have = new Set(project.generalProcedures(section).map((g) => low(g.name)));
  // (a general procedure's name is its own in the whole project, as a new one's is)
  const elsewhere = new Set(project.dataSections.filter((s) => s !== section).flatMap((s) => project.generalProcedures(s).map((g) => low(g.name))));
  const out = new Map<string, string>();
  // (names given by this import: a second procedure of the same name is told apart from one elsewhere)
  const imported = new Set<string>();
  for (const g of gps) {
    if (have.has(low(g.name))) {
      result.notes.push(`${g.name} is already in this section, so it was not imported again; its compounds keep their own sentence.`);
      continue;
    }
    const gp = await project.addGeneralProcedure(section.id);
    const id = String(gp.id);
    let name = g.name.trim() || String(gp.name);
    if (imported.has(low(name))) {
      result.notes.push(`This import has two general procedures named ${name}, so the second was named ${String(gp.name)}. You can rename it on its page.`);
      name = String(gp.name);
    } else if (elsewhere.has(low(name))) {
      result.notes.push(`The project already has a ${name} in another section, so the imported one was named ${String(gp.name)}. You can rename it on its page.`);
      name = String(gp.name);
    }
    if (g.named_by?.length && low(name) !== low(g.name)) result.notes.push(`The text of ${g.named_by.join(', ')} still says ${g.name}, which is now ${name}: change it there.`);
    imported.add(low(name));
    await project.updateGeneralProcedure(id, { name, title: g.title, sentence: citerOf(g.sentence_of ?? g).cite(g.sentence) });
    await project.writeGpText(id, citerOf(g).cite(g.text));
    out.set(g.key, id);
    result.gps.push(id);
  }
  return out;
}

/**
 * A compound added at the end of an existing section takes the ID table's row at its position:
 * put the imported ID there (the rows after it, IDs no page has yet, move down one).
 */
async function makeRoomForId(project: SiProject, section: SiSection, cid: string): Promise<void> {
  const table = [...idTableOf(section)];
  const pos = compoundsOf(section).length;
  while (table.length < pos) table.push('');
  if (pos < table.length && table[pos].trim() === cid) return;
  // (a row further down that was waiting for this ID is this one: it moves up, and is not left behind as a second one)
  const waiting = cid ? table.findIndex((t, i) => i > pos && t.trim() === cid) : -1;
  if (waiting >= 0) table.splice(waiting, 1);
  table.splice(pos, 0, cid);
  await project.setIdTable(section.id, table);
}

function procedureText(c: ImportedCompound, linked: boolean): string {
  if (linked || !c.gp_sentence) return c.procedure;
  return (c.gp_sentence.trim() + (c.procedure ? ' ' + c.procedure : '')).trim();
}

/** A general procedure's placeholders for this compound, their citation numbers linked as in its sentence. */
const citedValues = (c: ImportedCompound, citer: Citer): Json => Object.fromEntries(Object.entries(c.gp_values).map(([k, v]) => [k, citer.cite(v)]));

function valuesFor(c: ImportedCompound, citer: Citer): Json {
  const values: Json = structuredClone(c.values) as Json;
  for (const k of Object.keys(values)) if (!ALL_FIELDS.has(k)) delete values[k];
  const refs = values.references;
  if (isObj(refs) && c.cites.length) {
    // the literature sentence's citation numbers → the imported references
    const ids = citer.ids(c.cites);
    refs.refs = ids.length ? ids : (refs.refs ?? []);
    // (a number of no reference imported stays in the sentence as printed, not lost)
    const left = c.cites.filter((n) => !citer.numbers.has(n));
    if (left.length) refs.text = `${rstrip(String(refs.text ?? ''), '. ')} [${left.join(', ')}].`;
  }
  return values;
}

/** The note for a compound whose only structure, the drawing's picture, could not be read. */
const pictureUnread = (c: ImportedCompound): string => `${c.cid || c.name || 'A compound'}: the picture of its structure could not be read, so it was not imported. Draw the structure on the compound's page.`;

/**
 * The imported structure (with its ChemDraw picture when `pictureFor` makes one). A typed HRMS
 * formula that the structure now gives is dropped (the structure gives it). Gives what was set, or null.
 * A molfile with an atom list ([C,N]) is a query with no formula, which the reader would narrow to
 * its first element: it isn't stored, and `notes` says so (as Paste Structure and the Live Link refuse one).
 */
async function setStructure(project: SiProject, comp: SiCompound, c: ImportedCompound, opts: ApplyOptions, notes: string[]): Promise<'drawn' | 'cut' | 'picture' | null> {
  if (c.picture_pdf && c.use_structure && !c.structure) {
    // From a PDF: only the drawing, as the structure's picture (its formula, for the HRMS, is the typed one).
    await setStructureImage(project, comp, c.picture_pdf, c.picture_ext || '.pdf', null, '', 'user');
    return 'cut';
  }
  if (c.structure_picture && c.use_structure && !c.structure) {
    // (a drawing with an element list: only its picture, the import's warnings say why)
    const picture = opts.pictureFor ? await opts.pictureFor(c.structure_picture).catch(() => null) : null;
    if (picture) await setStructureImage(project, comp, picture[0], picture[1], picture[2], picture[3], 'chemdraw');
    else notes.push(pictureUnread(c));
    return picture && 'picture';
  }
  if (!(c.structure && c.use_structure)) return null;
  if (pastedMolfileQueries(c.structure).refused) {
    // (only the molfile is refused: the drawing's picture, from the PDF or ChemDraw, is still kept as the structure's picture)
    const pdf = c.picture_pdf ? [c.picture_pdf, c.picture_ext || '.pdf', null, ''] as const : null;
    const picture = pdf ?? (opts.pictureFor && c.structure_picture ? await opts.pictureFor(c.structure_picture).catch(() => null) : null);
    if (picture) await setStructureImage(project, comp, picture[0], picture[1], picture[2], picture[3], pdf ? 'user' : 'chemdraw');
    notes.push(`${c.cid || compoundName(comp) || 'A compound'}: the structure has an atom list (such as [C,N]), which is a query and has no formula, so it was not imported${picture ? ' (its picture was)' : ''}. Draw it on the compound's page.`);
    return picture && (pdf ? 'cut' : 'picture');
  }
  try {
    await project.setStructure(comp, c.structure);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    const who = c.cid || compoundName(comp) || 'A compound';
    // (the molfile written, and only the compound's own file not saved after it: the structure is there)
    const kept = project.hasStructure(comp) && (await project.readStructure(comp).catch(() => '')).trimEnd() === c.structure.trimEnd();
    if (kept) {
      notes.push(`${who}: the structure was imported, but the compound's details could not be saved with it (${why}). Check the compound's page.`);
      return 'drawn';
    }
    // (said, so a compound made without its structure isn't taken for one made whole)
    notes.push(`${who}: the structure could not be saved (${why}), so it was not imported. Draw or paste it on the compound's page.`);
    return null;
  }
  const picture = opts.pictureFor && c.structure_picture ? await opts.pictureFor(c.structure_picture).catch(() => null) : null;
  if (picture) await setStructureImage(project, comp, picture[0], picture[1], picture[2], picture[3], 'chemdraw');
  const hrms = valuesOf(comp).hrms;
  if (isObj(hrms) && String(hrms.formula ?? '').trim() && opts.factsOf) {
    try {
      const typed = hrmsSpecies(null, hrms)?.info.counts;
      const facts = await opts.factsOf(c.structure);
      const drawn = hrmsSpecies(facts, { ...hrms, formula: '' });
      if (typed && drawn && sameFormula(typed, drawn.info.counts)) {
        await project.changeCompound(comp, ['hrms'], () => { hrms.formula = ''; });
      }
    } catch { /* (a formula that can't be read, or not saved without it: kept as typed) */ }
  }
  return 'drawn';
}

/** A picture stored as the structure's own (structure_image.<ext>, its vector original beside it), as SI Assistant keeps a pasted ChemDraw picture. */
async function setStructureImage(project: SiProject, comp: SiCompound, bytes: Uint8Array, ext: string, vector: Uint8Array | null, vectorExt: string, source: string): Promise<void> {
  const e = ext.startsWith('.') ? ext : `.${ext}`;
  const name = `structure_image${e}`;
  const ve = vectorExt ? (vectorExt.startsWith('.') ? vectorExt : `.${vectorExt}`).toLowerCase() : '';
  const values = valuesOf(comp);
  const old = isObj(values.structure) ? values.structure : {};
  const files: [string, Uint8Array][] = [[`${comp.folder}/${name}`, bytes]];
  if (vector && ve && ve !== e) files.push([`${comp.folder}/structure_image${ve}`, vector]);
  const had: [string, Uint8Array | null][] = [];
  try {
    for (const [path, b] of files) { had.push([path, await project.folder.readBytes(path)]); await project.folder.writeBytes(path, b); }
    await project.changeCompound(comp, ['structure'], () => { values.structure = { ...old, image_override: name, image_source: source }; });
  } catch (err) {
    // (not saved: no picture is left that the compound doesn't name, and one it had is there again)
    await project.removeMade(files.filter((_, i) => i < had.length && !had[i][1]));
    // (one that another program has written since is that program's: it stays)
    for (const [i, [path, b]] of had.entries()) {
      if (!b) continue;
      const now = await project.folder.readBytes(path).catch(() => b);
      if (!now || sameBytes(now, files[i][1])) await project.folder.writeBytes(path, b).catch(() => {});
    }
    throw err;
  }
}

/** Settle what the import wasn't sure of, now that its page is known: by its structure, or the one the page has already. */
async function settle(project: SiProject, comp: SiCompound, c: ImportedCompound, sourceName: string, opts: ApplyOptions): Promise<void> {
  if (!c.adduct_doubt) return;
  const had = project.hasStructure(comp) ? await project.readStructure(comp) : '', mol = had || (c.use_structure ? c.structure : '');
  settleAdduct(c, mol && opts.factsOf ? await opts.factsOf(mol).catch(() => null) : null, { file: sourceName });
}

/** What of `keys`, the fields just written, is left for the person to decide. */
function noteUndecided(comp: SiCompound, c: ImportedCompound, keys: readonly string[], result: ApplyResult): void {
  for (const field of keys) for (const part of suggestedParts(valuesOf(comp)[field])) {
    const picture = field === 'hrms' && part === 'adduct' ? c.adduct_doubt?.picture : undefined;
    result.undecided.push({ compound: comp.id, field, part, ...(picture ? { picture } : {}) });
  }
}

async function fillCompound(project: SiProject, comp: SiCompound, c: ImportedCompound, gpIds: Map<string, string>, mode: PrintMode, sourceName: string, opts: ApplyOptions, citer: Citer, result: ApplyResult): Promise<void> {
  await settle(project, comp, c, sourceName, opts);
  const linked = !!(c.gp_key && gpIds.has(c.gp_key));
  const values = valuesFor(c, citer);
  const v = valuesOf(comp);
  Object.assign(v, values);
  if (c.name) v.name = { text: c.name };
  if (linked) v.procedure = { gp: gpIds.get(c.gp_key)!, values: citedValues(c, citer) };
  const keys: string[] = FIELD_ORDER.filter((k) => k in values || k === 'procedure' || (k === 'name' && !!c.name));
  if (mode === PRINT_AS_IMPORTED) keys.push('si_text');
  await project.addFields(comp, keys.map((k) => ({ key: k })));
  await project.writeCompoundText(comp, 'procedure', citer.cite(procedureText(c, linked)));
  if (mode === PRINT_AS_IMPORTED) await project.writeCompoundText(comp, 'si_text', citer.cite(c.original));
  await writeNotes(project, comp, c, sourceName);
  const got = await setStructure(project, comp, c, opts, result.notes);
  if (got) result.structures[got]++;
  noteUndecided(comp, c, keys, result);
}

/**
 * Whether any box of a field with several (a yield's percent, say) has something typed in. A box
 * still holding the choice the program fills in on a new page (ESI, [M+H]+, ATR, HPLC) is not
 * typed in: the imported result would be skipped for it. (One typed to be the same as that
 * choice can't be told apart, but for an HRMS adduct marked typed; the other boxes then decide,
 * and what is typed there is kept.) So does a sentence for the literature that is not the usual one, with no reference linked yet.
 */
const partlyTyped = (def: FieldDef, value: unknown): boolean => {
  if (def.kind === 'citations' && isObj(value)) { const t = partText(value.text).trim(); return !!t && t !== KNOWN_COMPOUND_SENTENCE; }
  if (def.kind !== 'parts' || !isObj(value)) return false;
  const parts = new Map((def.parts ?? []).map((p) => [p.key, p]));
  return Object.keys(value).some((k) => typedPart(def, parts.get(k), value, k) !== '');
};

/** Fill the existing compound's empty fields; the labels of those left as they were. */
async function mergeCompound(project: SiProject, comp: SiCompound, c: ImportedCompound, gpIds: Map<string, string>, mode: PrintMode, sourceName: string, opts: ApplyOptions, citer: Citer, result: ApplyResult): Promise<string[]> {
  const kept: string[] = [];
  await settle(project, comp, c, sourceName, opts);
  const values = valuesFor(c, citer);
  const added: string[] = [];
  const v = valuesOf(comp);
  // (a field the person took off this page on purpose stays off, and its kept value as it was)
  const removed = new Set(removedFieldsOf(comp).map((e) => e.key));
  if (c.name && removed.has('name')) kept.push(ALL_FIELDS.get('name')!.label);
  else if (c.name && !compoundName(comp)) { v.name = { text: c.name }; added.push('name'); }
  for (const [key, value] of Object.entries(values)) {
    const def = ALL_FIELDS.get(key)!;
    if (removed.has(key)) { kept.push(def.label); continue; }
    // (a value typed in is kept even when its field was taken off the page: removing a field keeps its value)
    // (and a box left blank on purpose stays so)
    // (a field with only some of its boxes typed in is not empty either: the imported value would replace what was typed)
    if (project.fieldFilled(comp, def) || partlyTyped(def, v[key]) || suggestedParts(v[key]).some((k) => suggestionOf(v[key], k)!.rejected)) { kept.push(def.label); continue; }
    // (as on a new page: what the import gives, and the boxes it doesn't give left empty, not the program's choices;
    // what the field keeps besides its boxes, such as the HRMS reports added and whether they print, stays)
    const own = def.kind === 'parts' && isObj(v[key]) && isObj(value) ? Object.fromEntries(Object.entries(v[key]).filter(([k]) => k !== UNDECIDED_KEY && !(def.parts ?? []).some((p) => p.key === k))) : null;
    v[key] = own ? { ...own, ...(value as Json) } : value;
    added.push(key);
  }
  const proc = ALL_FIELDS.get('procedure')!;
  if (removed.has('procedure')) {
    if (c.procedure || c.gp_sentence) kept.push(proc.label);
  } else if (project.fieldFilled(comp, proc)) {
    if (c.procedure || c.gp_sentence) kept.push(proc.label);
  } else {
    const linked = !!(c.gp_key && gpIds.has(c.gp_key));
    if (linked) v.procedure = { gp: gpIds.get(c.gp_key)!, values: citedValues(c, citer) };
    await project.writeCompoundText(comp, 'procedure', citer.cite(procedureText(c, linked)));
    added.push('procedure');
  }
  if (mode === PRINT_AS_IMPORTED && !removed.has('si_text') && !project.compoundText(comp, 'si_text').trim()) {
    await project.writeCompoundText(comp, 'si_text', citer.cite(c.original));
    added.push('si_text');
  }
  await project.addFields(comp, FIELD_ORDER.filter((k) => added.includes(k)).map((k): FieldEntry => ({ key: k })));
  const image = isObj(v.structure) && String(v.structure.image_override ?? '');
  if (project.hasStructure(comp) || image) {
    result.structures.had++;
    if ((c.structure || c.picture_pdf || c.structure_picture) && c.use_structure) kept.push(ALL_FIELDS.get('structure')!.label);
  } else {
    const got = await setStructure(project, comp, c, opts, result.notes);
    if (got) result.structures[got]++;
  }
  await writeNotes(project, comp, c, sourceName);
  noteUndecided(comp, c, added, result);
  return kept;
}

async function writeNotes(project: SiProject, comp: SiCompound, c: ImportedCompound, sourceName: string): Promise<void> {
  if (!c.unrecognised.length) return;
  const old = project.compoundText(comp, 'notes').trimEnd();
  const text = notesHeading(sourceName) + '\n' + c.unrecognised.join('\n');
  await project.writeCompoundText(comp, 'notes', old ? old + '\n\n' + text : text);
}
