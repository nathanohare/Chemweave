// Duplicate, when a copy can't be written: nothing half-filled stays in the section (src/si/duplicate.ts).
import { expect, it } from 'vitest';
import { duplicateCompound, duplicateScheme } from '../src/si/duplicate';
import { MemoryFolder } from '../src/si/folder';
import { compoundsOf, SiProject } from '../src/si/project';

/** A folder where the `n`th write from now on fails, or every one from then on (a full disk). */
class Failing extends MemoryFolder {
  after = Infinity; forGood = false; writes = 0;
  private count(): void { this.writes++; if (--this.after < 0) { if (!this.forGood) this.after = Infinity; throw new Error('No space left on the disk.'); } }
  override async writeText(...a: Parameters<MemoryFolder['writeText']>): Promise<void> { this.count(); return super.writeText(...a); }
  override async writeBytes(...a: Parameters<MemoryFolder['writeBytes']>): Promise<void> { this.count(); return super.writeBytes(...a); }
}
async function start(isScheme: boolean) {
  const folder = new Failing('P'), p = await SiProject.create(folder, 'P'), s = await p.addSection('data', 'Products');
  const k = isScheme ? await p.addScheme(s.id, undefined, 'Route') : null, c = k ? await p.addSchemeCompound(k, 0) : await p.addCompound(s.id, undefined, 'Benzene');
  if (k) await p.addSchemeCompound(k, 1);
  await p.addField(c, { key: 'notes' }).catch(() => {}); await p.writeCompoundText(c, 'notes', 'A note.');
  return { folder, p, s, copy: (n: number): Promise<unknown> => (k ? duplicateScheme(p, k, ['name', 'notes'], n) : duplicateCompound(p, c, ['name', 'notes'], n)) };
}
/** What is in the section, here and in the files. */
const there = async ({ folder, p, s }: Awaited<ReturnType<typeof start>>): Promise<unknown> => {
  const q = await SiProject.open(folder), t = q.section(s.id);
  return [s, t].map((x) => [x.items.length, compoundsOf(x).length]).concat([[p.compounds.length, q.compounds.length]]);
};

for (const isScheme of [false, true]) it(`no copy stays when one can't be written, whichever file it is: ${isScheme ? 'a scheme page' : 'a compound'}`, async () => {
  const first = await start(isScheme), from = first.folder.writes; await first.copy(2); const writes = first.folder.writes - from; expect(writes).toBeGreaterThan(5);
  let tried = 0;
  for (let n = 0; n < writes; n++) {
    const t = await start(isScheme), was = await there(t); t.folder.after = n;
    // (a new page that can't be made at all is the matter of `addCompound`, `addScheme` and `addSchemeCompound`)
    let isMade = true; for (const f of ['addCompound', 'addScheme', 'addSchemeCompound'] as const) { const make = t.p[f].bind(t.p) as (...a: unknown[]) => Promise<never>; t.p[f] = (...a: unknown[]) => make(...a).catch((e: unknown) => { isMade = false; throw e; }); }
    const got = await t.copy(2).then(() => null, (e: Error) => e.message);
    expect([n, got]).toEqual([n, expect.stringContaining('No space')]);
    if (isMade) { tried++; expect([n, await there(t)]).toEqual([n, was]); }
  }
  expect(tried).toBeGreaterThan(3);
}, 60_000);
it('when the copy can’t go to the Trash either, the message says that it is still there', async () => {
  const t = await start(false), was = t.s.items.length; t.folder.after = 3; t.folder.forGood = true;
  await expect(t.copy(1)).rejects.toThrow(/No space.*A copy, finished or not, is still in the section: delete it\./);
  expect(t.s.items.length).toBe(was + 1);
});
