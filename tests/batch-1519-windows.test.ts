// @vitest-environment jsdom
//
// Diagram windows (Energy Diagram, Geometry View, MO Diagram, Newman Projection, Equation) and the
// number boxes' − and + buttons. Energies, geometries and file names here are made-up placeholders
// for how the windows behave, not chemistry; what is chemistry says where it comes from.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Doc } from '../src/model';
import { arrowGaps, autoArrowGap } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import type { QmAtom } from '../src/chem/qm-output';
import { defaultMaster } from '../src/deck/deck';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { soundContents } from '../src/io/clip-check';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { energyAutoLook, energyZero, geomBestRotation, geomSpec, putEnergy, type EnergyData, type EnergyPath } from '../src/design/energy';
import { DEFAULT_NEWMAN_PREFS } from '../src/design/newman-prefs';
import { newPlate, type PlateData } from '../src/design/plates';
import { moCounts, moSides, setSides } from '../src/design/mo';
import { atomPoints } from '../src/design/xray';
import { STYLE_PRESETS } from '../src/drawing-styles';
import { ask } from '../src/ui/ask';
import { askCrystal } from '../src/ui/crystal-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';
import { askEnergy } from '../src/ui/energy-dialog';
import { askEquation } from '../src/ui/equation-dialog';
import { askGeomView } from '../src/ui/geom-view-dialog';
import { askMo } from '../src/ui/mo-dialog';
import { askNewman, type NewmanChoice, type NewmanHost } from '../src/ui/newman-dialog';
import { newmanSettings } from '../src/ui/newman-settings';
import { setAutoNumber } from '../src/ui/num-range';
import { dialogChanged, watchOutsideClick } from '../src/ui/outside-click';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { StylePanel } from '../src/ui/style-panel';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  // (watched for changes as the program does for every window: src/ui/modal-guard.ts)
  dlg.showModal = function (this: HTMLDialogElement) { watchOutsideClick(this); this.setAttribute('open', ''); };
  dlg.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));
const press = (el: Element, key: string, more: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  el.dispatchEvent(e);
  return e;
};
const dialog = (cls: string) => [...document.querySelectorAll<HTMLDialogElement>(`dialog.${cls}`)].pop()!;
const submit = (d: Element) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
const pick = (d: Element, name: string, value: string) => {
  const s = d.querySelector<HTMLSelectElement>(`select[name=${name}]`)!;
  s.value = value;
  fire(s, 'change');
};

// ---- Energy Diagram ---------------------------------------------------------------------------

const energy = (points: EnergyPath['points'], more: Partial<EnergyData> = {}): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: true, w: 300, h: 180,
  paths: [{ name: '', color: '#000000', points }], ...more,
});
const three = () => energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }]);
const handle = (d: Element, col: number) => d.querySelector<SVGGElement>(`[data-hit-path="0"][data-hit-col="${col}"]`)!;
const typedEnergy = (d: Element, i: number) => d.querySelectorAll<HTMLInputElement>('.energy-table tbody [data-g]')[i].value;

