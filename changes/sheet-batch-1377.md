Fixed: Subtotal keeps data rows containing formulas you entered yourself. Fixes #1377.
Fixed: Remove Duplicates and Advanced Filter distinguish NO from No in chemical formula columns.
Fixed: Solver, Goal Seek and Data Table reject input cells filled by spilled arrays.
Fixed: LINEST keeps predictors with very small values, and SUMIF and AVERAGEIF update when their named ranges change.
Fixed: Formulas that depend on several spilled arrays now update together. VSTACK and HSTACK check the result size before filling it.
Fixed: Histogram labels stop at the overflow threshold. Large PivotTables and Page Break Preview use less memory or processing time.
Fixed: Structure lookups and query refreshes discard outdated results. Workbook queries include structures as SMILES and calculate their properties.
Fixed: Data Analysis asks before replacing calculated properties. Clear Formats and Clear All apply to every selected area.
Fixed: Opening an SD file reports records beyond the end of the sheet. Pasting matching text from another program no longer moves previously cut cells.
Fixed: Sorting respects formatted tables, their headers and Total Rows. Very large sorts are declined, and Freeze Header Row also works before records are added.
Fixed: Saving CSV and SD tabs offers a workbook when needed to keep sheets, formulas and formatting. Workspace copies warn before shortening long text.
Fixed: Inserting a pie chart with too many categories now gives a warning.
