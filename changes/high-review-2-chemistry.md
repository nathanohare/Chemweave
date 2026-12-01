Fixed: Analysis: electron counting: an oxo anion drawn with an O⁻ on a single bond, such as permanganate or chromate, now gets the right oxidation state (Mn(VII), Cr(VI)), and a charged group out on a ligand's arm, such as a sulfonate or an ammonium group, no longer changes the metal's oxidation state or electron count.
Fixed: Spreadsheet: the Hammett functions read hydrogen at a marked position, as 0, when another atom of the core differs from the structure's, instead of failing.
Fixed: Energy diagrams: open-shell and R-prefixed double hybrids in a Gaussian log (UB2PLYP, ROB2PLYP, UmPW2PLYP) give their full energy, not the SCF energy, and a double hybrid the program doesn't know is flagged as not read.
Fixed: SI Project: a bracketed ion that starts with a group, such as [(C5H5)2Fe]2+, is read with its charge instead of as two ions with one charge, so its calculated m/z is right.
Fixed: SI Project: importing HRMS with only a sodium or potassium ion formula, such as C8H8NaO2+, reads it as the [M+Na]+ or [M+K]+ adduct with the formula without the metal, not as [M+H]+.
Fixed: SI Project: importing an adduct written without brackets and with a plain charge, such as M−H+, keeps the charge as written ([M−H]+), not the opposite.
Fixed: Analysis: an adduct with a raised mass number inside the brackets, such as [M+⁷Li]+, is refused with a clear message instead of being read as seven lithium atoms.
Fixed: SI Project: importing text with superscripts such as sp³, 10⁴ or η⁵ no longer turns them into citations of the reference with that number.
