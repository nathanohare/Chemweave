// @vitest-environment jsdom
//
// Zotero moving citations between the text and footnotes with Track Changes on, in the document window: Reject All gives the
// document back as it was, Accept All leaves each citation once, and a document restricted to tracked changes takes the move whole.
import { beforeAll, describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere } from '../src/document/revisions';
import { allowedEdit } from '../src/document/protect';
import { zoteroFields, type FieldJson } from '../src/document/zotero-live';
import { blankRef, type Reference } from '../src/document/references';
import type { TextRun } from '../src/model';

const ref = (id: string, who: string, title: string, year: string): Reference => ({ ...blankRef('article', id), authors: [who], title, year });
const refs = [ref('a', 'Doe, J.', 'On acids', '2001'), ref('b', 'Roe, R.', 'On bases', '2002')];
const cite = (ref: string): DocObject => ({ kind: 'cite', refs: [ref] });
const base = (runs: TextRun[], objects: DocText['objects'], more: Partial<DocText> = {}): Partial<DocText> => ({ track: true, references: refs, runs, paras: [{}], objects, ...more });
type Step = [string, unknown[]] | ((last: unknown) => [string, unknown[]]);

/** The document window with `t`, and Zotero's commands run in it. */
async function open(t: Partial<DocText>) {
  let steps: Step[] = [];
  const answers: unknown[] = [];
  const zoteroPost = async (endpoint: string, body: string) => {
    if (endpoint === 'respond') answers.push(JSON.parse(body));
    const next = steps.shift()!;
    const [command, args] = typeof next === 'function' ? next(answers[answers.length - 1]) : next;
    return { status: 200, text: JSON.stringify({ command, arguments: ['doc', ...args] }) };
  };
  const { dm, f } = await docMode(t, { zoteroPost, flash: () => {} });
  const run = async (...s: Step[]): Promise<void> => { steps = [...s, ['Document.complete', []]]; await (dm as unknown as { zotero(c: string): Promise<void> }).zotero('setDocPrefs'); };
  const move = (ids: string[], note: number) => run(['Document.convert', [ids, 'Http', ids.map(() => note)]]);
  return { f, run, move, answers, t: () => f.t as DocText };
}
/** What each text says: citations by the reference cited, notes with what they hold. */
const says = (t: DocText, runs = t.runs): string => runs.map((r) => {
  const o = r.obj === undefined ? undefined : t.objects[r.obj];
  if (r.obj === undefined) return r.text;
  return o?.kind === 'cite' ? `<${o.refs.join()}>` : o?.kind === 'note' ? `{${o.end ? 'end:' : ''}${says(t, o.runs)}}` : '?';
}).join('');
const back = (t: DocText): string => says(decideEverywhere(t, false)), kept = (t: DocText): string => says(decideEverywhere(t, true));

const inNotes: [string, TextRun[], string][] = [
  ['alone', [objectRun(1)], 'Text<a>.'],
  ['with words', [{ text: 'As in ' }, objectRun(1)], 'Text{As in }<a>.'],
  ['two', [objectRun(1), { text: ' ' }, objectRun(3)], 'Text<a><b>.'],
  ['two with words', [{ text: 'See ' }, objectRun(1), objectRun(3)], 'Text{See }<a><b>.'],
];
const noted = (runs: TextRun[], mark: Partial<TextRun> = {}, more: Partial<DocText> = {}) => base([{ text: 'Text' }, objectRun(2, { sup: true, ...mark }), { text: '.' }], { 1: cite('a'), 2: { kind: 'note', runs }, ...(runs.some((r) => r.obj === 3) ? { 3: cite('b') } : {}) }, more);
const restricted = { protect: { edit: 'trackedChanges' as const } };

// (the window's code is read once, which takes longer than a test may)
beforeAll(async () => { await open(base([{ text: 'x' }], {})); }, 60_000);

