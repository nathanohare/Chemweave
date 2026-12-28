// @vitest-environment jsdom
//
// What a sweep of the release found in the spreadsheet and Office code (coordinators #2595). Everything is built in the test.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { structuresLeft, withoutLeftOut } from '../src/io/extract-drawing';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { headDonations } from '../src/chem/given-pairs';
import { toMolfile } from '../src/chem/molfile';
import { structureAltText } from '../src/io/ooxml';
import { cellsPicture } from '../src/render/object-picture';
import { pasteSpecial, type PasteSpecialOptions } from '../src/sheet/data-tools';
import { fPdf, tPdf } from '../src/sheet/stats';
import type { Range } from '../src/sheet/refs';
import { shownBorders, Workbook } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

beforeEach(() => {
  stubBrowser();
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} });
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });

describe('a merged block whose first cell had lines before the merge', () => {
  it('shows the line set on its right and bottom edge', () => {
    const wb = new Workbook(['A']), s = wb.sheet;
    wb.edit('t', () => {
      s.setBorders(R(0, 0), 'outside', 'thin');
      s.merge(R(0, 0, 1, 1));
      s.setBorders(R(0, 0, 1, 1), 'outside', 'thick');
    });
    expect([shownBorders(s, 0, 0)?.right?.style, shownBorders(s, 0, 0)?.bottom?.style]).toEqual(['thick', 'thick']);
    // (the picture has them inside its edges, where a line past them is cut off)
    const pic = cellsPicture(wb)!, svg = decodeURIComponent(escape(atob(pic.src.split(',')[1]))), [w, h] = [...svg.matchAll(/(?:width|height)="([\d.]+)"/g)].map((m) => +m[1]), ends = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)[hv]/g)].map((m) => [+m[1], +m[2]]);
    expect(ends).toContainEqual([0, h - 0.5]);
    expect(ends).toContainEqual([w - 0.5, 0]);
    // (with no line on its last cells, the first cell's is the block's, as in a file that has only that one)
    wb.edit('t', () => { s.setBorders(R(5, 0), 'outside', 'thin'); s.merge(R(5, 0, 6, 1)); });
    expect(shownBorders(s, 5, 0)?.right?.style).toBe('thin');
  });
});

describe('Paste Special with an operation', () => {
  // (a picture placed in a cell, as Excel's file has it where it gives no value for the cell)
  const PIC = { vm: 1 };
  const options = (o: Partial<PasteSpecialOptions>): PasteSpecialOptions => ({ what: 'all', op: 'none', skipBlanks: false, transpose: false, ...o });
  const paste = (o: Partial<PasteSpecialOptions>, picture: [number, number], from: string) => {
    const wb = new Workbook(['A']), s = wb.sheet;
    let passed = 0;
    wb.edit('t', () => { if (from) s.setInput(0, 0, from); s.setCell(...picture, { ...s.cell(...picture), rich: PIC }); });
    const block = s.copy(R(0, 0));
    wb.edit('p', () => { pasteSpecial(s, { row: 0, col: 3 }, block, options(o), null, undefined, () => { passed++; }); });
    return { rich: s.cell(0, 3)?.rich, input: s.cell(0, 3)?.input, passed };
  };
  it('leaves a picture in the cell it is pasted on, and says that cell was left out', () => {
    for (const op of ['add', 'multiply'] as const) expect(paste({ op }, [0, 3], '5')).toEqual({ rich: PIC, input: undefined, passed: 1 });
    // (an empty cell added to it changes nothing, so there is nothing to say)
    expect(paste({ op: 'add' }, [0, 3], '')).toEqual({ rich: PIC, input: undefined, passed: 0 });
  });
  it('says nothing of a copied picture where only formats or notes are pasted', () => {
    for (const what of ['formats', 'notes'] as const) expect(paste({ op: 'add', what, skipBlanks: true }, [0, 0], '').passed).toBe(0);
    expect(paste({ op: 'add', skipBlanks: true }, [0, 0], '').passed).toBe(1);
  });
});

