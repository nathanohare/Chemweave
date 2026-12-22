// @vitest-environment jsdom
//
// Tests for the SmartArt Diagram Studio (`src/ui/diagram-dialog.ts`) and structured contextual
// chip, hierarchy & block helpers (`src/design/diagram-rows.ts`).

import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { recordPicture, pictureSvg } from '../src/render/picture';
import {
  DIAGRAM_CATEGORIES, DIAGRAM_LAYOUTS, diagramParts, heldLines, newDiagram, renderDiagramDoc, type DiagramData,
} from '../src/design/diagrams';
import {
  fromRows, mirrorDiagramRows, moveDiagramBlock, rowDate, rowFlowKind, rowIcon, rowLane, rowsOf,
  rowWithParts, setRowFlowKind, setRowIcon, usesHierarchy, type DiagramRow,
} from '../src/design/diagram-rows';
import { askDiagram } from '../src/ui/diagram-dialog';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

afterEach(() => {
  document.body.replaceChildren();
});

function renderPreview(d: DiagramData, structures?: Record<string, Contents>): string {
  const doc = renderDiagramDoc(d, structures);
  const pic = recordPicture(doc, 2);
  return pic ? pictureSvg(pic) : '';
}

function makeChain(nAtoms: number): Contents {
  const d = new Doc();
  d.edit('Chain', () => {
    let prev = d.addAtom(0, 0, 6).id;
    for (let k = 1; k < nAtoms; k++) {
      const next = d.addAtom(k * 14, (k % 2) * 8, 6).id;
      d.addBond(prev, next, 1);
      prev = next;
    }
  });
  return d.contents();
}

