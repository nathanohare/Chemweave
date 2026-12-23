// @vitest-environment jsdom
//
// Lows of the Canvas's windows, calculators and schemes (coordinators #1365). Each failed before its fix.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { solutionMass } from '../src/chem/lab-calc';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { ArrangeDialog } from '../src/ui/arrange-dialog';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { keyBoard } from '../src/ui/key-board';
import { DEFAULT_KEYS, keymap } from '../src/editor/keymap';
import { ToolboxEditor } from '../src/ui/toolbox-editor';
import { defaultToolboxes, withGrid } from '../src/ui/toolboxes';
import { arrowHit, arrowPoints, gluePoint, portNear } from '../src/objects';
import { stepMembers } from '../src/chem/species';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { applyArrange } from '../src/chem/scheme-arrange';
import { fitArrowToText } from '../src/chem/arrow-text';
import { arrangeSmart, insertSlot, makeSmart, readSmart } from '../src/chem/smart-scheme';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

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
  for (const el of document.querySelectorAll('dialog, .float-box, .text-menu')) el.remove();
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

// Lab Calculator Make a Solution rejects zero and negative physical quantities
describe('Lab Calculator rejects negative or zero physical quantities in Make a Solution', () => {
  it('returns NaN from solutionMass and leaves Weigh out blank and unsaveable for negative inputs', () => {
    // Sodium chloride molar mass 58.44 g/mol (CRC Handbook of Chemistry and Physics).
    expect(Number.isFinite(solutionMass(-0.1, 100, 58.44))).toBe(false);
    expect(Number.isFinite(solutionMass(0.1, -100, 58.44))).toBe(false);
    expect(Number.isFinite(solutionMass(-0.1, -100, 58.44))).toBe(false);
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

// Lab Calculator switching layout preserves entered dilution values
describe('Lab Calculator preserves typed dilution values across layout changes', () => {
  it('keeps Stock V1 typed in Standard or Compact view when switching into Guided view', () => {
    // No source needed: c1*V1 = c2*V2 pure dilution arithmetic.
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root = pane.box.el;
    document.body.append(root);
    root.querySelectorAll<HTMLButtonElement>('[role=tab]')[2].click();
    const v1 = [...root.querySelectorAll<HTMLElement>('.calc-dl-grid label.calc-row')]
      .find((r) => r.textContent?.includes('Stock volume'))!.querySelector('input')!;
    v1.value = '25';
    v1.dispatchEvent(new Event('input', { bubbles: true }));
    expect(v1.value).toBe('25');

    pane.setLook('guided');
    expect(v1.value).toBe('25');
  });
});

describe('Lab Calculator layouts and four typed dilution values', () => {
  // (no source needed: which boxes keep what was typed)
  const open = (look: 'standard' | 'compact' | 'guided') => {
    const pane = new LabCalculatorPane({ look });
    const root = pane.box.el;
    document.body.append(root);
    root.querySelectorAll<HTMLButtonElement>('[role=tab]')[2].click();
    const boxes = [...root.querySelectorAll<HTMLInputElement>('.calc-dl-grid label.calc-row input')];
    const type = (i: number, v: string) => { boxes[i].value = v; boxes[i].dispatchEvent(new Event('input', { bubbles: true })); };
    return { pane, boxes, type };
  };
  it('Guided view leaves all four as typed, and works one out again once another is typed', () => {
    const { pane, boxes, type } = open('standard');
    expect(boxes).toHaveLength(4);
    ['1', '10', '0.1'].forEach((v, i) => type(i, v));
    const solved = boxes.findIndex((b) => b.closest('.calc-answer'));
    expect(solved).toBe(3);
    type(3, '50');
    pane.setLook('guided');
    expect(boxes.map((b) => Number(b.value))).toEqual([1, 10, 0.1, 50]);
    const free = boxes.findIndex((b) => !b.readOnly);
    type(free, boxes[free].value);
    expect(boxes.filter((b) => b.closest('.calc-answer'))).toHaveLength(1);
  });
  it('keeps the values typed from Compact to Guided and back', () => {
    const { pane, boxes, type } = open('compact');
    type(0, '1'); type(1, '10');
    pane.setLook('guided');
    expect(boxes.slice(0, 2).map((b) => b.value)).toEqual(['1', '10']);
    pane.setLook('compact');
    expect(boxes.slice(0, 2).map((b) => b.value)).toEqual(['1', '10']);
  });
});

// Knowledge Base active structure search includes newly imported compounds
describe('Knowledge Base active structure search includes newly imported compounds', () => {
  it('shows matching SMILES rows immediately after importing a personal table during an active SMILES search', async () => {
    let stored = '[]';
    // Acetone SMILES CC(=O)C (PubChem CID 180); butan-2-one SMILES CCC(=O)C (PubChem CID 6569).
    const canon = (s: string) => (s === 'O=C(C)C' ? 'CC(C)=O' : s);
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
    search.value = 'CC(C)=O';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(20);

    const importing = (kb as unknown as { importTable(): Promise<void> }).importTable();
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('dialog.ask form')!;
    form.querySelector<HTMLInputElement>('[data-field=title] input')!.value = 'My Ketones';
    form.querySelector<HTMLTextAreaElement>('[data-field=paste] textarea')!.value = 'Name,SMILES\nAcetone,O=C(C)C\nButanone,CCC(C)=O';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await importing;

    await vi.waitFor(() => expect(document.querySelector('dialog.kb-window .kb-main')?.textContent).toContain('Acetone'), { timeout: 4000 });
    const bodyText = document.querySelector('dialog.kb-window .kb-main')?.textContent ?? '';
    expect(bodyText).toContain('Acetone');
    expect(bodyText).toContain('Butanone');
  });
});

// Arrange Scheme preview switching preserves unmoved structures in the selection
describe('Arrange Scheme preview switching keeps unmoved structures selected', () => {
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
    // Undo puts back what was selected before, the one that stayed put too
    ed.undo();
    expect([...ed.sel.atoms].sort((x, y) => x - y)).toEqual([...doc.atoms.keys()].sort((x, y) => x - y));
    expect(ed.sel.arrows.size).toBe(0);
  });
});

// Right-clicking a caption link targets that link rather than a different selected link
describe('Right-clicking a link targets the clicked link when another link is selected', () => {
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
    ce.contextMenu({ x: 60, y: -3 }, 0, 0);
    const removeBtn = [...document.querySelectorAll<HTMLButtonElement>('.text-menu button')]
      .find((b) => b.textContent === 'Remove Link')!;
    removeBtn.click();
    expect(ce.ed.t.runs.some((r) => r.link === 'https://a.example.org')).toBe(true);
    expect(ce.ed.t.runs.some((r) => r.link === 'https://b.example.org')).toBe(false);
  });
});

