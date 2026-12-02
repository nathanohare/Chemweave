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

import { sharedStereoGroups } from '../src/io/ole-kept';
import { insertDrawing } from '../src/io/clipboard';
import { addMolfile } from '../src/io/chem-formats';
import { askStereoGroups, askLabelClash } from '../src/ui/stereo-group-ask';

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

  it('renumbers a pasted drawing to free numbers unless the person keeps them', () => {
    const src = drawing([['and', 1], ['and', 2], ['or', 1]]);
    const d = drawing([['and', 1], ['and', 3]]);
    const sel = insertDrawing(d, src, { x: 0, y: 100 });
    expect(groupsOf(d, [...sel.atoms])).toEqual(['and4', 'and2', 'or1']);
    const kept = insertDrawing(d, src, { x: 0, y: 200 }, 'Paste', true);
    expect(groupsOf(d, [...kept.atoms])).toEqual(['and1', 'and2', 'or1']);
  });

  it('renumbers a structure pasted as a molfile unless the person keeps the numbers', () => {
    // CTfile Formats (BIOVIA 2020) V3000: one stereocentre in collection MDLV30/STERAC1
    const mb = ['', '  Example', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 C 0 0 0 0', 'M  V30 2 C 1.5 0 0 0', 'M  V30 3 O -0.75 1.3 0 0', 'M  V30 4 N -0.75 -1.3 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
      'M  V30 1 1 1 2 CFG=1', 'M  V30 2 1 1 3', 'M  V30 3 1 1 4', 'M  V30 END BOND', 'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC1 ATOMS=(1 1)', 'M  V30 END COLLECTION',
      'M  V30 END CTAB', 'M  END'].join('\n');
    const d = drawing([['and', 1]]);
    let renumbered: number[] = [], kept: number[] = [];
    d.edit('Paste', () => { renumbered = addMolfile(d, mb, 100, 0); kept = addMolfile(d, mb, 200, 0, { keepGroups: true }); });
    expect(groupsOf(d, renumbered).filter(Boolean)).toEqual(['and2']);
    expect(groupsOf(d, kept).filter(Boolean)).toEqual(['and1']);
  });

  it('asks before a pasted structure joins a group already in the drawing and renumbers by default', async () => {
    const here = drawing([['and', 1]]);
    answers.push('renumber');
    expect(await askStereoGroups(here, drawing([['and', 1]]))).toBe('renumber');
    expect(asked[0].message).toContain('&1');
    // (Esc cancels the paste: the maintainer, 2026-12-02)
    expect(asked[0].dismiss).toBe('cancel');
    expect(asked[0].choices.find((c) => c.primary)?.value).toBe('renumber');
    answers.push('keep');
    expect(await askStereoGroups(here, drawing([['and', 1]]), 'inserted')).toBe('keep');
    expect(asked[1].message).toContain('inserted');
  });

  it('asks nothing when no group number is shared', async () => {
    expect(await askStereoGroups(drawing([['and', 1]]), drawing([['and', 2]]))).toBe('renumber');
    expect(asked).toHaveLength(0);
  });

  it('cancels the paste when the window is closed with Esc', async () => {
    expect(await askStereoGroups(drawing([['and', 1]]), drawing([['and', 1]]))).toBe('cancel');
  });

  it('warns about a compound label a different compound already has and pastes only on Paste Anyway', async () => {
    expect(await askLabelClash([])).toBe(true);
    expect(asked).toHaveLength(0);
    answers.push('paste');
    expect(await askLabelClash(['1'])).toBe(true);
    expect(asked[0].message).toContain('“1”');
    expect(await askLabelClash(['1', '2a'])).toBe(false);
    expect(asked[1].dismiss).toBe('cancel');
  });

  it('keeps a long list of shared groups short', async () => {
    const many = Array.from({ length: 40 }, (_, i): ['and', number] => ['and', i + 1]);
    await askStereoGroups(drawing(many), drawing(many));
    expect(asked[0].message).toContain('35 more');
    expect(asked[0].message.length).toBeLessThan(300);
  });
});
