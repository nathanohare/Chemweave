// The command line's figure tools after the outside review: reversed arrows, chart titles and Word
// figure transforms in comparisons, matching in crowded drawings, bond and step checks for Newman
// projections and torsion charts, the dihedral asked for, gel marker units, and a settings file
// kept when the output is a hard link to it.
//
// Every drawing and file here is built in the test.

import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { norm180 } from '../src/chem/newman';
import { layoutNewman, NEWMAN_LOOK } from '../src/design/newman';
import { addFigure, setStereo } from '../src/cli/figures';
import { writeAll, writeDrawing, readDrawings, structures } from '../src/cli/ops';
import { FIGURE_TOOLS } from '../src/cli/figure-tools';
import { defaultView } from '../src/design/xray';
import { fromDataUrl } from '../src/render/images';
import { shapeMathPicture } from '../src/deck/equation';
import { cliMeasure, cliBundledFaces, fitFonts, packageOf } from '../src/cli/png-fonts';
import { writeDocx } from '../src/io/docx-write';
import { docxDepsWith } from '../src/io/office-options';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { compareDrawings, compareObjects, drawnObjects, type DrawnObject } from '../src/cli/compare';
import { writeNew } from '../src/cli/files';
import { run } from '../src/cli/main';
import { modelInWorker } from '../src/cli/model3d-node';
import { svgPng } from '../src/cli/png';
import { readOffice, writeOffice } from '../src/cli/office';
import { writeCdxml } from '../src/io/cdxml-write';
import { newChartBox } from '../src/sheet/chart-box';
import { installDom } from '../src/cli/engine';

const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';

vi.mock('../src/cli/model3d-node', async (load) => ({
  ...await load<typeof import('../src/cli/model3d-node')>(),
  modelInWorker: vi.fn(),
}));

it('rasterizes a small SVG at its requested width and aspect ratio', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><rect width="10" height="5"/></svg>';
  const png = Buffer.from(await svgPng(svg, 20));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([20, 10]);
});

