// @vitest-environment jsdom
//
// App shell fixes for Newman projections and torsion charts: a recalculated projection is stamped
// with the structure it was worked out for, and cancelling the window stops the xTB runs.
// main.ts runs the whole app when imported, so its parts are taken from its source and run with what
// they use passed in; the part that decides when no further xtb run starts is a function of its own, run for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { xtbScanEnergies, refineWithXtb, type XtbRunner } from '../src/chem/xtb';
import type { Model3d } from '../src/chem/model3d-build';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); document.body.replaceChildren(); });

/** Water-sized model: three atoms, four shapes of it. */
const model: Model3d = {
  atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
  bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
  conformers: [0, 1, 2, 3].map((k) => ({ xyz: [0, 0, 0, 1 + k / 10, 0, 0, 0, 1, 0], energy: k })),
};

describe('cancelling a torsion chart scan with xTB', () => {
  it('starts no further xtb run once cancelled, and does not wait for the answer of the one running', async () => {
    let cancelled = false;
    const started: string[] = [];
    const run: XtbRunner = async (job) => {
      started.push(job.xyz.split('\n')[1]);
      if (started.length === 2) cancelled = true;
      return { xyz: job.xyz, energy: -5.07 };
    };
    await expect(xtbScanEnergies(model, ['phi 0', 'phi 10', 'phi 20', 'phi 30'], { exe: 'xtb', solvent: '' }, run, () => cancelled)).rejects.toThrow('stopped');
    expect(started).toHaveLength(2);
  });

  it('gives each energy in kcal/mol, in order, when not cancelled', async () => {
    const energies = [-5.070, -5.071, -5.072, -5.073];
    let i = 0;
    const run: XtbRunner = async (job) => ({ xyz: job.xyz, energy: energies[i++] });
    const done: number[] = [];
    const got = await xtbScanEnergies(model, ['a', 'b', 'c', 'd'], { exe: 'xtb', solvent: 'water' }, run, () => false, (k) => done.push(k));
    // 1 hartree = 627.5095 kcal/mol (CODATA 2018 value, 627.5094740631)
    expect(got.map((e) => +(e / 627.509474).toFixed(3))).toEqual(energies);
    expect(done).toEqual([1, 2, 3, 4]);
  });

  it('a conformer refinement that is cancelled starts no further run', async () => {
    let cancelled = false;
    let runs = 0;
    const run: XtbRunner = async (job) => { runs++; cancelled = true; return { xyz: job.xyz, energy: -5.07 }; };
    await refineWithXtb(model, { exe: 'xtb', solvent: '', opt: false, count: 4 }, run, undefined, () => cancelled);
    expect(runs).toBe(1);
  });

  it('the Newman window\'s cancel ends the work in hand, and stops the shared 3-D model worker and xtb only while its own search or chart scan runs', async () => {
    // (the host's stop from main.ts and its stopXtb, run with stand-ins for the work, the worker and the desktop app)
    const np = fn('async function newmanProjection(');
    const at = np.indexOf('    stop: (running) => ');
    expect(at).toBeGreaterThan(-1);
    const arrow = np.slice(at + '    stop: '.length, np.indexOf('\n', at)).replace(/,$/, '');
    const calls: string[] = [];
    const stopXtb = runnable<() => void>(fn('function stopXtb('), 'stopXtb', { isTauri: () => true, invoke: async (cmd: string) => { calls.push(cmd); } });
    const stop = runnable<(running: boolean) => void>(`const stop = ${arrow};`, 'stop', {
      w: { end: () => calls.push('end') }, model3d: { stop: () => calls.push('model3d') }, stopXtb,
    });
    const { askNewman } = await import('../src/ui/newman-dialog');
    const conf = {
      view: { front: [{ atom: 2, angle: 0, label: 'O', size: 0.6, order: 2 }, { atom: 3, angle: 180, label: 'H', size: 0 }], back: [{ atom: 4, angle: 60, label: 'CH3', size: 1.74 }, { atom: 5, angle: 180, label: 'H', size: 0 }, { atom: 6, angle: 300, label: 'H', size: 0 }], frontAtom: 0, backAtom: 1, dihedral: 60 },
      energy: 0, index: 0,
    };
    const start = { reversed: false, kind: 'newman', source: 'stable', index: 0, turn: 0, method: 'mmff', mark: false, linked: false, ideal: true, wedges: true, rs: false, text: { auto: true } } as never;
    const tick = () => new Promise((r) => setTimeout(r, 0));
    /** The window opened on the chart tab, whose scan answers when `scan` does; closed with Cancel once both have had their turn. */
    const cancelWith = async (scan: () => Promise<unknown>) => {
      calls.length = 0;
      const host = { xtb: false, hasStereo: () => false, list: async () => [conf], drawn: async () => conf, paint: () => {}, stop } as never;
      const chart = { pairs: async () => [{ label: 'CH3 and CH3', a: 0, d: 3 }], scan, paint: () => {}, copy: () => {} };
      const got = askNewman(start, host, false, { host: chart as never, start: { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'mmff' } as never, first: true });
      for (let i = 0; i < 4; i++) await tick();
      document.querySelector<HTMLButtonElement>('dialog.newman-dialog [data-act=cancel]')!.click();
      expect(await got).toBeNull();
      return [...calls];
    };
    // a chart scan still under way: the shared workers are stopped (with the xtb the desktop app runs)
    expect(await cancelWith(() => new Promise(() => {}))).toEqual(['end', 'model3d', 'xtb_stop']);
    // the scan done and the search too: only this window's own work ends, another window's job is left running
    expect(await cancelWith(async () => ({ step: 10 }))).toEqual(['end']);
  });
});

describe('a Newman projection recalculated after its structure changed', () => {
  it('is checked against the structure again after the wait, before it is stamped with the structure key', () => {
    const b = fn('async function redoNewman(');
    const wait = b.indexOf('await w.drawn(false)');
    // (the whole structure as it is now: an atom bonded to it meanwhile counts too)
    const check = b.indexOf('fragmentKey(doc, front) !== worked');
    expect(b.indexOf('const worked = fragmentKey(doc, front)')).toBeGreaterThan(-1);
    expect(b.indexOf('const worked')).toBeLessThan(wait);
    expect(check).toBeGreaterThan(wait);
    expect(check).toBeLessThan(b.indexOf('editor.putNewmanProjection('));
  });
});
