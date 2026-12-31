// @vitest-environment jsdom
//
// The command line and MCP server, Batch Convert, the Symbol font, CIF files, reaction SMILES and a
// kept version of a Ketcher file: what they lost, ignored or read wrongly. Every file is built here.
//
// Outside facts used:
// - The Symbol font's codes: Adobe Symbol Encoding to Unicode, unicode.org/Public/MAPPINGS/VENDORS/ADOBE/symbol.txt.
// - A text field in a CIF ends with a semicolon at the start of a line, and other values may follow it after
//   white space (CIF 1.1 syntax, iucr.org/resources/cif/spec/version1.1/cifsyntax, paragraphs 17 and 21).
// - Atoms of a negative disorder part (SHELXL's PART -n) bond none of their symmetry equivalents
//   (SHELXL manual, PART). Toluene, C7H8, has 7 carbons and 7 C-C bonds (6 in the ring, 1 to the methyl).
// - A message on MCP's stdio transport is one line, ended by a newline (modelcontextprotocol.io, Transports, stdio);
//   JSON leaves U+2028 and U+2029 as they are in a string (RFC 8259, section 7).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc, type TableData, type TextRun } from '../src/model';
import { emptyTable } from '../src/table';
import { ACS_1996 } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { batchSummary, readBatchFile } from '../src/io/batch-convert';
import { foundInFile } from '../src/library/structures';
import { fromDataUrl } from '../src/render/images';
import { fromSymbolFont } from '../src/richtext';
import { readCif } from '../src/chem/cif';
import { grow, structureFromCif } from '../src/chem/crystal';
import { formulaOf as crystalFormula } from '../src/ui/crystal-dialog';
import { isReactionSmiles, splitReactionSmiles } from '../src/chem/reaction-io';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { compareDrawings } from '../src/cli/compare';
import { addFigure } from '../src/cli/figures';
import { captionTexts, pngsForChemDraw, readDrawings, writeDrawing } from '../src/cli/ops';
import * as mcp from '../src/cli/mcp';
import { run } from '../src/cli/main';

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-1487-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const enc = (t: string) => new TextEncoder().encode(t);
const put = (name: string, data: string | Uint8Array) => { const p = join(dir, name); writeFileSync(p, data); return p; };
const cdxml = (inner: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 500 500">${inner}</page></CDXML>`;
const ETHANE = '<fragment id="2"><n id="10" p="100 100"/><n id="11" p="114 100"/><b id="12" B="10" E="11"/></fragment>';
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await mcp.answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'test') as any;
  return { error: !!r.result?.isError || !!r.error, text: r.result?.content?.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n') ?? '' };
};

/** A command's exit code and what it wrote. */
async function said(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [], err: string[] = [];
  const o = process.stdout.write, e = process.stderr.write;
  (process.stdout as any).write = (s: string | Uint8Array) => { out.push(String(s)); return true; };
  (process.stderr as any).write = (s: string | Uint8Array) => { err.push(String(s)); return true; };
  try { return { code: await run(argv), out: out.join(''), err: err.join('') }; } finally { process.stdout.write = o; process.stderr.write = e; }
}

/** A drawing with one table, its first cell holding `cell`. */
function tableDoc(cell: string, more: Record<string, unknown> = {}): Doc {
  const d = new Doc(), t = emptyTable(2, 2, 10);
  t.rows[0][0] = { ...t.rows[0][0], runs: [{ text: cell }] };
  t.rows[1][1] = { ...t.rows[1][1], runs: [{ text: 'Pd(OAc)2' }] };
  d.edit('Table', () => { d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 120, y2: 40, table: { ...t, ...more } } as never); });
  return d;
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#0000ff"/></svg>';
const pictureDoc = (src: string) => { const d = new Doc(); d.edit('Picture', () => { d.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 50, y2: 30, src } as never); }); return d; };

