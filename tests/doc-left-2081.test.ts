// Bookmarks listed once, the order of an index's pages for text boxes, and pictures in styles made gray for print. No chemistry values.
import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { bookmarkInner, bookmarksOf } from '../src/document/bookmarks';
import { indexItems } from '../src/document/index-toa';
import { innerPageKey, pageOfPlace } from '../src/document/inner-objects';
import { graySvgUrl } from '../src/ui/print-pictures';

const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const xe = { xe: [{ main: 'Alkene' }] };
const box = { kind: 'textbox', w: 100, h: 40, runs: [{ text: 'Box' }], paras: [xe], float: { wrap: 'square', x: 0, y: 0 } };

it('a bookmark on two places, as after a paste of cells is accepted and their cut rejected, is listed once, where its link goes', () => {
  const table = () => ({ kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'One' }], paras: [{ marks: ['Here'] }] }]] } });
  const t = doc({ runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}, {}], objects: { 1: table(), 2: table() } as never });
  expect(bookmarksOf(t).map((b) => [b.name, b.para])).toEqual([['Here', 0]]);
  expect(bookmarkInner(t, 'Here')!.id).toBe(1);
  // (one in the text itself is where a link goes, before one in a cell above it)
  const both = { ...t, paras: [{}, {}, { marks: ['here'] }] } as DocText;
  expect(bookmarksOf(both).map((b) => [b.name, b.para])).toEqual([['here', 2]]);
});

describe('the pages of an index entry', () => {
  const pagesOf = (pages: string[], marked: number[], boxPage: string) => {
    const runs = pages.flatMap((_p, i) => [...(i ? [{ text: '\n' }] : []), ...(i === 0 ? [objectRun(1, {})] : []), { text: `Line ${i}` }]);
    const t = doc({ runs, paras: pages.map((_p, i) => (marked.includes(i) ? xe : {})), objects: { 1: box } as never });
    return indexItems(t, (p, _end, at) => pageOfPlace(pages, new Map([[innerPageKey(1), boxPage]]))(p, at))[0].pages.map((p) => p.label);
  };
  it('are in order when a text box is on a later page than its paragraph', () => {
    expect(pagesOf(['1', '2', '3', '4'], [1, 2, 3], '3')).toEqual(['2', '3', '4']);
    // (no paragraph starts on the page of the box; the box after all the others)
    expect(pagesOf(['1', '2', '4'], [1, 2], '3')).toEqual(['2', '3', '4']);
    expect(pagesOf(['1', '2', '2'], [1], '3')).toEqual(['2', '3']);
    expect(pagesOf(['i', 'ii', 'iii'], [1, 2], 'iii')).toEqual(['ii', 'iii']);
  });
  it('are in order when the numbers start again in a later section', () => {
    expect(pagesOf(['1', '2', '3', '1'], [1, 3], '3')).toEqual(['2', '3', '1']);
  });
});

it('Grayscale makes pictures given by image() or by url in CSS escapes gray', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const gray = async (style: string) => decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:${style}}</style></svg>`)}`, async (s) => `${s}GRAY`)).split(',').slice(1).join(','));
  // (CSS Images Level 4, 2.4; escapes in a name: CSS Syntax Level 3, 4.3.7)
  expect(await gray(`image("${png}")`)).toContain(`"${png}GRAY"`);
  for (const name of ['u\\72l', '\\75 rl', 'U\\72 l']) expect(await gray(`${name}("${png}")`)).toContain(`"${png}GRAY"`);
  expect(await gray(`linear-gradient(red, blue), url("${png}")`)).toContain(`), url("${png}GRAY")`);
  const t0 = performance.now();
  await gray(`${'\\72 '.repeat(200000)}(${'('.repeat(200000)}`);
  expect(performance.now() - t0).toBeLessThan(8000);
});