describe('Right-clicking a link inside a selection of several links', () => {
  const editor = () => {
    const host = document.createElement('div');
    document.body.append(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, s) => t.length * s * 0.5, defaultSize: 10, redraw: noop };
    return new CaptionEditor(h, { x: 0, y: 0 }, {
      runs: [{ text: 'Alpha', link: 'https://a.example.org' }, { text: ' and ' }, { text: 'Beta', link: 'https://b.example.org' }],
    }, {}, noop);
  };
  const remove = () => [...document.querySelectorAll<HTMLButtonElement>('.text-menu button')].find((b) => b.textContent === 'Remove Link')!.click();
  it('takes off the link clicked alone, the first or the last', () => {
    const last = editor();
    last.ed.select(0, 14);
    last.contextMenu({ x: 60, y: -3 }, 0, 0);
    expect([last.ed.start, last.ed.end]).toEqual([0, 14]);
    remove();
    expect(last.ed.t.runs.map((r) => r.link).filter(Boolean)).toEqual(['https://a.example.org']);
    const first = editor();
    first.ed.select(3, 14);
    first.contextMenu({ x: 21, y: -3 }, 0, 0);
    remove();
    expect(first.ed.t.runs.map((r) => r.link).filter(Boolean)).toEqual(['https://b.example.org']);
  });
});

describe('Esc given a styling under Typing text', () => {
  it('does that in a Canvas text box, and finishes the text when it has none', () => {
    const before = keymap.overrides();
    try {
      let done = 0;
      const host = document.createElement('div');
      document.body.append(host);
      const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, s) => t.length * s * 0.5, defaultSize: 10, redraw: noop };
      const ce = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'Alpha' }] }, {}, () => { done++; });
      const ta = host.querySelector('textarea')!;
      const esc = () => ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      keymap.bind('text', 'Escape', Object.values(DEFAULT_KEYS.text).find((a) => a.includes('bold'))!);
      ce.ed.select(0, 5);
      esc();
      expect(done).toBe(0);
      expect(ce.ed.t.runs[0].bold).toBe(true);
      keymap.bind('text', 'Escape', null);
      esc();
      expect(done).toBe(1);
    } finally {
      keymap.setOverrides(before);
    }
  });
});

