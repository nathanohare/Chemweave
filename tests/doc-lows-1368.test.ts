// @vitest-environment jsdom
//
// Document mode fixes from one batch of small review findings: the parts that need no window (each
// describe block names what was wrong). The window's own are in doc-lows-1368-ui.test.ts.

import { describe, expect, it } from 'vitest';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { combineDocuments, compareDocuments } from '../src/document/compare';
import { DocFile, goneAsShown } from '../src/document/doc-file';
import { DocLayouter } from '../src/document/doc-layout';
import { fieldTexts, floatOf, newDocument, objectRun, objectsInText, pastedObjects, savedFieldTexts, type DocObject, type DocText } from '../src/document/document';
import { mathText } from '../src/document/math';
import { bibliography, blankRef, citationTexts, type Reference } from '../src/document/references';
import { decideEverywhere, decideFormatting, fmtText, goneInView, revText, setTrackFormatting, type ReviewView } from '../src/document/revisions';
import { textToTable } from '../src/document/table-convert';
import { citationFromCode } from '../src/document/zotero-live';
import { checkAgainstSi, useSiValue, type SiView } from '../src/si/manuscript';
import { writeDocx } from '../src/io/docx-write';
import { readDocx } from '../src/io/docx-read';
import { writeDocumentFile } from '../src/io/doc-files';
import { unzipSync } from 'fflate';
import { TextEditing } from '../src/text/editing';
import type { Measure } from '../src/text/layout';

const who = { author: 'Researcher', date: '2026-12-16T10:00:00Z' };
const del = revText({ kind: 'del', ...who });
const measure = ((x: string, s: number) => x.length * s * 0.5) as unknown as Measure;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const doc = (runs: TextRun[], objects: Record<number, unknown> = {}, more: Partial<DocText> = {}): DocText => ({
  ...newDocument(), runs, paras: rt.plainText(runs).split('\n').map((): ParaStyle => ({})), objects: objects as DocText['objects'], ...more,
});
const obj = (id: number, more: Partial<TextRun> = {}): TextRun => ({ ...objectRun(id, {}), ...more });
const NO_MARKUP: ReviewView = { mode: 'none' } as ReviewView;
const hides = (r: TextRun): boolean => goneInView(r, NO_MARKUP);

