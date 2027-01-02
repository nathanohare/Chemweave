// PubChem (pubchem.ncbi.nlm.nih.gov, the US National Library of Medicine's free database):
// names OPSIN can't read (trade names, common names, abbreviations such as DMAP or DIPEA),
// and for a drawn structure its common name, CAS number, GHS hazards and measured properties.
// Only the name typed or the structure's SMILES is sent. It needs the internet; everything else
// in the app works without it. Requests go one after another, inside PubChem's limit of 5 a second, even when a
// whole column of names in a sheet is looked up at once.

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const VIEW = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound';
export const PUBCHEM_HOST = 'pubchem.ncbi.nlm.nih.gov';

import { ownBoiling, ownTemperature, readDensity, readMeltingPoint } from './bench';
import { anotherDensity, meltsNot, plainDegrees, withoutSolutions } from './source-values';
import { normalBoilingText } from './boiling-point';
import { trimEndChars } from '../text/space-runs';
import type { CompoundCard } from '../sheet/compound';
import { cxFields, cxSmiles, smilesAtoms } from './reaction-io';

export type Fetch = typeof fetch;

/** A compound's page on PubChem, to open in the browser. */
export const compoundPage = (cid: number): string => `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`;

export class PubChemError extends Error {}

/** PubChem asks for no more than 5 requests a second: each waits its turn, a fifth of a second apart. */
const GAP_MS = 210;
let queue: Promise<void> = Promise.resolve();
function turn(): Promise<void> {
  const mine = queue.then(() => new Promise<void>((r) => setTimeout(r, GAP_MS)));
  const go = queue;
  queue = mine;
  return go;
}

/**
 * `p`, or a rejection once `signal` aborts: for reading a response's body, which a server can
 * stall after sending its headers (the timeout has to cover the body too).
 */
export function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  // (the promise left behind still settles: its failure is caught here, so it isn't reported as
  // an unhandled rejection)
  if (signal.aborted) { p.catch(() => {}); return Promise.reject(new DOMException('Aborted', 'AbortError')); }
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    p.then((v) => { signal.removeEventListener('abort', stop); resolve(v); }, (e) => { signal.removeEventListener('abort', stop); reject(e); });
  });
}

async function get(url: string, fetchFn: Fetch, init?: RequestInit, timeoutMs = 15000): Promise<unknown | null> {
  await turn();
  const ctl = new AbortController();
  // the timer runs until the body has been read, not only until the headers come
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetchFn(url, { ...init, signal: ctl.signal });
    } catch (e) {
      throw new PubChemError(ctl.signal.aborted ? 'PubChem did not answer in time. Try again in a moment.' : 'Could not reach PubChem: is this computer online?');
    }
    if (res.status === 404) return null; // PubChem's "not found"
    if (res.status === 503) throw new PubChemError('PubChem is busy just now. Try again in a few seconds.');
    if (!res.ok) throw new PubChemError(`PubChem answered with an error (${res.status}).`);
    try {
      return await untilAborted(res.json(), ctl.signal);
    } catch {
      throw new PubChemError(ctl.signal.aborted ? 'PubChem did not answer in time. Try again in a moment.' : 'PubChem\'s answer could not be read. Try again in a moment.');
    }
  } finally {
    clearTimeout(timer);
  }
}

/** The SMILES in a PubChem property record (named SMILES since 2025, IsomericSMILES before). */
function smilesOf(p: Record<string, unknown>): string | null {
  for (const k of ['SMILES', 'IsomericSMILES', 'CanonicalSMILES', 'ConnectivitySMILES']) if (typeof p[k] === 'string' && p[k]) return p[k] as string;
  return null;
}

/** A name, trade name or abbreviation looked up on PubChem: its best match, or null when PubChem doesn't know it. */
export async function pubchemName(name: string, fetchFn: Fetch = fetch, timeoutMs?: number): Promise<{ cid: number; smiles: string; title: string } | null> {
  const q = name.trim();
  if (!q) return null;
  const data = (await get(`${PUG}/compound/name/${encodeURIComponent(q)}/property/IsomericSMILES,Title/JSON`, fetchFn, undefined, timeoutMs)) as
    { PropertyTable?: { Properties?: Record<string, unknown>[] } } | null;
  const p = data?.PropertyTable?.Properties?.[0];
  const smiles = p && smilesOf(p);
  if (!p || !smiles || typeof p.CID !== 'number') return null;
  return { cid: p.CID, smiles, title: typeof p.Title === 'string' ? p.Title : q };
}