describe('the command line and MCP server', () => {
  it('compare tables by what is in their cells, their title and notes', async () => {
    const same = await compareDrawings({ name: 'a', doc: tableDoc('78') }, { name: 'b', doc: tableDoc('78') });
    expect(same.rows.every((r) => !r.differences?.length)).toBe(true);
    for (const other of [tableDoc('87'), tableDoc('78', { title: [{ text: 'Yields' }] }), tableDoc('78', { notes: [{ text: 'Isolated yields.' }] })]) {
      const r = await compareDrawings({ name: 'a', doc: tableDoc('78') }, { name: 'b', doc: other });
      expect(JSON.stringify(r.rows)).not.toBe(JSON.stringify(same.rows));
    }
  });
  it('compare how a table\'s cells are formatted too', async () => {
    // (water's formula with and without its subscript, a cell's fill, the heading rows and the lines)
    const water = (runs: TextRun[], more: (t: TableData) => void = () => {}) => { const d = tableDoc('78'); const t = [...d.shapes.values()][0].table!; t.rows[1][0].runs = runs; more(t); return d; };
    const plain: TextRun[] = [{ text: 'H2O' }];
    const status = async (b: Doc) => (await compareDrawings({ name: 'a', doc: water(plain) }, { name: 'b', doc: b })).rows.map((r) => r.status);
    expect(await status(water(plain))).toEqual(['same']);
    expect(await status(water([{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }]))).toEqual(['changed']);
    expect(await status(water(plain, (t) => { t.rows[0][0].fill = '#ffff00'; }))).toEqual(['changed']);
    expect(await status(water(plain, (t) => { t.head = 0; }))).toEqual(['changed']);
    expect(await status(water(plain, (t) => { t.lines = 'grid'; }))).toEqual(['changed']);
  });

  it('write an SVG picture into a CDXML or CDX file as a PNG', async () => {
    const src = `data:image/svg+xml;base64,${btoa(SVG)}`;
    for (const format of ['cdxml', 'cdx'] as const) {
      const w = await writeDrawing({ name: 'x', doc: pictureDoc(src) }, format);
      const back = readCdxml(format === 'cdx' ? cdxToCdxml(w.data as Uint8Array) : w.data as string).doc;
      expect([...back.shapes.values()].map((s) => [s.kind, s.src?.slice(0, 14)])).toEqual([['picture', 'data:image/png']]);
      expect(w.notes).toEqual([]);
    }
  });
  it('write one a CDXML file holds only in this program\'s own form into a CDX file as a PNG', async () => {
    const xml = writeCdxml(pictureDoc(`data:image/svg+xml;base64,${btoa(SVG)}`), { own: true, raster: () => null });
    expect(xml).not.toContain(' PNG=');
    const doc = readCdxml(xml).doc;
    expect([...doc.shapes.values()][0].src).toMatch(/^data:image\/svg/);
    const w = await writeDrawing({ name: 'x', doc }, 'cdx');
    expect([...readCdxml(cdxToCdxml(w.data as Uint8Array)).doc.shapes.values()].map((s) => s.src?.slice(0, 14))).toEqual(['data:image/png']);
  });
  it('make that PNG as big as the biggest place the picture is shown at needs', async () => {
    const src = `data:image/svg+xml;base64,${btoa(SVG)}`;
    const d = pictureDoc(src);
    const small = [...d.shapes.values()][0];
    d.edit('Bigger', () => { const { id: _, ...s } = small; d.addShape({ ...s, x2: s.x1 + 10 * (s.x2 - s.x1), y2: s.y1 + 10 * (s.y2 - s.y1) }); });
    const { raster } = await pngsForChemDraw(d);
    // (a PNG's width in pixels, at byte 16; 300 dpi for the big one)
    const png = fromDataUrl(raster(src)!).bytes;
    expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(Math.round(10 * (small.x2 - small.x1) * 300 / 72));
  });
  it('write a picture that can\'t go in a ChemDraw file with a note', async () => {
    // (a WebP file's first bytes, and an SVG that is cut short)
    for (const src of [`data:image/webp;base64,${btoa('RIFF\x0e\x00\x00\x00WEBPVP8L\x02\x00\x00\x00')}`, `data:image/svg+xml;base64,${btoa('<svg xmlns=')}`, `data:application/octet-stream;base64,${btoa('x')}`]) {
      const w = await writeDrawing({ name: 'x', doc: pictureDoc(src) }, 'cdxml');
      expect(w.notes.join(' ')).toMatch(/shows 1 picture as a gray box/);
      expect([...readCdxml(String(w.data)).doc.shapes.values()][0].src).toBe(src);
    }
  });

  it('say what a ChemDraw file has that isn\'t shown', async () => {
    const text = cdxml(`${ETHANE}<plasmidmap id="50"/>`);
    for (const p of [put('map.cdxml', text), put('mapx.cdx', text)]) {
      expect((await readDrawings(p, enc(text))).notes?.join(' ')).toContain('1 plasmid map');
      expect((await said(['info', p])).err).toContain('1 plasmid map');
    }
    expect((await call('read_drawing', { path: put('map2.cdxml', text) })).text).toContain('1 plasmid map');
  });

  it('refuse an option meant for another figure command, and a file too many', async () => {
    const a = put('a.cdxml', cdxml(ETHANE)), out = join(dir, 'out.mol');
    for (const argv of [
      ['save', a, a, '-o', out], ['objects', a, a], ['objects', a, '--flag', 'abs'], ['save', a, '-o', out, '--groups', '[]'],
      ['compare', a, a, '--input', a], ['stereo', a, '-o', out, '--which', 'chemistry'], ['compare', a, a, a],
      ['info', a, '--to', 'png'], ['info', a, '-o', out], ['convert', a, '-o', out, '--json'], ['draw', 'CCO', '-o', out, '--out-dir', dir], ['formats', '--json'], ['formats', a], ['mcp', a], ['mcp', '--json'], ['constructor', '--json'],
    ]) expect((await said(argv)).code, argv.join(' ')).toBe(2);
    // and take what they have
    expect((await said(['save', a, '-o', out, '--index', '0'])).code).toBe(0);
    expect((await said(['objects', a, '--json', '--max-nesting', '500'])).code).toBe(0);
  });

  it('read a TLC plate\'s decimal commas in the note on Rf values', async () => {
    const plate = (marks: string) => addFigure(new Doc(), 'tlc', { lanes: [{ label: 'SM', marks }] });
    expect((await plate('0,45')).notes.join(' ')).not.toMatch(/solvent front/);
    expect((await plate('1.45')).notes.join(' ')).toMatch(/Rf 1\.45 is past the solvent front/);
  });

  it('make an equation the width or height asked for', async () => {
    const made = async (p: Record<string, unknown>) => { const d = new Doc(); const r = await addFigure(d, 'equation', { tex: 'E=mc^2', ...p }); const s = [...d.shapes.values()][0]; return { w: s.x2 - s.x1, h: s.y2 - s.y1, notes: r.notes }; };
    const own = await made({});
    const wide = await made({ width: 2 * own.w });
    expect(wide.w / own.w).toBeCloseTo(2, 1);
    expect(wide.h / own.h).toBeCloseTo(2, 1);
    expect((await made({ width: 300, height: 30 })).h).toBeLessThan(31);
    expect((await made({ width: 5000 })).notes.join(' ')).toMatch(/4 to 200 points/);
    // (one line of text, 18 points high, and a size that the width decides)
    expect((await made({ height: 18 })).h).toBeCloseTo(18, 0);
    expect((await made({ size: 40, width: 100 })).notes.join(' ')).toMatch(/"size" was not used/);
    expect((await made({ width: '' })).w).toBeCloseTo(own.w, 3);
  });

  it('info says which slides are empty', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { pptxOptionsWith } = await import('../src/io/office-options');
    const one = readCdxml(cdxml(ETHANE)).doc, png = async () => new Uint8Array([137, 80, 78, 71]);
    const data = await writePptx({ size: WIDE, master: defaultMaster(), slides: [one, new Doc()].map((doc) => ({ layout: 'blank', doc, notes: '' })) }, pptxOptionsWith({ png, svgToPng: png, chemdraw: () => false }));
    expect((await said(['info', put('two.pptx', data)])).err).toContain('slide 2 is empty');
  });

  it('take a request with a line separator in its text as one message', () => {
    const got: string[] = [];
    const s = mcp.lineSplitter((l) => got.push(l));
    const one = JSON.stringify({ id: 1, text: 'a\u2028b\u2029c µ' }), bytes = enc(`${one}\r\n{"id":2}\n{"id":3}`);
    // (in pieces that cut a letter of more than one byte)
    for (let i = 0; i < bytes.length; i += 3) s.add(bytes.subarray(i, i + 3));
    s.end();
    expect(got).toEqual([one, '{"id":2}', '{"id":3}']);
  });

  it('read_drawing takes an offset given as text, and refuses one that is no number', async () => {
    const p = put('list.smi', 'C methane\nCC ethane\nCCC propane\n');
    const r = await call('read_drawing', { path: p, offset: '1', limit: '1' });
    expect(r.text).toContain('ethane');
    expect(r.text).not.toMatch(/"methane"|propane"/);
    expect((await call('read_drawing', { path: p, offset: 'next' })).error).toBe(true);
  }, 60_000);

  it('list the text in shapes and tables with the captions', () => {
    const d = tableDoc('78', { title: [{ text: 'Yields' }] });
    d.edit('Box', () => { d.addShape({ kind: 'geo', geo: 'roundRect', x1: 0, y1: 60, x2: 80, y2: 90, text: { runs: [{ text: 'reflux, 2 h' }] } } as never); });
    expect(captionTexts(d)).toEqual(expect.arrayContaining(['Yields', '78', 'Pd(OAc)2', 'reflux, 2 h']));
  });
});

