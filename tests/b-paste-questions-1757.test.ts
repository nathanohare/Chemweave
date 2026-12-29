// @vitest-environment jsdom
//
// The windows asked before a structure is pasted or inserted (a stereo group number, or a compound
// label, already used): "don't ask again" kept with the file, the defaults in Settings, a whole
// reaction asked about once, and labels in documents and spreadsheets (the maintainer, 2026-12-23).
// The functions of main.ts are taken from its source and run with what they use passed in.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';

const asked: { title: string; message: string; tick?: string }[] = [];
const answers: { pick: string; tick?: boolean }[] = [];
vi.mock('../src/ui/ask', () => ({
  askChoice: async (title: string, message: string, _c: unknown, dismiss: string, _i: string, tick?: { label: string; set: (on: boolean) => void }) => {
    asked.push({ title, message, tick: tick?.label });
    const a = answers.shift() ?? { pick: dismiss };
    if (a.pick !== dismiss) tick?.set(!!a.tick);
    return a.pick;
  },
}));

import { Doc, enhancedGroupsFor, enhancedGroupsFrom, usedStereoGroups, type Atom, type Contents } from '../src/model';
import { newArrowSizes, ACS_1996, ANSWERS_STEP, cleanAnswers, keepAnswers, type DocStyle, type PasteAnswers } from '../src/style';
import { applyStyle } from '../src/drawing-styles';
import { askLabelClash, askStereoGroups, labelsWarned, pasteQuestions } from '../src/ui/stereo-group-ask';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readDocx, writeDocx } from '../src/io/docx';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Deck, defaultMaster, WIDE } from '../src/deck/deck';
import { Workbook } from '../src/sheet/workbook';
import { structureDoc } from '../src/sheet/structure-doc';
import { docMode } from './doc-mode-harness';
import { newDocument } from '../src/document/document';
import * as reactionIo from '../src/chem/reaction-io';
import * as chemFormats from '../src/io/chem-formats';
import { pastedLabelClashes } from '../src/chem/compound-numbers';
import { moveStructure } from '../src/chem/move-structure';
import { plainMeasure } from '../src/chem/reaction';
import { atomsBox } from '../src/editor/arrange';
import { pastedReactionNote } from '../src/editor/can-run';
import { plainText } from '../src/richtext';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

const OWN: PasteAnswers = { groups: 'keep', labels: false };
let file: PasteAnswers | null = null;
beforeEach(() => {
  asked.length = 0; answers.length = 0; file = {};
  pasteQuestions.groups = 'ask';
  pasteQuestions.labels = { drawing: true, slides: true, design: true, document: true, sheet: true };
  pasteQuestions.mode = () => 'drawing';
  pasteQuestions.at = () => null;
  pasteQuestions.file = () => file;
  pasteQuestions.remember = (own) => { file = own; };
});

/** One atom in stereo group &1. */
function grouped(): Doc {
  const d = new Doc();
  d.edit('draw', () => { d.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }); });
  return d;
}

describe('the answer to a stereo group number already used', () => {
  it('is asked for, and kept for the file once the box is checked', async () => {
    answers.push({ pick: 'keep' }, { pick: 'keep', tick: true });
    expect(await askStereoGroups(grouped(), grouped())).toBe('keep');
    expect(file).toEqual({});
    expect(await askStereoGroups(grouped(), grouped())).toBe('keep');
    expect(file).toEqual({ groups: 'keep' });
    expect(await askStereoGroups(grouped(), grouped())).toBe('keep');
    expect(asked).toHaveLength(2);
    expect(asked[0].tick).toContain('drawing');
  });
  it('comes from Settings when the file has none, and the file\'s own wins', async () => {
    pasteQuestions.groups = 'keep';
    expect(await askStereoGroups(grouped(), grouped())).toBe('keep');
    file = { groups: 'renumber' };
    expect(await askStereoGroups(grouped(), grouped())).toBe('renumber');
    expect(asked).toHaveLength(0);
    file = { groups: 'ask' };
    expect(await askStereoGroups(grouped(), grouped())).toBe('cancel');
    expect(asked).toHaveLength(1);
  });
  it('is not kept in another file brought to the front meanwhile, nor offered where no file can keep it', async () => {
    let at = {};
    pasteQuestions.at = () => { const was = at; at = {}; return was; };
    answers.push({ pick: 'keep', tick: true });
    await askStereoGroups(grouped(), grouped());
    expect(file).toEqual({});
    file = null;
    await askStereoGroups(grouped(), grouped());
    expect(asked[1].tick).toBeUndefined();
  });
});

