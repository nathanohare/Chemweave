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
