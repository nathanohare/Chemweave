Fixed: Charts: names in the headers of a treemap and beside the bars of a Sankey chart keep the subscripts of a formula with their number after them, also when cut short.
Fixed: Charts: a title typed with `H_2O` or `a\_b` reads as H2O and a_b in messages, file names and accessibility checks.
Fixed: Charts: the value axis reaches a fitted polynomial's peak in its forecast, through a fixed intercept, and between points that are far closer together than the rest.
Fixed: Charts: the value axis reaches a fitted polynomial's peak on a logarithmic axis, and in a stacked line chart in the forecast.
Fixed: Charts: a value axis format with a space as wide as a percent sign (`0.0_%`) isn't taken for a percent format.
Fixed: Charts: a Label Number Format with optional decimals, such as `0.##`, sets the decimals of a pie's percentages. One that isn't a plain number no longer shows them as fractions in Excel, and `;;;` hides the labels in Chemweave too.
Fixed: Charts: groups of a box and whisker chart in two levels with an empty label in one of them are no longer joined.
Changed: Spreadsheet: dragging a column border in a sheet with very many cells is quicker.
Fixed: Spreadsheet: long columns of plain text no longer make the row heights of a shorter column with turned text less exact.
Fixed: Spreadsheet: turned text with line breaks from Windows has no empty line, also in the picture of an embedded workbook.
