Fixed: Import SI: a yield, melting point, ee, retention time, Rf, HRMS or elemental analysis written with decimal commas, "49,5 mg, 81,5%", is read whole. It was read from the comma on, as 5 mg and 5%.
Fixed: Import SI: amounts that differ between the compounds of a general procedure, "1,5 mmol" and "2,5 mmol" or "1.5 mmol" and "1.6 mmol", are kept whole as each compound's own. With a comma both got a scale of 5 mmol, and with a point the numbers were cut in two.
Fixed: Import SI: a mass such as "1,250 mg", which can be 1250 or 1.25 mg, is kept as text instead of being read as 250 mg.
