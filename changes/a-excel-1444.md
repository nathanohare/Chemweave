Fixed: Spreadsheet: a picture placed in a cell is now pasted with its cell after Chemweave was closed and opened again, or in another window with the same workbook open.
Fixed: Spreadsheet: a conditional format with a chemistry formula over several blocks of cells now reads the right cells in every block after columns were put in or taken out in Excel (it becomes a rule for each block where they no longer read alike).
Fixed: Spreadsheet: a data validation rule with a chemistry formula over several blocks of cells now reads the right cells in every block after columns were put in or taken out in Excel.
Fixed: Spreadsheet: a box and whisker chart with labels in two or more levels keeps them all when saved to and opened from an Excel file, and draws a box for each group's label.
Fixed: Slides and Document: a box and whisker chart with labels in two or more levels, read from the numbers kept in a PowerPoint or Word file, now has every level's labels.
Fixed: Spreadsheet: a chart from an Excel file whose number labels were changed to words here now has the words in the saved file, instead of blank labels, until Excel redraws it.
Fixed: Spreadsheet: an array formula in a table's totals row is now saved as one in the table as well as in its cell.
Fixed: Spreadsheet: a chart of dates in a workbook that counts them from 1904, on a sheet or in a dashboard, now has the right dates in the copy of its numbers saved in the Excel file (they were four years and a day late in programs that read the copy).
Fixed: Spreadsheet: a chemistry formula with a quoted reference across several sheets ('Jan:Feb'!A1) now follows its first or last sheet being renamed in Excel.
Fixed: Spreadsheet: renaming a sheet here now also changes quoted references across several sheets that start or end at it.
Fixed: Spreadsheet: a formula that reads a whole spilled array (A1#) Chemweave can't calculate no longer keeps Excel's old value after a cell in the array's block is changed.
Fixed: Spreadsheet: cell formulas and defined names that another program wrote into an Excel file with an equals sign in front now open with one equals sign, not two; so do references in charts (their error bars too), sparklines, calculated table columns and print areas.
Fixed: Spreadsheet: a workbook with a very long run of formulas Chemweave can't calculate, each reading the one above, now opens and saves.
Fixed: Spreadsheet: big formatted blocks of empty cells in an old Excel workbook (.xls) keep all their formatting, however many cells they have.
Fixed: Spreadsheet: a conditional format that turns bold, italic or underline off is now shown and saved, and can be set by hand (As the cell, On or Off in the rule's window).
Fixed: Spreadsheet: a dashboard chart whose labels are numbers now refers to them as labels in the Excel file, as its cells hold them.
