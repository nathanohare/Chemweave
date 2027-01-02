// What an AI assistant reads of an SI project open in Chemweave, and the changes it can make to
// one, through the live link (src/live/link.ts; the MCP server's app_read_si, app_set_si_field,
// app_add_si_nmr and app_flag_si_field tools, src/cli/mcp.ts). The values are in the form the
// project's files keep them in (docs/guide/si-import-for-ai.md), so an assistant that knows the
// files knows these. SiMode (src/ui/si-mode.ts) runs each change in the project's queue as one
// step of Undo; nothing here is user interface, so it is tested with a project made in the test.
//
// The rules: text the chemist typed is never replaced unless the call says `replace` (an empty
// field, or a value left as its default, can be filled without it); every value is checked as the
// page's own boxes check it before anything is saved, and a value with problems saves nothing.

import { cloneJson } from './pyjson';
import { newId } from './ids';
import { compoundAnchor } from './flag-threads';
import { parseAdduct, parseMFormulaAndCharge } from './chem';
import { headingInText, nearHeading, nucleusOf } from './nmr-heading';
import { allBoxes } from './scheme-edit';
import { customShown, readCustomText } from './custom-text';
import { parseNumber, type SiWarning } from './checks';
import { displayId, normalizeId, type IdReport } from './compound-ids';
import { ALL_FIELDS, NUCLEI, ROTATION_NM, rotationWavelength, emptyValue, fieldDef, markAdductTyped, nucleusLabel, partText, typedPart, KNOWN_COMPOUND_SENTENCE, type FieldDef, type Part } from './fields';
import { countQueries, queryNotes, readMolfile } from '../io/chem-formats';
import { v2000Counts } from '../chem/engine-guard';
import { cxLeftOutNote } from '../chem/reaction-io';
import { elementNumber } from '../chem/elements';
import { SiProjectError, TYPE_LABELS, localIso, compoundName, compoundsOf, defaultFieldsOf, fieldKeys, fieldsOf, pageFlagKeys, removedFieldsOf, flagsOf, offPage, valuesOf, type Json, type SiCompound, type SiProject, type SiSection } from './project';
import type { ProjectWarning } from './project-warnings';
import { pushAll } from '../io/min-max';

/** A change that can't be made as asked: nothing was saved. Its message lists the problems. */
export class LiveSiError extends Error {}

