// @vitest-environment jsdom
//
// Small faults left from earlier fixes: alt text changed in Word, slide numbers in lists, molecules that stand by in Animate
// Reaction, damaged stored settings, a dashboard's row height and Physical Constants. Every file and drawing is made here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import ts from 'typescript';
import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { emptyTable } from '../src/table';
import { Deck, firstSlideNumber } from '../src/deck/deck';
import { plainText } from '../src/richtext';
import * as rt from '../src/richtext';
import { contentsAlt } from '../src/accessibility';
import { newDashboard } from '../src/sheet/dashboard';
import { newPlate, putPlate } from '../src/design/plates';
import { defaultView, type CrystalSpec } from '../src/design/xray';
import { POINTS } from '../src/editor/arrange';
import { soundContents, soundStyle, soundTable } from '../src/io/clip-check';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { writeCdxml } from '../src/io/cdxml-write';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { densityCell, tempCell } from '../src/kb/compounds';
import { readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { rehearsalLines } from '../src/ui/present';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
let RDKit: Any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('alt text of a structure changed in Word', () => {
  const CDXML = '<?xml version="1.0"?><CDXML><page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="4" p="14 0"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const deps: DocxDeps = {
    async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; },
    async svgToPng() { return PNG; },
  };
  const ethane = (): Contents => {
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 0, 6); d.addBond(a.id, b.id, 1); d.updateAtom(a.id, { alt: 'Ethane, the feed' }); });
    return JSON.parse(JSON.stringify(d.contents())) as Contents;
  };
  const withDrawing = (more: object = {}): DocText => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), N = paraFromStyle(d.styles.Normal, {});
    return { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }]), paras: [N, N, N], objects: { 1: { kind: 'drawing', contents: ethane(), ...more } } };
  };
  /** The alt texts (the object's own, its structures') of the drawing after its description in the file is made `descr`. */
  const reopened = async (descr: string | null, more: object = {}): Promise<[string | undefined, string | undefined]> => {
    const files = unzipSync(await writeDocx(withDrawing(more), deps)), xml = strFromU8(files['word/document.xml']);
    const now = descr === null ? xml : xml.replace(/ descr="[^"]*"/g, descr && ` descr="${descr}"`);
    if (descr !== null) expect(now).not.toBe(xml);
    const { doc } = await readDocx(zipSync({ ...files, 'word/document.xml': strToU8(now) }));
    const o = Object.values(doc.objects)[0];
    if (o?.kind !== 'drawing') throw new Error('no drawing');
    return [o.alt, contentsAlt(o.contents)];
  };
  it('is what Word has: taken off, or another text', async () => {
    expect(await reopened('')).toEqual([undefined, undefined]);
    expect(await reopened('Ethane from the cracker')).toEqual(['Ethane from the cracker', undefined]);
  });
  it('is the structure\'s own while Word has what was written', async () => {
    expect(await reopened(null)).toEqual([undefined, 'Ethane, the feed']);
    // (a program that writes the spaces of a text its own way changed nothing)
    expect(await reopened('Ethane,  the feed ')).toEqual([undefined, 'Ethane, the feed']);
    // (the drawing's alt text in the document, where it has one beside its structure's)
    expect(await reopened(null, { alt: 'Figure of ethane' })).toEqual(['Figure of ethane', 'Ethane, the feed']);
  });
  it('is each one\'s own for two ChemDraw objects of one structure', async () => {
    // (alike in all but the second one's alt text in the document, so both objects hold the same bytes)
    const d = withDrawing(), n = runStyleOf(d.styles.Normal);
    const two: DocText = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: ' and ' }, objectRun(2, n)]), paras: d.paras.slice(0, 2), objects: { 1: { kind: 'drawing', contents: ethane(), alt: 'Figure 1' }, 2: { kind: 'drawing', contents: ethane() } } };
    const asObjects = { ...deps, chemdrawObjects: true, cdx: () => cdxmlToCdx(CDXML) } as Any;
    const files = unzipSync(await writeDocx(two, asObjects)), xml = strFromU8(files['word/document.xml']);
    expect(xml.match(/<o:OLEObject /g)).toHaveLength(2);
    const alts = async (now: string) => Object.values((await readDocx(zipSync({ ...files, 'word/document.xml': strToU8(now) }))).doc.objects).map((o) => (o.kind === 'drawing' ? [o.alt, contentsAlt(o.contents)] : o.kind));
    expect(await alts(xml)).toEqual([['Figure 1', 'Ethane, the feed'], [undefined, 'Ethane, the feed']]);
    expect(await alts(xml.replace('alt="Ethane, the feed"', ''))).toEqual([['Figure 1', 'Ethane, the feed'], [undefined, undefined]]);
  });
});

