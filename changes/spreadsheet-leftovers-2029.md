Fixed: Spreadsheet: Formulas read whole rows, such as `=SUM(3:3)` or `=ROW(Sheet1!3:5)`, instead of giving `#NAME?`.
Fixed: Spreadsheet: `ROWS`, `COLUMNS` and `COUNTBLANK` of a sheet that is not in the workbook give `#REF!` when the sheet is named through `INDIRECT`, `OFFSET`, `IF` or a defined name too, instead of a number.
Fixed: Spreadsheet: Clearing a picture placed in a cell of a Data Table brings the calculated result back at once.
Fixed: Spreadsheet: Feb 29 typed without a year is accepted as a date limit in a leap year.
Fixed: Spreadsheet: Fill gives a typed cell back to its property column also when the column is filled together with others, or when only a structure lies below.
Fixed: Spreadsheet: Pasting a property column's own formula over a typed cell gives the cell back to the column, so it follows later changes of the column.
Fixed: Spreadsheet: Merge & Center says that a link is lost when the upper left cell's link gives way to another cell's.
Fixed: Spreadsheet: Home and Ctrl+Home go to the first cell shown when the first rows or columns are hidden.
Fixed: Spreadsheet: Replace names the sheet of the cell it changed when the next match is on another sheet.
Fixed: Spreadsheet: Messages about a single row say "1 of 1 row shows" and "1 row of", in filters, Advanced Filter and dashboards.
Fixed: Spreadsheet: Moving Average refuses an interval that is not a whole number, such as 2.5, instead of cutting it to 2.
Fixed: Spreadsheet: A sheet with title rows or columns is no longer said to be too large to print slightly too early.
Fixed: Spreadsheet: Old .xls files: rows hidden by hand under filter arrows are no longer called hidden by a filter.
Fixed: Spreadsheet: Old .xls files: rows are hidden where the sheet hides every row that has no settings of its own.
Fixed: Spreadsheet: OpenDocument spreadsheets: a row of height 0 is hidden also when the file does not say how its height was set.
Fixed: Spreadsheet: Excel files: the cells after a shared formula whose first cell has a damaged name keep their formulas.
Fixed: Spreadsheet: Excel files: a picture placed far past the end of the sheet by a damaged file is held at the last cell.