describe('Batch Convert', () => {
  const deps = { style: ACS_1996, smilesToMol: async () => '', molToSmiles: async () => '' };
  it('reads a ChemDraw file by what it holds, not its extension', async () => {
    for (const [name, data] of [['a.cdxml', cdxmlToCdx(cdxml(ETHANE))], ['b.cdx', enc(cdxml(ETHANE))]] as const) {
      const got = await readBatchFile(name, data, deps);
      expect(got.items.map((i) => i.doc.atoms.size)).toEqual([2]);
    }
  });
  it('says what a ChemDraw file has that isn\'t shown', async () => {
    expect((await readBatchFile('a.cdxml', enc(cdxml(`${ETHANE}<plasmidmap id="50"/>`)), deps)).notes?.join(' ')).toContain('1 plasmid map');
  });
  it('counts those by the file in its message', () => {
    const t = { done: 2, where: 'a.zip', format: 'mol' as const, failed: 0, empty: 0, flatFailed: 0, missedPictures: 0, leftOut: 0, changed: new Map(), unshown: new Map([['Not shown yet: 1 plasmid map.', 2]]), mols: [], query: {} };
    expect(batchSummary(t).text).toBe('Converted 2 structures into a.zip (Not shown yet: 1 plasmid map (in 2 files)).');
  });
});

