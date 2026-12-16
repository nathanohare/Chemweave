// @vitest-environment jsdom
//
// Canvas mediums, coordinators batch #1296: what is hidden is left out of Show Stereo Labels and
// Check Structure; atom lists in a molfile typed into a cell, in an imported SI and in a ChemDraw
// copy pasted as an SI structure are said or refused; Cut copies what it deletes (Smart Scheme
// steps, text tied to a structure); Ctrl+drag of a table copies its structures and leaves the
// originals where they were. Drawings and files are built here. The molfiles follow BIOVIA, CTfile
// Formats (2020): the V2000 counts line, atom block and M  ALS atom list line. The ChemDraw element
// list follows the CDXML reference (ChemDraw CDXML specification, the n object's NodeType
// ElementList and ElementList attribute, element numbers 7 and 8: N and O, IUPAC 2022).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart } from '../src/chem/smart-scheme';
import { setStereoShown } from '../src/chem/stereo';
import { shownFragments, shownProblems } from '../src/live/visible';
import { addMolfile, queryNotes } from '../src/io/chem-formats';
import { molfileOrSmiles } from '../src/chem/text-molfile';
import { clipboardDrawing, OWN_FORMAT, pastedElementLists } from '../src/io/clipboard';
import { pastedDrawingRefusal } from '../src/si/live-si';
import { emptyTable } from '../src/table';
import { ACS_1996, type DocStyle } from '../src/style';
import type { Selection } from '../src/editor/arrange';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, compoundName } from '../src/si/project';
import * as I from '../src/si/si-import';
import * as A from '../src/si/si-import-apply';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
/** Functions of main.ts made runnable, with what they use from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }, ctrlKey = false) => {
    const a = r.toScreen(from), b = r.toScreen(to);
    overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true, ctrlKey }));
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true, ctrlKey }));
    for (let i = 1; i <= 5; i++) {
      const x = a.x + (b.x - a.x) * i / 5, y = a.y + (b.y - a.y) * i / 5;
      overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, buttons: 1, bubbles: true, ctrlKey }));
    }
    overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, button: 0, bubbles: true, ctrlKey }));
  };
  return { doc, ed, r, drag };
}

/** A three-carbon chain at (x, 0); hidden in PowerPoint's Selection Pane when `hidden`. (no source needed: a drawing, no chemistry value) */
function chain(doc: Doc, x: number, hidden = false): number[] {
  const ole = hidden ? { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } : {};
  const ids = [0, 1, 2].map((i) => doc.addAtom(x + i * 14.4, i % 2 ? 7 : 0, 6, ole).id);
  doc.addBond(ids[0], ids[1], 1, ole);
  doc.addBond(ids[1], ids[2], 1, ole);
  return ids;
}

