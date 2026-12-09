Fixed: Files: Opening a molfile, SD, RXN or Ketcher file with atom lists or query bonds, or pasting a molfile or RXN file with them, now says they were read as their first element and as single bonds (a NOT list is kept as text); a V2000 atom list reads as its first element instead of a carbon labeled L, and a one-element atom list such as [Cl] reads as that element.
Fixed: Files: Opening a Ketcher file draws an atom with the alias D or T as deuterium or tritium, not as a carbon labeled D or T.
Changed: Files: Opening a very large molfile, SD file or reaction with many crossed double bonds, wedged structures or cyclopentadienyl rings takes time in proportion to its size.
Fixed: Design: A crystal structure with more than 2000 atoms in its asymmetric unit now says how many atoms it has and that only the first 2000 are shown, in the Crystal Structure window and in an SI Project.
Fixed: Canvas: Expand Label on a label such as CH₂NMe₂⁺ or CH₂SiMe₂ keeps the hydrogens the atom's valence asks for.
Fixed: Canvas: The n label of a polymer bracket pair drawn from the bottom up now sits by the closing bracket.
Changed: Files: Opening a file whose abbreviations have drawn hydrogens is quicker: the Kekulé structures of each abbreviation group are calculated once.
Fixed: Files: A drawing with coordinates too far from the origin for a V2000 molfile is saved as V3000, so no coordinate is cut.
Fixed: Design: Turning a crystal structure with automatic labels in the Crystal Structure window keeps the labels in place.
Changed: Design: Turning a crystal structure with automatic labels in the Crystal Structure window is quicker.
Fixed: Files: Importing an SD file into the Compound Library that adds nothing new no longer saves the library or marks it changed.
Fixed: Design: Redraw in the Crystal Structure window keeps a stick, fill or wire view instead of changing it to thermal ellipsoids.
Fixed: Files: Structures in an SD or RXN file that each have an AND or OR stereo group numbered 1 now open as separate groups.
Fixed: Files: The mass difference in a V2000 atom line (such as ¹³C or ²H) is read when the file has no M  ISO line.
Fixed: Files: A Chem4Word CML file whose namespace is written in single quotes, as the default namespace or on a molecule no longer opens upside down.
Fixed: Files: The "Not shown yet" list after opening a ChemDraw file uses plurals and plain names, and no longer lists a moved variable attachment, which is shown.
Fixed: Copy and paste: When the browser refuses Copy as SVG or Copy as Picture, the message names the command that saves the picture there: Export Picture on a drawing, Save as Picture for a chart or an SI crystal structure.
