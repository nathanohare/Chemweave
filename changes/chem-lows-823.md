Fixed: Canvas: a label from a ChemDraw file with no hydrogen count of its own (a bare N on one bond) is no longer flagged by Check Structure as having too few bonds.
Fixed: Canvas: Save as Template on a group bonded by a variable attachment keeps it a variable attachment when the template is placed, instead of turning it into a hapto (η) bond.
Fixed: Canvas: Expand Label on a label with an atom-atom map number or atom number keeps the number on the atom that takes the label's place.
Fixed: Canvas: an atom typed with a charge in its label (N+, NH+, NH2+) is saved with the hydrogens its label shows, as the bare N is, instead of getting extra hydrogens from the valence rule.
Fixed: Canvas: the R/S and E/Z labels of a structure of 997 to 999 atoms with R groups are worked out in full instead of some being dropped.
Fixed: Canvas: a label typed backwards with its hydrogens first (H5C2, H7C3, H5C6) reads as ethyl, propyl or phenyl instead of putting all its hydrogens on the first carbon.
Fixed: Canvas: a ring drawn onto a typed NMe, NH or O label no longer puts a double bond on that atom when it already has all the bonds it can take.
Fixed: Canvas: the charge at the end of a bracketed label on the left of a structure, as in B(OH)4−, stays at the end of the label, and a charge with several minus signs, as in SO₃²⁻ typed SO3--, shows every minus.
Fixed: Canvas: a ring with two double bonds that go out to other six-membered rings (a quinoid ring) is no longer treated as aromatic when the Ra/Sa labels of an axis are worked out.
Fixed: Canvas: Check Structure no longer says a single bond between two carbons "reads as ethane" when an end is a radical, an isotope-labeled carbon or a shown carbon (H3C–CH3), or when the bond is ionic or a hydrogen bond.
Fixed: Knowledge Base: the glossary and the reagent names spell DIBAL, lithium aluminum hydride and aluminum oxide the American way.
Fixed: Canvas: Clean Up Structure offers the engine's layouts for a structure of more than 999 atoms instead of none.
Fixed: SI Project: a number raised after a bracketed orbital set, as in (t2g)6, is no longer linked as a citation.
Fixed: SI Project: a formula typed with a space in its bracketed ion, as in [Fe(C5H5)2]2 + or [ Fe(CN)6]3-, reads its whole charge instead of multiplying the formula.
Fixed: Canvas: an Energy Diagram import of a Gaussian log no longer reports a missing energy because a job title names a double hybrid method.
Fixed: Canvas: an Energy Diagram import of a Gaussian log with a broken "E2(" record no longer reports a missing energy or runs slowly.
Fixed: Knowledge Base: searching for a name with a stereodescriptor in brackets, such as (S)-proline, is no longer taken for a SMILES string.
