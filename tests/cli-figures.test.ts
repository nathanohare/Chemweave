// The command line's and MCP server's figure tools (src/cli/figures.ts, office.ts, compare.ts,
// figure-tools.ts): each figure type made without a window, saved as CDXML and CDX and read back
// as the same kind of object; chiral flags and stereo groups; PowerPoint, Word and V3000 files;
// the round-trip comparison, which must call a figure that came back as loose shapes, or as a
// plain picture, "changed kind"; and the MCP tools and command-line commands around them.
//
// Every drawing here is built in the test. Chemistry the tests check comes from outside the code:
// - Butane's conformations: anti (dihedral 180°) is the lowest, gauche minima lie near ±60°
//   (65° to 70° in force-field and experimental studies), and the eclipsed maxima at 0° and ±120°
//   (Eliel, Wilen and Mander, Stereochemistry of Organic Compounds, Wiley, 1994, §10-1.a, Fig. 10.3).
// - L-alanine, N[C@@H](C)C(=O)O, has one stereocenter (PubChem CID 5950, "Defined Atom Stereocenter
//   Count" 1, read 2026-11-30).
// - V3000 molfiles: "M  V30 BEGIN CTAB", and enhanced stereo in a collection block as
//   "MDLV30/STEABS", "MDLV30/STERACn" (AND) and "MDLV30/STERELn" (OR) (BIOVIA, CTfile Formats,
//   2020, "Stereo collections").
// The crystal is made up: an O=C=O molecule in a 10 Å cubic P1 cell.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { addFigure, figureKind, setStereo, FIGURE_TYPES, type FigureType } from '../src/cli/figures';
import { drawnObjects, compareObjects } from '../src/cli/compare';
import { writeOffice, readOffice } from '../src/cli/office';
import { writeAs, SAMPLE_FIGURES } from '../src/cli/figure-tools';
import { drawingOfMany, readDrawings } from '../src/cli/ops';
import { answer } from '../src/cli/mcp';
import { run } from '../src/cli/main';

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-figures-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const viaCdxml = (d: Doc) => readCdxml(writeCdxml(d, { name: 't.cdxml' })).doc;
const viaCdx = (d: Doc) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(d, { name: 't.cdxml', cdx: true })))).doc;
const kinds = (d: Doc) => [...d.shapes.values()].map(figureKind).filter((k): k is string => !!k);

const KIND: Record<FigureType, string> = {
  tlc: 'TLC plate', gel: 'gel', mo: 'MO diagram', energy: 'energy diagram', torsion: 'torsion chart',
  newman: 'Newman projection', crystal: 'crystal structure', equation: 'equation', chart: 'chart',
};

