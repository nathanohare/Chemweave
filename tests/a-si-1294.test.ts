// @vitest-environment jsdom
//
// SI Project fixes: what follows a file renamed as a project file is unpacked, table files under a
// device's name, compound letters past z, roman numerals past 3999, and the readers of mass spectra
// and diastereomer ratios. Every project here is made up in the test (or is the hand-written
// fixture, tests/fixtures/si-example). Device names: Microsoft, "Naming Files, Paths, and
// Namespaces", https://learn.microsoft.com/windows/win32/fileio/naming-a-file.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { unpackToMemory } from '../src/si/unpack-memory';
import { MemoryFolder } from '../src/si/folder';
import * as refs from '../src/si/renamed-refs';
import { newIds, startText } from '../src/chem/compound-numbers';
import { COMPOUND, newDocument, type DocText } from '../src/document/document';
import { compileSi } from '../src/si/compile-doc';
import { nextLetter, type SiView } from '../src/si/manuscript';
import { sameDr } from '../src/si/ms-check';
import { parseValues, rowFields } from '../src/si/ms-parse';
import { parseDr, parseHrms } from '../src/si/si-import';
import { openProject } from './review-batch06-helpers';

const CMPD = 'sections/s-1/compounds/c-1/compound.json';
const IN_C = 'sections/s-1/compounds/c-1';

/** An SI project of these files (JSON values written out), unpacked as it is opened, with its files' names for each other followed. */
async function opened(files: Record<string, unknown>): Promise<MemoryFolder> {
  const zip: Record<string, Uint8Array> = { 'Example/project.json': strToU8('{"title":"Example SI"}') };
  for (const [k, v] of Object.entries(files)) zip[`Example/${k}`] = strToU8(typeof v === 'string' ? v : JSON.stringify(v));
  const folder = unpackToMemory(zipSync(zip), 'Example.chemsi');
  await refs.rewriteRenamedRefs(folder, refs.renamedMoves(folder.renamed, folder.renamedRoot));
  return folder;
}
const text = (f: MemoryFolder, p: string): string => strFromU8(f.files.get(p)!);
const json = (f: MemoryFolder, p: string): unknown => JSON.parse(text(f, p));

