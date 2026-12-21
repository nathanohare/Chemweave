Fixed: Canvas: a picture cropped to a shape that is just its own box (a flowchart process, a blank action button), as an opened PowerPoint file can have, is shown and exported as the picture it is, not made again as a larger PNG or left out where that can't be done. The shape is still saved.
Fixed: Canvas: Crop to Shape, in Format Picture and the Document's Crop menu, lists the shape a picture from an opened file is cut to when it is not one of the usual ones, so the list shows the shape the picture has.
Fixed: Files: a photo (JPEG) with only its colors, brightness or sharpness changed goes into an RTF, OpenDocument, SVG or PDF file as a JPEG, not as a PNG many times its size.
Fixed: Files: an SVG picture with Picture Format changes is exported at 3000 pixels along its longer side, as one without changes is, not at its small size on the page.
Fixed: Files: a cropped photo in a printed page or an exported SVG stays a JPEG after the hidden part is cut off, so the file stays small.
Fixed: Files: a small crop of a very large photo (over 16 megapixels) keeps the photo's own resolution in a printed page or an exported SVG.
Fixed: Files: a cropped chart picture is exported whole at its size, as it is shown, not cropped a second time (a turned chart in a Document, and charts in exported drawings, RTF and OpenDocument files).
Fixed: Spreadsheet: a stacked area chart on a logarithmic axis in reverse order fills its first series from the axis' lowest value at the top, not from the bottom of the plot.
Fixed: Spreadsheet: a chart drawn as sticks on a logarithmic axis draws no stick for a zero or negative value.
Fixed: Canvas: the journal figure check looks only at the part of a cropped or clipped object that shows, so what is cut off no longer makes a figure look too wide.
Fixed: Canvas: a conformer whose energy could not be worked out shows no energy in the 3D window, its exports and its Gaussian or ORCA title, never "NaN".
Fixed: Canvas: Save MP4 in Animate Reaction no longer fails when no picture of the first frame can be made, and Insert on Slide then says what went wrong.
Fixed: Files: when a CDXML reaction step names two arrows, both arrows get its starting materials, products and conditions, and changing one arrow's roles or saving leaves the other arrow's as they were.
Fixed: Canvas: a metal hydride drawn as PtH, PtHCl or RuH2 with its ligands as labels (PPh3) keeps its hydrogens in the formula, mass and SMILES.
Fixed: Canvas: an acyl on a metal has the right formula when its carbonyl is labeled OC, as it has with CO.
Fixed: Assistant: structures that share one and or or stereo group are sent as one SMILES with the group over both, not as two separate mixtures.
Fixed: Canvas: Map Atoms numbers a product drawn again after an equivalency sign (A to P = P′), as it does a starting material.