it('returns exit code 1 for a reversed reaction arrow', async () => {
  installDom();
  const arrow = (reverse: boolean) => {
    const doc = new Doc();
    const ends = [{ x: 30, y: 40 }, { x: 90, y: 60 }];
    if (reverse) ends.reverse();
    doc.bulk(() => doc.addArrow({
      tail: ends[0], head: ends[1], headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
      noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
    }));
    return writeCdxml(doc);
  };
  const dir = mkdtempSync(join(tmpdir(), 'chemweave-compare-'));
  try {
    const original = join(dir, 'original.cdxml'), copy = join(dir, 'copy.cdxml');
    writeFileSync(original, arrow(false));
    writeFileSync(copy, arrow(true));
    expect(await run(['compare', original, copy])).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('protects a hard-linked settings file when forcing an overwrite', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'chemweave-output-'));
  try {
    const input = join(dir, 'settings.json'), alias = join(dir, 'gel.cdxml'), output = join(dir, 'output.cdxml');
    const settings = JSON.stringify({ lanes: [{ label: 'A' }] });
    writeFileSync(input, settings);
    linkSync(input, alias);
    expect(await run(['figure', 'gel', input, '-o', alias, '--force'])).toBe(1);
    expect(readFileSync(input, 'utf8')).toBe(settings);
    writeFileSync(output, 'old content');
    await writeNew(output, 'new', { overwrite: true, inputs: [input] });
    expect(readFileSync(output, 'utf8')).toBe('new');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('compares thousands of objects without repeatedly serializing their settings', () => {
  let serializations = 0;
  const objects: DrawnObject[] = Array.from({ length: 2000 }, (_, i) => ({
    n: i + 1, kind: 'text', text: String(i), box: { x1: 100 * i, y1: 0, x2: 100 * i + 10, y2: 10 },
    details: { toJSON() { serializations++; return { color: 'blue' }; } },
  }));
  const copy = objects.map((o) => ({ ...o, box: { ...o.box, x1: o.box.x1 + 17, x2: o.box.x2 + 17 } }));
  const result = compareObjects(objects, copy);
  expect(result.shift).toEqual({ dx: 17, dy: 0 });
  expect(result.summary.same).toBe(objects.length);
  expect(serializations).toBeLessThanOrEqual(2 * objects.length);
});

it('matches overlapping objects when their closest neighbors were already matched', () => {
  const objects: DrawnObject[] = Array.from({ length: 96 }, (_, i) => ({
    n: i + 1, kind: 'oval', box: { x1: 0, y1: 0, x2: 20, y2: 10 },
  }));
  const copy = objects.map((o) => ({ ...o, box: { ...o.box, x1: 1, x2: 21 } }));
  expect(compareObjects(objects, copy).summary.same).toBe(objects.length);
});

it('matches many stacked objects that all changed alike quickly', () => {
  // 800 ovals in one place, each recolored: every object ties with every copy
  const objects: DrawnObject[] = Array.from({ length: 800 }, (_, i) => ({ n: i + 1, kind: 'oval', box: { x1: 0, y1: 0, x2: 20, y2: 10 }, details: { color: 'red' } }));
  const copy = objects.map((o) => ({ ...o, details: { color: 'blue' } }));
  const t0 = performance.now();
  const result = compareObjects(objects, copy);
  expect(performance.now() - t0).toBeLessThan(5000);
  expect(result.summary.changed).toBe(800);
  expect(result.rows.every((r) => r.original?.n === r.copy?.n)).toBe(true);
}, 60000);

it.each(['newman', 'torsion'] as const)('rejects invalid bond selections for %s', async (type) => {
  const doc = new Doc();
  // Butane connectivity: PubChem CID 7843. The bond numbers are test inputs.
  for (const [bond, message] of [
    [[2, 2], /two different atom numbers/],
    [[2.2, 3], /whole atom number/],
    [[1, 3], /not bonded/],
  ] as const) {
    await expect(addFigure(doc, type, { smiles: 'CCCC', bond: [...bond] })).rejects.toThrow(message);
  }
}, 30000);

it('rejects a torsion step that does not divide 360', async () => {
  // Butane connectivity: PubChem CID 7843.
  await expect(addFigure(new Doc(), 'torsion', { smiles: 'CCCC', step: 50 })).rejects.toThrow(/divide 360/);
});

it.each(['newman', 'sawhorse'] as const)('uses the requested angle in a %s projection', async (kind) => {
  // Butane connectivity: PubChem CID 7843. Coordinates are synthetic to exercise a nonideal angle.
  // The angle convention is from IUPAC Gold Book, "torsion angle" (T06406).
  const point = (angle: number, z: number) => [-Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180), z];
  const bond = (a: number, b: number) => ({ a, b, order: 1, aromatic: false });
  vi.mocked(modelInWorker).mockResolvedValueOnce({
    atoms: [6, 6, 6, 6, 1, 1, 1, 1].map((z) => ({ z, charge: 0 })),
    bonds: [bond(0, 1), bond(1, 2), bond(2, 3), bond(1, 4), bond(1, 5), bond(2, 6), bond(2, 7)],
    conformers: [{ xyz: [...point(0, -1), 0, 0, 0, 0, 0, 1, ...point(53, 2), ...point(120, -1), ...point(240, -1), ...point(173, 2), ...point(293, 2)], energy: null }],
  });
  const doc = new Doc();
  const { id } = await addFigure(doc, 'newman', { smiles: 'CCCC', bond: [2, 3], dihedral: 90, kind });
  const data = doc.shapes.get(id)!.newman!;
  expect(data.kind).toBe(kind);
  expect(data.look.ideal).toBe(false);
  const { places } = layoutNewman(data, { x: 0, y: 0 }, doc.style.bondLength, () => ({ w: 0, h: 0 }));
  const angle = (atom: number) => {
    const { from, tip } = places.find((p) => p.g.atom === atom)!;
    return Math.atan2(tip.x - from.x, from.y - tip.y) * 180 / Math.PI;
  };
  expect(norm180(angle(3) - angle(0))).toBeCloseTo(90, 2);
  expect(data.look.fixed).toBe(true);
}, 30000);

it('fans the groups of a projection asked for at an eclipsed dihedral, as the app does', async () => {
  // Butane connectivity: PubChem CID 7843. Coordinates are synthetic.
  const point = (angle: number, z: number) => [-Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180), z];
  const bond = (a: number, b: number) => ({ a, b, order: 1, aromatic: false });
  vi.mocked(modelInWorker).mockResolvedValueOnce({
    atoms: [6, 6, 6, 6, 1, 1, 1, 1].map((z) => ({ z, charge: 0 })),
    bonds: [bond(0, 1), bond(1, 2), bond(2, 3), bond(1, 4), bond(1, 5), bond(2, 6), bond(2, 7)],
    conformers: [{ xyz: [...point(0, -1), 0, 0, 0, 0, 0, 1, ...point(180, 2), ...point(120, -1), ...point(240, -1), ...point(60, 2), ...point(300, 2)], energy: null }],
  });
  const doc = new Doc();
  const { id } = await addFigure(doc, 'newman', { smiles: 'CCCC', bond: [2, 3], dihedral: 0 });
  expect(doc.shapes.get(id)!.newman!.look.fixed).toBeUndefined();
}, 30000);

it('converts named DNA markers and rejects incompatible marker units', async () => {
  // NIST SP 811, SI prefixes: kilo is 10³. Sizes tested are the nominal marker sizes in their names.
  const lanes = [{ label: 'One', ladder: '1kb' }, { label: 'Two', ladder: '100bp' }];
  const doc = new Doc();
  const { id } = await addFigure(doc, 'gel', { lanes });
  const mixed = doc.shapes.get(id)!.plate!;
  expect(mixed.unit).toBe('kb');
  expect(mixed.lanes[1].marks.split(', ')).toContain('0.1');

  const explicit = new Doc();
  const added = await addFigure(explicit, 'gel', { lanes, unit: 'bp' });
  const plate = explicit.shapes.get(added.id)!.plate!;
  expect(plate.unit).toBe('bp');
  expect(plate.lanes[0].marks.split(', ')).toContain('1000');
  await expect(addFigure(new Doc(), 'gel', { lanes: [...lanes, { ladder: 'protein' }] })).rejects.toThrow(/markers compatible/);
});

it('reports Word figure scale, rotation and flips', async () => {
  const doc = new Doc();
  doc.bulk(() => doc.addShape({ kind: 'rect', x1: 20, y1: 30, x2: 100, y2: 70 }));
  const { data } = await writeOffice({ name: 'Example', doc }, 'docx');
  const bytes = data as Uint8Array;
  const parts = unzipSync(bytes);
  const main = 'word/document.xml';
  const xml = strFromU8(parts[main]);
  const resize = (sx: number, sy: number) => xml.replace(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g,
    (_all, w: string, h: string) => '<wp:extent cx="' + sx * Number(w) + '" cy="' + sy * Number(h) + '"/>');
  parts[main] = strToU8(resize(2, 2).replaceAll('<a:xfrm>', '<a:xfrm rot="1800000" flipH="1" flipV="1">'));
  const [original] = await readOffice('original.docx', bytes, 'Original');
  const [copy] = await readOffice('copy.docx', zipSync(parts), 'Copy');
  const result = await compareDrawings(original!, copy!);
  expect(result.summary.changed).toBe(1);
  expect(result.rows[0].reasons).toEqual(expect.arrayContaining([
    'figureScale: null became 2',
    'figureRotation: null became 30',
    'figureFlipHorizontal: null became true',
    'figureFlipVertical: null became true',
  ]));
}, 30000);

it.each(['title', 'xTitle', 'yTitle', 'y2Title'] as const)('detects a chart %s change with the same data', async (field) => {
  const objects = (changed: boolean) => {
    const doc = new Doc();
    const chart = newChartBox('combo', 360, 216, [['Label', 'Before', 'After'], ['A', '2', '4']]);
    if (changed) {
      if (field === 'title') chart.chart.title = 'Edited';
      else if (field === 'xTitle') chart.chart.x.title = 'Edited';
      else if (field === 'yTitle') chart.chart.y.title = 'Edited';
      else chart.chart.y2!.title = 'Edited';
    }
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 360, y2: 216, chart }));
    return drawnObjects(doc);
  };
  const result = compareObjects(await objects(false), await objects(true));
  expect(result.summary.changed).toBe(1);
  expect(result.rows[0].reasons?.[0]).toContain(field);
});

