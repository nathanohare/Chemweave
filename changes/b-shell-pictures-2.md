Fixed: Page Setup and the windows that size a figure (crystal structures, plates, diagrams, energy and orbital diagrams) take no size over 200 inches, the most a PDF page has.
Fixed: Notes that begin with blank lines and have no room under the slide are no longer headed "(continued)" on their first page.
Fixed: Copying only hidden things, or an empty text box, no longer cancels a copy still being made.
Fixed: Bitmaps in Windows metafiles that are combined with what is under them (masks) are drawn right when the record says something more about the copy. Plain bitmaps with such a record are read from Rich Text files.
Fixed: Copy and Cut take a structure's label and chiral flag along when the bond to a hydrogen it is read by was clicked out of the selection; Cut had deleted the label without copying it.
Fixed: A hydrogen between two stereocenters is written once, not twice, to files and SMILES made from part of a structure.
Fixed: Import SI keeps a raised charge such as ²⁺ apart from the last count of a formula when its sign is formatted differently or a space follows it.
Fixed: Contents opened from a file that a failed save left empty are marked as unsaved, so closing them asks first.
Fixed: Import SI also reads an ion's charge of two or more after brackets or with an en dash: [C10H16N2]²⁺, C4H4O4²–.
