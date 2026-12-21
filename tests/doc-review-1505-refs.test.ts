// Review > Compare and Combine, references, citation styles, contents, the index and equations:
// the faults an outside review of Document mode found (#1505).

import { describe, it, expect } from 'vitest';
import { compareDocuments, combineDocuments, type CompareOptions } from '../src/document/compare';
import { newDocument, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import type { CommentThread } from '../src/document/comments';
import { changesIn, decide } from '../src/document/revisions';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const opts: CompareOptions = { author: 'Researcher', date: '2026-10-22T12:00:00Z' };
const doc = (runs: TextRun[], extra: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras: rt.plainText(runs).split('\n').map(() => ({})), ...extra });
const text = (s: string, extra: Partial<DocText> = {}) => doc([{ text: s }], extra);
const marked = (t: DocText) => changesIn(t.runs).map((c) => `${c.kind}:${c.text}`);
const note = (author: string, said: string, more: Partial<CommentThread> = {}): CommentThread => ({ author, date: '2026-10-20T10:00:00Z', text: said, ...more });
/** The words each comment is on. */
const commented = (t: DocText) => Object.fromEntries(Object.entries(t.comments ?? {}).map(([id, c]) => [c.text, t.runs.filter((r) => r.cmt?.split(',').includes(id)).map((r) => r.text).join('')]));

describe('Combine keeps the comments of both copies', () => {
  it('puts the revised copy\'s comments on the text the copies share, with the original\'s', () => {
    const a = doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }, { text: ' in THF.' }], { comments: { 0: note('Reviewer A', 'How long?') } });
    const b = doc([{ text: 'Stir overnight ' }, { text: 'in THF', cmt: '0' }, { text: '.' }], { comments: { 0: note('Reviewer B', 'Dry?') } });
    const { doc: d, changes } = combineDocuments(a, b, opts);
    expect(changes).toBe(0);
    expect(commented(d)).toEqual({ 'How long?': 'overnight', 'Dry?': 'in THF' });
  });

  it('puts them on inserted text, and on text both commented on', () => {
    const a = doc([{ text: 'Add ' }, { text: 'water', cmt: '3' }, { text: '.' }], { comments: { 3: note('Reviewer A', 'Cold?') } });
    const b = doc([{ text: 'Add ' }, { text: 'water', cmt: '3' }, { text: ' ' }, { text: 'slowly', cmt: '7' }, { text: '.' }], { comments: { 3: note('Reviewer B', 'How much?'), 7: note('Reviewer B', 'Over 10 min') } });
    expect(commented(combineDocuments(a, b, opts).doc)).toEqual({ 'Cold?': 'water', 'How much?': 'water', 'Over 10 min': 'slowly' });
  });

  it('puts them on text both copies inserted with changes tracked', () => {
    const run = (author: string): TextRun => ({ text: 'dry ', rev: `ins|${author}|2026-10-20T10:00:00Z` });
    const a = doc([{ text: 'In ' }, run('Reviewer A'), { text: 'THF' }]);
    const b = doc([{ text: 'In ' }, { ...run('Reviewer B'), cmt: '0' }, { text: 'THF' }], { comments: { 0: note('Reviewer B', 'Over sodium?') } });
    expect(commented(combineDocuments(a, b, opts).doc)).toEqual({ 'Over sodium?': 'dry ' });
  });

  it('keeps a comment both copies have once, with the replies of each', () => {
    const at = (replies: CommentThread['replies'], more: Partial<CommentThread> = {}) => doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }], { comments: { 0: note('Reviewer A', 'How long?', { replies, ...more }) } });
    const both = note('Reviewer A', 'In hours'), ours = note('Reviewer C', '16 h'), theirs = note('Reviewer B', '12 h');
    const { doc: d } = combineDocuments(at([both, ours]), at([both, theirs], { done: true }), opts);
    expect(Object.values(d.comments!)).toHaveLength(1);
    expect(d.comments![0].replies!.map((r) => r.text)).toEqual(['In hours', '16 h', '12 h']);
    expect(d.comments![0].done).toBe(true);
    // (neither copy is changed, and without comments nothing is added)
    expect(combineDocuments(text('a'), text('a b'), opts).doc.comments).toBeUndefined();
  });
});