it('Symbol font signs are read as the signs they are', () => {
  const codes: [number, string][] = [[0xbf, '↵'], [0xc1, 'ℑ'], [0xc2, 'ℜ'], [0xc3, '℘'], [0xc9, '⊃'], [0xca, '⊇'], [0xcb, '⊄'], [0xcc, '⊂'], [0xcd, '⊆'], [0xd2, '®'], [0xd3, '©'], [0xd4, '™'], [0xd9, '∧'], [0xda, '∨'], [0xe1, '⟨'], [0xe2, '®'], [0xe3, '©'], [0xe4, '™'], [0xf1, '⟩'], [0xa0, '€'], [0xe6, '⎛'], [0xf3, '⌠'], [0xfe, '⎭']];
  expect(fromSymbolFont(String.fromCharCode(...codes.map(([c]) => c)))).toBe(codes.map(([, s]) => s).join(''));
});

it('a kept version of a Ketcher file restored in its tab is still saved as a Ketcher file', async () => {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  const ws = new Workspace(new Doc(), hooks);
  const copy = enc(writeCdxml(readCdxml(cdxml(ETHANE)).doc));
  await ws.openBytes(copy, 'x.cdxml', { kind: 'none' });
  const old = ws.active;
  Object.assign(old, { name: 'x.json', ketJson: true, v3000: true });
  const t = await ws.openAs(copy, 'before.cdxml', { name: 'x.json', ref: { kind: 'none' }, dirty: true, stamp: null, replace: old });
  expect([t!.ketJson, t!.v3000]).toEqual([true, true]);
});

