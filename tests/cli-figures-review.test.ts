// The command line's figure tools after review (src/cli/figures.ts, compare.ts, office.ts,
// figure-tools.ts, model3d-node.ts): stereo atoms numbered in the file's order, the comparison's
// shift, matching and what it looks at, files that must not be replaced, record indexes, standard
// output, exit codes, V3000 SD and RXN files, the 3-D work's limits, and the checks on arguments.
//
// Every drawing here is built in the test. Chemistry the tests check comes from outside the code:
// - Atoms in a SMILES string are numbered in the order they are written (OpenSMILES
//   specification, opensmiles.org, §3.1 "Atoms" and the note on atom order in §4.7), so in
//   C1C[C@H](O)C[C@@H]1N atom 3 is the carbon bearing O and atom 6 the one bearing N, and in
//   C(CC)(C)[C@H](F)Cl atom 5 is the carbon bearing F and Cl.
// - L-alanine, N[C@@H](C)C(=O)O, has 6 heavy atoms and 5 bonds between them (PubChem CID 5950,
//   "Heavy Atom Count" 6, read 2026-11-30), and one stereocenter ("Defined Atom Stereocenter Count" 1).
// - Ethanol, CCO, has no stereocenter (PubChem CID 702, "Defined Atom Stereocenter Count" 0 and
//   "Undefined Atom Stereocenter Count" 0, read 2026-11-30).
// - V3000 molfiles: the counts line is "M  V30 COUNTS na nb nsg n3d chiral", chiral 1 when the
//   chiral flag is set; an RXN file in V3000 starts "$RXN V3000"; an SD file's data fields follow
//   "M  END" as "> <name>" and a value line, and each record ends "$$$$" (BIOVIA, CTfile Formats,
//   2020, "The V3000 Connection Table", "RXN File (V3000)" and "SDfile").

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc, type Arrow } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { addFigure, setStereo, FIGURE_TYPES, type FigureType } from '../src/cli/figures';
import { drawnObjects, compareObjects, type DrawnObject } from '../src/cli/compare';
import { writeOffice, readOffice } from '../src/cli/office';
import { writeAs, SAMPLE_FIGURES, article } from '../src/cli/figure-tools';
import { drawingOfMany, readDrawings, writeDrawing } from '../src/cli/ops';
import { answer, lineHandler } from '../src/cli/mcp';
import { run } from '../src/cli/main';
import { defaultMaster, WIDE } from '../src/deck/deck';

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-review-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const call = (id: number, name: string, args: Record<string, unknown>) => answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test') as Promise<any>;
const textOf = (r: any) => r.result.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
const viaCdxml = (d: Doc) => readCdxml(writeCdxml(d, { name: 't.cdxml' })).doc;
const viaCdx = (d: Doc) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(d, { name: 't.cdxml', cdx: true })))).doc;

/** What a command writes to standard output and standard error, and its exit code. */
async function captured(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [], err: string[] = [];
  const o = process.stdout.write.bind(process.stdout), e = process.stderr.write.bind(process.stderr);
  (process.stdout as any).write = (s: string | Uint8Array) => { out.push(typeof s === 'string' ? s : Buffer.from(s).toString('latin1')); return true; };
  (process.stderr as any).write = (s: string | Uint8Array) => { err.push(String(s)); return true; };
  try {
    const code = await run(argv);
    return { code, out: out.join(''), err: err.join('') };
  } finally {
    (process.stdout as any).write = o;
    (process.stderr as any).write = e;
  }
}

/** The element of an atom (a carbon drawn without a label is C). */
const SYMBOLS: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 9: 'F', 17: 'Cl' };
const elementOf = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return a.label ?? SYMBOLS[a.z ?? 6] ?? String(a.z); };
const neighbourElements = (doc: Doc, id: number) => doc.neighbors(id).map((n) => elementOf(doc, n.id)).sort();
const grouped = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.enhStereo).map((a) => a.id);

