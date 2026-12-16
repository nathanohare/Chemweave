Fixed: Spreadsheet: Advanced Filter copying to another location no longer clears unrelated cells further down those columns; it clears only what an earlier copy put there.
Fixed: Spreadsheet: Refreshing a query that returns fewer rows now asks before removing data in columns added to its table by hand.
Fixed: Spreadsheet: Substructure filters now keep rows whose drawings could not be read and warn about them instead of hiding them as non-matches.
Fixed: Spreadsheet: Typing a percentage such as 85% into a column with a percent unit only in its heading now stores 85 alongside plain numbers instead of 0.85.
Fixed: Spreadsheet: OFFSET with a spilled-range reference (such as OFFSET(A1#,0,0)) now keeps the full size of the spilled range.
Fixed: Spreadsheet: Advanced Filter copying to another location now copies spilled array values rather than leaving non-anchor cells blank.
Fixed: Spreadsheet: Paste Special ▸ Validation now adjusts relative formula references to match the pasted cells.
Fixed: Spreadsheet: Deleting a filtered column now shows the rows that only its filter condition had hidden.
Fixed: Spreadsheet: Refreshing a query whose columns were reordered no longer leaves a previous Date, Date/Time, or Percent format on a numeric column that moved into its place.
Fixed: Spreadsheet: Pressing Escape (or editing cells) now cancels a pending Cut so a later Paste no longer moves or clears the original cells.
Fixed: Spreadsheet: Copying identical plain text in another app in a browser no longer triggers a pending spreadsheet Cut on Paste.
Fixed: Spreadsheet: Sorting a formatted table with Filter off no longer sorts its Total Row into the data.
Fixed: Spreadsheet: Removing a table's Total Row no longer deletes unrelated notes or comments on empty cells beside the table.
Fixed: Spreadsheet: Converting selected cells to the Compound data type now skips spilled formula results instead of overwriting them and breaking the array formula.
Fixed: Spreadsheet: Very short rows with conditional-formatting icon sets no longer break worksheet rendering.
Fixed: Spreadsheet: Batch Structure from Name or SMILES conversion now shows chemistry conversion notes in its summary message.
Fixed: Spreadsheet: Fitted Line in Cells now refuses to overlap tables, merged cells, or PivotTables and asks before overwriting existing cell data.
Fixed: Spreadsheet: Copying a large selection from Find All is now fast instead of stalling on tens of thousands of matched cells.
