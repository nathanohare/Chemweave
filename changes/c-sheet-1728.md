Fixed: Spreadsheet: a formula that uses a defined name which itself uses another name holding INDIRECT, OFFSET or another function that recalculates each time is now calculated after the cells it reads and follows them when they change, instead of keeping an old value; one that uses a name holding SUBTOTAL follows the filter.
Fixed: Spreadsheet: SIGMA with "para-" gives the measured σp⁻ from the Knowledge Base where there is one, however the group is written: −0.15 for NH₂, −0.12 for NMe₂ and −0.46 for NHAc, not their σp.
Fixed: Spreadsheet: PRODUCT is 0 when a 0 comes after a product too large to hold, as when the 0 comes first, instead of #NUM!.
Fixed: Spreadsheet: a dashboard's KPI tile with a statistic this version doesn't have says "Unknown statistic" in its name and in its Show the list, instead of "undefined" and a blank list.
Fixed: Spreadsheet: Clear Formats in a filtered list keeps the formatting of empty cells in the rows the filter hides, also with whole columns selected.
Fixed: Spreadsheet: after Undo has ended a Cut, Paste copies the formulas that were cut also in a browser whose clipboard keeps only text, instead of the rounded numbers they showed.
Fixed: Spreadsheet: sorting a table, or undoing a sort, ends a Cut of its cells also when equal values change places, so Paste no longer moves another row's cell and note.
Fixed: Spreadsheet: a cell cut, given a changed note and then pasted into another workbook takes the changed note along; the older one was pasted and the changed one lost.
Fixed: Spreadsheet: cut cells pasted over part of a merged cell unmerge it, as copied cells do, so no value is hidden under it.
Fixed: Spreadsheet: turning the Totals Row off no longer deletes or moves data validation, formatting and sparklines added beside the table since it was turned on, and shifts the rows back up also after turning it off was undone.
Fixed: Spreadsheet: Group on rows or columns that start past the last ones in use and run to the end of the sheet groups the first 10,000 and says so, instead of one row without a word.
Fixed: Spreadsheet: a reply to a comment is no longer lost when another sheet is shown before the name asked for is given.
Fixed: Spreadsheet: the Assistant is given what is still being typed in a selected cell, and commands such as Delete Sheet Rows, Clear, Find, Sort, Flash Fill, Data Validation, Define Name and Insert Structure wait while a cell's rule refuses the typing, instead of changing the cells under it.
