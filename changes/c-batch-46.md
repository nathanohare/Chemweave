Fixed: Check NMR Data: a note such as "D₂O exchangeable" before the multiplicity is no longer read as a doublet, and "t-Bu" written with a dash of any kind is read as a name, not a triplet.
Fixed: Check NMR Data: a hydrogen count after a coupling labeled with its nuclei and a space ("J ¹H–¹⁹F = 47.4 Hz, 2H") is read as 2H, not as the 1 of ¹H.
Fixed: SI Project: a coupling whose label is written with an underscore before the nuclei (J_¹H–¹⁹F) is read, as one written without it is.
Fixed: SI Project: two NMR reports with no id each get their own frequency warning, so dismissing one no longer dismisses the other.
Fixed: 3-D Model: in a salt with more ions than atoms in the rest, an extra ion goes beside the oppositely charged atom nearest the middle, not the first one found.
