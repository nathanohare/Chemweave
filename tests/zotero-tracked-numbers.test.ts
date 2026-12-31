// @vitest-environment jsdom
//
// Zotero with Track Changes on: citation numbers after Accept All and Reject All, and what Zotero may set in a document restricted
// to tracked changes. The papers cited are made up.
import { beforeAll, describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere } from '../src/document/revisions';
import { allowedEdit } from '../src/document/protect';
import { zoteroFields } from '../src/document/zotero-live';
import { bibliography, blankRef, citationTexts, type Reference } from '../src/document/references';
import type { TextRun } from '../src/model';

const ref = (id: string, who: string, title: string, year: string): Reference => ({ ...blankRef('article', id), authors: [who], title, year });
const refs = [ref('a', 'Doe, J.', 'On acids', '2001'), ref('b', 'Roe, R.', 'On bases', '2002')];
const cite = (ref: string): DocObject => ({ kind: 'cite', refs: [ref] });
const base = (runs: TextRun[], objects: DocText['objects'], more: Partial<DocText> = {}): Partial<DocText> => ({ track: true, references: refs, runs, paras: [{}], objects, ...more });
type Step = [string, unknown[]] | ((last: unknown) => [string, unknown[]]);

/** The document window with `t`, and Zotero's commands run in it. */
async function open(t: Partial<DocText>) {
  let steps: Step[] = [];
  const answers: unknown[] = [], said: string[] = [];
  const zoteroPost = async (endpoint: string, body: string) => {
    if (endpoint === 'respond') answers.push(JSON.parse(body));
    const next = steps.shift()!;
    const [command, args] = typeof next === 'function' ? next(answers[answers.length - 1]) : next;
    return { status: 200, text: JSON.stringify({ command, arguments: ['doc', ...args] }) };
  };
  const { dm, f } = await docMode(t, { zoteroPost, flash: (m: string) => { said.push(m); } });
  const run = async (...s: Step[]): Promise<void> => { steps = [...s, ['Document.complete', []]]; await (dm as unknown as { zotero(c: string): Promise<void> }).zotero('setDocPrefs'); };
  return { f, dm: dm as unknown as { decideAll(accept: boolean): void; decideChange(accept: boolean): void; zotero(c: string): Promise<void> }, said, run, answers, t: () => f.t as DocText };
}
const del = { rev: 'del|Author|2026-01-01T00:00:00Z' }, ins = { rev: 'ins|Author|2026-01-01T00:00:00Z' };
const restricted = { protect: { edit: 'trackedChanges' as const } };
const acs = '<data data-version="3"><style id="http://www.zotero.org/styles/american-chemical-society" hasBibliography="1"/></data>';
const numbered = (id: string, text: string): DocObject => ({ kind: 'cite', refs: [id], live: { app: 'zotero', text, for: id } });
const code = (id: string, title = `On ${id}`) => `ITEM CSL_CITATION ${JSON.stringify({ citationID: `c${id}`, citationItems: [{ id, uris: [`http://zotero.org/users/1/items/${id}`], itemData: { id, type: 'article-journal', title } }] })}`;
type Window = Awaited<ReturnType<typeof open>>;
/** Zotero's Refresh in a numbered style: it lists the citations, numbers the ones it got, and sets each one's text. */
const refresh = async (w: Window, style = 'american-chemical-society'): Promise<void> => {
  await w.run(['Document.setDocumentData', [acs.replace('american-chemical-society', style)]]);
  const fields = zoteroFields(w.t()).filter((x) => x.code.startsWith('ITEM')), order: string[] = [];
  const of = (id: string): string => { const o = w.t().objects[Number(id)]; return o.kind === 'cite' ? o.refs[0] : ''; };
  for (const x of fields) if (!order.includes(of(x.id))) order.push(of(x.id));
  await w.run(...fields.map((x): Step => ['Field.setText', [x.id, `<sup>${order.indexOf(of(x.id)) + 1}</sup>`, true]]));
};
/** The citations left in the text, each as its reference and what it shows. */
const shows = (t: DocText): string[] => { const text = citationTexts(t); return t.runs.flatMap((r) => { const o = r.obj === undefined ? undefined : t.objects[r.obj]; return o?.kind === 'cite' ? [`${o.refs.join()}${text.get(r.obj!)}`] : []; }); };
const decided = (w: Window) => ({ accept: shows(decideEverywhere(w.t(), true)), reject: shows(decideEverywhere(w.t(), false)) });

