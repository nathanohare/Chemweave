Fixed: Spreadsheet: BYROW over whole columns and BYCOL over whole rows go to the end of the sheet, as in Excel. They stopped at the last cell in use, so counting empty rows came out too low.
Fixed: Spreadsheet: 1e2% typed into a column shown in percent is 100, not text.
Fixed: Spreadsheet: a number typed with a unit and more than 30 decimal places gets a number format that Excel can open.
Fixed: Spreadsheet: averages and spreads of numbers near 1E308 are no longer an error where the answer can be shown.
Fixed: Spreadsheet: a chart's text is dark on a background that is almost see-through. It was white, and could not be read.
Fixed: Spreadsheet: pasted text that is marked as neither raised nor lowered does not become superscript letters.
Fixed: Files: a SYMBOL field in a Word file whose Shift-JIS code is no character shows nothing instead of an unrelated character.
Fixed: Files: a long chart cut short on opening an Office file takes up less of the room shared by the file's charts, so more of them are read.
Fixed: Files: a comment with a line that says "Reply:" is read back whole from an Excel file that another program saved.
Changed: Files: clearer messages about missing settings and headers, damaged notes, links to other workbooks, and names that got an underscore.
Under the hood: small faults in reading damaged footnote tables, PivotTable sources, rich values and connectors' alt text.
