Fixed: Files: Excel files whose relationship targets start at the package root with . or .. segments now find their parts.
Fixed: Files: Strict Open XML files no longer change words or links in cells that happen to contain a Strict namespace address.
Fixed: Spreadsheet: a cell with one raised or lowered run (such as x²) opened from an Excel file keeps its own formatting, and plain text like CO2 beside it is no longer restyled.
Fixed: Spreadsheet: pictures cut to a shape keep the shape's adjust values (corner size, star depth) when an Excel file is opened and saved, and the same for pictures in Word and PowerPoint files.
Fixed: Files: opening an Excel, Word or PowerPoint file now says when a picture is cut to a shape (Crop to Shape) that Chemweave doesn't draw, and shows as a rectangle.
Fixed: Spreadsheet: flipped pictures are drawn flipped, with their clip shape, on the sheet and in prints.
Fixed: Spreadsheet: a picture's printed SVG is the same each time it is made.
Fixed: Files: a structure used several times in a Word file, or on several slides, is drawn and converted to a ChemDraw object once when saving, and a picture that could not be drawn is asked for again at its next use.
Fixed: Spreadsheet: two different previews of ChemDraw objects in an Excel file can no longer be mixed up.
Fixed: Files: a Word or PowerPoint chart that refers to a column past its cached data no longer reads the next sheet's numbers, and two such references keep columns of their own.
Fixed: Spreadsheet: an Excel chart set to show category labels in one level keeps its outer levels and that setting when saved, and draws each label with its group labels in front of it.
Fixed: Spreadsheet: an Excel chart whose multi-level category reference has no cache is read with all its levels.
Fixed: Spreadsheet: long group labels on column charts stay inside the chart.
Fixed: Spreadsheet: several long outer category levels on a bar chart no longer push the plot past the right edge.
Fixed: Files: a Word or PowerPoint chart edited past the 100,000-point limit now says that some numbers were left out.
Fixed: Spreadsheet: very long category labels and series names saved in a chart are limited in total, as outer levels were.
Under the hood: Spreadsheet: saving a kept Excel chart says when some of its labels were not brought up to date (a chart past the size limits, or a label cell with an error).
Fixed: Spreadsheet: a chart column with an error cell no longer uses up the budget for updating the labels of later charts.
Added: Spreadsheet: charts with outer category levels have a Multi-level Category Labels check box in the chart settings, to show the labels in groups or on one line.
