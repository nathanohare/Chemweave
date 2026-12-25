Fixed: Spreadsheet: A number too large to be shown as a percentage, 1E307 in 0%, is #NUM! instead of Infinity%.
Fixed: Spreadsheet: A 0 in a cell with a format such as 0.0%;0.0%;General, which shows it as 0, is edited as 0, not as 0%.
Fixed: Spreadsheet: A number typed into a cell with a percent format that has conditions, such as [=0]0;0.0%, is read as a percentage where the format shows it as one: 5 is 5%.
Fixed: Spreadsheet: A chart's logarithmic axis reaches a fitted line whatever a point with no x value says, and the top of a curve carried on very far.
Fixed: Spreadsheet: On a scatter chart with a logarithmic axis, a point at zero or below, which isn't drawn, no longer stretches the other axis.
Fixed: Spreadsheet: Text with line breaks in a cell without Wrap Text is printed on one line, as the grid shows it.
