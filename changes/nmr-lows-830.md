Fixed: Gel: A new gel in the unit last chosen (bp or kDa) has its marker and sample bands written in that unit, instead of the 1 kb ladder's numbers read as bp or kDa.
Fixed: NMR (predicted): Check NMR Data's findings for a structure with no fluorine or phosphorus still show after 19F or 31P was chosen for another structure.
Fixed: NMR (predicted): Moving an atom keeps the measured peak list pasted into Check NMR Data; changing an element or a bond still starts a new one, and a second drawn copy of the same molecule has its own.
Fixed: Lab Calculator: A dilution value typed as 0 is no longer taken for the one to work out, and a purity of 0% or less gives no mass to weigh out, for a solution or an amount, instead of being read as 100%.
Fixed: 3-D Model: A salt with more lone ions than atoms in the rest of the structure, or with lone ions only, places every ion at a real position, each next to an oppositely charged atom where there is one.
Fixed: 3-D Model: xTB Refine lists conformers that optimize to the same shape, or to its mirror image, once, keeping how many equivalent forms it has, so their populations are not counted twice.
Fixed: Knowledge Base: The Solvents table lists tert-butyl alcohol as ICH Q3C Class 2, as the R8 guideline does, which also puts cyclopentyl methyl ether in Class 2 and 2-methyltetrahydrofuran in Class 3.
Fixed: Side Panel: The electron count shows its notes, such as a metal label that isn't read for its ligands, as the Analysis panel does.
Fixed: Energy Diagram: A Gaussian or ORCA log whose jobs are on two isomers with the same formula, even ones such as o- and p-difluorobenzene, no longer mixes their energies and thermal values; a partial bond that lengthens a little between jobs, or a last job that stopped early, doesn't make the other jobs another molecule.
Fixed: Energy Diagram: A Gaussian composite job (CBS-QB3, G4) followed by a --Link1-- job is read as two jobs, so its energy is never paired with the other job's geometry, while the composite's own steps stay one job.
Fixed: Energy Diagram: An ORCA job that names only a new basis set or dispersion correction is labeled with it and the method before it.
Fixed: Analysis panel: An ion that loses a labeled atom, such as [M+H-H2[18O]]+ of an 18O-labeled alcohol, is worked out at the right m/z instead of being turned down.
Fixed: Analysis panel: The HRMS formula of a 14C-labeled compound writes its 14C apart, as the m/z already counts it.
Fixed: Analysis panel: Boric and borinic acids are no longer given a boronic acid pKa, and sulfuric acid is no longer given two sulfonic acid estimates.
Fixed: Hammett constants: A core whose marked ring is a pyridine or another ring with a heteroatom is refused, as an attachment point on one already is.
Fixed: NMR (predicted): The fast simulated spectrum shows ethylene and other equivalent protons as a singlet, as the table does.
Fixed: NMR (predicted): The fast simulated spectrum draws a CH2 with a predicted shift gap at its two shifts, each split by the other proton, as the table lists it.
Fixed: Check NMR Data: A 31P or 19F peak list on its own is no longer read as a 13C list, and a list with no heading is not taken for 13C because of an HRMS mass after it; one after an Rf or a melting point is still read.
Fixed: SI Project: Two NMR reports with no id, the same id, or an id that is another report's place in the list each keep their own text and warnings for the checks.
Fixed: SI Project: A decimal integration of 10 or more, such as 21.5H, is no longer read as a coupling constant.
Fixed: SI Project: An element with no listed isotope masses gives no mass instead of a wrong one.
Fixed: SI Project: A spectrum's caption takes its frequency and solvent from the first NMR report of its nucleus that gives them, not from an empty one.
Fixed: Mass Fragmentation: A structure whose element or charge changed while its fragments were being found is not labeled with the old pieces.