// With d2 without end, d1·F is chi-square with d1 degrees of freedom (NIST/SEMATECH e-Handbook of Statistical Methods, 1.3.6.6.5 and
// 1.3.6.6.6); with d1 = 2 its density is e^(−f). With d1 without end instead and d2 = 2, 2/F is that chi-square: f^(−2) e^(−1/f).
describe('F.DIST\'s density with more degrees of freedom than can be multiplied', () => {
  it('is the one of the distribution they lead to', () => {
    expect(fPdf(3, 2, Number.MAX_VALUE)).toBeCloseTo(Math.exp(-3), 12);
    expect(fPdf(1e-3, 2, Number.MAX_VALUE)).toBeCloseTo(Math.exp(-1e-3), 12);
    expect(fPdf(3, Number.MAX_VALUE, 2)).toBeCloseTo(Math.exp(-1 / 3) / 9, 12);
    // (one of them past where it is taken as without end, the other large too: about the normal density at its top, √(d1/4π); and an F next to 0)
    expect(fPdf(1, 1e100 / 2 ** 160 + 2 ** 122, 2 ** 400) / Math.sqrt((1e100 / 2 ** 160 + 2 ** 122) / (4 * Math.PI))).toBeCloseTo(1, 10);
    expect(fPdf(1e-250, 2, 1e200)).toBeCloseTo(1, 12);
    // (the largest number there is: nothing is left)
    expect(fPdf(Number.MAX_VALUE, 50, 1e30)).toBe(0);
    // (Student's t is the normal distribution then: 1.3.6.6.4)
    expect(tPdf(1, Number.MAX_VALUE)).toBeCloseTo(Math.exp(-0.5) / Math.sqrt(2 * Math.PI), 12);
  });
});

describe('a molecule selected by the frame round it, with a bond of it taken out of the selection', () => {
  it('is written as both its parts', () => {
    const doc = new Doc(), ids: number[] = [];
    let frame = 0, cl = 0;
    doc.edit('new', () => {
      for (const [x, y, z] of [[0, 0, 6], [12, 7, 6], [24, 0, 17]]) ids.push(doc.addAtom(x, y, z).id);
      doc.addBond(ids[0], ids[1], 1);
      cl = doc.addBond(ids[1], ids[2], 1)!.id;
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 34, y2: 17, frame: { atoms: ids, captions: [], arrows: [], shapes: [], padX: 7, padY: 7 } } as never).id;
    });
    const sel: Selection = { atoms: new Set([ids[2]]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([frame]), leftOut: new Set([cl]) };
    const from = withoutLeftOut(doc, sel);
    expect(structuresLeft(doc, from, [new Set(ids)], sel.atoms).map((s) => [...s])).toEqual([ids.slice(0, 2), [ids[2]]]);
  });
});

