// The command line and MCP server (src/cli) after the outside reviews: names OPSIN does not know,
// 3-D and partly read files, SD records with odd titles and names, salts drawn together, structures
// too long for the engine, pictures in PDF and EMF files, paging through SD files, SMILES with
// extras, empty files, PNG fonts and sizes, and the other small findings of issues #125, #170 to
// #176, #286, #287, #294, #295, #303, #306, #307.
//
// Chemistry values are from outside sources: sodium chloride is [Na+].[Cl-] (PubChem CID 5234),
// ethanol CCO (PubChem CID 702); an alkane of n carbons is CnH(2n+2) (any organic chemistry text),
// so 600 carbons in a chain is C600H1202. Courier New's letters are all 1229/2048 em wide, 0.6 em
// (Microsoft Typography, Courier New font data); Wingdings 0xFC is a check mark, U+2713 (Wikipedia,
// "Wingdings", character table).

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { readDrawings, writeDrawing, writeAll, structures, drawingOfMany, readStructureText, sdRecords, unreadNote, describe as describeDrawing, type Drawing } from '../src/cli/ops';
import { convertFile } from '../src/cli/files';
import { answer } from '../src/cli/mcp';
import { run } from '../src/cli/main';
import { EngineBrokeError } from '../src/cli/engine';
import { fitFonts, cliMeasure } from '../src/cli/png-fonts';
import { recordPicture } from '../src/render/picture';
import { writeCdxml } from '../src/io/cdxml-write';
import { splitSdf } from '../src/io/batch-convert';
import { readPng } from './png-pixels';

// (the first test loads the chemistry engine and the name reader)
vi.setConfig({ testTimeout: 30000 });

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-review-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const call = (id: number, name: string, args: Record<string, unknown>) =>
  answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test') as Promise<any>;
const bytes = (s: string) => new TextEncoder().encode(s);

/** A V2000 molfile with these atoms [x, y, z, symbol] and bonds [from, to, order] (1-based atoms). */
function molfile(title: string, atoms: [number, number, number, string][], bonds: [number, number, number][]): string {
  const f = (v: number) => v.toFixed(4).padStart(10);
  return [title, '  test', '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([x, y, z, s]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(o).padStart(3)}  0`),
    'M  END', ''].join('\n');
}

// (SMILES reading can be made to fail with an error of the test's choosing, for the engine that broke)
const engineFails = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock('../src/cli/engine', async (original) => {
  const real = await original<typeof import('../src/cli/engine')>();
  return { ...real, smilesToMol: (smiles: string) => (engineFails.error ? Promise.reject(engineFails.error) : real.smilesToMol(smiles)) };
});

const METHANOL = (title: string) => molfile(title, [[0, 0, 0, 'C'], [1.4, 0, 0, 'O']], [[1, 2, 1]]);

describe('names OPSIN does not know (#125)', () => {
  it('says what to give instead of a common name, and cleans up OPSIN\'s own message', async () => {
    const r = await call(1, 'structure_info', { structure: 'strychnine' });
    expect(r.result.isError).toBe(true);
    const t: string = r.result.content[0].text;
    expect(t).toContain('"strychnine" is not SMILES');
    expect(t).toContain('the name reader could not read it as a systematic name');
    expect(t).toMatch(/give a SMILES/);
    // (OPSIN's own text pasted in, with its double space and the cut-off "strychn")
    expect(t).not.toMatch(/uninterpretable|strychn\)|\s\s/);
    const other = await call(2, 'structure_info', { structure: '2-(', kind: 'name' });
    expect(other.result.content[0].text).toMatch(/The name reader could not read "2-\(" as a systematic name \(Unmatched opening bracket/);
  });

  it('says so in the tool descriptions, the server\'s instructions and --help', async () => {
    const list = await answer({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, 'test') as any;
    for (const name of ['draw_structures', 'structure_info', 'app_add_structures']) {
      const tool = list.result.tools.find((t: { name: string }) => t.name === name);
      expect(JSON.stringify(tool), name).toMatch(/systematic \(IUPAC\)/);
      expect(JSON.stringify(tool), name).toMatch(/give a SMILES/);
    }
    const init = await answer({ jsonrpc: '2.0', id: 4, method: 'initialize', params: {} }, 'test') as any;
    expect(init.result.instructions).toMatch(/systematic \(IUPAC\) names/);
    const out: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => { out.push(String(c)); return true; });
    try { await run(['--help']); } finally { spy.mockRestore(); }
    expect(out.join('')).toMatch(/systematic \(IUPAC\) names/);
  });

  it('says a missing input file "is not there" in convert_file, as read_drawing does', async () => {
    const gone = join(dir, 'missing.cdxml');
    const r = await call(5, 'convert_file', { input: gone, output: join(dir, 'x.mol') });
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toBe(`${gone} is not there.`);
  });
});