// (the window's code is read once, which takes longer than a test may)
beforeAll(async () => { await open(base([{ text: 'x' }], {})); }, 60_000);

describe('citation numbers Zotero sets while a change is still to be decided', () => {
  const three = { 1: cite('a'), 2: cite('b'), 3: cite('a') };
  it('are right after Reject All and Accept All, with the first of two citations of a paper struck through', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, del), { text: 'y' }, objectRun(2), { text: 'z' }, objectRun(3)], three));
    await refresh(w);
    expect(decided(w)).toEqual({ accept: ['b1', 'a2'], reject: ['a1', 'b2', 'a1'] });
  });
  it('leave a citation of a paper cited again out of a style without numbers when it is struck through', () => {
    const old = (id: string): DocObject => ({ kind: 'cite', refs: [id], live: { app: 'zotero', text: 'Doe, On acids', for: id } });
    const t = { ...base([{ text: 'x' }, objectRun(1, del), objectRun(2), objectRun(3)], { 1: old('a'), 2: old('b'), 3: old('a') }) } as DocText;
    expect(zoteroFields(t).map((x) => x.id)).toEqual(['2', '3']);
  });
  it('are right with a citation put in before the others', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), { text: 'y' }, objectRun(2)], { 1: cite('a'), 2: cite('b') }));
    await refresh(w);
    expect(shows(w.t())).toEqual(['a1', 'b2']);
    expect(decided(w)).toEqual({ accept: ['a1', 'b2'], reject: ['b1'] });
    expect(bibliography(decideEverywhere(w.t(), false)).map((e) => e.ref.id)).toEqual(['b']);
  });
  it('are Zotero’s still where the document’s own style can’t give the same', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), { text: 'y' }, objectRun(2)], { 1: cite('a'), 2: cite('b') }));
    await w.run(['Field.setText', ['1', '(Doe 2001)', true]], ['Field.setText', ['2', '(Roe 2002)', true]]);
    expect(decided(w)).toEqual({ accept: ['a(Doe 2001)', 'b(Roe 2002)'], reject: ['b(Roe 2002)'] });
  });
  it('are right beside a citation with a page number, which stays as Zotero wrote it', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), objectRun(2), objectRun(3)], { 1: cite('a'), 2: cite('b'), 3: cite('b') }));
    await w.run(['Document.setDocumentData', [acs]], ['Field.setText', ['1', '1', true]], ['Field.setText', ['2', '2', true]], ['Field.setText', ['3', '2 (p 5)', true]]);
    expect(decided(w)).toEqual({ accept: ['a1', 'b2', 'b2 (p 5)'], reject: ['b1', 'b2 (p 5)'] });
  });
  it('are right after a citation is deleted once Zotero is done', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1), objectRun(2)], { 1: cite('a'), 2: cite('b') }));
    await refresh(w);
    w.f.ed.replace(1, 2, []);
    expect(decided(w)).toEqual({ accept: ['b1'], reject: ['a1', 'b2'] });
  });
  it('leave a year alone on a citation struck through, in an author-date style', async () => {
    const w = await open(base([objectRun(1, del), { text: 'x' }, objectRun(2)], { 1: numbered('a', '(2001)'), 2: cite('a') }));
    await w.run(['Document.setDocumentData', [acs.replace('american-chemical-society', 'elsevier-harvard')]], ['Field.setText', ['2', '(Doe, 2001)', true]]);
    expect(decided(w).reject).toEqual(['a(2001)', 'a(Doe, 2001)']);
  });
  const more = [...refs, ref('c', 'Poe, P.', 'On salts', '2003')];
  /** Accept or reject the change at one citation. */
  const decideOne = (w: Window, id: number, accept: boolean): void => { let at = 0; for (const r of w.t().runs) { if (r.obj === id) break; at += r.text.length; } w.f.ed.select(at, at); w.dm.decideChange(accept); };
  it('are right on a repeated citation struck through before Refresh, whichever changes are decided first', async () => {
    let w = await open(base([objectRun(1, ins), { text: 'x' }, objectRun(2), { text: 'y' }, objectRun(3), { text: 'z' }, objectRun(4, del)], { 1: cite('b'), 2: cite('a'), 3: cite('c'), 4: numbered('a', '1') }, { references: more }));
    await refresh(w);
    decideOne(w, 1, true); decideOne(w, 4, false);
    expect(shows(w.t())).toEqual(['b1', 'a2', 'c3', 'a2']);
    w = await open(base([objectRun(1, del), { text: 'x' }, objectRun(2), { text: 'y' }, objectRun(3, del), { text: 'z' }, objectRun(4)], { 1: numbered('a', '1'), 2: cite('b'), 3: numbered('b', '2'), 4: cite('c') }, { references: more }));
    await refresh(w);
    decideOne(w, 1, true); decideOne(w, 3, false);
    expect(shows(w.t())).toEqual(['b1', 'b1', 'c2']);
  });
  for (const style of ['ieee', 'american-chemical-society']) it(`are the same in the text and in the bibliography made here, before and after each change is decided (${style})`, async () => {
    const w = await open(base([objectRun(1, del), { text: 'x' }, objectRun(2), { text: 'y' }, objectRun(3), objectRun(4)], { 1: numbered('a', '1'), 2: cite('b'), 3: cite('a'), 4: { kind: 'bib' } as DocObject }));
    const both = (t: DocText) => [[...new Set(shows(t))].sort(), bibliography(t).map((e) => `${e.ref.id}${e.n}`).sort()];
    await refresh(w, style);
    for (const t of [w.t(), decideEverywhere(w.t(), true)]) expect(both(t)).toEqual([['a2', 'b1'], ['a2', 'b1']]);
    expect(both(decideEverywhere(w.t(), false))).toEqual([['a1', 'b2'], ['a1', 'b2']]);
  });
  it('stay as they are while one deleted after Refresh is still to be decided, in the text and the bibliography, and are right or said to need Refresh after', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1), { text: 'y' }, objectRun(2), objectRun(3), objectRun(4)], { 1: cite('a'), 2: cite('b'), 3: cite('a'), 4: { kind: 'bib' } as DocObject }));
    await w.run(['Document.setDocumentData', [acs]], ['Field.setText', ['1', '1', true]], ['Field.setText', ['2', '2 (p 5)', true]], ['Field.setText', ['3', '1', true]]);
    w.f.ed.replace(1, 2, []);
    expect(shows(w.t())).toEqual(['a1', 'b2 (p 5)', 'a1']);
    expect(bibliography(w.t()).map((e) => e.ref.id)).toEqual(['a', 'b']);
    w.dm.decideAll(true);
    expect(w.said.join()).toContain('Refresh');
  });
  it('are those of the text before the changes in the Original view', async () => {
    const w = await open(base([objectRun(1, del), { text: 'x' }, objectRun(2), objectRun(3, ins)], { 1: cite('a'), 2: cite('b'), 3: cite('a') }));
    await refresh(w);
    const text = citationTexts(w.t(), (r) => !!r.rev?.startsWith('ins'));
    expect([text.get(1), text.get(2)]).toEqual(['1', '2']);
  });
  it('are said to need Refresh after Reject in a numbered style not known here, and stay right after Accept', async () => {
    const ieee = acs.replace('american-chemical-society', 'ieee');
    const w = await open(base([objectRun(1, del), { text: 'x' }, objectRun(2), { text: 'y' }, objectRun(3), objectRun(4)], { 1: numbered('a', '[1]'), 2: cite('b'), 3: cite('a'), 4: cite('a') }));
    await w.run(['Document.setDocumentData', [ieee]]);
    expect(zoteroFields(w.t()).map((x) => x.id)).toEqual(['2', '3', '4']);
    await w.run(['Field.setText', ['2', '[1]', true]], ['Field.setText', ['3', '[2]', true]], ['Field.setText', ['4', '[2, p. 5]', true]]);
    expect(decided(w).accept).toEqual(['b[1]', 'a[2]', 'a[2, p. 5]']);
    w.said.length = 0;
    w.dm.decideAll(false);
    expect(w.said.join()).toContain('Refresh');
  });
  for (const [text, style, said] of [['2 (p 5)', 'american-chemical-society', true], ['see 2', 'american-chemical-society', true], ['2', 'american-chemical-society', false], ['(Roe 2002)', 'apa', false]] as const) it(`are${said ? '' : 'n’t'} said to need Refresh after Reject All beside “${text}”`, async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), objectRun(2)], { 1: cite('a'), 2: cite('b') }));
    await w.run(['Document.setDocumentData', [acs.replace('american-chemical-society', style)]], ['Field.setText', ['1', style === 'apa' ? '(Doe 2001)' : '1', true]], ['Field.setText', ['2', text, true]]);
    w.dm.decideAll(false);
    expect(w.said.some((m) => m.includes('Refresh'))).toBe(said);
  });
  it('are right when Zotero leaves alone those worked out here since', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), objectRun(2), objectRun(3)], { 1: cite('a'), 2: cite('b'), 3: cite('c') }, { references: [...refs, ref('c', 'Poe, P.', 'On salts', '2003')] }));
    await refresh(w);
    w.f.ed.update(decideEverywhere(w.t(), false));
    expect(shows(w.t())).toEqual(['b1', 'c2']);
    w.f.ed.replace(1, 2, []);
    w.f.ed.select(3, 3);
    await w.run(['Document.insertField', ['Http', 0]], ['Field.setCode', ['4', code('z')]], ['Field.setText', ['4', '<sup>3</sup>', true]]);
    expect(decided(w).accept.map((x) => x.slice(-1))).toEqual(['1', '2']);
  });
  it('are right after a change from a style without numbers, and Unlink Citations leaves the one struck through', async () => {
    const old = (id: string): DocObject => ({ kind: 'cite', refs: [id], live: { app: 'zotero', text: `(${id} 2001)`, for: id } });
    const w = await open(base([{ text: 'x' }, objectRun(1, del), { text: 'y' }, objectRun(2), { text: 'z' }, objectRun(3)], { 1: old('a'), 2: old('b'), 3: old('a') }));
    await w.run(['Document.setDocumentData', [acs]]);
    await refresh(w);
    expect(decided(w)).toEqual({ accept: ['b1', 'a2'], reject: ['a1', 'b2', 'a1'] });
    await w.run(...zoteroFields(w.t()).map((x): Step => ['Field.removeCode', [x.id]]));
    expect(decideEverywhere(w.t(), true).runs.map((r) => r.text).join('')).toBe('xy1z2');
    expect(shows(decideEverywhere(w.t(), false))).toEqual(['a1', 'b2', 'a1']);
  });
  it('make no step of Undo when Zotero changes nothing', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1, ins), objectRun(2)], { 1: cite('a'), 2: cite('b') })), start = w.t();
    await w.run();
    expect(w.t()).toBe(start);
  });
  it('leave out the old places of citations Zotero moved, several of them and beside one struck through', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1), objectRun(2), { text: 'y' }, objectRun(3, del), objectRun(4)], { 1: cite('a'), 2: cite('b'), 3: cite('c'), 4: cite('a') }, { references: [...refs, ref('c', 'Poe, P.', 'On salts', '2003')] }));
    await w.run(['Document.convert', [['1', '2', '4'], 'Http', [1, 1, 1]]]);
    const at = zoteroFields(w.t()).map((x) => { const o = w.t().objects[Number(x.id)]; return `${o.kind === 'cite' ? o.refs[0] : ''}${x.noteIndex}`; });
    expect(at).toEqual(['a1', 'b2', 'c0', 'a3']);
  });
});

