Fixed: SI: Manuscript Check reads compound IDs with a capital letter (3A, S4B, (S)-3C) in sentences, tables, and labels, and still leaves out what only looks like one (2H, 1M, 4A MS, Figure 2A).
Fixed: SI: Import SI reads a drawing’s label with a prefix or a prime on IDs such as Int-4b and s12 ((S)-Int-4b, rac-Int-4b, Int-4b′), so its structure goes to the compound.
Fixed: SI: Import SI takes the compound’s own value from “ee (starting material 95% ee) => 99% ee” and keeps the starting material’s as text, instead of reading “>99% ee”.
Fixed: SI: Import SI reads an ee, er, or dr with how it was measured before the value, such as “ee (HPLC) =>99%”, “ee (HPLC: 99%)”, and “dr (from crude NMR) =>20:1”.
