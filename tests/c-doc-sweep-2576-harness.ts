// What the tests of c-doc-sweep-2576 share.
import type { DocObject } from '../src/document/document';

/** A table with these words in its cells. */
export const cellsWith = (...rows: string[][]): DocObject => ({ kind: 'table', table: { cols: rows[0].map(() => 90), head: 0, rows: rows.map((r) => r.map((text) => ({ runs: text ? [{ text }] : [] }))) } }) as DocObject;
