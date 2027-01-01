// Add by PubMed ID: PubMed has no pages and no article number for an article in Molecules or Int. J. Mol. Sci., only its
// DOI; Crossref's record of the DOI has the number (as `page` or `article-number`), which takes the pages' place.
import { describe, expect, it } from 'vitest';
import * as refs from '../src/document/references';
import { fetchPubmed } from '../src/library/online';

/** PubMed's summary of made-up articles, by PubMed id. */
const summary = (articles: Record<string, Record<string, unknown>>) => async (): Promise<string> =>
  JSON.stringify({ result: { uids: Object.keys(articles), ...Object.fromEntries(Object.entries(articles).map(([id, a]) => [id, { title: `Article ${id}.`, authors: [{ name: 'Doe J', authtype: 'Author' }], source: 'Molecules', pubdate: '2020 Jan 1', issue: '1', ...a }])) } });
const doi = (value: string) => ({ volume: '25', pages: '', elocationid: `doi: ${value}`, articleids: [{ idtype: 'doi', value }] });

/** Crossref, which has these pages for these DOIs; `asked` gets the DOIs of each request. */
const crossref = (has: Record<string, Record<string, string>>, asked: string[][] = [], fails = false): typeof fetch => (async (url: string) => {
  const dois = (new URL(url).searchParams.get('filter') ?? '').split(',').map((x) => x.replace(/^doi:/, ''));
  asked.push(dois);
  if (fails) throw new TypeError('Failed to fetch');
  return new Response(JSON.stringify({ message: { items: dois.flatMap((d) => (has[d] ? [{ DOI: d.toUpperCase(), ...has[d] }] : [])) } }));
}) as unknown as typeof fetch;

describe('references from PubMed with no pages', () => {
  it('take the article number from Crossref', async () => {
    const asked: string[][] = [];
    const got = await fetchPubmed(['1', '2', '3', '4', '5'], summary({
      1: doi('10.5555/Example.1'),
      2: { ...doi('10.5555/example.2'), pages: '40-52' },
      // (not in an issue yet: it has no number)
      3: { ...doi('10.5555/example.3'), volume: '' },
      4: doi('10.5555/example.4'),
      // (one Crossref doesn't have)
      5: doi('10.5555/example.5'),
    }), (dois) => refs.fetchPages(dois, crossref({ '10.5555/Example.1': { page: '1234' }, '10.5555/example.4': { 'article-number': '77' } }, asked)));
    expect(got.map((r) => r.pages)).toEqual(['1234', '40–52', '', '77', '']);
    expect(asked).toEqual([['10.5555/Example.1', '10.5555/example.4', '10.5555/example.5']]);
  });

  it('stay as they are where Crossref can’t be reached', async () => {
    const ids = ['1', '2'], all = summary(Object.fromEntries(ids.map((id) => [id, doi(`10.5555/example.${id}`)])));
    expect((await fetchPubmed(ids, all, (dois) => refs.fetchPages(dois, crossref({}, [], true)))).map((r) => r.pages)).toEqual(['', '']);
    expect((await fetchPubmed(ids, all, async () => { throw new Error('no'); })).map((r) => r.pages)).toEqual(['', '']);
    expect((await fetchPubmed(ids, all)).map((r) => r.pages)).toEqual(['', '']);
  });
});

describe('article numbers asked of Crossref', () => {
  it('are asked about 40 at a time, and what came before a failure is kept', async () => {
    const dois = Array.from({ length: 50 }, (_, i) => `10.5555/example.${i}`), has = Object.fromEntries(dois.map((d, i) => [d, { page: String(i + 1) }])), asked: string[][] = [];
    expect((await refs.fetchPages(dois, crossref(has, asked))).get('10.5555/example.49')).toBe('50');
    expect(asked.map((x) => x.length)).toEqual([40, 10]);
    let n = 0;
    const once = ((url: string, o?: RequestInit) => (n++ ? Promise.reject(new TypeError('Failed to fetch')) : crossref(has)(url, o))) as unknown as typeof fetch;
    expect((await refs.fetchPages(dois, once)).size).toBe(40);
  });

  it('are not waited for without end', async () => {
    const never = ((_u: string, o: RequestInit) => new Promise((_r, no) => { o.signal!.addEventListener('abort', () => no(new Error('aborted'))); })) as unknown as typeof fetch;
    expect((await refs.fetchPages(['10.5555/example.1'], never, 20)).size).toBe(0);
  });
});
