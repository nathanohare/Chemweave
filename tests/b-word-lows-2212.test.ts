// @vitest-environment jsdom
//
// Word files under other names, links with a format switch, old Word documents' Automatic color and
// table rows kept in the Data stream, the Editor pane and Thesaurus over deleted text and ink, bookmarks
// from other programs, and copies made up to grow. The .doc files are made here by the published layout
// ([MS-DOC], tests/doc-binary-maker.ts): sprmCIco, sprmCCv and sprmCHighlight (Character Properties),
// sprmPHugePapx and sprmPTableProps (Paragraph Properties) and PrcData.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readDoc } from '../src/io/doc-binary';
import { readDocumentFile } from '../src/io/doc-files';
import { writeDocx } from '../src/io/docx-write';
import { hyperlinkParts } from '../src/io/field-link';
import { readRtf } from '../src/io/rtf';
import { checkedOwn } from '../src/document/own-clip';
import { newDocument, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { DocProofingUI } from '../src/ui/doc-proofing-ui';
import { emptyTable } from '../src/table';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';
import { docMode } from './doc-mode-harness';
import { Buf, makeDoc, sprm, type TestStyle } from './doc-binary-maker';

const answer = vi.hoisted(() => ({ next: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (real) => ({ ...await real<object>(), ask: async () => answer.next }));

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

const tableOf = (d: DocText) => { const o = Object.values(d.objects).find((x) => x.kind === 'table'); if (o?.kind !== 'table') throw new Error('no table'); return o.table; };
const u32 = (v: number) => new Buf().u32(v).b;

describe('.doc Automatic color and no highlight', () => {
  // (Heading 1 blue and highlighted yellow: Ico 2 and 7)
  const styles = (...chpx: number[][]): TestStyle[] => [{ sti: 0 }, { sti: 1, base: 0, chpx: chpx.flat() }];
  const look = (chpx: number[][], own: number[]) => {
    const { doc } = readDoc(makeDoc([{ text: 'Blue auto\r', istd: 1, runs: [[5, 9, own]] }], [], styles(...chpx)));
    return doc.runs.filter((r) => r.text.trim()).map((r) => [r.text.trim(), r.color, r.highlight]);
  };

  it('takes the place of the style\'s color, given either way', () => {
    expect(look([sprm(0x2a42, 2)], sprm(0x2a42, 0))).toEqual([['Blue', '#0000ff', undefined], ['auto', undefined, undefined]]);
    expect(look([sprm(0x6870, 0, 0, 0xff, 0)], sprm(0x6870, 0, 0, 0, 0xff))).toEqual([['Blue', '#0000ff', undefined], ['auto', undefined, undefined]]);
  });

  it('no highlight takes the place of the style\'s highlight', () => {
    expect(look([sprm(0x2a0c, 7)], sprm(0x2a0c, 0))).toEqual([['Blue', undefined, '#ffff00'], ['auto', undefined, undefined]]);
  });
});

describe('.doc table rows kept in the Data stream', () => {
  /** sprmTDefTable for cells with these edges (twips), no TC80s. */
  const def = (...edges: number[]) => { const body = new Buf().u8(edges.length - 1); for (const x of edges) body.u16(x); return [...sprm(0xd608), ...new Buf().u16(body.length + 1).b, ...body.b]; };
  const prc = (g: number[]) => new Buf().u16(g.length).bytes(g).b;
  const inTable = sprm(0x2416, 1), rowEnd = sprm(0x2417, 1);
  const withData = (bytes: Uint8Array, data: number[]) => { const s = cfbStreams(bytes); return writeCfb([...s, ['Data', new Uint8Array(data)]] as [string, Uint8Array][]); };
  const file = (ttp: number[]) => makeDoc([{ text: 'A\x07', pap: inTable }, { text: 'B\x07', pap: inTable }, { text: '\x07', pap: ttp }, { text: 'C\x07', pap: inTable }, { text: 'D\x07', pap: inTable }, { text: '\x07', pap: ttp }, { text: 'After\r' }]);
  const words = (d: DocText) => tableOf(d).rows.map((r) => r.map((c) => rt.plainText(c.runs)));

  for (const [name, code] of [['sprmPTableProps', 0x646b], ['sprmPHugePapx', 0x6646]] as const) {
    it(`reads a row's end mark and cell edges through ${name}`, () => {
      const data = [...new Array<number>(6).fill(0xee), ...prc([...inTable, ...rowEnd, ...def(0, 1000, 5000)])];
      const { doc } = readDoc(withData(file(sprm(code, ...u32(6))), data));
      expect(words(doc)).toEqual([['A', 'B'], ['C', 'D']]);
      expect(tableOf(doc).cols).toEqual([50, 200]);
      expect(rt.plainText(doc.runs)).toMatch(/After$/);
    });
  }

  it('keeps what comes before sprmPTableProps, reads nothing after it, and follows one to another', () => {
    const first = prc(sprm(0x6646, ...u32(100))), second = prc([...rowEnd, ...def(0, 1000, 5000)]);
    const data = [...first, ...new Array<number>(100 - first.length).fill(0), ...second];
    const { doc } = readDoc(withData(file([...inTable, ...sprm(0x646b, ...u32(0)), ...def(0, 3000, 5000)]), data));
    expect(tableOf(doc).cols).toEqual([50, 200]);
  });

  it('merges cells of a row given before them, and each row has its own', () => {
    const three = [...inTable, ...rowEnd, ...def(0, 1000, 3000, 5000)];
    const merged = [...three, ...sprm(0x646b, ...u32(0))];
    const row = (words: string[], pap: number[]) => [...words.map((w) => ({ text: `${w}\x07`, pap: inTable })), { text: '\x07', pap }];
    const { doc } = readDoc(withData(makeDoc([...row(['A', '', 'B'], merged), ...row(['C', 'D', 'E'], three), ...row(['F', '', 'G'], merged), { text: 'After\r' }]), prc(sprm(0x5624, 0, 2))));
    expect(tableOf(doc).rows.map((r) => r[0].span ?? 1)).toEqual([2, 1, 2]);
  });

  it('a paragraph\'s style in the Data stream is its style', () => {
    const bytes = makeDoc([{ text: 'Title\r', pap: sprm(0x6646, ...u32(0)) }, { text: 'Text\r' }]);
    const { doc } = readDoc(withData(bytes, prc([...sprm(0x4600, 1, 0), ...sprm(0x2403, 1), ...sprm(0x2407, 0)])));
    expect(doc.paras[0]).toMatchObject({ style: 'Heading1', align: 'center' });
  });

  it('a damaged one is passed over: in a circle, past the end, too long, or with no Data stream', () => {
    const own = [...inTable, ...rowEnd];
    const cases: [number[], number[] | null][] = [
      [[...own, ...sprm(0x646b, ...u32(0)), ...def(0, 1000, 5000)], prc([...sprm(0x646b, ...u32(0)), ...inTable, ...rowEnd, ...def(0, 1000, 5000)])],
      [[...own, ...sprm(0x646b, ...u32(0xfffffff0)), ...def(0, 1000, 5000)], prc(inTable)],
      [[...own, ...sprm(0x646b, ...u32(0)), ...def(0, 1000, 5000)], [0xff, 0xff, 1, 2, 3]],
      [[...own, ...sprm(0x646b, ...u32(0)), ...def(0, 1000, 5000)], null],
    ];
    for (const [ttp, data] of cases) {
      const { doc } = readDoc(data ? withData(file(ttp), data) : file(ttp));
      expect(words(doc)).toEqual([['A', 'B'], ['C', 'D']]);
      expect(tableOf(doc).cols).toEqual([50, 200]);
    }
  });
});

describe('a Word file under another name', () => {
  it('opens as the Word file it is', async () => {
    const bytes = await writeDocx({ ...newDocument(), runs: [{ text: 'Example text' }], paras: [{}] }, {} as never);
    for (const name of ['Report.doc', 'Report.rtf', 'Report.odt', 'Report.docx']) {
      expect(rt.plainText((await readDocumentFile(bytes, name)).doc.runs), name).toBe('Example text');
    }
  });

  it('is told by what is in it, wherever its text is kept, and another Office file is not called an old Word document', async () => {
    const parts = unzipSync(await writeDocx({ ...newDocument(), runs: [{ text: 'Example text' }], paras: [{}] }, {} as never));
    const moved: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(parts)) {
      const to = k.split('word/document.xml').join('word/document2.xml').split('_rels/document.xml.rels').join('_rels/document2.xml.rels');
      moved[to] = /\.(xml|rels)$/.test(k) ? strToU8(strFromU8(v).split('word/document.xml').join('word/document2.xml')) : v;
    }
    expect(rt.plainText((await readDocumentFile(zipSync(moved), 'Report.doc')).doc.runs)).toBe('Example text');
    const sheet = zipSync({ '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'), 'xl/workbook.xml': strToU8('<workbook/>') });
    await expect(readDocumentFile(sheet, 'Report.doc')).rejects.toThrow('This is not a Word document');
  });
});

describe('HYPERLINK fields with a format switch', () => {
  it('the word after \\*, \\@ or \\# is no part of the link', () => {
    expect(hyperlinkParts('HYPERLINK \\l "Results" \\* MERGEFORMAT')).toEqual({ file: '', mark: 'Results' });
    expect(hyperlinkParts('HYPERLINK \\l Results\\* MERGEFORMAT')).toEqual({ file: '', mark: 'Results' });
    expect(hyperlinkParts('HYPERLINK \\* MERGEFORMAT "https://example.org/" \\@ "d MMM" \\# 0.00')).toEqual({ file: 'https://example.org/', mark: '' });
  });

  it('a switch with its word left out does not take the next switch for it', () => {
    expect(hyperlinkParts('HYPERLINK \\* \\l "Results"')).toEqual({ file: '', mark: 'Results' });
    expect(hyperlinkParts('HYPERLINK "a.docx" \\o \\l "Results"')).toEqual({ file: 'a.docx', mark: 'Results' });
  });

  it('opens from RTF as a link inside the document', () => {
    const { doc } = readRtf(new TextEncoder().encode('{\\rtf1 {\\field{\\*\\fldinst HYPERLINK \\\\l "Results" \\\\* MERGEFORMAT}{\\fldrslt see}}\\par {\\*\\bkmkstart Results}{\\*\\bkmkend Results}Results\\par}'));
    expect(doc.runs.find((r) => r.text === 'see')?.link).toBe('#Results');
  });
});

const DEL = 'del|Researcher|2026-01-02T03:04:05Z';

describe('the Editor pane and Thesaurus over deleted text and ink', () => {
  function pane(runs: TextRun[], objects: Record<number, unknown> = {}, spell: [number, number][] = []) {
    const f = new DocFile({ ...newDocument(), runs, paras: [{}], objects } as never);
    const checks = { spell, issues: [] };
    return { f, ui: new DocProofingUI({ file: () => f, speller: () => null, checks: () => checks, addWord() {}, ignoreWord() {}, show() {}, flash() {}, focus() {} } as never) };
  }

  it('shows the words round a problem as they read, without text tracked as deleted', () => {
    const runs: TextRun[] = [{ text: 'We ' }, { text: 'heated', rev: DEL }, { text: 'stirred the mix' }, { text: 'zz', rev: DEL }, { text: 'tuer for ' }, { text: 'two', rev: DEL }, { text: 'three hours' }];
    const at = rt.plainText(runs).indexOf('mix');
    const { ui } = pane(runs, {}, [[at, at + 9]]);
    ui.spelling();
    const ctx = document.querySelector('.pp-context')!;
    expect(ctx.textContent).toBe('We stirred the mixtuer for three hours');
    expect(ctx.querySelector('mark')!.textContent).toBe('mixtuer');
  });

  it('looks up a whole word that ink is anchored in, and keeps the ink', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { asked.push(new URL(url).searchParams.get('rel_syn') ?? ''); return { ok: true, json: async () => [{ word: 'quick' }] }; });
    const { f, ui } = pane([{ text: 'A fa' }, { text: '\uFFFC', obj: 1 }, { text: 'st run' }], { 1: { kind: 'math', tex: 'x' } });
    f.ed.isAnchor = (r) => r.obj === 1;
    f.ed.setCaret(3);
    await ui.lookUp();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(asked).toContain('fast');
    [...document.querySelectorAll<HTMLButtonElement>('.thesaurus .th-list button')].find((b) => b.textContent === 'quick')!.click();
    expect(rt.plainText(f.t.runs).replace('\uFFFC', '')).toBe('A quick run');
    expect(f.t.runs.some((r) => r.obj === 1)).toBe(true);
  });
});

