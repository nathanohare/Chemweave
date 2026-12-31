// @vitest-environment jsdom
//
// Boxes round reagents in a Smart Scheme that follows a species moved by hand, names over and under a box, the groups of an energy
// diagram's values, 1-D NMR titles, a Zotero "et al.", and an X-ray structure under a compound left in the Trash.
// no source needed: no chemistry values, the structures (ethane) are drawn for their shape alone and the names are made up

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { shapesRound, textBeside } from '../src/chem/scheme-shapes';
import { arrangeSmart, cleanUpCycle, makeSmart, refitSmart } from '../src/chem/smart-scheme';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { groupSelection } from '../src/editor/groups';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { TEMPLATES } from '../src/chem/templates';
import { refFromCsl } from '../src/document/live-cites';
import { parseReferenceText, shortLabel } from '../src/document/references';
import { twoD } from '../src/si/spectrum-2d';
import { typeFromText } from '../src/si/si-import-spectra';
import { browserParts, failing } from './c-si-helpers';
import { openProject } from './review-batch06-helpers';

beforeAll(browserParts);

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };

describe('a box round a reagent of a Smart Scheme', () => {
  /** Steps between ethanes in a line or a cycle, one with a boxed reagent over its arrow and a name in the box. */
  const scheme = (n: number, layout: 'line' | 'cycle', pad = 0) => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0, first: number[] = [], over = 0, box = 0, name = 0;
    doc.edit('make', () => {
      first = Array.from({ length: n }, (_, i) => ethane(doc, i * 140));
      over = ethane(doc, 70, -18);
      const arrows = first.slice(1).map((to, i) => doc.addArrow({ ...LINE, tail: { x: i * 140 + 25, y: 0 }, head: { x: i * 140 + 115, y: 0 }, step: { reactants: ['a' + first[i]], products: ['a' + to], above: i ? [] : ['a' + over], below: [], manual: true } } as Omit<Arrow, 'id'>).id);
      id = makeSmart(doc, m, { atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set(), arrows: new Set(arrows), shapes: new Set() }, { layout: 'line' })!;
    });
    if (layout === 'cycle' || pad) doc.edit('cycle', () => arrangeSmart(doc, m, id, { layout }));
    const at = doc.atoms.get(over)!;
    doc.edit('box', () => {
      box = doc.addShape({ kind: 'rect', x1: at.x - 6 - pad, y1: at.y - 10 - pad, x2: at.x + 20.4 + pad, y2: at.y + 4 + pad }).id;
      name = doc.addCaption({ x: at.x - 5, y: at.y - 4, runs: [{ text: 'x', size: 5 }], justify: 'left' }).id;
    });
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    const place = () => { const a = doc.atoms.get(over)!, s = doc.shapes.get(box)!, c = doc.captions.get(name)!; return [s.x1 - a.x, s.y1 - a.y, c.x - a.x, c.y - a.y].map((v) => Math.round(v * 100) / 100); };
    const drag = (k: number, dx: number, dy: number) => doc.edit('drag', () => { const a = first[k]; for (const i of doc.fragmentOf(a)) { const p = doc.atoms.get(i)!; doc.updateAtom(i, { x: p.x + dx, y: p.y + dy }); } });
    return { doc, m, id, over, place, drag };
  };
  it.each([[2, 'line', 0], [2, 'line', 4], [2, 'line', 6], [4, 'cycle', 0]] as const)('goes with it when a species is dragged (%i species, %s, %i pt more round it)', (n, layout, pad) => {
    const { doc, over, place, drag } = scheme(n, layout, pad), was = place(), x = { ...doc.atoms.get(over)! };
    drag(1, 40, 60);
    const now = doc.atoms.get(over)!;
    expect(Math.hypot(now.x - x.x, now.y - x.y)).toBeGreaterThan(5);
    expect(place()).toEqual(was);
    doc.undo();
    expect(place()).toEqual(was);
  });
  it('goes with it in Clean Up Cycle', () => {
    const { doc, m, id, place, drag } = scheme(4, 'cycle'), was = place();
    drag(1, 30, 25);
    doc.edit('clean', () => cleanUpCycle(doc, m, id));
    expect(place()).toEqual(was);
  });
});

