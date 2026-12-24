// @vitest-environment jsdom
/**
 * A chemistry formula that reads whole columns or a defined name after a cell was cut out of them in Excel, a table deleted
 * or inserted with tracked changes in an RTF file, and an item of a Word file's numbered list that is numbered another way
 * here. Every file is made here: written by this program, or built as Word writes one, then changed as Excel changes one.
 */
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps, substructureMatches } from '../src/chem/props';
import { ACS_1996 } from '../src/style';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readRtf, writeRtf, RTF_CHANGES_NOTE } from '../src/io/rtf';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { decideEverywhere } from '../src/document/revisions';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { listInfo } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import type { TableData, TextRun } from '../src/model';

type Files = Record<string, Uint8Array>;

describe('A chemistry formula reading whole columns or a defined name, once a cell was cut out of them in Excel', () => {
  const plain: XlsxPictures = { async picture() { return null; } };
  const SHEET = 'xl/worksheets/sheet1.xml';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const book = async (inputs: Record<string, string>, names: { name: string; formula: string; own?: boolean }[] = []) => {
    const wb = new Workbook(['Data']);
    const chem = new SheetChem({ ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async (q, mols) => substructureMatches(RDKit, q, mols) }, (c) => structureMolfile(c, ACS_1996));
    wb.chem = chem;
    wb.edit('names', () => wb.setNames(names.map(({ own, ...n }) => (own ? { ...n, sheet: wb.sheet } : n))));
    wb.build(() => { for (const [at, t] of Object.entries(inputs)) wb.sheet.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, t); });
    wb.recalc();
    await chem.settled();
    wb.recalc();
    return wb;
  };
  const saved = async (wb: Workbook): Promise<Files> => ({ ...unzipSync(await writeXlsx(wb, plain)) });
  /** The file with its cells put where `to` says (null: cleared), as Excel's cut and paste, sort or Clear leaves them. */
  const moved = (f: Files, to: (at: string) => string | null): Files => ({ ...f, [SHEET]: strToU8(strFromU8(f[SHEET]).replace(/<sheetData>[\s\S]*<\/sheetData>/, (data) => {
    const rows = new Map<number, [string, string][]>();
    for (const m of data.matchAll(/<c r="([A-Z]+\d+)"(?:[^>]*\/>|[\s\S]*?<\/c>)/g)) {
      const at = to(m[1]);
      if (at === null) continue;
      const r = Number(at.replace(/\D/g, ''));
      rows.set(r, [...(rows.get(r) ?? []), [at, m[0].replace(`r="${m[1]}"`, `r="${at}"`)]]);
    }
    return `<sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, list]) => `<row r="${r}">${list.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]).join('')}</row>`).join('')}</sheetData>`;
  })) });
  const cut = (from: string, to: string | null) => (at: string) => (at === from ? to : at);
  const opened = async (f: Files, r: number, c: number) => {
    const { book: b, warnings } = await readXlsx(zipSync(f));
    return { input: b.sheet.cell(r, c)?.input, said: warnings.some((w) => w.includes('changed in another program')) };
  };
  const NAMED: { name: string; formula: string; own?: boolean }[] = [{ name: 'Amounts', formula: '=Data!$A$1:$A$3' }];
  const CASES: [string, string, typeof NAMED][] = [
    ['a whole column', '=SUM(A:A)*MW("CCO")', []],
    ['a fixed whole column', '=SUM($A:$A)*MW("CCO")', []],
    ['two whole columns', '=SUM(A:B)*MW("CCO")', []],
    ['a name', '=SUM(Amounts)*MW("CCO")', NAMED],
    ['a name of the sheet\'s own', '=SUM(Amounts)*MW("CCO")', [{ ...NAMED[0], own: true }]],
    ['a name written with its sheet', '=SUM(Data!Amounts)*MW("CCO")', [{ ...NAMED[0], own: true }]],
    ['a sheet\'s own name that uses another of it', '=SUM(Data!All)*MW("CCO")', [{ ...NAMED[0], own: true }, { name: 'All', formula: '=Amounts', own: true }]],
    ['a name that uses another', '=SUM(All)*MW("CCO")', [...NAMED, { name: 'All', formula: '=Amounts' }]],
    ['a name for a whole column', '=SUM(Col)*MW("CCO")', [{ name: 'Col', formula: '=Data!$A:$A' }]],
  ];

  it('keeps the value Excel shows, and says so', async () => {
    for (const [what, formula, names] of CASES) {
      const wb = await book({ A1: '5', A2: '6', A3: '7', D1: formula }, names), was = wb.sheet.value(0, 3) as number;
      // (18 × 46.069, from standard atomic weights: IUPAC 2021, H 1.008, C 12.011, O 15.999)
      expect(was, what).toBeCloseTo(18 * 46.069, 1);
      const got = await opened(moved(await saved(wb), cut('A2', 'E7')), 0, 3);
      expect(Number(got.input), what).toBeCloseTo(was, 6);
      expect(got.said, what).toBe(true);
    }
  });

  it('stays a formula when nothing was cut out of what it reads', async () => {
    const swap = (at: string) => at.replace(/^A([13])$/, (_, r: string) => `A${4 - Number(r)}`);
    for (const [what, formula, names] of CASES) {
      const f = await saved(await book({ A1: '5', A2: '6', A3: '7', D1: formula, E1: '9' }, names));
      // (as saved; a cell cleared; two cells sorted; a cell it doesn't read cut)
      for (const to of [(at: string) => at, cut('A2', null), swap, cut('E1', 'E9')]) expect(await opened(moved(f, to), 0, 3), what).toEqual({ input: formula, said: false });
    }
    // (cut and pasted further down the same column: still read)
    const f = await saved(await book({ A1: '5', A2: '6', D1: '=SUM(A:A)*MW("CCO")' }));
    expect(await opened(moved(f, cut('A2', 'A9')), 0, 3)).toEqual({ input: '=SUM(A:A)*MW("CCO")', said: false });
  });

  it('stays a formula where a name was given other cells, or a row was taken out, in Excel', async () => {
    const formula = '=SUM(Amounts)*MW("CCO")', f = await saved(await book({ A1: '5', A2: '6', A3: '7', D1: formula }, NAMED));
    for (const now of ['$A$1:$A$2', '$B$1:$B$3', '$A$2:$A$9']) {
      const file = { ...f, 'xl/workbook.xml': strToU8(strFromU8(f['xl/workbook.xml']).replace('$A$1:$A$3', now)) };
      expect(await opened(file, 0, 3), now).toEqual({ input: formula, said: false });
    }
    // (row 2 taken out, and its value 2 now in another cell, as a count of what is left gives it)
    const g = await saved(await book({ A1: '1', A2: '2', A3: '3', B1: '9', D1: '=SUM(A:A)*MW("CCO")' }));
    const out = moved(g, (at) => (at === 'A2' ? 'B1' : at === 'B1' ? null : at === 'A3' ? 'A2' : at));
    expect(await opened(out, 0, 3)).toEqual({ input: '=SUM(A:A)*MW("CCO")', said: false });
  });

  it('is told from the cells\' values where rows were put in first, and with LET\'s own names', async () => {
    // (a row put in above the first in Excel, then the 6 cut out of the column to E9: 5, 7 and 8 are left in it, a row further down)
    const down = (at: string) => (at === 'A2' ? 'E9' : at.replace(/\d+$/, (n) => String(Number(n) + 1)));
    for (const [formula, names] of [['=SUM(A:A)*MW("CCO")', []], ['=SUM(Amounts)*MW("CCO")', [{ name: 'Amounts', formula: '=Data!$A$1:$A$4' }]]] as const) {
      const wb = await book({ A1: '5', A2: '6', A3: '7', A4: '8', D1: formula }, [...names]), was = wb.sheet.value(0, 3) as number;
      const f = await saved(wb);
      // (Excel moves the rows the names point at too)
      const book2 = strFromU8(f['xl/workbook.xml']).replace(/\$A\$1:\$A\$4/g, '$A$2:$A$5').replace(/\$1:\$1(?!\d)/g, '$2:$2');
      const got = await opened({ ...moved(f, down), 'xl/workbook.xml': strToU8(book2) }, 1, 3);
      expect(Number(got.input), formula).toBeCloseTo(was, 6);
      expect(got.said, formula).toBe(true);
      // (the row alone: still a formula)
      const row = await opened({ ...moved(f, (at) => at.replace(/\d+$/, (n) => String(Number(n) + 1))), 'xl/workbook.xml': strToU8(book2) }, 1, 3);
      expect(row, formula).toEqual({ input: formula, said: false });
    }
    // (the sheet renamed in Excel as well)
    const named = await saved(await book({ A1: '5', A2: '6', A3: '7', D1: '=SUM(Amounts)*MW("CCO")' }, NAMED));
    const other = { ...moved(named, cut('A2', 'E7')), 'xl/workbook.xml': strToU8(strFromU8(named['xl/workbook.xml']).replace(/name="Data"/, 'name="Run"').replace(/Data!/g, 'Run!')) };
    expect((await opened(other, 0, 3)).said).toBe(true);
    // (and with the name written with its sheet; ethanol 46.069 from standard atomic weights: IUPAC 2021, as above)
    const whole = await saved(await book({ A1: '5', A2: '6', A3: '7', D1: '=SUM(Data!Amounts)*MW("CCO")' }, [{ ...NAMED[0], own: true }]));
    const run = { ...moved(whole, cut('A2', 'E7')), 'xl/workbook.xml': strToU8(strFromU8(whole['xl/workbook.xml']).replace(/name="Data"/, 'name="Run"').replace(/Data!/g, 'Run!')) };
    expect(Number((await opened(run, 0, 3)).input)).toBeCloseTo(18 * 46.069, 1);
    // (a name LET gives is not the workbook's of that name: cutting a cell of that one changes nothing here)
    const formula = '=LET(Amounts,B1,Amounts*MW("CCO"))';
    const f = await saved(await book({ A1: '5', A2: '6', A3: '7', B1: '2', D1: formula }, NAMED));
    expect(await opened(moved(f, cut('A2', 'E7')), 0, 3)).toEqual({ input: formula, said: false });
  });

  it('still tells a cell cut away from a block when the whole columns read hold too many cells to note', async () => {
    const wb = await book({ G1: '5', G2: '6', D1: '=SUM(G1:G2)*MW("CCO")', D2: '=SUM(A:A)*MW("CCO")' });
    wb.build(() => { for (let r = 0; r < 100_001; r++) wb.sheet.setInput(r, 0, String(r + 10)); });
    const was = wb.sheet.value(0, 3) as number;
    const f = await saved(wb), got = await opened(moved(f, cut('G2', 'H9')), 0, 3);
    expect(Number(got.input)).toBeCloseTo(was, 6);
    expect(got.said).toBe(true);
  }, 60000);
});