describe('3-D molfiles (#170)', () => {
  // Bromochlorofluoromethane with its four atoms at the corners of a tetrahedron, no wedges: which
  // enantiomer it is lies only in the sign of z (the mirror image has z reversed).
  const tetra = (z: number) => molfile('CHFClBr', [[0, 0, 0, 'C'], [0.9, 0.9, 0.9 * z, 'Br'], [-0.9, -0.9, 0.9 * z, 'Cl'], [0.9, -0.9, -0.9 * z, 'F'], [-0.9, 0.9, -0.9 * z, 'H']], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]]);

  it('keeps the configuration the geometry gives, and the mirror image is the other one', async () => {
    const smiles: string[] = [];
    for (const z of [1, -1]) {
      const { drawings } = await readDrawings('x.mol', bytes(tetra(z)));
      const [s] = await structures(drawings[0]);
      expect(s.smiles).toMatch(/@/);
      smiles.push(s.smiles!);
    }
    // (@ and @@ are the two senses of a center; the same atoms in the same order, opposite)
    expect(smiles[0].replace(/@@?/, '@')).toBe(smiles[1].replace(/@@?/, '@'));
    expect(smiles[0]).not.toBe(smiles[1]);
  });

  it('leaves a flat molfile as it is', async () => {
    const { drawings } = await readDrawings('x.mol', bytes(METHANOL('methanol')));
    // (methanol is CH4O: PubChem CID 887, molecular formula)
    expect((await structures(drawings[0]))[0].formula).toBe('CH4O');
  });
});

describe('what a file left out (#171)', () => {
  it('says how many atoms of a CML molecule had no coordinates', async () => {
    const cml = `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray>
      <atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.5" y2="0"/><atom id="a3" elementType="O"/>
      </atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/></bondArray></molecule></cml>`;
    const { drawings, unread } = await readDrawings('partial.cml', bytes(cml));
    expect(drawings).toHaveLength(1);
    expect(unreadNote('partial.cml', unread)).toMatch(/1 atom with no place in the file \(no coordinates\) was left out/);
    const from = join(dir, 'partial.cml');
    writeFileSync(from, cml);
    const r = await convertFile(from, { format: 'mol', output: join(dir, 'partial.mol'), overwrite: false, used: new Map() });
    expect(r.wrote).toHaveLength(1);
    expect(r.problems.join(' ')).toMatch(/left out/);
  });
});

describe('SD records (#172)', () => {
  it('ends a record at the M  END line, not at those words in its title', async () => {
    const sd = METHANOL('M  END in a title') + '$$$$\n' + METHANOL('second') + '$$$$\n';
    const recs = sdRecords(sd);
    expect(recs.map((r) => r.name)).toEqual(['M  END in a title', 'second']);
    expect(recs[0].molblock).toContain('    0.0000    0.0000    0.0000 C');
    expect(recs[0].molblock.trimEnd().endsWith('M  END')).toBe(true);
    expect(splitSdf(sd)[0].molblock).toBe(recs[0].molblock);
    const { drawings } = await readDrawings('t.sdf', bytes(sd));
    expect(drawings).toHaveLength(2);
    expect(drawings[0].doc.atoms.size).toBe(2);
  });

  it('writes a record name as it is, even with $ in it', async () => {
    const { drawings } = await readDrawings('t.sdf', bytes(METHANOL('a$&b$\'c') + '$$$$\n'));
    const w = await writeDrawing(drawings[0], 'sdf');
    expect(String(w.data).split('\n')[0]).toBe('a$&b$\'c');
  });
});

