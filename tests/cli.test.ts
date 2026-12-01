// The command line and MCP server (src/cli): reading SMILES and names, drawing, converting
// between formats, describing structures, and the MCP messages an AI assistant sends.
//
// Reference values are PubChem's (https://pubchem.ncbi.nlm.nih.gov, computed properties, read
// 2026-11-29): aspirin CID 2244, C9H8O4, MW 180.16, monoisotopic mass 180.04225873, InChIKey
// BSYNRYMUTXBXSQ-UHFFFAOYSA-N; ethyl acetate CID 8857, C4H8O2, MW 88.11, InChIKey
// XEKOWRVHYACXOJ-UHFFFAOYSA-N; benzoic acid CID 243, C7H6O2, MW 122.12, InChIKey
// WPYMKLBDIGXBTP-UHFFFAOYSA-N.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, mkdirSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drawingOfMany, readDrawings, writeDrawing, structures, formatOfName, smilesLines, readStructureText } from '../src/cli/ops';
import { answer } from '../src/cli/mcp';
import { run } from '../src/cli/main';
import { fitFonts, renamed, packageOf } from '../src/cli/png-fonts';
import { checkColor } from '../src/cli/png';
import { woffToSfnt, fontInfo } from '../src/io/font-embed';

const ASPIRIN = 'CC(=O)Oc1ccccc1C(=O)O';
let dir = '';

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-cli-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('structures from SMILES and names', () => {
  it('describes aspirin from its SMILES as PubChem does', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }]);
    const [s] = await structures(d.doc);
    expect(s.formula).toBe('C9H8O4');
    expect(s.mw).toBeCloseTo(180.16, 2);
    expect(s.exactMass).toBeCloseTo(180.0423, 3);
    expect(s.inchiKey).toBe('BSYNRYMUTXBXSQ-UHFFFAOYSA-N');
  });

  it('reads a name with OPSIN when it is not SMILES', async () => {
    const r = await readStructureText('ethyl acetate');
    const d = await drawingOfMany([{ text: 'ethyl acetate' }]);
    const [s] = await structures(d.doc);
    expect(r.smiles).toBeTruthy();
    expect(s.formula).toBe('C4H8O2');
    expect(s.mw).toBeCloseTo(88.11, 2);
    expect(s.inchiKey).toBe('XEKOWRVHYACXOJ-UHFFFAOYSA-N');
  });

  it('says why text that is neither SMILES nor a name could not be read', async () => {
    await expect(drawingOfMany([{ text: 'notachemical' }])).rejects.toThrow(/is not SMILES.*the name reader could not read it as a systematic name/);
    await expect(drawingOfMany([{ text: 'C1CC', kind: 'smiles' }])).rejects.toThrow(/SMILES/);
  });

  it('places several structures side by side without overlap, on the page', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }, { text: 'benzoic acid' }]);
    const parts = d.doc.fragments();
    expect(parts).toHaveLength(2);
    const span = (ids: Set<number>) => { const xs = [...ids].map((id) => d.doc.atoms.get(id)!.x); return [Math.min(...xs), Math.max(...xs)]; };
    const [a, b] = parts.map(span).sort((p, q) => p[0] - q[0]);
    expect(b[0]).toBeGreaterThan(a[1] + d.doc.style.bondLength);
    for (const at of d.doc.atoms.values()) { expect(at.x).toBeGreaterThanOrEqual(36 - 1e-6); expect(at.y).toBeGreaterThanOrEqual(36 - 1e-6); }
  });
});