describe('figures made without a window', () => {
  for (const { type } of FIGURE_TYPES) {
    it(`makes a ${KIND[type]} that CDXML and CDX keep as one`, async () => {
      const doc = new Doc();
      const r = await addFigure(doc, type, SAMPLE_FIGURES[type]);
      expect(r.kind).toBe(KIND[type]);
      expect(kinds(doc)).toEqual([KIND[type]]);
      expect(kinds(viaCdxml(doc))).toEqual([KIND[type]]);
      expect(kinds(viaCdx(doc))).toEqual([KIND[type]]);
      // and the comparison finds it the same after the trip
      const cmp = compareObjects(await drawnObjects(doc), await drawnObjects(viaCdxml(doc)));
      expect(cmp.summary).toMatchObject({ 'changed kind': 0, lost: 0, added: 0 });
    }, 60000);
  }

  it('keeps a TLC plate\'s lanes, spots and eluent as given', async () => {
    const doc = new Doc();
    await addFigure(doc, 'tlc', { lanes: [{ label: 'A', spots: [0.62, { rf: 0.2, strength: 'faint', streak: true }] }, { label: 'B', marks: '0.4 strong' }], solvent: '1:1 hexanes/EtOAc', stain: 'kmno4' });
    const p = [...viaCdxml(doc).shapes.values()].find((s) => s.plate)!.plate!;
    expect(p.lanes.map((l) => [l.label, l.marks])).toEqual([['A', '0.62, 0.2 faint streak'], ['B', '0.4 strong']]);
    expect(p.note).toBe('1:1 hexanes/EtOAc');
    expect(p.look).toBe('kmno4');
  });

  it('keeps an energy diagram\'s species and energies', async () => {
    const doc = new Doc();
    await addFigure(doc, 'energy', { paths: [{ name: 'uncatalyzed', levels: [{ label: 'SM', energy: 0 }, { label: 'TS', energy: 30 }, { label: 'P', energy: -10 }] }, { name: 'catalyzed', levels: [{ label: 'SM', energy: 0 }, { label: 'TS', energy: 15 }, { label: 'P', energy: -10 }] }] });
    const e = [...viaCdxml(doc).shapes.values()].find((s) => s.energy)!.energy!;
    expect(e.paths.map((p) => p.points.map((q) => q.g))).toEqual([[0, 30, -10], [0, 15, -10]]);
  });

  it('leaves out an energy diagram level marked as having no value ("-", "n/a"), as the window does', async () => {
    const doc = new Doc();
    await addFigure(doc, 'energy', { paths: [{ name: 'A', levels: [{ label: 'SM', energy: 0 }, { label: 'TS', energy: '-' }, { label: 'I', energy: 'n/a' }, { label: 'P', energy: -10 }] }] });
    const e = [...doc.shapes.values()].find((s) => s.energy)!.energy!;
    expect(e.paths[0].points.map((q) => q.g)).toEqual([0, null, null, -10]);
  });

  it('draws butane\'s torsion chart with anti lowest and gauche minima near 60°', async () => {
    const doc = new Doc();
    await addFigure(doc, 'torsion', { smiles: 'CCCC', step: 15 });
    const t = [...doc.shapes.values()].find((s) => s.torsion)!.torsion!;
    const mins = t.extrema.filter((x) => x.kind === 'min');
    const lowest = mins.reduce((a, b) => (b.energy < a.energy ? b : a));
    expect(Math.abs(lowest.phi - 180)).toBeLessThan(10);
    const gauche = mins.filter((x) => Math.abs(x.phi - 180) > 30).map((x) => Math.min(x.phi, 360 - x.phi));
    expect(gauche.length).toBe(2);
    for (const g of gauche) expect(g).toBeGreaterThan(50), expect(g).toBeLessThan(80);
  }, 60000);

  it('counts the conformers of a Newman projection as the window lists them, each picture once', async () => {
    // pentane down C2–C3: anti, then the two gauche pictures (Eliel and Wilen, Stereochemistry of Organic Compounds, section 10-1)
    const angles: number[] = [];
    for (const conformer of [0, 1, 2]) {
      const doc = new Doc();
      const { id } = await addFigure(doc, 'newman', { smiles: 'CCCCC', bond: [2, 3], conformer });
      const d = doc.shapes.get(id)!.newman!;
      const big = (gs: { label: string; angle: number }[]) => gs.find((g) => g.label.includes('C'))!.angle;
      angles.push(Math.round(((big(d.back) - big(d.front) + 540) % 360) - 180));
      expect(d.conformer).toBe(conformer);
    }
    expect(Math.abs(angles[0])).toBeGreaterThan(150);
    expect(angles[1] * angles[2]).toBeLessThan(0);
    for (const a of angles.slice(1)) expect(Math.abs(a)).toBeLessThan(90);
    await expect(addFigure(new Doc(), 'newman', { smiles: 'CCCCC', bond: [2, 3], conformer: 3 })).rejects.toThrow(/conformer/);
  }, 60000);

  it('turns a Newman projection to the dihedral asked for, linked to the structure it shows', async () => {
    const doc = new Doc();
    await addFigure(doc, 'newman', { smiles: 'CCCC', bond: [2, 3], dihedral: 60 });
    const s = [...doc.shapes.values()].find((x) => x.newman)!;
    expect(s.newman!.link?.atoms.length).toBe(4);
    const big = (gs: { label: string; angle: number }[]) => gs.find((g) => g.label.includes('C'))!.angle;
    const turned = ((big(s.newman!.back) + s.newman!.turn - big(s.newman!.front)) % 360 + 360) % 360;
    expect(Math.min(turned, 360 - turned)).toBeCloseTo(60, 0);
  }, 60000);

  it('says plainly what can\'t be made', async () => {
    const doc = new Doc();
    await expect(addFigure(doc, 'torsion', { smiles: 'CCCC', method: 'xtb' })).rejects.toThrow(/desktop app/);
    await expect(addFigure(doc, 'torsion', { smiles: 'C1CCCCC1' })).rejects.toThrow(/bond/);
    await expect(addFigure(doc, 'mo', { atoms: ['N', 'Xx'] })).rejects.toThrow(/"atoms"/);
    await expect(addFigure(doc, 'crystal', { cif: 'data_x\n_cell_length_a 5\n' })).rejects.toThrow(/CIF/);
    await expect(addFigure(doc, 'equation', {})).rejects.toThrow(/"tex"/);
  }, 60000);
});

