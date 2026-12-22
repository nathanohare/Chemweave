// The example SI project's files, for the merge tests.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import type { Files } from '../src/si/merge/items';

const FIXTURE = 'tests/fixtures/si-example';
export function fixture(): Files {
  const out: Files = new Map();
  const walk = (dir: string): void => {
    for (const n of readdirSync(`${FIXTURE}/${dir}`)) {
      const rel = dir ? `${dir}/${n}` : n;
      if (statSync(`${FIXTURE}/${rel}`).isDirectory()) walk(rel); else out.set(rel, new Uint8Array(readFileSync(`${FIXTURE}/${rel}`)));
    }
  };
  walk('');
  return out;
}