describe('converting', () => {
  it('keeps the structures through CDXML, CDX, molfile and SD file', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }, { text: 'O=C(O)c1ccccc1' }], 'pair');
    const keys = async (file: string, data: string | Uint8Array) => {
      const { drawings, failed } = await readDrawings(file, typeof data === 'string' ? new TextEncoder().encode(data) : data);
      expect(failed).toBe(0);
      const all = (await Promise.all(drawings.map((x) => structures(x.doc)))).flat();
      return all.map((s) => s.inchiKey).sort();
    };
    const want = ['BSYNRYMUTXBXSQ-UHFFFAOYSA-N', 'WPYMKLBDIGXBTP-UHFFFAOYSA-N'];
    for (const f of ['cdxml', 'cdx', 'mol', 'sdf'] as const) {
      const w = await writeDrawing(d, f);
      expect(await keys(`pair.${f}`, w.data)).toEqual(want);
    }
  });

  it('writes SVG, EMF and PDF pictures', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }]);
    expect(String((await writeDrawing(d, 'svg')).data)).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    const emf = (await writeDrawing(d, 'emf')).data as Uint8Array;
    // (an EMF starts with its header record, type 1: Microsoft [MS-EMF] 2.3.4.2)
    expect(new DataView(emf.buffer, emf.byteOffset).getUint32(0, true)).toBe(1);
    const pdf = (await writeDrawing(d, 'pdf')).data as Uint8Array;
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });

  it('gives each structure of a drawing its own line and name in a SMILES file', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }, { text: 'O=C(O)c1ccccc1' }], 'scheme');
    const lines = String((await smilesLines([d])).data).trim().split('\n');
    expect(lines.map((l) => l.split('\t')[1])).toEqual(['scheme 1', 'scheme 2']);
  });

  it('tells the format from a file name', () => {
    expect(formatOfName('a/b.CDXML')).toBe('cdxml');
    expect(formatOfName('x.sd')).toBe('sdf');
    expect(formatOfName('x.png')).toBe('png');
    expect(formatOfName('x.gif')).toBeNull();
  });
});

describe('command line', () => {
  it('draws, converts and keeps files that exist unless forced', async () => {
    const cdxml = join(dir, 'aspirin.cdxml');
    expect(await run(['draw', ASPIRIN, '-o', cdxml])).toBe(0);
    expect(readFileSync(cdxml, 'utf8')).toContain('<CDXML');
    expect(await run(['convert', cdxml, '--to', 'mol'])).toBe(0);
    expect(existsSync(join(dir, 'aspirin.mol'))).toBe(true);
    expect(await run(['convert', cdxml, '--to', 'mol'])).toBe(1);
    expect(await run(['convert', cdxml, '--to', 'mol', '--force'])).toBe(0);
    expect(await run(['convert', cdxml, '--to', 'gif'])).toBe(2);
    expect(await run(['convert', cdxml, '--to', 'png', '--dpi', 'lots'])).toBe(2);
    expect(await run(['nonsense'])).toBe(2);
  });

  it('writes each record of an SD file to its own file in a folder', async () => {
    const sdf = join(dir, 'two.sdf');
    const d = await drawingOfMany([{ text: ASPIRIN }, { text: 'O=C(O)c1ccccc1' }], 'pair');
    writeFileSync(sdf, (await writeDrawing(d, 'sdf')).data);
    const out = join(dir, 'each');
    expect(await run(['convert', sdf, '--to', 'cdxml', '-d', out])).toBe(0);
    expect(existsSync(join(out, 'pair 1.cdxml')) && existsSync(join(out, 'pair 2.cdxml'))).toBe(true);
    // (one cdxml file can't hold the records as separate drawings, so -o is refused)
    expect(await run(['convert', sdf, '-o', join(dir, 'one.cdxml')])).toBe(1);
    expect(existsSync(join(dir, 'one.cdxml'))).toBe(false);
  });
});

const call = (id: number, name: string, args: Record<string, unknown>) => answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test');

