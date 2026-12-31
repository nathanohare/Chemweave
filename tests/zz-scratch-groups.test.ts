import { it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { estimatePka } from '../src/chem/pka';
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const G = process.env.GROUP ?? 'oxime', SPLIT = process.env.SPLIT ?? 'tune';
it('score', () => {
  const rows = JSON.parse(readFileSync('/tmp/work/sites.json', 'utf8')).filter((r: any) => r.group === G && r.split === SPLIT);
  const bar = (v: number) => (v >= 1 && v <= 25 ? 1 : v <= 35 && v > 25 ? 2 : 3);
  let inside = 0, n = 0;
  for (const r of rows) {
    const m = RDKit.get_mol(r.smi); if (!m) continue;
    const all = estimatePka(m.get_json()); m.delete();
    const s = all.find((x) => x.atom === r.atom && x.kind === r.kind);
    n++; const ok = s && Math.abs(s.pka - r.y) <= bar(r.y); if (ok) inside++;
    if (SPLIT === 'tune' && !process.env.QUIET) console.log(ok ? ' ' : 'X', r.smi.padEnd(50), r.atom, r.y, s?.pka ?? '-', s?.group ?? JSON.stringify(all.filter((x) => x.kind === r.kind).map((x) => [x.atom, x.group, x.pka])));
  }
  console.log(`${G} ${SPLIT}: ${inside}/${n} inside the bar`);
});
