Fixed: Canvas: A dative bond that a CDXML file attaches at the metal of ClPd, ClAu, BrMg or another label with its metal last goes to the metal in a saved molfile. It went to the halogen.
Fixed: Canvas: A structure with a numbered repeat and a wavy double bond across its brackets keeps the stereocenters of every unit. All but one could be lost.
Fixed: Canvas: A wavy double bond across numbered brackets stays wavy when a molfile is saved and opened again. A single bond beside it came back wavy, and a stereocenter could be lost.
Fixed: Canvas: A ligand copied as SMILES or a molfile without its metal no longer takes the count of brackets round the whole complex.
Fixed: Canvas: A phosphorus whose only wedge or hash is on its bond to a metal keeps its configuration when the ligand is copied alone as SMILES or a molfile.
Fixed: Canvas: A bold, hashed or dashed ring bond that sets a stereocenter on a chair takes the place of the wavy bond there, as a wedge does. The bond stayed wavy beside a configuration.
Fixed: Canvas: An isotope's ion on its own, such as ¹⁸O²⁺ or ¹⁵N²⁺, gains no hydrogens when it is pasted as SMILES or read from a molfile, CML or CDXML file.
Fixed: Analysis: The electron count of a metal with two alkylidenes such as CPh₂, CH(Ph) or CHTol, W(CPh₂)₂Cl₂, counts each as two bonds. It gave W(IV) in place of W(VI).
Fixed: Canvas: A label such as PtCl(CHMe)₂Ph is read as a chain that ends in the phenyl. It was read as two alkylidenes and a phenyl on the metal.
Fixed: Analysis: The electron count of RuH₂IPr and RuH₂IPr(CO)₃ has the two hydrides that the structure shows, Ru(II). It gave Ru(0).
Fixed: Canvas: PtIPrH₂Cl₂, RuIMesH₂Cl₂, AuMeIPrH₂ and AuIPrH₂OTMS are read with the saturated carbene, SIPr or SIMes. They were read as IPr or IMes and two hydrides on the metal. The water of PdCl₂IMesH₂O is read as water.
Fixed: Analysis: PtIPrCl₂ and PtSIPrCl₂ are counted with two chlorides, Pt(II). They were counted as Pt(0).
Fixed: Canvas: A silyloxide or OCH₃ after IPr or IMes, as in AuIPrOSiMe₃, is bonded to the metal by its oxygen. The silicon or carbon was put on the metal, beside an oxo.
Fixed: Analysis: The electron count of Rh(H₂IMes)(MeCN)₃OTf and CpRu(H₂IMes)(MeCN)₂PF₆ leaves the anion off the metal, as it does with SIMes.
Fixed: Canvas: Alkylidenes beside deuterium, THF, THT, THP or TMS in a label, such as RuCl₂(CDPh)(PCy₃)(THF) and Cp₂Ta(CDtBu)Cl, stay on the metal by a double bond. Their ligands were chained on the carbon.
Fixed: Canvas: Changing a ring to a chair or boat keeps the axial isomer of an allene on it whose wedge is drawn straight along the allene. It could turn into the other isomer.
Fixed: Canvas: A small damaged file that repeats one wedge many times on a ring's side chain no longer stalls Chemweave when its stereochemistry is read.