// Visual shortcut editor forbids plain Escape bindings
describe('Visual shortcut editor marks plain Escape as reserved', () => {
  it('turns off the Esc key on the board for the Canvas', () => {
    const root = keyBoard({ mac: false, bind: noop });
    document.body.append(root);
    const escBtn = [...root.querySelectorAll<HTMLButtonElement>('.kb-key')]
      .find((b) => b.querySelector('.kb-cap')?.textContent === 'Esc')!;
    expect(escBtn.disabled).toBe(true);
  });

  it('can be given an action in a document, where the key does it, and not on the Canvas or in presentations', () => {
    const before = keymap.overrides();
    try {
      const action = Object.values(DEFAULT_KEYS.document)[0], canvas = Object.values(DEFAULT_KEYS.command)[0];
      keymap.bind('command', 'Escape', canvas);
      keymap.bind('document', 'Escape', action);
      expect(keymap.lookup('command', 'Escape')).toBeUndefined();
      expect(keymap.lookup('document', 'Escape')).toBe(action);
      // (and after a restart, from the settings)
      const kept = JSON.parse(JSON.stringify(keymap.overrides()));
      kept.command = { ...kept.command, Escape: canvas };
      keymap.setOverrides(kept);
      expect(keymap.lookup('command', 'Escape')).toBeUndefined();
      expect(keymap.lookup('document', 'Escape')).toBe(action);
      // the board lets it be picked and changed there
      const root = keyBoard({ mac: false, bind: noop });
      document.body.append(root);
      const place = [...root.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'document'))!;
      place.value = 'document';
      place.dispatchEvent(new Event('change', { bubbles: true }));
      const esc = [...root.querySelectorAll<HTMLButtonElement>('.kb-key')].find((b) => b.querySelector('.kb-cap')?.textContent === 'Esc')!;
      expect(esc.disabled).toBe(false);
      esc.click();
      expect(root.querySelector('.kb-remap')).not.toBeNull();
    } finally {
      keymap.setOverrides(before);
    }
  });
});

// ToolboxEditor ignores secondary pointers and cancels drags on dialog close
describe('Customize Toolboxes drag tracks pointerId and cancels on close', () => {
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

  it('a second finger pressing another button does not start a second drag', () => {
    const { state } = openToolbox();
    const cells = document.querySelectorAll<HTMLElement>('dialog.tbe .tbe-board .tbe-cell');
    cells[1].dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 40, clientY: 40 }));
    cells[0].dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 2, isPrimary: false, clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 900, clientY: 900 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 900, clientY: 900 }));
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
    expect(state().grids!.custom.cells.slice(0, 2)).toEqual(['pal:rings', 'cmd:a']);
    expect(document.querySelectorAll('.dragging')).toHaveLength(0);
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

// portNear prefers the frontmost shape when ports coincide
describe('portNear picks the frontmost shape on equidistant ports', () => {
  it('returns the first (top) shape when two overlapping shapes share the same connection point', () => {
    const top: Shape = { id: 10, kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 };
    const behind: Shape = { id: 20, kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 };
    const hit = portNear([top, behind], { x: 20, y: 0 }, 8);
    expect(hit?.shape).toBe(10);
    expect(hit?.port).toBe(0);
  });
});

// Joining reactants with a bond does not double their reaction contribution
describe('Joining two reactants with a bond counts the merged structure once', () => {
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
    const members = stepMembers(doc, roles, items, m);
    expect(members.filter((x) => x.role === 'Starting material')).toHaveLength(1);
  });

  it('a starting material joined to a reagent above the arrow stays the starting material, once', () => {
    const doc = new Doc();
    let a1 = 0, a2 = 0, p1 = 0, arrId = 0;
    // Single carbons (no source needed: only which role each structure has).
    doc.edit('Setup', () => {
      a1 = doc.addAtom(0, 0, 6).id;
      a2 = doc.addAtom(70, -20, 6).id;
      p1 = doc.addAtom(120, 0, 6).id;
      arrId = doc.addArrow({
        tail: { x: 50, y: 0 }, head: { x: 95, y: 0 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        step: { reactants: ['a' + a1], products: ['a' + p1], above: ['a' + a2], below: [], manual: true },
      }).id;
      doc.addBond(a1, a2, 1);
    });
    const roles = rolesOf(doc.arrows.get(arrId)!, schemeItems(doc, plainMeasure(doc)), doc.style.bondLength, doc);
    expect(roles.reactants).toEqual(['a' + a1]);
    expect(roles.above).toEqual([]);
  });
});

