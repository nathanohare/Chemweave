Fixed: Export: the point of a sharp corner at the edge of a drawing, such as a long, thin open arrowhead, is no longer cut off in exported and copied pictures.
Fixed: Pictures (EMF+): a picture much bigger than its place is drawn at its right size and in its right place, not up to a few pixels off or missing.
Fixed: Pictures (EMF): a damaged character in a Windows metafile no longer makes the whole picture blank.
Fixed: Command line: a text whose font is named in single quotes in an SVG picture no longer makes the PNG picture fail.
Fixed: Documents: Copy as SVG of a chart gives the chart as it is on the page, not as it was when its window was last closed.
Fixed: Spreadsheet: a turned number too long for its cell shows as ### instead of losing its minus sign or a digit, on the sheet, on the printed page and in the picture of a workbook in a document.
Fixed: Spreadsheet: turned text and numbers print turned, as on the sheet.
Fixed: Spreadsheet: a printed number keeps its indent, stays clear of the borders beside it and is no longer broken over two lines by the browser.
Fixed: Spreadsheet: a number whose format gives it a color, such as [Red], is printed and copied in that color.
Fixed: Command line: an SVG picture thousands of times taller than wide, or so wide that it is under half a pixel high, no longer makes the PNG picture fail.
Fixed: Copying in a browser: a copy still waiting for a picture or a SMILES no longer replaces something copied from Chemweave after it.
Fixed: Files: a molfile of a main-group hydride with a PPh3 label (AlH2, MgH2, PbH2) keeps the hydrogens of its label where RDKit can hold them.
Under the hood: a soft-edged or reflected shape with a gradient shades in an exported picture along the same lines as on screen.
Under the hood: an EMF whose ordinary records draw only text backgrounds is still drawn from its EMF+ records; an SVG whose first tag never ends is measured in one pass.
Under the hood: the command line's PNG text reads its place, anchor and fonts however they are written and writes them back checked; text forced to run right to left is joined before it is turned round; an unknown label that would read as deuterium or tritium without its control character keeps a mark in Marvin and CML files.
Under the hood: the text ions of structures sent to the Assistant as one SMILES go with their own structures; CDXML steps that overlap on an arrow keep every arrow's roles; on a disk without hard links, Batch Convert saves a new file by a rename that replaces nothing where the system has one, and says when it had to leave an empty file.