describe('the round-trip comparison', () => {
  async function drawing(): Promise<Doc> {
    const doc = (await drawingOfMany([{ text: 'CC(=O)Oc1ccccc1C(=O)O' }])).doc;
    await addFigure(doc, 'tlc', SAMPLE_FIGURES.tlc);
    await addFigure(doc, 'crystal', SAMPLE_FIGURES.crystal);
    return doc;
  }

  it('finds every object the same after CDXML, CDX, PowerPoint and Word', async () => {
    const doc = await drawing();
    const before = await drawnObjects(doc);
    expect(before.map((o) => o.kind)).toEqual(['TLC plate', 'crystal structure', 'structure']);
    for (const back of [viaCdxml(doc), viaCdx(doc)]) expect(compareObjects(before, await drawnObjects(back)).summary).toEqual({ same: 3, changed: 0, 'changed kind': 0, lost: 0, added: 0 });
    for (const f of ['pptx', 'docx'] as const) {
      const w = await writeOffice({ name: 't', doc }, f);
      const [back] = await readOffice(`t.${f}`, w.data as Uint8Array, 't');
      expect(compareObjects(before, await drawnObjects(back.doc)).summary).toMatchObject({ 'changed kind': 0, lost: 0, added: 0 });
    }
  }, 60000);

  it('calls a TLC plate that came back as loose shapes "changed kind"', async () => {
    const doc = await drawing();
    const before = await drawnObjects(doc);
    // (as a program that keeps the drawing but not the plate would save it: its frame gone, its parts left)
    const flat = viaCdxml(doc);
    const plate = [...flat.shapes.values()].find((s) => s.plate?.kind === 'tlc')!;
    flat.bulk(() => flat.removeShape(plate.id));
    const r = compareObjects(before, await drawnObjects(viaCdxml(flat)));
    const row = r.rows.find((x) => x.kind === 'TLC plate')!;
    expect(row.status).toBe('changed kind');
    expect(row.became).toMatch(/oval/);
    expect(row.became).toMatch(/text/);
    expect(r.summary).toEqual({ same: 2, changed: 0, 'changed kind': 1, lost: 0, added: 0 });
  });

  it('calls a crystal structure that came back as a plain picture "changed kind", and one taken out "lost"', async () => {
    const doc = await drawing();
    const before = await drawnObjects(doc);
    const plain = viaCdxml(doc);
    const c = [...plain.shapes.values()].find((s) => s.plate?.kind === 'crystal')!;
    plain.bulk(() => plain.updateShape(c.id, { plate: undefined }));
    const row = compareObjects(before, await drawnObjects(plain)).rows.find((x) => x.kind === 'crystal structure')!;
    expect(row.status).toBe('changed kind');
    expect(row.became).toBe('1 picture');
    const gone = viaCdxml(doc);
    gone.bulk(() => gone.removeShape([...gone.shapes.values()].find((s) => s.plate?.kind === 'crystal')!.id));
    expect(compareObjects(before, await drawnObjects(gone)).rows.find((x) => x.kind === 'crystal structure')!.status).toBe('lost');
  });

  it('says what changed in a figure, and takes off a move of the whole drawing', async () => {
    const doc = await drawing();
    const before = await drawnObjects(doc);
    const moved = viaCdxml(doc);
    const p = [...moved.shapes.values()].find((s) => s.plate?.kind === 'tlc')!;
    moved.bulk(() => {
      moved.updateShape(p.id, { plate: { ...p.plate!, lanes: p.plate!.lanes.map((l, i) => (i === 0 ? { ...l, marks: '0.6' } : l)) } });
      const ids = [...moved.atoms.keys()];
      moved.moveAtoms(ids, 40, 25);
      for (const s of [...moved.shapes.values()]) moved.updateShape(s.id, { x1: s.x1 + 40, x2: s.x2 + 40, y1: s.y1 + 25, y2: s.y2 + 25 });
      for (const c of [...moved.captions.values()]) moved.updateCaption(c.id, { x: c.x + 40, y: c.y + 25 });
    });
    const r = compareObjects(before, await drawnObjects(moved));
    expect(r.shift).toEqual({ dx: 40, dy: 25 });
    const row = r.rows.find((x) => x.kind === 'TLC plate')!;
    expect(row.status).toBe('changed');
    expect(row.reasons!.join(' ')).toMatch(/lanes/);
    expect(r.rows.filter((x) => x.kind !== 'TLC plate').every((x) => x.status === 'same')).toBe(true);
  });
});