/** What the reading and the changes need from the window (SiMode). */
export interface LiveSiContext {
  p: SiProject;
  /** The project's printed IDs. */
  ids: IdReport;
  /** A compound's warnings shown now (dismissed ones left out); null when they aren't worked out (the project isn't the tab showing, or its structure is still being read). */
  warnings?: ((c: SiCompound) => SiWarning[] | null) | null;
  /** The project's own warnings (labels, mentions, citations…); null when not worked out. */
  projectWarnings?: ProjectWarning[] | null;
  /** A compound's formula, from its structure as read (null: not read yet, or none). */
  formula?: ((c: SiCompound) => string | null) | null;
  /** The ids of the tables, figures and scheme pages that can be mentioned (null: not known, so such mentions aren't checked). */
  objects?: ReadonlySet<string> | null;
  /** The keys "M is" offers in a compound's HRMS field ('whole', 'frag:…'; [] when its structure is one piece; null: not known). */
  speciesKeys?: ((c: SiCompound) => string[] | null) | null;
  /** The Manuscript Check's problems the Warnings page lists (null: not checked yet). */
  manuscript?: { compound: string; message: string }[] | null;
}

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const MARKER = /\[(?:MISSING|CONFLICT|CHECK)\b/;
const quote = (t: string): string => `“${t.length > 80 ? t.slice(0, 79) + '…' : t}”`;
/** A list in words: "a, b and c". */
const listed = (xs: string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// ---------------------------------------------------------------- finding compounds

/** Edit distance, for the closest matches to an ID that isn't there. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = was;
    }
  }
  return row[b.length];
}

const described = (ctx: LiveSiContext, c: SiCompound): string => {
  const name = compoundName(c);
  return `${displayId(ctx.ids, c.id)} (${c.id}${name ? `, ${name}` : ''})`;
};

/**
 * A compound by its printed ID ("3a", capitals and spaces around it ignored) or its internal id
 * ("c-5e6f7a8b"). An ID two compounds print, or one no compound has, is an error that names the
 * closest matches.
 */
export function findCompound(ctx: LiveSiContext, ref: unknown): SiCompound {
  const want = typeof ref === 'string' || typeof ref === 'number' ? String(ref).trim() : '';
  if (!want) throw new LiveSiError('Say which compound: its printed ID (such as "3a") or its internal id (such as "c-5e6f7a8b"), as app_read_si lists them.');
  const all = ctx.p.compounds;
  const byId = all.find((c) => c.id === want);
  if (byId) return byId;
  const n = normalizeId(want);
  const same = all.filter((c) => normalizeId(ctx.ids.ids.get(c.id) ?? '') === n);
  if (same.length === 1) return same[0];
  if (same.length > 1) throw new LiveSiError(`${same.length} compounds print the ID "${want}": ${listed(same.map((c) => described(ctx, c)))}. Give the internal id of the one you mean.`);
  const close = all
    .map((c) => ({ c, d: Math.min(distance(n, normalizeId(ctx.ids.ids.get(c.id) ?? '')), distance(want.toLowerCase(), c.id)) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5);
  throw new LiveSiError(`No compound has the ID or internal id "${want}" in this project.${close.length ? ` Closest: ${listed(close.map(({ c }) => described(ctx, c)))}.` : ' It has no compounds.'}`);
}

/** A section by its id or its name (capitals ignored). */
function findSection(p: SiProject, ref: unknown): SiSection {
  const want = typeof ref === 'string' || typeof ref === 'number' ? String(ref).trim() : '';
  const s = p.sections.find((x) => x.id === want) ?? p.sections.find((x) => x.name.trim().toLowerCase() === want.toLowerCase());
  if (!s) throw new LiveSiError(`No section is called or has the id "${want}". Sections: ${listed(p.sections.map((x) => `${x.name} (${x.id})`)) || 'none'}.`);
  return s;
}

// ---------------------------------------------------------------- reading

/** A field's value as its files keep it: a parts field's {part: text}, a text field's text, the NMR reports… */
function fieldValue(ctx: LiveSiContext, c: SiCompound, def: FieldDef): unknown {
  const { p } = ctx;
  const v = valuesOf(c)[def.key];
  if (def.key === 'procedure') {
    const cur = isObj(v) ? v : {};
    const gp = p.compoundGp(c);
    return { text: p.compoundText(c, 'procedure'), gp: gp ? { id: partText(gp.id), name: partText(gp.name) } : null, values: isObj(cur.values) ? cloneJson(cur.values) : {} };
  }
  if (def.kind === 'richtext' || def.kind === 'notes') return p.compoundText(c, def.key);
  if (def.kind === 'structure') {
    const formula = p.hasStructure(c) ? ctx.formula?.(c) ?? null : null;
    return { drawn: p.hasStructure(c), from_scheme: isObj(v) && v.from_scheme === true, ...(formula ? { formula } : {}) };
  }
  return v === undefined ? emptyValue(def) : cloneJson(v);
}

/** One compound, as app_read_si gives it. */
function compoundJson(ctx: LiveSiContext, c: SiCompound, required: Set<string>): Json {
  const { p } = ctx;
  const flags = flagsOf(c);
  const fields = fieldsOf(c).map((e) => {
    const def = fieldDef(e);
    const f = flags[e.key];
    const flag = isObj(f) ? { comment: partText(f.comment), by: partText(f.by), at: partText(f.at) } : null;
    if (!def) return { key: e.key, label: e.key, kind: 'unknown', value: cloneJson(valuesOf(c)[e.key] ?? null), ...(flag ? { flag } : {}) };
    return {
      key: def.key, label: def.label, kind: def.custom ? `custom ${def.custom.type}` : def.kind,
      ...(def.parts ? { parts: def.parts.map((x) => x.key) } : {}),
      required: required.has(def.key), filled: p.fieldFilled(c, def),
      value: fieldValue(ctx, c, def),
      ...(flag ? { flag } : {}),
    };
  });
  const s = p.section(c.sectionId);
  const done = p.completion(c);
  const warnings = ctx.warnings?.(c) ?? null;
  return {
    id: c.id, printed_id: ctx.ids.ids.get(c.id) ?? null, name: compoundName(c),
    section: { id: s.id, name: s.name }, ...(c.schemeId ? { scheme: c.schemeId } : {}),
    required_filled: `${done.filled} / ${done.total}`, ...(done.missing.length ? { missing: done.missing } : {}),
    fields,
    // (fields the person took off this page on purpose: not printed, counted or warned about; leave them off unless asked)
    ...(removedFieldsOf(c).length ? { removed_fields: removedFieldsOf(c).map((e) => e.key) } : {}),
    warnings: warnings === null ? null : warnings.map((w) => ({ field: w.field, message: w.message })),
  };
}

export interface SiReadWhat {
  /** One compound only (printed ID or internal id). */
  compound?: unknown;
  /** One section only (id or name): its compounds. */
  section?: unknown;
  /** Only the lists (sections, general procedures, compounds by ID and name, the warnings), no fields. */
  brief?: boolean;
}

/** The project, or one compound or section of it, as app_read_si gives it. */
export async function readSi(ctx: LiveSiContext, what: SiReadWhat = {}): Promise<Json> {
  const { p } = ctx;
  const one = what.compound !== undefined && what.compound !== null && what.compound !== '' ? findCompound(ctx, what.compound) : null;
  const sec = !one && (typeof what.section === 'string' || typeof what.section === 'number') && String(what.section).trim() ? findSection(p, what.section) : null;
  const requiredOf = (s: SiSection): Set<string> => new Set(defaultFieldsOf(s).filter((e) => e.required).map((e) => e.key));
  const picked = one ? [one] : sec ? (sec.type === 'data' ? compoundsOf(sec) : []) : p.compounds;
  // (the warnings as they are now, before anything is awaited: the tab may be switched meanwhile,
  // and another project's warnings, kept by the same compound ids, must not be read in their place)
  const warned = new Map(picked.map((c) => [c, ctx.warnings ? ctx.warnings(c) : null] as const));
  const warnedOf = (c: SiCompound): SiWarning[] | null => warned.get(c) ?? null;
  const manuscript = ctx.manuscript;
  const compounds = picked.map((c) => (what.brief ? {
    id: c.id, printed_id: ctx.ids.ids.get(c.id) ?? null, name: compoundName(c), section: c.sectionId,
    required_filled: (({ filled, total }) => `${filled} / ${total}`)(p.completion(c)),
    open_flags: pageFlagKeys(c).length,
    // (one compound read briefly: its warnings still, as the full read gives them)
    ...(one ? { warnings: ((w) => (w === null ? null : w.map((x) => ({ field: x.field, message: x.message }))))(warnedOf(c)) } : {}),
  } : compoundJson({ ...ctx, warnings: ctx.warnings ? warnedOf : ctx.warnings }, c, requiredOf(p.section(c.sectionId)))));
  const out: Json = { title: p.title, read_only: p.readOnly };
  if (!one) {
    const shown = sec ? [sec] : p.sections;
    out.sections = shown.map((s) => ({
      id: s.id, name: s.name, type: TYPE_LABELS[s.type] ?? s.type, ...(s.parentId ? { parent: s.parentId } : {}),
      ...(s.type === 'data' ? { compounds: compoundsOf(s).map((c) => ctx.ids.ids.get(c.id) ?? c.id), id_table: cloneJson(s.data.id_table ?? []) } : {}),
    }));
    const gps: Json[] = [];
    for (const s of sec ? [sec] : p.dataSections) {
      for (const gp of p.generalProcedures(s)) {
        const id = partText(gp.id);
        gps.push({ id, name: partText(gp.name), title: partText(gp.title), sentence: partText(gp.sentence), section: s.id, text: await p.readGpText(s, id), used_by: p.gpUsers(id).map((c) => ctx.ids.ids.get(c.id) ?? c.id) });
      }
    }
    out.general_procedures = gps;
  }
  const customText = !one && !sec ? (await readCustomText(p.folder).catch(() => [])).map((x) => ({ place: x.node, text: customShown(x).replace(/\s+/g, ' ').trim() })) : [];
  out.compounds = compounds;
  if (!one) {
    const pending = ctx.warnings ? picked.some((c) => warnedOf(c) === null) : true;
    out.warnings = ctx.warnings ? picked.flatMap((c) => (warnedOf(c) ?? []).map((w) => ({ compound: ctx.ids.ids.get(c.id) ?? c.id, field: w.field, message: w.message }))) : null;
    if (!sec) {
      out.project_warnings = ctx.projectWarnings ? ctx.projectWarnings.map((w) => ({ place: w.place.filter(Boolean).join(' '), ...(w.field ? { field: w.field } : {}), message: w.message })) : null;
      // (the Warnings page's other two lists: the Manuscript Check's problems and the text typed in
      // the Live Preview where no field is)
      if (manuscript !== undefined) out.manuscript_warnings = manuscript === null ? null : manuscript.map((m) => ({ ...(m.compound ? { compound: ctx.ids.ids.get(m.compound) ?? m.compound } : {}), message: m.message }));
      out.custom_text = customText;
    }
    if (pending) out.warnings_note = ctx.warnings ? 'Some structures are still being read, so their warnings are not listed yet: read again in a moment.' : 'Warnings are calculated only for the SI Project tab in front: ask the user to bring this tab to the front to read them.';
  }
  return out;
}

// ---------------------------------------------------------------- setting a field

/** The problems with one part's new text, as the page's box would show them. */
function partProblems(def: FieldDef, part: Part, text: string): string[] {
  const where = `${def.label}${(def.parts?.length ?? 0) > 1 ? ` ▸ ${part.label || part.key}` : ''}`;
  const t = text.trim();
  if (!t) return [];
  if (MARKER.test(t)) return [`${where}: a marker such as [MISSING] prints in a box as it is. Leave the box empty and flag the field (app_flag_si_field) instead.`];
  if (part.kind === 'choice' && !(part.choices ?? []).includes(t)) return [`${where}: "${t}" is not one of its choices: ${listed((part.choices ?? []).map((x) => `"${x}"`))}.`];
  if (part.kind === 'number' && parseNumber(t) === null) return [`${where}: "${t}" is not a number. Type the number only; units and words are printed by the field.`];
  if (def.key === 'rotation' && part.key === 'wavelength' && !rotationWavelength(t)) return [`${where}: "${t}" is not a wavelength a rotation is measured at (${ROTATION_NM[0]} to ${ROTATION_NM[1]} nm, such as 546). Leave it empty for the sodium D line.`];
  if (def.key === 'hrms' && part.key === 'adduct') {
    try { parseAdduct(t); } catch (e) { return [`${where}: ${e instanceof Error ? e.message : String(e)}`]; }
  }
  return [];
}

/**
 * What is inside each @{…} (or @cite{…}) of a text that isn't escaped: an odd number of backslashes just before it escapes it.
 * (a run of backslashes is taken whole, once: a pattern such as (\\*)@\{ tried again from every backslash of a long run,
 * which takes time as the square of its length; outside review of #1295)
 */
function* unescaped(text: string, kind: 'mention' | 'cite'): Generator<string> {
  let runEnd = -1, runLen = 0;
  for (const m of text.matchAll(kind === 'cite' ? /\\+|@cite\{([^{}]*)\}/g : /\\+|@\{([^{}]*)\}/g)) {
    if (m[0].startsWith('\\')) { runEnd = m.index + m[0].length; runLen = m[0].length; continue; }
    if (runEnd === m.index && runLen % 2 === 1) continue;
    yield m[1];
  }
}

/** The problems with the mentions (@{c-…}) and citations (@cite{r-…}) in a text: each must name something in the project. */
export function linkProblems(ctx: LiveSiContext, where: string, text: string): string[] {
  const out: string[] = [];
  // No lookbehind: Safari 15.4 can't parse it (scripts/check-old-webkit.mjs).
  // (\@{…} is literal text, but \\@{…} is a backslash and then a mention, as parseMarkup reads it:
  // only an odd number of backslashes before it escapes it)
  for (const inner of unescaped(text, 'mention')) {
    const id = inner.trim();
    const kind = id.split('-')[0];
    const scheme = kind === 'k' && ctx.p.schemes.some((k) => k.id === id);
    // (a scheme page printed without its label isn't in the label table: a mention of it prints as "??")
    if (scheme && ctx.objects && !ctx.objects.has(id)) { out.push(`${where}: the mention @{${id}} names a scheme page that prints without a label (its Show Label is off), so it would print as "??". Ask the user to show the scheme's label, or leave the mention out.`); continue; }
    const there = kind === 'c' ? ctx.p.compounds.some((c) => c.id === id)
      : kind === 'k' ? scheme
      : ctx.objects ? ctx.objects.has(id) : true;
    if (!there) out.push(`${where}: the mention @{${id}} names nothing in this project (it would print as "??"). Mention a compound by its internal id, as app_read_si lists them.`);
  }
  for (const inner of unescaped(text, 'cite')) {
    for (const r of inner.split(',').map((x) => x.trim()).filter(Boolean)) if (!ctx.p.reference(r)) out.push(`${where}: @cite{${r}} names no reference of this project (references.json).`);
  }
  return out;
}

/** A reminder when a text holds a marker and its field has no flag (only flags are counted on the Dashboard). */
const flagReminder = (c: SiCompound, key: string, text: string): string =>
  MARKER.test(text) && !isObj(flagsOf(c)[key]) ? ' It holds a marker: flag the field too (app_flag_si_field), so it is counted on the Dashboard.' : '';

/** The problems with the HRMS species ("M is") or M formula given as text, as the page's own choices and box take them. */
function hrmsExtraProblems(ctx: LiveSiContext, c: SiCompound, k: string, text: string): string[] {
  if (k === 'formula') {
    try { parseMFormulaAndCharge(text); } catch (e) { return [`HRMS ▸ formula: ${e instanceof Error ? e.message : String(e)}`]; }
    return [];
  }
  if (k !== 'species') return [];
  const keys = ctx.speciesKeys?.(c) ?? null;
  // (a piece's key while the compound's structure is still being read can't be checked: one that isn't a piece of it
  // would be kept, and the page would fall back to Automatic without a word; outside review of #1295)
  if (keys === null && ctx.speciesKeys && text.startsWith('frag:')) {
    return [`HRMS ▸ species: the structure of ${displayId(ctx.ids, c.id)} is still being read (or can't be read), so the piece "${text}" can't be checked: try again in a moment, or give "whole" or "" for Automatic.`];
  }
  if (keys === null) {
    // (the structure not read yet: only the forms the page's choices have)
    return text === 'whole' || (text.startsWith('frag:') && text.length > 5) ? [] : [`HRMS ▸ species: "${text}" is not one of the choices of “M is”: give "whole" or a piece's "frag:…" key, as app_read_si gives it, or "" for Automatic.`];
  }
  if (keys.includes(text)) return [];
  return [keys.length
    ? `HRMS ▸ species: "${text}" is not one of the choices of “M is”: ${listed(keys.map((x) => `"${x}"`))}, or "" for Automatic.`
    : `HRMS ▸ species: the structure is one piece, so “M is” has no choices: give "" (Automatic).`];
}

/** Parts a field keeps besides its boxes, settable as text (the HRMS species and formula, chosen elsewhere on its page). */
const EXTRA_PARTS: Record<string, readonly string[]> = { hrms: ['species', 'formula'] };
/** Parts that can't be set here, and why. */
const FIXED_PARTS: Record<string, Record<string, string>> = {
  hrms: {
    reports: 'HRMS ▸ reports lists the instrument\'s report files, which can\'t be added through the live link: ask the user to add them on the compound\'s page.',
    // (kept beside the boxes by the compound's page: app_read_si gives them, so they may come back as they are)
    ion_label: 'HRMS ▸ ion_label is the ion typed in “Printed as” on the compound\'s page, which can\'t be set through the live link: ask the user to change it there.',
    print_reports: 'HRMS ▸ print_reports is the compound\'s own choice whether its HRMS reports are printed, which can\'t be set through the live link: ask the user to change it on the compound\'s page.',
    found_from: 'HRMS ▸ found_from names the report file "found" was filled from, which can\'t be set through the live link.',
    adduct_typed: 'HRMS ▸ adduct_typed says the adduct was typed or chosen, not filled in by an earlier version: Chemweave sets it when "adduct" is set, so it can\'t be set here.',
    undecided: 'HRMS ▸ undecided is what was read for an empty box and isn\'t certain. The user accepts or rejects it in Review Suggestions, or set the box itself ("adduct").',
  },
};

/** A change worked out and checked: what it says, and the writes that make it (`structure`: the compound whose structure they change; `hrms`: whose HRMS). */
export interface Planned { said: string; write: (() => Promise<void>) | null; structure?: SiCompound; hrms?: SiCompound; touched?: SiCompound[] }

/** "Yield of 3a". */
const fieldOf = (ctx: LiveSiContext, c: SiCompound, def: FieldDef | { label: string }): string => `${def.label} of ${displayId(ctx.ids, c.id)}`;

/** Refused unless `replace`: what is there now. */
const keepTyped = (what: string, now: string): string => `${what} has ${quote(now)}, which may have been typed by the chemist: pass "replace": true only if they agreed to replace it.`;

/** A value with nothing in it ("", [], null, not there) as null, so each counts as the same. */
const noneAsNull = (v: unknown): unknown => (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? null : v);

function planParts(ctx: LiveSiContext, c: SiCompound, def: FieldDef, value: unknown, replace: boolean): Planned {
  const parts = def.parts ?? [];
  const extra = EXTRA_PARTS[def.key] ?? [];
  let given: Json;
  if (typeof value === 'string' && /^\s*\{/.test(value)) {
    let parsed: unknown = null;
    try { parsed = JSON.parse(value); } catch { /* (plain text) */ }
    if (isObj(parsed)) throw new LiveSiError(`${def.label}: "value" is the text of a JSON object. Give the object itself, not its text.`);
  }
  if (typeof value === 'string') {
    if (parts.length !== 1) throw new LiveSiError(`${def.label} has several parts: give an object with any of ${listed(parts.map((x) => `"${x.key}"`))}.`);
    given = { [parts[0].key]: value };
  } else if (isObj(value)) given = value;
  else throw new LiveSiError(`${def.label}: give ${parts.length === 1 ? 'its text, or ' : ''}an object of its parts (${listed(parts.map((x) => `"${x.key}"`))}), each as text.`);
  const problems: string[] = [];
  const conflicts: string[] = [];
  // (a field the page doesn't have yet starts from what a new one holds: ESI and [M+H]+, ATR, HPLC)
  const cur = isObj(valuesOf(c)[def.key]) ? (valuesOf(c)[def.key] as Json) : ((emptyValue(def) ?? {}) as Json);
  const next: Json = { ...cloneJson(cur) };
  let changed = !isObj(valuesOf(c)[def.key]);
  for (const [k, v] of Object.entries(given)) {
    // (a part given back as app_read_si gave it is left as it is, whatever would be said of a new value: one that can't be
    // set, a yield of "quant.", a number an earlier program stored as one)
    if ((k in cur || FIXED_PARTS[def.key]?.[k]) && JSON.stringify(noneAsNull(typeof v === 'string' ? v.trim() : v)) === JSON.stringify(noneAsNull(typeof cur[k] === 'string' ? cur[k].trim() : cur[k]))) continue;
    if (FIXED_PARTS[def.key]?.[k]) { problems.push(FIXED_PARTS[def.key][k]); continue; }
    const part = parts.find((x) => x.key === k);
    if (!part && !extra.includes(k)) { problems.push(`${def.label} has no part "${k}". Its parts: ${listed([...parts.map((x) => x.key), ...extra].map((x) => `"${x}"`))}.`); continue; }
    if (v !== null && typeof v !== 'string') { problems.push(`${def.label} ▸ ${k}: give it as text${typeof v === 'number' ? `, with the digits as printed ("${v}")` : ''}.`); continue; }
    // (spaces around a value are never kept: " mg" is "mg")
    const text = (v ?? '').trim();
    if (part) pushAll(problems, partProblems(def, part, text));
    else if (def.key === 'hrms' && text && text !== partText(cur[k]) && !MARKER.test(text)) pushAll(problems, hrmsExtraProblems(ctx, c, k, text));
    if (!part && MARKER.test(text)) problems.push(`${def.label} ▸ ${k}: a marker such as [MISSING] prints in a box as it is. Leave the box empty and flag the field (app_flag_si_field) instead.`);
    if (partText(cur[k]) === text) continue;
    const now = typedPart(def, part, cur, k);
    if (now && now !== text.trim() && !replace) conflicts.push(keepTyped(`${fieldOf(ctx, c, def)}${parts.length > 1 ? ` ▸ ${k}` : ''}`, now));
    next[k] = text;
    if (def.key === 'hrms' && k === 'adduct') markAdductTyped(next);
    changed = true;
  }
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  if (conflicts.length) throw new LiveSiError(conflicts.join('\n'));
  const what = fieldOf(ctx, c, def);
  if (!changed) return { said: `${what} already has that value: nothing was changed.`, write: null };
  return { said: `Set ${what}.`, write: () => ctx.p.setValue(c, def.key, next), touched: [c], ...(def.key === 'hrms' ? { hrms: c } : {}) };
}

function planText(ctx: LiveSiContext, c: SiCompound, def: FieldDef, value: unknown, replace: boolean): Planned {
  if (typeof value !== 'string') throw new LiveSiError(`${def.label}: give its text (the project's markup: **bold**, ^{1}H, CH_{2}, @{c-…} mentions, @cite{r-…}).`);
  const now = ctx.p.compoundText(c, def.key);
  const what = fieldOf(ctx, c, def);
  const problems = linkProblems(ctx, what, value);
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  if (now === value) return { said: `${what} already has that text: nothing was changed.`, write: null };
  if (now.trim() && !replace) throw new LiveSiError(keepTyped(what, now.trim()));
  return { said: `Set ${what}.${flagReminder(c, def.key, value)}`, write: () => ctx.p.writeCompoundText(c, def.key, value, [now]), touched: [c] };
}

/** The general procedure named by its id or its name ("General Procedure A", capitals and spaces ignored). */
function findGp(p: SiProject, ref: string): Json {
  const key = (t: string): string => t.replace(/\s+/g, '').toLowerCase();
  const all = p.dataSections.flatMap((s) => p.generalProcedures(s));
  const byName = all.filter((g) => key(partText(g.name)) === key(ref));
  // (two general procedures of one name, in two sections, say: which one is meant can't be guessed)
  if (!all.some((g) => g.id === ref) && byName.length > 1) throw new LiveSiError(`${byName.length} general procedures are called "${ref}": ${listed(byName.map((g) => `${partText(g.name)} (${partText(g.id)})`))}. Give the id of the one you mean.`);
  const gp = all.find((g) => g.id === ref) ?? byName[0];
  if (!gp) throw new LiveSiError(`No general procedure is called or has the id "${ref}". General procedures: ${listed(all.map((g) => `${partText(g.name)} (${partText(g.id)})`)) || 'none'}.`);
  return gp;
}

function planProcedure(ctx: LiveSiContext, c: SiCompound, def: FieldDef, value: unknown, replace: boolean): Planned {
  if (typeof value === 'string') return planText(ctx, c, def, value, replace);
  if (!isObj(value)) throw new LiveSiError('Experimental procedure: give its text, or an object with any of "text", "gp" (a general procedure\'s name or id; "" for none) and "values" (the text for each {placeholder} of its sentence).');
  const problems: string[] = [];
  const conflicts: string[] = [];
  for (const k of Object.keys(value)) if (!['text', 'gp', 'values'].includes(k)) problems.push(`Experimental procedure has no "${k}": give "text", "gp" or "values".`);
  const cur = isObj(valuesOf(c).procedure) ? (valuesOf(c).procedure as Json) : {};
  const next: Json = { ...cloneJson(cur) };
  let changedValue = false;
  if ('gp' in value) {
    // (as app_read_si gives it: {id, name}, or null for none)
    const ref = value.gp === null ? '' : isObj(value.gp) ? partText(value.gp.id) || partText(value.gp.name) : value.gp;
    if (typeof ref !== 'string') problems.push('Experimental procedure ▸ gp: give a general procedure\'s name or id as text ("" for none).');
    else {
      let id = '';
      try { id = ref.trim() ? partText(findGp(ctx.p, ref.trim()).id) : ''; } catch (e) { problems.push((e as Error).message); }
      const was = ctx.p.compoundGp(c) ? partText(cur.gp) : '';
      if (id !== was) {
        if (was && !replace) conflicts.push(keepTyped(`${fieldOf(ctx, c, def)} ▸ general procedure`, partText(ctx.p.generalProcedure(was)?.gp.name) || was));
        next.gp = id;
        changedValue = true;
      }
    }
  }
  if ('values' in value) {
    if (!isObj(value.values)) problems.push('Experimental procedure ▸ values: give an object of {placeholder: text}.');
    else {
      const vals: Json = isObj(cur.values) ? cloneJson(cur.values) : {};
      const norm = (t: string): string => t.toLowerCase().split(/\s+/).join(' ').trim();
      for (const [k, v] of Object.entries(value.values)) {
        if (typeof v !== 'string') { problems.push(`Experimental procedure ▸ values ▸ ${k}: give it as text.`); continue; }
        pushAll(problems, linkProblems(ctx, `Experimental procedure ▸ values ▸ ${k}`, v));
        const stored = Object.keys(vals).find((x) => norm(x) === norm(k)) ?? k;
        const now = partText(vals[stored]).trim();
        if (partText(vals[stored]) === v) continue;
        if (now && now !== v.trim() && !replace) conflicts.push(keepTyped(`${fieldOf(ctx, c, def)} ▸ {${k}}`, now));
        vals[stored] = v;
        changedValue = true;
      }
      next.values = vals;
    }
  }
  if (!isObj(next.values)) next.values = {};
  if (!('gp' in next)) next.gp = '';
  let text: Planned | null = null;
  if ('text' in value) {
    if (typeof value.text !== 'string') problems.push('Experimental procedure ▸ text: give it as text.');
    else try { text = planText(ctx, c, def, value.text, replace); } catch (e) { conflicts.push((e as Error).message); }
  }
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  if (conflicts.length) throw new LiveSiError(conflicts.join('\n'));
  const what = fieldOf(ctx, c, def);
  if (!changedValue && !text?.write) return { said: `${what} already has that: nothing was changed.`, write: null };
  return {
    said: text?.write ? text.said : `Set ${what}.`,
    touched: [c],
    write: async () => {
      if (changedValue) await ctx.p.setValue(c, 'procedure', next);
      if (text?.write) await text.write();
    },
  };
}

function planCitations(ctx: LiveSiContext, c: SiCompound, def: FieldDef, value: unknown, replace: boolean): Planned {
  if (!isObj(value)) throw new LiveSiError(`${def.label}: give an object with "text" (the sentence before the citations) and "refs" (the references' ids, such as "r-3a4b5c6d").`);
  const problems: string[] = [];
  const conflicts: string[] = [];
  for (const k of Object.keys(value)) if (k !== 'text' && k !== 'refs') problems.push(`${def.label} has no "${k}": give "text" or "refs".`);
  const cur = isObj(valuesOf(c)[def.key]) ? (valuesOf(c)[def.key] as Json) : (emptyValue(def) as Json);
  const next: Json = { ...cloneJson(cur) };
  const what = fieldOf(ctx, c, def);
  if ('text' in value) {
    if (typeof value.text !== 'string') problems.push(`${def.label} ▸ text: give it as text.`);
    else if (pushAll(problems, linkProblems(ctx, `${def.label} ▸ text`, value.text)), partText(cur.text) !== value.text) {
      const now = partText(cur.text).trim();
      if (now && now !== KNOWN_COMPOUND_SENTENCE && !replace) conflicts.push(keepTyped(`${what} ▸ text`, now));
      next.text = value.text;
    }
  }
  if ('refs' in value) {
    const refs = value.refs;
    if (!Array.isArray(refs) || refs.some((r) => typeof r !== 'string')) problems.push(`${def.label} ▸ refs: give a list of references' ids, such as ["r-3a4b5c6d"].`);
    else {
      for (const r of refs as string[]) if (!ctx.p.reference(r)) problems.push(`${def.label} ▸ refs: the project has no reference "${r}" (references.json).`);
      const old = Array.isArray(cur.refs) ? (cur.refs as unknown[]).map(String) : [];
      if (JSON.stringify(old) !== JSON.stringify(refs)) {
        if (old.length && !replace) conflicts.push(keepTyped(`${what} ▸ refs`, old.join(', ')));
        next.refs = [...(refs as string[])];
      }
    }
  }
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  if (conflicts.length) throw new LiveSiError(conflicts.join('\n'));
  if (JSON.stringify(next) === JSON.stringify(cur) && isObj(valuesOf(c)[def.key])) return { said: `${what} already has that: nothing was changed.`, write: null };
  return { said: `Set ${what}.`, write: () => ctx.p.setValue(c, def.key, next), touched: [c] };
}

const SAME_SPOT = 'Structure: two atoms are on the same spot in the molfile (its layout is missing).';

/** Generic atoms a molfile may hold (they have no formula or mass), and D and T. */
const GENERIC_ATOM = /^(?:R\d*'*|R#|X|A|Q|M|L|\*|D|T)$/;

/**
 * A molfile's problems ([] when it can be stored): V2000, or V3000 as Chemweave keeps a structure
 * V2000 can't hold (hapto and dative bonds, enhanced stereo), so what app_read_si gives can be set back.
 */
export function molfileProblems(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const counts = lines[3] ?? '';
  const v3000 = /V3000/.test(counts);
  // (V3000's counts are on its COUNTS line, BIOVIA CTfile Formats 2020, the V3000 connection table)
  const v30 = v3000 ? /^M {2}V30 COUNTS +(\d+) +(\d+)/.exec(lines.find((l) => l.startsWith('M  V30 COUNTS')) ?? '') : null;
  if (v3000 ? !v30 : !/V2000/.test(counts) || !/^\s*\d+/.test(counts.slice(0, 3))) return ['Structure: give a V2000 or V3000 molfile with 2D coordinates (line 4 must be its counts line).'];
  // (looked for after the three header lines and the counts line: a title may start "M  END" too)
  const end = lines.findIndex((l, i) => i >= 4 && l.startsWith('M  END'));
  if (end < 0) return ['Structure: the molfile has no "M  END" line.'];
  // (a V2000 bond count that isn't a whole number, 3x or 2e1, is read differently by each program:
  // said, rather than guessed at)
  // (the atom count first, so the person is pointed at the field that's damaged; review of PR #1085)
  if (!v30 && !/^ *\d+ *$/.test(counts.slice(0, 3))) return ['Structure: the molfile\'s counts line (line 4) has an atom count that isn\'t a whole number.'];
  const c = v30 ? null : v2000Counts(counts);
  if (!v30 && (!c || c.bonds === null)) return ['Structure: the molfile\'s counts line (line 4) has a bond count that isn\'t a whole number.'];
  const n = v30 ? Number(v30[1]) : Number(counts.slice(0, 3));
  if (!n) return ['Structure: the molfile has no atoms.'];
  if (!v3000 && new Set(lines.slice(4, 4 + n).map((l) => [l.slice(0, 10), l.slice(10, 20)]
    // (-0.0000 is 0.0000)
    .map((x) => (x.trim() && Number.isFinite(Number(x)) ? Number(x) + 0 : x)).join())).size < n) return [SAME_SPOT];
  // an atom list ([C,N], NOT [C,N]) is a query, not a compound: the reader would take its first element
  // (V2000 writes one as an M  ALS line, or in the old atom list block its counts line counts: lll, the
  // third field, BIOVIA CTfile Formats 2020, the V2000 counts line)
  // (only the connection table counts: an SD file's data after M  END may hold any text)
  const table = lines.slice(4, end);
  const listed2000 = !v3000 && (table.some((l) => l.startsWith('M  ALS')) || Number(counts.slice(6, 9).trim() || 0) > 0);
  // (a V3000 list may be quoted, "[C,N]", as the reader takes it)
  if (listed2000 || (v3000 && table.some((l) => /^M {2}V30 +\d+ +"?(?:NOT +)?\[/.test(l)))) return ['Structure: the molfile has an atom list (such as [C,N]), which is a query and has no formula: give each atom as an element or a generic atom (R, X…).'];
  // (read as the page reads a pasted or stored structure, with its abbreviations' atoms kept: a
  // label such as OMe is a superatom group of the atoms the counts line counts)
  let mol: ReturnType<typeof readMolfile> = null;
  try { mol = readMolfile(text, { keepSup: true }); } catch (e) { return [`Structure: the molfile can't be read: ${e instanceof Error ? e.message : String(e)}`]; }
  if (!mol) return ['Structure: the molfile can\'t be read.'];
  // (V3000's x and y as numbers, its lines joined where they go on: 0 and 0.0 are the same spot, and z is not drawn)
  if (v3000 && new Set(mol.atoms.map((a) => `${a.x.toFixed(4)} ${a.y.toFixed(4)}`)).size < mol.atoms.length) return [SAME_SPOT];
  // (the reader takes what it can: a bond to an atom that isn't there is dropped, so the counts tell)
  const atoms = mol.atoms, bonds = mol.bonds.length;
  const nb = v30 ? Number(v30[2]) : c!.bonds!;
  if (atoms.length !== n || bonds !== nb) return [`Structure: the molfile can't be read whole: its counts line says ${n} atoms and ${nb} bonds, and ${atoms.length} atoms and ${bonds} bonds could be read.`];
  const odd = [...new Set(atoms.map((x) => x.sym).filter((sym) => !elementNumber(sym) && !GENERIC_ATOM.test(sym)))];
  if (odd.length) return [`Structure: ${listed(odd.map((x) => `"${x}"`))} ${odd.length === 1 ? 'is not an element' : 'are not elements'} or a generic atom (R, X…).`];
  return [];
}

/**
 * A molfile pasted as a compound's structure (si-mode.ts Paste Structure), as the reader takes it:
 * `refused` when it has an atom list ([C,N], NOT [C,N] or an empty one), a query with no formula,
 * which the reader would narrow to one atom, as molfileProblems refuses one for the Live Link;
 * `notes` for its other query features the reader narrows (query bonds, query atom properties), and
 * for the records of an SD file's text after the first, which are not used.
 */
export function pastedMolfileQueries(text: string): { refused: string | null; notes: string[] } {
  let mol: ReturnType<typeof readMolfile> = null;
  // (with its superatom groups kept: a group hides the atoms under it, an atom list among them)
  try { mol = readMolfile(text, { keepSup: true }); } catch { mol = null; }
  if (!mol) return { refused: null, notes: [] };
  const n = countQueries(mol, {});
  if (n.queryAtoms || n.queryNotLists || n.queryEmptyLists) return { refused: COPIED_ATOM_LIST, notes: [] };
  const rest = cxLeftOutNote(text);
  return { refused: null, notes: [...(rest ? [rest] : []), ...queryNotes(n).map((t) => `${t[0].toUpperCase()}${t.slice(1)}.`)] };
}

const COPIED_ATOM_LIST = 'The copied structure has an atom list (such as [C,N]), which is a query and has no formula: give each atom as an element or a generic atom (R, X…).';

/**
 * A drawing pasted as a compound's structure (si-mode.ts Paste Structure, a ChemDraw copy), given
 * how many element lists ([C,N]) the copy had (clipboard.ts pastedElementLists): refused when it had
 * any, as a molfile's atom list is (pastedMolfileQueries). The drawing holds a list with no label
 * text as a plain atom, carbon unless it names an element, which would give a formula the list
 * never said.
 */
export function pastedDrawingRefusal(elementLists: number): string | null {
  return elementLists > 0 ? COPIED_ATOM_LIST.replace('an atom list', 'an element list') : null;
}

function planStructure(ctx: LiveSiContext, c: SiCompound, value: unknown, replace: boolean): Planned {
  // (the structure as app_read_si gives it, {drawn, from_scheme, formula}, given back: left as it is)
  if (isObj(value) && 'drawn' in value && Object.keys(value).every((k) => ['drawn', 'from_scheme', 'formula'].includes(k))) return { said: `${fieldOf(ctx, c, { label: 'Structure' })} was given as app_read_si gives it: nothing was changed (give a molfile to set it).`, write: null };
  if (typeof value !== 'string') throw new LiveSiError('Structure: give a V2000 or V3000 molfile as text.');
  // (only a compound a box of its scheme draws has its structure there: one not drawn in the scheme has its own, as its page shows)
  const scheme = c.schemeId ? ctx.p.schemes.find((k) => k.id === c.schemeId) : undefined;
  if (scheme && allBoxes(scheme).some(([b]) => b.compound === c.id)) throw new LiveSiError(`${displayId(ctx.ids, c.id)} is drawn in a box of its scheme page: its structure is drawn on the scheme page in Chemweave, so it can't be set here.`);
  const problems = molfileProblems(value);
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  const what = fieldOf(ctx, c, { label: 'Structure' });
  if (ctx.p.hasStructure(c) && !replace) throw new LiveSiError(`${what} is drawn already: pass "replace": true only if the chemist agreed to replace it.`);
  // (a picture pasted for it, such as a ChemDraw one, is the chemist's too: a new structure stops using it)
  const sv = valuesOf(c).structure;
  if (isObj(sv) && partText(sv.image_override).trim() && !replace) throw new LiveSiError(`${what} has a picture the chemist pasted for it, which a new structure would stop using: pass "replace": true only if they agreed.`);
  return { said: `Set ${what}.`, write: () => ctx.p.setStructure(c, value), structure: c, touched: [c] };
}

/** The field for `key` on a compound's page, and whether it has to be added to the page first. */
function fieldFor(c: SiCompound, key: unknown): { def: FieldDef; add: boolean } {
  const k = typeof key === 'string' ? key.trim() : '';
  if (!k) throw new LiveSiError('Say which field: its key, such as "yield" or "hrms", as app_read_si lists them.');
  const entry = fieldsOf(c).find((e) => e.key === k);
  if (entry) {
    const def = fieldDef(entry);
    if (!def) throw new LiveSiError(`"${k}" is a field this version of Chemweave doesn't know, so it can't be set here.`);
    return { def, add: false };
  }
  const known = ALL_FIELDS.get(k);
  if (known) return { def: known, add: true };
  // (a custom field taken off this page on purpose: it can be added back, as it was)
  const gone = removedFieldsOf(c).find((e) => e.key === k);
  const own = gone ? fieldDef(gone) : null;
  if (own) return { def: own, add: true };
  throw new LiveSiError(`"${k}" is not a field of this compound's page, nor one Chemweave has. Its fields: ${listed(fieldKeys(c).map((x) => `"${x}"`))}. Other fields: ${listed([...ALL_FIELDS.keys()].filter((x) => !fieldKeys(c).includes(x)).map((x) => `"${x}"`))}. A custom field is added by the user (Insert ▸ Field).`);
}

/** Set one field of one compound (`field`, `value`, `replace`), or why not. */
export function planField(ctx: LiveSiContext, args: Json): Planned {
  const c = findCompound(ctx, args.compound);
  const { def, add } = fieldFor(c, args.field);
  const replace = args.replace === true;
  if (!('value' in args)) throw new LiveSiError(`Give the "value" for ${def.label}.`);
  let plan: Planned;
  if (def.kind === 'parts') plan = planParts(ctx, c, def, args.value, replace);
  else if (def.key === 'procedure') plan = planProcedure(ctx, c, def, args.value, replace);
  else if (def.kind === 'richtext' || def.kind === 'notes') plan = planText(ctx, c, def, args.value, replace);
  else if (def.kind === 'citations') plan = planCitations(ctx, c, def, args.value, replace);
  else if (def.kind === 'structure') plan = planStructure(ctx, c, args.value, replace);
  else if (def.kind === 'nmr') {
    if (!Array.isArray(args.value)) throw new LiveSiError('NMR peak reports: give a list of {"nucleus", "text"}, or use app_add_si_nmr.');
    plan = planNmrList(ctx, c, args.value, replace);
  } else throw new LiveSiError(`${def.label} holds files, which can't be added through the live link: ask the user to add them on the compound's page in Chemweave.`);
  if (!add) return plan;
  const back = removedFieldsOf(c).some((e) => e.key === def.key);
  // (a field taken off the page, set to the value it kept: nothing to write but the field itself, which comes back)
  if (!plan.write) return back ? { said: `${fieldOf(ctx, c, def)} already had that value. The field had been removed from this page on purpose; it was added back.`, write: () => ctx.p.addField(c, { key: def.key }), touched: [c] } : plan;
  const write = plan.write;
  return { ...plan, said: `${plan.said} (${back ? 'The field had been removed from this page on purpose; it was added back.' : 'The field was added to the page.'})`, write: async () => { await ctx.p.addField(c, { key: def.key }); await write(); } };
}

// ---------------------------------------------------------------- NMR reports

export { nucleusOf } from './nmr-heading';

/** `label` undefined: none given (a report kept keeps its own); '' given: emptied. */
interface NmrItem { c: SiCompound; nucleus: string; text: string; label?: string; id?: string }

/** The most characters a report's label may have over the Live Link. */
const MAX_LABEL = 120;

/** Why a report's label can't be used, or ''. */
function labelProblem(label: string | undefined): string {
  if (label && (/[\r\n\t\u2028\u2029]/.test(label) || label.length > MAX_LABEL)) return `"label" is a few words on one line, such as "major rotamer" (at most ${MAX_LABEL} characters).`;
  if (label && MARKER.test(label)) return 'a marker such as [MISSING] in the "label" prints as it is. Leave the label out and flag the field (app_flag_si_field) instead.';
  return '';
}

/** One report asked for, checked: its compound, nucleus and text; the problems go in `problems`. */
function nmrItem(ctx: LiveSiContext, r: unknown, where: string, problems: string[], c0?: SiCompound, emptyOk = false): NmrItem | null {
  if (!isObj(r)) { problems.push(`${where}: give {"nucleus", "text"}.`); return null; }
  let c = c0;
  if (!c) { try { c = findCompound(ctx, r.compound); } catch (e) { problems.push(`${where}: ${(e as Error).message}`); return null; } }
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  if (!text && emptyOk) {
    // (an empty report kept in a whole list, as app_read_si gives it: its nucleus is needed)
    const n = nucleusOf(r.nucleus);
    if (!n) { problems.push(`${where}: an empty report needs its "nucleus" (${listed([...NUCLEI])}).`); return null; }
    const label = typeof r.label === 'string' ? r.label.trim() : undefined, bad = labelProblem(label);
    if (bad) { problems.push(`${where}: ${bad}`); return null; }
    return { c, nucleus: n, text: '', label };
  }
  if (!text) { problems.push(`${where}: give the report's "text", such as "1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).".`); return null; }
  const heading = headingInText(text);
  // (a text the compound has already is no news: a list set back as it was read, or a label given to it, isn't refused for it)
  const near = heading || nmrList(c).some((x) => partText(x.text).trim() === text) ? null : nearHeading(text);
  if (near) { problems.push(`${where}: the text starts with “${near.heading}”, which isn't read as a heading, so the report would print with two. Write it as "${near.nucleus} NMR", or leave the heading out and give the "nucleus".`); return null; }
  const inText = heading?.nucleus ?? '';
  const given = r.nucleus === undefined || r.nucleus === null || r.nucleus === '' ? '' : nucleusOf(r.nucleus);
  if (r.nucleus !== undefined && r.nucleus !== null && r.nucleus !== '' && !given) { problems.push(`${where}: "${partText(r.nucleus) || String(r.nucleus)}" is not a nucleus Chemweave lists: ${listed([...NUCLEI])}.`); return null; }
  // (a heading of a nucleus Chemweave doesn't list, 7Li NMR, is no report of the nucleus given)
  if (heading && !heading.nucleus) { problems.push(`${where}: the text starts with “${heading.heading}”, which is not a nucleus Chemweave lists: ${listed([...NUCLEI])}.`); return null; }
  if (given && inText && given !== inText) { problems.push(`${where}: the nucleus is ${given}, but the text starts with ${nucleusLabel(inText)} NMR.`); return null; }
  const nucleus = given || inText;
  if (!nucleus) { problems.push(`${where}: give its "nucleus" (${listed([...NUCLEI])}); the text doesn't start with one.`); return null; }
  // (null, as app_read_si gives a value there is none of: no label given)
  if (r.label !== undefined && r.label !== null && typeof r.label !== 'string') { problems.push(`${where}: "label" is text.`); return null; }
  const label = typeof r.label === 'string' ? r.label.trim() : undefined;
  const badLabel = labelProblem(label);
  if (badLabel) { problems.push(`${where}: ${badLabel}`); return null; }
  if (r.id !== undefined && r.id !== null && typeof r.id !== 'string') { problems.push(`${where}: "id" is a report's id as text, such as "r-3a4b5c6d".`); return null; }
  const linked = linkProblems(ctx, where, text);
  if (linked.length) { pushAll(problems, linked); return null; }
  return { c, nucleus, text, label, ...(typeof r.id === 'string' && r.id.trim() ? { id: r.id.trim() } : {}) };
}

const nmrList = (c: SiCompound): Json[] => (Array.isArray(valuesOf(c).nmr) ? (cloneJson(valuesOf(c).nmr) as unknown[]).filter(isObj) : []);

/** A report's label given for one that has its own: kept unless `replace`; the conflict, or ''. */
const labelConflict = (what: string, r: Json, label: string | undefined, replace: boolean): string => {
  const now = partText(r.label).trim();
  // (none given: the report keeps its own; "" given empties it, which needs `replace` as another label does)
  return label !== undefined && now && now !== label && !replace ? keepTyped(`${what} ▸ label`, now) : '';
};

/** Put checked reports into their compounds' lists: an empty entry of the nucleus filled first, else a new one; typed text and labels only replaced with `replace`. */
function placeNmr(ctx: LiveSiContext, items: NmrItem[], replace: boolean): Planned {
  const lists = new Map<SiCompound, { reports: Json[]; touched: Set<Json>; changed: boolean; /** the reports kept with the field when it was taken off the page */ aside: number }>();
  const said: string[] = [];
  const conflicts: string[] = [];
  for (const it of items) {
    let l = lists.get(it.c);
    if (!l) {
      const reports = nmrList(it.c);
      l = { reports, touched: new Set(), changed: false, aside: offPage(it.c).has('nmr') ? reports.length : -1 };
      lists.set(it.c, l);
    }
    const id = displayId(ctx.ids, it.c.id);
    const what = `The ${it.nucleus} report of ${id}`;
    const mine = l.reports.filter((r) => nucleusOf(r.nucleus) === it.nucleus || partText(r.nucleus) === it.nucleus);
    // (a report of the same text: there already, unless an id names another one or a label is given for it that it
    // hasn't, which is then set on it, as for one of other text; outside review of #1295)
    // (one set earlier in this call, the same report given twice, is there already as before)
    const sameLabel = (r: Json): boolean => it.label === undefined || partText(r.label).trim() === it.label;
    // (of two with the same text, the one named, by its id or its label; else one without a label, which can be given it)
    const same = mine.filter((r) => partText(r.text).trim() === it.text), sameText = (it.id ? same.find((r) => partText(r.id) === it.id) : undefined) ?? (it.label ? same.find(sameLabel) ?? same.find((r) => !partText(r.label).trim()) : undefined) ?? same[0];
    if (sameText && (!it.id || partText(sameText.id) === it.id) && (sameLabel(sameText) || (!it.id && l.touched.has(sameText)))) {
      said.push(`${id}: the ${it.nucleus} report is there already.`);
      // (kept with a field taken off the page, so not printed: the field comes back, said below)
      if (l.aside >= 0) { l.touched.add(sameText); l.changed = true; }
      continue;
    }
    const empties = mine.filter((r) => !partText(r.text).trim() && !l!.touched.has(r));
    // (a label given names the report that has it, when just one does)
    const labeled = (rs: Json[]): Json | undefined => { const same = it.label ? rs.filter((r) => partText(r.label).trim() === it.label) : []; return same.length === 1 ? same[0] : undefined; };
    const emptyNamed = labeled(empties);
    const typedOnes = mine.filter((r) => !l!.touched.has(r) && !empties.includes(r));
    const typedNamed = labeled(typedOnes);
    const typedOne = typedNamed ?? typedOnes[0];
    // (the label given is another report's, one of other text: that is the one meant, not an unlabeled one of this text)
    if (!it.id && typedNamed && sameText && typedNamed !== sameText && !replace) { conflicts.push(keepTyped(what, partText(typedNamed.text).trim())); continue; }
    // (with `replace`, the report that has the label is the one meant, not an empty one of another label or of none;
    // else an empty one with no label comes first, and one with another label is only filled when that label may be replaced)
    const bare = empties.filter((r) => !partText(r.label).trim());
    const open = it.label && replace && typedNamed ? [] : it.label && bare.length ? bare : empties;
    const empty = emptyNamed ?? open[0];
    // (replaced or filled by its label: that report, though another has the new text already)
    let into = (it.id || emptyNamed || (replace && typedNamed) ? undefined : sameText) ?? empty ?? (replace ? typedOne : undefined);
    if (it.id) {
      // (the report named by its id, as app_read_si lists it)
      const named = l.reports.find((r) => partText(r.id) === it.id);
      if (!named || !mine.includes(named)) { conflicts.push(`${id} has no ${it.nucleus} report with the id "${it.id}". Its ${it.nucleus} reports: ${listed(mine.map((r) => `"${partText(r.id)}"`)) || 'none'}.`); continue; }
      if (l.touched.has(named)) { conflicts.push(`${id}: the ${it.nucleus} report "${it.id}" is set twice in this call (named twice, or filled by another report of the call): give each report once.`); continue; }
      if (partText(named.text).trim() && partText(named.text).trim() !== it.text && !replace) { conflicts.push(keepTyped(what, partText(named.text).trim())); continue; }
      into = named;
    } else if (!sameText && !emptyNamed && open.length > 1 && new Set(open.map((r) => partText(r.label).trim())).size > 1) {
      // (empty reports of the nucleus with labels of their own, "major isomer" and "minor isomer" say: which one to fill can't be told)
      conflicts.push(`${id} has ${empties.length} empty ${it.nucleus} reports (${listed(empties.map((r) => `"${partText(r.id)}"${partText(r.label).trim() ? ` (${partText(r.label).trim()})` : ''}`))}), so which one to fill can't be told: give the "id" of the one to fill, as app_read_si lists it.`);
      continue;
    } else if (!empty && !sameText && replace && typedOnes.length > 1 && !typedNamed) {
      // (two reports of the nucleus, in two solvents say: which one is meant can't be told)
      conflicts.push(`${id} has ${typedOnes.length} ${it.nucleus} reports (${listed(typedOnes.map((r) => `"${partText(r.id)}"`))}), so which one to replace can't be told: give the "id" of the one to replace, as app_read_si lists it, or set the whole list with app_set_si_field.`);
      continue;
    }
    if (into) {
      const clash = labelConflict(what, into, it.label, replace);
      if (clash) { conflicts.push(clash); continue; }
      const was = into.text;
      into.text = it.text;
      if (it.label !== undefined) into.label = it.label;
      l.touched.add(into);
      l.changed = true;
      said.push(partText(was).trim() === it.text ? `${id}: set the label of the ${it.nucleus} report.` : `${id}: ${!partText(was).trim() ? 'filled the empty' : 'replaced the'} ${it.nucleus} report.${flagReminder(it.c, 'nmr', it.text)}`);
      continue;
    }
    const entry: Json = { id: newId('r'), nucleus: it.nucleus, label: it.label ?? '', text: it.text };
    l.reports.push(entry);
    l.touched.add(entry);
    l.changed = true;
    said.push(`${id}: added a ${it.nucleus} report${typedOne ? ` (it has another ${it.nucleus} report, left as it was; pass "replace": true to replace that one instead)` : ''}.${flagReminder(it.c, 'nmr', it.text)}`);
  }
  if (conflicts.length) throw new LiveSiError(conflicts.join('\n'));
  const todo = [...lists].filter(([, l]) => l.changed);
  if (!todo.length) return { said: `${said.join('\n')}\nNothing was changed.`, write: null };
  for (const [c, l] of todo) {
    if (l.aside < 0) continue;
    const others = l.reports.slice(0, l.aside).filter((r) => !l.touched.has(r) && partText(r.text).trim()).length;
    said.push(`${displayId(ctx.ids, c.id)}: the NMR peak reports had been removed from this page on purpose; the field was added back${others ? `, with ${others === 1 ? 'the other report' : `the ${others} other reports`} it had` : ''}.`);
  }
  return {
    said: said.join('\n'),
    touched: todo.map(([c]) => c),
    write: async () => {
      for (const [c, l] of todo) {
        if (!fieldKeys(c).includes('nmr')) await ctx.p.addField(c, { key: 'nmr' });
        await ctx.p.setValue(c, 'nmr', l.reports);
      }
    },
  };
}

/**
 * Finds a report given for a compound that has it already, as app_read_si gives it: it is kept as it is, whatever would be
 * said of a new one, so a 7Li report typed on the page can be set back or sent again. Each of the page's reports answers for one.
 */
function keptReports(): (c: SiCompound, r: unknown) => NmrItem | null {
  const kept = new Map<string, Set<number>>();
  const nucleusIn = (n: unknown): string => nucleusOf(n) || partText(n).trim();
  return (c, r) => {
    if (!isObj(r) || typeof r.text !== 'string' || (r.label !== undefined && typeof r.label !== 'string') || (r.id !== undefined && typeof r.id !== 'string')) return null;
    const nucleus = nucleusIn(r.nucleus), text = r.text.trim();
    const used = kept.get(c.id) ?? new Set<number>();
    kept.set(c.id, used);
    const now = nmrList(c);
    // (one with no text is only the one its id names: an id with the text of another, empty report would empty the one it names)
    const id = r.id?.trim();
    const at = now.findIndex((x, i) => !used.has(i) && (!!text || !id || partText(x.id) === id) && (!nucleus || nucleusIn(x.nucleus).toLowerCase() === nucleus.toLowerCase()) && partText(x.text).trim() === text);
    // (a new label for it that can't be used: nmrItem says why)
    if (at < 0 || (partText(now[at].label).trim() !== (r.label ?? '').trim() && labelProblem(r.label?.trim()))) return null;
    used.add(at);
    // (its nucleus as the page has it: "7Li" for "7li")
    return { c, nucleus: nucleusIn(now[at].nucleus), text, label: r.label?.trim(), ...(r.id?.trim() ? { id: r.id.trim() } : {}) };
  };
}

/**
 * NMR peak reports set as a whole list (app_set_si_field): only over reports with no text or
 * label of their own, unless `replace`. A report kept (same nucleus and text) keeps its id.
 */
function planNmrList(ctx: LiveSiContext, c: SiCompound, list: unknown[], replace: boolean): Planned {
  const problems: string[] = [];
  const now = nmrList(c);
  const there = keptReports();
  const items = list.map((r, i) => there(c, r) ?? nmrItem(ctx, r, `NMR report ${i + 1}`, problems, c, true)).filter((x): x is NmrItem => !!x);
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  const what = fieldOf(ctx, c, { label: 'NMR peak reports' });
  const typedOnes = now.filter((r) => partText(r.text).trim() || partText(r.label).trim());
  const used = new Set<Json>();
  // (of reports with the same text, each takes the one its id names, then the one with its label, before any takes the first that is left)
  const own = new Map<NmrItem, Json>();
  const alike = (it: NmrItem): Json[] => now.filter((r) => !used.has(r) && (nucleusOf(r.nucleus) || partText(r.nucleus)) === it.nucleus && partText(r.text).trim() === it.text);
  const take = (which: (it: NmrItem, r: Json) => boolean) => {
    for (const it of items) if (!own.has(it)) { const r = alike(it).find((x) => which(it, x)); if (r) { own.set(it, r); used.add(r); } }
  };
  take((it, r) => !!it.id && partText(r.id).trim() === it.id);
  take((it, r) => it.label !== undefined && partText(r.label).trim() === it.label);
  const next = items.map((it) => {
    const same = own.get(it) ?? alike(it)[0]
      ?? now.find((r) => !used.has(r) && (nucleusOf(r.nucleus) || partText(r.nucleus)) === it.nucleus && !partText(r.text).trim());
    if (same) used.add(same);
    // (a label not given is kept; one given as "" empties it)
    return { id: same ? partText(same.id) || newId('r') : newId('r'), nucleus: it.nucleus, label: it.label ?? (same ? partText(same.label).trim() : ''), text: it.text };
  });
  // (the same reports as now: nothing to do, and no step of Undo. Empty ones the page has that the list
  // leaves out are no change, but an empty one the list adds, a new 19F box, is)
  const nuc = (r: { nucleus?: unknown }): string => nucleusOf(r.nucleus) || partText(r.nucleus);
  const isTyped = (r: { text?: unknown; label?: unknown }): boolean => !!(partText(r.text).trim() || partText(r.label).trim());
  const sig = (rs: { nucleus?: unknown; text?: unknown; label?: unknown }[]): string => JSON.stringify(rs.filter(isTyped).map((r) => [nuc(r), partText(r.text).trim(), partText(r.label).trim()]));
  const emptyNow = now.filter((r) => !isTyped(r)).map(nuc);
  const newEmpty = next.filter((r) => !isTyped(r)).map(nuc).some((n) => { const i = emptyNow.indexOf(n); if (i < 0) return true; emptyNow.splice(i, 1); return false; });
  if (sig(now) === sig(next) && !newEmpty && (!items.length || fieldKeys(c).includes('nmr'))) return { said: `${what} already has those reports: nothing was changed.`, write: null };
  // (what the chemist typed that the new list doesn't keep as it is)
  const lost = typedOnes.filter((r) => !next.some((n) => n.id === partText(r.id) && n.text === partText(r.text).trim() && n.label === partText(r.label).trim()));
  if (lost.length && !replace) throw new LiveSiError(`${what} has ${lost.length} report${lost.length === 1 ? '' : 's'} with text or a label already (${listed(lost.map((r) => partText(r.nucleus)))}) that this list doesn't keep: use app_add_si_nmr to add reports, or pass "replace": true only if the chemist agreed to replace them.`);
  return {
    said: `Set ${what} (${next.length} report${next.length === 1 ? '' : 's'}).${items.some((it) => MARKER.test(it.text)) ? flagReminder(c, 'nmr', '[MISSING') : ''}`,
    touched: [c],
    write: async () => { if (!fieldKeys(c).includes('nmr')) await ctx.p.addField(c, { key: 'nmr' }); await ctx.p.setValue(c, 'nmr', next); },
  };
}

/**
 * NMR reports for one compound (`compound` with `nucleus` and `text`, or `reports` of them) or
 * for many (`reports`, each with its own `compound`). Checked as a whole: one with a problem saves none.
 */
export function planNmr(ctx: LiveSiContext, args: Json): Planned {
  const problems: string[] = [];
  const items: NmrItem[] = [];
  const replace = args.replace === true;
  // (a report of a nucleus Chemweave doesn't list is taken when it is there already)
  const there = keptReports();
  const itemOf = (r: unknown, where: string, c1?: SiCompound): NmrItem | null => {
    let c = c1;
    if (!c && isObj(r)) try { c = findCompound(ctx, r.compound); } catch { /* (nmrItem says it) */ }
    return (c && there(c, r)) ?? nmrItem(ctx, r, where, problems, c1);
  };
  let c0: SiCompound | undefined;
  if (args.compound !== undefined && args.compound !== null && args.compound !== '') c0 = findCompound(ctx, args.compound);
  if (Array.isArray(args.reports)) {
    if (!args.reports.length) throw new LiveSiError('"reports" is empty.');
    args.reports.forEach((r, i) => {
      const own = isObj(r) && r.compound !== undefined && r.compound !== null && r.compound !== '';
      if (!own && !c0) { problems.push(`Report ${i + 1}: say which compound (its "compound", or "compound" for them all).`); return; }
      const it = itemOf(r, `Report ${i + 1}`, own ? undefined : c0);
      if (it) items.push(it);
    });
  } else {
    if (!c0) throw new LiveSiError('Say which compound ("compound"), with "nucleus" and "text"; or give "reports", each with its "compound", "nucleus" and "text".');
    const it = itemOf(args, 'The report', c0);
    if (it) items.push(it);
  }
  if (problems.length) throw new LiveSiError(problems.join('\n'));
  return placeNmr(ctx, items, replace);
}

// ---------------------------------------------------------------- flags

/**
 * Flag one field for checking (`comment`), or resolve its flag (`resolve`: true; a flag someone
 * else raised only with `replace`). `who` is the assistant, kept as who flagged or resolved it.
 */
export function planFlag(ctx: LiveSiContext, args: Json, who: string): Planned {
  const c = findCompound(ctx, args.compound);
  const key = typeof args.field === 'string' ? args.field.trim() : '';
  if (!key) throw new LiveSiError('Say which field to flag: its key, such as "yield", as app_read_si lists them.');
  if (!fieldKeys(c).includes(key)) throw new LiveSiError(`"${key}" is not a field of ${displayId(ctx.ids, c.id)}'s page, so a flag on it wouldn't show. Its fields: ${listed(fieldKeys(c).map((x) => `"${x}"`))}.`);
  const label = fieldDef(fieldsOf(c).find((e) => e.key === key)!)?.label ?? key;
  const what = fieldOf(ctx, c, { label });
  const open = flagsOf(c)[key];
  const at = localIso(new Date());
  if (args.resolve === true) {
    if (!isObj(open)) throw new LiveSiError(`${what} has no open flag to resolve.`);
    const by = partText(open.by).trim();
    if (by !== who && args.replace !== true) throw new LiveSiError(`The flag on ${what} was raised by ${by || 'someone else'}: ${quote(partText(open.comment).trim())}. Pass "replace": true to resolve it only if the chemist agreed.`);
    return { said: `Resolved the flag on ${what}.`, touched: [c], write: () => ctx.p.resolveFlag(compoundAnchor(c.id, key), true, { by: who, at }) };
  }
  const comment = typeof args.comment === 'string' ? args.comment.trim() : '';
  if (!comment) throw new LiveSiError(`Give the flag's "comment" (such as "[MISSING: yield] not in the draft"), or "resolve": true to resolve the flag on ${what}.`);
  if (isObj(open)) {
    const now = partText(open.comment).trim();
    if (now === comment) return { said: `${what} has that flag already: nothing was changed.`, write: null };
    if (now && !args.replace) throw new LiveSiError(`${what} is flagged already: ${quote(now)}. One flag holds every item for a field, so pass "replace": true with a comment that keeps what still applies.`);
    // (a flag someone else raised with no comment is theirs all the same: taking it over makes the assistant its author, who may then resolve it)
    const by = partText(open.by).trim();
    if (by !== who && !args.replace) throw new LiveSiError(`${what} is flagged already by ${by || 'someone else'}. Pass "replace": true only if the chemist agreed to replace their flag.`);
  }
  return {
    said: `Flagged ${what}: ${JSON.stringify({ comment, by: who, at })}.`,
    touched: [c],
    write: () => ctx.p.setFlag(c, key, true, comment, { by: who, at }),
  };
}

// ---------------------------------------------------------------- the changes, as the link sends them

/** Said when the project is open read-only. */
export const READ_ONLY_LIVE = 'This SI project is open read-only in Chemweave, so nothing can be changed. Ask the user whether they can open it for editing.';

export type SiChange = 'si-set-field' | 'si-add-nmr' | 'si-flag';

/** A change asked for, checked (throws LiveSiError, saving nothing, when it can't be made as asked). */
export function planChange(op: SiChange, ctx: LiveSiContext, args: Json, who: string): Planned {
  if (ctx.p.readOnly) throw new SiProjectError(READ_ONLY_LIVE);
  if (op === 'si-set-field') return planField(ctx, args);
  if (op === 'si-add-nmr') return planNmr(ctx, args);
  return planFlag(ctx, args, who);
}

/** The name of the step of Undo a change makes ("Set Yield (Claude Code)"). */
export function changeLabel(op: SiChange, args: Json, who: string): string {
  if (op === 'si-add-nmr') return `Add NMR Reports (${who})`;
  if (op === 'si-flag') return `${args.resolve === true ? 'Resolve Flag' : 'Flag'} (${who})`;
  const def = typeof args.field === 'string' ? ALL_FIELDS.get(args.field.trim()) : undefined;
  return `Set ${def ? def.label.replace(/\b\w/g, (x) => x.toUpperCase()) : typeof args.field === 'string' && args.field.trim() ? args.field.trim() : 'Field'} (${who})`;
}
