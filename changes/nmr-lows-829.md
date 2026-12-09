Fixed: Knowledge Base: The Acids and Bases table gives 0.1 M potassium acetate a pH of 8.9, the same as sodium acetate, instead of 9.7.
Changed: Spreadsheet: ISOMZ, ISOABUND and the isotope pattern work out a very large formula many times faster, so recalculation no longer stalls for seconds.
Fixed: Spreadsheet: ISOMZ and ISOABUND say that a formula has too many atoms for an isotope pattern, instead of stalling or naming an unknown element.
Fixed: NMR prediction: The predicted 1H spectrum of an aryl fluoride keeps the meta H-F coupling when the carbon between them carries a group instead of a hydrogen, as at H3 of 2-fluorotoluene.
Fixed: NMR prediction: A structure with a group at a ring fusion, such as 9-methyldecalin or a steroid's angular methyl, is known to have cis and trans isomers, so the measured shifts of one are not shown for the other.
Fixed: Analysis panel: The estimated pKa of quinoline, isoquinoline and other benzo-fused rings counts the fused ring once instead of twice.
Fixed: Check NMR Data: A peak written with its integral first, such as "(2H, d, J = 8.0 Hz)", keeps its multiplicity.
Fixed: Check NMR Data: A 13C peak of two carbons, such as "128.5 (2C)", matched to one predicted carbon leaves its other carbon as an extra peak.
Fixed: Check NMR Data: A 13C list followed by "Anal. Calcd" stops there, so the elemental analysis numbers are no longer read as peaks.
Fixed: Check NMR Data: A spectrometer frequency written with decimals, such as 125.75 MHz, is read whole instead of as 75 MHz.
Fixed: Energy diagrams: A Gaussian log of several jobs whose last job stopped early is shown as unfinished, even when an earlier job's normal end is near the end of the file.
Fixed: Analysis panel: No Joback boiling or melting point is estimated for several molecules or ions drawn as one structure, whose groups were added up as one molecule.
Fixed: Analysis panel: A structure with two acid sites, or two base sites, lists all its pKa sites.
Fixed: Analysis panel: The elemental analysis reports halogens and deuterium along with C, H, N and S.
Fixed: NMR panel: The confidence marks judge a hydrogen on phosphorus or another heteroatom by the spread expected for 1H shifts, not for 31P or 19F shifts.
Fixed: NMR panel: The Spectrum window's information tip describes what each quality (Fast, Balanced, Accurate) simulates, instead of saying that couplings always come from the 2D structure.
Fixed: NMR panel: A huge ppm range typed in NMR Prediction settings no longer hangs the Spectrum window: the range is kept within 1000 ppm of zero, and the ppm scale picks its tick step from the range.