// Elbow connectors leave square to the side of a turned shape
describe('Elbow connectors stuck to turned shapes', () => {
  const LINE = { elbow: true, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
  /** A square turned a quarter clockwise, its top side now facing right, and an elbow from that side. */
  const turned = (): Doc => {
    const doc = new Doc();
    doc.bulk(() => {
      const s = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 140, y2: 140, rot: 90 });
      doc.addArrow({ ...LINE, tail: gluePoint(s, 0), head: { x: 220, y: 180 }, from: { shape: s.id, port: 0 } });
    });
    return doc;
  };

  it('the line leaves to the right, out of the side it is stuck to, and is picked and measured there', () => {
    const doc = turned(), r = [...doc.arrows.values()][0];
    const pts = arrowPoints(r, 24, () => 90);
    expect(pts[0].x).toBeCloseTo(140, 5);
    expect(pts[0].y).toBeCloseTo(120, 5);
    // no source needed: geometry; the first leg keeps the height of the point it leaves, going right
    expect(pts[1].y).toBeCloseTo(120, 5);
    expect(pts[1].x).toBeGreaterThan(140);
    expect(arrowHit(r, { x: 146, y: 120 }, 2, () => 90)).toBe(true);
    // (the drawing's extent: the shape's top edge, not a stub above it)
    expect(doc.bounds()!.y1).toBeGreaterThan(98);
  });

  it('a slide saved with one has the same line, and opens with both ends where they were', async () => {
    const save = async (doc: Doc) => {
      const data: DeckData = { size: { w: 960, h: 540 }, master: Deck.design(new Doc(), { w: 960, h: 540 }).master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] };
      return unzipSync(await writePptx(data, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));
    };
    const doc = turned(), r = [...doc.arrows.values()][0];
    const parts = await save(doc);
    const slide = strFromU8(parts['ppt/slides/slide1.xml']);
    const cx = /<p:cxnSp>.*?<\/p:cxnSp>/s.exec(slide)?.[0] ?? '';
    // right, then down: PowerPoint's bentConnector2 turns no quarter (ECMA-376 Part 1, 20.1.9.18 presetGeom)
    expect(cx).toContain('prst="bentConnector');
    const top = Number(/<a:off x="-?\d+" y="(-?\d+)"/.exec(cx)![1]) / 12700;
    expect(top).toBeGreaterThan(110);
    const back = readPptx(zipSync(parts)).slides[0].contents.arrows[0];
    for (const [got, was] of [[back.tail, r.tail], [back.head, r.head]]) {
      expect(got.x).toBeCloseTo(was.x, 1);
      expect(got.y).toBeCloseTo(was.y, 1);
    }
  });
});

// Clean Up Reaction moves brackets and shapes drawn around a structure
describe('Clean Up Reaction moves repeat, polymer and unlabeled brackets and enclosing shapes', () => {
  it('carries polymer brackets, unlabeled brackets and a surrounding box with the shifted product structure', () => {
    const doc = new Doc();
    let pAtom = 0, polyL = 0, polyR = 0, unlPair = 0, boxId = 0, arrId = 0;
    // Two ethane molecules in a step, with brackets and a box around the product (PubChem CID 6324).
    doc.edit('Reaction', () => {
      const r1 = doc.addAtom(0, 0, 6), r2 = doc.addAtom(14.4, 0, 6);
      doc.addBond(r1.id, r2.id, 1);
      arrId = doc.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 95, y: 0 },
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

  it('a box round the whole step and a locked box stay where they are', () => {
    const doc = new Doc();
    let step = 0, held = 0, open = 0;
    // Ethane twice (PubChem CID 6324).
    doc.edit('Reaction', () => {
      doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(14.4, 0, 6).id, 1);
      doc.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 95, y: 0 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      });
      doc.addBond(doc.addAtom(130, 0, 6).id, doc.addAtom(144.4, 0, 6).id, 1);
      step = doc.addShape({ kind: 'rect', x1: -30, y1: -40, x2: 180, y2: 40 }).id;
      held = doc.addShape({ kind: 'rect', x1: 118, y1: -16, x2: 156, y2: 16, locked: true }).id;
      open = doc.addShape({ kind: 'oval', x1: 116, y1: -18, x2: 158, y2: 18 }).id;
    });
    const m = plainMeasure(doc);
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    expect(doc.shapes.get(step)!.x1).toBe(-30);
    expect(doc.shapes.get(held)!.x1).toBe(118);
    // (the oval that is not locked goes with the product)
    expect(Math.abs(doc.shapes.get(open)!.x1 - 116)).toBeGreaterThan(1);
  });
});

