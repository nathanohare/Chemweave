Fixed: Spreadsheet: Fill ▸ Series now requires a non-empty step value and accepts date stop values such as 2026-01-31.
Fixed: Spreadsheet: typing a formula in the formula bar and clicking a cell now inserts that cell's reference instead of committing the formula.
Fixed: Spreadsheet: double-clicking the fill handle of a cell in the last column no longer fills down as far as the data in column A.
Fixed: Spreadsheet: Analysis tools, PivotTables, Text to Columns, Advanced Filter, Fitted Line in Cells, Insert Data, Isotope Pattern, Structure from Name, Insert Property Columns, Format as Table and Get Data now refuse to write past the edge of a sheet instead of wrapping into other cells.
Fixed: Spreadsheet: choosing `#N/A` (or another error code) or text starting with an apostrophe from a data validation drop-down list now keeps it as plain text.
Changed: Spreadsheet: Get Data ▸ From Workbook now previews each sheet or table lazily (up to 20 rows) when opened in the Navigator.
Fixed: Spreadsheet: the structure side panel and property formulas no longer report molecular formula, molecular weight, exact mass or HRMS for structures containing wildcard (`*`) atoms, and sorting by a column of structures puts those structures last instead of using a weight for them.
Fixed: Spreadsheet: canceling the Query Editor after choosing Change Source… no longer replaces the browser's cached file for later refreshes.
Fixed: Spreadsheet: a delayed paste or Paste Special now writes into the sheet and selection where it was invoked, even if you switch sheets while the clipboard is being read.
Fixed: Spreadsheet: pasting a block the same size as a multi-cell selection now anchors at the selection's top-left cell even when the selection was dragged upward or leftward.
Fixed: Spreadsheet: pressing Ctrl+Enter with multiple cells selected now fills all selected cells even when the active cell's text was not edited; the hidden cells inside merged cells are left empty, and cells of a calculated column keep calculating.
Fixed: Spreadsheet: Copy as SMILES now outputs structures in row-by-row order and skips hidden rows and columns.
Changed: Spreadsheet: Print Preview and printing of a long sheet are faster.
Fixed: Spreadsheet: color swatches in the spreadsheet ribbon and conditional formatting list, and dashboard backgrounds, tiles and text, now ignore color values from files that are not plain colors.
Fixed: Spreadsheet: pressing Enter or Tab inside a multi-cell selection now skips the interior cells of merged blocks instead of allowing hidden typing there.
Fixed: Spreadsheet: chart marker sizes (and related chart size fields) no longer accept negative values, and drawing a chart no longer throws an error if a negative marker size is encountered.
Fixed: Spreadsheet: PivotTable Grand Totals for Rows and Grand Totals for Columns in the Fields pane now match Excel's convention and the ribbon's Grand Totals menu.
Fixed: Spreadsheet: live conditional-formatting previews no longer alter the sheet's saved rule list, preventing AutoSave from saving temporary preview rules.
Fixed: Spreadsheet: in split panes, cell editors, notes and filter buttons now check the right and bottom bounds of each pane so they appear in the visible pane instead of off-screen.
Fixed: Spreadsheet: switching to a non-sheet tab while a filter waits for chemistry calculations no longer causes an error.
Fixed: Spreadsheet: Insert Property Columns now escapes quotes in a typed HRMS adduct so the generated formula stays valid.
Fixed: Spreadsheet: a chart series with a marker size of 0 is now saved to .xlsx with no markers, so Excel no longer shows small circles for it.
Fixed: Spreadsheet: pressing Ctrl+Enter with no edit no longer retypes the active cell, which turned 1.2 in a percent-formatted cell into 0.012 and could drop a structure card.
Fixed: Spreadsheet: Sort and Remove Duplicates no longer treat the first cell of the next row as a neighbor of an empty cell in the last column.
