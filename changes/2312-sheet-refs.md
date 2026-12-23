Fixed: Spreadsheet: `SUMIF` and `AVERAGEIF` add every matching cell, not just the first, when the sum range is one cell given through `INDEX`, `IF`, `CHOOSE`, `IFERROR`, `IFNA` or `@`, such as `=SUMIF(A1:A3,1,INDEX(B1,1,1))`.
Fixed: Spreadsheet: `SUMIF` and `AVERAGEIF` add every matching cell when the sum range is a whole row or column that `INDEX` takes out of a block.
Fixed: Spreadsheet: `SUMIF`, `AVERAGEIF` and `COUNTIF` give `#REF!` when `INDEX` asks for a place outside a single cell, instead of reading the cell.
Fixed: Spreadsheet: A Data Table that reads a `SUMIF` is no longer left with old results when the sum comes to include the results of another Data Table.
Fixed: Spreadsheet: Go To Special selects every cell a `SUMIF` adds as its precedents when only the first cell of the sum range is written, such as `=SUMIF(A1:A3,1,B1)`.
Fixed: Spreadsheet: Excel files: the value kept for a formula Chemweave can't calculate is dropped when any cell its `SUMIF` adds changes.
Fixed: Spreadsheet: `ROWS`, `COLUMNS` and `COUNTBLANK` give `#REF!` for a sheet that is missing, a place off the sheet or outside an `INDEX` block, or text that is no reference, also inside `IF`, `CHOOSE`, `LET` or `IFNA` and in a defined name.
Fixed: Spreadsheet: Whole rows and columns, such as `3:5` and `B:D`, can be typed in the Name Box and in the windows that ask for a range.
Fixed: Spreadsheet: Merge & Center says that the upper left link is kept when the cells hold links and no values.
Fixed: Spreadsheet: Old .xls files: whole rows and columns in formulas stay whole (`5:7`, `A:A`), instead of ending at column IV or row 65,536.
Fixed: Spreadsheet: Excel files: a new sheet that has the name of a dashboard deleted in Excel opens as the new sheet, not as the dashboard.
Fixed: Spreadsheet: Excel files: a damaged hidden name no longer makes a new first sheet open as a deleted dashboard.
