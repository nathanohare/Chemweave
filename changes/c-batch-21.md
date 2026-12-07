Fixed: SI Project: a spectrum file named with a compound number after "SI_", "ESI-", "Fig ", "Fig." or a leading underscore, such as "SI_13c_1H.pdf", is read as the nucleus it names (1H), not as the compound's number.
Fixed: SI Project: "SI" run on from an accented letter or a rare script letter in a file name is no longer read as the word Supporting Information.
Fixed: SI Project: a file typed Other NMR named like "batch_SI2H_13C.pdf" no longer takes the compound's number (2H) as its nucleus.
Changed: SI Project: a compound's number in small letters after "SI", "ESI" or "Fig" counts only when the name names no other nucleus, so "SI_1h_13c.pdf" is read as 13C, and a file typed Other NMR named "SI_15n_13C.pdf" no longer takes 15N from its name. A prefix word after a named nucleus starts nothing new: "13c_SI11b.pdf" is read as 11B.
Changed: SI Project: an adduct longer than 100 characters (spaces not counted) is refused with a message, as in the Analysis panel and the spreadsheet, instead of being worked out.
Under the hood: SI Project: isotope patterns for an adduct written with many spaces no longer keep a cache key the size of the text.
