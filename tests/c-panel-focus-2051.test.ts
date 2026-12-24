// @vitest-environment jsdom
//
// Coordinators #2051: the focus in the Spreadsheet's Side Panel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubBrowser, rig } from './review-batch12-harness';

describe('the Spreadsheet’s Side Panel', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('doesn’t move the focus to a cell’s button after a shape was shown', () => {
    const r = rig();
    const mode = r.priv as unknown as { renderPanel(): void; panel: HTMLElement; view: { pickObject(id: string | null): void } };
    const s = r.wb.sheet;
    r.wb.edit('t', () => { s.setInput(0, 0, '=1+1'); s.setObjects([{ id: 'o1', kind: 'shape', shape: 'rect', at: { row: 5, col: 5, dx: 0, dy: 0 }, w: 80, h: 60 } as never]); });
    mode.renderPanel();
    // (the panel builds the cell again, with the focus where it was)
    const box = () => [...mode.panel.querySelectorAll<HTMLElement>('input, button')];
    box()[0].focus();
    mode.renderPanel();
    expect(mode.panel.contains(document.activeElement)).toBe(true);
    mode.view.pickObject('o1');
    mode.renderPanel();
    const first = mode.panel.querySelector<HTMLElement>('button, input, select, textarea, [tabindex]')!;
    first.focus();
    expect(document.activeElement).toBe(first);
    mode.view.pickObject(null);
    mode.renderPanel();
    expect(mode.panel.contains(document.activeElement)).toBe(false);
  });
});