describe('hidden structures are left out of Show Stereo Labels and Check Structure', () => {
  it('Show Stereo Labels with nothing selected shows the labels of the shown structures only, and counts those', () => {
    const doc = new Doc();
    let shown: number[] = [], hidden: number[] = [];
    doc.edit('build', () => { shown = chain(doc, 0); hidden = chain(doc, 200, true); });
    const flashes: string[] = [];
    // (the middle atom of each chain stands in for a stereocentre the chemistry engine found)
    const centres = new Set([shown[1], hidden[1]]);
    const toggle = runnable<() => void>(mainBody('function toggleStereoLabels('), 'toggleStereoLabels', {
      editor: { sel: sel(), changed: () => {} },
      doc,
      live: { atom: (id: number) => (centres.has(id) ? { descriptor: 'R' } : null), bond: () => null },
      chem: { ready: true },
      flash: (m: string) => flashes.push(m),
      WHY: { stereo: 'none' },
      engineDownText: () => '',
      setStereoShown,
      shownFragments,
    });
    toggle();
    expect(doc.atoms.get(shown[1])!.showStereo).toBe(true);
    expect(doc.atoms.get(hidden[1])!.showStereo).toBeUndefined();
    expect(flashes).toEqual(['Showing 1 stereo label.']);
  });

  it('Check Structure and the Warnings count leave out warnings on hidden atoms, bonds and text', () => {
    const doc = new Doc();
    let shown: number[] = [], hidden: number[] = [];
    let cap = 0, hiddenCap = 0;
    doc.edit('build', () => {
      shown = chain(doc, 0); hidden = chain(doc, 200, true);
      cap = doc.addCaption({ x: 0, y: 50, runs: [{ text: 'SO4' }] }).id;
      hiddenCap = doc.addCaption({ x: 200, y: 50, runs: [{ text: 'SO4' }], hidden: true }).id;
    });
    const bondOf = (ids: number[]) => [...doc.bonds.values()].find((b) => b.a1 === ids[0])!.id;
    const list = [
      { kind: 'atom' as const, id: shown[1], text: ['Too many bonds.'] },
      { kind: 'atom' as const, id: hidden[1], text: ['Too many bonds.'] },
      { kind: 'bond' as const, id: bondOf(shown), text: ['Odd bond.'] },
      { kind: 'bond' as const, id: bondOf(hidden), text: ['Odd bond.'] },
    ];
    const problems = runnable<() => { kind: string; id: number }[]>(mainBody('function drawingProblems('), 'drawingProblems', {
      checks: { list: () => list.map((w) => ({ ...w })) },
      labelWarnings: new Map<number, string>(),
      doc,
      captionChemWarning: () => 'Its charge is missing.',
      editor: { measure: () => plainMeasure(doc) },
      dSplitChemWarning: () => null,
      shownProblems,
    })();
    expect(problems.map((w) => `${w.kind}:${w.id}`).sort()).toEqual([`atom:${shown[1]}`, `bond:${bondOf(shown)}`, `caption:${cap}`].sort());
    expect(problems.some((w) => w.id === hiddenCap && w.kind === 'caption')).toBe(false);
  });
});

// a V2000 molfile of two atoms whose second is the atom list [C,N] (M  ALS, CTfile Formats 2020)
const LISTED = [
  'list', '  Example', '',
  '  2  1  0  0  0  0            999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.0000    0.0000    0.0000 L   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  'M  ALS   2  2 F C   N   ',
  'M  END',
].join('\n');
// ethane, C2H6 (no source needed: a drawing of two carbons, no chemistry value checked)
const ETHANE = [
  'ethane', '  Example', '',
  '  2  1  0  0  0  0            999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  'M  END',
].join('\n');

