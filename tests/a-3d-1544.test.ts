// @vitest-environment jsdom
//
// Batch 1544, the 3-D Model window: coordination bonds, radicals in the molfile, a long molecule seen
// end-on, closing the window while it builds, Copy Picture in Safari, and Gaussian's solvent names.
//
// Molfile numbers from BIOVIA's CTfile Formats (2020): M  RAD 1 singlet, 2 doublet, 3 triplet; bond
// types 1 to 8 in V2000 and 9 (coordination) in V3000 only; V3000 atoms RAD=. Hydrogen counts and
// formulas are worked out by hand. The shapes given to the window are made up: only what it draws
// or writes is checked.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Molecule, Resources } from 'openchemlib';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildModel, putBackIons, searchModel, type Model3d } from '../src/chem/model3d-build';
import { toMolfile } from '../src/chem/molfile';
import { gaussianInput, orcaInput, type QmOptions } from '../src/chem/qm-input';
import { addMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';
import { SpectrumWindow } from '../src/ui/nmr-spectrum';
import { molfile3d, Viewer3d } from '../src/ui/viewer3d';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
/** What the drawing context was told to do: lines drawn, and the radii of the balls' shading. */
const ctxLog = { strokes: 0, radii: [] as number[] };
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => {
      if (k in t) return t[k];
      if (k === 'lineTo') return () => { ctxLog.strokes++; };
      // (a real canvas throws on a negative radius: HTML Standard, createRadialGradient, IndexSizeError)
      if (k === 'createRadialGradient') return (_x: number, _y: number, r0: number, _a: number, _b: number, r1: number) => {
        if (r0 < 0 || r1 < 0) throw new DOMException('negative radius', 'IndexSizeError');
        ctxLog.radii.push(r1);
        return { addColorStop() {} };
      };
      return () => ({ width: 0, addColorStop() {} });
    },
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
});
afterEach(() => { for (const d of document.querySelectorAll('.float-box')) d.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** A flat V2000 molfile: element symbols on a zigzag, bonds [from, to, type] counted from 1, and property lines. */
function flat(atoms: string[], bonds: number[][], props: string[] = []): string {
  const i3 = (v: number) => String(v).padStart(3);
  return ['', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map((s, i) => `${(i * 1.3).toFixed(4).padStart(10)}${((i % 2) * 0.75).toFixed(4).padStart(10)}    0.0000 ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map((b) => b.map(i3).join('') + '  0'), ...props, 'M  END', ''].join('\n');
}
const ETHYL = flat(['C', 'C'], [[1, 2, 1]], ['M  RAD  1   1   2']);
const smilesOf = (molblock: string): string => {
  const m = RDKit.get_mol(molblock, JSON.stringify({ removeHs: true }));
  try { return m.get_smiles(); } finally { m.delete(); }
};

/** PtCl2 with two pyridines, and ammonia-borane, each donor's bond drawn dative. */
const pyridines = (): Doc => {
  const doc = new Doc(), m = RDKit.get_mol('Cl[Pt](Cl)(<-n1ccccc1)<-n1ccccc1');
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
};
const ammoniaBorane = (): Doc => {
  const doc = new Doc();
  doc.bulk(() => {
    addMolfile(doc, flat(['N', 'B'], [[1, 2, 1]]), 200, 200);
    for (const b of doc.bonds.values()) doc.updateBond(b.id, { display: 'dative' });
  });
  return doc;
};

/** A platinum atom with a nitrogen's lone pair on it (order 0), the donor first in the bond. */
const PtN = (): Model3d => ({
  atoms: [{ z: 78, charge: 0 }, { z: 7, charge: 0 }],
  bonds: [{ a: 1, b: 0, order: 0, aromatic: false }],
  conformers: [{ xyz: [0, 0, 0, 1.4, 1.2, 0.7], energy: null }],
});

function viewer(model: Model3d, flash = vi.fn()) {
  const v = new Viewer3d(flash);
  const canvas = (v as unknown as { canvas: HTMLCanvasElement }).canvas;
  Object.defineProperty(canvas, 'clientWidth', { value: 300 });
  Object.defineProperty(canvas, 'clientHeight', { value: 200 });
  v.show(model, 'Test', () => {});
  return { v, flash };
}
const strokesFor = (order: number): number => {
  const m = PtN();
  m.bonds[0].order = order;
  const { v } = viewer(m);
  ctxLog.strokes = 0;
  v.draw();
  return ctxLog.strokes;
};

describe('1544: a coordination bond in Ball and Stick', () => {
  it('is drawn as one line, as a single bond is', () => {
    expect(strokesFor(1)).toBeGreaterThan(0);
    expect(strokesFor(0)).toBe(strokesFor(1));
  });
});

describe('1544: a radical in the 3-D molfile', () => {
  it('ethyl radical, built or searched, is written with M  RAD and reads back as a radical', () => {
    for (const m of [buildModel(ETHYL, 1, 1)!, searchModel(ETHYL, { starts: 2, window: 10, rmsd: 0.5 })!]) {
      const mol = molfile3d(m, 0);
      expect(mol).toContain('M  RAD  1   1   2');
      // (CH3–CH2•: five hydrogens, not ethane's six)
      expect(m.atoms.filter((a) => a.z === 1)).toHaveLength(5);
      expect(smilesOf(mol)).toBe('[CH2]C');
    }
  });
  it('a singlet and a triplet carbene keep their own states', () => {
    for (const s of [1, 3]) expect(molfile3d(buildModel(flat(['C', 'C'], [[1, 2, 1]], [`M  RAD  1   1   ${s}`]), 1, 1)!, 0)).toContain(`M  RAD  1   1   ${s}`);
  });
  it('is kept beside a lone ion, whose atom numbers are put back, and on a lone ion', () => {
    const m = buildModel(flat(['Cl', 'C', 'C', 'N'], [[2, 3, 1], [3, 4, 1]], ['M  CHG  2   1  -1   4   1', 'M  RAD  1   2   2']), 1, 1)!;
    expect(m.atoms[0].z).toBe(17);
    expect(molfile3d(m, 0)).toContain('M  RAD  1   2   2');
    const whole = new Molecule(2, 0), core = new Molecule(1, 0);
    whole.addAtom(6); whole.setAtomRadical(whole.addAtom(29), Molecule.cAtomRadicalStateD);
    core.addAtom(6);
    expect(putBackIons(core, whole, [1]).getAtomRadical(1)).toBe(Molecule.cAtomRadicalStateD);
  });
  it('a molecule with no radical has no M  RAD line', () => {
    expect(molfile3d(buildModel(flat(['C', 'C'], [[1, 2, 1]]), 1, 1)!, 0)).not.toContain('RAD');
  });
});

describe('1544: a coordination bond in the 3-D molfile', () => {
  it('is V3000 bond type 9 from the donor to the metal, with the 3-D position kept', () => {
    const mol = molfile3d(PtN(), 0, 'complex');
    expect(mol.split('\n')[3]).toMatch(/V3000$/);
    expect(mol).toMatch(/^M {2}V30 1 9 2 1$/m);
    // (y and z turned back to a right-handed frame)
    expect(mol).toMatch(/^M {2}V30 2 N 1\.4000 -1\.2000 -0\.7000 0$/m);
  });
  it('goes the way it is drawn where the metal is the donor, Pt→BF3', () => {
    // (a metal's lone pair on boron, a Z-type ligand: Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [bond, says] of [[[1, 2, 9], '1 2'], [[2, 1, 9], '2 1']] as const) {
      const drawn = flat(['Pt', 'B', 'F', 'F', 'F'], [[...bond], [2, 3, 1], [2, 4, 1], [2, 5, 1]]);
      for (const m of [buildModel(drawn, 1, 1)!, searchModel(drawn, { starts: 2, window: 10, rmsd: 0.5 })!]) expect(molfile3d(m, 0).match(/^M {2}V30 \d+ 9 \d+ \d+$/gm)?.map((l) => l.split(' 9 ')[1])).toEqual([says]);
    }
  });
  it('a metal held by coordination bonds alone keeps them: Ni(CO)4', () => {
    // (tetracarbonylnickel, four :C≡O: → Ni: Miessler, Inorganic Chemistry, ch. 13; drawn with CO's formal charges)
    const drawn = flat(['Ni', 'C', 'O', 'C', 'O', 'C', 'O', 'C', 'O'], [1, 3, 5, 7].flatMap((k) => [[k + 1, 1, 9], [k + 1, k + 2, 3]]),
      ['M  CHG  8   2  -1   3   1   4  -1   5   1   6  -1   7   1   8  -1   9   1']);
    for (const m of [buildModel(drawn, 1, 1)!, searchModel(drawn, { starts: 2, window: 10, rmsd: 0.5 })!]) {
      expect(m.bonds.filter((b) => b.order === 0).map((b) => [b.a, b.b])).toEqual([[1, 0], [3, 0], [5, 0], [7, 0]]);
      expect(molfile3d(m, 0).match(/^M {2}V30 \d+ 9 \d 1$/gm)).toHaveLength(4);
    }
  });
  it('a complex built from its drawing keeps the bond for another program', () => {
    // (H3N→PtCl2←NH3; RDKit writes a coordination bond as an arrow in SMILES)
    const drawn = flat(['N', 'Pt', 'N', 'Cl', 'Cl'], [[1, 2, 9], [3, 2, 9], [2, 4, 1], [2, 5, 1]]);
    const mol = molfile3d(buildModel(drawn, 1, 1)!, 0);
    expect(mol.match(/^M {2}V30 \d+ 9 [13] 2$/gm)).toHaveLength(2);
    expect(mol).not.toMatch(/^M {2}V30 \d+ 0 \d+ \d+$/m);
    expect(smilesOf(mol)).toMatch(/->|<-/);
  });
  it('a ligand drawn with a dative bond stays on its metal or boron', () => {
    // (hydrogens by hand: two pyridines, 10; ammonia-borane, H3N→BH3, 6)
    for (const [drawn, coordinated, hydrogens] of [[pyridines, 2, 10], [ammoniaBorane, 1, 6]] as const) {
      const doc = drawn();
      expect([...doc.bonds.values()].filter((b) => b.display === 'dative')).toHaveLength(coordinated);
      const model = buildModel(toMolfile(doc, doc.atoms.keys(), '', { coordination: true }).molblock, 1, 1)!;
      expect(model.atoms.filter((a) => a.z === 1)).toHaveLength(hydrogens);
      const nine = [...molfile3d(model, 0).matchAll(/^M {2}V30 \d+ 9 (\d+) (\d+)$/gm)];
      expect(nine).toHaveLength(coordinated);
      // (from the nitrogen, at a bond's length rather than apart)
      for (const [, a, b] of nine) {
        expect(model.atoms[Number(a) - 1].z).toBe(7);
        const xyz = model.conformers[0].xyz, at = (k: number, c: number) => xyz[3 * (k - 1) + c];
        expect(Math.hypot(...[0, 1, 2].map((c) => at(Number(a), c) - at(Number(b), c)))).toBeLessThan(3);
      }
    }
  });
  it('3-D Model asks for the drawn dative bonds, and the chemistry engine still gets none', () => {
    const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function show3dModel(');
    expect(main.slice(at, main.indexOf('\n}\n', at))).toContain('drawnOutMolfile(doc, ids, { coordination: true })');
    const doc = ammoniaBorane();
    expect(toMolfile(doc, doc.atoms.keys(), '').molblock).not.toMatch(/^ {2}[12] {2}[12] {2}9/m);
  });
  it('a structure with none stays V2000', () => {
    expect(molfile3d(buildModel(ETHYL, 1, 1)!, 0).split('\n')[3]).toMatch(/V2000$/);
  });
});

describe('1544: a long molecule seen end-on', () => {
  it('is drawn, its near end in front of the camera', () => {
    // forty carbons 1.27 Å apart along the line of sight (about 50 Å), as in a stretched C40 chain
    const n = 40;
    const m: Model3d = {
      atoms: Array.from({ length: n }, () => ({ z: 6, charge: 0 })),
      bonds: Array.from({ length: n - 1 }, (_, i) => ({ a: i, b: i + 1, order: 1, aromatic: false })),
      conformers: [{ xyz: Array.from({ length: n }, (_, i) => [i % 2 ? 0.4 : -0.4, 0, i * 1.27]).flat(), energy: 0 }],
    };
    const { v } = viewer(m);
    ctxLog.radii.length = 0;
    expect(() => v.draw()).not.toThrow();
    expect(ctxLog.radii).toHaveLength(n);
    // (a little perspective only: the nearest ball is at most half as large again as the farthest)
    expect(Math.min(...ctxLog.radii)).toBeGreaterThan(0);
    expect(Math.max(...ctxLog.radii) / Math.min(...ctxLog.radii)).toBeLessThan(1.5);
  });
});

describe('1544: closing the window while the model is built', () => {
  it('ends the wait, as does another structure, so what is built is not shown', () => {
    const v = new Viewer3d(vi.fn());
    const first = v.showBusy('3-D Model');
    expect(v.waiting(first)).toBe(true);
    document.querySelector<HTMLButtonElement>('.viewer3d .fb-close')!.click();
    expect(v.waiting(first)).toBe(false);
    const second = v.showBusy('3-D Model');
    expect(v.waiting(second)).toBe(true);
    expect(v.waiting(first)).toBe(false);
  });
  it('3-D Model asks before it shows the model or a failure', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const body = main.slice(main.indexOf('async function show3dModel('), main.indexOf('// ----', main.indexOf('async function show3dModel(')));
    expect(body.match(/!viewer3d\.waiting\(building\)\) return;/g)).toHaveLength(2);
    expect(body).toMatch(/waiting\(building\)\) return;\s*viewer3d\.show\(/);
    const failed = body.slice(body.indexOf('} catch (e) {'));
    expect(failed.indexOf('waiting(building)) return;')).toBeLessThan(failed.indexOf('viewer3d.close('));
  });
});

/** A clipboard that notes whether it was asked during the click, and takes the picture when it is ready. */
function clipboard() {
  const items: Record<string, unknown>[] = [];
  vi.stubGlobal('ClipboardItem', class { constructor(d: Record<string, unknown>) { items.push(d); } });
  const write = vi.fn(async () => { await items.at(-1)!['image/png']; });
  Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
  return write;
}

describe('1544: Copy Picture asks for the clipboard while the click counts', () => {
  const copy = () => [...document.querySelectorAll<HTMLButtonElement>('.viewer3d button')].find((b) => b.textContent === 'Copy Picture')!;
  it('in the 3-D Model window', async () => {
    const write = clipboard();
    let made!: BlobCallback;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { made = cb; } as never;
    const { flash } = viewer(PtN());
    copy().click();
    // (the PNG isn't made yet)
    expect(write).toHaveBeenCalledTimes(1);
    made(new Blob(['x'], { type: 'image/png' }));
    await tick(5);
    expect(flash).toHaveBeenCalledWith('Copied the 3-D view as a picture.');
  });
  it('and says so when the picture can\'t be made', async () => {
    clipboard();
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
    const { flash } = viewer(PtN());
    copy().click();
    await tick(5);
    expect(flash).toHaveBeenCalledWith('Could not copy the picture here. Take a screenshot instead.');
  });
});

describe('1544: Copy in the NMR spectrum window', () => {
  it('asks for the clipboard while the click counts', async () => {
    let made!: (p: Uint8Array) => void;
    const copyPicture = vi.fn(async (png: unknown) => { await png; });
    const flash = vi.fn();
    const win = new SpectrumWindow({ data: () => null, hover: vi.fn(), copyPicture, putOnCanvas: vi.fn(), flash, closed: vi.fn() } as never);
    vi.spyOn(win as unknown as { picture(): Promise<Uint8Array> }, 'picture').mockReturnValue(new Promise((r) => { made = r; }));
    win.el.querySelector<HTMLButtonElement>('.nmr-spec-copy')!.click();
    expect(copyPicture).toHaveBeenCalledTimes(1);
    made(new Uint8Array([1]));
    await tick(5);
    expect(flash).toHaveBeenCalledWith('Copied the spectrum as a picture.');
    win.dispose();
  });
});

describe('1544: solvent names in Gaussian input', () => {
  const opts = (solvent: string): QmOptions => ({ program: 'gaussian', method: 'B3LYP/def2SVP', job: 'opt', solvent, charge: 0, multiplicity: 1, cores: 1, memory: 1, title: '' });
  const solventOf = (s: string) => /Solvent=([^)]*)\)/.exec(gaussianInput(PtN(), 0, opts(s)))![1];
  it('short names are written as in Gaussian\'s solvent list', () => {
    // (Gaussian 16, SCRF keyword, "Solvents": https://gaussian.com/scrf/)
    expect(solventOf('dmf')).toBe('n,n-DiMethylFormamide');
    expect(solventOf('DMF')).toBe('n,n-DiMethylFormamide');
    expect(solventOf('dmso')).toBe('DiMethylSulfoxide');
    expect(solventOf('thf')).toBe('TetraHydroFuran');
    expect(solventOf('dcm')).toBe('Dichloromethane');
    expect(solventOf('ether')).toBe('DiethylEther');
  });
  it('names Gaussian has, or that aren\'t known here, are written as typed, and ORCA keeps its own', () => {
    for (const s of ['water', 'methanol', 'acetonitrile', 'dichloromethane', 'chloroform', 'toluene', '2-MethylPyridine', 'constructor']) expect(solventOf(s)).toBe(s);
    // (ORCA 6.0 manual, Implicit Solvation Models, table of solvents: "n,n-dimethylformamide / dimethylformamide / dmf")
    expect(orcaInput(PtN(), 0, opts('dmf'))).toContain('SMDsolvent "dmf"');
  });
});

describe('1544: the guide\'s 3-D model section', () => {
  it('names no previous and next conformer buttons, which the window doesn\'t have', () => {
    const guide = readFileSync('docs/guide/drawing.md', 'utf8');
    const part = guide.slice(guide.indexOf('### 3-D model'), guide.indexOf('### PubChem'));
    expect(part).toContain('3-D Model');
    expect(part).not.toMatch(/[‹›]/);
  });
});
