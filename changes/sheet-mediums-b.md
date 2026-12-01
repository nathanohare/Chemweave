Fixed: Spreadsheet: a picture, chart or shape reaching past the last column or row of a sheet is saved ending in that column or row, so Excel opens the file instead of refusing the drawing.
Fixed: Spreadsheet: a structure in merged cells, saved as a ChemDraw object and changed in ChemDraw from Excel, comes back into its own cell instead of staying unchanged beside a leftover object.
Fixed: Spreadsheet: old Excel (.xls) workbooks whose shared text splits exactly at a record boundary open with every cell's text in place.
Fixed: Spreadsheet: formulas over a range of sheets (Sheet1:Sheet3!A1) in OpenDocument and old Excel workbooks keep every sheet, and sheet names with spaces are quoted as Excel writes them.
Fixed: Spreadsheet: a bubble chart on a dashboard is saved for Excel with its x values and the bubble sizes the dashboard shows, and dashboards never combine a bubble chart's rows by label.
Fixed: Spreadsheet: the Function Arguments window puts SUMIFS, COUNTIFS, IFS, SWITCH, LET and LAMBDA arguments in the right boxes (criteria in pairs, the calculation last) and numbers them name1, name2.
Fixed: Spreadsheet: Merge & Center keeps a lone value that isn't in the top-left cell, moving it there as Excel does.
Fixed: Spreadsheet: changing a Data Validation rule's "Applies to" to fewer cells takes the rule off the others, and a formula left in the boxes no longer blocks saving a rule set to "Any value".
Fixed: Spreadsheet: Text to Columns asks before replacing cells to the right that already hold something, structures included.
