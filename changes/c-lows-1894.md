Fixed: Canvas: typing another tin label over one with a mass number from an older version keeps the number on the tin, not on another atom.
Fixed: Canvas: a mass number from an older version goes when the new label doesn't join by the same element, so CH3 typed over HOCH2 is no carbon-18.
Fixed: Canvas: a tin label with a mass number from an older version comes back as tin from a CDXML file, not as a hydrogen.
Fixed: Canvas: typing another tin label, such as Me3Sn, over a tin label with a mass number keeps the number.
Fixed: SI Project: a temperature with decimals before square brackets, as in "δ 20.0 [293.15 K]: 7.26", is no longer read as a shift.
Fixed: SI Project and Check NMR Data: a last shift with its own temperature after others, as in "(δ 171.4 (C=O); 25.0 (298 K))", is no longer left out.
Fixed: Manuscript Check and SI Project: a dr with a year after another colon, as in "90:5:5 : 2024", keeps its three parts and leaves out the year.
Fixed: SI Project: a dr of three parts with a space before its footnote letter, as in "90:5:5 d", is read whole.
Fixed: Canvas: a salt of several hundred repeat units with a counterion in the brackets keeps every unit when it is saved a second time.
Fixed: Spreadsheet: an item with a unit selected in a drop-down list is shown in that unit, also in a file opened again after the item chosen before was taken out of the list.
