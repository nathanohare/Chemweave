// @vitest-environment jsdom
// Gaussian/ORCA Input: a basis set that covers the molecule's elements.
// Source: https://gaussian.com/basissets/, the table "Applies to": 6-31G and 6-311G H to Kr; QZVP and Def2 H to La
// and Hf to Rn; SDD all but Fr and Ra. Atomic numbers: Kr 36, Pd 46, I 53, La 57, Eu 63 (IUPAC periodic table).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Q from '../src/chem/qm-input';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import type { Model3d } from '../src/chem/model3d-build';

const hydride = (z: number): Model3d => ({
  atoms: [{ z, charge: 0 }, { z: 1, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1, aromatic: false }],
  conformers: [{ xyz: [0, 0, 0, 1.6, 0, 0], energy: 10 }],
});

describe('Gaussian/ORCA Input for a molecule with iodine', () => {
  beforeAll(() => {
    const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
    Element.prototype.scrollIntoView ??= function () {};
    HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
      get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
      set: (t, k: string, v) => { t[k] = v; return true; },
    })) as never;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
  });
  afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box, .v3d-menu')) d.remove(); vi.restoreAllMocks(); });
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  /** The method offered, what was saved and what was said, with the method typed over it if one is given. */
  const save = async (z: number, typed?: string, program = 'gaussian', remembered?: string, qm: Record<string, unknown> = { program, method: remembered }) => {
    const said = vi.fn(), v = new Viewer3d(said);
    let text = '';
    const saveFiles = vi.fn(async (files: { text: string }[]) => { text = files[0].text; return 'a file'; });
    const prefs = { xtb: { exe: 'xtb', solvent: '', opt: true, count: 10 }, qm, save: vi.fn() };
    v.tools = { search: vi.fn(), stop: vi.fn(), prefs, saveFiles } as unknown as ConformerTools;
    const canvas = (v as unknown as { canvas: HTMLCanvasElement }).canvas;
    Object.defineProperty(canvas, 'clientWidth', { value: 300 });
    Object.defineProperty(canvas, 'clientHeight', { value: 200 });
    v.show(hydride(z), 'Hydride', () => {});
    void (v as unknown as { exportQm(): Promise<void> }).exportQm();
    await tick(5);
    const box = document.querySelector<HTMLInputElement>('dialog.ask [data-field=method] input')!, offered = box.value;
    if (typed) box.value = typed;
    document.querySelector<HTMLFormElement>('dialog.ask form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await tick(10);
    return { offered, text, kept: prefs.qm.method, said: said.mock.calls.map((c) => String(c[0])).filter((t) => t.startsWith('Saved')).join() };
  };

  it('offers the def2-SVP basis set, as 6-31G(d) ends at krypton', async () => {
    const got = await save(53);
    expect(got.offered).toBe('B3LYP/def2SVP EmpiricalDispersion=GD3BJ');
    expect(got.text).toContain('#p B3LYP/def2SVP');
    expect(got.said).not.toContain('cover');
    // (and where the other program's spelling is swapped for it; the lighter halogens keep what was offered)
    expect(Q.methodFor('gaussian', 'B3LYP D3BJ def2-SVP', hydride(46))).toBe('B3LYP/def2SVP EmpiricalDispersion=GD3BJ');
    expect((await save(35)).offered).toBe('B3LYP/6-31G(d) EmpiricalDispersion=GD3BJ');
    expect((await save(53, undefined, 'orca')).offered).toBe('B3LYP D3BJ def2-SVP');
  });
  it('goes by this molecule’s elements, not by what was offered for the one before', async () => {
    const prefs: Record<string, unknown> = { program: 'gaussian' };
    await save(53, undefined, 'gaussian', undefined, prefs);
    expect((await save(6, undefined, 'gaussian', undefined, prefs)).offered).toBe('B3LYP/6-31G(d) EmpiricalDispersion=GD3BJ');
    const light = 'B3LYP/6-31G(d) EmpiricalDispersion=GD3BJ';
    expect((await save(53, undefined, 'gaussian', light)).offered).toBe('B3LYP/def2SVP EmpiricalDispersion=GD3BJ');
    // (a method of one's own is kept)
    expect((await save(53, 'M062X/def2TZVP')).kept).toBe('M062X/def2TZVP');
    expect((await save(6, undefined, 'gaussian', 'M062X/def2TZVP')).offered).toBe('M062X/def2TZVP');
    expect((await save(63)).offered).toBe('B3LYP/SDD EmpiricalDispersion=GD3BJ');
  });
  it('says so after saving one that doesn’t cover an element, and still saves it', async () => {
    const got = await save(53, 'M062X/6-311++G(d,p)');
    expect(got.text).toContain('#p M062X/6-311++G(d,p)');
    expect(got.said).toContain('don’t cover I,');
    expect(got.said).toContain('such as def2SVP');
    expect((await save(63, 'PBE1PBE/def2TZVP')).said).toContain('such as SDD');
    expect((await save(53, 'B3LYP/aug-cc-pVTZ')).said).toContain('don’t cover I,');
    for (const m of ['B3LYP/SDD', 'B3LYP/LANL2DZ', 'B3LYP/GenECP', 'PM6']) expect((await save(53, m)).said, m).not.toContain('cover');
    expect((await save(53, 'B3LYP D3BJ def2-SVP', 'orca')).said).not.toContain('cover');
  });
});