describe('CIF files', () => {
  it('values after a text field\'s closing semicolon are read', () => {
    const [b] = readCif('data_x\nloop_\n_a\n_b\n;\nlong text\n; 1.0\nX 2.0\n_c\n;\nmore\n; _d 5\n');
    expect(b.rows('_a').map((r) => [r.get('_a'), r.get('_b')])).toEqual([['long text', '1.0'], ['X', '2.0']]);
    expect([b.get('_c'), b.get('_d')]).toEqual(['more', '5']);
  });

  it('a toluene disordered about an inversion center is one toluene', () => {
    const ring = [0, 60, 120, 180, 240, 300].map((a) => [0.35 + 1.39 * Math.cos((a * Math.PI) / 180), 1.39 * Math.sin((a * Math.PI) / 180)]);
    const cif = (part: string) => `data_toluene
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x, y, z'
'-x, -y, -z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_U_iso_or_equiv
_atom_site_occupancy
_atom_site_disorder_group
${[...ring, [0.35 + 1.39 + 1.51, 0]].map(([x, y], i) => `C${i + 1} C ${(x / 10).toFixed(5)} ${(y / 10).toFixed(5)} 0 0.04 0.5 ${part}`).join('\n')}
`;
    const g = grow(structureFromCif(readCif(cif('-1'))[0]));
    expect([g.atoms.length, g.bonds.length, g.molecules]).toEqual([7, 7, 1]);
    // (its formula too, each carbon half there: C7, not C4, and not C14 from both orientations)
    const all = g.atoms.map((a) => ({ el: a.element, label: a.label, part: a.part, occ: a.occupancy, xyz: a.xyz }));
    expect(crystalFormula(all)).toBe('C7');
    // (both orientations, joined through an atom outside the part, already add up to one)
    expect(crystalFormula([{ el: 'Fe', label: 'Fe1', part: '0', occ: 1 }, ...[1, 2].map(() => ({ el: 'O', label: 'O1', part: '-1', occ: 0.5 }))])).toBe('FeO');
    // (the same whichever way round the file lists its atoms)
    const rows = cif('-1').trimEnd().split('\n'), turned = [...rows.slice(0, -7), ...rows.slice(-7).reverse()].join('\n') + '\n';
    const h = grow(structureFromCif(readCif(turned)[0]));
    expect([h.atoms.length, h.bonds.length, h.molecules]).toEqual([7, 7, 1]);
  });

  // Molecules on and beside special positions, by the formula each is known by (dichloromethane, carbon monoxide, water,
  // iodine): rows of label, element, x, y, z in Å from the center, occupancy and disorder group.
  type Row = [string, string, number, number, number, number, string];
  const cell = (rows: Row[], { gamma = 90, ops = ["'-x, -y, -z'"], moved = 0, a = 10 } = {}) => {
    const g = (gamma * Math.PI) / 180;
    // (Å to fractions of a cell slanted by gamma, `a` × 10 × 10 Å; `moved` cells along a for the last atom)
    const at = ([, , x, y, z]: Row, last: boolean) => { const v = y / Math.sin(g); return [(x - v * Math.cos(g)) / a + (last ? moved : 0), v / 10, z / 10].map((q) => q.toFixed(5)).join(' '); };
    return `data_x\n_cell_length_a ${a}\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma ${gamma}\nloop_\n_space_group_symop_operation_xyz\n'x, y, z'\n${ops.join('\n')}\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n_atom_site_U_iso_or_equiv\n_atom_site_occupancy\n_atom_site_disorder_group\n${rows.map((r, i) => `${r[0]} ${r[1]} ${at(r, i === rows.length - 1)} 0.04 ${r[5]} ${r[6]}`).join('\n')}\n`;
  };
  const formulas = (text: string) => {
    const g = grow(structureFromCif(readCif(text)[0]));
    return Array.from({ length: g.molecules }, (_, m) => crystalFormula(g.atoms.filter((a) => a.molecule === m).map((a) => ({ el: a.element, label: a.label, part: a.part, occ: a.occupancy, xyz: a.xyz }))));
  };
  it('disordered molecules about a special position have their own formulas, whichever parts their atoms are in', () => {
    // (C–Cl 1.77 Å, C–H 1.09 Å: CRC Handbook)
    const arms = (part: string, occ = 0.5): Row[] => [['Cl1', 'Cl', 1.45, 1.02, 0, occ, part], ['Cl2', 'Cl', 1.45, -1.02, 0, occ, part], ['H1', 'H', -0.63, 0, 0.89, occ, part], ['H2', 'H', -0.63, 0, -0.89, occ, part]];
    const dcm: [string, Row[]][] = [
      ['the carbon in the part', [['C1', 'C', 0, 0, 0, 1, '-1'], ...arms('-1')]],
      ['the carbon outside it', [['C1', 'C', 0, 0, 0, 1, '.'], ...arms('-1')]],
      ['the carbon half there, in the part', [['C1', 'C', 0.3, 0, 0, 0.5, '-1'], ...arms('-1')]],
    ];
    for (const gamma of [90, 60, 120]) for (const [name, rows] of dcm) expect(formulas(cell(rows, { gamma })), `${name}, ${gamma}`).toEqual(['CH2Cl2']);
    // (as a list of the atoms of one orientation: the carbon whole, each of its four arms half there)
    const one = (rows: Row[]) => crystalFormula(rows.map(([label, el, x, y, z, occ, part]) => ({ el, label, part, occ, xyz: [x, y, z] })));
    for (const [name, rows] of dcm) expect(one(rows), name).toBe('CH2Cl2');
    expect(one([['C1', 'C', 0, 0, 0, 1, '-1'], ...arms('-1', 0.25)])).toBe('CH2Cl2');
    // one oxygen over two places, in parts of either sign, beside a whole carbon (C≡O 1.13 Å)
    for (const [p, q] of [['-1', '-2'], ['-1', '2'], ['1', '-2'], ['1', '2']]) {
      expect(one([['C1', 'C', 0, 0, 0, 1, '0'], ['O1', 'O', 1.12, 0.1, 0, 0.5, p], ['O2', 'O', 1.12, -0.1, 0, 0.5, q]]), `${p} ${q}`).toBe('CO');
      expect(one([['C1', 'C', 0, 0, 0, 1, '0'], ['O1', 'O', 1.12, 0.1, 0, 0.7, p], ['O2', 'O', 1.12, -0.1, 0, 0.3, q]]), `${p} ${q}, 70/30`).toBe('CO');
    }
    // two regions of one molecule: an oxygen over parts 1 and 2, and the hydrogens in part -1 (methanediol without its O–H)
    expect(one([['C1', 'C', 0, 0, 0, 1, '0'], ['O1', 'O', 1.2, 0.1, 0, 0.5, '1'], ['O2', 'O', 1.2, -0.1, 0, 0.5, '2'], ['H1', 'H', -0.6, 0.9, 0, 0.5, '-1'], ['H2', 'H', -0.6, -0.9, 0, 0.5, '-1']])).toBe('CH2O');
    // a water whose oxygen is on the center
    expect(formulas(cell([['O1', 'O', 0, 0, 0, 1, '-1'], ['H1', 'H', 0.76, 0.59, 0, 0.5, '-1'], ['H2', 'H', -0.76, 0.59, 0, 0.5, '-1']]))).toEqual(['H2O']);
  });
  it('a bond across the face of a slanted cell is found, however the file writes the atoms round it', () => {
    // (I–I 2.67 Å: CRC Handbook; both ends listed, the second one some cells away)
    for (const gamma of [60, 75, 90, 105, 120, 135]) for (const angle of [0, 40, 80, 120, 160]) for (const moved of [-1, 0, 1]) for (const part of ['.', '-1']) {
      const t = (angle * Math.PI) / 180, x = 1.335 * Math.cos(t), y = 1.335 * Math.sin(t);
      const rows: Row[] = [['I1', 'I', x, y, 0.1, 1, part], ['I2', 'I', -x, -y, 0.1, 1, part]];
      expect(formulas(cell(rows, { gamma, moved, ops: [] })), `${gamma} ${angle} ${moved} ${part}`).toEqual(['I2']);
    }
    // (a cell 5.31 Å along a, its bond at a right angle to b: written one cell over, the second atom is 0.42 of a cell from
    // the first and 3.28 Å away, further than a bond, while its copy 0.58 of a cell the other way is the one bonded to it)
    for (const part of ['.', '-1']) for (const moved of [-1, 0, 1]) {
      const rows: Row[] = [['I1', 'I', 0, 0, 0, 1, part], ['I2', 'I', 2.67 * Math.cos(Math.PI / 6), 2.67 * Math.sin(Math.PI / 6), 0, 1, part]];
      expect(formulas(cell(rows, { gamma: 120, a: 5.31, moved, ops: [] })), `${part} ${moved}`).toEqual(['I2']);
    }
  });

  it('a molecule completed by symmetry inside a negative part\'s own copy is not cut', () => {
    // two carbons in the part, away from the center: their bond stays
    const text = `data_x\n_cell_length_a 10\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_space_group_symop_operation_xyz\n'x, y, z'\n'-x, -y, -z'\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n_atom_site_disorder_group\nC1 0.3 0.3 0.3 -1\nC2 0.45 0.3 0.3 -1\nC3 0.6 0.3 0.3 .\n`;
    const g = grow(structureFromCif(readCif(text)[0]));
    expect(g.bonds.length).toBe(2);
  });
});

