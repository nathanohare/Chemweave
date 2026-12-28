// @vitest-environment jsdom
//
// Coordinators #2519, left by the outside review of #1931: References to words that hold another Reference, a deleted one in a header,
// and the time that many headers take. The texts are made up.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { fieldTexts, flatRuns, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import { writeDocumentFile } from '../src/io/doc-files';
import { readDocx } from '../src/io/docx-read';
import type { TextRun } from '../src/model';

const ref = (target: string): DocObject => ({ kind: 'field', code: 'ref', target }) as never;
const doc = (o: Partial<DocText>): DocText => ({ ...newDocument(), ...o });

describe('a Reference to words that hold another Reference', () => {
  it('shows that one\'s words too, whichever comes first', () => {
    const t = doc({
      runs: [{ text: 'One ' }, objectRun(1, {}), { text: '\nTwo ' }, objectRun(2, {}), { text: '\nThree\nSee ' }, objectRun(3, {})],
      paras: [{ marks: ['A'] }, { marks: ['B'] }, { marks: ['C'] }, {}],
      objects: { 1: ref('B'), 2: ref('C'), 3: ref('A') },
    });
    const got = fieldTexts(t);
    expect([1, 2, 3].map((n) => got.get(n))).toEqual(['Two Three', 'Three', 'One Two Three']);
  });
  it('shows one within itself once', () => {
    const around = (n: number) => doc({ runs: [{ text: 'See ' }, ...Array.from({ length: n }, (_, i) => objectRun(i + 1, {})), { text: ' for more' }], paras: [{ marks: ['A'] }], objects: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, ref('A')])) });
    expect(fieldTexts(around(1)).get(1)).toBe('See  for more');
    expect([...fieldTexts(around(5)).values()]).toEqual(Array(5).fill('See  for more'));
    // (two that hold each other, and one that points at them)
    const t = doc({ runs: [{ text: 'One ' }, objectRun(1, {}), { text: '\nTwo ' }, objectRun(2, {}), { text: '\nThree ' }, objectRun(3, {})], paras: [{ marks: ['A'] }, { marks: ['B'] }, {}], objects: { 1: ref('B'), 2: ref('A'), 3: ref('A') } });
    expect([1, 2, 3].map((n) => fieldTexts(t).get(n))).toEqual(['Two', 'One', 'One']);
  });
  it('shows them however deep they are, also through a header', () => {
    const n = 12, chain = doc({
      runs: Array.from({ length: n }, (_, i) => [{ text: `${i ? '\n' : ''}w${i} ` }, ...(i < n - 1 ? [objectRun(i + 1, {})] : [])]).flat(),
      paras: Array.from({ length: n }, (_, i) => ({ marks: [`m${i}`] })), objects: Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [i + 1, ref(`m${i + 1}`)])),
    });
    expect(fieldTexts(chain).get(1)).toBe(Array.from({ length: n - 1 }, (_, i) => `w${i + 1}`).join(' '));
    const t = doc({
      runs: [{ text: 'See ' }, objectRun(1, {}), { text: '\nBee ' }, objectRun(3, {}), { text: '\nCee' }], paras: [{}, { marks: ['B'] }, { marks: ['C'] }], objects: { 1: ref('H'), 2: ref('B'), 3: ref('C') },
      hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Head ' }, objectRun(2, {})], paras: [{ marks: ['H'] }] } } } as never,
    });
    expect(fieldTexts(t).get(1)).toBe('Head Bee Cee');
  });
  it('stays of a size that can be shown when each holds the next one many times', () => {
    const wide = 60, deep = 6, id = (d: number, k: number) => d * wide + k + 1;
    const t = doc({
      runs: Array.from({ length: deep }, (_, d) => [{ text: `${d ? '\n' : ''}w${d} ` }, ...Array.from({ length: wide }, (_x, k) => objectRun(id(d, k), {}))]).flat(),
      paras: Array.from({ length: deep }, (_, d) => ({ marks: [`m${d}`] })),
      objects: Object.fromEntries(Array.from({ length: deep * wide }, (_, i) => [i + 1, ref(`m${Math.min(deep - 1, Math.floor(i / wide) + 1)}`)])),
    });
    expect(Math.max(...[...fieldTexts(t).values()].map((x) => x.length))).toBeLessThanOrEqual(100_000);
  });
  it('is quick with thousands of bookmarks on one paragraph that holds one to each', () => {
    const n = 8000, from = performance.now();
    const t = doc({ runs: [{ text: 'See ' }, ...Array.from({ length: n }, (_, i) => objectRun(i + 1, {}))], paras: [{ marks: Array.from({ length: n }, (_, i) => `m${i}`) }], objects: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, ref(`m${i}`)])) });
    expect([fieldTexts(t).get(1), performance.now() - from < 4000]).toEqual(['See', true]);
  });
  it('is still a Reference in a Word file opened again, also where its words are only others, or with a caption number', async () => {
    const seq = { kind: 'seq', name: 'Figure' } as DocObject;
    const t = doc({
      runs: [{ text: 'End' }, { text: '\n' }, objectRun(1, {}), { text: ' ' }, objectRun(2, {}), { text: '\nFigure ' }, objectRun(5, {}), { text: ' as ' }, objectRun(3, {}), { text: '\nSee ' }, objectRun(4, {}), { text: ' and ' }, objectRun(6, {})],
      paras: [{ marks: ['A'] }, { marks: ['B'] }, { marks: ['C'] }, {}], objects: { 1: ref('A'), 2: ref('A'), 3: ref('A'), 4: ref('B'), 5: seq, 6: ref('C') },
    });
    const back = (await readDocx(await writeDocumentFile(t, 'docx'))).doc;
    expect(back.runs.filter((r) => r.obj !== undefined).map((r) => { const o = back.objects[r.obj!]; return o.kind === 'field' ? o.target : o.kind; })).toEqual(['A', 'A', 'seq', 'A', 'B', 'C']);
  });
  it('is quick with thousands of them in one bookmark, or to it, and shows a limited length in all', () => {
    const n = 5000, many = (runs: TextRun[], paras: DocText['paras'], to: (i: number) => string) => {
      const from = performance.now(), got = [...fieldTexts(doc({ runs, paras, objects: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, ref(to(i))])) })).values()];
      return { ms: performance.now() - from, size: got.reduce((sum, x) => sum + x.length, 0) };
    };
    const refs = Array.from({ length: n }, (_, i) => objectRun(i + 1, {}));
    // (all in the bookmark they show; and all but one to a long one that holds the last)
    const inside = many([{ text: 'See ' }, ...refs], [{ marks: ['A'] }], () => 'A'), to = many([{ text: 'word '.repeat(2000) }, refs[n - 1], { text: '\nEnd\n' }, ...refs.slice(0, -1)], [{ marks: ['A'] }, { marks: ['B'] }, {}], (i) => (i === n - 1 ? 'B' : 'A'));
    expect([inside.ms < 3000, to.ms < 3000, inside.size < 50_000]).toEqual([true, true, true]);
  });
  it('shows the same in a circle whichever comes first', () => {
    // (A holds B and C, B holds A, and C holds B: one circle)
    const texts = (order: string[]) => { const t = doc({ runs: [{ text: 'a ' }, objectRun(1, {}), objectRun(2, {}), { text: '\nb ' }, objectRun(3, {}), { text: '\nc ' }, objectRun(4, {}), { text: '\n' }, ...order.map((_, i) => objectRun(5 + i, {}))], paras: [{ marks: ['A'] }, { marks: ['B'] }, { marks: ['C'] }, {}], objects: { 1: ref('B'), 2: ref('C'), 3: ref('A'), 4: ref('B'), ...Object.fromEntries(order.map((x, i) => [5 + i, ref(x)])) } }), got = fieldTexts(t); return Object.fromEntries(order.map((x, i) => [x, got.get(5 + i)])); };
    for (const order of [['A', 'B', 'C'], ['C', 'B', 'A'], ['B', 'C', 'A']]) expect(texts(order), order.join()).toEqual({ A: 'a', B: 'b', C: 'c' });
  });
  it('stays one in a Word file saved and opened again', async () => {
    const t = doc({ runs: [{ text: 'One ' }, objectRun(1, {}), { text: ' end\nTwo\nSee ' }, objectRun(2, {})], paras: [{ marks: ['A'] }, { marks: ['B'] }, {}], objects: { 1: ref('B'), 2: ref('A') } });
    const file = await writeDocumentFile(t, 'a.docx', { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never), { doc: back } = await readDocx(file);
    expect(Object.values(back.objects).map((o) => (o as { code?: string; target?: string }).target)).toEqual(['B', 'A']);
    expect([...fieldTexts(back).values()]).toEqual(['Two', 'One Two end']);
  }, 60000);
});

