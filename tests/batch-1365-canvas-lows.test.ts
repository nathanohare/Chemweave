// @vitest-environment jsdom
//
// Regression tests for coordinators batch #1365 (canvas and UI review findings).
// Every test builds its own fixture and fails before the corresponding fix.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Contents, type Shape } from '../src/model';
import { ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { askEnergy } from '../src/ui/energy-dialog';
import { solutionMass } from '../src/chem/lab-calc';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { chartTab } from '../src/ui/newman-chart-tab';
import { closeSmartGallery, showSmartGallery } from '../src/ui/smart-gallery';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { Workbook, type Structure } from '../src/sheet/workbook';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { StructurePictures } from '../src/ui/structure-pictures';
import { newPlate } from '../src/design/plates';
import { askPlate } from '../src/ui/plate-dialog';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import type { Model3d } from '../src/chem/model3d-build';
import { ArrangeDialog } from '../src/ui/arrange-dialog';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { keyBoard } from '../src/ui/key-board';
import { HotkeysDialog } from '../src/ui/hotkeys-dialog';
import { keymap } from '../src/editor/keymap';
import { ToolboxEditor } from '../src/ui/toolbox-editor';
import { defaultToolboxes, withGrid } from '../src/ui/toolboxes';
import { arrowHit, arrowPoints, elbowRoute, gluePoint, portNear } from '../src/objects';
import { captionReading, chemicalCaptions, stepMembers } from '../src/chem/species';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { applyArrange } from '../src/chem/scheme-arrange';
import { fitArrowToText } from '../src/chem/arrow-text';

const noop = () => undefined;
const mockCtx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText'
    ? (s: string) => ({ width: String(s).length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'canvas' ? document.createElement('canvas')
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.open = true; this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.open = true; this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) {
    const was = this.open || this.hasAttribute('open');
    this.open = false;
    this.removeAttribute('open');
    if (was) this.dispatchEvent(new Event('close'));
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => noop }); } };
  document.elementFromPoint ??= () => null;
  Element.prototype.scrollIntoView ??= noop;
  Element.prototype.setPointerCapture ??= noop;
  Element.prototype.releasePointerCapture ??= noop;
  HTMLCanvasElement.prototype.getContext = (() => mockCtx) as never;
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
});

afterEach(() => {
  closeSmartGallery();
  for (const el of document.querySelectorAll('dialog, .float-box, .smart-gallery, .sg-backdrop, .text-menu, .v3d-menu')) el.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function makeEditor(doc = new Doc()): { doc: Doc; ed: Editor; host: HTMLDivElement } {
  const scene = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  return { doc, ed, host };
}

// 1. Energy Diagram unit conversion preserves distinct values that round alike
describe('Item 1: Energy Diagram unit round-trip keeps distinct typed values separate', () => {
  it('restores each cell to its own original typed value when two cells round to the same converted string', async () => {
    // No source needed: 52.00001 and 52.00002 kJ/mol both round to 12.4283 kcal/mol at 6 sig figs (1 kcal = 4.184 kJ, IUPAC Green Book).
    const start: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔG',
      unit: 'kJ/mol',
      paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 10 }] }],
    };
    void askEnergy(start, { w: 300, h: 180 });
    await tick();
    const dlg = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    const inputs = () => [...dlg.querySelectorAll<HTMLInputElement>('tbody input[data-g="0"]')];
    const [g0, g1] = inputs();
    g0.value = '52.00001 kJ/mol';
    g0.dispatchEvent(new Event('input', { bubbles: true }));
    g1.value = '52.00002 kJ/mol';
    g1.dispatchEvent(new Event('input', { bubbles: true }));

    const unit = dlg.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kcal/mol';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(inputs()[0].value).toBe('12.4283 kcal/mol');
    expect(inputs()[1].value).toBe('12.4283 kcal/mol');

    unit.value = 'kJ/mol';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(inputs()[0].value).toBe('52.00001 kJ/mol');
    expect(inputs()[1].value).toBe('52.00002 kJ/mol');
  });
});

