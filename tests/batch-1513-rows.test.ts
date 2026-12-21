// @vitest-environment jsdom
//
// The Diagram window's cards and the Canvas's outline pane: what is typed is kept as it is typed,
// one input event for each character, as a person types it.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { ENERGY_DEFAULTS } from '../src/design/energy';
import { newDSplitPlate } from '../src/design/plates';
import { diagramParts, newDiagram, putDiagram, type DiagramData } from '../src/design/diagrams';
import { fromRows, rowFlowKind, rowsOf, setRowFlowKind } from '../src/design/diagram-rows';
import { askDiagram } from '../src/ui/diagram-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
window.requestAnimationFrame = () => 0; // (no canvas here to draw the page on)

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const TAB = '\t';

function open(layout: string, text: string, rich?: DiagramData['rich']) {
  const pending = askDiagram({ ...newDiagram(layout, text), ...(rich ? { rich } : {}) }, { preview: () => '', scale: 1 });
  const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
  const words = (i: number) => dlg.querySelectorAll<HTMLElement>('.dg-row')[i];
  const chip = (i: number, kind: 'lane' | 'date') => dlg.querySelectorAll('.dg-card')[i].querySelector<HTMLInputElement>(`.dg-${kind}-chip`)!;
  const button = (i: number, kind: 'icon' | 'flow') => dlg.querySelectorAll('.dg-card')[i].querySelector<HTMLButtonElement>(`.dg-${kind}-chip`)!;
  /** Type at the end of item i's words, or in place of them. */
  const typeWords = (i: number, text: string, replace = false) => {
    const el = words(i);
    el.focus();
    const sel = document.getSelection()!;
    sel.selectAllChildren(el);
    if (replace && el.textContent) el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    else sel.collapseToEnd();
    for (const data of text) el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true }));
  };
  const key = (i: number, k: string, shiftKey = false) => words(i).dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
  const save = async () => {
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    return (await pending)!;
  };
  return { dlg, words, chip, button, typeWords, key, save };
}

/** Type in an ordinary box, in place of what it holds. */
function typeBox(box: HTMLInputElement, text: string): void {
  box.focus();
  box.value = '';
  box.dispatchEvent(new Event('input'));
  for (const c of text) {
    box.value += c;
    box.dispatchEvent(new Event('input'));
  }
}

describe('words typed in a swimlane step', () => {
  it('keep a colon of their own when the step has its lane', async () => {
    const w = open('swimlane', 'Facility: Run');
    w.typeWords(0, 'TLC: one spot', true);
    w.chip(0, 'lane').focus();
    expect(w.words(0).textContent).toBe('TLC: one spot');
    expect(w.chip(0, 'lane').value).toBe('Facility');
    expect((await w.save()).text).toBe('Facility: TLC: one spot');
  });

  it('name the lane of a step that has none, as the guide teaches, and the lane goes to its box', async () => {
    const w = open('swimlane', 'Step 1');
    w.typeWords(0, 'Student: Submit sample', true);
    expect(w.chip(0, 'lane').value).toBe('Student');
    w.key(0, 'Enter');
    expect([w.words(0).textContent, w.chip(0, 'lane').value, w.chip(1, 'lane').value]).toEqual(['Submit sample', 'Student', 'Student']);
    w.typeWords(1, 'TLC: one spot');
    expect((await w.save()).text).toBe('Student: Submit sample\nStudent: TLC: one spot');
  });

  it('stay whole while another lane is typed letter by letter', async () => {
    const w = open('swimlane', 'Facility: TLC: one spot');
    typeBox(w.chip(0, 'lane'), 'Stockroom');
    expect((await w.save()).text).toBe('Stockroom: TLC: one spot');
  });

  it('stay whole when the shape is changed, through all three shapes and back', async () => {
    expect(setRowFlowKind({ level: 0, label: 'Facility: Check: pure' }, 'decision').label).toBe('Facility: Check: pure?');
    const w = open('swimlane', 'Facility: Check: pure');
    w.button(0, 'flow').click();
    expect(w.button(0, 'flow').dataset.kind).toBe('decision');
    expect(w.words(0).textContent).toBe('Check: pure');
    w.button(0, 'flow').click();
    expect(w.words(0).textContent).toBe('Start');
    w.button(0, 'flow').click();
    expect((await w.save()).text).toBe('Facility: Check: pure');
  });

  it('keep their bold and italic letters beside a colon', async () => {
    const w = open('swimlane', 'Facility: TLC: one', { 1: [{ text: 'Facility: TLC: ' }, { text: 'one', bold: true }] });
    w.typeWords(0, ' spot');
    const out = await w.save();
    expect(out.text).toBe('Facility: TLC: one spot');
    expect(out.rich).toEqual({ 1: [{ text: 'Facility: TLC: ' }, { text: 'one spot', bold: true }] });
  });

  it('with a question mark typed inside them get no second one', async () => {
    const w = open('swimlane', 'Facility: Run');
    w.typeWords(0, 'Pure? then ship', true);
    expect((await w.save()).text).toBe('Facility: Pure? then ship');
  });
});