describe('several structures drawn together (#173)', () => {
  it('keeps each one a record in an SD or SMILES file, a salt\'s ions together', async () => {
    const d = await drawingOfMany([{ text: '[Na+].[Cl-]', kind: 'smiles' }, { text: 'CCO', kind: 'smiles' }]);
    const sd = (await writeDrawing(d, 'sdf')).data as string;
    expect(sd.match(/\$\$\$\$/g)).toHaveLength(2);
    const smi = String((await writeDrawing(d, 'smi')).data).trim().split('\n');
    expect(smi).toHaveLength(2);
    expect(smi[0].split('\t')[0].split('.').sort()).toEqual(['[Cl-]', '[Na+]']);
    expect(smi[1].split('\t')[0]).toBe('CCO');
    // (the one drawing still holds both side by side)
    expect(d.doc.atoms.size).toBe(2 + 3);
  });
});

describe('a structure with too long a run of atoms (#174, #303)', () => {
  const chain = (n: number) => molfile('chain', Array.from({ length: n }, (_, i): [number, number, number, string] => [i * 1.25, (i % 2) * 0.7, 0, 'C']), Array.from({ length: n - 1 }, (_, i): [number, number, number] => [i + 1, i + 2, 1]));

  it('gives its formula and mass, with no SMILES or InChI, instead of failing', async () => {
    const { drawings } = await readDrawings('c.mol', bytes(chain(600)));
    const d = await describeDrawing(drawings[0]);
    const s = d.structures[0];
    expect(s.error).toBeUndefined();
    expect(s.formula).toBe('C600H1202');
    expect(s.smiles).toBeNull();
    expect(s.inchi).toBeNull();
    expect(s.inchiKey).toBeNull();
  });

  it('has no InChI for a structure whose labels are not read as chemistry', async () => {
    const { drawings } = await readDrawings('x.mol', bytes(molfile('unknown', [[0, 0, 0, 'C'], [1.4, 0, 0, 'Xx']], [[1, 2, 1]])));
    const [s] = await structures(drawings[0]);
    expect(s.unreadLabels).toContain('Xx');
    expect(s.inchi).toBeNull();
  });
});

describe('pictures in the drawing, in PDF and EMF files (#175)', () => {
  // a 1 x 1 pixel PNG (the PNG specification's smallest example, one white pixel)
  const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const withPicture = async () => {
    const d = await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]);
    d.doc.bulk(() => { d.doc.addShape({ kind: 'picture', x1: 200, y1: 20, x2: 260, y2: 60, src: PIXEL, px: { w: 1, h: 1 } }); });
    return d;
  };

  it('says they were left out', async () => {
    const d = await withPicture();
    expect((await writeDrawing(d, 'pdf')).notes.join(' ')).toMatch(/1 picture in the drawing was drawn as gray boxes/);
    expect((await writeDrawing(d, 'emf')).notes.join(' ')).toMatch(/1 picture in the drawing was left out of the EMF file/);
    expect((await writeDrawing(await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]), 'pdf')).notes).toEqual([]);
  });
});

