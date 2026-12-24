// @vitest-environment jsdom
//
// Chemistry files and copied structures (coordinators #2235): dotted boxes and ovals, Copy as SMILES and
// Molfile with a bond left out of the selection, and the kept records of a deleted ChemDraw object.
//
// (Plumbing tests with invented drawings; the one structure is cyclohexane.)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Editor, type Selection } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { StylePanel } from '../src/ui/style-panel';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { insertDrawing } from '../src/io/clipboard';
import * as extract from '../src/io/extract-drawing';
import { molfileToSave } from '../src/io/chem-formats';

const selection = (o: Partial<Record<keyof Selection, Iterable<number>>>): Selection => ({ atoms: new Set(o.atoms), bonds: new Set(o.bonds), captions: new Set(), arrows: new Set(), shapes: new Set(o.shapes) });
const shape = (kind: Shape['kind'], more: Partial<Shape> = {}) => {
  const doc = new Doc();
  const id = doc.edit('a', () => doc.addShape({ kind, x1: 10, y1: 10, x2: 60, y2: 40, ...more } as never).id);
  return { doc, id };
};
const reopened = (doc: Doc) => readCdxml(writeCdxml(doc, { name: 'a.cdxml' })).doc;

describe('Canvas: a dotted box or oval', () => {
  it('has Dotted beside Dashed in the Style panel', () => {
    for (const kind of ['rect', 'oval', 'line'] as const) {
      const { doc, id } = shape(kind);
      const section = document.createElement('section'), body = document.createElement('div');
      section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
      const p: StylePanel = new StylePanel(section, body, doc, () => selection({ shapes: [id] }), () => p.refresh());
      p.refresh(true);
      const dotted = [...body.querySelectorAll('label')].find((l) => l.textContent === 'Dotted')?.querySelector('input');
      expect(dotted, kind).toBeTruthy();
      dotted!.checked = true;
      dotted!.dispatchEvent(new Event('change', { bubbles: true }));
      expect(doc.shapes.get(id), kind).toMatchObject({ dotted: true, dashed: true });
      doc.undo();
      expect(doc.shapes.get(id)!.dotted, kind).toBeFalsy();
    }
  });
  it('stays dotted in a CDXML file, one from PowerPoint too, and is dashed for ChemDraw', () => {
    for (const kind of ['rect', 'oval'] as const) for (const look of [{ dotted: true, dashed: true }, { dotted: true }]) {
      const { doc } = shape(kind, look);
      expect(writeCdxml(doc, { name: 'a.cdxml' }), kind).toMatch(/(?:RectangleType|OvalType)="[^"]*Dashed/);
      const back = [...reopened(doc).shapes.values()];
      expect(back, kind).toHaveLength(1);
      expect(back[0], kind).toMatchObject({ kind, dotted: true, dashed: true });
      expect(back[0].hashSpacing, kind).toBeUndefined();
    }
  });
  it('is dashed or solid when another program made it so', () => {
    for (const kind of ['rect', 'oval'] as const) {
      expect([...reopened(shape(kind, { dashed: true }).doc).shapes.values()][0]).toMatchObject({ dashed: true });
      expect([...reopened(shape(kind, { dashed: true }).doc).shapes.values()][0].dotted).toBeFalsy();
      const solid = writeCdxml(shape(kind, { dotted: true, dashed: true }).doc, { name: 'a.cdxml' }).replace(/Dashed/g, '');
      const s = [...readCdxml(solid).doc.shapes.values()][0];
      expect([s.dashed, s.dotted ?? false]).toEqual([false, false]);
    }
  });
});

