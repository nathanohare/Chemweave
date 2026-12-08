// @vitest-environment jsdom
//
// Review fixes for batch #818 (B): Drawing Style's proportional scaling past the bond-length
// range, a style for new work only keeping double-bond spacing and bold labels, Check Balance
// with the reagents not counted, Bond Properties' Order, H₂ in energy diagrams, the exact size
// kept by the energy, diagram, d-orbital and MO windows, and the SI live preview's page turned
// with its section. (Plumbing tests except where a chemistry value is cited.)

import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/deck/media', async (orig) => ({ ...(await orig<typeof import('../src/deck/media')>()), playableUrl: () => ({ url: '', done: () => undefined }) }));
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Doc } from '../src/model';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { applyStyle, STYLE_PRESETS } from '../src/drawing-styles';
import { ACS_1996, bondWidths, doubleBondGap, labelBold, type DocStyle } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { showBalance } from '../src/ui/balance-dialog';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { qmBonds, skeletonMolfile } from '../src/chem/qm-bonds';
import { geomHidden } from '../src/design/energy';
import type { QmAtom } from '../src/chem/qm-output';
import { askEnergy } from '../src/ui/energy-dialog';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askDSplit, askMo } from '../src/ui/mo-dialog';
import { setSizeUnit } from '../src/ui/size-units';
import { ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { newDiagram } from '../src/design/diagrams';
import { newDSplitPlate, newPlate, type PlateData } from '../src/design/plates';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { compileSi } from '../src/si/compile-doc';
import { Deck } from '../src/deck/deck';
import { MasterPanel } from '../src/ui/master-panel';

const dlgProto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
dlgProto.showModal = function (this: HTMLDialogElement) { this.open = true; };
dlgProto.show = function (this: HTMLDialogElement) { this.open = true; };
dlgProto.close = function (this: HTMLDialogElement) { this.open = false; };
window.requestAnimationFrame = (() => 0) as never;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Drawing Style

describe('Drawing Style: a bond length typed past its range, with proportional scaling', () => {
  const box = (dlg: HTMLElement, k: string) => dlg.querySelector<HTMLInputElement>(`input[data-span="${k}"]`)!;
  const type = (input: HTMLInputElement, v: string) => {
    input.dispatchEvent(new Event('focus'));
    input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  it('scales the other numbers by the length kept (72 pt), not by the length typed', async () => {
    document.body.replaceChildren();
    const got = editDrawingStyle({ current: { ...STYLE_PRESETS[0].style, bondLength: 14.4, lineWidth: 0.5 }, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    // 100 pt is past the 72 pt the box allows: 72 / 14.4 = 5 times, so 0.5 pt lines become 2.5 pt
    type(box(dlg, 'bondLength'), '100');
    expect(Number(box(dlg, 'lineWidth').value)).toBeCloseTo(2.5, 6);
    // and the next length typed scales from the 72 pt kept: 36 pt is half
    type(box(dlg, 'bondLength'), '36');
    expect(Number(box(dlg, 'lineWidth').value)).toBeCloseTo(1.25, 6);
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    const st = (await got)!.style;
    expect(st.bondLength).toBe(36);
    expect(st.lineWidth).toBeCloseTo(1.25, 6);
  });
});

describe('Slide Master: a bond length typed past its range', () => {
  it('keeps the slides’ bond length within 4 to 72 pt and scales the style by the length kept', () => {
    document.body.replaceChildren();
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    const el = document.createElement('div');
    document.body.append(el);
    const panel = new MasterPanel(el, { deck: () => d, doc: () => d.host, picked: () => [], finishTyping: () => undefined, pickPicture: async () => null });
    d.go(0);
    panel.refresh();
    const was = d.master.drawing;
    const bond = el.querySelector<HTMLInputElement>('input[aria-label="Bond length"]')!;
    bond.value = '150';
    bond.dispatchEvent(new Event('change'));
    const now = d.master.drawing;
    expect(now.bondLength).toBe(72);
    expect(now.lineWidth).toBeCloseTo(Math.min(5, was.lineWidth * (72 / was.bondLength)), 2);
    for (const k of ['labelSize', 'captionSize'] as const) expect(now[k]).toBeLessThanOrEqual(72);
  });
});

// ---------------------------------------------------------------- a style for new work only

describe('Drawing Style for new work only: what is drawn keeps its look', () => {
  // the new style's double bonds are 20 % of the bond length apart, the old one's 18 % (ACS 1996)
  const NEXT: DocStyle = { ...ACS_1996, name: 'Other', bondSpacing: 20, labelFont: 'Times New Roman' };
  function drawn(old: DocStyle) {
    const d = new Doc();
    d.style = { ...old };
    const ids = d.edit('make', () => {
      const c1 = d.addAtom(0, 0, 6), c2 = d.addAtom(14.4, 0, 6), o = d.addAtom(21.6, 12.5, 8);
      return { c1: c1.id, c2: c2.id, o: o.id, dbl: d.addBond(c1.id, c2.id, 2).id, single: d.addBond(c2.id, o.id, 1).id };
    });
    return { d, ...ids };
  }
  const gap = (d: Doc, id: number) => doubleBondGap({ ...d.style, ...bondWidths(d.style, d.bonds.get(id)!) });

  it('keeps the double bonds’ spacing, in one step of Undo', () => {
    const { d, dbl } = drawn(ACS_1996);
    const before = gap(d, dbl);
    d.edit('Drawing Style', () => applyStyle(d, NEXT, 'new-only'));
    expect(d.style.bondSpacing).toBe(20);
    expect(gap(d, dbl)).toBeCloseTo(before, 9);
    d.undo();
    expect(d.bonds.get(dbl)!.bondSpacing).toBeUndefined();
    expect(d.style.bondSpacing).toBe(18);
  });

  it('keeps the spacing through saving as CDXML and opening it again', () => {
    const { d, dbl } = drawn(ACS_1996);
    const before = gap(d, dbl);
    d.edit('Drawing Style', () => applyStyle(d, NEXT, 'new-only'));
    const back = readCdxml(writeCdxml(d)).doc;
    expect(back.style.bondSpacing).toBe(20);
    const b = [...back.bonds.values()].find((x) => x.order === 2)!;
    expect(b.bondSpacing).toBe(18);
    expect(gap(back, b.id)).toBeCloseTo(before, 6);
  });

  it('keeps bold labels bold, and gives the old font only to atoms that show a label', () => {
    const { d, c1, c2, o } = drawn({ ...ACS_1996, labelFace: 1 });
    expect(labelBold(d.style, d.atoms.get(o)!)).toBe(true);
    d.edit('Drawing Style', () => applyStyle(d, NEXT, 'new-only'));
    expect(labelBold(d.style, d.atoms.get(o)!)).toBe(true);
    expect(d.atoms.get(o)!.font).toBe(ACS_1996.labelFont);
    // the carbons are corners with no label: nothing is written on them
    for (const id of [c1, c2]) { expect(d.atoms.get(id)!.font).toBeUndefined(); expect(d.atoms.get(id)!.face).toBeUndefined(); }
    d.undo();
    expect(d.atoms.get(o)!.face).toBeUndefined();
    expect(d.atoms.get(o)!.font).toBeUndefined();
  });
});

// ---------------------------------------------------------------- Check Balance

describe('Check Balance with a reagent that could not be read', () => {
  const verdict = () => document.querySelector<HTMLElement>('.balance-verdict')!;
  const note = () => document.querySelector<HTMLElement>('.balance-dialog p.muted')!;
  it('says Balanced in green while the reagents are not counted, and not once they are', () => {
    document.body.replaceChildren();
    void showBalance({ starting: [{ formula: 'C2H6O' }], reagents: [], products: [{ formula: 'C2H6O' }], unread: [], unreadReagents: ['Ph3P'] }, false);
    expect(verdict().classList.contains('ok')).toBe(true);
    expect(verdict().textContent).toMatch(/^Balanced/);
    expect(note().hidden).toBe(true);
    const box = document.querySelector<HTMLInputElement>('.balance-dialog input[type=checkbox]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(verdict().classList.contains('ok')).toBe(false);
    expect(note().textContent).toBe('Not counted (not read as a compound): Ph3P.');
  });
  it('says what the products may be short of when a species was not counted', () => {
    // ethanol, C2H6O, dehydrated to ethene, C2H4, loses H2O (Clayden, Greeves and Warren,
    // Organic Chemistry, 2nd ed., ch. 17): drawn without the water, the products are short of H2O
    document.body.replaceChildren();
    void showBalance({ starting: [{ formula: 'C2H6O' }], reagents: [], products: [{ formula: 'C2H4' }], unread: ['the catalyst'] });
    expect(verdict().textContent).toContain('may be short of H₂O');
    expect(verdict().textContent).toContain('Not every species could be counted.');
    // with everything read, it says so plainly
    document.body.replaceChildren();
    void showBalance({ starting: [{ formula: 'C2H6O' }], reagents: [], products: [{ formula: 'C2H4' }], unread: [] });
    expect(verdict().textContent).toContain('The products are short of H₂O');
  });
});

// ---------------------------------------------------------------- Bond Properties ▸ Order

describe('Bond Properties: Order on a bond whose style the new order does not offer', () => {
  const sel = (bonds: number[]): Selection => ({ atoms: new Set(), bonds: new Set(bonds), captions: new Set(), arrows: new Set(), shapes: new Set() }) as Selection;
  function panel(doc: Doc, bond: number) {
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    document.body.replaceChildren(section, body);
    const p = new StylePanel(section, body, doc, () => sel([bond]), () => p.refresh());
    p.refresh(true);
    return body;
  }
  const select = (body: HTMLElement, name: string) => [...body.querySelectorAll('.style-row')].find((r) => r.firstElementChild?.firstChild?.textContent === name)!.querySelector('select')!;
  function made(display: 'hollowWedge' | 'hash' | 'wedge') {
    const doc = new Doc();
    const bond = doc.edit('make', () => doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(30, 0, 6).id, 1, display).id);
    return { doc, bond };
  }
  for (const display of ['hollowWedge', 'hash'] as const) {
    it(`makes a ${display} bond plain when made double, in one step of Undo`, () => {
      const { doc, bond } = made(display);
      const body = panel(doc, bond);
      const order = select(body, 'Order');
      order.value = '2';
      order.dispatchEvent(new Event('change', { bubbles: true }));
      expect(doc.bonds.get(bond)).toMatchObject({ order: 2, display: 'solid' });
      // and the Style list shows it
      expect(select(panel(doc, bond), 'Style').value).toBe('solid');
      doc.undo();
      expect(doc.bonds.get(bond)).toMatchObject({ order: 1, display });
    });
  }
  it('keeps a style the new order offers (a wedged double bond)', () => {
    const { doc, bond } = made('wedge');
    const order = select(panel(doc, bond), 'Order');
    order.value = '2';
    order.dispatchEvent(new Event('change', { bubbles: true }));
    expect(doc.bonds.get(bond)).toMatchObject({ order: 2, display: 'wedge' });
  });
});

// ---------------------------------------------------------------- H₂ in energy diagrams

describe('Energy diagrams: hydrogen with no heavy atom', () => {
  // H₂'s bond length, r_e = 0.7414 Å (NIST CCCBDB, experimental geometry of H2; CRC Handbook of
  // Chemistry and Physics, "Bond Lengths in Diatomic Molecules")
  const h2: QmAtom[] = [{ el: 'H', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.7414, y: 0, z: 0 }] as QmAtom[];
  it('keeps H₂ shown when hydrogens are left out, and in the 2-D drawing', () => {
    const bonds = qmBonds(h2);
    expect(bonds).toHaveLength(1);
    expect(geomHidden(h2, bonds, { hydrogens: 'none' }).size).toBe(0);
    expect(geomHidden(h2, bonds, { hydrogens: 'moving' }).size).toBe(0);
    expect(skeletonMolfile(h2, bonds).index).toEqual([0, 1]);
    // one hidden by hand still is
    expect([...geomHidden(h2, bonds, { hydrogens: 'none', hidden: [1] })]).toEqual([1]);
  });
  it('still leaves out a hydrogen counted on its heavy atom', () => {
    // water: O–H 0.958 Å, H–O–H 104.5° (CRC Handbook, "Structure of Free Molecules in the Gas Phase")
    const t = (104.5 / 2) * (Math.PI / 180);
    const water = [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.958 * Math.sin(t), y: 0.958 * Math.cos(t), z: 0 }, { el: 'H', x: -0.958 * Math.sin(t), y: 0.958 * Math.cos(t), z: 0 }] as QmAtom[];
    const bonds = qmBonds(water);
    expect([...geomHidden(water, bonds, { hydrogens: 'none' })].sort()).toEqual([1, 2]);
    expect(skeletonMolfile(water, bonds).index).toEqual([0]);
  });
  it('finds the two H–H bonds being made and broken in the H + H₂ transition state', () => {
    // the linear symmetric saddle point of H₃, each H–H 1.757 bohr = 0.930 Å (B. Liu, J. Chem.
    // Phys. 1973, 58, 1925; 1 bohr = 0.529177 Å, CODATA)
    const r = 1.757 * 0.529177;
    const h3 = [{ el: 'H', x: -r, y: 0, z: 0 }, { el: 'H', x: 0, y: 0, z: 0 }, { el: 'H', x: r, y: 0, z: 0 }] as QmAtom[];
    const bonds = qmBonds(h3, true);
    expect(bonds.map((b) => [b.i, b.j, b.partial])).toEqual([[0, 1, true], [1, 2, true]]);
  });
});

// ---------------------------------------------------------------- sizes kept on OK

describe('Edit windows keep the size they were opened with when OK is pressed without changing it', () => {
  const submit = (sel: string) => document.querySelector(`${sel} form`)!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  it('Energy Diagram', async () => {
    document.body.replaceChildren();
    setSizeUnit('in');
    const editing: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', xs: [0, 1], brackets: [],
      paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: -3 }] }],
      w: 288.37, h: 180.61,
    } as EnergyData;
    const got = askEnergy(editing, { w: 288, h: 180 });
    await tick();
    submit('dialog.energy-dialog');
    const out = (await got)!;
    expect(out.w).toBeCloseTo(288.37, 9);
    expect(out.h).toBeCloseTo(180.61, 9);
  });
  it('Diagram', async () => {
    document.body.replaceChildren();
    const editing = { ...newDiagram('process', 'Extraction\nDrying'), w: 250.4, h: 120.7 };
    const got = askDiagram(editing, { preview: () => '<svg></svg>', scale: 1 });
    submit('dialog.diagram-dialog');
    const out = (await got)!;
    expect(out.w).toBeCloseTo(250.4, 9);
    expect(out.h).toBeCloseTo(120.7, 9);
  });
  it('d-Orbital Splitting', async () => {
    document.body.replaceChildren();
    const editing: PlateData = { ...newDSplitPlate(14.4), w: 216.37, h: 158.42 };
    const got = askDSplit(editing, 14.4);
    submit('dialog.mo-dialog');
    const out = (await got)!;
    expect(out.w).toBeCloseTo(216.37, 9);
    expect(out.h).toBeCloseTo(158.42, 9);
  });
  it('MO Diagram', async () => {
    document.body.replaceChildren();
    const editing: PlateData = { ...newPlate('mo', 14.4), w: 216.37, h: 172.81 };
    const got = askMo(editing, 14.4);
    submit('dialog.mo-dialog');
    const out = (await got)!;
    expect(out.w).toBeCloseTo(216.37, 9);
    expect(out.h).toBeCloseTo(172.81, 9);
  });
});

// ---------------------------------------------------------------- SI live preview

describe('SI live preview of one scheme or compound in a landscape section', () => {
  const ROOT = join(__dirname, 'fixtures', 'si-example');
  function folder(): MemoryFolder {
    const f = new MemoryFolder('si-example');
    const walk = (d: string): void => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    walk(ROOT);
    return f;
  }
  const host = { contentsOf: () => null, sizeOf: () => null, facts: async (m: unknown[]) => m.map(() => null) };
  for (const kind of ['scheme', 'compound'] as const) {
    it(`turns the ${kind}'s page on its side, as Compile prints it`, async () => {
      const p = await SiProject.open(folder());
      const scheme = p.schemes.find((x) => x.id === 'k-730d7f01')!;
      p.section(scheme.sectionId).data.orientation = 'landscape';
      const id = kind === 'scheme' ? scheme.id : p.compounds.find((c) => c.sectionId === scheme.sectionId)!.id;
      const { doc } = await compileSi(p, host as never, { kind, id });
      const page = doc.paras[0]?.section?.page ?? doc.page;
      expect(page.w).toBeGreaterThan(page.h);
    });
  }
});