describe('a deleted Reference in a header', () => {
  it('shows a caption number and another Reference in its target as they are with everything counted', async () => {
    const del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    const seq: DocObject = { kind: 'seq', name: 'Figure' } as never;
    // (Figure 1 is deleted: the caption is Figure 1 in the view without it, and Figure 2 with everything counted)
    const t = doc({
      runs: [{ ...objectRun(4, {}), rev: del }, { text: '\nFigure ' }, objectRun(5, {})],
      paras: [{}, { marks: ['Here'] }],
      objects: { 1: ref('Here'), 2: ref('Here'), 4: seq, 5: { ...seq } },
      hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'See ' }, objectRun(1, {}), { text: ' or ' }, { ...objectRun(2, {}), rev: del }], paras: [{}] } } } as never,
    });
    const gone = (r: TextRun): boolean => r.rev === del;
    const deps = { picture: async () => null as never, svgToPng: async () => new Uint8Array(), gone: () => gone } as never;
    const zip = unzipSync(await writeDocumentFile(t, 'a.docx', deps)), head = Object.keys(zip).filter((n) => /header\d*\.xml$/.test(n)).map((n) => strFromU8(zip[n])).join('');
    const [stays, goes] = head.split(' or ');
    expect([/Figure 1/.test(stays), /Figure 2/.test(goes)]).toEqual([true, true]);
  }, 60000);
});

describe('the text of a header', () => {
  it('is read without going through all of a document\'s objects', () => {
    let asked = 0;
    const objects = new Proxy({ 1: ref('A'), 2: ref('A') } as Record<number, DocObject>, { ownKeys: (o) => { asked++; return Reflect.ownKeys(o); } });
    const runs: TextRun[] = [{ text: 'See ' }, objectRun(1, {})];
    expect([flatRuns({ runs, objects }), asked]).toEqual([runs, 0]);
  });
});
