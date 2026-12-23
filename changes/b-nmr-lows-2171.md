Fixed: SI Project: peaks written as a label with the shift, the count and the details in brackets, such as H-2 (7.26, 2H, d), are read; the number of the label was taken for the shift and later peaks were skipped.
Fixed: Check NMR Data and SI Project: a multiplet's range in a label's brackets, such as H-2 (7.26–7.20, 2H, m), is read.
Fixed: Check NMR Data and SI Project: labels with a space before the number, such as C 1 (170.5), and labels after a heading's letter, such as δC C-1 (170.5), are not read as shifts.
Fixed: Check NMR Data and SI Project: labels with primes and their shift in brackets, such as C1″ (170.5) or H1″ (4.91, 1H, d), are read.
Fixed: Check NMR Data and SI Project: with decimal commas, shifts such as C1 (170,5, 2×C) and C 1: 93,70 are read.
Fixed: Check NMR Data: the count of carbons after ppm, such as 170.5 ppm, 2C, is read.
Fixed: Check NMR Data: a list of small shifts with a comma after each label, such as δC1, 14, C2, 21, C3, 28, is read.
Fixed: SI Project: several labels before one shift, such as δC1–C3, C4: 128.4 or CH3-1, CH3-2: 21.0, are not read as shifts.
Fixed: Check NMR Data and SI Project: a 13C range right after δC, such as δC76 – 77.5, keeps its start when a labeled peak follows.
Fixed: Check NMR Data: whole-number shifts after a name that ends in a digit, such as 1,2-Dichloroethane-d4, are read.
Fixed: SI Project: an optical rotation written [a]²⁰D is not read as a shift.
Fixed: Check NMR Data and SI Project: a third solvent's small part, such as 80.0:20.0:0.1, is not read as a shift.
Fixed: Check NMR Data: couplings that mix commas, semicolons and Hz, such as J = 8.0 Hz, 2.0 Hz; 1.0 Hz, and two equal ones, such as J = 13.1 Hz, 13.1 Hz, are all read.
Fixed: SI Project: couplings of literature values in square brackets, with decimal commas or with a coupling label in brackets are not taken for the report's own.
Fixed: Check NMR Data and SI Project: literature values after a list of labels with their shifts in brackets no longer take the place of the measured ones.
Fixed: Check NMR Data and SI Project: a label numbered over 30 with its shift in brackets, such as C-33 (170.5), is not read as a shift.
Fixed: Check NMR Data and SI Project: several atoms with one shift in brackets, such as H-2/H-6 (7.26, 2H, d) or H-3,5 (6.85, 2H, d), are read.
Fixed: SI Project: labels with their shift in brackets after "δ:" or "δ =", and those of groups, such as CH3-7 (21.0) or Me-6 (1.25, 3H, d), are read.
Fixed: Check NMR Data and SI Project: labels with commas whose shifts are whole numbers and decimals together, such as C1, 14, C2, 21, C3, 28.5, are not read as shifts, nor is the label of a group with decimal commas, such as CH3-7 (2,31, 3H, s).