/** How a racemate or a relative configuration was found: as the compound without the configuration, or as the enantiomer drawn. */
export type FoundAs = 'without' | 'drawn';

/**
 * What to ask PubChem for a structure, best first. PubChem's search reads a CXSMILES as the SMILES
 * before its |…| extras, so a racemate (alanine with |&1:1|) would come back as the enantiomer drawn
 * (L-alanine, CID 5950) and not as the racemate (DL-alanine, CID 602: a record with no
 * configuration). With "and" groups of one stereocenter each, it is asked for without those centers'
 * configuration, then as drawn. With a group of several, or an "or" group, it is asked for as drawn:
 * the centers' configuration to each other (or the one enantiomer it is) would be lost.
 */
export function askedAs(smiles: string): { smiles: string; as?: FoundAs }[] {
  const cx = cxSmiles(smiles);
  if (!cx) return [{ smiles }];
  const atoms = smilesAtoms(cx.smiles), groups = new Map<string, number[]>();
  for (const f of cxFields(cx.extras)) {
    const g = /^([&o]\d+):(\d+(?:,\d+)*)$/.exec(f);
    // (an atom with no configuration drawn says nothing in a group)
    const at = g?.[2].split(',').map(Number).filter((k) => atoms[k]?.includes('@')) ?? [];
    if (g && at.length) groups.set(g[1], [...(groups.get(g[1]) ?? []), ...at]);
  }
  if (!groups.size) return [{ smiles: cx.smiles }];
  const drawn = { smiles: cx.smiles, as: 'drawn' as const };
  if ([...groups].some(([name, at]) => name[0] !== '&' || at.length > 1)) return [drawn];
  const flat = new Set([...groups.values()].flat());
  let without = '', from = 0;
  atoms.forEach((atom, i) => {
    const at = cx.smiles.indexOf(atom, from);
    without += cx.smiles.slice(from, at) + (flat.has(i) ? atom.replace(/@+(?:(?:TH|AL|SP|TB|OH)\d+)?/, '') : atom);
    from = at + atom.length;
  });
  without += cx.smiles.slice(from);
  return [{ smiles: without, as: 'without' }, drawn];
}

/** Why the record found for a racemate or a relative configuration may not be of it (empty when it is). */
export const foundAsText = (as?: FoundAs): string => (as === 'drawn' ? 'The structure is a racemate or has a relative configuration. This record is of the enantiomer drawn, so its name, CAS number and measured values may differ.' : '');

/** PubChem's compound number for a structure, and how a racemate was found; null when it isn't in PubChem. */
export async function pubchemFind(smiles: string, fetchFn: Fetch = fetch): Promise<{ cid: number; as?: FoundAs } | null> {
  for (const q of askedAs(smiles)) {
    // sent in the body: SMILES has characters (#, /, \) that don't travel well in an address
    const data = (await get(`${PUG}/compound/smiles/cids/JSON`, fetchFn, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ smiles: q.smiles }).toString(),
    })) as { IdentifierList?: { CID?: number[] } } | null;
    const cid = data?.IdentifierList?.CID?.[0];
    if (cid && cid > 0) return q.as ? { cid, as: q.as } : { cid };
  }
  return null;
}

/** PubChem's compound number for a structure, or null when it isn't in PubChem. */
export async function pubchemCid(smiles: string, fetchFn: Fetch = fetch): Promise<number | null> {
  return (await pubchemFind(smiles, fetchFn))?.cid ?? null;
}

/** Is this a CAS Registry Number with the right check digit? ("50-78-2" for aspirin.) */
export function isCas(text: string): boolean {
  const m = /^(\d{2,7})-(\d{2})-(\d)$/.exec(text.trim());
  if (!m) return false;
  const digits = (m[1] + m[2]).split('').reverse();
  const sum = digits.reduce((s, d, i) => s + Number(d) * (i + 1), 0);
  return sum % 10 === Number(m[3]);
}

/** The CAS numbers among PubChem's synonyms, most used first (PubChem lists the main one first). */
export function casNumbers(synonyms: string[]): string[] {
  return [...new Set(synonyms.map((s) => s.trim()).filter(isCas))];
}