describe('stereo atoms are numbered in the file\'s order', () => {
  it('puts atoms 3 and 6 of C1C[C@H](O)C[C@@H]1N in their groups, whatever order the ring is walked in', async () => {
    const d = await drawingOfMany([{ text: 'C1C[C@H](O)C[C@@H]1N' }]);
    const done = await setStereo(d.doc, { groups: [{ type: 'and', group: 1, atoms: [3] }, { type: 'or', group: 2, atoms: [6] }] });
    expect(done.join(' ')).toMatch(/&1: atom 3\b/);
    expect(done.join(' ')).toMatch(/or2: atom 6\b/);
    const and = [...d.doc.atoms.values()].find((a) => a.enhStereo?.type === 'and')!;
    const or = [...d.doc.atoms.values()].find((a) => a.enhStereo?.type === 'or')!;
    expect(neighbourElements(d.doc, and.id)).toContain('O');
    expect(neighbourElements(d.doc, or.id)).toContain('N');
    // and describe_objects numbers them the same way
    const [s] = await drawnObjects(d.doc);
    expect(s.details?.stereoGroups).toEqual(['&1: 3', 'or2: 6']);
  });

  it('puts atom 5 of C(CC)(C)[C@H](F)Cl, the carbon bearing F and Cl, in its group', async () => {
    const d = await drawingOfMany([{ text: 'C(CC)(C)[C@H](F)Cl' }]);
    await setStereo(d.doc, { groups: [{ type: 'abs', atoms: [5] }] });
    const ids = grouped(d.doc);
    expect(ids).toHaveLength(1);
    expect(neighbourElements(d.doc, ids[0])).toEqual(expect.arrayContaining(['Cl', 'F']));
  });
});

