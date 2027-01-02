Fixed: SI Project: Import SI no longer reads "−1.2 × 10²", "+112 → +52.7" or "−1,250" as an optical rotation of −1.2, +112 or −1.250: the box stays empty and the text is listed under Not recognized.
Fixed: SI Project: Import SI keeps an optical rotation's concentration and solvent where its unit is written out, "+12.5 deg cm³ g⁻¹ dm⁻¹ (c 1.0, CHCl₃)", or its error is given, "+12.5 ± 0.5 (c 1.0, CHCl₃)".
Fixed: SI Project: Import SI reads an optical rotation whose brackets stand before the value, "[α]D20 (c 1.0, CHCl₃) = +12.5", or are square, and a temperature that stands apart, "[α]D (20 °C) = +12.5".
Fixed: SI Project: Import SI no longer adds a reference's raised number to an optical rotation, −12 with reference 14 as −1214, loses the sign of "[α]D20- 12.5", or takes the temperature of "[α]D 20 (c 1.0, CHCl₃) −12.5" for the rotation.
Fixed: SI Project: Import SI keeps the wavelength of an optical rotation whose raised temperature stands apart from it, and no longer reads "c 1,000 mg/L" as 1 mg/L.
Fixed: SI Project: Import SI no longer takes a literature value, "lit. [α]D20 −12.5", for a compound's own optical rotation where its own can't be read.