// 2. Lab Calculator Make a Solution rejects zero and negative physical quantities
describe('Item 2: Lab Calculator rejects negative or zero physical quantities in Make a Solution', () => {
  it('returns NaN from solutionMass and leaves Weigh out blank and unsaveable for negative inputs', () => {
    // Sodium chloride molar mass 58.44 g/mol (CRC Handbook of Chemistry and Physics).
    expect(Number.isFinite(solutionMass(-0.1, 100, 58.44))).toBe(false);
    expect(Number.isFinite(solutionMass(0.1, -100, 58.44))).toBe(false);
    expect(Number.isFinite(solutionMass(-0.1, -100, -58.44 < 0 ? 58.44 : 0))).toBe(false);
    expect(Number.isFinite(solutionMass(0.1, 100, -58.44))).toBe(false);

    const pane = new LabCalculatorPane({ look: 'standard' });
    const root = pane.box.el;
    document.body.append(root);
    const tabs = root.querySelectorAll<HTMLButtonElement>('[role=tab]');
    tabs[1].click();
    const solRows = [...root.querySelectorAll<HTMLElement>('.calc-sol-list label.calc-row')];
    const byText = (lbl: string) => solRows.find((r) => r.textContent?.includes(lbl))!.querySelector('input')!;
    const type = (inp: HTMLInputElement, v: string) => { inp.focus(); inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
    type(byText('Concentration'), '-0.1');
    type(byText('Volume'), '-100');
    type(byText('Mol. wt.'), '58.44');
    const weighOut = root.querySelector<HTMLInputElement>('.calc-results input')!;
    const saveBtn = root.querySelector<HTMLButtonElement>('.calc-save-btn')!;
    expect(weighOut.value).toBe('');
    expect(saveBtn.disabled).toBe(true);
  });
});

// 3. Lab Calculator switching layout preserves entered dilution values
describe('Item 3: Lab Calculator preserves typed dilution values across layout changes', () => {
  it('keeps Stock V1 typed in Standard or Compact view when switching into Guided view', () => {
    // No source needed: c1*V1 = c2*V2 pure dilution arithmetic.
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root = pane.box.el;
    document.body.append(root);
    root.querySelectorAll<HTMLButtonElement>('[role=tab]')[2].click();
    const v1 = [...root.querySelectorAll<HTMLElement>('.calc-dl-grid label.calc-row')]
      .find((r) => r.textContent?.includes('V₁'))!.querySelector('input')!;
    v1.value = '25';
    v1.dispatchEvent(new Event('input', { bubbles: true }));
    expect(v1.value).toBe('25');

    pane.setLook('guided');
    expect(v1.value).toBe('25');
  });
});

// 4. Lab Calculator clears calculated equivalents when limiting reagent becomes zero
describe('Item 4: Lab Calculator clears calculated equivalents when limiting reagent becomes zero', () => {
  it('clears the calculated equivalents readout and history detail when limiting reagent is set to 0', () => {
    // No source needed: 3 mmol / 2 mmol = 1.5 equivalents by division.
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root = pane.box.el;
    document.body.append(root);
    const rowOf = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .find((r) => r.querySelector('span')!.firstChild?.textContent === label)!.querySelector('input')!;
    const type = (inp: HTMLInputElement, v: string) => { inp.focus(); inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.blur(); };
    const known = rowOf('Known amount');
    const lim = rowOf('Limiting reagent');
    const eq = rowOf('Equivalents');
    type(known, '3');
    type(lim, '2');
    expect(eq.value).toBe('1.5');

    type(lim, '0');
    expect(eq.value).toBe('');
    root.querySelector<HTMLButtonElement>('.calc-save-btn')!.click();
    expect(root.querySelector('.calc-history-list')?.textContent ?? '').not.toContain('equiv');
  });
});

// 5. Knowledge Base active structure search includes newly imported compounds
describe('Item 5: Knowledge Base active structure search includes newly imported compounds', () => {
  it('shows matching SMILES rows immediately after importing a personal table during an active SMILES search', async () => {
    let stored = '[]';
    // Ethanol SMILES CCO (PubChem CID 702); propan-1-ol SMILES CCCO (PubChem CID 1031).
    const canon = (s: string) => (s === 'OCC' ? 'CCO' : s);
    const host: KnowledgeBaseHost = {
      flash: noop,
      canonical: async (s) => canon(s.trim()),
      contains: async (q, list) => list.map((s, i) => (s.includes(q) && canon(s) !== q ? i : -1)).filter((i) => i >= 0),
      readImported: async () => stored,
      writeImported: async (j) => { stored = j; },
      pickTable: async () => null,
      copyText: async () => true,
      openUrl: noop,
    };
    const kb = new KnowledgeBaseWindow(host);
    await kb.open();
    const search = document.querySelector<HTMLInputElement>('dialog.kb-window input[type=search]')!;
    search.value = 'CCO';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(20);

    const importing = (kb as unknown as { importTable(): Promise<void> }).importTable();
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('dialog.ask form')!;
    form.querySelector<HTMLInputElement>('[data-field=title] input')!.value = 'Imported Alcohols';
    form.querySelector<HTMLTextAreaElement>('[data-field=paste] textarea')!.value = 'Name,SMILES\nEthanol,OCC\nPropanol,CCCO';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await importing;

    const bodyText = document.querySelector('dialog.kb-window .kb-main')?.textContent ?? '';
    expect(bodyText).toContain('Ethanol');
    expect(bodyText).toContain('Propanol');
  });
});

// 6. Newman Energy Chart scan info describes rigid scans accurately
describe('Item 6: Newman chart scan tooltip distinguishes rigid from relaxed scans', () => {
  it('describes a rigid scan when relaxation fell back to rigid rotation', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    const tab = chartTab(page, {
      pairs: async () => [{ label: 'CH3 and CH3', a: 0, d: 3 }],
      scan: async () => ({ relaxed: false, method: 'MMFF94s+, rigid scan' }),
      paint: noop,
      copy: noop,
    }, { step: 15, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'mmff', layout: 'rows' }, () => false, false, noop);
    tab.open();
    await tick(10);
    const tip = page.querySelector<HTMLElement>('.info-icon')?.getAttribute('aria-label') ?? '';
    expect(tip).toContain('A rigid scan in 15° steps');
    expect(tip).not.toContain('A relaxed scan');
  });
});

