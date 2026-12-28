Fixed: Check NMR Data and SI Project: literature shifts below zero after a comma, as in "30.0, −5.0, lit. δ 30.1, −5.1", are no longer read as measured ones.
Fixed: Check NMR Data and SI Project: a literature list with δH or δC before each of its shifts, "lit. δH 7.30, δH 2.12", is left out whole, not only up to its second shift.
Fixed: Check NMR Data and SI Project: a heading written as "NMR 13C 170.5, 60.2", with no colon after it, no longer loses its first shift.
Fixed: Check NMR Data and SI Project: "C1 – 130.0 (m)" is read as carbon 1 at 130.0 ppm, not as a range from 1 to 130.
Fixed: Check NMR Data and SI Project: in a 13C list, the shifts of a second isomer are read when its first one is over 260 ppm, as a carbene's is; they were left out without a message.
Fixed: Import SI: an HRMS line in negative mode that prints [M] with no charge is read as [M]−, not as [M−H]−.
Fixed: Import SI: an iodine in brackets in an ion's formula, [CH3CH(I)CH2NH3]+, is kept instead of being taken for an oxidation state.
Fixed: Import SI: a dr with decimal commas such as 0,1:99,7 in a table is read as 0.1:99.7, not as 1:99.
Fixed: Import SI: how a dr was measured is kept whole when it has a comma, "94% ee, 10:1 dr (NMR, crude sample)", instead of ending at the comma.
Fixed: Analysis panel and Physical Constants: a source that says "does not sublime but decomposes at 200 °C" gives a decomposition temperature, no longer a boiling point before the real one.
Fixed: Analysis panel and Physical Constants: the boiling point is read from "does not decompose but distills at 120 °C" and "distills at 120 °C", but not where steam or an azeotrope distills.
Fixed: Analysis panel and Physical Constants: a compound said to distill without decomposition only under vacuum gets no estimated boiling point at 1 atm.
Fixed: Analysis panel and Physical Constants: a heating rate, "10 K/min", is no longer shown as the melting point.
Fixed: Physical Constants: a boiling point in K or °F at normal pressure is no longer replaced by the next reading in °C at a lower pressure.