describe('files renamed as an SI project file is unpacked', () => {
  it('follows a spectrum kept under a compound\'s values, in its spectra folder', async () => {
    const f = await opened({
      [CMPD]: { id: 'c-1', values: { spectra: [{ type: '1H', file: 'aux.pdf' }] } },
      [`${IN_C}/spectra/aux.pdf`]: '%PDF',
    });
    expect(json(f, CMPD)).toEqual({ id: 'c-1', values: { spectra: [{ type: '1H', file: '_aux.pdf' }] } });
  });

  it('leaves a caption or note that only reads like the renamed file', async () => {
    const f = await opened({
      [CMPD]: { id: 'c-1', values: { spectra: [{ type: '1H', file: 'aux.pdf', caption: 'aux.pdf' }], notes: 'aux.pdf' } },
      [`${IN_C}/spectra/aux.pdf`]: '%PDF',
      [`${IN_C}/files/aux.pdf`]: '%PDF',
    });
    expect(json(f, CMPD)).toEqual({ id: 'c-1', values: { spectra: [{ type: '1H', file: '_aux.pdf', caption: 'aux.pdf' }], notes: 'aux.pdf' } });
  });

  it('leaves a table cell\'s words that are the same as its picture\'s old path', async () => {
    const f = await opened({
      'sections/s-1/section.json': { id: 's-1', type: 'custom' },
      'sections/s-1/tables/t-1.json': { id: 't-1', rows: [[{ text: 'images/aux.png', image: 'images/aux.png' }, 'images/aux.png']] },
      'sections/s-1/images/aux.png': 'x',
    });
    expect(json(f, 'sections/s-1/tables/t-1.json')).toEqual({ id: 't-1', rows: [[{ text: 'images/aux.png', image: 'images/_aux.png' }, 'images/aux.png']] });
  });

  it('follows a name of one letter and a colon, and one with no extension', async () => {
    const f = await opened({
      [CMPD]: { id: 'c-1', values: { spectra: [{ file: 'a:1H.pdf' }], files: [{ file: 'NUL' }] } },
      [`${IN_C}/spectra/a:1H.pdf`]: '%PDF',
      [`${IN_C}/files/NUL`]: 'x',
    });
    const at = (dir: string): string => [...f.files.keys()].find((k) => k.startsWith(`${IN_C}/${dir}/`))!.slice(IN_C.length + dir.length + 2);
    expect(at('spectra')).not.toBe('a:1H.pdf');
    expect(at('files')).not.toBe('NUL');
    expect(json(f, CMPD)).toEqual({ id: 'c-1', values: { spectra: [{ file: at('spectra') }], files: [{ file: at('files') }] } });
  });

  it('follows a name typed in other letter case, as Windows finds it', async () => {
    const f = await opened({
      [CMPD]: { id: 'c-1', values: { hrms: null }, hrms: { reports: [{ file: 'PRN.txt' }] } },
      [`${IN_C}/hrms/prn.txt`]: 'x',
    });
    expect((json(f, CMPD) as { hrms: unknown }).hrms).toEqual({ reports: [{ file: '_prn.txt' }] });
  });

  it('follows a picture written with a backslash or two slashes', async () => {
    const f = await opened({
      'sections/s-1/section.json': { id: 's-1', type: 'custom', figures: { 'f-1': { file: 'images\\aux.png' }, 'f-2': { file: 'images//aux.png' } } },
      'sections/s-1/images/aux.png': 'x',
    });
    expect((json(f, 'sections/s-1/section.json') as { figures: unknown }).figures).toEqual({ 'f-1': { file: 'images/_aux.png' }, 'f-2': { file: 'images/_aux.png' } });
  });

  it('never changes a JSON file the person attached', async () => {
    const mine = '{"file":"aux.pdf","path":"spectra/aux.pdf"}';
    const f = await opened({
      [CMPD]: { id: 'c-1' },
      [`${IN_C}/files/data.json`]: mine,
      [`${IN_C}/files/aux.pdf`]: '%PDF',
    });
    expect(f.files.has(`${IN_C}/files/_aux.pdf`)).toBe(true);
    expect(text(f, `${IN_C}/files/data.json`)).toBe(mine);
  });

  it('follows a picture placed in a Custom section\'s text', async () => {
    const f = await opened({
      'sections/s-1/section.json': { id: 's-1', type: 'custom' },
      'sections/s-1/content.txt': 'See images/aux.png.\n!align{center} !image{images/aux.png} A picture\n!image{images/b.png} Another',
      'sections/s-1/images/aux.png': 'x',
      'sections/s-1/images/b.png': 'x',
    });
    expect(text(f, 'sections/s-1/content.txt')).toBe('See images/aux.png.\n!align{center} !image{images/_aux.png} A picture\n!image{images/b.png} Another');
  });

  it('leaves a name that still finds a file in its own folder, though one at the top was renamed', async () => {
    const f = await opened({
      'sections/s-1/section.json': { id: 's-1', type: 'custom', other: { file: 'images/a.png' } },
      'images/A.png': 'top',
      'images/a.png': 'top, too',
      'sections/s-1/images/a.png': 'own',
    });
    // (one of the two at the top was given another name; the section's own is still there by its own)
    expect(f.renamed.length).toBe(1);
    expect(json(f, 'sections/s-1/section.json')).toEqual({ id: 's-1', type: 'custom', other: { file: 'images/a.png' } });
  });

  it('follows the names in a file whose numbers are NaN, as an older program wrote it', async () => {
    const f = await opened({
      [CMPD]: '{"id": "c-1", "mw": NaN, "files": [{"file": "aux.pdf"}]}',
      [`${IN_C}/files/aux.pdf`]: '%PDF',
    });
    expect(text(f, CMPD)).toBe('{"id": "c-1", "mw": NaN, "files": [{"file": "_aux.pdf"}]}');
  });

  it('is done for a recovered copy too, whose files still name the old ones', async () => {
    const f = new MemoryFolder('Example');
    f.files.set('project.json', strToU8('{}'));
    f.files.set(CMPD, strToU8('{"id":"c-1","files":[{"file":"aux.pdf"}]}'));
    f.files.set(`${IN_C}/files/_aux.pdf`, strToU8('%PDF'));
    const notes = [`Example/${IN_C}/files/aux.pdf → Example/${IN_C}/files/_aux.pdf`];
    const root = await refs.recoveredRenamedRoot(f, notes);
    expect(root).toBe('Example');
    await refs.rewriteRenamedRefs(f, refs.renamedMoves(notes, root));
    expect(json(f, CMPD)).toEqual({ id: 'c-1', files: [{ file: '_aux.pdf' }] });
    // (done again, nothing changes; notes from the project folder itself have no root)
    expect(await refs.rewriteRenamedRefs(f, refs.renamedMoves(notes, root))).toEqual([]);
    expect(await refs.recoveredRenamedRoot(f, [`${IN_C}/files/aux.pdf → ${IN_C}/files/_aux.pdf`])).toBe('');
    // (a name that holds an arrow of its own)
    expect(await refs.recoveredRenamedRoot(new MemoryFolder('Example'), ['P/a → b/x.pdf → P/a → b/_x.pdf'])).toBe('P');
  });
});

