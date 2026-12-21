Fixed: Knowledge Base: copying a table with powers of ten now gives every number in a form a spreadsheet reads (1.5E-5), however the table writes it: 1.8 x 10^-10, 1.5×10⁻⁵ or −2E-5, not only 1.5 × 10⁻⁵.
Fixed: Desktop app: a copied structure's SMILES pasted into a name field that shows subscripts (Energy Diagram, Smart Scheme, orbital names, diagrams) is now kept when you leave the field, and Undo takes it back in one step.
Fixed: Desktop app: Ctrl+V of a copied structure in a spreadsheet comment or a plain SI Project comment now types its SMILES, as it does in other text boxes.
Fixed: Charts: a Sankey, treemap or decomposition tree chart now keeps each level's own typed name and color when rows are added to its data, instead of giving every level the first one's; and a chart's series keep their own settings when another series' column is deleted.
Fixed: Excel files: a time of day stored as a date on 30 December 1899 now opens as that time (06:00 as 0.25), not as a negative number.
Fixed: Command line: converting a drawing to PDF or EMF now says when a picture cut to a shape, or with its background removed or a color made see-through, was left out, as SVG and PNG do.
Fixed: Command line: converting a drawing to SVG or PNG no longer reports hidden pictures as left out or drawn without their corrections.
Fixed: Desktop app: on a shared Linux computer, embedded objects now open even when the temporary folder already holds something else under the name Chemweave uses for them.
Fixed: Dashboard: a bar chart saved by an earlier version now gets the right axis title ("Sum Yield", on the values axis) when Same labels or the chart type is changed, instead of keeping the old "Average Yield".
Fixed: Spreadsheet: Paste Structure, Paste SMILES, Structure from Name and inserting a structure no longer break an array that has spilled into the cell: they say which formula the cell belongs to, as Draw Structure does.
