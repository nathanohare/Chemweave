Fixed: Files: a Word, Excel or PowerPoint file in the old binary format whose sector size is damaged is refused as damaged, instead of being read with sectors of a byte or a megabyte.
Fixed: Files: a molfile whose counts line gives a bond count that isn't a whole number reads every bond line when opened or pasted, as the chemistry engine does, and an SI Project says the counts line is damaged.
Fixed: Files: a picture in an EMF with a damaged number of bits per pixel is left out instead of being decoded from the wrong bytes.
Fixed: Files: an EMF+ picture drawn many times holds the picture's data once, so the drawing no longer grows with each copy.
Fixed: Spreadsheet: a damaged or hostile OpenDocument spreadsheet with a huge run of spaces, values repeated across every column, or heights on millions of empty rows opens within the app's limits, with a note on what was left out.
Fixed: Files: .cml, .mrv, .odt and .ods files that declare XML entities are refused instead of having them expanded.
Fixed: Copy and paste: a pasted ragged table is held to the cell limit counted as the table is padded out, from a web page or from tab-separated text.
Fixed: Spreadsheet: an Excel file with a link over the whole sheet links no more than 250,000 cells of it, and rows numbered past the end of the sheet are left out, each with a note.
Fixed: Files: a drawing kept from a CDXML file, and a CDXML file read into an SI Project, no longer expand XML entities it declares.
Fixed: Canvas: a dashed line or dotted fill with a damaged tiny spacing is drawn with no more than about 100,000 dashes or 200,000 dots, and a CDXML arrow or shape dashed at almost 0 reads at 0.1 pt.
Fixed: Document: a damaged .doc table is held to Word's 63 columns, with a note, and a damaged cell count reads no further than its own record.
