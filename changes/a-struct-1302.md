Fixed: Canvas: text such as SO₄²− or O²−, with the number raised and an ordinary minus typed after it, is now read with its charge (sulfate, 2−), not as another formula with one charge.
Fixed: Canvas: the electron count table now raises an ordinary minus, hyphen or plus typed after a raised number, as in O²−, with the number.
Fixed: Canvas: Flip, Preserve Stereochemistry now turns over a ring's bold edge at a stereocenter that also has a lone 1½ bond from an old file, so the configuration is kept.
Fixed: Canvas: Contract Label on a single labeled atom, such as a CH2 radical or an N, and on a single radical atom, such as the O of a methoxy radical, now keeps the hydrogens it has instead of adding more.
Fixed: Canvas: drawing rings with circles no longer turns a ring that an old file has with every other bond 1½, which is read as cyclohexane, into benzene.
Fixed: Canvas: the Cyclopentadiene tool used on an atom that already has a double bond now draws both of its ring double bonds, as in cyclopentadienone, whichever ring atom it is.
Fixed: Canvas: the mass number of a label with a written double bond, such as ¹³CH=CH₂, is now shown when the label is to the left of its bond.
Fixed: Canvas: a label typed hydrogen first, such as H3Sn, D3Sn, H3SnCH2, H2S or HCl, now makes the atom that element, as SnH3 does, so a ¹¹⁹Sn typed H3Sn keeps its mass number.
Fixed: Canvas: typing another element on an atom with a mass number, such as NH2 on a deuterium or N on a ¹³C, no longer gives the new element that mass number.
Fixed: Canvas: a ligand written before the metal in a label bonded by a later atom, such as the NH3 of NH3PtCH2 bonded by its CH2, now keeps all of its hydrogens in the formula and in MOL and SDF files.
Fixed: Canvas: a negative charge on a label bonded by a later atom, such as B(OH)3CH2 bonded by its CH2, now stays on its first atom when that atom has room for it, so the structure can be read.
Fixed: Canvas: Draw Next Intermediate now says so when a labeled ring atom, bonded to the rest by a later atom of its label, would get a fourth bond in a ring drawn with aromatic bonds.
Fixed: Canvas: the 2 of labels such as NDR2 and CDR2 now counts the R groups, as in NHR2 and CHR2, instead of being raised as the name R².
Fixed: Canvas: a charge on a label written ligand first and bonded by its CH2, such as NH3PtCH2 or ClPtCH2, now goes on the metal, not on the ligand or the CH2.
Fixed: Canvas: Expand Label no longer turns an N or NH label that shows fewer hydrogens than usual into NH2; the label is left as it is, as the formula and saved files have it.
Fixed: Canvas: a 1½ bond that an old file has where it can only be single is now read as single by Check Structure (no false warning of five bonds), the electron count table (a cyclohexyl is no aryl), the hotkeys that grow groups, and curved arrows.
