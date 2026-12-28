// @vitest-environment jsdom
//
// The rest of the lows of the main program and desktop sweep, group 2 of 3 (coordinators #2590):
// the command line's figure and comparison tools, Live Link, Ink to Structures, Newman
// projections, Add Numbered from File, the Knowledge Base's Draw window, the browser's SI project
// recovery copies, and manuscripts linked to a project saved under another name. src/main.ts is
// too large to run whole, so its own parts are read from its source, as the other guards on it are.
//

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { setStereo } from '../src/cli/figures';
import { drawnObjects } from '../src/cli/compare';
import { drawingOfMany } from '../src/cli/ops';
import { carryOut, LiveSession } from '../src/live/link';
import { inkMarks, readInkAnswer, INK_CUT_SHORT, type InkLine } from '../src/ai/ink-read';
import { reopenWarning, tooBigToReopen, REOPEN_LIMIT_TEXT } from '../src/si/unpack-memory';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The body of a function or object of main.ts, up to the line that closes it. */
const body = (head: string, end = '\n}\n'): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf(end, i)); };

// (a 1 by 1 transparent PNG written out here, byte for byte, as tests/a-export-1222.test.ts has it: nothing made by another program)
const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const picture = (crop?: { l: number; t: number; r: number; b: number }): Shape =>
  ({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: PNG1, px: { w: 1, h: 1 }, ...(crop ? { crop } : {}) }) as unknown as Shape;

describe('the command line’s stereo groups', () => {
  it('refuses a group number that is not whole, instead of rounding two of them into one', async () => {
    // L-alanine, N[C@@H](C)C(=O)O, has one stereocenter, its atom 2 (PubChem CID 5950, "Defined
    // Atom Stereocenter Count" 1, read 2026-11-30)
    const d = await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }]);
    await expect(setStereo(d.doc, { groups: [{ type: 'and', group: 1.2, atoms: [2] }] })).rejects.toThrow(/whole number/);
    // (a whole number is still taken, and the group is written with it)
    const done = await setStereo(d.doc, { groups: [{ type: 'and', group: 2, atoms: [2] }] });
    expect(done.join(' ')).toMatch(/&2/);
  });
});

describe('the command line’s drawing comparison', () => {
  it('sees a picture cropped another way as another picture', async () => {
    const d = new Doc(), e = new Doc();
    d.edit('pic', () => d.addShape(picture()));
    e.edit('pic', () => e.addShape(picture({ l: 0.3, t: 0, r: 0, b: 0 })));
    const [was] = await drawnObjects(d, false), [now] = await drawnObjects(e, false);
    expect(was.details?.crop).toBeUndefined();
    expect(now.details?.crop).toBe('0.3 0 0 0');
    expect(was.details?.content).toBe(now.details?.content);
  });

  it('sees a combo chart’s series moved to the second axis or drawn another way', () => {
    // (the series fields the comparison reads: both are editable in Chart Data, and both change what is drawn)
    const compare = readFileSync(join(__dirname, '..', 'src/cli/compare.ts'), 'utf8');
    // (only a combo chart's, as the effective values: another kind of chart keeps the fields and draws every series its own way)
    expect(compare).toContain("...(c.kind === 'combo' ? { as: comboAs(x, i), secondary: onSecondAxis(x, i) } : {})");
  });
});

describe('Live Link reading a tab by name', () => {
  it('asks for the name as it was given, spaces and all', async () => {
    const read: string[] = [];
    const h = {
      prefs: () => ({ on: true, allowed: ['a'] }),
      tabs: () => [{ index: 1, name: ' Sample.cdxml', kind: 'Drawing' }, { index: 2, name: 'Sample.cdxml', kind: 'Drawing' }],
      read: (tab: unknown) => { read.push(String(tab)); return Promise.resolve({ name: String(tab) }); },
      siRead: (tab: unknown) => { read.push(String(tab)); return Promise.resolve({}); },
    };
    const s = new LiveSession();
    await carryOut({ call: { op: 'read', tab: ' Sample.cdxml' }, who: 'a', round: s.round } as never, h as never, s);
    await carryOut({ call: { op: 'si-read', tab: ' Sample.chemsi' }, who: 'a', round: s.round } as never, h as never, s);
    // (trimmed, ' Sample.cdxml' would be read as the other tab: tabNamed looks for the name as given first)
    expect(read).toEqual([' Sample.cdxml', ' Sample.chemsi']);
  });
});

describe('Convert Ink with AI reading an answer', () => {
  const marks = inkMarks([{ id: 1, pts: [[50, 50], [60, 50], [60, 60], [50, 50]] } as unknown as InkLine]);
  it('says when the words were too long to read whole, and is not sure of them', () => {
    const long = 'a'.repeat(2500);
    const got = readInkAnswer(JSON.stringify({ items: [{ type: 'text', marks: [marks[0].n], text: long, sure: true }] }), marks)!;
    const item = got.find((x) => x.kind === 'text')!;
    expect(item.sure).toBe(false);
    expect(item.note).toContain(INK_CUT_SHORT);
    // (and words that fit are read as they were)
    const fine = readInkAnswer(JSON.stringify({ items: [{ type: 'text', marks: [marks[0].n], text: 'ethyl acetate', sure: true }] }), marks)!;
    expect(fine.find((x) => x.kind === 'text')).toMatchObject({ sure: true, note: '' });
  });
});

