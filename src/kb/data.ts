// The Knowledge Base's built-in tables. Only facts the program may carry: physical
// constants and pKa values from public-domain records (compounds.ts), solvent properties (Table 1
// of Properties of Solvents Used in Organic Chemistry, solvents.ts), which solvents mix and acid strengths (lab-tables.ts), pKa values, Hammett
// constants, inorganic tables (inorganic.ts) and the glossary. Larger published tables (trace impurities in each solvent) are
// imported by the user from their own copy and kept on their computer; see tables.ts parseUserTable.

import { GLOSSARY } from './glossary';
import type { Cell, KbTable } from './tables';
import { PHYSICAL_CONSTANTS } from './compounds';
import { PKA_TABLE } from './property-tables';
import { SOLVENTS_TABLE } from './solvents';
import { ACIDS_TABLE, MISCIBILITY_TABLE } from './lab-tables';
import { HAMMETT_TABLE } from './hammett-table';
import { CO_STRETCH_TABLE, ELECTRONEGATIVITY_TABLE, HSAB_TABLE } from './inorganic';

/** The glossary as a table. */
export const GLOSSARY_TABLE: KbTable = {
  id: 'glossary',
  title: 'Abbreviations',
  about: 'What each abbreviation and acronym in the Knowledge Base means. Rest the mouse on one anywhere in these tables to see this.',
  columns: [
    { key: 'term', label: 'Abbreviation' },
    { key: 'full', label: 'Stands for' },
    { key: 'meaning', label: 'Meaning' },
    { key: 'kind', label: 'Kind', filter: true, narrow: true },
  ],
  rows: GLOSSARY.map((g) => ({ term: g.term, full: g.full, meaning: g.meaning || null, kind: g.kind })),
  sources: [{ label: 'Written for Chemweave' }],
};

/** The tables built in, in the order the window lists them. The first is shown when the window
 * opens, so it must be one with a search box (Solvents and Miscibility have none). */
export const BUILT_IN_TABLES: KbTable[] = [PHYSICAL_CONSTANTS, SOLVENTS_TABLE, MISCIBILITY_TABLE, ACIDS_TABLE, PKA_TABLE, HAMMETT_TABLE, HSAB_TABLE, ELECTRONEGATIVITY_TABLE, CO_STRETCH_TABLE, GLOSSARY_TABLE];

/** Big tables loaded when the window first opens, kept out of the program's start-up. */
export const LATER_TABLES: (() => Promise<KbTable>)[] = [
  async () => (await import('./pka')).PKA_VALUES_TABLE,
  async () => (await import('./pka-key')).KEY_PKA_TABLE,
];

/** More rows for built-in tables, loaded the same way: the big Physical Constants table. */
export const LATER_ROWS: { table: string; rows: () => Promise<Record<string, Cell>[]> }[] = [
  { table: 'physical-constants', rows: async () => (await import('./compounds-extra')).extraConstantRows() },
];
