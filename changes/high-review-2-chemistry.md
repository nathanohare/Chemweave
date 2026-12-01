Fixed: Analysis: electron counting reads an O, S or N bonded only to metals as oxide, sulfide or nitride, so permanganate and chromate drawn with O⁻ on single bonds get Mn(VII) and Cr(VI), and Fe⁺ with an O⁻ is an Fe(II) oxo.
Fixed: Analysis: electron counting leaves a charged group out on a ligand's arm (the sulfonate of a water-soluble phosphine, a carboxylate on a ferrocene ring, a charge-separated perchlorate or mesylate) out of the metal's oxidation state and electron count; the complex's full charge is still shown, with a note.
Fixed: Spreadsheet: the Hammett functions read hydrogen at a marked position, as 0, when another atom of the core differs from the structure's, instead of failing.
Fixed: Energy diagrams: open-shell and R-prefixed double hybrids in a Gaussian log (UB2PLYP, ROB2PLYP, UmPW2PLYP) give their full energy, not the SCF energy.
Fixed: Energy diagrams: a double hybrid in a Gaussian log that the program doesn't read is flagged as not read, instead of its SCF energy being taken.
Fixed: SI Project: a bracketed ion that starts with a group, such as [(C5H5)2Fe]2+, is read with its charge instead of as two ions with one charge, so its calculated m/z is right.
Fixed: SI Project: importing HRMS with only a sodium, potassium or lithium ion formula, such as C8H8NaO2+, reads it as the [M+Na]+, [M+K]+ or [M+Li]+ adduct of the formula without the metal, not as [M+H]+, and warns that both readings fit.
Fixed: SI Project: importing an adduct written without brackets and with a plain charge, such as M−H+, keeps the charge as written ([M−H]+), not the opposite.
Fixed: Analysis: an adduct with a raised mass number, such as [M+⁷Li]+, is weighed with that isotope instead of being read as seven lithium atoms.
Fixed: SI Project: importing text with superscripts such as sp³, 10⁴, η⁵ or t₂g⁶ no longer turns them into citations of the reference with that number.
Fixed: Analysis: electron counting never gives an automatic oxidation state above the metal's group number (fewer than no d electrons); a drawing that would is shown at the group number with a note.
