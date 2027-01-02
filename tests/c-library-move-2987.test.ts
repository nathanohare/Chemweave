// Moving the Compound Library to a folder that already holds one: the library there was never
// merged with this copy, so its dates come from another computer's clock and say nothing about what
// happened here first. A reference changed here keeps its change, whether it was saved before the
// move or changed while it ran, where the copy there is dated later than now; a copy really changed
// later still wins.
// (No chemistry values: what is tested is which copy of a reference and which PDF is kept.)
import { describe, expect, it } from 'vitest';
import { emptyLibrary, libraryText, parseLibrary, type LibReference, type LibraryData } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { blankRef } from '../src/document/references';

const HOUR = 3600_000;
const ref = (id: string, title: string, modified: number, pdf?: string): LibReference =>
  ({ ...blankRef('article', id), title, doi: `10.1/${id}`, added: 1, modified, ...(pdf ? { pdf } : {}) }) as LibReference;

/** A library place held in memory: its file and its attachments. */
function place(name: string, text: string | null, files: Record<string, string> = {}): LibraryPlace & { text: string | null; files: Map<string, Uint8Array> } {
  const f = new Map<string, Uint8Array>(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  const p = {
    text,
    files: f,
    read: async () => p.text,
    write: async (t: string) => { p.text = t; },
    readFile: async (n: string) => f.get(n) ?? null,
    findFile: async (n: string) => f.get(n) ?? null,
    writeFile: async (n: string, d: Uint8Array) => { f.set(n, d); },
    removeFile: async (n: string) => { f.delete(n); },
    where: async () => name,
    filePath: async () => null,
  };
  return p as never;
}
const shown = (p: { text: string | null }) => parseLibrary(p.text).references.map((r) => [r.title, r.pdf]);
const held = (p: { files: Map<string, Uint8Array> }) => [...p.files].map(([k, v]) => [k, new TextDecoder().decode(v)]).sort();

describe('moving the library to a folder that holds one', () => {
  it('keeps a reference changed and saved here before the move, over a copy stamped by a clock that is ahead', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'First', now - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, saved before the move', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, clock ahead', now + HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
    await lib.moveTo(there);
    expect(lib.data.references.map((r) => r.title)).toEqual(['Mine, saved before the move']);
    // (its PDF goes beside the one there, which stays for whoever refers to it)
    expect(shown(there)).toEqual([['Mine, saved before the move', 'r-1-2.pdf']]);
    expect(held(there)).toEqual([['r-1-2.pdf', 'mine'], ['r-1.pdf', 'theirs']]);
  });

  it('keeps the copy in the new place where nothing was changed here', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine, untouched', now - HOUR)] } as LibraryData));
    const lib = new Library(here, 0);
    await lib.load();
    const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, newer', now)] } as LibraryData));
    await lib.moveTo(there);
    expect(lib.data.references.map((r) => r.title)).toEqual(['Theirs, newer']);
  });

  it('keeps a reference changed while the PDFs are being copied, and its own PDF', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', now, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
    const lib = new Library(here, 0);
    await lib.load();
    const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs', now - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
    const write = there.writeFile.bind(there);
    let edited = false;
    (there as { writeFile: (n: string, d: Uint8Array) => Promise<void> }).writeFile = async (n: string, d: Uint8Array) => {
      if (!edited) { edited = true; lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Edited while copying', modified: Date.now() })) })); }
      return write(n, d);
    };
    await lib.moveTo(there);
    await lib.flush();
    expect(shown(there)).toEqual([['Edited while copying', 'r-1-2.pdf']]);
    expect(held(there)).toEqual([['r-1-2.pdf', 'mine'], ['r-1.pdf', 'theirs']]);
  });
});

