Fixed: Canvas: Recognize Structure keeps the double bonds of every aromatic ring it read correctly when one ring in the picture can't be given them; only that ring is left single to be checked.
Fixed: Canvas: Check Data reads a coupling written J(C,F) = 245 Hz inside a peak's brackets as a coupling, not as another 13C shift, and doesn't count the 13C of J(13C,19F) as 13 carbons.
Fixed: Canvas: Check Data matches a 1H peak listed without an integral, when the other peaks have one, instead of counting it as no hydrogens.
Fixed: Canvas: the R-Group Table no longer stops on an atom label such as toString.
Fixed: Canvas: metal labels written with Lₙ, L_n or L₂ before the metal (LₙPd) are read as that metal.
Fixed: Canvas: a fluoronium ion (R₂F⁺) no longer gets a valence warning for the two bonds to its fluorine.
Fixed: Canvas: deleting one bond of a ring that is a structure's focal point takes the whole ring's focal point away, not only that bond's two atoms.
Fixed: Canvas: Expand Generic Structure draws two groups put on the same ring CH₂ side by side, not on top of each other.
Fixed: Canvas: Expand Generic Structure keeps a variable attachment point while one of its groups is left with no choice, so that group stays bonded.
Fixed: Canvas: Expand Generic Structure drops a file's reading, raised letters and raised digits of an R label it replaces, and offers the NH of a pyrrole drawn with aromatic bonds as a place for a group.
Fixed: Canvas: raised R numbers count only the hydrogens on the atom the R groups hang on, and the N of an amide or sulfonamide (CONHR2, SO2NHR2) takes one R group, so its number is raised.
Fixed: Canvas: names, SI compound titles and names typed in text show the pseudoasymmetric r and s descriptors after a locant, as in (1r,4r), in italics.