it('gives the last free copy to the object exactly like it, not to an earlier changed one', () => {
  // 32 alike ovals fill every object's nearest candidates, so the last copy is found in the recovery pass.
  const oval = (n: number, x: number, size = 10): DrawnObject => ({ n, kind: 'oval', box: { x1: x, y1: 0, x2: x + size, y2: size } });
  const original = [oval(1, 10.2, 14), ...Array.from({ length: 32 }, (_, i) => oval(i + 2, 10.1)), oval(34, 10.4)];
  const copy = [...Array.from({ length: 32 }, (_, i) => oval(i + 1, 10)), oval(33, 20)];
  const rows = compareObjects(original, copy).rows;
  expect(rows.find((r) => r.original?.n === 34)?.copy?.n).toBe(33);
  expect(rows.find((r) => r.original?.n === 1)?.status).toBe('lost');
});

// ------------------------------------------------------------------ the remaining outside-review findings

const bondOf3d = (a: number, b: number) => ({ a, b, order: 1, aromatic: false });
const at3d = (angle: number, z: number) => [-Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180), z];

/** A small figure frame holding atoms of its own (as a sawhorse projection's are), for the tests below. */
function figureWithAtoms(doc: Doc, x: number): number[] {
  const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 14, 0, 6);
  doc.addBond(a.id, b.id);
  const data = { kind: 'sawhorse', front: [], back: [], turn: 0, conformer: 0, source: 'stable', look: {} };
  doc.addShape({ kind: 'rect', x1: x - 5, y1: -5, x2: x + 20, y2: 5, newman: data as never, frame: { atoms: [a.id, b.id], captions: [], arrows: [], shapes: [], padX: 2, padY: 2, fit: true } });
  return [a.id, b.id];
}