// What counts as drawn round a structure (ethane, PubChem CID 6324, twice in a step; no other chemistry)
describe('Clean Up Reaction leaves shapes that are not drawn round one structure', () => {
  /** A step with the product's shapes from `add`; how far each went, and the product. */
  function cleaned(add: (doc: Doc, product: number[]) => number[]): { moved: number[]; product: number } {
    const doc = new Doc();
    let ids: number[] = [], p: number[] = [];
    doc.edit('Reaction', () => {
      doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(14.4, 0, 6).id, 1);
      doc.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 95, y: 0 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      });
      p = [doc.addAtom(130, 0, 6).id, doc.addAtom(144.4, 0, 6).id];
      doc.addBond(p[0], p[1], 1);
      ids = add(doc, p);
    });
    const at = ids.map((id) => doc.shapes.get(id)!.x1), x = doc.atoms.get(p[0])!.x;
    const m = plainMeasure(doc);
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    const product = doc.atoms.get(p[0])!.x - x;
    expect(Math.abs(product)).toBeGreaterThan(1);
    return { moved: ids.map((id, i) => doc.shapes.get(id)!.x1 - at[i]), product };
  }
  const rect = { kind: 'rect' as const, x1: 118, y1: -16, x2: 156, y2: 16 };

  it('a panel behind the product, a hidden box and a box grouped with something else stay; a mark on one atom goes', () => {
    const { moved, product } = cleaned((doc) => [
      doc.addShape({ kind: 'rect', x1: 110, y1: -300, x2: 600, y2: 300 }).id,
      doc.addShape({ ...rect, hidden: true }).id,
      doc.addShape({ ...rect, grp: 7 }).id,
      doc.addShape({ kind: 'rect', x1: 400, y1: 0, x2: 420, y2: 10, grp: 7 }).id,
      doc.addShape({ kind: 'oval', x1: 125, y1: -5, x2: 135, y2: 5 }).id,
    ]);
    expect(moved.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(moved[4]).toBeCloseTo(product, 6);
  });

  it('a box grouped with a note that stands elsewhere stays with it, and one grouped with its structure and the label tied to that goes', () => {
    const note = cleaned((doc) => {
      doc.addCaption({ x: 137, y: 90, runs: [{ text: 'see note' }], justify: 'center', grp: 5 });
      return [doc.addShape({ ...rect, grp: 5 }).id];
    });
    expect(note.moved).toEqual([0]);
    const label = cleaned((doc, p) => {
      for (const id of p) doc.updateAtom(id, { grp: 5 });
      doc.addCaption({ x: 137, y: 30, runs: [{ text: '2' }], justify: 'center', grp: 5, attach: { atoms: [...p], side: 'below', gap: 5, shift: 0, role: 'label' } });
      return [doc.addShape({ ...rect, grp: 5 }).id];
    });
    expect(label.moved[0]).toBeCloseTo(label.product, 6);
  });

  it('a box grouped with its own structure goes with it', () => {
    const { moved, product } = cleaned((doc, p) => {
      for (const id of p) doc.updateAtom(id, { grp: 3 });
      return [doc.addShape({ ...rect, grp: 3 }).id];
    });
    expect(moved[0]).toBeCloseTo(product, 6);
  });

  it('a box round the product and a compound written as text stays', () => {
    const { moved } = cleaned((doc) => {
      doc.addCaption({ x: 137, y: 30, runs: [{ text: 'NaCl' }], justify: 'center' });
      return [doc.addShape({ ...rect, y2: 40 }).id];
    });
    expect(moved).toEqual([0]);
  });

  it('a lone brace drawn earlier does not take a bracket of a pair, labeled or not', () => {
    for (const repeat of ['n', undefined]) {
      const { moved, product } = cleaned((doc) => [
        doc.addShape({ kind: 'bracket', bracket: 'curly', x1: 40, y1: 110, x2: 40, y2: 90 }).id,
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 125, y1: 10, x2: 125, y2: -10 }).id,
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 150, y1: -10, x2: 150, y2: 10, ...(repeat ? { repeat } : {}) }).id,
      ]);
      expect(moved[0]).toBe(0);
      expect(moved[1]).toBeCloseTo(product, 6);
      expect(moved[2]).toBeCloseTo(product, 6);
    }
  });

  it('a pair of brackets with one that is locked, or grouped with something that stays, stays whole', () => {
    for (const held of [{ locked: true }, { grp: 7 }]) {
      const { moved } = cleaned((doc) => [
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 125, y1: 10, x2: 125, y2: -10 }).id,
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 150, y1: -10, x2: 150, y2: 10, ...held }).id,
        doc.addShape({ kind: 'rect', x1: 400, y1: 0, x2: 420, y2: 10, grp: 7 }).id,
      ]);
      expect(moved).toEqual([0, 0, 0]);
    }
  });
});