describe('citations Zotero moves with changes tracked', () => {
  for (const more of [{}, restricted]) for (const [what, runs, after] of inNotes) {
    it(`out of a footnote (${what}${'protect' in more ? ', restricted to tracked changes' : ''}): Reject All gives the footnote back, Accept All leaves each once`, async () => {
      const w = await open(noted(runs, {}, more)), start = w.t(), ids = zoteroFields(start).map((x) => x.id);
      await w.move(ids, 0);
      expect(back(w.t())).toBe(says(start));
      expect(kept(w.t())).toBe(after);
      expect(allowedEdit({ ...start, ...restricted }, { ...w.t(), ...restricted })).toBe(true);
      expect(zoteroFields(w.t()).map((x) => x.noteIndex)).toEqual(ids.map(() => 0));
      // into footnotes again: still each once, and the start on Reject All
      await w.move(zoteroFields(w.t()).map((x) => x.id), 1);
      expect(back(w.t())).toBe(says(start));
      expect(kept(w.t()).match(/<\w>/g)).toEqual(ids.map((_, i) => (i ? '<b>' : '<a>')));
      expect(zoteroFields(w.t()).every((x) => x.noteIndex > 0)).toBe(true);
      w.f.ed.undo(); w.f.ed.undo();
      expect(w.t().runs).toEqual(start.runs);
      expect(says(w.t())).toBe(says(start));
    });
  }
  for (const more of [{}, restricted]) for (const want of [1, 2]) it(`into ${want === 1 ? 'footnotes' : 'endnotes'}${'protect' in more ? ', restricted to tracked changes' : ''}: Reject All puts them back in the text`, async () => {
    const w = await open(base([{ text: 'One' }, objectRun(1), { text: ' two' }, objectRun(3), { text: '.' }], { 1: cite('a'), 3: cite('b') }, more));
    const start = w.t(), e = want === 2 ? 'end:' : '';
    await w.move(['1', '3'], want);
    expect(back(w.t())).toBe('One<a> two<b>.');
    expect(kept(w.t())).toBe(`One{${e}<a>} two{${e}<b>}.`);
    await w.move(zoteroFields(w.t()).map((x) => x.id), 0);
    expect(back(w.t())).toBe('One<a> two<b>.');
    expect(kept(w.t())).toBe('One<a> two<b>.');
    expect(Object.values(w.t().objects).filter((o) => o.kind === 'note')).toHaveLength(0);
    expect(start.objects[1]).toBe(w.t().objects[1]);
  });
  it('sets the moved citation’s text under the id Zotero knows it by, and lists it once', async () => {
    const w = await open(noted([objectRun(1)]));
    let fields: FieldJson[] = [];
    await w.run(['Document.convert', [['1'], 'Http', [0]]], ['Document.getFields', ['Http']], (last) => { fields = last as FieldJson[]; return ['Field.setText', ['1', '(Doe 2001)', true]]; }, ['Field.getText', ['1']]);
    expect(fields.map((x) => [x.id, x.noteIndex])).toEqual([['1', 0]]);
    expect(w.answers[w.answers.length - 1]).toBe('(Doe 2001)');
    const shown = (t: DocText) => t.runs.map((r) => (r.obj === undefined ? undefined : t.objects[r.obj])).filter((o) => o?.kind === 'cite');
    expect(shown(decideEverywhere(w.t(), true))).toMatchObject([{ live: { text: '(Doe 2001)' } }]);
    // (what Reject brings back is as it was)
    expect(decideEverywhere(w.t(), false).objects[1]).toEqual(cite('a'));
  });
  it('keeps changes that are not decided yet', async () => {
    // a footnote put in with changes tracked: gone on Reject All, with its citation
    let w = await open(noted([objectRun(1)], { rev: 'ins|Me|2026-01-01T00:00:00Z' }));
    await w.move(['1'], 0);
    expect([back(w.t()), kept(w.t())]).toEqual(['Text.', 'Text<a>.']);
    // one struck through stays so
    w = await open(noted([objectRun(1)], { rev: 'del|Me|2026-01-01T00:00:00Z' }));
    await w.move(['1'], 0);
    expect([back(w.t()), kept(w.t())]).toEqual(['Text{<a>}.', 'Text.']);
    w = await open(noted([{ text: 'See ' }, { ...objectRun(1), rev: 'del|Me|2026-01-01T00:00:00Z' }]));
    await w.move(['1'], 0);
    expect([back(w.t()), kept(w.t())]).toEqual(['Text{See <a>}.', 'Text{See }.']);
  });
  it('a citation struck through is still Zotero’s when nothing else cites its reference', () => {
    const t = { ...base([{ text: 'x' }, { ...objectRun(1), rev: 'del|Me|2026-01-01T00:00:00Z' }, objectRun(3)], { 1: cite('a'), 3: cite('b') }) } as DocText;
    expect(zoteroFields({ zoteroPrefs: '', ...t }).map((x) => x.id)).toEqual(['1', '3']);
  });
  it('keeps the place of the text being typed', async () => {
    const w = await open(base([{ text: 'One' }, objectRun(1), { text: ' two' }], { 1: cite('a') }));
    w.f.ed.select(6, 6);
    await w.move(['1'], 1);
    expect(w.f.ed.text.slice(0, w.f.ed.focus).replace(/\uFFFC/g, '')).toBe('One t');
  });

  for (const more of [{}, restricted]) it(`footnotes made endnotes with a citation in the text${'protect' in more ? ', restricted to tracked changes' : ''}: Reject All makes them footnotes again`, async () => {
    const w = await open(base([{ text: 'A' }, objectRun(2, { sup: true }), { text: 'B' }, objectRun(3), { text: '.' }], { 1: cite('a'), 2: { kind: 'note', runs: [{ text: 'See ' }, objectRun(1), ...('protect' in more ? [] : [{ text: ' too', rev: 'ins|Coauthor|2026-01-01T00:00:00Z' }])] }, 3: cite('b') }, more));
    const start = w.t(), too = 'protect' in more ? '' : ' too';
    await w.move(['1', '3'], 2);
    expect([back(w.t()), kept(w.t())]).toEqual(['A{See <a>}B<b>.', `A{end:See <a>${too}}B{end:<b>}.`]);
    expect(zoteroFields(w.t()).map((x) => x.noteIndex)).toEqual([1, 2]);
    await w.move(zoteroFields(w.t()).map((x) => x.id), 1);
    expect([back(w.t()), kept(w.t())]).toEqual(['A{See <a>}B<b>.', `A{See <a>${too}}B{<b>}.`]);
    w.f.ed.undo(); w.f.ed.undo();
    expect(w.t().runs).toEqual(start.runs);
    expect(w.t().objects).toEqual(start.objects);
  });
  it('leaves another author’s insertion theirs', async () => {
    const theirs = { rev: 'ins|Coauthor|2026-01-01T00:00:00Z' };
    let w = await open(base([{ text: 'One' }, { ...objectRun(1), ...theirs }], { 1: cite('a') }));
    await w.move(['1'], 1);
    expect(w.t().runs.map((r) => r.rev)).toEqual([undefined, theirs.rev]);
    expect([back(w.t()), kept(w.t())]).toEqual(['One', 'One{<a>}']);
    w = await open(noted([{ text: 'See ' }, { ...objectRun(1), ...theirs }]));
    await w.move(['1'], 0);
    expect([back(w.t()), kept(w.t())]).toEqual(['Text{See }.', 'Text{See }<a>.']);
    // (which a document restricted to tracked changes doesn't let go: Zotero is told, and nothing is changed)
    w = await open(base([{ text: 'One' }, { ...objectRun(1), ...theirs }, objectRun(3)], { 1: cite('a'), 3: cite('b') }, restricted));
    const start = w.t();
    await w.move(['1', '3'], 1);
    expect(w.t()).toBe(start);
    expect(JSON.stringify(w.answers)).toContain('protected');
  });
  const acs = '<data data-version="3"><style id="http://www.zotero.org/styles/american-chemical-society" hasBibliography="1"/></data>';
  for (const more of [{}, restricted]) it(`takes Zotero’s new style with the move${'protect' in more ? ', restricted to tracked changes' : ''}, and leaves what is struck through as it was`, async () => {
    const w = await open(noted([{ text: 'See ' }, objectRun(1)], {}, more)), start = w.t();
    await w.run(['Document.convert', [['1'], 'Http', [0]]], ['Document.setDocumentData', [acs]]);
    expect([w.t().zoteroPrefs, w.t().citeStyle]).toEqual([acs, 'acs']);
    const note = decideEverywhere(w.t(), false).objects[2];
    expect(note).toEqual(start.objects[2]);
  });
  it('lists a moved citation once after it cites something else too', async () => {
    const code = (...ids: string[]) => `ITEM CSL_CITATION ${JSON.stringify({ citationID: 'abc', citationItems: ids.map((id) => ({ id, itemData: { id, type: 'article-journal', title: `On ${id}` } })) })}`;
    const w = await open(noted([objectRun(1)]));
    await w.run(['Field.setCode', ['1', code('x')]]);
    await w.move(['1'], 0);
    const [now] = zoteroFields(w.t());
    await w.run(['Field.setCode', [now.id, code('x', 'y')]]);
    expect(zoteroFields(w.t()).map((x) => x.id)).toEqual([now.id]);
  });
  it('leaves typing before Zotero’s changes a step of its own, also when one is turned away', async () => {
    let w = await open(base([{ text: 'One' }, objectRun(1)], { 1: cite('a') }, restricted));
    w.f.ed.select(0, 0); w.f.ed.type('Typed ');
    await w.run(['Document.setDocumentData', [acs]], ['Document.convert', [['1'], 'Http', [1]]]);
    w.f.ed.undo();
    expect(says(w.t())).toBe('Typed One<a>');
    const theirs = { rev: 'ins|Coauthor|2026-01-01T00:00:00Z' };
    w = await open(base([{ text: 'One' }, { ...objectRun(1), ...theirs }], { 1: cite('a') }, restricted));
    w.f.ed.select(0, 0); w.f.ed.type('Typed ');
    await w.run(['Document.convert', [['1'], 'Http', [1]]], ['Document.setDocumentData', [acs]]);
    w.f.ed.undo();
    expect(says(w.t())).toBe('Typed One<a>');
  });
});