describe('diagram-rows contextual chip, hierarchy & block helpers', () => {
  it('flags usesHierarchy(layout) true for every layout that draws the lines under an item, which is all of them', () => {
    const hierarchical = DIAGRAM_LAYOUTS.filter((l) => usesHierarchy(l.id)).map((l) => l.id).sort();
    expect(hierarchical).toEqual([
      'arch', 'arrow-circles', 'blocks', 'chevrons', 'cycle', 'dated-timeline', 'equation', 'funnel',
      'gantt', 'honeycomb', 'horizontal-list', 'icon-list', 'matrix', 'org', 'process', 'pyramid',
      'radial', 'ring', 'steps', 'swimlane', 'target', 'timeline', 'tree-h', 'venn', 'vertical-list',
      'vertical-process',
    ]);
    // each one draws a line indented under its second item
    for (const l of DIAGRAM_LAYOUTS) {
      const drawn = diagramParts(newDiagram(l.id, 'First\nSecond\n\tUnderneath\nThird')).shapes;
      expect(JSON.stringify(drawn), l.id).toContain('Underneath');
    }
    // a layout this version doesn't know
    expect(usesHierarchy('no-such-layout')).toBe(false);
  });

  it('sets and clears [icon] tags on icon-list rows while preserving rich formatting alignment', () => {
    const d: DiagramData = {
      ...newDiagram('icon-list', '[flask] CH2Cl2 wash'),
      rich: { 1: [{ text: 'CH' }, { text: '2', sub: true }, { text: 'Cl' }, { text: '2', sub: true }, { text: ' wash', bold: true }] },
    };
    const [r0] = rowsOf(d);
    const parsed = rowIcon(r0);
    expect(parsed.icon).toBe('flask');
    expect(parsed.words).toBe('CH2Cl2 wash');
    expect(parsed.wordsRich?.some((p) => p.text === ' wash' && p.bold)).toBe(true);

    // Accepts both bare tag and `icon:` prefix
    const swapped = setRowIcon(r0, 'icon:beaker-outline');
    expect(swapped.label).toBe('[beaker-outline] CH2Cl2 wash');
    expect(fromRows([swapped], 'icon-list')).toEqual({
      text: '[beaker-outline] CH2Cl2 wash',
      rich: d.rich,
    });

    const cleared = setRowIcon(swapped, null);
    expect(cleared.label).toBe('CH2Cl2 wash');
    expect(rowIcon(cleared)).toMatchObject({ icon: null, words: 'CH2Cl2 wash' });
    expect(fromRows([cleared], 'icon-list').rich).toEqual(d.rich);
  });

  it('splits and updates swimlane lanes matching diagrams.ts without mangling ratios like 3:1', () => {
    expect(rowLane({ level: 0, label: 'Facility: Run HRMS' })).toEqual({ lane: 'Facility', words: 'Run HRMS' });
    expect(rowLane({ level: 0, label: 'Mix 3:1' })).toEqual({ lane: '', words: 'Mix 3:1' });

    const r0 = rowsOf({
      layout: 'swimlane',
      text: 'Student: Submit sample',
      rich: { 1: [{ text: 'Student: ' }, { text: 'Submit', italic: true }, { text: ' sample' }] },
    })[0];
    expect(rowLane(r0)).toEqual({
      lane: 'Student',
      words: 'Submit sample',
      wordsRich: [{ text: 'Submit', italic: true }, { text: ' sample' }],
    });

    const moved = rowWithParts(r0, { lane: 'Analytical Lab' }, 'swimlane');
    expect(moved.label).toBe('Analytical Lab: Submit sample');
    expect(rowLane(moved)).toEqual({
      lane: 'Analytical Lab',
      words: 'Submit sample',
      wordsRich: [{ text: 'Submit', italic: true }, { text: ' sample' }],
    });

    const unlaned = rowWithParts(moved, { lane: '' }, 'swimlane');
    expect(unlaned.label).toBe('Submit sample');
    expect(fromRows([unlaned], 'swimlane').rich).toEqual({
      1: [{ text: 'Submit', italic: true }, { text: ' sample' }],
    });
  });

  it('splits and updates dated-timeline and gantt dates while keeping rich task names', () => {
    const r0 = rowsOf({
      layout: 'gantt',
      text: '\tMix at 2:1: Jan – Mar 2026',
      rich: { 1: [{ text: 'Mix at 2:1', bold: true }, { text: ': Jan – Mar 2026' }] },
    })[0];
    expect(r0.level).toBe(1);
    expect(rowDate(r0, 'gantt')).toEqual({
      date: 'Jan – Mar 2026',
      words: 'Mix at 2:1',
      wordsRich: [{ text: 'Mix at 2:1', bold: true }],
    });
    // In a non-dated layout, colons are kept as plain text
    expect(rowDate(r0, 'process').date).toBe('');

    const reDated = rowWithParts(r0, { date: 'Apr – Jun 2026' }, 'gantt');
    expect(reDated.label).toBe('Mix at 2:1: Apr – Jun 2026');
    expect(rowDate(reDated, 'gantt')).toEqual({
      date: 'Apr – Jun 2026',
      words: 'Mix at 2:1',
      wordsRich: [{ text: 'Mix at 2:1', bold: true }],
    });

    const undated = rowWithParts(reDated, { date: '' }, 'gantt');
    expect(undated.label).toBe('Mix at 2:1');
    expect(undated.rich).toEqual([{ text: 'Mix at 2:1', bold: true }]);
  });

  it('maps flowchart / swimlane node kinds (step, decision, terminal) to diagrams.ts geometries', () => {
    expect(rowFlowKind({ level: 0, label: 'Start' })).toEqual({ kind: 'terminal', words: 'Start' });
    expect(rowFlowKind({ level: 0, label: 'Data good?' })).toEqual({ kind: 'decision', words: 'Data good' });
    expect(rowFlowKind({ level: 0, label: 'Submit sample' })).toEqual({ kind: 'step', words: 'Submit sample' });

    const stepRow: DiagramRow = { level: 0, label: 'Facility: Pure by TLC', rich: [{ text: 'Facility: ' }, { text: 'Pure', bold: true }, { text: ' by TLC' }] };
    const asDec = setRowFlowKind(stepRow, 'decision');
    expect(asDec.label).toBe('Facility: Pure by TLC?');
    const backStep = setRowFlowKind(asDec, 'step');
    expect(backStep.label).toBe('Facility: Pure by TLC');
    expect(rowLane(backStep).wordsRich).toEqual([{ text: 'Pure', bold: true }, { text: ' by TLC' }]);

    const asTerm = setRowFlowKind(stepRow, 'terminal');
    expect(asTerm.label).toBe('Facility: Start');

    const geos = diagramParts(newDiagram('swimlane', `${asTerm.label}\n${backStep.label}\n${asDec.label}`))
      .shapes.filter((s) => heldLines(s))
      .map((s) => s.geo);
    expect(geos).toEqual(['fcTerminator', 'roundRect', 'fcDecision']);
  });

  it('reorders top-level blocks together with their indented child items', () => {
    const rows = rowsOf({ text: 'First\n\t1a\n\t1b\nSecond\nThird\n\t3a' });
    const moved = moveDiagramBlock(rows, 0, 2);
    expect(fromRows(moved).text).toBe('Second\nThird\n\t3a\nFirst\n\t1a\n\t1b');
    expect(fromRows(mirrorDiagramRows(rows)).text).toBe('Third\n\t3a\nSecond\nFirst\n\t1a\n\t1b');
  });
});

