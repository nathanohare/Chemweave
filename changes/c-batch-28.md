Fixed: 3-D models, structure names and Structure from Name or SMILES no longer wait forever when their background helper fails after it has started: the request in hand says why it failed, and the next one starts the helper again.
Fixed: Gaussian and ORCA input files of a structure labeled with an isotope, such as ¹³C or D, now name that isotope for each atom, so a frequency job is run for the labeled molecule, also for a salt.
Fixed: 3-D model window: Copy MOL and SD File, All Conformers now keep isotope labels, such as ¹³C or D.