it('converts torsion points given in kJ/mol to the kcal/mol the chart keeps', async () => {
  // Butane connectivity: PubChem CID 7843. Coordinates are synthetic. 1 kcal = 4.184 kJ exactly
  // (thermochemical calorie, NIST SP 811, Appendix B.8).
  vi.mocked(modelInWorker).mockResolvedValueOnce({
    atoms: [6, 6, 6, 6, 1, 1, 1, 1].map((z) => ({ z, charge: 0 })),
    bonds: [bondOf3d(0, 1), bondOf3d(1, 2), bondOf3d(2, 3), bondOf3d(1, 4), bondOf3d(1, 5), bondOf3d(2, 6), bondOf3d(2, 7)],
    conformers: [{ xyz: [...at3d(0, -1), 0, 0, 0, 0, 0, 1, ...at3d(180, 2), ...at3d(120, -1), ...at3d(240, -1), ...at3d(60, 2), ...at3d(300, 2)], energy: null }],
  });
  const doc = new Doc();
  const points = [{ phi: 0, energy: 25.104 }, { phi: 60, energy: 4.184 }, { phi: 120, energy: 12.552 }, { phi: 180, energy: 0 }];
  const { id } = await addFigure(doc, 'torsion', { smiles: 'CCCC', bond: [2, 3], unit: 'kJ/mol', points });
  const data = doc.shapes.get(id)!.torsion!;
  expect(data.unit).toBe('kJ/mol');
  expect(data.points!.map((p) => p.energy)).toEqual([6, 1, 3, 0].map((e) => expect.closeTo(e, 9)));
}, 30000);

it('refuses a torsion chart about a bond to an atom that carries nothing else, saying why', async () => {
  // Chloroethane connectivity (CCCl): PubChem CID 6337. Coordinates are synthetic.
  vi.mocked(modelInWorker).mockResolvedValueOnce({
    atoms: [6, 6, 17, 1, 1, 1, 1, 1].map((z) => ({ z, charge: 0 })),
    bonds: [bondOf3d(0, 1), bondOf3d(1, 2), bondOf3d(0, 3), bondOf3d(0, 4), bondOf3d(0, 5), bondOf3d(1, 6), bondOf3d(1, 7)],
    conformers: [{ xyz: [...at3d(0, -1), 0, 0, 0, 0, 0, 1.8, -1, 0, -1.3, 0.5, 0.9, -1.3, 0.5, -0.9, -1.3, ...at3d(120, -0.4), ...at3d(240, -0.4)], energy: null }],
  });
  await expect(addFigure(new Doc(), 'torsion', { smiles: 'CCCl', bond: [2, 3] })).rejects.toThrow(/carries nothing else/);
}, 30000);

it('draws a sawhorse projection of a C–O bond with an O center', async () => {
  // Methoxyethane connectivity (CCOC): PubChem CID 10903. Coordinates are synthetic.
  vi.mocked(modelInWorker).mockResolvedValueOnce({
    atoms: [6, 6, 8, 6, 1, 1].map((z) => ({ z, charge: 0 })),
    bonds: [bondOf3d(0, 1), bondOf3d(1, 2), bondOf3d(2, 3), bondOf3d(1, 4), bondOf3d(1, 5)],
    conformers: [{ xyz: [...at3d(0, -1), 0, 0, 0, 0, 0, 1, ...at3d(180, 2), ...at3d(120, -1), ...at3d(240, -1)], energy: null }],
  });
  const doc = new Doc();
  const { id } = await addFigure(doc, 'newman', { smiles: 'CCOC', bond: [2, 3], kind: 'sawhorse' });
  const s = doc.shapes.get(id)!;
  expect(s.newman!.centres?.map((c) => c.z)).toEqual([6, 8]);
  expect(s.frame!.atoms.map((a) => doc.atoms.get(a)!.z)).toContain(8);
}, 30000);

