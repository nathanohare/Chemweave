Fixed: Energy Diagram: dragging a species to another row takes its Position along the reaction coordinate with it.
Fixed: Energy Diagram: changing the energy unit says that energies typed by hand are kept as typed (only energies read from files are converted), instead of changing the unit under them without a word.
Fixed: Energy Diagram: Import Gaussian/ORCA goes into the pathway last worked in (its name, an energy or a structure), even after + Species or + Pathway, instead of replacing the first pathway.
Fixed: Energy Diagram: importing files into a new diagram drops the starting table's positions and brackets along with its example numbers.
Fixed: Energy Diagram: energies read from files keep three decimals, so a diagram set to three decimal places shows them exactly.
Fixed: Energy Diagram: adding ‡ to a species after its 2-D structure was drawn lays the structure out again with the bonds being made and broken.
Fixed: Energy Diagram: each bracket's row shows the change as energies, names and decimal places are typed, and reads energies typed with a decimal comma.
Fixed: Energy Diagram: Gaussian or ORCA files with "in" in their names (ts1_in_thf) are put in the reaction's order by their own step, not taken for intermediates.
Fixed: Newman Projection: when a conformer search fails, the conformers found before (perhaps looking from the other end of the bond) are no longer shown, and Insert is unavailable.
Fixed: Newman Projection: when a GFN2-xTB conformer search fails, the window searches again with MMFF94s+, as its Energies menu then says, and tells you why.
Fixed: Newman Projection: Reverse Direction on the Energy Chart tab reverses the view once, not twice.
Fixed: Analysis: a vapor pressure measured at another temperature (from PubChem) is labeled with that temperature, not 25 °C.
Fixed: Compound Library: a compound the search or tag filter hides is no longer selected, so Insert and Edit act only on compounds shown.
Fixed: Compound Library: tags are read back from an SD file, so they survive Export SD File and Import SD File.
Fixed: Compound Library: importing a large SD file is much faster.
Fixed: Knowledge Base: a structure drawn or selected to search for is always searched as a structure, even a simple one such as ethanol (CCO).
Fixed: Knowledge Base: importing or removing a table keeps the tables imported in another window or session since this one opened.
Fixed: Knowledge Base: when the imported tables kept on this computer can't be read, importing or removing a table no longer writes over them.