describe('a PDF that grew in the other place', () => {
  it('shows the longer PDF when the library is moved back to where it was', async () => {
    const now = Date.now();
    const a = place('a', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', now - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'a paper' });
    const lib = new Library(a, 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    const b = place('b', null);
    await lib.moveTo(b);
    // (notes added to the PDF there, in another program)
    b.files.set('r-1.pdf', new TextEncoder().encode('a paper, with notes'));
    await lib.moveTo(a);
    await lib.flush();
    const pdf = lib.data.references[0].pdf!;
    expect([lib.data.references[0].title, new TextDecoder().decode(a.files.get(pdf)!)]).toEqual(['Mine, changed', 'a paper, with notes']);
  });

  it('keeps the copy in the new place, and its own PDF, where it was really changed later', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', now - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() - HOUR / 2 })) }));
    await lib.saveNow();
    await lib.flush();
    const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, really later', now, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
    await lib.moveTo(there);
    await lib.flush();
    expect(shown(there)).toEqual([['Theirs, really later', 'r-1.pdf']]);
    // (and no copy of this one's PDF is left there with nothing pointing at it)
    expect(held(there)).toEqual([['r-1.pdf', 'theirs']]);
  });
});

describe('the clock while the move runs', () => {

  it('does not carry a colleague’s copy from the old place as a change of ours', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      await lib.saveNow();
      await lib.flush();
      // (half an hour later a colleague saves over it in the old place, and this computer has not read that yet)
      clock = start + 30 * 60_000;
      here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, in the old place', start + 15 * 60_000)] } as LibraryData);
      // (the new folder holds a third computer's copy, dated ahead of this clock)
      const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, clock ahead', start + 2 * HOUR)] } as LibraryData));
      const note = await lib.moveTo(there);
      await lib.flush();
      // (the colleague's copy took the place of ours, so neither copy is a change made here, and the
      // one dated ahead is not written over)
      expect(shown(there).map((x) => x[0])).toEqual(['Theirs, clock ahead']);
      expect(note).not.toContain('kept over');
    } finally { Date.now = real; }
  });

  it('gives up a change of ours once another computer’s copy has taken its place here', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', now - HOUR)] } as LibraryData));
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    // (the other computer changes it in the old place, with a clock an hour ahead, and we read that)
    here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, first', now + HOUR)] } as LibraryData);
    await lib.reload();
    expect(lib.data.references.map((r) => r.title)).toEqual(['Theirs, first']);
    // (the new place holds that computer's own later change)
    const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, later', now + HOUR + 60_000)] } as LibraryData));
    await lib.moveTo(there);
    expect(lib.data.references.map((r) => r.title)).toEqual(['Theirs, later']);
  });

  it('keeps a change of ours through a move to an empty folder and on to the next', async () => {
    const now = Date.now();
    const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', now - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    await lib.moveTo(place('empty', null));
    const last = place('last', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, clock ahead', now + HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
    await lib.moveTo(last);
    await lib.flush();
    expect(lib.data.references.map((r) => r.title)).toEqual(['Mine, changed']);
    expect(shown(last)).toEqual([['Mine, changed', 'r-1-2.pdf']]);
  });
});

