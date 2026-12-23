Fixed: Conditional formatting in Excel files that write true and false in words opens with its percent, bottom, below average, bar only and stop settings.
Fixed: A scatter chart from Excel keeps its x values as numbers in the saved file when one of them is text.
Fixed: A formula over several sheets, typed without quotes such as =SUM(Jan:Mar!B1), follows a renamed first or last sheet.
Fixed: Deleting the first or last sheet of a formula over several sheets, such as =SUM(Jan:Mar!B1), makes it end at the next sheet inside.
Fixed: Renaming a sheet no longer changes formulas that read a sheet of the same name in another workbook.
Fixed: All Charts shows the numbers beside a selected empty cell, which are what it inserts, and example numbers for a column of text.
Fixed: All Charts says which of its pictures could not be drawn from the selected cells and show example numbers.
Fixed: All Charts closes when another tab is shown, where choosing a template gave an error.
Fixed: Long names in Sankey charts are shortened to fit before the next column (the amount goes where there is no room for it), and long amounts in decomposition trees are rounded to fit their bar.
Fixed: COUNT, IFERROR and similar functions over several sheets, such as =COUNT(Jan:Mar!A1), no longer show and save a wrong number: they show an error, as other formulas over several sheets do, and the value from Excel is kept in the file.
