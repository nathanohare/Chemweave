// Fetches the Office Open XML Transitional schemas (ECMA-376 Part 4, 5th edition, December 2016)
// from Ecma International into .cache/ooxml-schemas/, for tests/ooxml-schema.ts, which checks the
// Word, PowerPoint and Excel files this program writes against them. Usage:
//   node scripts/fetch-ooxml-schemas.mjs            (CI runs it through scripts/retry.mjs)
//
// The schemas are not kept in the repository: Ecma's copyright notice for the standard covers its
// text, and whether its BSD software licence covers the schemas of this edition isn't stated on
// the copy we can read, so they are downloaded where they are needed instead. The download is
// checked against its SHA-256, so a changed file on Ecma's site fails here rather than in a test.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';

const URL = 'https://ecma-international.org/wp-content/uploads/ECMA-376-4_5th_edition_december_2016.zip';
const SHA256 = 'bd25da1109f73762356596918bf5ff8b74a1331642dba5f1c1d1dfc6bed34ecd';
const INNER = 'OfficeOpenXML-XMLSchema-Transitional.zip';

export const SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'ooxml-schemas', 'transitional');

// (the SHA-256 of the download the schemas in the folder came from: schemas from another download, or none known, are fetched again)
const MARKER = join(SCHEMA_DIR, 'source.sha256');

/** Whether the folder holds the schemas of the download this script expects. */
export function schemasAreCurrent(dir = SCHEMA_DIR, sha = SHA256) {
  try {
    return readdirSync(dir).includes('wml.xsd') && readFileSync(join(dir, 'source.sha256'), 'utf8').trim() === sha;
  } catch {
    return false;
  }
}

async function main() {
  if (existsSync(SCHEMA_DIR) && schemasAreCurrent()) {
    console.log(`The schemas are already in ${SCHEMA_DIR}.`);
    return;
  }
  // (a timeout: Ecma's site can accept the connection and then say nothing, which would hold the job until it is cancelled)
  const res = await fetch(URL, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Ecma answered ${res.status} ${res.statusText} for ${URL}`);
  const zip = new Uint8Array(await res.arrayBuffer());
  const sum = createHash('sha256').update(zip).digest('hex');
  if (sum !== SHA256) throw new Error(`${URL} has changed (SHA-256 ${sum}, expected ${SHA256}); check it and update SHA256 here`);
  const inner = unzipSync(zip)[INNER];
  if (!inner) throw new Error(`${INNER} is not in ${URL}`);
  // (emptied first, so no schema of an earlier download is left beside the new ones)
  rmSync(SCHEMA_DIR, { recursive: true, force: true });
  mkdirSync(SCHEMA_DIR, { recursive: true });
  let n = 0;
  for (const [name, bytes] of Object.entries(unzipSync(inner))) {
    if (!name.endsWith('.xsd') || name.includes('/')) continue;
    writeFileSync(join(SCHEMA_DIR, name), bytes);
    n++;
  }
  writeFileSync(MARKER, `${SHA256}\n`);
  console.log(`Wrote ${n} schemas to ${SCHEMA_DIR}.`);
}

// (not run when a test imports it)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // (Node's fetch says only "fetch failed"; the reason, such as a connect timeout, is in its cause)
  main().catch((e) => {
    const parts = e?.cause && typeof e.cause === 'object' ? [e.cause.code, e.cause.message].filter(Boolean) : e?.cause ? [String(e.cause)] : [];
    const why = parts.length ? ` (${parts.join(': ')})` : '';
    console.error(`${e?.message ?? e}${why}`);
    process.exit(1);
  });
}
