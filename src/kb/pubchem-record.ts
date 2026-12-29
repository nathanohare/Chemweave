// Reads a PubChem compound record (PUG View JSON) into a CompoundRecord, keeping only values from
// sources whose terms allow reuse: HSDB, NIOSH, NOAA CAMEO, OSHA and DOE PAC (US government, public
// domain). Sources without a reuse licence (Haz-Map, ILO cards, NITE) are skipped. Used by
// scripts/kb/build-compounds.mjs, which builds the bundled tables. Plain functions, no imports to run.

// (type imports only: scripts/kb/build-compounds.mjs loads this file in Node as it is)
import type { CompoundRecord, Sourced } from './compounds';

/** Sources whose values may be shipped, in order of preference. */
export const OPEN_SOURCES = ['Hazardous Substances Data Bank (HSDB)', 'The National Institute for Occupational Safety and Health (NIOSH)', 'CAMEO Chemicals', 'Occupational Safety and Health Administration (OSHA)', 'PAC Chemical Database, U.S. Department of Energy'];
const SHORT: Record<string, string> = {
  'Hazardous Substances Data Bank (HSDB)': 'HSDB',
  'The National Institute for Occupational Safety and Health (NIOSH)': 'NIOSH',
  'CAMEO Chemicals': 'CAMEO',
  'Occupational Safety and Health Administration (OSHA)': 'OSHA',
  'PAC Chemical Database, U.S. Department of Energy': 'DOE PAC',
};

// ---------------------------------------------------------------- solutions' values
// (used by src/chem/source-values.ts too, so that the app and the built tables leave out the same ones)

/**
 * A remark between slashes after a density ("1.77 /Sodium hypophosphite monohydrate/"), as HSDB writes
 * them: a word or name ("1-Octene") that starts no unit of volume, closed by a slash that ends a word ("/cu cm at 20/4 °C" is none).
 */
export const SLASH_REMARK = /\/\s*(?!(?:cu|cubic|c?m|c?m[23³]|dm[3³]?|cc|m?l|lit\w*|gal\w*|ft|mol)\b)(?:\d+(?:,\d+)*-)?[A-Za-z(][^/°]{0,200}\/(?=[\s.,;)]|$)/g;
/** A remark that starts with a solution's strength: "/30% in water/", "/51% w/v aqueous technical/". */
const STRENGTH = /\/ ?\d+(?:\.\d+)? ?% [^°]{0,200}\//;
/**
 * A solution's value said without slashes: "(14% aqueous solution, 20 °C)", "111 °C in solution", "at 20 °C in
 * water solution", "at 760 mm Hg (water)", "(37% in water)", "(37% aq.)", "(1 M solution)"; "(100% solution)" is the compound itself.
 */
