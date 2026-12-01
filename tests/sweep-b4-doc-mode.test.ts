// @vitest-environment jsdom
//
// Batch 4 sweep of Document mode, the parts that need the document window.
import { describe, it, expect, vi } from 'vitest';
import { docMode, type } from './doc-mode-harness';
import { objectRun } from '../src/document/document';

type Private = { startCell(id: number, r: number, c: number): boolean; view: { scroller: HTMLElement }; objectAt: () => number | null; editChart(id: number): void; openEmbedded(id: number): Promise<void> };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('double-clicking a chart or embedded file in a table cell', () => {
  for (const [what, extra, method] of [['a chart', { chart: {} }, 'editChart'], ['an embedded file', { embed: {} }, 'openEmbedded']] as const) {
    it(`opens ${what} as it does in the text`, async () => {
      const table = { cols: [100], rows: [[{ runs: [{ text: 'Cell ' }, objectRun(3, {})] }]], head: 0, lines: 'grid' };
      const { dm, f } = await docMode({
        runs: [{ text: 'Before.\n' }, objectRun(2, {})], paras: [{}, {}],
        objects: { 2: { kind: 'table', table }, 3: { kind: 'picture', src: PNG, w: 50, h: 30, px: { w: 1, h: 1 }, ...extra } } as never,
      });
      const p = dm as never as Private;
      expect(p.startCell(2, 0, 0)).toBe(true);
      expect(f.box?.cell).toBeTruthy();
      p.objectAt = () => 3;
      const opened = vi.fn();
      (p as unknown as Record<string, unknown>)[method] = opened;
      p.view.scroller.dispatchEvent(new MouseEvent('dblclick', { clientX: 10, clientY: 10, button: 0, bubbles: true, cancelable: true }));
      expect(opened).toHaveBeenCalledWith(3);
    }, 60000);
  }
});

describe('Zotero citation inserted in a table cell', () => {
  it('does not leave superscript on for the text typed next in the cell', async () => {
    const FULMER = { id: 1234, type: 'article-journal', title: 'A paper', author: [{ family: 'Fulmer', given: 'Gregory R.' }], issued: { 'date-parts': [[2010]] } };
    const code = `ITEM CSL_CITATION ${JSON.stringify({ citationID: 'cit1', properties: { formattedCitation: '1', plainCitation: '1', noteIndex: 0 }, citationItems: [{ id: 1234, uris: ['http://zotero.org/users/1/items/ABCD1234'], itemData: FULMER }], schema: 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json' })}`;
    const D = 'doc-1';
    let field = '';
    const steps: ((last: unknown) => [string, unknown[]])[] = [
      () => ['Application.getActiveDocument', []],
      () => ['Document.getDocumentData', [D]],
      () => ['Document.setDocumentData', [D, '<data data-version="3"><prefs><pref name="fieldType" value="Http"/></prefs></data>']],
      () => ['Document.canInsertField', [D, 'Http']],
      () => ['Document.cursorInField', [D, 'Http']],
      () => ['Document.insertField', [D, 'Http', 0]],
      (last) => { field = (last as { id: string }).id; return ['Field.setCode', [D, field, 'TEMP']]; },
      () => ['Document.getFields', [D, 'Http']],
      () => ['Field.setCode', [D, field, code]],
      () => ['Field.setText', [D, field, '<sup>1</sup>', false]],
      () => ['Document.activate', [D]],
      () => ['Document.complete', [D]],
    ];
    let i = 0;
    const zoteroPost = async (endpoint: string, body: string) => {
      let last: unknown = null;
      if (endpoint === 'respond') last = JSON.parse(body);
      const [command, args] = steps[i++](last);
      return { status: 200, text: JSON.stringify({ command, arguments: args }) };
    };
    const table = { cols: [100], rows: [[{ runs: [{ text: 'Cell' }] }]], head: 0, lines: 'grid' };
    const { dm, f } = await docMode({ runs: [{ text: 'Before.\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never }, { zoteroPost });
    (dm as never as Private).startCell(2, 0, 0);
    expect(f.textEd.typingStyle().sup).toBeFalsy();
    await (dm as never as { zotero(c: string): Promise<void> }).zotero('addEditCitation');
    expect(i).toBe(steps.length);
    expect(f.box?.cell).toBeTruthy();
    expect(f.textEd.typingStyle().sup).toBeFalsy();
  }, 60000);
});

describe('spelling, grammar and chemistry checks', () => {
  type Checks = { checksAll(): { spell: [number, number][]; issues: { start: number; end: number }[] } };
  const del = 'del|Researcher|2026-01-01T00:00:00Z';
  it('do not read text tracked as deleted', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Dried over ' }, { text: 'CO2', rev: del }, { text: ' sieves. CO2' }], paras: [{}] });
    const text = f.t.runs.map((r) => r.text).join('');
    const got = (dm as never as Checks).checksAll().issues.map((i) => [i.start, i.end]);
    // CO2 typed plain is a formula without subscripts: the one that is still text, not the deleted one
    expect(got).toEqual([[text.lastIndexOf('CO2'), text.lastIndexOf('CO2') + 3]]);
  }, 60000);
});

describe('Cut on a blank figure', () => {
  it('keeps the figure when nothing could be copied', async () => {
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const copyDrawing = vi.fn(async () => 'There is nothing to copy.');
    const { f, ta } = await docMode({ runs: [{ text: 'See ' }, objectRun(5, {}), { text: ' here.' }], paras: [{}], objects: { 5: { kind: 'drawing', contents: empty } } as never }, { copyDrawing });
    f.ed.select(4, 5);
    const e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: vi.fn() } });
    ta.dispatchEvent(e);
    expect(f.t.runs.some((r) => r.obj === 5)).toBe(true);
    expect(f.t.runs.map((r) => r.text).join('')).toContain('￼');
  }, 60000);
});

