// SI Project: what the outside review of these fixes found. Files told apart (a table's under an ID
// alike to another's, a long manuscript name, a folder named for a picture), and values read from tables.
import { deflateSync } from 'node:zlib';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { drPattern } from '../src/si/dr';
import { MemoryFolder } from '../src/si/folder';
import { planNmr, type LiveSiContext } from '../src/si/live-si';
import { addManuscriptFile, manuscriptFiles } from '../src/si/ms-check';
import { rowFields } from '../src/si/ms-parse';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import * as refs from '../src/si/renamed-refs';
import { removeBox, editorData } from '../src/si/scheme-edit';
import { adductIn } from '../src/si/si-import';
import { tableFile } from '../src/si/tables';
import { listTrash } from '../src/si/trash';
import { unpackToMemory } from '../src/si/unpack-memory';
import { openProject } from './review-batch06-helpers';

async function custom() {
  const f = new MemoryFolder('P');
  const p = await SiProject.create(f, 'P');
  const s = await p.addSection('custom', 'Notes');
  return { f, p, s };
}

describe('a table\'s file', () => {
  it('is not another table\'s under the next name, nor one found through a slash in its ID', async () => {
    const { f, p, s } = await custom();
    const put = (id: string, name = id) => p.folder.writeText(`${s.folder}/tables/${name}.json`, JSON.stringify({ id, rows: [[{ text: id }]] }));
    // ("con." is kept as con_.json; "con_" has that name for its own, and "con_~2" the next one)
    await put('con_'); await put('con_~2');
    expect(await tableFile(p.folder, s.folder, 'con_')).toBe(`${s.folder}/tables/con_.json`);
    await put('t~2');
    await p.folder.writeText(`${s.folder}/tables/t.json`, JSON.stringify({ id: 't.', rows: [] }));
    expect(await tableFile(p.folder, s.folder, 't')).not.toBe(`${s.folder}/tables/t~2.json`);
    await put('q');
    expect(await tableFile(p.folder, s.folder, '/q')).not.toMatch(/tables\/\/?q\.json$/);
    await p.writeSectionText(s, '!table{t}\n!table{t~2}');
    await p.deleteTextObject(s, 'table', 't');
    expect(f.files.has(`${s.folder}/tables/t~2.json`)).toBe(true);
  });
});

describe('a figure whose record is damaged', () => {
  it('named for the folder of pictures leaves it; with a doubled slash its picture goes to the Trash', async () => {
    for (const [file, goes] of [['images', false], ['images//a.png', true]] as const) {
      const { f, p, s } = await custom();
      await p.folder.writeText(`${s.folder}/images/a.png`, 'a picture');
      s.data.figures = { 'f-1': { file } };
      await p.saveSection(s);
      await p.writeSectionText(s, '!figure{f-1}');
      await p.deleteTextObject(s, 'figure', 'f-1');
      expect(f.files.has(`${s.folder}/images/a.png`), file).toBe(!goes);
      expect(await listTrash(p), file).toHaveLength(goes ? 1 : 0);
    }
  });
});

describe('a scheme box whose record names scheme.json another way', () => {
  it('leaves the scheme\'s file when it is removed', async () => {
    const { f, p } = await openProject();
    const k = p.schemes[0], box = editorData(k).starting[0];
    delete box.compound;
    box.structure = 'scheme.json. ';
    f.files.set(`${k.folder}/scheme.json. `, strToU8('as Windows finds it'));
    await removeBox(p, k, String(box.id));
    expect(f.files.has(`${k.folder}/scheme.json. `)).toBe(true);
  });
});

describe('two open manuscripts with long names cut to one', () => {
  it('are both kept', async () => {
    const { p } = await openProject();
    const before = (await manuscriptFiles(p)).length, long = 'a'.repeat(300);
    const one = await addManuscriptFile(p, `${long} first.docx`, new Uint8Array([1]), true);
    const two = await addManuscriptFile(p, `${long} second.docx`, new Uint8Array([2]), true);
    expect(two).not.toBe(one);
    expect(await manuscriptFiles(p)).toHaveLength(before + 2);
    expect([...(await p.folder.readBytes(`manuscript/${one}`))!]).toEqual([1]);
  });
});