describe('Zotero in a document restricted to tracked changes', () => {
  it('sets a new style before or after it moves the citations, and what the others show', async () => {
    for (const first of [true, false]) {
      const w = await open(base([{ text: 'x' }, objectRun(2, { sup: true }), { text: 'y' }, objectRun(3)], { 1: cite('a'), 2: { kind: 'note', runs: [{ text: 'See ' }, objectRun(1)] }, 3: cite('b') }, restricted));
      const style: Step = ['Document.setDocumentData', [acs]], move: Step = ['Document.convert', [['1'], 'Http', [0]]];
      await w.run(...(first ? [style, move] : [move, style]), ['Field.setText', ['1', '<sup>1</sup>', true]], ['Field.setText', ['3', '<sup>2</sup>', true]]);
      expect(JSON.stringify(w.answers)).not.toContain('protected');
      expect([w.t().zoteroPrefs, w.t().citeStyle]).toEqual([acs, 'acs']);
      expect(shows(decideEverywhere(w.t(), true))).toEqual(['a1', 'b2']);
      expect(w.t().runs.find((r) => r.obj === 3)?.sup).toBe(true);
    }
  });
  it('puts in a citation of a new paper, with the paper', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1)], { 1: cite('a') }, restricted));
    w.f.ed.select(1, 1);
    await w.run(['Document.insertField', ['Http', 0]], ['Field.setCode', ['2', code('z')]], ['Field.setText', ['2', '1', true]], ['Field.setText', ['1', '2', true]]);
    const o = w.t().objects[2], z = w.t().references!.find((r) => r.title === 'On z')!;
    expect(o).toMatchObject({ kind: 'cite', refs: [z.id], live: { text: '1' } });
    expect(shows(w.t())).toEqual([`${z.id}1`, 'a2']);
    // (and the paper's details as they are in Zotero now)
    await w.run(['Field.setCode', ['2', code('z', 'On z, corrected')]]);
    expect(w.t().references!.find((r) => r.id === z.id)?.title).toBe('On z, corrected');
  });
  it('is undone in one step, with the typing before it, and done again', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1)], { 1: cite('a') }, restricted));
    w.f.ed.select(0, 0); w.f.ed.type('Typed ');
    const typed = w.t();
    w.f.ed.select(7, 7);
    await w.run(['Document.setDocumentData', [acs]], ['Document.insertField', ['Http', 0]], ['Field.setCode', ['2', code('z')]], ['Field.setText', ['2', '<sup>1</sup>', true]], ['Field.setText', ['1', '<sup>2</sup>', true]]);
    const done = w.t();
    w.f.ed.undo();
    expect(w.t()).toBe(typed);
    w.f.ed.redo();
    expect(w.t()).toBe(done);
    // (a raised citation can still be deleted, tracked)
    w.f.ed.replace(8, 9, []);
    expect(shows(decideEverywhere(w.t(), true))).toHaveLength(1);
    w.f.ed.undo(); w.f.ed.undo(); w.f.ed.undo();
    expect(w.t().runs[0].text).toBe('x');
  });
  it('is undone after typing in a footnote was', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1), objectRun(3, { sup: true })], { 1: cite('a'), 3: { kind: 'note', runs: [{ text: 'Note' }] } }, restricted)), start = w.t();
    w.f.ed.select(0, 0); w.f.ed.type('T');
    await w.run(['Document.setDocumentData', [acs]], ['Field.setText', ['1', '<sup>1</sup>', true]]);
    w.f.editNote(3); w.f.textEd.type('n');
    w.f.endBox();
    for (let i = 0; i < 3; i++) w.f.ed.undo();
    expect(w.t().runs).toEqual(start.runs);
    expect(w.t().citeStyle).toBeUndefined();
  });
  it('is told when it can’t: another paper in a citation already there, or one in a footnote taken out or unlinked', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1), objectRun(3, { sup: true })], { 1: cite('a'), 2: cite('b'), 3: { kind: 'note', runs: [objectRun(2)] } }, restricted)), start = w.t();
    for (const step of [['Field.setCode', ['1', code('z')]], ['Field.delete', ['2']], ['Field.removeCode', ['2']]] as Step[]) {
      w.answers.length = 0;
      await w.run(step);
      expect(w.t()).toBe(start);
      expect(JSON.stringify(w.answers)).toContain('protected');
    }
  });
  it('can’t change it in a footnote they put in either', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(2, { sup: true, rev: 'ins|Coauthor|2026-01-01T00:00:00Z' })], { 1: cite('a'), 2: { kind: 'note', runs: [objectRun(1)] } }, restricted));
    await w.run(['Field.setCode', ['1', code('z')]]);
    expect(w.t().objects[1]).toMatchObject({ refs: ['a'] });
    expect(JSON.stringify(w.answers)).toContain('protected');
  });
  it('can change and delete one’s own citation in a footnote they put in', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(2, { sup: true, rev: 'ins|Coauthor|2026-01-01T00:00:00Z' })], { 1: cite('a'), 2: { kind: 'note', runs: [{ text: 'See ' }, objectRun(1, ins)] } }, restricted));
    // (theirs can be struck through)
    const theirs = { ...w.t(), objects: { ...w.t().objects, 2: { kind: 'note', runs: [{ text: 'See ' }, objectRun(1)] } as DocObject } };
    expect(allowedEdit(theirs, { ...theirs, objects: { ...theirs.objects, 2: { kind: 'note', runs: [{ text: 'See ' }, objectRun(1, del)] } as DocObject } })).toBe(true);
    await w.run(['Field.setCode', ['1', code('z')]]);
    expect(JSON.stringify(w.answers)).not.toContain('protected');
    expect(w.t().objects[1]).not.toMatchObject({ refs: ['a'] });
    const start = w.t(), note = { ...start.objects[2], runs: [{ text: 'See ' }] } as DocObject;
    expect(allowedEdit(start, { ...start, objects: { ...start.objects, 2: note } })).toBe(true);
  });
  it('can’t change which paper another author’s pending citation cites', async () => {
    const theirs = { rev: 'ins|Coauthor|2026-01-01T00:00:00Z' };
    for (const [step, ok] of [[['Field.setCode', ['1', code('z')]], false], [['Field.setText', ['1', '7', true]], true]] as [Step, boolean][]) {
      const w = await open(base([{ text: 'x' }, objectRun(1, theirs)], { 1: cite('a') }, restricted));
      await w.run(step);
      expect(w.t().objects[1]).toMatchObject({ refs: ['a'] });
      expect(!JSON.stringify(w.answers).includes('protected')).toBe(ok);
    }
  });
  it('isn’t started where the document can’t take its changes', async () => {
    for (const [edit, command] of [['readOnly', 'refresh'], ['comments', 'addEditCitation'], ['trackedChanges', 'removeCodes']] as const) {
      const w = await open(base([{ text: 'x' }, objectRun(1)], { 1: cite('a') }, { protect: { edit } }));
      await w.dm.zotero(command);
      expect(w.answers).toEqual([]);
      expect(w.said.join()).toContain('protected');
    }
  });
  it('sets its style again after another was chosen here', async () => {
    const w = await open(base([{ text: 'x' }, objectRun(1)], { 1: cite('a') }, { ...restricted, zoteroPrefs: acs, citeStyle: 'rsc' }));
    await w.run(['Document.setDocumentData', [acs]]);
    expect(w.t().citeStyle).toBe('acs');
  });
  it('lets no more through by hand than before', () => {
    const t = { zoteroPrefs: '', hf: {}, comments: [], ...base([{ text: 'x' }, objectRun(1)], { 1: cite('a') }, restricted) } as DocText;
    const put = (more: Partial<DocText>) => allowedEdit(t, { ...t, ...more });
    expect(put({ runs: [{ text: 'x' }, objectRun(1, { sup: true })] })).toBe(false);
    expect(put({ citeStyle: 'acs' })).toBe(false);
    expect(put({ objects: { 1: cite('b') } })).toBe(false);
    expect(put({ references: [{ ...refs[0], title: 'Another' }, refs[1]] })).toBe(false);
    expect(put({ references: [refs[1]] })).toBe(false);
    expect(put({ references: [...refs, ref('c', 'Poe, P.', 'On salts', '2003')] })).toBe(false);
    expect(put({ zoteroPrefs: acs })).toBe(false);
    expect(put({ zoteroPrefs: acs, runs: [{ text: 'xy' }, objectRun(1)] })).toBe(false);
  });
});
