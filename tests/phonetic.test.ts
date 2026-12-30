// @vitest-environment jsdom
/** What src/io/phonetic.ts makes of a Word part with phonetic guides, and of an EQ field that lays characters over one another. */
import { describe, expect, it } from 'vitest';
import { ENCLOSED_NOTE, GUIDES_NOTE, LAID_OVER_NOTE, overlaidText, withoutGuides } from '../src/io/phonetic';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', NS = `xmlns:w="${W_NS}"`;
const GUIDE = 'EQ \\* jc2 \\* "Font:MS Mincho" \\* hps10 \\o\\ad(\\s\\up 9(guide),BASE)', ROUND = 'eq \\o\\ac(○,7)';

describe('The text under phonetic guides in a Word part', () => {
  it('is read however many one run holds, and one inside another', () => {
    const N = 1000, one = (inner: string) => `<w:ruby><w:rt/><w:rubyBase>${inner}</w:rubyBase></w:ruby>`;
    const wide = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr><w:b/></w:rPr>${`${one('<w:r><w:t>漢</w:t></w:r>')}<w:t>a</w:t>`.repeat(N)}</w:r></w:p>`, 'application/xml');
    expect(withoutGuides(wide)).toBe(true);
    expect(wide.documentElement.textContent).toBe('漢a'.repeat(N));
    // (the look of the run a guide is in, for text in a tracked change under it too)
    // (looks copied without end cost a small damaged file its memory)
    const many = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr>${'<w:b/>'.repeat(500)}</w:rPr><w:t>first</w:t>${`${one('<w:r><w:t>漢</w:t></w:r>')}<w:t>a</w:t>`.repeat(N)}</w:r></w:p>`, 'application/xml');
    withoutGuides(many);
    expect(many.documentElement.textContent).toBe(`first${'漢a'.repeat(N)}`);
    expect(many.documentElement.firstElementChild!.firstElementChild!.localName).toBe('rPr');
    expect(many.getElementsByTagNameNS(W_NS, 'b').length).toBeLessThanOrEqual(200_000);
    const kept = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr><w:b/></w:rPr>${one('<w:ins><w:r><w:t>漢</w:t></w:r></w:ins>')}</w:r></w:p>`, 'application/xml');
    withoutGuides(kept);
    expect(kept.documentElement.innerHTML).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t>漢</w:t></w:r>');
    let deep = '<w:r><w:t>字</w:t></w:r>';
    for (let i = 0; i < 100; i++) deep = `<w:r>${one(deep)}</w:r>`;
    const doc = new DOMParser().parseFromString(`<w:p ${NS}>${deep}</w:p>`, 'application/xml');
    withoutGuides(doc);
    expect(doc.documentElement.textContent).toBe('字');
    expect(doc.getElementsByTagNameNS(W_NS, 'ruby')).toHaveLength(0);
  });
});

describe('The text of an EQ field that lays characters over one another', () => {
  it('is what an EQ field lays down last', () => {
    expect(overlaidText(GUIDE)).toEqual({ text: 'BASE', note: GUIDES_NOTE });
    expect(overlaidText(ROUND)).toEqual({ text: '7', note: ENCLOSED_NOTE });
    expect(overlaidText('EQ \\o\\ac(○,\\s\\up 2(10)) \\* MERGEFORMAT')).toEqual({ text: '10', note: ENCLOSED_NOTE });
    expect(overlaidText('EQ \\o\\ad(\\s\\up 9(a, b);x\\,y)')).toEqual({ text: 'x,y', note: GUIDES_NOTE });
    // (a semicolon between the parts where the comma is the decimal sign)
    expect(overlaidText('EQ \\o\\ad(\\s\\up 9(g);1,5)')).toEqual({ text: '1,5', note: GUIDES_NOTE });
  });

  it('is all the characters where neither is a guide or a sign round the other', () => {
    expect(overlaidText('EQ \\o(x,¯)')).toEqual({ text: 'x¯', note: LAID_OVER_NOTE });
    // (a bar or a charge raised over the text is no guide: only Word's Phonetic Guide has \\* jc or \\ad)
    expect(overlaidText('EQ \\o(\\s\\up 6(–),x)')).toEqual({ text: 'x–', note: LAID_OVER_NOTE });
    // (a sulfate's index and charge, one over the other)
    expect(overlaidText('EQ \\o(\\s\\up 5(2−),\\s\\do 3(4))')).toEqual({ text: '42−', note: LAID_OVER_NOTE, parts: [{ text: '4', at: 'do' }, { text: '2−', at: 'up' }] });
    // (a paragraph's or a cell's end in a damaged instruction ends nothing)
    expect(overlaidText('EQ \\o(a,b\r\x07c)')?.text).toBe('abc');
    for (const more of ['EQ \\f(\\o(a,b),2)', 'EQ \\o(a,b) \\f(1,2)', 'EQ \\x(\\o(a,b))', 'EQ \\* "Font:x\\o(1,2)" \\f(1,2)']) expect(overlaidText(more), more).toBeNull();
    for (const no of ['EQ \\f(1,2)', 'EQ \\o(a', 'EQ \\o(a)', 'EQ \\o(a,\\f(1,2))', 'PAGE', '']) expect(overlaidText(no), no).toBeNull();
  });
});