describe('numbers in No Markup, with a caption and a citation deleted while changes are tracked', () => {
  const refs = ['A', 'B', 'C'].map((title, i): Reference => ({ ...blankRef(), id: `r${i + 1}`, title }));
  /** Figure 1 (deleted), Figure 2, a mention of Figure 2; a citation of A (deleted), then of B; the list. */
  const reviewed = (): DocText => doc([
    { text: 'Figure ', rev: del }, obj(1, { rev: del }), { text: '. Old\n', rev: del },
    { text: 'Figure ' }, obj(2), { text: '. New\nSee ' }, obj(3), { text: ' and ' },
    obj(4, { rev: del }), obj(5), { text: '\n' }, obj(6),
  ], {
    1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 2 },
    4: { kind: 'cite', refs: ['r1'] }, 5: { kind: 'cite', refs: ['r2'] }, 6: { kind: 'bib' },
  }, { references: refs, citeStyle: 'acs-square' as never });

  it('count only what is shown, and everything in All Markup', () => {
    const t = reviewed();
    const none = fieldTexts(t, undefined, undefined, hides);
    expect(none.get(2)).toBe('1');
    expect(none.get(3)).toBe('Figure 1');
    expect(none.has(1)).toBe(false);
    expect(none.get(5)).toMatch(/1/);
    expect(bibliography(t, hides).map((e) => e.ref.id)).toEqual(['r2']);
    const all = fieldTexts(t);
    expect([all.get(1), all.get(2), all.get(3)]).toEqual(['1', '2', 'Figure 2']);
    expect(all.get(5)).toMatch(/2/);
    // as after Accept All
    const accepted = fieldTexts(decideEverywhere(t, true));
    for (const id of [2, 3, 5]) expect(none.get(id)).toBe(accepted.get(id));
  });
  it('leave out what a deleted table or note holds', () => {
    const t = doc([obj(1, { rev: del }), { text: '\n' }, obj(3)], {
      1: { kind: 'table', table: { cols: [90], head: 0, rows: [[{ runs: [obj(2), obj(4)] }]] } },
      2: { kind: 'seq', name: 'Table' }, 3: { kind: 'seq', name: 'Table' }, 4: { kind: 'cite', refs: ['r1'] },
    }, { references: refs });
    const got = fieldTexts(t, undefined, undefined, hides);
    expect(got.get(3)).toBe('1');
    expect(got.has(2)).toBe(false);
    expect(bibliography(t, hides)).toEqual([]);
  });
  it('are the ones shown on the page', () => {
    const f = new DocFile(reviewed());
    f.review = NO_MARKUP;
    expect(f.layout().fields.get(2)).toBe('1');
    f.review = { mode: 'all' } as ReviewView;
    expect(f.layout().fields.get(2)).toBe('2');
  });
  it('stay the reference manager\'s own while its text is shown: it counted every citation', () => {
    const t = reviewed();
    t.objects[5] = { kind: 'cite', refs: ['r2'], live: { text: '[2]', for: 'r2' } } as never;
    expect(citationTexts(t, hides).get(5)).toBe('[2]');
    expect(bibliography(t, hides).map((e) => e.ref.id)).toEqual(['r1', 'r2']);
  });
  it('are saved in Word and RTF files as shown, the deleted ones still with a number', async () => {
    const t = reviewed();
    const f = new DocFile(t);
    f.review = NO_MARKUP;
    f.layout();
    const gone = goneAsShown(f.t);
    expect(gone).toBeDefined();
    expect(savedFieldTexts(f.t, undefined, undefined, gone).get(1)).toBe('1');
    const deps = { picture: async () => null, gone: goneAsShown } as never;
    const xml = new TextDecoder().decode(unzipSync(await writeDocx(f.t, deps))['word/document.xml']);
    const live = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '');
    const said = [...live.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    expect(said).toContain('Figure 1. New');
    expect(said).toContain('See Figure 1');
    expect(said).not.toContain('Figure 2');
    const rtf = new TextDecoder().decode(await writeDocumentFile(f.t, 'x.rtf', deps));
    expect(rtf).not.toMatch(/Figure 2/);
    // (saved from All Markup, everything counts)
    f.review = { mode: 'all' } as ReviewView;
    f.layout();
    const whole = new TextDecoder().decode(unzipSync(await writeDocx(f.t, deps))['word/document.xml']);
    expect([...whole.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).toContain('See Figure 2');
  });
  it('kept from a manager\'s Word file saved in No Markup are not shown for all the citations', async () => {
    const t = { ...reviewed(), citeManager: 'zotero' } as DocText;
    const bytes = await writeDocx(t, { picture: async () => null, gone: () => hides } as never);
    const { doc: back } = await readDocx(bytes, { keepBibliography: () => true });
    const cites = objectsInText(back.runs).filter((id) => back.objects[id]?.kind === 'cite');
    expect(cites).toHaveLength(2);
    expect(citationTexts(back).get(cites[1])).toMatch(/2/);
    expect(citationTexts(back, hides).get(cites[1])).toMatch(/1/);
  });
});

describe('Check Chemistry\'s formatting while changes are tracked', () => {
  const make = (text: string, track = true) => new TextEditing({ runs: [{ text }], justify: 'left' }, { size: 10, track: track ? () => who : undefined } as never, (x, z) => x.length * z * 0.5, 10);
  it('is a tracked formatting change that Reject takes back', () => {
    setTrackFormatting(true);
    const ed = make('H2O and CO2');
    ed.track = () => who as never;
    ed.fix([{ start: 10, end: 11, pos: 'sub' }, { start: 1, end: 2, pos: 'sub' }] as never);
    const runs = ed.t.runs;
    expect(runs.filter((r) => r.sub && r.fmt).map((r) => r.text)).toEqual(['2', '2']);
    expect(decideFormatting(runs, false).some((r) => r.sub)).toBe(false);
    expect(decideFormatting(runs, true).filter((r) => r.sub)).toHaveLength(2);
  });
  it('is not marked with changes not tracked', () => {
    const ed = make('H2O', false);
    ed.fix([{ start: 1, end: 2, pos: 'sub' }] as never);
    expect(ed.t.runs.some((r) => r.fmt)).toBe(false);
    expect(ed.t.runs.find((r) => r.sub)?.text).toBe('2');
  });
  it('takes one pass however many places it changes', () => {
    const n = 6000;
    const ed = make('H2O '.repeat(n), false);
    const t0 = performance.now();
    ed.fix(Array.from({ length: n }, (_v, i) => ({ start: 4 * i + 1, end: 4 * i + 2, pos: 'sub' })) as never);
    // (one pass takes a fraction of a second; one for each place took most of a minute)
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(ed.t.runs.filter((r) => r.sub)).toHaveLength(n);
  });
});