describe('atom lists are said or refused', () => {
  const textToStructure = () => {
    const src = mainBody('function addNamed(') + mainBody('async function textToStructure(');
    return runnable<(text: string, style: DocStyle) => Promise<{ contents: unknown; notes: string[] } | { error: string }>>(src, 'textToStructure', {
      doc: new Doc(), Doc, addMolfile, queryNotes, molfileOrSmiles,
      chem: { ready: true, smilesToMol: async () => null },
      is3D: () => false, flatten3D: async () => ({ molblock: '', failed: false }), flattenNote: () => '',
      cxLeftOutNote: () => null, nameToMolfile: async () => ({ error: 'no' }), engineDownText: () => '',
    });
  };

  it('a molfile with an atom list typed or pasted into a spreadsheet cell says the list was read as its first element', async () => {
    const got = await textToStructure()(LISTED, ACS_1996);
    expect('error' in got).toBe(false);
    if ('error' in got) return;
    expect(got.notes.join(' ')).toMatch(/^1 atom list was read as its first element/);
    // (a plain molfile has nothing to say)
    const plain = await textToStructure()(ETHANE, ACS_1996);
    expect('notes' in plain && plain.notes).toEqual([]);
  });

  it('an imported SI compound whose molfile has an atom list is not given that structure, and the import says so', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder('P')), 'P');
    const plan = I.analyse([]);
    plan.compounds = [I.newCompound('1', 'Listed', { structure: LISTED }), I.newCompound('2', 'Ethane', { structure: ETHANE })];
    const result = await A.applyPlan(p, plan, 'si.docx');
    const byName = (n: string) => p.compounds.find((c) => compoundName(c) === n)!;
    expect(p.hasStructure(byName('Listed'))).toBe(false);
    expect(p.hasStructure(byName('Ethane'))).toBe(true);
    expect(result.notes.join(' ')).toMatch(/^1: the structure has an atom list/);
  });

  it('a ChemDraw copy with an element list that has no label is refused by the SI Paste Structure', () => {
    // (an element list N or O with no label text: read as a plain atom; ChemDraw CDXML, NodeType ElementList)
    const cdxml = '<?xml version="1.0"?><CDXML><page id="1"><fragment id="2">'
      + '<n id="3" p="10 10"/><n id="4" p="24 10" NodeType="ElementList" ElementList="7 8"/><b id="5" B="3" E="4"/>'
      + '</fragment></page></CDXML>';
    const d = clipboardDrawing(OWN_FORMAT, new TextEncoder().encode(cdxml))!;
    expect(d.atoms.size).toBe(2);
    expect(pastedElementLists(d)).toBe(1);
    expect(pastedDrawingRefusal(pastedElementLists(d))).toMatch(/element list/);
    // (one with no list is taken)
    const plain = clipboardDrawing(OWN_FORMAT, new TextEncoder().encode(cdxml.replace(' NodeType="ElementList" ElementList="7 8"', '')))!;
    expect(pastedDrawingRefusal(pastedElementLists(plain))).toBeNull();
    // and Paste Structure asks before taking the drawing's molfile
    const si = readFileSync(join(__dirname, '..', 'src/ui/si-mode.ts'), 'utf8');
    const a = si.indexOf('private async pasteStructure(');
    const body = si.slice(a, si.indexOf('\n  }\n', a));
    expect(body.indexOf('pastedDrawingRefusal(pastedElementLists(got.doc))')).toBeGreaterThan(0);
    expect(body.indexOf('pastedDrawingRefusal(pastedElementLists(got.doc))')).toBeLessThan(body.indexOf('this.host.molfileOf(got.doc.contents())'));
  });
});

/** Three species in a line joined by two arrows as a Smart Scheme, the first step with conditions. (no source needed: text species, no chemistry value) */
function scheme(doc: Doc) {
  const m = plainMeasure(doc);
  const s = sel();
  let caps: number[] = [], arrows: number[] = [], cond = 0, id = 0;
  doc.edit('make', () => {
    caps = ['ArBr', 'ArAr', 'ArCHO'].map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }).id);
    for (const c of caps) s.captions.add(c);
    cond = doc.addCaption({ x: 60, y: -10, runs: [{ text: 'Pd' }], justify: 'center' }).id;
    s.captions.add(cond);
    arrows = [0, 1].map((i) => doc.addArrow({
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 },
      step: { reactants: ['c' + caps[i]], products: ['c' + caps[i + 1]], above: i === 0 ? ['c' + cond] : [], below: [], manual: true },
    }).id);
    for (const r of arrows) s.arrows.add(r);
    id = makeSmart(doc, m, s)!;
  });
  return { caps, arrows, cond, id };
}