describe('files renamed as an SI project file is unpacked: which files are changed', () => {
  it('follows the files the program itself lists in a compound: a spectrum, an HRMS report and a private file', async () => {
    // (listed by the project's own commands, so in the layout it saves; the folder is then packed with
    // names Windows can't use, as another system or an earlier version could have made them)
    const { f, p } = await openProject();
    const c = p.compounds[0];
    const bytes = strToU8('%PDF-1.4');
    await p.addPrivateFile(c, 'one.pdf', bytes);
    await p.addHrmsReport(c, 'two.pdf', bytes);
    await p.addAttachment(c, 'spectra', 'three.pdf', bytes).then(async (name) => {
      (c.data.values as Record<string, unknown>).spectra = [{ type: '1H', file: name }];
      await p.saveCompound(c);
    });
    const device: Record<string, string> = { 'one.pdf': 'aux.pdf', 'two.pdf': 'prn.pdf', 'three.pdf': 'nul.pdf' };
    const zip: Record<string, Uint8Array> = {};
    for (const [k, v] of f.files) {
      const to = k.replace(/(one|two|three)\.pdf$/, (n) => device[n]);
      zip[`Example/${to}`] = k.endsWith('compound.json') ? strToU8(strFromU8(v).replace(/"(one|two|three)\.pdf"/g, (n) => JSON.stringify(device[JSON.parse(n) as string]))) : v;
    }
    const g = unpackToMemory(zipSync(zip), 'Example.chemsi');
    expect(g.renamed.length).toBe(3);
    await refs.rewriteRenamedRefs(g, refs.renamedMoves(g.renamed, g.renamedRoot));
    const values = (json(g, `${c.folder}/compound.json`) as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({ private_files: [{ file: '_aux.pdf' }], hrms: { reports: [{ file: '_prn.pdf' }] }, spectra: [{ file: '_nul.pdf' }] });
    for (const at of ['private/_aux.pdf', 'hrms/_prn.pdf', 'spectra/_nul.pdf']) expect(g.files.has(`${c.folder}/${at}`), at).toBe(true);
  });

  it('follows the cell pictures of a table in the Trash', async () => {
    const table = { id: 't-1', rows: [[{ text: 'images/aux.png', image: 'images/aux.png' }]] };
    for (const [name, home] of [['in the project', 'sections/s-1_a'], ['in the Trash too', 'trash/e2/s-1_a']]) {
      const f = await opened({
        [`${home}/section.json`]: { id: 's-1', type: 'text' },
        [`${home}/images/aux.png`]: 'x',
        'trash/e1/entry.json': { kind: 'table', name: 'Table', item: 't-1.json', owner: 's-1', object_id: 't-1' },
        'trash/e1/t-1.json': table,
        'trash/e3/entry.json': { kind: 'compound_file', item: 'mine.json' },
        'trash/e3/mine.json': table,
      });
      expect(json(f, 'trash/e1/t-1.json'), name).toEqual({ id: 't-1', rows: [[{ text: 'images/aux.png', image: 'images/_aux.png' }]] });
      expect(json(f, 'trash/e3/mine.json'), name).toEqual(table);
    }
  });

  it('never changes a person\'s own file at the top of the project, in a folder of their own, or named as a text elsewhere', async () => {
    const mine = '{"file":"images/aux.png"}';
    const f = await opened({
      'mine.json': mine, 'raw/data.json': mine, 'images/aux.png': 'x',
      'references.json': { items: [{ path: 'images/aux.png' }] },
      'sections/s-1/section.json': { id: 's-1', type: 'data' },
      'sections/s-1/content.txt': '!image{images/aux.png}',
      'sections/s-1/images/aux.png': 'x',
    });
    expect(text(f, 'mine.json')).toBe(mine);
    expect(text(f, 'raw/data.json')).toBe(mine);
    expect(text(f, 'sections/s-1/content.txt')).toBe('!image{images/aux.png}');
    expect(json(f, 'references.json')).toEqual({ items: [{ path: 'images/_aux.png' }] });
  });

  it('never takes a word in the list of a compound\'s fields for a file', async () => {
    const data = { id: 'c-1', fields: [{ key: 'files', file: 'aux.pdf' }], removed_fields: [{ key: 'files', file: 'aux.pdf' }] };
    const f = await opened({ [CMPD]: data, [`${IN_C}/files/aux.pdf`]: '%PDF' });
    expect(json(f, CMPD)).toEqual(data);
  });

  it('never takes the project\'s own folder for the one a recovered copy came from', async () => {
    for (const own of ['sections', 'front', 'manuscript', 'trash']) {
      expect(await refs.recoveredRenamedRoot(new MemoryFolder('Example'), [`${own}/x/aux.pdf → ${own}/x/_aux.pdf`]), own).toBe('');
    }
    const f = new MemoryFolder('Example');
    f.files.set('sections/x/_aux.pdf', strToU8('x'));
    expect(await refs.recoveredRenamedRoot(f, ['sections/sections/x/aux.pdf → sections/sections/x/_aux.pdf'])).toBe('sections');
  });
});

describe('SI Project: tables whose ids give one file name', () => {
  const SECTION = 's-c1aa3466';
  const one = (t: string): Record<string, unknown> => ({ rows: [[t]] });

  it('each keeps its own file, whichever is made or read first', async () => {
    for (const ids of [['t', 't.', '.t'], ['.t', 't', 't.'], ['con', 'con_'], ['con_', 'con'], ['a:b', 'a_b', 'a?b']]) {
      const { f, p } = await openProject();
      const s = p.sections.find((x) => x.folder.includes(SECTION))!;
      for (const id of ids) expect(await p.readTable(s, id), id).toBeNull();
      for (const id of ids) { if (id === ids[1]) await p.addTextTable(s, { id, ...one(id) }); else await p.writeTable(s, { id, ...one(id) }); }
      for (const id of ids) expect(await p.readTable(s, id), id).toMatchObject({ id, ...one(id) });
      for (const id of ids) await p.writeTable(s, { id, ...one(`${id} again`) });
      for (const id of ids) expect(await p.readTable(s, id), id).toMatchObject({ id, ...one(`${id} again`) });
      expect([...f.files.keys()].filter((k) => k.startsWith(`${s.folder}/tables/`) && ids.includes((json(f, k) as { id: string }).id)).length).toBe(ids.length);
    }
  });

  it('a table copied by hand, with the first one\'s id still in it, is read under its own', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes(SECTION))!;
    f.files.set(`${s.folder}/tables/t-9.json`, strToU8(JSON.stringify({ id: 't-8', ...one('copy') })));
    expect(await p.readTable(s, 't-9')).toMatchObject(one('copy'));
  });

  it('each is still found in its own file once one before it is gone', async () => {
    for (const ids of [['t.', 't', '.t'], ['con_', 'con'], ['a_b', 'a:b', 'a?b']]) {
      for (const gone of ids) {
        const { f, p } = await openProject();
        const s = p.sections.find((x) => x.folder.includes(SECTION))!;
        for (const id of ids) await p.writeTable(s, { id, ...one(id) });
        const files = (): string[] => [...f.files.keys()].filter((k) => k.startsWith(`${s.folder}/tables/`) && ids.includes((json(f, k) as { id: string }).id));
        expect(files().length).toBe(ids.length);
        f.files.delete(files().find((k) => (json(f, k) as { id: string }).id === gone)!);
        expect(await p.readTable(s, gone), `${gone} of ${ids.join(' ')}`).toBeNull();
        for (const id of ids) {
          if (id === gone) continue;
          expect(await p.readTable(s, id), `${id} without ${gone}`).toMatchObject({ id, ...one(id) });
          // (saved again, it stays in that file: never one more beside it)
          await p.writeTable(s, { id, ...one(`${id} again`) });
        }
        expect(files().length).toBe(ids.length - 1);
        await p.writeTable(s, { id: gone, ...one('back') });
        for (const id of ids) expect(await p.readTable(s, id), id).toMatchObject({ id, ...one(id === gone ? 'back' : `${id} again`) });
      }
    }
  });

  it('is found past a damaged one of the same name', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes(SECTION))!;
    for (const id of ['con_', 'con']) await p.writeTable(s, { id, ...one(id) });
    f.files.set(`${s.folder}/tables/con_.json`, strToU8('{"id":"con_", '));
    expect(await p.readTable(s, 'con')).toMatchObject(one('con'));
    expect(await p.readTable(s, 'con_')).toBeNull();
  });

  it('a damaged file is never passed over for a new one', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes(SECTION))!;
    f.files.set(`${s.folder}/tables/con_.json`, strToU8('{"id":"con", '));
    expect(await p.readTable(s, 'con')).toBeNull();
    await p.writeTable(s, { id: 'con', ...one('new') }).catch(() => {});
    expect(f.files.has(`${s.folder}/tables/con_~2.json`)).toBe(false);
  });

  it('a missing one is named by the file it would be in', async () => {
    const { p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes(SECTION))!;
    await p.writeSectionText(s, '!table{con}');
    const { notes } = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) });
    expect(notes.find((n) => n.includes('table could not be found'))).toContain('(tables/con_.json)');
  });
});