describe('Find and Replace changing only the look', () => {
  it('is a tracked formatting change when changes are tracked', async () => {
    const { DocFile } = await import('../src/document/doc-file');
    const { DocFind } = await import('../src/ui/doc-find');
    const { newDocument } = await import('../src/document/document');
    const f = new DocFile({ ...newDocument(), track: true, runs: [{ text: 'Dried in vacuo overnight.' }], paras: [{}] } as never);
    const parent = document.createElement('div');
    document.body.append(parent);
    const find = new DocFind(parent, { file: () => f, focus: () => {}, flash: () => {}, redraw: () => {} });
    find.show(true);
    (parent.querySelector('.df-find') as HTMLInputElement).value = 'in vacuo';
    find.refresh();
    (parent.querySelector('[data-look="italic"]') as HTMLButtonElement).click();
    (parent.querySelector('[data-act="all"]') as HTMLButtonElement).click();
    const italic = f.t.runs.find((r) => r.italic)!;
    expect(italic.text).toBe('in vacuo');
    expect(italic.fmt).toBeTruthy();
    // the text itself is as it was
    expect(f.t.runs.map((r) => r.text).join('')).toBe('Dried in vacuo overnight.');
  });
});

describe('Changing the columns of an index', () => {
  it('keeps the page numbering restart of the section break it is in', async () => {
    const { newDocument } = await import('../src/document/document');
    const page = newDocument().page;
    const { dm, f } = await docMode({
      runs: [{ text: 'Before\nIndex\nAfter' }],
      paras: [{}, { section: { kind: 'continuous', page: { ...page, cols: 2 }, restart: 5 } }, { section: { kind: 'continuous', page } }] as never,
    });
    const ui = (dm as never as { indexes: { setColumns(f: unknown, para: number, cols: number): void } }).indexes;
    ui.setColumns(f, 1, 3);
    expect(f.t.paras[1].section).toMatchObject({ kind: 'continuous', restart: 5, page: { cols: 3 } });
    ui.setColumns(f, 1, 1);
    expect(f.t.paras[1].section).toMatchObject({ restart: 5 });
  }, 60000);

  it('keeps the header, footer and numbering restart of a Next Page section it starts', async () => {
    const { newDocument } = await import('../src/document/document');
    const doc = newDocument();
    const hf = { ...doc.hf, first: false };
    const { dm, f } = await docMode({
      runs: [{ text: 'Before\nIndex\nAfter' }],
      paras: [{}, { section: { kind: 'nextPage', page: doc.page, hf, restart: 7 } }, {}] as never,
    });
    const ui = (dm as never as { indexes: { setColumns(f: unknown, para: number, cols: number): void } }).indexes;
    ui.setColumns(f, 1, 2);
    expect(f.t.paras[1].section).toMatchObject({ kind: 'nextPage', restart: 7, hf, page: { cols: 2 } });
    // the paragraph after the index goes back to the page's one column
    expect(f.t.paras[2].section).toMatchObject({ kind: 'continuous' });
    expect(f.t.paras[2].section?.page?.cols).toBeUndefined();
    ui.setColumns(f, 1, 1);
    expect(f.t.paras[1].section).toMatchObject({ kind: 'nextPage', restart: 7, hf });
    expect(f.t.paras[1].section?.page?.cols).toBeUndefined();
    expect(f.t.paras[2].section).toBeUndefined();
  }, 60000);
});