export interface Hazards {
  signal: 'Danger' | 'Warning' | null;
  /** Pictograms: name (Flammable, Corrosive, Irritant, Acute Toxic…) and GHS number ("GHS02"). */
  pictograms: { name: string; code: string }[];
  /** H statements, each once: code and wording. */
  statements: { code: string; text: string }[];
}

// PUG View's nested sections
interface ViewInfo {
  Name?: string;
  Value?: { StringWithMarkup?: { String?: string; Markup?: { Extra?: string; Type?: string; URL?: string }[] }[]; Number?: number[]; Unit?: string };
}
interface ViewSection { TOCHeading?: string; Section?: ViewSection[]; Information?: ViewInfo[] }

function infos(s: ViewSection | undefined, out: ViewInfo[] = []): ViewInfo[] {
  if (!s) return out;
  out.push(...(s.Information ?? []));
  for (const c of s.Section ?? []) infos(c, out);
  return out;
}

/** The GHS hazard summary from PubChem's "GHS Classification" section (all the sources it collects, merged). */
export function readHazards(view: unknown): Hazards {
  const info = infos((view as { Record?: ViewSection })?.Record);
  const out: Hazards = { signal: null, pictograms: [], statements: [] };
  for (const i of info) {
    const strings = i.Value?.StringWithMarkup ?? [];
    if (i.Name === 'Pictogram(s)') {
      for (const s of strings) {
        for (const m of s.Markup ?? []) {
          if (!m.Extra || out.pictograms.some((p) => p.name === m.Extra)) continue;
          out.pictograms.push({ name: m.Extra, code: /GHS\d{2}/.exec(m.URL ?? '')?.[0] ?? '' });
        }
      }
    } else if (i.Name === 'Signal') {
      const w = strings[0]?.String?.trim();
      // Danger wins over Warning when the sources differ
      if (w === 'Danger' || (w === 'Warning' && out.signal !== 'Danger')) out.signal = w;
    } else if (i.Name === 'GHS Hazard Statements') {
      for (const s of strings) {
        // (statements for two or three routes together, however the source spaces them: H300+H310, H300 + H310)
        const said = (s.String?.trim() ?? '').replace(/^H\d{3}[A-Za-z]{0,3}(?: {0,9}\+ {0,9}H\d{3}[A-Za-z]{0,3}){1,4}/, (c) => c.replaceAll(' ', ''));
        const m = /^(H\d{3}[A-Za-z]*(?:\+H\d{3}[A-Za-z]*)*)\s*(?:\([^)]*\))?\s*:?\s*(.*)$/.exec(said);
        if (!m || out.statements.some((x) => x.code === m[1])) continue;
        // drop PubChem's notes on the end: "[Warning Acute toxicity, oral]"
        out.statements.push({ code: m[1], text: m[2].replace(/\s*\[[^\]]*\]\s*$/, '').trim() });
      }
    }
  }
  out.statements.sort((a, b) => a.code.localeCompare(b.code));
  out.pictograms.sort((a, b) => a.code.localeCompare(b.code));
  return out;
}

/** The values reported under a PUG View heading such as "Melting Point" (as written by each source), the first `max` of them. */
export function readValues(view: unknown, max = 3): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const i of infos((view as { Record?: ViewSection })?.Record)) {
    // a value is written out ("275 °F (NTP, 1992)") or given as a number and unit
    const texts = (i.Value?.StringWithMarkup ?? []).map((s) => s.String);
    if (i.Value?.Number?.length) texts.push(`${i.Value.Number.join('–')}${i.Value.Unit ? ` ${i.Value.Unit}` : ''}`);
    for (const raw of texts) {
      const t = raw?.trim();
      if (t && !seen.has(t)) { seen.add(t); out.push(t); }
      if (out.length >= max) return out;
    }
  }
  return out;
}

export interface Compound {
  cid: number;
  /** PubChem's name for it (often the common name). */
  title: string;
  iupac: string;
  cas: string[];
  hazards: Hazards;
  meltingPoint: string[];
  boilingPoint: string[];
  density: string[];
  /** Which of these three lists' texts give only a solution's value, not the compound's own. */
  ofSolution?: { meltingPoint: string[]; boilingPoint: string[]; density: string[] };
  /** More measured values for the bench, as each source writes them. */
  vaporPressure?: string[];
  flashPoint?: string[];
  refractiveIndex?: string[];
}