describe('the comparison', () => {
  /** A text box at x, y. */
  const text = (d: Doc, t: string, x: number, y: number, run: Record<string, unknown> = {}) => d.addCaption({ x, y, runs: [{ text: t, ...run }], justify: 'left' });
  const arrow = (d: Doc, x: number, y: number, extra: Partial<Arrow> = {}) => d.addArrow({
    tail: { x, y }, head: { x: x + 60, y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
    noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ...extra,
  });
  const scene = (o: { lose?: boolean; add?: boolean } = {}) => {
    const d = new Doc();
    d.bulk(() => {
      if (!o.lose) text(d, 'Top left', 20, 20);
      text(d, 'Middle', 200, 200);
      arrow(d, 200, 260);
      d.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 360, y2: 340 });
      if (o.add) text(d, 'At the corner', 0, 0);
    });
    return d;
  };

  it('compares orbital heights and the sources of the dashed links', async () => {
    // Arbitrary relative drawing positions for a custom diagram, with no measured energies.
    const diagram = async (energy: number, from: string) => {
      const d = new Doc();
      await addFigure(d, 'mo', { levels: [
        { column: 'left', label: 'A', energy: 0.5 },
        { column: 'middle', label: 'B', energy, from },
      ] });
      return drawnObjects(d);
    };
    const a = await diagram(0.25, 'A');
    expect(compareObjects(a, await diagram(0.35, 'A')).summary.changed).toBe(1);
    expect(compareObjects(a, await diagram(0.25, '')).summary.changed).toBe(1);
  });

  it('does not take a lost object at the top left for a move of the whole copy', async () => {
    const r = compareObjects(await drawnObjects(scene()), await drawnObjects(scene({ lose: true })));
    expect(r.shift).toEqual({ dx: 0, dy: 0 });
    expect(r.summary).toEqual({ same: 3, changed: 0, 'changed kind': 0, lost: 1, added: 0 });
  });

  it('does not take an object added at (0, 0) for a move of the whole copy', async () => {
    const r = compareObjects(await drawnObjects(scene()), await drawnObjects(scene({ add: true })));
    expect(r.shift).toEqual({ dx: 0, dy: 0 });
    expect(r.summary).toEqual({ same: 4, changed: 0, 'changed kind': 0, lost: 0, added: 1 });
  });

  it('still takes off a move of the whole copy, found from the objects it kept', async () => {
    const a = scene(), b = scene({ lose: true });
    b.bulk(() => {
      for (const c of [...b.captions.values()]) b.updateCaption(c.id, { x: c.x + 30, y: c.y - 12 });
      for (const x of [...b.arrows.values()]) b.updateArrow(x.id, { tail: { x: x.tail.x + 30, y: x.tail.y - 12 }, head: { x: x.head.x + 30, y: x.head.y - 12 } });
      for (const s of [...b.shapes.values()]) b.updateShape(s.id, { x1: s.x1 + 30, x2: s.x2 + 30, y1: s.y1 - 12, y2: s.y2 - 12 });
    });
    const r = compareObjects(await drawnObjects(a), await drawnObjects(b));
    expect(r.shift).toEqual({ dx: 30, dy: -12 });
    expect(r.summary).toEqual({ same: 3, changed: 0, 'changed kind': 0, lost: 1, added: 0 });
  });

  it('calls a lost text lost, not its neighbor changed and the neighbor lost', async () => {
    const a = new Doc(), b = new Doc();
    a.bulk(() => { text(a, 'A', 100, 100); text(a, 'B', 112, 100); });
    b.bulk(() => { text(b, 'B', 112, 100); });
    const r = compareObjects(await drawnObjects(a), await drawnObjects(b));
    expect(r.rows.find((x) => x.status === 'lost')?.original?.n).toBe(1);
    expect(r.summary).toEqual({ same: 1, changed: 0, 'changed kind': 0, lost: 1, added: 0 });
  });

  it('says when an object came back turned', async () => {
    const a = new Doc(), b = new Doc();
    a.bulk(() => { a.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 160, y2: 130 }); });
    b.bulk(() => { b.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 160, y2: 130, rot: 30 }); });
    const r = compareObjects(await drawnObjects(a), await drawnObjects(b));
    expect(r.rows[0].status).toBe('changed');
    expect(r.rows[0].reasons).toContain('rotated by 30°');
  });

  it('sees arrowheads, shape fills, picture content, text formatting, a plate\'s stain, stereo groups and the chiral flag', async () => {
    const pic = (n: number) => `data:image/png;base64,${Buffer.from([137, 80, 78, 71, n]).toString('base64')}`;
    const base = async (o: { head?: Arrow['headStyle']; fill?: boolean; png?: number; bold?: boolean; stain?: string; group?: number; flag?: string }) => {
      const d = (await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }])).doc;
      d.bulk(() => {
        arrow(d, 200, 300, { headStyle: o.head ?? 'full' });
        d.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 360, y2: 340, ...(o.fill ? { filled: true, fillColor: '#ff0000' } : {}) });
        d.addShape({ kind: 'picture', x1: 400, y1: 300, x2: 440, y2: 340, src: pic(o.png ?? 1) });
        text(d, 'Note', 200, 400, o.bold ? { bold: true } : {});
      });
      await addFigure(d, 'tlc', { ...SAMPLE_FIGURES.tlc, stain: o.stain ?? 'uv', at: { x: 500, y: 300 } });
      await setStereo(d, { groups: [{ type: 'and', group: o.group ?? 1, atoms: [2] }], flag: o.flag ?? 'abs' });
      return drawnObjects(d);
    };
    const before = await base({});
    const reasonsFor = async (o: Parameters<typeof base>[0], kind: string) => {
      const r = compareObjects(before, await base(o));
      return (r.rows.find((x) => x.kind === kind)?.reasons ?? []).join(' ');
    };
    expect(compareObjects(before, await base({})).summary.changed).toBe(0);
    expect(await reasonsFor({ head: 'half-left' }, 'arrow')).toMatch(/head/);
    expect(await reasonsFor({ fill: true }, 'rect')).toMatch(/fill/);
    expect(await reasonsFor({ png: 2 }, 'picture')).toMatch(/content/);
    expect(await reasonsFor({ bold: true }, 'text')).toMatch(/format/);
    expect(await reasonsFor({ stain: 'kmno4' }, 'TLC plate')).toMatch(/stain/);
    expect(await reasonsFor({ group: 2 }, 'structure')).toMatch(/stereoGroups/);
    expect(await reasonsFor({ flag: 'rac' }, 'structure')).toMatch(/chiralFlag/);
  }, 60000);
});