// 7. Smart Scheme Studio Delete key does not delete underlying Canvas selection
describe('Item 7: Smart Scheme gallery traps Delete and Backspace from reaching the canvas', () => {
  it('keeps the selected structure in the drawing when Delete is pressed on a gallery tile', async () => {
    const { doc, ed } = makeEditor();
    // Ethane two-carbon skeleton (PubChem CID 6324).
    let a1 = 0;
    doc.edit('Build', () => { a1 = doc.addAtom(0, 0, 6).id; doc.addBond(a1, doc.addAtom(20, 0, 6).id, 1); });
    ed.selectThese({ atoms: new Set([a1]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    void showSmartGallery({
      anchor: null,
      work: { left: 0, top: 0, right: 800 },
      preview: () => '<svg xmlns="http://www.w3.org/2000/svg"/>',
      selected: 1,
      canConvert: true,
      styleKey: 'batch-1365',
    });
    await tick(5);
    const tile = document.querySelector<HTMLButtonElement>('.smart-gallery button.sg-tile')!;
    tile.focus();
    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    expect(doc.atoms.size).toBe(2);
  });
});

// 8. Dense structure sheets (>800 visible structures) settle instead of redrawing forever
describe('Item 8: Dense structure sheets settle when visible structures exceed cache capacity', () => {
  it('paints every visible structure cell and stops queueing animation frames past 800 structures', () => {
    let frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(900);
    try {
      const wb = new Workbook(['Library']);
      const sh = wb.sheets[0];
      const dummy = { atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] } as unknown as Contents;
      // 30 rows × 28 cols = 840 visible cells (> StructurePictures's 800-bitmap cap).
      wb.edit('populate', () => {
        for (let c = 0; c < 28; c++) sh.colWidths.set(c, 36);
        for (let r = 0; r < 30; r++) {
          sh.rowHeights.set(r, 26);
          for (let c = 0; c < 28; c++) sh.setStructure(r, c, dummy);
        }
      });
      // Simulate StructurePictures's FIFO cap of 800 bitmaps.
      const bitmaps = new Map<number, HTMLCanvasElement>();
      let created = 0;
      const host = new Proxy({
        structureBox: () => ({ w: 20, h: 20 }),
        structureBitmap: (s: Structure, scale: number) => {
          const hit = bitmaps.get(s.id);
          if (hit) return hit;
          if (scale >= 0) return null;
          created++;
          const cv = document.createElement('canvas');
          bitmaps.set(s.id, cv);
          while (bitmaps.size > 800) bitmaps.delete(bitmaps.keys().next().value!);
          return cv;
        },
      } as Partial<SheetViewHost>, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => false) }) as SheetViewHost;
      expect(StructurePictures).toBeDefined();
      const root = document.createElement('div');
      document.body.append(root);
      const view = new SheetView(root, host);
      view.show(wb);
      let steps = 0;
      while (frames.length && steps < 300) {
        const batch = frames;
        frames = [];
        for (const cb of batch) cb(0);
        steps++;
      }
      expect(frames).toHaveLength(0);
      expect(created).toBe(840);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// 9. TLC co-spot preserves decimal-comma Rf values
describe('Item 9: TLC co-spot preserves decimal-comma Rf inputs', () => {
  it('combines 0,45 and 0,20 into 0.45 and 0.20 instead of splitting at decimal commas', async () => {
    // No source needed: synthetic TLC Rf ratios between 0 and 1.
    const plate = { ...newPlate('tlc', 14.4), lanes: [{ label: 'SM', marks: '0.45' }, { label: 'Rxn', marks: '0.20' }] };
    const pending = askPlate('tlc', plate, 14.4);
    await tick();
    const dlg = document.querySelector<HTMLDialogElement>('dialog.plate-dialog')!;
    const rfs = [...dlg.querySelectorAll<HTMLInputElement>('.plate-rf-in')];
    rfs[0].value = '0,45';
    rfs[0].dispatchEvent(new Event('input', { bubbles: true }));
    rfs[1].value = '0,20';
    rfs[1].dispatchEvent(new Event('input', { bubbles: true }));
    dlg.querySelector<HTMLButtonElement>('[data-act=co]')!.click();
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const res = await pending;
    const co = res!.lanes.find((l) => l.label === 'co')!;
    expect(co.marks).toBe('0.45, 0.20');
  });
});

// 10. Quantum-chemistry export rejects impossible spin states
describe('Item 10: 3-D Viewer Gaussian/ORCA Input rejects impossible spin states', () => {
  it('refuses a doublet on 10-electron neutral water and refuses charges exceeding total electrons', async () => {
    // Water H2O has Z = 8 + 1 + 1 = 10 electrons at charge 0 (closed-shell singlet, 2S+1 = 1; textbook).
    const h2o: Model3d = {
      atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
      bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
      conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, 0.93, 0], energy: 0 }],
    };
    const flash = vi.fn();
    const saveFiles = vi.fn(async () => 'water.inp');
    const v = new Viewer3d(flash);
    v.tools = {
      search: vi.fn(),
      stop: vi.fn(),
      prefs: { xtb: { exe: 'xtb', solvent: '', opt: true, count: 5 }, qm: {}, save: vi.fn() },
      saveFiles,
    } as unknown as ConformerTools;
    v.show(h2o, 'Water', noop);

    const tryQm = async (charge: string, mult: string) => {
      const p = (v as unknown as { exportQm(): Promise<void> }).exportQm();
      await tick(5);
      const d = document.querySelector<HTMLDialogElement>('dialog.ask')!;
      d.querySelector<HTMLInputElement>('[data-field=charge] input')!.value = charge;
      d.querySelector<HTMLInputElement>('[data-field=mult] input')!.value = mult;
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await p;
    };

    await tryQm('0', '2');
    expect(saveFiles).not.toHaveBeenCalled();
    expect(flash.mock.calls.at(-1)?.[0]).toMatch(/even number of electrons/);

    await tryQm('12', '1');
    expect(saveFiles).not.toHaveBeenCalled();
    expect(flash.mock.calls.at(-1)?.[0]).toMatch(/removes more electrons/);
  });
});

// 11. Arrange Scheme preview switching preserves unmoved structures in the selection
describe('Item 11: Arrange Scheme preview switching keeps unmoved structures selected', () => {
  it('keeps both selected structures when previewing Line (where the first stays put) and then Cycle', () => {
    const { doc, ed } = makeEditor();
    let a1 = 0, b1 = 0;
    // Two ethane fragments placed in line so the left one needs zero shift in Line layout (PubChem CID 6324).
    doc.edit('Build', () => {
      const x1 = doc.addAtom(0, 0, 6), x2 = doc.addAtom(14.4, 0, 6);
      doc.addBond(x1.id, x2.id, 1);
      const y1 = doc.addAtom(180, 30, 6), y2 = doc.addAtom(194.4, 30, 6);
      doc.addBond(y1.id, y2.id, 1);
      a1 = x1.id; b1 = y1.id;
    });
    ed.selectThese({
      atoms: new Set([...doc.fragmentOf(a1), ...doc.fragmentOf(b1)]),
      bonds: new Set(doc.bonds.keys()),
      captions: new Set(), arrows: new Set(), shapes: new Set(),
    });
    new ArrangeDialog({ apply: (o) => ed.arrangeScheme(o), undo: () => ed.undo() }).open();
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('dialog.arrange-dialog .arrange-tile')];
    tiles[0].click(); // Line
    tiles[4].click(); // Catalytic cycle
    const status = document.querySelector<HTMLElement>('dialog.arrange-dialog .name-status')!;
    expect(status.textContent).toBe('');
    expect(ed.sel.atoms.has(a1)).toBe(true);
    expect(ed.sel.atoms.has(b1)).toBe(true);
  });
});

// 12. Right-clicking a caption link targets that link rather than a different selected link
describe('Item 12: Right-clicking a link targets the clicked link when another link is selected', () => {
  it('removes only the right-clicked second link while the first link was selected', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, s) => t.length * s * 0.5, defaultSize: 10, redraw: noop };
    const ce = new CaptionEditor(h, { x: 0, y: 0 }, {
      runs: [
        { text: 'Alpha', link: 'https://a.example.org', color: '#0563c1', underline: true },
        { text: ' and ' },
        { text: 'Beta', link: 'https://b.example.org', color: '#0563c1', underline: true },
      ],
    }, {}, noop);
    // Select "Alpha" (offsets 0..5), then right-click on "Beta" (characters 10..14 -> x around 60).
    ce.ed.select(0, 5);
    ce.contextMenu({ x: 60, y: 5 }, 0, 0);
    const removeBtn = [...document.querySelectorAll<HTMLButtonElement>('.text-menu button')]
      .find((b) => b.textContent === 'Remove Link')!;
    removeBtn.click();
    expect(ce.ed.t.runs.some((r) => r.link === 'https://a.example.org')).toBe(true);
    expect(ce.ed.t.runs.some((r) => r.link === 'https://b.example.org')).toBe(false);
  });
});

