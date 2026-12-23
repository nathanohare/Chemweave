// @vitest-environment jsdom
//
// Three decisions of the maintainer, 2026-12-23 (coordinators #1753, #1754 and #1755): O2- typed on the line is
// oxide everywhere; Number Compounds asks before it replaces a text that may not be a number; and a polymer is
// kept in the Compound Library, searched for and sent to the Assistant as a polymer.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import * as numbers from '../src/chem/compound-numbers';
import * as assistant from '../src/chem/assistant-smiles';
import * as window_ from '../src/ui/compound-library';
import * as index from '../src/library/file-index';
import { emptyLibrary, parseLibrary } from '../src/library/library';
import * as structures from '../src/library/structures';
import { substructureMatches } from '../src/chem/props';
import { attachWhereItIs } from '../src/editor/attached';
import { Editor } from '../src/editor/editor';
import { plainMeasure } from '../src/chem/reaction';
import { readSpecies } from '../src/chem/species';
import { toMolfile } from '../src/chem/molfile';
import { bracketsAround } from '../src/objects';
import { Renderer } from '../src/render/renderer';
import { plainText } from '../src/richtext';
import { Doc } from '../src/model';
import { askNumberConflicts } from '../src/ui/number-conflicts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** The engine's SMILES, as chem-respond.ts writes it (null for one it can't read). */
const toSmiles = async (mb: string): Promise<string | null> => {
  const m = RDKit.get_mol(mb);
  if (!m) return null;
  try { return /MDLV30\/STE/.test(mb) ? m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })) : m.get_smiles(); } finally { m.delete(); }
};
const same = (a: string | null, b: string) => { const m = RDKit.get_mol(b), s = m.get_smiles(); m.delete(); expect(a).toBe(s); };

/** A zigzag chain of these labels (null: carbon), with brackets round atoms `from` to `to`. */
function chain(labels: (string | null)[], brackets: [from: number, to: number, label: string][], x0 = 300): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = labels.map((label, i) => doc.addAtom(x0 + i * 12.47, i % 2 ? 92.8 : 100, 6, label ? { label } : {}));
    for (let i = 1; i < a.length; i++) doc.addBond(a[i - 1].id, a[i].id, 1);
    for (const [from, to, label] of brackets) {
      const [l, r] = bracketsAround({ x1: x0 + from * 12.47 - 6.2, y1: 84, x2: x0 + to * 12.47 + 6.2, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: label });
    }
  });
  return doc;
}
const PE: [(string | null)[], [number, number, string][]] = [[null, null, null, null], [[1, 2, 'n']]];

describe('O2- typed on the line', () => {
  const label = (text: string) => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, 6, { label: text }); });
    return toMolfile(doc, [...doc.atoms.keys()]).molblock;
  };
  it('is oxide in an atom label and a text box, and superoxide has its 2 lowered', async () => {
    // (IUPAC Red Book 2005, table IX: oxide O2−, dioxide(•1−) O2•−)
    same(await toSmiles(label('O2-')), '[O-2]');
    same(await toSmiles(label('O₂-')), '[O-][O]');
    expect(readSpecies('O2-')?.charge).toBe(-2);
    expect(readSpecies('O2-')?.graph.atoms.length).toBe(1);
    expect(readSpecies('O₂⁻')?.charge).toBe(-1);
    expect(readSpecies('O₂⁻')?.graph.atoms.length).toBe(2);
  });
});

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
afterEach(() => { document.body.replaceChildren(); });

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  // (jsdom has no canvas to measure text on)
  const ed = new Editor(doc, Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox }), host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}

/** Bonds side by side, each with a text under it, tied to it as its ID label or only typed there. */
function numbered(texts: { text: string; bold?: boolean; tied?: boolean }[]) {
  const doc = new Doc(), ed = editorOf(doc), ids: number[] = [];
  texts.forEach(({ text, bold, tied }, i) => doc.edit('d', () => {
    const a = doc.addAtom(i * 100 - 12, 0), b = doc.addAtom(i * 100 + 12, 0);
    doc.addBond(a.id, b.id);
    const c = doc.addCaption({ x: i * 100, y: 14, runs: [{ text, ...(bold ? { bold } : {}) }], justify: 'center' });
    if (tied) doc.updateCaption(c.id, { attach: attachWhereItIs(doc, c, new Set([a.id, b.id]), plainMeasure(doc), 'label')! });
    ids.push(c.id);
  }));
  const text = (id: number) => { const c = doc.captions.get(id); return c ? plainText(c.runs) : undefined; };
  return { doc, ed, ids, text };
}