describe('Shapes round a structure when something else moves it', () => {
  const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

  it('an arrow that grows to fit its text into the box round its product takes the box along', () => {
    const doc = new Doc();
    let p = 0, box = 0;
    // Ethane twice (PubChem CID 6324).
    doc.edit('Reaction', () => {
      doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(14.4, 0, 6).id, 1);
      p = doc.addAtom(130, 0, 6).id;
      doc.addBond(p, doc.addAtom(144.4, 0, 6).id, 1);
      box = doc.addShape({ kind: 'rect', x1: 100, y1: -16, x2: 175, y2: 16 }).id;
      const cap = doc.addCaption({ x: 62, y: -8, runs: [{ text: 'a long list of conditions over the arrow, in one line of text' }], justify: 'center' });
      const r = doc.addArrow({ ...LOOK, tail: { x: 30, y: 0 }, head: { x: 95, y: 0 }, step: { reactants: [], products: ['a' + p], above: ['c' + cap.id], below: [], manual: true } });
      fitArrowToText(doc, plainMeasure(doc), r);
    });
    const dx = doc.atoms.get(p)!.x - 130;
    // (so far that the longer arrow's middle is inside where the box was)
    expect(dx).toBeGreaterThan(80);
    expect(doc.shapes.get(box)!.x1 - 100).toBeCloseTo(dx, 5);
  });

  it('a Smart Scheme cycle put back round its middle takes the box round a species along', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0, box = 0, first: number[] = [];
    // Ethane four times (PubChem CID 6324).
    doc.edit('make', () => {
      const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
      first = [0, 1, 2, 3].map((i) => {
        const a = doc.addAtom(i * 120 - 7, 0).id, b = doc.addAtom(i * 120 + 7, 0).id;
        doc.addBond(a, b); sel.atoms.add(a); sel.atoms.add(b);
        return a;
      });
      for (let i = 0; i < 3; i++) sel.arrows.add(doc.addArrow({ ...LOOK, tail: { x: i * 120 + 25, y: 0 }, head: { x: i * 120 + 95, y: 0 }, step: { reactants: ['a' + first[i]], products: ['a' + first[i + 1]], above: [], below: [], manual: true } }).id);
      id = makeSmart(doc, m, sel, { layout: 'line' })!;
    });
    doc.edit('cycle', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    const at = doc.atoms.get(first[1])!;
    doc.edit('box', () => { box = doc.addShape({ kind: 'rect', x1: at.x - 12, y1: at.y - 20, x2: at.x + 32, y2: at.y + 20 }).id; });
    const before = { ...doc.atoms.get(first[1])! }, was = { ...doc.shapes.get(box)! };
    doc.edit('add', () => insertSlot(doc, m, id, 2, 'Int'));
    expect(readSmart(doc, m, id)!.slots.length).toBe(5);
    const now = doc.atoms.get(first[1])!, b = doc.shapes.get(box)!;
    expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeGreaterThan(1);
    expect(b.x1 - was.x1).toBeCloseTo(now.x - before.x, 5);
    expect(b.y1 - was.y1).toBeCloseTo(now.y - before.y, 5);
  });
});
