Fixed: Spreadsheet: typing an error such as #N/A, and opening a file with an error in a cell, now gives a real error (so ISNA and the like see it); text that only looks like an error stays text and saves as text.
Fixed: Spreadsheet: a value typed in Excel into a cell that a chemistry formula had spilled into is no longer erased when the file is opened again.
Fixed: Spreadsheet: a dashboard scatter or bubble chart saved for Excel keeps each series' own X values instead of using the first series' for all of them.
Fixed: Files: opening an OpenDocument spreadsheet whose sheet name had to be changed no longer breaks the formulas that read that sheet.
Fixed: Files: opening an Excel 5 or 95 workbook now reads its text and sheet names in the language it was saved in (Cyrillic, Greek, Japanese, Chinese, Korean and others).
Fixed: Spreadsheet: dates that a formula in a 1904-date workbook worked out, but this program can't, are no longer moved four years when the file is saved.
Fixed: Spreadsheet: a ChemDraw object changed in another program no longer overwrites text typed in its cell in Excel; the object stays over the cell and the text is kept.
Fixed: Files: OpenDocument durations of a day or more show all their hours (25:30:00, not 1:30:00).
Fixed: Files: an OpenDocument percentage cell with no stored value now reads the percentage it shows instead of 0%.
Fixed: Files: OpenDocument column widths, hidden columns and column looks apply to runs of more than 1,024 columns, up to the last column in use.
Fixed: Spreadsheet: bold, italic and other formatting on part of text typed with a leading apostrophe (such as 123 kept as text) is no longer lost when the workbook is saved.
Fixed: Spreadsheet: threaded comments from two people with the same display name stay two people when the workbook is saved.