describe('every figure type keeps every object through CDXML, CDX, PowerPoint and Word', () => {
  const made = new Map<FigureType, Doc>();
  beforeAll(async () => {
    for (const { type } of FIGURE_TYPES) {
      const d = new Doc();
      await addFigure(d, type, SAMPLE_FIGURES[type]);
      made.set(type, d);
    }
  }, 120000);
  for (const { type } of FIGURE_TYPES) {
    it(`keeps a ${type} figure the same`, async () => {
      const doc = made.get(type)!;
      const before = await drawnObjects(doc);
      const copies: [string, Doc][] = [['cdxml', viaCdxml(doc)], ['cdx', viaCdx(doc)]];
      for (const f of ['pptx', 'docx'] as const) {
        const w = await writeOffice({ name: 't', doc }, f);
        const [back] = await readOffice(`t.${f}`, w.data as Uint8Array, 't');
        copies.push([f, back!.doc]);
      }
      for (const [f, copy] of copies) {
        const r = compareObjects(before, await drawnObjects(copy));
        expect({ f, ...r.summary, rows: r.rows.filter((x) => x.status !== 'same') }).toEqual({ f, same: before.length, changed: 0, 'changed kind': 0, lost: 0, added: 0, rows: [] });
      }
    }, 60000);
  }

  it('keeps a structure, its chiral flag and its stereo group through PowerPoint and Word', async () => {
    const d = (await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }])).doc;
    await setStereo(d, { groups: [{ type: 'and', group: 1, atoms: [2] }], flag: 'abs' });
    const before = await drawnObjects(d);
    for (const f of ['pptx', 'docx'] as const) {
      const w = await writeOffice({ name: 't', doc: d }, f);
      const [back] = await readOffice(`t.${f}`, w.data as Uint8Array, 't');
      const r = compareObjects(before, await drawnObjects(back!.doc));
      expect({ f, ...r.summary }).toEqual({ f, same: before.length, changed: 0, 'changed kind': 0, lost: 0, added: 0 });
    }
  }, 60000);
});