describe('slide numbers in a deck whose first slide is not 1', () => {
  const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const body = (start: string): string => { const at = mainText.indexOf(start); expect(at, start).toBeGreaterThan(-1); return mainText.slice(at, mainText.indexOf('\n}\n', at) + 3); };
  const run = <T,>(src: string, name: string, deps: Record<string, unknown>): T =>
    new Function(...Object.keys(deps), `${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return ${name};`)(...Object.values(deps)) as T;
  const deck = (first?: number): Deck => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    if (first !== undefined) d.setSettings({ ...d.settings, firstNumber: first });
    return d;
  };
  it('are the ones the slides show, in the lists of links and custom shows', async () => {
    for (const [d, a, b] of [[deck(5), 5, 6], [deck(0), 0, 1], [deck(), 1, 2]] as const) {
      const slideTitle = () => '';
      const places = run<() => Any>(body('function slidePlaces()'), 'slidePlaces', { deckNow: () => d, ws: { active: { mode: 'slides' } }, slideTitle, firstSlideNumber, SHOW_JUMPS: {} });
      expect(places().places.slice(0, 2).map((p: Any) => p.label)).toEqual([`${a}. Slide ${a}`, `${b}. Slide ${b}`]);
      let names: Any[] = [];
      const shows = run<() => Promise<void>>(body('async function customShowsCmd()'), 'customShowsCmd', { deckNow: () => d, ws: { active: { mode: 'slides' } }, finishTyping: () => undefined, plainText, firstSlideNumber, editCustomShows: async (_: unknown, n: Any[]) => { names = n; return null; } });
      await shows();
      expect(names.map((n) => n.name)).toEqual([`${a}. Slide ${a}`, `${b}. Slide ${b}`]);
    }
  });
  it('are the ones the slides show, in Keep Timings', () => {
    expect(rehearsalLines(new Map([[0, 9.6], [1, 75]]), new Map(), 2, 5).map((l) => l[0])).toEqual(['Slide 5', 'Slide 6']);
    expect(rehearsalLines(new Map([[0, 9.6]]), new Map(), 2).map((l) => l[0])).toEqual(['Slide 1']);
  });
});

const Z: Record<string, number> = { C: 6, O: 8, N: 7, Cl: 17 };
/** Which molecule of `to` each molecule of `from` goes to in Animate Reaction, each list drawn left to right in its order. */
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

// (no source needed: drawn input; which molecule is which is told by the text it is drawn from)
describe('molecules that stand by in Animate Reaction', () => {
  it('that differ only in where a double bond sits are each paired with their own', () => {
    // (hexa-1,3-diene and hexa-1,4-diene, each where the other stood)
    const [x, y] = ['C=CC=CCC', 'C=CCC=CC'];
    expect(goes(['CC(=O)Cl', 'CO', x, y], ['CC(=O)OC', 'Cl', y, x]).slice(2)).toEqual([[3], [2]]);
    expect(goes(['CC=O', 'OCCO', x, y], ['CC1OCCO1', 'O', y, x]).slice(2)).toEqual([[3], [2]]);
  });
  it('keep their order where only a benzene ring is drawn the other way', () => {
    const [p, q] = ['CC1=CC=CC=C1C', 'CC1=C(C)C=CC=C1'];
    expect(goes(['CC(=O)Cl', 'CO', p, q], ['CC(=O)OC', 'Cl', q, p]).slice(2)).toEqual([[2], [3]]);
  });
});