describe('the warning about a compound label already used', () => {
  it('can be turned off for the file, and for each mode in Settings', async () => {
    pasteQuestions.mode = () => 'document';
    answers.push({ pick: 'paste', tick: true });
    expect(await askLabelClash(['1'])).toBe(true);
    expect(asked[0].message).toContain('in this document');
    expect(asked[0].tick).toBe('Don’t ask again for this document');
    expect(file).toEqual({ labels: false });
    expect(await askLabelClash(['1'])).toBe(true);
    file = {};
    pasteQuestions.labels.document = false;
    expect(labelsWarned()).toBe(false);
    pasteQuestions.mode = () => 'sheet';
    expect(labelsWarned()).toBe(true);
    expect(asked).toHaveLength(1);
  });
});

describe('Settings', () => {
  it('starts with asking and warning, reads its own values back, and drops others', () => {
    expect(DEFAULT_SETTINGS.pasteGroups).toBe('ask');
    expect(Object.values(DEFAULT_SETTINGS.pasteLabels)).toEqual([true, true, true, true, true]);
    const s = { ...DEFAULT_SETTINGS, pasteGroups: 'renumber' as const, pasteLabels: { ...DEFAULT_SETTINGS.pasteLabels, sheet: false } };
    const back = parseSettings(JSON.stringify(s))!;
    expect([back.pasteGroups, back.pasteLabels]).toEqual(['renumber', s.pasteLabels]);
    const bad = parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, pasteGroups: 'x', pasteLabels: 3 }))!;
    expect([bad.pasteGroups, bad.pasteLabels]).toEqual(['ask', DEFAULT_SETTINGS.pasteLabels]);
  });
});

describe('a file\'s own answers', () => {
  const style = (): DocStyle => ({ ...ACS_1996, pasteAnswers: { ...OWN } });
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>';

  it('are saved in CDXML, Word, Excel and PowerPoint files, and read back', async () => {
    const d = new Doc();
    d.edit('draw', () => { d.addAtom(0, 0, 6); d.setStyle(style()); });
    expect(readCdxml(writeCdxml(d)).doc.style.pasteAnswers).toEqual(OWN);
    // (and taken away once there are none)
    d.edit('none', () => d.setStyle(keepAnswers(d.style, ACS_1996)));
    expect(writeCdxml(d)).not.toContain('paste answers');
    const words = { ...newDocument(), drawingStyle: style() };
    const docx = await readDocx(await writeDocx(words, { picture: async () => ({ png: PNG, svg, w: 80, h: 40 }), svgToPng: async () => PNG }));
    expect(docx.doc.drawingStyle.pasteAnswers).toEqual(OWN);
    const book = new Workbook(['Runs']);
    book.setPasteAnswers(OWN);
    expect((await readXlsx(await writeXlsx(book, { box: () => ({ w: 1, h: 1 }), async picture() { return null; } } as never))).book.drawingStyle.pasteAnswers).toEqual(OWN);
    const pptx = readPptx(await writePptx({ master: { ...defaultMaster(), drawing: style() }, size: WIDE, slides: [{ layout: 'blank', doc: new Doc(), notes: '' }] },
      { picture: async () => null, svgToPng: async () => PNG }));
    expect(pptx.master.drawing.pasteAnswers).toEqual(OWN);
  });
  it('read from a file are only ever one of the known answers', () => {
    expect(cleanAnswers({ groups: 'delete', labels: 'no' })).toBeUndefined();
    expect(cleanAnswers('keep')).toBeUndefined();
    expect(cleanAnswers({ groups: 'renumber', labels: false, more: 1 })).toEqual({ groups: 'renumber', labels: false });
  });
  it('change in one step of Undo in a deck and a workbook', () => {
    const deck = new Deck(new Doc());
    deck.setPasteAnswers(OWN);
    expect(deck.master.drawing.pasteAnswers).toEqual(OWN);
    deck.undo();
    expect(deck.master.drawing.pasteAnswers).toBeUndefined();
    deck.redo();
    expect(deck.master.drawing.pasteAnswers).toEqual(OWN);
    const book = new Workbook();
    book.setPasteAnswers(OWN);
    book.undo();
    expect(book.drawingStyle.pasteAnswers).toBeUndefined();
    book.redo();
    expect(book.drawingStyle.pasteAnswers).toEqual(OWN);
  });
  it('stay when the drawing style changes, and another file\'s don\'t come with a style', () => {
    const d = new Doc();
    d.edit('own', () => d.setStyle(style()));
    d.edit('style', () => applyStyle(d, { ...ACS_1996, name: 'Other', pasteAnswers: { groups: 'renumber' } }, 'new-only'));
    expect(d.style.pasteAnswers).toEqual(OWN);
    const book = new Workbook(), deck = new Deck(new Doc());
    book.setDrawingStyle(style(), (c) => c);
    deck.setDrawingStyle(style(), 'new-only');
    expect(book.drawingStyle.pasteAnswers).toBeUndefined();
    expect(deck.master.drawing.pasteAnswers).toBeUndefined();
  });
});

