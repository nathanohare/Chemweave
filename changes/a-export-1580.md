Fixed: Spreadsheet: a number too wide for its column is rounded or shown as #### on the printed page, as in the grid, instead of being cut off mid-digit.
Fixed: Spreadsheet: a number too wide for its column is shown as #### when Wrap Text is on too, in the grid and on the printed page.
Fixed: Spreadsheet: cells with no font of their own print in the theme's body font, as the grid shows them.
Fixed: Document and SI Project: a heading and the title under it stay with the start of the paragraph after them also when that paragraph is kept with the next one too and is too long for one page.
Fixed: Document: a heading goes to the next page with the paragraph after it when that paragraph's lines are kept together, or when a border above that paragraph or below the heading leaves its first lines no room.
Fixed: Document: the picture of an embedded workbook breaks a date with Wrap Text on between its words when it doesn't fit on one line, and draws cells with no font of their own in the workbook theme's body font.
Fixed: Spreadsheet: with Wrap Text on, a word that just fits its line stays on it. The space after it no longer sends it to the next line.
Under the hood: the grid, the printed page and the picture of an embedded workbook shorten a number and break text into lines by the same functions.
