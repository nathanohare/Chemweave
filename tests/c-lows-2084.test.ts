// @vitest-environment jsdom
//
// Animate Reaction with molecules that stand by, Page Layout while a cell's rule refuses the typing, and more of what
// files saved here keep checked when they are opened (coordinators #2084, #2069). One describe per Fixed line of
// changes/c-lows-2084.md, in order. Every drawing is made here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Contents } from '../src/model';
import { newDashboard, freeSpot, type Dashboard } from '../src/sheet/dashboard';
import { newValidation } from '../src/sheet/validation';
import { cardWidth, tileGap } from '../src/sheet/tile-sizes';
import { tileBox } from '../src/io/xlsx-dashboard';
import { ACS_1996 } from '../src/style';
import { emptyTable } from '../src/table';
import { Deck } from '../src/deck/deck';
import { newPlate, putPlate } from '../src/design/plates';
import { defaultView, type CrystalSpec } from '../src/design/xray';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { POINTS } from '../src/editor/arrange';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { soundContents, soundDashboard, soundStyle, soundTable } from '../src/io/clip-check';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { rig, stubBrowser } from './review-batch12-harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
let RDKit: Any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const Z: Record<string, number> = { C: 6, O: 8, N: 7, Cl: 17, S: 16 };
/**
 * Which molecule of `to` each atom of each molecule of `from` goes to in Animate Reaction (its numbers in the list, one for
 * each place). Each list is drawn left to right in its order: a molecule and its place, or its place alone where it isn't the next.
 */
function goes(from: string[], to: string[]): number[][] {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    const draw = (smiles: string[], x0: number) => smiles.map((s, n) => {
      const mol = RDKit.get_mol(s), lines = mol.get_molblock().split('\n');
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), ids: number[] = [];
      for (let i = 0; i < na; i++) ids.push(doc.addAtom(x0 + n * 120 + parseFloat(lines[4 + i].slice(0, 10)) * 9.6, parseFloat(lines[4 + i].slice(10, 20)) * 9.6, Z[lines[4 + i].slice(31, 34).trim()]).id);
      for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2); }
      return ids;
    });
    let a: number[][] = [], b: number[][] = [];
    doc.edit('Draw', () => { a = draw(from, 0); b = draw(to, 1000); });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const map = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap;
    return a.map((ids) => [...new Set(ids.map((id) => b.findIndex((m) => m.includes(Number(map.get(String(id)))))))]);
  });
}

