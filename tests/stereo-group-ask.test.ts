// Pasting or inserting a structure whose AND or OR group number the drawing already uses: the
// person is asked whether to renumber it or keep it (the maintainer's choice, 2026-12-01).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Doc } from '../src/model';

const answers: string[] = [];
const asked: string[] = [];
vi.mock('../src/ui/ask', () => ({
  askChoice: async (_title: string, message: string) => { asked.push(message); return answers.shift() ?? 'renumber'; },
}));

import { sharedStereoGroups, renumberStereoGroups } from '../src/io/ole-kept';
import { settleStereoGroups } from '../src/ui/stereo-group-ask';

/** A drawing of one stereocentre per entry, each in the group given ('and' 1 is &1). */
function drawing(groups: ['abs' | 'and' | 'or', number?][]): Doc {
  const d = new Doc();
  d.edit('draw', () => groups.forEach(([type, group], i) => d.addAtom(i * 20, 0, 6, { enhStereo: { type, group } })));
  return d;
}
const groupsOf = (d: Doc) => [...d.atoms.values()].map((a) => a.enhStereo && `${a.enhStereo.type}${a.enhStereo.group ?? ''}`);

beforeEach(() => { answers.length = 0; asked.length = 0; });

describe('stereo group numbers already used where a structure is pasted', () => {
  it('names the AND and OR groups both drawings use', () => {
    // CTfile Formats (BIOVIA 2020), V3000 collection block: MDLV30/STERACn and MDLV30/STERELn are
    // one group each across the whole molecule block
    expect(sharedStereoGroups(drawing([['and', 1], ['or', 2]]), drawing([['and', 1], ['or', 1], ['abs']]))).toEqual(['&1']);
    expect(sharedStereoGroups(drawing([['and', 1], ['or', 1]]), drawing([['or', 1], ['and', 1]]))).toEqual(['&1', 'or1']);
    expect(sharedStereoGroups(drawing([['abs']]), drawing([['and', 1]]))).toEqual([]);
  });

  it('renumbers to the next free numbers without joining the pasted drawing\'s own groups', () => {
    const src = drawing([['and', 1], ['and', 2], ['or', 1]]);
    renumberStereoGroups(drawing([['and', 1], ['and', 3]]), src);
    expect(groupsOf(src)).toEqual(['and4', 'and2', 'or1']);
  });

  it('asks before a pasted structure joins a group already in the drawing and renumbers or keeps it as picked', async () => {
    const here = drawing([['and', 1]]);
    const renumbered = drawing([['and', 1]]);
    answers.push('renumber');
    await settleStereoGroups(here, renumbered);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('&1');
    expect(groupsOf(renumbered)).toEqual(['and2']);

    const kept = drawing([['and', 1]]);
    answers.push('keep');
    await settleStereoGroups(here, kept, 'inserted');
    expect(asked[1]).toContain('inserted');
    expect(groupsOf(kept)).toEqual(['and1']);
  });

  it('asks nothing when no group number is shared', async () => {
    const src = drawing([['and', 2]]);
    await settleStereoGroups(drawing([['and', 1]]), src);
    expect(asked).toHaveLength(0);
    expect(groupsOf(src)).toEqual(['and2']);
  });
});
