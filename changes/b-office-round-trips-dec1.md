Fixed: Spreadsheet: a structure read from an SD file keeps its own molfile (3-D coordinates and all) through a save to Excel and back, so saving as an SD file again writes the record as it was read.
Fixed: Spreadsheet: a chart's first-order, second-order, Hammett, Arrhenius or Eyring fit comes back when an Excel file saved here is opened again, instead of Excel's nearest trendline or none.
Fixed: Spreadsheet: saving to Excel no longer turns built-in functions, or names outside their own LET or LAMBDA, into LET names, which Excel showed as #NAME?.
Fixed: Document and Slides: a Word or PowerPoint chart whose series come from several sheets shows each series' own numbers, and blocks written bottom to top or several columns wide are read in full.
Fixed: Canvas: Export Picture as PNG or TIFF makes large drawings at the resolution asked for, up to its 64-megapixel limit, instead of stopping at 12 megapixels.
Fixed: Slides: a canvas slide keeps its references, their look and list, and its notes' formatting when a PowerPoint file saved here is opened again.