describe('SI Project: a table whose id is a device\'s name', () => {
  it('is read, printed and checked from the file it is kept in', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes('s-c1aa3466'))!;
    await p.writeTable(s, { id: 'con', rows: [['one']] });
    expect(f.files.has(`${s.folder}/tables/con.json`)).toBe(false);
    expect(await p.readTable(s, 'con')).toMatchObject({ rows: [['one']] });
    await p.writeSectionText(s, '!table{con}');
    const { doc } = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) });
    expect(Object.values(doc.objects).some((o) => JSON.stringify(o).includes('"one"'))).toBe(true);
    // (one an earlier version made under the id itself is still that table's)
    f.files.set(`${s.folder}/tables/aux.json`, strToU8('{"id":"aux","rows":[["old"]]}'));
    expect(await p.readTable(s, 'aux')).toMatchObject({ rows: [['old']] });
  });
});

describe('SI Project: a text that could not be read', () => {
  it('a section\'s is not written over by a later save', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes('s-c1aa3466'))!;
    const read = f.readText.bind(f);
    f.readText = async (path: string) => { if (path === `${s.folder}/content.txt`) throw new Error('locked'); return read(path); };
    const before = strFromU8(f.files.get(`${s.folder}/content.txt`)!);
    await expect(p.readSectionText(s)).rejects.toThrow('locked');
    await expect(p.writeSectionText(s, 'typed over')).rejects.toThrow(/cannot be read/);
    expect(strFromU8(f.files.get(`${s.folder}/content.txt`)!)).toBe(before);
    f.readText = read;
    await p.readSectionText(s);
    await p.writeSectionText(s, 'typed');
    expect(await p.readSectionText(s)).toBe('typed');
  });

  it('a general procedure\'s is not written over by a later save', async () => {
    const { f, p } = await openProject();
    const s = p.sections.find((x) => x.folder.includes('s-972b3c47'))!;
    const gp = 'gp-cb78be13';
    const file = [...f.files.keys()].find((k) => k.startsWith(`${s.folder}/`) && k.endsWith(`/gp-cb78be13.txt`))!;
    const before = strFromU8(f.files.get(file)!);
    const read = f.readText.bind(f);
    f.readText = async (path: string) => { if (path === file) throw new Error('locked'); return read(path); };
    await expect(p.readGpText(s, gp)).rejects.toThrow('locked');
    await expect(p.writeGpText(gp, 'typed over')).rejects.toThrow(/cannot be read/);
    expect(strFromU8(f.files.get(file)!)).toBe(before);
    f.readText = read;
    await p.readGpText(s, gp);
    await p.writeGpText(gp, 'typed');
    expect(await p.readGpText(s, gp)).toBe('typed');
  });
});

