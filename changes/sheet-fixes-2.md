Fixed: Spreadsheet: refreshing a query whose new results have a column with the same name as a column you added by hand keeps your column (its header is numbered, as Excel does for repeats) instead of writing the results over it.
Fixed: Spreadsheet: Copy leaves out the rows a filter or Hide Rows hides, so pasting in the same workbook no longer brings the hidden records back; formulas still move by each cell's own distance.
Fixed: Spreadsheet: Copy works on several selected areas that share their rows or columns, and says so when they don't line up, instead of copying only the first area.
Fixed: Spreadsheet: the Simplex LP method in Solver no longer stops at the starting point when the costs are very small numbers or of very different sizes.
Fixed: Spreadsheet: typing, pasting text from another program, Flash Fill and picking from a drop-down list put 00123 or a formula into a cell formatted as Text as text, and data validation checks what was typed in such a cell as text.
Fixed: Spreadsheet: formulas that pointed at a deleted sheet show #REF! and stay that way when a new sheet is given the same name.
Fixed: Spreadsheet: text on the clipboard from another program that happens to match cells you just cut is pasted as text; the cut cells stay where they were until you paste them (in the desktop app, and in a browser that lets the page read the clipboard's HTML).
Fixed: Spreadsheet: sorting or filtering a table made with Format as Table uses only the table's records, not its Total Row or cells below it.
Fixed: Spreadsheet: a Custom data validation rule is checked with the value you typed in the cell, not the one it held before.
Fixed: Spreadsheet: choosing an identifier such as 00123, 1E5 or 1.50 from a drop-down list keeps it as text instead of turning it into a number; a list from cells uses the cell's own value.
Fixed: Spreadsheet: charts are redrawn when calculated chemistry results arrive, instead of staying stale.
Fixed: Spreadsheet: Format as Table gives each table a name that no other table or defined name has, and the Table Name box and the Name Manager refuse a name another table or name already uses.
Fixed: Spreadsheet: in a browser, a query refreshes from the file picked for it, not one of the same name picked for another query or workbook.
Fixed: Spreadsheet: Enter and Tab in a selected block skip hidden rows and columns.
Fixed: Spreadsheet: printing shows conditional formatting colors, data bars, icon sets and sparklines, and the printer is asked to keep background colors.
Fixed: Spreadsheet: Conditional Formatting applies to every cell you select, including empty ones below the data, so data typed there later is formatted; whole columns and rows still stop at the cells in use.
Fixed: Spreadsheet: pasting more than 2 million cells at once, as one block or repeated over a large selection, is refused with a message instead of freezing the sheet.
Fixed: Spreadsheet: Paste Special (Formulas, Transpose, Column Widths, Validation) after copying cells with hidden rows or several areas puts formulas, widths and rules where the cells copied belong.
Fixed: Spreadsheet: a sparkline of cells on another sheet is redrawn when their values change.