describe('Combine with a formatting change the reviewer tracked', () => {
  const look = fmtText({ ...who, old: {} } as never);
  it('keeps it as a change to accept or reject', () => {
    const base = doc([{ text: 'Dried in vacuo overnight.' }]);
    const theirs = doc([{ text: 'Dried ' }, { text: 'in vacuo', italic: true, fmt: look }, { text: ' overnight.' }]);
    const { doc: got } = combineDocuments(base, theirs, { author: 'Researcher' });
    const run = got.runs.find((r) => r.text === 'in vacuo')!;
    expect([run.italic, !!run.fmt]).toEqual([true, true]);
    expect(decideFormatting(got.runs, false).some((r) => r.italic)).toBe(false);
    expect(rt.plainText(got.runs)).toBe('Dried in vacuo overnight.');
  });
  it('keeps it in a table cell too, and leaves text no one formatted alone', () => {
    const cell = (runs: TextRun[]) => doc([{ text: 'T\n' }, obj(1)], { 1: { kind: 'table', table: { cols: [90], head: 0, rows: [[{ runs }]] } } });
    const { doc: got } = combineDocuments(cell([{ text: 'in vacuo' }]), cell([{ text: 'in vacuo', italic: true, fmt: look }]), { author: 'Researcher' });
    const id = objectsInText(got.runs)[0];
    const run = (got.objects[id] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[0][0].runs[0];
    expect([run.italic, !!run.fmt]).toEqual([true, true]);
    expect(combineDocuments(doc([{ text: 'a' }]), doc([{ text: 'a' }]), { author: 'Researcher' }).doc.runs.some((r) => r.fmt)).toBe(false);
  });
});

describe('comparing when a caption number a reference goes to was replaced', () => {
  const make = (switches?: string) => doc([{ text: 'Figure ' }, obj(1), { text: '. Yields\nSee ' }, obj(2), { text: ' here.' }], {
    1: { kind: 'seq', name: 'Figure', ...(switches ? { switches } : {}) }, 2: { kind: 'ref', target: 1 },
  });
  for (const [name, run] of [['Compare', compareDocuments], ['Combine', combineDocuments]] as const) {
    it(`${name}: the reference still finds its caption after Accept All and after Reject All`, () => {
      const { doc: got } = run(make(), make('\\r 5'), { author: 'Researcher' });
      for (const accept of [true, false]) {
        const t = decideEverywhere(got, accept);
        const ref = objectsInText(t.runs).find((id) => t.objects[id]?.kind === 'ref')!;
        expect(fieldTexts(t).get(ref)).toMatch(/^Figure \d+$/);
        expect(rt.plainText(t.runs)).toBe('Figure \uFFFC. Yields\nSee \uFFFC here.');
      }
    });
  }
  it('leaves a reference whose caption did not change untracked', () => {
    expect(compareDocuments(make(), make(), { author: 'Researcher' }).changes).toBe(0);
  });
});

describe('a Zotero citation that names its item without the item\'s details', () => {
  it('leaves the reference it is linked to as it was', () => {
    const uri = 'http://zotero.org/users/local/abc/items/EXAMPLE1';
    const had: Reference = { ...blankRef(), id: 'r1', title: 'NMR Chemical Shifts of Trace Impurities', authors: ['Fulmer, Gregory R.'], year: '2010', live: { app: 'zotero', id: '7', uris: [uri], item: { id: 7, title: 'NMR Chemical Shifts of Trace Impurities' } } as never };
    const code = (item: object) => `ITEM CSL_CITATION ${JSON.stringify({ citationID: 'x', citationItems: [{ id: 7, uris: [uri], ...item }] })}`;
    for (const item of [{}, { itemData: {} }, { itemData: { id: 7, type: 'article-journal' } }, { itemData: null }]) {
      const got = citationFromCode(code(item), [had])!;
      expect(got.ids).toEqual(['r1']);
      expect(got.list.find((r) => r.id === 'r1')!.title).toBe(had.title);
      expect(got.list.find((r) => r.id === 'r1')!.authors).toEqual(had.authors);
    }
    // (one with details still brings the reference up to date)
    expect(citationFromCode(code({ itemData: { id: 7, type: 'article-journal', title: 'A New Title' } }), [had])!.list[0].title).toBe('A New Title');
  });
});

describe('an equation as plain text, as in a table cell', () => {
  it('keeps what a root, an accent, a limit and a longer script say', () => {
    expect(mathText('\\sqrt[3]{x}')).toBe('√[3](x)');
    expect(mathText('\\sqrt{x}')).toBe('√(x)');
    expect(mathText('\\bar{x}')).toBe('x\u0305');
    expect(mathText('\\overline{AB}')).not.toBe('AB');
    expect(mathText('x^{n+1}')).toBe('x^(n + 1)');
    expect(mathText('x^2')).toBe('x^2');
    expect(mathText('')).toBe('');
  });
});

describe('Convert Text to Table with a very wide line', () => {
  const many = (n: number) => Array.from({ length: n }, (_v, i) => `c${i}`).join(',');
  it('makes 63 columns at most, the last with the rest of the line', () => {
    const t = doc([{ text: `${many(5000)}\na,b` }]);
    const got = textToTable(t, 0, 1, { sep: 'comma', width: 400 } as never)!;
    const made = Object.values((got as unknown as { t?: DocText; doc?: DocText }).t?.objects ?? (got as unknown as DocText).objects).find((o) => o.kind === 'table') as { table: { cols: number[]; rows: { runs: TextRun[] }[][] } };
    expect(made.table.cols).toHaveLength(63);
    expect(made.table.rows.every((r) => r.length === 63)).toBe(true);
    const last = rt.plainText(made.table.rows[0][62].runs);
    expect(last.startsWith('c62,c63,')).toBe(true);
    expect(last.endsWith('c4999')).toBe(true);
    expect(rt.plainText(made.table.rows[1][1].runs)).toBe('b');
  });
});

describe('a paragraph moved to the next page for its footnote', () => {
  it('is on that page for the contents, bookmarks and links', () => {
    for (let lines = 30; lines < 60; lines++) {
      const runs: TextRun[] = [{ text: 'x\n'.repeat(lines) + 'Noted' }, obj(1), { text: '\nEnd' }];
      const t = doc(runs, { 1: { kind: 'note', runs: [{ text: 'Long note. '.repeat(120) }], paras: [{}] } });
      const lay = layouter().layout(t);
      for (const p of [lines, lines + 1]) {
        const first = lay.text.lines.findIndex((l) => l.para === p);
        const page = lay.pages.findIndex((g) => first >= g.first && first < g.end);
        expect([lines, p, lay.paraTops[p].page]).toEqual([lines, p, page]);
      }
    }
  });
});

describe('grouped figures copied and pasted', () => {
  const pic = (group?: number): DocObject => ({ kind: 'picture', src: 'data:,', w: 10, h: 10, float: { wrap: 'square', x: 0, y: 0, ...(group ? { group } : {}) } }) as never;
  it('are a group of their own, apart from the ones they were copied from', () => {
    const t = doc([obj(1), obj(2)], { 1: pic(1), 2: pic(1) });
    const { ids, objects } = pastedObjects(t, { 1: pic(1), 2: pic(1) }, true);
    const groups = [...ids.values()].map((id) => floatOf(objects[id])?.group);
    expect(groups[0]).toBeDefined();
    expect(groups[0]).toBe(groups[1]);
    expect(groups[0]).not.toBe(1);
  });
  it('leave the group when copied alone, and two groups stay two', () => {
    const t = doc([obj(1), obj(2)], { 1: pic(1), 2: pic(1) });
    const one = pastedObjects(t, { 1: pic(1) }, true);
    expect(floatOf(one.objects[[...one.ids.values()][0]])!.group).toBeUndefined();
    const two = pastedObjects(t, { 1: pic(1), 2: pic(1), 3: pic(2), 4: pic(2) }, false);
    const g = [1, 2, 3, 4].map((id) => floatOf(two.objects[two.ids.get(id)!])!.group);
    expect(g[0]).toBe(g[1]);
    expect(g[2]).toBe(g[3]);
    expect(new Set([1, g[0], g[2]]).size).toBe(3);
  });
});

describe('Use SI Value after the table\'s rows moved', () => {
  const view: SiView = {
    title: 'Example SI', pages: new Map(),
    targets: [{ key: 'c1', kind: 'compound', label: '2a', caption: 'Aspirin', mark: 'm1' }, { key: 'c2', kind: 'compound', label: '2b', caption: 'Caffeine', mark: 'm2' }],
    data: new Map([['c1', { yield: '85' }], ['c2', { yield: '90' }]]),
  } as never;
  // (bold, as a compound's number is written)
  const row = (id: string, y: string) => [{ runs: [{ text: id, bold: true }] }, { runs: [{ text: y }] }];
  const make = (...rows: ReturnType<typeof row>[]): DocText => doc([{ text: 'T\n' }, obj(1)], { 1: { kind: 'table', table: { cols: [90, 90], head: 1, rows: [row('Compound', 'Yield (%)'), ...rows] } } });
  it('does not put one compound\'s yield in another\'s row', () => {
    const t = make(row('2a', '80'), row('2b', '80'));
    const f = checkAgainstSi(t, view).find((x) => x.key === 'c1' && x.at)!;
    expect(f).toBeDefined();
    expect(useSiValue(t, f)).not.toBeNull();
    expect(useSiValue(make(row('2b', '80'), row('2a', '80')), f)).toBeNull();
    // (the row deleted)
    expect(useSiValue(make(row('2b', '80')), f)).toBeNull();
    // (another cell typed in: still the compound's row)
    expect(useSiValue(make(row('2a', '80'), row('2b', '95')), f)).not.toBeNull();
  });
});