// (no source needed: drawn input; the C=O oxygen leaves as water, Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 11)
describe('a molecule that stands by while an acetal or ester is made', () => {
  const DIOXOLE = 'CC1OC=CO1', PRODUCT = 'CC1OCCO1';
  it('is itself still, with an excess of the diol or aldehyde drawn too', () => {
    // (the excess diol, drawn on both sides, and one drawn twice before and once after)
    expect(goes(['CC=O', 'OCCO', 'OCCO', DIOXOLE], [PRODUCT, 'O', DIOXOLE, 'OCCO'])[3]).toEqual([2]);
    expect(goes(['OCCO', DIOXOLE, 'CC=O', 'CC=O'], [DIOXOLE, 'CC=O', PRODUCT, 'O'])[1]).toEqual([0]);
  });
  it('is not swapped with one that has the same atoms and another bond order', () => {
    // (cyclohexane and cyclohexene, each where the other stood)
    const got = goes(['CC=O', 'OCCO', 'C1CCCCC1', 'C1=CCCCC1'], [PRODUCT, 'O', 'C1=CCCCC1', 'C1CCCCC1']);
    expect(got.slice(2)).toEqual([[3], [2]]);
    const ester = goes(['CC(=O)Cl', 'CO', 'C1CCCCC1', 'C1=CCCCC1'], ['CC(=O)OC', 'Cl', 'C1=CCCCC1', 'C1CCCCC1']);
    expect(ester.slice(2)).toEqual([[3], [2]]);
  });
  it('keeps its place among several alike', () => {
    expect(goes(['CC=O', 'OCCO', 'CCO', 'CCO'], [PRODUCT, 'O', 'CCO', 'CCO']).slice(2)).toEqual([[2], [3]]);
    // (two of a solvent, between the reactants and products or beside them, in every order of the drawing after the arrow;
    // no source needed: the solvent is one of the molecules given, looked up in the list by its own text)
    const orders = (l: string[]): string[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => (l.indexOf(x) < i ? [] : orders([...l.slice(0, i), ...l.slice(i + 1)]).map((o) => [x, ...o]))));
    for (const to of orders(['CC(=O)OCc1ccccc1', 'Cl', 'C1CCOC1', 'C1CCOC1'])) for (const from of [['CC(=O)Cl', 'OCc1ccccc1', 'C1CCOC1', 'C1CCOC1'], ['C1CCOC1', 'CC(=O)Cl', 'C1CCOC1', 'OCc1ccccc1']]) {
      const got = goes(from, to), mine = from.flatMap((s, i) => (s === 'C1CCOC1' ? [got[i]] : []));
      expect(mine, `${from} ${to}`).toEqual(to.flatMap((s, i) => (s === 'C1CCOC1' ? [[i]] : [])));
    }
  });
  it('is itself still beside a group that leaves with its atoms', () => {
    // (acetaldehyde beside the ethanol that leaves, cyclohexanone beside a phenol, and water beside the water made)
    expect(goes(['CC(=O)OCC', 'CN', 'CC=O'], ['CNC(C)=O', 'CC=O', 'CCO'])).toEqual([[0, 2], [0], [1]]);
    expect(goes(['CC(=O)Oc1ccccc1', 'CN', 'O=C1CCCCC1'], ['CNC(C)=O', 'O=C1CCCCC1', 'Oc1ccccc1'])).toEqual([[0, 2], [0], [1]]);
    expect(goes(['CC(C)=O', 'OCCO', 'O'], ['CC1(C)OCCO1', 'O'])[2]).toEqual([1]);
  });
  it('is not taken for the alcohol of an acetal', () => {
    const got = goes(['CC=O', 'CC=O', 'CCO', 'CCO'], ['CC=O', 'CCOC(C)OCC', 'O']);
    expect(got.slice(2)).toEqual([[1], [1]]);
  });
  it('may be the product, drawn there before', () => {
    const got = goes(['CC(=O)Cl', 'CN', 'CC(=O)NC'], ['CC(=O)NC', 'CC(=O)NC', 'Cl']);
    expect(got[0]).toContain(2);
  });
  it('is found among very many', () => {
    const many = Array.from({ length: 30 }, () => 'c1ccccc1');
    const got = goes(['CC(=O)Cl', 'OCc1ccccc1', ...many], ['CC(=O)OCc1ccccc1', 'Cl', ...many]);
    expect(got.slice(0, 2)).toEqual([[0, 1], [0]]);
    expect(got.slice(2)).toEqual(many.map((_, i) => [i + 2]));
  });
});

describe('an ester that stands by while another is made', () => {
  // (no source needed: drawn input; the acid chloride is the one used up, as it isn't drawn after the arrow)
  it('keeps its acyl group, however near the product it is drawn', () => {
    for (const from of [['CC(=O)Cl', 'OCc1ccccc1', 'CC(=O)OC=C'], ['CC(=O)Cl', 'CC(=O)OC=C', 'OCc1ccccc1'], ['CC(=O)OC=C', 'CC(=O)Cl', 'OCc1ccccc1']])
      for (const to of [['CC(=O)OCc1ccccc1', 'CC(=O)OC=C'], ['CC(=O)OC=C', 'CC(=O)OCc1ccccc1']]) {
        const got = goes(from, to), by = to.indexOf('CC(=O)OC=C');
        expect(got[from.indexOf('CC(=O)OC=C')], `${from} ${to}`).toEqual([by]);
        expect(got[from.indexOf('CC(=O)Cl')], `${from} ${to}`).toContain(1 - by);
      }
  });
  it('still gives it where nothing else can', () => {
    expect(goes(['CC(=O)OC=C', 'OCc1ccccc1'], ['CC(=O)OCc1ccccc1', 'CC(=O)OC=C'])[0]).toContain(0);
  });
});

