// Does a cell hold something of its own that a block of results, a template or a Total Row would write over?
import { rangesOverlap } from './refs';
/** Text or a formula, a drawn structure, a link, a Compound card, a picture placed in the cell or an array formula (formatting and notes alone are not content). */
export const cellHoldsContent = (c) => !!c && (!!c.input || !!c.structure || !!c.link || !!c.compound || !!c.array || !!c.rich);
/**
 * Whether cells of `area` show something worked out with no input of their own, which a block of
 * results written there would replace: a property column's values, or an array's spilled ones.
 */
export function calculatedIn(s, area) {
    for (const [c, d] of s.colDefs)
        if (d.firstRow <= s.lastDataRow && rangesOverlap(area, { r1: d.firstRow, r2: s.lastDataRow, c1: c, c2: c }))
            return true;
    for (const r of s.spills.values())
        if (rangesOverlap(area, r))
            return true;
    return false;
}