describe('paging through an SD file (#176)', () => {
  // the second of three records can't be read (no M  END)
  const sd = METHANOL('first') + '$$$$\n' + 'broken\n  x\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n$$$$\n' + METHANOL('third') + '$$$$\n';
  let file = '';
  beforeAll(() => { file = join(dir, 'paged.sdf'); writeFileSync(file, sd); });

  it('keeps each record\'s place in the file, and reads only the page asked for', async () => {
    const r = await call(10, 'read_drawing', { path: file, offset: 2, limit: 1 });
    const out = JSON.parse(r.result.content[0].text);
    expect(out.total).toBe(3);
    expect(out.drawings.map((d: { index: number; name: string }) => [d.index, d.name])).toEqual([[2, 'third']]);
    expect(out.more).toBeUndefined();
    const first = JSON.parse((await call(11, 'read_drawing', { path: file, limit: 1 })).result.content[0].text);
    expect(first.drawings[0].index).toBe(0);
    expect(first.more).toMatch(/"offset": 1/);
    // (the page that holds the unreadable record lists it)
    const second = JSON.parse((await call(12, 'read_drawing', { path: file, offset: 1, limit: 1 })).result.content[0].text);
    expect(second.drawings).toEqual([]);
    expect(second.unread).toMatch(/record 2/);
    const page = await readDrawings(file, bytes(sd), { offset: 2, limit: 5 });
    expect(page.drawings).toHaveLength(1);
    expect(page.unread.count).toBe(0);
  });

  it('shows the record at an index as the file counts it, and says when it could not be read', async () => {
    const third = await call(13, 'view_drawing', { path: file, index: 2 });
    expect(third.result.isError).toBeUndefined();
    expect(third.result.content[0].text).toBe('third (3 of 3)');
    const broken = await call(14, 'view_drawing', { path: file, index: 1 });
    expect(broken.result.isError).toBe(true);
    expect(broken.result.content[0].text).toMatch(/record 2/);
    const past = await call(15, 'view_drawing', { path: file, index: 3 });
    expect(past.result.content[0].text).toMatch(/holds 3 drawings: "index" goes from 0 to 2/);
  });

  it('refuses an index that is not a whole number instead of showing record 0', async () => {
    for (const index of ['abc', -1, 1.5]) {
      const r = await call(16, 'view_drawing', { path: file, index });
      expect(r.result.isError, String(index)).toBe(true);
      expect(r.result.content[0].text).toMatch(/"index" must be a whole number/);
    }
    // (a number given as text is taken, as dpi is)
    expect((await call(17, 'view_drawing', { path: file, index: '2' })).result.content[0].text).toBe('third (3 of 3)');
  });
});

describe('CXSMILES, empty files and file names (#286)', () => {
  it('reads a CXSMILES with no --smiles, as SMILES', async () => {
    // 2-butanol with a stereocenter marked in an enhanced stereo group (the extras after the space)
    const r = await readStructureText('C[C@H](O)CC |&1:1|');
    expect(r.smiles).toBe('C[C@H](O)CC |&1:1|');
    expect(r.molblock).toContain('V3000');
  });

  it('writes no empty SD or SMILES file for a drawing with no structure', async () => {
    const doc = new Doc();
    doc.bulk(() => { doc.addCaption({ x: 10, y: 20, runs: [{ text: 'only a note' }], justify: 'left' }); });
    const d: Drawing = { name: 'note', doc };
    await expect(writeDrawing(d, 'sdf')).rejects.toThrow(/no structure/);
    await expect(writeDrawing(d, 'smi')).rejects.toThrow(/no structure/);
    await expect(writeAll([d], 'smi')).rejects.toThrow(/no structure/);
    const from = join(dir, 'note.cdxml');
    writeFileSync(from, writeCdxml(doc));
    const r = await convertFile(from, { format: 'smi', outDir: dir, overwrite: false, used: new Map() });
    expect(r.wrote).toEqual([]);
    expect(r.problems.join(' ')).toMatch(/no structure/);
    expect(existsSync(join(dir, 'note.smi'))).toBe(false);
  });

  it('reads info --smiles as SMILES even when a file has that name', async () => {
    const was = process.cwd();
    writeFileSync(join(dir, 'CCO'), 'not a structure file');
    const out: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => { out.push(String(c)); return true; });
    process.chdir(dir);
    try { expect(await run(['info', '--smiles', 'CCO'])).toBe(0); } finally { process.chdir(was); spy.mockRestore(); }
    expect(out.join('')).toContain('Formula: C2H6O');
  });

  it('does not make the dpi of a PNG "too big" because it has decimals', async () => {
    const d = await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]);
    const w = await writeDrawing(d, 'png', { dpi: 300.5 });
    expect(w.notes.join(' ')).not.toMatch(/too big/);
  });
});

