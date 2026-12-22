// More Physical Constants rows: a few thousand compounds that an open source (HSDB, NIOSH, NOAA
// CAMEO, OSHA, DOE PAC) gives a melting or boiling point, density, flash point or vapor pressure
// for, built by scripts/kb/build-compounds.mjs --extra. Loaded when the Knowledge Base first opens,
// so it stays out of the program's start-up. Rows are keyed by PubChem CID and carry no CAS numbers
// (CAS's terms require a licence to publish them in bulk).

import data from './compounds-extra.json';
import { constantsRow, registerRecords, type CompoundRecord } from './compounds';
import { CANONICAL_ROWS, type Cell } from './tables';

/** A record as stored (empty fields left out), with the empty fields put back. */
export function fullRecord(r: Partial<CompoundRecord> & { name: string; cid: number }): CompoundRecord {
  return { formula: null, mw: null, smiles: null, vp: null, bp: null, mp: null, density: null, flash: null, ...r };
}

export const EXTRA_RECORDS: CompoundRecord[] = (data as unknown as { compounds: (Partial<CompoundRecord> & { name: string; cid: number })[] }).compounds.map(fullRecord);
registerRecords(EXTRA_RECORDS);

/** The SMILES were made canonical by RDKit when the table was built: SMILES search needn't redo them. */
const canonical = (row: Record<string, Cell>): Record<string, Cell> => { CANONICAL_ROWS.add(row); return row; };

export const extraConstantRows = (): Record<string, Cell>[] => EXTRA_RECORDS.filter((r) => r.mw || r.mp || r.bp || r.density || r.flash || r.vp).map((r) => canonical(constantsRow(r)));
