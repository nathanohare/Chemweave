// Add by PubMed ID: PubMed has no pages and no article number for an article in Molecules or Int. J. Mol. Sci., only its
// DOI; Crossref's record of the DOI has the number (`article-number`), which takes the pages' place.
import { describe, expect, it } from 'vitest';
import { fetchPubmed } from '../src/library/online';

/** PubMed's summary of made-up articles, by PubMed id. */
const summary = (articles: Record<string, Record<string, unknown>>) => async (): Promise<string> =>
  JSON.stringify({ result: { uids: Object.keys(articles), ...Object.fromEntries(Object.entries(articles).map(([id, a]) => [id, { title: `Article ${id}.`, authors: [{ name: 'Doe J', authtype: 'Author' }], source: 'Molecules', pubdate: '2020 Jan 1', issue: '1', ...a }])) } });
const doi = (value: string) => ({ volume: '25', pages: '', elocationid: `doi: ${value}`, articleids: [{ idtype: 'doi', value }] });

describe('references from PubMed with no pages', () => {
  it('take the article number from Crossref', async () => {
    const asked: string[] = [];
    const [one, two, three] = await fetchPubmed(['1', '2', '3'], summary({
      1: doi('10.5555/example.1'),
      2: { ...doi('10.5555/example.2'), pages: '40-52' },
      // (not in an issue yet: it has no number)
      3: { ...doi('10.5555/example.3'), volume: '' },
    }), async (d) => { asked.push(d); return { pages: '1234' }; });
    expect([one.pages, two.pages, three.pages]).toEqual(['1234', '40–52', '']);
    expect(asked).toEqual(['10.5555/example.1']);
  });

  it('stay as they are where Crossref can’t be reached or doesn’t know', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const all = summary(Object.fromEntries(ids.map((id) => [id, doi(`10.5555/example.${id}`)])));
    let asked = 0;
    const offline = await fetchPubmed(ids, all, async () => { asked++; throw new Error('Could not connect to Crossref.'); });
    expect(offline.map((r) => r.pages)).toEqual(ids.map(() => ''));
    expect(asked).toBe(4);
    const some = await fetchPubmed(ids, all, async (d) => { if (d.endsWith('.1')) throw new Error('no record'); return { pages: d.endsWith('.2') ? '' : '77' }; });
    expect(some.map((r) => r.pages)).toEqual(ids.map((id) => (id === '1' || id === '2' ? '' : '77')));
  });
});