describe('PNG fonts (#287, #294, #295, #307)', () => {
  const text = (family: string, t: string) => `<svg xmlns="http://www.w3.org/2000/svg"><text x="0" y="10" font-family="'${family}', Arial, sans-serif" font-size="12">${t}</text></svg>`;

  it('gives resvg a font file once', () => {
    const f = fitFonts(text('Arial', 'yield'));
    expect(f.fonts.length).toBe(new Set(f.fonts).size);
  });

  it('draws Wingdings letters as the signs they show', () => {
    // (0xFC in Wingdings is a check mark, U+2713)
    const f = fitFonts(text('Wingdings', 'ü'));
    expect(f.svg).toContain('\u2713');
    expect(f.svg).not.toContain('ü');
    expect(f.missing).toEqual([]);
  });

  it('fits a very long caption in a script with fallback fonts without the time growing with its square', () => {
    const t0 = performance.now();
    const f = fitFonts(text('Arial', '\u0628'.repeat(150000)));
    expect(f.missing).toEqual([]);
    const j = fitFonts(text('Arial', '\u3053\u3093\u306b\u3061\u306f'.repeat(30000)));
    expect(j.missing).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(4000);
  });

  it('gives the fonts to text inside a picture in the picture (an EMF drawn as SVG)', () => {
    const inner = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text x="0" y="10" font-family="Times New Roman" font-size="9">Et</text></svg>';
    const outer = `<svg xmlns="http://www.w3.org/2000/svg"><image width="40" height="20" href="data:image/svg+xml;base64,${Buffer.from(inner).toString('base64')}"/></svg>`;
    const got = fitFonts(outer).svg;
    const href = /href="data:image\/svg\+xml;base64,([^"]*)"/.exec(got)![1];
    expect(Buffer.from(href, 'base64').toString('utf8')).toContain('Chemweave tinos latin');
  });

  it('makes room for text in a wide font: Courier letters are 0.6 em wide, not Arial\'s', () => {
    const caption = (doc: Doc) => doc.bulk(() => { doc.addCaption({ x: 10, y: 30, runs: [{ text: 'iiiiiiiiii', size: 12, font: 'Courier New' }], justify: 'left' }); });
    const wide = (measure?: typeof cliMeasure) => {
      const doc = new Doc();
      caption(doc);
      const p = recordPicture(doc, 0, undefined, measure)!;
      return p.box.x2 - p.box.x1;
    };
    // (10 letters of 0.6 em at 12 points: 72 points; Arial's i is 0.222 em, 27 points: 455 of 2048 em units in Arial's
    // advance widths, and 222 of 1000 in the Adobe Helvetica metrics Arial matches)
    expect(wide(cliMeasure)).toBeGreaterThan(71);
    expect(wide()).toBeLessThan(40);
  });

  it('measures the text in the fonts it is drawn in for SVG, EMF and PDF files too, not with Arial\'s widths', async () => {
    const doc = new Doc();
    doc.bulk(() => { doc.addCaption({ x: 10, y: 30, runs: [{ text: 'iiiiiiiiii', size: 12, font: 'Courier New' }], justify: 'left' }); });
    const d: Drawing = { name: 'courier', doc };
    // (10 letters of 0.6 em at 12 points are 72 points wide; with Arial's i, 27)
    const svg = (await writeDrawing(d, 'svg')).data as string;
    expect(Number(/width="([\d.]+)pt"/.exec(svg)![1])).toBeGreaterThan(71);
    const pdf = Buffer.from((await writeDrawing(d, 'pdf')).data as Uint8Array).toString('latin1');
    expect(Number(/MediaBox \[0 0 ([\d.]+) /.exec(pdf)![1])).toBeGreaterThan(71);
    // (an EMF header's bounds, from byte 8, are in tenths of a millimeter here: 72 points are 254; Arial's i would give about 100)
    const emf = Buffer.from((await writeDrawing(d, 'emf')).data as Uint8Array);
    expect(emf.readInt32LE(16)).toBeGreaterThan(250);
  });

  it('puts a drawing that is all white on a dark picture for the assistant, not white', async () => {
    const d = await drawingOfMany([{ text: 'CCO', kind: 'smiles' }]);
    d.doc.bulk(() => {
      for (const a of d.doc.atoms.values()) d.doc.updateAtom(a.id, { color: '#ffffff' });
      for (const b of d.doc.bonds.values()) d.doc.updateBond(b.id, { color: '#ffffff' });
    });
    const file = join(dir, 'white.cdxml');
    writeFileSync(file, writeCdxml(d.doc));
    const r = await call(30, 'view_drawing', { path: file });
    const png = readPng(new Uint8Array(Buffer.from(r.result.content[1].data, 'base64')));
    // (the first pixel is the picture's background)
    expect(Array.from(png.data.subarray(0, 3)).every((v) => v < 100)).toBe(true);
    // a drawing in its usual colors stays on white
    const black = join(dir, 'black.cdxml');
    writeFileSync(black, writeCdxml((await drawingOfMany([{ text: 'CCO', kind: 'smiles' }])).doc));
    const b = readPng(new Uint8Array(Buffer.from((await call(31, 'view_drawing', { path: black })).result.content[1].data, 'base64')));
    expect(Array.from(b.data.subarray(0, 3)).every((v) => v > 250)).toBe(true);
  });
});

