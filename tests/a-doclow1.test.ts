// @vitest-environment jsdom
//
// Document mode's comment cards, Find, index, inserts, tables, pages, Navigation pane, Styles panel
// and paragraph windows: one batch of review findings, run in the document window where it matters
// (each describe block names what was wrong).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, newParaStyle, objectRun, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { protection, type ProtectKind } from '../src/document/protect';
import { revText } from '../src/document/revisions';
import { addBookmark } from '../src/document/bookmarks';
import type { QuickPart } from '../src/document/quick-parts';
import type { Contents, ParaStyle } from '../src/model';
import type { DocumentMode } from '../src/ui/doc-mode';
import { askEquation } from '../src/ui/equation-dialog';
import { threadCard } from '../src/ui/comment-cards';
import { FigureOffer, proposeFigures } from '../src/ui/doc-figure-offer';
import type { DocView } from '../src/ui/doc-view';
import * as rt from '../src/richtext';

vi.setConfig({ testTimeout: 60000 });
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

const tick = () => new Promise((r) => setTimeout(r, 0));
const frames: FrameRequestCallback[] = [];
const frame = () => { for (const f of frames.splice(0)) f(0); };
beforeEach(() => { frames.length = 0; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f)); });
afterEach(() => { vi.unstubAllGlobals(); for (const d of document.querySelectorAll('dialog')) d.remove(); });

/** The private parts of a Document mode the tests work. */
interface Parts {
  view: DocView; finder: { show(replace: boolean): void }; comments: import('../src/ui/doc-comments').DocComments;
  indexes: import('../src/ui/doc-index-ui').DocIndexUI; inserts: import('../src/ui/doc-insert-ui').DocInsertUI;
  tables: import('../src/ui/doc-tables-ui').DocTablesUI; proofing: import('../src/ui/doc-proofing-ui').DocProofingUI;
  paragraphs: import('../src/ui/doc-paragraph-ui').DocParagraphUI; navFound: { q: string } | null;
  startCell(id: number, r: number, c: number): boolean;
}
const parts = (dm: DocumentMode) => dm as unknown as Parts;

/** The window that is open: its box for a field, and its OK button pressed. */
const box = (name: string) => document.querySelector<HTMLInputElement>(`dialog [data-field="${name}"] :is(input, select, textarea)`)!;
const choose = (name: string, value: string) => { const b = box(name); b.value = value; for (const e of ['input', 'change']) b.dispatchEvent(new Event(e, { bubbles: true })); };
const ok = async () => { document.querySelector<HTMLFormElement>('dialog form')!.requestSubmit(); await tick(); await tick(); };

/** A document window, with what it says kept, protected (when asked) once its text is in. */
async function open(t: Partial<DocText>, protect?: ProtectKind, calls: Record<string, unknown> = {}) {
  const said: string[] = [];
  const got = await docMode({ ...t, ...(protect ? { protect: protection(protect, '') } : {}) }, { flash: (m: string) => { said.push(m); }, ...calls });
  return { ...got, p: parts(got.dm), said };
}
/** Only the reason the change was refused was said. */
const refusedOnly = (said: string[]) => { expect(said).toHaveLength(1); expect(said[0]).toMatch(/^This document is protected/); };

const key = (el: Element, k: string, more: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }); el.dispatchEvent(e); return e; };