describe('ChemDraw files: a ligand on a metal with a charge typed in its text', () => {
  // (the first N or P gives the metal its lone pair, κN or κP, and the ammonium N keeps the charge)
  const drawn = (label: string, charge: number, z: number, metal: string | number, metalFirst = false): Doc => {
    const doc = new Doc();
    doc.edit('new', () => {
      const add = { m: () => doc.addAtom(-20, 0, typeof metal === 'number' ? metal : 78, typeof metal === 'number' ? {} : { label: metal }).id, l: () => doc.addAtom(0, 0, z, { label, charge }).id };
      const m = metalFirst ? add.m() : 0, l = add.l();
      doc.addBond(metalFirst ? m : add.m(), l, 1);
    });
    return doc;
  };
  const atoms = (d: Doc) => toMolfile(d, d.atoms.keys()).molblock.split('\n').filter((l) => /^M {2}(?:V30 \d+ [A-Z]|CHG)/.test(l)).map((l) => l.replace(/ -?\d+\.\d+/g, '')).sort();
  const ligand = (d: Doc) => { const a = [...d.atoms.values()].find((x) => /N/.test(x.label ?? ''))!; return [a.label, a.charge]; };
  it.each([['H2NCH2CH2NH3+', 7, 78], ['Me2NCH2CH2NMe3+', 7, 46], ['Ph2PCH2CH2NMe3+', 15, 46]] as const)('%s has it on its last atom alone, and opens as it was', (label, z, metal) => {
    for (const charge of [0, 1]) {
      const doc = drawn(label, charge, z, metal), xml = writeCdxml(doc), outer = new DOMParser().parseFromString(xml, 'text/xml').querySelector('fragment > n[NodeType]')!;
      expect(outer.getAttribute('Charge')).toBe(null);
      expect([...outer.querySelectorAll('n[Charge]')].map((n) => [n.getAttribute('Element'), n.getAttribute('Charge')])).toEqual([['7', '1']]);
      const back = readCdxml(xml).doc;
      expect(ligand(back)).toEqual([label, 0]);
      expect(atoms(back)).toEqual(atoms(doc));
    }
  });
  it('opens as it was on a metal with a label of its own, whichever comes first in the file', () => {
    for (const first of [true, false]) expect(ligand(readCdxml(writeCdxml(drawn('H2NCH2CH2NH3+', 0, 7, 'PtCl3', first))).doc), `${first}`).toEqual(['H2NCH2CH2NH3+', 0]);
  });
  it('opens as it was beside a metal label with a charge of its own', () => {
    for (const first of [true, false]) for (const metal of ['PtCl3-', 'ZnCl3-', '[M]-', 'MLn-']) expect(ligand(readCdxml(writeCdxml(drawn('H2NCH2CH2NH3+', 0, 7, metal, first))).doc), `${metal} ${first}`).toEqual(['H2NCH2CH2NH3+', 0]);
  });
  it.each([['H2NCH2CH2NH3+', 7, 2], ['Me2NCH2CH2NMe3+', 7, 3], ['Ph2PCH2CH2NMe3+', 15, 3], ['Et2NCH2CH2NMe3+', 7, 3]] as const)('%s opens as it was where the line is said to meet its first atom by the place in the text', (label, z, i) => {
    const doc = drawn(label, 0, z, 78), a = [...doc.atoms.values()].find((x) => x.label === label)!, b = [...doc.bonds.values()][0];
    doc.edit('at', () => { doc.updateBond(b.id, b.a1 === a.id ? { beginAttach: i } : { endAttach: i }); });
    expect(headDonations(doc, a).size).toBe(1);
    expect(ligand(readCdxml(writeCdxml(doc)).doc)).toEqual([label, 0]);
    // (the N of its other end, not its own pair to give along that line)
    doc.edit('at', () => { doc.updateBond(b.id, b.a1 === a.id ? { beginAttach: label.lastIndexOf('N') } : { endAttach: label.lastIndexOf('N') }); });
    expect(headDonations(doc, a).size).toBe(0);
  });
  it('gives its first atom\'s pair only along a line to that atom', () => {
    // (ethanolamine, HOCH2CH2NH2, on Pt by its O, or by the N its ninth character is)
    const at = (i: number) => { const doc = drawn('HOCH2CH2NH2', 0, 8, 78), a = [...doc.atoms.values()].find((x) => x.label)!, b = [...doc.bonds.values()][0]; doc.edit('at', () => { doc.updateBond(b.id, b.a1 === a.id ? { beginAttach: i } : { endAttach: i }); }); return headDonations(doc, a).size; };
    expect([at(1), at(8)]).toEqual([1, 0]);
    const amide = drawn('NH2CH2CH2OH', 0, 7, 78), a = [...amide.atoms.values()].find((x) => x.label)!, b = [...amide.bonds.values()][0];
    amide.edit('at', () => { amide.updateBond(b.id, b.a1 === a.id ? { beginAttach: 9 } : { endAttach: 9 }); });
    expect(headDonations(amide, a).size).toBe(0);
  });
  it('has a metal at the N or O a label starts with on that atom where the label is joined by its other end', () => {
    // (2-aminoethyl, H2NCH2CH2 with its bond at the CH2, and 2-hydroxyethyl)
    for (const [label, i] of [['H2NCH2CH2', 2], ['HOCH2CH2', 1], ['H2NCH2', 2]] as const) for (const display of ['solid', 'dative'] as const) {
      const doc = drawn(label, 0, 6, 46), a = [...doc.atoms.values()].find((x) => x.label)!, b = [...doc.bonds.values()][0];
      doc.edit('at', () => { doc.updateBond(b.id, { ...(b.a1 === a.id ? { beginAttach: i } : { endAttach: i }), display }); doc.addBond(a.id, doc.addAtom(14, 8, 6).id, 1); });
      expect(headDonations(doc, a).size).toBe(0);
      const inner = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml').querySelector('n[NodeType="Fragment"] fragment')!, given = inner.querySelector('b[Order="dative"]')!;
      const from = [...inner.querySelectorAll('n')].find((n) => n.id === given.getAttribute('B'))!;
      expect([label, display, from.getAttribute('Element')]).toEqual([label, display, label[0] === 'H' && label[1] === 'O' ? '8' : '7']);
    }
  });
  it('is read in a moment on a label with very many lines', () => {
    const doc = new Doc();
    doc.edit('new', () => {
      const l = doc.addAtom(0, 0, 7, { label: 'H2NCH2CH2NH3+' }).id;
      for (let i = 0; i < 3000; i++) doc.addBond(l, doc.addAtom(20 * Math.cos(i), 20 * Math.sin(i), 78).id, 1);
    });
    const a = [...doc.atoms.values()][0], t = performance.now();
    expect(headDonations(doc, a).size).toBe(0);
    expect(performance.now() - t).toBeLessThan(1000); // budget: a few ms; every line with every other took seconds
  });
  it('opens as it was with only a contact at its charged end', () => {
    for (const display of ['hydrogen', 'ionic'] as const) {
      const doc = new Doc();
      doc.edit('new', () => {
        const l = doc.addAtom(0, 0, 7, { label: 'H2NCH2CH2NH3+' }).id;
        doc.addBond(l, doc.addAtom(60, 0, 8).id, 1, display, { beginAttach: 11 });
      });
      expect(ligand(readCdxml(writeCdxml(doc)).doc), display).toEqual(['H2NCH2CH2NH3+', 0]);
    }
  });
  it('stays on the atom at the metal where the file has it there', () => {
    // (the inner atom that joins the rest given the charge of the last one)
    const xml = writeCdxml(drawn('H2NCH2CH2NH3+', 0, 7, 78)), d = new DOMParser().parseFromString(xml, 'text/xml');
    const inner = [...d.querySelectorAll('n > fragment > n[Element="7"]')], from = inner.find((n) => n.getAttribute('Charge'))!, to = inner.find((n) => n !== from)!;
    from.removeAttribute('Charge'); to.setAttribute('Charge', '1');
    expect(ligand(readCdxml(new XMLSerializer().serializeToString(d)).doc)).toEqual(['H2NCH2CH2NH3', 1]);
  });
});