describe('ink in a word changed with Track Changes on', () => {
  for (const [what, edits] of [['one word', [{ start: 2, end: 7, text: 'quick' }]], ['several words', [{ start: 2, end: 7, text: 'quick' }, { start: 8, end: 11, text: 'walk' }]]] as const) {
    it(`stays when the change is accepted: ${what}`, () => {
      const f = new DocFile({ ...newDocument(), runs: [{ text: 'A fa' }, { text: '\uFFFC', obj: 1 }, { text: 'st run' }], paras: [{}], objects: { 1: { kind: 'math', tex: 'x' } } } as never);
      f.ed.isAnchor = (r) => r.obj === 1;
      f.ed.track = () => ({ author: 'Researcher', date: '2026-01-02T03:04:05Z' });
      f.ed.fix(edits.map((e) => ({ ...e })), 'spell');
      const ink = f.t.runs.find((r) => r.obj === 1);
      expect(ink).toBeDefined();
      expect(ink!.rev).toBeUndefined();
      expect(f.t.runs.filter((r) => r.rev?.startsWith('del')).map((r) => r.text).join('')).toBe(edits.length > 1 ? 'fastrun' : 'fast');
    });
  }
});

describe('Insert ▸ Bookmark with a name another program gave', () => {
  const NAMES = ['Main results', 'part-2', '2nd'];
  const open = async (what: string, name: string) => {
    const said: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo\nThree' }], paras: [{}, {}, { marks: [...NAMES] }] }, { flash: (m: string) => { said.push(m); } });
    answer.next = { name, what };
    await (dm as unknown as { bookmarkDialog(): Promise<void> }).bookmarkDialog();
    return { f, said };
  };

  for (const name of NAMES) {
    it(`goes to and deletes “${name}”`, async () => {
      const went = await open('go', name);
      expect(went.said).toEqual([]);
      expect(went.f.ed.start).toBe('One\nTwo\n'.length);
      const gone = await open('delete', name);
      expect(gone.f.t.paras[2].marks).toEqual(NAMES.filter((n) => n !== name));
    }, 60000);
  }

  it('Delete takes the one shown when two names differ only by a space at the end', async () => {
    NAMES.push('part-2 ');
    try {
      expect((await open('delete', 'part-2 ')).f.t.paras[2].marks).toEqual(NAMES.slice(0, 3));
      expect((await open('delete', 'part-2')).f.t.paras[2].marks).toEqual(['Main results', '2nd', 'part-2 ']);
    } finally { NAMES.pop(); }
  }, 60000);

  it('Add here on a bookmark with a valid name takes the capitals typed now', async () => {
    NAMES.push('results');
    try {
      const { f } = await open('add', 'Results');
      expect(f.t.paras.map((p) => p.marks)).toEqual([['Results'], undefined, NAMES.slice(0, 3)]);
    } finally { NAMES.pop(); }
  }, 60000);

  it('Add here moves it, under its name, and a new name still becomes a valid one', async () => {
    const moved = await open('add', 'main Results');
    expect(moved.f.t.paras.map((p) => p.marks)).toEqual([['Main results'], undefined, ['part-2', '2nd']]);
    const spaced = await open('add', 'Main  results');
    expect(spaced.f.t.paras[0].marks).toEqual(['Main results']);
    const made = await open('add', 'New place');
    expect(made.f.t.paras[0].marks).toEqual(['New_place']);
  }, 60000);
});

