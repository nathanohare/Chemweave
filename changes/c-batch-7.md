Fixed: Canvas: pasting the text of an SD file with several structures pastes all of them side by side, not only the first.
Fixed: Canvas: the NMR panel gives two groups of hydrogens that differ only in a nearby isotope label (the two CH₂ of FCH₂CH₂¹⁸F) rows and multiplets of their own, so each gets its own couplings whatever order the atoms were drawn in.
Under the hood: the check that files are unpacked only within size limits no longer lets any unpacking with a name filter through, only the zip readers that add up and check the sizes first.