describe('compound numbers past the last letter and numeral', () => {
  it('gives a compound number a free letter after aa', () => {
    const si = Object.fromEntries([...Array.from({ length: 26 }, (_, i) => String.fromCharCode(97 + i)), 'aa', 'ab'].map((l) => [l, `c-${l}`]));
    const t = { ...newDocument(), objects: { 1: { kind: 'seq', name: COMPOUND, si } } } as unknown as DocText;
    expect(nextLetter(t, 1, { title: 'SI', targets: [], pages: new Map(), data: new Map() } as unknown as SiView)).toBe('ac');
  });

  it('offers roman numerals from i again past 3999, the last one', () => {
    expect(startText('roman', 4000)).toBe('i');
    expect(startText('ROMAN', 4000)).toBe('I');
    expect(startText('roman', 4)).toBe('iv');
    expect(startText('letters', 7)).toBe('7');
  });

  it('Add ID Label stops at 3999 in roman numerals, never writing 4000', () => {
    expect(newIds('ROMAN', 3999, 1, new Set())).toEqual(['MMMCMXCIX']);
    expect(newIds('ROMAN', 3999, 2, new Set())).toBeNull();
    expect(newIds('numbers', 2, 2, new Set(['3']))).toEqual(['2', '4']);
  });
});

// Written in the form the ACS Style Guide's "calcd for ... found ..." line has; phenacetin, C10H13NO2.
describe('Import SI: a dash after an ion or a formula', () => {
  it('is not read as the charge of the formula when it stands apart', () => {
    const formula = (line: string): string => parseHrms(`HRMS (ESI) m/z calcd for ${line}`)[2];
    expect(formula('C10H12NO2 − found 178.0861')).toBe('C10H12NO2');
    expect(formula('C10H12NO2− 178.0874, found 178.0861')).toBe('C10H12NO2−');
    expect(formula('C10H14NO2 + 180.1019, found 180.1015')).toBe('C10H14NO2+');
  });

  it('is still the charge with a radical\'s dot, before a colon, or before the number with no ion that says otherwise', () => {
    const formula = (line: string, ion = ''): string => parseHrms(`HRMS (ESI) m/z: ${ion}calcd for ${line}`)[2].replace('-', '−');
    for (const dash of ['−', '-']) {
      for (const [ion, f] of [['C6F6', 'C6F6'], ['[C6F6]', 'C6F6'], ['(C6F6)', 'C6F6']]) {
        for (const tail of [` •${dash} 185.9903`, ` ${dash}• 185.9903`, `•${dash} 185.9903`, ` •${dash} found 185.9901`, ` ${dash}: 185.9903`, ` ${dash} : 185.9903`, ` ${dash} 185.9903`, ` ${dash}, found 185.9901`]) {
          expect(formula(ion + tail), ion + tail).toBe(`${f}−`);
        }
        for (const word of ['found', 'requires', 'm/z']) expect(formula(`${ion} ${dash} ${word} 185.9901`), word).toBe(f);
      }
      expect(formula(`C10H10NO2 ${dash} 176.0717`, '[M−H]− ')).toBe('C10H10NO2−');
      expect(formula(`C10H14NO2 ${dash} 180.1019`, '[M+H]+ ')).toBe('C10H14NO2');
    }
  });

  it('is not read as a charge before a bracket, a comma or a number either, where the ion is a cation', () => {
    // (an ion whose charge is not printed says nothing about the formula's)
    expect(parseHrms('HRMS (ESI) m/z: [M+Na−2H] calcd for C10H12NO2 − (200.0688)')[2]).toMatch(/[-−]$/);
    for (const dash of ['−', '-']) for (const after of [' (180.1019)', ' 180.1019', ', found 1.0', ' [180.1019]', ': 180.1019']) {
      expect(parseHrms(`HRMS (ESI) m/z: [M+H] ${dash}${after}`)[0].adduct, after).toBe('[M+H]+');
      expect(parseHrms(`HRMS (ESI) m/z: [M+H]+ calcd for C10H14NO2 ${dash}${after}`)[2], after).toBe('C10H14NO2');
      expect(parseHrms(`HRMS (ESI) m/z: [M−H] ${dash}${after}`)[0].adduct, after).toBe('[M−H]−');
      expect(parseHrms(`HRMS (ESI) m/z: [M] ${dash}${after}`)[0].adduct, after).toBe('[M]−');
      expect(parseHrms(`HRMS (ESI) m/z: [M−CH3] ${dash}${after}`)[0].adduct, after).toBe('[M−CH3]−');
      expect(String(parseHrms(`HRMS (ESI) m/z: [M−H]− calcd for C10H12NO2 ${dash}${after}`)[2]).replace('-', '−'), after).toBe('C10H12NO2−');
    }
  });

  it('is not read as a second charge of the ion', () => {
    const adduct = (s: string): unknown => parseHrms(s)[0].adduct;
    expect(adduct('HRMS (ESI) m/z: [M+H]+– found 180.1019')).toBe('[M+H]+');
    expect(adduct('HRMS (ESI) m/z: [M+H]+ found 180.1019')).toBe('[M+H]+');
    // (as an ion written with no charge at all has always been read)
    expect(adduct('HRMS (ESI) m/z: [M+H] found 180.1019')).toBe('[M+H]+');
    expect(adduct('HRMS (ESI) m/z: [M+H] − found 180.1019')).toBe('[M+H]+');
    expect(adduct('HRMS (ESI) m/z: [M−Br] −: 180.1019')).toBe('[M−Br]−');
    expect(adduct('HRMS (ESI) m/z: [M] •− found 180.1019')).toBe('[M]•−');
    expect(adduct('HRMS (ESI) m/z: [M−Br] •− found 180.1019')).toBe('[M−Br]•−');
    expect(adduct('HRMS (ESI) m/z: [M−H]−− found 178.0861')).toBe('[M−H]−');
    expect(adduct('HRMS (ESI) m/z: [M−H]− found 178.0861')).toBe('[M−H]−');
    expect(adduct('HRMS (ESI) m/z: [M]−− found 88.5')).toBe('[M]−−');
    expect(adduct('HRMS (ESI) m/z: [M−2Na]−− found 88.5')).toBe('[M−2Na]−−');
    expect(adduct('HRMS (ESI) m/z: [M−2H]−− found 88.5')).toBe('[M−2H]−−');
  });
});

