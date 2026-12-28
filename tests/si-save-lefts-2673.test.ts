// Left from the review of the shared-project saves: saying whose version stays works when the file leaves out an empty part that drawing the page puts in.
import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { flagsOf, type ChangedOutsideError, type Json, SiProject } from '../src/si/project';

async function project() {
  const disk = new MemoryFolder('Example'), made = await SiProject.create(disk, 'Example'), s = await made.addSection('data', 'Data');
  await made.addCompound(s.id, undefined, 'Benzoic acid');
  const p = await SiProject.open(new JournalFolder(disk)), c = p.compounds[0]!, file = `${c.folder}/compound.json`;
  const read = async (): Promise<Json> => JSON.parse((await disk.readText(file))!) as Json;
  const outside = async (f: (x: Json) => void): Promise<void> => { const x = await read(); f(x); await disk.writeText(file, JSON.stringify(x)); };
  return { p, c, read, outside };
}
/** Yield changed there (no "flags" in the file), then here: the refusal. */
async function refused() {
  const w = await project();
  await w.p.setValue(w.c, 'yield', { percent: '40' });
  await w.outside((x) => { (x.values as Json).yield = { percent: '50' }; delete x.flags; });
  const e = await w.p.setValue(w.c, 'yield', { percent: '82' }).catch((x: unknown) => x) as ChangedOutsideError;
  return { ...w, e };
}

describe('the other version of a compound', () => {
  it('is taken although drawing the page has put an empty part in since', async () => {
    const { p, c, e, read } = await refused();
    flagsOf(c);
    p.takeTheirs(e);
    // (the value from before, typed again, is a change of its own now)
    await p.setValue(c, 'yield', { percent: '40' });
    expect((await read()).values).toMatchObject({ yield: { percent: '40' } });
  });
});