describe('Input-method words', () => {
  const card = (rich: boolean, people?: string[]) => {
    const edit = vi.fn(), cancelNew = vi.fn();
    const el = threadCard({ author: 'Researcher', date: '2026-12-01T10:00:00Z', text: '' }, { active: true, editing: true, rich, people, actions: { edit, cancelNew } as never });
    document.body.append(el);
    return { el, input: el.querySelector<HTMLElement>('.cmt-input')!, edit, cancelNew };
  };
  it('accepted with Enter do not close the equation window', async () => {
    const got = vi.fn();
    void askEquation({ tex: 'x', font: 'Arial', ok: 'Insert' }).then(got);
    const ta = document.querySelector<HTMLTextAreaElement>('dialog textarea')!;
    for (const how of [{ isComposing: true }, { keyCode: 229 }]) expect(key(ta, 'Enter', how).defaultPrevented).toBe(false);
    await tick();
    expect(got).not.toHaveBeenCalled();
    key(ta, 'Enter');
    await tick();
    expect(got).toHaveBeenCalledWith(expect.objectContaining({ tex: 'x' }));
  });
  it('accepted with Enter do not save and close a comment', () => {
    for (const rich of [true, false]) for (const how of [{ isComposing: true }, { keyCode: 229 }]) {
      const c = card(rich);
      if (c.input instanceof HTMLTextAreaElement) c.input.value = 'にほん';
      key(c.input, 'Enter', how);
      key(c.input, 'Escape', how);
      expect(c.edit).not.toHaveBeenCalled();
      expect(c.cancelNew).not.toHaveBeenCalled();
      key(c.input, 'Enter');
      expect(c.edit.mock.calls.length + c.cancelNew.mock.calls.length).toBe(1);
      c.el.remove();
    }
  });
  it('accepted with Enter do not pick an @mention', () => {
    const c = card(false, ['Researcher', 'Reviewer']);
    const ta = c.input as HTMLTextAreaElement;
    ta.value = '@Re';
    ta.setSelectionRange(3, 3);
    ta.dispatchEvent(new Event('input'));
    expect(c.el.querySelector<HTMLElement>('.cmt-mentions')!.hidden).toBe(false);
    key(ta, 'Enter', { isComposing: true });
    expect(ta.value).toBe('@Re');
    expect(c.edit).not.toHaveBeenCalled();
    key(ta, 'Enter');
    expect(ta.value).toBe('@Researcher ');
  });
  it('accepted with Enter in Find and Replace replace nothing, and in the Navigation pane go nowhere', async () => {
    const { p, f, dm } = await open({ runs: [{ text: 'ether and ether' }], paras: [{}] });
    p.finder.show(true);
    const find = document.querySelector<HTMLInputElement>('.df-find')!, with_ = document.querySelector<HTMLInputElement>('.df-with')!;
    find.value = 'ether';
    find.dispatchEvent(new Event('input'));
    with_.value = 'THF';
    key(with_, 'Enter', { isComposing: true });
    expect(f.ed.text).toBe('ether and ether');
    key(with_, 'Enter');
    expect(f.ed.text).toBe('THF and ether');
    dm.run('nav-pane');
    const search = document.querySelector<HTMLInputElement>('#doc-nav input')!;
    search.value = 'ether';
    search.dispatchEvent(new Event('input'));
    f.ed.setCaret(0);
    key(search, 'Enter', { isComposing: true });
    expect(f.ed.end).toBe(0);
    key(search, 'Enter');
    expect(f.ed.text.slice(f.ed.start, f.ed.end)).toBe('ether');
  });
});

describe('Comments in a protected document', () => {
  const thread = { author: 'Researcher', date: '2026-12-01T10:00:00Z', text: 'Check this' };
  const doc = { runs: [{ text: 'Some ' }, { text: 'words', cmt: '1' }, { text: ' here' }], paras: [{}], comments: { 1: thread } };
  it('a refused New Comment leaves the cards following the cursor', async () => {
    const { p, f } = await open(doc, 'readOnly', { reviewName: () => 'Researcher', askName: async () => 'Researcher' });
    const { setReviewAuthor } = await import('../src/document/revisions');
    setReviewAuthor('Researcher');
    try {
      f.ed.select(0, 4);
      await p.comments.add();
      expect(Object.keys(f.t.comments ?? {})).toEqual(['1']);
      expect(p.comments.active).toBeNull();
      f.ed.setCaret(7);
      expect(p.comments.active).toBe(1);
    } finally { setReviewAuthor(''); }
  });
  it('a refused delete keeps the comment the one looked at', async () => {
    const { p, f } = await open(doc, 'readOnly');
    f.ed.setCaret(7);
    p.comments.remove();
    expect(p.comments.active).toBe(1);
  });
});