describe('the alt text of a picture of a polymer', () => {
  it('says "with" once', () => {
    const t = structureAltText('CCCC.C[C@H](O)C[C@H](C)O |&1:5,&2:8,Sg:n:1,2:n:ht|');
    expect(t).toBe('Chemical structure (SMILES): CCCC.C[C@H](O)C[C@H](C)O, with some stereocenters racemic or relative, including a polymer (each repeat unit written once)');
  });
});

describe('a cut pasted into another workbook where something else is to be said too', () => {
  it('says both', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb, flashes } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    // (a value under a merged cell, as a file can have)
    const a = wb.sheets[0], from = new Workbook(['Other']);
    for (const s of [a, from.sheets[0]]) s.wb.edit('t', () => { s.setInput(0, 0, '1'); s.merge(R(0, 0, 0, 1)); s.setCell(0, 1, { input: '9' }); });
    mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    await mode.copy(true);
    (mode as unknown as { clip: { sheet: unknown } }).clip.sheet = from.sheets[0];
    mode.view.select(R(5, 3), { r: 5, c: 3 });
    const before = flashes.length;
    await mode.paste(null);
    expect(flashes.slice(before).at(-1)).toMatch(/^Pasted here, and cleared from the other workbook\..*Some merged cells now cover other values/);
  });
  it('keeps the merged cells there when they are too many to paste', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const n = 5001, a = wb.sheets[0], from = new Workbook(['Other']), merges = Array.from({ length: n }, (_, r) => R(r, 0, r, 1));
    for (const s of [a, from.sheets[0]]) s.wb.edit('t', () => { s.setInput(0, 0, '1'); s.setMerges(merges); });
    mode.view.select(R(0, 0, n - 1, 1), { r: 0, c: 0 });
    await mode.copy(true);
    (mode as unknown as { clip: { sheet: unknown } }).clip.sheet = from.sheets[0];
    mode.view.select(R(0, 3), { r: 0, c: 3 });
    await mode.paste(null);
    expect(a.shownText(0, 3)).toBe('1');
    expect(a.merges.length).toBe(n);
    expect(from.sheets[0].shownText(0, 0)).toBe('');
    expect(from.sheets[0].merges.length).toBe(n);
  });
});
