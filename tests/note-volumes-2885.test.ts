// Bold numbers in notes: a journal's volume, which Renumber SI must leave alone, or a compound's number. Made-up references.
import { describe, expect, it } from 'vitest';
import { DocBuilder } from '../src/io/doc-build';
import { linkTypedIds, type SiView } from '../src/si/manuscript';

const view = { targets: [{ kind: 'compound', key: 'k', label: '55', gone: false }], seqs: [], uncited: [] } as unknown as SiView;
/** How many of a note's bold 55 (between asterisks; a title in italics between underscores) are linked as the compound. */
function linked(text: string): number {
  const b = new DocBuilder();
  b.text('A sentence.', {});
  b.object({ kind: 'note', runs: text.split(/(\*[^*]+\*|_[^_]+_)/).filter(Boolean).map((t) => (t[0] === '*' ? { text: t.slice(1, -1), bold: true } : t[0] === '_' ? { text: t.slice(1, -1), italic: true } : { text: t })) } as never, {});
  b.endPara({});
  return linkTypedIds(b.finish({}), view).made;
}

describe('a bold number in a note', () => {
  it('is left alone where it is a journal’s volume', () => {
    for (const t of ['Smith (2019). Tetrahedron, *55*(3), 1234-1240.', 'Smith (2019) Tetrahedron *55*, 1234.', 'Nature *55* (7746), 123 (2019)', 'Tetrahedron *55*, 1234.', 'Org. Lett. *55*, 1234.', 'Org. Lett. 2019, *55*, 1234.', 'Angew. Chem., Int. Ed. *55*, 1234–1240 (2016).', 'J. Phys. Chem. A *55*, 1234.', 'J. Am. Chem. Soc. 1999, *55*: 1234.',
      'Smith et al., 2019, *55*, 1234.', 'Nature 2019, *55* (3), 12.', 'Tetrahedron Lett. *55* (2014) 1234', 'Nature Chemistry *55*, e1234.', '_Catalysts_ *55*, 512.', '_Catalysts_ 2019, *55*, 512.', 'Catalysts *55*, 512 (2019).', 'Org. Lett. 2019, *55*.',
      'Chem. Eur. J. *55*, 1234.', 'Chem.-Eur. J. *55*, 1234.', 'Proc. Natl. Acad. Sci. U.S.A. *55*, 1234.', 'J.Am.Chem.Soc. *55*, 1234.', 'Org. Lett. *55*, 123a.', 'Org. Lett. *55*, 123 ff.', 'Aust. J. Chem. *55*, 1234 and 1240.', 'J. Am. Chem. Soc. *55*, 1234 [link]', 'Tetrahedron 1999 *55* 1234', 'Tetrahedron: Asymmetry *55*, 1234.', 'Ibid. *55*, 1234.', 'Synthesis *55*, 123.']) expect(linked(t), t).toBe(0);
  });
  it('is linked where it is a compound’s number', () => {
    for (const t of ['Compd. *55*, 78% yield', 'Compound No. *55*, 2 mg', 'Run in MeOH. *55*, 90% yield', 'Compound *55* (20000 Da)', 'Compound *55* was made in 2019.', 'In 2019, *55* was isolated.', 'In 2019, *55*, 57, and 60 were isolated.', 'Compd. *55* (2019)', 'Product *55*, 12.', 'Formed _in situ_ *55*, 14.', 'The salt of *55*, 57 (2019).', '_N_-*55*, 14.', 'Ketone *55*, 1.5 equiv', 'Ketone *55*, 57 and 60', 'Synthesis *55*, 57.', 'Starting Materials *55*, 57.', 'Cell *55*, 12.']) expect(linked(t), t).toBe(1);
    expect(linked('For *55*, see _Org. Lett._ *55*, 1234.')).toBe(1);
  });
  it('is told from a volume in the text itself too', () => {
    const inText = (text: string): number => {
      const b = new DocBuilder();
      for (const t of text.split('*')) b.text(t, t === '55' ? { bold: true } : {});
      b.endPara({});
      return linkTypedIds(b.finish({}), view).made;
    };
    expect([inText('Made as in Org. Lett. 2019, *55*, 1234.'), inText('Ketone *55*, 78% yield.')]).toEqual([0, 1]);
  });
});
