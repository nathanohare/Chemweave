Fixed: Spreadsheet: an SD file opened in a sheet keeps its record titles and field names as the text they are (a title such as 00123 stays 00123, and a field named 2024 or 1/2 is not read as a number or a date), and saving back as SD writes them unchanged.
Fixed: Spreadsheet: an Excel array formula entered with Ctrl+Shift+Enter over several cells that Chemweave can't work out (such as one using a table reference) is saved back as an array formula over all its cells, with the values Excel showed in them, rather than as a formula in its first cell only.
Fixed: Spreadsheet: a CSV or text file saved in Windows' Cyrillic code page opens as Cyrillic rather than as accented Latin letters, and Data ▸ Get Data ▸ From Text/CSV has a File Origin list to choose the file's encoding by hand.
Fixed: Spreadsheet: values typed in Excel in the way of a formula's spilled results (so that Excel shows #SPILL!) are kept when the workbook is opened again.
Fixed: Spreadsheet: in an OpenDocument spreadsheet, a formula whose result is a time or an amount of money shows it as a time or an amount, as a typed one does, rather than as a plain number.
Fixed: Slides: comments from two people with the same name in a PowerPoint file stay two people's comments when the presentation is saved again.
Fixed: Spreadsheet: a value typed in Excel among the results of a chemistry formula that fills more than 100,000 cells is kept when the workbook is opened again here, as it already was for smaller ones.
Fixed: Charts: bubble charts and scatter charts with sticks on a logarithmic axis keep their points below 1 instead of cutting them off.
Fixed: Chart Pane: a series name typed in stays when a row or column is added to the chart's data.
Fixed: Spreadsheet: the Format Painter with whole columns picked up no longer freezes when applied to a whole row or to every column; it takes a moment and undoes in one step.
Fixed: Spreadsheet: with everything selected, Create PivotTable, Create Sparklines and the Data Analysis tools offer only the cells with something in them as their range, and nothing on a blank sheet.
Fixed: Spreadsheet: a workbook saved with two data tables, two PivotTables, two charts, two queries or two dashboard tiles sharing one internal id opens with each kept apart.
Fixed: Spreadsheet and Chart Pane: text pasted from another program is split into cells at tabs only, as Excel does, so a column copied from Excel with commas in its cells ("Run 1, repeat") stays one column. Use Text to Columns to split text at commas.
Fixed: Chart Pane: a change goes onto the page a moment later even while a cell is being typed in, and an Undo made on the page meanwhile is taken in rather than undone again by the pane.
Fixed: Spreadsheet: a substructure filter saved to Excel shows there as a filter on its column, so clearing it in Excel clears it here too, even when it hid no rows, and rows shown again by hand in Excel no longer count as the filter being cleared.
Fixed: Spreadsheet: a data bar set to Solid Fill in Excel opens as a solid bar instead of a gradient one, and one set to Solid Fill here shows as solid in Excel.
Fixed: Spreadsheet: a chart's title made bold, italic or another size in Excel, and its axis titles changed or deleted there, are kept when the file opens here again.
Fixed: Canvas: when the chemistry engine has failed for good, commands that need it (Import Structures, Paste, the Analysis panel's commands and others) say why it failed and what to do, instead of that it is still loading.
Fixed: Canvas: a structure with a wildcard atom (*) gets no exact mass, molecular weight, m/z or elemental analysis in the Analysis panel or in descriptors attached under it, as the spreadsheet's FORMULA, MW and ISOMZ already refuse it: a * stands for any atom, so there is no one mass.
Under the hood: Canvas: Chemistry ▸ Polymers and R-Groups ▸ R-Group Table no longer builds the structures of rows that get no formula (a group left empty).
Fixed: Spreadsheet: a copy of an Isotope Pattern table reads its own Compound and Ion cells, so changing them in the copy changes its peaks, as copied Excel formulas do; a compound in a cell outside the table is still followed.
Under the hood: Spreadsheet: waiting for the chemistry engine's answers notices by itself when a loading engine comes up or fails, so it never waits for ever on one that changes without telling the sheet.
