// App shell fixes for Newman projections and torsion charts: a recalculated projection is stamped
// with the structure it was worked out for, and cancelling the window stops the xTB runs.
// main.ts runs the whole app when imported, so what it must do is checked by reading its source;
// the part that decides when no further xtb run starts is a function of its own, run for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { xtbScanEnergies, refineWithXtb, type XtbRunner } from '../src/chem/xtb';
import type { Model3d } from '../src/chem/model3d-build';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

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

  it('the Newman window\'s cancel ends the work in hand and the xtb running, and the work in hand checks it', () => {
    const np = fn('async function newmanProjection(');
    expect(np).toContain('stop: (running) => { w.end(); if (running) { model3d.stop(); stopXtb(); } },');
    expect(fn('function stopXtb(')).toContain("invoke('xtb_stop')");
    const work = fn('function newmanWork(');
    expect(work).toContain('() => ended)');
    expect(work).toContain('xtbScanEnergies(');
  });
});

describe('a Newman projection recalculated after its structure changed', () => {
  it('is checked against the structure again after the wait, before it is stamped with the structure key', () => {
    const b = fn('async function redoNewman(');
    const wait = b.indexOf('await w.drawn(false)');
    const check = b.indexOf('structureKey(doc, w.ids) !== worked');
    expect(b.indexOf('const worked = structureKey(doc, w.ids)')).toBeGreaterThan(-1);
    expect(b.indexOf('const worked')).toBeLessThan(wait);
    expect(check).toBeGreaterThan(wait);
    expect(check).toBeLessThan(b.indexOf('editor.putNewmanProjection('));
  });
});