/**
 * How many of a heading's values are read, to choose among: every one of them. The page is already
 * downloaded and read through, so stopping at twenty saved no work worth the values it left behind,
 * which the reading below chooses among (a solution's value, or one with no temperature in it, is
 * passed over for the compound's own however late the source that gives it).
 */
const MOST_READ = Infinity;
/** How many of them the Analysis panel lists. */
const LISTED = 3;

/** The texts `isOwn` holds for first, the others after them, each in PubChem's order: so that a solution's value never takes the place of the compound's own in a list cut short. */
function ownFirst(texts: string[], isOwn: (t: string) => boolean): string[] {
  const own: string[] = [], others: string[] = [];
  for (const t of texts) (isOwn(t) ? own : others).push(t);
  return [...own, ...others];
}

/** The compound's own boiling point to show, as its source writes it: the one at normal pressure; undefined when only a solution's is given. */
function boilingText(all: string[], smiles: string): string | undefined {
  // (chosen by what is the compound's own in each text, "200 °C; 88% solution: 110 °C at 760 mm Hg", and given whole)
  const own = all.map((t) => ({ t, own: ownBoiling(t, smiles) })).filter((x) => x.own);
  const normal = normalBoilingText(own.map((x) => x.own));
  return own.find((x) => x.own === normal)?.t;
}

/** The first boiling points as written, solutions' last, with the one at normal pressure among them when a later source gives it. */
function boilingTexts(view: unknown, smiles: string): string[] {
  const all = readValues(view, MOST_READ), normal = boilingText(all, smiles);
  const first = ownFirst(all, (t) => !!ownBoiling(t, smiles)).slice(0, LISTED);
  return normal === undefined || first.includes(normal) ? first : [normal, ...first.slice(0, LISTED - 1)];
}

/** Whether a source's text gives only the temperature the compound loses its water at, or a glass transition. */
function noMelting(t: string): boolean {
  // ("deg C", "degrees Celsius", "120 C" and "393 K" too)
  const p = plainDegrees(t), all = [...p.matchAll(/\d(?:\s?[-–]\s?\d{1,4})?\s?(?:°|deg(?:rees?)?\.?)?\s?(?:Celsius|Fahrenheit|kelvin|[CFK])(?![A-Za-z])/gi)];
  return all.some((m) => meltsNot(trimEndChars(p.slice(0, m.index), '0123456789.'), p.slice(m.index + m[0].length))) && readMeltingPoint([t]) === null;
}

/** The first melting points as written, those that are none last: not "loses 2H2O at 120 °C", or a solution's, first while another source gives one. */
function meltingTexts(view: unknown): string[] {
  return ownFirst(readValues(view, MOST_READ), (t) => { const own = ownTemperature(t); return !!own && !noMelting(own); }).slice(0, LISTED);
}

/** The first densities as written, those that aren't the compound's own last: a solution's, a gas's, or only words. */
function densityTexts(view: unknown, title: string): string[] {
  return ownFirst(readValues(view, MOST_READ), (t) => readDensity([t], title) !== null).slice(0, LISTED);
}

/** Whether a melting point's text, or a density's, gives something of the compound's own and not only of a solution. */
const ownMelting = (t: string): boolean => !!ownTemperature(t).trim();
// (a density's may name only the strength after the value, "1.23 for 70% solution")
const ownDensity = (t: string): boolean => {
  const all = t.split(';').filter((part) => part.trim()), own = all.filter(isOwnDensity);
  // (nor is a remark beside a solution's a density, "1.18 for 37% HCl; will sink at 20 °C"; a gas's in g/L is one, though not read as a number here)
  return own.length === all.length ? own.length > 0 : own.some((part) => readDensity([part]) !== null || /\d ?[mk]?g ?\/ ?(?:L|dm|m|cu)/i.test(part));
};
const isOwnDensity = (t: string): boolean => withoutSolutions(t).split(';').some((part) => !!part.trim() && !anotherDensity(part) && !anotherDensity(part.replace(/^\D{0,40}\d{1,4}(?:\.\d{1,8})?/, '')));