describe('Energy Diagram window: keyboard on the plot', () => {
  it('counts an energy changed with the arrow keys as a change', async () => {
    void askEnergy(three(), { w: 300, h: 180 });
    await tick();
    const d = dialog('energy-dialog');
    expect(dialogChanged(d)).toBe(false);
    press(handle(d, 1), 'ArrowUp');
    expect(typedEnergy(d, 1)).toBe('10.5');
    expect(dialogChanged(d)).toBe(true);
  });

  it('counts a species inserted with its + as a change', async () => {
    void askEnergy(three(), { w: 300, h: 180 });
    await tick();
    const d = dialog('energy-dialog');
    press(d.querySelector('[data-gap-after="0"]')!, 'Enter');
    expect(d.querySelectorAll('.energy-table tbody tr')).toHaveLength(4);
    expect(dialogChanged(d)).toBe(true);
  });

  it('keeps the focus on a level while the arrow keys move it, also once the preview is drawn again', async () => {
    void askEnergy(three(), { w: 300, h: 180 }, () => {});
    await tick();
    const d = dialog('energy-dialog');
    handle(d, 1).focus();
    press(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(handle(d, 1));
    press(document.activeElement!, 'ArrowUp');
    expect(typedEnergy(d, 1)).toBe('11');
    // (the preview is drawn again 120 ms after a change)
    await tick(200);
    expect(document.activeElement).toBe(handle(d, 1));
    press(document.activeElement!, 'ArrowDown');
    expect(typedEnergy(d, 1)).toBe('10.5');
  });

  it('keeps the focus on the + at the end, which adds one species after another', async () => {
    void askEnergy(three(), { w: 300, h: 180 }, () => {});
    await tick();
    const d = dialog('energy-dialog');
    const end = () => d.querySelector<SVGGElement>('[data-gap-append="1"]')!;
    end().focus();
    press(document.activeElement!, 'Enter');
    await tick(200);
    expect(document.activeElement).toBe(end());
    press(document.activeElement!, 'Enter');
    expect(d.querySelectorAll('.energy-table tbody tr')).toHaveLength(5);
  });

  it('counts a span added between two levels as a change', async () => {
    void askEnergy(three(), { w: 300, h: 180 });
    await tick();
    const d = dialog('energy-dialog');
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    press(handle(d, 0), 'Enter');
    expect(dialogChanged(d)).toBe(false);
    press(handle(d, 2), 'Enter');
    expect(dialogChanged(d)).toBe(true);
  });

  it('keeps the focus on a level picked with Enter and on a span moved by its arrow keys', async () => {
    void askEnergy(three(), { w: 300, h: 180 }, () => {});
    await tick();
    const d = dialog('energy-dialog');
    handle(d, 2).focus();
    press(document.activeElement!, 'Enter');
    expect(document.activeElement).toBe(handle(d, 2));
    const span = () => d.querySelector<SVGGElement>('[data-span-kind=barrier]')!;
    span().focus();
    press(document.activeElement!, 'ArrowRight');
    await tick(200);
    fire(d.querySelector('input[name=digits]')!);
    await tick(200);
    expect(document.activeElement).toBe(span());
  });

  it('leaves the focus in a box when the handles are drawn again', async () => {
    void askEnergy(three(), { w: 300, h: 180 }, () => {});
    await tick();
    const d = dialog('energy-dialog');
    const box = d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
    box.focus();
    box.value = '12';
    fire(box);
    await tick(200);
    expect(document.activeElement).toBe(box);
  });
});

/** Three species as read from files, 0, 20 and −5 kcal/mol in free energy and 0, 25 and −10 in enthalpy (1 hartree is 627.509474 kcal/mol or 2625.499639 kJ/mol: CODATA 2018, physics.nist.gov/cuu/Constants). */
const KCAL = 627.509474;
const fromFiles = (): EnergyPath['points'] => ([['SM', 0, 0], ['TS', 20, 25], ['P', -5, -10]] as const).map(([label, g, h]) => {
  const G = -100 + g / KCAL, H = -99.9 + h / KCAL;
  return { label, g, eh: G, ehs: { G, H } };
});
const energies = (d: EnergyData) => d.paths[0].points.map((p) => p.g);
const removeSpecies = (d: Element, i: number) => d.querySelector<HTMLButtonElement>(`[aria-label="Remove species ${i + 1}"]`)!.click();

describe('Energy Diagram window: what energies from files are measured from', () => {
  const edit = async (data: EnergyData, work: (d: HTMLDialogElement) => void) => {
    const got = askEnergy(data, { w: 300, h: 180 });
    await tick();
    const d = dialog('energy-dialog');
    work(d);
    submit(d);
    return (await got)!;
  };

  it('stays the same species when it is deleted and the unit changes', async () => {
    const out = await edit(energy(fromFiles()), (d) => { removeSpecies(d, 0); pick(d, 'unit', 'kJ/mol'); });
    // 20 and −5 kcal/mol × 4.184
    expect(energies(out)[0]).toBeCloseTo(83.68, 2);
    expect(energies(out)[1]).toBeCloseTo(-20.92, 2);
  });

  it('stays the same species when it is moved, and when the axis changes to another energy', async () => {
    const out = await edit(energy(fromFiles()), (d) => {
      const rows = () => d.querySelectorAll('.energy-table tbody tr');
      rows()[0].querySelector('.energy-grip')!.dispatchEvent(new Event('dragstart', { bubbles: true }));
      rows()[2].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      pick(d, 'quantity', 'ΔH');
    });
    expect(out.paths[0].points.map((p) => p.label)).toEqual(['TS', 'P', 'SM']);
    expect(energies(out)).toEqual([25, -10, 0]);
  });

  it('is kept with the diagram, for when it is opened again', async () => {
    const saved = JSON.parse(JSON.stringify(await edit(energy(fromFiles()), (d) => removeSpecies(d, 0)))) as EnergyData;
    expect(energies(saved)).toEqual([20, -5]);
    const again = await edit(saved, (d) => { pick(d, 'quantity', 'ΔH'); });
    expect(energies(again)).toEqual([25, -10]);
    // and not kept where the first species says it already
    expect((await edit(energy(fromFiles()), () => {})).paths[0].zero).toBeUndefined();
  });

  it('is worked out for a diagram saved earlier, after its first species was deleted', async () => {
    const out = await edit(energy(fromFiles().slice(1)), (d) => pick(d, 'unit', 'kJ/mol'));
    expect(energies(out)[0]).toBeCloseTo(83.68, 2);
    expect(energies(out)[1]).toBeCloseTo(-20.92, 2);
    // (the species at zero, further down, says every kind of energy)
    const [sm, ts, p] = fromFiles();
    expect(energyZero({ points: [ts, p, sm] }, 'ΔG', 'kcal/mol')).toEqual(sm.ehs);
    // (nothing from a file, or nothing at all)
    expect(energyZero({ points: [{ label: 'a', g: 1 }] }, 'ΔG', 'kcal/mol')).toBeUndefined();
    expect(energyZero({ points: [] }, 'ΔG', 'kcal/mol')).toBeUndefined();
  });

  it('is the first of the files when others are read into the pathway', async () => {
    const saved = { ...energy(fromFiles().slice(1)) };
    const got = askEnergy(saved, { w: 300, h: 180 });
    await tick();
    const d = dialog('energy-dialog');
    await importFiles(d, [file('1_sm.log', gLog(-76.5)), file('2_p.log', gLog(-76.49))]);
    submit(d);
    // 0.01 hartree is 6.275 kcal/mol
    expect(energies((await got)!)).toEqual([0, 6.275]);
  });

  it('stays the same species when it is removed in the pane beside the drawing', async () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Energy Diagram', () => { id = putEnergy(doc, plainMeasure(doc), energy(fromFiles()), { x: 100, y: 100 }); });
    const shape = () => doc.shapes.get(id)!;
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, restylePlate: () => {}, restyleNewman: () => {}, restyleDiagram: () => {},
      restyleEnergy: (_id, patch) => { shape().energy = { ...shape().energy!, ...patch }; },
    });
    pane.refresh();
    pane.el.querySelector<HTMLButtonElement>('[data-dp-act="remove-species"]')!.click();
    expect(energies(shape().energy!)).toEqual([20, -5]);
    const out = await edit(shape().energy!, (d) => { pick(d, 'quantity', 'ΔH'); });
    expect(energies(out)).toEqual([25, -10]);
  });
});

