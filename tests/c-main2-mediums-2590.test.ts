// @vitest-environment jsdom
//
// The mediums of the sweep of the main program and the desktop, group 2 of 3 (coordinators #2590):
// what Structure from Name keeps, which salts count as one compound, what the spreadsheet pastes,
// and what a manuscript linked to an SI project is shown. src/main.ts is too large to run whole, so
// its own parts are read or run from its source, as the other guards on it are.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { nameInPlaceOf } from '../src/chem/take-place';
import { structureKeys, type AnalyzeMols } from '../src/chem/compound-numbers';
import { PathMap, samePath } from '../src/io/same-path';
import { respond } from '../src/worker/chem-respond';
import { copyMarkIn } from '../src/io/table-clip';
import * as clipboard from '../src/io/clipboard';
import { mayBeRaised, RAISES } from '../src/sheet/raised-text';

HTMLCanvasElement.prototype.getContext = (() => null) as never;

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const body = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };
/** A function of main.ts, run with `deps` as what it finds round it. */
function run<T>(name: string, deps: Record<string, unknown>): T {
  const at = main.indexOf(`async function ${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 3), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return new Function(...Object.keys(deps), `${js}\nreturn ${name};`)(...Object.values(deps)) as T;
}

describe('Structure from Name on a text box that a reaction step names', () => {
  it('leaves the step naming the structure it became, and its group holding it', () => {
    // (the command itself: the structure takes the text's place, as Expand Text has it)
    const made = body('async function nameToStructure(');
    const edit = made.slice(made.indexOf("doc.edit('Structure from Name or SMILES'"));
    expect(edit).toContain('joinGroupOf(doc, cap, made);');
    expect(edit).toContain("nameInPlaceOf(doc, 'c' + cap.id, made);");
    expect(edit.indexOf("nameInPlaceOf(doc, 'c' + cap.id, made);")).toBeLessThan(edit.indexOf('doc.removeCaption(cap.id);'));
    // (and what that does: a text named as a reagent is the atoms drawn in its place)
    const doc = new Doc();
    const { cap, atom } = doc.edit('build', () => {
      const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: 'methanol' }] });
      const r = doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 40, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 });
      doc.updateArrow(r.id, { step: { above: ['c' + c.id] } });
      const a = doc.addAtom(0, 20);
      return { cap: c.id, atom: a.id, arrow: r.id };
    });
    doc.edit('name', () => { nameInPlaceOf(doc, 'c' + cap, [atom]); doc.removeCaption(cap); });
    expect([...doc.arrows.values()][0].step!.above).toEqual(['a' + atom]);
  });
});

let RDKit: Parameters<typeof respond>[0];
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const analyze: AnalyzeMols = async (mols) => { const r = respond(RDKit, { type: 'analyze', id: 1, mols }); if (r.type !== 'analyze') throw new Error('no analysis'); return { results: r.results }; };

describe('two salts of one cation that differ only in a typed counterion', () => {
  it('are not the same compound, so each takes an ID of its own', async () => {
    const doc = new Doc();
    // (the cation drawn twice, each with its own counterion written as a text box and grouped with it)
    const made = doc.edit('build', () => {
      const out: { atom: number }[] = [];
      for (const [i, ion] of ['Cl⁻', 'Br⁻'].entries()) {
        const a = doc.addAtom(i * 100, 0, 7, { charge: 1 });
        const b = doc.addAtom(i * 100 + 12, 0);
        doc.addBond(a.id, b.id);
        const c = doc.addCaption({ x: i * 100 + 30, y: 0, runs: [{ text: ion }] });
        // (grouped: Format ▸ Group puts the same group number on the atoms and the text)
        const g = i + 1;
        doc.updateAtom(a.id, { grp: g });
        doc.updateAtom(b.id, { grp: g });
        doc.updateCaption(c.id, { grp: g });
        out.push({ atom: a.id });
      }
      return out;
    });
    const keys = await structureKeys(doc, doc.fragments().filter((f) => f.size), analyze);
    const got = made.map((m) => keys.get(m.atom));
    expect(got[0]).toBeTruthy();
    expect(got[0]).not.toBe(got[1]);
  });
});

describe('a structure grouped with a typed ion', () => {
  it('counts the ion only where the structure is charged, and counts it as the ion it is', async () => {
    const doc = new Doc();
    const made = doc.edit('build', () => {
      // (a neutral compound and a cation, grouped together as a scheme is, with one typed anion in the group)
      const n = doc.addAtom(0, 0), m = doc.addAtom(12, 0);
      doc.addBond(n.id, m.id);
      const cat = doc.addAtom(100, 0, 7, { charge: 1 }), c2 = doc.addAtom(112, 0);
      doc.addBond(cat.id, c2.id);
      const ion = doc.addCaption({ x: 140, y: 0, runs: [{ text: 'Cl⁻' }] });
      for (const id of [n.id, m.id, cat.id, c2.id]) doc.updateAtom(id, { grp: 1 });
      doc.updateCaption(ion.id, { grp: 1 });
      return { neutral: n.id, cation: cat.id };
    });
    const keys = await structureKeys(doc, doc.fragments().filter((f) => f.size), analyze);
    // (the neutral one keeps the key it has on its own, so it carries the same ID inside the group and outside)
    expect(keys.get(made.neutral)).toBe('CC');
    // (and the cation is the salt, written as its ions are, so the same salt drawn out is the same compound)
    expect(keys.get(made.cation)).toBe('C[NH3+] . [Cl-]');
  });
});

describe('counterions typed as text and grouped with a structure', () => {
  /** A methylammonium at `x` in the groups `path` (outermost first), as its nitrogen. */
  const cation = (doc: Doc, x: number, path: number[]): number => {
    const extra = { grp: path[0], ...(path.length > 1 ? { grpPath: path } : {}) };
    const n = doc.addAtom(x, 0, 7, { charge: 1, ...extra }).id;
    doc.addBond(n, doc.addAtom(x + 12, 0, 6, extra).id);
    return n;
  };
  const text = (doc: Doc, x: number, ion: string, path: number[]): void => { doc.addCaption({ x, y: 0, runs: [{ text: ion }], grp: path[0], ...(path.length > 1 ? { grpPath: path } : {}) }); };
  const keysOf = (doc: Doc) => structureKeys(doc, doc.fragments().filter((f) => f.size), analyze);

  it('have the key of the same ion drawn out', async () => {
    const doc = new Doc();
    const at = doc.edit('build', () => {
      const typed = ['OAc−', 'CH3COO−'].map((ion, i) => { const n = cation(doc, i * 100, [i + 1]); text(doc, i * 100 + 40, ion, [i + 1]); return n; });
      // (the acetate drawn atom by atom)
      const c = doc.addAtom(300, 0).id, x = doc.addAtom(312, 0).id;
      doc.addBond(c, x); doc.addBond(x, doc.addAtom(318, 10, 8).id, 2); doc.addBond(x, doc.addAtom(318, -10, 8, { charge: -1 }).id);
      return { typed, x };
    });
    const keys = await keysOf(doc), acetate = keys.get(at.x)!;
    expect(acetate).toBeTruthy();
    for (const n of at.typed) expect(keys.get(n)!.split(' . ')).toContain(acetate);
    expect(keys.get(at.typed[0])).toBe(keys.get(at.typed[1]));
  });

  it('go with the cation in their own group, not with every one round it', async () => {
    const doc = new Doc();
    // (two salts, each a group of its own, in one larger group)
    const [a, b, alone] = doc.edit('build', () => {
      const p = cation(doc, 0, [9, 1]), q = cation(doc, 100, [9, 2]), r = cation(doc, 200, [9]);
      text(doc, 40, 'Cl−', [9, 1]); text(doc, 140, 'Br−', [9, 2]);
      return [p, q, r];
    });
    const keys = await keysOf(doc);
    expect(keys.get(a)).toContain('[Cl-]'); expect(keys.get(a)).not.toContain('[Br-]');
    expect(keys.get(b)).toContain('[Br-]'); expect(keys.get(b)).not.toContain('[Cl-]');
    // (nothing says that the ions of the others are this one's)
    expect(keys.get(alone)).not.toMatch(/Cl|Br/);
  });

  it('are no cation’s in a grouped scheme', async () => {
    const doc = new Doc();
    const n = doc.edit('build', () => {
      const at = cation(doc, 0, [1]);
      text(doc, 200, 'Cl−', [1]);
      doc.addArrow({ tail: { x: 60, y: 0 }, head: { x: 120, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, grp: 1 } as never);
      return at;
    });
    expect((await keysOf(doc)).get(n)).not.toContain('Cl');
  });
});

describe('pasting into the spreadsheet in a browser', () => {
  const app = {
    refusedCopyDrawing: () => null, nativeClipboard: false, readPasteEvent: async () => null, copyMarkIn, mayBeRaised, RAISES,
    looksLikeCdxml: clipboard.looksLikeCdxml, mayHoldOwnDrawing: clipboard.mayHoldOwnDrawing, readWebClipboard: clipboard.readWebClipboard, readMenuClipboard: clipboard.readMenuClipboard,
  };
  const board = (data: Record<string, string>): void => {
    const item = { types: Object.keys(data), getType: async (t: string) => ({ text: async () => data[t], arrayBuffer: async () => new TextEncoder().encode(data[t]).buffer }) };
    vi.stubGlobal('navigator', { clipboard: { read: async () => [item], readText: async () => data['text/plain'] ?? '' } });
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('takes text from another program as text, not as the cells copied here that read the same', async () => {
    const read = run<(e: null) => Promise<{ foreign?: boolean; copyId?: string; text?: string }>>('readCells', app);
    // (another program's plain text: no table of ours beside it, so it is pasted as what it is)
    board({ 'text/plain': '=A1+1' });
    expect(await read(null)).toMatchObject({ text: '=A1+1', foreign: true });
    // (a web page's HTML, which carries no mark of a copy made here)
    board({ 'text/plain': '105', 'text/html': '<p>10<sup>5</sup></p>' });
    expect((await read(null)).foreign).toBe(true);
    // (and the cells copied here, which do carry it: those are pasted back, formulas and all)
    board({ 'text/plain': '105', 'text/html': '<table data-cw-copy="k7"><tr><td>105</td></tr></table>' });
    expect(await read(null)).toMatchObject({ copyId: 'k7' });
  });

  it('says when the clipboard holds no HTML at all, so a copy this browser could only write as text is still known', async () => {
    const read = run<(e: null) => Promise<{ foreign?: boolean; noHtml?: boolean }>>('readCells', app);
    board({ 'text/plain': 'a\tb' });
    expect(await read(null)).toMatchObject({ foreign: true, noHtml: true });
    board({ 'text/plain': 'a\tb', 'text/html': '<p>a b</p>' });
    expect((await read(null)).noHtml).toBeUndefined();
    // (and the sheet takes its own text-only copy back by its text alone)
    const sheet = readFileSync(join(__dirname, '..', 'src/ui/sheet-mode.ts'), 'utf8');
    expect(sheet).toContain('const textIsOurs = !!this.clip?.textOnly && !!got.noHtml && sameText;');
    expect(sheet).toContain("if (took === 'text') { if (this.clip?.id === id) this.clip = { ...this.clip, textOnly: true }; copiedCellsWereText(id); }");
    // (the document and the slide read the clipboard by the same rule)
    expect(body('async function readDocPaste(')).toContain("const cells = copied && look !== null && copyMarkIn(look).foreign && !(look === '' && copiedCellsAsText()) ? null : copied;");
  });
});

describe('a manuscript linked to an SI project', () => {
  it('reads the project again after its tab is closed, instead of keeping what was compiled from it', () => {
    // (nothing reads a project that was only ever open in a tab, so the compilation is dropped
    // when the tab closes and when Update from SI is asked for)
    expect(body('function siClosed(')).toContain('siBump(si.key);');
    const access = main.slice(main.indexOf('const siAccess: SiAccess = {'), main.indexOf('\n};\n', main.indexOf('const siAccess: SiAccess = {')));
    const reread = access.slice(access.indexOf('reread: async (link) => {'));
    expect(reread).toContain("if (!siLinked.has(link.path) && !ws.tabs.some((t) => !!t.si && samePath(t.si.key, link.path))) siBump(link.path);");
    expect(reread.indexOf('siBump(link.path)')).toBeLessThan(reread.indexOf('await rereadLinkedSi(link.path, true);'));
  });

  /** rereadLinkedSi of a project file that hasn't changed, whose copy was read as `was`: what is beside it now, and the copy a new read makes. */
  const look = async (was: object, listing: () => Promise<string>, now: object = {}) => {
    const old = {}, copies = new PathMap<object>(false), linked = new PathMap<object>(false), at = '/shared/Project.chemsi';
    linked.set(at, old); copies.set(at, { w: {}, stamp: 1, ...was });
    const read = vi.fn(async () => { const p = {}; linked.set(at, p); copies.set(at, { w: {}, stamp: 1, ...now }); return p; });
    const i = main.indexOf('const siRereading = '), src = main.slice(i, main.indexOf('\n}\n', i) + 3).replaceAll("import('./ui/si-share')", 'Promise.resolve(share)');
    const deps: Record<string, unknown> = {
      ws: { tabs: [] }, siLinked: linked, siLinkedCopies: copies, samePath, PathMap, sameStamp: () => true, stampOf: async () => 1, siCall: null, share: { changesBeside: listing },
      siProjectAt: read, siFiles: async () => ({ discard: async () => {} }), dropLinkedCopy: (p: string) => { copies.delete(p); }, siSignature: async (p: object) => (p === old ? 'old' : 'new'), keepKnownFiles: async () => {}, siBump: () => {},
    };
    const reread = new Function(...Object.keys(deps), `${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return rereadLinkedSi;`)(...Object.values(deps)) as (p: string, a: boolean) => Promise<boolean>;
    return { changed: await reread(at, false), read: read.mock.calls.length, kept: linked.get(at) === old };
  };

  it('goes on looking beside the file after the folder once could not be listed', async () => {
    expect(await look({}, async () => 'b.change@2', { shared: true })).toEqual({ changed: true, read: 1, kept: false });
    // (still not to be listed, or nothing there: nothing is read again)
    expect(await look({}, async () => { throw new Error('offline'); })).toMatchObject({ read: 0, kept: true });
    expect(await look({}, async () => '')).toMatchObject({ read: 0, kept: true });
  });

  it('keeps the others’ work it has where their changes can’t be read just now', async () => {
    expect(await look({ shared: true, changes: 'a.change@1' }, async () => 'a.change@2', { unread: true })).toEqual({ changed: false, read: 1, kept: true });
    // (the copy made from the file alone doesn't note the changes it lacks, so they are looked for again)
    const read = body('async function readSiProjectAt(');
    expect(read).toContain("const missed = beside === undefined || shared === 'unread' || (beside && sharesSi() && shared !== 'alone');");
  });

  it('is shown what the others have saved beside a shared project file, not the file alone', () => {
    const read = body('async function readSiProjectAt(');
    expect(read).toContain('const shared = await linkedSharedProject(path, files);');
    expect(read.indexOf('const shared = await linkedSharedProject(path, files);')).toBeLessThan(read.indexOf('const w = await files.unpack(path);'));
    const linked = body('async function linkedSharedProject(');
    // (read through the same door as opening it in a tab, into a copy of this read's own)
    expect(linked).toContain('const got = await openShared(path, w, siCall, siDevice());');
    expect(linked).toContain('const p = await SiProject.open(new DiskFolder(w.root, siCall), { readOnly: true });');
    // (what can't be read that way leaves the file itself to be read, and no copy behind)
    expect(linked).toContain('await files.discard(w).catch(() => {});');
    // (and a later look sees their next change, which never touches the project file itself,
    // whether or not anything was beside it when it was first read)
    expect(read).toContain("const beside = await import('./ui/si-share').then((m) => m.changesBeside(path, siCall)).catch(() => undefined);");
    // (a change whose files have not arrived leaves nothing to rest on)
    expect(linked).toContain("const waiting = got.live.first.missing.length > 0 || got.live.first.problems.some((x) => x.what === 'later');");
    // (and sharing switched off reads the file alone, as opening it in a tab does)
    expect(linked).toContain('if (!sharesSi()) return null;');
  });
});