it('refuses more MO electrons than the diagram holds', async () => {
  // H₂ has one bonding and one antibonding orbital from two 1s orbitals, room for 4 electrons
  // (OpenStax Chemistry 2e, section 8.4).
  await expect(addFigure(new Doc(), 'mo', { atoms: ['H', 'H'], electrons: 5 })).rejects.toThrow(/hold 4/);
  await expect(addFigure(new Doc(), 'mo', { atoms: ['H', 'H'], electrons: 4 })).resolves.toBeTruthy();
});

it('refuses a ragged chart table that would be filled out past the cell limit', async () => {
  const data = [Array.from({ length: 1000 }, (_, i) => `C${i}`), ...Array.from({ length: 200 }, () => ['A', 1])];
  await expect(addFigure(new Doc(), 'chart', { data })).rejects.toThrow(/at most 100,000 cells/);
});

it('counts set_stereo structures without a figure\'s own atoms', async () => {
  const doc = new Doc();
  let real: number[] = [];
  doc.bulk(() => {
    figureWithAtoms(doc, 0);
    const a = doc.addAtom(100, 0, 6), b = doc.addAtom(114, 0, 8);
    doc.addBond(a.id, b.id);
    real = [a.id, b.id];
  });
  await setStereo(doc, { structure: 1, groups: [{ type: 'abs', atoms: [1] }] });
  expect(doc.atoms.get(real[0])!.enhStereo).toEqual({ type: 'abs' });
  await expect(setStereo(doc, { structure: 2, flag: 'abs' })).rejects.toThrow(/has 1 structure/);
}, 30000);

it('leaves a figure\'s own atoms out of a molfile', async () => {
  const doc = new Doc();
  doc.bulk(() => {
    figureWithAtoms(doc, 0);
    const a = doc.addAtom(100, 0, 6), b = doc.addAtom(114, 0, 8);
    doc.addBond(a.id, b.id);
  });
  const w = await writeDrawing({ name: 'Example', doc }, 'mol');
  const counts = String(w.data).split('\n')[3];
  expect(Number(counts.slice(0, 3))).toBe(2);
  expect(w.notes.join(' ')).toMatch(/figure objects left out/);
  expect(doc.atoms.size).toBe(4);
}, 30000);

it('keeps a whole structure inside a figure out of the structure list, not only the atom the figure keeps', async () => {
  const doc = new Doc();
  doc.bulk(() => {
    const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14, 0, 6), c = doc.addAtom(28, 0, 8);
    doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
    const data = { kind: 'sawhorse', front: [], back: [], turn: 0, conformer: 0, source: 'stable', look: {} };
    doc.addShape({ kind: 'rect', x1: -5, y1: -5, x2: 33, y2: 5, newman: data as never, frame: { atoms: [a.id], captions: [], arrows: [], shapes: [], padX: 2, padY: 2, fit: true } });
  });
  const objects = await drawnObjects(doc, false);
  expect(objects.map((o) => o.kind)).toEqual(['sawhorse projection']);
});

it('numbers structures the same way in info, describe_objects and set_stereo', async () => {
  // a figure's own atoms (first), a structure inside a plain frame, then a loose structure
  const doc = new Doc();
  let framed: number[] = [], loose: number[] = [];
  doc.bulk(() => {
    figureWithAtoms(doc, 0);
    const a = doc.addAtom(100, 0, 6), b = doc.addAtom(114, 0, 8);
    doc.addBond(a.id, b.id);
    framed = [a.id, b.id];
    doc.addShape({ kind: 'rect', x1: 95, y1: -5, x2: 119, y2: 5, frame: { atoms: [a.id], captions: [], arrows: [], shapes: [], padX: 2, padY: 2, fit: true } });
    const c = doc.addAtom(200, 0, 6), n = doc.addAtom(214, 0, 7);
    doc.addBond(c.id, n.id);
    loose = [c.id, n.id];
  });
  const info = await structures(doc);
  const listed = (await drawnObjects(doc, true)).filter((o) => o.kind === 'structure');
  expect(info.length).toBe(2);
  expect(listed.length).toBe(2);
  // methanol CH4O and methylamine CH5N (PubChem CIDs 887 and 6329)
  expect(info.map((s) => s.formula)).toEqual(['CH4O', 'CH5N']);
  expect(listed.map((o) => o.details?.formula)).toEqual(['CH4O', 'CH5N']);
  await setStereo(doc, { structure: 2, groups: [{ type: 'abs', atoms: [1] }] });
  expect(doc.atoms.get(loose[0])!.enhStereo).toEqual({ type: 'abs' });
  expect(doc.atoms.get(framed[0])!.enhStereo).toBeUndefined();
}, 30000);