describe('what energies from files are measured from, in a file, on a slide and on the clipboard', () => {
  /** A drawing with the diagram whose first species was deleted, and `zero` as given. */
  const drawing = (zero: unknown) => {
    const doc = new Doc(), data = energy(fromFiles().slice(1));
    if (zero !== undefined) data.paths[0].zero = zero as EnergyPath['zero'];
    doc.edit('Energy Diagram', () => { putEnergy(doc, plainMeasure(doc), data, { x: 100, y: 100 }); });
    return doc;
  };
  const pathOf = (doc: Doc) => [...doc.shapes.values()].find((s) => s.energy)!.energy!.paths[0];
  const viaFile = (doc: Doc) => { return pathOf(readCdxml(writeCdxml(doc)).doc); };
  const viaSlide = async (doc: Doc) => {
    const deck = { size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] } as DeckData;
    const back = readPptx(await writePptx(deck, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));
    return back.slides[0].contents.shapes.find((s) => s.energy)!.energy!.paths[0];
  };
  const viaClipboard = (doc: Doc) => soundContents(JSON.parse(JSON.stringify(doc.contents())))!.shapes.find((s) => s.energy)!.energy!.paths[0];
  const ways = [['a file', viaFile], ['a slide', viaSlide], ['the clipboard', viaClipboard]] as const;

  it.each(ways)('comes back from %s', async (_name, via) => {
    const zero = { G: -100, H: -99.9, E: -100.5 };
    expect((await via(drawing(zero))).zero).toEqual(zero);
    expect((await via(drawing(undefined)))).not.toHaveProperty('zero');
  });

  it.each(ways)('is read from %s only where it is energies, and the diagram is kept', async (_name, via) => {
    for (const bad of [{ G: 1e306 }, { G: true }, { G: '5' }, { G: null }, { X: 3 }, [1, 2], 'x', 7, null, {}]) {
      const p = await via(drawing(bad));
      expect(p, JSON.stringify(bad)).not.toHaveProperty('zero');
      expect(p.points.map((q) => q.g)).toEqual([20, -5]);
    }
    expect((await via(drawing({ G: -100, H: 'x', X: 3 }))).zero).toEqual({ G: -100 });
  });

  it('is worked out from the numbers when the one kept is none', async () => {
    for (const bad of [{ G: 1e306 }, { G: true }, { G: '5' }, { X: 3 }, [1, 2]]) {
      expect(energyZero({ points: fromFiles().slice(1), zero: bad as never }, 'ΔG', 'kcal/mol')!.G).toBeCloseTo(-100, 5);
    }
  });
});