const idsOf = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set(doc.captions.keys()), arrows: new Set(doc.arrows.keys()), shapes: new Set(doc.shapes.keys()) });
const goneBetween = (a: Selection, b: Selection) => Object.fromEntries((['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const).map((k) => [k, [...a[k]].filter((x) => !b[k].has(x)).sort()]));
const sorted = (s: Selection) => Object.fromEntries((['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const).map((k) => [k, [...s[k]].sort()]));

describe('Cut copies everything it deletes', () => {
  it('a Smart Scheme species cut takes its step and the step\'s conditions onto the clipboard, as Delete takes them out', () => {
    const { doc, ed } = setup();
    const { caps, arrows, cond } = scheme(doc);
    ed.sel = { ...sel(), captions: new Set([caps[0]]) };
    const { took, smart } = ed.cutTargets();
    expect(smart).toBe(true);
    // (the first species goes with the step out of it and that step's conditions)
    expect(took.captions.has(caps[0]) && took.captions.has(cond) && took.arrows.has(arrows[0])).toBe(true);
    // what Delete takes out is just what was worked out (and so copied)
    const before = idsOf(doc);
    ed.deleteSelection();
    expect(goneBetween(before, idsOf(doc))).toEqual(sorted(took));
    // and Cut copies those, then deletes the species as Delete does
    const cut = mainBody('async function cut(');
    expect(cut).toContain('editor.cutTargets()');
    expect(cut.indexOf('await copyForCut(doc, took, () => copyDrawingTold(doc, took))')).toBeLessThan(cut.indexOf('if (smart) {'));
  });

  it('a molecule cut takes the text tied to it, which Delete takes out with it', () => {
    const { doc, ed } = setup();
    let ids: number[] = [], label = 0, other = 0;
    doc.edit('build', () => {
      ids = chain(doc, 0);
      label = doc.addCaption({ x: 14, y: 30, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [ids[0]], side: 'below', gap: 5, shift: 0, role: 'label' } }).id;
      const more = chain(doc, 200);
      other = doc.addCaption({ x: 214, y: 30, runs: [{ text: '2' }], justify: 'center', attach: { atoms: [more[0]], side: 'below', gap: 5, shift: 0, role: 'label' } }).id;
    });
    ed.sel = { ...sel(), atoms: new Set(ids), bonds: new Set([...doc.bonds.values()].filter((b) => ids.includes(b.a1)).map((b) => b.id)) };
    const { took, smart } = ed.cutTargets();
    expect(smart).toBe(false);
    expect(took.captions.has(label)).toBe(true);
    expect(took.captions.has(other)).toBe(false);
    // (Delete takes the label with its structure: so the copy must hold it)
    ed.sel = took;
    ed.deleteSelection({ asIs: true, whole: true });
    expect(doc.captions.has(label)).toBe(false);
    expect(doc.captions.has(other)).toBe(true);
  });
});

describe('Ctrl+drag of a table', () => {
  it('copies the structures in its cells with it and leaves the originals in the table left behind', () => {
    const { doc, ed, r, drag } = setup();
    const t = emptyTable(2, 2, 10);
    const lay = r.tableLayout(t);
    let tid = 0, ids: number[] = [];
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      // (a two-carbon structure sitting in the second row's second cell)
      const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
      const a = doc.addAtom(cx - 7, cy, 6).id, b = doc.addAtom(cx + 7, cy, 6).id;
      doc.addBond(a, b, 1);
      ids = [a, b];
    });
    const at = ids.map((id) => ({ ...doc.atoms.get(id)! }));
    ed.sel = { ...sel(), shapes: new Set([tid]) };
    // (pressed in the first cell, away from the structure, and dragged well clear of the table)
    const from = { x: (lay.xs[0] + lay.xs[1]) / 2, y: (lay.ys[0] + lay.ys[1]) / 2 };
    drag(from, { x: from.x + 400, y: from.y }, true);
    expect(doc.shapes.size).toBe(2);
    // the original structure stays where it was
    ids.forEach((id, i) => { expect(doc.atoms.get(id)!.x).toBeCloseTo(at[i].x, 3); expect(doc.atoms.get(id)!.y).toBeCloseTo(at[i].y, 3); });
    // and the copy has its own, moved with it
    const copies = [...doc.atoms.values()].filter((a) => !ids.includes(a.id));
    expect(copies.length).toBe(2);
    for (const c of copies) expect(c.x).toBeGreaterThan(at[0].x + 300);
  });
});
