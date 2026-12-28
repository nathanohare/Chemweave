Fixed: Copy as SVG writes the drawing it carries inside the picture with the same stereochemistry labels the picture shows, instead of the ones it had before the labels were brought up to date.
Fixed: A caption that says a compound is racemic is read for the structure it names, so a salt whose label covers only one part of it is no longer looked up as a racemate whole.
Fixed: An RTF file with a cut-short metafile picture in it opens, with the picture left out, instead of refusing the whole file.
Fixed: An RTF file's metafile pictures are unpacked within one limit for the file, so a small file of them can no longer fill the memory, and it says when a picture was too large.
Fixed: A compound number moved by hand stays where it was put when its species is redrawn after atoms are deleted.
Fixed: A group drawn for an R group keeps the Abs, Rel or Rac flag drawn beside it, and the compound it is put into is drawn with that flag where it says the same of the whole compound; otherwise the group's own stereocenters are marked with it.
Fixed: Chemistry ▸ Expand Generic Structure draws each copy with the counterions grouped with the structure, drawn or typed as text, and groups them in the copy, so a salt is expanded as the salt.
Fixed: Chemistry ▸ Map Atoms no longer slows down or fills the memory on a polymer: how a step was made is looked for only in structures of a size the search can take.
Fixed: Replacing the paragraphs of an animated text box with ones that start with blank lines keeps the animations instead of failing.
Fixed: The R-Group Table's formulas and masses take the counterions grouped with the structure, drawn or typed as text, polymers included.
Fixed: Edit ▸ Copy As ▸ Reaction SMILES keeps a stereo group shared by two compounds when another compound of the step is a polymer: only the polymer's own groups are numbered apart.
Fixed: Word text hidden under a phonetic guide stays hidden when a file holds more looks than are copied whole.
Fixed: Settings changed in two tabs at once never mix one tab's assistant service with the other's choice of what is sent to it.
