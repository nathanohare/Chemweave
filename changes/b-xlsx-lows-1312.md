Fixed: Spreadsheet: text stored as a CDATA section in an OpenDocument spreadsheet cell is no longer lost on opening.
Fixed: Spreadsheet: opening an OpenDocument spreadsheet no longer changes a sheet named TRUE() or FALSE() inside a formula.
Fixed: Spreadsheet: old Excel (.xls) formulas that use a function Chemweave cannot work out keep their formula text and the value Excel last calculated instead of #NAME?, and names and shared formulas using them are kept; TRUE() and FALSE() read as TRUE and FALSE.
Fixed: Spreadsheet: Formula Style turned off on a cell (text, number or empty), column or row stays off after saving and reopening an Excel file; a structure cell from an older file is not read as turned off.
Fixed: Spreadsheet: opening an Excel file with very many equal cells is no longer slow when chemistry cells are put back.
Fixed: Spreadsheet: a chemistry formula pointing at a row deleted in Excel now shows #REF! as Excel does, and a range that lost its first or last row shrinks to the rows left instead of becoming a plain number, however many rows went; when the rows left cannot be told, the cell keeps the value Excel calculated.
Fixed: Spreadsheet: conditional formatting and validation rules that read another sheet follow rows put in or taken out on that sheet in Excel, and are kept as they were when where the rows went cannot be told.
Fixed: Charts: charts in Word and PowerPoint files that share one data workbook part keep and save one copy of it (two separate parts with the same content stay two), and a workbook too large to keep is now reported.
Fixed: Charts: a chart over several sheets no longer keeps a data workbook that does not match its moved references.
Fixed: Charts: stacked and 100% stacked line charts are drawn stacked, as Excel draws them.
Fixed: Spreadsheet: a picture placed in a cell is copied by Copy, Paste, Cut and Fill Down, as in Excel, and a cell holding only a picture is no longer taken for an empty one.
Fixed: Spreadsheet: ICO and HD Photo pictures on a sheet are read back, pictures are typed by the file's content types (only picture kinds Chemweave knows, ahead of the file name), and a packed DIB picture now shows.
Fixed: Spreadsheet: pictures and notes added in Excel to a dashboard sheet are kept on the sheet made beside it.