/** A made-up Gaussian log of water: its electronic energy only (no frequency job). */
const gLog = (scf: number) => [
  ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------', ' #p b3lyp/6-31g(d)',
  ' ----------------------------------------------------------------------',
  '                          Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  '      1          8           0        0.000000    0.000000    0.117000',
  '      2          1           0        0.000000    0.757000   -0.469000',
  '      3          1           0        0.000000   -0.757000   -0.469000',
  ' ---------------------------------------------------------------------',
  ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };
const importFiles = async (d: HTMLDialogElement, files: File[]) => {
  const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  fire(input, 'change');
  for (let i = 0; i < 8; i++) await tick();
};

describe('Energy Diagram window: files read while File Geometries is 2-D', () => {
  it('shows their geometries laid out in the preview', async () => {
    const shown: EnergyData[] = [];
    const layout = vi.fn(async (molblock: string) => Array.from({ length: Number(molblock.split('\n')[3].slice(0, 3)) }, (_, i): [number, number] => [i, 0]));
    void askEnergy({ ...three(), structures: '2d' }, { w: 300, h: 180 }, (data) => { shown.push(structuredClone(data)); }, layout);
    await tick();
    const d = dialog('energy-dialog');
    await importFiles(d, [file('1_sm.log', gLog(-76.5)), file('2_p.log', gLog(-76.49))]);
    await tick(200);
    const last = shown.at(-1)!.paths[0].points.slice(0, 2);
    expect(last.every((p) => !!p.geom)).toBe(true);
    expect(last.every((p) => !!p.flat)).toBe(true);
  });
});

// ---- Geometry View ----------------------------------------------------------------------------

