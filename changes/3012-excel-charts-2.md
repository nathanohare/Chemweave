Fixed: Spreadsheet: a conditional formatting rule whose reference goes round the edge of the sheet follows its cell when that cell is cut and pasted.
Fixed: Spreadsheet: pasting Transpose turns a rule's reference that goes round the edge of the sheet to the near cell, not to one 16,000 rows away.
Fixed: Spreadsheet: a drawing for a cell whose row Undo takes away no longer goes to the row of another record.
Fixed: Spreadsheet: NO at the top of a list of SMILES is a compound, hydroxylamine, when property columns are inserted, not a heading.
Fixed: Spreadsheet: Fit Width measures a chemical formula and a number that read the same apart in a column of more than 20,000 rows.
Fixed: Spreadsheet: sorting a range no longer ends a pending Cut of a cell that the sort left in its place.
Changed: Spreadsheet: a workbook sorted thousands of times keeps nothing of the earlier sorts, which made each next one slower.
Fixed: Spreadsheet: cells cut for another workbook that change while the question about their labels is open are copied, also where typing had ended the cut.
Fixed: Spreadsheet: pasting into a merged block no longer turns SMILES in a cell hidden under the block into a structure.
Fixed: Spreadsheet: Ctrl+Enter from a time left as it was keeps the parts of a second when it fills a percent cell.
Fixed: Spreadsheet: a reply to a comment that waits for the author name goes to its comment where a sort has moved it meanwhile.
Fixed: Spreadsheet: FORECAST keeps a value that is far smaller than the known ones, which came out as 0.
Fixed: Spreadsheet: SUM adds a number written as text that @ takes from an array of one value, as it does from a longer array.
Fixed: Spreadsheet: a text box with a space before a measurement such as 1.05 g/cm³ goes into cells as the measurement, not as text.
Fixed: Spreadsheet: refreshing a query whose heading row was deleted keeps a heading such as 5 g as words in a column with a unit.
Fixed: Spreadsheet: opening a group beside a filter shows a row whose value was changed since the filter was applied, as a sheet without groups does.
Fixed: Spreadsheet: Print in grayscale prints a picture in gray after a style that has the word image( in a text.
Changed: Spreadsheet: Page Break Preview of thousands of print areas on a very large sheet opens much faster.
Fixed: Charts: two groups of a box and whisker chart whose labels read the same on one line are each drawn with their own subscripts.
Fixed: Charts: a curve fitted on a logarithmic x axis no longer stretches the y axis for a part of it at x values below zero.
Fixed: Charts: a fitted line on a logarithmic y axis shows its small end where it is less than a billionth of the largest value.
Fixed: Excel files: a formula in a damaged .xls file whose list of sheets ends too early reads the right sheet.
Fixed: Excel files: a sheet's own name that is left out of a very large .xls file shows #N/A in the cells that use it, not the value of the workbook's name of the same words.
Changed: Spreadsheet: Fill Down and Fill Right with thousands of blocks selected beside thousands of arrays are about 20 times faster.