describe('Newman Projection', () => {
  it('refuses a bond that is not a covalent single bond, and says when the model has no such bond', () => {
    const newman = body('async function newmanProjection(');
    // (a hydrogen bond, an ionic contact and a dative bond all have order 1 and join atoms that aren’t bonded)
    expect(newman).toContain('if (b.order !== 1 || outsideValence(b))');
    const work = body('function newmanWork(');
    // (asked whatever the structure holds, not only for a numbered repeat group)
    expect(work).toContain('if (!readMolfile(ex.molblock)?.bonds.some(');
    expect(work).toContain('throw new Error(hasNumbered(srcDoc, ids)');
    expect(main).toContain('joined by a bond the 3-D model has, so there is nothing to look down');
  });
});

describe('Add Numbered from File while Slide Master view is open', () => {
  it('reads the presentation’s own slides, not its layout pages', () => {
    const numbered = body('async function numberedForLibrary(');
    expect(numbered).toContain('t.deck.ownSlides.forEach((_, i) => docs.push(t.deck!.ownDocOf(i)))');
    expect(body('function foundInTab(')).toContain('foundInSlides(deck.ownSlides.length, (i) => deck.ownDocOf(i)');
  });
});

describe('the Knowledge Base’s Draw window', () => {
  it('says what of the drawing could not be read, instead of searching for the rest in silence', () => {
    const kb = main.slice(main.indexOf('    smiles: async (c, on) => {'));
    const smiles = kb.slice(0, kb.indexOf('\n    },\n'));
    expect(smiles).toContain('const out = (said.missed ?? 0) + (said.unread ?? 0);');
    expect(smiles).toContain("couldn't be read, so the search is of the rest.");
    // (with the note about a polymer's repeat unit, so neither is said over the other)
    expect(smiles).toContain('const smiles = unitToSearch(got, notes);');
    // (and the window says it before the search starts)
    expect(readFileSync(join(__dirname, '..', 'src/ui/knowledge-base.ts'), 'utf8')).toContain('if (r.left) this.host.flash(r.left, 8000);');
  });

  it('takes the counterions typed and grouped with the structure for Use Selected', () => {
    const sel = body('function selectionContents(');
    expect(sel).toContain('const ions = new Set(groupedIons(from, atoms, editor.measure()).map((c) => c.id));');
    expect(sel).toContain('captions: ions,');
  });
});

describe('an SI project kept in the browser', () => {
  it('knows when it holds more than this web version can open again', () => {
    // (the bytes are never read, only measured: a stand-in of the right length keeps the test small)
    const of = (length: number) => ({ where: 'Project', files: new Map([['raw/data.bin', { length } as unknown as Uint8Array]]), keptHidden: new Set<string>() }) as never;
    const limit = Number(REOPEN_LIMIT_TEXT.replace(' GB', '')) * 1024 ** 3;
    expect(REOPEN_LIMIT_TEXT).toMatch(/GB$/);
    expect(tooBigToReopen(of(Math.round(limit / 2)))).toBe(false);
    expect(tooBigToReopen(of(Math.round(limit * 1.5)))).toBe(true);
    expect(reopenWarning(of(Math.round(limit * 1.5)))).toContain(REOPEN_LIMIT_TEXT);
    expect(reopenWarning(of(10))).toBeNull();
    // (a save says so, and no recovery copy is kept of a project that could not be offered back)
    // (a save the person asked for says so; an AutoSave doesn't say it again and again)
    const save = body('async function saveSiWeb(');
    expect(save).toContain("if (how === 'saved') { const tooBig = await webTooBig(st); if (tooBig) flash(tooBig.warning, 15000); }");
    const copy = body('async function copySiWebNow(');
    expect(copy).toContain('const tooBig = await webTooBig(st);');
    expect(copy).toContain('No recovery copy of ${st.name} is kept in this browser any more');
  });

  it('keeps one recovery copy at a time, however long packing takes', () => {
    // (the wait is in copySiWeb itself, so a copy asked for anywhere else waits for the one being written)
    const copy = body('function copySiWeb(');
    expect(copy).toContain('const next = (st.copying ?? Promise.resolve()).catch(() => {}).then(() => copySiWebNow(t));');
    expect(copy).toContain('st.copying = next;');
    expect(copy).toContain('.finally(() => { if (st.copying === next) st.copying = null; })');
  });
});

describe('a manuscript linked to an SI project', () => {
  it('follows the project through Save As, and is not linked to one with no file', () => {
    const saveAs = body('async function saveSiFileAs(');
    expect(saveAs).toContain('const { followed, refused } = followSiSaveAs(oldKey, { path: p.key, title: p.title });');
    const follow = body('function followSiSaveAs(');
    expect(follow).toContain('samePath(cur.path, oldPath)');
    expect(follow).toContain("siLink: { ...cur, path: link.path, title: link.title || cur.title } } as DocText, 'Link SI'");
    // (the document is marked as changed, the new file may be read without asking again, and a protected one that refused is said)
    expect(follow).toContain('ws.noteChange(t);');
    expect(follow).toContain('if (followed) allowSiRead(link.path);');
    expect(saveAs).toContain('if (refused) flash(');
    // (a project with no file of its own has only a temporary working folder, which goes when it closes)
    expect(body('const siAccess: SiAccess = {', '\n};\n')).toContain('open: () => ws.tabs.filter((t) => t.si?.file && !siWebStates.has(t.si))');
  });
});
