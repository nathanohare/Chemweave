Fixed: Spreadsheet: refreshing a query whose new results have a column with the same name as a column you added by hand keeps your column (its header is numbered, as Excel does for repeats) instead of writing the results over it.
Fixed: Spreadsheet: Copy leaves out the rows a filter or Hide Rows hides, so pasting in the same workbook no longer brings the hidden records back; formulas still move by each cell's own distance.
Fixed: Spreadsheet: Copy works on several selected areas that share their rows or columns, and says so when they don't line up, instead of copying only the first area.
Fixed: Spreadsheet: the Simplex LP method in Solver no longer stops at the starting point when the costs are very small numbers.
Fixed: Spreadsheet: typing 00123 or a formula into a cell formatted as Text keeps it as text.
Fixed: Spreadsheet: formulas that pointed at a deleted sheet show #REF! and stay that way when a new sheet is given the same name.
Fixed: Spreadsheet: text on the clipboard from another program that happens to match cells you just cut is pasted as text; the cut cells stay where they were until you paste them.
Fixed: Spreadsheet: sorting a table made with Format as Table sorts only the table's rows, not cells below it.
Fixed: Spreadsheet: a Custom data validation rule is checked with the value you typed in the cell, not the one it held before.
Fixed: Spreadsheet: choosing an identifier such as 00123 from a drop-down list keeps it as text instead of turning it into 123.
Fixed: Spreadsheet: charts are redrawn when calculated chemistry results arrive, instead of staying stale.
Fixed: Spreadsheet: Format as Table gives each table a name that no table on another sheet has, and the Table Name box refuses a name another table or a defined name already uses.
Fixed: Spreadsheet: in a browser, a query refreshes from the file picked for its own workbook, not one of the same name picked for another workbook.
Fixed: Spreadsheet: Enter and Tab in a selected block skip hidden rows and columns.
Fixed: Spreadsheet: printing shows conditional formatting colors, data bars, icon sets and sparklines.
Fixed: Spreadsheet: Conditional Formatting applies to every cell you select, including empty ones below the data, so data typed there later is formatted.
Fixed: Spreadsheet: pasting one copied block over a very large selection is refused with a message past 2 million cells, instead of freezing the sheet.
