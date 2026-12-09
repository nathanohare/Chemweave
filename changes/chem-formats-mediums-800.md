Fixed: Files: molfiles that give an isotope only by the atom line's mass difference (older programs' files) open with the isotope; an M  ISO line still takes its place, but never removes a deuterium or tritium given by an alias line.
Fixed: Files: CML files that list their bonds as arrays (atomRef1, atomRef2 and order lists) open with their bonds.
Fixed: Files: a crossed double bond (cis or trans not known) in a ChemDoodle JSON file opens crossed instead of as a plain double bond.
Fixed: Files: in a crystal structure (CIF), an element missing from the bond-radius table (Pu, Np and other actinides, also when written in capitals, or Pu named only by the atom's label) is no longer read as another element, and two species sharing one site (a mixed-occupancy site) are both shown.
Fixed: Files: a label with its own isotope or radical, such as an ¹⁸O OMe, keeps the label and the isotope or radical when a molfile saved by Chemweave is opened again.
Fixed: Files: a ChemDraw file's text label such as OMe, set here to run left, is saved as MeO so it opens the right way round in ChemDraw, each part keeping its color, font and size.
Fixed: Files: a text box's Selection Pane name, Hidden, AutoFit height and text direction are kept when saved as CDXML and opened again.
Fixed: Word files with Chem4Word structures: a structure's kept Chem4Word name is dropped when the structure is changed into a look-alike isomer (ortho- to para-xylene, or two groups swapped at a stereocenter), and kept when a plain bond is only redrawn the other way round.
Fixed: Files: Save As to another .json name writes ChemDoodle JSON, and the next Save no longer turns that file into Ketcher JSON.
Fixed: Files: a molfile whose title starts with "PK" opens as a structure instead of failing as a PowerPoint file.
Fixed: Import Structures: a SMILES typed as a correction is used when you click Place, without pressing Enter first, and one that can't be read keeps the window open even if it was checked when you left the box.
Fixed: Canvas: Expand Label on LiAlH4 draws the four hydrogens on the aluminum, none of them on top of the lithium.
Fixed: Canvas: NiPr2 is saved and exported as the diisopropylamino group (nitrogen), not nickel, anywhere in a label (CONiPr2, an amide).
Fixed: Canvas: Contract Label no longer folds away ring-fusion H-Dot or H-Dash marks (cis- and trans-decalin), or one ring of a biaryl whose stereo axis is shown by a wedge on the other ring.
Fixed: Canvas: Contract Label accepts a terminal vinyl group with one hydrogen drawn as an atom, and a pyridine bonded to a metal by a dative bond, which Expand Label draws back with that dative bond.
Fixed: Canvas: generic metal labels with ligands (MCl2, MX2, MH, MO, MCp2) count as metals again.
Fixed: Canvas: template buttons show a template atom's saved isotope.
Fixed: Canvas: axial (Ra/Sa) labels on very large branched structures no longer depend on the order the bonds were drawn in.