const amine: Contents = {
  atoms: [{ id: 1, x: 0, y: 0, z: 7, label: 'NH2', charge: 0, isotope: 0, just: 'auto' }, { id: 2, x: 14, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }],
  bonds: [{ id: 3, a1: 1, a2: 2, order: 1, display: 'solid', dpos: 'auto' }], captions: [], arrows: [], shapes: [],
};
const withAmine = { runs: [{ text: 'Before\n' }, objectRun(1, {}), { text: '\nAfter' }], paras: [{}, {}, {}], objects: { 1: { kind: 'drawing' as const, contents: amine } } };

describe('Preview Figures while the document changes', () => {
  const frameOf = (f: DocFile) => (f.t.objects[1] as { frame?: { x: number; y: number; w: number; h: number } }).frame;
  const convert = async () => { [...document.querySelectorAll<HTMLButtonElement>('.figure-offer button')].find((b) => b.textContent === 'Convert to Figures')!.click(); for (let i = 0; i < 100 && !document.querySelector<HTMLElement>('.figure-offer')!.hidden; i++) await new Promise((r) => setTimeout(r, 20)); await tick(); };
  it('the figure\'s area stays round its structure when text above it is typed or undone', async () => {
    const plain = await open(withAmine);
    plain.dm.run('make-figures');
    await convert();
    const want = frameOf(plain.f)!;
    expect(want).toBeTruthy();
    const { dm, f, p } = await open(withAmine);
    dm.run('make-figures');
    const y = p.view.proposals![0].rect.y1;
    f.ed.setCaret(0);
    f.ed.type('One\nTwo\nThree\n');
    expect(p.view.proposals![0].rect.y1).toBeGreaterThan(y + 20);
    await convert();
    const got = frameOf(f)!;
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(got[k] - want[k]), k).toBeLessThan(0.03);
  }, 60000);
  it('what is typed the moment after Convert to Figures does not move the figure\'s area', async () => {
    const plain = await open(withAmine);
    plain.dm.run('make-figures');
    await convert();
    const want = frameOf(plain.f)!;
    const { dm, f } = await open(withAmine);
    dm.run('make-figures');
    const offer = (dm as unknown as { figureOffer: FigureOffer }).figureOffer;
    const edited = offer.edited.bind(offer);
    let typed = false;
    offer.edited = () => { edited(); if (!typed) { typed = true; queueMicrotask(() => { offer.edited = () => {}; f.ed.setCaret(0); f.ed.type('One\nTwo\nThree\n'); }); } };
    await convert();
    expect(f.ed.text.startsWith('One\nTwo\nThree\n')).toBe(true);
    const got = frameOf(f)!;
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(got[k] - want[k]), k).toBeLessThan(0.03);
  }, 60000);
  it('keeps an edge dragged and a figure left out, and goes when the structure goes', async () => {
    const { dm, f, p } = await open(withAmine);
    dm.run('make-figures');
    const offer = (dm as unknown as { figureOffer: FigureOffer }).figureOffer;
    p.view.zoom = 1;
    const before = p.view.proposals![0].rect;
    offer.down({ x: before.x2, y: (before.y1 + before.y2) / 2 });
    offer.move({ x: before.x2 + 30, y: (before.y1 + before.y2) / 2 });
    offer.up();
    (offer as unknown as { proposals: { on: boolean }[] }).proposals[0].on = false;
    f.ed.setCaret(0);
    f.ed.type('One\nTwo\n');
    const now = p.view.proposals![0];
    expect(now.rect.x2 - now.rect.x1).toBeCloseTo(before.x2 - before.x1 + 30, 5);
    expect(now.on).toBe(false);
    const at = f.ed.text.indexOf('￼');
    f.ed.replace(at, at + 1, []);
    expect(offer.previewing).toBe(false);
    expect(p.view.proposals).toBeNull();
  }, 60000);
  it('Don\'t Ask for This File says so only when a protected document let it', () => {
    const said: string[] = [];
    const pane = document.createElement('div');
    const offer = new FigureOffer(pane, { view: () => ({ zoom: 1, proposals: null }) as never, apply: () => false, redraw: () => {}, flash: (m) => said.push(m) });
    const f = new DocFile({ ...newDocument(), ...withAmine } as DocText);
    expect(proposeFigures(f)).toHaveLength(1);
    offer.opened(f);
    pane.querySelectorAll('button')[1].click();
    expect(said).toEqual([]);
  });
});