describe('the date box', () => {
  it('writes only the finished date after the task, whatever it passes through', async () => {
    for (const [layout, date] of [['gantt', 'Mar 2026'], ['gantt', '2026-03'], ['dated-timeline', '3 – 7 Mar 2026'], ['gantt', 'Week 2 – 5']]) {
      const w = open(layout, 'Task\nOther: Apr 2026');
      typeBox(w.chip(0, 'date'), date);
      w.words(1).focus();
      expect(w.words(0).textContent).toBe('Task');
      expect(w.chip(0, 'date').value).toBe(date);
      expect((await w.save()).text).toBe(`Task: ${date}\nOther: Apr 2026`);
    }
  });

  it('keeps a mistyped date to be put right, also after another item is added', async () => {
    const w = open('gantt', 'Task');
    typeBox(w.chip(0, 'date'), 'Mrch 2026');
    w.dlg.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();
    expect([w.words(0).textContent, w.chip(0, 'date').value]).toEqual(['Task', 'Mrch 2026']);
    typeBox(w.chip(0, 'date'), 'March 2026');
    expect((await w.save()).text).toBe('Task: March 2026');
  });
});

describe('a date or ratio typed in an item', () => {
  it('goes to the empty date box instead of being deleted', async () => {
    const w = open('gantt', 'Task');
    w.typeWords(0, 'Coupling: Apr - May 2026', true);
    expect(w.chip(0, 'date').value).toBe('Apr - May 2026');
    w.chip(0, 'date').focus();
    expect(w.words(0).textContent).toBe('Coupling');
    expect((await w.save()).text).toBe('Coupling: Apr - May 2026');
  });

  it('stays in the words when the item has its date', async () => {
    const w = open('dated-timeline', 'Ligand: Mar 2026');
    w.typeWords(0, ' 3:1');
    w.chip(0, 'date').focus();
    expect(w.words(0).textContent).toBe('Ligand 3:1');
    expect((await w.save()).text).toBe('Ligand 3:1: Mar 2026');
  });

  it('is no counted step when it is a ratio, so a date typed next keeps it', async () => {
    const w = open('gantt', 'Task');
    w.typeWords(0, 'Ligand 3:1', true);
    w.chip(0, 'date').focus();
    expect([w.words(0).textContent, w.chip(0, 'date').value]).toEqual(['Ligand 3:1', '']);
    typeBox(w.chip(0, 'date'), 'Mar 2026');
    expect((await w.save()).text).toBe('Ligand 3:1: Mar 2026');
  });
});