describe('Number Compounds and a text that may not be a number', () => {
  it('lists each one with its suggested number, and leaves the ones kept', () => {
    const { doc, ed, ids, text } = numbered([{ text: '95' }, { text: '94' }, { text: '7', bold: true, tied: true }]);
    expect(ed.numberConflicts({ start: 1 }).map((c) => [c.caption, c.from, c.to, c.maybeYield])).toEqual([[ids[0], '95', '1', true], [ids[1], '94', '2', true]]);
    // (asking changes nothing)
    expect(ids.map(text)).toEqual(['95', '94', '7']);
    expect(ed.numberCompounds({ start: 1, notNumbers: new Set([ids[0]]) })).toBe(3);
    // the text kept stays, its structure has a number of its own, and the others are replaced
    expect(ids.map(text)).toEqual(['95', '2', '3']);
    expect(doc.captions.size).toBe(4);
    expect([...doc.captions.values()].some((c) => plainText(c.runs) === '1')).toBe(true);
    doc.undo();
    expect(ids.map(text)).toEqual(['95', '94', '7']);
    expect(doc.captions.size).toBe(3);
  });

  it('a number only typed there is asked about, and one linked as an ID label is not', () => {
    const plain = numbered([{ text: '12a', bold: true }, { text: '3' }]);
    expect(plain.ed.numberConflicts({ start: 1 }).map((c) => [c.from, c.maybeYield])).toEqual([['12a', false], ['3', false]]);
    const linked = numbered([{ text: '45', bold: true, tied: true }, { text: '3', tied: true }]);
    expect(linked.ed.numberConflicts({ start: 1 })).toEqual([]);
    // (nothing to ask when it would get the number it has, or existing IDs are kept)
    expect(numbered([{ text: '1' }]).ed.numberConflicts({ start: 1 })).toEqual([]);
    expect(numbered([{ text: '95' }]).ed.numberConflicts({ start: 1, keep: true })).toEqual([]);
  });

  it('the window gives the texts to leave, and nothing when it is closed', async () => {
    const list: numbers.NumberConflict[] = [
      { caption: 1, atoms: [], from: '95', to: '1', maybeYield: true }, { caption: 2, atoms: [], from: '12a', to: '2', maybeYield: false }];
    const open = () => { const p = askNumberConflicts(list, () => null), d = document.querySelector('dialog')!; return { p, d, button: (t: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === t)! }; };
    let w = open();
    expect([...w.d.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(2).map((c) => c.textContent))).toEqual([['95', '1'], ['12a', '2']]);
    // (one that may be a yield starts as kept)
    expect([...w.d.querySelectorAll<HTMLInputElement>('tbody input')].map((b) => b.checked)).toEqual([false, true]);
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1]));
    w = open();
    w.button('Replace All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set());
    w = open();
    w.button('Keep All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1, 2]));
    w = open();
    w.button('Cancel').click();
    expect(await w.p).toBeNull();
  });
});

/** What the library and the file index make of a drawing's one structure. */
async function polymerOf(doc: Doc) {
  const { polymerSmiles } = await import('../src/chem/polymer-smiles');
  const [f] = structures.foundIn(doc, { kind: 'drawing' });
  return f.polymer ? polymerSmiles(f.polymer, toSmiles) : null;
}

