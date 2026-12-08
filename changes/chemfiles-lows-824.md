Fixed: Files: Opening or pasting a molfile, RXN or Ketcher file with atom lists or query bonds now says they were read as their first element and as single bonds, and a one-element atom list such as [Cl] reads as that element.
Fixed: Files: Opening a Ketcher file draws an atom with the alias D or T as deuterium or tritium, not as a carbon labeled H.
Fixed: Files: Opening a very large molfile, SD file or reaction with many crossed double bonds, wedged structures or cyclopentadienyl rings takes time in proportion to its size.
Fixed: Design: A crystal structure with more than 2000 atoms in its asymmetric unit is now said to be cut short.
Fixed: Canvas: Expand Label on a label such as CH2NMe2+ or CH2SiMe2 keeps the hydrogens the atom's valence asks for.
Fixed: Canvas: The n label of a polymer bracket pair drawn from the bottom up now sits by the closing bracket.
Fixed: Files: Opening a file whose abbreviations have drawn hydrogens works out each abbreviation's Kekulé structures once.
Fixed: Files: A drawing with coordinates too far from the origin for a V2000 molfile is saved as V3000, so no coordinate is cut.
Fixed: Design: Turning a crystal structure with automatic labels in the Crystal Structure window keeps the labels in place and stays quick.
Fixed: Files: Importing an SD file into the Compound Library that adds nothing new no longer saves the library or marks it changed.
Fixed: Design: Redraw in the Crystal Structure window keeps a stick, fill or wire view instead of changing it to thermal ellipsoids.
Fixed: Files: Structures in one file that each have an AND or OR stereo group numbered 1 now open as separate groups.
Fixed: Files: The mass difference in a V2000 atom line (such as 13C or 2H) is read when the file has no M  ISO line.
Fixed: Files: A Chem4Word CML file whose namespace is written in single quotes no longer opens upside down.
Fixed: Files: The "Not shown yet" list after opening a ChemDraw file uses plurals and plain names, and no longer lists a moved variable attachment, which is shown.
Fixed: Canvas: When the browser refuses Copy as SVG, the message names Export Picture, the command a drawing has.