describe('files that must not be replaced, indexes, standard output and exit codes', () => {
  it('never writes over the CIF file read for a crystal structure, nor over a settings file', async () => {
    const cif = join(dir, 'cell.cif');
    writeFileSync(cif, String(SAMPLE_FIGURES.crystal.cif));
    const r = await call(1, 'add_figure', { type: 'crystal', settings: { cif_path: cif }, output: cif, format: 'cdxml', overwrite: true, preview: false });
    expect(r.result.isError).toBe(true);
    expect(textOf(r)).toMatch(/being read/);
    expect(readFileSync(cif, 'utf8')).toBe(String(SAMPLE_FIGURES.crystal.cif));
    const settings = join(dir, 'tlc.json');
    writeFileSync(settings, JSON.stringify(SAMPLE_FIGURES.tlc));
    const c = await captured(['figure', 'tlc', settings, '-o', settings, '--to', 'cdxml', '--force']);
    expect(c.code).toBe(1);
    expect(c.err).toMatch(/being read/);
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual(SAMPLE_FIGURES.tlc);
  });

  it('keeps an empty slide\'s place in a PowerPoint file, and says which drawing was used', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { pptxOptionsWith } = await import('../src/io/office-options');
    const one = (await drawingOfMany([{ text: 'CCO' }])).doc, two = (await drawingOfMany([{ text: 'CC(=O)O' }])).doc;
    const data = await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: one, notes: '' }, { layout: 'blank', doc: new Doc(), notes: '' }, { layout: 'blank', doc: two, notes: '' }] }, pptxOptionsWith({ png: async () => new Uint8Array([137, 80, 78, 71]), svgToPng: async () => new Uint8Array([137, 80, 78, 71]), chemdraw: () => false }));
    const pptx = join(dir, 'three.pptx');
    writeFileSync(pptx, data);
    const got = await readDrawings(pptx, data);
    expect(got.total).toBe(3);
    expect(got.drawings.map((d) => d.index)).toEqual([0, 2]);
    expect(got.empty).toEqual([1]);
    let r = await call(2, 'describe_objects', { path: pptx, index: 1 });
    expect(textOf(r)).toMatch(/slide 2 .*is empty/);
    r = await call(3, 'describe_objects', { path: pptx, index: '2' });
    expect(JSON.parse(textOf(r)).objects[0].details.formula).toBe('C2H4O2');
    r = await call(4, 'describe_objects', { path: pptx });
    expect(JSON.parse(textOf(r)).note).toMatch(/record 0 of 3/);
    const c = await captured(['objects', pptx, '--index', '2', '--json']);
    expect(c.code).toBe(0);
    expect(JSON.parse(c.out).objects).toHaveLength(1);
  }, 60000);

  it('writes to standard output with -o -, and passes --dpi through save', async () => {
    const mol = join(dir, 'ethanol.cdxml');
    expect((await captured(['draw', 'CCO', '-o', mol])).code).toBe(0);
    const smi = await captured(['save', mol, '-o', '-', '--to', 'smi']);
    expect(smi.code).toBe(0);
    expect(smi.out.trim().split('\t')[0]).toBe('CCO');
    expect((await captured(['save', mol, '-o', '-'])).code).toBe(2);
    const lo = join(dir, 'lo.png'), hi = join(dir, 'hi.png');
    expect((await captured(['save', mol, '-o', lo, '--dpi', '72'])).code).toBe(0);
    expect((await captured(['save', mol, '-o', hi, '--dpi', '288'])).code).toBe(0);
    const width = (f: string) => readFileSync(f).readUInt32BE(16);
    expect(width(hi)).toBeGreaterThan(3 * width(lo));
    expect((await captured(['objects', mol, '--dpi', '72'])).code).toBe(2);
  }, 60000);

  it('compare: exit code 0 the same, 1 different, 3 when a file can\'t be read, 2 for a command given wrongly', async () => {
    const a = join(dir, 'a.cdxml');
    expect((await captured(['draw', 'CCO', '-o', a])).code).toBe(0);
    expect((await captured(['compare', a, a])).code).toBe(0);
    expect((await captured(['compare', a, join(dir, 'missing.cdxml')])).code).toBe(3);
    expect((await captured(['compare', a, a, '--tolerance', '-1'])).code).toBe(2);
    expect((await captured(['compare', a, a, '--copy-index', 'x'])).code).toBe(2);
    expect((await captured(['compare', a, a, '--copy-index', '3'])).code).toBe(3);
  });

  it('says "an" before a kind said with a vowel', () => {
    expect(article('energy diagram')).toBe('an');
    expect(article('MO diagram')).toBe('an');
    expect(article('equation')).toBe('an');
    expect(article('TLC plate')).toBe('a');
    expect(article('Newman projection')).toBe('a');
  });
});