describe('own copies made up to grow', () => {
  const base = { runs: [{ text: '\uFFFC', obj: 0 }], paras: [{}] };
  const cellsOf = (id: number, n: number, text = 'x') => { const t = emptyTable(1, 1, 10); t.rows[0][0].runs = Array.from({ length: n }, () => ({ text: '\uFFFC', obj: id })); if (!n) t.rows[0][0].runs = [{ text }]; return { kind: 'table', table: t }; };

  it('refuses tables that hold each other many times over', () => {
    const objects: Record<number, unknown> = {};
    for (let i = 0; i < 8; i++) objects[i] = cellsOf(i + 1, i < 7 ? 10 : 0);
    expect(checkedOwn({ ...base, objects })).toBeNull();
  });

  it('refuses one big table put in many times', () => {
    expect(checkedOwn({ runs: Array.from({ length: 3000 }, () => ({ text: '\uFFFC', obj: 0 })), paras: [{}], objects: { 0: cellsOf(1, 0, 'x'.repeat(1000)) } })).toBeNull();
  });

  it('refuses one small formula, a table or a long formula put in a great many times', () => {
    const put = (o: unknown, n: number) => checkedOwn({ runs: [{ text: '\uFFFC'.repeat(n), obj: 0 }], paras: [{}], objects: { 0: o } });
    const rows = { kind: 'table', table: emptyTable(100, 10, 10) };
    const small = { kind: 'math', tex: 'x' };
    expect(put(small, 900_000)).toBeNull();
    expect(put(rows, 999)).toBeNull();
    expect(put({ kind: 'math', tex: 'x'.repeat(4000) }, 1000)).toBeNull();
    expect(put(small, 3)).not.toBeNull();
  });

  it('takes a real copy with a big table, and tables inside tables', () => {
    const objects = { 0: cellsOf(1, 1), 1: cellsOf(2, 1), 2: cellsOf(3, 0, 'x'.repeat(2_000_000)) };
    expect(Object.keys(checkedOwn({ ...base, objects })?.objects ?? {})).toHaveLength(3);
  });

  it('refuses a table that is in its own title or notes', () => {
    for (const k of ['title', 'notes'] as const) {
      const t = cellsOf(1, 0);
      expect(checkedOwn({ ...base, objects: { 0: { ...t, table: { ...t.table, [k]: [{ text: '\uFFFC', obj: 0 }] } } } }), k).toBeNull();
    }
  });
});