/** What a browser does with a dialog, which jsdom leaves out. */
const DIALOG = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
DIALOG.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
DIALOG.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
DIALOG.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('Page Layout while a cell\'s rule refuses the typing', () => {
  it('says nothing about frozen panes, as the view stays', () => {
    stubBrowser();
    const { mode, wb, priv, flashes } = rig(['Sheet1'], {}), s = wb.sheet;
    wb.edit('data', () => { s.setInput(2, 0, '1'); s.setFrozen(1, 0); s.setValidations([newValidation([{ r1: 0, c1: 0, r2: 0, c2: 0 }], { kind: 'whole', op: 'between', value1: '1', value2: '5' } as never)]); });
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    mode.view.editCell('7');
    priv.views.layout('pageLayout');
    expect(s.viewOpts?.layout ?? 'normal').toBe('normal');
    expect(mode.view.editing).toBeTruthy();
    expect(flashes.filter((m) => /Frozen panes/.test(m))).toEqual([]);
    mode.view.cancelEdit?.();
  });
});

describe('a stored table\'s cell margins and borders', () => {
  const table = (cell: object) => { const t = emptyTable(1, 1, 10) as Any; Object.assign(t.rows[0][0], cell); return t; };
  it('have to be numbers, texts and sides', () => {
    const line = { style: 'single', w: 0.5, color: '#000000' };
    expect(soundTable(table({ pad: { top: 2 }, borders: { top: { ...line, word: 'thick' }, left: line } }))).toBe(true);
    for (const bad of [{ pad: { top: 'tall' } }, { pad: 5 }, { borders: { top: { ...line, w: 'thick' } } }, { borders: { left: { ...line, color: 7 } } }, { borders: { right: 'none' } }]) expect(soundTable(table(bad)), JSON.stringify(bad)).toBe(false);
  });
});

/** Two carbons and a hydrogen as a crystal structure's data (made up). */
const crystal = (): CrystalSpec => ({ name: 'Example', atoms: [['C1', 'C', 0], ['C2', 'C', 1.5], ['H1', 'H', 2.5]].map(([label, el, x]) => ({ label, el, xyz: [x, 0, 0], u: [0.04, 0.04, 0.04, 0, 0, 0], mol: 0 })) as Any, bonds: [[0, 1], [1, 2]], view: defaultView() });
const SPOIL: ((c: Any) => void)[] = [(c) => { c.atoms = [null]; }, (c) => { delete c.atoms[1].xyz; }, (c) => { c.atoms[0].u = [1]; }, (c) => { c.bonds.push([0, 9]); }, (c) => { c.bonds.push([0.5, 1]); }, (c) => { delete c.view; }, (c) => { c.view.rotation = [1, 0, 0]; }, (c) => { c.view.labelSides = { C1: 'up' }; }, (c) => { delete c.view.hiddenParts; }];

