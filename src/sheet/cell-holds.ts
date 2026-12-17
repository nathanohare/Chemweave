// Does a cell hold something of its own that a block of results, a template or a Total Row would write over?

import type { Cell } from './workbook';

/** Text or a formula, a drawn structure, a link, a Compound card, a picture placed in the cell or an array formula (formatting and notes alone are not content). */
export const cellHoldsContent = (c: Cell | undefined): boolean =>
  !!c && (!!c.input || !!c.structure || !!c.link || !!c.compound || !!c.array || !!c.rich);
