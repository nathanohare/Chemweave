// @vitest-environment jsdom
//
// Document paste: a citation copied before its reference was changed shows the reference as it
// is now, not a reference manager's kept text of the old details (no chemistry).

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { blankRef, citationTexts, type Reference } from '../src/document/references';
import { objectRun, type DocText } from '../src/document/document';

const ref = (over: Partial<Reference> = {}): Reference => ({ ...blankRef(), id: 'r-a', authors: ['Researcher, A.'], title: 'An example article', journal: 'J. Example', year: '2020', doi: '10.1000/example1', live: { app: 'zotero', id: '1', uris: ['http://zotero.org/users/1/items/ABCD1234'] }, ...over });
/** This window's copy of a citation of r-a, made while r-a was the 2020 paper, with Zotero's text of it. */
const copied = () => ({
  runs: [{ text: 'see ' }, objectRun(1, {})], paras: [{}],
  objects: { 1: { kind: 'cite', refs: ['r-a'], live: { app: 'zotero', code: 'ITEM CSL_CITATION {}', text: '(Researcher 2020)', for: 'r-a' } } },
  references: [ref()], from: 'doc-1',
});
const pasteOwn = (dm: unknown, own: unknown) => (dm as { pasteOwn(o: unknown): void }).pasteOwn(own);
const cites = (t: DocText) => Object.entries(t.objects).filter(([, o]) => o.kind === 'cite').map(([k]) => Number(k));

describe('pasting a citation copied before its reference was changed', () => {
  it('shows the reference as it is now (the year corrected), not Zotero\'s text of the old', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }], paras: [{}], references: [ref({ year: '2021', live: undefined })] });
    pasteOwn(dm, copied());
    const [id] = cites(f.t);
    expect(id).toBeDefined();
    expect(citationTexts(f.t).get(id)).not.toBe('(Researcher 2020)');
    // (the field's code is kept)
    expect((f.t.objects[id] as { live?: { code?: string } }).live?.code).toBe('ITEM CSL_CITATION {}');
  }, 60000);

  it('keeps Zotero\'s text when the reference is as it was copied', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }], paras: [{}], references: [ref()] });
    pasteOwn(dm, copied());
    const [id] = cites(f.t);
    expect(citationTexts(f.t).get(id)).toBe('(Researcher 2020)');
  }, 60000);
});

describe('a bibliography copied alone, pasted after its reference was changed', () => {
  const keepOwnCopy = (dm: unknown, f: unknown, sel: unknown) => (dm as { keepOwnCopy(f: unknown, sel: unknown, plain: string, data: unknown): void }).keepOwnCopy(f, sel, '', { setData: () => undefined });
  const clip = (dm: unknown) => (dm as { clip: unknown }).clip;
  const bib = { kind: 'bib', live: { code: 'BIBL {}', for: 'r-a', entries: [{ label: '1', pieces: [{ text: 'Researcher, A. An example article. J. Example 2020.' }] }] } };
  const bibs = (t: DocText) => Object.values(t.objects).filter((o) => o.kind === 'bib') as { live?: { code?: string; entries?: unknown[] } }[];

  it('lists the reference as it is now, not Zotero\'s entries of the old', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }, objectRun(1, {})], paras: [{}], objects: { 1: bib } as DocText['objects'], references: [ref()] });
    keepOwnCopy(dm, f, { runs: [objectRun(1, {})], paras: [{}] });
    // the reference's year corrected after the copy was made
    f.ed.update({ ...f.t, references: [ref({ year: '2021', live: undefined })] } as DocText, 'edit');
    pasteOwn(dm, clip(dm));
    const all = bibs(f.t);
    expect(all.length).toBe(2);
    // (the pasted one forgets Zotero's entries; its field's code is kept)
    expect(all.filter((b) => b.live?.entries).length).toBe(1);
    expect(all.every((b) => b.live?.code === 'BIBL {}')).toBe(true);
  }, 60000);

  it('keeps Zotero\'s entries when the reference is as it was copied', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }, objectRun(1, {})], paras: [{}], objects: { 1: bib } as DocText['objects'], references: [ref()] });
    keepOwnCopy(dm, f, { runs: [objectRun(1, {})], paras: [{}] });
    pasteOwn(dm, clip(dm));
    expect(bibs(f.t).every((b) => b.live?.entries?.length === 1)).toBe(true);
    // (a bibliography brings no reference into the list: it cites none)
    expect((f.t.references ?? []).length).toBe(1);
  }, 60000);
});

describe('a bibliography copied alone, pasted where a citation cites a reference deleted from the list (outside review of #1287)', () => {
  const keepOwnCopy = (dm: unknown, f: unknown, sel: unknown) => (dm as { keepOwnCopy(f: unknown, sel: unknown, plain: string, data: unknown): void }).keepOwnCopy(f, sel, '', { setData: () => undefined });
  const clip = (dm: unknown) => (dm as { clip: unknown }).clip;

  it('doesn\'t bring the deleted reference back', async () => {
    const b = ref({ id: 'r-b', title: 'Another example article', doi: '10.1000/example2', live: undefined });
    const bib = { kind: 'bib', live: { code: 'BIBL {}', for: 'r-a r-b', entries: [{ label: '1', pieces: [{ text: 'Researcher, A. An example article.' }] }, { label: '2', pieces: [{ text: 'Researcher, A. Another example article.' }] }] } };
    const { dm, f } = await docMode({
      runs: [{ text: 'Body ' }, objectRun(1, {}), { text: ' ' }, objectRun(2, {})], paras: [{}],
      objects: { 1: { kind: 'cite', refs: ['r-b'] }, 2: bib } as DocText['objects'], references: [ref(), b],
    });
    keepOwnCopy(dm, f, { runs: [objectRun(2, {})], paras: [{}] });
    // r-b deleted from the list; its citation stays, broken
    f.ed.update({ ...f.t, references: [ref()] } as DocText, 'edit');
    pasteOwn(dm, clip(dm));
    expect((f.t.references ?? []).map((r) => r.id)).toEqual(['r-a']);
  }, 60000);
});