describe('Geometry View', () => {
  // three atoms in the page plane, spread along x
  const atoms = [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'C', x: 2, y: 0, z: 0 }, { el: 'C', x: -1, y: 0.5, z: 0 }] as QmAtom[];

  it('turns the structure clockwise with ↻ 90°', async () => {
    const got = askGeomView('TS', atoms, [], {}, 'ball');
    const d = document.querySelector('dialog')!;
    d.querySelector<HTMLButtonElement>('[data-turn=cw]')!.click();
    submit(d);
    const { view } = (await got) as { view: { rot: ReturnType<typeof geomBestRotation> } };
    // where atom 1 is drawn from atom 0, on a page whose y runs down
    const on = (rot: ReturnType<typeof geomBestRotation>) => {
      const spec = geomSpec(atoms, [], { rot });
      const at = atomPoints(spec, { ...spec.view, zoom: 1 });
      return [at.get(1)![0] - at.get(0)![0], at.get(1)![1] - at.get(0)![1]];
    };
    const [x, y] = on(geomBestRotation(atoms)), [x2, y2] = on(view.rot);
    // a quarter turn clockwise on the page takes right to down: (x, y) goes to (−y, x)
    expect(x2).toBeCloseTo(-y, 2);
    expect(y2).toBeCloseTo(x, 2);
  });

  it('counts a turn by the arrow keys and an atom clicked as a change', () => {
    void askGeomView('TS', atoms, [], {}, 'ball');
    const d = document.querySelector('dialog')!;
    expect(dialogChanged(d)).toBe(false);
    press(d.querySelector('.gv-canvas')!, 'ArrowLeft');
    expect(dialogChanged(d)).toBe(true);
    d.remove();
    void askGeomView('TS', atoms, [], {}, 'ball');
    const again = document.querySelector('dialog')!, canvas = again.querySelector('.gv-canvas')!;
    expect(dialogChanged(again)).toBe(false);
    // (some atom is within the least reach of a click, wherever the picture puts it)
    for (let x = -160; x <= 160; x += 5) for (let y = -120; y <= 120; y += 5) for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
    expect(dialogChanged(again)).toBe(true);
  });
});

describe('Crystal Structure window', () => {
  it('counts a turn by the arrow keys as a change', () => {
    const start = { ...newPlate('crystal', 14.4), crystal: { ...geomSpec([{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.4, y: 0, z: 0 }] as QmAtom[], []) } } as unknown as PlateData;
    void askCrystal(start, 14.4, { pickFile: async () => null, copy: async () => true });
    const d = dialog('crystal-dialog');
    expect(dialogChanged(d)).toBe(false);
    press(d.querySelector('canvas')!, 'ArrowLeft');
    expect(dialogChanged(d)).toBe(true);
  });
});

// ---- MO Diagram -------------------------------------------------------------------------------

describe('MO Diagram window', () => {
  // N₂: s–p mixing puts its π orbitals below σ, and it has ten valence electrons (Miessler, Fischer
  // and Tarr, Inorganic Chemistry, 5th ed., Pearson, 2014, section 5.2.3 and figure 5.7)
  it('brings back a diatomic\'s usual orbital order and electrons when it is chosen again', async () => {
    const got = askMo(null, 14.4);
    const d = dialog('mo-dialog');
    const preset = [...d.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'N,N'))!;
    const choose = () => { preset.value = 'N,N'; fire(preset, 'change'); };
    choose();
    const mix = d.querySelector<HTMLInputElement>('input[name=mixing]')!;
    expect(mix.checked).toBe(true);
    mix.checked = false;
    fire(mix, 'change');
    const electrons = d.querySelector<HTMLInputElement>('input[name=electrons]')!;
    electrons.value = '9';
    fire(electrons, 'change');
    choose();
    expect(mix.checked).toBe(true);
    expect(electrons.value).toBe('10');
    expect(preset.value).toBe('N,N');
    submit(d);
    const mo = (await got)!.mo!;
    expect(moSides(mo)).toEqual({ left: 'N', right: 'N', mixing: true });
    expect(moCounts(mo.levels).moElectrons).toBe(10);
    // (a side set again to the atom it has, in the pane, still keeps the order chosen by hand)
    expect(moSides(setSides(setSides(mo, { mixing: false }), { left: 'N' })).mixing).toBe(false);
  });
});

// ---- Newman Projection ------------------------------------------------------------------------

