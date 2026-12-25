// Shared SI projects: the lows the Claude reviews of the desktop sharing left (coordinators #2317).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { strToU8 } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { wordsOf } from '../src/ui/si-share';

const readSrc = (p: string): string => readFileSync(p, 'utf8');
const got = (problems: { what: string; where: string }[]) => ({ isChanged: false, brought: [], missing: [], problems }) as never;

describe('what a shared project says went wrong', () => {
  it('says which of its warnings a copy beside the project said', () => {
    const said = wordsOf(got([{ what: 'other', where: '-LAPTOP' }, { what: 'other', where: '' }]), 'My SI.chemsi');
    expect(said.lasting).toHaveLength(2);
    expect(said.ofCopies).toEqual([expect.stringContaining('“My SI-LAPTOP.chemsi” belongs')]);
  });

  it('takes a warning off the project again, for good', async () => {
    const folder = new MemoryFolder('Example SI');
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [] })));
    const p = await SiProject.open(folder);
    const [one, two] = wordsOf(got([{ what: 'other', where: '' }, { what: 'newer', where: 'A 1 (LAPTOP).chemchanges' }]), 'Example SI.chemsi').lasting;
    p.addOpenWarning(one); p.addOpenWarning(two);
    p.dropOpenWarning(one);
    expect(p.warnings).toEqual([two]);
    await p.reload();
    expect(p.warnings).toEqual([two]);
  });

  it('main.ts takes off what is over, and leaves what only a save looks at', () => {
    const mainTs = readSrc('src/main.ts');
    expect(mainTs).toContain('for (const x of told) if (!st.told.has(x) && (sawCopies || !ofCopiesTold.has(x))) p.dropOpenWarning(x);');
    expect(mainTs).toContain('const lasting = await tellSiShared(p, st, got, true);');
    // (and what opening an older project added is not this person's unsaved change)
    expect(mainTs).toContain('if (!opts.unsaved && opts.create === undefined) st.live.keepOpening();');
  });
});