describe('a crystal structure stored with damaged data', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const deps: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', box: b } : null; }, async svgToPng() { return PNG; } };
  const figure = (d: Doc) => d.edit('Draw', () => { putPlate(d, POINTS, { ...newPlate('crystal', 14.4), crystal: crystal() }, { x: 100, y: 100 }); d.addCaption({ x: 400, y: 300, runs: [{ text: 'After it' }], justify: 'left' } as Any); });
  it('comes in as its picture, with the rest of its slide', async () => {
    const deck = Deck.design(new Doc(), { w: 720, h: 405 }), slide = deck.docOf(0);
    figure(slide);
    const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, deps));
    const reopened = (edit: (c: Any) => void): { contents: Contents; warnings: string[] } => {
      const now = { ...files };
      let met = 0;
      for (const k of Object.keys(now)) {
        if (!/^ppt\/tags\/tag\d+\.xml$/.test(k)) continue;
        const xml = new DOMParser().parseFromString(strFromU8(now[k]), 'application/xml');
        for (const t of Array.from(xml.documentElement.children)) {
          const tag = /"crystal"/.test(t.getAttribute('val') ?? '') ? JSON.parse(t.getAttribute('val')!) : null;
          if (!tag?.crystal) continue;
          edit(tag.crystal);
          t.setAttribute('val', JSON.stringify(tag));
          met++;
        }
        now[k] = strToU8(new XMLSerializer().serializeToString(xml));
      }
      expect(met).toBe(1);
      const got = readPptx(zipSync(now));
      return { contents: got.slides[0].contents, warnings: got.warnings };
    };
    const whole = reopened(() => {});
    expect(whole.contents.shapes.find((s) => s.kind === 'picture')!.plate?.crystal?.atoms).toHaveLength(3);
    for (const [i, f] of SPOIL.entries()) {
      const { contents, warnings } = reopened(f), pic = contents.shapes.find((s) => s.kind === 'picture');
      expect([!!pic, pic?.plate, contents.captions.length], String(i)).toEqual([true, undefined, 1]);
      expect(warnings.filter((w) => /could not be read/.test(w)), String(i)).toEqual([]);
    }
  });
  it('comes in as its picture from a ChemDraw XML file too, and isn\'t pasted', () => {
    const doc = new Doc();
    figure(doc);
    const plain = JSON.parse(JSON.stringify(doc.contents())), file = writeCdxml(doc);
    expect([...readCdxml(file).doc.shapes.values()][0].plate?.crystal?.atoms).toHaveLength(3);
    expect(soundContents(plain)).not.toBeNull();
    for (const [i, f] of SPOIL.entries()) {
      const bad = JSON.parse(JSON.stringify(plain)), xml = new DOMParser().parseFromString(file, 'application/xml');
      f(bad.shapes.find((s: Any) => s.plate).plate.crystal);
      expect(soundContents(bad), String(i)).toBeNull();
      const tags = Array.from(xml.getElementsByTagName('objecttag')).filter((t) => /"crystal":\{/.test(t.getAttribute('Value') ?? ''));
      expect(tags).toHaveLength(1);
      tags[0].setAttribute('Value', JSON.stringify(bad.shapes.find((s: Any) => s.plate).plate));
      const back = readCdxml(new XMLSerializer().serializeToString(xml)).doc, pic = [...back.shapes.values()].find((x) => x.kind === 'picture');
      expect([!!pic, pic?.plate, back.captions.size], String(i)).toEqual([true, undefined, 1]);
    }
  });
});

describe('a stored dashboard\'s sizes', () => {
  const board = (more: object, tile: object = {}): unknown => ({ ...newDashboard(), tiles: [{ id: 1, kind: 'text', x: 0, y: 0, w: 4, h: 2, text: 'Notes', ...tile }], ...more });
  it('can\'t be so large that nothing shows', () => {
    expect(soundDashboard(board({}))).toBe(true);
    // (the most the Dashboard panel lets anyone set: 24 columns)
    expect(soundDashboard(board({ cols: 24, rowH: 5000, gap: 900 }, { y: 400, h: 90 }))).toBe(true);
    for (const [more, tile] of [[{ cols: 1e9 }, {}], [{}, { x: -5 }], [{}, { w: 1e9 }], [{}, { x: 1e9 }], [{}, { y: 1e9 }], [{}, { h: 1e9 }]]) expect(soundDashboard(board(more, tile)), JSON.stringify([more, tile])).toBe(false);
  });
  it('of rows and gaps too high for the page are shown at the most there is, and kept', () => {
    // (a row height typed by hand has no refusal: it opens again)
    expect([tileGap(1e9), tileGap(12), cardWidth(1e9)]).toEqual([500, 12, 800]);
    // (as Excel shows it: rows as high as here, and tiles with a width whatever the gap)
    for (const more of [{ rowH: 1e7 }, { gap: 900, cols: 24 }, { cols: 100, gap: 500 }]) {
      const d = board(more) as Dashboard, box = tileBox(d, d.tiles[0]);
      expect(box.w).toBeGreaterThan(20);
      expect(box.h).toBeLessThan(5000);
    }
    const wide = board({ cols: 100 }, { w: 100 }) as Dashboard;
    expect(freeSpot(wide, 4, 2)).toEqual({ x: 0, y: 2 });
  });
});

