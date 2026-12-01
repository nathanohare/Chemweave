Fixed: Spreadsheet: a very small negative number in a scientific format (−1.6E−19) keeps its minus sign.
Fixed: Spreadsheet: Paste Special with Add, Subtract, Multiply or Divide no longer empties a cell when the copied cell or the cell pasted onto holds a structure; that cell is left as it was.
Fixed: Spreadsheet: Get Data reads date and time text such as 2024-03-02 18:30 as the new Date/Time type and keeps the time of day, where it used to keep only the date.
Fixed: Spreadsheet: opening or pasting comma- or semicolon-separated text with a tab in one of its fields, with quoted fields holding commas, or with a quote mark inside a field such as 12" bolt, no longer picks the wrong separator. A last line holding only "" is kept as a row.
Fixed: Spreadsheet: COUNTBLANK, SUMIF, SUMIFS, AVERAGEIF and similar functions, TEXTJOIN with empty cells kept, SUMPRODUCT, SLOPE, CORREL and other paired functions, and paired T.TEST now count the empty cells past the last row or column in use, so they give Excel's answers instead of 0 or #N/A.
Fixed: Spreadsheet: polynomial trendlines on x values such as years or dates are fitted accurately; before, their equation and R² could be wrong.
Fixed: Spreadsheet: Data ▸ Subtotal with Replace current subtotals groups and labels the rows correctly (no more "North Total Total").
Fixed: Spreadsheet: pasting cells (cut or copied, Paste or Paste Special) where they would run past the edge of the sheet is refused with a message, as in Excel, instead of placing only the cells that fit; a cut no longer loses the rest.
Fixed: Document: the note after saving as RTF or OpenDocument says that any structures are kept only as pictures.