describe('A table deleted or inserted with tracked changes in an RTF file', () => {
  const DEL = 'del|Researcher|2026-12-04T10:30:00Z', INS = 'ins|Researcher|2026-12-04T10:30:00Z';
  const table = (over: Partial<TableData> = {}): TableData => ({ cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '85%' }] }]], head: 1, lines: 'grid', ...over }) as TableData;
  const docOf = (tab: TableData, rev?: string, runs?: TextRun[]): DocText => {
    const d = newDocument(), N = runStyleOf(d.styles.Normal);
    const all = runs ?? [{ ...N, text: 'Before\n' }, { ...N, obj: 1, text: '￼', ...(rev ? { rev } : {}) }, { ...N, text: '\nAfter' }];
    return { ...d, runs: all, paras: rt.plainText(all).split('\n').map(() => paraFromStyle(d.styles.Normal, {})), objects: { 1: { kind: 'table', table: tab } } };
  };
  const tablesOf = (t: DocText) => t.runs.filter((r) => r.obj !== undefined && t.objects[r.obj]?.kind === 'table');
  const cells = (t: DocText, r: TextRun) => { const o = t.objects[r.obj!]; return o.kind === 'table' ? o.table.rows.map((row) => row.map((c) => rt.plainText(c.runs))) : []; };

  it('is kept in the file with its change, so rejecting a deletion brings it back', async () => {
    for (const rev of [DEL, INS]) {
      const warned: string[] = [];
      const again = readRtf(await writeRtf(docOf(table(), rev), { warn: (n) => warned.push(n) })).doc;
      expect(warned).toEqual([]);
      const [t] = tablesOf(again);
      expect(t.rev).toBe(rev);
      expect(cells(again, t)).toEqual([['Entry', 'Yield'], ['1', '85%']]);
      // (its text is so with the table, and has no mark of its own)
      const o = again.objects[t.obj!];
      expect(o.kind === 'table' && o.table.rows.flat().some((c) => c.runs.some((r) => r.rev))).toBe(false);
      const kept = decideEverywhere(again, rev === INS), gone = decideEverywhere(again, rev !== INS);
      expect(tablesOf(kept).map((r) => r.rev)).toEqual([undefined]);
      expect(tablesOf(gone)).toEqual([]);
      expect(rt.plainText(gone.runs)).toMatch(/^Before\n+After$/);
    }
  });

  it('is marked at each row\'s end and in its cells\' text, as RTF 1.9.1 marks deleted text', async () => {
    const s = strFromU8(await writeRtf(docOf(table(), DEL)), true);
    expect(s.match(/\{\\deleted\\revauthdel1\\revdttmdel\d+\\row\}/g)).toHaveLength(2);
    expect(s).toMatch(/\{[^{}]*\\deleted\\revauthdel1\\revdttmdel\d+ 85%\}/);
    expect(strFromU8(await writeRtf(docOf(table())), true)).not.toMatch(/\\deleted|\\revised|\{\\row/);
  });

  it('goes with its title and notes, and with a deleted paragraph mark beside it', async () => {
    const d = newDocument(), N = runStyleOf(d.styles.Normal);
    const again = readRtf(await writeRtf(docOf(table({ title: [{ text: 'Table 1' }], notes: [{ text: 'Isolated yields' }] }), DEL))).doc;
    expect(rt.plainText(again.runs)).toContain('Table 1');
    expect(rt.plainText(decideEverywhere(again, true).runs)).toMatch(/^Before\n+After$/);
    expect(rt.plainText(decideEverywhere(again, false).runs)).toMatch(/Table 1\n￼\nIsolated yields/);
    // (the paragraph mark after it, deleted as well, is accepted, as RTF_CHANGES_NOTE says; the table stays)
    const warned: string[] = [];
    const t = docOf(table(), DEL, [{ ...N, text: 'Before\n' }, { ...N, obj: 1, rev: DEL, text: '￼' }, { ...N, rev: DEL, text: '\n' }, { ...N, text: 'After' }]);
    const back = readRtf(await writeRtf(t, { warn: (n) => warned.push(n) })).doc;
    expect(warned).toEqual([RTF_CHANGES_NOTE]);
    expect(tablesOf(back).map((r) => r.rev)).toEqual([DEL]);
    expect(rt.plainText(back.runs)).toContain('After');
  });

  it('is not taken for deleted where only its rows\' ends have a mark, left on from the text before', () => {
    const row = (x: string) => `\\trowd\\cellx3000\\pard\\intbl {\\deleted0 ${x}}\\cell\\row`;
    const { doc } = readRtf(strToU8(`{\\rtf1\\ansi{\\*\\revtbl{Unknown;}{Researcher;}}\\deleted\\revauthdel1 gone ${row('a')}${row('b')}\\pard\\deleted0 z\\par}`));
    expect(tablesOf(doc).map((r) => r.rev)).toEqual([undefined]);
  });

  it('is kept in a header too, and a table with only some rows deleted stays a table', async () => {
    const d = docOf(table());
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, objects: { ...d.objects, 2: { kind: 'table', table: table() } }, hf: { ...d.hf, bodies: { header: { runs: [{ ...N, obj: 2, rev: DEL, text: '￼' }, { ...N, text: '\n' }], paras: [{}, {}] } } } };
    const again = readRtf(await writeRtf(t)).doc;
    expect(again.hf.bodies?.header?.runs.find((r) => r.obj !== undefined)?.rev).toBe(DEL);
    expect(tablesOf(again).map((r) => r.rev)).toEqual([undefined]);
    const one = strFromU8(await writeRtf(docOf(table(), DEL)), true).replace(/\{\\deleted\\revauthdel1\\revdttmdel\d+\\row\}/, () => '\\row');
    expect(tablesOf(readRtf(strToU8(one, true)).doc).map((r) => r.rev)).toEqual([undefined]);
  });
});