describe('Find and Replace in a protected document', () => {
  it('Replace All says only why nothing was replaced', async () => {
    const { p, f, said } = await open({ runs: [{ text: 'ether and ether' }], paras: [{}] }, 'readOnly');
    p.finder.show(true);
    const find = document.querySelector<HTMLInputElement>('.df-find')!;
    find.value = 'ether';
    find.dispatchEvent(new Event('input'));
    document.querySelector<HTMLInputElement>('.df-with')!.value = 'THF';
    document.querySelector<HTMLButtonElement>('.doc-find [data-act="all"]')!.click();
    expect(f.ed.text).toBe('ether and ether');
    refusedOnly(said);
  });
});

describe('The index in a protected document', () => {
  const doc = { runs: [{ text: 'Aldol reaction' }], paras: [{ xe: [{ main: 'Enolates' }] }] };
  it('Mark Entry says only why nothing was marked or removed', async () => {
    for (const remove of [false, true]) {
      const { p, f, said } = await open(doc, 'readOnly');
      f.ed.select(0, 5);
      void p.indexes.markEntry();
      if (remove) box('remove').click();
      await ok();
      expect(f.t.paras[0].xe).toEqual([{ main: 'Enolates' }]);
      refusedOnly(said);
    }
  });
  it('Mark Citation says only why nothing was marked', async () => {
    const { p, f, said } = await open(doc, 'readOnly');
    f.ed.select(0, 5);
    void p.indexes.markCitation();
    await ok();
    expect(f.t.paras[0].ta).toBeUndefined();
    refusedOnly(said);
  });
  it('Insert Index says only why there is none', async () => {
    const { p, f, said } = await open({ runs: [{ text: 'Aldol reaction' }], paras: [{}] }, 'readOnly');
    void p.indexes.insertIndex();
    await ok();
    expect(f.ed.text).toBe('Aldol reaction');
    refusedOnly(said);
  });
});

describe('Other commands in a protected document', () => {
  it('Bookmark, Section Break, Track Changes and New Style say only why nothing was done', async () => {
    const { setReviewAuthor } = await import('../src/document/revisions');
    setReviewAuthor('Researcher');
    try {
      const run = async (cmd: (dm: DocumentMode) => unknown, answer?: () => void) => {
        const base = addBookmark({ ...newDocument(), runs: [{ text: 'Text' }], paras: [{}] } as DocText, 0, 'Results');
        const { dm, f, said } = await open({ runs: base.runs, paras: base.paras }, 'readOnly');
        const was = f.t;
        void cmd(dm);
        if (answer) { answer(); await ok(); }
        expect(f.t).toBe(was);
        refusedOnly(said);
      };
      type More = { bookmarkDialog(): unknown; sectionBreak(k: string): unknown; toggleTracking(): unknown; newStyle(): unknown };
      await run((dm) => (dm as unknown as More).bookmarkDialog(), () => choose('name', 'Methods'));
      await run((dm) => (dm as unknown as More).bookmarkDialog(), () => choose('what', 'delete'));
      await run((dm) => (dm as unknown as More).sectionBreak('nextPage'));
      await run((dm) => (dm as unknown as More).toggleTracking());
      await run((dm) => (dm as unknown as More).newStyle(), () => choose('name', 'Experimental'));
    } finally { setReviewAuthor(''); }
  });
});

