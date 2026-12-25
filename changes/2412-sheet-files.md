Fixed: Spreadsheet: a dashboard chart saved to Excel takes its error bars and names from what the tile shows, not from the whole table.
Fixed: Spreadsheet: dashboard tiles whose cells are named without a sheet read the dashboard's own cells when saved to Excel, whichever sheet is showing.
Fixed: Spreadsheet: a box chart with no categories on a dashboard is one box for each series in Excel, not one for each number.
Fixed: Spreadsheet: a formula that reads a cell of an array formula Chemweave can't calculate keeps its Excel value.
Fixed: Spreadsheet: an Excel value that depends on such an array formula is no longer saved once the cells the array reads have changed.
Fixed: Spreadsheet: a SUMIF or AVERAGEIF inside a formula Chemweave can't read no longer keeps an old Excel value after the cells it adds have changed.
Fixed: Spreadsheet: number formats of PivotTable values are kept in Excel files.
Fixed: Spreadsheet: a PivotTable made from a name that belongs to one sheet keeps that sheet, so it can be refreshed.
Fixed: Spreadsheet: a data table whose input cell was deleted in Excel stays that way, instead of using whatever cell is there now.
Fixed: Spreadsheet: page breaks Excel put in itself are no longer read as breaks added by hand.
Fixed: Spreadsheet: shapes and text boxes from Excel with no line or no fill no longer get one.
Fixed: Spreadsheet: a damaged Excel file with an array formula over millions of cells no longer uses up the memory.
