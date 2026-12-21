Fixed: Canvas: Circle Rings circles a cyclopentadienide or tropylium ring whose charged carbon has a label, such as CH−, CMe− or CH+, as it does one with the charge on a plain carbon.
Fixed: Canvas: a labeled ring carbon with a charge counts its aromatic bonds as a plain one does, so the N of an indole drawn with a labeled C− in its benzene ring keeps its H.
Fixed: Canvas: CMe with a − in a cyclopentadienide ring (Cp*) no longer gets a warning that carbon has too many bonds.
Fixed: Canvas: a group with a cyclopentadienide ring whose charged carbon is labeled C, CH or CMe can be contracted to a label and copied as SMILES, where it was refused.
Fixed: Canvas: a bond drawn to a later atom of a ring atom's label (the CH2 of CCH2) no longer uses up the ring atom's own bonds, so the ring can be changed from a circle to double bonds and templates join it correctly.
Fixed: Canvas: changing circled rings to double bonds counts every ring of a fused system that keeps its circles, not only the ones picked.
Fixed: Canvas: Join no longer moves a bond to the wrong letter of the remaining atom's label when the atom joined onto it had a label of its own.
Fixed: Canvas: Expand Label on a group that gives a metal its lone pair keeps the bond at the same letter of the metal's label.
Fixed: Canvas: the electron count reads an allene (C=C=C, or its like with N or O, C=C=O) bonded to a metal through its middle as a neutral four-electron ligand, not as an allyl.
Fixed: Canvas: the CH and CH2 labels of an allyl or cyclopentadienyl on a metal no longer get a warning for too few bonds when the ring or chain is drawn with double or single bonds, with or without its charge.
Fixed: Canvas: the tooltip of a label on a cyclopentadienyl ring, such as CMe, shows the same formula however the ring's bonds are drawn.
Fixed: Canvas: OR3+, SR3+, SeR3+ and TeR3+ are read as three R groups, and BR4−, AlR4− and GaR4− as four, instead of a numbered R³ or R⁴, also in brackets ([BR4]−) and in a salt (BR4−Na+, LiAlR4).
Fixed: Document: formulas with more named groups (TosNH2, TrtNH2, MOMO2, TBDMSO2, Troc2O and others) get their numbers lowered as BocNH2 already did, in captions, documents and the SI. Names such as HAdV5 and TrCP1 are left alone.
Fixed: Canvas: Raise Charge Digits reads the same named groups as the rest of the app, Boc, Fmoc and Tos among them, and leaves a group alone with a digit, such as Ph2+, as typed.
Fixed: Canvas: a typed formula with two lead or aluminum atoms that have a bond free, such as H2PbPbH2, is read with a double bond between them, as tin already was.
Fixed: Design: a charged group on a Newman projection made from a structure keeps its deuterium and tritium (ND3+), where it was saved with ordinary hydrogens.
Fixed: Canvas: pressing Tab to go through the ways to place a template compares the structures as they will be placed, without bond ends that are left out on a full atom.
Fixed: Canvas: Add ID Label and Add Caption give a grouped salt one label, not one for each ion picked.
Fixed: Canvas: Expand Label says that the chemistry engine is not ready when that is why nothing was expanded, instead of that the label is not chemistry.
Fixed: Canvas: a − given to a circled cyclopentadienide ring's label such as CNH2, COH or CCO2H stays on the ring carbon in files, SMILES and Expand Label, as with the ring's double bonds drawn, instead of taking a hydrogen off the N or O.