it('a short name over or under a box belongs to the box, and one off to a side or under another structure does not', () => {
  const beside = (x: number, y: number, text = 'our favorite') => {
    const doc = new Doc(), m = plainMeasure(doc);
    let name = 0;
    doc.edit('make', () => {
      ethane(doc, 0); ethane(doc, 200, 40);
      doc.addShape({ kind: 'rect', x1: -30, y1: -30, x2: 30, y2: 30 });
      name = doc.addCaption({ x, y, runs: [{ text, size: 8 }], justify: 'center' }).id;
    });
    const items = schemeItems(doc, m);
    return [...textBeside(doc, items, shapesRound(doc, items)).values()].flat().includes(name);
  };
  // (nor a heading over all of it)
  expect(beside(0, -34, 'Example of a much longer heading over it')).toBe(false);
  expect([beside(0, 42), beside(0, -34), beside(0, 90), beside(200, 52)]).toEqual([true, true, false, false]);
});

describe('a grouped value of an energy diagram', () => {
  const data = (g: number[]): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180, paths: [{ name: '', color: '#000000', points: g.map((v, k) => ({ label: 'ABC'[k], g: v })) }] } as EnergyData);
  const words = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
  /** The value of B and its line in a group, then these values and names: the texts in a group. */
  const after = (g: number[], names = 'ABC') => {
    const doc = new Doc(), m = plainMeasure(doc), id = doc.edit('Draw', () => putEnergy(doc, m, data([0, -5, -10]), { x: 0, y: 0 }));
    const text = [...doc.captions.values()].find((c) => /5\.0/.test(words(c)))!, line = [...doc.shapes.values()].filter((s) => s.kind === 'line')[1];
    doc.edit('Group', () => groupSelection(doc, { atoms: new Set(), bonds: new Set(), captions: new Set([text.id]), arrows: new Set(), shapes: new Set([line.id]) }));
    doc.edit('Change', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths[0].points.forEach((p, k) => { p.g = g[k]; p.label = names[k]; }); putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    return [...doc.captions.values()].filter((c) => c.grp !== undefined).map(words).map((t) => t.replace(/[^\d.]/g, ''));
  };
  it('stays in its group when the number changes, and stays its species\' when two trade numbers', () => {
    expect(after([0, -7, -10])).toEqual(['7.0']);
    expect(after([-5, 0, -10])).toEqual(['0.0']);
    expect(after([0, -5, -10], 'AXC')).toEqual(['5.0']);
  });
  it('is known by its number with two pathways, which write a level they share once', () => {
    const two = (b: number[]): EnergyData => { const d = data([0, 5, 10]); return { ...d, paths: [d.paths[0], { name: '', color: '#000000', points: b.map((v, k) => ({ label: 'ABC'[k], g: v })) }] } as EnergyData; };
    const doc = new Doc(), m = plainMeasure(doc), id = doc.edit('Draw', () => putEnergy(doc, m, two([0, 7, 12]), { x: 0, y: 0 }));
    const text = [...doc.captions.values()].find((c) => /7\.0/.test(words(c)))!, line = [...doc.shapes.values()].find((s) => s.kind === 'line')!;
    doc.edit('Group', () => groupSelection(doc, { atoms: new Set(), bonds: new Set(), captions: new Set([text.id]), arrows: new Set(), shapes: new Set([line.id]) }));
    doc.edit('Change', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths = two([2, 7, 10]).paths; putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    expect([...doc.captions.values()].filter((c) => c.grp !== undefined).map(words)).toEqual([words(text)]);
  });
});

it('a selective or gradient 1-D experiment is not 2-D, nor one that names two nuclei; a decoupled nucleus in square brackets is not the one seen', () => {
  expect(['1D selective NOESY', '1D 19F{1H} DPFGSE NOESY', '1D 1H-19F HOESY', '1D sel. TOCSY', '1D SELECTIVE NOESY', '1D band-selective TOCSY', '1D PFG NOESY', '1D 1H–19F HOESY'].filter(twoD)).toEqual([]);
  expect(['1D selective HSQC', '1d selective NOESY', 'selective NOESY', '1D and then NOESY'].filter((x) => !twoD(x))).toEqual([]);
  expect([typeFromText('[1H]19F 1D NOESY'), typeFromText('[1H]-19F 1D NOESY'), typeFromText('[1H, 31P]19F 1D NOESY'), typeFromText('[19F] 1D NOESY'), typeFromText('[19F] 3B 1D NOESY')]).toEqual(['19F', '19F', '19F', '19F', '19F']);
});

