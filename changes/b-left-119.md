Fixed: Document: a border, Borders and Shading, tab stops, a Bullet Library bullet or a Multilevel List goes to every table cell dragged across. Only the first one took it.
Fixed: Document: table cells dragged across stay selected when Caps Lock is pressed, and the ribbon and Side Panel follow a key that ends the selection.
Fixed: Files: a structure's name longer than 80 characters is kept whole when Batch Convert reads an SD file, and in an SD file joined from two.
Fixed: Spreadsheet: the first rows that TAKE gives of an array made from whole columns, such as A:A*2, go on past the last cell in use, as in Excel, and so do CHOOSEROWS, CHOOSECOLS and TRANSPOSE.
Fixed: Spreadsheet: conditional formatting and data validation take a formula with a LET name for a LAMBDA in parentheses, or for one chosen by IF or CHOOSE. It was refused.
Fixed: Spreadsheet: whole columns pasted lower down keep a merged cell that is taller than the cells in use.
Fixed: SI Project: "ee (HPLC), −94%" is read as an ee of −94%, not as a yield, and "a dr of 10:1" is read.
Fixed: Files: a fully transparent outline or fill of a freeform shape in Word, or of a shape in Excel, stays invisible. It was drawn in its color.
Fixed: Files: a 3-D pie chart opens with its first slice at the angle it has in Excel.
Fixed: Files: an RTF table that holds only a non-breaking space, and is not deleted, is not taken for a deleted one.
Changed: Spreadsheet: CONCAT over millions of cells stops sooner when the text is longer than a cell can hold.