// 13. Visual shortcut editor forbids plain Escape bindings
describe('Item 13: Visual shortcut editor marks plain Escape as reserved', () => {
  it('disables the plain Esc key on the visual board and refuses binding Escape in keymap', () => {
    const root = keyBoard({ mac: false, bind: noop });
    document.body.append(root);
    const escBtn = [...root.querySelectorAll<HTMLButtonElement>('.kb-key')]
      .find((b) => b.querySelector('.kb-cap')?.textContent === 'Esc')!;
    expect(escBtn.disabled).toBe(true);
    escBtn.click();
    expect(root.querySelector('.kb-remap')).toBeNull();
    expect(HotkeysDialog).toBeDefined();
    keymap.bind('command', 'Escape', 'command undo');
    expect(keymap.lookup('command', 'Escape')).toBeUndefined();
  });
});

// 14 & 15. ToolboxEditor ignores secondary pointers and cancels drags on dialog close
describe('Items 14 & 15: Customize Toolboxes drag tracks pointerId and cancels on close', () => {
  function openToolbox() {
    const grid = { cols: 4, rows: 2, cells: ['pal:rings', 'cmd:a', null, null, null, null, null, null] };
    let st = withGrid(defaultToolboxes(), 'custom', grid);
    st = { ...st, flyouts: { ...st.flyouts, rings: ['bond', 'erase'] } };
    const ed = new ToolboxEditor({
      get: () => st,
      set: (s) => { st = s; },
      catalogue: () => [],
      describe: (key) => ({ key, label: key }),
      title: () => 'Custom Toolbox',
      given: () => [],
      palette: (id) => (id === 'rings' ? { title: 'Rings' } : null),
      flyGrid: () => ({ cols: 2, rows: 1, cells: [...(st.flyouts?.rings ?? [])] }),
      newPlace: () => ({ x: 0, y: 0 }),
    });
    ed.open('custom');
    return { ed, state: () => st };
  }

  it('ignores pointermove and pointerup from a second pointerId while a drag is active', () => {
    const { state } = openToolbox();
    const cells = document.querySelectorAll<HTMLElement>('dialog.tbe .tbe-board .tbe-cell');
    const second = cells[1];
    second.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 40, clientY: 40 }));
    // A second finger/pointer lifts far outside the board: must not remove cell 1.
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 900, clientY: 900 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 900, clientY: 900 }));
    expect(state().grids!.custom.cells[1]).toBe('cmd:a');
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
  });

  it('cancels an active folder drag when the dialog closes so releasing outside leaves the parent grid intact', () => {
    const { state } = openToolbox();
    // Click cell 0 (pal:rings) to open the fly-out folder.
    const first = document.querySelectorAll<HTMLElement>('dialog.tbe .tbe-board .tbe-cell')[0];
    first.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 10, clientY: 10 }));
    // Start dragging cell 1 inside the fly-out, close the dialog, then release far outside.
    const folderCell = document.querySelectorAll<HTMLElement>('dialog.tbe .tbe-board .tbe-cell')[1];
    folderCell.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 500, clientY: 500 }));
    document.querySelector<HTMLDialogElement>('dialog.tbe')!.close();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 500, clientY: 500 }));
    expect(state().grids!.custom.cells[1]).toBe('cmd:a');
  });
});

