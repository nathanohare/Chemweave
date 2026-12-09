Fixed: Files: A Ketcher file with a negative or fractional atom map number no longer breaks Tint Map mode; only positive whole numbers are read as map numbers.
Fixed: Files: A ChemDraw file whose shape has a damaged glow (no color, or a color that isn't a #rrggbb code) or another damaged shape setting no longer stops the drawing from painting or paints it black; the damaged setting is dropped.
Fixed: Files: A free hydrogen, or a hydrogen molecule (H–H), kept from a 3-D SD record is no longer mixed up with a removed hydrogen of a methyl group when atom numbers are carried over.
Fixed: Files: Resizing a ChemDraw object picture in PowerPoint now scales the lengths and points of pinned lone pairs and orbitals along with it.
Fixed: Canvas: Read Doubtful Ones with AI in Import Structures leaves rows whose SMILES you typed alone, until you read one again with Read with AI.
Fixed: Canvas: Place in Import Structures waits while a row is being checked or read again, and says why in its tooltip; a row whose new reading or typed SMILES fails is unticked instead of placing the previous structure.
Fixed: Canvas: A failed download of the structure reader closes its progress window before the error is shown.
Fixed: Canvas: The Crystal Structure window counts a molecule's formula by how much each site is occupied, so the alternate positions of a disordered atom count once, every disordered part of the molecule counts, and a molecule disordered about a symmetry element counts once.
Fixed: Files: Batch Convert, Copy as Molfile Text, Export Molfile, a sheet saved as an SD file and Compound Library ▸ Export SD File now say, in plain sentences, when quadruple bonds were written as single bonds, ionic and partial bonds were left out, or labels were kept as text.
