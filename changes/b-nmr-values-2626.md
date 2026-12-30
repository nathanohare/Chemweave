Fixed: Check NMR Data and SI Project: a para proton typed with its coupling before its count, as in “pH 7 (t, J = 7.5 Hz, 1H)”, was taken for a pH and left out.
Fixed: SI Project: the pH in the heading of an NMR list, as in “13C NMR (101 MHz, D2O), pH 7.4: 171.4, …”, was read as a shift, and so was a reference shift typed before the frequency. A shift typed there after a second heading is read as that heading’s nucleus.
Fixed: SI Project: a list of shifts in square brackets was not read, also with whole numbers, decimal commas or a group such as TMS named in it, and the numbers of a very long note in square brackets were read as shifts when the note had brackets, a δ or “NMR” in it.
Fixed: Check NMR Data: ¹³C shifts typed as whole numbers with carbon labels were not read when the name of a carbonate followed them.
Fixed: Check NMR Data and SI Project: a literature shift below zero typed as a whole number was read as another peak of the compound.
Fixed: Check NMR Data and SI Project: a minor isomer’s ¹³C list that starts with a carbene or carbonyl shift was left out when its share stood after its name, as in “minor isomer (10%)”.
Fixed: Check NMR Data: an integral typed as “1,000H”, with a decimal comma, was read as 1000 H, and “0,500H” as 500 H.
Fixed: Check NMR Data and SI Project: two shifts padded with many zeros and with only a comma between them were read as one.
Fixed: Knowledge Base: a boiling point under vacuum was not carried to 1 atm where the source says that the compound distills unchanged at about 1 atm typed in another unit, such as 100 kPa or 740 mmHg, and was where it says so only below 1 atm.
Fixed: Knowledge Base: a boiling point was left out where the source says what the compound does not do before it, as in “does not form an azeotrope with water and distills at 120 °C”.
Fixed: Knowledge Base: a heating rate with a unit such as “K/HR” or “K/mins” was taken for a melting point.
Fixed: Knowledge Base: a density typed as a specific gravity with two temperatures and a note in parentheses, as in “20/2.00 (water = 1): 0.98”, was read as the second temperature.
Fixed: Knowledge Base: the flash point of a pure compound typed after a mixture’s was left out when it was below zero, was typed in two units or had the name of the method beside it, and a minus sign typed as a dash after a word was not read as one.
Fixed: Analysis and SI Project: the adducts [M+NH₄−NH₃]⁺ and [M+H₃O−H₂O]⁺ of a compound labeled with ¹⁵N or ¹⁸O were given without the label, so the calculated mass was too low.
Fixed: SI Project: in a mass spectrometry table with a second heading that names the ionization, as in “Found m/z (EI+)” or “Found m/z Q-TOF”, the found and calculated masses below it were swapped.
Fixed: SI Project: a formula with iodine or fluorine in parentheses on two carbons side by side, or after a chlorine, was cut short in a line of HRMS data.
Fixed: SI Project: how a diastereomeric ratio was measured was cut short at a word that starts with “dr”, such as “dry”.
Fixed: Gaussian and ORCA outputs: the energy of a finished Gaussian job was left out when the job after it stopped before giving one and listed another number of atoms.
Fixed: Gaussian and ORCA outputs: ghost atoms with a number or an isotope in their name, as in “H1-Bq”, were counted as atoms of the molecule, so its thermal corrections were left out.
Fixed: Gaussian and ORCA outputs: a Gaussian optimization followed by another job in the same log was given the geometry before its last one.
Fixed: Gaussian and ORCA outputs: an optimization that stopped, with no geometry printed before its last energy, was given the geometry of another step.
Fixed: Gaussian and ORCA outputs: an ORCA optimization of an excited state that stopped could be given the state of a step after its last energy.
Fixed: Gaussian and ORCA outputs: a second ORCA job that uses the coordinates of the job before it was given no charge or multiplicity.
Fixed: SI Project: rows that another program changed in a table with merged compound names could be added past the number of cells a table can have.
Fixed: SI Project: the message for an X-ray structure whose data block is gone asked to choose one of several when the CIF has only one.
Changed: Spreadsheet: a sheet zoomed far out with thousands of small structures on screen no longer redraws them over and over.
