Fixed: Spreadsheet: IFERROR gives a LAMBDA back, as IFNA does, so =LET(g, IFERROR(LAMBDA(x, x), LAMBDA(x, 0)), g(3)) is 3, not 0.
Fixed: Manuscript Check: an ee below zero after how it was measured, "ee (HPLC), -94%" or "ee [HPLC], −94%", is read as an ee, not as another percentage.
Fixed: Import SI: an ee after its method and column, "ee (HPLC, AD-H), −94%", is read.
Fixed: SI Project: a spectrum or structure pasted while another project is opened is said not to be pasted.
Fixed: SI Project: text pasted into a table whose page is left while the clipboard is read no longer goes into a box of the next page.
