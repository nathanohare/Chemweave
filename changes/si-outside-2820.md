Fixed: SI Project: the calculated m/z of a report is no longer filled in as Found under headings such as "Accurate m/z (meas.)" beside "Exact m/z", "Exp." beside "Exact m/z", "Tgt (m/z)" or "Calculated accurate m/z". When a report doesn't say which of two nearly equal masses was measured, or gives only the calculated value with no intensity and no word such as "found", Found stays empty and the page says why.
Fixed: SI Project: Import SI keeps [M]+ for a labeled permanent cation such as choline chloride-d9, and reads organoselenium, organogermanium and dideuterium compounds as [M+H]+.
Fixed: SI Project: Import SI no longer stalls on general procedures with very long sentences.
Fixed: SI Project: JCAMP-DX spectra keep an intensity written right after its m/z when it begins with E and a zero.
Fixed: SI Project: a damaged netCDF spectrum no longer counts peaks twice or takes minutes to open.
Fixed: SI Project: a shared project's change files that together make a table of millions of empty cells are refused, and one whose rows were deleted again is read.
Fixed: SI Project: Manuscript Check and Use SI Value read cells such as "n.d. (24 h) (95% isolated yield)", "n.d. (95,5%)" and "n.d.; ee (95%)" right: a time or an ee is never the yield, and a different yield in a later bracket is flagged.
