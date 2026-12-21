import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { drawnOutMolfile } from '../src/chem/molfile';
import { confirmedName } from '../src/chem/namer';
import { Recovery } from '../src/keep/recovery';
import { getTextChecked, memoryStore, putText } from '../src/keep/store';

describe('Racemic structures in the Assistant and Find Structure', () => {
  it('preserves the stereo collection and declines an unverified enantiomer name', async () => {
    const d = new Doc();
    d.edit('Draw', () => {
      // IUPAC Periodic Table, C, F, Cl and Br. BIOVIA CTfile Formats (2020), STERAC.
      const c = d.addAtom(0, 0, 6);
      d.addBond(c.id, d.addAtom(20, 0, 9).id, 1, 'wedge');
      d.addBond(c.id, d.addAtom(-10, 17, 17).id);
      d.addBond(c.id, d.addAtom(-10, -17, 35).id);
      addChiralFlag(d, d.atoms.keys(), 'Racemic');
    });
    const mb = drawnOutMolfile(d, d.atoms.keys()).molblock;
    expect(mb).toMatch(/MDLV30\/STERAC\d+/);
    const unused = async (): Promise<never> => { throw new Error('An enantiomer cannot verify this name'); };
    const result = await confirmedName(mb, { graph: unused, propose: unused, read: unused, canonical: unused });
    expect(result.ok).toBe(false);
  });

  it('uses the stereo-preserving writer in both app paths', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const assistant = main.slice(main.indexOf('async function assistantItems('));
    const selection = assistant.slice(assistant.indexOf('const smilesOf ='), assistant.indexOf('const picked ='));
    expect(selection).toContain('drawnOutMolfile(doc, atoms');
    const live = main.slice(main.indexOf('const liveHost'), main.indexOf('insert: async (cdxml, replace, who)'));
    expect(live).toContain('drawnOutMolfile(doc, f');
    const query = main.slice(main.indexOf('const findHost ='));
    expect(query.slice(0, query.indexOf('deps: {'))).toContain('drawnOutMolfile(d, d.atoms.keys())');
  });
});

describe('A temporary failure reading saved work', () => {
  it('keeps and offers old recovery copies when the manifest is unreadable', async () => {
    const mem = memoryStore(() => 1);
    await putText(mem, 'recovery/old/session.json', '{"session":"old"}');
    await putText(mem, 'recovery/old/tab-1.cdxml', 'work');
    const store = { ...mem, async getChecked(key: string) {
      if (key.endsWith('session.json')) throw new Error('Busy');
      return mem.get(key);
    } };
    const r = new Recovery(store, 'current', () => 30 * 86_400_000);
    r.oneCopy = true;
    const [session] = await r.leftOver(7);
    expect(session?.rebuilt).toBe('unreadable');
    expect(session?.tabs.map((t) => t.file)).toEqual(['tab-1.cdxml']);
    expect(mem.files.has('recovery/old/tab-1.cdxml')).toBe(true);
    await r.markOffered(session);
    expect(new TextDecoder().decode(mem.files.get('recovery/old/session.json')!.data)).toBe('{"session":"old"}');
    await expect(getTextChecked(store, 'recovery/old/session.json')).rejects.toThrow('Busy');
    await expect(getTextChecked(store, 'missing')).resolves.toBeNull();
  });
});