describe('chiral flags and stereo groups', () => {
  it('sets a flag and an AND group on L-alanine\'s stereocenter, kept through CDXML and written to V3000', async () => {
    const d = await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }]);
    const done = await setStereo(d.doc, { flag: 'abs', groups: [{ type: 'and', group: 1 }] });
    expect(done.join(' ')).toMatch(/&1: atom 2\b/);
    const back = viaCdxml(d.doc);
    expect([...back.atoms.values()].filter((a) => a.enhStereo).map((a) => a.enhStereo)).toEqual([{ type: 'and', group: 1 }]);
    expect([...back.shapes.values()].filter((s) => s.kind === 'symbol').map((s) => s.symbol)).toEqual(['Absolute']);
    const objects = await drawnObjects(back);
    expect(objects.map((o) => o.kind)).toEqual(['structure', 'chiral flag']);
    expect(objects[0].details?.stereoGroups).toEqual(['&1: 2']);
    expect(objects[0].details?.chiralFlag).toBe('Absolute');
    const mol = String((await writeAs({ name: 'ala', doc: d.doc }, 'mol', { v3000: true })).data);
    expect(mol).toMatch(/M {2}V30 BEGIN CTAB/);
    expect(mol).toMatch(/MDLV30\/STERAC1/);
  });

  it('takes the flag off, and notes atoms that are not stereocenters', async () => {
    const d = await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }]);
    await setStereo(d.doc, { flag: 'rac' });
    await setStereo(d.doc, { flag: 'none' });
    expect([...d.doc.shapes.values()].filter((s) => s.kind === 'symbol')).toHaveLength(0);
    const done = await setStereo(d.doc, { groups: [{ type: 'or', group: 2, atoms: [1] }] });
    expect(done.join(' ')).toMatch(/not a stereocenter/);
    await expect(setStereo(d.doc, { structure: 3, flag: 'abs' })).rejects.toThrow(/1 structure/);
  });
});