it('"et al." in a reference from Zotero stands for the other authors', () => {
  const r = refFromCsl({ type: 'article-journal', title: 'An Example', author: [{ family: 'Roe', given: 'Jane' }, { literal: 'et al.' }], issued: { 'date-parts': [[2020]] } });
  expect(r.authors).toEqual(['Roe, Jane', 'et al.']);
  expect(shortLabel(r)).toBe('Roe et al. 2020');
  // (kept as a family name, alone, and in .ris and .bib files)
  expect(refFromCsl({ type: 'article-journal', author: [{ family: 'Roe', given: 'Jane' }, { family: 'et al.' }] }).authors).toEqual(['Roe, Jane', 'et al.']);
  expect(shortLabel(refFromCsl({ type: 'article-journal', author: [{ literal: 'et al.' }], issued: { 'date-parts': [[2020]] } }))).toBe('et al. 2020');
  expect(parseReferenceText('TY  - JOUR\nAU  - Roe, Jane\nAU  - et al.\nTI  - An Example\nER  - ')[0].authors).toEqual(['Roe, Jane', 'et al.']);
  expect(parseReferenceText('@article{a, author = {Roe, Jane and et al.}, title = {An Example}}')[0].authors).toEqual(['Roe, Jane', 'et al.']);
});

it('an X-ray structure under a compound of a scheme page that stayed in the Trash is in the section list', async () => {
  const { p } = await openProject(), page = p.schemes.find((k) => k.children.length)!, c = page.children[0];
  const x = await p.addSection('xray', 'Crystal');
  x.data.compound = c.id;
  await p.saveSection(x);
  await p.setXrayUnderCompound(x.id, true);
  expect(p.anchored.get(c.id)).toEqual([x]);
  const full = failing(p, 'section.json'), folder = p.folder, real = folder.move.bind(folder);
  const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === c.folder ? Promise.reject(new Error('It is open.')) : real(from, to)));
  await expect(p.deleteScheme(page.id)).rejects.toThrow('still in the Trash');
  full(); open.mockRestore();
  expect([await p.folder.exists(page.folder), await p.folder.exists(c.folder), p.top.includes(x), p.anchored.has(c.id)]).toEqual([true, false, true, false]);
});

it('the preview of a metallocene template shows the metal\'s bonds to the middles of its rings', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const lines: number[][] = [];
  let from = [0, 0];
  const context = new Proxy({ moveTo: (...p: number[]) => { from = p; }, lineTo: (...p: number[]) => { lines.push([...from, ...p]); }, measureText: (t: string) => ({ width: t.length * 6 }) } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? (() => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), holder = document.createElement('div');
  holder.append(scene, overlay);
  document.body.append(holder);
  overlay.setPointerCapture = () => undefined;
  const doc = new Doc(), renderer = new Renderer(scene, overlay), editor = new Editor(doc, renderer, holder), pos = renderer.toScreen({ x: 200, y: 200 });
  const mouse = (type: string, buttons: number) => overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true, buttons }));
  editor.setTool(`tpl-${TEMPLATES.find((t) => t.hapto?.length === 2)!.id}`);
  mouse('pointerdown', 1);
  const inner = editor as unknown as { drag: object | null; drawPreview(ctx: unknown, d: object): void };
  lines.length = 0;
  inner.drawPreview(context, inner.drag!);
  editor.paused = true;
  const shown = lines.map((l) => l.map((v) => Math.round(v * 10) / 10));
  mouse('pointerup', 0);
  const middles = [...doc.atoms.values()].filter((a) => a.multi);
  expect(middles).toHaveLength(2);
  for (const c of middles) {
    const b = doc.bonds.get(doc.adj.get(c.id)![0])!, metal = doc.atoms.get(b.a1 === c.id ? b.a2 : b.a1)!;
    expect(shown).toContainEqual([metal.x, metal.y, c.x, c.y].map((v) => expect.closeTo(v, 0)));
  }
});
