Fixed: Spreadsheet: Cut and Paste no longer turns a number typed with a unit (5 mg) into text or converts it when the cell's number format was changed since; Merge Cells, which moves a value, doesn't either.
Fixed: Spreadsheet: A formula is worked out again after typing in a column that only an array's spilled results reach; it kept its old value before.
Fixed: Spreadsheet: Bold, a fill or a number format can be taken off a single cell in a formatted row, column or large block, including a cell pasted there from another program.
Fixed: Spreadsheet: Borders and Increase Indent on a whole row keep the fill and number format of the formatted columns it crosses.
Fixed: Spreadsheet: Cutting a cell that a property column reads changes the formula of that row only; the other rows keep reading their own cells.
Fixed: Spreadsheet: Cutting a cell that a conditional formatting or data validation formula reads changes the rule for that row only, not for every row.
Fixed: Spreadsheet: Deleting the first row or column of cells with a conditional formatting or data validation formula no longer turns the formula into #REF! for all the others.
Fixed: Spreadsheet: Cut and Paste takes merged cells, conditional formatting and data validation along with the cells, onto the same sheet or another.
Fixed: Spreadsheet: Deleting a table's Total Row with its sheet row turns the Total Row off, so the last record is no longer styled, sorted and erased as if it were the totals.
Fixed: Spreadsheet: Formatting a row after formatting the whole sheet no longer makes the sheet print out to column XFD; empty cells print only when they show a fill or a border.
Fixed: Spreadsheet: Clear Formats and Clear All work on cells inside a formatted column or row, and a plain cell pasted there stays plain.
Fixed: Spreadsheet: Paste Special ▸ All, Formats and All except borders bring the formatting of a whole row or column copied, also with Transpose.
Fixed: Spreadsheet: Cutting a whole column and pasting it elsewhere moves formulas such as =SUM(A:A) with it.
Fixed: Spreadsheet: Frozen panes keep the same rows and columns frozen when rows or columns are inserted or deleted above or left of the freeze line.
Fixed: Spreadsheet: Clearing a conditional formatting or data validation rule from its first cells leaves the formula right for the cells that keep it.