describe('An item of a Word file\'s numbered list that is numbered another way here', () => {
  const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', W = `xmlns:w="${W_NS}"`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const deps: DocxDeps = { async picture() { return null; } };
  const lvl = (i: number, fmt: string, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  const numbering = `<w:abstractNum w:abstractNumId="0"><w:nsid w:val="1A2B3C4D"/><w:multiLevelType w:val="hybridMultilevel"/>${lvl(0, 'decimal', '%1.')}${lvl(1, 'lowerLetter', '%2.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
  const item = (t: string, level = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const u8 = (s: string) => new Uint8Array(strToU8(s));
  const wordFile = (body: string): Uint8Array => zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/numbering" Target="numbering.xml"/></Relationships>`),
    'word/numbering.xml': u8(`<?xml version="1.0"?><w:numbering ${W}>${numbering}</w:numbering>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  });
  /**
   * The number Word gives each item, counted here apart from the program's own reader: lists on the same levels (abstractNum) count on
   * from each other, a list's start overrides taking effect where it is first used at that level, and an item starts the levels
   * further in again (ECMA-376 Part 1, 17.9.11, 17.9.26, 17.9.27).
   */
  const wordNumbers = (file: Uint8Array): Record<string, number> => {
    const parts = unzipSync(file), parse = (n: string) => new DOMParser().parseFromString(strFromU8(parts[n]), 'application/xml');
    const doc = parse('word/document.xml'), nb = parse('word/numbering.xml');
    const all = (e: Document | Element, tag: string) => Array.from(e.getElementsByTagNameNS(W_NS, tag)), val = (e: Element | undefined, a = 'val') => e?.getAttributeNS(W_NS, a) ?? '';
    const nums = new Map(all(nb, 'num').map((n) => [val(n, 'numId'), { abs: val(all(n, 'abstractNumId')[0]), over: new Map(all(n, 'lvlOverride').map((o) => [Number(val(o, 'ilvl')), Number(val(all(o, 'startOverride')[0]))])) }]));
    const counts = new Map<string, (number | undefined)[]>(), pending = new Map<string, Map<number, number>>(), used = new Set<string>();
    const out: Record<string, number> = {};
    for (const p of all(doc, 'p')) {
      const pr = all(p, 'numPr')[0], id = val(all(pr ?? p, 'numId')[0]), n = nums.get(id), level = Number(val(all(pr ?? p, 'ilvl')[0]));
      if (!pr || !n) continue;
      const c = counts.get(n.abs) ?? [], pend = pending.get(n.abs) ?? new Map<number, number>();
      counts.set(n.abs, c);
      pending.set(n.abs, pend);
      if (!used.has(id)) { used.add(id); for (const [l, v] of n.over) pend.set(l, v); }
      c[level] = pend.get(level) ?? (c[level] ?? 0) + 1;
      pend.delete(level);
      c.length = level + 1;
      out[all(p, 't').map((t) => t.textContent).join('')] = c[level]!;
    }
    return out;
  };
  const open = async (body: string) => (await readDocx(wordFile(body))).doc;
  const shown = (t: DocText) => { const lines = rt.plainText(t.runs).split('\n'); return Object.fromEntries(listInfo(t.paras).flatMap((x, i) => (x.n !== undefined ? [[lines[i], x.n]] : []))); };

  it('is numbered in Word as it is here, whichever items were changed', async () => {
    const body = ['a', 'b', 'c', 'd', 'e'].map((t) => item(t)).join('');
    // (each set of items given the number's own look, here italic, so the file's list no longer holds them)
    for (const changed of [[1], [0], [2], [4], [1, 2], [1, 3], [0, 2, 3], [0, 1, 2, 3, 4]]) {
      const doc = await open(body);
      for (const i of changed) doc.paras[i] = { ...doc.paras[i], numLook: { italic: true } };
      const file = await writeDocx(doc, deps);
      expect(wordNumbers(file), `changed ${changed}`).toEqual({ a: 1, b: 2, c: 3, d: 4, e: 5 });
      expect(shown((await readDocx(file)).doc)).toEqual({ a: 1, b: 2, c: 3, d: 4, e: 5 });
    }
  });

  it('is numbered so with levels further in, in a new item, and in a table\'s cell', async () => {
    const levels = await open(item('a') + item('a1', 1) + item('a2', 1) + item('b') + item('b1', 1) + item('b2', 1) + item('c'));
    const want = shown(levels);
    expect(want).toEqual({ a: 1, a1: 1, a2: 2, b: 2, b1: 1, b2: 2, c: 3 });
    for (const changed of [[1], [2], [3], [2, 5], [1, 4], [0, 3], [3, 4], [1, 2, 6]]) {
      const doc: DocText = { ...levels, paras: levels.paras.map((p, i) => (changed.includes(i) ? { ...p, numLook: { italic: true } } : p)) };
      expect(wordNumbers(await writeDocx(doc, deps)), `changed ${changed}`).toEqual(want);
    }
    // a new item typed between the first two: a paragraph with nothing of the file's list kept on it
    const two = await open(item('a') + item('c'));
    const more: DocText = { ...two, runs: [{ ...two.runs[0], text: 'a\nb\nc' }], paras: [two.paras[0], { list: 'number', scheme: two.paras[0].scheme }, two.paras[1]] };
    expect(wordNumbers(await writeDocx(more, deps))).toEqual({ a: 1, b: 2, c: 3 });
    const cell = await open(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${item('a')}${item('b')}${item('c')}</w:tc></w:tr></w:tbl><w:p/>`);
    const o = Object.values(cell.objects).find((x) => x.kind === 'table')!;
    if (o.kind === 'table') o.table.rows[0][0].paras![1] = { ...o.table.rows[0][0].paras![1], numLook: { italic: true } };
    expect(wordNumbers(await writeDocx(cell, deps))).toEqual({ a: 1, b: 2, c: 3 });
  });
});