it('the structures of a ChemDraw file are found by what it holds, not its extension', async () => {
  for (const [name, data] of [['a.cdx', enc(cdxml(ETHANE))], ['b.cdxml', cdxmlToCdx(cdxml(ETHANE))]] as const) {
    expect(await foundInFile(data, name, {} as never), name).toHaveLength(1);
  }
});

describe('reaction SMILES', () => {
  it('with a dative bond is a reaction, its bond\'s arrow not taken for the reaction\'s', () => {
    const text = 'CC>N->[Pd]>CO';
    expect(isReactionSmiles(text)).toBe(true);
    expect(splitReactionSmiles(text)).toEqual({ reactants: ['CC'], agents: ['N->[Pd]'], products: ['CO'] });
    expect(isReactionSmiles('N->[Pd]')).toBe(false);
    expect(splitReactionSmiles('[Pd]<-N>>CO').reactants).toEqual(['[Pd]<-N']);
  });
  it('with coordinates names each field it leaves out once', () => {
    const left: string[] = [];
    splitReactionSmiles('CCO.[Na+]>>CC=O |f:0.1,2.3,(1.0,2.0,;3.0,4.0,),$a,b;;$,^1:0,1|', left);
    expect(left).toEqual(['fragment groups', 'coordinates', 'atom labels', 'radicals']);
    // (a space before a block changes nothing: its label text is no field)
    const spaced: string[] = [];
    splitReactionSmiles('CCO>>CC=O |f:0.1, $x, o1:1,y$|', spaced);
    expect(spaced).toEqual(['fragment groups', 'atom labels']);
    // (a flag of one letter, relative stereo, is a field of its own)
    const flags: string[] = [];
    splitReactionSmiles('CCO>>CC=O |f:0.1,r|', flags);
    expect(flags).toEqual(['fragment groups', 'relative stereo']);
  });
  it('with many brackets never closed is read in one pass', () => {
    const t = performance.now();
    splitReactionSmiles('CC>>CO |' + '(,'.repeat(80_000) + '|');
    // (looking for each one's end took 17 seconds)
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
