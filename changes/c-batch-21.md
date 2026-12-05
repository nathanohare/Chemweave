Fixed: SI Project: a spectrum file named with a compound number after "SI_", "ESI-", "Fig " or a leading underscore, such as "SI_13c_1H.pdf", is read as the nucleus it names (1H), not as the compound's number.
Fixed: SI Project: "SI" run on from an accented letter or a rare script letter in a file name is no longer read as the word Supporting Information.
Fixed: SI Project: a file typed Other NMR named like "batch_SI2H_13C.pdf" no longer takes the compound's number (2H) as its nucleus.
Under the hood: SI Project: isotope patterns for an adduct written with many spaces no longer keep a cache key the size of the text.
