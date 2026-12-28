// @vitest-environment jsdom
//
// The mediums of the sweep of the main program and the desktop, group 2 of 3 (coordinators #2590):
// what Structure from Name keeps, which salts count as one compound, what the spreadsheet pastes,
// and what a manuscript linked to an SI project is shown. src/main.ts is too large to run whole, so
// its own parts are read or run from its source, as the other guards on it are.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { nameInPlaceOf } from '../src/chem/take-place';
import { structureKeys } from '../src/chem/compound-numbers';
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

describe('two salts of one cation that differ only in a typed counterion', () => {
  it('are not the same compound, so each takes an ID of its own', async () => {
    const doc = new Doc();
    // (the cation drawn twice, each with its own counterion written as a text box and grouped with it)
    const made = doc.edit('build', () => {
      const out: { atom: number }[] = [];
      for (const [i, ion] of ['Cl⁻', 'Br⁻'].entries()) {
        const grp = doc.addGroup?.() ?? undefined;
        const a = doc.addAtom(i * 100, 0, 'N', { charge: 1 });
        const b = doc.addAtom(i * 100 + 12, 0);
        doc.addBond(a.id, b.id);
        const c = doc.addCaption({ x: i * 100 + 30, y: 0, runs: [{ text: ion }] });
        // (grouped: Format ▸ Group puts the same group number on the atoms and the text)
        const g = grp ?? i + 1;
        doc.updateAtom(a.id, { grp: g });
        doc.updateAtom(b.id, { grp: g });
        doc.updateCaption(c.id, { grp: g });
        out.push({ atom: a.id });
      }
      return out;
    });
    // (the engine stands in for itself: the cation is the same structure in both, so the keys can
    // only differ by what is grouped with it)
    const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map(() => ({ smiles: 'C[NH3+]' })) });
    const keys = await structureKeys(doc, doc.fragments().filter((f) => f.size), analyze as never);
    const got = made.map((m) => keys.get(m.atom));
    expect(got[0]).toBeTruthy();
    expect(got[0]).not.toBe(got[1]);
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
    // (and a later look sees their next change, which never touches the project file itself)
    expect(body('function rereadLinkedSi(')).toContain('m.changesBeside(path, siCall)');
  });
});
