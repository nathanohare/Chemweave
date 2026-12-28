Fixed: Spreadsheet: a SMILES typed in a cell and drawn a moment later no longer takes the place of a formula typed there meanwhile that gives the same text.
Fixed: Spreadsheet: Convert Column to Values converts the column it was asked for when columns are inserted before it while its results are still being calculated.
Fixed: Spreadsheet: Structure from Name on a column of names stops, with a message, when something was put in the sheet's last column meanwhile, instead of pushing it off the sheet.
Fixed: Spreadsheet: sorting by a column of formulas such as =MW(A2) waits for values that are still being calculated, instead of leaving the rows in the wrong order.
Fixed: Spreadsheet: the Sort window waits for such values, and for the molecular weights of structures, too.
Fixed: Spreadsheet: copying cells whose structures are still being read waits for them, so other programs get their SMILES instead of empty cells.
Fixed: Spreadsheet: Insert Link on a property column or on a spilled array keeps the calculated values, instead of writing the address over them.
Fixed: Spreadsheet: Goal Seek refuses a changing cell that holds a structure, instead of reporting a solution that the cell can't show.
Fixed: Spreadsheet: a Data Analysis window says so when its input range is more than one block of cells, instead of leaving out all but the first.
Fixed: Spreadsheet: a Data Analysis window refuses an input range with too many cells, such as two filled cells at opposite corners of a sheet, instead of using up all memory.
Fixed: Spreadsheet: Format as Table keeps a repeated header that reads as a formula (=1+1 typed as text) as text, instead of making it a formula.
Fixed: Excel files: an array formula (Ctrl+Shift+Enter) that uses chemistry, such as =MW(A1:A2), keeps the size of its block when the file is opened again.
Fixed: Excel files: a workbook that counts its days from 1904 says on opening which formulas give other values here because they use a date as a plain number, and Excel's own values of them stay in the file.
Fixed: Excel files: the value that Excel saved for a formula Chemweave can't calculate stays in the file when the cell is formatted, instead of becoming #NAME?.
Fixed: Excel files: saving says so when a chart keeps older values because a cell of its data holds an error.
Fixed: Excel files: a custom view goes on working after one of its sheets was renamed in Excel.
Fixed: Excel files: a comment with replies is read from the copy Excel keeps of it when the file has lost the comment itself, instead of being left out.
Fixed: Excel files: a formula in an old .xls file that uses a name of the whole workbook no longer takes the value of a name of its own sheet spelled the same.
Fixed: OpenDocument files: a formula of an .ods file that Chemweave can't calculate saves to .xlsx with the value the file had, instead of #NAME?.
Changed: Spreadsheet: copying a block with thousands of merged cells is many times faster.
Changed: Spreadsheet: Create Names from Selection on thousands of labels is many times faster.
Changed: Excel files: a workbook with thousands of cells that share one long text with formatting in it opens many times faster.
