Fixed: Files: a CIF symmetry operation with a malformed number such as x+1/2/3 is counted as unreadable, not read as a half-cell shift.
Fixed: Files: the note for a CIF whose only symmetry operations besides the identity could not be read no longer says both that it lists none and that one could not be read.
Fixed: Files: a CML file holding a molecule of more than about 100,000 molecules opens instead of failing.
Fixed: Files: a wedge on a double bond in a ChemDoodle JSON file no longer gives a structure with no stereocenter a Racemic chiral flag.
Fixed: Copy and paste: a bitmap on the clipboard with no pixel data no longer wins over the clipboard's text.
Fixed: Copy and paste: a CXSMILES whose extras hold a bar is read as a structure, as its note already read it, instead of going to the name reader.
