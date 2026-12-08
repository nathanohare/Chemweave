Fixed: Command line, Compound Library and NMR ▸ Save to Library: a structure with an element list, an R group or another atom that can't be weighed, which stands for more than one compound, gets no formula or masses (it could be any of them); the command line says why and still gives its SMILES.
Fixed: SI Project and command line: a structure line names an element list by its elements ([Cl, Br]), and a list written with other spacing or order ([Cl,Br], [Br, Cl]) is named once.
Fixed: Canvas: typing Ar on an atom makes the generic aryl group, as the label editor and Text to Atom both now agree; a lone Ar label is saved to a molfile as a generic atom, not argon.
Fixed: Stoichiometry Table and the Reagent sheet template: the yield and volume cells stay empty when a weight, mass or density is 0 or text, instead of showing #DIV/0! or #VALUE!.
Fixed: SI Project: Paste Spectrum keeps its fluorine-19 guess for an isotope-labeled compound.
Fixed: Canvas: labels with abbreviations that look like formulas (OSEM, Rh(COD)Cl, BPin, SIMes, and your own nicknames of five or more letters) read as those groups, not as letters of elements.
Fixed: Canvas: NiPr2 and PtBu2 after a carbon in a longer label (CH2NiPr2, CH2PtBu2) are the amino N and the phosphine P, not nickel or platinum.
Fixed: Canvas: MeSO2, MeS(O)2 and MeSO2NH written on the left of a structure are a sulfonyl group, not a chain of oxygens.
Fixed: Canvas: HSCH2, H2PCH2 and HSiCH2 written on the left join the structure by their carbon, as HOCH2 does.
Fixed: Canvas: an alkylidenecyclohexane with a group on one side of its ring shows E or Z on its double bond, not Ra or Sa.
Fixed: Canvas: Expand Label on a nickname with one bond, defined by a SMILES with stereochemistry, draws its wedges, so the expanded structure keeps its configuration.
Fixed: Canvas: a numbered repeat bracket inside another numbered bracket (or two inside one, or brackets of one height) gives the right formula and mass, whichever bracket was drawn first.
Fixed: Canvas: Map Atoms and Animate Reaction put a mass number written before a label (¹⁸O2NCH2CH2O) on the atoms of the first element written, not on the atom the label joins by.