describe('Canvas: Copy as SMILES and Copy as Molfile Text with a bond Shift+clicked out of the selection', () => {
  const ring = () => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('ring', () => {
      for (let k = 0; k < 6; k++) ids.push(doc.addAtom(100 + 14.4 * Math.cos(k * Math.PI / 3), 100 + 14.4 * Math.sin(k * Math.PI / 3), 6).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % 6], 1));
    });
    const host = document.createElement('div'), scene = document.createElement('canvas'), over = document.createElement('canvas');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    ed.paused = true;
    ed.sel = selection({ atoms: ids, bonds: doc.bonds.keys() });
    return { doc, ids, ed };
  };
  const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  // (the command of main.ts made runnable with what it uses passed in, as tests/outside3-1254.test.ts does)
  const copyMolfile = async ({ doc, ids, ed }: ReturnType<typeof ring>): Promise<string> => {
    const at = mainSrc.indexOf('function copyMolfile(): Promise<void> {');
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    let text = '';
    const deps = {
      doc, editor: ed, molfileToSave, selectionHoldsStructure: () => true, chemistryInSelection: () => ({ atoms: ids, species: [] }), flash: () => undefined, WHY: {}, NOTHING_TO_COPY: '', SELECT_STRUCTURE_TO_COPY: '',
      chemistryFrom: () => extract.withoutLeftOut(doc, ed.copySelection()), molfileNote: () => '', copyText: async (t: string) => { text = t; },
    };
    await (new Function(...Object.keys(deps), `${js}; return copyMolfile;`)(...Object.values(deps)) as () => Promise<void>)();
    return text;
  };
  const bonds = (molblock: string) => Number(molblock.split('\n')[3].slice(3, 6));

  it('writes the structure without that bond', async () => {
    const r = ring(), out = r.doc.bondBetween(r.ids[0], r.ids[1])!.id;
    expect(bonds(await copyMolfile(r))).toBe(6);
    (r.ed as unknown as { toggleSel(h: { kind: 'bond'; id: number }): void }).toggleSel({ kind: 'bond', id: out });
    const mol = await copyMolfile(r);
    expect(Number(mol.split('\n')[3].slice(0, 3))).toBe(6);
    expect(bonds(mol)).toBe(5);
    // (the drawing keeps it)
    expect(r.doc.bonds.has(out)).toBe(true);
  });
  it('is asked for by each command that writes the selection as chemistry', () => {
    expect(mainSrc).toContain('withoutLeftOut(doc, editor.copySelection())');
    for (const name of ['copySmiles', 'copyMolfile', 'exportMolfile']) {
      const at = mainSrc.indexOf(`function ${name}(`);
      expect(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at)), name).toContain('chemistryFrom()');
    }
  });
});

describe('Canvas: a ChemDraw object pasted after another with its number was deleted', () => {
  const object = (record: string) => {
    const doc = new Doc();
    doc.edit('a', () => {
      const a = doc.addAtom(100, 100, 6, { ole: { id: 1, prog: 'ChemDraw.Document.6.0' } }).id, b = doc.addAtom(114, 100, 8, { ole: { id: 1, prog: 'ChemDraw.Document.6.0' } }).id;
      doc.addBond(a, b, 1);
      if (record) doc.addKept([{ xml: record, refs: {}, ole: 1 } as never]);
    });
    return doc;
  };
  const records = (doc: Doc) => extract.extractDrawing(doc, selection({ atoms: doc.atoms.keys() })).kept.map((k) => k.xml);

  it('does not take on the deleted object\'s records', () => {
    for (const mine of ['', '<bracketedgroup BracketUsage="Mer"/>']) {
      const doc = object('<bracketedgroup BracketUsage="SRU"/>');
      doc.edit('Delete', () => { for (const id of [...doc.atoms.keys()]) doc.removeAtom(id); });
      insertDrawing(doc, object(mine), { x: 200, y: 200 });
      expect(doc.atoms.size).toBe(2);
      expect(records(doc)).toEqual(mine ? [mine] : []);
    }
  });
  it('keeps its own when it is cut and pasted back', () => {
    const doc = object('<bracketedgroup BracketUsage="SRU"/>'), copy = extract.extractDrawing(doc, null);
    doc.edit('Cut', () => { for (const id of [...doc.atoms.keys()]) doc.removeAtom(id); });
    insertDrawing(doc, copy, { x: 200, y: 200 });
    expect(records(doc)).toEqual(['<bracketedgroup BracketUsage="SRU"/>']);
  });
});
