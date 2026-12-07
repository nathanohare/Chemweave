Fixed: Spreadsheet: a formula that reads a data table's results through INDIRECT or OFFSET, such as =SUM(INDIRECT("C4:C5")), now shows their sum instead of 0.
Fixed: Spreadsheet: a data table whose formula or values to try read another data table's results, directly or through INDIRECT or OFFSET, now uses those results instead of blank cells, whichever table was made first.
Fixed: Spreadsheet: an array that would spill over a data table's results now shows #SPILL!, as in Excel, instead of covering them.
Fixed: Spreadsheet: a formula on another sheet that reads data table results beyond the sheet's last filled row or column now updates with them.
Fixed: Spreadsheet: an array spilled from a data table's results through INDIRECT or OFFSET, and the formulas that read it, now update when the table's results change.
Fixed: Spreadsheet: a data table in the first row or column of a sheet, as a file can hold, now shows #REF! instead of reading values from the far end of the sheet.