describe('Compare and cross-references', () => {
  const ch = (obj: number): TextRun => ({ text: OBJECT_CHAR, obj });
  const seq: DocObject = { kind: 'seq', name: 'Scheme' };
  /** Two captions, and a text that refers to one; `extra` puts a citation before everything, which moves every id on by one. */
  const make = (to: 0 | 1, extra = false, title = 'Reduction of benzophenone', cell = false): DocText => {
    const n = extra ? 1 : 0;
    const ref: DocObject = { kind: 'ref', target: n + 1 + to };
    return doc([
      { text: 'Introduction' }, ...(extra ? [ch(1)] : []), { text: '.\nScheme ' }, ch(n + 1), { text: `. ${title}\nScheme ` }, ch(n + 2), { text: '. Oxidation of benzhydrol\nSee ' }, ch(n + 3), { text: ' for details.' },
    ], { objects: {
      ...(extra ? { 1: { kind: 'cite', refs: [] } as DocObject } : {}), [n + 1]: seq, [n + 2]: seq,
      ...(cell ? { [n + 3]: { kind: 'table', table: { cols: [50], rows: [[{ runs: [ch(n + 4)] }]], head: 0, lines: 'acs' } } as DocObject, [n + 4]: ref } : { [n + 3]: ref }),
    } });
  };

  it('does not mark a cross-reference as changed when an object was added before it', () => {
    expect(marked(compareDocuments(make(1), make(1, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    expect(marked(combineDocuments(make(1), make(1, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    // (in a table, the table is not marked either)
    expect(marked(compareDocuments(make(1, false, undefined, true), make(1, true, undefined, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    // (nor when its caption's words were changed)
    expect(marked(compareDocuments(make(0), make(0, true, 'Reduction of acetophenone'), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`, 'del:benzophenone', 'ins:acetophenone']);
  });

  it('still marks one made to refer to another caption', () => {
    for (const extra of [false, true]) {
      const { doc: d } = compareDocuments(make(0), make(1, extra), opts);
      expect(marked(d).filter((x) => x.startsWith('del'))).toEqual([`del:${OBJECT_CHAR}`]);
      const seqs = d.runs.filter((r) => r.obj !== undefined && d.objects[r.obj].kind === 'seq').map((r) => r.obj);
      const to = (rev: string) => { const r = d.runs.find((x) => x.rev?.startsWith(rev) && d.objects[x.obj!]?.kind === 'ref')!; return seqs.indexOf((d.objects[r.obj!] as { target: number }).target); };
      expect([to('del'), to('ins')]).toEqual([0, 1]);
    }
  });
});

describe('Compare with long stretches changed', () => {
  it('opens a result when more than 125,000 characters in a row differ', () => {
    const a = text('a'.repeat(70000)), b = text('b'.repeat(70000));
    const { doc: d } = compareDocuments(a, b, { ...opts, level: 'char' });
    expect(changesIn(d.runs).map((c) => [c.kind, c.text.length])).toEqual([['del', 70000], ['ins', 70000]]);
  });

  /** 400 procedures in a row, each a little different, `edit` changing three words of every one. */
  const steps = (edit: boolean) => Array.from({ length: 400 }, (_, i) => `Portion ${i} of benzoic acid was ${edit ? 'weighed' : 'dissolved'} in ${edit ? 'methanol' : 'ethanol'} and heated for ${i + 5} minutes with ${edit ? 'swirling' : 'stirring'} on a steam bath.`);

  it('marks only the words changed in many edited paragraphs in a row', () => {
    const a = steps(false).join('\n'), b = steps(true).join('\n');
    const { doc: d } = compareDocuments(text(a), text(b), opts);
    expect(marked(d).slice(0, 6)).toEqual(['del:dissolved', 'ins:weighed', 'del:ethanol', 'ins:methanol', 'del:stirring', 'ins:swirling']);
    expect(changesIn(d.runs)).toHaveLength(2400);
    expect(rt.plainText(decide(d, true).runs)).toBe(b);
    expect(rt.plainText(decide(d, false).runs)).toBe(a);
  });

  it('pairs each paragraph with its own when some were added and deleted among them', () => {
    const a = steps(false), b = steps(true);
    b.splice(100, 0, 'An entirely new remark, unlike its neighbors.', '');
    b.splice(300, 5);
    const { doc: d } = compareDocuments(text(a.join('\n')), text(b.join('\n')), opts);
    // (words of the paragraphs that stayed are not marked)
    expect(d.runs.filter((r) => !r.rev && r.text.includes('benzoic acid was')).length).toBe(395);
    expect(rt.plainText(decide(d, true).runs)).toBe(b.join('\n'));
    expect(rt.plainText(decide(d, false).runs)).toBe(a.join('\n'));
  });
});

describe('Compare and Combine bring the styles of the text they bring', () => {
  const style = (id: string) => ({ ...newDocument().styles.Heading2, id, name: `${id} name`, custom: true });
  const table = (s: string): DocObject => ({ kind: 'table', table: { cols: [50], rows: [[{ runs: [{ text: 'mp' }], paras: [{ style: 'CellText' }] }]], head: 0, lines: 'none', style: s } } as DocObject);
  const plain = text('Intro\nEnd');
  const styled = (): DocText => {
    const t = doc([{ text: 'Intro\nSafety\n' }, { text: OBJECT_CHAR, obj: 1 }, { text: '\nA ' }, { text: 'caution', cstyle: 'Hazard' }, { text: '\nEnd' }], { objects: { 1: table('Ruled') } });
    return {
      ...t, paras: [{}, { style: 'LabHeading' }, {}, {}, {}],
      styles: { ...t.styles, LabHeading: { ...style('LabHeading'), wnum: { num: '4' } }, CellText: style('CellText'), Unused: style('Unused') },
      charStyles: { Hazard: { id: 'Hazard', name: 'Hazard', bold: true } }, tableStyles: { Ruled: { id: 'Ruled', name: 'Ruled', parts: {} } as never },
    };
  };
  for (const [name, got] of [
    ['Combine, from the revised copy', () => combineDocuments(plain, styled(), opts).doc],
    ['Compare, from the original', () => compareDocuments(styled(), plain, opts).doc],
  ] as const) {
    it(name, () => {
      const d = got();
      expect(d.styles.LabHeading?.outline).toBe(2);
      expect(d.styles.CellText?.name).toBe('CellText name');
      expect(d.styles.Unused).toBeUndefined();
      // (its list in the other file is not one of this one's)
      expect(d.styles.LabHeading?.wnum).toBeUndefined();
      expect(d.charStyles?.Hazard?.bold).toBe(true);
      expect(d.tableStyles?.Ruled?.name).toBe('Ruled');
    });
  }

  it('keeps a style both have as the document made has it', () => {
    const b = styled();
    const a = { ...plain, styles: { ...plain.styles, LabHeading: { ...style('LabHeading'), size: 20 } } };
    expect(combineDocuments(a, b, opts).doc.styles.LabHeading.size).toBe(20);
    expect(plain.styles.LabHeading).toBeUndefined();
  });
});
