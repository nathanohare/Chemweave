// Pasting or inserting a structure whose AND or OR group number the drawing already uses: the
// person is asked whether to renumber it or keep it (the maintainer's choice, 2026-12-01).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Doc } from '../src/model';

const answers: string[] = [];
const asked: { message: string; choices: { value: string; primary?: boolean }[]; dismiss: string }[] = [];
vi.mock('../src/ui/ask', () => ({
  askChoice: async (_title: string, message: string, choices: { value: string; primary?: boolean }[], dismiss: string) => {
    asked.push({ message, choices, dismiss });
    // (no answer queued: the window closed without a choice)
    return answers.shift() ?? dismiss;
  },
}));

import { sharedStereoGroups, renumberStereoGroups, renumberStereoAtoms } from '../src/io/ole-kept';
import { askStereoGroups } from '../src/ui/stereo-group-ask';

/** A drawing of one stereocentre per entry, each in the group given ('and' 1 is &1). */
function drawing(groups: ['abs' | 'and' | 'or', number?][]): Doc {
  const d = new Doc();
  d.edit('draw', () => groups.forEach(([type, group], i) => d.addAtom(i * 20, 0, 6, { enhStereo: { type, group } })));
  return d;
}
const groupsOf = (d: Doc, ids?: number[]) => (ids ? ids.map((id) => d.atoms.get(id)!) : [...d.atoms.values()]).map((a) => a.enhStereo && `${a.enhStereo.type}${a.enhStereo.group ?? ''}`);

beforeEach(() => { answers.length = 0; asked.length = 0; });

describe('stereo group numbers already used where a structure is pasted', () => {
  it('names the AND and OR groups both drawings use in number order', () => {
    // CTfile Formats (BIOVIA 2020), V3000 collection block: MDLV30/STERACn and MDLV30/STERELn are
    // one group each across the whole molecule block
    expect(sharedStereoGroups(drawing([['and', 1], ['or', 2]]), drawing([['and', 1], ['or', 1], ['abs']]))).toEqual(['&1']);
    expect(sharedStereoGroups(drawing([['and', 10], ['and', 2], ['or', 1]]), drawing([['or', 1], ['and', 10], ['and', 2]]))).toEqual(['&2', '&10', 'or1']);
    expect(sharedStereoGroups(drawing([['abs']]), drawing([['and', 1]]))).toEqual([]);
  });

  it('renumbers to the next free numbers without joining the pasted drawing\'s own groups', () => {
    const src = drawing([['and', 1], ['and', 2], ['or', 1]]);
    renumberStereoGroups(drawing([['and', 1], ['and', 3]]), src);
    expect(groupsOf(src)).toEqual(['and4', 'and2', 'or1']);
  });

  it('renumbers a structure pasted as a molfile against the rest of the drawing in the same step', () => {
    const d = drawing([['and', 1]]);
    let ids: number[] = [];
    d.edit('Paste', () => {
      ids = [d.addAtom(100, 0, 6, { enhStereo: { type: 'and', group: 1 } }).id, d.addAtom(120, 0, 6, { enhStereo: { type: 'and', group: 2 } }).id];
      expect(sharedStereoGroups(d, ids.map((id) => d.atoms.get(id)!), new Set(ids))).toEqual(['&1']);
      renumberStereoAtoms(d, ids);
    });
    expect(groupsOf(d, ids)).toEqual(['and3', 'and2']);
    d.undo();
    expect(d.atoms.size).toBe(1);
  });

  it('asks before a pasted structure joins a group already in the drawing and renumbers by default', async () => {
    const here = drawing([['and', 1]]);
    expect(await askStereoGroups(here, drawing([['and', 1]]))).toBe(true);
    expect(asked[0].message).toContain('&1');
    expect(asked[0].dismiss).toBe('renumber');
    expect(asked[0].choices.find((c) => c.primary)?.value).toBe('renumber');
    answers.push('keep');
    expect(await askStereoGroups(here, drawing([['and', 1]]), 'inserted')).toBe(false);
    expect(asked[1].message).toContain('inserted');
  });

  it('asks nothing when no group number is shared', async () => {
    expect(await askStereoGroups(drawing([['and', 1]]), drawing([['and', 2]]))).toBe(false);
    expect(asked).toHaveLength(0);
  });

  it('keeps a long list of shared groups short', async () => {
    const many = Array.from({ length: 40 }, (_, i): ['and', number] => ['and', i + 1]);
    await askStereoGroups(drawing(many), drawing(many));
    expect(asked[0].message).toContain('35 more');
    expect(asked[0].message.length).toBeLessThan(300);
  });
});
