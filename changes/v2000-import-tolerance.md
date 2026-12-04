Fixed: Files: Chemweave recognizes 3-D structures in molfiles and SD files even when the bond count is damaged.
Fixed: Files: a wedged drawing with slight depth variation keeps its layout when its bond lines write the atom numbers left-aligned in their columns.
Fixed: SI Project: manuscript checks explain why a structure with R groups can't be compared even when its molfile's bond count is damaged.
Fixed: NMR: the heavy atoms of a molfile whose bond count is damaged are listed.
Fixed: Files: a wedged drawing with slight depth variation keeps its layout even when its bond count is damaged.
Fixed: Files: when a molfile's bond count isn't a whole number (for example "1.5"), the checks of whether it is 3-D, its R groups and its heavy atoms read the bond lines that follow the atoms (up to 999) instead of guessing a count from it.
Fixed: Files: lines that aren't bonds (an atom line with a very large coordinate, a date, negative or zero atom numbers, numbers out of their columns, or a bond to an atom the file hasn't got) are no longer read as bonds when checking whether a molfile is 3-D or how large it is.
