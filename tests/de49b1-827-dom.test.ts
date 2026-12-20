// @vitest-environment jsdom
// Fixes for batch 827 that need a page (the NMR panel, the 3-D viewer).
import { describe, expect, it, vi } from 'vitest';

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