describe('files renamed as an SI project file is unpacked', () => {
  it('are followed from a scheme\'s box, and from a table with the ID "section"', async () => {
    const zip = {
      'Example/project.json': strToU8('{"title":"Example SI"}'),
      'Example/sections/s-1/compounds/k-1/scheme.json': strToU8(JSON.stringify({ id: 'k-1', editor: { starting: [{ id: 'b-1', structure: 'aux.mol' }] } })),
      'Example/sections/s-1/compounds/k-1/aux.mol': strToU8('mol'),
      'Example/sections/s-1/section.json': strToU8('{"id":"s-1","type":"custom"}'),
      'Example/sections/s-1/tables/section.json': strToU8(JSON.stringify({ id: 'section', rows: [[{ text: '', image: 'images/aux.png' }]] })),
      'Example/sections/s-1/images/aux.png': strToU8('x'),
    };
    const f = unpackToMemory(zipSync(zip), 'Example.chemsi');
    await refs.rewriteRenamedRefs(f, refs.renamedMoves(f.renamed, f.renamedRoot));
    const read = (x: string) => strFromU8(f.files.get(`sections/s-1/${x}`)!);
    expect(read('compounds/k-1/scheme.json')).toContain('"_aux.mol"');
    expect(read('tables/section.json')).toContain('"images/_aux.png"');
  });
});

describe('an NMR report set by an assistant', () => {
  it('with no text does not empty the report its id names', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Synthesis');
    await p.setIdTable(s.id, ['1a']);
    const c = await p.addCompound(s.id, undefined, 'acetanilide'), text = '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).';
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: '', text }, { id: 'r-2', nucleus: '1H', label: '', text: '' }]);
    const ctx = { p, ids: p.idReport() } as LiveSiContext;
    let plan: Awaited<ReturnType<typeof planNmr>> | null = null;
    try { plan = planNmr(ctx, { compound: '1a', id: 'r-1', nucleus: '1H', text: '', replace: true }); } catch { /* (refused) */ }
    await plan?.write?.();
    expect((valuesOf(c).nmr as Json[])[0].text).toBe(text);
  });
});

describe('values read from a manuscript or an SI', () => {
  it('an ee after a colon with an er beside it, a dr with mixed spaces, and a dash after an ion of charge 2', () => {
    expect(rowFields({ 'ee (er)': 'ee:76 (97:3)' })).toMatchObject({ ee: '76', er: '97:3' });
    for (const dr of ['90 : 5:5', '90 :5 :5', '90:5 : 5']) expect(new RegExp(`^${drPattern(String.raw`\d+`, true)}$`).test(dr), dr).toBe(true);
    // (in a sentence, a number after another space and colon is not its third part)
    expect(new RegExp(drPattern(String.raw`\d+`)).exec('10:1 : 5 examples')![0]).toBe('10:1');
    expect(adductIn('[M+2H] - found')).toBe('[M+2H]2+');
    expect(adductIn('[M+H] - found')).toBe('[M+H]+');
  });
});

describe('the content box of a picture', () => {
  it('is each PNG\'s own when they differ only in the middle and end alike', async () => {
    // (PNG, W3C Recommendation, 5.3: each part is its length, type, data and checksum)
    const crc = (b: Uint8Array): number => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
    const part = (type: string, data: Uint8Array): Buffer => {
      const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), n = Buffer.alloc(4), sum = Buffer.alloc(4);
      n.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body));
      return Buffer.concat([n, body, sum]);
    };
    const png = (at: number): string => {
      const px = Buffer.alloc(40_001 * 1); px[at] = 1;
      const head = Buffer.alloc(13); head.writeUInt32BE(40_000, 0); head.writeUInt32BE(1, 4); head[8] = 8;
      return `data:image/png;base64,${Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(px, { level: 0 })), part('tEXt', Buffer.alloc(200, 65)), part('IEND', Buffer.alloc(0))]).toString('base64')}`;
    };
    const { pictureKeyForTests: key } = await import('../src/render/pdf-page');
    const keys = Array.from({ length: 30 }, (_, i) => key(png(100 + i * 7)));
    expect(new Set(keys).size).toBe(30);
    expect(Math.max(...keys.map((k) => k.length))).toBeLessThan(200);
    expect(key(png(100))).toBe(keys[0]);
    // (cut off, or not a PNG inside: its own key)
    expect(key('data:image/png;base64,0000AAAA')).toBe('data:image/png;base64,0000AAAA');
  });
});
