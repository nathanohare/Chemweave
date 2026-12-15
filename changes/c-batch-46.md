Fixed: Check NMR Data: "t‑Bu" written with a non-breaking hyphen before the multiplicity is read as a name, not a triplet, and a note such as "D2O exchangeable" is no longer read as a doublet.
Fixed: Check NMR Data: a hydrogen count after a coupling labeled with its nuclei and a space ("J 1H–19F = 47.4 Hz, 2H") is read as 2H, not as the 1 of 1H.
Fixed: SI Project: a coupling labeled J_1H-19F or J_{1H-19F} is read, as J1H-19F is.
Fixed: SI Project: two NMR reports with no id each get their own frequency warning, so dismissing one no longer dismisses the other.
Fixed: 3-D Model: in a salt with more ions than atoms in the rest, an extra ion goes beside the oppositely charged atom nearest the middle, not the first one found.
