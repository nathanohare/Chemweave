// A command that needs the chemistry engine says why the engine failed, once it has failed for
// good, rather than that it is still loading (it will never finish loading then).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { engineDownText } from '../src/chem/engine-down';
import { importPdfDrawings, importPictures, readForEditing, type ImportHost } from '../src/ui/import-structures';

const FAILED = 'The chemistry engine could not load. Restart Chemweave to try again.';

function host(chem: { ready: boolean; error?: string }, said: string[]): ImportHost {
  return {
    style: () => { throw new Error('not reached'); },
    chem: chem as ImportHost['chem'],
    ai: () => { throw new Error('not reached'); },
    flash: (msg) => { said.push(msg); },
    place: () => { throw new Error('not reached'); },
  };
}

describe('engineDownText', () => {
  it('gives the failure once the engine has failed for good, and says it is loading otherwise', () => {
    expect(engineDownText({ ready: false, error: FAILED })).toBe(FAILED);
    expect(engineDownText({ ready: false, error: '' })).toBe('The chemistry engine is still loading; try again in a moment.');
    expect(engineDownText({ ready: false }, '')).toBe('The chemistry engine is still loading.');
    expect(engineDownText({ ready: false }, ' paste again in a moment')).toBe('The chemistry engine is still loading; paste again in a moment.');
  });
});

describe('Import Structures with a failed chemistry engine', () => {
  const picture = { pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } } as never;
  it('says why the engine failed, not that it is still loading', async () => {
    const said: string[] = [];
    const h = host({ ready: false, error: FAILED }, said);
    await importPictures(h, [picture], { title: '', note: '', tickDoubtful: false, photo: false });
    await importPdfDrawings(h, [picture], [], { file: 'scan.pdf' } as never);
    expect(await readForEditing(h, picture)).toBeNull();
    expect(said).toEqual([FAILED, FAILED, FAILED]);
  });

  it('still says it is loading while it loads', async () => {
    const said: string[] = [];
    await importPictures(host({ ready: false }, said), [picture], { title: '', note: '', tickDoubtful: false, photo: false });
    expect(said).toEqual(['The chemistry engine is still loading; try again in a moment.']);
  });
});

describe('the commands in main.ts', () => {
  it('say what engineDownText says, with no message of their own that the engine is still loading', () => {
    // (the one message of its own left is Paste's "Pasted as text", which gives the failure too)
    for (const file of ['src/main.ts', 'src/ui/import-structures.ts']) {
      const src = readFileSync(file, 'utf8');
      const own = src.split('\n').filter((l) => /['`][^'`]*chemistry engine is still loading/i.test(l) && !l.includes('Pasted as text'));
      expect(own, file).toEqual([]);
    }
  });
});
