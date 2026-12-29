Fixed: Spreadsheet: a drop-down list whose source is a whole sheet (=$A:$XFD) opens at once instead of freezing.
Fixed: Spreadsheet: Find in thousands of separately selected cells of one row or column no longer freezes.
Fixed: Spreadsheet: MAP over whole columns no longer gives #NUM! when its LAMBDA uses the row of a cell on another sheet.
Fixed: Spreadsheet: a name of the workbook written with a sheet (Sheet2!Rate) keeps its value when that sheet is deleted, instead of becoming #REF!, while another sheet can say it.
Fixed: Spreadsheet: deleting hundreds of separate rows of a sheet no longer freezes it when a property column reads only its own row.
Fixed: Spreadsheet: a paste that waits for copied cells to be calculated no longer pastes something else copied meanwhile.
Fixed: Excel files: a PivotTable whose report lost some of many deleted rows is no longer saved as if it still had them.
Fixed: Excel files: a table moved to other cells is saved with its calculated column's formula for those cells, so rows added in Excel calculate from the right ones.
Fixed: Excel files: in a workbook that counts its dates from 1904, changing a date's number format no longer leaves old results in the formulas that read it.
Fixed: Excel files: in a workbook that counts its dates from 1904, a formula with the name of a date function in its text is reported when its result differs.
Fixed: Excel files: a small damaged or crafted workbook whose PivotTable repeats a filter field thousands of times no longer freezes on opening.
