Fixed: SI Project: Import SI no longer puts a low-resolution mass spectrum, a UV–vis spectrum or an HPLC purity printed after the NMR or IR data into that report: it is listed under Not recognized.
Fixed: SI Project: Import SI no longer takes a mass spectrum on a line of its own, such as "MS (EI): m/z 168 (100), 115 (10)", for a compound named 10, which also took the data after it.
Fixed: SI Project: Import SI reads "Synthesis of 4-methylbiphenyl (2)" and "Preparation of …" as a compound's heading. Where the compound also has a heading with its name alone, that one counts.
Fixed: SI Project: Import SI reads IR lines with ν̃, lines that start with νmax, and cm−1 written in the brackets or after a slash, without those signs among the bands or the method.
Fixed: SI Project: Import SI keeps an HPLC or SFC eluent written as a ratio of solvents, such as "hexane/i-PrOH = 95/5", and the times in "tmajor = 10.1 min, tminor = 12.2 min". They were left out without a word.
Fixed: NMR: the check of an SI project no longer counts the number of a note after the list, such as "2 quaternary carbons missing" or "12 of 13 carbons observed", as a peak.
Fixed: SI Project: Import SI reads the found mass of HRMS lines such as "m/z = 169.1010 [M+H]+ (calcd. 169.1012)", "calcd 169.1012, 169.1010 found" and "obs. 169.1010".
Fixed: SI Project: Import SI gives a label with brackets, such as "Minor diastereomer (selected signals):", to the NMR report after it, not to the text of the one before, and keeps "The spectral data match …" as one sentence.
Fixed: SI Project: Import SI reads a compound's heading with a raised reference number after its ID. A warning names the reference, as it isn't imported.
