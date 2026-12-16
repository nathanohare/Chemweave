Fixed: Knowledge Base: a molar mass written like "1.2 g mol-1", "g·mol−1", "g.mol-1", "g/mole" or "gmol-1" is no longer read as a density of 1.2.
Fixed: Knowledge Base: a density written with a decimal comma, such as "1,25 g/mL", is no longer read as 1.
Fixed: Predicted NMR: selecting a different atom of a structure, or of a counterion grouped with it, no longer hides the peak list you pasted into Check Data.
Fixed: Predicted NMR: Check Data treats only a hydrogen on O, N, S, Se or Te as exchangeable; Si-H, P-H and B-H hydrogens are matched like C-H.
Fixed: Lab Calculator: a density, melting or boiling point, or vapor pressure written with no leading zero (".9 g/mL", "mp ~.5 °C") is read as 0.9 or 0.5, not 9 or 5.
Fixed: Lab Calculator: a relative density or specific gravity written with a decimal comma ("1,25", "0,9") or outside 0.05 to 25 is no longer read as a wrong number.
Fixed: Analysis: an adduct that takes H and D, or takes H and adds D, gives the same ion in either order, in the Analysis panel, the Spreadsheet's HRMS and isotope functions and SI Project: [M−H−D]²⁻ and [M−D−H]²⁻ agree, and [M−H+D]⁻ of CT₄ is CT₃D.
Fixed: Analysis: an adduct that takes away every atom, such as [M−H₂O]⁺ of H₂O, now gives no ion in the Analysis panel and an error in the Spreadsheet's HRMS and isotope functions and SI Project, instead of an m/z of minus an electron's mass.
Fixed: Analysis: Joback estimates no longer accept a protonated nitrile (CH₃C≡NH⁺) as a neutral nitrile.
Fixed: Analysis: the HRMS m/z of a fully deuterated compound with a radionuclide label that cannot be placed now weighs a lost D as D, not as H.