describe('Applying a paragraph border to several paragraphs', () => {
  it('changes the document once, not once per paragraph', async () => {
    const { DocParagraphUI } = await import('../src/ui/doc-paragraph-ui');
    const { f } = await docMode({ runs: [{ text: 'One\nTwo\nThree\nFour' }], paras: [{}, {}, {}, {}] });
    let changes = 0;
    const was = f.ed.onChange;
    f.ed.onChange = (k) => { if (k === 'text') changes++; was(k); };
    const ui = new DocParagraphUI({ file: () => f, ed: () => f.ed, table: () => null, setTable: () => {}, flash: () => {}, focus: () => {} });
    f.ed.select(0, f.ed.text.length);
    ui.border('bottom');
    expect(f.t.paras.every((p) => p.border)).toBe(true);
    expect(changes).toBe(1);
  }, 60000);
});

describe('Use SI Value', () => {
  const finding = { level: 'problem', key: 'k', id: '2a', what: 'yield', manuscript: '92', si: '85', where: '', message: '', at: { table: 2, row: 0, col: 1, start: 0, end: 2 } } as const;
  const table = { cols: [100, 100], rows: [[{ runs: [{ text: '2a' }] }, { runs: [{ text: '92' }] }]], head: 0, lines: 'grid' };
  const cellText = (f: { t: { objects: Record<number, unknown> } }) => ((f.t.objects[2] as { table: { rows: { runs: { text: string }[] }[][] } }).table.rows[0][1].runs.map((r) => r.text).join(''));

  it('finishes typing in the cell first, so the cell\'s editor does not write the old value back', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Before.\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    (dm as never as Private).startCell(2, 0, 1);
    expect(f.box?.cell).toBeTruthy();
    const ui = (dm as never as { siUi: { useSiValue(x: unknown): boolean } }).siUi;
    expect(ui.useSiValue(finding)).toBe(true);
    expect(f.box).toBeNull();
    expect(cellText(f)).toBe('85');
    type(ta, 'x');
    expect(cellText(f)).toBe('85');
  }, 60000);

  it('does not splice into other characters when the cell was changed since the check', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Before.\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table: { ...table, rows: [[{ runs: [{ text: '2a' }] }, { runs: [{ text: 'about 7 g' }] }]] } } } as never });
    const ui = (dm as never as { siUi: { useSiValue(x: unknown): boolean } }).siUi;
    expect(ui.useSiValue(finding)).toBe(false);
    expect(cellText(f)).toBe('about 7 g');
  }, 60000);
});

describe('Thesaurus', () => {
  it('sends nothing when more than one word is selected', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Dissolve the sample in warm water.' }], paras: [{}] });
    const fetched = vi.fn(async () => new Response('[]'));
    vi.stubGlobal('fetch', fetched);
    try {
      f.ed.select(0, f.ed.text.length);
      await (dm as never as { proofing: { lookUp(): Promise<void> } }).proofing.lookUp();
      expect(fetched).not.toHaveBeenCalled();
      // one word is looked up, and only it is sent
      f.ed.select(0, 8);
      await (dm as never as { proofing: { lookUp(): Promise<void> } }).proofing.lookUp();
      expect(fetched.mock.calls.length).toBeGreaterThan(0);
      for (const c of fetched.mock.calls as unknown as [string][]) expect(c[0]).toContain('=dissolve&');
    } finally { vi.unstubAllGlobals(); }
  }, 60000);
});

