Fixed: Command line: comparing two drawings says when a table's cells, their formatting, its title or its notes differ, and the object list shows a table's text.
Fixed: Command line: equations and other SVG pictures are saved into CDXML and CDX files as PNG pictures instead of being dropped, and a picture that can't be saved there is named.
Fixed: Command line: info, convert and the MCP tools say what a ChemDraw file has that Chemweave can't show or keep.
Fixed: Command line: the object list says when the structures' formulas could not be calculated.
Fixed: Command line: every command refuses an option meant for another command, and a file too many, instead of ignoring them.
Fixed: Command line: a TLC plate with Rf values written with a decimal comma (0,45) no longer gets a false note that a spot is past the solvent front.
Fixed: Command line: an equation is made to fit the width and height asked for, and a Newman projection says that it takes none.
Fixed: Command line: info says which slides of a PowerPoint file are empty.
Fixed: Command line: the MCP server answers a request whose text holds a line or paragraph separator character.
Fixed: Command line: read_drawing takes an offset or limit given as text, and refuses one that isn't a number.
Fixed: Command line: the text list of info and read_drawing includes what is typed in shapes and tables.
Fixed: Files: Batch Convert reads a ChemDraw file named .cdx or .cdxml whichever of the two it holds, as opening it does.
Fixed: Files: Batch Convert says which objects of a ChemDraw file it could not show.
Fixed: Files: signs in the Symbol font such as ®, ™, ⊂ and ∧ are no longer read as accented letters.
Fixed: Files: restoring a kept version of a Ketcher .json file, or of a V3000 molfile, keeps saving it in the same format.
Fixed: Design: a CIF file with values on the line that ends a text field is read without shifting the columns after them.
Fixed: Design: a solvent molecule disordered about a special position in a CIF file is drawn once, not fused to its own symmetry copy, and a molecule lying across the face of a slanted cell is drawn whole.
Fixed: Canvas: a reaction SMILES with a dative bond (N->[Pd]) can be pasted as a reaction.
Fixed: Canvas: pasting a reaction CXSMILES names each field it leaves out once, not pieces of coordinates.
Fixed: Library: Find in Files reads a ChemDraw file named .cdx that holds CDXML text.
