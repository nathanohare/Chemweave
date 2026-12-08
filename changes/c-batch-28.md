Fixed: 3-D models, structure names and Name to Structure no longer wait for ever when their background helper fails after it has started: the request in hand says why it failed, and the next one starts the helper again.
Fixed: Gaussian and ORCA input files of a structure labeled with an isotope, such as 13C or D, now ask for that isotope's mass, so a frequency job is run for the labeled molecule.
