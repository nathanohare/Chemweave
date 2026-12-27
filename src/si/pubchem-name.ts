// A compound's name from PubChem (the US National Library of Medicine's free database), as Chem
// SI Assistant looks it up (its SPEC §13n.5): only when asked (Name from PubChem on the ribbon),
// because an unpublished structure should not leave the computer without the person choosing
// to. Only the structure's InChIKey is sent, not the structure:
//
//   https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/<KEY>/property/IUPACName,Title/JSON
//
// - The full InChIKey first (stereochemistry included).
// - Not found: the connectivity part (its first 14 characters: the same atoms and bonds, any
//   stereochemistry), offered only when PubChem has exactly one compound for it, and labeled
//   "without stereochemistry".
// - A salt or mixture is looked up as a whole; when it isn't found the answer says so.
// The name stays editable; compound.json keeps name.from_pubchem = {cid, name, stereo} while
// the text is unchanged, as SI Assistant keeps it.

export type Fetch = typeof fetch;

const BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/';
const PROPERTIES = 'IUPACName,Title';
/** How long a lookup may take, answer included. */
export const TIMEOUT_MS = 10000;
export const PUBCHEM_PAGE = 'https://pubchem.ncbi.nlm.nih.gov/compound/';
export const NOT_FOUND_TEXT = 'This exact structure is not in PubChem: paste the name from ChemDraw (Structure ▸ Convert Structure to Name), or use Structure to Name.';

export interface NameResult {
  /** found: the exact structure; no_stereo: only its atoms and bonds matched (one compound); not_found; error (offline…). */
  status: 'found' | 'no_stereo' | 'not_found' | 'error';
  /** The IUPAC name (PubChem's title when it has none). */
  name: string;
  title: string;
  cid: number;
  inchikey: string;
  /** What happened, in plain words. */
  message: string;
}

class NotFound extends Error {}
class Failed extends Error {}

async function getJson(url: string, fetchFn: Fetch): Promise<unknown> {
  const ctl = new AbortController();
  // (the time limit covers reading the answer too, so an answer that stalls part-way never hangs the lookup)
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctl.abort(); reject(new Failed('PubChem could not be reached. Check the internet connection and try again.')); }, TIMEOUT_MS);
  });
  try {
    let res: Response;
    try {
      res = await Promise.race([fetchFn(url, { headers: { Accept: 'application/json' }, signal: ctl.signal }), timeout]);
    } catch (e) {
      if (e instanceof Failed) throw e;
      throw new Failed('PubChem could not be reached. Check the internet connection and try again.');
    }
    if (res.status === 404) throw new NotFound();
    if (res.status === 503 || res.status === 504) throw new Failed('PubChem is temporarily busy. Try again in a moment.');
    if (!res.ok) throw new Failed(`PubChem returned an error (HTTP ${res.status}). Try again later.`);
    try {
      return await Promise.race([res.json() as Promise<unknown>, timeout]);
    } catch (e) {
      if (e instanceof Failed) throw e;
      throw new Failed('PubChem’s response could not be read. Try again later.');
    }
  } finally {
    if (timer) clearTimeout(timer);
    timeout.catch(() => {});
  }
}

function properties(answer: unknown): Record<string, unknown>[] {
  const list = (answer as { PropertyTable?: { Properties?: unknown } } | null)?.PropertyTable?.Properties;
  return Array.isArray(list) ? list.filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && !Array.isArray(p)) : [];
}

const empty = (status: NameResult['status'], inchikey: string, message: string): NameResult => ({ status, name: '', title: '', cid: 0, inchikey, message });

function result(status: 'found' | 'no_stereo', prop: Record<string, unknown>, key: string): NameResult {
  const iupac = String(prop.IUPACName ?? '').trim();
  const title = String(prop.Title ?? '').trim();
  const cid = Number.isInteger(Number(prop.CID)) ? Number(prop.CID) : 0;
  const name = iupac || title;
  if (!name) return empty('not_found', key, NOT_FOUND_TEXT);
  const where = `PubChem CID ${cid}` + (title && title !== name ? `, “${title}”` : '');
  const message = status === 'found'
    ? `Name from PubChem (${where}).`
    : `PubChem has this structure only without (or with other) stereochemistry (${where}). The name is for the structure without stereochemistry: check or add the stereodescriptors (R/S, E/Z).`;
  return { status, name, title, cid, inchikey: key, message };
}