const appCss = readFileSync(resolve(__dirname, '../src/app.css'), 'utf8');
/** The style sheet's rules for the notes page class, as the browser reads them. */
const pageRules = () => {
  const s = document.createElement('style');
  s.textContent = appCss.split('\n').filter((l) => /^[^{]*\.np-page\b[^{]*\{.*\}\s*$/.test(l)).join('\n');
  document.head.append(s);
};
const newmanStart = () => ({ kind: 'newman', source: 'stable', method: 'mmff', reversed: false, index: 0, turn: 0, ideal: false, wedges: false, rs: false, mark: false, linked: false, text: { auto: true } }) as unknown as NewmanChoice;
const newmanHost = (more: object = {}) => ({ list: async () => [], drawn: async () => '', paint: () => {}, stop: () => {}, xtb: true, ...more }) as unknown as NewmanHost;

describe('Newman Projection window', () => {
  it('does not take the white paper of the Notes Page view', () => {
    pageRules();
    void askNewman(newmanStart(), newmanHost(), false);
    const d = dialog('newman-dialog');
    d.style.color = 'rgb(200, 210, 220)';     // (the Dark theme's light text)
    const page = getComputedStyle(d.querySelector('.np-page')!);
    expect(page.backgroundColor).not.toBe('rgb(255, 255, 255)');
    expect(page.color).toBe('rgb(200, 210, 220)');
    expect(page.boxShadow || 'none').toBe('none');
    // and the Notes Page view keeps it
    const notes = document.createElement('div');
    notes.className = 'notes-pages';
    notes.innerHTML = '<div class="np-page np-current"></div>';
    document.body.append(notes);
    const paper = getComputedStyle(notes.firstElementChild!);
    expect(paper.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(paper.boxShadow).not.toBe('');
  });
});

describe('Newman Projection window: choices by keyboard', () => {
  const conf = (dihedral: number, index: number) => ({ view: { dihedral }, energy: index, index });
  const open = async () => {
    void askNewman(newmanStart(), newmanHost({ list: async () => [conf(60, 0), conf(180, 1)] }), false);
    for (let i = 0; i < 4; i++) await tick();
    const d = dialog('newman-dialog');
    expect(dialogChanged(d)).toBe(false);
    return d;
  };
  const view = (d: Element, kind: string) => d.querySelector(`.np-view[data-kind=${kind}]`)!;

  it('count as a change: Newman or Sawhorse', async () => {
    const d = await open();
    press(view(d, 'newman'), ' ');
    expect(dialogChanged(d)).toBe(false);     // (the one already chosen)
    press(view(d, 'sawhorse'), ' ');
    expect(dialogChanged(d)).toBe(true);
  });

  it('count as a change: the conformer', async () => {
    const d = await open();
    press(view(d, 'newman'), 'ArrowDown');
    expect(d.querySelectorAll('.np-list tbody tr')[1].className).toBe('on');
    expect(dialogChanged(d)).toBe(true);
  });
});

// ---- Automatic numbers and their steps --------------------------------------------------------

const step = (input: HTMLInputElement, name: 'Increase' | 'Decrease') => input.parentElement!.querySelector<HTMLButtonElement>(`button[aria-label^="${name}"]`)!.click();

describe('stepping a box whose blank means Automatic', () => {
  it('goes from the size in use: Settings ▸ Newman Projections', () => {
    void newmanSettings(structuredClone(DEFAULT_NEWMAN_PREFS), { projections: () => {}, chart: () => {} }, () => {}, 0, 8);
    const size = dialog('newman-settings').querySelector<HTMLInputElement>('input[name=size]')!;
    expect(size.value).toBe('');
    step(size, 'Increase');
    expect(size.value).toBe('8.5');
    size.value = '';
    step(size, 'Decrease');
    expect(size.value).toBe('7.5');
    size.value = '';
    press(size, 'ArrowUp');
    expect(size.value).toBe('8.5');
    // (a size typed is stepped from as before)
    size.value = '20';
    step(size, 'Increase');
    expect(size.value).toBe('20.5');
  });

  it('goes from the size in use: the Newman Projection window', () => {
    void askNewman(newmanStart(), newmanHost({ autoTextSize: 8 }), false);
    const size = dialog('newman-dialog').querySelector<HTMLInputElement>('input[name=size]')!;
    press(size, 'ArrowUp');
    expect(size.value).toBe('8.5');
  });

  it('never leaves a size that stops Insert: the Newman Projection window', () => {
    // (automatic sizes are given to 0.1 pt, so most are not on the box's 0.5 steps)
    void askNewman(newmanStart(), newmanHost({ autoTextSize: 5.3 }), false);
    const form = dialog('newman-dialog').querySelector('form')!, size = form.querySelector<HTMLInputElement>('input[name=size]')!;
    expect(size.dataset.auto).toBe('5.3');
    for (let tenths = 50; tenths <= 740; tenths++) {
      for (const [key, shiftKey] of [['ArrowUp', false], ['ArrowDown', false], ['ArrowUp', true], ['ArrowDown', true]] as const) {
        size.value = '';
        setAutoNumber(size, tenths / 10);
        press(size, key, { shiftKey });
        if (!(form.noValidate || form.checkValidity()) || !(Number(size.value) >= 4 && Number(size.value) <= 72)) throw new Error(`${tenths / 10} ${key}: ${size.value}`);
      }
    }
  });

  it('lets a projection whose size is between the box\'s steps be drawn again: the Newman Projection window', () => {
    void askNewman({ ...newmanStart(), text: { auto: true, size: 5.3 } } as NewmanChoice, newmanHost(), true);
    const form = dialog('newman-dialog').querySelector('form')!;
    expect(form.querySelector<HTMLInputElement>('input[name=size]')!.value).toBe('5.3');
    expect(form.noValidate || form.checkValidity()).toBe(true);
    // (a size typed past the ends is brought to the nearest, not dropped without a word)
    void askNewman(newmanStart(), newmanHost(), false);
    const size = dialog('newman-dialog').querySelector<HTMLInputElement>('input[name=size]')!;
    size.value = '100';
    fire(size);
    fire(size, 'change');
    expect(size.value).toBe('72');
  });

  it('goes from the size in use: Text Size of a Newman projection in the pane', () => {
    const doc = new Doc();
    doc.style.captionSize = 10;
    let id = 0;
    doc.edit('x', () => { id = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: true }, newman: { kind: 'newman', look: { text: { auto: true } } } } as never).id; });
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(document.createElement('h2'));
    document.body.append(section, body);
    const p = new StylePanel(section, body, doc, () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) }) as never, () => {});
    const set: unknown[] = [];
    p.newman = { look: (_id, patch) => set.push(patch), edit: () => {} };
    p.refresh(true);
    const size = body.querySelector<HTMLInputElement>('input[placeholder=Auto]')!;
    press(size, 'ArrowUp');
    // 2 pt under the captions' 10 pt, and a step of 0.5
    expect(size.value).toBe('8.5');
    expect(set).toEqual([{ text: { auto: true, size: 8.5 } }]);
  });

  it('goes from the size in use: text sizes and line widths of an energy diagram', async () => {
    const style = { ...new Doc().style, captionSize: 10, lineWidth: 0.6 };
    void askEnergy(three(), { w: 300, h: 180 }, undefined, undefined, { auto: () => energyAutoLook(style) } as never);
    await tick();
    const d = dialog('energy-dialog');
    // (a level is a bold line, drawn 2.5 times as wide as the others)
    for (const [name, up] of [['labelSize', '10.5'], ['valueSize', '10.5'], ['axisSize', '10.5'], ['levelWidth', '1.6'], ['joinWidth', '0.7'], ['axisWidth', '0.7'], ['borderWidth', '0.7']]) {
      const box = d.querySelector<HTMLInputElement>(`input[name=f-${name}]`)!;
      expect(box.value).toBe('');
      press(box, 'ArrowUp');
      expect(box.value, name).toBe(up);
    }
  });

  it('is not left to the browser\'s own arrows, which go from the smallest size', () => {
    void askNewman(newmanStart(), newmanHost({ autoTextSize: 8 }), false);
    const size = dialog('newman-dialog').querySelector<HTMLInputElement>('input[name=size]')!;
    expect(size.matches('input[data-stepped]')).toBe(true);
    // (hidden while the box is blank: the style sheet's rule for a stepped box showing its placeholder)
    expect(appCss).toMatch(/input\[data-stepped\]:placeholder-shown::-webkit-inner-spin-button[^{]*\{[^}]*-webkit-appearance: none/);
  });

  it('goes from the gap in use: the mechanism arrow gaps in Settings', () => {
    void ask('Drawing', [{ name: 'startGap', label: 'Gap', value: '', type: 'number', placeholder: 'Automatic', auto: 2, min: 0, max: 20, step: 0.2 }]);
    const gap = [...document.querySelectorAll<HTMLInputElement>('dialog input')].pop()!;
    press(gap, 'ArrowUp');
    expect(gap.value).toBe('2.2');
    // the automatic gap is a part of the bond length, and both boxes in Settings are given it
    expect(autoArrowGap(20)).toBeCloseTo(2 * autoArrowGap(10), 9);
    expect(arrowGaps).toEqual({ start: null, end: null });
    const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');
    for (const name of ['startGap', 'endGap']) expect(main.split('\n').find((l) => l.includes(`{ name: '${name}'`))).toContain('auto: ');
  });

  it('goes from the captions\' size after it was changed: Results under arrows in a drawing style', () => {
    const current = { ...STYLE_PRESETS[0].style };
    delete current.arrowTextSize;
    delete current.resultsTextSize;
    void editDrawingStyle({ current, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const d = dialog('style-dialog');
    const box = (label: string) => [...d.querySelectorAll<HTMLElement>('.md-row')].find((r) => r.firstElementChild!.textContent === label)!.querySelector<HTMLInputElement>('input[type=number]')!;
    const captions = box('Captions'), results = box('Results under arrows');
    expect(results.value).toBe('');
    captions.value = '20';
    fire(captions);
    step(results, 'Increase');
    expect(results.value).toBe('20.5');
  });
});

// ---- Input methods ----------------------------------------------------------------------------

describe('Enter that accepts an input method\'s word', () => {
  it('does not insert the equation', async () => {
    let done = false;
    const got = askEquation({ tex: '', font: 'Arial', ok: 'Insert' }).then((v) => { done = true; return v; });
    const d = [...document.querySelectorAll('dialog')].pop()!;
    const ta = d.querySelector('textarea')!;
    d.querySelector('form')!.requestSubmit = function () { this.dispatchEvent(new Event('submit', { cancelable: true })); };
    ta.value = '\\text{反応';
    press(ta, 'Enter', { isComposing: true });
    // (Safari's comes after the word has ended, marked by its key code)
    press(ta, 'Enter', { keyCode: 229 } as KeyboardEventInit);
    await tick();
    expect(done).toBe(false);
    ta.value = '\\text{反応}';
    press(ta, 'Enter');
    expect((await got)?.tex).toBe('\\text{反応}');
  });

  it('reaches no box or window of the program, while other keys and the input method itself still work', () => {
    // (the guard, src/ui/input-method-keys.ts, comes with the Equation window imported above)
    const box = document.createElement('input');
    document.body.append(box);
    const heard: string[] = [];
    box.addEventListener('keydown', (e) => { heard.push(e.key); if (e.key === 'Enter' || e.key === 'Escape') e.preventDefault(); });
    for (const key of ['Enter', 'Escape', 'ArrowDown', 'Tab']) {
      expect(press(box, key, { isComposing: true }).defaultPrevented).toBe(false);
      press(box, key, { keyCode: 229 } as KeyboardEventInit);
    }
    expect(heard).toEqual([]);
    press(box, 'Enter');
    press(box, 'a', { isComposing: true });
    expect(heard).toEqual(['Enter', 'a']);
    // the program starts with it, before the modules whose keys it guards
    const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');
    const at = main.indexOf("import './ui/input-method-keys';");
    expect(at).toBeGreaterThan(0);
    expect(main.slice(0, at).match(/^import .*$/gm)!.length).toBeLessThanOrEqual(3);
  });
});