describe('an engine that broke while reading a SMILES', () => {
  it('says to try again, not that the SMILES is not SMILES and not a name either', async () => {
    try {
      engineFails.error = new EngineBrokeError();
      await expect(readStructureText('CCO')).rejects.toThrow(/chemistry engine broke.*try again/);
      await expect(readStructureText('CCO', 'smiles')).rejects.toThrow(/chemistry engine broke.*try again/);
      // (the engine's trap too, as it comes before it is dropped)
      engineFails.error = new WebAssembly.RuntimeError('unreachable');
      await expect(readStructureText('CCO')).rejects.toThrow(/unreachable/);
      // (any other failure to read it still lets a name be tried)
      engineFails.error = new Error('could not parse');
      await expect(readStructureText('CCO', 'smiles')).rejects.toThrow(/could not be read/);
    } finally { engineFails.error = null; }
    expect((await readStructureText('CCO')).smiles).toBe('CCO');
  });
});

describe('file names with a backslash (#295)', () => {
  it.skipIf(process.platform === 'win32')('keeps a backslash in a file name on Linux and Mac, as the app does', async () => {
    const { drawings } = await readDrawings('/home/jdoe/run\\sample.mol', bytes(METHANOL('')));
    expect(drawings[0].name).toBe('run\\sample');
  });
});

describe('names of substituents (#295)', () => {
  it('draws a point of attachment where a substituent\'s name has one', async () => {
    // (4-methoxyphenyl: OPSIN reads a substituent name as a structure with a * where it attaches)
    // (a substituent group has one free valence, so one point of attachment: IUPAC Recommendations 2013, P-29.2, "phenyl" and
    // the prefixes made from it by substitution)
    const r = await readStructureText('4-methoxyphenyl');
    expect(r.attach.length).toBe(1);
    const d = await drawingOfMany([{ text: '4-methoxyphenyl', kind: 'name' }]);
    const ats = [...d.doc.atoms.values()];
    expect(ats.filter((a) => a.attach === 'Wavy')).toHaveLength(1);
    expect(ats.filter((a) => a.label === '*')).toHaveLength(0);
  });
});

describe('a big ring (#306)', () => {
  it('is laid out without CoordGen, which takes minutes over a ring that size', async () => {
    // (a 40-atom ring: over 60 s with CoordGen, see src/chem/engine-guard.ts)
    const ring = 'C1' + 'C'.repeat(38) + '1';
    const t0 = performance.now();
    const read = await readStructureText(ring, 'smiles');
    expect(read.molblock).toContain('C   0');
    expect(performance.now() - t0).toBeLessThan(15000);
  }, 30000);
});

describe('releasing the npm package (#294)', () => {
  it('copies the .tgz to the out folder only after the built version is checked', () => {
    const src = readFileSync('scripts/package-cli.mjs', 'utf8');
    const check = src.indexOf('if (built !== version) throw');
    const copy = src.indexOf("cpSync(tgz, join(out, `chemweave-${version}.tgz`))");
    expect(check).toBeGreaterThan(0);
    expect(copy).toBeGreaterThan(check);
    expect(src).not.toMatch(/cpSync\(join\(pkg, `chemweave-\$\{version\}\.tgz`\), join\(out/);
  });
});
