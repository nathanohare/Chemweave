Fixed: Copy and paste: the SMILES text that goes on the clipboard with a copied drawing now includes the counterions typed as text, as the molfile copied beside it does, so sodium acetate drawn as an acetate with "Na+" typed beside it is copied as the salt.
Fixed: Assistant: each structure sent to the Assistant includes the ions typed as text and grouped with it, so a salt is no longer sent as its cation or anion alone.
Fixed: Ligand Library: a search with a superscript finds only superscripts, so L²X no longer lists the L₂X ligands; a plain digit still finds both, so η6 finds the η⁶ arenes.
Fixed: Copy and paste: pasting a reaction CXSMILES whose extras a species can't hold (coordinates, S-groups, atom labels) names what was left out in words, instead of listing pieces of the extras such as "(0" and "4".
Fixed: Copy and paste: pasting a CXSMILES with a position-variation bond (an m: field, a group on one of a ring's atoms) keeps it as a variable attachment, instead of an atom labeled "NOT [H]" bonded to the group.
Fixed: Canvas: acrylate and propiolate labels written with their bond, such as CH2=CHCO2 and HC≡CCO2, are joined to the structure by their O, as MeCO2 is, instead of being flagged as an over-full carbon.
Fixed: Canvas: an ester label written acyl first and joined by its far end, such as MeCO2CH2 (acetoxymethyl) or PhCO2CH2, is read as the ester it is, joined by its CH2, instead of a peroxide flagged as an over-full carbon.
Fixed: Canvas: pTol is read as p-tolyl in labels, as p-Tol and Tol are, so pTolCO2 is a p-toluate rather than a label that can't be read.
Fixed: Canvas: Expand Label draws out a charged carboxylate on a metal, such as CH3CO2⁻ or AcO⁻ on Pt, as acetate giving the metal its pair, instead of saying it can't be read as chemistry.
Under the hood: the single-entry-point check now covers the note that says what a pasted CXSMILES leaves out.
