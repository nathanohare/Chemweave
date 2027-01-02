Fixed: Files: saving a drawing as a MOL or RXN file with a name longer than the file's title line holds now says that the name was shortened. A MOL file cut the name to 80 characters with nothing said, and an RXN file wrote the whole name on a line that holds 80, which another program may not read.

Fixed: Files: a saved file that keeps a coordination or hapto bond, which is written as MDL bond type 9, now says that some programs can't open it. It is said with MOL, SD and RXN files, and by Export Molfile, Copy as Molfile Text, Batch Convert and the command line.

Fixed: Canvas: Export Molfile with a frame selected that holds only text and shapes now says there is no structure to export, instead of writing the whole drawing.
