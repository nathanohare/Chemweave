Fixed: Spreadsheet: Go To Special ▸ Precedents no longer freezes the window on a long column of formulas, and selects the cells they read as whole blocks.
Fixed: Spreadsheet: Advanced Filter reads a date, a percentage or a number with a thousands comma after an operator (>=10/1/2026, >50%, >1,000) as a number, as COUNTIF does.
Fixed: Spreadsheet: a conditional formatting rule whose value is typed as a date, a percentage or 1,000 compares with that number instead of with text.
Fixed: Spreadsheet: INDIRECT accepts a defined name, so a drop-down list that depends on another cell (=INDIRECT(A2)) works.
Fixed: Spreadsheet: an array or a range given as a criterion, a rank or an index gives one answer for each value, as in =SUM(LARGE(A1:A4,{1,2,3})) and =SUM(COUNTIF(A2:A5,{"Pd","Ni"})); so do IFS, SWITCH, CHOOSE, CEILING, FLOOR, FACT and COMBIN.
Fixed: Spreadsheet: SUMPRODUCT and LOOKUP formulas with a condition on a range, read from an Excel file saved without dynamic arrays, no longer get an @ that changed their answer.
Fixed: Spreadsheet: AND and OR leave out empty cells and cells holding text when cells are named one by one, as they do in a range.
Fixed: Spreadsheet: SUM and the like leave out text in a single cell given by a defined name or a LET variable, instead of showing #VALUE!.
Changed: Spreadsheet: thousands of lookups or COUNTIF and SUMIF formulas over one table calculate many times faster.
Fixed: Spreadsheet: SUMPRODUCT, XLOOKUP and MATCH accept a condition on a whole column beside another whole column, as in =SUMPRODUCT(--(B:B="Pd"),C:C).
Fixed: Spreadsheet: formulas read sheet names and defined names with accented, Greek and other letters without quotes (=Übersicht!A1*2), and those names can be defined.
Fixed: Spreadsheet: Fill ▸ Series with AutoFill goes on from text (S1, S2, S3) instead of doing nothing.
Fixed: Spreadsheet: Fill ▸ Series no longer leaves the Compound card or partly formatted text of an old cell on the new number.
Fixed: Spreadsheet: Fill ▸ Series with Trend and a stop value fills a falling series down to its stop value.
Fixed: Spreadsheet: Fill ▸ Series from one cell runs all the way to its stop value or the edge of the sheet, instead of ending after 10,000 cells.
Fixed: Spreadsheet: Fill ▸ Series with Trend from one selected cell no longer takes the values below it for the start of the series.
Fixed: Spreadsheet: Find and Replace with Match Entire Cell Contents finds numbers kept as text (00123), and a replacement stays text.
Fixed: Spreadsheet: zero to a negative power gives #DIV/0! instead of #NUM!.
Fixed: Spreadsheet: Flash Fill no longer copies a column's heading down the column.
Fixed: Spreadsheet: SIGMA knows N3, NO, NCO, NCS, NC and NMe3.
Fixed: Spreadsheet: VLOOKUP, HLOOKUP, LOOKUP and MATCH with an empty lookup cell give #N/A instead of matching a blank row.
Fixed: Spreadsheet: Increase Decimal no longer changes how zeros show in the Accounting format.
Fixed: Spreadsheet: a small negative number shown in thousands or millions is 0, not −0.
