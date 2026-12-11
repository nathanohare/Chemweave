Fixed: Files: a structure drawn with chairs or other rings in perspective, which shows its configuration by its shape, now saves to CDXML and CDX (and copies to ChemDraw) with wedges and hashes for it, so other programs read the same stereochemistry; Chemweave opens the file again with the chairs drawn plain, as before.
Fixed: Files: a chair drawn with no depths (drawn by hand, or from another file) also gets wedges and hashes in CDXML and CDX for the configuration its shape shows.
Fixed: Files: a wedge saved for a chair is taken off cleanly when that bond was changed and the chair's depths then removed.
Fixed: Files: a CDXML file whose chair wedges another program kept, but whose depths it dropped, opens with those wedges, so the configuration is not lost.
Fixed: Files: a chair turned more than a quarter turn on the page, whose file another program saved without its depths, now opens as the configuration its wedges show, not as its mirror image.
Fixed: Files: a chair with a wedge or hash drawn on one of its own atoms' bonds no longer gets a second, generated wedge at that atom in CDXML and CDX.
Fixed: Files: a stereocenter on a side chain of a chair (a sec-butyl's), whose configuration the drawing doesn't give, no longer gets a wedge in CDXML and CDX.
Fixed: Files: a chair turned more than a quarter turn on the page, in a file another program saved with plain wedges and none of Chemweave's settings, now opens as the configuration its wedges show.
Fixed: Files: fused rings drawn puckered in 3-D with no six-membered ring among them (cis-bicyclo[3.3.0]octane, perhydroazulene) also get wedges for their ring fusion in CDXML and CDX.
Fixed: Files: a CDXML file whose chair has a wedge changed in another program, which disagrees with the chair's shape, now opens and pastes with that wedge drawn plain and a note, so the drawing, the saved file and the structure's stereochemistry agree.
Fixed: Files: saving a structure with a fractional or very large charge, from a damaged file, no longer fails.
