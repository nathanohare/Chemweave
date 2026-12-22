Fixed: Export: the point of a sharp corner at the edge of a drawing, such as a long, thin open arrowhead, is no longer cut off in exported and copied pictures.
Fixed: Pictures (EMF+): a picture much bigger than its place is drawn at its right size and in its right place, not up to a few pixels off or missing.
Fixed: Pictures (EMF): a damaged character in a Windows metafile no longer makes the whole picture blank.
Fixed: Command line: a text whose font is named in single quotes in an SVG picture no longer makes the PNG picture fail.
Fixed: Documents: Copy as SVG of a chart gives the chart as it is on the page, not as it was when its window was last closed.
Under the hood: a soft-edged or reflected shape with a gradient shades in an exported picture along the same lines as on screen.
Under the hood: an EMF whose ordinary records draw only text backgrounds is still drawn from its EMF+ records; an SVG whose first tag never ends is measured in one pass.
Under the hood: the command line's PNG text reads its place, anchor and fonts however they are written and writes them back checked; text forced to run right to left is joined before it is turned round; an unknown label that would read as deuterium or tritium without its control character keeps a mark in Marvin and CML files.