/** Everything the Analysis panel shows for a compound, by its PubChem number; `smiles`, its structure, tells a salt's own boiling point from its solution's. */
export async function pubchemCompound(cid: number, fetchFn: Fetch = fetch, smiles = ''): Promise<Compound> {
  const props = (await get(`${PUG}/compound/cid/${cid}/property/Title,IUPACName/JSON`, fetchFn)) as { PropertyTable?: { Properties?: Record<string, unknown>[] } } | null;
  const p = props?.PropertyTable?.Properties?.[0] ?? {};
  const syn = (await get(`${PUG}/compound/cid/${cid}/synonyms/JSON`, fetchFn)) as { InformationList?: { Information?: { Synonym?: string[] }[] } } | null;
  const view = (heading: string) => get(`${VIEW}/${cid}/JSON?heading=${encodeURIComponent(heading)}`, fetchFn);
  // one at a time: PubChem allows five requests a second
  const got: unknown[] = [];
  for (const h of ['GHS Classification', 'Melting Point', 'Boiling Point', 'Density', 'Vapor Pressure', 'Flash Point', 'Refractive Index']) got.push(await view(h));
  const [ghs, mp, bp, density, vp, flash, ri] = got;
  const title = typeof p.Title === 'string' ? p.Title : '';
  const meltingPoint = meltingTexts(mp), boilingPoint = boilingTexts(bp, smiles), densities = densityTexts(density, title);
  const ofSolution = { meltingPoint: meltingPoint.filter((t) => !ownMelting(t)), boilingPoint: boilingPoint.filter((t) => !ownBoiling(t, smiles).trim()), density: densities.filter((t) => !ownDensity(t)) };
  return {
    cid,
    title,
    iupac: typeof p.IUPACName === 'string' ? p.IUPACName : '',
    cas: casNumbers(syn?.InformationList?.Information?.[0]?.Synonym ?? []),
    hazards: readHazards(ghs),
    meltingPoint,
    boilingPoint,
    density: densities,
    ...(Object.values(ofSolution).some((l) => l.length) ? { ofSolution } : {}),
    // (not listed anywhere, only read: all of them, since the readers pass over a solution's)
    vaporPressure: readValues(vp, MOST_READ),
    flashPoint: readValues(flash, MOST_READ),
    refractiveIndex: readValues(ri, MOST_READ),
  };
}

const CARD_PROPS = 'Title,IUPACName,MolecularFormula,MolecularWeight,ExactMass,IsomericSMILES,InChI,InChIKey,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount,HeavyAtomCount,Charge,Complexity';

/** A number PubChem sends as text ("180.16") or as a number. */
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);

/**
 * A compound's card for the Compound data type (sheets): looked up by name, SMILES or CID.
 * With `measured`, also its melting and boiling points, density and GHS hazards (four more
 * requests, so slower). Null when PubChem doesn't know it. `said` is told how a racemate was found.
 */
export async function pubchemCard(q: { name: string } | { smiles: string } | { cid: number }, measured: boolean, fetchFn: Fetch = fetch, said?: (as: FoundAs) => void): Promise<CompoundCard | null> {
  if ('smiles' in q && cxSmiles(q.smiles)) {
    const found = await pubchemFind(q.smiles, fetchFn);
    if (!found) return null;
    if (found.as) said?.(found.as);
    q = { cid: found.cid };
  }
  let data: { PropertyTable?: { Properties?: Record<string, unknown>[] } } | null;
  if ('smiles' in q) {
    data = (await get(`${PUG}/compound/smiles/property/${CARD_PROPS}/JSON`, fetchFn, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ smiles: q.smiles }).toString(),
    })) as typeof data;
  } else {
    const where = 'cid' in q ? `cid/${q.cid}` : `name/${encodeURIComponent(q.name.trim())}`;
    if ('name' in q && !q.name.trim()) return null;
    data = (await get(`${PUG}/compound/${where}/property/${CARD_PROPS}/JSON`, fetchFn)) as typeof data;
  }
  const p = data?.PropertyTable?.Properties?.[0];
  if (!p || typeof p.CID !== 'number' || p.CID <= 0) return null;
  const cid = p.CID;
  const fields: Record<string, string | number> = {};
  const put = (k: string, v: string | number | undefined) => { if (v !== undefined && v !== '') fields[k] = v; };
  const title = typeof p.Title === 'string' && p.Title ? p.Title : 'name' in q ? q.name.trim() : `CID ${cid}`;
  put('Name', title);
  put('IUPAC name', typeof p.IUPACName === 'string' ? p.IUPACName : undefined);
  put('Formula', typeof p.MolecularFormula === 'string' ? p.MolecularFormula : undefined);
  put('Molecular weight', num(p.MolecularWeight));
  put('Exact mass', num(p.ExactMass));
  put('PubChem CID', cid);
  put('SMILES', smilesOf(p) ?? undefined);
  put('InChI', typeof p.InChI === 'string' ? p.InChI : undefined);
  put('InChIKey', typeof p.InChIKey === 'string' ? p.InChIKey : undefined);
  put('XLogP', num(p.XLogP));
  put('TPSA', num(p.TPSA));
  put('H-bond donors', num(p.HBondDonorCount));
  put('H-bond acceptors', num(p.HBondAcceptorCount));
  put('Rotatable bonds', num(p.RotatableBondCount));
  put('Heavy atoms', num(p.HeavyAtomCount));
  put('Charge', num(p.Charge));
  put('Complexity', num(p.Complexity));
  const syn = (await get(`${PUG}/compound/cid/${cid}/synonyms/JSON`, fetchFn)) as { InformationList?: { Information?: { Synonym?: string[] }[] } } | null;
  put('CAS', casNumbers(syn?.InformationList?.Information?.[0]?.Synonym ?? [])[0]);
  if (measured) {
    const view = (heading: string) => get(`${VIEW}/${cid}/JSON?heading=${encodeURIComponent(heading)}`, fetchFn);
    // (the compound's own only, as the Analysis panel reads them: a formula takes the field for the compound's)
    put('Melting point', meltingTexts(await view('Melting Point')).find(ownMelting));
    put('Boiling point', boilingText(readValues(await view('Boiling Point'), MOST_READ), smilesOf(p) ?? ''));
    put('Density', densityTexts(await view('Density'), title).find(ownDensity));
    const hz = readHazards(await view('GHS Classification'));
    put('GHS signal', hz.signal ?? undefined);
    put('Hazard statements', hz.statements.map((s) => s.code).join(', '));
  }
  put('PubChem page', compoundPage(cid));
  return { cid, name: title, fields, looked: new Date().toISOString() };
}

