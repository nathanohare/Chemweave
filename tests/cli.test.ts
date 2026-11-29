// The command line and MCP server (src/cli): reading SMILES and names, drawing, converting
// between formats, describing structures, and the MCP messages an AI assistant sends.
//
// Reference values are PubChem's (https://pubchem.ncbi.nlm.nih.gov, computed properties, read
// 2026-11-29): aspirin CID 2244, C9H8O4, MW 180.16, monoisotopic mass 180.04225873, InChIKey
// BSYNRYMUTXBXSQ-UHFFFAOYSA-N; ethyl acetate CID 8857, C4H8O2, MW 88.11, InChIKey
// XEKOWRVHYACXOJ-UHFFFAOYSA-N; benzoic acid CID 243, C7H6O2, MW 122.12, InChIKey
// WPYMKLBDIGXBTP-UHFFFAOYSA-N.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drawingOfMany, readDrawings, writeDrawing, structures, formatOfName, smilesLines, readStructureText } from '../src/cli/ops';
import { answer } from '../src/cli/mcp';
import { run } from '../src/cli/main';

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
    await expect(drawingOfMany([{ text: 'notachemical' }])).rejects.toThrow(/could not be read/);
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
    expect(formatOfName('x.png')).toBeNull();
  });
});

describe('command line', () => {
  it('draws, converts and keeps files that exist unless forced', async () => {
    const cdxml = join(dir, 'aspirin.cdxml');
    expect(await run(['draw', ASPIRIN, '-o', cdxml])).toBe(0);
    expect(readFileSync(cdxml, 'utf8')).toContain('<CDXML');
    expect(await run(['convert', cdxml, '--to', 'mol'])).toBe(0);
    expect(existsSync(join(dir, 'aspirin.mol'))).toBe(true);
    expect(await run(['convert', cdxml, '--to', 'mol'])).toBe(2);
    expect(await run(['convert', cdxml, '--to', 'mol', '--force'])).toBe(0);
    expect(await run(['convert', cdxml, '--to', 'png'])).toBe(2);
    expect(await run(['nonsense'])).toBe(2);
  });

  it('writes each record of an SD file to its own file in a folder', async () => {
    const sdf = join(dir, 'two.sdf');
    const d = await drawingOfMany([{ text: ASPIRIN }, { text: 'O=C(O)c1ccccc1' }]);
    writeFileSync(sdf, (await writeDrawing(d, 'sdf')).data);
    const out = join(dir, 'each');
    expect(await run(['convert', sdf, '--to', 'cdxml', '-d', out])).toBe(0);
    expect(existsSync(join(out, 'Structure 1.cdxml')) && existsSync(join(out, 'Structure 2.cdxml'))).toBe(true);
    // (one cdxml file can't hold the records as separate drawings, so -o is refused)
    expect(await run(['convert', sdf, '-o', join(dir, 'one.cdxml')])).toBe(2);
  });
});

describe('MCP server', () => {
  const call = (id: number, name: string, args: Record<string, unknown>) => answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test');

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
    expect(names).toEqual(expect.arrayContaining(['read_drawing', 'convert_file', 'draw_structures', 'structure_info', 'list_formats']));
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
    const [d] = JSON.parse(read.result.content[0].text);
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
});