describe('the MCP tools and commands', () => {
  const call = (id: number, name: string, args: Record<string, unknown>) => answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test') as Promise<any>;
  const textOf = (r: any) => r.result.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');

  it('lists the new tools, and tells the assistant about them', async () => {
    const r = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'test') as any;
    const names = r.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(['add_figure', 'set_stereo', 'save_drawing', 'describe_objects', 'compare_drawings', 'build_sampler']));
    const init = await answer({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, 'test') as any;
    expect(init.result.instructions).toMatch(/compare_drawings/);
  });

  it('chains add_figure, save_drawing and compare_drawings, never over a file there', async () => {
    const a = join(dir, 'plate.cdxml'), b = join(dir, 'plate-energy.cdxml'), cdx = join(dir, 'plate-energy.cdx'), pptx = join(dir, 'plate-energy.pptx');
    let r = await call(3, 'add_figure', { type: 'tlc', settings: SAMPLE_FIGURES.tlc, output: a, preview: false });
    expect(r.result.isError).toBeUndefined();
    expect(textOf(r)).toMatch(/Added a TLC plate \(object #1\)/);
    r = await call(4, 'add_figure', { type: 'energy', settings: SAMPLE_FIGURES.energy, input: a, output: b });
    expect(r.result.content.some((c: any) => c.type === 'image')).toBe(true);
    r = await call(5, 'add_figure', { type: 'energy', settings: {}, input: a, output: b, preview: false });
    expect(r.result.isError).toBe(true);
    expect(textOf(r)).toMatch(/already exists/);
    r = await call(6, 'add_figure', { type: 'energy', input: a, output: a, overwrite: true, preview: false });
    expect(textOf(r)).toMatch(/being read/);
    await call(7, 'save_drawing', { input: b, output: cdx });
    await call(8, 'save_drawing', { input: b, output: pptx });
    for (const copy of [cdx, pptx]) {
      r = await call(9, 'compare_drawings', { original: b, copy });
      expect(textOf(r)).toMatch(/2 the same, 0 changed, 0 changed kind, 0 lost, 0 added/);
    }
    const { drawings } = await readDrawings(pptx, readFileSync(pptx));
    expect(kinds(drawings[0].doc)).toEqual(['TLC plate', 'energy diagram']);
    r = await call(10, 'describe_objects', { path: cdx });
    expect(JSON.parse(textOf(r)).objects.map((o: any) => o.kind)).toEqual(['TLC plate', 'energy diagram']);
  }, 60000);

  it('sets stereo through the tool', async () => {
    const mol = join(dir, 'ala.cdxml'), out = join(dir, 'ala-or.cdxml');
    expect(await run(['draw', 'N[C@@H](C)C(=O)O', '-o', mol])).toBe(0);
    const r = await call(11, 'set_stereo', { input: mol, output: out, groups: [{ type: 'or', group: 1 }], flag: 'rel' });
    expect(textOf(r)).toMatch(/or1/);
    const back = readCdxml(readFileSync(out, 'utf8')).doc;
    expect([...back.atoms.values()].find((a) => a.enhStereo)?.enhStereo).toEqual({ type: 'or', group: 1 });
  });

  it('runs the commands: figure, objects, compare (exit 1 on a difference) and sampler', async () => {
    const out = join(dir, 'gel.cdxml'), flat = join(dir, 'gel-flat.cdxml');
    expect(await run(['figure', 'gel', JSON.stringify(SAMPLE_FIGURES.gel), '-o', out])).toBe(0);
    expect(await run(['figure', 'gel', '-o', out])).toBe(2);
    expect(await run(['figure', 'nothing', '-o', out])).toBe(2);
    expect(await run(['compare', out, out])).toBe(0);
    const doc = readCdxml(readFileSync(out, 'utf8')).doc;
    doc.bulk(() => doc.removeShape([...doc.shapes.values()].find((s) => s.plate)!.id));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(flat, writeCdxml(doc, { name: 'gel-flat.cdxml' }));
    expect(await run(['compare', out, flat])).toBe(1);
    const samples = join(dir, 'samples');
    expect(await run(['sampler', '--out-dir', samples, '--which', 'cdxml', '--cdx'])).toBe(0);
    expect(readdirSync(samples).sort()).toEqual(['cdxml-sampler.cdx', 'cdxml-sampler.cdxml']);
    expect(existsSync(join(samples, 'cdxml-sampler.cdxml'))).toBe(true);
  }, 60000);

  it('writes the figure sampler, one file per figure type, each keeping its kind', async () => {
    const samples = join(dir, 'figures');
    const r = await call(12, 'build_sampler', { output_dir: samples, which: 'figures' });
    expect(textOf(r)).toMatch(/Wrote 10 files/);
    for (const { type } of FIGURE_TYPES) {
      const doc = readCdxml(readFileSync(join(samples, `figure-${type}.cdxml`), 'utf8')).doc;
      expect(kinds(doc)).toEqual([KIND[type]]);
    }
  }, 120000);
});
