// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart, readSmart } from '../src/chem/smart-scheme';
import { formatHistoryPrintPages, type CalcHistoryItem } from '../src/chem/lab-calc';
import type { NewmanConformer } from '../src/chem/newman';
import {
  newDiagram,
  putDiagram,
  readDiagramStructures,
  renderDiagramDoc,
  type DiagramData,
} from '../src/design/diagrams';
import { usesHierarchy } from '../src/design/diagram-rows';
import { drawEnergy, ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { NEWMAN_LOOK, putNewman, structureKey, type NewmanData } from '../src/design/newman';
import { soundContents } from '../src/io/clip-check';
import { pictureSvg, recordPicture } from '../src/render/picture';
import { askDiagram } from '../src/ui/diagram-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';
import { askEnergy } from '../src/ui/energy-dialog';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { askNewman, type NewmanChoice, type NewmanHost } from '../src/ui/newman-dialog';
import type { ChartHost } from '../src/ui/newman-chart-tab';
import { popupHost } from '../src/ui/popup-host';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
window.requestAnimationFrame = () => 0;

const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function renderPreview(d: DiagramData, structures?: Record<string, Contents>): string {
  const doc = renderDiagramDoc(d, structures);
  const pic = recordPicture(doc, 2);
  return pic ? pictureSvg(pic) : '';
}

function makeChainDoc(nAtoms: number): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.edit('Chain', () => {
    let prev = d.addAtom(0, 0, 6).id;
    for (let k = 1; k < nAtoms; k++) {
      const next = d.addAtom(k * 14.4, (k % 2) * 8, 6).id;
      d.addBond(prev, next, 1);
      prev = next;
    }
  });
  return d;
}

function makeEditor(doc: Doc): Editor {
  const scene = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const m = plainMeasure(doc);
  Object.assign(ed, { measure: () => m, fullMeasure: () => m });
  return ed;
}

/** Open a Lab Calculator tab by name (the calculator remembers the last tab used, across panes). */
const openCalcTab = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === name)!.click();

const inputByLabel = (root: ParentNode, label: string) =>
  [...root.querySelectorAll<HTMLElement>('label.calc-row')]
    .find((r) => r.querySelector('span')?.textContent === label)!
    .querySelector('input')!;