describe('MCP server', () => {

  it('answers initialize with the protocol version asked for, when it speaks it', async () => {
    const r = await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, 'test') as any;
    expect(r.result.protocolVersion).toBe('2025-03-26');
    expect(r.result.capabilities.tools).toBeDefined();
    const newer = await answer({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }, 'test') as any;
    expect(newer.result.protocolVersion).toBe('2025-06-18');
  });

  it('lists its tools, each with a schema', async () => {
    const r = await answer({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, 'test') as any;
    const names = r.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(['read_drawing', 'convert_file', 'draw_structures', 'structure_info', 'view_drawing', 'list_formats']));
    for (const t of r.result.tools) expect(t.inputSchema.type).toBe('object');
  });

  it('gives no answer to a notification and an error for an unknown method', async () => {
    expect(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, 'test')).toBeNull();
    const r = await answer({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, 'test') as any;
    expect(r.error.code).toBe(-32601);
  });

  it('draws, reads back and describes structures', async () => {
    const out = join(dir, 'mcp.cdxml');
    const drawn = await call(5, 'draw_structures', { structures: ['benzoic acid'], output: out }) as any;
    expect(drawn.result.isError).toBeUndefined();
    const read = await call(6, 'read_drawing', { path: out }) as any;
    const [d] = JSON.parse(read.result.content[0].text).drawings;
    expect(d.structures[0].inchiKey).toBe('WPYMKLBDIGXBTP-UHFFFAOYSA-N');
    const info = await call(7, 'structure_info', { structure: ASPIRIN }) as any;
    expect(JSON.parse(info.result.content[0].text).structures[0].formula).toBe('C9H8O4');
  });

  it('reports a tool failure as its result, and keeps existing files', async () => {
    const out = join(dir, 'kept.svg');
    writeFileSync(out, 'mine');
    const r = await call(8, 'draw_structures', { structures: [ASPIRIN], output: out }) as any;
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toMatch(/already exists/);
    expect(readFileSync(out, 'utf8')).toBe('mine');
  });

  it('survives a line that is not a request, and answers batches', async () => {
    const { answerLine } = await import('../src/cli/mcp');
    for (const bad of ['null', '42', '"x"', '[]', '{"jsonrpc":"2.0"}']) {
      const r = await answerLine(bad, 'test') as any;
      expect(r.error.code).toBe(-32600);
      expect(r.id).toBeNull();
    }
    expect(((await answerLine('{', 'test')) as any).error.code).toBe(-32700);
    // (a client's response to us is not answered)
    expect(await answerLine('{"jsonrpc":"2.0","id":9,"result":{}}', 'test')).toBeNull();
    const batch = await answerLine('[{"jsonrpc":"2.0","id":1,"method":"ping"},{"jsonrpc":"2.0","method":"notifications/initialized"}]', 'test') as any;
    expect(batch).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
  });

  it('converts an SD file to one file per record in a folder, and says which records could not be read', async () => {
    const sdf = join(dir, 'mcp-lib.sdf');
    const rec = async (smi: string, name: string) => (await writeDrawing(await drawingOfMany([{ text: smi }], name), 'sdf')).data as string;
    writeFileSync(sdf, (await rec(ASPIRIN, 'aspirin')) + (await rec('O=C(O)c1ccccc1', 'benzoic')) + 'broken\n\n\n$$$$\n');
    const r = await call(10, 'convert_file', { input: sdf, output_dir: join(dir, 'mcp-each'), format: 'svg' }) as any;
    expect(r.result.isError).toBeUndefined();
    expect(existsSync(join(dir, 'mcp-each', 'aspirin.svg'))).toBe(true);
    expect(r.result.content[0].text).toMatch(/1 structure could not be read.*record 3/);
  });

  it('never writes over the file being read, even when asked to', async () => {
    const mol = join(dir, 'self.mol');
    writeFileSync(mol, (await writeDrawing(await drawingOfMany([{ text: ASPIRIN }], 'self'), 'mol')).data);
    const before = readFileSync(mol, 'utf8');
    const r = await call(11, 'convert_file', { input: mol, output: mol, overwrite: true }) as any;
    expect(r.result.isError).toBe(true);
    expect(readFileSync(mol, 'utf8')).toBe(before);
  });

  it('never writes over a file read later in the same run, even with --force', async () => {
    const sub = join(dir, 'later');
    mkdirSync(sub);
    const mol = join(sub, 'sample.mol');
    const sdf = join(sub, 'sample.sdf');
    writeFileSync(mol, (await writeDrawing(await drawingOfMany([{ text: ASPIRIN }], 'first'), 'mol')).data);
    writeFileSync(sdf, (await writeDrawing(await drawingOfMany([{ text: 'O=C(O)c1ccccc1' }], 'second'), 'sdf')).data);
    const before = readFileSync(sdf, 'utf8');
    // (sample.mol would be written as sample.sdf, the second input, before that is read)
    expect(await run(['convert', mol, sdf, '--to', 'sdf', '--force'])).toBe(1);
    expect(readFileSync(sdf, 'utf8')).toBe(before);
  });

  it('never writes over the file being read by another name (a hard link)', async () => {
    const mol = join(dir, 'linked.mol');
    const other = join(dir, 'linked-copy.sdf');
    writeFileSync(mol, (await writeDrawing(await drawingOfMany([{ text: ASPIRIN }], 'linked'), 'mol')).data);
    linkSync(mol, other);
    const before = readFileSync(mol, 'utf8');
    expect(await run(['convert', mol, '-o', other, '--to', 'sdf', '--force'])).toBe(1);
    expect(readFileSync(mol, 'utf8')).toBe(before);
  });
});