describe('Manuscript Check: a dr of three diastereomers', () => {
  it('agrees only with the same three parts', () => {
    expect(sameDr('90:10:5', '18:2')).toBe(false);
    expect(sameDr('90:10:5', '90:10')).toBe(false);
    expect(sameDr('90:10:5', '18:2:1')).toBe(true);
    expect(sameDr('90:10', '18:2')).toBe(true);
  });

  it('agrees written another way, at the precision printed, and never with a zero part', () => {
    for (const [a, b] of [['33:33:34', '1:1:1'], ['83:9:8', '10:1:1'], ['10:1:1', '10:1.1:0.9'], ['90:5:5', '18:1:1'], ['0:0:1', '0:0:1'], ['90 : 5 : 5', '90:5:5'], ['90 :5:5', '90:5:5'], ['90:5 :5', '90:5:5'], ['>20: 1 :1', '>20:1:1'], ['90:5:5a', '90:5:5']]) {
      expect(sameDr(a, b), `${a} ${b}`).toBe(true);
      expect(sameDr(b, a), `${b} ${a}`).toBe(true);
    }
    for (const [a, b] of [['90:5:5', '91:5:4'], ['90:10:5', '10:1:1'], ['90:5:5', '5:90:5'], ['0:0:1', '0:0:2'], ['>10:1:1', '10:1:1'], ['80:10:10', '10:1:1'], ['90:5:5', '90:5'], ['90 :5:5', '90:5'], ['90:5 :5', '90:5'], ['90:5:5a', '90:5']]) {
      expect(sameDr(a, b), `${a} ${b}`).toBe(false);
      expect(sameDr(b, a), `${b} ${a}`).toBe(false);
    }
    // (every ratio x:1:1 agrees with its percentages, rounded to one figure after the point)
    for (let x = 1; x <= 30; x++) {
      const pct = [x, 1, 1].map((p) => ((100 * p) / (x + 2)).toFixed(1)).join(':');
      expect(sameDr(`${x}:1:1`, pct), pct).toBe(true);
    }
  });

  it('is compared at once beside a very long number', () => {
    const long = '1'.repeat(40000);
    const t = performance.now();
    expect(sameDr(long, '90:10')).toBe(false);
    expect(sameDr(`${long}:1:1`, '90:5:5')).toBe(false);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  it('is read whole from the text and from a table', () => {
    expect(String(parseValues('obtained in 85% yield, 90:5:5 dr').dr)).toContain('90:5:5');
    expect(String(rowFields({ dr: '90:5:5' }).dr)).toContain('90:5:5');
  });
});

// Ratios made up in each test: only how a line is read is checked, no measured value.
describe('a dr beside other numbers and colons', () => {
  const dr = (line: string): unknown => parseValues(line).dr;
  const imported = (line: string): unknown => parseDr(line).value;

  it('takes no compound number, amount, time or label for a further part', () => {
    const before: [string, string][] = [
      ['Compound 3: 10:1 dr.', '10:1'], ['entry 4: 5:1 dr', '5:1'], ['for product 12: 90:10 dr, 85% yield', '90:10'],
      ['for 2: 1.5:1 dr', '1.5:1'], ['Compound 3:10:1 dr', '10:1'], ['entry 14:5:1 dr', '5:1'], ['product 12:90:10 dr', '90:10'],
      ['3: 10: 1 dr', '10:1'], ['12 : 95 : 5 dr', '95:5'], ['3 : >20:1 dr 5:1 rr', '>20:1'], ['at 12:30:45 dr 5:1', '5:1'], ['Compound 3: 90:5:5 dr', '90:5:5'], ['compound >20:1:1 dr', '>20:1:1'], ['10:1 dr 5:1 dr', '10:1'],
    ];
    for (const [line, want] of before) expect(dr(line), line).toBe(want);
    const after: [string, string][] = [
      ['dr = 10:1: 2.3 g', '10:1'], ['dr 5:1 : 2', '5:1'], ['dr = 10:1: 85% yield', '10:1'], ['dr 10:1 : 2 h', '10:1'],
      ['dr 95:5: 3a was isolated', '95:5'], ['dr 20:1: 1H NMR', '20:1'], ['dr 9:1: 20 mg recovered', '9:1'],
      ['dr 10:1:85% yield', '10:1'], ['dr 10:1:2.35 g', '10:1'], ['dr 95:5:3a', '95:5'], ['dr 10 : 1 : 2 h', '10:1'],
    ];
    for (const [line, want] of after) { expect(dr(line), line).toBe(want); expect(imported(line), line).toBe(want); }
    expect(parseValues('dr = 10:1: 85% yield').yield).toBe('85');
    expect(parseValues('dr 10:1 : 2 h').time).toBe('2 h');
    expect(parseValues('dr = 10:1: 2.3 g').scale).toBe('2.3 g');
  });

  it('is read whole when it has three parts or more, in the text and by Import SI', () => {
    expect(dr('90:10:5 dr')).toBe('90:10:5');
    expect(dr('dr 90 : 10 : 5')).toBe('90:10:5');
    for (const parts of [['90', '5', '5'], ['10', '1', '1'], ['85', '7.5', '5', '2.5'], ['>20', '1', '1']]) {
      const want = parts.join(':');
      for (const colon of [':', ' : ', ': ']) {
        const r = parts.join(colon);
        for (const end of ['', '.', ', 85% yield', ' (1H NMR)', ' by NMR']) {
          for (const label of ['dr ', 'dr = ', 'dr: ', 'd.r. ']) {
            const line = `${label}${r}${end}`;
            expect(dr(line), line).toBe(want);
            expect(imported(line), line).toBe(want);
          }
          expect(dr(`${r} dr${end}`), `${r} dr${end}`).toBe(want);
        }
      }
    }
    expect(parseDr('d.r. 90:10:5 (1H NMR)')).toEqual({ value: '90:10:5', method: '1H NMR' });
  });

  it('is taken whole out of an ee cell, and nothing after it is', () => {
    expect(rowFields({ ee: '92 (dr 90:5:5)' }).ee).toBe('92');
    expect(rowFields({ ee: 'dr 10:1: 92% ee' }).ee).toBe('92');
  });

  it('is read whole from a cell with a footnote letter after it', () => {
    for (const r of ['90:5:5', '10:1:1', '>20:1:1']) for (const note of ['', 'a', 'b', 'd', 'b,c']) {
      expect(rowFields({ dr: r + note }).dr, r + note).toBe(r);
      expect(rowFields({ ee: `${r}${note} dr, 92` }).ee, r + note).toBe('92');
      expect(rowFields({ ee: `${r}${note} dr 92` }).ee, r + note).toBe('92');
      expect(rowFields({ ee: `92 (dr ${r}${note})` }).ee, r + note).toBe('92');
    }
    expect(rowFields({ dr: '90:10a' }).dr).toBe('90:10');
  });

  it('is the ratio before its label, with another kind of ratio after it', () => {
    for (const kind of ['rs', 'r.s.', 'rr', 'er', 'E/Z']) expect(dr(`90:5:5 dr 9:1 ${kind}`), kind).toBe('90:5:5');
  });
});
