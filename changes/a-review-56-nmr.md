Fixed: Analysis: the NMR Spectrum window keeps showing its structure's predicted spectrum after an edit to the drawing or a change of solvent, also with the structure's NMR section closed; before, it went blank until the section was opened again.
Fixed: Analysis: Check NMR Data and the SI Project read the solvent of a header that names it with its internal standard ("CDCl3 as internal standard", "CDCl3 relative to TMS as internal standard", "CDCl3 TMS as internal standard"), and take no solvent from one named as an external reference.
Fixed: Analysis: Check NMR Data reads "130.1 2C" as one signal of two carbons, not as a second peak at 2 ppm.
Fixed: Analysis: Check NMR Data and the SI Project keep a carbon shift labeled with a bare C at the end of a list whose other shifts have labels ("55.3 OCH3, 159.8 C", "128.4 CH and 170.5 C", "14.2 (CH3), 60.5 (CH2), 170.5 C"), where it was taken for a temperature.
Fixed: Analysis: Check NMR Data and the SI Project keep a shift labeled with a bond written with an en dash, such as "159.8 C–O".
Fixed: SI Project: the number of an atom's label after a shift ("113.8 C-3") is no longer read as another shift.
Fixed: Analysis: "CDCl3 with capillary of D3PO4" is read as a sample in CDCl3, as "with a capillary" is.
Fixed: Knowledge Base: a vapor pressure written straight after a comma ("at 20 °C,17.5 mm Hg") is read whole.
Fixed: Analysis: a crystal's space group written with underscores and no spaces, such as P6_522 or P4_122, has only its screw axis subscripted, and F23 and R32 have none.
Fixed: Canvas: Flip with Preserve Stereochemistry keeps the bold front edge of a Haworth sugar with a wavy anomeric bond.
Fixed: Canvas: Flip with Preserve Stereochemistry keeps the front edge of a Haworth ring drawn as wedge, bold, wedge.
Fixed: Canvas: a radical or an isotope such as carbon-13 set on an atom labeled hydrogen first (HC, H2C, HN) is kept by Expand Label and in saved molfiles.
Fixed: Analysis: a crystal molecule that is only a site shared 50:50 by two elements is listed as one atom, not as two such as BrCl.
Fixed: Analysis: a crystal site shared by two elements counts as the one atom drawn there in the molecule's formula when the file gives no occupancies or they add up to more than one.
