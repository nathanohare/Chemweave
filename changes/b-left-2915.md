Fixed: Spreadsheet: IFERROR gives a LAMBDA back, as IFNA does, so =LET(g, IFERROR(LAMBDA(x, x), LAMBDA(x, 0)), g(3)) is 3, not 0.
Fixed: Manuscript Check: an ee below zero after how it was measured, "ee (HPLC), -94%" or "ee [HPLC], −94%", is read as an ee, not as another percentage.
Fixed: Import SI: an ee after its method and column, "ee (HPLC, AD-H), −94%", is read.
Fixed: Manuscript Check: "E/Z ratio was 10:1" is read, and an eluent or a time after "rr" is no ratio of regioisomers.
Fixed: Word: a rectangle or text box with a wholly see-through fill opens with no fill, not in its solid color.
Fixed: Export: a picture or file named after a very long title gets a name short enough for the disk.
Fixed: SI Project: a spectrum pasted while another project is opened is said not to be pasted.
