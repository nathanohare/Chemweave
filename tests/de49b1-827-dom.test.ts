// @vitest-environment jsdom
// Fixes for batch 827 that need a page (the NMR panel, the 3-D viewer).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';

// (no source needed: a molfile of two carbons, only a structure to show)
const ETHANE = ['', '', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.0000    0.0000    0.0000 C   0  0', '  1  2  1  0', 'M  END'].join('\n');

describe('NMR panel Spectrum window after the selection changes', () => {
  it('lets go of the last selection\'s spectrum as soon as the panel is rebuilt', () => {
    const host: NmrHost = { url: '', graph: vi.fn(async () => null), redraw: vi.fn(), copy: vi.fn(async () => {}), flash: vi.fn() } as unknown as NmrHost;
    const nmr = new NmrPanel(host);
    const win = { visible: true, refresh: vi.fn(), forget: vi.fn(), highlight: vi.fn(), close: vi.fn(), open: vi.fn() };
    (nmr as unknown as { win: unknown }).win = win;
    const root = document.createElement('div');
    root.innerHTML = '<div class="frag"><div class="an-buttons"></div></div>';
    document.body.append(root);
    nmr.attach(root, [{ molblock: ETHANE, map: [0, 1] } as never]);
    expect(win.refresh).toHaveBeenCalled();
    root.remove();
  });

  // Review of the fix above: clearing the selection left the window with the last spectrum.
  it('lets go of it when nothing is selected', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    // (main.ts is the app's shell and can't be loaded in a test: the empty-selection branch is checked in its source)
    const empty = src.slice(src.indexOf('Select a structure to see its formula and masses.'));
    expect(empty.slice(0, empty.indexOf('return;'))).toContain('nmrPanel.attach(panel, [], true)');
    const host: NmrHost = { url: '', graph: vi.fn(async () => null), redraw: vi.fn(), copy: vi.fn(async () => {}), flash: vi.fn() } as unknown as NmrHost;
    const nmr = new NmrPanel(host);
    const win = { visible: true, refresh: vi.fn(), forget: vi.fn(), highlight: vi.fn(), close: vi.fn(), open: vi.fn() };
    const inner = nmr as unknown as { win: unknown; shown: Map<number, unknown> };
    inner.win = win;
    inner.shown.set(0, { solvent: 'CDCl3' });
    nmr.attach(document.createElement('div'), []);
    expect(inner.shown.size).toBe(0);
    expect(win.refresh).toHaveBeenCalled();
  });

  // Outside review: with another structure selected, the window kept the last spectrum until the
  // new one was analysed, and for good when that failed.
  it('lets go of it before another selection is analysed', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    // (main.ts can't be loaded in a test: the selected branch of the analysis is checked in its source)
    const run = src.slice(src.indexOf('async function runAnalysis('));
    const before = run.slice(run.indexOf('const seq = ++analysisSeq;'), run.indexOf('await chem.analyze('));
    expect(before).toContain('nmrPanel.attach(panel, [])');
  });
});

describe('3-D Model window conformer tip and xTB note', () => {
  it('gives this conformer\'s energy above the lowest, and names its own energy as that', async () => {
    const { conformerTip } = await import('../src/ui/viewer3d');
    // (no source needed: energies made up to check the wording)
    const tip = conformerTip('MMFF94s+', 12.5, 10);
    expect(tip).toContain('this one +2.50 kcal/mol');
    expect(tip).toContain('its own energy 12.50 kcal/mol');
  });

  it('says a single-point xTB run worked out energies, not that it re-optimized', async () => {
    const { xtbFoundText } = await import('../src/ui/viewer3d');
    expect(xtbFoundText(5, 'GFN2-xTB single points')).not.toMatch(/re-optimized/);
    expect(xtbFoundText(5, 'GFN2-xTB')).toBe('The lowest 5 re-optimized with GFN2-xTB.');
  });

  // Review of the fix above: the note named the method twice, in nested brackets, and the message at
  // the end and the help still said a single-point run refined or re-optimized the conformers.
  it('names a single-point run once, and says what it did at the end and in the help', async () => {
    const { xtbFoundText, xtbDoneText, TIER_TIPS } = await import('../src/ui/viewer3d');
    const note = xtbFoundText(5, 'GFN2-xTB (ALPB water) single points');
    expect(note.match(/GFN2-xTB/g)).toHaveLength(1);
    expect(note).not.toMatch(/\([^)]*\(/);
    expect(xtbDoneText(5, 'GFN2-xTB single points')).not.toMatch(/[Rr]efined/);
    expect(xtbDoneText(5, 'GFN2-xTB single points', true)).not.toMatch(/[Rr]efined/);
    expect(xtbDoneText(5, 'GFN2-xTB')).toBe('Refined 5 conformers with GFN2-xTB; ranked again by their xTB energies.');
    expect(TIER_TIPS.xtb).toMatch(/Optimize each conformer/);
    const src = readFileSync('src/ui/viewer3d.ts', 'utf8');
    expect(src.slice(src.indexOf("'xTB Refine: "), src.indexOf("'xTB Refine: ") + 300)).toMatch(/Optimize each conformer/);
  });

  // Outside review: the note said the energies were at MMFF94s+ shapes, which a molecule with no
  // MMFF parameters (most metals) doesn't have; the help named the checkbox "Optimize off", which
  // no control reads, and said "energies" twice in one sentence.
  it('names the checkbox as it reads, and does not say the shapes came from MMFF94s+', async () => {
    const { xtbFoundText, TIER_TIPS } = await import('../src/ui/viewer3d');
    expect(xtbFoundText(5, 'GFN2-xTB single points')).not.toMatch(/MMFF/);
    const src = readFileSync('src/ui/viewer3d.ts', 'utf8');
    const label = /label: '(Optimize each conformer)[^']*', value: String\(p\.opt\)/.exec(src)?.[1];
    expect(label).toBe('Optimize each conformer');
    const help = src.slice(src.indexOf("'xTB Refine: "), src.indexOf("'xTB Refine: ") + 300);
    for (const text of [TIER_TIPS.xtb, help]) {
      expect(text).toContain(`"${label}"`);
      expect(text).not.toMatch(/Optimize off/);
    }
    expect(TIER_TIPS.xtb.match(/energ/g)).toHaveLength(1);
  });
});

describe('3-D Model window Export menu', () => {
  it('closes when Export is pressed again and when the window closes', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const { Viewer3d } = await import('../src/ui/viewer3d');
    const v = new Viewer3d(() => {});
    const btn = (v as unknown as { exportBtn: HTMLButtonElement }).exportBtn;
    (v as unknown as { box: { show(): void } }).box.show();
    btn.click();
    expect(document.querySelectorAll('.v3d-menu').length).toBe(1);
    btn.click();
    expect(document.querySelectorAll('.v3d-menu').length).toBe(0);
    btn.click();
    expect(document.querySelectorAll('.v3d-menu').length).toBe(1);
    v.close();
    expect(document.querySelectorAll('.v3d-menu').length).toBe(0);
    vi.unstubAllGlobals();
  });
});
