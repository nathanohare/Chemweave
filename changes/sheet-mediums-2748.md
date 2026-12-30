Fixed: Spreadsheet: Page Up on the first row, or Page Down on the last, no longer freezes the app when the selected cell is in a hidden column.
Fixed: Spreadsheet: a formula typed with ; between its arguments is saved to .xlsx with commas, as Excel needs.
Fixed: Spreadsheet: Sort stops, and says so, where it would move values under merged cells and hide them.
Fixed: Spreadsheet: a chart series renamed in Word or PowerPoint keeps its new name here.
Fixed: Spreadsheet: a formula with @ before a calculation over blocks, such as =@SUM(A1:A5*B1:B5), gives the same number in Excel.
Fixed: Files: a workbook with a long run of apostrophes in a formula opens without stalling.
Fixed: Files: a workbook with saved array formulas that claim to fill the sheet opens without stalling.
Fixed: Files: a workbook with a PivotTable over whole rows and columns is saved without running out of memory.
Fixed: Spreadsheet: Convert to Range on a table of whole columns no longer freezes the app: the first rows and the cells in use keep the table's formatting.
Fixed: Spreadsheet: a structure that can't be read, such as one in a damaged saved filter, no longer leaves the sheet's other chemistry formulas at #BUSY!.
Fixed: Spreadsheet: a workbook whose saved filter has a damaged structure says so when it is opened, and the filter can be cleared.
Fixed: Spreadsheet: FILTER and SORTBY take whole columns from two sheets in use to different rows.
Fixed: Spreadsheet: a treemap or decomposition tree no longer counts rows with a blank first category in its total.
Fixed: Spreadsheet: From Workbook reads the sheets that a 3-D reference such as =SUM(Jan:Mar!B1) goes over.
Fixed: Spreadsheet: Open on PubChem always opens the compound's own page, not an address saved in the file.
