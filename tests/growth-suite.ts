// The growth check's tests of some kinds of files (tests/growth-*.test.ts, in several files so that
// they run side by side), and what it found the day it began.
import { describe, expect, it } from 'vitest';
import { growthOf, type Growth } from './growth';

/**
 * Faults that were there when the check began, by kind of file: what is slow, and the repeats that show it
 * (matched against 'open: ' or 'show: ', whichever is slow, and the repeat's name without a '(2)'; each repeat is of the first that fits it). It only shrinks: a fault mended comes off it (the test fails until
 * it does), and a new one is never added to make the check pass.
 */
export const KNOWN: Record<string, Record<string, RegExp>> = {
  cdxml: {
    'readGroups (src/io/cdxml.ts): each object of a group looks at every other in it': /^open: (?:what is in )?CDXML\/page\/group\/fragment(?:, each .*)?$/,
    'the drawing of bonds and structures at one place: each looks at every other there': /^show: (?:what is in )?CDXML\/page(?:\/group)?(?:\/fragment)?(?:\/b)?$/,
  },
  'docx, notes': { 'cmtString (src/document/comments.ts): the list of comments on the same words is made again for each': /^open: .*w:body\/w:p\/w:r(?:\/w:commentReference)?, each / },
  'docx, objects': { 'texOf: the LaTeX so far is looked through again for each part of an equation': /^open: \S+: (?:what is in )?\S*\/m:oMathPara\/m:oMath(?:\/m:\w+)*(?:, each .*)?$/ },
  'docx, tables and references': { 'resultLook (src/io/docx-read.ts): each mark of a field looks through all that follows it in the paragraph': /^open: \S+: \S*\/w:r\/w:fldChar(?:, each .*)?$/ },
  si: { 'readDocx (src/si/ms-read.ts): the text of a cell merged downward is read again for each row under it': /^show: \S+: \S*\/w:tbl\/w:tr(?:, each .*)?$/ },
  'docx, text': { 'readHeaderFooter (src/io/docx-read.ts): what a field says so far is read again at each mark inside it': /^open: \S+header1\.xml: w:hdr\/w:p\/w:r(?:\/w:fldChar)?, each/ },
  label: {
    'isocyanideR (src/chem/labels.ts): CN over and over is read again from each CN on': /^show: the label CN…/,
    'givenPairs (src/chem/given-pairs.ts): each of hundreds of ligands in one label looks through all of them': /^show: the label C\(VANOL…/,
  },
  xlsx: {
    'edit (src/sheet/workbook.ts): each picture put on a sheet is compared with all those there': /^open: \S+drawing1\.xml: (?:what is in )?xdr:wsDr(?:\/xdr:twoCellAnchor)?(?:, each .*)?$/,
    'colHasFormulas (src/sheet/workbook.ts): the columns that hold formulas are listed again for formula after formula, on opening too': /^(?:open|show): \S+sheet1\.xml: (?:what is in worksheet\/sheetData|worksheet\/sheetData\/row)(?:, each .*)?$/,
  },
  ods: { 'the cells of a row, repeated in it': /^open: \S+: what is in \S*\/table:table-row(?:, each .*)?$/ },
  text: {
    'shownHasRtl (src/text/layout.ts): a long word of tabs is read again for each line': /^open: a long word of tabs/,
    'unshy (src/text/layout.ts): a word is copied again for each soft hyphen in it': /^open: .*of soft hyphens/,
  },
};

/** A test for each kind of file (and the labels to try, for 'label'). */
export function checkGrowth(kinds: string[], labels: string[] = []): void {
  describe('small files with many copies of one part', () => {
    for (const kind of kinds) {
      it(`${kind}: opening and laying out four times the copies takes about four times as long`, async () => {
        const faults = Object.entries(KNOWN[kind] ?? {}), known = (name: string, step: number) => faults.find(([, is]) => is.test(`${step ? 'show' : 'open'}: ${name.replace(/ \(\d+\)/, '')}`))?.[0];
        // (one that ran out of time, or of memory, may be in either step)
        const causes = (g: Growth): (string | undefined)[] => (g.steps ? g.steps.map((i) => known(g.name, i)) : [known(g.name, 0) ?? known(g.name, 1)]);
        const all = await growthOf(kind, labels, (name, step) => known(name, step) !== undefined);
        expect(all.filter((g) => g.problem && causes(g).includes(undefined)).map((g) => `${g.name}: ${g.problem}`)).toEqual([]);
        // (one whose repeats are all well in step is mended: take it off the list)
        const near = new Set(all.flatMap((g) => [...(g.problem ? causes(g) : []), ...g.near.map((i) => known(g.name, i))]));
        expect(faults.map(([what]) => what).filter((what) => !near.has(what))).toEqual([]);
      }, 900_000);
    }
  });
}