describe('V3000 SD and RXN files', () => {
  it('keeps each SD record\'s name and data fields, and sets the chiral bit on the counts line', async () => {
    const d = await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }]);
    await setStereo(d.doc, { flag: 'abs' });
    const v2 = String((await writeDrawing({ ...d, name: 'L-alanine' }, 'sdf')).data);
    const sdf = join(dir, 'ala.sdf');
    writeFileSync(sdf, v2.replace(/\$\$\$\$\n$/, '> <ID>\nEX-1\n\n$$$$\n'));
    const out = join(dir, 'ala-v3000.sdf');
    const r = await call(5, 'save_drawing', { input: sdf, output: out, v3000: true });
    expect(textOf(r)).toMatch(/V3000/);
    const text = readFileSync(out, 'utf8');
    expect(text.split('\n')[0]).toBe('L-alanine');
    expect(text).toMatch(/M {2}V30 COUNTS 6 5 0 0 1\b/);
    expect(text.match(/^M {2}V30 \d+ [A-Z][a-z]? /gm)?.length).toBe(6);
    expect(text).toMatch(/> <ID>\nEX-1\n/);
    expect(text.trimEnd().endsWith('$$$$')).toBe(true);
  });

  it('writes an RXN file as V3000 when asked', async () => {
    const d = (await drawingOfMany([{ text: 'CCO' }, { text: 'CC=O' }])).doc;
    const xs = [...d.atoms.values()].map((a) => a.x);
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2, y = [...d.atoms.values()][0].y;
    d.bulk(() => d.addArrow({ tail: { x: mid - 12, y }, head: { x: mid + 12, y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }));
    const w = await writeAs({ name: 'oxidation', doc: d }, 'rxn', { v3000: true });
    expect(String(w.data)).toMatch(/^\$RXN V3000/);
  });

  it('notes the figures a chemistry file leaves out', async () => {
    const d = (await drawingOfMany([{ text: 'CCO' }])).doc;
    await addFigure(d, 'tlc', SAMPLE_FIGURES.tlc);
    for (const f of ['mol', 'sdf', 'smi'] as const) expect((await writeAs({ name: 'x', doc: d }, f)).notes.join(' ')).toMatch(/figure objects left out \(1 TLC plate\)/);
    expect((await writeAs({ name: 'x', doc: d }, 'cdxml')).notes.join(' ')).not.toMatch(/left out/);
  });
});

describe('3-D work', () => {
  it('refuses a structure too big for a 3-D model here, saying why', async () => {
    await expect(addFigure(new Doc(), 'newman', { smiles: 'C'.repeat(45), bond: [10, 11] })).rejects.toThrow(/45 atoms other than hydrogen; 3-D models are made here for up to 40/);
  });

  it('answers a ping while a torsion scan runs', async () => {
    const order: string[] = [];
    const h = lineHandler('test', (json) => { const m = JSON.parse(json); order.push(m.result?.content ? 'scan' : 'ping'); });
    h.line(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_figure', arguments: { type: 'torsion', settings: { smiles: 'CCCC', step: 15 }, output: join(dir, 'scan.cdxml'), preview: false } } }));
    await new Promise((r) => setTimeout(r, 50));
    h.line(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }));
    await h.done();
    expect(order).toEqual(['ping', 'scan']);
  }, 120000);
});