describe('a compound changed here', () => {
  it('is kept over a copy dated later than now, and named in the message', async () => {
    const now = Date.now();
    const cpd = (id: string, label: string, modified: number) => ({ id, label, name: 'A compound', smiles: 'CCO', files: [], added: 1, modified });
    const here = place('here', libraryText({ ...emptyLibrary(), compounds: [cpd('c-1', '1a', now - HOUR)] } as unknown as LibraryData));
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, compounds: l.compounds.map((c) => ({ ...c, label: '1b', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    const there = place('there', libraryText({ ...emptyLibrary(), compounds: [cpd('c-1', '9z', now + HOUR)] } as unknown as LibraryData));
    const note = await lib.moveTo(there);
    expect(lib.data.compounds.map((c) => c.label)).toEqual(['1b']);
    expect(note).toContain('One reference or compound you changed here was kept');
    expect(note).toContain('1b');
  });

  it('names a compound kept this way even where the copy there lists another file', async () => {
    const now = Date.now();
    const cpd = (id: string, label: string, modified: number, files: string[] = []) => ({ id, label, name: 'A compound', smiles: 'CCO', files, added: 1, modified });
    const here = place('here', libraryText({ ...emptyLibrary(), compounds: [cpd('c-1', '1a', now - HOUR, ['here.sdf'])] } as unknown as LibraryData));
    const lib = new Library(here, 0);
    await lib.load();
    lib.change((l) => ({ ...l, compounds: l.compounds.map((c) => ({ ...c, label: '1b', modified: Date.now() })) }));
    await lib.saveNow();
    await lib.flush();
    // (the copy in the new folder is dated ahead and lists a file of its own, which the merge adds to ours)
    const there = place('there', libraryText({ ...emptyLibrary(), compounds: [cpd('c-1', '9z', now + HOUR, ['there.sdf'])] } as unknown as LibraryData));
    const note = await lib.moveTo(there);
    expect(lib.data.compounds.map((c) => c.label)).toEqual(['1b']);
    expect(note).toContain('One reference or compound you changed here was kept');
  });
});

describe('two changes made here in one millisecond', () => {
  it('keeps the later one, and keeps it over a copy stamped a millisecond ahead', async () => {
    const now = Date.now(), real = Date.now;
    Date.now = () => now;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'First', now - 1000)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine 1', modified: Date.now() })) }));
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine 2', modified: Date.now() })) }));
      expect(lib.data.references.map((r) => r.title)).toEqual(['Mine 2']);
      here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, a millisecond ahead', now + 1)] } as LibraryData);
      await lib.saveNow();
      await lib.flush();
      expect(parseLibrary(here.text).references.map((r) => r.title)).toEqual(['Mine 2']);
    } finally { Date.now = real; }
  });
});

describe('a change made in the other place while this computer is busy', () => {
  it('keeps a reference someone there changes while the PDFs are copied, whatever its date says', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      await lib.saveNow();
      await lib.flush();
      // (the new place holds an older copy, so nothing there looks like a clock that is ahead)
      const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, before', start - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
      const write = there.writeFile.bind(there);
      // (copying the PDF takes a minute, and a colleague at that folder changes the same reference meanwhile)
      (there as { writeFile: (n: string, d: Uint8Array) => Promise<void> }).writeFile = async (n: string, d: Uint8Array) => {
        clock += 60_000;
        there.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, while copying', start + 30_000, 'r-1.pdf')] } as LibraryData);
        return write(n, d);
      };
      const note = await lib.moveTo(there);
      await lib.flush();
      expect(shown(there)).toEqual([['Theirs, while copying', 'r-1.pdf']]);
      // (and nobody is told that this computer's copy was kept, because it was not)
      expect(note).not.toContain('kept over');
    } finally { Date.now = real; }
  });

  it('keeps a reference someone there changes while the library is being saved', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      // (between the save's first read and its write, a colleague changes the same reference there;
      // the clock here has not reached their stamp yet, which is what made it look like a clock ahead)
      const read = here.read.bind(here);
      let first = true;
      (here as { read: () => Promise<string | null> }).read = async () => {
        const text = await read();
        if (first) { first = false; clock += 10_000; here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, while saving', start + 30_000)] } as LibraryData); }
        return text;
      };
      await lib.saveNow();
      await lib.flush();
      expect(shown(here)).toEqual([['Theirs, while saving', undefined]]);
    } finally { Date.now = real; }
  });
});

