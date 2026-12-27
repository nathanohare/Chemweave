Fixed: Spreadsheet: an Excel file with more cells in a row than a sheet has columns no longer puts the extra ones in the next row. They are left out.
Fixed: Spreadsheet: in an Excel file, each cell of a shared formula that names a table or another workbook, or uses a range such as `A1:INDEX(…)`, refers to its own cells, not to those of the first.
Fixed: Spreadsheet: a damaged column entry in an Excel file no longer loses the widths and formatting of the columns after it.
Fixed: Spreadsheet: an Excel file with very many array formulas over whole columns opens with the cells the last of them fill as theirs, not as typed values.
Fixed: Spreadsheet: a workbook with a sheet name Excel doesn't allow keeps its structures and chemistry formulas when it is saved as an Excel file.
Fixed: Spreadsheet: a damaged conditional formatting or Data Validation rule in a workbook saved by Chemweave can no longer stop Chemweave or damage the file saved from it. It is left out alone, with a message.
Fixed: Spreadsheet: a workbook with whole rows whose Formula Style is off, and formatting on many columns, opens without filling memory with empty cells.
Fixed: Spreadsheet: an Excel chart with an unknown kind of trendline opens, without that trendline. One saved by Chemweave with an unknown dash or marker opens with the usual one.
Fixed: Spreadsheet: an Excel file with many charts that reach the last row of the sheet opens without a long wait.
Fixed: Spreadsheet: an Excel file with an embedded object whose place in the sheet is damaged no longer stops Chemweave.
Fixed: Spreadsheet: sparklines and custom views of an Excel file with cells outside the sheet no longer stop Chemweave when it is saved.
Fixed: Spreadsheet: an Excel file with a damaged drawing of its notes no longer takes very long to open.
Fixed: Spreadsheet: a name in an old Excel file (.xls) that is a cell in today's larger sheets, such as RUN1, opens with an underscore before it, as in Excel, and its formulas keep their values.
Fixed: Spreadsheet: a formula in an old Excel file (.xls) that uses another sheet's own name for a cell refers to that sheet, not to a name of the same spelling elsewhere.
Fixed: Spreadsheet: an OpenDocument spreadsheet with very many tall rows whose only values are past the last column opens with no more of their heights than there is room for.
Fixed: Spreadsheet: an OpenDocument spreadsheet with empty text across thousands of columns opens without a long wait.
Fixed: Spreadsheet: an OpenDocument spreadsheet with rows or text inside thousands of groups opens without a long wait.
Fixed: Spreadsheet: an OpenDocument spreadsheet with many filters over a tall sheet opens without a long wait.
