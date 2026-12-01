Fixed: Files: a ChemDraw atom with no label that states its own hydrogen count (a carbene carbon, say) keeps that count instead of the usual one.
Fixed: Files: ChemDraw CDX files with very long text, text in a non-Western font's character set, a property given twice or an object tag's value written before its type now open with the right text and values.
Fixed: Files: a ChemDraw reaction's atom-to-atom map is read along a chain of steps whatever order they come in, alongside map numbers set here, and with the hand-set and automatic maps each read in pairs; deleting a mapped atom no longer shifts the rest of the map.
Fixed: Files: a curved reaction arrow keeps its reaction step when saved as ChemDraw CDXML.
Fixed: Files: a damaged ChemDraw file opened anyway no longer brings back its unreadable part when saved; a deleted text that ChemDraw kept as a label no longer comes back as methane; a deleted structure in a table cell no longer comes back.
Fixed: Files: a new SVG or WebP picture that is still loading when you save as CDXML or CDX is waited for, so it isn't left out.
Fixed: Files: ChemDraw tables whose cells don't line up no longer take seconds and much memory to open; no rule is drawn through a cell merged with the row under it; border widths set in ChemDraw stay after you edit a cell's text.
Fixed: Files: a filled ChemDraw curve with no arrowheads opens as a closed, filled shape.
Fixed: Files: changes to a ChemDraw file's drawing style (bond length, line widths, fonts) and background color are now saved back to it.
