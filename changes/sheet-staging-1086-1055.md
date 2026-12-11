Fixed: Spreadsheet: in the Query Editor, choosing a File Origin and then a Delimiter (or the other way round) keeps both choices.
Fixed: Spreadsheet: axis titles changed in Excel on histogram, box and whisker and radar charts are kept when the file opens here again.
Fixed: Spreadsheet: the Format Painter with whole columns of alternating looks clicked on a row far down, with rows formatted on their own above it, below it or both, stays quick and small instead of making millions of formatting blocks. Where very many such rows below would each need thousands, their empty cells far across show the row's own formatting; their cells in use still take the painted look.
Fixed: Spreadsheet: Text to Columns on cells down a column where only the first holds text splits that cell alone, not the cells above it.
Fixed: Spreadsheet: opening an Excel file whose saved list for a large spilled array is damaged or far too long no longer uses up memory; the spilled cells keep what the file saved, and the app says so.
Fixed: Spreadsheet: a PivotChart on a sheet copied in Chemweave follows the PivotTable on its own sheet, not the original one, when the file is saved and opened again.
Fixed: Spreadsheet: a PivotChart of a PivotTable changed in Excel no longer moves to a PivotTable added in Excel when the file opens here.
Fixed: Spreadsheet: a substructure filter in an Excel file saved by the previous version comes back when the file opens, instead of being lost while its rows stay hidden.
Fixed: Spreadsheet: OpenDocument spreadsheets with many repeated rows of formatted empty cells no longer cut later repeated rows of values to one copy.
Fixed: Spreadsheet: refreshing a PivotTable from a damaged Excel file with a report filter on a missing field no longer clears and writes rows above the report.
Fixed: Spreadsheet: refreshing a PivotTable from Excel whose report filters are set out side by side, or whose place in a damaged file leaves no room for them, no longer clears rows above the report.
