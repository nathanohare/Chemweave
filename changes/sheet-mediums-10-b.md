Fixed: Spreadsheet: Advanced Filter with Copy to Another Location no longer copies blanks when the place copied to overlaps the list; the list is read before the old contents of that place are cleared.
Fixed: Spreadsheet: Paste Special with an operation (such as Add) on a whole copied column no longer freezes the sheet working through a million empty rows; only the rows in use are changed.
Fixed: Spreadsheet: pasting plain text such as "500 uL" into a column formatted in another unit (mL) now converts it as typing it does, instead of leaving it unconverted.
Fixed: Spreadsheet: Insert Row and Insert Column now refuse, with a message and no change, when they would push a cell with something in it off the end of the sheet, as Excel does; before, a cell pushed past the last column could land in the first columns of the next row, over the cells there.
Fixed: Spreadsheet: renaming a table that a query loads into keeps the query attached to it, so Refresh still updates that table.
