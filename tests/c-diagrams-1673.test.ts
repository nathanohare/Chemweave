// @vitest-environment jsdom
//
// Small fixes to diagrams, energy diagrams, Newman projections and Animate Reaction: one describe per
// Fixed line of changes/c-diagrams-1673.md. The structures are made here (an acetal's by RDKit); the
// energies are made up, to be measured from one another.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { diagramParts, newDiagram } from '../src/design/diagrams';
import { drawEnergy, ENERGY_DEFAULTS, energyZero, putEnergy, soundEnergyZeros, type EnergyData } from '../src/design/energy';
import { NEWMAN_LOOK, putMark, putNewman, refitNewman, remarked, type NewmanData } from '../src/design/newman';
import { MO_CUSTOM, MO_TWO_ATOMS, pickMolecule } from '../src/design/mo';
import { newPlate, putPlate } from '../src/design/plates';
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { askMo } from '../src/ui/mo-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';
import { askDiagram } from '../src/ui/diagram-dialog';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});
afterEach(() => { document.body.replaceChildren(); });

/** The quick-controls card beside one figure, its changes made as the app makes them. */
function mount(put: (doc: Doc) => number) {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  let id = 0;
  doc.edit('Put', () => { id = put(doc); });
  const step = (label: string, fn: () => void, onto?: object) => (onto ? doc.amend(label, fn, onto) : doc.edit(label, fn));
  const pane = new DiagramPane({
    doc: () => doc, shown: () => true, selected: () => id, screenRect: (r) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
    edit: () => {}, editDiagramStructure: () => {}, restyleNewman: () => {}, restyleDiagram: () => {},
    restyleEnergy: (t, patch, onto) => step('Energy', () => { putEnergy(doc, plainMeasure(doc), { ...doc.shapes.get(t)!.energy!, ...patch }, { x: 100, y: 100 }, t); }, onto),
    restylePlate: (t, patch, onto) => step('Plate', () => { putPlate(doc, POINTS, { ...doc.shapes.get(t)!.plate!, ...patch }, { x: 100, y: 100 }, t); }, onto),
  });
  pane.refresh();
  const pick = (field: string, value: string, type = 'change') => {
    const el = document.querySelector<HTMLSelectElement | HTMLInputElement>(`[data-dp-field="${field}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event(type, { bubbles: true }));
    pane.refresh();
  };
  return { doc, id, pane, pick };
}
const energy = (points: EnergyData['paths'][number]['points'], zero?: EnergyData['paths'][number]['zero']): EnergyData => ({
  ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 280, h: 180, paths: [{ name: '', color: '#000000', points, ...(zero ? { zero } : {}) }],
});

describe('energies read from files, in another unit', () => {
  it('stay measured from the species they were, once it is deleted', () => {
    // 0.01 hartree above and 0.02 below a species that is gone (627.5095 kcal/mol a hartree, CODATA 2018)
    const { doc, id, pick, pane } = mount((d) => putEnergy(d, plainMeasure(d), energy([{ label: 'TS', g: 6.275, eh: -99.99 }, { label: 'P', g: -12.55, eh: -100.02 }], { G: -100 }), { x: 100, y: 100 }));
    pane.el.querySelector<HTMLButtonElement>('.dp-gear')!.click();
    for (const u of ['eV', 'kJ/mol', 'eV', 'kcal/mol']) pick('unit', u);
    const got = doc.shapes.get(id)!.energy!.paths[0];
    expect(got.points.map((p) => p.g)).toEqual([6.275, -12.55]);
    expect(energyZero(got, 'ΔG', 'kcal/mol')).toEqual({ G: -100 });
  });
});

describe('an electronic-energy pathway in eV, in another unit', () => {
  it('stays measured from the electronic energy when the free energy is close to it', () => {
    // 0.01 hartree above the first species (0.272 eV); its free energy 0.0003 hartree higher than its electronic one
    const points = [{ label: 'R', g: 0, eh: -100, ehs: { G: -99.9997, E: -100 } }, { label: 'P', g: 0.272, eh: -99.99, ehs: { G: -99.9897, E: -99.99 } }];
    const { doc, id, pick, pane } = mount((d) => putEnergy(d, plainMeasure(d), { ...energy(points), unit: 'eV' }, { x: 100, y: 100 }));
    pane.el.querySelector<HTMLButtonElement>('.dp-gear')!.click();
    pick('unit', 'kJ/mol');
    // (1 hartree is 2625.4996 kJ/mol, CODATA 2018)
    expect(doc.shapes.get(id)!.energy!.paths[0].points.map((p) => p.g)).toEqual([0, 26.255]);
  });
});

describe('a height grown for a ready-made molecule', () => {
  it('comes back with Two Atoms, unless it was changed since', () => {
    const { doc, id, pick } = mount((d) => putPlate(d, POINTS, newPlate('mo', d.style.bondLength), { x: 100, y: 100 }));
    const h = () => doc.shapes.get(id)!.plate!.h, was = h();
    pick('molecule', 'H2O');
    expect(h()).toBeGreaterThan(was);
    pick('molecule', MO_TWO_ATOMS);
    expect(h()).toBe(was);
    // (undone, it comes back again)
    doc.undo();
    pick('molecule', MO_CUSTOM);
    expect(h()).toBe(was);
    pick('molecule', 'H2O');
    doc.edit('Resize', () => { putPlate(doc, POINTS, { ...doc.shapes.get(id)!.plate!, h: 400 }, { x: 100, y: 100 }, id); });
    pick('molecule', MO_TWO_ATOMS);
    expect(h()).toBe(400);
  });
  it('comes back too when the MO Diagram window made it taller', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    const plate = newPlate('mo', ACS_1996.bondLength);
    const got = askMo(plate, ACS_1996.bondLength);
    await new Promise((r) => setTimeout(r, 0));
    const d = document.querySelector<HTMLDialogElement>('dialog')!, molecule = d.querySelector<HTMLSelectElement>('select[name=preset]')!;
    molecule.value = 'mol:H2O';
    molecule.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const made = (await got)!;
    expect(made.h).toBeGreaterThan(plate.h);
    expect(pickMolecule(made.mo!, made.h, MO_TWO_ATOMS, ACS_1996.bondLength).h).toBe(plate.h);
  });
});

describe('a viewing mark hidden or locked in the Layers panel', () => {
  it('stays so when its bond moves', () => {
    const doc = new Doc();
    let ids: number[] = [], frame = 0;
    doc.edit('Draw', () => { ids = [0, 1, 2, 3].map((i) => doc.addAtom(i * 12, (i % 2) * 7, 6).id); ids.slice(1).forEach((q, i) => doc.addBond(ids[i], q)); });
    const g = (label: string, angle: number) => ({ label, angle }) as NewmanData['front'][number];
    const d: NewmanData = { kind: 'newman', front: [g('H', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('H', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front: ids[1], back: ids[2], key: '' } };
    doc.edit('Newman', () => { d.mark = putMark(doc, d, '#1a56db'); frame = putNewman(doc, plainMeasure(doc), d, { x: 300, y: 100 }); });
    const mark = () => doc.shapes.get(frame)!.newman!.mark!.shapes.map((x) => doc.shapes.get(x)!), old = mark().map((s) => s.id);
    doc.edit('Hide', () => { for (const s of mark()) doc.updateShape(s.id, { hidden: true, locked: true }); });
    doc.beforeCommit = (before) => { refitNewman(doc, before); };
    doc.edit('Move', () => { for (const x of ids) { const a = doc.atoms.get(x)!; doc.updateAtom(x, { x: a.x + 30 }); } });
    expect(mark().map((s) => s.id)).not.toEqual(old);
    for (const s of mark()) expect([s.hidden, s.locked]).toEqual([true, true]);
    // one line alone, and all of them with an eye of other lines
    doc.edit('Show', () => { mark().forEach((s, i) => doc.updateShape(s.id, { hidden: i === 0, locked: false })); });
    doc.edit('Back', () => { for (const x of ids) { const a = doc.atoms.get(x)!; doc.updateAtom(x, { x: a.x - 30 }); } });
    expect(mark().map((s) => !!s.hidden)).toEqual(mark().map((_, i) => i === 0));
    doc.edit('Hide', () => { for (const s of mark()) doc.updateShape(s.id, { hidden: true }); });
    let now: NewmanData | undefined;
    const data = doc.shapes.get(frame)!.newman!;
    doc.edit('Eye', () => { now = remarked(doc, { ...data, look: { ...data.look, eye: 'pupil' } }); });
    expect(now!.mark!.shapes.map((x) => doc.shapes.get(x)!.hidden)).toEqual(now!.mark!.shapes.map(() => true));
  });
});

describe('a species\' file energies on a damaged slide', () => {
  it('are left out where they are no energies, and the diagram kept', () => {
    const bad = energy([{ label: 'SM', g: 0, eh: 'x' as never, ehs: { G: NaN, E: -1 } }, { label: 'P', g: -5, eh: -2 }, null as never]);
    expect(soundEnergyZeros(bad).paths[0].points).toEqual([{ label: 'SM', g: 0, ehs: { E: -1 } }, { label: 'P', g: -5, eh: -2 }, null]);
  });
});

describe('a lane\'s name clicked in the Diagram window\'s preview', () => {
  it('goes to the first line that names it', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    void askDiagram(newDiagram('swimlane', 'Lab: Mix\nOffice: Order\nOffice: Pay\nLab: Heat'), { preview: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>', scale: 1 });
    await new Promise((r) => setTimeout(r, 0));
    const hits = [...document.querySelectorAll('.dg-preview .dg-hit-shape')], cards = [...document.querySelectorAll('.dg-card')];
    // (the second lane's cell and its step both stand for the text's second line)
    const second = hits.filter((h) => h.getAttribute('data-line') === '2');
    expect(second).toHaveLength(2);
    for (const h of second) {
      (document.activeElement as HTMLElement | null)?.blur();
      h.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(cards[1].contains(document.activeElement)).toBe(true);
    }
  });
});

// The C=O oxygen leaves as water, and the alcohol, diol or dithiol keeps its bonds: Clayden, Greeves and Warren,
// Organic Chemistry, 2nd ed., ch. 11. (no source needed: the structures are drawn as input)
describe('an acetal made in Animate Reaction', () => {
  const pair = (from: string[], to: string[], seed: number) => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    let k = seed;
    const random = () => { k = (k * 1103515245 + 12345) % 2147483648; return k / 2147483648; };
    const draw = (smiles: string[], x0: number) => smiles.map((s, n) => {
      const mol = RDKit.get_mol(s), lines = mol.get_molblock().split('\n');
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), ids: number[] = [];
      const order = Array.from({ length: na }, (_, i) => ({ i, at: random() })).sort((p, q) => p.at - q.at).map((p) => p.i);
      const turn = Math.floor(random() * 4) * (Math.PI / 2);
      for (const i of order) {
        const x = parseFloat(lines[4 + i].slice(0, 10)) * 9.6, y = parseFloat(lines[4 + i].slice(10, 20)) * 9.6, el = lines[4 + i].slice(31, 34).trim();
        ids[i] = doc.addAtom(x0 + n * 120 + x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), el === 'O' ? 8 : el === 'S' ? 16 : 6).id;
      }
      for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2); }
      return ids;
    });
    let a: number[][] = [], b: number[][] = [];
    doc.edit('Draw', () => { a = draw(from, 0); b = draw(to, 1000); });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const m = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap;
    return { doc, a, b, to: (id: number) => Number(m.get(String(id))) };
  });
  // (no source needed: drawn input, not a chemistry answer)
  it.each([
    ['acetaldehyde and ethylene glycol', ['CC=O', 'OCCO'], 'CC1OCCO1', 2],
    ['cyclohexanone and ethylene glycol', ['C1CCCCC1=O', 'OCCO'], 'C1CCC2(CC1)OCCO2', 6],
    ['acetone and 1,3-propanedithiol', ['CC(C)=O', 'SCCCS'], 'CC1(C)SCCCS1', 3],
    ['benzaldehyde and two of methanol', ['c1ccccc1C=O', 'CO', 'CO'], 'COC(OC)c1ccccc1', 7],
  ])('from %s keeps the alcohol whole, however it is drawn', (_name, from, product, o) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { doc, a, b, to } = pair(from, [product, 'O'], seed);
      for (const mine of a.slice(1)) for (const id of mine) {
        expect(b[0], `${seed}`).toContain(to(id));
        for (const x of doc.adj.get(id)!) { const n = doc.bonds.get(x)!; expect(doc.bondBetween(to(n.a1), to(n.a2)), `${seed}`).toBeTruthy(); }
      }
      expect(to(a[0][o])).toBe(b[1][0]);
    }
  });
  it('is not read into a hemiacetal, and what stood beside keeps to itself', () => {
    // (no source needed: drawn input, not a chemistry answer)
    const { a, b, to } = pair(['CC=O', 'CO', 'CO', 'CO'], ['COC(C)OC', 'O', 'CO'], 3);
    expect(a.flat().every((id) => Number.isFinite(to(id)))).toBe(true);
    expect(a.slice(1).filter((m) => b[2].includes(to(m[0])))).toHaveLength(1);
    // (no source needed: a hemiacetal's OH is the old C=O's, as the alcohol adds to it: ch. 11 as above)
    const h = pair(['CC=O', 'CO', 'O'], ['CC(O)OC', 'O'], 3);
    expect(h.to(h.a[0][2])).toBe(h.b[0][2]);
  });
});

describe('a button of the quick controls pressed from an energy just blanked', () => {
  it('is still there for the click', () => {
    const { doc, id, pane } = mount((d) => putEnergy(d, plainMeasure(d), energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 12 }, { label: 'P', g: -5 }]), { x: 100, y: 100 }));
    const box = document.querySelector<HTMLInputElement>('[data-dp-field="en-val-1"]')!, button = document.querySelector<HTMLButtonElement>('[data-dp-act="remove-species"]')!;
    box.focus();
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    pane.refresh();
    // (the press takes the focus: the box says it has changed, the drawing changes, and then the click comes)
    box.blur();
    box.dispatchEvent(new Event('change', { bubbles: true }));
    pane.refresh();
    expect(doc.shapes.get(id)!.energy!.paths[0].points[1].g).toBeNull();
    expect(button.isConnected).toBe(true);
  });
});

describe('the settings of the quick controls beside a floating toolbox', () => {
  it('open clear of it', () => {
    const box = { x1: 530, y1: 0, x2: 790, y2: 600 };
    const { pane } = mount((d) => putEnergy(d, plainMeasure(d), energy([{ label: 'SM', g: 0 }, { label: 'P', g: -5 }]), { x: 100, y: 100 }));
    (pane as unknown as { hooks: { taken: () => unknown[] } }).hooks.taken = () => [box];
    pane.el.getBoundingClientRect = () => ({ left: 300, top: 100, right: 520, bottom: 300, width: 220, height: 200 }) as DOMRect;
    pane.el.querySelector<HTMLButtonElement>('.dp-gear')!.click();
    pane.place();
    const fly = document.querySelector<HTMLElement>('.dp-settings-fly')!, x = parseFloat(fly.style.left);
    // (236 wide where nothing is laid out)
    expect(x + 236 <= box.x1 || x >= box.x2).toBe(true);
  });
});

describe('the energies of two close levels of one column', () => {
  it('are written apart', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const two = energy([{ label: '', g: 0 }, { label: '', g: 20 }]);
    two.paths.push({ name: '', color: '#c00000', points: [{ label: '', g: 0 }, { label: '', g: 19 }] });
    let got: ReturnType<typeof drawEnergy> | undefined;
    const m = plainMeasure(doc);
    doc.edit('Draw', () => { got = drawEnergy(doc, m, two, { x: 0, y: 0 }); });
    const at = (t: string) => m.captionBox([...got!.captions].map((c) => doc.captions.get(c)!).find((c) => c.runs.map((r) => r.text).join('') === t)!);
    const [high, low] = [at('20.0'), at('19.0')];
    expect(high.y2).toBeLessThanOrEqual(low.y1);
  });
  it('and apart from the upper one\'s name, and a third level\'s energy below', () => {
    const boxes = (gs: number[], names: boolean) => {
      const doc = new Doc();
      doc.style = { ...ACS_1996 };
      const d = energy([]);
      d.paths = gs.map((g, i) => ({ name: '', color: i ? '#c00000' : '#000000', points: [{ label: '', g: 0 }, { label: names && !i ? 'TS' : '', g }] }));
      const m = plainMeasure(doc);
      let ids: number[] = [];
      doc.edit('Draw', () => { ids = drawEnergy(doc, m, d, { x: 0, y: 0 }).captions; });
      const said = (id: number) => doc.captions.get(id)!.runs.map((r) => r.text).join('');
      return ids.filter((id) => said(id) === 'TS' || gs.some((g) => said(id) === g.toFixed(1))).map((id) => m.captionBox(doc.captions.get(id)!)).sort((p, q) => p.y1 - q.y1);
    };
    for (const gs of [[20, 19.5], [19.5, 20], [20, 19]]) {
      const b = boxes(gs, true);
      expect(b).toHaveLength(3);
      for (let i = 1; i < b.length; i++) expect(b[i].y1, `${gs}`).toBeGreaterThanOrEqual(b[i - 1].y2 - 0.01);
    }
    // (19.0 is not put on 17.0)
    const b = boxes([20, 19, 17], false);
    expect(b[2].y1).toBeGreaterThanOrEqual(b[1].y2 - 0.01);
  });
});

describe('the Text Size box of the Diagram window, blank', () => {
  it('steps from the size the diagram has', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    const d = newDiagram('process', 'Mix\nHeat\nCool');
    void askDiagram(d, { preview: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>', scale: 1 });
    await new Promise((r) => setTimeout(r, 0));
    const box = document.querySelector<HTMLInputElement>('dialog input[name=size]')!;
    const drawn = Math.max(...diagramParts(d).shapes.flatMap((s) => (s.text?.runs ?? []).map((r) => r.size ?? 0)));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(Number(box.value)).toBe(Math.round(2 * drawn) / 2 + 0.5);
  });
});