describe('records, names and data fields', () => {
  it('keeps SD record names and data fields through SD and SMILES files', async () => {
    const sdf = join(dir, 'named.sdf');
    const mol = String((await writeDrawing(await drawingOfMany([{ text: ASPIRIN }], 'x'), 'mol')).data);
    // (CAS RN of aspirin from PubChem CID 2244; the SD data item layout from BIOVIA CTfile Formats)
    writeFileSync(sdf, mol.replace(/^[^\n]*/, 'Aspirin') + '> <CAS>\n50-78-2\n\n$$$$\n' + mol.replace(/^[^\n]*/, 'Second') + '$$$$\n');
    const out = join(dir, 'named-out.sdf');
    expect(await run(['convert', sdf, '-o', out])).toBe(0);
    const text = readFileSync(out, 'utf8');
    expect(text.split('\n')[0]).toBe('Aspirin');
    expect(text).toContain('> <CAS>\n50-78-2\n');
    expect(text).toMatch(/\$\$\$\$\nSecond\n/);
    const smi = join(dir, 'named-out.smi');
    expect(await run(['convert', out, '-o', smi])).toBe(0);
    expect(readFileSync(smi, 'utf8').trim().split('\n').map((l) => l.split('\t')[1])).toEqual(['Aspirin', 'Second']);
  });

  it('describes a salt as one compound', async () => {
    // (sodium chloride, NaCl, 58.44 g/mol: PubChem CID 5234)
    const [s, ...rest] = await structures(await drawingOfMany([{ text: '[Na+].[Cl-]' }]));
    expect(rest).toHaveLength(0);
    expect(s.formula).toBe('ClNa');
    expect(s.mw).toBeCloseTo(58.44, 2);
  });

  it('reads only SMILES when asked to, and refuses empty text', async () => {
    await expect(readStructureText('ethyl acetate', 'smiles')).rejects.toThrow(/SMILES/);
    await expect(readStructureText('   ')).rejects.toThrow(/empty/);
  });

  it('gives two inputs named alike their own output files', async () => {
    const a = join(dir, 'p', 'm.mol'), b = join(dir, 'q', 'm.mol');
    for (const [f, smi] of [[a, ASPIRIN], [b, 'O=C(O)c1ccccc1']] as const) {
      await run(['draw', smi, '-o', f]);
    }
    const out = join(dir, 'same');
    expect(await run(['convert', a, b, '--to', 'smi', '-d', out, '--force'])).toBe(0);
    expect(existsSync(join(out, 'm.smi')) && existsSync(join(out, 'm (2).smi'))).toBe(true);
  });

  it('describes the inputs it can read when one of them fails', async () => {
    expect(await run(['info', ASPIRIN, 'notachemical', 'missing.mol'])).toBe(1);
  });
});