describe('damaged settings stored in a file', () => {
  it('of arrows, a crystal and a table\'s lines are put right or refused', () => {
    expect(soundStyle({ arrowWidth: 1e-9, arrowHeadLength: 1e-9, arrowHeadWidth: 1e-9 }, { ...ACS_1996 } as Any)).toEqual({ arrowWidth: 0.1, arrowHeadLength: 0.5, arrowHeadWidth: 0.25 });
    expect(soundStyle({ arrowWidth: 1.5 }, { ...ACS_1996 } as Any)).toEqual({ arrowWidth: 1.5 });
    const atom = { label: 'C1', el: 'C', xyz: [0, 0, 0], u: [0.02, 0.02, 0.02, 0, 0, 0], mol: 0 };
    const spec = (view: object): CrystalSpec => ({ name: 'test', atoms: [atom], bonds: [], view: { ...defaultView([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as never), ...view } } as never);
    const back = (view: object): Any => {
      const d = new Doc();
      d.edit('Draw', () => { putPlate(d, POINTS, { ...newPlate('crystal', 14.4), crystal: spec({}) }, { x: 100, y: 100 }); });
      const c = JSON.parse(JSON.stringify(d.contents()));
      Object.assign(c.shapes.find((s: Any) => s.plate).plate.crystal.view, view);
      return (soundContents(c) as Any).shapes.find((s: Any) => s.plate).plate.crystal.view;
    };
    expect(back({ fade: 100, labelSize: 5000 })).toMatchObject({ fade: 1, labelSize: 30 });
    expect(back({ fade: -2, labelSize: 0 })).toMatchObject({ fade: 0, labelSize: 4 });
    // (and from a ChemDraw XML file)
    const d = new Doc();
    d.edit('Draw', () => { putPlate(d, POINTS, { ...newPlate('crystal', 14.4), crystal: spec({ fade: 100, labelSize: 5000 }) }, { x: 100, y: 100 }); });
    d.style = { ...d.style, arrowWidth: 1e-9 };
    const read = readCdxml(writeCdxml(d)).doc;
    expect([...read.shapes.values()][0].plate?.crystal?.view).toMatchObject({ fade: 1, labelSize: 30 });
    expect(read.style.arrowWidth).toBe(0.1);
    expect(back({ fade: 0.4, labelSize: 9 })).toMatchObject({ fade: 0.4, labelSize: 9 });
    const table = (style: string): unknown => { const t = JSON.parse(JSON.stringify(emptyTable(2, 2, 10))); t.rows[0][0].borders = { top: { style, w: 1, color: '#000000' } }; return t; };
    expect(['none', 'single', 'double', 'dotted', 'dashed', 'wiggly', 'constructor'].map((s) => soundTable(table(s)))).toEqual([true, true, true, true, true, false, false]);
  });
});

describe('a dashboard\'s Row height box', () => {
  it('takes a height below the least as the least', () => {
    stubBrowser();
    const r = rig(['Board']), s = r.wb.sheets[0];
    r.wb.edit('dash', () => s.setDashboard({ ...newDashboard(), tiles: [] }));
    r.mode.view.goSheet(0);
    settleFrames();
    const type = (v: string): number | undefined => {
      const row = [...document.querySelectorAll<HTMLElement>('*')].filter((e) => !e.children.length && e.textContent === 'Row height').map((e) => e.closest('label, .cp-row, div')!)[0];
      const box = row.querySelector<HTMLInputElement>('input') ?? row.parentElement!.querySelector<HTMLInputElement>('input')!;
      box.value = v;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      return s.dashboard?.rowH;
    };
    expect(['-5', '3', '45', '9000'].map(type)).toEqual([20, 20, 45, 2000]);
  });
});

// (no source needed: made-up texts in the wording of compound records; each number only has to come back as typed)
describe('Physical Constants', () => {
  const mp = (t: string) => tempCell(t)?.value, bp = (t: string) => tempCell(t, 'bp')?.value;
  it('takes the melting point after a temperature of sublimation, and no month for a decomposition', () => {
    expect(mp('100 °C (sublimes); melts at 200 °C')).toBe(200);
    expect(mp('100 °C (sublimes)')).toBe(100);
    expect(mp('100 °C, melts at 200 °C')).toBe(100);
    expect(readMeltingPoint(['100 °C (Dec. 1992)'])).toEqual({ c: 100 });
    expect(mp('100 °C (subl.); 200 °C')).toBe(200);
    for (const t of ['Dec 1992', 'Dec., 1992', 'Dec.1992']) expect(readMeltingPoint([`100 °C (${t})`]), t).toEqual({ c: 100 });
    for (const t of ['100 °C (dec.)', 'dec. 1200 °C']) expect(readMeltingPoint([t])?.how, t).toBe('decomposes');
  });
  it('reads a density past the water it is compared with', () => {
    expect(densityCell('(H₂O at 4 °C = 1): 1.2')?.value).toBe(1.2);
    expect(densityCell('1.2 (H₂O at 4 °C = 1)')?.value).toBe(1.2);
  });
  it('estimates a boiling point unless the compound is said to decompose, explode or sublime', () => {
    const est = bp('100 °C at 10 mm Hg');
    expect(est).toBeTruthy();
    for (const t of ['no sublimation', 'does not decompose', 'without noticeable decomposition', 'does not  decompose']) {
      expect([t, bp(`100 °C at 10 mm Hg, ${t}`)]).toEqual([t, est]);
      expect(readBoilingPoint([`100 °C at 10 mm Hg, ${t}`])?.c, t).toBeGreaterThan(150);
    }
    for (const t of ['decomposes', 'no odor, decomposes', 'does not explode but decomposes', 'sublimes', 'cannot be distilled without decomposition', 'not distillable without decomposition', 'does not boil without decomposition', 'does not boil before decomposing', 'if not cooled it decomposes', 'no data on decomposition', 'does not boil without subliming']) expect([t, bp(`100 °C at 10 mm Hg, ${t}`)]).toEqual([t, null]);
    expect(bp('243.5 °C, decomp. (760 mm Hg); 173.5 °C at 100 mm Hg')).toBe(243.5);
  });
});
