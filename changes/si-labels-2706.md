Fixed: SI Project: Manuscript Check reads compound IDs with a capital letter (3A, S4B, (S)-3C) in sentences, tables, and labels, and not what only looks like one (4H in NMR data, 2M HCl, 4A MS, Figure 2A).
Fixed: SI Project: Import SI reads a drawing’s label with a prefix or a prime on IDs such as Int-4b and s12 ((S)-Int-4b, rac-Int-4b, Int-4b′).
Fixed: SI Project: “ee (starting material 95% ee) => 99% ee” gives the compound’s own value, 99% ee, in Import SI, which keeps the starting material’s as text, and in Manuscript Check.
Fixed: SI Project: Import SI and Manuscript Check read an ee, er, or dr with how it was measured before the value, such as “ee (HPLC) =>99%”, “ee (HPLC: 99%)”, and “dr (from crude NMR) =>20:1”.