it('compares a crystal structure\'s atom positions', async () => {
  const objects = (x: number) => {
    const doc = new Doc();
    const u = [0.01, 0.01, 0.01, 0, 0, 0] as [number, number, number, number, number, number];
    const crystal = { name: 'Example', atoms: [{ label: 'C1', el: 'C', xyz: [0, 0, 0], u, mol: 0 }, { label: 'O1', el: 'O', xyz: [x, 0, 0], u, mol: 0 }], bonds: [[0, 1]], view: defaultView() };
    doc.bulk(() => doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 100, plate: { kind: 'crystal', crystal } as never }));
    return drawnObjects(doc, false);
  };
  // C=O bond length about 1.21 Å (CRC Handbook of Chemistry and Physics, bond lengths), and a copy with 1.43 Å.
  const result = compareObjects(await objects(1.21), await objects(1.43));
  expect(result.summary.changed).toBe(1);
  expect(result.rows[0].reasons?.join(' ')).toContain('geometry');
});

it('draws an equation picture in the font asked for', () => {
  installDom();
  const svg = new TextDecoder().decode(fromDataUrl(shapeMathPicture({ tex: 'x^2', size: 18, color: '#000000', font: 'Times New Roman' }, cliMeasure)).bytes);
  const pkg = packageOf('Times New Roman');
  expect(pkg).not.toBe('arimo');
  const families = [...fitFonts(svg).svg.matchAll(/<text\b[^>]*font-family="([^"]*)"/g)].map((m) => m[1]);
  expect(families.length).toBeGreaterThan(0);
  for (const f of families) expect(f).toContain(pkg);
});

it('reports what the Word reader could not keep', async () => {
  const doc = new Doc();
  doc.bulk(() => doc.addShape({ kind: 'rect', x1: 20, y1: 30, x2: 100, y2: 70 }));
  const parts = unzipSync((await writeOffice({ name: 'Example', doc }, 'docx')).data as Uint8Array);
  const rels = 'word/_rels/document.xml.rels';
  parts[rels] = strToU8(strFromU8(parts[rels]).replace('</Relationships>', '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'));
  const r = await readDrawings('example.docx', zipSync(parts));
  expect(r.notes?.join(' ')).toMatch(/macro/i);
}, 30000);

