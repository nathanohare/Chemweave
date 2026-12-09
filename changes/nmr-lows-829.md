Fixed: Knowledge Base: The Acids and Bases table gives the pH of 0.1 M potassium acetate as 8.9 instead of 9.7, sodium benzoate as 8.6 instead of 8.0, ammonium chloride as 5.1 instead of 4.6 and ammonium sulfate as 5.0 instead of 5.5, as worked out from each acid's pKa.
Changed: Spreadsheet: ISOMZ, ISOABUND and the isotope pattern work out a very large formula many times faster, so recalculation no longer stalls for seconds.
Fixed: Spreadsheet: ISOMZ and ISOABUND say that a formula has too many atoms for an isotope pattern, instead of stalling or naming an unknown element.
Fixed: SI Project: Importing or checking a compound whose formula is too large for its isotope pattern to be worked out quickly, such as twenty tin atoms or a very large protein, goes on without the pattern instead of stalling for seconds or minutes or running out of memory.
Fixed: NMR prediction: The predicted 1H spectrum of an aryl fluoride keeps the meta H-F coupling when the carbon between them carries a group instead of a hydrogen, as at H3 of 2-fluorotoluene, and gives no such coupling across a ring fusion, as to H8 of 1-fluoronaphthalene.
Fixed: NMR prediction: A structure with a group at a ring fusion, such as 9-methyldecalin or a steroid's angular methyl, is known to have cis and trans isomers, so the measured shifts of one are not shown for the other.
Fixed: NMR prediction: Norbornane, adamantane and other bridged rings can show their measured shifts, as their bridgeheads have no cis and trans isomers, instead of always keeping the predicted ones.
Fixed: Analysis panel: The estimated pKa of quinoline, isoquinoline, acridine and other ring nitrogens with a benzo ring fused on counts the fused ring once instead of twice, closer to the measured values.
Fixed: Check NMR Data: A peak whose multiplicity is not first in its brackets, such as "(2H, d, J = 8.0 Hz)" or "(2H, J = 7.0 Hz, t)", keeps its multiplicity.
Fixed: Check NMR Data: A 13C peak of two carbons, such as "128.5 (2C)" or "128.5 (2 × C)", matched to one predicted carbon leaves its other carbon as an extra peak.
Fixed: Check NMR Data: A 13C list followed by an elemental analysis, such as "Anal. Calcd", "Elemental analysis", "EA calcd" or "Calcd for", stops there, so the analysis numbers are no longer read as peaks.
Fixed: Check NMR Data: A spectrometer frequency written with decimals, such as 125.75 MHz or 125,75 MHz, is read whole instead of as 75 MHz.
Fixed: Check NMR Data: A coupling constant labeled with its nuclei, such as "JCF = 21.5 Hz" or "3JC–F = 8.1 Hz", is read.
Fixed: Energy diagrams: A Gaussian log whose last job, or the frequency step of an optimization and frequency job, stopped early is shown as unfinished, even when an earlier normal end is near the end of the file.
Fixed: Analysis panel: No Joback boiling or melting point is estimated for several molecules or ions drawn as one structure, whose groups were added up as one molecule.
Fixed: Analysis panel: A structure with two acid sites, or two base sites, lists all its pKa sites.
Fixed: Analysis panel: The elemental analysis reports every element but oxygen along with C, H and N, such as P, Si, B, a halogen or a metal, with a labeled atom such as 13C or deuterium counted under its element.
Fixed: NMR panel: The confidence marks judge a hydrogen on phosphorus or another heteroatom by the spread expected for 1H shifts, not for 31P or 19F shifts.
Fixed: NMR panel: The Spectrum window's information tip describes what each quality (Fast, Balanced, Accurate) simulates, instead of saying that couplings always come from the 2-D structure.
Fixed: NMR panel: A huge ppm range typed in NMR Prediction settings no longer hangs the Spectrum window: a range end more than 1000 ppm from zero is refused with a message, a far-off measured peak widens the range no further, and the ppm scale picks its tick step from the range.
