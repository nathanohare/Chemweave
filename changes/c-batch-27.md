Fixed: Analysis panel: a vapor pressure from PubChem written in millipascals in scientific notation, such as "1.5 x 10^-3 mPa", or with a plus sign in the exponent, such as "1.2e+3 Pa", is now read at its true size instead of a billion times too large or not at all.
Fixed: Check NMR Data: a shift written with a true minus sign (−0.05) is read as negative; δH or δC written again before each shift stays one list; and "δC1 (170.5)" and "7.26 ppm (s, 1H)" are read as the shifts they give.
Fixed: SI Project: peak lists with atom labels, such as "C1 (170.5)" or "C-1 170.5", or with δH glued to the first shift, are read the same way as Check NMR Data reads them, so impurity warnings and peak counts see the right shifts.
Fixed: Search Commands: "anti-clockwise", "anti clockwise", "ccw" and "cw" now find the Counterclockwise and Clockwise commands.
Fixed: Analysis panel: a very large molecule, such as a long polyyne, no longer shows an estimated boiling point above 1000 K, or a vapor pressure, critical temperature and Henry's law constant worked out from it; its other estimates still show.
Fixed: Analysis panel: the estimated boiling point of a ring with a C=O that counts as aromatic, such as 2-pyridone or coumarin, now counts the C=O as a ring carbonyl, as for other rings.
Fixed: Lab Calculator: a drawn polymer with a repeat group lettered n is no longer filled in with the mass of its end groups as the molecular weight.
Fixed: Energy diagrams: a Gaussian log of a double-hybrid method written with options, such as upbe2dhx(maxcyc=100), now says its energy can't be read, as without options, instead of quietly using the SCF energy.
Fixed: Knowledge Base: a compound's vapor pressure written with a caret in the exponent, such as "1.5 x 10^-3 mPa", is now read whole instead of as 3 mPa.
Fixed: Knowledge Base: a shift typed in the search box with a true minus sign, such as −0.05, now searches for the negative shift.
Fixed: Knowledge Base: a vapor pressure text that gives two measurements, one in scientific notation, such as "20 Pa at 25 °C; 1.2e-3 Pa at 80 °C", now shows the temperature of the pressure shown instead of the other one's.
Fixed: Check NMR Data: a carbon list written with δC glued to each atom label, such as "δC1 (14.1), δC2 (18.2)", is read as 13C even when every shift is below 20 ppm.