describe('a polymer in the Compound Library and in files', () => {
  it('is written with its repeat unit marked, the same whichever way round it is drawn', async () => {
    // (CXSMILES "Sg:n:<atoms>:<label>:ht", a structural repeat unit: ChemAxon Extended SMILES. Expected values:
    // no source needed: each is the drawing written out by hand)
    expect(await polymerOf(chain(...PE))).toEqual({ smiles: 'CCCC |Sg:n:1,2:n:ht|', unit: '*CC*' });
    const peg = await polymerOf(chain([null, null, null, 'O', null], [[1, 3, 'n']]));
    expect(peg).toEqual({ smiles: 'CCCOC |Sg:n:1,2,3:n:ht|', unit: '*CCO*' });
    expect(await polymerOf(chain([null, 'O', null, null, null], [[1, 3, 'n']]))).toEqual(peg);
    // (the same molecule with other brackets is another polymer)
    expect((await polymerOf(chain([null, null, null, 'O', null], [[2, 3, 'n']])))?.smiles).not.toBe(peg!.smiles);
    // (a count is no polymer, nor is a structure with no brackets; a counted group inside a polymer's is drawn out: O and 7 C)
    expect(await polymerOf(chain([null, null, null, null], [[1, 2, '3']]))).toBeNull();
    expect(await polymerOf(chain([null, null, null, null], []))).toBeNull();
    expect((await polymerOf(chain([null, 'O', null, null, null, null], [[1, 4, 'n'], [2, 3, '3']])))?.unit).toBe('*CCCCCCCO*');
  });

  it('is not butane: a search finds it by its repeat unit only', async () => {
    const file = (doc: Doc, path: string) => ({ path, size: 1, modified: 1, doc });
    const files = [file(chain(...PE), '/polyethylene.cdxml'), file(chain([null, null, null, null], []), '/butane.cdxml'), file(chain([null, null, null, 'OH'], [[1, 2, 'n']]), '/other ends.cdxml')];
    const { polymerSmiles } = await import('../src/chem/polymer-smiles');
    const search = async (query: string, mode: index.SearchMode, unit?: string) => (await index.searchFiles(files, query, mode, index.emptyIndex(), {
      read: async (p) => new TextEncoder().encode(p),
      found: async (_, p) => structures.foundIn(files.find((f) => f.path === p)!.doc, { kind: 'drawing' }),
      smiles: (mbs) => Promise.all(mbs.map(toSmiles)),
      polymer: (form) => polymerSmiles(form, toSmiles),
      contains: async (q, list) => substructureMatches(RDKit, q, list).results,
    }, unit)).hits.map((h) => [h.path, h.exact]);
    // butane, CCCC: PubChem CID 7843
    expect(await search('CCCC', 'contains')).toEqual([['/butane.cdxml', true]]);
    expect(await search('CCCC', 'exact')).toEqual([['/butane.cdxml', true]]);
    // ethane, CC (PubChem CID 6324), is in the unit whatever n is
    expect((await search('CC', 'contains')).map(([p]) => p)).toEqual(['/polyethylene.cdxml', '/butane.cdxml', '/other ends.cdxml']);
    // the polymer itself: exact, or with other ends
    const pe = (await polymerOf(chain(...PE)))!;
    expect(await search(pe.smiles, 'exact', pe.unit)).toEqual([['/polyethylene.cdxml', true]]);
    expect(await search(pe.smiles, 'contains', pe.unit)).toEqual([['/polyethylene.cdxml', true], ['/other ends.cdxml', false]]);
  });

  it('is its own entry, marked, and one an earlier version kept as butane is found to be marked', async () => {
    const pe = (await polymerOf(chain(...PE)))!;
    const drawing = chain(...PE).contents();
    const butane = { molfile: 'M  END', smiles: 'CCCC', formula: 'C4H10', mw: 58.12 };
    const { lib, added } = window_.addStructures(emptyLibrary(), [{ ...butane }, { ...butane, ...pe, formula: '', mw: 0, drawing }], '');
    expect(added.map((c) => [c.smiles, c.unit, c.formula])).toEqual([['CCCC', undefined, 'C4H10'], [pe.smiles, '*CC*', '']]);
    // (kept when the library is read again)
    expect(parseLibrary(JSON.stringify(lib)).compounds.map((c) => c.unit)).toEqual([undefined, '*CC*']);
    expect(window_.polymersToMark(lib)).toEqual([]);
    const old = window_.addStructures(emptyLibrary(), [{ ...butane, drawing }], '').lib;
    expect(window_.polymersToMark(old).map((c) => c.smiles)).toEqual(['CCCC']);
    const counted = window_.addStructures(emptyLibrary(), [{ ...butane, drawing: chain([null, null, null, null], [[1, 2, '3']]).contents() }], '').lib;
    expect(window_.polymersToMark(counted)).toEqual([]);
  });
});

describe('a polymer sent to the Assistant', () => {
  it('goes with its repeat unit marked and said to be a polymer, never as one unit alone', async () => {
    const send = (doc: Doc) => assistant.structuresSmiles(doc, [new Set(doc.atoms.keys())], toSmiles);
    const got = await send(chain(...PE));
    expect(got.smiles).toEqual(['CCCC |Sg:n:1,2:n:ht|']);
    expect(got.count).toBe(1);
    expect(got.note).toContain('is a polymer, not one molecule. Its repeat unit is *CC*');
    // (a molecule goes as before, with nothing said)
    expect(await send(chain([null, null, null, null], []))).toEqual({ smiles: ['CCCC'], count: 1, note: '' });
  });
});
