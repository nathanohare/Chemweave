Fixed: Spreadsheet: a number too large to hold, such as 1E500, stays as text, typed or in an .xlsx or .ods file, instead of being dropped or becoming a number shown as NaN.E+Infinity.
Fixed: Spreadsheet: =@A1:A3% takes the cell of its own row, then the percent, as Excel reads it, not always the first row.
Fixed: Spreadsheet: ROW, COLUMN and OFFSET take a name that LET gives to a single cell, instead of answering #VALUE!.
Fixed: Spreadsheet: ROWS and COLUMNS answer with the error they are given, such as #REF!, instead of 1. A cell that holds an error is still one row and one column.
Fixed: Spreadsheet: XMATCH and XLOOKUP for a blank give the same answer whatever is typed in a far cell of the sheet.
Fixed: Spreadsheet: a workbook whose saved Solver model claims millions of constraints no longer freezes the Solver window.
Fixed: Spreadsheet: Solver's Simplex LP says that a constraint gives an error at the start, instead of reporting a solution.
Fixed: Spreadsheet: Goal Seek, Solver and Data Tables use the values they try in blank cells beyond the sheet's last used row or column.
Fixed: Spreadsheet: a name that uses another name with OFFSET or INDIRECT is kept up to date like one that uses them itself.
Fixed: Spreadsheet: cells that failed when the chemistry engine stopped are calculated again when it restarts.
Fixed: Spreadsheet: a trendline equation whose first number is too large or too small to hold shows it as a power of ten, not as 0 or Infinity.
Fixed: Spreadsheet: Subtotal ▸ Remove All shows the collapsed rows again on a filtered list too, all but those the filter leaves out.
Fixed: Spreadsheet: SUBTOTAL follows a filter change that hides no further row.
Fixed: Spreadsheet: Data Table takes whole selected columns only as far as their cells go, and refuses more than 100,000 result cells, instead of freezing at every edit.
Fixed: Spreadsheet: Data Table asks before its results replace what cells hold, and isn't put over merged cells, tables, PivotTables or a spilled array.
Fixed: Spreadsheet: Data Analysis output no longer leaves an old structure, link or compound in the cells its report leaves blank.
Fixed: Spreadsheet: a conditional formatting rule set with Use a Formula is checked, and a formula that can't be read is refused with the reason.
Fixed: Spreadsheet: Get Data from a workbook keeps the first row of a table that has no header row, and opens a table that is only a totals row.
Fixed: Spreadsheet: Isotope Pattern goes clear of spilled arrays, property columns, tables, PivotTables and merged cells instead of writing over them.
Fixed: Spreadsheet: a text or blank conditional formatting rule on several ranges colors the same cells in Excel as here.
Fixed: Spreadsheet: chemistry formulas in a workbook that counts its dates from 1904 are found again after its rows are sorted or moved in Excel.
Fixed: Spreadsheet: a name with relative references in an old .xls file is left out, and said, instead of pointing at the wrong cells; formulas that use it keep their last value.
