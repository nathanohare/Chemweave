Fixed: Canvas: a label for a charged chain written with its hydrogens, C2H5+ or H5C2+, is now read as the ethyl cation, CH3CH2+, instead of being marked as having too many bonds.
Fixed: Canvas: a deuterated chain label such as C2D5 or C3D7 now shares its deuteriums along the chain (CD2CD3), instead of putting them all on the last carbon and marking it as having too many bonds.
Fixed: Analysis panel: the electron count now reads a ligand typed with its charge, such as an O− label on permanganate, as it reads the same charge drawn on the atom (Mn(VII), charge −1).
Fixed: Analysis panel: the electron count now reads an anion written out after a metal (PdOCOCH3, PdOOH, PdSO4, PdHSO4, PdOSO2CF3) as one acetate, hydroperoxide, sulfate, hydrogen sulfate or triflate, instead of atom by atom.
Fixed: Canvas: a metal label with acetonitrile written from its N, PdCl2(NCMe)2 or PdCl2(NCCH3)2, or with HMPA, now gets the right formula and hydrogens, as PdCl2(MeCN)2 does.
Fixed: Analysis panel: a generic metal written with its ligands (MCl2, M(PPh3)4) now has a note in the electron count saying why it isn't counted and how to have it counted, instead of being left out without a word. Groups that start with M, such as MOM, MEM, MTBE and mCPBA, get no such note.
Fixed: Canvas: NiPr2 and PtBu3 in brackets of their own ([NiPr2], (NiPr2), [PtBu3]) are no longer taken for nickel or platinum, and in round brackets after a metal, Pd(NiPr2)2 or Pd(PtBu3)2, they are read as the diisopropylamino and tri-tert-butylphosphine groups.
Fixed: Canvas: Expand Label on a label with two or more bonds no longer puts a hydrogen on top of an atom close by that it has no bond to.
Fixed: Copy and paste: a CXSMILES typed or pasted now names its atom properties, and any field the app doesn't read, among the parts left out of the drawing.
Fixed: Copy and paste: pasting a ChemDraw copy with an abbreviation whose group has stereochemistry now gives the same note about it as opening the file does.
Fixed: Copy and paste: pasting a ChemDraw copy now also says when an abbreviation loses the stereochemistry of its group, and when the copy uses the name of one of your own abbreviations for another group, as opening the file does.
Fixed: Settings: AutoFormat alkyl isomer prefixes now changes the dash of your own abbreviation when its other spelling is the same group written another way (a ring written aromatic or with alternating bonds, or hydrogens written out).
Fixed: Analysis panel: an acetate (OAc) label bridging two metals is now counted X to one metal and L to the other, as a bridging Cl is, instead of X to both.
Fixed: Files: opening a file with many copies of one abbreviation works out the abbreviation's ring bonds once, instead of once for each copy, so such files open faster.
Fixed: Files: a label with two of one larger group on one end of its double bond (CH=CEt2, CH=CPh2, CH=C(OMe)2) is no longer saved as "either cis or trans", as CH=CMe2 already wasn't.