describe('Quick Parts from a table cell', () => {
  it('leave out deleted text and comments, and keep the paragraphs\' settings', async () => {
    const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-12-16T10:00:00Z' });
    const table = { cols: [200], head: 0, rows: [[{ runs: [{ text: 'Dried ' }, { text: 'twice ', rev }, { text: 'over MgSO4', cmt: '3' }, { text: '\nFiltered' }], paras: [{ align: 'center' }, {}] }]] };
    let saved: QuickPart[] = [];
    const { p, f } = await open({ runs: [{ text: 'Body\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never }, undefined, { quickParts: () => saved, setQuickParts: (l: QuickPart[]) => { saved = l; } });
    p.startCell(2, 0, 0);
    f.textEd.select(0, f.textEd.text.length);
    void (p.inserts as unknown as { savePart(): Promise<void> }).savePart();
    await ok();
    expect(saved).toHaveLength(1);
    expect(rt.plainText(saved[0].runs)).toBe('Dried over MgSO4\nFiltered');
    expect(saved[0].runs.some((r) => r.cmt || r.rev)).toBe(false);
    expect(saved[0].paras.map((x) => x.align)).toEqual(['center', undefined]);
  });
});

describe('Cover Page in a protected document', () => {
  it('says only why none was added', async () => {
    const { p, f, said } = await open({ runs: [{ text: 'Body' }], paras: [{}] }, 'readOnly');
    void p.inserts.cover('plain');
    await ok();
    expect(f.ed.text).toBe('Body');
    refusedOnly(said);
  });
});

describe('Blank Page in a list', () => {
  const pages = (f: DocFile) => { const l = f.layout(); return l.pages.map((pg) => f.ed.text.slice(l.text.lines[pg.first].start, l.text.lines[pg.end - 1].end).replace(/\n/g, ' ').trim()); };
  const list: ParaStyle = { list: 'number', level: 0 } as ParaStyle;
  it('leaves an empty page at the end of an item, in one step of Undo', async () => {
    const { p, f, dm } = await open({ runs: [{ text: 'First\nAfter' }], paras: [list, {}] });
    f.ed.setCaret(5);
    p.inserts.blankPage();
    expect(pages(f)).toEqual(['First', '', 'After']);
    expect(f.t.paras.map((x) => !!x.list)).toEqual([true, false, false, false]);
    dm.run('undo');
    expect(f.ed.text).toBe('First\nAfter');
    expect(f.t.paras[0].list).toBe('number');
  });
  it('in the middle of an item leaves an empty page with no number, the rest of the item one still', async () => {
    const { p, f } = await open({ runs: [{ text: 'First item' }], paras: [list] });
    f.ed.setCaret(6);
    p.inserts.blankPage();
    expect(pages(f)).toEqual(['First', '', 'item']);
    expect(f.t.paras.map((x) => !!x.list)).toEqual([true, false, true]);
  });
  it('at the start of an item leaves no empty item behind, and moves the item whole', async () => {
    const list = { list: 'number' } as ParaStyle, own = { ...list, scheme: 'alpha', restart: true, startAt: 3 } as ParaStyle;
    const { p, f, dm } = await open({ runs: [{ text: 'Zero\nFirst\nSecond' }], paras: [list, own, list] });
    f.ed.setCaret(5);
    p.inserts.blankPage();
    expect(f.ed.text).toBe('Zero\n\n\nFirst\nSecond');
    expect(pages(f)).toEqual(['Zero', '', 'First Second']);
    expect(f.t.paras).toEqual([list, {}, { pageBreak: true }, { ...own, pageBreak: true }, list]);
    dm.run('undo');
    expect(f.t.paras).toEqual([list, own, list]);
  });
  it('in the middle of an item keeps the look of its number, and in an empty item after another leaves that one alone', async () => {
    const own = { list: 'number', scheme: 'alpha' } as ParaStyle;
    const { p, f } = await open({ runs: [{ text: 'First item\n\n' }], paras: [own, own, own] });
    f.ed.setCaret(6);
    p.inserts.blankPage();
    expect(f.t.paras[2]).toEqual({ ...own, pageBreak: true });
    const b = await open({ runs: [{ text: '\n' }], paras: [own, own] });
    b.f.ed.setCaret(1);
    b.p.inserts.blankPage();
    expect(b.f.t.paras).toEqual([own, { pageBreak: true }, { pageBreak: true }]);
  });
});

describe('Thesaurus', () => {
  it('looks up and replaces the word without the quotation marks or hyphens round it', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { asked.push(new URL(u).search); return { ok: true, json: async () => [{ word: 'lively', score: 10 }] }; });
    for (const [text, at, word, after] of [['an ‘active’ site', 6, 'active', 'an ‘lively’ site'], ['an \'active\' site', 6, 'active', 'an \'lively\' site'], ['the dogs’ bed', 6, 'dogs', 'the lively’ bed'], ['pre- and', 1, 'pre', 'lively- and'], ['it’s so', 1, 'it’s', 'lively so']] as const) {
      const { p, f } = await open({ runs: [{ text }], paras: [{}] });
      f.ed.setCaret(at);
      await p.proofing.lookUp();
      expect(document.querySelector('.th-word')!.textContent).toBe(word);
      document.querySelector<HTMLButtonElement>('.th-list button')!.click();
      expect(f.ed.text).toBe(after);
      document.querySelector('.thesaurus')?.remove();
    }
    expect(asked.length).toBeGreaterThan(0);
  });
  it('asks for a word when there are only quotation marks', async () => {
    const { p, f, said } = await open({ runs: [{ text: 'a \'\' b' }], paras: [{}] });
    f.ed.setCaret(3);
    await p.proofing.lookUp();
    expect(said).toEqual(['Put the cursor in a word (or select one) to look it up.']);
  });
});

describe('Cell Margins', () => {
  it('the boxes for this cell can be typed in only once it has its own margins', async () => {
    const table = { cols: [200], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    const { p, f } = await open({ runs: [objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'table', table } } as never });
    p.startCell(2, 0, 0);
    void p.tables.cellMarginsDialog();
    for (const n of ['ctop', 'cbottom', 'cleft', 'cright']) expect(box(n).disabled, n).toBe(true);
    box('own').click();
    for (const n of ['ctop', 'cbottom', 'cleft', 'cright']) expect(box(n).disabled, n).toBe(false);
    choose('ctop', '0.3');
    await ok();
    expect((f.t.objects[2] as { table: { rows: { pad?: { top: number } }[][] } }).table.rows[0][0].pad?.top).toBeCloseTo(21.6, 5);
  });
});

describe('Convert Text to Table', () => {
  it('counts the columns again for another separator', async () => {
    const { p, f } = await open({ runs: [{ text: 'a\tb\tc\td, e\tf' }], paras: [{}] });
    f.ed.select(0, f.ed.text.length);
    void p.tables.textToTableDialog();
    expect(box('cols').value).toBe('5');
    choose('sep', 'other');
    expect(box('cols').value).toBe('1');
    choose('other', '\t');
    expect(box('cols').value).toBe('5');
    choose('sep', 'para');
    expect(box('cols').value).toBe('1');
    choose('sep', 'comma');
    expect(box('cols').value).toBe('2');
    // (a change of anything else leaves the number typed)
    choose('cols', '3');
    choose('style', 'acs');
    expect(box('cols').value).toBe('3');
    choose('cols', '2');
    await ok();
    const o = Object.values(f.t.objects).find((x) => x.kind === 'table') as unknown as { table: { cols: number[] } };
    expect(o.table.cols).toHaveLength(2);
  });
});

/** The pages' window, `w` by `h` pixels (jsdom lays nothing out). */
const size = (v: DocView, w: number, h: number) => { Object.defineProperty(v.scroller, 'clientWidth', { value: w, configurable: true }); Object.defineProperty(v.scroller, 'clientHeight', { value: h, configurable: true }); };
const manyPages = (n: number) => ({ runs: [{ text: Array.from({ length: n }, (_, i) => `Page ${i + 1}`).join('\n') }], paras: Array.from({ length: n }, (_, i) => (i ? { pageBreak: true } : {})) });

describe('Pages with the white space between them hidden', () => {
  it('going to a page shows its text at the top, and the page in view is told by its text', async () => {
    const { p, f } = await open(manyPages(6));
    const v = p.view;
    size(v, 700, 400);
    v.zoom = 1;
    v.hideSpace = true;
    const lay = f.layout();
    for (let i = 0; i < 6; i++) {
      v.scrollToPage(i);
      const pg = lay.pages[i];
      const top = v.toScreen(0, pg.top + pg.setup.top).y;
      expect(top, `page ${i + 1}`).toBe(i ? 0 : 16);
      expect(v.currentPage()).toBe(i);
      // (the middle of the window just above the page's text: the page before)
      if (i) { v.scroller.scrollTop -= 210; expect(v.currentPage()).toBe(i - 1); }
    }
  });
});

describe('Zooming with pages side by side and comments between them', () => {
  it('keeps the point under the pointer where it is on its page', async () => {
    for (const arrange of [(v: DocView) => { v.sideways = true; }, (v: DocView) => { v.perRow = 6; }]) {
      const { p, f } = await open(manyPages(20));
      const v = p.view;
      size(v, 1200, 800);
      arrange(v);
      v.gutter = 250;
      v.zoom = 1;
      const pg = f.layout().pages[v.sideways ? 14 : 4];
      v.scroller.scrollLeft = 0;
      const s = v.toScreen(300, pg.top + 200);
      v.scroller.scrollLeft = s.x - 500;
      const was = v.toScreen(300, pg.top + 200);
      expect(was.x).toBeCloseTo(500, 5);
      v.setZoom(1.16, was);
      const now = v.toScreen(300, pg.top + 200);
      expect(now.x).toBeCloseTo(was.x, 3);
      expect(now.y).toBeCloseTo(was.y, 3);
    }
  });
});

describe('Search highlights and the Navigation pane', () => {
  it('come back when the pane is opened again, and in another document', async () => {
    const { p, dm } = await open({ runs: [{ text: 'ether and ether' }], paras: [{}] });
    dm.run('nav-pane');
    frame();
    const search = document.querySelector<HTMLInputElement>('#doc-nav input')!;
    search.value = 'ether';
    search.dispatchEvent(new Event('input'));
    expect(p.navFound?.q).toBe('ether');
    dm.run('nav-pane');
    expect(p.navFound).toBeNull();
    dm.run('nav-pane');
    frame();
    expect(p.navFound?.q).toBe('ether');
    const other = new DocFile({ ...newDocument(), runs: [{ text: 'more ether' }], paras: [{}] } as DocText);
    dm.show({ id: 2, mode: 'document', name: 'Other', document: other, sheetState: null } as never);
    frame();
    expect(p.navFound).toMatchObject({ f: other, q: 'ether' });
    // (closed before the frame that would light them)
    dm.run('nav-pane');
    dm.run('nav-pane');
    dm.run('nav-pane');
    frame();
    expect(p.navFound).toBeNull();
  });
});

const red = { style: 'single' as const, w: 3, color: '#ff0000' }, thin = { style: 'single' as const, w: 0.5, color: '#000000', word: 'thick' };

describe('Match This Paragraph', () => {
  it('gives the style the paragraph\'s borders, shading and line settings, in every paragraph of it', async () => {
    const h: ParaStyle = { style: 'Heading1' } as ParaStyle;
    const { f } = await open({ runs: [{ text: 'One\nTwo' }], paras: [{ ...h, border: { bottom: red }, shade: '#d9e2f3', keepLines: true, noWidow: true }, h] });
    f.ed.setCaret(0);
    const made = newParaStyle(f.t, 'Boxed', 0, {});
    expect(made.t.styles[made.id]).toMatchObject({ border: { bottom: red }, shade: '#d9e2f3', keepLines: true, noWidow: true });
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Match This Paragraph')!.click();
    expect(f.t.styles.Heading1).toMatchObject({ border: { bottom: red }, shade: '#d9e2f3', keepLines: true, noWidow: true });
    expect(f.t.paras[1]).toMatchObject({ border: { bottom: red }, shade: '#d9e2f3', keepLines: true, noWidow: true });
  });
});

describe('Borders and Shading', () => {
  const doc = (paras: ParaStyle[]) => ({ runs: [{ text: paras.map((_, i) => `P${i}`).join('\n') }], paras });
  it('leaves each side its own line when only the shading is changed', async () => {
    const { p, f } = await open(doc([{ border: { top: { ...red, w: 1.25 }, bottom: thin } }, { border: { left: red } }]));
    f.ed.select(f.ed.text.length, 0);
    void p.paragraphs.bordersDialog();
    expect(box('w').value).toBe('1.25');
    box('shaded').click();
    await ok();
    expect(f.t.paras).toEqual([{ border: { top: { ...red, w: 1.25 }, bottom: thin }, shade: '#d9e2f3' }, { border: { left: red }, shade: '#d9e2f3' }]);
  });
  it('puts the line on a side newly ticked alone, and on every ticked side when the line is changed', async () => {
    const { p, f } = await open(doc([{ border: { top: red, bottom: thin }, shade: '#D9E2F3' }]));
    void p.paragraphs.bordersDialog();
    box('left').click();
    await ok();
    expect(f.t.paras[0]).toEqual({ border: { top: red, bottom: thin, left: red }, shade: '#D9E2F3' });
    void p.paragraphs.bordersDialog();
    choose('color', '#0000ff');
    box('left').click();
    await ok();
    const blue = { ...red, color: '#0000ff' };
    expect(f.t.paras[0].border).toEqual({ top: blue, bottom: blue });
  });
  it('shows a dash where the selected paragraphs differ, and leaves those as they are while it stays', async () => {
    const paras: ParaStyle[] = [{ border: { top: red, bottom: thin }, shade: '#ffff00' }, {}, { border: { top: thin } }];
    const { p, f } = await open(doc(paras));
    f.ed.select(f.ed.text.length, 0);
    void p.paragraphs.bordersDialog();
    for (const k of ['top', 'bottom', 'shaded']) expect(box(k).indeterminate, k).toBe(true);
    for (const k of ['left', 'right', 'between']) expect([box(k).indeterminate, box(k).checked], k).toEqual([false, false]);
    expect(document.querySelector('.para-border-top')!.getAttribute('aria-pressed')).toBe('mixed');
    expect(box('fill').disabled).toBe(true);
    await ok();
    expect(f.t.paras).toEqual(paras);
  });
  it('puts a side or shading ticked on the paragraphs without it, as it is shown, and takes one cleared off all', async () => {
    const { p, f, dm } = await open(doc([{ border: { top: red, bottom: thin }, shade: '#ffff00' }, {}, { border: { top: thin } }]));
    for (const [from, to] of [[f.ed.text.length, 0], [0, 4]]) {
      f.ed.select(from, to);
      void p.paragraphs.bordersDialog();
      box('top').click();
      box('bottom').click(); box('bottom').click();
      box('shaded').click();
      expect([box('top').checked, box('bottom').checked, box('shaded').checked]).toEqual([true, false, true]);
      await ok();
      const last = to === 0 ? { border: { top: thin }, shade: '#ffff00' } : { border: { top: thin } };
      expect(f.t.paras).toEqual([{ border: { top: red }, shade: '#ffff00' }, { border: { top: red }, shade: '#ffff00' }, last]);
      dm.run('undo');
      expect(f.t.paras[1]).toEqual({});
    }
  });
  it('puts a changed line on the ticked sides of every selected paragraph, and leaves a color it can\'t show as it was', async () => {
    const odd = { ...red, color: '#ff000080' };
    const { p, f } = await open(doc([{ border: { top: odd } }, { border: { top: thin } }]));
    f.ed.select(f.ed.text.length, 0);
    void p.paragraphs.bordersDialog();
    expect([box('top').checked, box('top').indeterminate]).toEqual([true, false]);
    choose('w', '6');
    await ok();
    expect(f.t.paras).toEqual([{ border: { top: { ...odd, w: 6 } } }, { border: { top: { ...odd, w: 6 } } }]);
  });
});
