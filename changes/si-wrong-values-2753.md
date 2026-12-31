Fixed: SI Project: the calculated mass of an HRMS report is no longer saved as the found mass when its columns are named "Tgt m/z", "Pred. m/z", "Exact m/z", or "Calculated Mass (m/z)" and "Found Mass (m/z)".
Fixed: SI Project: Use SI Value no longer puts the yield in the place of an ee, a time, a temperature, or a conversion in a cell such as "quant. (95% ee)" or "n.d. (24 h)", and Manuscript Check no longer reads one in brackets as the yield.
Fixed: SI Project: importing an SI reads the positive ion of a compound whose name has "selenium", "tellurium", "germanium", "deuterium", or "tritium" as [M+H]⁺, not as a salt's [M]⁺, when no adduct is printed.
Fixed: SI Project: JCAMP-DX spectra whose packed intensities start with an E, and mzML spectra with whole-number intensities, are read with the right values.
Fixed: SI Project: a damaged netCDF report, a very long general procedure sentence, or a damaged change file of a shared project no longer stalls the app or fills its memory.
