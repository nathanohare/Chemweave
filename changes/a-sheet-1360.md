Fixed: Spreadsheet: Advanced Filter copying to another location no longer clears unrelated cells under the destination; copying again to the same place clears only the rows the earlier copy wrote.
Fixed: Spreadsheet: Refreshing a query that returns fewer rows now asks before removing data typed into columns added to its table by hand (a formula filled down such a column is worked out again, so it doesn't count).
Fixed: Spreadsheet: Substructure filters now keep rows whose drawings could not be read and warn about them instead of hiding them as non-matches.
Fixed: Spreadsheet: Typing or pasting a number with a unit into a column whose unit is only in its heading, such as Yield (%) or Volume (mL), now stores it in the heading's unit: 85% is 85 beside a plain 80 instead of 0.85, and 500 µL under Volume (mL) is 0.5.
Fixed: Spreadsheet: A formula that moves or resizes a spilled range written with # (such as A1#) now uses the whole spilled range, not only its first cell.
Fixed: Spreadsheet: Advanced Filter copying to another location now copies spilled array values rather than leaving non-anchor cells blank.
Fixed: Spreadsheet: Paste Special ▸ Validation now adjusts relative formula references to match the pasted cells.
Fixed: Spreadsheet: Deleting a column that has a filter condition now shows the hidden rows the remaining conditions let through (all of them when it was the only condition), instead of leaving them hidden.
Fixed: Spreadsheet: Refreshing a query whose columns were reordered no longer leaves a previous Date, Date/Time, or Percent format on a numeric column that moved into its place.
Fixed: Spreadsheet: Pressing Escape (or typing in or clearing cells) now cancels a pending Cut, so a later Paste no longer moves or clears the original cells; a pending Copy is kept.
Fixed: Spreadsheet: In a browser, pasting the same plain text copied in another program no longer completes a pending Cut (the cut cells move only when the clipboard holds that Cut's own copy).
Fixed: Spreadsheet: Sorting a formatted table with Filter off no longer sorts its Total Row into the data.
Fixed: Spreadsheet: Removing a table's Total Row no longer deletes unrelated notes or comments on empty cells beside the table.
Fixed: Spreadsheet: Converting selected cells to the Compound data type now skips spilled formula results instead of overwriting them and breaking the array formula.
Fixed: Spreadsheet: Very short rows with conditional-formatting icon sets no longer break worksheet rendering.
Fixed: Spreadsheet: Batch Structure from Name or SMILES conversion now shows chemistry conversion notes in its summary message.
Fixed: Spreadsheet: Fitted Line in Cells now refuses to overlap tables, merged cells, or PivotTables and asks before overwriting existing cell data.
Fixed: Spreadsheet: Copying a large selection from Find All is now fast instead of stalling on tens of thousands of matched cells.
