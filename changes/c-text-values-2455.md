Fixed: Analysis panel: A boiling point at reduced pressure is not estimated at 1 atm when the source denies three changes up to a temperature, such as "no decomposition, sublimation or explosion below 150 °C".
Fixed: Analysis panel: A boiling point at a gauge pressure written "10 mm Hg, gauge" or "10 mm Hg pressure gauge" is not estimated at 1 atm as if it were the full pressure. The Physical Constants table does the same.
Fixed: Analysis panel: A boiling point with a length beside it, such as "100 °C (3 mm tube)", is read.
Fixed: Knowledge Base: A boiling point with its pressure after a comma ("100 °C, 10 mm Hg"), or with a range of pressures, has the same estimate at 1 atm in the Physical Constants table as in the Analysis panel.
Fixed: Knowledge Base: A boiling range joined by a minus sign instead of a dash is read.
Fixed: Canvas: A tolerance under a structure, such as "± 2 g" or "± 5 µL", no longer makes it be looked up as a racemate.
Fixed: Analysis panel: The Lab Calculator reads a density labeled "Density (liquid, 20 °C/4 °C)" or "Density (liquid, 20/4)".
Fixed: Knowledge Base: A gas's density against another gas, such as "(NO2 = 1): 1.5", is not shown as the compound's density in g/mL, nor used by the Lab Calculator.
Fixed: Check NMR Data: A pH in brackets, the second of two pH values and a numbered pKa ("pKa1 = 4.8") are not read as shifts.
Fixed: Check NMR Data: The first shift after "Product" is read in lists such as "Product 28, 21, 14.5" and "Product 28, 28, 14". It was taken for a compound number.
Fixed: Check NMR Data: A literature value, standard or solvent peak in a bracket before the frequency, such as "(CDCl3, δ 77.16)", is not read as a measured shift, and its solvent is still the report's. The SI Project does the same.
Fixed: Check NMR Data: Shifts in a bracket before the frequency are read when a literature value or a delay ("d1 = 2.0 s") comes after it.
Fixed: SI Project: Import SI does not give a compound's ee the column or solvent of an earlier or another material's ee.
Fixed: SI Project: Import SI reads the final dr in "6:1 dr before recrystallization, 10:1 dr after" at the start of a paragraph.
Fixed: SI Project: Import SI reads the final er, ee or dr when only the earlier one has the label, as in "er = 90:10 before recrystallization, 97:3 after".
Fixed: SI Project: Import SI reads the product's ee, er or dr after an arrow, typed as → or ->, as in "starting material (95% ee) -> 99% ee".
Fixed: SI Project: Import SI lists an er from before recrystallization once as not recognized, without the ee it did read, and lists one with no label too.
Fixed: SI Project: Import SI reads the dr in "10:1 dr (97 to 3 er)".
Fixed: SI Project: Import SI reads an er with its method first in the brackets, as in "er (HPLC: 97:3)".
Fixed: SI Project: In a table of results from Word, a first row with "n/a", "no reaction", "SM" or a footnote letter after a space ("80 a") is read as results, not as column names.
Fixed: SI Project: In a table from Word with a Yield title merged down beside an NMR yield, the two yields are told apart.
Fixed: SI Project: In a table from Word, "94% (+)" and "94% (−)" for two ligands are not read as one ee.
Fixed: SI Project: In a table from Word, the er after recrystallization is kept when the ee is the same as before.
Fixed: SI Project: A table from Word in two halves with one Entry column gives each product its own results.
Fixed: SI Project: The lock file of a project goes when its tab closes, the project turns read-only or lock files are turned off while the lock is being written.
Fixed: SI Project: The notice that a project is open elsewhere closes when the project turns read-only while the lock file is being read.
