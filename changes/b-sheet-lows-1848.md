Fixed: Spreadsheet: COUNTIF, SUMIF, AVERAGEIF, SUBTOTAL and the chemistry functions no longer read A1# as cell A1 when nothing spills from it: they give #REF!, as do COUNTIFS, SUMIFS and the like.
Fixed: Spreadsheet: IFERROR and ISERROR catch the error of a search pattern with too many * wildcards, and of a sum past the largest number.
Fixed: Spreadsheet: VALUE no longer reads "(-5)" as 5 or "13:00 PM" as a time.
Fixed: Spreadsheet: filling or bordering whole rows or columns no longer adds a formatted cell for each empty one, which made files larger and slower.
Fixed: Spreadsheet: conditional formatting and data validation rules, and property columns, keep reading the right cell after it is moved, also where another reference in them runs off the sheet.
Fixed: Spreadsheet: pasting a cell without a note over one with a note takes the old note away, as in Excel. This goes for Cut, Paste and Paste Special ▸ All.
Fixed: Spreadsheet: a filter such as "less than m" lets only text through, not numbers or TRUE and FALSE.
Fixed: Spreadsheet: Go To Special ▸ Visible Cells leaves out every hidden column, and Blanks leaves out cells with a picture or a link.
Fixed: Spreadsheet: inserting rows or columns is refused when it would push a sparkline off the end of the sheet, as for a cell with content; the sparkline used to appear in another cell.
Fixed: Spreadsheet: sparklines, histograms and chart axes draw very large numbers, and printing many sparklines that share an axis is faster.
Fixed: Spreadsheet: an exponential or first-order fit refuses a value of 0 or below at x = 0 and says why, where it used to ignore it.
Fixed: Spreadsheet: R², standard errors and residuals of a straight line are right for x values very far from zero, the Regression tool shows #DIV/0! where it wrote NaN, and Goal Seek finds answers past a gap where the formula gives no number.
Fixed: Spreadsheet: flipped ink prints flipped, and a new bar chart has its % title along the bars.