it('answers kept in Slide Master view redraw no slide', () => {
  const doc = new Doc(), deck = Deck.blank(doc);
  deck.attach();
  // (a bond three times the style's length, as a structure kept in its own look has)
  const L = deck.master.drawing.bondLength * 3;
  doc.edit('draw', () => { const a = doc.addAtom(100, 100), b = doc.addAtom(100 + L, 100); doc.addBond(a.id, b.id); });
  const lengthNow = () => { const [a, b] = [...deck.docOf(deck.index).atoms.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  deck.openMasterView();
  deck.setPasteAnswers(OWN);
  deck.closeMasterView();
  expect(lengthNow()).toBeCloseTo(L, 6);
  expect(deck.master.drawing.pasteAnswers).toEqual(OWN);
});

describe('a pasted reaction whose stereo group number the drawing uses', () => {
  // BIOVIA CTfile Formats 2020, V3000: MDLV30/STERACn is AND group n of its connection table
  const ctab = (x: string) => ['M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 4 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 C 0.866 0.5 0 0',
    `M  V30 3 ${x} 0.866 1.5 0 0`, 'M  V30 4 C 1.732 0 0 0', 'M  V30 5 C 2.598 0.5 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3 CFG=1',
    'M  V30 3 1 2 4', 'M  V30 4 1 4 5', 'M  V30 END BOND', 'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC1 ATOMS=(1 2)', 'M  V30 END COLLECTION', 'M  V30 END CTAB'];
  const rxn = (program: string) => ['$RXN V3000', 'Example substitution', `      ${program}`, '', 'M  V30 COUNTS 1 1', 'M  V30 BEGIN REACTANT', ...ctab('O'), 'M  V30 END REACTANT',
    'M  V30 BEGIN PRODUCT', ...ctab('Cl'), 'M  V30 END PRODUCT', 'M  END', ''].join('\n');

  async function paste(text: string): Promise<{ doc: Doc; groups: number[]; steps: () => void }> {
    const doc = new Doc();
    doc.edit('build', () => { doc.addAtom(-200, 0, 6, { enhStereo: { type: 'and', group: 1 } }); });
    const run = runnable<(t: string, c: { x: number; y: number }) => Promise<boolean>>(mainBody('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      ...reactionIo, ...chemFormats, askStereoGroups, enhancedGroupsFor, enhancedGroupsFrom, usedStereoGroups, doc, atomsBox, newArrowSizes, pastedReactionNote, moveStructure,
      chem: { smilesToMol: async () => null }, sameDrawing: () => ({ left: () => false }), flash: () => {}, finishTyping: () => {},
      renderer: { useStyle: () => {}, captionFrame: () => ({ x1: 0, y1: 0, x2: 5, y2: 5 }) },
      editor: { measure: () => plainMeasure(doc), placeClear: () => {}, cleanUpReaction: () => {}, changed: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {},
    });
    expect(await run(text, { x: 0, y: 0 })).toBe(true);
    return { doc, groups: [...doc.atoms.values()].filter((a: Atom) => a.enhStereo && a.x !== -200).map((a) => a.enhStereo!.group ?? 1), steps: () => { doc.undo(); } };
  }

  it('is asked about once: Renumber gives the reaction one new number', async () => {
    answers.push({ pick: 'renumber' });
    const r = await paste(rxn('Chemweave'));
    expect(asked).toHaveLength(1);
    expect(asked[0].message).toContain('pasted reaction’s');
    expect(r.groups).toEqual([2, 2]);
    r.steps();
    expect(r.doc.atoms.size).toBe(1);
  });
  it('keeps its number with Keep Same Number, and pastes nothing on Cancel', async () => {
    answers.push({ pick: 'keep' });
    expect((await paste(rxn('Chemweave'))).groups).toEqual([1, 1]);
    expect((await paste(rxn('Chemweave'))).doc.atoms.size).toBe(1);
    expect(asked).toHaveLength(2);
  });
  it('from another program, with groups in two species, is renumbered without asking', async () => {
    const { groups } = await paste(rxn('Example'));
    expect(asked).toHaveLength(0);
    expect(new Set(groups).size).toBe(2);
    expect(groups).not.toContain(1);
  });
});

describe('a compound label already used in a document or spreadsheet', () => {
  /** Two atoms with label "1" under them: the second is carbon (6) or oxygen (8). */
  function labelled(z: number, text = '1'): Doc {
    const d = new Doc();
    d.edit('build', () => {
      const a = d.addAtom(-6, 0), b = d.addAtom(6, 0, z);
      d.addBond(a.id, b.id);
      d.addCaption({ x: -3, y: 14, runs: [{ text, bold: true }], justify: 'left' });
    });
    return d;
  }
  // (a stand-in for the engine: a structure's key is its molfile below the header)
  let looked = 0;
  const analyze = async (mols: { molblock: string }[]) => { looked++; return { results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(3).join('\n') })) }; };
  const check = (placed: { where: string; id?: number; doc: Doc }[], front: () => object = () => tab) => {
    const run = runnable<(c: Contents[], what: string, replaced: Set<number | string>) => Promise<boolean>>(
      `${mainBody('async function withinSeconds(')}\n${mainBody('function readOnce(')}\n${mainBody('async function clashesInFile(')}\n${mainBody('async function labelsAllowInFile(')}`, 'labelsAllowInFile', {
        focusTab: front, chem: { ready: true, smiles: analyze }, labelsWarned, askLabelClash, plainText, plainMeasure, pastedLabelClashes, placedDrawings: () => placed, window, flash: () => {}, structureDoc, pastedElsewhere: () => {},
      });
    return (c: Contents, what: string, replaced?: number | string) => run([c], what, new Set(replaced === undefined ? [] : [replaced]));
  };
  const tab = { book: { drawingStyle: ACS_1996 } };

  it('is warned about for a different compound, and not for the same one or the drawing replaced', async () => {
    pasteQuestions.mode = () => 'sheet';
    const placed = [{ where: 'Sheet1!B2', doc: labelled(6) }, { where: 'Sheet1!B3', doc: labelled(6, '7') }];
    expect(await check(placed)(labelled(6).contents(), 'inserted')).toBe(true);
    expect(asked).toHaveLength(0);
    // (a drawing without the label is not sent to the engine)
    looked = 0;
    expect(await check(placed.slice(1))(labelled(8).contents(), 'inserted')).toBe(true);
    expect(looked).toBe(0);
    expect(await check(placed)(labelled(8).contents(), 'inserted')).toBe(false);
    expect(asked[0].message).toBe('A different compound in this spreadsheet is already labeled “1”. Insert anyway?');
    expect(await check(placed)(labelled(8).contents(), 'inserted', 'Sheet1!B2')).toBe(true);
    expect(await check(placed.map((p, i) => ({ ...p, id: i + 1 })))(labelled(8).contents(), 'pasted', 1)).toBe(true);
    expect(asked).toHaveLength(1);
  });
  it('puts nothing in once another tab is showing', async () => {
    let n = 0;
    answers.push({ pick: 'paste' });
    expect(await check([{ where: 'Sheet1!B2', doc: labelled(6) }], () => (n++ ? {} : tab))(labelled(8).contents(), 'pasted')).toBe(false);
  });
  it('is looked for by split view and the Compound Library alike', () => {
    expect(mainBody('function insertCompound(')).toMatch(/docMode\.insertChecked\([\s\S]*sheetMode\.insertChecked\(/);
    expect(mainText).toMatch(/setSplitSide\(false\);\n {4}await docMode\?\.insertChecked\(part/);
    expect(mainText).toMatch(/setSplitSide\(false\);\n {4}await sheetMode\?\.insertChecked\(part/);
  });
  it('counts the file\'s other drawings while a structure is drawn for one of its cells', async () => {
    const was = labelled(6).contents(), wasDoc = structureDoc(was, ACS_1996), here = labelled(6);
    const run = (placed: { where: string; doc: Doc }[]) => runnable<(d: Doc) => Promise<boolean>>(
      `${mainBody('async function withinSeconds(')}\n${mainBody('function readOnce(')}\n${mainBody('async function clashesInFile(')}\n${mainBody('async function labelsAllowPaste(')}`, 'labelsAllowPaste', {
        chem: { ready: true, smiles: analyze }, labelsWarned, askLabelClash, plainText, plainMeasure, pastedLabelClashes, placedDrawings: () => placed, window, structureDoc,
        doc: new Doc(), editor: { measure: () => plainMeasure(new Doc()) }, ws: { active: tab }, focusTab: () => tab, pastedElsewhere: () => {}, cellEdit: { from: was }, checkedDocs: new WeakMap([[was, wasDoc]]),
      })(labelled(8));
    expect(await run([{ where: 'Sheet1!A1', doc: wasDoc }])).toBe(true);
    expect(await run([{ where: 'Sheet1!A1', doc: wasDoc }, { where: 'Sheet1!A2', doc: here }])).toBe(false);
    expect(asked).toHaveLength(1);
  });
  it('is asked about for a figure copied in another document, not for one copied in the same', async () => {
    const seen: { n: number; replaced: number[] }[] = [];
    const { dm, f } = await docMode({}, { labelsAllow: async (c: Contents[], _w: string, r: Set<number>) => { seen.push({ n: c.length, replaced: [...r] }); return false; } });
    const own = (from: string) => ({ text: '\uFFFC', runs: [{ text: '\uFFFC', obj: 1 }], paras: undefined, objects: { 1: { kind: 'drawing', contents: labelled(8).contents() } }, references: undefined, from });
    const free = (o: unknown) => (dm as unknown as { ownLabelsFree(o: unknown): Promise<boolean> }).ownLabelsFree(o);
    expect(await free(own('another'))).toBe(false);
    expect(seen).toEqual([{ n: 1, replaced: [] }]);
    expect(await free(own((dm as unknown as { docKey(f: unknown): string }).docKey(f)))).toBe(true);
    expect(seen).toHaveLength(1);
  }, 30_000);   // (the first of these to run loads Document mode, slow on a busy machine)
  it('puts nothing in where the cursor moved while the label was looked at', async () => {
    const at: { move: () => void } = { move: () => {} };
    const { dm, f } = await docMode({}, { labelsAllow: async () => { at.move(); return true; } });
    f.ed.type('ab');
    at.move = () => f.ed.setCaret(f.ed.focus ? 0 : f.ed.end, false);
    const n = Object.keys(f.t.objects).length;
    await dm.insertChecked(labelled(8).contents());
    expect(Object.keys(f.t.objects)).toHaveLength(n);
    at.move = () => {};
    await dm.insertChecked(labelled(8).contents());
    expect(Object.keys(f.t.objects)).toHaveLength(n + 1);
  });
});

it('the file\'s answers are one step of Undo in a canvas', () => {
  const doc = new Doc();
  const deps = { answersStyle: () => doc.style, focusTab: () => ({ mode: 'drawing' }), cleanAnswers, keepAnswers, ANSWERS_STEP, doc, editor: { changed: () => {} } };
  const set = runnable<(own: PasteAnswers | undefined) => void>(mainBody('function setFileAnswers('), 'setFileAnswers', deps);
  set(OWN);
  expect(doc.style.pasteAnswers).toEqual(OWN);
  doc.undo();
  expect(doc.style.pasteAnswers).toBeUndefined();
});
