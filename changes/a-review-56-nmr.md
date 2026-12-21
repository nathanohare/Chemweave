Fixed: Analysis: the NMR Spectrum window keeps showing its structure's predicted spectrum after an edit to the drawing or a change of solvent, also with the structure's NMR section closed; before, it went blank until the section was opened again. It stays with its structure when others are deleted, and says so when its own is no longer selected or was deleted, never showing another compound's in its place.
Fixed: Analysis: Check NMR Data and the SI Project read the solvent of a header that names it with its internal standard ("CDCl3 as internal standard", "CDCl3 (0.03% TMS) as internal standard", "CDCl3 relative to TMS as internal standard", "CDCl3 TMS as internal standard"), when it names no other solvent.
Fixed: Analysis: Check NMR Data reads "130.1 2C" as one signal of two carbons, not as a second peak at 2 ppm.
Fixed: Analysis: Check NMR Data and the SI Project keep a carbon shift above 100 ppm labeled with a bare C at the end of a list whose other shifts have labels ("55.3 OCH3, 159.8 C", "128.4 CH and 170.5 C", "14.2 (CH3), 60.5 (CH2), 170.5 C"), where it was taken for a temperature; one above 30 ppm too, where the labels before it are written without brackets.
Fixed: Analysis: Check NMR Data and the SI Project keep a shift labeled with a bond written with an en dash, such as "159.8 C–O".
Fixed: SI Project: the number of an atom's label after a shift ("113.8 C-3", "129.1 Ar-2", "55.1 OMe-4") is no longer read as another shift.
Fixed: Analysis: "CDCl3 with capillary of D3PO4" is read as a sample in CDCl3, as "with a capillary" is.
Fixed: Knowledge Base: a vapor pressure written straight after a comma ("at 20 °C,17.5 mm Hg") is read whole.
Fixed: Analysis: a crystal's space group written with underscores and no spaces, such as P6_522 or P4_122, has only its screw axis subscripted, and F23 and R32 have none.
Fixed: Canvas: Flip with Preserve Stereochemistry keeps the bold front edge of a Haworth sugar with a wavy anomeric bond.
Fixed: Canvas: Flip with Preserve Stereochemistry keeps the front edge of a Haworth ring drawn as wedge, bold, wedge.
Fixed: Canvas: a radical or an isotope such as carbon-13 set on an atom labeled hydrogen first (HC, H2C, HN, HOCH2) is kept by Expand Label and in saved molfiles, where it can only be that of the atom the label is joined through.
Fixed: Analysis: a crystal molecule that is only a site shared 50:50 by two elements is listed as one atom, not as two such as BrCl.
Fixed: Analysis: a crystal site shared by two elements counts as the one atom drawn there in the molecule's formula when the file gives no occupancies or they add up to more than one.
Fixed: Analysis: Check NMR Data reads the solvent named after the internal standard ("C6D6 as internal standard in CDCl3" is a sample in CDCl3), as the SI Project does.
Fixed: SI Project: a solvent named as the external standard, reference or lock ("CDCl3 as the external reference", "C6D6 used as external standard") is no longer taken for the sample's.
Fixed: Analysis: Check NMR Data gives a count written before its shift ("C=O 171.2, 2CH 130.1") to that shift, and reads a list of whole numbers to its end past a count or a multiplicity ("130.1 2xC, 128, 21", "171, 162d, 115, 21").
Fixed: SI Project: a negative shift written straight after δF or δP ("δF-63") keeps its minus sign.
Fixed: Knowledge Base: a comma in a vapor pressure is part of the number only before three digits, so "25,17.5 mmHg" is no longer read as 2517.5 mmHg.
Fixed: Analysis: a crystal's space group written with no spaces as P31m, P31c or H32 has no screw axis.
Fixed: Analysis: a crystal molecule only partly there, with a site shared by two elements a little apart, is listed as the whole molecule (C6H5Cl, not C3H3Cl).