/** PubChem's compound number for a CAS Registry Number, or null when it has none. */
export async function pubchemCidForCas(cas: string, fetchFn: Fetch = fetch): Promise<number | null> {
  const data = (await get(`${PUG}/compound/xref/RN/${encodeURIComponent(cas.trim())}/cids/JSON`, fetchFn)) as { IdentifierList?: { CID?: number[] } } | null;
  const cid = data?.IdentifierList?.CID?.[0];
  return cid && cid > 0 ? cid : null;
}

/**
 * A CAS RN's structure on PubChem: the compound filed under that number (the first, when PubChem
 * files several under it: `count` says how many), or null when PubChem doesn't list it.
 */
export async function pubchemByCas(cas: string, fetchFn: Fetch = fetch): Promise<{ cid: number; smiles: string; title: string; count: number } | null> {
  const ids = (await get(`${PUG}/compound/name/${encodeURIComponent(cas)}/cids/JSON`, fetchFn)) as { IdentifierList?: { CID?: number[] } } | null;
  const cids = (ids?.IdentifierList?.CID ?? []).filter((c) => c > 0);
  if (!cids.length) return null;
  const data = (await get(`${PUG}/compound/cid/${cids[0]}/property/IsomericSMILES,Title/JSON`, fetchFn)) as
    { PropertyTable?: { Properties?: Record<string, unknown>[] } } | null;
  const p = data?.PropertyTable?.Properties?.[0];
  const smiles = p && smilesOf(p);
  if (!p || !smiles) return null;
  return { cid: cids[0], smiles, title: typeof p.Title === 'string' ? p.Title : '', count: cids.length };
}

/**
 * A drawn structure's CAS RNs on PubChem (main one first), with its PubChem name and number;
 * null when PubChem has no record of the structure. Two requests.
 */
export async function pubchemCasOf(smiles: string, fetchFn: Fetch = fetch): Promise<{ cid: number; title: string; cas: string[]; as?: FoundAs } | null> {
  const found = await pubchemFind(smiles, fetchFn);
  if (!found) return null;
  const { cid, as } = found;
  const syn = (await get(`${PUG}/compound/cid/${cid}/synonyms/JSON`, fetchFn)) as { InformationList?: { Information?: { Synonym?: string[] }[] } } | null;
  const names = syn?.InformationList?.Information?.[0]?.Synonym ?? [];
  // the first synonym is PubChem's title for it
  return { cid, title: names[0] ?? '', cas: casNumbers(names), ...(as && { as }) };
}