/**
 * A racemate's V3000 molfile with the configuration of its racemic centers left out (its wedges and "and" groups), or null
 * where that would lose more: a group of several centers, whose configuration to each other is known, or an "or" group
 * (one enantiomer). Collections as BIOVIA's CTfile Formats has them, MDLV30/STERACn ATOMS=(1 3).
 */
export function withoutRacemicCenters(mol: string): string | null {
  const centers = new Set<string>(), lines = mol.split('\n');
  for (const l of lines) {
    if (!/MDLV30\/STE(?:RAC|REL)\d/.test(l)) continue;
    const m = /MDLV30\/STERAC\d+ ATOMS=\(1 (\d+)\)\s*$/.exec(l);
    if (!m) return null;
    centers.add(m[1]);
  }
  if (!centers.size) return null;
  let bonds = false;
  return lines.flatMap((l) => {
    if (/^M {2}V30 (?:BEGIN|END) BOND/.test(l)) bonds = l.includes('BEGIN');
    if (/MDLV30\/STERAC\d/.test(l)) return [];
    const b = bonds ? /^M {2}V30 \d+ \d+ (\d+) \d+ /.exec(`${l.trimEnd()} `) : null;
    return [b && centers.has(b[1]) ? l.replace(/ CFG=[123](?=\s|$)/, '') : l];
  }).join('\n');
}

/** The PubChem name of a structure, by its InChIKey; `pieces` (a salt has several) words the "not found" answer; `grouped`: a racemate or a relative configuration, whose standard InChIKey is its drawn enantiomer's; `flatKey`: a racemate's with its racemic centers' configuration left out, looked up first (withoutRacemicCenters). */
export async function lookupName(inchikey: string, pieces = 1, fetchFn: Fetch = fetch, grouped = false, flatKey = ''): Promise<NameResult> {
  const key = inchikey.trim();
  if (!key) return empty('error', '', 'An InChIKey could not be made for this structure, so it can’t be looked up.');
  const url = (k: string): string => `${BASE}${encodeURIComponent(k)}/property/${PROPERTIES}/JSON`;
  // (a racemate's own record has no configuration: DL-alanine is CID 602, L-alanine CID 5950)
  if (grouped && flatKey && flatKey !== key) {
    try {
      const props = properties(await getJson(url(flatKey), fetchFn));
      const got = props.length ? result('found', props[0], flatKey) : null;
      if (got?.status === 'found') return { ...got, message: `${got.message} Its record says nothing of the racemic center’s configuration, as for a racemate.` };
    } catch (e) {
      if (e instanceof Failed) return empty('error', key, e.message);
      if (!(e instanceof NotFound)) throw e;
    }
  }
  try {
    const props = properties(await getJson(url(key), fetchFn));
    if (props.length) {
      const got = result('found', props[0], key);
      return grouped && got.status === 'found' ? { ...got, status: 'no_stereo', message: `PubChem’s record (CID ${got.cid}) is of the enantiomer drawn, and the structure is a racemate or has a relative configuration. Check the stereodescriptors: rac- or rel-, or none.` } : got;
    }
  } catch (e) {
    if (e instanceof Failed) return empty('error', key, e.message);
    if (!(e instanceof NotFound)) throw e;
  }
  // not there as drawn: the same atoms and bonds, any stereochemistry
  let props: Record<string, unknown>[] = [];
  try {
    props = properties(await getJson(url(key.split('-')[0]), fetchFn));
  } catch (e) {
    if (e instanceof Failed) return empty('error', key, e.message);
    if (!(e instanceof NotFound)) throw e;
  }
  if (props.length === 1) return result('no_stereo', props[0], key);
  return empty('not_found', key, pieces > 1
    ? `This structure has ${pieces} pieces (a salt, say), and PubChem has no compound with exactly these pieces together. ${NOT_FOUND_TEXT}`
    : NOT_FOUND_TEXT);
}
