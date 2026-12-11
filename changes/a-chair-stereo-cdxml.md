Fixed: Files: a structure drawn with chairs or other rings in perspective, which shows its configuration by its shape, now saves to CDXML and CDX (and copies to ChemDraw) with wedges and hashes for it, so other programs read the same stereochemistry; Chemweave opens the file again with the chairs drawn plain, as before.
Fixed: Files: a chair drawn with no depths (drawn by hand, or from another file) also gets wedges and hashes in CDXML and CDX for the configuration its shape shows.
Fixed: Files: a wedge saved for a chair is taken off cleanly when that bond was changed and the chair's depths then removed.
Fixed: Files: a CDXML file whose chair wedges another program kept, but whose depths it dropped, opens with those wedges, so the configuration is not lost.
Fixed: Files: saving a structure with a fractional charge, from a damaged file, no longer fails.
