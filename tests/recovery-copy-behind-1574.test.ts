// @vitest-environment jsdom
//
// Recovery copies made while another tab is showing: a spreadsheet's structures are measured in the
// spreadsheet's own drawing style and theme whatever tab shows, and a copy that fails is said once
// while the other tabs still get theirs.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => null }));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Tab, Workspace } from '../src/workspace';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';

const EMPTY = { atoms: [], bonds: [], arrows: [], captions: [] } as never;

describe('recovery copy of a sheet behind another tab', () => {
  let fonts: string[] = [];
  beforeEach(() => {
    fonts = [];
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k === 'measureText' ? (s: string) => { fonts.push(String(t.font)); return { width: 6 * s.length }; } : k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => { t[k as string] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const view = () => {
    // (as with no spreadsheet showing: the grid has no drawing style to measure a structure in)
    const host = new Proxy({ structureBox: () => { throw new Error('no drawing style'); } }, { get: (t, k) => (k in t ? t[k as 'structureBox'] : () => false) }) as unknown as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    return new SheetView(root, host);
  };

  it('measures its rows with its own structures sizes while no spreadsheet shows', () => {
    const wb = new Workbook(['Sheet1']);
    wb.sheets[0].setCell(0, 0, { structure: makeStructure(EMPTY) });
    const heights = view().autoHeightsIn(wb, wb.sheets[0], () => ({ w: 60, h: 75 }));
    expect(heights.get(0)).toBeGreaterThan(40);
  });

  it('fits wrapped text in its own theme font while another spreadsheet shows', () => {
    const v = view();
    v.show(new Workbook(['Sheet1']));
    const wb = new Workbook(['Sheet1']);
    wb.theme = 'Office Classic' as never;
    const own = wb.sheets[0];
    own.setCell(0, 0, { input: 'several words that wrap in one narrow cell', style: { wrap: true } });
    const seen = vi.spyOn(v as never, 'font' as never).mockImplementation(function (this: { wb: Workbook }) { return this.wb === wb ? 'own' : 'other'; } as never);
    fonts = [];
    v.autoHeightsIn(wb, own, () => ({ w: 1, h: 1 }));
    expect(new Set(fonts)).toEqual(new Set(['own']));
    seen.mockRestore();
    expect((v as unknown as { wb: Workbook }).wb).not.toBe(wb);
  });
});

describe('a recovery copy that fails', () => {
  const tabOf = (id: number, name: string) => ({ id, name, mode: 'drawing', ref: { kind: 'none' }, stamp: null, dirty: true }) as unknown as Tab;
  function setup() {
    document.body.replaceChildren();
    const tabs = [tabOf(1, 'Book1.xlsx'), tabOf(2, 'Notes.docx')];
    const bad = new Set([1]);
    const ws = { tabs, fileTabs: tabs, token: () => tick, copyOf: async (t: Tab) => { if (bad.has(t.id)) throw new Error('The disk is full'); return { name: t.name, data: new Uint8Array([1]) }; } } as unknown as Workspace;
    let tick = 1;
    const k = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const notices = () => [...document.querySelectorAll('.keep-notice')].map((n) => n.textContent!);
    return { k, tabs, bad, notices, change: () => { tick++; } };
  }

  it('is said once, naming the file, and the other tabs are still copied', async () => {
    const { k, notices, change } = setup();
    await expect(k.copyNow()).rejects.toThrow('The disk is full');
    expect(k.recovery.copied(2, 1)).toBe(true);
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('Book1.xlsx');
    expect(notices()[0]).not.toContain('Notes.docx');
    // dismissed: not said again while it goes on failing
    [...document.querySelectorAll<HTMLButtonElement>('.keep-notice button')].find((b) => b.textContent === 'Dismiss')!.click();
    change();
    await k.copyNow().catch(() => {});
    expect(notices()).toHaveLength(0);
  });

  it('goes once the copy is made, and names a further tab that fails', async () => {
    const { k, bad, notices, change } = setup();
    await k.copyNow().catch(() => {});
    bad.add(2); change();
    await k.copyNow().catch(() => {});
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('Book1.xlsx and Notes.docx');
    bad.clear();
    await k.copyNow();
    expect(notices()).toHaveLength(0);
  });

  it('goes when the tab is closed', async () => {
    const { k, tabs, notices } = setup();
    await k.copyNow().catch(() => {});
    k.dropped(tabs[0]);
    expect(notices()).toHaveLength(0);
  });
});