describe('lines under an item', () => {
  it('can be made with Tab in a chevron process, a timeline and a bending process', async () => {
    for (const layout of ['chevrons', 'timeline', 'arch', 'arrow-circles', 'honeycomb']) {
      const w = open(layout, 'Design\nRetrosynthesis');
      w.key(1, 'Tab');
      expect((await w.save()).text, layout).toBe(`Design\n${TAB}Retrosynthesis`);
    }
  });

  it('stay indented when an outline is pasted into a timeline', async () => {
    const w = open('timeline', 'Phase 1');
    w.typeWords(0, '', true);
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => `Phase 1\n${TAB}Literature\nPhase 2` } });
    w.words(0).dispatchEvent(e);
    expect((await w.save()).text).toBe(`Phase 1\n${TAB}Literature\nPhase 2`);
  });

  it('get back their lane, date or icon when moved in and out again', async () => {
    for (const [layout, line] of [['swimlane', 'Facility: TLC: pure?'], ['dated-timeline', 'Exam: Apr 2026'], ['icon-list', '[flask] Synthesis']]) {
      const w = open(layout, `First\n${line}`);
      w.key(1, 'Tab');
      expect(w.words(1).textContent, layout).toBe(line);
      w.key(1, 'Tab', true);
      expect((await w.save()).text, layout).toBe(`First\n${line}`);
    }
  });
});

describe('the Tab key', () => {
  it('leaves an item that can go no further up or down, so the keyboard is not held in the outline', async () => {
    const w = open('org', `Lead\n${TAB}Member`);
    const taken = (i: number, shiftKey: boolean) => {
      const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      w.words(i).dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect([taken(0, false), taken(0, true), taken(1, false), taken(1, true)]).toEqual([false, false, false, true]);
    expect((await w.save()).text).toBe('Lead\nMember');
  });
});

describe('a step typed as (Start)', () => {
  it('is an ordinary step in the card, as it is drawn', () => {
    const geo = (label: string) => diagramParts(newDiagram('swimlane', `Student: ${label}`)).shapes.filter((s) => s.name).map((s) => s.geo);
    expect(geo('(Start)')).toEqual(['roundRect']);
    expect(rowFlowKind({ level: 0, label: '(Start)' })).toEqual({ kind: 'step', words: '(Start)' });
    expect(geo('Start')).toEqual(['fcTerminator']);
    const w = open('swimlane', 'Student: (Start)\nStudent: Start\nStudent: Check: Start');
    expect([0, 1, 2].map((i) => w.button(i, 'flow').dataset.kind)).toEqual(['step', 'terminal', 'step']);
    expect(w.words(0).textContent).toBe('(Start)');
  });
});

describe('an icon typed in square brackets', () => {
  it('becomes the item\'s icon in the Diagram window, in place of the one before', async () => {
    for (const text of ['Work-up', '[microscope] Work-up']) {
      const w = open('icon-list', text);
      w.typeWords(0, '[flask] Synthesis', true);
      expect(w.button(0, 'icon').dataset.icon).toBe('flask');
      w.dlg.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.focus();
      expect(w.words(0).textContent).toBe('Synthesis');
      expect((await w.save()).text).toBe('[flask] Synthesis');
    }
  });

  it('is not made of brackets the item\'s words already began with', async () => {
    const w = open('icon-list', '[flask] [Pd] catalyst');
    w.typeWords(0, 's');
    expect((await w.save()).text).toBe('[flask] [Pd] catalysts');
  });

  it('becomes the item\'s icon in the outline pane beside a diagram too', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let id = 0;
    doc.edit('Put', () => { id = putDiagram(doc, POINTS, newDiagram('icon-list', '[microscope] Work-up\nAnalysis'), { x: 100, y: 100 }); });
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, restyleEnergy: () => {}, restylePlate: () => {}, restyleNewman: () => {},
      restyleDiagram: (t, patch) => {
        const cur = doc.shapes.get(t)!.diagram!;
        doc.edit('Restyle', () => { putDiagram(doc, POINTS, { ...cur, ...patch }, { x: 100, y: 100 }, t); });
        pane.refresh();
      },
    });
    pane.refresh();
    const inputs = () => pane.el.querySelectorAll<HTMLInputElement>('.dp-outline-input');
    typeBox(inputs()[0], '[flask] Synthesis');
    expect(doc.shapes.get(id)!.diagram!.text).toBe('[flask] Synthesis\nAnalysis');
    inputs()[1].focus();
    expect(inputs()[0].value).toBe('Synthesis');
    // and typing on from there keeps it
    typeBox(inputs()[0], 'Route');
    expect(doc.shapes.get(id)!.diagram!.text).toBe('[flask] Route\nAnalysis');
  });
});

