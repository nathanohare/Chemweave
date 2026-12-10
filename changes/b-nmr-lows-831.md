Fixed: Analysis panel: A structure with a numbered repeat group counted unit by unit no longer shows logP, tPSA, Joback, pKa, density and other estimates calculated from one unit.
Fixed: Knowledge Base: Opening the window a second time while its tables are still loading waits for all of them instead of showing only some.
Fixed: Lab Calculator: Clearing the limiting reagent clears the equivalents calculated from it, even with no amount to calculate; equivalents typed by hand stay.
Fixed: Knowledge Base: Copy Table copies the rows in the order they are sorted, group by group in a table in groups, and the columns in the order they were moved to.
Added: 3-D Model: xTB Refine has a Multiplicity box, so a triplet or other high-spin molecule can be refined at its own spin state; a multiplicity that doesn't fit the number of electrons is not run.
Fixed: Preflight: A picture stretched more one way than the other is checked by its lower resolution, not only by its resolution across.
Fixed: Hammett constants: A group drawn with a stereocenter, such as CH(OH)Me with a wedge, is found in the Hammett table instead of giving #N/A.
Fixed: Analysis panel: Joback estimates count the cumulated carbon of an isocyanate, ketene or carbon dioxide as =C= with =O, not as a ketone.
Fixed: Check NMR Data: A solvent written with subscripts after a bracket, such as (CD₃)₂SO, (CD₃)₂CO or [D₆]DMSO, or with a non-breaking hyphen, as in DMSO‑d₆, is recognized.
Fixed: Check NMR Data: The multiplicities the predicted table writes, such as dsept, dp, dquint, oct and non, are read back and drawn with the right lines; a word such as Oct or Pd in a peak's brackets is still not read as one.
Fixed: NMR prediction: Cyclopropene's ring hydrogens get one coupling per pair instead of both a vicinal and an allylic one.
Fixed: Analysis panel: The estimated pKa of a pyridone no longer counts its ring NH as a pyridine nitrogen, and counts its C=O as the amide group it is, not as an ether oxygen.
Fixed: NMR prediction: Oximes, imines and azo compounds that can be E or Z, such as acetophenone oxime or acetophenone imine, keep their predicted shifts rather than taking the measured shifts of one isomer.
Fixed: 3-D Model: A Gaussian input no longer keeps an ORCA method with an auxiliary basis set such as def2/J or an RI keyword such as RIJCOSX, which Gaussian can't read.
Fixed: Energy Diagram: An ORCA job with a bare CPCM or SMD keyword, or another solvation keyword such as CPCMC, ALPB or ddCOSMO, is labeled with its real method and the solvent model, wherever the keyword comes on the line.
Fixed: Energy Diagram: A Gaussian job with scrf=check, scrf=checkpoint or scrf=read is no longer labeled as in water, but with its solvation model.
Fixed: NMR: Residual solvent names in Check NMR Data show real subscripts, such as CDCl₃, and negative shifts there, in the predicted lists and report and over the spectrum's peaks show a minus sign; a shift that rounds to zero shows no sign.
Fixed: Analysis panel: Joback's note for hydrogen sulfide, a C=S, S=S or other S=O sulfur and a sulfur radical says what it is instead of naming sulfoxides and sulfones, and a structure with no groups gets a full sentence.