describe('Canvas UI redesign review fixes', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('placing a new diagram keeps an existing molecule whose center lies under an item box', async () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ed = makeEditor(doc);
    let a1 = 0, a2 = 0;
    doc.edit('Ethane', () => {
      a1 = doc.addAtom(192, 150, 6).id;
      a2 = doc.addAtom(208, 150, 6).id;
      doc.addBond(a1, a2, 1);
    });

    let savedStructs: Record<string, Contents> | undefined;
    const pending = askDiagram(null, {
      drawing: doc,
      preview: renderPreview,
      scale: 1,
      onSaveStructures: (s) => { savedStructs = s; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const got = await pending;
    expect(got).not.toBeNull();
    expect(savedStructs).toEqual({});

    const frame = ed.putDiagramAt(got!, { x: 200, y: 150 }, undefined, undefined, savedStructs)!;
    expect(doc.atoms.has(a1)).toBe(true);
    expect(doc.atoms.has(a2)).toBe(true);
    expect(doc.atoms.size).toBe(2);
    // not taken into the new diagram either (it would move with the diagram, and be replaced on its next edit)
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([]);
    expect(doc.atoms.get(a1)).toMatchObject({ x: 192, y: 150 });
  });

  it('Smart Scheme edits an existing species structure and draws into a reagent placeholder box', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ed = makeEditor(doc);
    const m = plainMeasure(doc);

    let frameId = 0;
    doc.edit('Scheme', () => {
      const c1 = doc.addCaption({ x: 40, y: 100, runs: [{ text: 'A' }], justify: 'center' }).id;
      const c2 = doc.addCaption({ x: 200, y: 100, runs: [{ text: 'B' }], justify: 'center' }).id;
      const r = doc.addCaption({ x: 120, y: 80, runs: [{ text: 'cat.' }], justify: 'center' }).id;
      const arr = doc.addArrow({
        tail: { x: 70, y: 100 },
        head: { x: 170, y: 100 },
        headStyle: 'full',
        tailStyle: 'none',
        headType: 'solid',
        line: 'solid',
        noGo: false,
        equilibrium: false,
        sweep: 0,
        headLength: 8,
        headWidth: 2.5,
        step: { reactants: ['c' + c1], products: ['c' + c2], above: ['c' + r], below: [], plusses: [], manual: true },
      }).id;
      frameId = makeSmart(doc, m, {
        atoms: new Set(),
        bonds: new Set(),
        captions: new Set([c1, c2, r]),
        arrows: new Set([arr]),
        shapes: new Set(),
      })!;
    });

    // Draw initial 2-atom ethane into species 0, then edit species 0 to 3-atom propane
    expect(ed.smartPutSlotStructure(frameId, 0, makeChainDoc(2))).toBe(true);
    expect(ed.smartSlotContents(frameId, 0)?.atoms).toHaveLength(2);
    expect(ed.smartPutSlotStructure(frameId, 0, makeChainDoc(3))).toBe(true);
    expect(ed.smartSlotContents(frameId, 0)?.atoms).toHaveLength(3);

    // Convert step 0 'above' to a placeholder box, draw 2-atom ethane into it, then edit it to 4-atom butane
    expect(ed.smartStepToHolder(frameId, 0, 'above')).toBe(true);
    expect(ed.smartPutStepStructure(frameId, 0, 'above', makeChainDoc(2))).toBe(true);
    expect(ed.smartStepContents(frameId, 0, 'above')?.atoms).toHaveLength(2);
    expect(ed.smartPutStepStructure(frameId, 0, 'above', makeChainDoc(4))).toBe(true);
    expect(ed.smartStepContents(frameId, 0, 'above')?.atoms).toHaveLength(4);
    expect(readSmart(doc, m, frameId)?.links[0].above.some((it) => it.shape !== undefined)).toBe(false);
  });

  it('deleting a diagram row in DiagramPane removes its attached structure in one Undo step', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ed = makeEditor(doc);
    const initial = newDiagram('process', 'Start\nMiddle\nEnd');
    const id = ed.putDiagramAt(initial, { x: 300, y: 150 }, undefined, undefined, { 3: makeChainDoc(2).contents() })!;
    expect(doc.atoms.size).toBe(2);

    let changedCalls = 0;
    const origChanged = ed.changed.bind(ed);
    ed.changed = () => { changedCalls++; origChanged(); };

    const pane = new DiagramPane({
      doc: () => doc,
      shown: () => true,
      selected: () => id,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {},
      restyleEnergy: () => {},
      restylePlate: () => {},
      restyleNewman: () => {},
      restyleDiagram: (target, patch, structures) => {
        const cur = doc.shapes.get(target)?.diagram;
        if (cur) ed.putDiagramAt({ ...cur, ...patch }, { x: 300, y: 150 }, target, undefined, structures);
      },
    });
    pane.refresh();

    const mark = doc.topStep;
    changedCalls = 0;
    pane.el.querySelectorAll<HTMLButtonElement>('[data-dp-act="remove-item"]')[2].click();

    expect(doc.shapes.get(id)!.diagram!.text).toBe('Start\nMiddle');
    expect(doc.atoms.size).toBe(0);
    expect(doc.stepsSince(mark)).toBe(1);
    expect(changedCalls).toBeGreaterThanOrEqual(1);

    expect(doc.undo()).toBe(true);
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Start\nMiddle\nEnd');
    expect(doc.atoms.size).toBe(2);
  });

  it('Newman dialog Reverse Direction on Projection tab refreshes the Energy Chart scan on tab switch', async () => {
    const conf = (e: number): NewmanConformer => ({ view: { dihedral: 60 * e }, energy: e } as unknown as NewmanConformer);
    const startChoice = {
      kind: 'newman', source: 'stable', method: 'mmff', reversed: false, index: 0, turn: 0,
      ideal: false, wedges: false, rs: false, mark: false, linked: false, text: { auto: true },
    } as NewmanChoice;
    const host = {
      list: vi.fn(async () => [conf(0)]),
      drawn: vi.fn(),
      stop: vi.fn(),
      paint: vi.fn(),
      xtb: false,
    } as unknown as NewmanHost;
    const scans: boolean[] = [];
    const chartHost: ChartHost<string> = {
      pairs: async (rev) => [{ label: rev ? 'C4–C1' : 'C1–C4', a: 0, d: 3 }],
      scan: async (rev) => { scans.push(rev); return rev ? 'rev-scan' : 'fwd-scan'; },
      paint: () => {},
      copy: () => {},
    };
    const chartStart = {
      step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol',
      barriers: true, sawhorse: false, method: 'mmff', layout: 'rows',
    } as const;

    const pending = askNewman(startChoice, host, false, { host: chartHost, start: chartStart });
    await tick(4);
    const dlg = document.querySelector<HTMLDialogElement>('dialog.newman-dialog')!;

    dlg.querySelector<HTMLButtonElement>('[data-tab="chart"]')!.click();
    await tick(4);
    expect(scans).toEqual([false]);

    dlg.querySelector<HTMLButtonElement>('[data-tab="proj"]')!.click();
    dlg.querySelector<HTMLButtonElement>('[data-page="proj"] [data-act="swap"]')!.click();
    await tick(4);

    dlg.querySelector<HTMLButtonElement>('[data-tab="chart"]')!.click();
    await tick(4);
    expect(scans).toEqual([false, true]);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const res = await pending;
    expect(res && 'scan' in res ? res.scan : null).toBe('rev-scan');
  });

  it('Energy quick card unit switch after editing one imported state scales other states instead of zeroing', () => {
    // 1 thermochemical kcal = 4.184 kJ exactly (IUPAC Green Book, 3rd ed., RSC Publishing, 2007, p. 137);
    // 1 E_h = 4.3597447222071e-18 J (CODATA 2018: Tiesinga et al., Rev. Mod. Phys. 2021, 93, 025010), so
    // 1 E_h per molecule = 2625.4996 kJ/mol = 627.5095 kcal/mol.
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const initial: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔG',
      unit: 'kcal/mol',
      w: 240,
      h: 160,
      paths: [{
        name: '',
        color: '#000000',
        points: [
          { label: 'SM', g: 0, eh: -100.0 },
          { label: 'TS‡', g: 10, eh: -100.0 + 10 / 627.509474 },
        ],
      }],
    };
    const id = doc.edit('Put', () => putEnergy(doc, plainMeasure(doc), initial, { x: 80, y: 80 }));
    const pane = new DiagramPane({
      doc: () => doc,
      shown: () => true,
      selected: () => id,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {},
      restyleEnergy: (target, patch) => {
        const cur = doc.shapes.get(target)?.energy;
        if (cur) doc.edit('Restyle', () => { putEnergy(doc, plainMeasure(doc), { ...cur, ...patch }, { x: 80, y: 80 }, target); });
      },
      restylePlate: () => {},
      restyleNewman: () => {},
      restyleDiagram: () => {},
    });
    pane.refresh();

    const val0 = pane.el.querySelectorAll<HTMLInputElement>('.dp-en-val')[0];
    val0.value = '2';
    val0.dispatchEvent(new Event('input'));
    pane.refresh();

    pane.el.querySelector<HTMLButtonElement>('button.dp-gear')!.click();
    const unitSel = document.querySelector<HTMLSelectElement>('.dp-settings-fly select[data-dp-field="unit"]')!;
    unitSel.value = 'kJ/mol';
    unitSel.dispatchEvent(new Event('change'));
    pane.refresh();

    const pts = doc.shapes.get(id)!.energy!.paths[0].points;
    expect(pts[0].g).toBeCloseTo(8.368, 2);
    expect(pts[1].g).toBeCloseTo(41.84, 2);
  });

  it('clamps out-of-range barrierX and overallX on clipboard paste and in drawEnergy', () => {
    // (placeholder energies for a drawing, not chemistry)
    const base: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 240,
      h: 160,
      barrier: true,
      barrierX: 0.4,
      overall: true,
      overallX: 0.9,
      paths: [{
        name: '',
        color: '#000000',
        points: [
          { label: 'A', g: 0 },
          { label: 'TS‡', g: 20 },
          { label: 'B', g: -5 },
        ],
      }],
    };
    const doc = new Doc();
    const frameId = doc.edit('Energy', () => putEnergy(doc, plainMeasure(doc), base, { x: 50, y: 50 }));
    const raw = JSON.parse(JSON.stringify(doc.contents()));
    const rawFrame = raw.shapes.find((s: { id: number }) => s.id === frameId);
    rawFrame.energy.barrierX = 50;
    rawFrame.energy.overallX = -20;

    const checked = soundContents(raw);
    expect(checked).not.toBeNull();
    const checkedFrame = checked!.shapes.find((s) => s.id === frameId)!;
    expect(checkedFrame.energy!.barrierX).toBe(2);
    expect(checkedFrame.energy!.overallX).toBe(-1);

    const drawDoc = new Doc();
    drawDoc.edit('Draw', () => {
      drawEnergy(drawDoc, plainMeasure(drawDoc), { ...base, barrierX: 50, overallX: -20 }, { x: 0, y: 0 });
    });
    const xs = [...drawDoc.arrows.values()].flatMap((a) => [a.tail.x, a.head.x]);
    expect(Math.max(...xs)).toBeLessThanOrEqual(2 * 240 + 30);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1 * 240 - 30);
  });

  it('cosmetic edit of a diagram keeps attached structure atom IDs and linked Newman projections', () => {
    // (the Newman projection's groups are placeholders: only its link to the two atoms matters here)
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ed = makeEditor(doc);
    const diagramId = ed.putDiagramAt(
      newDiagram('process', 'Step 1\nStep 2'),
      { x: 250, y: 150 },
      undefined,
      undefined,
      { 1: makeChainDoc(2).contents() },
    )!;
    const [front, back] = [...doc.atoms.keys()];
    expect(front).toBeDefined();
    expect(back).toBeDefined();

    const newmanData: NewmanData = {
      kind: 'newman',
      front: [{ atom: 0, angle: 0, label: 'CH3', size: 1 }, { atom: 1, angle: 120, label: 'H', size: 0 }, { atom: 2, angle: 240, label: 'H', size: 0 }],
      back: [{ atom: 3, angle: 180, label: 'CH3', size: 1 }, { atom: 4, angle: 60, label: 'H', size: 0 }, { atom: 5, angle: 300, label: 'H', size: 0 }],
      turn: 0,
      conformer: 0,
      source: 'stable',
      look: structuredClone(NEWMAN_LOOK),
      link: { atoms: [front, back], front, back, key: structureKey(doc, [front, back]) },
    };
    const newmanId = doc.edit('Newman', () => putNewman(doc, plainMeasure(doc), newmanData, { x: 520, y: 150 }));
    expect(doc.shapes.get(newmanId)!.newman!.link).toBeDefined();

    const saved = readDiagramStructures(doc, diagramId, POINTS);
    const cur = doc.shapes.get(diagramId)!.diagram!;
    ed.putDiagramAt({ ...cur, colours: 'mono', rounded: false }, { x: 250, y: 150 }, diagramId, undefined, saved);

    expect(doc.atoms.has(front)).toBe(true);
    expect(doc.atoms.has(back)).toBe(true);
    expect(doc.shapes.get(newmanId)!.newman!.link).toMatchObject({ front, back });
  });

  it('Make a Solution resets compound name and structure thumbnail when Mol. wt. is typed over', () => {
    // Benzaldehyde: C7H6O, MW 106.12 g/mol (PubChem CID 240); NaCl: MW 58.44 g/mol (PubChem CID 5234).
    const svgUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E';
    const pane = new LabCalculatorPane({ look: 'standard' });
    void pane.show({ label: 'C7H6O', mw: 106.12, picture: svgUrl });
    const root = pane.box.el;

    openCalcTab(root, 'Make a Solution');
    const solPage = root.querySelectorAll<HTMLElement>('.calc-page')[1];
    const concIn = inputByLabel(solPage, 'Concentration');
    const volIn = inputByLabel(solPage, 'Volume');
    const mwIn = inputByLabel(solPage, 'Mol. wt.');
    concIn.value = '0.1';
    concIn.dispatchEvent(new Event('input', { bubbles: true }));
    volIn.value = '100';
    volIn.dispatchEvent(new Event('input', { bubbles: true }));
    mwIn.focus();
    mwIn.value = '58.44';
    mwIn.dispatchEvent(new Event('input', { bubbles: true }));

    root.querySelector<HTMLButtonElement>('.calc-save-btn')!.click();
    const head = root.querySelector<HTMLElement>('.calc-history-head')!;
    expect(head.textContent).toBe('Make a Solution');
    expect(head.classList.contains('has-pic')).toBe(false);
  });

  it('hides structure attach buttons on sub-bullet rows that have no item shape', async () => {
    const editing = newDiagram('vertical-list', 'Heading\n\tBullet one\n\tBullet two');
    const pending = askDiagram(editing, {
      preview: renderPreview,
      scale: 1,
      structureHooks: {
        edit: async () => makeChainDoc(2).contents(),
        paste: async () => makeChainDoc(2).contents(),
        fromText: async () => makeChainDoc(2).contents(),
        thumb: () => {},
      },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const cards = [...dlg.querySelectorAll<HTMLElement>('.dg-card')];
    expect(cards).toHaveLength(3);
    expect(cards[0].querySelector('.dg-struct-btn')).not.toBeNull();
    expect(cards[1].querySelector('.dg-struct-btn')).toBeNull();
    expect(cards[2].querySelector('.dg-struct-btn')).toBeNull();
    dlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    await pending;

    const doc = new Doc();
    const id = doc.edit('Put', () => putDiagram(doc, POINTS, editing, { x: 50, y: 50 }));
    const pane = new DiagramPane({
      doc: () => doc,
      shown: () => true,
      selected: () => id,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {},
      restyleEnergy: () => {},
      restylePlate: () => {},
      restyleNewman: () => {},
      restyleDiagram: () => {},
    });
    pane.refresh();
    const rows = [...pane.el.querySelectorAll<HTMLElement>('.dp-outline-row')];
    expect(rows).toHaveLength(3);
    expect(rows[0].querySelector('.dp-struct-btn')).not.toBeNull();
    expect(rows[1].querySelector('.dp-struct-btn')).toBeNull();
    expect(rows[2].querySelector('.dp-struct-btn')).toBeNull();
  });

  it('indenting a row with an attached structure into a sub-bullet with no shape of its own takes the structure out in one Undo step', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ed = makeEditor(doc);
    const id = ed.putDiagramAt(newDiagram('vertical-list', 'Heading\nSecond'), { x: 300, y: 150 }, undefined, undefined, { 2: makeChainDoc(2).contents() })!;
    expect(doc.atoms.size).toBe(2);
    const pane = new DiagramPane({
      doc: () => doc,
      shown: () => true,
      selected: () => id,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {},
      restyleEnergy: () => {},
      restylePlate: () => {},
      restyleNewman: () => {},
      restyleDiagram: (target, patch, structures) => {
        const cur = doc.shapes.get(target)?.diagram;
        if (cur) ed.putDiagramAt({ ...cur, ...patch }, { x: 300, y: 150 }, target, undefined, structures);
      },
    });
    pane.refresh();
    const mark = doc.topStep;
    pane.el.querySelectorAll<HTMLElement>('.dp-outline-row')[1].querySelector<HTMLButtonElement>('[data-dp-act="indent"]')!.click();

    expect(doc.shapes.get(id)!.diagram!.text).toBe('Heading\n\tSecond');
    // not left behind the diagram with no button to reach it
    expect(doc.atoms.size).toBe(0);
    expect(doc.shapes.get(id)!.frame!.atoms).toEqual([]);
    expect(doc.stepsSince(mark)).toBe(1);
    expect(doc.undo()).toBe(true);
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Heading\nSecond');
    expect(doc.atoms.size).toBe(2);
  });

  it('paginates calculation history print pages by estimated row height so rows do not overflow 792pt', () => {
    // NaCl: MW 58.44 g/mol (PubChem CID 5234) — 100 mL at 0.1 M = 584.4 mg.
    const svgUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E';
    const items: CalcHistoryItem[] = Array.from({ length: 18 }, (_, i) => ({
      id: i + 1,
      kind: 'solution',
      heading: 'Solution (NaCl)',
      summary: '100 mL at 0.1 M → Weigh out 584.4 mg',
      detail: 'MW 58.44 g/mol',
      picture: svgUrl,
    }));
    const pages = formatHistoryPrintPages(items);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0]).toContain('1.');
    expect(pages[pages.length - 1]).toContain('18.');
  });

  it('paginates by the wrapped height of a long heading as well as the summary', () => {
    // (placeholder text, not chemistry)
    const items: CalcHistoryItem[] = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      kind: 'solution',
      heading: `Solution (${'Example compound with a long name '.repeat(3).trim()})`,
      summary: 'Short summary',
      detail: '',
    }));
    const pages = formatHistoryPrintPages(items);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0]).not.toContain('white-space:nowrap;">Solution');
  });

  it('Guided mode clears stale amounts and disables saving when Equiv or Limiting is cleared', () => {
    // NaCl: MW 58.44 g/mol (PubChem CID 5234) — 1 mmol × 2 equiv = 2 mmol = 116.9 mg.
    const pane = new LabCalculatorPane({ look: 'guided' });
    void pane.show({ label: 'NaCl', mw: 58.44 });
    const root = pane.box.el;
    openCalcTab(root, 'Amounts');

    root.querySelector<HTMLButtonElement>('.calc-seg button[data-known="equiv"]')!.click();
    const limIn = inputByLabel(root, 'Limiting reagent');
    const gVal = root.querySelector<HTMLInputElement>('.calc-guided-val')!;
    const saveBtn = root.querySelector<HTMLButtonElement>('.calc-save-btn')!;
    const bench = root.querySelector<HTMLElement>('.calc-bench-card')!;

    limIn.value = '1';
    limIn.dispatchEvent(new Event('input', { bubbles: true }));
    gVal.value = '2';
    gVal.dispatchEvent(new Event('input', { bubbles: true }));
    expect(bench.textContent).toContain('116.9 mg');
    expect(saveBtn.disabled).toBe(false);

    gVal.value = '';
    gVal.dispatchEvent(new Event('input', { bubbles: true }));
    expect(bench.textContent).not.toContain('116.9 mg');
    expect(saveBtn.disabled).toBe(true);

    gVal.value = '2';
    gVal.dispatchEvent(new Event('input', { bubbles: true }));
    expect(bench.textContent).toContain('116.9 mg');
    limIn.value = '';
    limIn.dispatchEvent(new Event('input', { bubbles: true }));
    expect(bench.textContent).not.toContain('116.9 mg');
    expect(saveBtn.disabled).toBe(true);
  });

  it('Energy bulk-table paste keeps leading blank TSV cells in the second pathway', async () => {
    // (placeholder energies for a drawing, not chemistry)
    const start: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kJ/mol',
      w: 240,
      h: 160,
      paths: [
        { name: 'Path 1', color: '#c00000', points: [{ label: 'A', g: 0 }, { label: '', g: null }, { label: 'TS‡', g: 30 }] },
        { name: 'Path 2', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'I', g: 10 }, { label: 'B', g: -20 }] },
      ],
    };
    const pending = askEnergy(start, { w: 240, h: 160 });
    await tick(3);
    const dlg = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const gCell = dlg.querySelector<HTMLElement>('.energy-table tbody [data-g="0"]')!;
    const pasteEvt = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvt, 'clipboardData', { value: { getData: () => '0\t0\n\t25\n30\t-20\n' } });
    gCell.dispatchEvent(pasteEvt);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await pending)!;
    expect(out.paths[0].points.map((p) => p.g)).toEqual([0, null, 30]);
    expect(out.paths[1].points.map((p) => p.g)).toEqual([0, 25, -20]);
  });

  it('Energy bulk table takes one value with a stray line break around it as a plain paste', async () => {
    // (placeholder energies for a drawing, not chemistry)
    const start: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kJ/mol',
      w: 240,
      h: 160,
      paths: [{ name: 'Path 1', color: '#c00000', points: [{ label: 'A', g: 0 }, { label: 'I', g: 10 }, { label: 'TS‡', g: 30 }] }],
    };
    const pending = askEnergy(start, { w: 240, h: 160 });
    await tick(3);
    const dlg = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const gCell = dlg.querySelector<HTMLElement>('.energy-table tbody [data-g="0"]')!;
    const pasteEvt = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvt, 'clipboardData', { value: { getData: () => '\n5\n' } });
    gCell.dispatchEvent(pasteEvt);
    expect(pasteEvt.defaultPrevented).toBe(false);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await pending)!;
    expect(out.paths[0].points.map((p) => p.g)).toEqual([0, 10, 30]);
  });

  it('Gantt outline editing keeps subtask indentation on paste', async () => {
    expect(usesHierarchy('gantt')).toBe(true);
    const pending = askDiagram(null, { preview: renderPreview, scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    dlg.querySelector<HTMLButtonElement>('.dg-layout[data-layout="gantt"]')!.click();

    const rows = [...dlg.querySelectorAll<HTMLElement>('.dg-row')];
    rows[0].focus();
    const pasteEvt = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvt, 'clipboardData', {
      value: { getData: () => 'Synthesis\n\tSubtask A: Jan – Feb 2026\n\tSubtask B: Feb – Apr 2026' },
    });
    rows[0].dispatchEvent(pasteEvt);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = await pending;
    expect(out?.text).toContain('\n\tSubtask A: Jan – Feb 2026');
    expect(out?.text).toContain('\n\tSubtask B: Feb – Apr 2026');
  });

  it('caps the placement preview canvas to a pixel budget at extreme zoom', async () => {
    const mainSrc = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const start = mainSrc.indexOf('function placeWithPointer(');
    const fnSrc = mainSrc.slice(start, mainSrc.indexOf('\n}\n', start) + 2);
    const js = ts.transpileModule(fnSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

    const over = document.createElement('div');
    over.id = 'overlay';
    over.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}),
    });
    document.body.append(over);
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });

    const runPlace = new Function(
      'renderer', 'drawDrawing', 'popupHost', 'ws', 'doc', 'flash', 'pasteCentre', 'modalWindowOpen',
      `${js}; return placeWithPointer;`,
    )(
      {
        toScreen: (p: { x: number; y: number }) => ({ x: p.x * 200, y: p.y * 200 }),
        toDoc: (x: number, y: number) => ({ x: x / 200, y: y / 200 }),
      },
      () => {},
      popupHost,
      { active: {} },
      { contentsKey: 'k0' },
      () => {},
      () => ({ x: 0, y: 0 }),
      () => false,
    ) as (preview: { doc: Doc; box: { x1: number; y1: number; x2: number; y2: number } }, what: string) => Promise<{ x: number; y: number } | null>;

    const pending = runPlace({ doc: new Doc(), box: { x1: 0, y1: 0, x2: 400, y2: 300 } }, 'diagram');
    const ghost = document.querySelector<HTMLCanvasElement>('canvas.place-ghost')!;
    expect(ghost).not.toBeNull();
    expect(ghost.width).toBeLessThanOrEqual(4096);
    expect(ghost.height).toBeLessThanOrEqual(4096);
    expect(ghost.width * ghost.height).toBeLessThanOrEqual(4_000_000);
    // shown at the figure's size at this zoom (400 × 300 points at 200 px a point), only drawn more coarsely
    expect(parseFloat(ghost.style.width)).toBe(80000);
    expect(parseFloat(ghost.style.height)).toBe(60000);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(await pending).toBeNull();
  });

  it('Copy All reports Copy Failed when the clipboard write is refused', async () => {
    // NaCl: MW 58.44 g/mol (PubChem CID 5234).
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(() => Promise.reject(new Error('Clipboard blocked'))) },
      configurable: true,
    });
    const pane = new LabCalculatorPane({ look: 'standard' });
    void pane.show({ label: 'NaCl', mw: 58.44 });
    const root = pane.box.el;
    openCalcTab(root, 'Amounts');
    const mmolIn = inputByLabel(root, 'Known amount');
    mmolIn.value = '1';
    mmolIn.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('.calc-save-btn')!.click();

    const copyAllBtn = [...root.querySelectorAll<HTMLButtonElement>('.calc-history-tools button')]
      .find((b) => b.textContent === 'Copy All')!;
    copyAllBtn.click();
    await tick(2);
    expect(copyAllBtn.textContent).toBe('Copy Failed');
  });
});