describe('SmartArt Diagram Studio UI', () => {
  it('Insert Diagram shows category pills & layout gallery (without Mirror), while Edit Diagram uses a 2-column outline + preview/style studio without layout gallery', async () => {
    const insertPending = askDiagram(null, { preview: renderPreview, scale: 1 });
    const insertDlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    expect(insertDlg).not.toBeNull();
    expect(insertDlg.classList.contains('is-editing')).toBe(false);
    expect(insertDlg.querySelector('[data-act="mirror"]')).toBeNull();

    // Category pills: All + 8 categories
    const pills = [...insertDlg.querySelectorAll<HTMLButtonElement>('.dg-cat-pill')];
    expect(pills.map((b) => b.dataset.cat)).toEqual(['all', ...DIAGRAM_CATEGORIES]);

    // Filter to Cycle category
    insertDlg.querySelector<HTMLButtonElement>('.dg-cat-pill[data-cat="Cycle"]')!.click();
    const visibleCycle = [...insertDlg.querySelectorAll<HTMLButtonElement>('.dg-layout')].filter((b) => !b.hidden);
    expect(visibleCycle.map((b) => b.dataset.layout)).toEqual(['cycle', 'ring', 'radial']);

    // Search within all categories
    insertDlg.querySelector<HTMLButtonElement>('.dg-cat-pill[data-cat="all"]')!.click();
    const search = insertDlg.querySelector<HTMLInputElement>('.dg-search')!;
    search.value = 'honeycomb';
    search.dispatchEvent(new Event('input'));
    const visibleSearch = [...insertDlg.querySelectorAll<HTMLButtonElement>('.dg-layout')].filter((b) => !b.hidden);
    expect(visibleSearch.map((b) => b.dataset.layout)).toEqual(['honeycomb']);

    // Collapse and expand the layout gallery rail
    const galBtn = insertDlg.querySelector<HTMLButtonElement>('[data-act="toggle-gallery"]')!;
    expect(galBtn.getAttribute('aria-expanded')).toBe('true');
    galBtn.click();
    expect(galBtn.getAttribute('aria-expanded')).toBe('false');
    expect(insertDlg.querySelector<HTMLElement>('.dg-rail')!.hidden).toBe(true);
    galBtn.click();
    expect(galBtn.getAttribute('aria-expanded')).toBe('true');
    expect(insertDlg.querySelector<HTMLElement>('.dg-rail')!.hidden).toBe(false);

    // Visual theme pills sync with hidden <select name="colours">
    const monoPill = insertDlg.querySelector<HTMLButtonElement>('.dg-theme-pill[data-theme="mono"]')!;
    monoPill.click();
    expect(insertDlg.querySelector<HTMLSelectElement>('select[name="colours"]')!.value).toBe('mono');
    expect(monoPill.getAttribute('aria-checked')).toBe('true');

    insertDlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const inserted = await insertPending;
    expect(inserted?.colours).toBe('mono');

    // Edit Diagram mode: omits .dg-cats, .dg-gallery-btn, .dg-rail and Mirror, and places .dg-preview + .dg-look in right column
    const editPending = askDiagram(newDiagram('process', 'Mix\nHeat\nQuench'), { preview: renderPreview, scale: 1 });
    const editDlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    expect(editDlg.classList.contains('is-editing')).toBe(true);
    expect(editDlg.querySelector('.dg-body')?.classList.contains('dg-gallery-collapsed')).toBe(true);
    expect(editDlg.querySelector('.dg-cats')).toBeNull();
    expect(editDlg.querySelector('.dg-gallery-btn')).toBeNull();
    expect(editDlg.querySelector('.dg-rail')).toBeNull();
    expect(editDlg.querySelector('[data-act="mirror"]')).toBeNull();
    expect(editDlg.querySelector('.dg-stage-col .dg-preview')).not.toBeNull();
    expect(editDlg.querySelector('.dg-stage-col .dg-look')).not.toBeNull();

    editDlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    expect(await editPending).toBeNull();
  });

  it('shows indent/outdent controls in process layouts as in hierarchical ones, and lets Tab move on from an item that can go no further down', async () => {
    const pending = askDiagram(null, { preview: renderPreview, scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;

    // `process` draws the lines under an item -> indent buttons, and Tab indents the second item
    dlg.querySelector<HTMLButtonElement>('.dg-layout[data-layout="process"]')!.click();
    const procRows = [...dlg.querySelectorAll<HTMLElement>('.dg-row')];
    expect(procRows[0].style.marginLeft).toBe('0px');
    expect(dlg.querySelectorAll('.dg-indent-btns')).toHaveLength(procRows.length);
    const tab = (i: number, shiftKey = false) => {
      const el = dlg.querySelectorAll<HTMLElement>('.dg-row')[i];
      const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      el.focus();
      el.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const levels = () => [...dlg.querySelectorAll<HTMLElement>('.dg-card')].map((c) => c.dataset.level).join('');
    // (the first item can't go under anything: Tab is the browser's, so the keyboard isn't held in the list)
    expect(tab(0)).toBe(false);
    expect(tab(0, true)).toBe(false);
    expect(tab(1)).toBe(true);
    expect(levels()).toBe('01000');
    expect(tab(1)).toBe(false);
    expect(tab(1, true)).toBe(true);
    expect(levels()).toBe('00000');

    // Switch to `org` (Hierarchy) -> `.dg-indent-btns` appear and Tab indents item 2!
    dlg.querySelector<HTMLButtonElement>('.dg-layout[data-layout="org"]')!.click();
    expect(dlg.querySelectorAll('.dg-indent-btns').length).toBeGreaterThan(0);
    const orgCards = [...dlg.querySelectorAll<HTMLElement>('.dg-card')];
    const beforeLevel = Number(orgCards[1].dataset.level);
    dlg.querySelectorAll<HTMLButtonElement>('[data-act="indent"]')[1].click();
    expect(Number(dlg.querySelectorAll<HTMLElement>('.dg-card')[1].dataset.level)).toBe(beforeLevel + 1);

    dlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    await pending;
  });

  it('renders attached structures in the live preview and supports adding, editing and removing structures per outline row', async () => {
    const initialStruct = makeChain(2);
    const drawnNewStruct = makeChain(4);
    let thumbCount = 0;
    let savedStructures: Record<string, Contents> | undefined;

    const editing = newDiagram('process', 'Reactant\nProduct');
    const previewWithoutStructs = renderPreview(editing, {});

    const pending = askDiagram(editing, {
      preview: renderPreview,
      scale: 1,
      structures: { 1: initialStruct },
      structureHooks: {
        edit: async () => drawnNewStruct,
        paste: async () => drawnNewStruct,
        fromText: async () => drawnNewStruct,
        thumb: (_c, canvas) => { thumbCount++; canvas.dataset.painted = '1'; },
      },
      onSaveStructures: (s) => { savedStructures = s; },
    });

    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const structBtns = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')];
    expect(structBtns).toHaveLength(2);
    expect(structBtns[0].classList.contains('has-struct')).toBe(true);
    expect(structBtns[0].querySelector('canvas')?.dataset.painted).toBe('1');
    expect(thumbCount).toBeGreaterThanOrEqual(1);
    expect(structBtns[1].textContent).toBe('+ Structure');

    // Live preview includes the attached structure (differs from structure-free SVG)
    const previewHtmlInitial = dlg.querySelector('.dg-preview')!.innerHTML;
    expect(previewHtmlInitial).not.toBe(previewWithoutStructs);

    // Click `+ Structure` on row 2 -> calls structureHooks.edit and attaches the 4-atom structure!
    structBtns[1].click();
    await new Promise((r) => setTimeout(r, 0));
    const afterBtns = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')];
    expect(afterBtns[1].classList.contains('has-struct')).toBe(true);

    // Click attached structure on row 1 -> opens popupMenu inside popupHost (inside open dialog) and Remove Structure works
    afterBtns[0].click();
    const menu = dlg.querySelector<HTMLElement>('.popup-menu')!;
    expect(menu).not.toBeNull();
    const menuLabels = [...menu.querySelectorAll('button')].map((b) => b.textContent);
    expect(menuLabels).toContain('Edit Structure…');
    expect(menuLabels).toContain('Remove Structure');
    [...menu.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Remove Structure')!.click();

    expect(dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[0].classList.contains('has-struct')).toBe(false);

    // Add a new item before submitting and verify structure mapping stays on line 2
    dlg.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();
    dlg.querySelectorAll<HTMLElement>('.dg-row')[2].focus();

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = await pending;
    expect(out?.figs?.['2']).toBeDefined();
    expect(out?.figs?.['1']).toBeUndefined();
    expect(Object.keys(savedStructures ?? {})).toEqual(['2']);
    expect(savedStructures?.['2'].atoms).toHaveLength(4);
  });

  it('edits Icon List items via visual icon chips and a popupHost icon picker without raw brackets in RichField', async () => {
    const editing = newDiagram('icon-list', '[flask-round-bottom] Synthesis\nAnalysis');
    const pending = askDiagram(editing, { preview: renderPreview, scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;

    const fields = [...dlg.querySelectorAll<HTMLElement>('.dg-row')];
    expect(fields.map((f) => f.textContent)).toEqual(['Synthesis', 'Analysis']);

    const chips = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-icon-chip')];
    expect(chips).toHaveLength(2);
    expect(chips[0].dataset.icon).toBe('flask-round-bottom');
    expect(chips[1].textContent).toBe('+ Icon');

    // Open icon picker on second card: popover mounts inside open dialog (via popupHost), never orphaned under body
    chips[1].click();
    const pop = dlg.querySelector<HTMLElement>('.dg-icon-pop')!;
    expect(pop).not.toBeNull();
    expect(pop.parentElement).toBe(dlg);

    // Choose `microscope` from curated chemistry icons
    pop.querySelector<HTMLButtonElement>('.dg-icon-opt[data-icon="microscope"]')!.click();
    expect(dlg.querySelector('.dg-icon-pop')).toBeNull();

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = await pending;
    expect(out?.text).toBe('[flask-round-bottom] Synthesis\n[microscope] Analysis');
  });

  it('edits Swimlane lanes & flowchart shapes and Gantt dates via contextual chips, and focuses cards on SVG shape click', async () => {
    const editing = newDiagram('swimlane', 'Student: Start\nStudent: Weigh reagent\nNMR: Pure?');
    const pending = askDiagram(editing, { preview: renderPreview, scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;

    // Clean words in RichFields — no `Student:` or `?` shown as raw punctuation!
    const boxes = [...dlg.querySelectorAll<HTMLElement>('.dg-row')];
    expect(boxes.map((b) => b.textContent)).toEqual(['Start', 'Weigh reagent', 'Pure']);

    const laneInputs = [...dlg.querySelectorAll<HTMLInputElement>('.dg-lane-chip')];
    expect(laneInputs.map((i) => i.value)).toEqual(['Student', 'Student', 'NMR']);

    const flowChips = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')];
    expect(flowChips.map((b) => b.dataset.kind)).toEqual(['terminal', 'step', 'decision']);

    // Cycle item 2: step -> decision -> terminal -> back to step (restoring 'Weigh reagent'!)
    flowChips[1].click();
    expect(dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')[1].dataset.kind).toBe('decision');
    dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')[1].click();
    expect(dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')[1].dataset.kind).toBe('terminal');
    dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')[1].click();
    expect(dlg.querySelectorAll<HTMLButtonElement>('.dg-flow-chip')[1].dataset.kind).toBe('step');
    expect(dlg.querySelectorAll<HTMLElement>('.dg-row')[1].textContent).toBe('Weigh reagent');

    // Update lane on item 2
    const lane2 = dlg.querySelectorAll<HTMLInputElement>('.dg-lane-chip')[1];
    lane2.value = 'Synthesis Lab';
    lane2.dispatchEvent(new Event('input'));

    // Click shape 3 in the live SVG preview -> focuses card 3's RichField!
    const hit2 = dlg.querySelector<Element>('.dg-preview [data-item="2"]')!;
    expect(hit2).not.toBeNull();
    hit2.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.activeElement).toBe(dlg.querySelectorAll<HTMLElement>('.dg-row')[2]);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const swimOut = await pending;
    expect(swimOut?.text).toBe('Student: Start\nSynthesis Lab: Weigh reagent\nNMR: Pure?');

    // Verify Gantt date chip serialization in Insert Diagram mode
    const ganttPending = askDiagram(null, { preview: renderPreview, scale: 1 });
    const ganttDlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    ganttDlg.querySelector<HTMLButtonElement>('.dg-layout[data-layout="gantt"]')!.click();
    const date0 = ganttDlg.querySelectorAll<HTMLInputElement>('.dg-date-chip')[0];
    date0.value = 'Jan – Mar 2026';
    date0.dispatchEvent(new Event('input'));

    ganttDlg.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();
    const countBeforeDel = ganttDlg.querySelectorAll('.dg-card').length;
    ganttDlg.querySelectorAll<HTMLButtonElement>('.dg-del')[countBeforeDel - 1].click();
    expect(ganttDlg.querySelectorAll('.dg-card')).toHaveLength(countBeforeDel - 1);

    ganttDlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const ganttOut = await ganttPending;
    expect(ganttOut?.layout).toBe('gantt');
    expect(ganttOut?.text.split('\n')[0]).toContain(': Jan – Mar 2026');
  });
});