describe('an embedded file saved in its program', () => {
  it('does not put its file over another one the object holds by the time its picture is made', async () => {
    const embed = (data: string) => ({ prog: 'Excel.Sheet.12', part: 'package', ext: 'xlsx', data, name: 'book.xlsx' });
    let made!: (p: { src: string; w: number; h: number }) => void;
    const objectPicture = () => new Promise((res) => { made = res as typeof made; });
    const { dm, f } = await docMode({
      runs: [{ text: 'See ' }, objectRun(2, {})], paras: [{}],
      objects: { 2: { kind: 'picture', src: PNG, w: 50, h: 30, px: { w: 1, h: 1 }, embed: embed('data:application/octet-stream;base64,AAAA') } } as never,
    }, { objectPicture });
    const saving = (dm as never as { objectSaved(f: unknown, id: number, name: string, bytes: Uint8Array): Promise<void> }).objectSaved(f, 2, 'book.xlsx', new Uint8Array([1, 2, 3]));
    // meanwhile the object takes another file
    const other = embed('data:application/octet-stream;base64,BBBB');
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 2: { ...(f.t.objects[2] as object), embed: other } } } as never, 'Replace file');
    made({ src: PNG, w: 60, h: 40 });
    await saving;
    expect((f.t.objects[2] as { embed: { data: string } }).embed.data).toBe(other.data);
  }, 60000);

  it('keeps the file of the save that started last when two saves finish out of order', async () => {
    const embed = (data: string) => ({ prog: 'Excel.Sheet.12', part: 'package', ext: 'xlsx', data, name: 'book.xlsx' });
    const made: Array<(p: { src: string; w: number; h: number }) => void> = [];
    const objectPicture = () => new Promise((res) => { made.push(res as never); });
    const { dm, f } = await docMode({
      runs: [{ text: 'See ' }, objectRun(2, {})], paras: [{}],
      objects: { 2: { kind: 'picture', src: PNG, w: 50, h: 30, px: { w: 1, h: 1 }, embed: embed('data:application/octet-stream;base64,AAAA') } } as never,
    }, { objectPicture });
    const save = (dm as never as { objectSaved(f: unknown, id: number, name: string, bytes: Uint8Array): Promise<void> }).objectSaved.bind(dm, f, 2, 'book.xlsx');
    const first = save(new Uint8Array([1, 1, 1]));
    const second = save(new Uint8Array([2, 2, 2]));
    // the first save's picture comes back before the second's
    made[0]({ src: PNG, w: 60, h: 40 });
    await first;
    made[1]({ src: PNG, w: 70, h: 50 });
    await second;
    const o = f.t.objects[2] as { embed: { data: string }; w: number };
    expect(o.w).toBe(70);
    expect(atob(o.embed.data.split(',')[1])).toBe(String.fromCharCode(2, 2, 2));
  }, 60000);
});

describe('the Spelling and Grammar pane stepping on', () => {
  it('does not look through the whole text again at every step', async () => {
    const { DocProofingUI } = await import('../src/ui/doc-proofing-ui');
    const { DocFile } = await import('../src/document/doc-file');
    const { newDocument } = await import('../src/document/document');
    const text = Array.from({ length: 40 }, (_v, i) => `wrd${i}`).join(' ');
    const f = new DocFile({ ...newDocument(), runs: [{ text }], paras: [{}] } as never);
    const spell: [number, number][] = [];
    for (let at = 0; at < text.length;) { const end = text.indexOf(' ', at) < 0 ? text.length : text.indexOf(' ', at); spell.push([at, end]); at = end + 1; }
    let looked = 0;
    (spell as unknown as { [Symbol.iterator]: () => Iterator<unknown> })[Symbol.iterator] = function* () { looked++; yield* Array.prototype[Symbol.iterator].call(this); } as never;
    const checks = { spell, issues: [] };
    const shown: number[] = [];
    const host = { file: () => f, speller: () => null, checks: () => checks, addWord() {}, ignoreWord() {}, show: (a: number) => { shown.push(a); }, flash() {}, focus() {} };
    const ui = new DocProofingUI(host as never);
    ui.grammar = false;
    ui.spelling();
    for (let i = 0; i < 30; i++) [...document.querySelectorAll<HTMLButtonElement>('.proof-pane button')].find((b) => b.textContent === 'Ignore Once')!.click();
    // every word was stopped at in turn, and the list was made once
    expect(shown).toHaveLength(31);
    expect(shown.slice(0, 3)).toEqual([0, 5, 10]);
    expect(looked).toBe(1);
  }, 60000);
});