describe('PNG pictures', () => {
  const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  /** The pixels per meter in a PNG's pHYs chunk (PNG specification, 11.3.5.3), or null. */
  const physPerMeter = (png: Uint8Array) => {
    for (let i = 8; i + 8 <= png.length;) {
      const dv = new DataView(png.buffer, png.byteOffset + i);
      const len = dv.getUint32(0), type = String.fromCharCode(...png.subarray(i + 4, i + 8));
      if (type === 'pHYs') return dv.getUint32(8);
      i += 12 + len;
    }
    return null;
  };
  const size = (png: Uint8Array) => { const dv = new DataView(png.buffer, png.byteOffset); return [dv.getUint32(16), dv.getUint32(20)]; };

  it('draws a PNG at the dpi asked for, and records it', async () => {
    const d = await drawingOfMany([{ text: ASPIRIN }]);
    const at300 = (await writeDrawing(d, 'png')).data as Uint8Array;
    const at150 = (await writeDrawing(d, 'png', { dpi: 150, background: 'white' })).data as Uint8Array;
    expect([...at300.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    // (300 dpi = 11811 pixels per meter: 300 / 0.0254, rounded)
    expect(physPerMeter(at300)).toBe(Math.round(300 / 0.0254));
    const [w3, h3] = size(at300), [w1, h1] = size(at150);
    expect(Math.abs(w3 - 2 * w1)).toBeLessThanOrEqual(2);
    expect(Math.abs(h3 - 2 * h1)).toBeLessThanOrEqual(2);
  });

  it('shows the assistant a picture of what it drew and of a file', async () => {
    const out = join(dir, 'view.cdxml');
    const drawn = await call(20, 'draw_structures', { structures: [ASPIRIN], output: out }) as any;
    const kinds = drawn.result.content.map((c: { type: string }) => c.type);
    expect(kinds).toEqual(['text', 'image']);
    expect(drawn.result.content[1].mimeType).toBe('image/png');
    const seen = await call(21, 'view_drawing', { path: out }) as any;
    const png = Buffer.from(seen.result.content[1].data, 'base64');
    expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    const none = await call(22, 'draw_structures', { structures: [ASPIRIN], output: join(dir, 'view2.cdxml'), preview: false }) as any;
    expect(none.result.content).toHaveLength(1);
    const past = await call(23, 'view_drawing', { path: out, index: 1 }) as any;
    expect(past.result.content[0].text).toMatch(/holds one drawing/);
    const gone = await call(24, 'view_drawing', { path: join(dir, 'nowhere.cdxml') }) as any;
    expect(gone.result.content[0].text).toMatch(/is not there/);
    const bad = await call(25, 'draw_structures', { structures: [ASPIRIN], output: join(dir, 'view3.png'), dpi: 'lots' }) as any;
    expect(bad.result.isError).toBe(true);
  });
});

describe('PNG fonts', () => {
  /** The family each run of a text is drawn in, and its characters (as the SVG names them). */
  const runs = (svg: string) => [...svg.matchAll(/font-family="([^"]*)">([^<]*)</g)].map((m) => [m[1], m[2]]);
  const text = (family: string, t: string, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg"><text x="0" y="10" font-family="'${family}', Arial, Helvetica, sans-serif" font-size="12"${extra}>${t}</text></svg>`;

  it('draws Times and Courier in their free stand-ins, and fonts that come with the app as they are', () => {
    expect(packageOf('Times New Roman')).toBe('tinos');
    expect(packageOf('Courier New')).toBe('cousine');
    expect(packageOf('Helvetica')).toBe('arimo');
    expect(packageOf('Calibri')).toBe('carlito');
    expect(packageOf('Source Serif 4')).toBe('source-serif-4');
    expect(packageOf('../../etc')).toBe('arimo');
    expect(runs(fitFonts(text('Times New Roman', 'yield')).svg)).toEqual([['Chemweave tinos latin', 'yield']]);
  });

  it('takes each character from a font that has it: Greek from the font, arrows and signs from the Noto fonts', () => {
    // (U+03A9 Omega, U+2192 rightwards arrow, U+2265 greater-than or equal to: Unicode 15.1 code charts)
    const f = fitFonts(text('Times New Roman', 'A Ω → ≥ &amp; B'));
    const r = runs(f.svg);
    // (the first is the text's own font; a space goes with the character before it)
    expect(r).toEqual([['Chemweave tinos latin', ''], ['Chemweave tinos latin', 'A '], ['Chemweave tinos greek', '\u03a9 '], ['Chemweave noto-sans-symbols symbols', '\u2192 '], ['Chemweave noto-sans-sc 102', '\u2265 '], ['Chemweave tinos latin', '&amp; B']]);
    expect(f.missing).toEqual([]);
  });

  it('names characters no font here has', () => {
    // (U+2082 subscript two: in none of the bundled fonts' files)
    expect(fitFonts(text('Arial', 'CO₂')).missing).toEqual(['₂']);
  });

  it('loads a font under a name of its own, keeping its style', () => {
    const woff = new Uint8Array(readFileSync('node_modules/@fontsource/tinos/files/tinos-latin-700-italic.woff'));
    const info = fontInfo(renamed(woffToSfnt(woff), 'Chemweave tinos latin'));
    expect(info.family).toBe('Chemweave tinos latin');
    expect(info.weight).toBe(700);
    expect(info.italic).toBe(true);
  });

  it('refuses a background that is not a color', async () => {
    await expect(checkColor('notacolor')).rejects.toThrow(/not a color/);
    await expect(checkColor('#ffffff')).resolves.toBeUndefined();
    expect(await run(['draw', ASPIRIN, '-o', join(dir, 'bg.png'), '--background', 'notacolor'])).toBe(2);
  });
});
