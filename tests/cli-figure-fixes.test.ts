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
import { layoutNewman } from '../src/design/newman';
import { addFigure } from '../src/cli/figures';
import { compareDrawings, compareObjects, drawnObjects, type DrawnObject } from '../src/cli/compare';
import { writeNew } from '../src/cli/files';
import { run } from '../src/cli/main';
import { modelInWorker } from '../src/cli/model3d-node';
import { svgPng } from '../src/cli/png';
import { readOffice, writeOffice } from '../src/cli/office';
import { writeCdxml } from '../src/io/cdxml-write';
import { newChartBox } from '../src/sheet/chart-box';
import { installDom } from '../src/cli/engine';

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