describe('arguments are checked', () => {
  const ala = async () => (await drawingOfMany([{ text: 'N[C@@H](C)C(=O)O' }])).doc;

  it('stereo: structure, flag, groups and atoms', async () => {
    await expect(setStereo(await ala(), { structure: 'abc', flag: 'abs' })).rejects.toThrow(/"structure" must be a whole number/);
    expect((await setStereo(await ala(), { structure: '1', flag: 'abs' })).join(' ')).toMatch(/Absolute/);
    await expect(setStereo(await ala(), { flag: '' })).rejects.toThrow(/"flag" is abs, rel, rac, or none/);
    await expect(setStereo(await ala(), { groups: [{ type: 'and', atoms: [] }] })).rejects.toThrow(/atoms is empty/);
    await expect(setStereo(await ala(), { groups: [{ type: 'and', group: 1, atoms: [2] }, { type: 'or', group: 1, atoms: [2] }] })).rejects.toThrow(/Atom 2 is in groups\[0\] and groups\[1\]/);
    expect((await setStereo(await ala(), { groups: [{ type: 'and', atoms: [2, 2] }] })).join(' ')).toMatch(/&1: atom 2\./);
    expect((await setStereo(await ala(), { groups: '[{"type": "or", "group": 3, "atoms": [2]}]' })).join(' ')).toMatch(/or3: atom 2\./);
    const ethanol = (await drawingOfMany([{ text: 'CCO' }])).doc;
    expect((await setStereo(ethanol, { flag: 'abs' })).join(' ')).toMatch(/no stereocenters/);
    const c = await captured(['stereo', join(dir, 'nothing.cdxml'), '-o', join(dir, 'x.cdxml'), '--flag', 'abs', '--structure', 'NaN']);
    expect(c.code).not.toBe(0);
  });

  it('stereo through the tool: a structure number given as text', async () => {
    const mol = join(dir, 'ala.cdxml');
    expect((await captured(['draw', 'N[C@@H](C)C(=O)O', '-o', mol])).code).toBe(0);
    const r = await call(6, 'set_stereo', { input: mol, output: join(dir, 'ala-abs.cdxml'), structure: '1', flag: 'abs' });
    expect(r.result.isError).toBeUndefined();
  });

  it('figures: wrong types and values are refused, unknown LaTeX is noted', async () => {
    await expect(addFigure(new Doc(), 'mo', { atoms: 'NN' })).rejects.toThrow(/"atoms" names two atoms/);
    await expect(addFigure(new Doc(), 'mo', { molecule: 5 })).rejects.toThrow(/"molecule"/);
    await expect(addFigure(new Doc(), 'equation', { tex: 'x^2', color: 'not a color' })).rejects.toThrow(/is not a color/);
    await expect(addFigure(new Doc(), 'equation', { tex: 'x^2', font: 5 })).rejects.toThrow(/"font"/);
    await expect(addFigure(new Doc(), 'equation', { tex: '\\frac{a}{b' })).rejects.toThrow(/\{ without its \}/);
    expect((await addFigure(new Doc(), 'equation', { tex: '\\foo x' })).notes.join(' ')).toMatch(/\\foo/);
    await expect(addFigure(new Doc(), 'torsion', { smiles: 'CCCC', points: [{ phi: 0, energy: 3 }, { phi: 60, energy: 1 }, { phi: 120, energy: 3 }, { phi: 360, energy: 3 }] })).rejects.toThrow(/twice/);
  }, 60000);

  it('compare and the sampler over MCP: tolerance and "which"', async () => {
    const a = join(dir, 'tol.cdxml');
    expect((await captured(['draw', 'CCO', '-o', a])).code).toBe(0);
    let r = await call(7, 'compare_drawings', { original: a, copy: a, tolerance: -1 });
    expect(textOf(r)).toMatch(/"tolerance" must be a number/);
    r = await call(8, 'compare_drawings', { original: a, copy: a, tolerance: 'x' });
    expect(r.result.isError).toBe(true);
    r = await call(9, 'compare_drawings', { original: a, copy: a, tolerance: '2' });
    expect(textOf(r)).toMatch(/1 the same/);
    r = await call(10, 'build_sampler', { output_dir: join(dir, 'nope'), which: 'everything' });
    expect(textOf(r)).toMatch(/"which" is all, cdxml, figures/);
  });

  it('the sampler checks every file first, and writes nothing when one is there', async () => {
    const out = join(dir, 'samples');
    expect((await captured(['sampler', '--out-dir', out, '--which', 'cdxml', '--split'])).code).toBe(0);
    const before = readdirSync(out).sort();
    rmSync(join(out, 'cdxml-sampler.cdxml'));
    const c = await captured(['sampler', '--out-dir', out, '--which', 'cdxml', '--split', '--cdx']);
    expect(c.code).toBe(2);
    expect(c.err).toMatch(/Nothing was written/);
    expect(existsSync(join(out, 'cdxml-sampler.cdxml'))).toBe(false);
    expect(readdirSync(out).sort()).toEqual(before.filter((f) => f !== 'cdxml-sampler.cdxml'));
  });
});

// (types used only for clarity above)
export type { DrawnObject };
