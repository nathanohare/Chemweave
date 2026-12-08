Fixed: Command line and Compound Library: a structure with an element list or an R group, which stands for more than one compound, gets no formula or masses (it could be any of them) and says why, as the Analysis panel does.
Fixed: SI Project: a structure line names an element list by its elements ([Cl, Br]), and a list written with or without spaces is named once.
Fixed: Canvas: typing Ar on an atom makes the generic aryl group, as the label editor and Text to Atom both now agree; a lone Ar label is saved to a molfile as a generic atom, not argon.
Fixed: Stoichiometry Table: the yield cell stays empty when the product's weight is 0 or text, instead of showing #DIV/0! or #VALUE!.
Fixed: SI Project: Paste Spectrum keeps its fluorine-19 guess for an isotope-labeled compound.
Fixed: Canvas: labels with abbreviations that look like formulas (OSEM, Rh(COD)Cl, BPin, SIMes) read as those groups, not as letters of elements.
Fixed: Canvas: NiPr2 and PtBu2 inside a longer label (CH2NiPr2, CH2PtBu2) are the amino N and the phosphine P, not nickel or platinum.
Fixed: Canvas: MeSO2 and MeSO2NH written on the left of a structure are a sulfonyl group, not a chain of oxygens.
Fixed: Canvas: HSCH2 and H2PCH2 written on the left join the structure by their carbon, as HOCH2 does.
Fixed: Canvas: an alkylidenecyclohexane with a group on one side of its ring shows E or Z on its double bond, not Ra or Sa.
Fixed: Canvas: Expand Label on a nickname defined by a SMILES with stereochemistry draws its wedges, so the expanded structure keeps its configuration.
Fixed: Canvas: a numbered repeat bracket inside another numbered bracket gives the right formula and mass, whichever bracket was drawn first.
Fixed: Canvas: Map Atoms and Animate Reaction put a mass number written before a label (¹⁸O2NCH2CH2O) on the atoms of the first element written, not on the atom the label joins by.
