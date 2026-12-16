Fixed: Spreadsheet: text stored as a CDATA section in an OpenDocument spreadsheet cell is no longer lost on opening.
Fixed: Spreadsheet: opening an OpenDocument spreadsheet no longer changes a sheet named TRUE() or FALSE() inside a formula.
Fixed: Spreadsheet: old Excel (.xls) formulas that use a function Chemweave cannot work out now show the value Excel last calculated instead of #NAME?.
Fixed: Spreadsheet: Formula Style turned off on a cell stays off after saving and reopening an Excel file.
Fixed: Spreadsheet: opening an Excel file with very many equal cells is no longer slow when chemistry cells are put back.
Fixed: Spreadsheet: a chemistry formula pointing at a row deleted in Excel now shows #REF! as Excel does, and a range that lost its first or last row shrinks to the rows left instead of becoming a plain number.
Fixed: Spreadsheet: conditional formatting and validation rules that read another sheet follow rows put in or taken out on that sheet in Excel.
Fixed: Charts: charts in Word and PowerPoint files that share one data workbook keep and save one copy of it, and a workbook too large to keep is now reported.
Fixed: Charts: a chart over several sheets no longer keeps a data workbook that does not match its moved references.
Fixed: Charts: stacked and 100% stacked line charts are drawn stacked, as Excel draws them.
Fixed: Spreadsheet: a picture placed in a cell is copied by Copy, Paste, Cut and Fill Down, as in Excel.
Fixed: Spreadsheet: ICO and HD Photo pictures on a sheet are read back, pictures are typed by the file's content types, and a packed DIB picture now shows.
Fixed: Spreadsheet: pictures and notes added in Excel to a dashboard sheet are kept on the sheet made beside it.
