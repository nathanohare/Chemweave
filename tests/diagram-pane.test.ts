// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { newDSplitPlate, newPlate, putPlate } from '../src/design/plates';
import { D_GEOMETRIES } from '../src/design/dsplit';
import { applyDiagramStructures, newDiagram, putDiagram, type DiagramData } from '../src/design/diagrams';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { NEWMAN_PRESETS, newmanPreset } from '../src/chem/newman-presets';
import { DiagramPane } from '../src/ui/diagram-pane';

describe('DiagramPane contextual quick-controls card', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  function mountDoc(setup: (doc: Doc) => number) {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let id = 0;
    doc.edit('Put', () => { id = setup(doc); });
    let shown = true;
    let selected: number | null = id;
    let edited: number | null = null;
    let editedStruct: { frameId: number; line: number } | null = null;
    const pane = new DiagramPane({
      doc: () => doc,
      shown: () => shown,
      selected: () => selected,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: (target) => { edited = target; },
      editDiagramStructure: (frameId, line) => { editedStruct = { frameId, line }; },
      restyleEnergy: (target, patch) => {
        const cur = doc.shapes.get(target)?.energy;
        if (!cur) return;
        doc.edit('Restyle Energy', () => {
          putEnergy(doc, plainMeasure(doc), { ...cur, ...patch }, { x: 100, y: 100 }, target);
        });
      },
      restylePlate: (target, patch) => {
        const cur = doc.shapes.get(target)?.plate;
        if (!cur) return;
        doc.edit('Restyle Plate', () => { putPlate(doc, POINTS, { ...cur, ...patch }, { x: 100, y: 100 }, target); });
      },
      restyleNewman: () => {},
      restyleDiagram: (target, patch, structures) => {
        const cur = doc.shapes.get(target)?.diagram;
        if (!cur) return;
        doc.edit('Restyle Diagram', () => {
          if (structures) applyDiagramStructures(doc, target, structures, POINTS, { diagram: { ...cur, ...patch } });
          else putDiagram(doc, POINTS, { ...cur, ...patch }, { x: 100, y: 100 }, target);
        });
      },
    });
    pane.refresh();
    return {
      doc,
      id,
      pane,
      setShown: (v: boolean) => { shown = v; },
      setSelected: (v: number | null) => { selected = v; },
      getEdited: () => edited,
      getEditedStruct: () => editedStruct,
    };
  }

  function mountWithPlate(d = newDSplitPlate(ACS_1996.bondLength)) {
    return mountDoc((doc) => putPlate(doc, POINTS, d, { x: 100, y: 100 }));
  }

  it('surfaces all 9 coordination geometries, metal ion, d count, spin, and Edit… for d-orbital splitting', () => {
    const { doc, id, pane, getEdited } = mountWithPlate();
    expect(pane.el.hidden).toBe(false);
    expect(pane.el.querySelector('.dp-title')?.textContent).toBe('d-Orbital Splitting');

    const geoSel = pane.el.querySelector<HTMLSelectElement>('select[data-dp-field="geometry"]')!;
    expect([...geoSel.options].map((o) => o.value)).toEqual(D_GEOMETRIES.map((g) => g.id));
    expect(geoSel.options.length).toBe(9);

    // Switch to Trigonal Bipyramidal (tbp) directly from the quick card
    geoSel.value = 'tbp';
    geoSel.dispatchEvent(new Event('change'));
    pane.refresh();
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.geometry).toBe('tbp');

    // Click Edit… button
    pane.el.querySelector<HTMLButtonElement>('.dp-edit')!.click();
    expect(getEdited()).toBe(id);
  });

  it('folds to a compact › tab and unfolds back, and hides when deselected or outside Canvas mode', () => {
    const { pane, setSelected, setShown } = mountWithPlate(newPlate('mo', ACS_1996.bondLength));
    expect(pane.el.querySelector('.dp-title')?.textContent).toBe('MO Diagram');
    expect(pane.isFolded).toBe(false);

    pane.el.querySelector<HTMLButtonElement>('.dp-fold')!.click();
    expect(pane.isFolded).toBe(true);
    expect(pane.el.classList.contains('is-folded')).toBe(true);
    expect(pane.el.querySelector('.dp-unfold')).not.toBeNull();

    pane.el.querySelector<HTMLButtonElement>('.dp-unfold')!.click();
    expect(pane.isFolded).toBe(false);
    expect(pane.el.querySelector('.dp-title')?.textContent).toBe('MO Diagram');

    setSelected(null);
    pane.refresh();
    expect(pane.el.hidden).toBe(true);

    setSelected(1);
    setShown(false);
    pane.refresh();
    expect(pane.el.hidden).toBe(true);
  });

  it('auto-calculates d electrons live while typing Metal Ion without overwriting focus, and offers a one-click fix on mismatch', () => {
    const { doc, id, pane } = mountWithPlate();
    const inp = pane.el.querySelector<HTMLInputElement>('input[data-dp-field="ion"]')!;
    const dn = pane.el.querySelector<HTMLSelectElement>('select[data-dp-field="d"]')!;
    expect(pane.el.querySelector<HTMLElement>('.dp-warn')?.hidden).toBe(true);

    // Focus Metal Ion and type Fe2+ live: Fe²⁺ is 3d⁶ (Miessler, Fischer and Tarr, 5th ed., Table 10.6, p. 374)
    inp.focus();
    inp.value = 'Fe2+';
    inp.dispatchEvent(new Event('input'));
    pane.refresh();
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.ion).toBe('Fe^{2+}');
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.d).toBe(6);
    // Typed ASCII stays untouched until blur so caret position is preserved
    expect(inp.value).toBe('Fe2+');
    inp.dispatchEvent(new Event('blur'));
    expect(inp.value).toBe('Fe²⁺');

    // Override d count to d⁵: chemistry warning banner surfaces with one-click Use d⁶ fix
    dn.value = '5';
    dn.dispatchEvent(new Event('change'));
    pane.refresh();
    const warnBox = pane.el.querySelector<HTMLElement>('.dp-warn')!;
    expect(warnBox.hidden).toBe(false);
    expect(warnBox.querySelector('.dp-warn-text')?.textContent).toBe('Fe²⁺ has 3d⁶ (6 d electrons), not d⁵.');
    const fixBtn = warnBox.querySelector<HTMLButtonElement>('.dp-fix')!;
    expect(fixBtn.textContent).toBe('Use d⁶');

    fixBtn.click();
    pane.refresh();
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.d).toBe(6);
    expect(warnBox.hidden).toBe(true);
  });

  it('renders a clean Outline Table for a selected Diagram without Layout/Colors/Mirror, with indent controls', () => {
    const initial: DiagramData = newDiagram('process', 'Mix\nHeat\nQuench');
    const { doc, id, pane, getEditedStruct } = mountDoc((d) => putDiagram(d, POINTS, initial, { x: 100, y: 100 }));

    expect(pane.el.querySelector('.dp-title')?.textContent).toBe('Diagram');
    expect(pane.el.querySelector('select[data-dp-field="layout"]')).toBeNull();
    expect(pane.el.querySelector('select[data-dp-field="colours"]')).toBeNull();
    expect(pane.el.querySelector('input[data-dp-field="rounded"]')).toBeNull();
    expect(pane.el.querySelector('input[data-dp-field="shadow"]')).toBeNull();
    expect(pane.el.querySelector('[data-dp-act="mirror"]')).toBeNull();

    // A `process` draws the lines under an item too: each row has its indent and outdent buttons
    expect(pane.el.querySelectorAll('.dp-indent-btns')).toHaveLength(3);
    const inputs = [...pane.el.querySelectorAll<HTMLInputElement>('.dp-outline-input')];
    expect(inputs.map((i) => i.value)).toEqual(['Mix', 'Heat', 'Quench']);

    // Live typing updates diagram text while keeping focus cleanly on the active input
    inputs[0].focus();
    inputs[0].value = 'Combine';
    inputs[0].dispatchEvent(new Event('input'));
    pane.refresh();
    expect(document.activeElement).toBe(inputs[0]);
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Combine\nHeat\nQuench');

    // Tab indents row 2 and Shift+Tab brings it back; on row 1, which can go under nothing, it moves on
    const tab = (i: number, shiftKey = false) => {
      const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      pane.el.querySelectorAll<HTMLInputElement>('.dp-outline-input')[i].dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(tab(0)).toBe(false);
    expect(tab(0, true)).toBe(false);
    expect(tab(1)).toBe(true);
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Combine\n\tHeat\nQuench');
    expect(tab(1)).toBe(false);
    expect(tab(1, true)).toBe(true);
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Combine\nHeat\nQuench');

    // Structure button shows `⎔+` when empty and `⎔✓` when a structure is held on `doc`
    const structBtns0 = [...pane.el.querySelectorAll<HTMLButtonElement>('.dp-struct-btn')];
    expect(structBtns0[1].textContent).toBe('⎔+');
    structBtns0[1].click();
    expect(getEditedStruct()).toEqual({ frameId: id, line: 2 });

    const ethane = new Doc();
    ethane.edit('Ethane', () => {
      const a1 = ethane.addAtom(0, 0, 6).id;
      const a2 = ethane.addAtom(14, 0, 6).id;
      ethane.addBond(a1, a2, 1);
    });
    applyDiagramStructures(doc, id, { 2: ethane.contents() }, POINTS);
    pane.refresh();
    expect(pane.el.querySelectorAll<HTMLButtonElement>('.dp-struct-btn')[1].textContent).toBe('⎔✓');

    // Footer `+ Add Item` appends Step 4; `×` removes a row
    pane.el.querySelector<HTMLButtonElement>('[data-dp-act="add-item"]')!.click();
    pane.refresh();
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Combine\nHeat\nQuench\nStep 4');
    pane.el.querySelectorAll<HTMLButtonElement>('[data-dp-act="remove-item"]')[3].click();
    pane.refresh();
    expect(doc.shapes.get(id)!.diagram!.text).toBe('Combine\nHeat\nQuench');

    // Hierarchical `org` diagram: shows `⇤` / `⇥` indent/outdent buttons and indents rows
    const orgMount = mountDoc((d) => putDiagram(d, POINTS, newDiagram('org', 'PI\nPostdoc\nStudent'), { x: 100, y: 100 }));
    expect(orgMount.pane.el.querySelectorAll('.dp-indent-btns')).toHaveLength(3);
    orgMount.pane.el.querySelectorAll<HTMLButtonElement>('[data-dp-act="indent"]')[1].click();
    orgMount.pane.refresh();
    expect(orgMount.doc.shapes.get(orgMount.id)!.diagram!.text).toBe('PI\n\tPostdoc\nStudent');
    expect(orgMount.pane.el.querySelectorAll<HTMLElement>('.dp-outline-row')[1].style.marginLeft).toBe('12px');
  });

  it('renders a Simplified Bulk Table + Gear Settings Flyout (in popupHost) without Mirror for a selected Energy Diagram', () => {
    // 1 thermochemical kcal = 4.184 kJ exactly (IUPAC Green Book, 3rd ed., RSC Publishing, 2007, p. 112;
    // CODATA 2018: 1 E_h = 627.509474 kcal/mol = 2625.499639 kJ/mol, ratio = 4.184).
    const initial: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔG',
      unit: 'kcal/mol',
      w: 280,
      h: 180,
      paths: [
        {
          name: 'Uncatalyzed',
          color: '#c00000',
          points: [{ label: 'SM', g: 0 }, { label: 'TS‡', g: 10 }, { label: 'P', g: -5 }],
        },
        {
          name: 'Catalyzed',
          color: '#000000',
          points: [{ label: 'SM', g: 0 }, { label: 'TS-cat‡', g: 5 }, { label: 'P', g: -5 }],
        },
      ],
    };
    const { doc, id, pane } = mountDoc((d) => putEnergy(d, plainMeasure(d), initial, { x: 100, y: 100 }));

    expect(pane.el.querySelector('.dp-title')?.textContent).toBe('Energy Diagram');
    expect(pane.el.querySelector('[data-dp-act="mirror"]')).toBeNull();

    // Parameters are NOT inline in .dp-body; instead .dp-body has the pathway selector + simplified bulk table
    expect(pane.el.querySelector('.dp-body select[data-dp-field="style"]')).toBeNull();
    const pathSel = pane.el.querySelector<HTMLSelectElement>('select.dp-path-sel')!;
    expect(pathSel).not.toBeNull();
    expect(pathSel.options).toHaveLength(2);

    const rows = [...pane.el.querySelectorAll<HTMLElement>('.dp-energy-row')];
    expect(rows).toHaveLength(3);
    const val1 = rows[1].querySelector<HTMLInputElement>('.dp-en-val')!;
    expect(val1.value).toBe('10');

    // Edit energy live in the simplified bulk table while preserving focus
    val1.focus();
    val1.value = '12.5';
    val1.dispatchEvent(new Event('input'));
    pane.refresh();
    expect(document.activeElement).toBe(val1);
    expect(doc.shapes.get(id)!.energy!.paths[0].points[1].g).toBe(12.5);

    // Append a species with `+ Species` and remove it with `×`
    pane.el.querySelector<HTMLButtonElement>('[data-dp-act="add-species"]')!.click();
    pane.refresh();
    expect(pane.el.querySelectorAll('.dp-energy-row')).toHaveLength(4);
    pane.el.querySelectorAll<HTMLButtonElement>('[data-dp-act="remove-species"]')[3].click();
    pane.refresh();
    expect(pane.el.querySelectorAll('.dp-energy-row')).toHaveLength(3);

    // Open Gear Settings Flyout at top right
    const gear = pane.el.querySelector<HTMLButtonElement>('button.dp-gear')!;
    expect(gear.getAttribute('aria-label')).toBe('Energy Diagram Settings');
    gear.click();

    const fly = document.querySelector<HTMLElement>('.dp-settings-fly')!;
    expect(fly).not.toBeNull();
    expect(fly.parentElement).toBe(document.body);
    // Esc in a window opened over the page is that window's (coordinators #1531)
    const over = document.createElement('dialog');
    over.className = 'is-modal';
    over.open = true;
    document.body.append(over);
    over.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(fly.isConnected).toBe(true);
    over.remove();

    // Switch unit from kcal/mol to kJ/mol inside the flyout:
    // 12.5 kcal/mol = 52.3 kJ/mol, −5 kcal/mol = −20.92 kJ/mol (1 cal_th = 4.184 J, IUPAC Green Book)
    const unitSel = fly.querySelector<HTMLSelectElement>('select[data-dp-field="unit"]')!;
    unitSel.value = 'kJ/mol';
    unitSel.dispatchEvent(new Event('change'));
    pane.refresh();
    const converted = doc.shapes.get(id)!.energy!;
    expect(converted.unit).toBe('kJ/mol');
    expect(converted.paths[0].points.map((p) => p.g)).toEqual([0, 52.3, -20.92]);

    // Flyout stays open while toggling Overall Change and setting Y/X axis labels
    expect(document.querySelector('.dp-settings-fly')).not.toBeNull();
    const overall = fly.querySelector<HTMLInputElement>('input[data-dp-field="overall"]')!;
    overall.checked = true;
    overall.dispatchEvent(new Event('change'));
    const yLabel = fly.querySelector<HTMLInputElement>('input[data-dp-field="yLabel"]')!;
    yLabel.value = 'Free energy';
    yLabel.dispatchEvent(new Event('input'));
    const xLabel = fly.querySelector<HTMLInputElement>('input[data-dp-field="xLabel"]')!;
    xLabel.value = 'Step';
    xLabel.dispatchEvent(new Event('input'));
    pane.refresh();

    expect(doc.shapes.get(id)!.energy!.overall).toBe(true);
    expect(doc.shapes.get(id)!.energy!.look?.yTitle).toBe('Free energy');
    expect(doc.shapes.get(id)!.energy!.look?.xTitle).toBe('Step');

    // Pressing Escape closes the settings flyout
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(document.querySelector('.dp-settings-fly')).toBeNull();
  });

  it('builds all 7 textbook Newman presets with valid V2000 molblocks and rotatable C–C single bonds', () => {
    expect(NEWMAN_PRESETS.map((p) => p.id)).toEqual([
      'butane', 'ethane', 'dichloroethane', 'difluoroethane', 'propanal', 'chloropropanal', 'butanediol',
    ]);
    for (const p of NEWMAN_PRESETS) {
      const built = p.build();
      expect(newmanPreset(p.id)?.name).toBe(p.name);
      expect(built.molblock).toContain('V2000');
      expect(built.doc.atoms.get(built.frontId)?.z).toBe(6);
      expect(built.doc.atoms.get(built.backId)?.z).toBe(6);
      const bond = [...built.doc.bonds.values()].find(
        (b) => (b.a1 === built.frontId && b.a2 === built.backId) || (b.a1 === built.backId && b.a2 === built.frontId),
      );
      expect(bond?.order, p.id).toBe(1);
    }
  });
});
