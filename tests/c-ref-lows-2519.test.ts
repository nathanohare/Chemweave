// @vitest-environment jsdom
//
// Coordinators #2519, left by the outside review of #1931: References to words that hold another Reference, a deleted one in a header,
// and the time that many headers take. The texts are made up.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { fieldTexts, flatRuns, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import { writeDocumentFile } from '../src/io/doc-files';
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
    expect([1, 2, 3].map((n) => fieldTexts(t).get(n))).toEqual(['Two', 'One', 'One Two']);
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