it('shows a Word reader\'s notes without failing info or convert when every drawing was read', async () => {
  const doc = new Doc();
  doc.bulk(() => doc.addShape({ kind: 'rect', x1: 20, y1: 30, x2: 100, y2: 70 }));
  const parts = unzipSync((await writeOffice({ name: 'Example', doc }, 'docx')).data as Uint8Array);
  const rels = 'word/_rels/document.xml.rels';
  parts[rels] = strToU8(strFromU8(parts[rels]).replace('</Relationships>', '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'));
  const dir = mkdtempSync(join(tmpdir(), 'cw-notes-'));
  try {
    const file = join(dir, 'example.docx');
    writeFileSync(file, zipSync(parts));
    const r = await readDrawings(file, readFileSync(file));
    expect(r.unread.partial).toBeUndefined();
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      expect(await run(['info', file])).toBe(0);
      expect(await run(['convert', file, '--to', 'cdxml', '--out-dir', dir])).toBe(0);
      expect(err.mock.calls.map((c) => String(c[0])).join('')).toMatch(/Note: .*macro/i);
      // the objects command (and the MCP tools that read one drawing) show the note too
      err.mockClear();
      expect(await run(['objects', file])).toBe(0);
      expect(err.mock.calls.map((c) => String(c[0])).join('')).toMatch(/macro/i);
    } finally { err.mockRestore(); out.mockRestore(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 60000);

it('draws a Word chart\'s picture again when reading it', async () => {
  installDom();
  const chart = newChartBox('column', 360, 216, [['Catalyst', 'Yield (%)'], ['A', '78'], ['B', '85']]);
  const base = newDocument();
  const t: DocText = { ...base, runs: rt.normalizeRuns([objectRun(1, runStyleOf(base.styles.Normal))]), paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture', src: BLANK, w: 360, h: 216, chart } } };
  const bytes = await writeDocx(t, docxDepsWith({ png: async () => new Uint8Array(), svgToPng: (svg, w) => svgPng(svg, w), measure: cliMeasure, cdxMeasure: cliMeasure, smiles: async () => null, fonts: cliBundledFaces, chemdraw: () => false }), 'Example');
  const [d] = await readOffice('example.docx', bytes, 'Example');
  const pic = [...d!.doc.shapes.values()].find((s) => s.chart)!;
  expect(pic.src).not.toBe(BLANK);
  expect(fromDataUrl(pic.src!).bytes.length).toBeGreaterThan(1000);
}, 30000);

it('refuses the figure commands\' options in draw', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'chemweave-draw-'));
  try {
    expect(await run(['draw', 'CCO', '-o', join(dir, 'x.mol'), '--v3000'])).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('gives the number of the figure just added when another of its kind is at the same place', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'chemweave-number-'));
  try {
    const tool = FIGURE_TOOLS.find((t) => t.name === 'add_figure')!;
    const first = join(dir, 'first.cdxml'), second = join(dir, 'second.cdxml');
    await tool.run({ type: 'chart', settings: { at: { x: 36, y: 36 } }, output: first, preview: false });
    const text = await tool.run({ type: 'chart', settings: { at: { x: 36, y: 36 } }, input: first, output: second, preview: false });
    expect(String(text)).toContain('(object #2)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it('numbers a flattened 3-D molfile\'s atoms without its hydrogen atoms', async () => {
  // Bromochlorofluoromethane (CHBrClF), a textbook chiral molecule; synthetic tetrahedral coordinates,
  // with the hydrogen atom listed first. Bond lengths are typical C–H, C–F, C–Cl and C–Br lengths
  // (1.09, 1.35, 1.77, 1.94 Å), rounded from the CRC Handbook of Chemistry and Physics, section 9,
  // "Bond Lengths in Crystalline Organic Compounds" (after Allen et al., J. Chem. Soc., Perkin Trans. 2 1987, S1).
  const row = (x: number, y: number, z: number, el: string) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  const k = 1 / Math.sqrt(3);
  const mol = ['Example', '  3D', '', '  5  4  0  0  0  0  0  0  0  0999 V2000',
    row(1.09 * k, 1.09 * k, 1.09 * k, 'H'), row(0, 0, 0, 'C'), row(1.35 * k, -1.35 * k, -1.35 * k, 'F'),
    row(-1.77 * k, 1.77 * k, -1.77 * k, 'Cl'), row(-1.94 * k, -1.94 * k, 1.94 * k, 'Br'),
    '  2  1  1  0', '  2  3  1  0', '  2  4  1  0', '  2  5  1  0', 'M  END', ''].join('\n');
  const { drawings } = await readDrawings('example.mol', new TextEncoder().encode(mol));
  const doc = drawings[0].doc;
  const notes = await setStereo(doc, { groups: [{ type: 'and', group: 1, atoms: [1] }] });
  expect(notes.join(' ')).not.toMatch(/not a stereocenter/);
  const carbon = [...doc.atoms.values()].find((a) => a.z === 6)!;
  expect(carbon.enhStereo).toEqual({ type: 'and', group: 1 });
}, 30000);

it('fans an eclipsed projection drawn with an offset of 0 in the app, but not one made for a chosen dihedral', () => {
  // eclipsed ethane-like groups (every back group directly behind a front one), labels wide enough to touch
  const g = (atom: number, angle: number) => ({ atom, angle, label: 'CH3', size: 1.7 });
  const front = [g(0, 0), g(1, 120), g(2, 240)], back = [g(3, 0), g(4, 120), g(5, 240)];
  const measure = () => ({ w: 14, h: 10 });
  const look = (extra: object) => ({ ...structuredClone(NEWMAN_LOOK), ideal: false, offset: 0, ...extra });
  const spread = (fixed: boolean) => {
    const { places } = layoutNewman({ front, back, turn: 0, look: look(fixed ? { fixed: true } : {}) }, { x: 0, y: 0 }, 30, measure);
    const at = (p: (typeof places)[number]) => Math.atan2(p.tip.x - p.from.x, p.from.y - p.tip.y) * 180 / Math.PI;
    const f = places.find((p) => !p.back && p.g.atom === 0)!, b = places.find((p) => p.back && p.g.atom === 3)!;
    return Math.abs(norm180(at(b) - at(f)));
  };
  expect(spread(false)).toBeGreaterThan(1);
  expect(spread(true)).toBeCloseTo(0, 5);
});

it('leaves a figure\'s own atoms out of SD and SMILES files written from several drawings', async () => {
  const drawing = (name: string) => {
    const doc = new Doc();
    doc.bulk(() => {
      figureWithAtoms(doc, 0);
      const a = doc.addAtom(100, 0, 6), b = doc.addAtom(114, 0, 8);
      doc.addBond(a.id, b.id);
    });
    return { name, doc };
  };
  const smi = await writeAll([drawing('One'), drawing('Two')], 'smi');
  // methanol, CO (PubChem CID 887); the figure's two carbon atoms would add CC
  expect(String(smi.data).split('\n').filter(Boolean).map((l) => l.split(/\s/)[0])).toEqual(['CO', 'CO']);
  expect(smi.notes.join(' ')).toMatch(/figure objects left out \(2 sawhorse projection\)/);
  const sdf = await writeAll([drawing('One'), drawing('Two')], 'sdf');
  const counts = String(sdf.data).split('$$$$').filter((r) => r.trim()).map((r) => Number(r.replace(/^\n/, '').split('\n')[3].slice(0, 3)));
  expect(counts).toEqual([2, 2]);
  expect(sdf.notes.join(' ')).toMatch(/figure objects left out/);
}, 30000);

it('compares an arrow\'s direction only where it shows, within the tolerance', async () => {
  installDom();
  const base = { headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
  type End = 'full' | 'none';
  const arrow = (tail: [number, number], head: [number, number], headStyle: End, tailStyle: End, extra = {}) => {
    const doc = new Doc();
    doc.bulk(() => doc.addArrow({ ...base, ...extra, tail: { x: tail[0], y: tail[1] }, head: { x: head[0], y: head[1] }, headStyle, tailStyle } as never));
    return drawnObjects(doc, false);
  };
  const summary = async (a: Promise<DrawnObject[]>, b: Promise<DrawnObject[]>) => compareObjects(await a, await b).summary;
  // the same line, arrow or equilibrium arrow drawn the other way round looks the same
  expect((await summary(arrow([30, 40], [90, 60], 'none', 'none'), arrow([90, 60], [30, 40], 'none', 'none'))).same).toBe(1);
  expect((await summary(arrow([30, 40], [90, 60], 'full', 'full'), arrow([90, 60], [30, 40], 'full', 'full'))).same).toBe(1);
  expect((await summary(arrow([30, 40], [90, 40], 'full', 'none', { equilibrium: true }), arrow([90, 40], [30, 40], 'full', 'none', { equilibrium: true }))).same).toBe(1);
  expect((await summary(arrow([30, 40], [90, 60], 'full', 'none'), arrow([90, 60], [30, 40], 'none', 'full'))).same).toBe(1);
  // a one-headed arrow turned round has changed
  expect((await summary(arrow([30, 40], [90, 60], 'full', 'none'), arrow([90, 60], [30, 40], 'full', 'none'))).changed).toBe(1);
  // short arrows with an end moved less than the tolerance (3 pt) are the same; one turned 30° is not
  expect((await summary(arrow([30, 40], [45, 40], 'full', 'none'), arrow([30, 40], [45, 40.2], 'full', 'none'))).same).toBe(1);
  expect((await summary(arrow([30, 40], [50, 40], 'full', 'none'), arrow([30, 40], [50, 41], 'full', 'none'))).same).toBe(1);
  expect((await summary(arrow([30, 40], [50, 40], 'full', 'none'), arrow([30, 40], [47.32, 50], 'full', 'none'))).changed).toBe(1);
});

it('compares a chart\'s series looks, fit, font and alt text', async () => {
  installDom();
  const chartDoc = async (change: (c: import('../src/sheet/chart').Chart) => void) => {
    const doc = new Doc();
    const { id } = await addFigure(doc, 'chart', { type: 'scatter', data: [['Time (s)', 'Signal'], [0, 1], [1, 2], [2, 4]] });
    const s = doc.shapes.get(id)!;
    const chart = structuredClone(s.chart!.chart);
    change(chart);
    doc.bulk(() => doc.updateShape(id, { chart: { ...s.chart!, chart } }));
    return drawnObjects(doc, false);
  };
  const original = await chartDoc(() => {});
  const changes: [string, (c: import('../src/sheet/chart').Chart) => void][] = [
    ['series', (c) => { c.series[0].color = '#ff0000'; }],
    ['series', (c) => { c.series[0].marker = 'square'; }],
    ['series', (c) => { c.series[0].line = !c.series[0].line; }],
    ['series', (c) => { c.series[0].fit = { kind: 'linear' }; }],
    ['font', (c) => { c.font = 'Georgia'; }],
    ['fontSize', (c) => { c.fontSize = 17; }],
    ['alt', (c) => { c.alt = 'Signal over time'; }],
  ];
  for (const [key, change] of changes) {
    const r = compareObjects(original, await chartDoc(change));
    expect(r.summary.changed, key).toBe(1);
    expect(r.rows[0].reasons?.join(' ').startsWith(`${key}:`), key).toBe(true);
  }
  expect(compareObjects(original, await chartDoc(() => {})).summary.same).toBe(1);
}, 60000);