describe('Enter at the start of an item', () => {
  it('leaves the date, icon, shape and lane with the words that move down', async () => {
    const cases: [string, string, string][] = [
      ['gantt', 'Synthesis: Jan – Mar 2026', '\nSynthesis: Jan – Mar 2026'],
      ['dated-timeline', 'Exam: Apr 2026', '\nExam: Apr 2026'],
      ['icon-list', '[flask] Synthesis', '\n[flask] Synthesis'],
      ['flowchart', 'Pure?', '\nPure?'],
      ['swimlane', 'Facility: Pure?', 'Facility:\nFacility: Pure?'],
    ];
    for (const [layout, line, want] of cases) {
      const w = open(layout, line);
      w.words(0).focus();
      document.getSelection()!.collapse(w.words(0), 0);
      w.key(0, 'Enter');
      expect(w.words(0).textContent, layout).toBe('');
      w.typeWords(0, 'Order');
      expect((await w.save()).text, layout).toBe(want.replace(/^(Facility:)?/, (m) => (m ? `${m} Order` : 'Order')));
    }
  });

  it('is taken back by Backspace, with nothing lost', async () => {
    for (const [layout, line] of [['gantt', 'Synthesis: Jan – Mar 2026'], ['icon-list', '[flask] [Pd] catalyst'], ['flowchart', 'Pure?'], ['swimlane', 'Facility: Pure?']]) {
      const w = open(layout, line);
      w.words(0).focus();
      document.getSelection()!.collapse(w.words(0), 0);
      w.key(0, 'Enter');
      document.getSelection()!.collapse(w.words(1), 0);
      w.key(1, 'Backspace');
      expect((await w.save()).text, layout).toBe(line);
    }
  });
});

describe('Backspace joining an item to the one above', () => {
  const join = async (layout: string, text: string) => {
    const w = open(layout, text);
    w.words(1).focus();
    document.getSelection()!.collapse(w.words(1), 0);
    w.key(1, 'Backspace');
    return (await w.save()).text;
  };
  it('keeps the lower item\'s date, lane or icon when the upper one has none', async () => {
    expect(await join('gantt', 'Route\nscouting: Mar 2026')).toBe('Routescouting: Mar 2026');
    expect(await join('swimlane', 'Run\nFacility: NMR')).toBe('Facility: RunNMR');
    expect(await join('icon-list', 'Work-up\n[flask] drying')).toBe('[flask] Work-updrying');
  });
  it('keeps the upper item\'s own when it has one', async () => {
    expect(await join('gantt', 'Route: Jan 2026\nscouting: Mar 2026')).toBe('Routescouting: Jan 2026');
    expect(await join('swimlane', 'Student: Run\nFacility: NMR')).toBe('Student: RunNMR');
    expect(await join('icon-list', '[atom] Work-up\n[flask] drying')).toBe('[atom] Work-updrying');
  });
});

