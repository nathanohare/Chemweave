Fixed: SI Project: The shifts of a labeled group in a ¹³C list, such as “SiMe3 (-1.1)”, “Rotamers (80.1, 79.5)” or “Boc (28.3, 80.1)”, are read, as Check NMR Data reads them. Before, they were left out without a word.
Fixed: Check NMR Data and SI Project: A group typed as its formula before its shift, such as “C(CH3)3 (28.3)”, gives 28.3. Before, its last 3 was read as the shift.
Fixed: Check NMR Data and SI Project: When a number in a typed NMR list is left out, because no shift can be that large or because it is not clear that a group’s numbers in brackets are shifts, a note names it.