// 16. portNear prefers the frontmost shape when ports coincide
describe('Item 16: portNear picks the frontmost shape on equidistant ports', () => {
  it('returns the first (top) shape when two overlapping shapes share the same connection point', () => {
    const top: Shape = { id: 10, kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 };
    const behind: Shape = { id: 20, kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 };
    const hit = portNear([top, behind], { x: 20, y: 0 }, 8);
    expect(hit?.shape).toBe(10);
    expect(hit?.port).toBe(0);
  });
});

// 17. Joining reactants with a bond does not double their reaction contribution
describe('Item 17: Joining two reactants with a bond counts the merged structure once', () => {
  it('emits one starting-material member after two reactant fragments are joined by a bond', () => {
    const doc = new Doc();
    let a1 = 0, a2 = 0, p1 = 0, arrId = 0;
    // Two separate single-carbon reactants joined into ethane (PubChem CID 6324).
    doc.edit('Setup', () => {
      a1 = doc.addAtom(0, 0, 6).id;
      a2 = doc.addAtom(20, 0, 6).id;
      p1 = doc.addAtom(120, 0, 6).id;
      arrId = doc.addArrow({
        tail: { x: 50, y: 0 }, head: { x: 95, y: 0 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        step: { reactants: ['a' + a1, 'a' + a2], products: ['a' + p1], above: [], below: [], manual: true },
      }).id;
      doc.addBond(a1, a2, 1);
    });
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const roles = rolesOf(doc.arrows.get(arrId)!, items, doc.style.bondLength, doc);
    expect(roles.reactants).toHaveLength(1);
    const members = stepMembers(doc, doc.arrows.get(arrId)!.step!, items, m);
    expect(members.filter((x) => x.role === 'Starting material')).toHaveLength(1);
  });
});

// 18. Hidden chemical captions do not contribute to exported chemistry
describe('Item 18: Hidden chemical captions are excluded from chemistry readings', () => {
  it('returns null species for a forced-chemical caption hidden in the Selection Pane', () => {
    const doc = new Doc();
    // Tetrafluoroborate BF4- formula text (IUPAC nomenclature).
    let id = 0;
    doc.edit('Caption', () => {
      id = doc.addCaption({ x: 0, y: 0, runs: [{ text: 'BF4-' }], justify: 'left', chem: true, hidden: true }).id;
    });
    expect(captionReading(doc, doc.captions.get(id)!).species).toBeNull();
    expect(chemicalCaptions(doc).size).toBe(0);
  });
});

// 19. Elbow connectors leave perpendicular to rotated shapes
describe('Item 19: Elbow connectors route outward from rotated shapes', () => {
  it('steps rightward (+x) from port 0 when the source rectangle is rotated 90° clockwise', () => {
    const doc = new Doc();
    let sid = 0, aid = 0;
    doc.edit('Elbow', () => {
      const s = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40, rot: 90 });
      sid = s.id;
      const tail = gluePoint(s, 0); // rotated top side now sits at (40, 20), facing +x
      aid = doc.addArrow({
        tail, head: { x: 120, y: 80 },
        from: { shape: sid, port: 0 },
        elbow: true,
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      }).id;
    });
    const r = doc.arrows.get(aid) as Arrow;
    const shapeOf = (id: number) => doc.shapes.get(id);
    const pts = elbowRoute(r, shapeOf);
    expect(pts[0]).toEqual({ x: 40, y: 20 });
    // First segment must head outward in +x (y stays 20, x > 40), not upward in -y!
    expect(pts[1].y).toBeCloseTo(20, 5);
    expect(pts[1].x).toBeGreaterThan(40);
    expect(arrowPoints(r, 24, shapeOf)).toEqual(pts);
    expect(arrowHit(r, { x: 46, y: 20 }, 2, shapeOf)).toBe(true);
  });
});