const IN_SOLUTION = /\(\s*(?!100 ?%)\d+(?:\.\d+)?(?: ?[-–] ?\d+(?:\.\d+)?)? ?%[^()]{0,30}\b(?:solutions?|solns?)\b|\(\s*(?!100 ?%)\d+(?:\.\d+)? ?(?:(?:wt|vol)\.? ?)?% ?(?:w\/[wv] ?|v\/v ?)?(?:aq\b|in (?:water|H2O|H₂O)\b)|\(\s*\d+(?:\.\d+)? ?M (?:aq\.? )?(?:solutions?|solns?)\b|(?:\b(?:in|for|of|as|over) (?:an? |the )?(?:water|aqueous|saturated)|(?:[CFK]|Hg|\d)\)? in) (?:solutions?|solns?)\b|\( ?water ?\)/i;
/** A solution named before its values: "Solution: 225 °F", "88% solution: 42 °C"; "100% solution:" is the compound itself. */
const OF_SOLUTION = /(?:^|[^%\d] ?|(?!100 ?%)\b\d+(?:\.\d+)? ?% ?)\b(?:solutions?|solns?)\.? ?:/i;
const DISSOLVED = /\b(?:aq|aqueous|solns?|solutions?|slurry|emulsions?|mixtures?|in water)\b/i;
/** Whether the text before a value, or a whole text, names a solution as what it is of. */
export const solutionNamed = (before: string): boolean => OF_SOLUTION.test(before);
/** Whether the remark after a value says it is a solution's: "/Aqueous soln/", "(14% aqueous solution, 20 °C)". */
export const saidInSolution = (after: string): boolean => IN_SOLUTION.test(after) || DISSOLVED.test(STRENGTH.exec(after)?.[0] ?? '') || [...after.matchAll(SLASH_REMARK)].some(([remark]) => DISSOLVED.test(remark));
/** Whether a part of a source's text, between its semicolons, gives a solution's value. */
export const ofASolution = (part: string): boolean => solutionNamed(part) || saidInSolution(part);

// ---------------------------------------------------------------- the record

interface Item { source: string; url: string; name: string; text: string }
// the parts of a PUG View record read here
interface ViewSection { TOCHeading?: string; Section?: ViewSection[]; Information?: { ReferenceNumber?: number; Name?: string; Value?: { StringWithMarkup?: { String: string }[]; Number?: number[]; Unit?: string } }[] }
export interface ViewRecord extends ViewSection { RecordTitle?: string; Reference?: { ReferenceNumber: number; SourceName?: string; URL?: string; Name?: string }[] }

/** Every Information item under a heading, with its source's name. */
function items(record: ViewRecord, heading: string): Item[] {
  const refs = new Map((record.Reference ?? []).map((r) => [r.ReferenceNumber, r]));
  const out: Item[] = [];
  const walk = (s: ViewSection) => {
    for (const x of s.Section ?? []) {
      if (x.TOCHeading === heading) for (const i of x.Information ?? []) {
        const ref = refs.get(i.ReferenceNumber ?? -1);
        const v = i.Value ?? {};
        const text = (v.StringWithMarkup ?? []).map((m) => m.String).join(' ').trim()
          || (v.Number ? `${v.Number.join(', ')}${v.Unit ? ' ' + v.Unit : ''}` : '');
        out.push({ source: ref?.SourceName ?? '', url: ref?.URL ?? '', name: i.Name ?? '', text });
      }
      walk(x);
    }
  };
  walk(record);
  return out;
}

const usable = (i: Item) => OPEN_SOURCES.includes(i.source) && !!i.text && !/please visit/i.test(i.text);

/** Every value under a heading from the first open source that has one (several pKa values, say). */
function pickAll(record: ViewRecord, heading: string, accept: (i: Item) => boolean = () => true): Sourced | null {
  const all = items(record, heading).filter((i) => usable(i) && accept(i));
  for (const s of OPEN_SOURCES) {
    const mine = all.filter((i) => i.source === s);
    if (mine.length) return { text: [...new Set(mine.map((i) => i.text.replace(/\s+/g, ' ').trim()))].join('; ').slice(0, 240), source: SHORT[s] };
  }
  return null;
}

/** The most of a source's text a record keeps. */
const KEPT = 160;
/** An item with only what its text says of the compound itself, null when that has no value left once a solution's are out. */
function ownItem(i: Item): Item | null {
  const text = i.text.replace(/\s+/g, ' '), parts = text.split(';'), own: string[] = [];
  // (a value past what is kept is none; a solution's remark there still says what the value before it is of)
  let at = 0, value = false;
  for (const part of parts) {
    if (!ofASolution(part)) {
      own.push(part);
      // (the year of "(NTP, 1992)" is no value)
      value ||= /\d/.test(part.slice(0, Math.max(0, KEPT - at)).replace(/\([^()]{0,60}\b(?:19|20)\d\d\)?/g, ''));
    }
    at += part.length + 1;
  }
  return own.length === parts.length ? i : value ? { ...i, text: own.join(';') } : null;
}

/**
 * The first value from an open source, in order of preference (a test picks among several). A solution's is taken
 * only when no open source gives the compound's own: "88% solution: 110 °C at 760 mm Hg" never before "200 °C".
 */
function pick(record: ViewRecord, heading: string, prefer: (i: Item) => boolean = () => true, accept: (i: Item) => boolean = () => true): Sourced | null {
  const all = items(record, heading).filter((i) => usable(i) && accept(i)).map((i) => ({ i, own: ownItem(i) }));
  const pure = all.filter((x) => x.own && accept(x.own)), from = pure.length ? pure : all;
  for (const s of OPEN_SOURCES) {
    const mine = from.filter((x) => x.i.source === s);
    const best = mine.find((x) => prefer(x.own ?? x.i)) ?? mine[0];
    if (best) return { text: best.i.text.replace(/\s+/g, ' ').slice(0, KEPT), source: SHORT[s] };
  }
  return null;
}

const at25 = (i: Item) => /25 ?°C|77 ?°F/.test(i.text);
/** A vapour pressure near room temperature, or one that names no temperature. */
const roomTemp = (i: Item) => {
  if (/room temp/i.test(i.text)) return true;
  const c = [...i.text.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*C/g)].map((m) => Number(m[1]));
  const f = [...i.text.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*F/g)].map((m) => Number(m[1]));
  const k = [...i.text.matchAll(/(\d+(?:\.\d+)?)\s*K\b/g)].map((m) => Number(m[1]));
  if (!c.length && !f.length && !k.length) return true;
  return c.some((t) => t >= 15 && t <= 30) || f.some((t) => t >= 59 && t <= 86) || k.some((t) => t >= 288 && t <= 303);
};

export interface RecordInput {
  name: string;
  cid: number;
  formula?: string | null;
  mw?: number | string | null;
  smiles?: string | null;
  view: ViewRecord;
}

/** A CompoundRecord from a compound's PubChem record and computed properties. */
export function compoundRecordFrom(c: RecordInput): CompoundRecord {
  const rec = c.view;
  return {
    name: c.name,
    cid: c.cid,
    formula: c.formula ?? null,
    mw: c.mw ? Number(c.mw) : null,
    smiles: c.smiles ?? null,
    vp: pick(rec, 'Vapor Pressure', at25, roomTemp),
    bp: pick(rec, 'Boiling Point', (i) => /760|°C/.test(i.text)),
    mp: pick(rec, 'Melting Point', (i) => /°C/.test(i.text)),
    density: pick(rec, 'Density', (i) => /g\/cu cm|g\/mL|g\/cm3/i.test(i.text)),
    flash: pick(rec, 'Flash Point', (i) => /°C/.test(i.text)),
    // for the pKa in Water table
    pka: pickAll(rec, 'Dissociation Constants', (i) => /pK|\d/.test(i.text)),
  };
}

/** True when an open source gave a physical constant for the Physical Constants table. */
export function hasConstants(r: CompoundRecord): boolean {
  return !!(r.mp || r.bp || r.density || r.flash || r.vp);
}
