Fixed: Files: a V3000 RXN reaction file cut short after its starting materials is no longer opened as a reaction with its products missing.
Fixed: Files: Save As SD File now writes text read as chemistry outside the reaction (or in a drawing with no reaction) as structures, as Save As MOL does, instead of leaving it out.
Fixed: Files: Save As RXN no longer says ionic or partial bonds were left out when only a structure outside the reaction has them.
Fixed: Files: text with braces of its own, such as 13C{1H} NMR, keeps its braces when saved as a Marvin document and opened again.
Fixed: Files: Marvin documents with wedges given as MDL stereo values or as cml:W and cml:H marks now open with their wedges and hashes.
Fixed: Word: a crossed (either) double bond given as an MDL stereo value in a document's chemistry now opens crossed instead of plain.
Fixed: Files: a dinitrogen (N2) or dioxygen (O2) label joined to a metal by a dative bond is saved as N≡N or O=O, not as an N–N or O–O single bond.
Fixed: Files: a ¹³CO₂ label on a metal saved as a Marvin document now opens as the label with its mass number, instead of drawn out.
Fixed: Files: another program's carboxylate group labelled CO2 and joined to a metal by a coordination bond now opens drawn out, instead of as a CO2 label with a charge that changed its meaning when saved again.
Fixed: Analysis: a chloride bridging a metal and a label with the metal written last (Me2Al) is now read as an ate complex, as with AlMe2.
Under the hood: ChemDoodle JSON and multi-structure SD and RXN saves of large drawings do less repeated work; one shared list of reaction step roles.