describe('a structure stored in an energy diagram', () => {
  // (energies made up)
  const drawing = () => {
    const doc = new Doc(), drawn = { atoms: [{ id: 1, x: 0, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }, { id: 2, x: 14, y: 0, z: 8, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [{ id: 3, a1: 1, a2: 2, order: 1, display: 'solid', dpos: 'auto' }], captions: [{ id: 4, x: 0, y: 20, runs: [{ text: 'A' }], justify: 'left' }], arrows: [], shapes: [] };
    const data = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn }, { label: 'TS', g: 12 }, { label: 'P', g: -5 }] }] } as unknown as EnergyData;
    doc.edit('Energy', () => { putEnergy(doc, plainMeasure(doc), data, { x: 80, y: 80 }); });
    return doc;
  };
  const pasted = (edit: (drawn: Any) => void) => {
    const raw = JSON.parse(JSON.stringify(drawing().contents()));
    edit(raw.shapes.find((s: Any) => s.energy).energy.paths[0].points[0].drawn);
    return soundContents(raw);
  };
  /** The energies of the diagram opened from a ChemDraw XML file. */
  const opened = (edit: (drawn: Any) => void) => {
    const xml = new DOMParser().parseFromString(writeCdxml(drawing()), 'application/xml');
    const tags = Array.from(xml.getElementsByTagName('objecttag')).filter((t) => /drawn/.test(t.getAttribute('Value') ?? ''));
    expect(tags).toHaveLength(1);
    let v = JSON.parse(tags[0].getAttribute('Value')!);
    const twice = typeof v === 'string';
    if (twice) v = JSON.parse(v);
    edit((v.energy ?? v.s?.energy).paths[0].points[0].drawn);
    tags[0].setAttribute('Value', JSON.stringify(twice ? JSON.stringify(v) : v));
    return [...readCdxml(new XMLSerializer().serializeToString(xml)).doc.shapes.values()].find((s) => s.energy)?.energy;
  };
  it('is checked as a drawing is', () => {
    expect(pasted(() => {})).not.toBeNull();
    expect(opened(() => {})?.paths[0].points[0].drawn?.atoms).toHaveLength(2);
    for (const f of [(d) => { d.atoms[0].x = 'left'; }, (d) => { d.captions[0].runs = 'words'; }, (d) => { d.captions[0].runs = [{ text: 5 }]; }, (d) => { delete d.bonds[0].a2; }, (d) => { d.shapes = [{ id: 9, kind: 'bracket', x1: 0, y1: 0, x2: 5, y2: 5, repeat: 3 }]; }] as ((d: Any) => void)[]) expect([pasted(f), opened(f)], String(f)).toEqual([null, undefined]);
  });
});

describe('a stored drawing style\'s own settings', () => {
  it('are left out where they can\'t be used, and the rest is kept', () => {
    const good = { arrowTextSize: 8, arrowTextFont: 'Arial', resultsTextSize: 7, arrowHeadLength: 5, labelFace: 96, scheme: { textGap: 4, fit: true } };
    expect(soundStyle({ ...good }, { ...ACS_1996 } as Any)).toEqual(good);
    for (const bad of [{ arrowTextSize: 0 }, { arrowTextSize: 1e-9 }, { arrowTextSize: 'big' }, { resultsTextSize: -3 }, { arrowTextFont: 5 }, { arrowHeadLength: 'long' }, { scheme: 'wide' }, { arrowTextSizeRatio: 50 }, { labelFace: '1' }, { mapLook: 'purple' }, { mapBox: 'x' }]) expect(soundStyle({ bondLength: 14.4, ...bad }, { ...ACS_1996 } as Any), JSON.stringify(bad)).toEqual({ bondLength: 14.4 });
    // (one this version doesn't know is kept, as before)
    expect(soundStyle({ later: 5 }, { ...ACS_1996 } as Any)).toEqual({ later: 5 });
  });
});