// 22. Clean Up Reaction moves brackets and shapes drawn around a structure
describe('Item 22: Clean Up Reaction moves repeat, polymer and unlabeled brackets and enclosing shapes', () => {
  it('carries polymer brackets, unlabeled brackets and a surrounding box with the shifted product structure', () => {
    const doc = new Doc();
    let pAtom = 0, polyL = 0, polyR = 0, unlPair = 0, boxId = 0, arrId = 0;
    // Two ethane molecules in a step, with brackets and a box around the product (PubChem CID 6324).
    doc.edit('Reaction', () => {
      const r1 = doc.addAtom(0, 0, 6), r2 = doc.addAtom(14.4, 0, 6);
      doc.addBond(r1.id, r2.id, 1);
      arrId = doc.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 70, y: 0 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      }).id;
      const p1 = doc.addAtom(130, 0, 6), p2 = doc.addAtom(144.4, 0, 6);
      doc.addBond(p1.id, p2.id, 1);
      pAtom = p1.id;
      polyL = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 125, y1: 10, x2: 125, y2: -10 }).id;
      polyR = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 150, y1: -10, x2: 150, y2: 10, repeat: 'n' }).id;
      unlPair = doc.addShape({ kind: 'bracket', bracket: 'round', pair: true, x1: 122, y1: 12, x2: 122, y2: -12 }).id;
      boxId = doc.addShape({ kind: 'rect', x1: 118, y1: -16, x2: 156, y2: 16 }).id;
    });
    const m = plainMeasure(doc);
    const beforeX = doc.atoms.get(pAtom)!.x;
    const plan = planCleanUp(doc, m)!;
    expect(plan).not.toBeNull();
    applySchemePlan(doc, m, plan);
    const dx = doc.atoms.get(pAtom)!.x - beforeX;
    expect(Math.abs(dx)).toBeGreaterThan(1);
    expect(doc.shapes.get(polyL)!.x1).toBeCloseTo(125 + dx, 5);
    expect(doc.shapes.get(polyR)!.x1).toBeCloseTo(150 + dx, 5);
    expect(doc.shapes.get(unlPair)!.x1).toBeCloseTo(122 + dx, 5);
    expect(doc.shapes.get(boxId)!.x1).toBeCloseTo(118 + dx, 5);

    // Sibling paths: Arrange Scheme and fitArrowToText also carry the structure's shapes.
    const baseBoxX = doc.shapes.get(boxId)!.x1;
    applyArrange(doc, m, { shifts: new Map([['a' + pAtom, { x: 25, y: 0 }]]), arrows: new Map(), added: [], removed: [] });
    expect(doc.shapes.get(boxId)!.x1).toBeCloseTo(baseBoxX + 25, 5);
    const beforeFitX = doc.shapes.get(boxId)!.x1;
    const beforeAtomFitX = doc.atoms.get(pAtom)!.x;
    doc.edit('Condition', () => {
      const cap = doc.addCaption({ x: 50, y: -12, runs: [{ text: 'Pd(PPh3)4, K2CO3, dioxane/H2O, 80 °C, 12 h' }], justify: 'center' });
      const r = doc.arrows.get(arrId)!;
      doc.updateArrow(arrId, { step: { reactants: [], products: ['a' + pAtom], above: ['c' + cap.id], below: [], manual: true } });
      fitArrowToText(doc, m, doc.arrows.get(arrId) ?? r);
    });
    expect(doc.shapes.get(boxId)!.x1 - beforeFitX).toBeCloseTo(doc.atoms.get(pAtom)!.x - beforeAtomFitX, 5);
  });
});