describe('Enter in the box that filters the layouts', () => {
  it('chooses the first layout found and leaves the window open', () => {
    void askDiagram(null, { preview: () => '', scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const box = dlg.querySelector<HTMLInputElement>('.dg-search')!;
    const chosen = () => dlg.querySelector<HTMLElement>('.dg-layout.on')!.dataset.layout;
    const enter = () => {
      const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      box.dispatchEvent(e);
      return e.defaultPrevented; // (a browser submits the form when it isn't)
    };
    const was = chosen();
    expect(enter()).toBe(true);
    expect(chosen()).toBe(was);
    typeBox(box, 'venn');
    expect(enter()).toBe(true);
    expect(chosen()).toBe('venn');
    typeBox(box, 'no such layout');
    expect(enter()).toBe(true);
    expect(chosen()).toBe('venn');
    expect(dlg.isConnected).toBe(true);
  });
});

describe('typing in the quick controls beside a figure', () => {
  /** The pane beside a figure, both on the program's own editor, with a clock the test moves. */
  function beside(put: (ed: Editor) => void) {
    document.body.replaceChildren();
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    const m = plainMeasure(doc);
    Object.assign(ed, { measure: () => m, fullMeasure: () => m });
    put(ed);
    const id = [...doc.shapes.values()].find((s) => s.diagram || s.energy || s.plate)!.id;
    const at = { x: 300, y: 200 };
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, restyleNewman: () => {},
      restyleEnergy: (t, patch, onto) => ed.putEnergyDiagram({ ...doc.shapes.get(t)!.energy!, ...patch }, at, t, undefined, onto),
      restylePlate: (t, patch, onto) => ed.putPlateAt({ ...doc.shapes.get(t)!.plate!, ...patch }, at, t, undefined, onto),
      restyleDiagram: (t, patch, structures, onto) => { ed.putDiagramAt({ ...doc.shapes.get(t)!.diagram!, ...patch }, at, t, undefined, structures, onto); },
    });
    ed.onChange = () => pane.refresh();
    pane.refresh();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const field = (name: string) => document.querySelector<HTMLInputElement>(`input[data-dp-field="${name}"]`)!;
    /** One input event for each character, a tenth of a second apart, after what the field holds. */
    const type = (name: string, text: string) => {
      if (document.activeElement !== field(name)) field(name).focus();
      for (const c of text) {
        now += 100;
        field(name).value += c;
        field(name).dispatchEvent(new Event('input'));
      }
    };
    /** How many steps Undo takes to have nothing left but the figure itself. */
    const steps = () => { let n = 0; while (doc.undoLabel.startsWith('Change') || doc.undoLabel.startsWith('Edit')) { ed.undo(); n++; } return n; };
    return { doc, ed, pane, field, type, steps, shape: () => doc.shapes.get(id)!, wait: (ms: number) => { now += ms; } };
  }
  const diagram = (text = 'Step\nEnd') => beside((ed) => { ed.putDiagramAt(newDiagram('process', text), { x: 300, y: 200 }); });
  const energy = () => beside((ed) => ed.putEnergyDiagram({
    ...structuredClone(ENERGY_DEFAULTS), quantity: 'ΔG', unit: 'kcal/mol', w: 280, h: 180,
    paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'TS', g: 1 }, { label: 'B', g: -2 }] }],
  }, { x: 300, y: 200 }));

  it('is one step for an item of a diagram, taken back and done again whole', () => {
    const w = diagram();
    w.type('dg-row-0', ' one');
    expect(w.shape().diagram!.text).toBe('Step one\nEnd');
    w.ed.undo();
    expect(w.shape().diagram!.text).toBe('Step\nEnd');
    expect(w.field('dg-row-0').value).toBe('Step');
    w.ed.redo();
    expect(w.shape().diagram!.text).toBe('Step one\nEnd');
    expect(w.field('dg-row-0').value).toBe('Step one');
    expect(w.steps()).toBe(1);
  });

  it('is one step for a species, an energy, an axis label and a metal ion', () => {
    const e = energy();
    e.type('en-label-0', 'bcd');
    expect(e.shape().energy!.paths[0].points[0].label).toBe('Abcd');
    expect(e.steps()).toBe(1);
    e.type('en-val-1', '2.5');
    expect(e.shape().energy!.paths[0].points[1].g).toBe(12.5);
    expect(e.steps()).toBe(1);
    e.pane.el.querySelector<HTMLButtonElement>('.dp-gear')!.click();
    e.type('yLabel', 'Energy');
    // (Enter with nothing changed adds nothing)
    e.wait(5000);
    e.field('yLabel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(e.shape().energy!.look!.yTitle).toBe('Energy');
    expect(e.steps()).toBe(1);
    expect(e.shape().energy!.look?.yTitle).toBeUndefined();

    const p = beside((ed) => ed.putPlateAt(newDSplitPlate(ACS_1996.bondLength), { x: 300, y: 200 }));
    const was = p.shape().plate!.mo!.dsplit!.ion;
    p.field('ion').focus();
    p.field('ion').value = '';
    for (const text of ['Fe2+', 'Fe3+']) {
      p.wait(100);
      p.field('ion').value = text;
      p.field('ion').dispatchEvent(new Event('input'));
    }
    expect(p.shape().plate!.mo!.dsplit!.ion).toBe('Fe^{3+}');
    expect(p.steps()).toBe(1);
    expect(p.shape().plate!.mo!.dsplit!.ion).toBe(was);
  });

  it('goes on from the words Undo brought back, not the ones it took away', () => {
    const w = diagram();
    w.type('dg-row-0', 's');
    w.ed.undo();
    expect([document.activeElement, w.field('dg-row-0').value]).toEqual([w.field('dg-row-0'), 'Step']);
    w.type('dg-row-0', ' b');
    expect(w.shape().diagram!.text).toBe('Step b\nEnd');
  });

  it('starts another step in another field, and in the same one entered again', () => {
    const w = diagram();
    w.type('dg-row-0', ' a');
    w.type('dg-row-1', ' b');
    w.type('dg-row-0', ' c');
    expect(w.shape().diagram!.text).toBe('Step a c\nEnd b');
    const texts = [1, 2, 3].map(() => { w.ed.undo(); return w.shape().diagram!.text; });
    expect(texts).toEqual(['Step a\nEnd b', 'Step a\nEnd', 'Step\nEnd']);

    const again = diagram();
    again.type('dg-row-0', ' a');
    again.field('dg-row-0').blur();
    again.type('dg-row-0', ' b');
    expect(again.steps()).toBe(2);
  });

  it('starts another step after a pause', () => {
    const w = diagram();
    w.type('dg-row-0', ' a');
    w.wait(600);
    w.type('dg-row-0', ' b');
    w.ed.undo();
    expect(w.shape().diagram!.text).toBe('Step a\nEnd');
    expect(w.steps()).toBe(1);
  });

  it('starts another step after an Undo, an Undo and Redo, or another change', () => {
    const w = diagram();
    w.type('dg-row-0', ' a');
    w.ed.undo();
    w.type('dg-row-0', ' b');
    expect(w.shape().diagram!.text).toBe('Step b\nEnd');
    expect(w.doc.canRedo()).toBe(false);
    expect(w.steps()).toBe(1);

    const r = diagram();
    r.type('dg-row-0', ' a');
    r.ed.undo();
    r.ed.redo();
    r.type('dg-row-0', ' b');
    r.ed.undo();
    expect(r.shape().diagram!.text).toBe('Step a\nEnd');

    const o = diagram();
    o.type('dg-row-0', ' a');
    o.doc.edit('Add Atom', () => { o.doc.addAtom(10, 10, 6); });
    o.ed.changed();
    o.type('dg-row-0', ' b');
    o.ed.undo();
    expect([o.shape().diagram!.text, o.doc.atoms.size]).toEqual(['Step a\nEnd', 1]);
    o.ed.undo();
    expect([o.shape().diagram!.text, o.doc.atoms.size]).toEqual(['Step a\nEnd', 0]);
  });
});

it('a diagram opened and saved again keeps every line as it was', async () => {
  const lines: [string, string][] = [
    ['swimlane', 'Student: Start\nTLC: one: two\nFacility:\n(Start)\nReally??\n三味: 試料を測る?'],
    ['gantt', `Route\n${TAB}Fragment A: Jan – Feb 2026\nMix 3:1\nDue: TBD\nMix 2:1: Q3 2026`],
    ['icon-list', `[flask] CO2\n[Pd] catalyst\n${TAB}[atom] note\n[]`],
  ];
  for (const [layout, text] of lines) {
    expect(fromRows(rowsOf({ layout, text }), layout).text).toBe(text);
    expect((await open(layout, text).save()).text).toBe(text);
  }
});