describe('a change at the folder against a change here, in the other places the rule is used', () => {
  it('keeps a change made at the folder during the move, even when something was changed here meanwhile', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR, 'r-1.pdf'), ref('r-2', 'Other', start - HOUR)] } as LibraryData), { 'r-1.pdf': 'mine' });
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => (r.id === 'r-1' ? { ...r, title: 'Mine, changed', modified: Date.now() } : r)) }));
      await lib.saveNow();
      await lib.flush();
      const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, before', start - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
      // (the colleague changes r-1 there while this computer copies the PDF, so the move keeps theirs)
      const writeFile = there.writeFile.bind(there);
      (there as { writeFile: (n: string, d: Uint8Array) => Promise<void> }).writeFile = async (n: string, d: Uint8Array) => {
        clock += 60_000;
        // (that computer's clock is an hour ahead, so its change is still dated after this one's clock)
        there.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, while copying', start + HOUR, 'r-1.pdf')] } as LibraryData);
        return writeFile(n, d);
      };
      // (and something unrelated is changed here while the library itself is written there)
      const write = there.write.bind(there);
      let once = false;
      (there as { write: (t: string) => Promise<void> }).write = async (t: string) => {
        if (!once) { once = true; lib.change((l) => ({ ...l, references: [...l.references, ref('r-3', 'Added while writing', Date.now())] })); }
        return write(t);
      };
      await lib.moveTo(there);
      await lib.flush();
      await lib.saveNow();
      await lib.flush();
      expect(shown(there).map((x) => x[0]).sort()).toEqual(['Added while writing', 'Other', 'Theirs, while copying']);
    } finally { Date.now = real; }
  });

  it('keeps a change saved at the folder while this computer was still reading it', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      // (the save's first read takes ten seconds, and a colleague whose clock is right saves during it)
      const read = here.read.bind(here);
      let first = true;
      (here as { read: () => Promise<string | null> }).read = async () => {
        if (first) {
          first = false;
          here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, saved meanwhile', start + 5_000)] } as LibraryData);
          clock += 10_000;
        }
        return read();
      };
      await lib.saveNow();
      await lib.flush();
      expect(shown(here)).toEqual([['Theirs, saved meanwhile', undefined]]);
    } finally { Date.now = real; }
  });

  it('names in its message only what the move really kept', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'mine' });
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      await lib.saveNow();
      await lib.flush();
      // (the copy there is dated ahead, so ours would be kept; but it is changed again while the PDF is copied)
      const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, clock ahead', start + HOUR, 'r-1.pdf')] } as LibraryData), { 'r-1.pdf': 'theirs' });
      const write = there.writeFile.bind(there);
      (there as { writeFile: (n: string, d: Uint8Array) => Promise<void> }).writeFile = async (n: string, d: Uint8Array) => {
        there.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, changed again', start + HOUR + 1_000, 'r-1.pdf')] } as LibraryData);
        return write(n, d);
      };
      const note = await lib.moveTo(there);
      await lib.flush();
      expect(shown(there).map((x) => x[0])).toEqual(['Theirs, changed again']);
      expect(note).not.toContain('kept over');
    } finally { Date.now = real; }
  });

  it('still counts a change as ours after a merge gave it a later stamp', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      // (a copy dated an hour ahead is in the same place: the save writes ours past it, which gives ours that later stamp)
      here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, clock ahead', start + HOUR)] } as LibraryData);
      await lib.saveNow();
      await lib.flush();
      expect(shown(here).map((x) => x[0])).toEqual(['Mine, changed']);
      // (and moving to a folder whose copy is dated further ahead still keeps the change made here)
      const there = place('there', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, further ahead', start + 2 * HOUR)] } as LibraryData));
      await lib.moveTo(there);
      await lib.flush();
      expect(shown(there).map((x) => x[0])).toEqual(['Mine, changed']);
    } finally { Date.now = real; }
  });

  it('keeps a change written at the folder between this computer’s write and its read back', async () => {
    const real = Date.now, start = real();
    let clock = start;
    Date.now = () => clock;
    try {
      const here = place('here', libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Mine', start - HOUR)] } as LibraryData));
      const lib = new Library(here, 0);
      await lib.load();
      lib.change((l) => ({ ...l, references: l.references.map((r) => ({ ...r, title: 'Mine, changed', modified: Date.now() })) }));
      // (the colleague, whose clock is an hour ahead, writes just after this computer did: the read
      // back finds it, and it must not be written past either)
      const write = here.write.bind(here);
      let once = false;
      (here as { write: (t: string) => Promise<void> }).write = async (t: string) => {
        await write(t);
        if (!once) { once = true; here.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Theirs, right after', start + HOUR)] } as LibraryData); }
      };
      await lib.saveNow();
      await lib.flush();
      expect(shown(here).map((x) => x[0])).toEqual(['Theirs, right after']);
    } finally { Date.now = real; }
  });
});
